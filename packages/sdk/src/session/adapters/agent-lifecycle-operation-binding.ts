import { encodeCanonicalJsonValueV1 } from "../../kernel/canonical-json.js";
import type { ExactRef } from "../../kernel/identity.js";
import { sha256Digest } from "../../kernel/sha256.js";
import { createRuntimeHostError } from "../../kernel/runtime-error.js";
import { copyOperationRecordForDomain } from "../core/domain/operation-aggregate.js";
import type {
  AgentLifecycleOperationBindingPortV1,
  AgentLifecycleOperationBindingResultV1,
  AgentLifecycleOperationFactCitationV1,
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
const FACTORY_REQUIRED = Object.freeze(["schemaVersion", "operations"]);
const BIND_REQUIRED = Object.freeze([
  "schemaVersion",
  "transitionId",
  "bindingFingerprint",
  "type",
  "beforeRunRef",
  "committedRunRef",
  "sessionRef",
  "operationRef",
  "sourceCommand",
  "projection",
  "expectation",
]);
const ENVELOPE_REQUIRED = Object.freeze(["ref", "ownerDigest", "valueDigest", "record"]);
const RECORD_REQUIRED = Object.freeze(["schemaVersion", "operation", "lastAcceptedClock", "commandFacts"]);
const FACT_REQUIRED = Object.freeze([
  "schemaVersion",
  "commandId",
  "commandFingerprint",
  "kind",
  "acceptedClock",
  "committedOperationRef",
]);
const FACT_OPTIONAL = Object.freeze(["changedAttemptRef", "eventIntent", "payload"]);
const CITE_ROWS = Object.freeze([
  Object.freeze({ expectedState: "prepared", origin: "start-prepare" }),
  Object.freeze({ expectedState: "running", origin: "stop-known-in-flight" }),
  Object.freeze({ expectedState: "completed", origin: "finalize-terminal-completed" }),
  Object.freeze({ expectedState: "failed", origin: "finalize-terminal-failed" }),
]);
const ENSURE_ROWS = Object.freeze([
  Object.freeze({ expectedState: "cancelled", origin: "stop-not-dispatched" }),
  Object.freeze({ expectedState: "reconciliation_required", origin: "direct-stop-unknown" }),
  Object.freeze({ expectedState: "reconciliation_required", origin: "commit-control-unknown" }),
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

type DecodedExpectation =
  | Readonly<{ mode: "cite_exact"; factRef: ExactRef<"operation">; expectedState: string; origin: string }>
  | Readonly<{ mode: "ensure_state"; expectedState: string; origin: string }>;

function decodeExpectation(value: unknown): DecodedExpectation | undefined {
  if (!isOrdinary(value)) return undefined;
  const mode = value.mode;
  if (mode === "cite_exact") {
    const snapshot = closedMap(value, ["mode", "factRef", "expectedState", "origin"]);
    if (!snapshot) return undefined;
    const factRef = asRef(snapshot.get("factRef"), "operation");
    const expectedState = snapshot.get("expectedState");
    const origin = snapshot.get("origin");
    if (!factRef || typeof expectedState !== "string" || typeof origin !== "string") return undefined;
    if (!CITE_ROWS.some((row) => row.expectedState === expectedState && row.origin === origin)) return undefined;
    return Object.freeze({ mode: "cite_exact", factRef, expectedState, origin });
  }
  if (mode === "ensure_state") {
    const snapshot = closedMap(value, ["mode", "expectedState", "origin"]);
    if (!snapshot) return undefined;
    const expectedState = snapshot.get("expectedState");
    const origin = snapshot.get("origin");
    if (typeof expectedState !== "string" || typeof origin !== "string") return undefined;
    if (!ENSURE_ROWS.some((row) => row.expectedState === expectedState && row.origin === origin)) return undefined;
    return Object.freeze({ mode: "ensure_state", expectedState, origin });
  }
  return undefined;
}

type DecodedFact = Readonly<{
  commandId: `sha256:${string}`;
  commandFingerprint: `sha256:${string}`;
  committedOperationRef: ExactRef<"operation">;
}>;

function decodeFacts(value: unknown): readonly DecodedFact[] | undefined {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) return undefined;
  const output: DecodedFact[] = [];
  for (const row of value) {
    const fact = closedMap(row, FACT_REQUIRED, FACT_OPTIONAL);
    if (!fact || fact.get("schemaVersion") !== 1) return undefined;
    const commandId = asDigest(fact.get("commandId"));
    const commandFingerprint = asDigest(fact.get("commandFingerprint"));
    const committed = asRef(fact.get("committedOperationRef"), "operation");
    if (!commandId || !commandFingerprint || !committed) return undefined;
    output.push(Object.freeze({ commandId, commandFingerprint, committedOperationRef: committed }));
  }
  return Object.freeze(output);
}

export function createAgentLifecycleOperationBindingAdapterV1(
  input: unknown,
): AgentLifecycleOperationBindingPortV1 {
  const factory = closedMap(input, FACTORY_REQUIRED);
  if (!factory || factory.get("schemaVersion") !== 1) throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  const operations = factory.get("operations");
  if (!isOrdinary(operations) || typeof operations.get !== "function") {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const get = Function.prototype.bind.call(operations.get, operations) as (id: string) => Promise<unknown>;
  return Object.freeze({
    async bind(raw: unknown): Promise<AgentLifecycleOperationBindingResultV1> {
      const request = closedMap(raw, BIND_REQUIRED);
      if (!request || request.get("schemaVersion") !== 1) {
        return { status: "error", code: "RECONCILIATION_REQUIRED" };
      }
      const operationRef = asRef(request.get("operationRef"), "operation");
      const sessionRef = asRef(request.get("sessionRef"), "session");
      const bindingFingerprint = asDigest(request.get("bindingFingerprint"));
      const expectation = decodeExpectation(request.get("expectation"));
      if (!operationRef || !sessionRef || !bindingFingerprint || !expectation) {
        return { status: "error", code: "RECONCILIATION_REQUIRED" };
      }
      let envelope: unknown;
      try {
        envelope = await get(operationRef.id);
      } catch {
        return { status: "error", code: "AGENT_LIFECYCLE_RELATION_UNAVAILABLE" };
      }
      if (envelope === null || envelope === undefined) {
        return { status: "error", code: "RECONCILIATION_REQUIRED" };
      }
      const citation = citeFact(envelope, operationRef, sessionRef, expectation);
      if (!citation) return { status: "error", code: "RECONCILIATION_REQUIRED" };
      const token = relationToken(citation);
      if (typeof token !== "string") return { status: "error", code: "RECONCILIATION_REQUIRED" };
      return {
        status: "ok",
        binding: Object.freeze({
          schemaVersion: 1 as const,
          bindingFingerprint,
          operationFact: citation,
          relationReceipt: Object.freeze({
            schemaVersion: 1 as const,
            relationToken: token,
            requestFingerprint: bindingFingerprint,
          }),
        }),
      };
    },
  });
}

function citeFact(
  envelope: unknown,
  operationRef: ExactRef<"operation">,
  sessionRef: ExactRef<"session">,
  expectation: DecodedExpectation,
): AgentLifecycleOperationFactCitationV1 | undefined {
  const snapshot = closedMap(envelope, ENVELOPE_REQUIRED);
  if (!snapshot) return undefined;
  if (!asRef(snapshot.get("ref"), "operation.aggregate") || !asDigest(snapshot.get("ownerDigest")) || !asDigest(snapshot.get("valueDigest"))) {
    return undefined;
  }
  const record = closedMap(snapshot.get("record"), RECORD_REQUIRED);
  if (!record || record.get("schemaVersion") !== 1) return undefined;
  const operation = copyOperationRecordForDomain(record.get("operation"));
  const facts = decodeFacts(record.get("commandFacts"));
  if (!operation || !facts || operation.kind !== "agent_run" || operation.state !== expectation.expectedState) {
    return undefined;
  }
  if (!sameRef(operation.sessionRef, sessionRef) || operation.ref.id !== operationRef.id) return undefined;
  if (operation.ref.revision !== facts.length || facts.length === 0) return undefined;
  if (expectation.mode === "cite_exact") {
    const hit = facts.find((row) => sameRef(row.committedOperationRef, expectation.factRef));
    return hit
      ? Object.freeze({
          ref: hit.committedOperationRef,
          commandId: hit.commandId,
          commandFingerprint: hit.commandFingerprint,
        })
      : undefined;
  }
  const last = facts[facts.length - 1];
  if (!last) return undefined;
  return Object.freeze({
    ref: last.committedOperationRef,
    commandId: last.commandId,
    commandFingerprint: last.commandFingerprint,
  });
}

function relationToken(citation: AgentLifecycleOperationFactCitationV1): string | undefined {
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value: {
      ref: { kind: citation.ref.kind, id: citation.ref.id, revision: citation.ref.revision },
      commandId: citation.commandId,
      commandFingerprint: citation.commandFingerprint,
    },
    limits: AGENT_LIFECYCLE_HASH_LIMITS_V1,
  });
  if (encoded.status !== "valid") return undefined;
  const prefix = UTF8.encode("prologue-agent-lifecycle-relation-v1\0");
  const combined = new Uint8Array(prefix.byteLength + encoded.bytes.byteLength);
  combined.set(prefix, 0);
  combined.set(encoded.bytes, prefix.byteLength);
  const token = sha256Digest(combined);
  if (!DIGEST.test(token) || UTF8.encode(token).byteLength > 512) return undefined;
  return token;
}
