import type { ExactRef } from "../../../kernel/identity.js";
import type { EventCursor } from "../domain/event.js";

export type EventJournalWakeOutcome =
  | Readonly<{ kind: "advanced" }>
  | Readonly<{ kind: "cancelled" }>;

export interface EventJournalWakePort {
  waitForAdvance(input: Readonly<{
    streamRef: ExactRef<"event-stream">;
    after?: EventCursor;
    signal: AbortSignal;
  }>): Promise<EventJournalWakeOutcome>;
}
