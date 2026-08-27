import { computeAtomicCommitFingerprint } from "../../kernel/atomic-commit-fingerprint.js";
import type { AtomicStorePort } from "../../kernel/store.js";
import type { ClockPort } from "../../kernel/clock.js";
import type { ExactRef, OwnerScope } from "../../kernel/identity.js";
import { requireExactRef } from "../core/domain/exact-ref.js";
import {
  canonicalizeAgentStartInput,
  type CanonicalAgentStartCommandV1,
} from "../core/domain/start-input.js";
import type { SessionSnapshot } from "../../session/public/session.js";
import {
  AGENT_RESOLUTION_RECEIPT_CODEC,
  buildCommittedReceipt,
  computeReceiptRowId,
  createAgentResolutionError,
  type AgentResolutionDurableRecordV1,
  type AgentResolutionError,
  type AgentResolutionErrorCode,
  type AgentResolutionReasonCode,
  type AgentResolveStartResultV1,
} from "../core/domain/resolution-receipt.js";
import { projectPermissionCompositionSlotsV1 } from "../core/domain/permission-composition-slots.js";
import {
  resolveDefaultExecutorV1,
  type AgentResolverPortsV1,
} from "../core/application/default-executor-resolver.js";
import {
  mergeResolutionV1,
  type AgentMergeLayerV1,
} from "../core/application/resolution-merge.js";
import {
  freezeEffectiveCapabilities,
  type FreezeByKindV1,
  type ResolutionSnapshotLookupV1,
} from "./freeze-capabilities.js";

const RECEIPT_KIND = "agent-resolution-receipt";
const ENVELOPE_ALLOWLIST = Object.freeze([
  "schemaVersion",
  "startInput",
  "runtime",
  "ports",
  "layers",
  "session",
  "snapshots",
  "freezeByKind",
  "store",
  "clock",
  "capabilityContextDigest",
  "signal",
]);
const ENVELOPE_REQUIRED = Object.freeze([
  "schemaVersion",
  "startInput",
  "runtime",
  "ports",
  "layers",
  "session",
  "snapshots",
  "freezeByKind",
  "store",
  "clock",
  "capabilityContextDigest",
]);
const LAYER_REQUIRED = Object.freeze(["runtime", "host"]);

type ClosedObject = Readonly<{
  keys: readonly string[];
  values: ReadonlyMap<string, unknown>;
}>;

class DecodeFailure {
  readonly error: AgentResolutionError;
  constructor(error: AgentResolutionError) {
    this.error = error;
  }
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function minUtf16(keys: readonly string[]): string | undefined {
  let best: string | undefined;
  for (const key of keys) {
    if (best === undefined || key < best) best = key;
  }
  return best;
}

function extraKey(keys: readonly string[], allow: ReadonlySet<string>): string | undefined {
  const unknown: string[] = [];
  for (const key of keys) {
    if (!allow.has(key)) unknown.push(key);
  }
  return minUtf16(unknown);
}

function firstMissing(values: ReadonlyMap<string, unknown>, required: readonly string[]): string | undefined {
  for (const key of required) {
    if (!values.has(key)) return key;
  }
  return undefined;
}

function childPointer(parent: string, token: string): string {
  return `${parent}/${token.replace(/~/g, "~0").replace(/\//g, "~1")}`;
}

function fail(
  code: AgentResolutionErrorCode,
  reasonCode: AgentResolutionReasonCode,
  field: string,
  extra?: Readonly<{ capability?: string; limit?: number; refKind?: string; refId?: string; refRevision?: number; layer?: string }>,
): never {
  throw new DecodeFailure(createAgentResolutionError({
    code,
    reasonCode,
    field,
    ...extra,
  }));
}

function failShape(field: string): never {
  fail("AGENT_INPUT_INVALID", "invalid_shape", field);
}

function readClosedObject(value: unknown): ClosedObject | undefined {
  try {
    if (typeof value !== "object" || value === null) return undefined;
    if (Object.getPrototypeOf(value) !== Object.prototype) return undefined;
    const ownKeys = Reflect.ownKeys(value);
    const keys: string[] = [];
    const values = new Map<string, unknown>();
    for (const key of ownKeys) {
      if (typeof key !== "string") return undefined;
      const descriptor = Reflect.getOwnPropertyDescriptor(value, key);
      if (
        descriptor === undefined ||
        !isDataDescriptor(descriptor) ||
        descriptor.enumerable !== true
      ) {
        return undefined;
      }
      keys.push(key);
      values.set(key, descriptor.value);
    }
    return Object.freeze({ keys: Object.freeze(keys), values });
  } catch {
    return undefined;
  }
}

function requireObject(value: unknown, field: string): ClosedObject {
  const object = readClosedObject(value);
  if (!object) failShape(field);
  return object;
}

function projectForeignError(error: Readonly<{
  code: string;
  category?: string;
  safeContext: Readonly<{
    field: string;
    reasonCode: string;
    capability?: string;
    limit?: number;
    refKind?: string;
    refId?: string;
    refRevision?: number;
    layer?: string;
  }>;
}>): AgentResolutionError {
  const extra: {
    capability?: string;
    limit?: number;
    refKind?: string;
    refId?: string;
    refRevision?: number;
    layer?: string;
  } = {};
  if (error.safeContext.capability !== undefined) extra.capability = error.safeContext.capability;
  if (error.safeContext.limit !== undefined) extra.limit = error.safeContext.limit;
  if (error.safeContext.refKind !== undefined) extra.refKind = error.safeContext.refKind;
  if (error.safeContext.refId !== undefined) extra.refId = error.safeContext.refId;
  if (error.safeContext.refRevision !== undefined) extra.refRevision = error.safeContext.refRevision;
  if (error.safeContext.layer !== undefined) extra.layer = error.safeContext.layer;
  const projected: {
    code: AgentResolutionErrorCode;
    reasonCode: AgentResolutionReasonCode;
    field: string;
    category?: AgentResolutionError["category"];
    capability?: string;
    limit?: number;
    refKind?: string;
    refId?: string;
    refRevision?: number;
    layer?: string;
  } = {
    code: error.code as AgentResolutionErrorCode,
    reasonCode: error.safeContext.reasonCode,
    field: error.safeContext.field,
    ...extra,
  };
  if (error.category === "validation" || error.category === "unavailable" || error.category === "conflict" || error.category === "timeout" || error.category === "policy") {
    projected.category = error.category;
  }
  return createAgentResolutionError(projected);
}

function readDigest(value: unknown, field: string): `sha256:${string}` {
  if (typeof value !== "string" || !/^sha256:[0-9a-f]{64}$/.test(value)) {
    fail("AGENT_INPUT_INVALID", "invalid_value", field);
  }
  return value as `sha256:${string}`;
}

function decodeRuntime(value: unknown): Readonly<{ owner: OwnerScope; hostLimits?: unknown }> {
  const object = requireObject(value, "/input/runtime");
  if (object.values.get("schemaVersion") !== 1) {
    fail("AGENT_INPUT_INVALID", "invalid_value", "/input/runtime/schemaVersion");
  }
  if (!object.values.has("owner")) fail("AGENT_INPUT_INVALID", "missing_field", "/input/runtime/owner");
  const ownerRaw = object.values.get("owner");
  const ownerObject = requireObject(ownerRaw, "/input/runtime/owner");
  const appId = ownerObject.values.get("appId");
  const ownerSubjectId = ownerObject.values.get("ownerSubjectId");
  if (typeof appId !== "string" || typeof ownerSubjectId !== "string") {
    failShape("/input/runtime/owner");
  }
  const owner = Object.freeze({ appId, ownerSubjectId });
  if (object.values.has("hostLimits")) {
    return Object.freeze({ owner, hostLimits: object.values.get("hostLimits") });
  }
  return Object.freeze({ owner });
}

function decodeLayers(value: unknown): Readonly<{
  runtime: AgentMergeLayerV1;
  host: AgentMergeLayerV1;
  character?: AgentMergeLayerV1;
  parent?: AgentMergeLayerV1;
}> {
  const object = requireObject(value, "/input/layers");
  const unknown = extraKey(object.keys, new Set(["runtime", "host", "character", "parent"]));
  if (unknown !== undefined) fail("AGENT_INPUT_INVALID", "unknown_key", childPointer("/input/layers", unknown));
  const missing = firstMissing(object.values, LAYER_REQUIRED);
  if (missing !== undefined) fail("AGENT_INPUT_INVALID", "missing_field", childPointer("/input/layers", missing));
  const runtime = object.values.get("runtime");
  const host = object.values.get("host");
  if (typeof runtime !== "object" || runtime === null) failShape("/input/layers/runtime");
  if (typeof host !== "object" || host === null) failShape("/input/layers/host");
  const layers: {
    runtime: AgentMergeLayerV1;
    host: AgentMergeLayerV1;
    character?: AgentMergeLayerV1;
    parent?: AgentMergeLayerV1;
  } = {
    runtime: runtime as AgentMergeLayerV1,
    host: host as AgentMergeLayerV1,
  };
  if (object.values.has("character")) {
    const character = object.values.get("character");
    if (typeof character !== "object" || character === null) failShape("/input/layers/character");
    layers.character = character as AgentMergeLayerV1;
  }
  if (object.values.has("parent")) {
    const parent = object.values.get("parent");
    if (typeof parent !== "object" || parent === null) failShape("/input/layers/parent");
    layers.parent = parent as AgentMergeLayerV1;
  }
  return Object.freeze(layers);
}

function requireMethod(value: unknown, name: string, field: string): (...args: unknown[]) => unknown {
  if (typeof value !== "object" || value === null) failShape(field);
  const method = Reflect.get(value, name);
  if (typeof method !== "function") failShape(childPointer(field, name));
  return (method as (...args: unknown[]) => unknown).bind(value);
}

function decodeSession(value: unknown): { get(ref: ExactRef<"session">): Promise<SessionSnapshot> } {
  const get = requireMethod(value, "get", "/input/session");
  return Object.freeze({
    get(ref: ExactRef<"session">): Promise<SessionSnapshot> {
      return get(ref) as Promise<SessionSnapshot>;
    },
  });
}

function decodeSnapshots(value: unknown): ResolutionSnapshotLookupV1 {
  const inspect = requireMethod(value, "inspect", "/input/snapshots");
  return Object.freeze({
    inspect(ref: ExactRef<string>) {
      return inspect(ref) as ReturnType<ResolutionSnapshotLookupV1["inspect"]>;
    },
  });
}

function decodeFreezeByKind(value: unknown): FreezeByKindV1 {
  if (typeof value !== "object" || value === null) failShape("/input/freezeByKind");
  return value as FreezeByKindV1;
}

function decodeStore(value: unknown): AtomicStorePort {
  requireMethod(value, "get", "/input/store");
  requireMethod(value, "commit", "/input/store");
  return value as AtomicStorePort;
}

function decodeClock(value: unknown): ClockPort {
  requireMethod(value, "now", "/input/clock");
  return value as ClockPort;
}

function decodeSignal(value: unknown): AbortSignal {
  try {
    if (value instanceof AbortSignal) return value;
  } catch {
    failShape("/input/signal");
  }
  failShape("/input/signal");
}

function decodePorts(value: unknown): AgentResolverPortsV1 {
  if (typeof value !== "object" || value === null) failShape("/input/ports");
  return value as AgentResolverPortsV1;
}

type DecodedEnvelope = Readonly<{
  startInput: unknown;
  owner: OwnerScope;
  hostLimits?: unknown;
  ports: AgentResolverPortsV1;
  layers: ReturnType<typeof decodeLayers>;
  session: { get(ref: ExactRef<"session">): Promise<SessionSnapshot> };
  snapshots: ResolutionSnapshotLookupV1;
  freezeByKind: FreezeByKindV1;
  store: AtomicStorePort;
  clock: ClockPort;
  capabilityContextDigest: `sha256:${string}`;
  signal?: AbortSignal;
}>;

function decodeEnvelope(value: unknown): DecodedEnvelope {
  const object = requireObject(value, "/input");
  const unknown = extraKey(object.keys, new Set(ENVELOPE_ALLOWLIST));
  if (unknown !== undefined) fail("AGENT_INPUT_INVALID", "unknown_key", childPointer("/input", unknown));
  const missing = firstMissing(object.values, ENVELOPE_REQUIRED);
  if (missing !== undefined) fail("AGENT_INPUT_INVALID", "missing_field", childPointer("/input", missing));
  if (object.values.get("schemaVersion") !== 1) {
    fail("AGENT_INPUT_INVALID", "invalid_value", "/input/schemaVersion");
  }
  const runtime = decodeRuntime(object.values.get("runtime"));
  const decoded: {
    startInput: unknown;
    owner: OwnerScope;
    hostLimits?: unknown;
    ports: AgentResolverPortsV1;
    layers: ReturnType<typeof decodeLayers>;
    session: { get(ref: ExactRef<"session">): Promise<SessionSnapshot> };
    snapshots: ResolutionSnapshotLookupV1;
    freezeByKind: FreezeByKindV1;
    store: AtomicStorePort;
    clock: ClockPort;
    capabilityContextDigest: `sha256:${string}`;
    signal?: AbortSignal;
  } = {
    startInput: object.values.get("startInput"),
    owner: runtime.owner,
    ports: decodePorts(object.values.get("ports")),
    layers: decodeLayers(object.values.get("layers")),
    session: decodeSession(object.values.get("session")),
    snapshots: decodeSnapshots(object.values.get("snapshots")),
    freezeByKind: decodeFreezeByKind(object.values.get("freezeByKind")),
    store: decodeStore(object.values.get("store")),
    clock: decodeClock(object.values.get("clock")),
    capabilityContextDigest: readDigest(object.values.get("capabilityContextDigest"), "/input/capabilityContextDigest"),
  };
  if (runtime.hostLimits !== undefined) decoded.hostLimits = runtime.hostLimits;
  if (object.values.has("signal")) {
    const signal = decodeSignal(object.values.get("signal"));
    if (signal.aborted === true) {
      const reason = signal.reason === "timeout" ? "timeout" : "cancelled";
      fail("RESOLUTION_TIMEOUT", reason, "/input");
    }
    decoded.signal = signal;
  }
  return Object.freeze(decoded);
}

function readSessionErrorCode(error: unknown): string | null {
  if (typeof error !== "object" || error === null) return null;
  const code = Reflect.get(error, "code");
  return typeof code === "string" ? code : null;
}

async function requireActiveSession(
  session: DecodedEnvelope["session"],
  sessionRef: ExactRef<"session">,
): Promise<void> {
  try {
    const snapshot = await session.get(sessionRef);
    if (snapshot.state !== "active") {
      throw createAgentResolutionError({
        code: "SESSION_REF_STALE",
        reasonCode: "session_ref_stale",
        field: "/input/sessionRef",
      });
    }
  } catch (error) {
    if (error && typeof error === "object" && "name" in error && error.name === "AgentResolutionError") {
      throw error;
    }
    const code = readSessionErrorCode(error);
    if (
      code === "SESSION_NOT_FOUND" ||
      code === "REVISION_CONFLICT" ||
      code === "SESSION_INVALID" ||
      code === "SESSION_REF_STALE"
    ) {
      throw createAgentResolutionError({
        code: "SESSION_REF_STALE",
        reasonCode: "session_ref_stale",
        field: "/input/sessionRef",
      });
    }
    throw createAgentResolutionError({
      code: "SESSION_REF_STALE",
      reasonCode: "session_ref_stale",
      field: "/input/sessionRef",
    });
  }
}

async function loadExisting(
  store: AtomicStorePort,
  owner: OwnerScope,
  id: string,
): Promise<AgentResolutionDurableRecordV1 | null> {
  const row = await store.get({
    owner,
    kind: RECEIPT_KIND,
    id,
    codec: AGENT_RESOLUTION_RECEIPT_CODEC,
  });
  return row === null ? null : row.value;
}

function rejected(error: AgentResolutionError): AgentResolveStartResultV1 {
  return Object.freeze({ status: "rejected", error });
}

function committedFromRecord(record: AgentResolutionDurableRecordV1): AgentResolveStartResultV1 {
  return Object.freeze({ status: "committed", receipt: record.receipt });
}

async function resolveInner(raw: unknown): Promise<AgentResolveStartResultV1> {
  const envelope = decodeEnvelope(raw);
  const runtimeContext = envelope.hostLimits === undefined
    ? Object.freeze({ schemaVersion: 1 as const, owner: envelope.owner })
    : Object.freeze({ schemaVersion: 1 as const, owner: envelope.owner, hostLimits: envelope.hostLimits });
  const decoded = canonicalizeAgentStartInput(envelope.startInput, runtimeContext);
  if (decoded.status === "invalid") {
    return rejected(projectForeignError(decoded.error));
  }
  const command: CanonicalAgentStartCommandV1 = decoded.value;
  const sessionRef = requireExactRef(command.sessionRef, "session");
  await requireActiveSession(envelope.session, sessionRef);

  const executorInput: {
    schemaVersion: 1;
    command: CanonicalAgentStartCommandV1;
    owner: OwnerScope;
    signal?: AbortSignal;
  } = {
    schemaVersion: 1,
    command,
    owner: envelope.owner,
  };
  if (envelope.signal !== undefined) executorInput.signal = envelope.signal;
  const executorResult = await resolveDefaultExecutorV1(executorInput, envelope.ports);
  if (executorResult.status === "rejected") {
    return rejected(projectForeignError(executorResult.error));
  }

  const merged = mergeResolutionV1({
    schemaVersion: 1,
    command,
    executor: executorResult.executor,
    policySource: executorResult.policySource,
    layers: envelope.layers,
  });
  if (merged.status === "rejected") {
    return rejected(projectForeignError(merged.error));
  }

  const rowId = computeReceiptRowId({
    owner: envelope.owner,
    sessionRef,
    idempotencyKey: command.idempotencyKey,
  });
  const existing = await loadExisting(envelope.store, envelope.owner, rowId);
  const nextReceipt = buildCommittedReceipt({
    owner: envelope.owner,
    sessionRef,
    idempotencyKey: command.idempotencyKey,
    executor: executorResult.executor,
    skillRefs: merged.skillRefs,
    toolRefs: merged.toolRefs,
    mcpServerRefs: merged.mcpServerRefs,
    contextMountRefs: merged.contextSourceRefs,
    mode: merged.mode,
    inputFingerprint: decoded.inputFingerprint,
    ...(merged.budget !== undefined ? { budget: merged.budget } : {}),
  });
  if (existing !== null) {
    if (existing.receipt.inputFingerprint === decoded.inputFingerprint) {
      return committedFromRecord(existing);
    }
    return rejected(createAgentResolutionError({
      code: "IDEMPOTENCY_CONFLICT",
      reasonCode: "idempotency_conflict",
      field: "/input/idempotencyKey",
    }));
  }

  const frozen = await freezeEffectiveCapabilities({
    owner: envelope.owner,
    sessionRef,
    startIdempotencyKey: command.idempotencyKey,
    capabilityContextDigest: envelope.capabilityContextDigest,
    executor: executorResult.executor,
    merged,
    snapshots: envelope.snapshots,
    freezeByKind: envelope.freezeByKind,
  });
  if (frozen.status === "rejected") {
    return rejected(frozen.error);
  }

  envelope.clock.now();
  const projected = projectPermissionCompositionSlotsV1(Object.freeze({
    schemaVersion: 1 as const,
    compositionRef: nextReceipt.ref,
  }));
  if (projected.status !== "ok") {
    return rejected(createAgentResolutionError({
      code: "AGENT_INPUT_INVALID",
      reasonCode: "invalid_shape",
      field: "/input",
    }));
  }
  const durable: AgentResolutionDurableRecordV1 = Object.freeze({
    schemaVersion: 1,
    receipt: nextReceipt,
    bundles: frozen.bundles,
    artifactRefs: merged.artifactRefs,
    collaboratorCharacterRefs: merged.collaboratorCharacterRefs,
    permissionComposition: projected.value,
  });
  const commitInput = Object.freeze({
    owner: envelope.owner,
    kind: RECEIPT_KIND,
    id: rowId,
    expectedRevision: 0,
    value: durable,
    codec: AGENT_RESOLUTION_RECEIPT_CODEC,
  });
  try {
    await envelope.store.commit({
      ...commitInput,
      idempotencyKey: command.idempotencyKey,
      inputFingerprint: computeAtomicCommitFingerprint(commitInput),
    });
  } catch (error) {
    const code = readSessionErrorCode(error);
    if (code === "REVISION_CONFLICT") {
      const winner = await loadExisting(envelope.store, envelope.owner, rowId);
      if (winner !== null && winner.receipt.inputFingerprint === decoded.inputFingerprint) {
        return committedFromRecord(winner);
      }
      if (winner !== null) {
        return rejected(createAgentResolutionError({
          code: "IDEMPOTENCY_CONFLICT",
          reasonCode: "idempotency_conflict",
          field: "/input/idempotencyKey",
        }));
      }
    }
    throw error;
  }
  return Object.freeze({ status: "committed", receipt: nextReceipt });
}

export async function resolveStartInputV1(input: unknown): Promise<AgentResolveStartResultV1> {
  try {
    return await resolveInner(input);
  } catch (caught) {
    if (caught instanceof DecodeFailure) return rejected(caught.error);
    if (caught && typeof caught === "object" && "name" in caught && caught.name === "AgentResolutionError") {
      return rejected(caught as AgentResolutionError);
    }
    throw caught;
  }
}

export { createAgentResolutionError } from "../core/domain/resolution-receipt.js";
