import { decodeExactRefV1 } from "../../../kernel/core/index.js";
import { encodeCanonicalJsonValueV1 } from "../../../kernel/canonical-json.js";
import type { ExactRef } from "../../../kernel/identity.js";
import { sha256Digest } from "../../../kernel/sha256.js";
import type { ToolAttachmentState } from "./tool-attachment.js";

export type ToolDigest = `sha256:${string}`;

export type ToolCallState =
  | "prepared"
  | "awaiting-approval"
  | "authorized"
  | "dispatching"
  | "observing"
  | "succeeded"
  | "failed"
  | "cancelled"
  | "reconciliation-required";

export type ToolCallPolicyDecision = "allow" | "ask" | "deny";

export type ToolCallCommandKind =
  | "authorize"
  | "request-approval"
  | "confirm"
  | "cancel"
  | "fail";

export interface ToolCallRecordV1 {
  readonly schemaVersion: 1;
  readonly callRef: ExactRef<"tool-call">;
  readonly sessionRef: ExactRef<"session">;
  readonly operationRef: ExactRef<"operation">;
  readonly toolRef: ExactRef<"tool">;
  readonly effectRef: ExactRef<"effect">;
  readonly state: ToolCallState;
  readonly revision: number;
  readonly inputHash: ToolDigest;
  readonly permissionSnapshotRef: ExactRef<"permission-snapshot">;
  readonly idempotencyKey: string;
  readonly manifestFingerprint: ToolDigest;
  readonly implementationFingerprint: ToolDigest;
  readonly attachmentState: ToolAttachmentState;
  readonly policyDecision: ToolCallPolicyDecision;
  readonly policyReasonCode: string;
  readonly policyTargetFingerprint: ToolDigest;
}

export interface ToolCallHandle {
  readonly callRef: ExactRef<"tool-call">;
  readonly operationRef: ExactRef<"operation">;
  readonly toolRef: ExactRef<"tool">;
  readonly effectRef: ExactRef<"effect">;
  readonly state: ToolCallState;
  readonly revision: number;
}

export type ToolCallError = Readonly<{
  name: "ToolCallError";
  code: "TOOL_INPUT_INVALID";
  category: "validation";
  retryable: false;
  recovery: "none";
}>;

export type ToolCallCanonicalResultV1 =
  | Readonly<{ status: "valid"; value: ToolCallRecordV1 }>
  | Readonly<{ status: "invalid"; error: ToolCallError }>;

export type ToolCallProposalResultV1 =
  | Readonly<{
      status: "ok";
      value: Readonly<{
        beforeRef: ExactRef<"tool-call">;
        after: ToolCallRecordV1;
      }>;
    }>
  | Readonly<{ status: "invalid"; error: ToolCallError }>;

export const TOOL_CALL_INPUT_LIMITS = Object.freeze({
  maxSchemaBytes: 262144,
  maxSchemaDepth: 64,
  maxSchemaNodes: 4096,
  maxSchemaProperties: 4096,
  maxValueBytes: 65536,
  maxDepth: 16,
  maxNodes: 4096,
  maxObjectProperties: 512,
  maxArrayItems: 512,
  maxStringUtf8Bytes: 32768,
  maxIssues: 32,
});

export const TOOL_CALL_INPUT_CANONICAL_LIMITS = Object.freeze({
  maxDepth: 16,
  maxNodes: 4096,
  maxObjectProperties: 512,
  maxArrayItems: 512,
  maxStringUtf8Bytes: 32768,
  maxCanonicalBytes: 65536,
});

export const TOOL_CALL_ID_CANONICAL_LIMITS = Object.freeze({
  maxDepth: 4,
  maxNodes: 16,
  maxObjectProperties: 8,
  maxArrayItems: 1,
  maxStringUtf8Bytes: 256,
  maxCanonicalBytes: 4096,
});

const UTF8 = new TextEncoder();
const INPUT_HASH_PREFIX = "prologue-tool-call-input-v1\0";
const CALL_ID_PREFIX = "prologue-tool-call-id-v1\0";
const FINGERPRINT_PATTERN = /^sha256:[a-f0-9]{64}$/;
const MAX_REVISION = 2_147_483_647;
const FACTORY_KEYS = new Set(["code"]);

const RECORD_DECLARED = Object.freeze([
  "schemaVersion",
  "callRef",
  "sessionRef",
  "operationRef",
  "toolRef",
  "effectRef",
  "state",
  "revision",
  "inputHash",
  "permissionSnapshotRef",
  "idempotencyKey",
  "manifestFingerprint",
  "implementationFingerprint",
  "attachmentState",
  "policyDecision",
  "policyReasonCode",
  "policyTargetFingerprint",
] as const);

const RECORD_ALLOWLIST = new Set<string>(RECORD_DECLARED);
const PROPOSAL_KEYS = Object.freeze(["record", "command"] as const);
const COMMAND_KEYS = Object.freeze(["kind"] as const);

const FORBIDDEN_KEYS = Object.freeze([
  "owner",
  "callback",
  "execute",
  "executor",
  "grant",
  "fence",
  "latest",
  "hook",
  "version",
  "observationRef",
  "receiptRef",
] as const);
const FORBIDDEN_SET = new Set<string>(FORBIDDEN_KEYS);

const REDUCER_STATES = Object.freeze([
  "prepared",
  "awaiting-approval",
  "authorized",
  "failed",
  "cancelled",
] as const satisfies readonly ToolCallState[]);

const ALL_STATES = Object.freeze([
  "prepared",
  "awaiting-approval",
  "authorized",
  "dispatching",
  "observing",
  "succeeded",
  "failed",
  "cancelled",
  "reconciliation-required",
] as const satisfies readonly ToolCallState[]);

const ATTACHMENT_STATES = Object.freeze([
  "attached",
  "missing",
  "fingerprint-mismatch",
] as const satisfies readonly ToolAttachmentState[]);

const POLICY_DECISIONS = Object.freeze([
  "allow",
  "ask",
  "deny",
] as const satisfies readonly ToolCallPolicyDecision[]);

const COMMAND_KINDS = Object.freeze([
  "authorize",
  "request-approval",
  "confirm",
  "cancel",
  "fail",
] as const satisfies readonly ToolCallCommandKind[]);

type ClosedObject = Readonly<{
  keys: readonly string[];
  values: ReadonlyMap<string, unknown>;
}>;

class DecodeFailure {
  readonly error: ToolCallError;

  constructor(error: ToolCallError) {
    this.error = error;
  }
}

function fallbackFactoryError(): ToolCallError {
  return Object.freeze({
    name: "ToolCallError",
    code: "TOOL_INPUT_INVALID",
    category: "validation",
    retryable: false,
    recovery: "none",
  });
}

export function createToolCallError(input: unknown): ToolCallError {
  try {
    if (typeof input !== "object" || input === null || Array.isArray(input)) {
      return fallbackFactoryError();
    }
    if (Object.getPrototypeOf(input) !== Object.prototype) return fallbackFactoryError();
    const ownKeys = Reflect.ownKeys(input);
    for (const key of ownKeys) {
      if (typeof key !== "string" || !FACTORY_KEYS.has(key)) return fallbackFactoryError();
    }
    const descriptor = Reflect.getOwnPropertyDescriptor(input, "code");
    if (
      descriptor === undefined ||
      !Object.prototype.hasOwnProperty.call(descriptor, "value") ||
      descriptor.enumerable !== true ||
      descriptor.value !== "TOOL_INPUT_INVALID"
    ) {
      return fallbackFactoryError();
    }
    return fallbackFactoryError();
  } catch {
    return fallbackFactoryError();
  }
}

function fail(): never {
  throw new DecodeFailure(createToolCallError({ code: "TOOL_INPUT_INVALID" }));
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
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
    return { keys, values };
  } catch {
    return undefined;
  }
}

function requireObject(value: unknown): ClosedObject {
  const object = readClosedObject(value);
  if (!object) fail();
  return object;
}

function scanKeys(keys: readonly string[], allowlist: ReadonlySet<string>): void {
  for (const key of keys) {
    if (FORBIDDEN_SET.has(key) || !allowlist.has(key)) fail();
  }
}

function firstMissing(values: ReadonlyMap<string, unknown>, required: readonly string[]): string | undefined {
  for (const name of required) {
    if (!values.has(name)) return name;
  }
  return undefined;
}

function hasUnpairedSurrogate(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true;
      index += 1;
      continue;
    }
    if (code >= 0xdc00 && code <= 0xdfff) return true;
  }
  return false;
}

function utf8ByteLength(value: string): number {
  return UTF8.encode(value).byteLength;
}

function decodeSchemaVersion(value: unknown): 1 {
  if (typeof value !== "number" || value !== 1 || Object.is(value, -0)) fail();
  return 1;
}

function decodeRevision(value: unknown): number {
  if (
    typeof value !== "number" ||
    !Number.isInteger(value) ||
    Object.is(value, -0) ||
    value < 1 ||
    value > MAX_REVISION
  ) {
    fail();
  }
  return value;
}

function decodeDigest(value: unknown): ToolDigest {
  if (typeof value !== "string" || !FINGERPRINT_PATTERN.test(value)) fail();
  return value as ToolDigest;
}

function decodeState(value: unknown): ToolCallState {
  if (typeof value !== "string" || !(ALL_STATES as readonly string[]).includes(value)) fail();
  return value as ToolCallState;
}

function decodeAttachmentState(value: unknown): ToolAttachmentState {
  if (typeof value !== "string" || !(ATTACHMENT_STATES as readonly string[]).includes(value)) {
    fail();
  }
  return value as ToolAttachmentState;
}

function decodePolicyDecision(value: unknown): ToolCallPolicyDecision {
  if (typeof value !== "string" || !(POLICY_DECISIONS as readonly string[]).includes(value)) {
    fail();
  }
  return value as ToolCallPolicyDecision;
}

function decodeIdempotencyKey(value: unknown): string {
  if (typeof value !== "string" || hasUnpairedSurrogate(value)) fail();
  const bytes = utf8ByteLength(value);
  if (bytes < 1 || bytes > 256) fail();
  return value;
}

function decodeReasonCode(value: unknown): string {
  if (typeof value !== "string" || hasUnpairedSurrogate(value) || value.includes("\u0000")) {
    fail();
  }
  const bytes = utf8ByteLength(value);
  if (bytes < 1 || bytes > 128) fail();
  return value;
}

function decodeRef<K extends string>(value: unknown, kind: K): ExactRef<K> {
  const decoded = decodeExactRefV1(value, kind);
  if (decoded.status !== "ok") return fail();
  return decoded.value;
}

function cloneRef<K extends string>(ref: ExactRef<K>): ExactRef<K> {
  return Object.freeze({ kind: ref.kind, id: ref.id, revision: ref.revision });
}

function isReducerState(state: ToolCallState): boolean {
  return (REDUCER_STATES as readonly string[]).includes(state);
}

function decodeRecord(input: unknown): ToolCallRecordV1 {
  const object = requireObject(input);
  scanKeys(object.keys, RECORD_ALLOWLIST);
  if (firstMissing(object.values, RECORD_DECLARED) !== undefined) fail();
  decodeSchemaVersion(object.values.get("schemaVersion"));
  const callRef = decodeRef(object.values.get("callRef"), "tool-call");
  const sessionRef = decodeRef(object.values.get("sessionRef"), "session");
  const operationRef = decodeRef(object.values.get("operationRef"), "operation");
  const toolRef = decodeRef(object.values.get("toolRef"), "tool");
  const effectRef = decodeRef(object.values.get("effectRef"), "effect");
  const state = decodeState(object.values.get("state"));
  const revision = decodeRevision(object.values.get("revision"));
  if (revision !== callRef.revision) fail();
  const inputHash = decodeDigest(object.values.get("inputHash"));
  const permissionSnapshotRef = decodeRef(object.values.get("permissionSnapshotRef"), "permission-snapshot");
  const idempotencyKey = decodeIdempotencyKey(object.values.get("idempotencyKey"));
  const manifestFingerprint = decodeDigest(object.values.get("manifestFingerprint"));
  const implementationFingerprint = decodeDigest(object.values.get("implementationFingerprint"));
  const attachmentState = decodeAttachmentState(object.values.get("attachmentState"));
  const policyDecision = decodePolicyDecision(object.values.get("policyDecision"));
  const policyReasonCode = decodeReasonCode(object.values.get("policyReasonCode"));
  const policyTargetFingerprint = decodeDigest(object.values.get("policyTargetFingerprint"));
  return Object.freeze({
    schemaVersion: 1 as const,
    callRef: cloneRef(callRef),
    sessionRef: cloneRef(sessionRef),
    operationRef: cloneRef(operationRef),
    toolRef: cloneRef(toolRef),
    effectRef: cloneRef(effectRef),
    state,
    revision,
    inputHash,
    permissionSnapshotRef: cloneRef(permissionSnapshotRef),
    idempotencyKey,
    manifestFingerprint,
    implementationFingerprint,
    attachmentState,
    policyDecision,
    policyReasonCode,
    policyTargetFingerprint,
  });
}

function invalidResult(caught: unknown): ToolCallCanonicalResultV1 {
  if (caught instanceof DecodeFailure) {
    return Object.freeze({ status: "invalid", error: caught.error });
  }
  return Object.freeze({
    status: "invalid",
    error: createToolCallError({ code: "TOOL_INPUT_INVALID" }),
  });
}

export function canonicalizeToolCall(input: unknown): ToolCallCanonicalResultV1 {
  try {
    return Object.freeze({ status: "valid", value: decodeRecord(input) });
  } catch (caught) {
    return invalidResult(caught);
  }
}

export function projectToolCallHandle(record: ToolCallRecordV1): ToolCallHandle {
  return Object.freeze({
    callRef: cloneRef(record.callRef),
    operationRef: cloneRef(record.operationRef),
    toolRef: cloneRef(record.toolRef),
    effectRef: cloneRef(record.effectRef),
    state: record.state,
    revision: record.revision,
  });
}

function decodeCommand(input: unknown): ToolCallCommandKind {
  const object = requireObject(input);
  scanKeys(object.keys, new Set(COMMAND_KEYS));
  if (firstMissing(object.values, COMMAND_KEYS) !== undefined) fail();
  const kind = object.values.get("kind");
  if (typeof kind !== "string" || !(COMMAND_KINDS as readonly string[]).includes(kind)) {
    fail();
  }
  return kind as ToolCallCommandKind;
}

function nextRevision(current: number): number {
  if (current >= MAX_REVISION) fail();
  return current + 1;
}

function withState(record: ToolCallRecordV1, state: ToolCallState): ToolCallRecordV1 {
  if (!isReducerState(state)) fail();
  const revision = nextRevision(record.revision);
  return Object.freeze({
    schemaVersion: 1 as const,
    callRef: Object.freeze({
      kind: "tool-call" as const,
      id: record.callRef.id,
      revision,
    }),
    sessionRef: cloneRef(record.sessionRef),
    operationRef: cloneRef(record.operationRef),
    toolRef: cloneRef(record.toolRef),
    effectRef: cloneRef(record.effectRef),
    state,
    revision,
    inputHash: record.inputHash,
    permissionSnapshotRef: cloneRef(record.permissionSnapshotRef),
    idempotencyKey: record.idempotencyKey,
    manifestFingerprint: record.manifestFingerprint,
    implementationFingerprint: record.implementationFingerprint,
    attachmentState: record.attachmentState,
    policyDecision: record.policyDecision,
    policyReasonCode: record.policyReasonCode,
    policyTargetFingerprint: record.policyTargetFingerprint,
  });
}

function applyCommand(record: ToolCallRecordV1, command: ToolCallCommandKind): ToolCallRecordV1 {
  if (command === "authorize") {
    if (record.state !== "prepared") fail();
    return withState(record, "authorized");
  }
  if (command === "request-approval") {
    if (record.state !== "prepared") fail();
    return withState(record, "awaiting-approval");
  }
  if (command === "confirm") {
    if (record.state !== "authorized") fail();
    return withState(record, "authorized");
  }
  if (command === "cancel") {
    if (
      record.state !== "prepared" &&
      record.state !== "awaiting-approval" &&
      record.state !== "authorized"
    ) {
      fail();
    }
    return withState(record, "cancelled");
  }
  if (
    record.state !== "prepared" &&
    record.state !== "awaiting-approval" &&
    record.state !== "authorized"
  ) {
    fail();
  }
  return withState(record, "failed");
}

export function proposeToolCallTransition(input: unknown): ToolCallProposalResultV1 {
  try {
    const object = requireObject(input);
    scanKeys(object.keys, new Set(PROPOSAL_KEYS));
    if (firstMissing(object.values, PROPOSAL_KEYS) !== undefined) fail();
    const record = decodeRecord(object.values.get("record"));
    const command = decodeCommand(object.values.get("command"));
    const after = applyCommand(record, command);
    return Object.freeze({
      status: "ok",
      value: Object.freeze({
        beforeRef: cloneRef(record.callRef),
        after,
      }),
    });
  } catch (caught) {
    if (caught instanceof DecodeFailure) {
      return Object.freeze({ status: "invalid", error: caught.error });
    }
    return Object.freeze({
      status: "invalid",
      error: createToolCallError({ code: "TOOL_INPUT_INVALID" }),
    });
  }
}

export function hashToolCallInputV1(canonicalBytes: ArrayLike<number> & { readonly byteLength: number }): ToolDigest {
  const prefixBytes = UTF8.encode(INPUT_HASH_PREFIX);
  const source = canonicalBytes instanceof Uint8Array ? canonicalBytes : new Uint8Array(canonicalBytes);
  const combined = new Uint8Array(prefixBytes.byteLength + source.byteLength);
  combined.set(prefixBytes, 0);
  combined.set(source, prefixBytes.byteLength);
  return sha256Digest(combined);
}

export function mintToolCallRefV1(input: Readonly<{
  toolId: string;
  toolRevision: number;
  inputHash: ToolDigest;
  idempotencyKey: string;
}>): ExactRef<"tool-call"> | undefined {
  try {
    const encoded = encodeCanonicalJsonValueV1({
      schemaVersion: 1,
      value: {
        toolId: input.toolId,
        toolRevision: input.toolRevision,
        inputHash: input.inputHash,
        idempotencyKey: input.idempotencyKey,
      },
      limits: TOOL_CALL_ID_CANONICAL_LIMITS,
    });
    if (encoded.status !== "valid") return undefined;
    const prefixBytes = UTF8.encode(CALL_ID_PREFIX);
    const combined = new Uint8Array(prefixBytes.byteLength + encoded.bytes.byteLength);
    combined.set(prefixBytes, 0);
    combined.set(encoded.bytes, prefixBytes.byteLength);
    return Object.freeze({
      kind: "tool-call" as const,
      id: sha256Digest(combined),
      revision: 1,
    });
  } catch {
    return undefined;
  }
}
