import type { ExactRef } from "../../../kernel/identity.js";
import type {
  CanonicalEventId,
  CanonicalEventIntentV1,
  CanonicalEventRecordV1,
  EventDigest,
} from "../domain/event.js";

export interface EventJournalStorePort {
  append(input: Readonly<{
    streamRef: ExactRef<"event-stream">;
    eventId: CanonicalEventId;
    intentFingerprint: EventDigest;
    intent: CanonicalEventIntentV1;
  }>): Promise<Readonly<{
    event: CanonicalEventRecordV1;
    encodedEventDigest: EventDigest;
    replayed: boolean;
  }>>;
  read(input: Readonly<{
    streamRef: ExactRef<"event-stream">;
    afterSequence?: bigint;
    limit: number;
  }>): Promise<Readonly<{
    entries: readonly Readonly<{
      event: CanonicalEventRecordV1;
      encodedEventDigest: EventDigest;
    }>[];
    end: boolean;
  }>>;
  inspect(input: Readonly<{
    streamRef: ExactRef<"event-stream">;
    eventId: CanonicalEventId;
    intentFingerprint: EventDigest;
  }>): Promise<
    | Readonly<{ kind: "absent" }>
    | Readonly<{
        kind: "committed";
        event: CanonicalEventRecordV1;
        encodedEventDigest: EventDigest;
      }>
    | Readonly<{ kind: "conflict" }>
    | Readonly<{ kind: "reconciliation_required" }>
  >;
}
