import type { ExactRef } from "../../kernel/core/index.js";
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
  // Without a usable original the persisted ledger stays the history, exactly as without a reader.
  let original: SessionOpeningRead | undefined;
  try { original = await readOpening(Object.freeze({ sessionRef: Object.freeze({ ...sessionRef }), runRef: Object.freeze({ ...runRef }) })); }
  catch { return { events }; }
  if (original?.status !== "original" || !Array.isArray(original.user)) return { events };
  const user: unknown[] = [...original.user];
  if (!user.every((text): text is string => typeof text === "string")) return { events };
  if (user.length === candidates.length && user.every((text, index) => text === candidates[index]!.text)) return { events };

  // Attribute in the ledger's natural order: each original line claims the earliest unclaimed matching opening.
  // A line with no matching opening means the reader and ledger disagree; the ledger stays as recorded.
  const matched: number[] = [];
  let next = 0;
  for (const text of user) {
    while (next < candidates.length && candidates[next]!.text !== text) next++;
    if (next === candidates.length) return { events };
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
