// P2f (docs/slices/taskboard-collaboration.md): copy into a clean consumer after installing the packed SDK; no source imports.
// Covers restart recovery of unfinished attempts through the public entries: what a restart closes on the board, what it
// hands back to the dispatching session, what it leaves alone, and that a second restart changes nothing more.
import assert from "node:assert/strict";
import { join } from "node:path";
import { createRuntime } from "@prologue/sdk";
import { createNodeHost } from "@prologue/sdk/node";

const storageRoot = join(process.cwd(), "recovery-store");
const open = () => createRuntime({
  app: { appId: "prologue.recovery.consumer", appVersion: "1.0.0" },
  host: createNodeHost({ storageRoot }),
  preset: "local-agent",
  network: { model: true },
});
const session = (id) => ({ kind: "session", id, revision: 1 });
const run = (id) => ({ kind: "run", id, revision: 1 });
const NODE = { dependsOn: [], onFailure: "block-for-human" };

const parent = session("parent-s");
const [c1, c2, c3] = [session("child-1"), session("child-2"), session("child-3")];
let first = await open();
let ref;
try {
  const board = await boardIn(first.boards, { keepFinished: 5, nodes: [
    { id: "p", title: "parent step", ...NODE, assignee: parent },
    { id: "dis", title: "dispatched, never bound", ...NODE, parent: "p", assignee: c1 },
    { id: "lost", title: "ended, settle lost", ...NODE, parent: "p", assignee: c2 },
    { id: "fin", title: "finished", ...NODE, parent: "p", assignee: c3 },
    { id: "solo", title: "top level", ...NODE, assignee: parent },
  ] });
  ref = board.ref;
  const step = (fn) => fn(first.boards.get(ref).version);
  const begin = (nodeId, who, requestKey, runRef) =>
    step((version) => first.boards.beginAttempt({ ref, expectedVersion: version, nodeId, attempt: { session: who, requestKey, ...(runRef ? { run: runRef } : {}) }, atMs: 1 }));
  const move = (nodeId, to) => step((version) => first.boards.transition({ ref, expectedVersion: version, nodeId, to }));
  await begin("dis", c1, "start:dis");
  await begin("lost", c2, "start:lost", run("r-lost"));
  await move("lost", "running");
  await begin("fin", c3, "start:fin", run("r-fin"));
  await move("fin", "running");
  await move("fin", "succeeded");
  await begin("solo", parent, "start:solo");
} finally {
  await first.shutdown();
}

let version;
first = await open();
try {
  const back = first.boards.get(ref);
  const by = new Map(back.nodes.map((node) => [node.id, node]));
  // Never bound: refused, and the child's step goes back to the dispatching session.
  assert.equal(by.get("dis").attempts[0].state, "refused");
  assert.equal(by.get("dis").attempts[0].reason.code, "DISPATCH_INTERRUPTED");
  assert.equal(by.get("dis").assignee.id, "parent-s");
  assert.equal(by.get("dis").state, "ready");
  // The run has an end that the board never heard of: settled, and the unfinished step goes back.
  assert.equal(by.get("lost").attempts[0].state, "settled");
  assert.equal(by.get("lost").assignee.id, "parent-s");
  assert.equal(by.get("lost").state, "running");
  // A finished step keeps its holder; only the attempt is closed.
  assert.equal(by.get("fin").state, "succeeded");
  assert.equal(by.get("fin").assignee.id, "child-3");
  assert.equal(by.get("fin").attempts[0].state, "settled");
  // A top-level step has no one to be handed back to.
  assert.equal(by.get("solo").attempts[0].state, "refused");
  assert.equal(by.get("solo").assignee.id, "parent-s");
  assert.deepEqual(first.ledgerFailures, []);
  version = back.version;
} finally {
  await first.shutdown();
}

// A second restart changes nothing more.
const again = await open();
try {
  assert.equal(again.boards.get(ref).version, version);
  console.log("task board recovery consumer check passed: refused, settled, handed back and idempotent through the public entry");
} finally {
  await again.shutdown();
}

/** 开一张新板（键每次不同），再把这一组步骤加上去。 */
async function boardIn(boards, { nodes, ...opening }) {
  const opened = await boards.open({ key: `fixture-${crypto.randomUUID()}`, ...opening });
  return boards.add({ ref: opened.ref, expectedVersion: opened.version, nodes });
}
