/**
 * **压缩一次**：把模型看见的旧段收成一份摘要或原文摘录，原子换上。
 *
 * 事件账不删，压的是下一次请求的前缀；失败或取消保留原历史、不再派出模型请求。发出前超预算时（`loop-model-call.ts`
 * 的 `prepareModelCall`）和对方明确报窗口溢出时（`callModel`）各走一次这里。
 */

import {
  createPrologueError,
  errorFromUnknown,
  type PrologueError,
} from "../../kernel/core/index.js";
import type { UsageReceipt, WireMessage } from "../../model/core/index.js";
import type { RunBudget } from "./budget.js";
import {
  candidateFromCompactionResult,
  compactTailCut,
  partitionCompactible,
  toCompactionRecord,
  type AgentHistoryRecord,
} from "./compaction-history.js";
import type { AgentLoopInput } from "./loop-contract.js";
import { refreshMemoryHistory } from "./loop-boundary.js";

/**
 * 压一次的结果：`skipped`（没装摘要器、被钩子挡住、没有旧段可压、候选没缩短）、`compacted`、`cancelled`、`failed`。
 *
 * `failed.summaryOnly`：坏的只是**这一份摘要**（摘要器抛错、交回无效或超限的结果），原来的历史照样有效、照样可见。
 * 记忆复核被拒、记忆投影刷新失败不算：那时原来的历史本身就不能再发，谁也不许拿它接着跑（`C-09`）。
 */
export type CompactOnceResult =
  | { readonly status: "skipped" }
  | { readonly status: "compacted" }
  | { readonly status: "cancelled" }
  | { readonly status: "failed"; readonly error: PrologueError; readonly summaryOnly: boolean };

/** Attribute finalized child calls once, without recharging the Runtime usage owner. */
function compactionUsage(
  input: AgentLoopInput,
  budget: RunBudget,
  calls: Set<string>,
  active: () => boolean,
) {
  let recorded = false;
  let saved: Promise<void> = Promise.resolve();
  return {
    get recorded() { return recorded; },
    get saved() { return saved; },
    async report({ callId, receipt }: { readonly callId: string; readonly receipt: UsageReceipt }) {
      if (!active()) return;
      recorded = true;
      if (calls.has(callId)) return saved;
      calls.add(callId);
      // The child model Run already wrote Runtime usage. Attribute only to this Run.
      budget.record(receipt);
      input.run.emit({ type: "compaction-usage-recorded", callId, receipt });
      saved = input.run.flushProgress?.() ?? Promise.resolve();
      await saved;
    },
  };
}

/** Freeze the current source partition only after hooks and memory retirement. */
async function prepareCompaction(
  input: AgentLoopInput,
  history: AgentHistoryRecord[],
  budget: RunBudget,
  needsReconcile: () => boolean,
  onHistoryRewritten: () => void,
) {
  const cancelled = () =>
    input.run.isCancelled() ||
    input.guards.control.shouldStop() ||
    input.run.signal?.aborted === true ||
    needsReconcile();
  const before = await input.guards.fireCompaction?.("before");
  if (before?.blocked === true) return { status: "skipped" } as const;
  try {
    if (await refreshMemoryHistory(input, history)) onHistoryRewritten();
  } catch (error) {
    return cancelled() ? { status: "cancelled" } as const : { status: "failed", error: errorFromUnknown(error), summaryOnly: false } as const;
  }
  const cut = compactTailCut(history);
  if (cut === undefined) return { status: "skipped" } as const;
  // Preserve complete tool batches and protected records in the current partition.
  const partitioned = partitionCompactible({ history, cut });
  if (partitioned.older.length < 1) return { status: "skipped" } as const;
  if (cancelled()) return { status: "cancelled" } as const;
  input.run.usage.assertCanDispatch();
  budget.assertCanDispatch(await input.run.now());
  input.run.emit({ type: "compaction-started" });
  return { status: "ready", cut, partitioned } as const;
}

/** 造出「压一次」那一步。需要的几样都显式传进来；压缩水位（`compactedContextTokens`）是它和发出前检查共用的一格。 */
export function createCompactOnce(parts: {
  readonly input: AgentLoopInput;
  readonly state: { compactedContextTokens: number; compactionEpoch: number };
  readonly history: AgentHistoryRecord[];
  readonly budget: RunBudget;
  readonly windowTokens: number;
  readonly needsReconcile: () => boolean;
  readonly prefix: () => readonly WireMessage[];
  readonly visibleTokens: () => number;
}): () => Promise<CompactOnceResult> {
  const {
    input, state, history, budget, windowTokens, needsReconcile, prefix, visibleTokens,
  } = parts;
  const compactionUsageCalls = new Set<string>();
  /**
   * 把模型看见的旧段收成一份摘要或原文摘录。
   *
   * **事件账不删**：压的是下一次请求的前缀，不是历史。已经发出去的
   * 事件、已经落账的工具结果，一条都不动——那是审计。
   *
   * 只有成功、未取消、通过校验且真正缩短可见正文的候选才会原子替换。
   * 失败或取消保留原 history，不再派出模型请求。
   */
  const compactOnce = async (): Promise<CompactOnceResult> => {
    const compactor = input.guards.compactor;
    if (compactor === undefined) {
      return { status: "skipped" };
    }
    const prepared = await prepareCompaction(input, history, budget, needsReconcile, () => {
      state.compactionEpoch += 1;
    });
    if (prepared.status !== "ready") return prepared;
    const { cut, partitioned } = prepared;
    const olderView = partitioned.older.map(toCompactionRecord);
    const retainedView = partitioned.retained.map(toCompactionRecord);

    const signal = input.run.signal;
    const halted = () =>
      input.run.isCancelled() ||
      input.guards.control.shouldStop() ||
      signal?.aborted === true ||
      needsReconcile();
    let settled: CompactOnceResult | undefined;
    // 记忆复核被拒：原来的历史也不能再发，不算「只是摘要坏了」。
    let accessDenied = false;
    const usage = compactionUsage(input, budget, compactionUsageCalls, () => settled === undefined && !halted());
    let candidate: Extract<ReturnType<typeof candidateFromCompactionResult>, { kind: "next" }> | undefined;
    let wake: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => { wake = resolve; });
    const settle = (next: CompactOnceResult): void => {
      if (settled !== undefined) return;
      settled = next;
      wake();
    };
    const onAbort = (): void => settle({ status: "cancelled" });
    const stopReconcileWatch = input.guards.control.subscribe(() => {
      if (needsReconcile() || input.guards.control.shouldStop()) settle({ status: "cancelled" });
    });
    if (signal !== undefined) {
      signal.addEventListener("abort", onAbort);
      if (signal.aborted) settle({ status: "cancelled" });
    }
    if (halted()) settle({ status: "cancelled" });

    const work = Promise.resolve()
      .then(async () => {
        try {
          await input.guards.checkMemory?.([...partitioned.older, ...partitioned.retained].map((record) => ({
            text: record.text, ...(record.memory === undefined ? {} : { memory: record.memory }),
          })));
        } catch (error) {
          accessDenied = true;
          throw error;
        }
        if (settled !== undefined || halted()) return;
        return compactor({
          older: olderView,
          reportUsage: usage.report,
          ...(signal === undefined ? {} : { signal }),
          ...(partitioned.instructions.length < 1 ? {} : { instructions: partitioned.instructions }),
          ...(retainedView.length < 1 ? {} : { retained: retainedView }),
        });
      })
      .then((raw) => {
        if (settled !== undefined) return;
        if (halted()) { settle({ status: "cancelled" }); return; }
        const built = candidateFromCompactionResult({
          history,
          prefix: prefix(),
          cut,
          older: partitioned.older,
          olderIndexes: partitioned.olderIndexes,
          tools: input.recipe.toolSpecs(),
          windowTokens,
          raw,
          counter: input.guards.tokenCounter,
        });
        if (built.kind === "skip") { settle({ status: "skipped" }); return; }
        candidate = built;
        settle({ status: "compacted" });
      })
      .catch((error: unknown) => {
        if (settled !== undefined) return;
        if (halted()) { settle({ status: "cancelled" }); return; }
        settle({ status: "failed", error: errorFromUnknown(error), summaryOnly: !accessDenied });
      });

    await gate;
    signal?.removeEventListener("abort", onAbort);
    stopReconcileWatch();
    await usage.saved;
    void work;

    if (settled?.status === "cancelled") {
      input.run.emit({ type: "compaction-cancelled" });
      return { status: "cancelled" };
    }
    if (settled?.status === "skipped") {
      state.compactedContextTokens = visibleTokens();
      input.run.emit({ type: "compaction-skipped", usageRecorded: usage.recorded });
      return { status: "skipped" };
    }
    if (settled?.status !== "compacted" || candidate === undefined) {
      const error =
        settled?.status === "failed"
          ? settled.error
          : createPrologueError("CONTEXT_COMPACTION_INVALID", "Compaction failed; the old prefix is still in force.");
      input.run.emit({ type: "compaction-failed", error });
      return { status: "failed", error, summaryOnly: settled?.status === "failed" ? settled.summaryOnly : true };
    }

    if (halted()) {
      input.run.emit({ type: "compaction-cancelled" });
      return { status: "cancelled" };
    }

    history.length = 0;
    history.push(...candidate.history);
    state.compactionEpoch += 1;
    state.compactedContextTokens = visibleTokens();
    input.run.emit({ type: "compacted", replaced: candidate.replaced, usageRecorded: usage.recorded });
    await input.guards.fireCompaction?.("after");
    return { status: "compacted" };
  };

  return compactOnce;
}
