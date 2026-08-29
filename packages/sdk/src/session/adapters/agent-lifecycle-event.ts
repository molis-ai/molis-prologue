import { encodeCanonicalJsonValueV1 } from "../../kernel/canonical-json.js";
import type { ExactRef } from "../../kernel/identity.js";
import { sha256Digest } from "../../kernel/sha256.js";
import { createRuntimeHostError } from "../../kernel/runtime-error.js";
import { validateCanonicalEventIntent, type CanonicalEventIntentV1 } from "../core/domain/event.js";
import type {
  AgentLifecycleEventAppendErrorCodeV1,
  AgentLifecycleEventAppendResultV1,
  AgentLifecycleEventPortV1,
} from "../core/ports/agent-lifecycle.js";

const AGENT_LIFECYCLE_HASH_LIMITS_V1 = Object.freeze({
  maxDepth: 8,
  maxNodes: 4096,
  maxObjectProperties: 32,
  maxArrayItems: 64,
  maxStringUtf8Bytes: 65536,
  maxCanonicalBytes: 262144,
});
const UTF8 = new TextEncoder();
const DIGEST = /^sha256:[a-f0-9]{64}$/;
const EVENT_ID = /^evt_run_[a-f0-9]{64}$/;
const FACTORY_REQUIRED = Object.freeze(["schemaVersion", "journal"]);
const INTENT_REQUIRED = Object.freeze([
  "schemaVersion",
  "eventId",
  "streamRef",
  "occurredAtMs",
  "kind",
  "operationRef",
  "payloadSchemaVersion",
  "safePayload",
  "source",
]);
const SOURCE_REQUIRED = Object.freeze(["kind", "ref", "transitionId", "transitionFingerprint", "operationFact"]);
const FACT_REQUIRED = Object.freeze(["ref", "commandId", "commandFingerprint"]);
const PAYLOAD_REQUIRED = Object.freeze(["schemaVersion", "sessionRef", "runRef", "operationRef", "type", "cause", "status"]);
const JOURNAL_CODES = new Set([
  "EVENT_INVALID",
  "EVENT_GAP",
  "EVENT_SEQUENCE_CONFLICT",
  "IDEMPOTENCY_CONFLICT",
  "RECONCILIATION_REQUIRED",
]);
const KIND_ROWS = Object.freeze([
  Object.freeze({ kind: "agent.session_start", type: "SessionStart", cause: "run_created", status: "prepared" }),
  Object.freeze({ kind: "agent.session_end", type: "SessionEnd", cause: "run_completed", status: "completed" }),
  Object.freeze({ kind: "agent.session_end", type: "SessionEnd", cause: "run_failed", status: "failed" }),
  Object.freeze({ kind: "agent.stop", type: "Stop", cause: "stop_command", status: "cancellation_requested" }),
  Object.freeze({ kind: "agent.stop", type: "Stop", cause: "stop_command", status: "cancelled" }),
  Object.freeze({ kind: "agent.stop_failure", type: "StopFailure", cause: "external_outcome_unknown", status: "reconciliation_required" }),
]);

function isOrdinary(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null) return false;
  try {
    return Object.getPrototypeOf(value) === Object.prototype;
  } catch {
    return false;
  }
}

function closedMap(value: unknown, required: readonly string[], optional: readonly string[] = []): Map<string, unknown> | undefined {
  if (!isOrdinary(value)) return undefined;
  const allowed = new Set([...required, ...optional]);
  const keys = Reflect.ownKeys(value);
  if (keys.some((key) => typeof key !== "string")) return undefined;
  const values = new Map<string, unknown>();
  for (const key of keys as string[]) {
    if (!allowed.has(key)) return undefined;
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true || descriptor.value === undefined) {
      return undefined;
    }
    values.set(key, descriptor.value);
  }
  for (const name of required) {
    if (!values.has(name)) return undefined;
  }
  return values;
}

function asRef<K extends string>(value: unknown, kind: K): ExactRef<K> | undefined {
  const snapshot = closedMap(value, ["kind", "id", "revision"]);
  if (!snapshot) return undefined;
  const id = snapshot.get("id");
  const revision = snapshot.get("revision");
  if (snapshot.get("kind") !== kind || typeof id !== "string" || !Number.isInteger(revision) || (revision as number) < 1) {
    return undefined;
  }
  return Object.freeze({ kind, id, revision: revision as number });
}

function asDigest(value: unknown): `sha256:${string}` | undefined {
  return typeof value === "string" && DIGEST.test(value) ? value as `sha256:${string}` : undefined;
}

function sameRef<K extends string>(left: ExactRef<K>, right: ExactRef<K>): boolean {
  return left.kind === right.kind && left.id === right.id && left.revision === right.revision;
}

function decodeSource(value: unknown): CanonicalEventIntentV1["source"] | undefined {
  const source = closedMap(value, SOURCE_REQUIRED);
  if (!source || source.get("kind") !== "agent-run-transition-fact") return undefined;
  const ref = asRef(source.get("ref"), "agent-run");
  const transitionId = asDigest(source.get("transitionId"));
  const transitionFingerprint = asDigest(source.get("transitionFingerprint"));
  const fact = closedMap(source.get("operationFact"), FACT_REQUIRED);
  if (!ref || !transitionId || !transitionFingerprint || !fact) return undefined;
  const operationFactRef = asRef(fact.get("ref"), "operation");
  const commandId = asDigest(fact.get("commandId"));
  const commandFingerprint = asDigest(fact.get("commandFingerprint"));
  if (!operationFactRef || !commandId || !commandFingerprint) return undefined;
  return Object.freeze({
    kind: "agent-run-transition-fact" as const,
    ref,
    transitionId,
    transitionFingerprint,
    operationFact: Object.freeze({
      ref: operationFactRef,
      commandId,
      commandFingerprint,
    }),
  });
}

function decodePayload(kind: unknown, value: unknown): CanonicalEventIntentV1["safePayload"] | undefined {
  const payload = closedMap(value, PAYLOAD_REQUIRED);
  if (!payload || payload.get("schemaVersion") !== 1 || typeof kind !== "string") return undefined;
  const sessionRef = asRef(payload.get("sessionRef"), "session");
  const runRef = asRef(payload.get("runRef"), "agent-run");
  const operationRef = asRef(payload.get("operationRef"), "operation");
  const type = payload.get("type");
  const cause = payload.get("cause");
  const status = payload.get("status");
  if (!sessionRef || !runRef || !operationRef || typeof type !== "string" || typeof cause !== "string" || typeof status !== "string") {
    return undefined;
  }
  if (!KIND_ROWS.some((row) => row.kind === kind && row.type === type && row.cause === cause && row.status === status)) {
    return undefined;
  }
  return Object.freeze({
    schemaVersion: 1 as const,
    sessionRef: Object.freeze({ kind: sessionRef.kind, id: sessionRef.id, revision: sessionRef.revision }),
    runRef: Object.freeze({ kind: runRef.kind, id: runRef.id, revision: runRef.revision }),
    operationRef: Object.freeze({ kind: operationRef.kind, id: operationRef.id, revision: operationRef.revision }),
    type,
    cause,
    status,
  });
}

export function createAgentLifecycleEventAdapterV1(input: unknown): AgentLifecycleEventPortV1 {
  const factory = closedMap(input, FACTORY_REQUIRED);
  if (!factory || factory.get("schemaVersion") !== 1) throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  const journal = factory.get("journal");
  if (!isOrdinary(journal) || typeof journal.append !== "function") {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const append = Function.prototype.bind.call(journal.append, journal) as (input: unknown) => Promise<unknown>;
  return Object.freeze({
    async append(raw: unknown): Promise<AgentLifecycleEventAppendResultV1> {
      const intent = closedMap(raw, INTENT_REQUIRED);
      if (!intent || intent.get("schemaVersion") !== 1) {
        return { status: "error", code: "EVENT_INVALID" };
      }
      const eventId = intent.get("eventId");
      const streamRef = asRef(intent.get("streamRef"), "event-stream");
      const operationRef = asRef(intent.get("operationRef"), "operation");
      const occurredAtMs = intent.get("occurredAtMs");
      const kind = intent.get("kind");
      const source = decodeSource(intent.get("source"));
      const safePayload = decodePayload(kind, intent.get("safePayload"));
      if (
        typeof eventId !== "string" ||
        !EVENT_ID.test(eventId) ||
        !streamRef ||
        !operationRef ||
        !Number.isInteger(occurredAtMs) ||
        intent.get("payloadSchemaVersion") !== 1 ||
        !source ||
        !safePayload
      ) {
        return { status: "error", code: "EVENT_INVALID" };
      }
      const canonical = validateCanonicalEventIntent(Object.freeze({
        schemaVersion: 1 as const,
        eventId,
        streamRef,
        occurredAtMs: occurredAtMs as number,
        kind,
        operationRef,
        payloadSchemaVersion: 1 as const,
        safePayload,
        source,
      }));
      if (!canonical.ok) return { status: "error", code: "EVENT_INVALID" };
      try {
        const receipt = await append(Object.freeze({ intent: canonical.value }));
        return projectReceipt(canonical.value, receipt);
      } catch (error) {
        const code = error && typeof error === "object" && "code" in error
          ? String((error as { code: unknown }).code)
          : "";
        if (JOURNAL_CODES.has(code)) {
          return { status: "error", code: code as AgentLifecycleEventAppendErrorCodeV1 };
        }
        return { status: "error", code: "RECONCILIATION_REQUIRED" };
      }
    },
  });
}

function projectReceipt(
  intent: CanonicalEventIntentV1,
  receipt: unknown,
): AgentLifecycleEventAppendResultV1 {
  if (!isOrdinary(receipt)) return { status: "error", code: "RECONCILIATION_REQUIRED" };
  const streamRef = asRef(receipt.streamRef, "event-stream");
  const eventId = receipt.eventId;
  if (!streamRef || eventId !== intent.eventId || !sameRef(streamRef, intent.streamRef)) {
    return { status: "error", code: "RECONCILIATION_REQUIRED" };
  }
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value: {
      streamRef: { kind: streamRef.kind, id: streamRef.id, revision: streamRef.revision },
      eventId,
    },
    limits: AGENT_LIFECYCLE_HASH_LIMITS_V1,
  });
  if (encoded.status !== "valid") return { status: "error", code: "RECONCILIATION_REQUIRED" };
  const prefix = UTF8.encode("prologue-agent-lifecycle-event-receipt-v1\0");
  const combined = new Uint8Array(prefix.byteLength + encoded.bytes.byteLength);
  combined.set(prefix, 0);
  combined.set(encoded.bytes, prefix.byteLength);
  const token = sha256Digest(combined);
  if (!DIGEST.test(token) || UTF8.encode(token).byteLength > 512) {
    return { status: "error", code: "RECONCILIATION_REQUIRED" };
  }
  return {
    status: "ok",
    receipt: Object.freeze({
      schemaVersion: 1 as const,
      streamRef,
      eventId: eventId as `evt_run_${string}`,
      receiptToken: token,
    }),
  };
}
