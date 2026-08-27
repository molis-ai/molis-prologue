import type {
  AtomicStorePort,
  CanonicalStoreCodec,
  StoredEnvelope,
} from "../../../kernel/store.js";
import { deriveOwnerNamespaceDigest, type ExactRef, type OwnerScope } from "../../../kernel/identity.js";
import { computeAtomicCommitFingerprint } from "../../../kernel/atomic-commit-fingerprint.js";
import { AGENT_RUN_STORE_CODEC } from "./start-agent.js";
import {
  transitionVerificationV1,
  type VerificationCommandV1,
  type VerificationRecordV1,
} from "../domain/verification.js";
import {
  cloneExactRef,
  copyExactRefForAgent,
  freezeDeep,
  isDomainId,
  readClosedDataObject,
  snapshotValue,
} from "../domain/run.js";

export type PersistAgentVerificationErrorCodeV1 =
  | "VERIFICATION_INPUT_INVALID"
  | "VERIFICATION_INVALID_TRANSITION"
  | "IDEMPOTENCY_CONFLICT"
  | "RUN_REVISION_CONFLICT";

export type PersistAgentVerificationValueV1 = Readonly<{
  readonly record: VerificationRecordV1;
  readonly runRef: ExactRef<"agent-run">;
  readonly storeRevision: number;
}>;

export type PersistAgentVerificationResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: PersistAgentVerificationValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: PersistAgentVerificationErrorCodeV1 }>;

export type AgentVerificationStoreEnvelopeV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly runRef: ExactRef<"agent-run">;
  readonly record: VerificationRecordV1;
  readonly lastCommand: Readonly<{
    readonly idempotencyKey: string;
    readonly command: VerificationCommandV1;
  }>;
}>;

const UTF8 = new TextEncoder();
const UTF8_DECODER = new TextDecoder("utf-8", { fatal: true });
const RUN_KIND = "agent-run";
const VERIFY_KIND = "agent-verification";
const INPUT_REQUIRED = Object.freeze([
  "store",
  "owner",
  "runRef",
  "command",
  "facts",
  "idempotencyKey",
] as const);
const OWNER_REQUIRED = Object.freeze(["appId", "ownerSubjectId"] as const);
const STORE_ENVELOPE_REQUIRED = Object.freeze([
  "schemaVersion",
  "runRef",
  "record",
  "lastCommand",
] as const);
const LAST_COMMAND_REQUIRED = Object.freeze(["idempotencyKey", "command"] as const);
const RECORD_REQUIRED = Object.freeze(["schemaVersion", "mode", "state", "revision"] as const);
const BEGIN_REQUIRED = Object.freeze(["kind", "mode"] as const);
const BARE_REQUIRED = Object.freeze(["kind"] as const);
const MODES = Object.freeze(["on", "off"] as const);
const STATES = Object.freeze([
  "verifying",
  "passed",
  "skipped",
  "failed",
  "repair-available",
  "budget-exhausted",
] as const);
const BARE_KINDS = Object.freeze(["mark-pass", "mark-fail", "exhaust-budget"] as const);

type DecodedInput = Readonly<{
  store: AtomicStorePort;
  owner: OwnerScope;
  runRef: ExactRef<"agent-run">;
  command: unknown;
  facts: unknown;
  idempotencyKey: string;
}>;

class DecodeFailure {
  readonly code: PersistAgentVerificationErrorCodeV1;
  constructor(code: PersistAgentVerificationErrorCodeV1) {
    this.code = code;
  }
}

function rejected(code: PersistAgentVerificationErrorCodeV1): PersistAgentVerificationResultV1 {
  return Object.freeze({ status: "error" as const, code });
}

function reject(code: PersistAgentVerificationErrorCodeV1): never {
  throw new DecodeFailure(code);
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

function isMode(value: unknown): value is "on" | "off" {
  return typeof value === "string" && (MODES as readonly string[]).includes(value);
}

function isState(value: unknown): value is VerificationRecordV1["state"] {
  return typeof value === "string" && (STATES as readonly string[]).includes(value);
}

function isRevision(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    Number.isSafeInteger(value) &&
    !Object.is(value, -0) &&
    value >= 1
  );
}

function jsonDataEqual(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (typeof left !== typeof right) return false;
  if (left === null || right === null) return left === right;
  if (typeof left !== "object") return false;
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) {
      return false;
    }
    if (Object.getPrototypeOf(left) !== Array.prototype || Object.getPrototypeOf(right) !== Array.prototype) {
      return false;
    }
    for (let index = 0; index < left.length; index += 1) {
      if (!jsonDataEqual(left[index], right[index])) return false;
    }
    return true;
  }
  try {
    if (Object.getPrototypeOf(left) !== Object.prototype || Object.getPrototypeOf(right) !== Object.prototype) {
      return false;
    }
    const leftKeys = Reflect.ownKeys(left);
    const rightKeys = Reflect.ownKeys(right);
    if (leftKeys.length !== rightKeys.length) return false;
    const rightSet = new Set(rightKeys);
    for (const key of leftKeys) {
      if (typeof key !== "string" || !rightSet.has(key)) return false;
      const leftDesc = Object.getOwnPropertyDescriptor(left, key);
      const rightDesc = Object.getOwnPropertyDescriptor(right, key);
      if (
        !leftDesc ||
        !rightDesc ||
        !("value" in leftDesc) ||
        !("value" in rightDesc) ||
        leftDesc.enumerable !== true ||
        rightDesc.enumerable !== true
      ) {
        return false;
      }
      if (!jsonDataEqual(leftDesc.value, rightDesc.value)) return false;
    }
    return true;
  } catch {
    return false;
  }
}

function copyCommand(input: unknown): VerificationCommandV1 | undefined {
  const begin = readClosedDataObject(input, BEGIN_REQUIRED);
  if (begin && snapshotValue(begin, "kind") === "begin-verify") {
    const mode = snapshotValue(begin, "mode");
    if (!isMode(mode)) return undefined;
    return freezeDeep({ kind: "begin-verify" as const, mode });
  }
  const bare = readClosedDataObject(input, BARE_REQUIRED);
  if (!bare) return undefined;
  const kind = snapshotValue(bare, "kind");
  if (typeof kind !== "string" || !(BARE_KINDS as readonly string[]).includes(kind)) return undefined;
  return freezeDeep({ kind: kind as "mark-pass" | "mark-fail" | "exhaust-budget" });
}

function copyRecord(input: unknown): VerificationRecordV1 | undefined {
  const snapshot = readClosedDataObject(input, RECORD_REQUIRED);
  if (!snapshot || snapshotValue(snapshot, "schemaVersion") !== 1) return undefined;
  const mode = snapshotValue(snapshot, "mode");
  const state = snapshotValue(snapshot, "state");
  const revision = snapshotValue(snapshot, "revision");
  if (!isMode(mode) || !isState(state) || !isRevision(revision)) return undefined;
  return freezeDeep({ schemaVersion: 1 as const, mode, state, revision });
}

function copyLastCommand(
  input: unknown,
): AgentVerificationStoreEnvelopeV1["lastCommand"] | undefined {
  const snapshot = readClosedDataObject(input, LAST_COMMAND_REQUIRED);
  if (!snapshot) return undefined;
  const idempotencyKey = snapshotValue(snapshot, "idempotencyKey");
  const command = copyCommand(snapshotValue(snapshot, "command"));
  if (!isDomainId(idempotencyKey) || !command) return undefined;
  return freezeDeep({ idempotencyKey, command });
}

function readStoreEnvelope(value: unknown): AgentVerificationStoreEnvelopeV1 | undefined {
  const snapshot = readClosedDataObject(value, STORE_ENVELOPE_REQUIRED);
  if (!snapshot || snapshotValue(snapshot, "schemaVersion") !== 1) return undefined;
  const runRef = copyExactRefForAgent(snapshotValue(snapshot, "runRef"), "agent-run");
  const record = copyRecord(snapshotValue(snapshot, "record"));
  const lastCommand = copyLastCommand(snapshotValue(snapshot, "lastCommand"));
  if (!runRef || !record || !lastCommand) return undefined;
  return freezeDeep({
    schemaVersion: 1 as const,
    runRef,
    record,
    lastCommand,
  });
}

export const AGENT_VERIFICATION_STORE_CODEC: CanonicalStoreCodec<AgentVerificationStoreEnvelopeV1> = Object.freeze({
  codecId: "agent-verification-v1",
  codecVersion: 1,
  encode(value: Readonly<AgentVerificationStoreEnvelopeV1>): Uint8Array {
    const envelope = readStoreEnvelope(value);
    if (!envelope) reject("VERIFICATION_INPUT_INVALID");
    return UTF8.encode(JSON.stringify(envelope));
  },
  decode(bytes: Uint8Array): Readonly<AgentVerificationStoreEnvelopeV1> {
    let parsed: unknown;
    try {
      parsed = JSON.parse(UTF8_DECODER.decode(bytes));
    } catch {
      reject("VERIFICATION_INPUT_INVALID");
    }
    const envelope = readStoreEnvelope(parsed);
    if (!envelope) reject("VERIFICATION_INPUT_INVALID");
    return envelope;
  },
});

function decodeOwner(value: unknown): OwnerScope {
  const snapshot = readClosedDataObject(value, OWNER_REQUIRED);
  if (!snapshot) reject("VERIFICATION_INPUT_INVALID");
  const appId = snapshotValue(snapshot, "appId");
  const ownerSubjectId = snapshotValue(snapshot, "ownerSubjectId");
  if (typeof appId !== "string" || typeof ownerSubjectId !== "string") reject("VERIFICATION_INPUT_INVALID");
  const owner = Object.freeze({ appId, ownerSubjectId });
  try {
    deriveOwnerNamespaceDigest(owner);
  } catch {
    reject("VERIFICATION_INPUT_INVALID");
  }
  return owner;
}

function decodeStore(value: unknown): AtomicStorePort {
  if (typeof value !== "object" || value === null) reject("VERIFICATION_INPUT_INVALID");
  try {
    const get = Reflect.get(value, "get");
    const commit = Reflect.get(value, "commit");
    if (typeof get !== "function" || typeof commit !== "function") reject("VERIFICATION_INPUT_INVALID");
  } catch (error) {
    if (error instanceof DecodeFailure) throw error;
    reject("VERIFICATION_INPUT_INVALID");
  }
  return value as AtomicStorePort;
}

function decodeInput(value: unknown): DecodedInput {
  const snapshot = readClosedDataObject(value, INPUT_REQUIRED);
  if (!snapshot) reject("VERIFICATION_INPUT_INVALID");
  const idempotencyKey = snapshotValue(snapshot, "idempotencyKey");
  const runRef = copyExactRefForAgent(snapshotValue(snapshot, "runRef"), "agent-run");
  if (!isDomainId(idempotencyKey) || !runRef) reject("VERIFICATION_INPUT_INVALID");
  return Object.freeze({
    store: decodeStore(snapshotValue(snapshot, "store")),
    owner: decodeOwner(snapshotValue(snapshot, "owner")),
    runRef,
    command: snapshotValue(snapshot, "command"),
    facts: snapshotValue(snapshot, "facts"),
    idempotencyKey,
  });
}

function isReplay(
  lastCommand: AgentVerificationStoreEnvelopeV1["lastCommand"],
  key: string,
  command: unknown,
): boolean {
  if (lastCommand.idempotencyKey !== key) return false;
  const copied = copyCommand(command);
  if (!copied) return false;
  return jsonDataEqual(lastCommand.command, copied);
}

function okValue(
  record: VerificationRecordV1,
  runRef: ExactRef<"agent-run">,
  storeRevision: number,
): PersistAgentVerificationResultV1 {
  return freezeDeep({
    status: "ok" as const,
    value: {
      record,
      runRef: cloneExactRef(runRef),
      storeRevision,
    },
  });
}

function replayValue(row: StoredEnvelope<AgentVerificationStoreEnvelopeV1>): PersistAgentVerificationResultV1 {
  return okValue(row.value.record, row.value.runRef, row.ref.revision);
}

async function loadRun(
  store: AtomicStorePort,
  owner: OwnerScope,
  runId: string,
): Promise<StoredEnvelope<unknown> | null> {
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

async function loadVerification(
  store: AtomicStorePort,
  owner: OwnerScope,
  runId: string,
): Promise<StoredEnvelope<AgentVerificationStoreEnvelopeV1> | null> {
  try {
    return await store.get({
      owner,
      kind: VERIFY_KIND,
      id: runId,
      codec: AGENT_VERIFICATION_STORE_CODEC,
    });
  } catch (error) {
    if (error instanceof DecodeFailure) throw error;
    reject("VERIFICATION_INPUT_INVALID");
  }
}

async function commitVerification(input: Readonly<{
  store: AtomicStorePort;
  owner: OwnerScope;
  runRef: ExactRef<"agent-run">;
  expectedRevision: number;
  record: VerificationRecordV1;
  idempotencyKey: string;
  command: VerificationCommandV1;
}>): Promise<PersistAgentVerificationResultV1> {
  const value = freezeDeep({
    schemaVersion: 1 as const,
    runRef: cloneExactRef(input.runRef),
    record: input.record,
    lastCommand: {
      idempotencyKey: input.idempotencyKey,
      command: input.command,
    },
  });
  const commitInput = Object.freeze({
    owner: input.owner,
    kind: VERIFY_KIND,
    id: input.runRef.id,
    expectedRevision: input.expectedRevision,
    value,
    codec: AGENT_VERIFICATION_STORE_CODEC,
  });
  try {
    const receipt = await input.store.commit(Object.freeze({
      ...commitInput,
      idempotencyKey: input.idempotencyKey,
      inputFingerprint: computeAtomicCommitFingerprint(commitInput),
    }));
    return okValue(input.record, input.runRef, receipt.revision);
  } catch (error) {
    if (error instanceof DecodeFailure) throw error;
    const code = readErrorCode(error);
    if (code === "REVISION_CONFLICT") {
      const winner = await loadVerification(input.store, input.owner, input.runRef.id);
      if (winner !== null && isReplay(winner.value.lastCommand, input.idempotencyKey, input.command)) {
        return replayValue(winner);
      }
      reject("RUN_REVISION_CONFLICT");
    }
    if (code === "IDEMPOTENCY_CONFLICT") {
      reject("IDEMPOTENCY_CONFLICT");
    }
    throw error;
  }
}

function applyTransition(
  record: unknown,
  command: unknown,
  facts: unknown,
): Readonly<{ record: VerificationRecordV1; command: VerificationCommandV1 }> {
  const transitioned = transitionVerificationV1(Object.freeze({
    record,
    command,
    facts,
  }));
  if (transitioned.status !== "ok") reject(transitioned.code);
  const copied = copyCommand(command);
  if (!copied) reject("VERIFICATION_INPUT_INVALID");
  return Object.freeze({
    record: transitioned.value.record,
    command: copied,
  });
}

async function persistInner(raw: unknown): Promise<PersistAgentVerificationResultV1> {
  const input = decodeInput(raw);
  const runRow = await loadRun(input.store, input.owner, input.runRef.id);
  if (runRow === null) reject("VERIFICATION_INPUT_INVALID");
  const verifyRow = await loadVerification(input.store, input.owner, input.runRef.id);
  if (verifyRow === null) {
    const applied = applyTransition(null, input.command, input.facts);
    return commitVerification({
      store: input.store,
      owner: input.owner,
      runRef: input.runRef,
      expectedRevision: 0,
      record: applied.record,
      idempotencyKey: input.idempotencyKey,
      command: applied.command,
    });
  }
  if (verifyRow.value.lastCommand.idempotencyKey === input.idempotencyKey) {
    if (isReplay(verifyRow.value.lastCommand, input.idempotencyKey, input.command)) {
      return replayValue(verifyRow);
    }
    reject("IDEMPOTENCY_CONFLICT");
  }
  const applied = applyTransition(verifyRow.value.record, input.command, input.facts);
  return commitVerification({
    store: input.store,
    owner: input.owner,
    runRef: input.runRef,
    expectedRevision: verifyRow.ref.revision,
    record: applied.record,
    idempotencyKey: input.idempotencyKey,
    command: applied.command,
  });
}

export async function persistAgentVerificationV1(input: unknown): Promise<PersistAgentVerificationResultV1> {
  try {
    return await persistInner(input);
  } catch (caught) {
    if (caught instanceof DecodeFailure) return rejected(caught.code);
    throw caught;
  }
}
