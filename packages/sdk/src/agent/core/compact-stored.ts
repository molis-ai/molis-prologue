/**
 * **停着的会话，现在就整理。** 和跑中装满时同一套规则、同一个摘要器；这里没有循环，历史从事件账来。
 *
 * 只读历史、只写检查点：不开 Run，不往会话里加一句话。下一跑从整理好的地方开始。
 */

import { createPrologueError } from "../../kernel/core/index.js";
import {
  createConservativeCounter,
  type ContextCompactor,
  type TokenCounter,
} from "../../context/core/index.js";
import type { UsageReceipt } from "../../model/core/index.js";
import {
  candidateFromCompactionResult,
  compactionProjection,
  compactTailCut,
  coveredBy,
  openingToHistory,
  partitionCompactible,
  toCompactionRecord,
  toldIn,
  type AgentOpeningMessage,
} from "./compaction-history.js";
import { observationLoss, refreshObservations, type ObservationScope } from "./loop-boundary.js";
import type { PublishCheckpoint } from "./loop-contract.js";

export type SessionCompaction =
  | { readonly status: "compacted"; readonly replaced: number; readonly usage: readonly UsageReceipt[] }
  /** Nothing older than the newest step was left to reduce, or the summary came out no shorter. */
  | { readonly status: "skipped"; readonly usage: readonly UsageReceipt[] };

export async function compactStoredHistory(input: {
  readonly opening: readonly AgentOpeningMessage[];
  readonly compactor: ContextCompactor;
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
  const cut = compactTailCut(projected, input.windowTokens, input.keepTailRatio, input.counter, input.compactAboveTokens, true);
  if (cut === undefined) return { status: "skipped", usage };
  const { older, olderIndexes, instructions, retained } = partitionCompactible({ history: projected, cut });
  if (older.length < 1) return { status: "skipped", usage };

  const assertSources = async (): Promise<() => void> => {
    const { wallTimeMs } = await input.observations.run.now();
    const current = (): void => {
      input.assertCurrent();
      if ([...older, ...retained].some(record => observationLoss(input.observations, record, wallTimeMs))) {
        throw createPrologueError("RESOURCE_NOT_PUBLISHED", "An observation was withdrawn during compaction.");
      }
    };
    current();
    return current;
  };
  const counter = input.counter ?? createConservativeCounter();
  const limit = input.maxSummaryBytes === undefined ? {} : { maxSummaryBytes: input.maxSummaryBytes };
  await assertSources();
  const raw = await input.compactor({
    ...limit,
    older: older.map(record => toCompactionRecord(record, input.maxOriginChars)),
    ...(instructions.length && { instructions }),
    ...(retained.length && { retained: retained.map(record => toCompactionRecord(record, input.maxOriginChars)) }),
    fitsWindow: (system, user) => counter.count(`${system}\n${user}`).tokens <= input.windowTokens,
    assertSources,
    async reportUsage({ receipt }) { usage.push(receipt); },
    signal: input.signal,
  });
  const built = candidateFromCompactionResult({ history: projected, prefix: [], cut, older, olderIndexes, tools: [],
    // 放不放得下由下一跑连同它的说明和工具一起判。
    windowTokens: Infinity, maxOriginChars: input.maxOriginChars, ...limit, raw, counter: input.counter });
  if (built.kind === "skip") return { status: "skipped", usage };
  const check = await assertSources();
  await input.publish({
    volatile: false,
    sources: [...new Set([...older, ...retained].flatMap(record => record.observationIds ?? []))],
    ...(built.history.some(record => record.released) && { released: true as const }),
    parts: built.history.flatMap(record => record.snapshot ? [record.snapshot.part] : []),
    covered: coveredBy(projected, built.history),
    told: toldIn(built.history),
  }, check);
  return { status: "compacted", replaced: built.replaced, usage };
}
