import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { createRuntime, type Runtime, type WaitArrangement } from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import { boardOf } from "./support/boards.js";

/**
 * A finished step that a waiting wait watches stays on its board until that wait has seen it (docs/slices/slimming-batch-113-work-swap/watched-step-kept.md).
 * On a board that keeps no finished steps (`keepFinished: 0`), the write that ends the step used to drop it at once: the
 * wait then found "the step is gone" and sat waiting until its deadline. Now the wait sees the step's end — succeeded or
 * cancelled — and once it has, the next write on that board drops the step as before. Real Node Host and disk.
 */
const NODE = { dependsOn: [] as string[], onFailure: "block-for-human" as const };

async function until(check: () => boolean, why: string) {
  const deadline = Date.now() + 5000;
  while (!check()) {
    if (Date.now() > deadline) throw new Error(why);
    await new Promise(resolve => setTimeout(resolve, 10));
  }
}

async function fixture() {
  const home = mkdtempSync(join(tmpdir(), "prologue-watched-step-"));
  const runtime: Runtime = await createRuntime({ app: { appId: "prologue.watched-step", appVersion: "1.0.0" },
    host: createNodeHost({ storageRoot: join(home, "store") }), preset: "local-agent", network: { model: true, loopback: true } });
  const session = await runtime.sessions.create();
  // The waiter's step is on a board of its own; the watched steps are on a board that keeps no finished steps.
  const work = await boardOf(runtime.boards, { keepFinished: 5, nodes: [{ id: "root", title: "the work", ...NODE, assignee: session.ref }] });
  const cells = await boardOf(runtime.boards, { keepFinished: 0, nodes: ["x", "y", "z"].map(id => ({ id, title: id, ...NODE })) });
  await runtime.boards.transition({ ref: work.ref, nodeId: "root", to: "running" });
  for (const id of ["x", "y", "z"]) await runtime.boards.transition({ ref: cells.ref, nodeId: id, to: "running" });
  const ids = () => runtime.boards.get(cells.ref).nodes.map(node => node.id);
  const root = () => runtime.boards.get(work.ref).nodes.find(node => node.id === "root")!;
  const arm = async (watched: string) => {
    const arrangement: WaitArrangement = {
      scope: { kind: "board-step" as const, board: work.ref.id, node: "root", generation: root().generation },
      on: [{ kind: "node", board: cells.ref.id, node: watched }],
      mode: "all", until: "success", onFailure: "continue", onEarlyContinue: "keep", deadlineMs: Date.now() + 60_000, autoContinue: false,
    };
    return (await runtime.waits.arm({ session: session.ref, reason: `${watched} 完成`, by: "app", arrangement })).wait;
  };
  return { runtime, cells, ids, arm, async close() { await runtime.shutdown(); rmSync(home, { recursive: true, force: true }); } };
}

it("WSK-01: a watched step that succeeds stays until the wait has seen it; the wait is satisfied, then the next write drops the step", async () => {
  const f = await fixture();
  try {
    const wait = await f.arm("x");
    // y is watched by nobody: it goes the moment it ends, as before. So does a step named x on another board.
    await f.runtime.boards.transition({ ref: f.cells.ref, nodeId: "y", to: "succeeded" });
    expect(f.ids()).toEqual(["x", "z"]);
    const other = await boardOf(f.runtime.boards, { keepFinished: 0, nodes: [{ id: "x", title: "another x", ...NODE }] });
    await f.runtime.boards.transition({ ref: other.ref, nodeId: "x", to: "running" });
    await f.runtime.boards.transition({ ref: other.ref, nodeId: "x", to: "succeeded" });
    expect(f.runtime.boards.get(other.ref).nodes).toEqual([]);

    await f.runtime.boards.transition({ ref: f.cells.ref, nodeId: "x", to: "succeeded" });
    expect(f.ids()).toEqual(["x", "z"]);
    await until(() => f.runtime.waits.get(wait.ref.id)?.state !== "waiting", "the wait never saw the step end");
    const settled = f.runtime.waits.get(wait.ref.id)!;
    expect([settled.state, settled.observations[0]?.status]).toEqual(["satisfied", "satisfied"]);

    // The wait is over: the next write on that board drops x like any other finished step.
    await f.runtime.boards.transition({ ref: f.cells.ref, nodeId: "z", to: "succeeded" });
    expect(f.ids()).toEqual([]);
    expect(f.runtime.ledgerFailures).toEqual([]);
  } finally { await f.close(); }
}, 20_000);

it("WSK-02: a watched step that is cancelled (its conversation removed) stays until the wait has seen it; the wait fails at once, not at its deadline", async () => {
  const f = await fixture();
  try {
    const wait = await f.arm("x");
    await f.runtime.boards.transition({ ref: f.cells.ref, nodeId: "x", to: "cancelled" });
    expect(f.ids()).toEqual(["x", "y", "z"]);
    await until(() => f.runtime.waits.get(wait.ref.id)?.state !== "waiting", "the wait never saw the step end");
    const settled = f.runtime.waits.get(wait.ref.id)!;
    expect([settled.state, settled.observations[0]?.status, settled.observations[0]?.note]).toEqual(["failed", "failed", "cancelled"]);

    await f.runtime.boards.transition({ ref: f.cells.ref, nodeId: "y", to: "cancelled" });
    expect(f.ids()).toEqual(["z"]);
  } finally { await f.close(); }
}, 20_000);

/**
 * The shape Work queues a round with: the waiting turn on its conversation's board, the queue cell on a project board that
 * keeps no finished steps, and an App wait with `onFailure: "block"` and `autoContinue`. The Runtime is reopened on the
 * same store between the cell's end and the check, so what decides is what was written and read back.
 */
async function queued() {
  const home = mkdtempSync(join(tmpdir(), "prologue-watched-queue-"));
  const open = () => createRuntime({ app: { appId: "prologue.watched-step", appVersion: "1.0.0" },
    host: createNodeHost({ storageRoot: join(home, "store") }), preset: "local-agent", network: { model: true, loopback: true } });
  let runtime: Runtime = await open();
  const session = await runtime.sessions.create();
  const conversation = await boardOf(runtime.boards, { nodes: [{ id: "turn", title: "turn", ...NODE, assignee: session.ref }] });
  const project = await boardOf(runtime.boards, { keepFinished: 0, nodes: [{ id: "cell", title: "cell", ...NODE }] });
  await runtime.boards.transition({ ref: conversation.ref, nodeId: "turn", to: "running" });
  await runtime.boards.transition({ ref: project.ref, nodeId: "cell", to: "running" });
  const turn = () => runtime.boards.get(conversation.ref).nodes.find(node => node.id === "turn")!;
  const { wait } = await runtime.waits.arm({ session: session.ref, reason: "queued", by: "app", arrangement: {
    scope: { kind: "board-step" as const, board: conversation.ref.id, node: "turn", generation: turn().generation },
    on: [{ kind: "node", board: project.ref.id, node: "cell" }],
    mode: "all", until: "success", onFailure: "block", onEarlyContinue: "keep", deadlineMs: Date.now() + 60_000, autoContinue: true,
  } });
  await runtime.boards.transition({ ref: conversation.ref, nodeId: "turn", to: "waiting" });
  return {
    wait, turn, get runtime() { return runtime; },
    end: (to: "succeeded" | "cancelled") => runtime.boards.transition({ ref: project.ref, nodeId: "cell", to }),
    async reopen() { await runtime.shutdown(); runtime = await open(); },
    async close() { await runtime.shutdown(); rmSync(home, { recursive: true, force: true }); },
  };
}

it("WSK-03: a queued turn goes on when the cell it waits behind succeeds, across a Node Host restart", async () => {
  const f = await queued();
  try {
    await f.end("succeeded");
    await f.reopen();
    await until(() => f.runtime.waits.get(f.wait.ref.id)?.state !== "waiting", "the wait never saw the cell succeed");
    expect([f.runtime.waits.get(f.wait.ref.id)?.state, f.turn().wait, f.turn().continuation?.state]).toEqual(["satisfied", undefined, "eligible"]);
  } finally { await f.close(); }
}, 20_000);

it("WSK-04: a queued turn is blocked when the cell it waits behind is cancelled (its conversation removed), across a Node Host restart", async () => {
  const f = await queued();
  try {
    await f.end("cancelled");
    await f.reopen();
    await until(() => f.runtime.waits.get(f.wait.ref.id)?.state !== "waiting", "the wait never saw the cell cancelled");
    const settled = f.runtime.waits.get(f.wait.ref.id)!;
    expect([settled.state, settled.observations[0]?.note, f.turn().state, f.turn().continuation?.state]).toEqual(["failed", "cancelled", "blocked", "blocked"]);
  } finally { await f.close(); }
}, 20_000);
