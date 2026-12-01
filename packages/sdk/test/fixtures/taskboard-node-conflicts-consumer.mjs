// P2k (docs/slices/taskboard-collaboration.md, 板的写法): copy into a clean consumer after installing the packed SDK; no source imports.
// A change that gives a board version is compared only on the steps it touches: two sessions' blocks on one board move
// independently; a step changed after the version given is a conflict that names it. Survives a reopen.
import assert from "node:assert/strict";
import { join } from "node:path";
import { createRuntime } from "@prologue/sdk";
import { createNodeHost } from "@prologue/sdk/node";

const storageRoot = join(process.cwd(), "board-node-conflicts");
const open = () => createRuntime({ app: { appId: "prologue.board.node-conflicts", appVersion: "1.0.0" }, host: createNodeHost({ storageRoot }) });
const exact = (kind, id) => ({ kind, id, revision: 1 });
const failure = async (promise) => { try { await promise; } catch (error) { return error; } return undefined; };
const node = (id, extra = {}) => ({ id, title: id, dependsOn: [], onFailure: "block-for-human", ...extra });

const one = exact("session", "s-1"), two = exact("session", "s-2");
let runtime = await open();
let board;
try {
  board = await boardIn(runtime.boards, { keepFinished: 10, nodes: [
    node("project"), node("a", { parent: "project", assignee: one }), node("b", { parent: "project", assignee: two }),
  ] });
  const seen = board.version;
  assert.deepEqual(board.nodes.map((entry) => entry.changedAt), [seen, seen, seen]);
  // Two blocks, one old version: each lands, because the step it touches did not move.
  await runtime.boards.report({ ref: board.ref, expectedVersion: seen, nodeId: "a", by: undefined, session: one, note: "a", atMs: 1 });
  board = await runtime.boards.report({ ref: board.ref, expectedVersion: seen, nodeId: "b", by: undefined, session: two, note: "b", atMs: 2 });
  assert.equal(board.nodes.find((entry) => entry.id === "b").changedAt, board.version);
  // The same step from the old version: refused, naming it.
  const error = await failure(runtime.boards.report({ ref: board.ref, expectedVersion: seen, nodeId: "a", by: undefined, session: one, note: "again", atMs: 3 }));
  assert.equal(error?.code, "TASKBOARD_CONFLICT");
  assert.match(error.message, /Step "a" changed after version/);
} finally {
  await runtime.shutdown();
}

runtime = await open();
try {
  const back = runtime.boards.get(board.ref);
  assert.deepEqual(back.nodes.map((entry) => entry.changedAt), board.nodes.map((entry) => entry.changedAt));
  // Adding a step under a, after only b moved: lands from the old version a was read at.
  const a = back.nodes.find((entry) => entry.id === "a");
  await runtime.boards.add({ ref: back.ref, expectedVersion: a.changedAt, nodes: [node("a.1", { parent: "a", assignee: one })] });
} finally {
  await runtime.shutdown();
}
console.log("taskboard node conflicts consumer ok");

/** 开一张新板（键每次不同），再把这一组步骤加上去。 */
async function boardIn(boards, { nodes, ...opening }) {
  const opened = await boards.open({ key: `fixture-${crypto.randomUUID()}`, ...opening });
  return boards.add({ ref: opened.ref, expectedVersion: opened.version, nodes });
}
