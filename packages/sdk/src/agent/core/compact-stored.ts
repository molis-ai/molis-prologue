/**
 * **停着的会话，现在就整理。** 和跑中装满时同一套规则、同一个摘要器；这里没有循环，历史从事件账来。
 *
 * 只读历史、只写检查点：不开 Run，不往会话里加一句话。下一跑从整理好的地方开始。
 */

import { createPrologueError } from "../../kernel/core/index.js";
import {
  createConservativeCounter,
  type ContextCompactor,
  type RecordedConversation,
  type TokenCounter,
} from "../../context/core/index.js";
import type { UsageReceipt } from "../../model/core/index.js";
import {
  candidateFromCompactionResult,
  compactionProjection,
  compactTailCut,
  coveredBy,
  modelVisibleUtf8Bytes,
  madeFrom,
  partsIn,
  openingToHistory,
  partitionCompactible,
  settleCandidate,
  toCompactionRecord,
  toldIn,
  type AgentOpeningMessage,
} from "./compaction-history.js";
import { observationLoss, refreshObservations, type ObservationScope } from "./loop-boundary.js";
import type { PublishCheckpoint } from "./loop-contract.js";
import { behindStretches, compactInSegments, withBesides } from "./segmented-compaction.js";

export type SessionCompaction =
  | { readonly status: "compacted"; readonly replaced: number; readonly usage: readonly UsageReceipt[] }
  /** Nothing older than the newest step was left to reduce, or the summary came out no shorter. */
  | { readonly status: "skipped"; readonly usage: readonly UsageReceipt[] };

export async function compactStoredHistory(input: {
  readonly opening: readonly AgentOpeningMessage[];
  readonly compactor: ContextCompactor;
  /** Without it a whole snapshot is written: the ledger holds more than the model may be shown. */
  readonly recorded?: () => Promise<RecordedConversation>;
  readonly publish: PublishCheckpoint;
  readonly observations: ObservationScope;
  /** Throws once this may no longer be done: cancelled, or the session is running again. */
  readonly assertCurrent: () => void;
  readonly signal: AbortSignal;
  readonly windowTokens: number;
  readonly keepTailRatio?: number;
  readonly compactAboveTokens?: number;
  readonly maxOriginChars?: number;
  readonly maxSummaryBytes?: number;
  readonly counter?: TokenCounter;
}): Promise<SessionCompaction> {
  const usage: UsageReceipt[] = [];
  const history = openingToHistory(input.opening, { assignAnchor: false });
  await refreshObservations(input.observations, history);
  const projected = compactionProjection(history);
  const recorded = input.compactor.segments && await input.recorded?.(), segments = recorded && input.compactor.segments;
  const cut = Math.max(compactTailCut(projected, input.windowTokens, input.keepTailRatio, input.counter, input.compactAboveTokens, true) ?? 0, segments ? behindStretches(projected) : 0);
  if (cut < 1) return { status: "skipped", usage };
  const { older, olderIndexes, instructions, retained } = partitionCompactible({ history: projected, cut });
  if (older.length < 1) return { status: "skipped", usage };

  let read: readonly string[] = [];
  const canUse = (id: string, wallTimeMs: number): boolean => input.observations.work.canUseObservation?.(id, wallTimeMs) !== false;
  const assertSources = async (): Promise<() => void> => {
    const { wallTimeMs } = await input.observations.run.now();
    const current = (): void => {
      input.assertCurrent();
      if ([...older, ...retained].some(record => observationLoss(input.observations, record, wallTimeMs)) || !read.every(id => canUse(id, wallTimeMs))) {
        throw createPrologueError("RESOURCE_NOT_PUBLISHED", "An observation was withdrawn during compaction.");
      }
    };
    current();
    return current;
  };
  const counter = input.counter ?? createConservativeCounter();
  const limit = input.maxSummaryBytes === undefined ? {} : { maxSummaryBytes: input.maxSummaryBytes };
  await assertSources();
  const ask = {
    fitsWindow: (system: string, user: string) => counter.count(`${system}\n${user}`).tokens <= input.windowTokens,
    assertSources,
    async reportUsage({ receipt }: { readonly receipt: UsageReceipt }) { usage.push(receipt); },
    signal: input.signal,
  };
  const whole = {
    ...limit,
    older: older.map(record => toCompactionRecord(record, input.maxOriginChars)),
    ...(instructions.length && { instructions }),
    ...(retained.length && { retained: retained.map(record => toCompactionRecord(record, input.maxOriginChars)) }),
    ...ask,
  };
  const shown = [...new Set([...older, ...retained].flatMap(record => record.observationIds ?? []))];
  // 放不放得下由下一跑连同它的说明和工具一起判。
  const against = { history: projected, prefix: [], tools: [], windowTokens: Infinity, counter: input.counter };
  const { wallTimeMs } = await input.observations.run.now();
  const written = segments && await compactInSegments({ history: projected, cut, mend: false, recorded: recorded!, writing: segments, windowTokens: input.windowTokens, counter, ask, ...limit, maxOriginChars: input.maxOriginChars,
    usable: id => canUse(id, wallTimeMs), reading: sources => { read = sources; }, pageAlone: true, page: (maxTokens, besides, told) => segments.page({ ...withBesides(whole, besides), ...(told && { older: told }), maxTokens }), pageSources: () => shown });
  const built = written ? settleCandidate({ ...against, next: written.history, replaced: older.length, mends: written.fills, before: modelVisibleUtf8Bytes([], history) })
    : candidateFromCompactionResult({ ...against, cut, older, olderIndexes, maxOriginChars: input.maxOriginChars, ...limit, raw: await input.compactor(whole) });
  if (built.kind === "skip") return { status: "skipped", usage };
  const check = await assertSources();
  await input.publish({
    volatile: false,
    ...(built.history.some(record => record.released) && { released: true as const }),
    parts: partsIn(written ? built.history : madeFrom(built.history, shown)),
    covered: coveredBy(projected, built.history),
    told: toldIn(built.history),
  }, check);
  return { status: "compacted", replaced: built.replaced, usage };
}
