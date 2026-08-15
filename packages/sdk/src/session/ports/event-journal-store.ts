import {
  deriveOwnerNamespaceDigest,
  validateAppIdentity,
  type ExactRef,
  type OwnerScope,
  type RuntimeIdentity,
} from "../../kernel/identity.js";
import { sha256Digest } from "../../kernel/sha256.js";
import { createRuntimeHostError } from "../../host/errors.js";
import type {
  JournalAppendReceipt,
  JournalStorePort,
  LeaseSnapshot,
  LeaseStorePort,
} from "../../host/contract.js";
import {
  decodeCanonicalEvent,
  encodeCanonicalEvent,
  materializeCanonicalEvent,
  validateCanonicalEventIntent,
  type CanonicalEventId,
  type CanonicalEventIntentV1,
  type CanonicalEventRecordV1,
  type EventDigest,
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
    | Readonly<{ kind: "committed"; event: CanonicalEventRecordV1; encodedEventDigest: EventDigest }>
    | Readonly<{ kind: "conflict" }>
    | Readonly<{ kind: "reconciliation_required" }>
  >;
}

const TEXT_ENCODER = new TextEncoder();
const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;
const SAFE_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/;
const MAX_SEQUENCE = 9_223_372_036_854_775_807n;
const LEASE_TTL_MS = 30_000;

class EventStoreError extends Error {
  readonly code: "EVENT_INVALID" | "EVENT_SEQUENCE_CONFLICT" | "RECONCILIATION_REQUIRED";
  readonly retry: "never" | "after_reconcile";
  readonly recovery: "fix_input" | "reconcile";

  constructor(code: EventStoreError["code"]) {
    super(code);
    this.code = code;
    this.retry = code === "RECONCILIATION_REQUIRED" ? "after_reconcile" : "never";
    this.recovery = code === "RECONCILIATION_REQUIRED" ? "reconcile" : "fix_input";
    Object.defineProperty(this, "stack", { value: undefined, enumerable: false });
    Object.freeze(this);
  }
}

function fail(code: EventStoreError["code"]): never {
  throw new EventStoreError(code);
}

function ownData(input: unknown, key: string): unknown {
  if ((typeof input !== "object" && typeof input !== "function") || input === null) return undefined;
  try {
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    return descriptor && "value" in descriptor ? descriptor.value : undefined;
  } catch {
    return undefined;
  }
}

function ownMethod<T>(input: unknown, key: string): T | undefined {
  const method = ownData(input, key);
  return typeof method === "function" ? method as T : undefined;
}

function isDigest(input: unknown): input is EventDigest {
  return typeof input === "string" && DIGEST_PATTERN.test(input);
}

function isSafeId(input: unknown): input is string {
  return typeof input === "string" && TEXT_ENCODER.encode(input).byteLength <= 256 &&
    SAFE_ID_PATTERN.test(input);
}

function isEventId(input: unknown): input is CanonicalEventId {
  return isSafeId(input) && /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,127}$/.test(input);
}

function copyRuntimeIdentity(input: unknown): RuntimeIdentity | undefined {
  try {
    if (typeof input !== "object" || input === null || Object.getPrototypeOf(input) !== Object.prototype) {
      return undefined;
    }
    const keys = Reflect.ownKeys(input);
    if (keys.length !== 4 || !["app", "ownerSubjectId", "runtimeInstanceId", "namespaceDigest"]
      .every((key) => keys.includes(key))) return undefined;
    const app = validateAppIdentity(ownData(input, "app"));
    const ownerSubjectId = ownData(input, "ownerSubjectId");
    const runtimeInstanceId = ownData(input, "runtimeInstanceId");
    const namespaceDigest = ownData(input, "namespaceDigest");
    if (!isSafeId(ownerSubjectId) || !isSafeId(runtimeInstanceId) || !isDigest(namespaceDigest) ||
      namespaceDigest !== deriveOwnerNamespaceDigest({ appId: app.appId, ownerSubjectId })) return undefined;
    return Object.freeze({ app: Object.freeze({ ...app }), ownerSubjectId, runtimeInstanceId, namespaceDigest });
  } catch {
    return undefined;
  }
}

function copyStreamRef(input: unknown): ExactRef<"event-stream"> | undefined {
  try {
    if (typeof input !== "object" || input === null || Object.getPrototypeOf(input) !== Object.prototype ||
      Reflect.ownKeys(input).length !== 3) return undefined;
    const kind = ownData(input, "kind");
    const id = ownData(input, "id");
    const revision = ownData(input, "revision");
    if (kind !== "event-stream" || !isSafeId(id) || typeof revision !== "number" ||
      !Number.isInteger(revision) || Object.is(revision, -0) || revision < 1 || revision > 2_147_483_647) {
      return undefined;
    }
    return Object.freeze({ kind, id, revision });
  } catch {
    return undefined;
  }
}

function sameRef(left: ExactRef<"event-stream">, right: ExactRef<"event-stream">): boolean {
  return left.id === right.id && left.revision === right.revision;
}

function normalizeFailure(error: unknown): Error {
  const code = ownData(error, "code");
  if (code === "EVENT_INVALID" || code === "EVENT_SEQUENCE_CONFLICT" ||
    code === "RECONCILIATION_REQUIRED") return new EventStoreError(code);
  if (code === "SEQUENCE_CONFLICT") return new EventStoreError("EVENT_SEQUENCE_CONFLICT");
  if (code === "IDEMPOTENCY_CONFLICT" || code === "LEASE_HELD" || code === "LEASE_LOST" ||
    code === "CLOCK_UNSAFE" || code === "STORAGE_CORRUPT" || code === "STORAGE_UNAVAILABLE") {
    return createRuntimeHostError(code);
  }
  return createRuntimeHostError("STORAGE_UNAVAILABLE");
}

function streamKey(namespaceDigest: EventDigest, streamRef: ExactRef<"event-stream">): string {
  const key = `prologue:event:v1:${namespaceDigest}:${streamRef.id}:${streamRef.revision}`;
  return TEXT_ENCODER.encode(key).byteLength <= 256 ? key : fail("EVENT_INVALID");
}

function validateReceipt(
  receipt: JournalAppendReceipt,
  key: string,
  expectedOffset: bigint,
  expectedDigest: EventDigest,
  expectedFence?: bigint,
): void {
  if (receipt.streamKey !== key || receipt.physicalOffset !== expectedOffset ||
    receipt.digest !== expectedDigest || receipt.leaseFence !== expectedFence) {
    throw createRuntimeHostError("STORAGE_CORRUPT");
  }
}

export function createEventJournalStore(input: Readonly<{
  identity: RuntimeIdentity;
  journal: JournalStorePort;
  leases: LeaseStorePort;
}>): EventJournalStorePort {
  const identity = copyRuntimeIdentity(ownData(input, "identity"));
  const journalValue = ownData(input, "journal");
  const leasesValue = ownData(input, "leases");
  const appendJournal = ownMethod<JournalStorePort["append"]>(journalValue, "append");
  const inspectJournal = ownMethod<JournalStorePort["inspectAppend"]>(journalValue, "inspectAppend");
  const readJournal = ownMethod<JournalStorePort["read"]>(journalValue, "read");
  const acquireLease = ownMethod<LeaseStorePort["acquire"]>(leasesValue, "acquire");
  const releaseLease = ownMethod<LeaseStorePort["release"]>(leasesValue, "release");
  if (!identity || !appendJournal || !inspectJournal || !readJournal || !acquireLease || !releaseLease) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const owner: OwnerScope = Object.freeze({
    appId: identity.app.appId,
    ownerSubjectId: identity.ownerSubjectId,
  });

  const readExact = async (
    key: string,
    offset: bigint,
  ): Promise<Readonly<{ event: CanonicalEventRecordV1; encodedEventDigest: EventDigest }> | undefined> => {
    const page = await readJournal.call(journalValue, {
      owner,
      streamKey: key,
      ...(offset > 0n ? { afterPhysicalOffset: offset - 1n } : {}),
      limit: 1,
    });
    const entry = page.entries[0];
    if (!entry) return undefined;
    if (entry.physicalOffset !== offset) throw createRuntimeHostError("STORAGE_CORRUPT");
    if (!isDigest(entry.digest) || sha256Digest(entry.bytes) !== entry.digest) {
      throw createRuntimeHostError("STORAGE_CORRUPT");
    }
    const decoded = decodeCanonicalEvent(entry.bytes);
    if (!decoded.ok || decoded.value.sequence !== offset + 1n) {
      throw createRuntimeHostError("STORAGE_CORRUPT");
    }
    return Object.freeze({ event: decoded.value, encodedEventDigest: entry.digest });
  };

  const inspect = async (raw: Readonly<{
    streamRef: ExactRef<"event-stream">;
    eventId: CanonicalEventId;
    intentFingerprint: EventDigest;
  }>) => {
    const ref = copyStreamRef(ownData(raw, "streamRef"));
    const eventId = ownData(raw, "eventId");
    const intentFingerprint = ownData(raw, "intentFingerprint");
    if (!ref || !isEventId(eventId) || !isDigest(intentFingerprint)) return fail("EVENT_INVALID");
    const key = streamKey(identity.namespaceDigest, ref);
    try {
      const verdict = await inspectJournal.call(journalValue, {
        owner,
        streamKey: key,
        identity: Object.freeze({ idempotencyKey: eventId, inputFingerprint: intentFingerprint }),
      });
      if (verdict.kind !== "committed") return Object.freeze({ kind: verdict.kind });
      const recovered = await readExact(key, verdict.receipt.physicalOffset);
      if (!recovered || recovered.event.eventId !== eventId || !sameRef(recovered.event.streamRef, ref)) {
        return Object.freeze({ kind: "reconciliation_required" as const });
      }
      validateReceipt(verdict.receipt, key, verdict.receipt.physicalOffset, recovered.encodedEventDigest,
        verdict.receipt.leaseFence);
      return Object.freeze({ kind: "committed" as const, ...recovered });
    } catch (error) {
      throw normalizeFailure(error);
    }
  };

  const findTail = async (key: string): Promise<Readonly<{
    sequence: bigint;
    digest: EventDigest | null;
  }>> => {
    let low = 0n;
    let high = 1n;
    while (high < MAX_SEQUENCE) {
      const candidate = await readExact(key, high - 1n);
      if (!candidate) break;
      low = high;
      high = high > MAX_SEQUENCE / 2n ? MAX_SEQUENCE : high * 2n;
    }
    while (low + 1n < high) {
      const middle = (low + high) / 2n;
      if (await readExact(key, middle - 1n)) low = middle;
      else high = middle;
    }
    if (low === 0n) return Object.freeze({ sequence: 0n, digest: null });
    const tail = await readExact(key, low - 1n);
    if (!tail) throw createRuntimeHostError("STORAGE_CORRUPT");
    return Object.freeze({ sequence: low, digest: tail.event.digest });
  };

  const releaseKnown = async (key: string, lease: LeaseSnapshot): Promise<boolean> => {
    try {
      const receipt = await releaseLease.call(leasesValue, {
        owner, key, holder: identity.runtimeInstanceId, fence: lease.fence,
      });
      return receipt.key === key && receipt.holder === identity.runtimeInstanceId &&
        receipt.fence === lease.fence && receipt.released === true;
    } catch (error) {
      void ownData(error, "code");
      return false;
    }
  };

  const append = async (raw: Readonly<{
    streamRef: ExactRef<"event-stream">;
    eventId: CanonicalEventId;
    intentFingerprint: EventDigest;
    intent: CanonicalEventIntentV1;
  }>) => {
    const ref = copyStreamRef(ownData(raw, "streamRef"));
    const eventId = ownData(raw, "eventId");
    const intentFingerprint = ownData(raw, "intentFingerprint");
    const intentVerdict = validateCanonicalEventIntent(ownData(raw, "intent"));
    if (!ref || !isEventId(eventId) || !isDigest(intentFingerprint) || !intentVerdict.ok ||
      eventId !== intentVerdict.value.eventId || !sameRef(ref, intentVerdict.value.streamRef)) {
      return fail("EVENT_INVALID");
    }
    const prior = await inspect({ streamRef: ref, eventId, intentFingerprint });
    if (prior.kind === "committed") return Object.freeze({ ...prior, replayed: true });
    if (prior.kind === "conflict") throw createRuntimeHostError("IDEMPOTENCY_CONFLICT");
    if (prior.kind === "reconciliation_required") return fail("RECONCILIATION_REQUIRED");
    const key = streamKey(identity.namespaceDigest, ref);
    let lease: LeaseSnapshot | undefined;
    try {
      lease = await acquireLease.call(leasesValue, {
        owner, key, holder: identity.runtimeInstanceId, ttlMs: LEASE_TTL_MS,
      });
      if (lease.key !== key || lease.holder !== identity.runtimeInstanceId || lease.fence < 1n) {
        throw createRuntimeHostError("STORAGE_CORRUPT");
      }
      const afterAcquire = await inspect({ streamRef: ref, eventId, intentFingerprint });
      if (afterAcquire.kind === "committed") return Object.freeze({ ...afterAcquire, replayed: true });
      if (afterAcquire.kind === "conflict") throw createRuntimeHostError("IDEMPOTENCY_CONFLICT");
      if (afterAcquire.kind === "reconciliation_required") return fail("RECONCILIATION_REQUIRED");
      const tail = await findTail(key);
      const materialized = materializeCanonicalEvent({
        intent: intentVerdict.value,
        sequence: tail.sequence + 1n,
        prevDigest: tail.digest,
      });
      if (!materialized.ok) return fail("EVENT_INVALID");
      const bytes = encodeCanonicalEvent(materialized.value);
      const encodedEventDigest = sha256Digest(bytes);
      let receipt: JournalAppendReceipt;
      try {
        receipt = await appendJournal.call(journalValue, {
          owner,
          streamKey: key,
          expectedPhysicalOffset: tail.sequence,
          bytes,
          leaseFence: lease.fence,
          identity: Object.freeze({ idempotencyKey: eventId, inputFingerprint: intentFingerprint }),
        });
      } catch (error) {
        const recovered = await inspect({ streamRef: ref, eventId, intentFingerprint });
        if (recovered.kind === "committed") return Object.freeze({ ...recovered, replayed: true });
        if (recovered.kind === "conflict") throw createRuntimeHostError("IDEMPOTENCY_CONFLICT");
        if (ownData(error, "code") === "SEQUENCE_CONFLICT") return fail("EVENT_SEQUENCE_CONFLICT");
        const currentTail = await findTail(key);
        if (currentTail.sequence !== tail.sequence || currentTail.digest !== tail.digest) {
          return fail("RECONCILIATION_REQUIRED");
        }
        try {
          receipt = await appendJournal.call(journalValue, {
            owner,
            streamKey: key,
            expectedPhysicalOffset: tail.sequence,
            bytes,
            leaseFence: lease.fence,
            identity: Object.freeze({ idempotencyKey: eventId, inputFingerprint: intentFingerprint }),
          });
        } catch {
          const finalInspection = await inspect({ streamRef: ref, eventId, intentFingerprint });
          if (finalInspection.kind === "committed") {
            return Object.freeze({ ...finalInspection, replayed: true });
          }
          if (finalInspection.kind === "conflict") {
            throw createRuntimeHostError("IDEMPOTENCY_CONFLICT");
          }
          return fail("RECONCILIATION_REQUIRED");
        }
      }
      validateReceipt(receipt, key, tail.sequence, encodedEventDigest, lease.fence);
      return Object.freeze({ event: materialized.value, encodedEventDigest, replayed: false });
    } catch (error) {
      throw normalizeFailure(error);
    } finally {
      if (lease) await releaseKnown(key, lease);
    }
  };

  const read = async (raw: Readonly<{
    streamRef: ExactRef<"event-stream">;
    afterSequence?: bigint;
    limit: number;
  }>) => {
    const ref = copyStreamRef(ownData(raw, "streamRef"));
    const afterSequence = ownData(raw, "afterSequence");
    const limit = ownData(raw, "limit");
    if (!ref || typeof limit !== "number" || !Number.isInteger(limit) || limit < 1 || limit > 200 ||
      (afterSequence !== undefined && (typeof afterSequence !== "bigint" || afterSequence < 1n ||
        afterSequence >= MAX_SEQUENCE))) return fail("EVENT_INVALID");
    const key = streamKey(identity.namespaceDigest, ref);
    try {
      const page = await readJournal.call(journalValue, {
        owner,
        streamKey: key,
        ...(typeof afterSequence === "bigint" ? { afterPhysicalOffset: afterSequence - 1n } : {}),
        limit,
      });
      const entries: Array<Readonly<{ event: CanonicalEventRecordV1; encodedEventDigest: EventDigest }>> = [];
      let expected = typeof afterSequence === "bigint" ? afterSequence + 1n : 1n;
      for (const entry of page.entries) {
        if (entry.physicalOffset !== expected - 1n || !isDigest(entry.digest) ||
          sha256Digest(entry.bytes) !== entry.digest) throw createRuntimeHostError("STORAGE_CORRUPT");
        const decoded = decodeCanonicalEvent(entry.bytes);
        if (!decoded.ok || decoded.value.sequence !== expected || !sameRef(decoded.value.streamRef, ref)) {
          throw createRuntimeHostError("STORAGE_CORRUPT");
        }
        entries.push(Object.freeze({ event: decoded.value, encodedEventDigest: entry.digest }));
        expected += 1n;
      }
      return Object.freeze({ entries: Object.freeze(entries), end: page.end });
    } catch (error) {
      throw normalizeFailure(error);
    }
  };

  return Object.freeze({ append, read, inspect });
}
