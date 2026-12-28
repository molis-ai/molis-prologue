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
import { createConservativeCounter, microCompactObservations } from "../../context/core/index.js";
import { paramsForTarget, type ModelTarget, type UsageReceipt, type WireMessage } from "../../model/core/index.js";
import type { RunBudget } from "./budget.js";
import {
  candidateFromCompactionResult,
  coveredBy,
  toldIn,
  firstUnseen,
  givenOnce,
  windowTokensUsed,
  compactionProjection,
  compactTailCut,
  partitionCompactible,
  recordsToSum,
  toCompactionRecord,
  type AgentHistoryRecord,
} from "./compaction-history.js";
import { prefixSummary } from "./model-dialogue.js";
import { releaseHistory } from "./release-history.js";
import type { AgentLoopInput, PublishCheckpoint } from "./loop-contract.js";
import { hasThinking, type RunThinking } from "./thinking.js";
import { observationLoss, refreshMemoryHistory, refreshObservations } from "./loop-boundary.js";

/**
 * 压一次的结果：`skipped`（没装摘要器、被钩子挡住、没有旧段可压、候选没缩短）、`compacted`、`cancelled`、`failed`。
 * `blocked` 是钩子说了这一次不许压：后面也不许改用「丢掉旧内容」绕过去。`reported`：`compaction-skipped` 已经发过了。
 *
 * `failed.summaryOnly`：坏的只是**这一份摘要**（摘要器抛错、交回无效或超限的结果），原来的历史照样有效、照样可见。
 * 挂载来源撤回、记忆复核被拒、记忆投影刷新失败不算：那时原来的历史本身就不能再发，谁也不许拿它接着跑（`C-09`）。
 */
export type CompactOnceResult =
  | { readonly status: "referenced"; readonly reported?: true }
  | { readonly status: "skipped"; readonly blocked?: true; readonly reported?: true }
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

function putReferences(history: AgentHistoryRecord[], projected: readonly AgentHistoryRecord[]): boolean {
  let changed = false;
  for (const [i, item] of projected.entries()) {
    if (item.text === history[i]?.text) continue;
    history[i] = item;
    changed = true;
  }
  return changed;
}

/** 从哪一条起模型还没用上：没送过的；或者送过一次，那一次回答空了、写到一半断了、被人打断，还要照着原文重来的。 */
function unusedFrom(history: readonly AgentHistoryRecord[]): number {
  const unseen = firstUnseen(history), lastStep = history.findLastIndex(row => row.kind === "assistant-tools");
  return lastStep >= 0 && history.some((row, at) => at > lastStep && row[givenOnce]) ? Math.min(unseen, lastStep) : unseen;
}

/**
 * 上次整理时原样留给模型先看一次的那几条，用过了就换成引用：不等再攒够一次整理，也不为它们再写一份摘要。只换那几条，之后来的照旧等下一次整理。
 * 还没到整理的线就先不换：换了，跟在后面的思考就不能再送回去。
 */
export function nameWhatWasUsed({ state, history, visibleTokens, threshold }: {
  readonly state: { compactedContextTokens: number; compactionEpoch: number };
  readonly history: AgentHistoryRecord[];
  readonly visibleTokens: () => number;
  readonly threshold: number;
}): void {
  const unused = unusedFrom(history);
  if (!history.some((row, at) => at < unused && row[givenOnce])) return;
  const before = visibleTokens();
  if (before < threshold) return;
  const named = compactionProjection(history);
  if (!putReferences(history, history.map((row, at) => at < unused && row[givenOnce] ? named[at]! : row))) return;
  state.compactionEpoch += 1;
  // 上次整理完有多长，是连它们一起算的：换掉省下多少，就从那里减多少。
  const after = state.compactedContextTokens - (before - visibleTokens());
  state.compactedContextTokens = after < threshold ? 0 : after;
}

/** Freeze the current source partition only after hooks and memory retirement. */
async function prepareCompaction(
  input: AgentLoopInput,
  history: AgentHistoryRecord[],
  budget: RunBudget,
  needsReconcile: () => boolean,
  windowTokens: number,
  observed: boolean,
  onHistoryRewritten: () => void,
  refreshThinking: () => Promise<void>,
  fits: (rows: readonly AgentHistoryRecord[]) => boolean,
) {
  const cancelled = () =>
    input.run.isCancelled() ||
    input.guards.control.shouldStop() ||
    input.run.signal?.aborted === true ||
    needsReconcile();
  const before = await input.guards.fireCompaction?.("before");
  if (before?.blocked === true) return { status: "skipped", blocked: true } as const;
  try {
    if (await refreshObservations(input, history)) onHistoryRewritten();
    if (await refreshMemoryHistory(input, history)) onHistoryRewritten();
    await refreshThinking();
  } catch (error) {
    return cancelled() ? { status: "cancelled" } as const : { status: "failed", error: errorFromUnknown(error), summaryOnly: false } as const;
  }
  if (cancelled()) return { status: "cancelled" } as const;
  // What came since the last request is given as it is, and named only once the model has had it. Not where that would leave the answer no room.
  const named = compactionProjection(history), unused = unusedFrom(history);
  const given = named.some((row, at) => at >= unused && row.text !== history[at]!.text) ? compactionProjection(history, 0, unused) : named;
  const projected = given === named || fits(given) ? given : named;
  // A single large round can have an addressable result but no older rounds.
  // Publish only the reversible observation projection, never a partial summary.
  const referenced = putReferences(history, projected);
  if (referenced) onHistoryRewritten();
  for (const [at, row] of projected.entries()) if (row.text !== named[at]!.text) for (const one of [row, history[at]!]) Object.assign(one, { [givenOnce]: true });
  const unchanged = { status: referenced ? "referenced" : "skipped" } as const;
  // What goes into a summary is chosen as if all were named: a long result nobody has read yet pushes nothing earlier out.
  // Once they had to be named after all, the last step holds nothing back any more.
  const cut = Math.min(projected === named ? firstUnseen(history) : unused, compactTailCut(named, windowTokens, input.guards.keepTailRatio,
    input.guards.tokenCounter, input.guards.compactAboveTokens, observed) ?? 0);
  if (cut < 1) return unchanged;
  // Preserve complete tool batches and protected records in the current partition.
  const partitioned = partitionCompactible({ history: projected, cut });
  if (partitioned.older.length < 1) return unchanged;
  if (cancelled()) return { status: "cancelled" } as const;
  input.run.usage.assertCanDispatch();
  budget.assertCanDispatch(await input.run.now());
  return { status: "ready", cut, partitioned, projected, unchanged } as const;
}

type CompactionParts = Parameters<typeof createCompactOnce>[0];
/** 没说回答最多写多长时，给它留窗口的这么多。 */
const ANSWER_ROOM = 1 / 4;

/** 换成这段历史之后，下一次请求放不放得下 `limit`。算的是真正送上线的那一份。 */
function fitsIn({ input, prefix }: Pick<CompactionParts, "input" | "prefix">, limit: number) {
  return (rows: readonly AgentHistoryRecord[]): boolean => {
    const sent = input.guards.microCompaction ? microCompactObservations(rows, input.guards.microCompaction) : rows;
    return windowTokensUsed(prefix(), sent, input.recipe.toolSpecs(), input.guards.tokenCounter) <= limit;
  };
}

/**
 * 造出「丢掉旧内容」那一步：不调模型，见 `release-history.ts`。
 *
 * 只在 App 装了摘要器、又没说压不成就停（`continueWhenCompactionFails: false`）时做；没装的话，放不下照旧是一次明确的失败。
 * 收过的位置照样存下来：下一跑看到的和这一跑收完之后看到的一样，不用先把整段历史再压一遍。存不下不妨碍这一跑接着做。
 */
export function createRelease(parts: CompactionParts): (limit?: number) => Promise<"released" | "kept" | "cancelled"> {
  const { input, state, history, windowTokens, needsReconcile, visibleTokens, publish } = parts;
  const halted = (): boolean => input.run.isCancelled() || input.guards.control.shouldStop() || input.run.signal?.aborted === true || needsReconcile();
  return async (limit) => {
    if (input.guards.compactor === undefined || input.guards.continueWhenCompactionFails === false) return "kept";
    if (halted()) return "cancelled";
    const next = releaseHistory({ history, fits: fitsIn(parts, limit ?? windowTokens), windowTokens, keepTailRatio: input.guards.keepTailRatio,
      counter: input.guards.tokenCounter, threshold: input.guards.compactAboveTokens, observed: limit !== undefined });
    if (next === undefined) return "kept";
    const covered = coveredBy(history, next.history);
    if (publish) {
      const snapshots = next.history.filter(record => record.snapshot);
      try {
        await publish({ covered, told: toldIn(next.history), released: true, parts: snapshots.map(record => record.snapshot!.part),
          sources: [...new Set(snapshots.flatMap(record => record.observationIds ?? []))],
          volatile: snapshots.some(record => record.memory || record.skillAccess) }, () => {
          if (halted()) throw createPrologueError("CANCELLED", "The checkpoint is no longer current.");
        });
      } catch (error) {
        if (halted()) return "cancelled";
        if (errorFromUnknown(error).code === "SOURCE_REVISION_REVOKED") throw error;
      }
    }
    if (halted()) return "cancelled";
    input.run.assertCurrent?.();
    history.splice(0, history.length, ...next.history);
    state.compactionEpoch += 1;
    const after = visibleTokens();
    state.compactedContextTokens = after < (input.guards.compactAboveTokens ?? windowTokens) ? 0 : after;
    input.run.emit({ type: "compacted", replaced: covered.length, withoutSummary: true });
    await input.guards.fireCompaction?.("after");
    return "released";
  };
}

/** 造出「压一次」那一步。需要的几样都显式传进来；压缩水位（`compactedContextTokens`）是它和发出前检查共用的一格。 */
export function createCompactOnce(parts: {
  readonly publish?: PublishCheckpoint | undefined;
  readonly input: AgentLoopInput;
  readonly state: { compactedContextTokens: number; compactionEpoch: number;
    currentTarget: ModelTarget; lastDispatch: import("./model-dialogue.js").PreviousDispatch | undefined };
  readonly history: AgentHistoryRecord[];
  readonly budget: RunBudget;
  readonly windowTokens: number;
  readonly needsReconcile: () => boolean;
  readonly prefix: () => readonly WireMessage[];
  readonly visibleTokens: () => number;
  readonly thinking: RunThinking | undefined;
  readonly refreshThinking: () => Promise<void>;
}): (observed?: boolean, refused?: boolean) => Promise<CompactOnceResult> {
  const {
    input, state, history, budget, windowTokens, needsReconcile, prefix, visibleTokens, publish, thinking, refreshThinking,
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
   *
   * `observed`：按现在这段历史有多长留尾，不按窗口。对方说放不下（窗口的数不可信）、人点了「现在就整理」
   * （窗口还很空，按窗口留尾就什么也不动）时用它。
   * `refused`：刚发出去的那一份对方说放不下，里面有模型还没看过的结果，也一样换成引用。
   */
  const compactOnce = async (observed = false, refused = false): Promise<CompactOnceResult> => {
    const summaryLimit = input.guards.maxSummaryBytes === undefined ? {} : { maxSummaryBytes: input.guards.maxSummaryBytes };
    const compactor = input.guards.compactor;
    if (compactor === undefined) {
      return { status: "skipped" };
    }
    const prepared = await prepareCompaction(input, history, budget, needsReconcile, windowTokens, observed, () => {
      state.compactionEpoch += 1;
    }, refreshThinking, rows => {
      if (refused) return false;
      const answer = paramsForTarget(input.recipe.start, state.currentTarget).maxOutputTokens ?? Math.ceil(windowTokens * ANSWER_ROOM);
      return fitsIn(parts, windowTokens - answer)(rows);
    });
    if (prepared.status !== "ready") return prepared;
    const { cut, partitioned } = prepared;
    const olderView = recordsToSum(partitioned.older, input.guards.maxOriginChars);
    const retainedView = partitioned.retained.map(record => toCompactionRecord(record, input.guards.maxOriginChars));

    const local = new AbortController();
    const signal = input.run.signal ? AbortSignal.any([input.run.signal, local.signal]) : local.signal;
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
      if (next.status === "cancelled") local.abort();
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

    const pass = new AbortController();
    const passSignal = AbortSignal.any([signal, pass.signal]);
    const references = prepared.projected.filter(record => record.resourceRef || record.skillAccess || record.observationIds?.length);
    // Skill-bearing history cannot use prefix replay. Only the records
    // actually shared with the compactor can contribute to its new summary.
    // Keep the separate full-history check at dispatch and publication.
    const summarized = [...partitioned.older, ...partitioned.retained];
    // The summary is good for as long as what it was made from. Asked for on top of the last request, that is the whole request.
    let sawRequest = false;
    // The reasoning in that request may quote anything it was ever shown, also what this window no longer names.
    const quoting = prepared.projected.some(hasThinking) ? thinking : undefined;
    const quotable = quoting ? quoting.quotable((await input.run.now()).wallTimeMs) : [];
    const madeFrom = (): readonly string[] => [...new Set([...(sawRequest ? prepared.projected : summarized).flatMap(record => record.observationIds ?? []),
      ...(sawRequest ? quotable ?? [] : [])])];
    const skillChecks = [...new Set(summarized.flatMap(record => record.skillAccess ? [record.skillAccess] : []))];
    const skillAccess = skillChecks.length === 0 ? undefined
      : skillChecks.length === 1 ? skillChecks[0] : () => skillChecks.every(current => current());
    const hasReferences = references.length > 0;
    const memory = summarized.filter(record => record.memory !== undefined);
    let lostSource = false;
    const assertSources = async () => {
      if (passSignal.aborted) throw createPrologueError("CANCELLED", "The summary has ended.");
      const checkMemory = memory.length ? await input.guards.checkMemory?.(
        memory.map(({ text, memory }) => ({ text, ...(memory && { memory }) })),
      ) : undefined;
      const now = await input.run.now();
      const current = () => {
        if (passSignal.aborted || halted()) throw createPrologueError("CANCELLED", "The summary has ended.");
        input.run.assertCurrent?.();
        input.run.usage.assertCanDispatch();
        budget.assertCanDispatch(now);
        checkMemory?.();
        if (references.some(record => observationLoss(input, record, now.wallTimeMs))) {
          lostSource = true;
          throw createPrologueError("RESOURCE_NOT_PUBLISHED", "An observation was withdrawn during compaction.");
        }
        // A text lent to this Run alone has no row that says so. It is in that request all the same.
        try { input.work.bindAttachments([], now.wallTimeMs); } catch (error) { lostSource = true; throw error; }
      };
      current();
      return current;
    };
    const work = Promise.resolve()
      .then(async () => {
        if (settled !== undefined || halted()) return;
        try {
          input.run.assertCurrent?.();
        } catch (error) {
          accessDenied = true;
          throw error;
        }
        const preparation = await input.guards.beforeCompaction?.(signal);
        if (settled !== undefined || halted()) return;
        try {
          input.run.emit({ type: "compaction-started", ...(preparation && { preparation }) });
          // App 准备的那几秒里记忆变了：先从历史里拿掉，这一次不写摘要。没权限了照旧抛出。
          if (input.guards.beforeCompaction && await refreshMemoryHistory(input, history)) {
            state.compactionEpoch += 1;
            settle({ status: "skipped" });
            return;
          }
          await assertSources();
        } catch (error) {
          accessDenied = true;
          throw error;
        }
        if (settled !== undefined || halted()) return;
        const counter = input.guards.tokenCounter ?? createConservativeCounter();
        // Asked again right before that request goes out. Something was taken back since: it is not sent, and a summary is written the
        // cold way, from rows without any reasoning.
        let quoteLost = false;
        const assertQuoted = async () => {
          const sources = await assertSources();
          const nowMs = quoting ? (await input.run.now()).wallTimeMs : 0;
          const current = () => {
            sources();
            if (!quoting?.lost(nowMs)) return;
            quoteLost = true;
            throw createPrologueError("RESOURCE_NOT_PUBLISHED", "Something the reasoning may quote was withdrawn before the summary.");
          };
          current();
          return current;
        };
        const request = quotable === undefined ? undefined : prefixSummary(input, state, prepared.projected, prefix(), windowTokens, passSignal, usage.report, assertQuoted);
        let outstanding: Promise<string | undefined> | undefined;
        const summarizeWithPrefix: typeof request = request && (args => {
          if (passSignal.aborted || outstanding) return Promise.resolve(undefined);
          outstanding = request(args).then(summary => { sawRequest ||= summary !== undefined; return summary; },
            (error: unknown) => { if (quoteLost) return undefined; throw error; });
          void outstanding.catch(() => undefined);
          return outstanding;
        });
        try {
          return await compactor({
            ...(summarizeWithPrefix && { summarizeWithPrefix }),
            ...summaryLimit,
            older: olderView,
            fitsWindow: (system, user) => counter.count(`${system}\n${user}`).tokens <= windowTokens,
            assertSources,
            reportUsage: usage.report,
            signal: passSignal,
            ...(partitioned.instructions.length < 1 ? {} : { instructions: partitioned.instructions }),
            ...(retainedView.length < 1 ? {} : { retained: retainedView }),
          });
        } finally {
          // A plugin can return an inline snapshot without awaiting the child it started.
          // Close the capability first, then wait for that child's actual charges.
          pass.abort();
          await outstanding?.catch(() => undefined);
        }
      })
      .then(async (raw) => {
        if (lostSource || (hasReferences && await refreshObservations(input, [...prepared.projected]))) {
          settle({ status: "skipped" });
          return;
        }
        if (settled !== undefined) return;
        if (halted()) { settle({ status: "cancelled" }); return; }
        input.run.assertCurrent?.();
        const built = candidateFromCompactionResult({
          history: prepared.projected,
          prefix: prefix(),
          cut,
          older: partitioned.older,
          olderIndexes: partitioned.olderIndexes,
          tools: input.recipe.toolSpecs(),
          windowTokens,
          maxOriginChars: input.guards.maxOriginChars,
          ...summaryLimit,
          raw,
          counter: input.guards.tokenCounter,
          ...(input.guards.continueWhenCompactionFails !== false && { release: rows => releaseHistory({ history: rows, fits: fitsIn(parts, windowTokens),
            windowTokens, keepTailRatio: input.guards.keepTailRatio, counter: input.guards.tokenCounter, threshold: input.guards.compactAboveTokens })?.history }),
        });
        if (built.kind === "skip") { settle({ status: "skipped" }); return; }
        const sources = madeFrom();
        if (publish) {
          const lastCheck = hasReferences || sources.length > 0 ? (await input.run.now()).wallTimeMs : 0;
          const parts = built.history.flatMap(record => record.snapshot ? [record.snapshot.part] : []);
          const covered = coveredBy(prepared.projected, built.history);
          await publish({ parts, covered, told: toldIn(built.history), sources, ...(built.history.some(record => record.released) && { released: true as const }), volatile: memory.length > 0 || skillAccess !== undefined }, () => {
            if (input.work.canUseObservation && sources.some(id => !input.work.canUseObservation!(id, lastCheck))) {
              lostSource = true;
              throw createPrologueError("RESOURCE_NOT_PUBLISHED", "An observation was withdrawn before the checkpoint commit.");
            }
            if (settled || halted()) throw createPrologueError("CANCELLED", "The checkpoint is no longer current.");
          });
          if (halted()) { settle({ status: "cancelled" }); return; }
        }
        candidate = sources.length || skillAccess
          ? { ...built, history: built.history.map(record => record.snapshot
              ? { ...record, ...(sources.length && { observationIds: sources }), ...(skillAccess && { skillAccess }) }
              : record) }
          : built;
        settle({ status: "compacted" });
      })
      .catch((error: unknown) => {
        if (settled !== undefined) return;
        if (halted()) { settle({ status: "cancelled" }); return; }
        if (lostSource) { settle({ status: "skipped" }); return; }
        const failure = errorFromUnknown(error);
        settle({ status: "failed", error: failure, summaryOnly: !accessDenied && failure.code !== "SOURCE_REVISION_REVOKED" });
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
      return { ...prepared.unchanged, reported: true };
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

    input.run.assertCurrent?.();
    history.length = 0;
    history.push(...candidate.history);
    state.compactionEpoch += 1;
    const after = visibleTokens();
    state.compactedContextTokens = after < (input.guards.compactAboveTokens ?? windowTokens) ? 0 : after;
    input.run.emit({ type: "compacted", replaced: candidate.replaced, usageRecorded: usage.recorded });
    await input.guards.fireCompaction?.("after");
    return { status: "compacted" };
  };

  return compactOnce;
}
