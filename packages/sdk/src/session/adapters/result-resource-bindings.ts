import { decodeExactRefV1 } from "../../kernel/core/index.js";
import {
  deriveOwnerNamespaceDigest,
  validateAppIdentity,
  type ExactRef,
  type RuntimeIdentity,
} from "../../kernel/identity.js";
import { sha256Digest } from "../../kernel/sha256.js";
import { canonicalizeSessionStoredRecordV1 } from "./atomic-session-repository.js";
import { encodeOperationStoredRecordV1 } from "./atomic-operation-repository.js";
import type {
  ResultResourceAttemptBindingPort,
  ResultResourceSessionBindingPort,
} from "../core/ports/result-resource-prerequisites.js";
import type { OperationRepository } from "../core/ports/operation-repository.js";
import type { SessionRepository } from "../core/ports/session-repository.js";

const ENCODER = new TextEncoder();
const DIGEST = /^sha256:[a-f0-9]{64}$/;
const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;

type ExactData = Readonly<{ values: ReadonlyMap<string, unknown> }>;
type BindingFailureCode =
  | "RESOURCE_NOT_FOUND"
  | "RESOURCE_REGENERATION_ATTEMPT_INVALID"
  | "RESOURCE_UNAVAILABLE"
  | "RECONCILIATION_REQUIRED";

export interface ResultResourceProductionBindings {
  readonly sessionBindings: ResultResourceSessionBindingPort;
  readonly attemptBindings: ResultResourceAttemptBindingPort;
}

function fail(code: BindingFailureCode): never {
  throw Object.freeze({ code });
}

function readExact(input: unknown, required: readonly string[], optional: readonly string[] = []): ExactData | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const keys = Reflect.ownKeys(input);
    if (keys.length < required.length || keys.length > required.length + optional.length) return undefined;
    const values = new Map<string, unknown>();
    for (const key of keys) {
      if (typeof key !== "string" || (!required.includes(key) && !optional.includes(key))) return undefined;
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (!descriptor || !("value" in descriptor) || !descriptor.enumerable || descriptor.value === undefined) return undefined;
      values.set(key, descriptor.value);
    }
    if (required.some((key) => !values.has(key))) return undefined;
    return Object.freeze({ values });
  } catch {
    return undefined;
  }
}

function copyRef<K extends string>(input: unknown, kind: K): ExactRef<K> | undefined {
  const decoded = decodeExactRefV1(input, kind);
  return decoded.status === "ok" ? Object.freeze({ ...decoded.value }) : undefined;
}

function copyOperationAggregateRef(input: unknown): ExactRef<"operation.aggregate"> | undefined {
  const data = readExact(input, ["kind", "id", "revision"]);
  const id = data?.values.get("id");
  const revision = data?.values.get("revision");
  if (
    data?.values.get("kind") !== "operation.aggregate" ||
    typeof id !== "string" || !SAFE_ID.test(id) ||
    typeof revision !== "number" || !Number.isInteger(revision) || Object.is(revision, -0) ||
    revision < 1 || revision > 2_147_483_647
  ) return undefined;
  return Object.freeze({ kind: "operation.aggregate", id, revision });
}

function sameRef<K extends string>(left: ExactRef<K>, right: ExactRef<K>): boolean {
  return left.kind === right.kind && left.id === right.id && left.revision === right.revision;
}

function ownCode(input: unknown): unknown {
  if ((typeof input !== "object" && typeof input !== "function") || input === null) return undefined;
  try {
    const descriptor = Object.getOwnPropertyDescriptor(input, "code");
    return descriptor && "value" in descriptor ? descriptor.value : undefined;
  } catch {
    return undefined;
  }
}

function mapRepositoryFailure(error: unknown): never {
  const code = ownCode(error);
  if (code === "RUNTIME_NOT_READY" || code === "HOST_CAPABILITY_MISSING" || code === "STORAGE_UNAVAILABLE") {
    return fail("RESOURCE_UNAVAILABLE");
  }
  return fail("RECONCILIATION_REQUIRED");
}

function copyRuntimeIdentity(input: unknown): Readonly<RuntimeIdentity> | undefined {
  const data = readExact(input, ["app", "ownerSubjectId", "runtimeInstanceId", "namespaceDigest"]);
  if (!data) return undefined;
  const ownerSubjectId = data.values.get("ownerSubjectId");
  const runtimeInstanceId = data.values.get("runtimeInstanceId");
  const namespaceDigest = data.values.get("namespaceDigest");
  if (
    typeof ownerSubjectId !== "string" || !SAFE_ID.test(ownerSubjectId) ||
    typeof runtimeInstanceId !== "string" || !SAFE_ID.test(runtimeInstanceId) ||
    typeof namespaceDigest !== "string" || !DIGEST.test(namespaceDigest)
  ) return undefined;
  try {
    const app = validateAppIdentity(data.values.get("app"));
    const expected = deriveOwnerNamespaceDigest({ appId: app.appId, ownerSubjectId });
    if (namespaceDigest !== expected) return undefined;
    return Object.freeze({ app, ownerSubjectId, runtimeInstanceId, namespaceDigest });
  } catch {
    return undefined;
  }
}

function validateSessionEnvelope(input: unknown, runtimeIdentity: Readonly<RuntimeIdentity>): Readonly<{
  ref: ExactRef<"session">;
  valueDigest: `sha256:${string}`;
  state: "active" | "archived" | "purging" | "purged";
}> | "foreign" | undefined {
  const envelope = readExact(input, ["ref", "valueDigest", "record"]);
  const valueDigest = envelope?.values.get("valueDigest");
  const recordValue = envelope?.values.get("record");
  if (!envelope || typeof valueDigest !== "string" || !DIGEST.test(valueDigest)) return undefined;
  let canonicalized: ReturnType<typeof canonicalizeSessionStoredRecordV1>;
  try {
    canonicalized = canonicalizeSessionStoredRecordV1(recordValue);
  } catch {
    return undefined;
  }
  if (sha256Digest(canonicalized.bytes) !== valueDigest) return undefined;
  const ref = copyRef(envelope.values.get("ref"), "session");
  const { core } = canonicalized.record;
  const coreRef = core.ref;
  const ownerAppId = core.owner.appId;
  const ownerSubjectId = core.owner.ownerSubjectId;
  const ownerNamespaceDigest = core.ownerNamespaceDigest;
  const state = core.state;
  if (!ref || !sameRef(ref, coreRef)) return undefined;
  let derivedOwnerNamespaceDigest: `sha256:${string}`;
  try {
    derivedOwnerNamespaceDigest = deriveOwnerNamespaceDigest({ appId: ownerAppId, ownerSubjectId });
  } catch {
    return undefined;
  }
  if (derivedOwnerNamespaceDigest !== ownerNamespaceDigest) return undefined;
  if (
    ownerAppId !== runtimeIdentity.app.appId ||
    ownerSubjectId !== runtimeIdentity.ownerSubjectId ||
    ownerNamespaceDigest !== runtimeIdentity.namespaceDigest
  ) return "foreign";
  return Object.freeze({
    ref,
    valueDigest: valueDigest as `sha256:${string}`,
    state,
  });
}

function validatedOperationEnvelope(input: unknown, namespaceDigest: `sha256:${string}`): Readonly<{
  operationRef: ExactRef<"operation">;
  sessionRef: ExactRef<"session">;
  facts: readonly Readonly<{
    kind: string;
    commandFingerprint: `sha256:${string}`;
    committedOperationRef: ExactRef<"operation">;
    changedAttemptRef?: ExactRef<"attempt">;
  }>[];
}> | "foreign" | undefined {
  const envelope = readExact(input, ["ref", "ownerDigest", "valueDigest", "record"]);
  if (!envelope) return undefined;
  const ownerDigest = envelope.values.get("ownerDigest");
  if (typeof ownerDigest !== "string" || !DIGEST.test(ownerDigest)) return undefined;
  if (ownerDigest !== namespaceDigest) return "foreign";
  const aggregateRef = copyOperationAggregateRef(envelope.values.get("ref"));
  const valueDigest = envelope.values.get("valueDigest");
  const recordValue = envelope.values.get("record");
  if (!aggregateRef || typeof valueDigest !== "string" || !DIGEST.test(valueDigest) || typeof recordValue !== "object" || recordValue === null) return undefined;
  let canonical: Uint8Array;
  try {
    canonical = encodeOperationStoredRecordV1(recordValue as Parameters<typeof encodeOperationStoredRecordV1>[0]);
  } catch {
    return undefined;
  }
  if (sha256Digest(canonical) !== valueDigest) return undefined;
  const record = readExact(recordValue, ["schemaVersion", "operation", "lastAcceptedClock", "commandFacts"]);
  const operation = record && readExact(record.values.get("operation"), ["schemaVersion", "ref", "kind", "sessionRef", "state", "inputFingerprint", "attempts", "createdAtMs", "updatedAtMs"], ["retryOf", "terminal", "reconciliationEvidenceDigest"]);
  const operationRef = operation && copyRef(operation.values.get("ref"), "operation");
  const sessionRef = operation && copyRef(operation.values.get("sessionRef"), "session");
  const factsValue = record?.values.get("commandFacts");
  if (!record || record.values.get("schemaVersion") !== 1 || !operation || operation.values.get("schemaVersion") !== 1 || !operationRef || !sessionRef || operationRef.id !== aggregateRef.id || !Array.isArray(factsValue)) return undefined;
  return Object.freeze({ operationRef, sessionRef, facts: factsValue });
}

export function createResultResourceProductionBindings(input: Readonly<{
  runtimeIdentity: RuntimeIdentity;
  sessionRepository: SessionRepository;
  operationRepository: OperationRepository;
}>): ResultResourceProductionBindings {
  const factory = readExact(input, ["runtimeIdentity", "sessionRepository", "operationRepository"]);
  const runtimeIdentity = factory && copyRuntimeIdentity(factory.values.get("runtimeIdentity"));
  const sessionRepository = factory?.values.get("sessionRepository");
  const operationRepository = factory?.values.get("operationRepository");
  const getSession = sessionRepository && typeof sessionRepository === "object"
    ? Object.getOwnPropertyDescriptor(sessionRepository, "getSession")
    : undefined;
  const getOperation = operationRepository && typeof operationRepository === "object"
    ? Object.getOwnPropertyDescriptor(operationRepository, "get")
    : undefined;
  if (!runtimeIdentity || !getSession || !("value" in getSession) || typeof getSession.value !== "function" || !getOperation || !("value" in getOperation) || typeof getOperation.value !== "function") {
    throw new TypeError("RUNTIME_OPTIONS_INVALID");
  }
  const capturedSessionRepository = sessionRepository as SessionRepository;
  const capturedOperationRepository = operationRepository as OperationRepository;
  const capturedGetSession = getSession.value as SessionRepository["getSession"];
  const capturedGetOperation = getOperation.value as OperationRepository["get"];

  const sessionBindings: ResultResourceSessionBindingPort = Object.freeze({
    async bindForResource(request: Parameters<ResultResourceSessionBindingPort["bindForResource"]>[0]) {
      let raw: unknown;
      try {
        raw = await capturedGetSession.call(capturedSessionRepository, request.sessionRef.id);
      } catch (error) {
        return mapRepositoryFailure(error);
      }
      if (raw === null) return fail("RESOURCE_NOT_FOUND");
      const session = validateSessionEnvelope(raw, runtimeIdentity);
      if (session === "foreign") return fail("RESOURCE_NOT_FOUND");
      if (!session) return fail("RECONCILIATION_REQUIRED");
      if (!sameRef(session.ref, request.sessionRef) || (session.state !== "active" && session.state !== "archived")) return fail("RESOURCE_NOT_FOUND");
      const resourceFenceDigest = sha256Digest(ENCODER.encode(
        `prologue.session.resource-fence.v1\0${runtimeIdentity.namespaceDigest}\0${session.ref.id}\0${session.ref.revision}\0${session.state}\0${session.valueDigest}`,
      ));
      return Object.freeze({ sessionRef: session.ref, stateAtFence: session.state, resourceFenceDigest });
    },
  });

  const attemptBindings: ResultResourceAttemptBindingPort = Object.freeze({
    async bindDispatchedAttempt(request: Parameters<ResultResourceAttemptBindingPort["bindDispatchedAttempt"]>[0]) {
      let raw: unknown;
      try {
        raw = await capturedGetOperation.call(capturedOperationRepository, request.operationRef.id);
      } catch (error) {
        return mapRepositoryFailure(error);
      }
      if (raw === null) return fail("RESOURCE_REGENERATION_ATTEMPT_INVALID");
      const operation = validatedOperationEnvelope(raw, runtimeIdentity.namespaceDigest);
      if (operation === "foreign") return fail("RESOURCE_REGENERATION_ATTEMPT_INVALID");
      if (!operation) return fail("RECONCILIATION_REQUIRED");
      if (operation.operationRef.id !== request.operationRef.id || operation.operationRef.revision < request.operationRef.revision || !sameRef(operation.sessionRef, request.sessionRef)) {
        return fail("RESOURCE_REGENERATION_ATTEMPT_INVALID");
      }
      const targets = operation.facts.flatMap((fact, index) => {
        if (
          (fact.kind !== "mark-dispatched" && fact.kind !== "mark-receiving") ||
          !sameRef(fact.committedOperationRef, request.operationRef) ||
          !fact.changedAttemptRef ||
          !sameRef(fact.changedAttemptRef, request.attemptRef)
        ) return [];
        return [Object.freeze({ fact, index })];
      });
      if (targets.length !== 1) return fail("RESOURCE_REGENERATION_ATTEMPT_INVALID");
      const target = targets[0]!;
      let dispatchFenceDigest = target.fact.commandFingerprint;
      if (target.fact.kind === "mark-receiving") {
        const dispatches = operation.facts.slice(0, target.index).filter((fact) =>
          fact.kind === "mark-dispatched" &&
          fact.committedOperationRef.id === request.operationRef.id &&
          fact.changedAttemptRef?.id === request.attemptRef.id
        );
        if (dispatches.length !== 1) return fail("RESOURCE_REGENERATION_ATTEMPT_INVALID");
        dispatchFenceDigest = dispatches[0]!.commandFingerprint;
      }
      return Object.freeze({
        operationRef: Object.freeze({ ...request.operationRef }),
        attemptRef: Object.freeze({ ...request.attemptRef }),
        sessionRef: Object.freeze({ ...request.sessionRef }),
        dispatchFenceDigest,
        purpose: request.purpose,
      });
    },
  });

  return Object.freeze({ sessionBindings, attemptBindings });
}
