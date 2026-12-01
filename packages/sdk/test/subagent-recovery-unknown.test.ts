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
 * 空集说的是「Run 都走完了」；读不出来时那句话谁也不知道对不对，所以每一行去回放它自己那一跑：回放说跑完了就是跑完了，
 * 没有终态就是被截断。被截断的孩子不会自己复活：效果账读全了就收成失败（`RUN_INTERRUPTED`），子树里有没有未知写由
 * 登记表投影现查（113-7 `OM-O02`）；效果账读不全时说不清，照旧落对账。
 */
describe("读不出未完成 Run 那本账时", () => {
  async function recoverWith(
    unfinishedRunIds: ReadonlySet<string> | "unknown",
    options: { readonly effectsReadable?: boolean; readonly child?: unknown; readonly state?: string; readonly summaries?: string[] } = {},
  ) {
    const restored: { state: string; error?: string }[] = [];
    await recoverSubagents({
      rows: [{ ...row, state: options.state ?? row.state }],
      restore: (entry: { handle: { state: string }; report?: { summary: string; error?: { code: string } } }) => {
        if (entry.report !== undefined) options.summaries?.push(entry.report.summary);
        restored.push({ state: entry.handle.state, ...(entry.report?.error === undefined ? {} : { error: entry.report.error.code }) });
      },
      openSession: async () => ("child" in options ? options.child : finishedChild),
      unfinishedRunIds,
      effectsReadable: options.effectsReadable ?? true,
      maxSummaryChars: 400,
    } as unknown as Parameters<typeof recoverSubagents>[0]);
    return restored;
  }

  it("收成失败的回报只说结果读不出来、可能做了一部分，不叫父亲无条件重派（L6）", async () => {
    const summaries: string[] = [];
    expect(await recoverWith(new Set(["run-child"]), { summaries })).toEqual([{ state: "failed", error: "RUN_INTERRUPTED" }]);
    expect(summaries).toHaveLength(1);
    expect(summaries[0]).toContain("outcome could not be read");
    expect(summaries[0]).toContain("may have done part of the work");
    expect(summaries[0]).not.toMatch(/dispatch the work again/u);
  });

  it("**读不出来就回放它自己那一跑**：回放说跑完了就是跑完了，不当成空集也不一律落对账", async () => {
    expect(await recoverWith("unknown")).toEqual([{ state: "completed" }]);
  });

  it("**真的空集就接着往下查，查得出「跑完了」**", async () => {
    expect(await recoverWith(new Set<string>())).toEqual([{ state: "completed" }]);
  });

  it("**账上写着它还没走完**：效果账读全了收成失败（RUN_INTERRUPTED），读不全照旧落对账", async () => {
    expect(await recoverWith(new Set(["run-child"]))).toEqual([{ state: "failed", error: "RUN_INTERRUPTED" }]);
    expect(await recoverWith(new Set(["run-child"]), { effectsReadable: false })).toEqual([{ state: "reconcile-required" }]);
  });

  it("**子会话已经不在**：没记下终态的收成失败，不永远挡着父会话；记下了终态的照它的终态收，不重放", async () => {
    expect(await recoverWith(new Set<string>(), { child: undefined })).toEqual([{ state: "failed", error: "RUN_INTERRUPTED" }]);
    expect(await recoverWith(new Set<string>(), { child: undefined, state: "completed" })).toEqual([{ state: "completed" }]);
    expect(await recoverWith(new Set<string>(), { child: undefined, effectsReadable: false })).toEqual([{ state: "reconcile-required" }]);
  });
});
