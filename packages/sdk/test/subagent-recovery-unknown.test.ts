import { describe, expect, it } from "vitest";
import { recoverSubagents } from "../src/orchestration/core/subagent-recovery.js";
import { mintRef } from "../src/kernel/core/index.js";

/** 盘上那一行长什么样。字段名跟着 `StoredSubagent` 走。 */
const row = {
  key: "child-1",
  ref: "sub-1",
  parent: "run-parent",
  sessionId: "sess-child",
  sessionRevision: 1,
  runId: "run-child",
  runRevision: 1,
  state: "running",
  instruction: "do one thing",
} as unknown as Parameters<typeof recoverSubagents>[0]["rows"][number];

/** 一条回放得出「跑完了」的子会话。**空集那一路要走到这儿才算数。** */
const finishedChild = {
  ref: mintRef("session", "sess-child", 1),
  replay: async () => [
    { type: "text-delta", text: "did it" },
    { type: "completed" },
  ],
};

/**
 * **「那本账读不出来」和「那本账是空的」是两件事。**
 *
 * 空集说的是「Run 都走完了」；读不出来时那句话谁也不知道对不对。混成
 * 一个值，一次索引损坏就会把**还在跑的子任务全部判成已完成**——而它们
 * 的结果没人对过账。
 */
describe("读不出未完成 Run 那本账时", () => {
  async function recoverWith(unfinishedRunIds: ReadonlySet<string> | "unknown") {
    const restored: { state: string }[] = [];
    await recoverSubagents({
      rows: [row],
      restore: (entry: { handle: { state: string } }) => {
        restored.push({ state: entry.handle.state });
      },
      openSession: async () => finishedChild,
      unfinishedRunIds,
      maxSummaryChars: 200,
    } as unknown as Parameters<typeof recoverSubagents>[0]);
    return restored;
  }

  it("**每一笔都落到对账上**，不当成已完成", async () => {
    expect(await recoverWith("unknown")).toEqual([{ state: "reconcile-required" }]);
  });

  it("**真的空集就接着往下查，查得出「跑完了」**", async () => {
    /*
     * 这一条是上面那条的对照，两条一起才说得清「分得开」：账真的读出来
     * 了而且是空的，那一行接着回放，回放说跑完了就是跑完了。
     *
     * 少了这一条，上面那条是句空话——把 `unknown` 当成空集处理，两条
     * 都会是 `reconcile-required`，谁也看不出差别。
     */
    expect(await recoverWith(new Set<string>())).toEqual([{ state: "completed" }]);
  });

  it("**账上写着它还没走完，照旧落对账**", async () => {
    expect(await recoverWith(new Set(["run-child"]))).toEqual([{ state: "reconcile-required" }]);
  });
});
