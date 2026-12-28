import { stretchName, stretchOf } from "../../context/core/index.js";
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
/** One round of a stretch, as far as the stretch reaches into it. */
export interface RecordedRound {
  /** Counted from one, over the conversation. */
  readonly round: number;
  readonly runId: string;
  /** Opens this round alone. */
  readonly entry: string;
  /** What the person said. */
  readonly said: readonly string[];
  /** The texts the App gave there by name. Like what a step gave back, one may have been taken back by now. */
  readonly given: readonly { readonly name: string; readonly ref: ExactRef<"resource"> }[];
  readonly replies: readonly string[];
  readonly steps: readonly RecordedStep[];
}

/**
 * What a stretch of the earlier conversation holds, by the entry its summary or its title line names: a directory to pick a step from.
 * `runs`: the conversation's rounds in order, the one still going on last. `events`: the ledger of one of them.
 * Nothing when the entry is not one of this conversation.
 */
export async function readRecordedStretch({ entry, runs, events }: {
  readonly entry: string; readonly runs: readonly string[]; readonly events: (runId: string) => Promise<readonly ModelEvent[]>;
}): Promise<readonly RecordedRound[] | undefined> {
  const stretch = stretchOf(entry, runs);
  if (!stretch) return undefined;
  const { after, through } = stretch, rounds: RecordedRound[] = [];
  for (let run = after.run; run <= through.run; run += 1) {
    const from = run === after.run ? after.entries : 0, to = run === through.run ? through.entries : Infinity;
    const entries = projectEntries(conversationRunRef(runs[run]!), await events(runs[run]!)).entries, own = entries.slice(from, to === Infinity ? undefined : to);
    if (own.length < 1) continue;
    const results = new Map(entries.flatMap(one => one.kind === "tool-result" ? [[one.callId, one] as const] : []));
    rounds.push({ round: run + 1, runId: runs[run]!, entry: stretchName(runs, { run, entries: from }, { run, entries: to }),
      said: own.flatMap(one => one.kind === "user" && one.source === undefined && !one.unread ? [one.text] : []),
      given: own.flatMap(one => one.kind === "told" ? one.items.flatMap(item => item.kind === "text" ? [{ name: item.name, ref: { kind: "resource" as const, id: item.resource, revision: item.revision } }] : []) : []),
      replies: own.flatMap(one => one.kind === "assistant" ? [one.text] : []),
      steps: own.flatMap(one => {
        if (one.kind !== "tool-call") return [];
        const result = results.get(one.callId);
        return [{ callId: one.callId, name: one.name, input: one.input, outcome: result?.outcome && !("unknownOutcome" in result) ? result.outcome : "unknown" as const }];
      }) });
  }
  return rounds;
}
