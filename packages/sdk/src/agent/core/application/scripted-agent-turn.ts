import type { AtomicStorePort, StoredEnvelope } from "../../../kernel/store.js";
import type { ClockPort } from "../../../kernel/clock.js";
import { encodeCanonicalJsonValueV1 } from "../../../kernel/canonical-json.js";
import { validateClockReading } from "../../../kernel/clock.js";
import { deriveOwnerNamespaceDigest, type ExactRef, type OwnerScope } from "../../../kernel/identity.js";
import { sha256Digest } from "../../../kernel/sha256.js";
import { computeAtomicCommitFingerprint } from "../../../kernel/atomic-commit-fingerprint.js";
import {
  activateAgentTurnV1,
  type AgentActivateTurnError,
  type AgentActivateTurnHandleV1,
} from "./activate-agent-turn.js";
import {
  AGENT_RUN_STORE_CODEC,
  copyAgentRunStoreValueV1,
  type AgentRunStoreEnvelopeV1,
} from "./start-agent.js";
import { decodeAgentDomainCommandV1 } from "../domain/control-command.js";
import { transitionAgentV1 } from "../domain/lifecycle.js";
import {
  decodeAgentRunRecordV1,
  freezeDeep,
  isDomainId,
  type AgentRunRecordV1,
  type AgentRunState,
  type CommandFingerprintV1,
} from "../domain/run.js";

export const SCRIPTED_AGENT_TURN_ERROR_CODES = Object.freeze([
  "LOOP_PROTOCOL_VIOLATION",
  "MODEL_CALL_FAILED",
  "AGENT_INPUT_INVALID",
  "PERMISSION_CURRENT_NOT_FOUND",
] as const);

export type ScriptedAgentTurnErrorCode = (typeof SCRIPTED_AGENT_TURN_ERROR_CODES)[number];
export type ScriptedAgentTurnErrorCategory = "validation" | "policy" | "unavailable";
export type ScriptedAgentTurnReasonCode =
  | "unknown_key"
  | "missing_field"
  | "invalid_shape"
  | "not_found"
  | "model_call_failed"
  | "loop_protocol_violation";

export type ScriptedAgentTurnSafeContext = Readonly<{
  field: string;
  reasonCode: ScriptedAgentTurnReasonCode;
}>;

export type ScriptedAgentTurnError = Readonly<{
  name: "ScriptedAgentTurnError";
  code: ScriptedAgentTurnErrorCode;
  category: ScriptedAgentTurnErrorCategory;
  retryable: false;
  recovery: "none";
  safeContext: ScriptedAgentTurnSafeContext;
}>;

export type ScriptedAgentTurnHandleV1 = Readonly<{
  runRef: ExactRef<"agent-run">;
  sessionRef: ExactRef<"session">;
  operationRef: ExactRef<"operation">;
  state: AgentRunState;
  revision: number;
  activeTurnRef?: ExactRef<"agent-turn">;
}>;

export type ScriptedAgentTurnResultV1 =
  | Readonly<{
    status: "terminal" | "wait-input" | "reconcile";
    handle: ScriptedAgentTurnHandleV1;
  }>
  | Readonly<{ status: "rejected"; error: ScriptedAgentTurnError }>;

const UTF8 = new TextEncoder();
const COMMAND_PREFIX = "prologue-agent-scripted-turn-v1\0";
const RUN_KIND = "agent-run";
const FIELD_PATTERN = /^\/input(?:\/[A-Za-z0-9._:-]+)*$/;
const REASON_PATTERN = /^[a-z0-9]+(?:_[a-z0-9]+)*$/;
const FINGERPRINT_LIMITS = Object.freeze({
  maxDepth: 8,
  maxNodes: 4096,
  maxObjectProperties: 32,
  maxArrayItems: 64,
  maxStringUtf8Bytes: 65536,
  maxCanonicalBytes: 262144,
});

const ENVELOPE_ALLOWLIST = Object.freeze(["store", "clock", "owner", "model", "tools", "journal", "command"]);
const ENVELOPE_REQUIRED = ENVELOPE_ALLOWLIST;
const OWNER_ALLOWLIST = Object.freeze(["appId", "ownerSubjectId"]);
const COMMAND_ALLOWLIST = Object.freeze(["runRef", "idempotencyKey"]);
const COMMAND_REQUIRED = COMMAND_ALLOWLIST;
const COMPLETE_KEYS = Object.freeze(["kind"] as const);
const TOOLS_COMPLETE_KEYS = Object.freeze(["kind", "calls", "siblingFailurePolicy"] as const);
const COMPLETE_KINDS = Object.freeze(["text", "tools", "fail"] as const);
const POLICIES = Object.freeze(["continue", "cancel-siblings"] as const);
const FORBIDDEN = Object.freeze([
  "origin",
  "path",
  "fetch",
  "execute",
  "Date",
  "authorization",
  "url",
  "callback",
  "message",
  "prompt",
  "text",
]);

const CATEGORY_BY_CODE: Readonly<Record<ScriptedAgentTurnErrorCode, ScriptedAgentTurnErrorCategory>> = Object.freeze({
  LOOP_PROTOCOL_VIOLATION: "validation",
  MODEL_CALL_FAILED: "unavailable",
  AGENT_INPUT_INVALID: "validation",
  PERMISSION_CURRENT_NOT_FOUND: "validation",
});

type ClosedObject = Readonly<{
  keys: readonly string[];
  values: ReadonlyMap<string, unknown>;
}>;

type DecodedCommand = Readonly<{
  runRef: ExactRef<"agent-run">;
  idempotencyKey: string;
}>;

type DecodedTools = Readonly<{
  port: object;
  dispatch: (input: unknown) => Promise<unknown>;
}>;

type DecodedJournal = Readonly<{
  append: (input: unknown) => Promise<unknown>;
}>;

type DecodedEnvelope = Readonly<{
  owner: OwnerScope;
  store: AtomicStorePort;
  clock: ClockPort;
  model: Readonly<{ complete: (input: unknown) => Promise<unknown> }>;
  tools: DecodedTools;
  journal: DecodedJournal;
  command: DecodedCommand;
}>;

type DecodedComplete =
  | Readonly<{ kind: "text" | "fail" }>
  | Readonly<{
    kind: "tools";
    calls: unknown;
    siblingFailurePolicy: "continue" | "cancel-siblings";
  }>;

type CompleteKind = "text" | "tools" | "fail";

class DecodeFailure {
  readonly error: ScriptedAgentTurnError;
  constructor(error: ScriptedAgentTurnError) {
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

function isScriptedCode(value: unknown): value is ScriptedAgentTurnErrorCode {
  return typeof value === "string" && (SCRIPTED_AGENT_TURN_ERROR_CODES as readonly string[]).includes(value);
}

function isScriptedReason(value: unknown): value is ScriptedAgentTurnReasonCode {
  return typeof value === "string" &&
    UTF8.encode(value).byteLength >= 1 &&
    UTF8.encode(value).byteLength <= 128 &&
    REASON_PATTERN.test(value);
}

function isScriptedField(value: unknown): value is string {
  return typeof value === "string" && FIELD_PATTERN.test(value);
}

export function createScriptedAgentTurnError(input: unknown): ScriptedAgentTurnError {
  let code: ScriptedAgentTurnErrorCode = "AGENT_INPUT_INVALID";
  let reasonCode: ScriptedAgentTurnReasonCode = "invalid_shape";
  let field = "/input";
  try {
    if (typeof input === "object" && input !== null && Object.getPrototypeOf(input) === Object.prototype) {
      const ownKeys = Reflect.ownKeys(input);
      const values = new Map<string, unknown>();
      let closed = true;
      for (const ownKey of ownKeys) {
        if (ownKey !== "code" && ownKey !== "reasonCode" && ownKey !== "field") {
          closed = false;
          break;
        }
        const descriptor = Object.getOwnPropertyDescriptor(input, ownKey);
        if (!descriptor || !isDataDescriptor(descriptor) || descriptor.enumerable !== true) {
          closed = false;
          break;
        }
        values.set(ownKey, descriptor.value);
      }
      if (closed && values.has("code")) {
        const nextCode = values.get("code");
        const nextReason = values.get("reasonCode");
        const nextField = values.get("field");
        if (isScriptedCode(nextCode)) code = nextCode;
        if (isScriptedReason(nextReason)) reasonCode = nextReason;
        if (isScriptedField(nextField)) field = nextField;
      }
    }
  } catch {
    code = "AGENT_INPUT_INVALID";
    reasonCode = "invalid_shape";
    field = "/input";
  }
  return freezeDeep({
    name: "ScriptedAgentTurnError" as const,
    code,
    category: CATEGORY_BY_CODE[code],
    retryable: false as const,
    recovery: "none" as const,
    safeContext: Object.freeze({ field, reasonCode }),
  });
}

function fail(
  code: ScriptedAgentTurnErrorCode,
  reasonCode: ScriptedAgentTurnReasonCode,
  field: string,
): never {
  throw new DecodeFailure(createScriptedAgentTurnError({ code, reasonCode, field }));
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
    if (error instanceof DecodeFailure) throw error;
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

function isScriptedError(value: unknown): value is ScriptedAgentTurnError {
  return ownData(value, "name") === "ScriptedAgentTurnError" && isScriptedCode(ownData(value, "code"));
}

function cloneRef<K extends string>(ref: ExactRef<K>): ExactRef<K> {
  return Object.freeze({ kind: ref.kind, id: ref.id, revision: ref.revision });
}

function copyExactRef<K extends string>(value: unknown, kind: K, field: string): ExactRef<K> {
  const object = requireObject(value, field);
  const extra = extraKey(object.keys, new Set(["kind", "id", "revision"]));
  if (extra !== undefined) {
    fail("AGENT_INPUT_INVALID", "unknown_key", childPointer(field, extra));
  }
  const missing = firstMissing(object.values, ["kind", "id", "revision"]);
  if (missing !== undefined) {
    fail("AGENT_INPUT_INVALID", "missing_field", childPointer(field, missing));
  }
  const nextKind = object.values.get("kind");
  const id = object.values.get("id");
  const revision = object.values.get("revision");
  if (nextKind !== kind || !isDomainId(id) || typeof revision !== "number") {
    failShape(field);
  }
  return Object.freeze({ kind, id, revision });
}

function encodeFacts(value: object): Uint8Array {
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value,
    limits: FINGERPRINT_LIMITS,
  });
  if (encoded.status !== "valid") {
    fail("AGENT_INPUT_INVALID", "invalid_shape", "/input");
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

function decodeOwner(value: unknown): OwnerScope {
  const object = requireObject(value, "/input/owner");
  const extra = extraKey(object.keys, new Set(OWNER_ALLOWLIST));
  if (extra !== undefined) {
    fail("AGENT_INPUT_INVALID", "unknown_key", childPointer("/input/owner", extra));
  }
  const missing = firstMissing(object.values, OWNER_ALLOWLIST);
  if (missing !== undefined) {
    fail("AGENT_INPUT_INVALID", "missing_field", childPointer("/input/owner", missing));
  }
  const appId = object.values.get("appId");
  const ownerSubjectId = object.values.get("ownerSubjectId");
  if (typeof appId !== "string" || typeof ownerSubjectId !== "string") {
    failShape("/input/owner");
  }
  const owner = Object.freeze({ appId, ownerSubjectId });
  try {
    deriveOwnerNamespaceDigest(owner);
  } catch {
    failShape("/input/owner");
  }
  return owner;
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

function decodeModel(value: unknown): DecodedEnvelope["model"] {
  const complete = requireMethod(value, "complete", "/input/model");
  return Object.freeze({
    complete: (input: unknown) => Promise.resolve(complete(input)),
  });
}

function decodeTools(value: unknown): DecodedTools {
  const dispatch = requireMethod(value, "dispatch", "/input/tools");
  requireMethod(value, "invoke", "/input/tools");
  if (typeof value !== "object" || value === null) failShape("/input/tools");
  return Object.freeze({
    port: value,
    dispatch: (input: unknown) => Promise.resolve(dispatch(input)),
  });
}

function decodeJournal(value: unknown): DecodedJournal {
  const append = requireMethod(value, "append", "/input/journal");
  return Object.freeze({
    append: (input: unknown) => Promise.resolve(append(input)),
  });
}

function decodeCommand(value: unknown): DecodedCommand {
  const object = requireObject(value, "/input/command");
  const forbidden = extraKey(object.keys, new Set(FORBIDDEN));
  if (forbidden !== undefined && (FORBIDDEN as readonly string[]).includes(forbidden)) {
    fail("AGENT_INPUT_INVALID", "unknown_key", childPointer("/input/command", forbidden));
  }
  const extra = extraKey(object.keys, new Set(COMMAND_ALLOWLIST));
  if (extra !== undefined) {
    fail("AGENT_INPUT_INVALID", "unknown_key", childPointer("/input/command", extra));
  }
  const missing = firstMissing(object.values, COMMAND_REQUIRED);
  if (missing !== undefined) {
    fail("AGENT_INPUT_INVALID", "missing_field", childPointer("/input/command", missing));
  }
  const runRef = copyExactRef(object.values.get("runRef"), "agent-run", "/input/command/runRef");
  const idempotencyKey = object.values.get("idempotencyKey");
  if (!isDomainId(idempotencyKey)) {
    failShape("/input/command/idempotencyKey");
  }
  return Object.freeze({ runRef, idempotencyKey });
}

function decodeEnvelope(value: unknown): DecodedEnvelope {
  const object = requireObject(value, "/input");
  const forbidden = extraKey(object.keys, new Set(FORBIDDEN));
  if (forbidden !== undefined && (FORBIDDEN as readonly string[]).includes(forbidden)) {
    fail("AGENT_INPUT_INVALID", "unknown_key", childPointer("/input", forbidden));
  }
  const unknown = extraKey(object.keys, new Set(ENVELOPE_ALLOWLIST));
  if (unknown !== undefined) {
    fail("AGENT_INPUT_INVALID", "unknown_key", childPointer("/input", unknown));
  }
  const missing = firstMissing(object.values, ENVELOPE_REQUIRED);
  if (missing !== undefined) {
    fail("AGENT_INPUT_INVALID", "missing_field", childPointer("/input", missing));
  }
  return Object.freeze({
    owner: decodeOwner(object.values.get("owner")),
    store: decodeStore(object.values.get("store")),
    clock: decodeClock(object.values.get("clock")),
    model: decodeModel(object.values.get("model")),
    tools: decodeTools(object.values.get("tools")),
    journal: decodeJournal(object.values.get("journal")),
    command: decodeCommand(object.values.get("command")),
  });
}

function decodeComplete(value: unknown): DecodedComplete {
  const object = readClosedObject(value);
  if (!object) fail("LOOP_PROTOCOL_VIOLATION", "loop_protocol_violation", "/input/model/complete");
  if (object.keys.some((key) => (FORBIDDEN as readonly string[]).includes(key))) {
    fail("LOOP_PROTOCOL_VIOLATION", "loop_protocol_violation", "/input/model/complete");
  }
  const kind = object.values.get("kind");
  if (typeof kind !== "string" || !(COMPLETE_KINDS as readonly string[]).includes(kind)) {
    fail("LOOP_PROTOCOL_VIOLATION", "loop_protocol_violation", "/input/model/complete/kind");
  }
  if (kind === "tools") {
    const extra = extraKey(object.keys, new Set(TOOLS_COMPLETE_KEYS));
    if (extra !== undefined) {
      fail("LOOP_PROTOCOL_VIOLATION", "loop_protocol_violation", childPointer("/input/model/complete", extra));
    }
    const missing = firstMissing(object.values, TOOLS_COMPLETE_KEYS);
    if (missing !== undefined) {
      fail("LOOP_PROTOCOL_VIOLATION", "loop_protocol_violation", childPointer("/input/model/complete", missing));
    }
    const policy = object.values.get("siblingFailurePolicy");
    if (typeof policy !== "string" || !(POLICIES as readonly string[]).includes(policy)) {
      fail("LOOP_PROTOCOL_VIOLATION", "loop_protocol_violation", "/input/model/complete/siblingFailurePolicy");
    }
    return Object.freeze({
      kind: "tools" as const,
      calls: object.values.get("calls"),
      siblingFailurePolicy: policy as "continue" | "cancel-siblings",
    });
  }
  const extra = extraKey(object.keys, new Set(COMPLETE_KEYS));
  if (extra !== undefined) {
    fail("LOOP_PROTOCOL_VIOLATION", "loop_protocol_violation", childPointer("/input/model/complete", extra));
  }
  return Object.freeze({ kind: kind as "text" | "fail" });
}

function mapActivateError(error: AgentActivateTurnError): never {
  if (error.code === "PERMISSION_CURRENT_NOT_FOUND") {
    fail("PERMISSION_CURRENT_NOT_FOUND", "not_found", error.safeContext.field);
  }
  fail("AGENT_INPUT_INVALID", "invalid_shape", error.safeContext.field);
}

function domainFacts(record: AgentRunRecordV1, fingerprint: CommandFingerprintV1, nowMs: number): object {
  return Object.freeze({
    nowMs,
    commandFingerprint: fingerprint,
    expectedRevision: record.revision,
    resolutionCommitted: true,
    externalOutcome: "none",
  });
}

function applyCommand(record: AgentRunRecordV1, command: unknown, fingerprint: CommandFingerprintV1, nowMs: number): AgentRunRecordV1 {
  const decoded = decodeAgentDomainCommandV1(command);
  if (decoded.status !== "ok") {
    fail("LOOP_PROTOCOL_VIOLATION", "loop_protocol_violation", "/input/command");
  }
  const transition = transitionAgentV1(Object.freeze({
    record,
    command: decoded.value,
    facts: domainFacts(record, fingerprint, nowMs),
  }));
  if (transition.status !== "ok") {
    fail("LOOP_PROTOCOL_VIOLATION", "loop_protocol_violation", "/input/command");
  }
  if (transition.value.status === "no_change") return transition.value.after;
  if (transition.value.status !== "applied") {
    fail("LOOP_PROTOCOL_VIOLATION", "loop_protocol_violation", "/input/command");
  }
  return transition.value.after;
}

function lifecycleCommands(kind: CompleteKind, waitingInputKey: string, turnId: string): readonly unknown[] {
  if (kind === "text") {
    return Object.freeze([
      Object.freeze({ kind: "mark-model-dispatched", turnId }),
      Object.freeze({ kind: "mark-receiving", turnId }),
      Object.freeze({ kind: "mark-committing", turnId }),
      Object.freeze({ kind: "settle-turn", outcome: "completed", turnId }),
    ]);
  }
  if (kind === "tools") {
    return Object.freeze([
      Object.freeze({ kind: "mark-model-dispatched", turnId }),
      Object.freeze({ kind: "mark-receiving", turnId }),
      Object.freeze({ kind: "mark-awaiting-tools", turnId }),
      Object.freeze({ kind: "enter-waiting-input", waitingInputKey }),
    ]);
  }
  return Object.freeze([Object.freeze({ kind: "mark-unknown" })]);
}

function handleFrom(record: AgentRunRecordV1): ScriptedAgentTurnHandleV1 {
  const handle: {
    runRef: ExactRef<"agent-run">;
    sessionRef: ExactRef<"session">;
    operationRef: ExactRef<"operation">;
    state: AgentRunState;
    revision: number;
    activeTurnRef?: ExactRef<"agent-turn">;
  } = {
    runRef: cloneRef(record.ref),
    sessionRef: cloneRef(record.sessionRef),
    operationRef: cloneRef(record.operationRef),
    state: record.state,
    revision: record.revision,
  };
  if (record.activeTurnId !== undefined) {
    const turn = record.turns.find((item) => item.id === record.activeTurnId);
    if (turn) {
      handle.activeTurnRef = Object.freeze({
        kind: "agent-turn" as const,
        id: turn.id,
        revision: turn.revision,
      });
    }
  }
  return freezeDeep(handle);
}

function decisionOf(kind: CompleteKind): "terminal" | "wait-input" | "reconcile" {
  if (kind === "text") return "terminal";
  if (kind === "tools") return "wait-input";
  return "reconcile";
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

async function commitAfter(
  envelope: DecodedEnvelope,
  row: StoredEnvelope<AgentRunStoreEnvelopeV1>,
  after: AgentRunRecordV1,
  key: string,
): Promise<void> {
  const value = copyAgentRunStoreValueV1(row, after);
  const commitInput = Object.freeze({
    owner: envelope.owner,
    kind: RUN_KIND,
    id: envelope.command.runRef.id,
    expectedRevision: row.ref.revision,
    value,
    codec: AGENT_RUN_STORE_CODEC,
  });
  try {
    await envelope.store.commit(Object.freeze({
      ...commitInput,
      idempotencyKey: key,
      inputFingerprint: computeAtomicCommitFingerprint(commitInput),
    }));
  } catch (error) {
    const code = readErrorCode(error);
    if (code === "REVISION_CONFLICT") {
      fail("LOOP_PROTOCOL_VIOLATION", "loop_protocol_violation", "/input/command");
    }
    throw error;
  }
}

function scriptedKey(key: string): string {
  return `${key}:scripted`;
}

function scriptedFingerprint(runId: string, key: string, kind: CompleteKind): CommandFingerprintV1 {
  return prefixedDigest(COMMAND_PREFIX, encodeFacts(Object.freeze({
    schemaVersion: 1,
    op: "scripted-turn",
    runId,
    idempotencyKey: key,
    kind,
  })));
}

async function driveInner(raw: unknown): Promise<ScriptedAgentTurnResultV1> {
  const envelope = decodeEnvelope(raw);
  const activated = await activateAgentTurnV1(Object.freeze({
    store: envelope.store,
    clock: envelope.clock,
    owner: envelope.owner,
    command: Object.freeze({
      runRef: envelope.command.runRef,
      idempotencyKey: envelope.command.idempotencyKey,
    }),
  }));
  if (activated.status === "rejected") {
    mapActivateError(activated.error);
  }
  const handle = (activated as { status: "activated"; handle: AgentActivateTurnHandleV1 }).handle;
  let completeRaw: unknown;
  try {
    completeRaw = await envelope.model.complete(Object.freeze({
      runRef: cloneRef(handle.runRef),
      turnRef: cloneRef(handle.activeTurnRef),
    }));
  } catch {
    fail("MODEL_CALL_FAILED", "model_call_failed", "/input/model/complete");
  }
  const complete = decodeComplete(completeRaw);
  if (complete.kind === "tools") {
    let dispatched: unknown;
    try {
      dispatched = await envelope.tools.dispatch(Object.freeze({
        calls: complete.calls,
        siblingFailurePolicy: complete.siblingFailurePolicy,
        invoke: envelope.tools.port,
      }));
    } catch {
      fail("LOOP_PROTOCOL_VIOLATION", "loop_protocol_violation", "/input/tools/dispatch");
    }
    const dispatchedObject = readClosedObject(dispatched);
    if (!dispatchedObject || dispatchedObject.values.get("status") !== "dispatched") {
      fail("LOOP_PROTOCOL_VIOLATION", "loop_protocol_violation", "/input/tools/dispatch");
    }
    try {
      await envelope.journal.append(Object.freeze({
        schemaVersion: 1,
        kind: "tool-observation",
        streamRef: Object.freeze({
          kind: "event-stream",
          id: handle.sessionRef.id,
          revision: 1,
        }),
      }));
    } catch {
      fail("LOOP_PROTOCOL_VIOLATION", "loop_protocol_violation", "/input/journal/append");
    }
  }
  const kind = complete.kind;
  const row = await loadRow(envelope.store, envelope.owner, envelope.command.runRef.id);
  if (row === null) {
    fail("AGENT_INPUT_INVALID", "missing_field", "/input/command/runRef");
  }
  const decoded = decodeAgentRunRecordV1(row.value.run);
  if (decoded.status !== "ok") {
    fail("LOOP_PROTOCOL_VIOLATION", "loop_protocol_violation", "/input/command");
  }
  const clock = validateClockReading(envelope.clock.now());
  const fingerprint = scriptedFingerprint(
    envelope.command.runRef.id,
    envelope.command.idempotencyKey,
    kind,
  );
  let after = decoded.value;
  for (const command of lifecycleCommands(kind, envelope.command.idempotencyKey, handle.activeTurnRef.id)) {
    after = applyCommand(after, command, fingerprint, clock.wallTimeMs);
  }
  await commitAfter(envelope, row, after, scriptedKey(envelope.command.idempotencyKey));
  return freezeDeep({
    status: decisionOf(kind),
    handle: handleFrom(after),
  });
}

function rejected(error: ScriptedAgentTurnError): ScriptedAgentTurnResultV1 {
  return freezeDeep({ status: "rejected" as const, error });
}

export async function driveScriptedAgentTurnV1(input: unknown): Promise<ScriptedAgentTurnResultV1> {
  try {
    return await driveInner(input);
  } catch (caught) {
    if (caught instanceof DecodeFailure) return rejected(caught.error);
    if (isScriptedError(caught)) return rejected(caught);
    throw caught;
  }
}
