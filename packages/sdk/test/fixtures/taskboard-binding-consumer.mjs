// P2c (docs/slices/taskboard-collaboration.md): copy into a clean consumer after installing the packed SDK; no source imports.
// Covers binding a run to a task-graph node through the public entries: the refusals before a run starts, the attempt
// the run opens and settles, the generation every board change carries, and the same facts after a reopen.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { join } from "node:path";
import { createRuntime } from "@prologue/sdk";
import { createNodeHost } from "@prologue/sdk/node";

const storageRoot = join(process.cwd(), "binding-store");
const model = createServer(async (request, response) => {
  for await (const chunk of request) void chunk;
  response.writeHead(200, { "content-type": "text/event-stream" });
  response.end(`data: ${JSON.stringify({ model: "m", choices: [{ delta: { content: "done" } }], usage: { prompt_tokens: 7, completion_tokens: 3 } })}\n\ndata: [DONE]\n\n`);
});
await new Promise((resolve) => model.listen(0, "127.0.0.1", resolve));
const endpoint = `http://127.0.0.1:${String(model.address().port)}/chat`;

const open = () => createRuntime({
  app: { appId: "prologue.binding.consumer", appVersion: "1.0.0" },
  host: createNodeHost({ storageRoot }),
  preset: "local-agent",
  network: { model: true, loopback: true },
  posture: { sandbox: "workspace-write" },
  approvalPolicy: { tier: "ask-all" },
});
const codeOf = async (promise) => { try { await promise; } catch (error) { return error.code; } return undefined; };
const NODE = { dependsOn: [], onFailure: "block-for-human" };

async function runBound(runtime, session, key, collaboration) {
  const cred = await runtime.credentials.write({ label: `k-${key}`, secret: { plaintext: new TextEncoder().encode("synthetic") } });
  const { run } = await runtime.startAgentRun({
    session,
    collaboration,
    start: { protocol: "openai-compatible", endpoint, credentialRef: cred.ref, model: "m", messages: [{ role: "user", text: "do the step" }] },
    agent: { idempotencyKey: key, mode: "build", toolNames: [] },
  });
  const last = await new Promise((resolve) => {
    run.subscribe((event) => { if (["completed", "failed", "cancelled"].includes(event.type)) resolve(event.type); });
  });
  return { run, last };
}

let runtime = await open();
let board;
let runId;
let attemptId;
try {
  const session = await runtime.sessions.create();
  const elsewhere = { kind: "session", id: "elsewhere", revision: 1 };
  board = await boardIn(runtime.boards, { keepFinished: 5, nodes: [
    { id: "root", title: "root", ...NODE, assignee: session.ref },
    { id: "theirs", title: "theirs", ...NODE, assignee: elsewhere },
    { id: "open", title: "nobody's", ...NODE },
  ] });
  const id = board.ref.id;

  // Refused before anything starts: nothing on the graph moves and the key is not spent.
  assert.equal(await codeOf(runBound(runtime, session, "k-x", { board: id, node: "ghost" })), "TASKBOARD_NOT_FOUND");
  assert.equal(await codeOf(runBound(runtime, session, "k-x", { board: id, node: "root", generation: 1 })), "AGENT_START_INVALID");
  assert.equal(await codeOf(runBound(runtime, session, "k-x", { board: id, node: "theirs" })), "TASKBOARD_NOT_ASSIGNED");
  assert.equal(await codeOf(runBound(runtime, session, "k-x", { board: id, node: "open" })), "TASKBOARD_NOT_ASSIGNED");
  assert.equal(runtime.boards.get(board.ref).version, board.version);

  // A bound run: the attempt is opened, the run is bound before its first request, the node moves to running.
  const one = await runBound(runtime, session, "run-1", { board: id, node: "root" });
  assert.equal(one.last, "completed");
  runId = one.run.ref.id;
  for (let tries = 0; tries < 300; tries += 1) {
    const state = runtime.boards.get(board.ref).nodes[0].attempts[0]?.state;
    if (state === "settled") break;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  const root = runtime.boards.get(board.ref).nodes[0];
  assert.equal(root.state, "running");
  assert.equal(root.attempts.length, 1);
  attemptId = root.attempts[0].id;
  assert.equal(root.attempts[0].state, "settled");
  assert.equal(root.attempts[0].generation, 1);
  assert.equal(root.attempts[0].requestKey, "start:run-1");
  assert.deepEqual(runtime.boards.attemptOf(one.run.ref), { board: board.ref, node: "root", attempt: attemptId, generation: 1 });
  // The same start key cannot open a second attempt.
  assert.equal(await codeOf(runBound(runtime, session, "run-1", { board: id, node: "root" })), "TASKBOARD_CONFLICT");

  // The generation a run carries: after the node changes hands, a change made from the old one is refused.
  const handed = await runtime.boards.handOver({ ref: board.ref, expectedVersion: runtime.boards.get(board.ref).version, nodeId: "root",
    from: session.ref, to: elsewhere, note: "taken over", atMs: 1 });
  assert.equal(handed.nodes[0].generation, 2);
  assert.equal(await codeOf(runtime.boards.add({ ref: board.ref, expectedVersion: handed.version, nodes: [{ id: "late", title: "late", dependsOn: [], onFailure: "block-for-human" }],
    scope: { node: "root", generation: 1 } })), "TASKBOARD_STALE_GENERATION");
  board = runtime.boards.get(board.ref);
} finally {
  await runtime.shutdown();
}

// Reopen the same disk: the attempt, its run and the generation are read back as written.
runtime = await open();
try {
  const back = runtime.boards.get(board.ref);
  assert.equal(back.version, board.version);
  assert.equal(back.nodes[0].generation, 2);
  assert.equal(back.nodes[0].attempts[0].state, "settled");
  assert.equal(back.nodes[0].attempts[0].run.id, runId);
  assert.deepEqual(runtime.boards.attemptOf({ kind: "run", id: runId, revision: 1 }), { board: board.ref, node: "root", attempt: attemptId, generation: 1 });
  console.log("task board binding consumer check passed: refusals, attempt, generation and reopen through the public entry");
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
