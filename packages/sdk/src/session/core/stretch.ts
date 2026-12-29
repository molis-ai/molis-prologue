import { entryOf, roundEntry } from "../../context/core/index.js";
import type { ExactRef } from "../../kernel/core/index.js";
import type { ModelEvent } from "../../model/core/index.js";
import { conversationRunRef, projectEntries } from "./conversation.js";

/** One call of a step, without what it gave back: whoever opens a stretch asks for that by `callId`, and may be refused it by then. */
export interface RecordedStep {
  readonly callId: string;
  readonly name: string;
  readonly input: Readonly<Record<string, unknown>>;
  /** `unknown`: the ledger holds no result, or one that does not say what became of it. */
  readonly outcome: "returned" | "failed" | "unknown";
}
/** One round of the earlier conversation: a directory to pick a step from. */
export interface RecordedRound {
  /** Counted from one, over the conversation. */
  readonly round: number;
  readonly runId: string;
  readonly entry: string;
  /** Opens what comes next in it: so many steps are not all listed at once. */
  readonly more?: string;
  /** What the person said. */
  readonly said: readonly string[];
  /** The texts the App gave there by name. Like what a step gave back, one may have been taken back by now. */
  readonly given: readonly { readonly name: string; readonly ref: ExactRef<"resource"> }[];
  readonly replies: readonly string[];
  readonly steps: readonly RecordedStep[];
}

const STEPS_AT_ONCE = 50;

/**
 * What a round of the earlier conversation holds, by the entry a summary of it names: `r5` is the fifth round, `r5.40` the rest of it from
 * a point on. `runs`: all rounds of the session in order (`terminalRuns`), the one still going on last. `events`: the ledger of one of them.
 * Nothing when there is no such round.
 */
export async function readRecordedRound({ entry, runs, events }: {
  readonly entry: string; readonly runs: readonly string[]; readonly events: (runId: string) => Promise<readonly ModelEvent[]>;
}): Promise<RecordedRound | undefined> {
  const { round = 0, behind = 0 } = entryOf(entry) ?? {}, runId = runs[round - 1];
  if (runId === undefined) return undefined;
  const { entries } = projectEntries(conversationRunRef(runId), await events(runId)), rest = entries.slice(behind);
  // Behind its last entry come only what it never read and its end. They are part of the round, though they hold no step.
  if (behind > entries.length + entries.filter(one => one.kind === "user").length) return undefined;
  const calls = rest.flatMap((one, at) => one.kind === "tool-call" ? [at] : []), end = calls[STEPS_AT_ONCE], own = rest.slice(0, end);
  const results = new Map(entries.flatMap(one => one.kind === "tool-result" ? [[one.callId, one] as const] : []));
  return { round, runId, entry: roundEntry(round, behind), ...(end !== undefined && { more: roundEntry(round, behind + end) }),
    said: own.flatMap(one => one.kind === "user" && one.source === undefined && !one.unread ? [one.text] : []),
    given: own.flatMap(one => one.kind === "told" ? one.items.flatMap(item => item.kind === "text" ? [{ name: item.name, ref: { kind: "resource" as const, id: item.resource, revision: item.revision } }] : []) : []),
    replies: own.flatMap(one => one.kind === "assistant" ? [one.text] : []),
    steps: own.flatMap(one => {
      if (one.kind !== "tool-call") return [];
      const result = results.get(one.callId);
      return [{ callId: one.callId, name: one.name, input: one.input, outcome: result?.outcome && !("unknownOutcome" in result) ? result.outcome : "unknown" as const }];
    }) };
}
