// P2 (docs/slices/taskboard-collaboration.md): copy into a clean consumer after installing the packed SDK; no source imports.
// Covers the task board's public surface: input references (P2a) and generations, attempts, retry and reopen (P2b).
import assert from "node:assert/strict";
import { join } from "node:path";
import { MAX_BOARD_INPUT_REFS, createRuntime } from "@prologue/sdk";
import { createNodeHost } from "@prologue/sdk/node";

const storageRoot = join(process.cwd(), "board-store");
const open = () => createRuntime({ app: { appId: "prologue.board.consumer", appVersion: "1.0.0" }, host: createNodeHost({ storageRoot }) });
const ref = (n) => ({ session: "s-1", input: `steer-${n}` });
const exact = (kind, id) => ({ kind, id, revision: 1 });
const codeOf = async (promise) => { try { await promise; } catch (error) { return error.code; } return undefined; };

assert.equal(MAX_BOARD_INPUT_REFS, 8);
let runtime = await open();
let board;
let attemptId;
try {
  const me = exact("session", "s-1");
  const other = exact("session", "s-2");
  const node = (id, extra = {}) => ({ id, title: id, dependsOn: [], onFailure: "fail-dependents", ...extra });
  board = await boardIn(runtime.boards, { keepFinished: 5, nodes: [node("a", { assignee: me, origins: [ref(1), ref(2)] }), node("b")] });
  assert.deepEqual(board.nodes[0].origins, [ref(1), ref(2)]);
  assert.equal(board.nodes[0].generation, 1);
  assert.deepEqual(board.nodes[0].attempts, []);

  // Input references: 8 are fine, 9 are refused whole.
  assert.equal(await codeOf(runtime.boards.add({ ref: board.ref, expectedVersion: board.version, nodes: [node("c", { origins: Array.from({ length: 9 }, (_, at) => ref(at + 1)) })] })), "TASKBOARD_PROPOSAL_INVALID");
  board = await runtime.boards.add({ ref: board.ref, expectedVersion: board.version, nodes: [node("c", { origins: Array.from({ length: 8 }, (_, at) => ref(at + 1)) })] });
  assert.equal(board.nodes[2].origins.length, 8);

  // An attempt: dispatching, bound to a run, found again by the run.
  board = await runtime.boards.beginAttempt({ ref: board.ref, expectedVersion: board.version, nodeId: "a", attempt: { session: me, requestKey: "dispatch-a", reservation: "res-1" }, atMs: 10 });
  attemptId = board.nodes[0].attempts[0].id;
  assert.equal(board.nodes[0].attempts[0].state, "dispatching");
  board = await runtime.boards.bindAttempt({ ref: board.ref, expectedVersion: board.version, nodeId: "a", attemptId, run: exact("run", "r-1") });
  assert.deepEqual(runtime.boards.attemptOf(exact("run", "r-1")), { board: board.ref, node: "a", attempt: attemptId, generation: 1 });

  // Authority changes hands: the generation moves, and the old holder's position is refused.
  board = await runtime.boards.handOver({ ref: board.ref, expectedVersion: board.version, nodeId: "a", from: me, to: other, note: "to s-2", atMs: 20 });
  assert.equal(board.nodes[0].generation, 2);
  assert.equal(await codeOf(runtime.boards.report({ ref: board.ref, expectedVersion: board.version, nodeId: "b", by: undefined, note: "old holder", atMs: 21, scope: { node: "a", generation: 1 } })), "TASKBOARD_STALE_GENERATION");
  board = await runtime.boards.report({ ref: board.ref, expectedVersion: board.version, nodeId: "b", by: undefined, note: "new holder", atMs: 22, scope: { node: "a", generation: 2 }, inputs: [ref(3)] });
  assert.deepEqual(board.nodes[1].reports.at(-1).inputs, [ref(3)]);
  board = await runtime.boards.settleAttempt({ ref: board.ref, expectedVersion: board.version, nodeId: "a", attemptId, state: "needs-reconciliation", reason: { code: "RUN_INTERRUPTED" }, atMs: 30 });

  // New states and the explicit retry.
  board = await runtime.boards.transition({ ref: board.ref, expectedVersion: board.version, nodeId: "b", to: "running" });
  board = await runtime.boards.transition({ ref: board.ref, expectedVersion: board.version, nodeId: "b", to: "waiting" });
  assert.equal(board.nodes[1].state, "waiting");
  board = await runtime.boards.transition({ ref: board.ref, expectedVersion: board.version, nodeId: "b", to: "running" });
  board = await runtime.boards.transition({ ref: board.ref, expectedVersion: board.version, nodeId: "b", to: "failed" });
  assert.equal(await codeOf(runtime.boards.retry({ ref: board.ref, expectedVersion: board.version, nodeId: "a", note: "not failed", atMs: 40 })), "TASKBOARD_CONFLICT");
  board = await runtime.boards.retry({ ref: board.ref, expectedVersion: board.version, nodeId: "b", note: "try again", atMs: 41 });
  assert.equal(board.nodes[1].state, "ready");
  assert.equal(board.nodes[1].generation, 2);
} finally {
  await runtime.shutdown();
}

// Reopen the same disk: everything is read back, including the run index.
runtime = await open();
try {
  const back = runtime.boards.get(board.ref);
  assert.equal(back.version, board.version);
  assert.deepEqual(back.nodes.map((one) => [one.id, one.state, one.generation]), board.nodes.map((one) => [one.id, one.state, one.generation]));
  assert.deepEqual(back.nodes[0].attempts, board.nodes[0].attempts);
  assert.equal(back.nodes[0].attempts[0].state, "needs-reconciliation");
  assert.deepEqual(runtime.boards.attemptOf(exact("run", "r-1")), { board: back.ref, node: "a", attempt: attemptId, generation: 1 });
  console.log("task board consumer check passed: origins, generations, attempts, retry and reopen through the public entry");
} finally {
  await runtime.shutdown();
}

/** 开一张新板（键每次不同），再把这一组步骤加上去。 */
async function boardIn(boards, { nodes, ...opening }) {
  const opened = await boards.open({ key: `fixture-${crypto.randomUUID()}`, ...opening });
  return boards.add({ ref: opened.ref, expectedVersion: opened.version, nodes });
}
