// P2h (docs/slices/taskboard-collaboration.md, 等待 and 接续): copy into a clean consumer after installing the packed SDK; no
// source imports. A step's wait through the public entries: registered on the step with an armed continuation, kept across
// a restart, satisfied when the step it waits on succeeds, and answered at once when what it names is already decided.
import assert from "node:assert/strict";
import { join } from "node:path";
import { createRuntime, SYSTEM_TOOL_NAMES } from "@prologue/sdk";
import { createNodeHost } from "@prologue/sdk/node";

assert.ok(SYSTEM_TOOL_NAMES.includes("board-wait"), "the model has a tool to wait on a group of things");

const storageRoot = join(process.cwd(), "waits-store");
const open = () => createRuntime({
  app: { appId: "prologue.waits.consumer", appVersion: "1.0.0" },
  host: createNodeHost({ storageRoot }),
  preset: "local-agent",
  network: { model: true },
});
const NODE = { dependsOn: [], onFailure: "block-for-human" };
const HOUR = 60 * 60 * 1000;
const step = (runtime, ref, id) => runtime.boards.get(ref).nodes.find((node) => node.id === id);
const move = (runtime, ref, nodeId, to) => runtime.boards.transition({ ref, expectedVersion: runtime.boards.get(ref).version, nodeId, to });
const arrangement = (ref, on) => ({
  scope: { kind: "board-step", board: ref.id, node: "p", generation: 1 }, on, mode: "all", until: "success", onFailure: "block", onEarlyContinue: "keep",
  deadlineMs: Date.now() + HOUR, autoContinue: true,
});

let ref;
let waitId;
let runtime = await open();
// The steps belong to sessions the Runtime holds, kept across the restart: a continuation's material is resolved from its session.
const parent = (await runtime.sessions.create()).ref;
const child = (await runtime.sessions.create()).ref;
try {
  const board = await boardIn(runtime.boards, { keepFinished: 5, nodes: [
    { id: "p", title: "parent step", ...NODE, assignee: parent },
    { id: "c", title: "child step", ...NODE, parent: "p", assignee: child },
  ] });
  ref = board.ref;
  await move(runtime, ref, "p", "running");
  await move(runtime, ref, "c", "running");
  const { wait, already } = await runtime.waits.arm({ session: parent, arrangement: arrangement(ref, [{ kind: "node", board: ref.id, node: "c" }]),
    reason: "the child step's result", by: "app" });
  assert.equal(already, false);
  assert.equal(wait.state, "waiting");
  waitId = wait.ref.id;
  const p = step(runtime, ref, "p");
  assert.equal(p.wait.ref.id, waitId);
  assert.equal(p.continuation.state, "armed");
  // A step has one wait at a time.
  await assert.rejects(runtime.waits.arm({ session: parent, arrangement: arrangement(ref, [{ kind: "node", board: ref.id, node: "c" }]), reason: "again", by: "app" }),
    (error) => error.code === "WAIT_ALREADY_ARMED");
  // The run that registered it is over: the step waits with no live attempt.
  await move(runtime, ref, "p", "waiting");
} finally {
  await runtime.shutdown();
}

// A restart keeps the wait and the armed continuation.
runtime = await open();
try {
  assert.equal(runtime.waits.get(waitId).state, "waiting");
  assert.equal(step(runtime, ref, "p").continuation.state, "armed");
  await move(runtime, ref, "c", "succeeded");
  const end = Date.now() + 5000;
  while (step(runtime, ref, "p").continuation?.state !== "eligible" && Date.now() < end) {
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  assert.equal(runtime.waits.get(waitId).state, "satisfied");
  const p = step(runtime, ref, "p");
  assert.equal(p.continuation.state, "eligible");
  assert.equal(p.wait, undefined);
  assert.equal(p.state, "waiting");

  // Waiting on what is already decided: answered at once; the continuation records that the result came first.
  await move(runtime, ref, "p", "running");
  const again = await runtime.waits.arm({ session: parent, arrangement: arrangement(ref, [{ kind: "node", board: ref.id, node: "c" }]), reason: "already done", by: "app" });
  assert.equal(again.already, true);
  assert.equal(again.wait.state, "satisfied");
  assert.equal(step(runtime, ref, "p").continuation.reason.code, "RESULT_FIRST");
  assert.equal(step(runtime, ref, "p").state, "running");
  assert.deepEqual(runtime.ledgerFailures, []);
  console.log("task board waits consumer check passed: armed on the step, kept across a restart, satisfied, and answered at once when already decided");
} finally {
  await runtime.shutdown();
}

/** 开一张新板（键每次不同），再把这一组步骤加上去。 */
async function boardIn(boards, { nodes, ...opening }) {
  const opened = await boards.open({ key: `fixture-${crypto.randomUUID()}`, ...opening });
  return boards.add({ ref: opened.ref, expectedVersion: opened.version, nodes });
}
