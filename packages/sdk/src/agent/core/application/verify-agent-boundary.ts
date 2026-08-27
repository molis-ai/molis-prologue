import type { AtomicStorePort, StoredEnvelope } from "../../../kernel/store.js";
import { deriveOwnerNamespaceDigest, type ExactRef, type OwnerScope } from "../../../kernel/identity.js";
import {
  persistAgentVerificationV1,
  type PersistAgentVerificationErrorCodeV1,
  type PersistAgentVerificationResultV1,
} from "./verification-ledger.js";
import {
  AGENT_RUN_STORE_CODEC,
  type AgentRunStoreEnvelopeV1,
} from "./start-agent.js";
import {
  cloneExactRef,
  copyExactRefForAgent,
  decodeAgentRunRecordV1,
  freezeDeep,
  isDomainId,
  readClosedDataObject,
  snapshotValue,
  type AgentRunRecordV1,
} from "../domain/run.js";

export type VerifyAgentAtBoundaryErrorCodeV1 =
  | PersistAgentVerificationErrorCodeV1
  | "TURN_NOT_ACTIVE";

export type VerifyAgentAtBoundaryResultV1 =
  | PersistAgentVerificationResultV1
  | Readonly<{ readonly status: "error"; readonly code: "TURN_NOT_ACTIVE" }>;

const INPUT_REQUIRED = Object.freeze([
  "store",
  "owner",
  "runRef",
  "verifier",
  "idempotencyKey",
] as const);
const OWNER_REQUIRED = Object.freeze(["appId", "ownerSubjectId"] as const);
const PASS_KEYS = Object.freeze(["kind"] as const);
const FAIL_KEYS = Object.freeze(["kind", "budgetReservable"] as const);
const VERIFY_KINDS = Object.freeze(["pass", "fail", "skip", "exhaust"] as const);
const RUN_KIND = "agent-run";

type VerifyKind = "pass" | "fail" | "skip" | "exhaust";

type DecodedVerify = Readonly<{
  kind: VerifyKind;
  budgetReservable?: boolean;
}>;

class DecodeFailure {
  readonly code: VerifyAgentAtBoundaryErrorCodeV1;
  constructor(code: VerifyAgentAtBoundaryErrorCodeV1) {
    this.code = code;
  }
}

function rejected(code: VerifyAgentAtBoundaryErrorCodeV1): VerifyAgentAtBoundaryResultV1 {
  return Object.freeze({ status: "error" as const, code });
}

function reject(code: VerifyAgentAtBoundaryErrorCodeV1): never {
  throw new DecodeFailure(code);
}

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

function decodeVerifier(
  value: unknown,
): Readonly<{ verify: (input: unknown) => Promise<unknown> }> {
  if (typeof value !== "object" || value === null) reject("VERIFICATION_INPUT_INVALID");
  try {
    const verify = Reflect.get(value, "verify");
    if (typeof verify !== "function") reject("VERIFICATION_INPUT_INVALID");
    return Object.freeze({
      verify: (input: unknown) => Promise.resolve(verify(input)),
    });
  } catch (error) {
    if (error instanceof DecodeFailure) throw error;
    reject("VERIFICATION_INPUT_INVALID");
  }
}

function decodeInput(value: unknown): Readonly<{
  store: AtomicStorePort;
  owner: OwnerScope;
  runRef: ExactRef<"agent-run">;
  verifier: Readonly<{ verify: (input: unknown) => Promise<unknown> }>;
  idempotencyKey: string;
}> {
  const snapshot = readClosedDataObject(value, INPUT_REQUIRED);
  if (!snapshot) reject("VERIFICATION_INPUT_INVALID");
  const idempotencyKey = snapshotValue(snapshot, "idempotencyKey");
  const runRef = copyExactRefForAgent(snapshotValue(snapshot, "runRef"), "agent-run");
  if (!isDomainId(idempotencyKey) || !runRef) reject("VERIFICATION_INPUT_INVALID");
  return Object.freeze({
    store: decodeStore(snapshotValue(snapshot, "store")),
    owner: decodeOwner(snapshotValue(snapshot, "owner")),
    runRef,
    verifier: decodeVerifier(snapshotValue(snapshot, "verifier")),
    idempotencyKey,
  });
}

function decodeVerifyResult(value: unknown): DecodedVerify {
  const failSnapshot = readClosedDataObject(value, FAIL_KEYS);
  if (failSnapshot) {
    const kind = snapshotValue(failSnapshot, "kind");
    const budgetReservable = snapshotValue(failSnapshot, "budgetReservable");
    if (kind === "fail" && typeof budgetReservable === "boolean") {
      return Object.freeze({ kind: "fail" as const, budgetReservable });
    }
    reject("VERIFICATION_INPUT_INVALID");
  }
  const passSnapshot = readClosedDataObject(value, PASS_KEYS);
  if (!passSnapshot) reject("VERIFICATION_INPUT_INVALID");
  const kind = snapshotValue(passSnapshot, "kind");
  if (typeof kind !== "string" || !(VERIFY_KINDS as readonly string[]).includes(kind) || kind === "fail") {
    reject("VERIFICATION_INPUT_INVALID");
  }
  return Object.freeze({ kind: kind as Exclude<VerifyKind, "fail"> });
}

async function loadRun(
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

function activeTurn(record: AgentRunRecordV1): AgentRunRecordV1["turns"][number] | undefined {
  if (record.activeTurnId === undefined) return undefined;
  return record.turns.find((turn) => turn.id === record.activeTurnId);
}

function beginKey(idempotencyKey: string): string {
  return `${idempotencyKey}:begin-verify`;
}

function markKey(idempotencyKey: string): string {
  return `${idempotencyKey}:mark`;
}

async function persistBegin(
  input: Readonly<{
    store: AtomicStorePort;
    owner: OwnerScope;
    runRef: ExactRef<"agent-run">;
    idempotencyKey: string;
  }>,
  mode: "on" | "off",
): Promise<PersistAgentVerificationResultV1> {
  return persistAgentVerificationV1(Object.freeze({
    store: input.store,
    owner: input.owner,
    runRef: input.runRef,
    command: Object.freeze({ kind: "begin-verify" as const, mode }),
    facts: Object.freeze({}),
    idempotencyKey: beginKey(input.idempotencyKey),
  }));
}

async function persistMark(
  input: Readonly<{
    store: AtomicStorePort;
    owner: OwnerScope;
    runRef: ExactRef<"agent-run">;
    idempotencyKey: string;
  }>,
  outcome: DecodedVerify,
): Promise<PersistAgentVerificationResultV1> {
  if (outcome.kind === "pass") {
    return persistAgentVerificationV1(Object.freeze({
      store: input.store,
      owner: input.owner,
      runRef: input.runRef,
      command: Object.freeze({ kind: "mark-pass" as const }),
      facts: Object.freeze({}),
      idempotencyKey: markKey(input.idempotencyKey),
    }));
  }
  if (outcome.kind === "exhaust") {
    return persistAgentVerificationV1(Object.freeze({
      store: input.store,
      owner: input.owner,
      runRef: input.runRef,
      command: Object.freeze({ kind: "exhaust-budget" as const }),
      facts: Object.freeze({}),
      idempotencyKey: markKey(input.idempotencyKey),
    }));
  }
  return persistAgentVerificationV1(Object.freeze({
    store: input.store,
    owner: input.owner,
    runRef: input.runRef,
    command: Object.freeze({ kind: "mark-fail" as const }),
    facts: Object.freeze({ budgetReservable: outcome.budgetReservable === true }),
    idempotencyKey: markKey(input.idempotencyKey),
  }));
}

async function verifyInner(raw: unknown): Promise<VerifyAgentAtBoundaryResultV1> {
  const input = decodeInput(raw);
  const row = await loadRun(input.store, input.owner, input.runRef.id);
  if (row === null) reject("TURN_NOT_ACTIVE");
  const decoded = decodeAgentRunRecordV1(row.value.run);
  if (decoded.status !== "ok" || decoded.value.ref.id !== input.runRef.id) {
    reject("VERIFICATION_INPUT_INVALID");
  }
  const turn = activeTurn(decoded.value);
  if (turn === undefined) reject("TURN_NOT_ACTIVE");
  let verifyRaw: unknown;
  try {
    verifyRaw = await input.verifier.verify(Object.freeze({
      runRef: cloneExactRef(input.runRef),
      turnRef: Object.freeze({
        kind: "agent-turn" as const,
        id: turn.id,
        revision: turn.revision,
      }),
    }));
  } catch (error) {
    if (error instanceof DecodeFailure) throw error;
    reject("VERIFICATION_INPUT_INVALID");
  }
  const outcome = decodeVerifyResult(verifyRaw);
  if (outcome.kind === "skip") {
    return persistBegin(input, "off");
  }
  const started = await persistBegin(input, "on");
  if (started.status !== "ok") return started;
  return persistMark(input, outcome);
}

export async function verifyAgentAtBoundaryV1(
  input: unknown,
): Promise<VerifyAgentAtBoundaryResultV1> {
  try {
    return freezeDeep(await verifyInner(input));
  } catch (caught) {
    if (caught instanceof DecodeFailure) return rejected(caught.code);
    throw caught;
  }
}
