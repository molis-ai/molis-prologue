import { encodeCanonicalJsonValueV1 } from "../../../kernel/canonical-json.js";
import { deriveOwnerNamespaceDigest, type ExactRef, type OwnerScope } from "../../../kernel/identity.js";
import { sha256Digest } from "../../../kernel/sha256.js";
import type { AtomicStorePort, StoredEnvelope } from "../../../kernel/store.js";
import { computeAtomicCommitFingerprint } from "../../../kernel/atomic-commit-fingerprint.js";
import {
  assembleAttachedAgentRunStoreEnvelopeV1,
  compileStoredRootPermissionCurrentViewV1,
  decodePermissionSnapshotRefV1,
  decodeRootPermissionCandidateIdentityV1,
  readAttachedBindingV1,
  transitionRootPermissionCurrentV1,
  type PermissionSnapshotRefV1,
  type RootPermissionCurrentBindingV1,
  type RootPermissionCurrentDomainErrorCodeV1,
  type RootPermissionCurrentViewV1,
} from "../domain/permission-current.js";
import { validateRootPermissionContextRefV1 } from "../domain/permission-current-context.js";
import {
  freezeDeep,
  isDomainId,
  isDomainRevision,
  type AgentRunRecordV1,
  type CommandFingerprintV1,
} from "../domain/run.js";
import {
  createPermissionCurrentError,
  type PermissionCurrentError,
  type PermissionCurrentReasonCode,
  type RootPermissionCurrentBindingReadPort,
} from "../ports/permission-current-binding-read.js";
import {
  AGENT_RUN_STORE_CODEC,
  computeRootPermissionAttachFingerprintV1,
  type AgentRunStoreEnvelopeV1,
} from "./start-agent.js";

export { computeRootPermissionAttachFingerprintV1 };
export { createPermissionCurrentError };
export type { PermissionCurrentError, RootPermissionCurrentBindingReadPort, RootPermissionCurrentViewV1 };

export type InspectRootPermissionCurrentResultV1 =
  | Readonly<{ status: "ok"; value: RootPermissionCurrentViewV1 }>
  | Readonly<{ status: "rejected"; error: PermissionCurrentError }>;

export type ReplaceRootPermissionCurrentResultV1 =
  | Readonly<{ status: "replaced"; current: RootPermissionCurrentViewV1 }>
  | Readonly<{ status: "replayed"; current: RootPermissionCurrentViewV1 }>
  | Readonly<{ status: "unchanged"; current: RootPermissionCurrentViewV1 }>
  | Readonly<{ status: "rejected"; error: PermissionCurrentError }>;

const UTF8 = new TextEncoder();
const REPLACE_PREFIX = "prologue-agent-run-permission-current-replace-v1\0";
const RUN_KIND = "agent-run";
const FINGERPRINT_LIMITS = Object.freeze({
  maxDepth: 8,
  maxNodes: 4096,
  maxObjectProperties: 32,
  maxArrayItems: 64,
  maxStringUtf8Bytes: 65536,
  maxCanonicalBytes: 262144,
});

const REPLACE_ALLOWLIST = Object.freeze([
  "schemaVersion",
  "runtime",
  "store",
  "snapshots",
  "contextRef",
  "candidateRef",
  "expectedRunRevision",
  "expectedRelationRevision",
  "idempotencyKey",
  "signal",
]);
const REPLACE_REQUIRED = Object.freeze([
  "schemaVersion",
  "runtime",
  "store",
  "snapshots",
  "contextRef",
  "candidateRef",
  "expectedRunRevision",
  "expectedRelationRevision",
  "idempotencyKey",
]);
const INSPECT_ALLOWLIST = Object.freeze(["schemaVersion", "store", "owner", "contextRef"]);
const BIND_ALLOWLIST = Object.freeze(["schemaVersion", "store", "owner"]);
const PORT_INSPECT_ALLOWLIST = Object.freeze(["schemaVersion", "contextRef"]);

type ClosedObject = Readonly<{
  keys: readonly string[];
  values: ReadonlyMap<string, unknown>;
}>;

class PermissionFailure {
  readonly error: PermissionCurrentError;
  constructor(error: PermissionCurrentError) {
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
  code: PermissionCurrentError["code"],
  reasonCode: PermissionCurrentReasonCode,
  field: string,
): never {
  throw new PermissionFailure(createPermissionCurrentError({ code, reasonCode, field }));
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

function requireMethod(value: unknown, name: string, field: string): (...args: unknown[]) => unknown {
  if (typeof value !== "object" || value === null) failShape(field);
  try {
    const method = Reflect.get(value, name);
    if (typeof method !== "function") failShape(childPointer(field, name));
    return (method as (...args: unknown[]) => unknown).bind(value);
  } catch (error) {
    if (error instanceof PermissionFailure) throw error;
    failShape(field);
  }
}

function ownData(input: unknown, key: string): unknown {
  if ((typeof input !== "object" && typeof input !== "function") || input === null) {
    return undefined;
  }
  try {
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    return descriptor && "value" in descriptor ? descriptor.value : undefined;
  } catch {
    return undefined;
  }
}

function readErrorCode(error: unknown): string | null {
  const own = ownData(error, "code");
  if (typeof own === "string") return own;
  if (typeof error !== "object" || error === null) return null;
  try {
    const code = Reflect.get(error, "code");
    return typeof code === "string" ? code : null;
  } catch {
    return null;
  }
}

function cloneRef<K extends string>(ref: ExactRef<K>): ExactRef<K> {
  return Object.freeze({ kind: ref.kind, id: ref.id, revision: ref.revision });
}

function refsEqual<K extends string>(left: ExactRef<K>, right: ExactRef<K>): boolean {
  return left.kind === right.kind && left.id === right.id && left.revision === right.revision;
}

function encodeFacts(value: object): Uint8Array {
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value,
    limits: FINGERPRINT_LIMITS,
  });
  if (encoded.status !== "valid") {
    failShape("/input");
  }
  return encoded.bytes;
}

function prefixedDigest(prefix: string, bytes: Uint8Array): CommandFingerprintV1 {
  const prefixBytes = UTF8.encode(prefix);
  const combined = new Uint8Array(prefixBytes.byteLength + bytes.byteLength);
  combined.set(prefixBytes, 0);
  combined.set(bytes, prefixBytes.byteLength);
  return sha256Digest(combined);
}

function decodeOwner(value: unknown, field: string): OwnerScope {
  const object = requireObject(value, field);
  if (object.values.get("appId") === undefined) {
    fail("AGENT_INPUT_INVALID", "missing_field", childPointer(field, "appId"));
  }
  if (object.values.get("ownerSubjectId") === undefined) {
    fail("AGENT_INPUT_INVALID", "missing_field", childPointer(field, "ownerSubjectId"));
  }
  const extra = extraKey(object.keys, new Set(["appId", "ownerSubjectId"]));
  if (extra !== undefined) {
    fail("AGENT_INPUT_INVALID", "unknown_key", childPointer(field, extra));
  }
  const appId = object.values.get("appId");
  const ownerSubjectId = object.values.get("ownerSubjectId");
  if (typeof appId !== "string" || typeof ownerSubjectId !== "string") {
    failShape(field);
  }
  const owner = Object.freeze({ appId, ownerSubjectId });
  try {
    deriveOwnerNamespaceDigest(owner);
  } catch {
    failShape(field);
  }
  return owner;
}

function decodeRuntime(value: unknown): OwnerScope {
  const object = requireObject(value, "/input/runtime");
  if (object.values.get("schemaVersion") !== 1) {
    failShape("/input/runtime/schemaVersion");
  }
  if (!object.values.has("owner")) {
    fail("AGENT_INPUT_INVALID", "missing_field", "/input/runtime/owner");
  }
  const extra = extraKey(object.keys, new Set(["schemaVersion", "owner"]));
  if (extra !== undefined) {
    fail("AGENT_INPUT_INVALID", "unknown_key", childPointer("/input/runtime", extra));
  }
  return decodeOwner(object.values.get("owner"), "/input/runtime/owner");
}

function decodeStore(value: unknown, field: string): AtomicStorePort {
  requireMethod(value, "get", field);
  requireMethod(value, "commit", field);
  return value as AtomicStorePort;
}

function decodeSnapshots(value: unknown): { get(input: unknown): Promise<unknown> } {
  const get = requireMethod(value, "get", "/input/snapshots");
  return Object.freeze({
    get(input: unknown): Promise<unknown> {
      return get(input) as Promise<unknown>;
    },
  });
}

function decodeSignal(value: unknown): AbortSignal {
  try {
    if (value instanceof AbortSignal) return value;
  } catch {
    failShape("/input/signal");
  }
  failShape("/input/signal");
}

function requireContextRef(value: unknown, field: string): ExactRef<"agent-run"> {
  const validated = validateRootPermissionContextRefV1(Object.freeze({
    schemaVersion: 1 as const,
    contextRef: value,
  }));
  if (validated.status !== "ok") failShape(field);
  return validated.value.contextRef;
}

function mapDomainCode(code: RootPermissionCurrentDomainErrorCodeV1, field: string): never {
  if (code === "PERMISSION_CURRENT_UNPUBLISHED") fail(code, "unpublished", field);
  if (code === "PERMISSION_CURRENT_MISMATCH") fail(code, "mismatch", field);
  if (code === "PERMISSION_CURRENT_NOT_FOUND") fail(code, "not_found", field);
  if (code === "PERMISSION_CURRENT_CONFLICT") fail(code, "conflict", field);
  if (code === "PERMISSION_CURRENT_INVALID") fail(code, "invalid", field);
  if (code === "IDEMPOTENCY_CONFLICT") fail(code, "idempotency_conflict", field);
  fail("AGENT_INPUT_INVALID", "invalid_shape", field);
}

function viewFrom(run: AgentRunRecordV1, binding: RootPermissionCurrentBindingV1): RootPermissionCurrentViewV1 {
  const compiled = compileStoredRootPermissionCurrentViewV1(run.ref, binding);
  if (compiled.status !== "ok") fail("PERMISSION_CURRENT_INVALID", "invalid", "/input");
  return compiled.value;
}

type ReplaceFactsInput = Readonly<{
  schemaVersion: 1;
  compositionRef: ExactRef<"agent-resolution-receipt">;
  previousCurrentRef: PermissionSnapshotRefV1;
  candidateRef: PermissionSnapshotRefV1;
  expectedRunRevision: number;
  expectedRelationRevision: number;
}>;

function decodeReplaceFacts(input: unknown): ReplaceFactsInput {
  const object = requireObject(input, "/input");
  const extra = extraKey(object.keys, new Set([
    "schemaVersion",
    "compositionRef",
    "previousCurrentRef",
    "candidateRef",
    "expectedRunRevision",
    "expectedRelationRevision",
  ]));
  if (extra !== undefined) fail("AGENT_INPUT_INVALID", "unknown_key", childPointer("/input", extra));
  const missing = firstMissing(object.values, [
    "schemaVersion",
    "compositionRef",
    "previousCurrentRef",
    "candidateRef",
    "expectedRunRevision",
    "expectedRelationRevision",
  ]);
  if (missing !== undefined) fail("AGENT_INPUT_INVALID", "missing_field", childPointer("/input", missing));
  if (object.values.get("schemaVersion") !== 1) failShape("/input/schemaVersion");
  const compositionRefObject = requireObject(object.values.get("compositionRef"), "/input/compositionRef");
  if (extraKey(compositionRefObject.keys, new Set(["kind", "id", "revision"])) !== undefined) {
    failShape("/input/compositionRef");
  }
  const compositionKind = compositionRefObject.values.get("kind");
  const compositionId = compositionRefObject.values.get("id");
  const compositionRevision = compositionRefObject.values.get("revision");
  if (
    compositionKind !== "agent-resolution-receipt" ||
    !isDomainId(compositionId) ||
    !isDomainRevision(compositionRevision)
  ) {
    failShape("/input/compositionRef");
  }
  const previousCurrentRef = decodePermissionSnapshotRefV1(object.values.get("previousCurrentRef"));
  const candidateRef = decodePermissionSnapshotRefV1(object.values.get("candidateRef"));
  const expectedRunRevision = object.values.get("expectedRunRevision");
  const expectedRelationRevision = object.values.get("expectedRelationRevision");
  if (
    !previousCurrentRef ||
    !candidateRef ||
    !isDomainRevision(expectedRunRevision) ||
    !isDomainRevision(expectedRelationRevision)
  ) {
    failShape("/input");
  }
  return Object.freeze({
    schemaVersion: 1 as const,
    compositionRef: Object.freeze({
      kind: "agent-resolution-receipt" as const,
      id: compositionId,
      revision: compositionRevision,
    }),
    previousCurrentRef,
    candidateRef,
    expectedRunRevision,
    expectedRelationRevision,
  });
}

export function computeRootPermissionReplaceFingerprintV1(input: unknown): CommandFingerprintV1 {
  const facts = decodeReplaceFacts(input);
  return prefixedDigest(REPLACE_PREFIX, encodeFacts({
    schemaVersion: 1,
    compositionRef: cloneRef(facts.compositionRef),
    previousCurrentRef: cloneRef(facts.previousCurrentRef),
    candidateRef: cloneRef(facts.candidateRef),
    expectedRunRevision: facts.expectedRunRevision,
    expectedRelationRevision: facts.expectedRelationRevision,
  }));
}

type DecodedReplace = Readonly<{
  owner: OwnerScope;
  store: AtomicStorePort;
  snapshots: { get(input: unknown): Promise<unknown> };
  contextRef: ExactRef<"agent-run">;
  candidateRef: PermissionSnapshotRefV1;
  expectedRunRevision: number;
  expectedRelationRevision: number;
  idempotencyKey: string;
}>;

function decodeReplaceEnvelope(value: unknown): DecodedReplace {
  const object = requireObject(value, "/input");
  const unknown = extraKey(object.keys, new Set(REPLACE_ALLOWLIST));
  if (unknown !== undefined) {
    fail("AGENT_INPUT_INVALID", "unknown_key", childPointer("/input", unknown));
  }
  const missing = firstMissing(object.values, REPLACE_REQUIRED);
  if (missing !== undefined) {
    fail("AGENT_INPUT_INVALID", "missing_field", childPointer("/input", missing));
  }
  if (!Object.is(object.values.get("schemaVersion"), 1)) failShape("/input/schemaVersion");
  const idempotencyKey = object.values.get("idempotencyKey");
  const expectedRunRevision = object.values.get("expectedRunRevision");
  const expectedRelationRevision = object.values.get("expectedRelationRevision");
  if (!isDomainId(idempotencyKey)) failShape("/input/idempotencyKey");
  if (!isDomainRevision(expectedRunRevision)) failShape("/input/expectedRunRevision");
  if (!isDomainRevision(expectedRelationRevision)) failShape("/input/expectedRelationRevision");
  const candidateRef = decodePermissionSnapshotRefV1(object.values.get("candidateRef"));
  if (!candidateRef) failShape("/input/candidateRef");
  if (object.values.has("signal")) {
    const signal = decodeSignal(object.values.get("signal"));
    if (signal.aborted === true) {
      fail("AGENT_INPUT_INVALID", "cancelled", "/input");
    }
  }
  return Object.freeze({
    owner: decodeRuntime(object.values.get("runtime")),
    store: decodeStore(object.values.get("store"), "/input/store"),
    snapshots: decodeSnapshots(object.values.get("snapshots")),
    contextRef: requireContextRef(object.values.get("contextRef"), "/input/contextRef"),
    candidateRef,
    expectedRunRevision,
    expectedRelationRevision,
    idempotencyKey,
  });
}

async function loadRow(
  store: AtomicStorePort,
  owner: OwnerScope,
  runId: string,
): Promise<StoredEnvelope<AgentRunStoreEnvelopeV1> | null> {
  try {
    return await store.get({
      owner,
      kind: RUN_KIND,
      id: runId,
      codec: AGENT_RUN_STORE_CODEC,
    });
  } catch {
    return null;
  }
}

async function requirePublishedCandidate(
  snapshots: { get(input: unknown): Promise<unknown> },
  candidateRef: PermissionSnapshotRefV1,
): Promise<void> {
  let raw: unknown;
  try {
    raw = await snapshots.get(Object.freeze({
      schemaVersion: 1 as const,
      ref: cloneRef(candidateRef),
    }));
  } catch {
    fail("PERMISSION_CURRENT_UNPUBLISHED", "unpublished", "/input/candidateRef");
  }
  const decoded = decodeRootPermissionCandidateIdentityV1(raw, candidateRef);
  if (decoded.status !== "ok") {
    mapDomainCode(decoded.code, decoded.code === "PERMISSION_CURRENT_INVALID"
      ? "/input/snapshots"
      : "/input/candidateRef");
  }
}

async function commitReplace(
  envelope: DecodedReplace,
  row: StoredEnvelope<AgentRunStoreEnvelopeV1>,
  binding: RootPermissionCurrentBindingV1,
): Promise<void> {
  const value = assembleAttachedAgentRunStoreEnvelopeV1(row.value.run, binding);
  const commitInput = Object.freeze({
    owner: envelope.owner,
    kind: RUN_KIND,
    id: envelope.contextRef.id,
    expectedRevision: row.ref.revision,
    value,
    codec: AGENT_RUN_STORE_CODEC,
  });
  try {
    await envelope.store.commit(Object.freeze({
      ...commitInput,
      idempotencyKey: envelope.idempotencyKey,
      inputFingerprint: computeAtomicCommitFingerprint(commitInput),
    }));
  } catch (error) {
    const code = readErrorCode(error);
    if (code === "REVISION_CONFLICT") {
      fail("PERMISSION_CURRENT_CONFLICT", "conflict", "/input");
    }
    throw error;
  }
}

function rejected(error: PermissionCurrentError): ReplaceRootPermissionCurrentResultV1 {
  return freezeDeep({ status: "rejected" as const, error });
}

async function replaceInner(raw: unknown): Promise<ReplaceRootPermissionCurrentResultV1> {
  const envelope = decodeReplaceEnvelope(raw);
  const row = await loadRow(envelope.store, envelope.owner, envelope.contextRef.id);
  if (row === null) fail("PERMISSION_CURRENT_NOT_FOUND", "not_found", "/input/contextRef");
  const binding = readAttachedBindingV1(row.value);
  const last = binding?.lastCommand;
  const isAcceptedPostState =
    binding !== undefined &&
    last?.kind === "replace" &&
    last.idempotencyKey === envelope.idempotencyKey &&
    refsEqual(last.candidateRef, envelope.candidateRef) &&
    refsEqual(binding.currentRef, envelope.candidateRef) &&
    refsEqual(last.compositionRef, row.value.run.resolutionReceiptRef) &&
    envelope.expectedRunRevision === row.value.run.revision &&
    envelope.expectedRelationRevision + 1 === binding.relationRevision;
  const replaceFingerprint = isAcceptedPostState
    ? last.commandFingerprint
    : computeRootPermissionReplaceFingerprintV1(Object.freeze({
      schemaVersion: 1,
      compositionRef: cloneRef(row.value.run.resolutionReceiptRef),
      previousCurrentRef: cloneRef(binding === undefined
        ? envelope.candidateRef
        : binding.currentRef),
      candidateRef: cloneRef(envelope.candidateRef),
      expectedRunRevision: envelope.expectedRunRevision,
      expectedRelationRevision: envelope.expectedRelationRevision,
    }));
  const transition = transitionRootPermissionCurrentV1(Object.freeze({
    schemaVersion: 1,
    binding: binding === undefined ? null : binding,
    command: Object.freeze({
      kind: "replace" as const,
      idempotencyKey: envelope.idempotencyKey,
      commandFingerprint: replaceFingerprint,
      compositionRef: cloneRef(row.value.run.resolutionReceiptRef),
      candidateRef: cloneRef(envelope.candidateRef),
    }),
    facts: Object.freeze({
      runState: row.value.run.state,
      runRevision: row.value.run.revision,
      runRef: cloneRef(row.value.run.ref),
      contextRef: cloneRef(envelope.contextRef),
      expectedRunRevision: envelope.expectedRunRevision,
      expectedRelationRevision: envelope.expectedRelationRevision,
      storedCompositionRef: cloneRef(row.value.run.resolutionReceiptRef),
    }),
  }));
  if (transition.status === "error") {
    if (binding !== undefined && transition.code === "AGENT_INPUT_INVALID") {
      fail("PERMISSION_CURRENT_INVALID", "invalid", "/input");
    }
    mapDomainCode(transition.code, transition.code === "PERMISSION_CURRENT_CONFLICT"
      ? "/input/contextRef"
      : "/input");
  }
  const current = viewFrom(row.value.run, transition.binding);
  if (transition.status === "replay") {
    return freezeDeep({ status: "replayed" as const, current });
  }
  if (transition.status === "no_change") {
    return freezeDeep({ status: "unchanged" as const, current });
  }
  await requirePublishedCandidate(envelope.snapshots, envelope.candidateRef);
  await commitReplace(envelope, row, transition.binding);
  return freezeDeep({ status: "replaced" as const, current: viewFrom(row.value.run, transition.binding) });
}

export async function replaceRootPermissionCurrentV1(
  input: unknown,
): Promise<ReplaceRootPermissionCurrentResultV1> {
  try {
    return await replaceInner(input);
  } catch (caught) {
    if (caught instanceof PermissionFailure) return rejected(caught.error);
    throw caught;
  }
}

type InspectDecoded = Readonly<{
  store: AtomicStorePort;
  owner: OwnerScope;
  contextRef: ExactRef<"agent-run">;
}>;

function decodeInspectEnvelope(value: unknown): InspectDecoded {
  const object = requireObject(value, "/input");
  const unknown = extraKey(object.keys, new Set(INSPECT_ALLOWLIST));
  if (unknown !== undefined) {
    fail("AGENT_INPUT_INVALID", "unknown_key", childPointer("/input", unknown));
  }
  const missing = firstMissing(object.values, INSPECT_ALLOWLIST);
  if (missing !== undefined) {
    fail("AGENT_INPUT_INVALID", "missing_field", childPointer("/input", missing));
  }
  if (!Object.is(object.values.get("schemaVersion"), 1)) failShape("/input/schemaVersion");
  return Object.freeze({
    store: decodeStore(object.values.get("store"), "/input/store"),
    owner: decodeOwner(object.values.get("owner"), "/input/owner"),
    contextRef: requireContextRef(object.values.get("contextRef"), "/input/contextRef"),
  });
}

function decodePortInspect(value: unknown): ExactRef<"agent-run"> {
  const object = requireObject(value, "/input");
  const unknown = extraKey(object.keys, new Set(PORT_INSPECT_ALLOWLIST));
  if (unknown !== undefined) {
    fail("AGENT_INPUT_INVALID", "unknown_key", childPointer("/input", unknown));
  }
  const missing = firstMissing(object.values, PORT_INSPECT_ALLOWLIST);
  if (missing !== undefined) {
    fail("AGENT_INPUT_INVALID", "missing_field", childPointer("/input", missing));
  }
  if (!Object.is(object.values.get("schemaVersion"), 1)) failShape("/input/schemaVersion");
  return requireContextRef(object.values.get("contextRef"), "/input/contextRef");
}

async function inspectFrom(
  store: AtomicStorePort,
  owner: OwnerScope,
  contextRef: ExactRef<"agent-run">,
): Promise<RootPermissionCurrentViewV1> {
  const row = await loadRow(store, owner, contextRef.id);
  if (row === null) fail("PERMISSION_CURRENT_NOT_FOUND", "not_found", "/input/contextRef");
  const binding = readAttachedBindingV1(row.value);
  if (binding === undefined) fail("PERMISSION_CURRENT_NOT_FOUND", "not_found", "/input/contextRef");
  const runRef = row.value.run.ref;
  if (contextRef.kind !== runRef.kind || contextRef.id !== runRef.id || contextRef.revision !== runRef.revision) {
    fail("PERMISSION_CURRENT_CONFLICT", "conflict", "/input/contextRef");
  }
  return viewFrom(row.value.run, binding);
}

export async function inspectRootPermissionCurrentV1(
  input: unknown,
): Promise<InspectRootPermissionCurrentResultV1> {
  try {
    const envelope = decodeInspectEnvelope(input);
    const value = await inspectFrom(envelope.store, envelope.owner, envelope.contextRef);
    return freezeDeep({ status: "ok" as const, value });
  } catch (caught) {
    if (caught instanceof PermissionFailure) {
      return freezeDeep({ status: "rejected" as const, error: caught.error });
    }
    throw caught;
  }
}

type BindDecoded = Readonly<{
  store: AtomicStorePort;
  owner: OwnerScope;
}>;

function decodeBind(value: unknown): BindDecoded {
  const object = requireObject(value, "/input");
  const unknown = extraKey(object.keys, new Set(BIND_ALLOWLIST));
  if (unknown !== undefined) {
    fail("AGENT_INPUT_INVALID", "unknown_key", childPointer("/input", unknown));
  }
  const missing = firstMissing(object.values, BIND_ALLOWLIST);
  if (missing !== undefined) {
    fail("AGENT_INPUT_INVALID", "missing_field", childPointer("/input", missing));
  }
  if (!Object.is(object.values.get("schemaVersion"), 1)) failShape("/input/schemaVersion");
  return Object.freeze({
    store: decodeStore(object.values.get("store"), "/input/store"),
    owner: decodeOwner(object.values.get("owner"), "/input/owner"),
  });
}

export function bindRootPermissionCurrentReadPortV1(input: unknown): RootPermissionCurrentBindingReadPort {
  let bound: BindDecoded;
  try {
    bound = decodeBind(input);
  } catch (caught) {
    if (caught instanceof PermissionFailure) throw caught.error;
    throw caught;
  }
  return Object.freeze({
    async inspect(inspectInput: Readonly<{
      schemaVersion: 1;
      contextRef: ExactRef<"agent-run">;
    }>): Promise<RootPermissionCurrentViewV1> {
      try {
        const contextRef = decodePortInspect(inspectInput);
        return await inspectFrom(bound.store, bound.owner, contextRef);
      } catch (caught) {
        if (caught instanceof PermissionFailure) throw caught.error;
        throw caught;
      }
    },
  });
}
