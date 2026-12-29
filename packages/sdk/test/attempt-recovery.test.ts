import { describe, expect, it } from "vitest";
import { recoverAttempts, unknownWriteSessions, unknownWritesCheck } from "../src/orchestration/core/attempt-recovery.js";
import { createParkedRuns, createSubagentRegistry, releaseParkedRun, type SessionTreeEdge } from "../src/orchestration/core/index.js";
import type { EffectKind } from "../src/effect-policy/core/index.js";
import { createPrologueError, mintRef } from "../src/kernel/core/index.js";
import type { AuditEntry } from "../src/observability/core/index.js";
import { boardOf } from "./support/boards.js";
import { createRunBoard, type RunBoard } from "../src/orchestration/core/taskboard.js";

const NODE = { dependsOn: [] as string[], onFailure: "block-for-human" as const };
const none = () => false;

/** 一本只有这几笔还开着的效果账：每笔只带种类和来源（会话、那一跑）。 */
function openLedger(open: readonly { kind: EffectKind; session: string; run: string }[], issue?: Error) {
  return {
    openEffects: () => open.map((one) => ({ proposal: { kind: one.kind, origin: { session: one.session, run: one.run } } })),
    effectRecoveryIssue: issue,
  };
}
const edge = (session: string, parent: string): SessionTreeEdge => ({ session: { id: session }, parentSession: { id: parent } });

async function boardWithRunningAttempt() {
  let n = 0;
  const boards = createRunBoard(() => `b${String(++n)}`);
  const me = mintRef("session", "s-1");
  let board = await boardOf(boards, { keepFinished: 5, nodes: [{ id: "a", title: "a", ...NODE, assignee: me }] });
  board = await boards.beginAttempt({ ref: board.ref, expectedVersion: board.version, nodeId: "a",
    attempt: { session: me, requestKey: "k", run: mintRef("run", "r-1") }, atMs: 1 });
  board = await boards.transition({ ref: board.ref, expectedVersion: board.version, nodeId: "a", to: "running" });
  return { boards, ref: board.ref, version: board.version };
}

/** p（会话 P）底下的孩子步骤 p.c（会话 C）正跑着、被截断：C 那一跑是 r-c。 */
async function childStepRunning() {
  let n = 0;
  const boards = createRunBoard(() => `b${String(++n)}`);
  const parent = mintRef("session", "P");
  const child = mintRef("session", "C");
  let board = await boardOf(boards, { keepFinished: 5, nodes: [
    { id: "p", title: "p", ...NODE, assignee: parent },
    { id: "p.c", title: "p.c", ...NODE, parent: "p", assignee: child },
  ] });
  board = await boards.beginAttempt({ ref: board.ref, expectedVersion: board.version, nodeId: "p.c",
    attempt: { session: child, requestKey: "c", run: mintRef("run", "r-c") }, atMs: 1 });
  board = await boards.transition({ ref: board.ref, expectedVersion: board.version, nodeId: "p.c", to: "running" });
  return { boards, ref: board.ref, parent, child, step: () => boards.get(board.ref).nodes.find((one) => one.id === "p.c")! };
}

describe("RECOVER-03 重启对账：查不清哪些 Run 没有终态时什么都不动，记一条让人看得见", () => {
  it("unfinishedRunIds 读不出来 → 尝试仍是 running、节点不动、版本不变，ledgerFailures 多一条 RECOVERY_UNKNOWN", async () => {
    const { boards, ref, version } = await boardWithRunningAttempt();
    const ledgerFailures: AuditEntry[] = [];
    await recoverAttempts({ boards, unfinishedRunIds: "unknown", unknownWrites: none, nowMs: 5, ledgerFailures });
    expect(boards.get(ref).version).toBe(version);
    expect(boards.get(ref).nodes[0]).toMatchObject({ state: "running" });
    expect(boards.get(ref).nodes[0]?.attempts[0]?.state).toBe("running");
    expect(ledgerFailures).toHaveLength(1);
    expect(ledgerFailures[0]).toMatchObject({ kind: "collaboration-attempt-failed", code: "RECOVERY_UNKNOWN" });
  });

  it("读得出来：被截断的 Run 带着结果未知的写（或效果账读不全）→ 待对账；不在没终态的集合里 → settled", async () => {
    for (const ledger of [
      openLedger([{ kind: "external_send", session: "s-1", run: "r-1" }]),
      openLedger([], new Error("the effect ledger could not be read in full")),
    ]) {
      const interrupted = await boardWithRunningAttempt();
      await recoverAttempts({ boards: interrupted.boards, unfinishedRunIds: new Set(["r-1"]), unknownWrites: unknownWritesCheck(ledger, () => []), nowMs: 5, ledgerFailures: [] });
      expect(interrupted.boards.get(interrupted.ref).nodes[0]).toMatchObject({ state: "needs-reconciliation" });
      expect(interrupted.boards.get(interrupted.ref).nodes[0]?.attempts[0]).toMatchObject({ state: "needs-reconciliation", reason: { code: "RUN_INTERRUPTED" }, settledAtMs: 5 });
    }

    const ended = await boardWithRunningAttempt();
    await recoverAttempts({ boards: ended.boards, unfinishedRunIds: new Set(), unknownWrites: none, nowMs: 5, ledgerFailures: [] });
    expect(ended.boards.get(ended.ref).nodes[0]).toMatchObject({ state: "running" });
    expect(ended.boards.get(ended.ref).nodes[0]?.attempts[0]).toMatchObject({ state: "settled" });
  });
});

describe("OM-O10 被截断却没有结果未知的写：不进对账，步骤回 blocked、孩子的步骤交还派出方", () => {
  it("别的会话、别的 Run 的未知写和这一跑的只读都不算；尝试 settled（RUN_INTERRUPTED），节点 blocked，可直接 retry；再跑一次恢复什么都不动", async () => {
    const { boards, ref } = await boardWithRunningAttempt();
    const ledger = openLedger([{ kind: "external_send", session: "s-other", run: "someone-else" }, { kind: "read", session: "s-1", run: "r-1" }]);
    await recoverAttempts({ boards, unfinishedRunIds: new Set(["r-1"]), unknownWrites: unknownWritesCheck(ledger, () => []), nowMs: 5, ledgerFailures: [] });
    const node = boards.get(ref).nodes[0]!;
    expect(node.state).toBe("blocked");
    expect(node.attempts[0]).toMatchObject({ state: "settled", reason: { code: "RUN_INTERRUPTED" }, settledAtMs: 5 });
    const version = boards.get(ref).version;
    await recoverAttempts({ boards, unfinishedRunIds: new Set(["r-1"]), unknownWrites: none, nowMs: 6, ledgerFailures: [] });
    expect(boards.get(ref).version).toBe(version);
    const retried = await boards.retry({ ref, expectedVersion: version, nodeId: "a", note: "", atMs: 7 });
    expect(retried.nodes[0]?.state).toBe("ready");
  });

  it("孩子的步骤：blocked 之后交还派出方（父步骤的负责人）", async () => {
    const { boards, parent, child, step } = await childStepRunning();
    await recoverAttempts({ boards, unfinishedRunIds: new Set(["r-c"]), unknownWrites: none, nowMs: 5, ledgerFailures: [] });
    expect(step()).toMatchObject({ state: "blocked", assignee: parent });
    expect(step().reports.at(-1)).toMatchObject({ handover: { from: child, to: parent } });
  });
});

describe("底线 #3：子树里有结果未知的写，被截断的那一步照旧进对账，不能重试或改派", () => {
  it("uses one view of creator links even if the ledger has many writes and one torn branch", () => {
    const lost = new Set(["other"]);
    let reads = 0;
    const edges = Object.assign(() => { ++reads; return [edge("lost", "branch"), edge("branch", "ancestor")]; },
      { unplaced: () => lost });
    const ledger = openLedger([{ kind: "external_send", session: "lost", run: "r" }, { kind: "destructive", session: "branch", run: "r2" }]);
    const check = unknownWritesCheck(ledger, edges);
    const unrelated = { session: "unrelated", run: "unrelated" };
    expect(check(unrelated)).toBe(false);
    expect(reads).toBe(1);
    expect(unknownWriteSessions(ledger, edges)).toEqual(new Set(["lost", "branch"]));
    expect(reads).toBe(2);
    lost.add("ancestor");
    expect(check(unrelated)).toBe(true);
    expect(unknownWriteSessions(ledger, edges)).toBe("any");
    const readOnly = openLedger([{ kind: "read", session: "lost", run: "r" }]);
    expect(unknownWriteSessions(readOnly, edges)).toEqual(new Set());
    expect(unknownWritesCheck(readOnly, edges)(unrelated)).toBe(false);
    lost.clear();
    expect(check(unrelated)).toBe(false);
    expect(check({ session: "ancestor", run: "else" })).toBe(true);
  });

  it("a separate App write is not a lost child write when creator links cannot be listed", () => {
    const edges = Object.assign(() => [], { unplaced: () => "any" as const });
    const independent = { openEffects: () => [{ proposal: { kind: "external_send" as const } }], effectRecoveryIssue: undefined };
    expect(unknownWritesCheck(independent, edges)({ session: "a", run: "r" })).toBe(false);
    expect(unknownWriteSessions(independent, edges)).toEqual(new Set());
    expect(unknownWriteSessions(openLedger([{ kind: "external_send", session: "a", run: "r" }]), edges)).toBe("any");
    expect(unknownWriteSessions(openLedger([], new Error("unreadable")), edges)).toBe("any");
  });

  it("P→C→G：孙辈 G 有一笔在飞的 external_send，C 的尝试与步骤都进 needs-reconciliation、不交还；兄弟会话的未知写不算", async () => {
    const tree = [edge("C", "P"), edge("G", "C"), edge("S", "P")];
    const grandchild = await childStepRunning();
    await recoverAttempts({ boards: grandchild.boards, unfinishedRunIds: new Set(["r-c"]), nowMs: 5, ledgerFailures: [],
      unknownWrites: unknownWritesCheck(openLedger([{ kind: "external_send", session: "G", run: "r-g" }]), () => tree) });
    expect(grandchild.step()).toMatchObject({ state: "needs-reconciliation", assignee: grandchild.child });
    expect(grandchild.step().attempts[0]).toMatchObject({ state: "needs-reconciliation", reason: { code: "RUN_INTERRUPTED" } });
    await expect(grandchild.boards.retry({ ref: grandchild.ref, expectedVersion: grandchild.boards.get(grandchild.ref).version, nodeId: "p.c", note: "", atMs: 6 })).rejects.toMatchObject({ code: "TASKBOARD_CONFLICT" });

    // A session the model made under C (session-create / session-fork) is part of C's subtree too.
    const linked = await childStepRunning();
    await recoverAttempts({ boards: linked.boards, unfinishedRunIds: new Set(["r-c"]), nowMs: 5, ledgerFailures: [],
      unknownWrites: unknownWritesCheck(openLedger([{ kind: "destructive", session: "M", run: "r-m" }]), () => [...tree, edge("M", "C")]) });
    expect(linked.step().state).toBe("needs-reconciliation");

    const sibling = await childStepRunning();
    await recoverAttempts({ boards: sibling.boards, unfinishedRunIds: new Set(["r-c"]), nowMs: 5, ledgerFailures: [],
      unknownWrites: unknownWritesCheck(openLedger([{ kind: "external_send", session: "S", run: "r-s" }]), () => tree) });
    expect(sibling.step()).toMatchObject({ state: "blocked", assignee: sibling.parent });
  });
});

describe("停放的跑不再等题：按此刻的子树判", () => {
  it("子树里没有未知写 → 步骤 blocked 并交还；孙辈有一笔在飞的写 → 步骤与尝试进 needs-reconciliation、不交还", async () => {
    const tree = [edge("C", "P"), edge("G", "C")];
    for (const [open, expected] of [
      [[], "blocked"],
      [[{ kind: "external_send" as const, session: "G", run: "r-g" }], "needs-reconciliation"],
    ] as const) {
      const { boards, parent, child, step } = await childStepRunning();
      const parked = createParkedRuns();
      parked.byRun.set("r-c", { session: "C", pending: "q-1" });
      await releaseParkedRun({ boards, parked, atMs: 5, unknownWrites: unknownWritesCheck(openLedger(open), () => tree) }, mintRef("run", "r-c"));
      expect(parked.byRun.has("r-c")).toBe(false);
      expect(step().state).toBe(expected);
      expect(step().assignee).toEqual(expected === "blocked" ? parent : child);
      expect(step().attempts[0]).toMatchObject({ state: expected === "blocked" ? "settled" : "needs-reconciliation", reason: { code: "RUN_INTERRUPTED" } });
    }
  });
});

describe("中途崩溃不卡死：收场写到一半断了，下一次恢复照样走完", () => {
  it("尝试那一笔写不下去：节点已 blocked 并交还，尝试还开着；再恢复一次收掉尝试，不重复交还", async () => {
    const { boards, parent, step } = await childStepRunning();
    let failOnce = true;
    const flaky: RunBoard = {
      ...boards,
      settleAttempt: async (input) => {
        if (failOnce) {
          failOnce = false;
          throw createPrologueError("STORAGE_UNAVAILABLE", "the board store went away mid-way");
        }
        return boards.settleAttempt(input);
      },
    };
    const ledgerFailures: AuditEntry[] = [];
    await recoverAttempts({ boards: flaky, unfinishedRunIds: new Set(["r-c"]), unknownWrites: none, nowMs: 5, ledgerFailures });
    expect(ledgerFailures).toEqual([expect.objectContaining({ kind: "collaboration-attempt-failed", code: "STORAGE_UNAVAILABLE" })]);
    expect(step()).toMatchObject({ state: "blocked", assignee: parent });
    expect(step().attempts[0]?.state).toBe("running");

    await recoverAttempts({ boards: flaky, unfinishedRunIds: new Set(["r-c"]), unknownWrites: none, nowMs: 6, ledgerFailures: [] });
    expect(step()).toMatchObject({ state: "blocked", assignee: parent });
    expect(step().attempts[0]).toMatchObject({ state: "settled", reason: { code: "RUN_INTERRUPTED" } });
    expect(step().reports.filter((one) => one.handover !== undefined)).toHaveLength(1);
  });
});

describe("113-7 R4-10：Run 其实已有终态的那一支也看子树、读不全的账按有未知写、两次恢复之间不翻转", () => {
  it.each(["clean", "unknown write", "new owner", "same owner again", "other run", "parked", "unfinished", "no child"] as const)(
    "recovers only a settled child's outstanding handback (%s)", async scenario => {
      const { boards, ref, parent, child, step } = await childStepRunning();
      const attempt = step().attempts[0]!;
      await boards.settleAttempt({ ref, nodeId: "p.c", attemptId: attempt.id, state: "settled", reason: { code: "RUN_CANCELLED" }, atMs: 2 });
      const settled = step().attempts[0]!;
      const subagents = createSubagentRegistry({ newId: () => "next", now: async () => 3, sleep: async () => {} });
      const helper = mintRef("subagent", "helper");
      if (scenario !== "no child") {
        subagents.restore({ handle: {
          ref: helper, key: "c", parent: "P", parentSession: parent, parentRun: mintRef("run", "r-p"),
          session: child, run: scenario === "other run" ? mintRef("run", "r-new") : attempt.run!, state: "cancelled", startedAtMs: 1,
          authority: { board: ref, node: "p.c", generation: attempt.generation },
        } });
      }
      if (scenario === "new owner" || scenario === "same owner again") {
        await boards.handOver({ ref, nodeId: "p.c", from: child, to: parent, note: "taken back", atMs: 3 });
        if (scenario === "same owner again") await boards.handOver({ ref, nodeId: "p.c", from: parent, to: child, note: "new assignment", atMs: 4 });
      }
      const before = boards.get(ref);
      const ledgerFailures: AuditEntry[] = [];
      const recover = () => recoverAttempts({
        boards, subagents, nowMs: 5, ledgerFailures,
        unfinishedRunIds: new Set(scenario === "unfinished" ? ["r-c"] : []),
        parkedRunIds: new Set(scenario === "parked" ? ["r-c"] : []),
        unknownWrites: unknownWritesCheck(openLedger(scenario === "unknown write" ? [{ kind: "external_send", session: "G", run: "r-g" }] : []),
          () => [edge("C", "P"), edge("G", "C")]),
      });
      await recover();
      if (scenario === "clean") {
        expect(step()).toMatchObject({ state: "running", assignee: parent, generation: attempt.generation + 1 });
        expect(subagents.get(helper)?.authority?.generation).toBe(step().generation);
      } else if (scenario === "unknown write") {
        expect(step()).toMatchObject({ state: "needs-reconciliation", assignee: child, generation: attempt.generation });
        await expect(boards.retry({ ref, expectedVersion: boards.get(ref).version, nodeId: "p.c", note: "", atMs: 6 })).rejects.toMatchObject({ code: "TASKBOARD_CONFLICT" });
      } else {
        expect(boards.get(ref)).toEqual(before);
      }
      expect(step().attempts).toEqual([settled]);
      const after = boards.get(ref);
      await recover();
      expect(boards.get(ref)).toEqual(after);
      expect(ledgerFailures).toEqual([]);
    },
  );


  it("终态 Run 的子树里孙辈有一笔未知写：节点与尝试进 needs-reconciliation、不交还，retry 被拒；子树干净时照旧交还、settled", async () => {
    const tree = [edge("C", "P"), edge("G", "C")];
    const held = await childStepRunning();
    // r-c is not in the unfinished set: its terminal reached disk, only the closing write on the board did not.
    await recoverAttempts({ boards: held.boards, unfinishedRunIds: new Set(), nowMs: 5, ledgerFailures: [],
      unknownWrites: unknownWritesCheck(openLedger([{ kind: "external_send", session: "G", run: "r-g" }]), () => tree) });
    expect(held.step()).toMatchObject({ state: "needs-reconciliation", assignee: held.child });
    expect(held.step().attempts[0]).toMatchObject({ state: "needs-reconciliation", reason: { code: "RUN_INTERRUPTED" } });
    await expect(held.boards.retry({ ref: held.ref, expectedVersion: held.boards.get(held.ref).version, nodeId: "p.c", note: "", atMs: 6 })).rejects.toMatchObject({ code: "TASKBOARD_CONFLICT" });

    const clean = await childStepRunning();
    await recoverAttempts({ boards: clean.boards, unfinishedRunIds: new Set(), nowMs: 5, ledgerFailures: [],
      unknownWrites: unknownWritesCheck(openLedger([{ kind: "read", session: "G", run: "r-g" }]), () => tree) });
    expect(clean.step()).toMatchObject({ state: "running", assignee: clean.parent });
    expect(clean.step().attempts[0]).toMatchObject({ state: "settled" });
  });

  it("读不出的效果记录：可能是未知写的那一条在子树里、或说不出归属 → 算有；在别的树里、或记着没派出过 → 不算", () => {
    const tree = [edge("C", "P"), edge("G", "C")];
    const ledger = (rows: readonly { session?: string; unknownOutcome: boolean }[]) => ({
      ...openLedger([]),
      unreadableRecords: () => rows.map((one, i) => ({ kind: "effect" as const, id: `bad-${String(i)}`, ...(one.session === undefined ? {} : { session: one.session }), unknownOutcome: one.unknownOutcome })),
    });
    const check = (rows: readonly { session?: string; unknownOutcome: boolean }[]) => unknownWritesCheck(ledger(rows), () => tree)({ session: "C", run: "r-c" });
    expect(check([{ session: "G", unknownOutcome: true }])).toBe(true);
    expect(check([{ unknownOutcome: true }])).toBe(true);
    expect(check([{ session: "S", unknownOutcome: true }])).toBe(false);
    expect(check([{ session: "G", unknownOutcome: false }])).toBe(false);
  });

  it("会话树那一行坏了（不知道挂在谁底下）：那条会话里的未知写算进每一棵子树；不坏时不算", () => {
    const tree = [edge("C", "P")];
    const open = openLedger([{ kind: "external_send", session: "M", run: "r-m" }]);
    const placed = Object.assign(() => tree, { unplaced: () => new Set<string>() });
    const lost = Object.assign(() => tree, { unplaced: () => new Set(["M"]) });
    const unreadableRow = Object.assign(() => tree, { unplaced: () => "any" as const });
    expect(unknownWritesCheck(open, placed)({ session: "C", run: "r-c" })).toBe(false);
    expect(unknownWritesCheck(open, lost)({ session: "C", run: "r-c" })).toBe(true);
    expect(unknownWritesCheck(open, unreadableRow)({ session: "C", run: "r-c" })).toBe(true);
  });

  it("上一次恢复已把节点转进对账、尝试没收就断了；这一次子树里的未知写已被收口：尝试跟着节点收成 needs-reconciliation，不交还", async () => {
    const { boards, child, step } = await childStepRunning();
    let failOnce = true;
    const flaky: RunBoard = {
      ...boards,
      settleAttempt: async (input) => {
        if (failOnce) {
          failOnce = false;
          throw createPrologueError("STORAGE_UNAVAILABLE", "the board store went away mid-way");
        }
        return boards.settleAttempt(input);
      },
    };
    const tree = [edge("C", "P"), edge("G", "C")];
    await recoverAttempts({ boards: flaky, unfinishedRunIds: new Set(["r-c"]), nowMs: 5, ledgerFailures: [],
      unknownWrites: unknownWritesCheck(openLedger([{ kind: "external_send", session: "G", run: "r-g" }]), () => tree) });
    expect(step().state).toBe("needs-reconciliation");
    expect(step().attempts[0]?.state).toBe("running");
    // Between the two recoveries the App reconciled the grandchild's write: the subtree is clean now.
    await recoverAttempts({ boards: flaky, unfinishedRunIds: new Set(["r-c"]), nowMs: 6, ledgerFailures: [], unknownWrites: none });
    expect(step()).toMatchObject({ state: "needs-reconciliation", assignee: child });
    expect(step().attempts[0]).toMatchObject({ state: "needs-reconciliation", reason: { code: "RUN_INTERRUPTED" } });
    expect(step().reports.filter((one) => one.handover !== undefined)).toHaveLength(0);
  });
});
