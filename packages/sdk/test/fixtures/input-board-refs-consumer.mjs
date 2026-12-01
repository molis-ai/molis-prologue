// S4 (docs/slices/input-board-refs.md): copy into a clean consumer after installing the packed SDK; no source imports.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { createRuntime, isTerminalEventType, projectInputReceipts } from "@prologue/sdk";
import { createNodeHost } from "@prologue/sdk/node";

const frame = text => `data: ${JSON.stringify({ choices: [{ delta: { content: text } }], usage: { prompt_tokens: 7, completion_tokens: 3 } })}\n\n`;
const tool = (id, name, args) => `data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id, function: { name, arguments: JSON.stringify(args) } }] } }] })}\n\n`;

// Request 0 streams a word and holds until released; the others answer from `script`.
// The model gets input ids from the App (request bodies carry none): `ids` is what the App handed over.
let script;
const ids = [];
let held;
let count = 0;
const bodies = [];
const server = createServer(async (request, response) => {
  let body = "";
  for await (const chunk of request) body += chunk;
  const n = count++;
  response.writeHead(200, { "content-type": "text/event-stream" });
  if (n === 0) {
    held = response;
    response.write(frame("first"));
    return;
  }
  bodies.push(body);
  response.end(`${script({ n })}data: [DONE]\n\n`);
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const storageRoot = join(process.cwd(), "board-refs-store");
mkdirSync(join(process.cwd(), "board-refs-project"), { recursive: true });
const open = () => createRuntime({
  app: { appId: "prologue.board-refs.consumer", appVersion: "1.0.0" },
  host: createNodeHost({ storageRoot }), preset: "local-agent",
  network: { model: true, loopback: true },
  posture: { sandbox: "workspace-write" },
  rules: [{ source: "user", effect: "allow", match: { what: "tool" } }],
});

let runtime;
try {
  runtime = await open();
  const session = await runtime.sessions.create();
  const credential = await runtime.credentials.write({ label: "local-test", secret: { plaintext: new TextEncoder().encode("synthetic") } });
  const root = (await runtime.workspace.authorize({ path: join(process.cwd(), "board-refs-project") })).ref;
  // Board tools need a run bound to a node: the root belongs to this session, plus a step "a".
  const board = await boardIn(runtime.boards, { keepFinished: 5, nodes: [
    { id: "root", title: "root", dependsOn: [], onFailure: "block-for-human", assignee: session.ref },
    { id: "a", title: "a", dependsOn: [], onFailure: "block-for-human" },
  ] });
  let pendingId;
  script = ({ n }) =>
    n === 1 ? tool("revise", "board-revise", { board: board.ref.id, version: runtime.boards.get(board.ref).version, node: "b", change: "add", title: "cover signup", dependsOn: ["a"], onFailure: "block-for-human", forInputs: [ids[0]] })
    : n === 2 ? tool("todo", "update-todo", { items: [{ id: "t1", text: "write the signup test" }] })
    : n === 3 ? tool("ask", "ask-user", { why: "Which signup route?", about: ids[0] })
    : n === 4 ? tool("bad", "board-revise", { board: board.ref.id, version: runtime.boards.get(board.ref).version, node: "c", change: "add", title: "c", dependsOn: [], onFailure: "block-for-human", forInputs: ["steer-nope"] })
    : frame("finished");
  const started = await runtime.startAgentRun({
    session, rootRef: root, collaboration: { board: board.ref.id, node: "root" },
    start: { protocol: "openai-compatible", endpoint: `http://127.0.0.1:${server.address().port}/chat`,
      credentialRef: credential.ref, model: "scripted", messages: [{ role: "user", text: "go" }] },
    agent: { mode: "build", idempotencyKey: "board-refs-consumer-1" },
  });
  const events = [];
  let began;
  const streaming = new Promise(resolve => { began = resolve; });
  const done = new Promise(resolve => started.run.subscribe(event => {
    events.push(event);
    if (event.type === "text-delta") began();
    if (event.type === "awaiting-input") {
      pendingId = event.pendingRef.id;
      void runtime.readClock().then(now => runtime.effects.pendings.answer(event.pendingRef, { kind: "text", text: "the signup page" }, now));
    }
    if (isTerminalEventType(event.type)) { began(); resolve(event); }
  }));
  await streaming;
  const steer = await started.control.steer({ text: "CONSUMER-TEXT also cover the signup route" });
  ids.push(steer.steerId);
  held.end("data: [DONE]\n\n");
  assert.equal((await done).type, "completed");

  const result = id => events.find(event => event.type === "tool-result" && event.callId === id);
  for (const id of ["revise", "todo", "ask"]) assert.equal(result(id).outcome, "returned", id);
  assert.ok(bodies.some(body => body.includes("CONSUMER-TEXT also cover the signup route")));
  assert.ok(!bodies.join("\n").includes("[input id]") && !bodies.join("\n").includes("acknowledge-inputs"));
  assert.equal(result("bad").errorCode, "AGENT_INPUT_NOT_READ");
  assert.match(result("todo").text, /t1: write the signup test/);
  assert.equal(JSON.parse(result("ask").text).answered, pendingId);

  const stamp = { session: session.ref.id, input: steer.steerId };
  const after = runtime.boards.get(board.ref);
  assert.deepEqual(after.nodes.find(one => one.id === "b").origins, [stamp]);
  assert.equal(after.nodes.some(one => one.id === "c"), false);
  assert.deepEqual(events.filter(event => event.type === "pending-settled").map(event => event.about), [stamp]);
  const receipts = projectInputReceipts(events);
  assert.equal(receipts.length, 1);
  assert.deepEqual(receipts[0].questions, [{ pending: pendingId, state: "settled" }]);

  // Reopen on the same disk: board, question and ledger all read back.
  const sessionRef = session.ref;
  const runRef = started.run.ref;
  await runtime.shutdown();
  runtime = await open();
  const reopened = await runtime.sessions.open(sessionRef);
  assert.deepEqual(runtime.boards.get(board.ref).nodes.find(one => one.id === "b").origins, [stamp]);
  assert.deepEqual((await runtime.effects.pendings.read({ kind: "pending", id: pendingId, revision: 1 })).about, stamp);
  assert.deepEqual(projectInputReceipts(await reopened.replay(runRef)), receipts);
  process.stdout.write("S4 passed: installed package, Node Host, HTTP, forInputs to origins, todo ids, ask-user about, settle event and disk reopen\n");
} finally {
  await runtime?.shutdown();
  held?.destroy();
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
}

/** 开一张新板（键每次不同），再把这一组步骤加上去。 */
async function boardIn(boards, { nodes, ...opening }) {
  const opened = await boards.open({ key: `fixture-${crypto.randomUUID()}`, ...opening });
  return boards.add({ ref: opened.ref, expectedVersion: opened.version, nodes });
}
