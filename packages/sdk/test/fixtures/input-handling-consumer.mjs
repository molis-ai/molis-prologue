// S3 (docs/slices/input-handling.md): copy into a clean consumer after installing the packed SDK; no source imports.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { join } from "node:path";
import { createRuntime, isTerminalEventType, projectInputReceipts } from "@prologue/sdk";
import { createNodeHost } from "@prologue/sdk/node";

const frame = text => `data: ${JSON.stringify({ choices: [{ delta: { content: text } }], usage: { prompt_tokens: 7, completion_tokens: 3 } })}\n\n`;
const tools = uses => uses.map((use, index) => `data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [{ index, id: use.id, function: { name: use.name, arguments: JSON.stringify(use.args) } }] } }] })}\n\n`).join("");
const idsIn = body => [...body.matchAll(/has the id ([A-Za-z0-9._~-]+?)\. Use it/g)].map(one => one[1]);

// Per run: request 0 streams a word and holds until released; the others answer from `script`.
let script;
let bodies = [];
let held;
const server = createServer(async (request, response) => {
  let body = "";
  for await (const chunk of request) body += chunk;
  const n = bodies.length;
  bodies.push(body);
  response.writeHead(200, { "content-type": "text/event-stream" });
  if (n === 0) {
    held = response;
    response.write(frame("first"));
    return;
  }
  response.end(`${script({ n, ids: idsIn(body) })}data: [DONE]\n\n`);
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const storageRoot = join(process.cwd(), "handling-store");
const asked = [];
const open = () => createRuntime({
  app: { appId: "prologue.handling.consumer", appVersion: "1.0.0" },
  host: createNodeHost({ storageRoot }), preset: "local-agent",
  network: { model: true, loopback: true },
  config: { agent: { inputReminders: { max: 1 } } },
  appRefs: { async resolve(ref, at) { asked.push({ ref, session: at.session, run: at.run }); return ref.startsWith("goal:"); } },
});

async function oneRun(runtime, session, credential, key, text, steerText) {
  bodies = [];
  const started = await runtime.startAgentRun({
    session, workspace: "app",
    start: { protocol: "openai-compatible", endpoint: `http://127.0.0.1:${server.address().port}/chat`,
      credentialRef: credential.ref, model: "scripted", messages: [{ role: "user", text }] },
    agent: { idempotencyKey: key, toolNames: ["acknowledge-inputs"] },
  });
  const events = [];
  let began;
  const streaming = new Promise(resolve => { began = resolve; });
  const done = new Promise(resolve => started.run.subscribe(event => {
    events.push(event);
    if (event.type === "text-delta") began();
    if (isTerminalEventType(event.type)) { began(); resolve(event); }
  }));
  await streaming;
  const steer = await started.control.steer({ text: steerText });
  held.end("data: [DONE]\n\n");
  assert.equal((await done).type, "completed");
  return { events, steer, run: started.run };
}

let runtime;
try {
  runtime = await open();
  const session = await runtime.sessions.create();
  const credential = await runtime.credentials.write({ label: "local-test", secret: { plaintext: new TextEncoder().encode("synthetic") } });

  // Run 1: an unknown id is refused, a valid one with an app-ref the app recognises is recorded, then revised.
  script = ({ n, ids }) =>
    n === 1 ? tools([
      { id: "bad", name: "acknowledge-inputs", args: { items: [{ input: "steer-nope", treatment: "noted" }] } },
      { id: "good", name: "acknowledge-inputs", args: { items: [{ input: ids[0], treatment: "later-step", kind: "request", targets: [{ kind: "app-ref", id: "goal:7" }], impacts: ["scope"] }] } },
      { id: "bad-ref", name: "acknowledge-inputs", args: { items: [{ input: ids[0], treatment: "later-step", targets: [{ kind: "app-ref", id: "other:1" }] }] } },
    ])
      : n === 2 ? tools([{ id: "revise", name: "acknowledge-inputs", args: { items: [{ input: ids[0], treatment: "not-adopted", note: "conflicts with the repo rules" }] } }])
      : frame("finished");
  const one = await oneRun(runtime, session, credential, "handling-run-1", "go", "CONSUMER-TEXT cover the signup route too");
  const steerId = one.steer.steerId;
  assert.match(bodies[1], /CONSUMER-TEXT cover the signup route too/);
  const note = JSON.parse(bodies[1]).messages.map(m => m.content).find(c => c.includes(`has the id ${steerId}.`));
  assert.ok(note && !note.includes("CONSUMER-TEXT"));
  const result = id => one.events.find(event => event.type === "tool-result" && event.callId === id);
  assert.equal(result("bad").errorCode, "AGENT_INPUT_NOT_READ");
  assert.equal(result("good").outcome, "returned");
  assert.equal(result("bad-ref").errorCode, "AGENT_INPUT_REF_REJECTED");
  assert.deepEqual(asked.map(item => item.ref), ["goal:7", "other:1"]);
  assert.equal(asked[0].session, session.ref.id);
  assert.equal(asked[0].run, one.run.ref.id);
  const usage = one.events.filter(event => event.type === "usage-recorded").map(event => event.callId);
  const acknowledged = one.events.filter(event => event.type === "inputs-acknowledged");
  assert.equal(acknowledged.length, 2);
  assert.equal(acknowledged[0].callId, usage[1]);
  assert.equal(acknowledged[0].toolCallId, "good");
  const receipts = projectInputReceipts(one.events);
  assert.equal(receipts.length, 1);
  assert.equal(receipts[0].state, "read");
  assert.equal(receipts[0].handlingRevisions, 2);
  assert.equal(receipts[0].handling.treatment, "not-adopted");
  assert.equal(receipts[0].handling.note, "conflicts with the repo rules");

  // Run 2: nothing is acknowledged; with max=1 the reminder shows up exactly once and never carries the text.
  script = ({ n }) => (n === 1 || n === 2 || n === 3 ? tools([{ id: `idle-${n}`, name: "acknowledge-inputs", args: { items: [{ input: "steer-nope", treatment: "noted" }] } }]) : frame("finished"));
  const two = await oneRun(runtime, session, credential, "handling-run-2", "go again", "CONSUMER-SECOND please note this");
  const reminded = bodies.at(-1).split("[unacknowledged-input]").length - 1;
  assert.equal(reminded, 1);
  assert.doesNotMatch(bodies.at(-1).split("[unacknowledged-input]").slice(1).join("\n").slice(0, 600), /CONSUMER-SECOND/);
  assert.equal(projectInputReceipts(two.events)[0].handling, undefined);

  // Reopen on the same disk: the projection of run 1's ledger is the same.
  const sessionRef = session.ref;
  const runRef = one.run.ref;
  await runtime.shutdown();
  runtime = await open();
  const reopened = await runtime.sessions.open(sessionRef);
  assert.deepEqual(projectInputReceipts(await reopened.replay(runRef)), receipts);
  process.stdout.write("S3 passed: installed package, Node Host, HTTP, acknowledgements, app-ref resolver, reminder cap and disk reopen\n");
} finally {
  await runtime?.shutdown();
  held?.destroy();
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
}
