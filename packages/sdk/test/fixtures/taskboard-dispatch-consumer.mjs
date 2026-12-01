// P2d (docs/slices/taskboard-collaboration.md): copy into a clean consumer after installing the packed SDK; no source imports.
// Covers the switch-over through the public entries: collaboration tools are not offered to a run that is not bound to a
// node and are refused if called anyway; a bound run's subagent gets its own step, is bound to it, and what it leaves
// unfinished comes back to the dispatching session. The App's host is asked before a child starts: it can attach a
// reservation or refuse, and a refusal leaves a refused attempt, a cancelled step and no child.
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRuntime } from "@prologue/sdk";
import { createNodeHost } from "@prologue/sdk/node";

const BOUND_ONLY = ["dispatch-subagent", "board-plan", "board-revise", "board-report"];
const project = mkdtempSync(join(tmpdir(), "dispatch-consumer-"));

const requests = [];
let turn = 0;
const answer = [
  (response) => say(response, "plain"),
  (response) => callTool(response, "dispatch-subagent", { instruction: "look around", tools: [], idempotencyKey: "kid" }),
  (response) => say(response, "child done"),
  (response) => say(response, "parent done"),
  (response) => callTool(response, "dispatch-subagent", { instruction: "never starts", tools: [], idempotencyKey: "nope" }),
  (response) => say(response, "parent two done"),
];
const asked = [];
function say(response, text) {
  response.writeHead(200, { "content-type": "text/event-stream" });
  response.end(`data: ${JSON.stringify({ model: "m", choices: [{ delta: { content: text } }], usage: { prompt_tokens: 7, completion_tokens: 3 } })}\n\ndata: [DONE]\n\n`);
}
function callTool(response, name, args) {
  response.writeHead(200, { "content-type": "text/event-stream" });
  response.end(`data: ${JSON.stringify({ usage: { prompt_tokens: 7, completion_tokens: 3 }, choices: [{ delta: { tool_calls: [{ index: 0, id: "c1", type: "function", function: { name, arguments: JSON.stringify(args) } }] } }] })}\n\ndata: [DONE]\n\n`);
}
const model = createServer(async (request, response) => {
  let raw = "";
  for await (const chunk of request) raw += chunk;
  requests.push(JSON.parse(raw));
  answer[turn++](response);
});
await new Promise((resolve) => model.listen(0, "127.0.0.1", resolve));
const endpoint = `http://127.0.0.1:${String(model.address().port)}/chat`;
const toolNames = (body) => (body.tools ?? []).map((tool) => tool.function.name);
const codeOf = async (promise) => { try { await promise; } catch (error) { return error.code; } return undefined; };

const runtime = await createRuntime({
  app: { appId: "prologue.dispatch.consumer", appVersion: "1.0.0" },
  host: createNodeHost({ storageRoot: join(project, "store") }),
  preset: "local-agent",
  network: { model: true, loopback: true },
  posture: { sandbox: "workspace-write" },
  rules: [{ source: "user", effect: "allow", match: { what: "tool" } }],
  collaborationHost: {
    admitDispatch: async (request) => {
      asked.push(request);
      return request.key === "nope" ? { admit: false, code: "OUT_OF_BUDGET", note: "no room" } : { admit: true, reservation: "res-consumer" };
    },
  },
});
try {
  const credential = (await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("synthetic") } })).ref;
  const grant = await runtime.workspace.authorize({ path: project });
  const session = await runtime.sessions.create();
  const begin = (key, extra) => runtime.startAgentRun({
    session,
    rootRef: grant.ref,
    start: { protocol: "openai-compatible", endpoint, credentialRef: credential, model: "m", messages: [{ role: "user", text: "go" }] },
    agent: { idempotencyKey: key, mode: "build" },
    ...extra,
  });
  const ended = (run) => new Promise((resolve) => {
    run.subscribe((event) => { if (["completed", "failed", "cancelled"].includes(event.type)) resolve(event.type); });
  });

  // Not bound: the collaboration tools are not offered, and calling one anyway is refused.
  const plain = await begin("plain-run");
  assert.equal(await ended(plain.run), "completed");
  for (const name of BOUND_ONLY) assert.ok(!toolNames(requests[0]).includes(name), `${name} must not be offered to an unbound run`);
  assert.ok(toolNames(requests[0]).includes("board-read"));
  const runner = runtime.createSystemToolRunner(grant.ref);
  const abort = { requested: () => false, subscribe: () => () => undefined };
  const board = await boardIn(runtime.boards, { keepFinished: 5, nodes: [
    { id: "root", title: "root", dependsOn: [], onFailure: "block-for-human", assignee: session.ref },
  ] });
  const planner = runtime.systemTools.find((one) => one.name === "board-plan").registration;
  assert.equal(await codeOf(runner({ registration: planner, args: { nodes: [{ id: "n", title: "n", dependsOn: [], onFailure: "block-for-human" }] }, abort })), "TASKBOARD_NOT_BOUND");
  assert.equal(runtime.boards.get(board.ref).version, board.version);

  // Bound: every collaboration tool is offered; the dispatched subagent gets its own step under the run's.
  const parent = await begin("bound-run", { collaboration: { board: board.ref.id, node: "root" } });
  assert.equal(await ended(parent.run), "completed");
  for (const name of [...BOUND_ONLY, "board-read"]) assert.ok(toolNames(requests[1]).includes(name), `${name} must be offered to a bound run`);
  const children = runtime.subagents.list();
  assert.equal(children.length, 1);
  for (let tries = 0; tries < 300; tries += 1) {
    const kid = runtime.boards.get(board.ref).nodes.find((node) => node.id === "root.kid");
    const root = runtime.boards.get(board.ref).nodes.find((node) => node.id === "root");
    if (kid?.attempts[0]?.state === "settled" && root.attempts[0]?.state === "settled") break;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  const after = runtime.boards.get(board.ref);
  const root = after.nodes.find((node) => node.id === "root");
  const kid = after.nodes.find((node) => node.id === "root.kid");
  assert.equal(root.attempts[0].state, "settled");
  assert.equal(kid.parent, "root");
  assert.equal(kid.title, "look around");
  // Created with the child as its holder (generation 1); handing it back to the dispatcher moved authority (generation 2).
  assert.equal(kid.generation, 2);
  assert.equal(kid.attempts[0].generation, 1);
  assert.equal(kid.attempts.length, 1);
  assert.equal(kid.attempts[0].state, "settled");
  assert.equal(kid.attempts[0].session.id, children[0].session.id);
  assert.notEqual(kid.attempts[0].session.id, session.ref.id);
  assert.deepEqual(runtime.boards.attemptOf(children[0].run ?? kid.attempts[0].run), { board: board.ref, node: "root.kid", attempt: kid.attempts[0].id, generation: 1 });
  // The child ended without finishing its step, so it is back with the dispatching session.
  assert.equal(kid.state, "running");
  assert.equal(kid.assignee.id, session.ref.id);
  assert.match(kid.reports.at(-1).note, /ended \(completed\) without finishing this step/);
  // The host was asked once, before the child ran; its reservation and the dispatching run are on the attempt.
  assert.equal(asked.length, 1);
  assert.equal(asked[0].node, "root.kid");
  assert.equal(asked[0].child.session.id, children[0].session.id);
  assert.equal(kid.attempts[0].reservation, "res-consumer");
  assert.equal(kid.attempts[0].origin.run.id, parent.run.ref.id);

  // A refusal: nothing is dispatched, the new step is cancelled and its attempt is refused.
  const second = await begin("bound-run-2", { collaboration: { board: board.ref.id, node: "root" } });
  assert.equal(await ended(second.run), "completed");
  assert.equal(runtime.subagents.list().length, 1);
  assert.equal(requests.length, 6, "the refused child made no model request");
  const refused = runtime.boards.get(board.ref).nodes.find((node) => node.id === "root.nope");
  assert.equal(refused.state, "cancelled");
  assert.equal(refused.attempts.length, 1);
  assert.equal(refused.attempts[0].state, "refused");
  assert.equal(refused.attempts[0].reason.code, "TASKBOARD_DISPATCH_REFUSED");
  assert.equal(refused.attempts[0].run, undefined);
  console.log("task board dispatch consumer check passed: gating, bypass refusal, child step, host admission, refusal, binding and hand-back through the public entry");
} finally {
  await runtime.shutdown();
  model.closeAllConnections();
  await new Promise((resolve) => model.close(resolve));
}

/** 开一张新板（键每次不同），再把这一组步骤加上去。 */
async function boardIn(boards, { nodes, ...opening }) {
  const opened = await boards.open({ key: `fixture-${crypto.randomUUID()}`, ...opening });
  return boards.add({ ref: opened.ref, expectedVersion: opened.version, nodes });
}
