import {
  deriveOwnerNamespaceDigest,
  validateAppIdentity,
  type ExactRef,
  type RuntimeIdentity,
} from "../../kernel/identity.js";
import { sha256Digest } from "../../kernel/sha256.js";
import { createRuntimeHostError } from "../../kernel/runtime-error.js";
import type {
  CanonicalEventRecoveryInspectionReaderV1,
  M2SessionHostCapabilityTruthPortV1,
  OperationRepository,
  OperationStoredEnvelope,
  RecoveryCapabilityRequestV1,
  RecoveryCapabilityTruthPort,
  RecoveryEventSummaryV1,
  RecoveryExternalOutcomeV1,
  RecoveryOperationObservationV1,
  RecoveryResourceProjectionInputV1,
  RecoverySourceCoverage,
  RecoveryStatusApi,
  RecoveryStatusClockPort,
  RecoveryStatusSourcePort,
  RecoveryStatusWindowV1,
  ResultResourceStorePort,
  SessionRepository,
  Sha256Digest,
} from "../core/index.js";
import {
  buildRecoveryCapabilityTruthV1,
  buildRecoveryOperationObservationV1,
  buildRecoveryResourceProjectionV1,
  buildRecoveryStatusWindowV1,
  copyOperationRecordForDomain,
  createRecoveryClassifier,
  createRecoveryStatusApi,
} from "../core/index.js";

const DIGEST = /^sha256:[0-9a-f]{64}$/;
const CAPABILITY_ID = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,127}$/;
const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/;
const QUERY_DOMAIN = "prologue-m2-session-recovery-operation-scan-v1";

type M2RecoveryPortSignalCode =
  | "RECOVERY_EVIDENCE_CORRUPT"
  | "RECOVERY_STATUS_CANCELLED"
  | "SESSION_NOT_FOUND";

function fail(code: M2RecoveryPortSignalCode): never {
  const signal: Readonly<{ readonly code: M2RecoveryPortSignalCode }> = Object.freeze({ code });
  throw signal;
}

function readClosed(input: unknown, required: readonly string[], optional: readonly string[] = []): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allowed = new Set([...required, ...optional]);
    const keys = Reflect.ownKeys(input);
    if (keys.length < required.length || keys.length > allowed.size) return undefined;
    const values = new Map<string, unknown>();
    for (const key of keys) {
      if (typeof key !== "string" || !allowed.has(key)) return undefined;
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (!descriptor || !("value" in descriptor) || !descriptor.enumerable || descriptor.value === undefined) return undefined;
      values.set(key, descriptor.value);
    }
    return required.every((key) => values.has(key)) ? values : undefined;
  } catch {
    return undefined;
  }
}

function capture<T extends (...args: never[]) => unknown>(input: unknown, name: string): T | undefined {
  const values = readClosed(input, [name]);
  const method = values?.get(name);
  return typeof method === "function" ? Function.prototype.bind.call(method, input) as T : undefined;
}

function capturePair<A extends (...args: never[]) => unknown, B extends (...args: never[]) => unknown>(
  input: unknown,
  first: string,
  second: string,
): readonly [A, B] | undefined {
  const values = readClosed(input, [first, second]);
  const firstMethod = values?.get(first);
  const secondMethod = values?.get(second);
  if (typeof firstMethod !== "function" || typeof secondMethod !== "function") return undefined;
  return Object.freeze([
    Function.prototype.bind.call(firstMethod, input) as A,
    Function.prototype.bind.call(secondMethod, input) as B,
  ]);
}

function copyRuntimeIdentity(input: unknown): RuntimeIdentity | undefined {
  const values = readClosed(input, ["app", "ownerSubjectId", "runtimeInstanceId", "namespaceDigest"]);
  if (!values) return undefined;
  try {
    const app = validateAppIdentity(values.get("app"));
    const ownerSubjectId = values.get("ownerSubjectId");
    const runtimeInstanceId = values.get("runtimeInstanceId");
    const namespaceDigest = values.get("namespaceDigest");
    if (typeof ownerSubjectId !== "string" || typeof runtimeInstanceId !== "string" ||
      !SAFE_ID.test(ownerSubjectId) || !SAFE_ID.test(runtimeInstanceId) ||
      new TextEncoder().encode(ownerSubjectId).byteLength > 256 ||
      new TextEncoder().encode(runtimeInstanceId).byteLength > 256 ||
      typeof namespaceDigest !== "string" || !DIGEST.test(namespaceDigest) ||
      namespaceDigest !== deriveOwnerNamespaceDigest({ appId: app.appId, ownerSubjectId })) return undefined;
    return Object.freeze({ app: Object.freeze({ ...app }), ownerSubjectId, runtimeInstanceId, namespaceDigest });
  } catch {
    return undefined;
  }
}

function sameRef(left: ExactRef<string>, right: ExactRef<string>): boolean {
  return left.kind === right.kind && left.id === right.id && left.revision === right.revision;
}

function aborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) fail("RECOVERY_STATUS_CANCELLED");
}

function eventSummary(
  inspection: Awaited<ReturnType<CanonicalEventRecoveryInspectionReaderV1["inspectRetainedIntents"]>>,
  terminalEventBindingDigest?: Sha256Digest,
): Readonly<{ event: RecoveryEventSummaryV1; coverage: RecoverySourceCoverage["event"] }> {
  if (inspection.kind === "not-required") return Object.freeze({ event: Object.freeze({ kind: "not-required" }), coverage: "not-required" });
  if (!inspection.streamRef) fail("RECOVERY_EVIDENCE_CORRUPT");
  if (inspection.kind === "complete") {
    if (!inspection.lastCommitted) fail("RECOVERY_EVIDENCE_CORRUPT");
    return Object.freeze({
      event: Object.freeze({
        kind: "complete",
        streamRef: inspection.streamRef,
        lastSequence: inspection.lastCommitted.sequence,
        tailDigest: inspection.lastCommitted.eventDigest,
        ...(terminalEventBindingDigest ? { terminalEventBindingDigest } : {}),
      }),
      coverage: "complete",
    });
  }
  if (inspection.kind === "pending") {
    if (!inspection.pendingSetDigest) fail("RECOVERY_EVIDENCE_CORRUPT");
    return Object.freeze({
      event: Object.freeze({
        kind: "projection-pending",
        streamRef: inspection.streamRef,
        intentDigest: inspection.pendingSetDigest,
        durableThroughSequence: inspection.durableThroughSequence,
      }),
      coverage: "pending",
    });
  }
  return Object.freeze({
    event: Object.freeze({
      kind: "gap",
      streamRef: inspection.streamRef,
      reliablePrefixDigest: inspection.committedPrefixDigest,
      gapDigest: inspection.inspectionDigest,
    }),
    coverage: inspection.kind === "unavailable" ? "unavailable" : "complete",
  });
}

function externalProjection(envelope: OperationStoredEnvelope): Readonly<{
  outcome: RecoveryExternalOutcomeV1;
  coverage: RecoverySourceCoverage["externalOutcome"];
}> {
  const operation = envelope.record.operation;
  const attempt = operation.attempts.at(-1);
  if (!attempt || attempt.dispatchFingerprint === undefined) {
    return Object.freeze({ outcome: Object.freeze({ kind: "not-applicable" }), coverage: "not-required" });
  }
  if (attempt.state === "dispatched" || attempt.state === "receiving") {
    return Object.freeze({
      outcome: Object.freeze({
        kind: "outcome-unknown",
        dispatchFenceDigest: attempt.dispatchFingerprint,
        unknownFactDigest: attempt.dispatchFingerprint,
      }),
      coverage: "unavailable",
    });
  }
  if (attempt.state === "unknown") {
    if (!attempt.evidenceDigest) fail("RECOVERY_EVIDENCE_CORRUPT");
    return Object.freeze({
      outcome: Object.freeze({
        kind: "outcome-unknown",
        dispatchFenceDigest: attempt.dispatchFingerprint,
        unknownFactDigest: attempt.evidenceDigest,
      }),
      coverage: "complete",
    });
  }
  if (attempt.terminal) {
    const terminal = attempt.terminal.kind === "committed" ? "completed" : attempt.terminal.kind;
    return Object.freeze({
      outcome: Object.freeze({
        kind: "terminal-receipt",
        terminal,
        dispatchFenceDigest: attempt.dispatchFingerprint,
        receiptDigest: attempt.terminal.terminalFingerprint,
        terminalBindingDigest: attempt.terminal.terminalFingerprint,
      }),
      coverage: "complete",
    });
  }
  fail("RECOVERY_EVIDENCE_CORRUPT");
}

function sortedResourceRefs(envelope: OperationStoredEnvelope): readonly ExactRef<"result-resource">[] {
  const operation = envelope.record.operation;
  const byKey = new Map<string, ExactRef<"result-resource">>();
  for (const attempt of operation.attempts) {
    for (const ref of attempt.resultResourceRefs) byKey.set(`${ref.id}\0${ref.revision}`, Object.freeze({ ...ref }));
  }
  if (operation.terminal?.kind === "completed" && operation.terminal.terminalResultRef) {
    const ref = operation.terminal.terminalResultRef;
    byKey.set(`${ref.id}\0${ref.revision}`, Object.freeze({ ...ref }));
  }
  if (byKey.size > 4_096) fail("RECOVERY_EVIDENCE_CORRUPT");
  return Object.freeze([...byKey.values()].sort((left, right) =>
    (left.id < right.id ? -1 : left.id > right.id ? 1 : 0) || left.revision - right.revision));
}

function countsFor(observations: readonly RecoveryOperationObservationV1[]): RecoveryStatusWindowV1["counts"] {
  let runningOperationCount = 0;
  let terminalLocalPendingCount = 0;
  let reconciliationRequiredCount = 0;
  let degradedOperationCount = 0;
  let cleanupPendingCount = 0;
  let resourceReconciliationRequiredCount = 0;
  for (const observation of observations) {
    const terminal = observation.operation.state === "completed" || observation.operation.state === "failed" || observation.operation.state === "cancelled";
    if (observation.operation.state === "running") runningOperationCount += 1;
    if (terminal && (observation.event.kind === "projection-pending" || observation.resource.kind === "cleanup-pending")) terminalLocalPendingCount += 1;
    const controlling = observation.controllingAttemptRef
      ? observation.attempts.find((attempt) => sameRef(attempt.ref, observation.controllingAttemptRef!))
      : undefined;
    if (observation.operation.state === "reconciliation_required" || controlling?.state === "unknown" ||
      observation.externalOutcome.kind === "outcome-unknown" || observation.resource.kind === "outcome-unknown" ||
      observation.event.kind === "gap") reconciliationRequiredCount += 1;
    if (observation.coverage.event === "unavailable" || observation.coverage.resource === "unavailable" ||
      observation.coverage.externalOutcome === "unavailable") degradedOperationCount += 1;
    if (observation.resource.kind === "cleanup-pending") cleanupPendingCount += 1;
    if (observation.resource.kind === "outcome-unknown") resourceReconciliationRequiredCount += 1;
  }
  return Object.freeze({
    relevantOperationCount: observations.length,
    runningOperationCount,
    terminalLocalPendingCount,
    reconciliationRequiredCount,
    degradedOperationCount,
    cleanupPendingCount,
    resourceReconciliationRequiredCount,
  });
}

export function createM2SessionRecoveryStatusApiV1(input: Readonly<{
  runtimeIdentity: RuntimeIdentity;
  sessionRead: Pick<SessionRepository, "getSession">;
  operationRead: Pick<OperationRepository, "list">;
  eventRead: CanonicalEventRecoveryInspectionReaderV1;
  resourceRead: Pick<ResultResourceStorePort, "getPublished" | "getControl">;
  hostCapabilityTruth: M2SessionHostCapabilityTruthPortV1;
  clock: RecoveryStatusClockPort;
}>): RecoveryStatusApi {
  const factory = readClosed(input, [
    "runtimeIdentity", "sessionRead", "operationRead", "eventRead", "resourceRead", "hostCapabilityTruth", "clock",
  ]);
  const runtimeIdentity = copyRuntimeIdentity(factory?.get("runtimeIdentity"));
  const getSession = capture<SessionRepository["getSession"]>(factory?.get("sessionRead"), "getSession");
  const listOperations = capture<OperationRepository["list"]>(factory?.get("operationRead"), "list");
  const inspectEvents = capture<CanonicalEventRecoveryInspectionReaderV1["inspectRetainedIntents"]>(factory?.get("eventRead"), "inspectRetainedIntents");
  const resourceMethods = capturePair<
    ResultResourceStorePort["getPublished"],
    ResultResourceStorePort["getControl"]
  >(factory?.get("resourceRead"), "getPublished", "getControl");
  const getPublished = resourceMethods?.[0];
  const getControl = resourceMethods?.[1];
  const inspectHostTruth = capture<M2SessionHostCapabilityTruthPortV1["inspect"]>(factory?.get("hostCapabilityTruth"), "inspect");
  const now = capture<RecoveryStatusClockPort["now"]>(factory?.get("clock"), "now");
  if (!factory || !runtimeIdentity || !getSession || !listOperations || !inspectEvents || !getPublished ||
    !getControl || !inspectHostTruth || !now) throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");

  const source: RecoveryStatusSourcePort = Object.freeze({
    async readWindow(
      request: Parameters<RecoveryStatusSourcePort["readWindow"]>[0],
    ): Promise<RecoveryStatusWindowV1> {
      aborted(request.signal);
      if (request.scope.kind === "session") {
        const session = await getSession(request.scope.sessionRef.id);
        aborted(request.signal);
        if (session === null || session.record.core.ownerNamespaceDigest !== runtimeIdentity.namespaceDigest) fail("SESSION_NOT_FOUND");
        if (session.ref.kind !== "session" || session.ref.id !== request.scope.sessionRef.id) fail("SESSION_NOT_FOUND");
        if (session.ref.revision !== request.scope.sessionRef.revision) fail("RECOVERY_EVIDENCE_CORRUPT");
      }
      const queryFingerprint = sha256Digest(new TextEncoder().encode(`${QUERY_DOMAIN}\0${runtimeIdentity.namespaceDigest}`));
      const envelopes: OperationStoredEnvelope[] = [];
      let cursor: string | undefined;
      let snapshotDigest: Sha256Digest | undefined;
      const seenCursors = new Set<string>();
      do {
        const page = await listOperations(Object.freeze({ queryFingerprint, limit: 200, ...(cursor ? { cursor } : {}) }));
        aborted(request.signal);
        if (!page || typeof page !== "object" || !DIGEST.test(page.snapshotDigest) || !Array.isArray(page.items) ||
          (snapshotDigest !== undefined && page.snapshotDigest !== snapshotDigest)) fail("RECOVERY_EVIDENCE_CORRUPT");
        snapshotDigest ??= page.snapshotDigest;
        for (const envelope of page.items) {
          const operation = copyOperationRecordForDomain(envelope.record.operation);
          if (!operation || envelope.ownerDigest !== runtimeIdentity.namespaceDigest || !DIGEST.test(envelope.valueDigest) ||
            envelope.record.schemaVersion !== 1 || !Array.isArray(envelope.record.commandFacts) ||
            envelope.record.commandFacts.length !== operation.ref.revision || envelope.ref.kind !== "operation.aggregate" ||
            envelope.ref.id !== operation.ref.id || envelope.ref.revision !== operation.ref.revision) {
            fail("RECOVERY_EVIDENCE_CORRUPT");
          }
          if (request.scope.kind === "runtime" || sameRef(operation.sessionRef, request.scope.sessionRef)) {
            envelopes.push(Object.freeze({
              ...envelope,
              record: Object.freeze({ ...envelope.record, operation }),
            }));
          }
        }
        cursor = page.nextCursor;
        if (cursor !== undefined && (typeof cursor !== "string" || seenCursors.has(cursor))) fail("RECOVERY_EVIDENCE_CORRUPT");
        if (cursor) seenCursors.add(cursor);
      } while (cursor !== undefined);
      if (!snapshotDigest) fail("RECOVERY_EVIDENCE_CORRUPT");
      envelopes.sort((left, right) =>
        right.record.operation.updatedAtMs - left.record.operation.updatedAtMs ||
        (left.record.operation.ref.id < right.record.operation.ref.id
          ? -1
          : left.record.operation.ref.id > right.record.operation.ref.id
            ? 1
            : 0) ||
        right.record.operation.ref.revision - left.record.operation.ref.revision);
      const observations: RecoveryOperationObservationV1[] = [];
      for (const envelope of envelopes) {
        const operation = envelope.record.operation;
        const intents = envelope.record.commandFacts.flatMap((fact, retainedIndex) =>
          fact.eventIntent ? [Object.freeze({ retainedIndex, intent: fact.eventIntent })] : []);
        const inspection = await inspectEvents(Object.freeze({ intents: Object.freeze(intents), ...(request.signal ? { signal: request.signal } : {}) }));
        aborted(request.signal);
        const terminalEventBindingDigest = operation.terminal !== undefined &&
          envelope.record.commandFacts.at(-1)?.eventIntent !== undefined
          ? operation.terminal.terminalFingerprint
          : undefined;
        const event = eventSummary(inspection, terminalEventBindingDigest);
        const refs = sortedResourceRefs(envelope);
        const reads: RecoveryResourceProjectionInputV1["reads"][number][] = [];
        for (const ref of refs) {
          aborted(request.signal);
          let published: RecoveryResourceProjectionInputV1["reads"][number]["published"];
          let control: RecoveryResourceProjectionInputV1["reads"][number]["control"];
          try {
            const value = await getPublished(ref);
            published = value === null ? Object.freeze({ kind: "absent" }) : Object.freeze({ kind: "found", value });
          } catch (error) {
            if (request.signal?.aborted) fail("RECOVERY_STATUS_CANCELLED");
            if (typeof error === "object" && error !== null && Reflect.get(error, "code") === "STORAGE_UNAVAILABLE") {
              published = Object.freeze({ kind: "unavailable" });
            } else fail("RECOVERY_EVIDENCE_CORRUPT");
          }
          aborted(request.signal);
          try {
            const value = await getControl(ref);
            control = value === null ? Object.freeze({ kind: "absent" }) : Object.freeze({ kind: "found", value });
          } catch (error) {
            if (request.signal?.aborted) fail("RECOVERY_STATUS_CANCELLED");
            if (typeof error === "object" && error !== null && Reflect.get(error, "code") === "STORAGE_UNAVAILABLE") {
              control = Object.freeze({ kind: "unavailable" });
            } else fail("RECOVERY_EVIDENCE_CORRUPT");
          }
          aborted(request.signal);
          reads.push(Object.freeze({ ref, published, control }));
        }
        const resource = buildRecoveryResourceProjectionV1(Object.freeze({
          sessionRef: operation.sessionRef,
          expectedRefs: refs,
          reads: Object.freeze(reads),
        }));
        const external = externalProjection(envelope);
        const attempts = operation.attempts.map((attempt) => Object.freeze({
          schemaVersion: 1 as const,
          ref: Object.freeze({ kind: "attempt" as const, id: attempt.id, revision: attempt.revision }),
          operationRef: operation.ref,
          state: attempt.state,
          ordinal: attempt.ordinal,
          aggregateDigest: envelope.valueDigest,
          ...(attempt.dispatchFingerprint ? { dispatchFenceDigest: attempt.dispatchFingerprint } : {}),
          ...(attempt.terminal ? { terminalBindingDigest: attempt.terminal.terminalFingerprint } : {}),
        }));
        const controlling = attempts.at(-1);
        const terminalBindingDigest = operation.terminal?.terminalFingerprint;
        observations.push(buildRecoveryOperationObservationV1(Object.freeze({
          schemaVersion: 1 as const,
          context: request.context,
          operation: Object.freeze({
            schemaVersion: 1 as const,
            ref: operation.ref,
            sessionRef: operation.sessionRef,
            state: operation.state,
            updatedAtMs: operation.updatedAtMs,
            aggregateDigest: envelope.valueDigest,
            ...(terminalBindingDigest ? { terminalBindingDigest } : {}),
          }),
          attempts: Object.freeze(attempts),
          ...(controlling ? { controllingAttemptRef: controlling.ref } : {}),
          externalOutcome: external.outcome,
          event: event.event,
          resource: resource.resource,
          coverage: Object.freeze({
            operation: "complete" as const,
            event: event.coverage,
            resource: resource.coverage,
            externalOutcome: external.coverage,
          }),
          requiredCapabilities: Object.freeze([]),
        })));
      }
      const counts = countsFor(observations);
      const sourceHealth = observations.some((item) => item.coverage.event === "unavailable")
        ? "event-degraded" as const
        : observations.some((item) => item.coverage.resource === "unavailable")
          ? "resource-degraded" as const
          : observations.some((item) => item.coverage.externalOutcome === "unavailable")
            ? "external-outcome-degraded" as const
            : "complete" as const;
      return buildRecoveryStatusWindowV1(Object.freeze({
        schemaVersion: 1 as const,
        scope: request.scope,
        snapshotGenerationDigest: snapshotDigest,
        sourceHealth,
        counts,
        observations: Object.freeze(observations.slice(0, request.itemLimit)),
        requiredCapabilities: Object.freeze([]),
      }));
    },
  });

  const capabilities: RecoveryCapabilityTruthPort = Object.freeze({
    async inspectRequired(
      request: Parameters<RecoveryCapabilityTruthPort["inspectRequired"]>[0],
    ) {
      aborted(request.signal);
      const truth = await inspectHostTruth(Object.freeze(request.signal ? { signal: request.signal } : {}));
      aborted(request.signal);
      const values = readClosed(truth, ["schemaVersion", "manifestDigest", "negotiatedDigest", "capabilities"]);
      if (!values || values.get("schemaVersion") !== 1 || typeof values.get("manifestDigest") !== "string" ||
        !DIGEST.test(values.get("manifestDigest") as string) || typeof values.get("negotiatedDigest") !== "string" ||
        !DIGEST.test(values.get("negotiatedDigest") as string) || !Array.isArray(values.get("capabilities"))) {
        fail("RECOVERY_EVIDENCE_CORRUPT");
      }
      const rows = values.get("capabilities") as unknown[];
      const byId = new Map<string, Readonly<{ id: string; major: 1; minor: number }>>();
      let previous = "";
      for (const raw of rows) {
        const row = readClosed(raw, ["id", "major", "minor"]);
        const id = row?.get("id");
        const minor = row?.get("minor");
        if (!row || typeof id !== "string" || !CAPABILITY_ID.test(id) || new TextEncoder().encode(id).byteLength > 128 ||
          id <= previous || row.get("major") !== 1 || typeof minor !== "number" || !Number.isSafeInteger(minor) ||
          Object.is(minor, -0) || minor < 0 || minor > 65_535) fail("RECOVERY_EVIDENCE_CORRUPT");
        previous = id;
        byId.set(id, Object.freeze({ id, major: 1, minor }));
      }
      const verdicts = request.requests.map((capabilityRequest: RecoveryCapabilityRequestV1) => {
        const available = byId.get(capabilityRequest.id);
        const verdict = available === undefined
          ? "missing" as const
          : capabilityRequest.minMajor !== 1 || available.minor < capabilityRequest.minMinor
            ? "incompatible" as const
            : "available" as const;
        return Object.freeze({ request: capabilityRequest, verdict });
      });
      return buildRecoveryCapabilityTruthV1(Object.freeze({
        schemaVersion: 1 as const,
        manifestDigest: values.get("manifestDigest") as Sha256Digest,
        negotiatedDigest: values.get("negotiatedDigest") as Sha256Digest,
        verdicts: Object.freeze(verdicts),
      }));
    },
  });

  return createRecoveryStatusApi(Object.freeze({
    source,
    capabilities,
    clock: Object.freeze({ now: () => now() }),
    classifier: createRecoveryClassifier(),
  }));
}
