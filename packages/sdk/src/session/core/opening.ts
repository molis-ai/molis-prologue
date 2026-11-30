import { createPrologueError, type ExactRef } from "../../kernel/core/index.js";
import type { ModelEvent } from "../../model/core/index.js";

/** Caller input attested by its owner; this does not attest a person's original words. */
export type SessionOpeningRead =
  | { readonly status: "original"; readonly user: readonly string[] }
  | { readonly status: "not-applicable" }
  | { readonly status: "unavailable" };

/** Read only the exact Run's caller opening. Never supplies replacement conversation history. */
export type SessionOpeningReader = (input: {
  readonly sessionRef: ExactRef<"session">;
  readonly runRef: ExactRef<"run">;
}) => Promise<SessionOpeningRead>;

/** Content-free omission from this model-history projection, not a change to the source ledger. */
export type SessionOpeningOmission = Omit<Extract<ModelEvent, { type: "history-projected" }>, "type">;

/**
 * The ledger holds caller prompts after the prompt-submit hook rewrote them, so hook-added material (old
 * automatic memory) sits there as unsourced user text. Without a usable original, continuing from the ledger
 * would hand that material to the model as the user's own words: refuse before anything is dispatched.
 */
function unavailable(): never {
  throw createPrologueError("SESSION_HISTORY_UNAVAILABLE", "The caller opening cannot be reliably attributed; this history cannot be continued.");
}

/** The Session owns the raw opening boundary; public conversation aggregates cannot recover it. */
export async function projectOpening(
  sessionRef: ExactRef<"session">,
  runRef: ExactRef<"run">,
  events: readonly ModelEvent[],
  readOpening: SessionOpeningReader,
): Promise<{ readonly events: readonly ModelEvent[]; readonly omission?: SessionOpeningOmission }> {
  const candidates: { readonly index: number; readonly text: string }[] = [];
  for (let index = 0; index < events.length; index++) {
    const event = events[index]!;
    if (event.type !== "prompt") break;
    if (event.role === "user" && event.source === undefined && event.steerId === undefined && event.carried === undefined) {
      candidates.push({ index, text: event.text });
    }
  }
  if (candidates.length === 0) return { events };
  let original: SessionOpeningRead | undefined;
  try { original = await readOpening(Object.freeze({ sessionRef: Object.freeze({ ...sessionRef }), runRef: Object.freeze({ ...runRef }) })); }
  catch { return unavailable(); }
  // Only the owner saying there is no caller opening to separate keeps the ledger as recorded.
  if (original?.status === "not-applicable") return { events };
  if (original?.status !== "original" || !Array.isArray(original.user)) return unavailable();
  const user: unknown[] = [...original.user];
  if (!user.every((text): text is string => typeof text === "string")) return unavailable();
  if (user.length === candidates.length && user.every((text, index) => text === candidates[index]!.text)) return { events };

  // Attribute in the ledger's natural order: each original line claims the earliest unclaimed matching opening,
  // so repeating the same words is not ambiguous. A line with no matching opening means the reader and ledger
  // disagree: refuse rather than guess.
  const matched: number[] = [];
  let next = 0;
  for (const text of user) {
    while (next < candidates.length && candidates[next]!.text !== text) next++;
    if (next === candidates.length) return unavailable();
    matched.push(next++);
  }
  const retained = new Set(matched.map(index => candidates[index]!.index));
  const untyped = new Set(candidates.map(candidate => candidate.index));
  return {
    events: events.flatMap((event, index): ModelEvent[] => !untyped.has(index) ? [event]
      : retained.has(index) && event.type === "prompt" ? [{ ...event, source: "app" }] : []),
    omission: Object.freeze({ sourceRun: Object.freeze({ ...runRef }), omitted: candidates.length - user.length, reason: "unattributed-opening" }),
  };
}
