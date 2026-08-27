import type {
  AtomicStorePort,
  CanonicalStoreCodec,
  StoredEnvelope,
} from "../../../kernel/store.js";
import { deriveOwnerNamespaceDigest, type ExactRef, type OwnerScope } from "../../../kernel/identity.js";
import { computeAtomicCommitFingerprint } from "../../../kernel/atomic-commit-fingerprint.js";
import { AGENT_RUN_STORE_CODEC } from "./start-agent.js";
import {
  transitionAgentBudgetV1,
  type AgentBudgetAccountingV1,
  type AgentBudgetLedgerV1,
} from "../domain/budget-accounting.js";
import {
  cloneExactRef,
  copyExactRefForAgent,
  freezeDeep,
  isDomainId,
  readClosedDataObject,
  snapshotHas,
  snapshotValue,
} from "../domain/run.js";

export type PersistAgentBudgetErrorCodeV1 =
  | "BUDGET_INVALID"
  | "BUDGET_EXHAUSTED"
  | "IDEMPOTENCY_CONFLICT"
  | "RUN_REVISION_CONFLICT";

export type PersistAgentBudgetValueV1 = Readonly<{
  readonly ledger: AgentBudgetLedgerV1;
  readonly accounting: AgentBudgetAccountingV1;
  readonly runRef: ExactRef<"agent-run">;
  readonly storeRevision: number;
}>;

export type PersistAgentBudgetResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: PersistAgentBudgetValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: PersistAgentBudgetErrorCodeV1 }>;

export type AgentBudgetPersistCommandV1 =
  | Readonly<{
    readonly kind: "reserve";
    readonly reservationId: string;
    readonly sliceKind: "model-turn" | "tool-call";
    readonly slice: unknown;
  }>
  | Readonly<{
    readonly kind: "commit" | "release";
    readonly reservationId: string;
  }>;

export type AgentBudgetStoreEnvelopeV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly runRef: ExactRef<"agent-run">;
  readonly ledger: AgentBudgetLedgerV1;
  readonly lastCommand: Readonly<{
    readonly idempotencyKey: string;
    readonly command: AgentBudgetPersistCommandV1;
    readonly accounting: AgentBudgetAccountingV1;
  }>;
}>;

const UTF8 = new TextEncoder();
const UTF8_DECODER = new TextDecoder("utf-8", { fatal: true });
const RUN_KIND = "agent-run";
const BUDGET_KIND = "agent-budget";
const INPUT_REQUIRED = Object.freeze([
  "store",
  "owner",
  "runRef",
  "command",
  "facts",
  "idempotencyKey",
] as const);
const INPUT_OPTIONAL = Object.freeze(["initialLedger"] as const);
const OWNER_REQUIRED = Object.freeze(["appId", "ownerSubjectId"] as const);
const STORE_ENVELOPE_REQUIRED = Object.freeze([
  "schemaVersion",
  "runRef",
  "ledger",
  "lastCommand",
] as const);
const LAST_COMMAND_REQUIRED = Object.freeze(["idempotencyKey", "command", "accounting"] as const);
const LEDGER_REQUIRED = Object.freeze([
  "schemaVersion",
  "ceiling",
  "remaining",
  "openReservations",
] as const);
const RESERVE_REQUIRED = Object.freeze(["kind", "reservationId", "sliceKind", "slice"] as const);
const ID_COMMAND_REQUIRED = Object.freeze(["kind", "reservationId"] as const);

type DecodedInput = Readonly<{
  store: AtomicStorePort;
  owner: OwnerScope;
  runRef: ExactRef<"agent-run">;
  command: unknown;
  facts: unknown;
  idempotencyKey: string;
  initialLedger?: unknown;
}>;

class DecodeFailure {
  readonly code: PersistAgentBudgetErrorCodeV1;
  constructor(code: PersistAgentBudgetErrorCodeV1) {
    this.code = code;
  }
}

function rejected(code: PersistAgentBudgetErrorCodeV1): PersistAgentBudgetResultV1 {
  return Object.freeze({ status: "error" as const, code });
}

function reject(code: PersistAgentBudgetErrorCodeV1): never {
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

function isSliceKind(value: unknown): value is "model-turn" | "tool-call" {
  return value === "model-turn" || value === "tool-call";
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

function copyCommand(input: unknown): AgentBudgetPersistCommandV1 | undefined {
  const reserve = readClosedDataObject(input, RESERVE_REQUIRED);
  if (reserve && snapshotValue(reserve, "kind") === "reserve") {
    const reservationId = snapshotValue(reserve, "reservationId");
    const sliceKind = snapshotValue(reserve, "sliceKind");
    if (!isDomainId(reservationId) || !isSliceKind(sliceKind)) return undefined;
    return freezeDeep({
      kind: "reserve" as const,
      reservationId,
      sliceKind,
      slice: snapshotValue(reserve, "slice"),
    });
  }
  const idCommand = readClosedDataObject(input, ID_COMMAND_REQUIRED);
  if (!idCommand) return undefined;
  const kind = snapshotValue(idCommand, "kind");
  const reservationId = snapshotValue(idCommand, "reservationId");
  if ((kind !== "commit" && kind !== "release") || !isDomainId(reservationId)) return undefined;
  return freezeDeep({ kind, reservationId });
}

function copyLedger(input: unknown): AgentBudgetLedgerV1 | undefined {
  const snapshot = readClosedDataObject(input, LEDGER_REQUIRED);
  if (!snapshot || snapshotValue(snapshot, "schemaVersion") !== 1) return undefined;
  return freezeDeep({
    schemaVersion: 1 as const,
    ceiling: snapshotValue(snapshot, "ceiling"),
    remaining: snapshotValue(snapshot, "remaining"),
    openReservations: snapshotValue(snapshot, "openReservations"),
  }) as AgentBudgetLedgerV1;
}

function isAccounting(value: unknown): value is AgentBudgetAccountingV1 {
  return value === "settled" || value === "estimated" || value === "uncertain";
}

function copyLastCommand(
  input: unknown,
): AgentBudgetStoreEnvelopeV1["lastCommand"] | undefined {
  const snapshot = readClosedDataObject(input, LAST_COMMAND_REQUIRED);
  if (!snapshot) return undefined;
  const idempotencyKey = snapshotValue(snapshot, "idempotencyKey");
  const command = copyCommand(snapshotValue(snapshot, "command"));
  const accounting = snapshotValue(snapshot, "accounting");
  if (!isDomainId(idempotencyKey) || !command || !isAccounting(accounting)) return undefined;
  return freezeDeep({ idempotencyKey, command, accounting });
}

function readStoreEnvelope(value: unknown): AgentBudgetStoreEnvelopeV1 | undefined {
  const snapshot = readClosedDataObject(value, STORE_ENVELOPE_REQUIRED);
  if (!snapshot || snapshotValue(snapshot, "schemaVersion") !== 1) return undefined;
  const runRef = copyExactRefForAgent(snapshotValue(snapshot, "runRef"), "agent-run");
  const ledger = copyLedger(snapshotValue(snapshot, "ledger"));
  const lastCommand = copyLastCommand(snapshotValue(snapshot, "lastCommand"));
  if (!runRef || !ledger || !lastCommand) return undefined;
  return freezeDeep({
    schemaVersion: 1 as const,
    runRef,
    ledger,
    lastCommand,
  });
}

export const AGENT_BUDGET_STORE_CODEC: CanonicalStoreCodec<AgentBudgetStoreEnvelopeV1> = Object.freeze({
  codecId: "agent-budget-v1",
  codecVersion: 1,
  encode(value: Readonly<AgentBudgetStoreEnvelopeV1>): Uint8Array {
    const envelope = readStoreEnvelope(value);
    if (!envelope) reject("BUDGET_INVALID");
    return UTF8.encode(JSON.stringify(envelope));
  },
  decode(bytes: Uint8Array): Readonly<AgentBudgetStoreEnvelopeV1> {
    let parsed: unknown;
    try {
      parsed = JSON.parse(UTF8_DECODER.decode(bytes));
    } catch {
      reject("BUDGET_INVALID");
    }
    const envelope = readStoreEnvelope(parsed);
    if (!envelope) reject("BUDGET_INVALID");
    return envelope;
  },
});

function decodeOwner(value: unknown): OwnerScope {
  const snapshot = readClosedDataObject(value, OWNER_REQUIRED);
  if (!snapshot) reject("BUDGET_INVALID");
  const appId = snapshotValue(snapshot, "appId");
  const ownerSubjectId = snapshotValue(snapshot, "ownerSubjectId");
  if (typeof appId !== "string" || typeof ownerSubjectId !== "string") reject("BUDGET_INVALID");
  const owner = Object.freeze({ appId, ownerSubjectId });
  try {
    deriveOwnerNamespaceDigest(owner);
  } catch {
    reject("BUDGET_INVALID");
  }
  return owner;
}

function decodeStore(value: unknown): AtomicStorePort {
  if (typeof value !== "object" || value === null) reject("BUDGET_INVALID");
  try {
    const get = Reflect.get(value, "get");
    const commit = Reflect.get(value, "commit");
    if (typeof get !== "function" || typeof commit !== "function") reject("BUDGET_INVALID");
  } catch (error) {
    if (error instanceof DecodeFailure) throw error;
    reject("BUDGET_INVALID");
  }
  return value as AtomicStorePort;
}

function decodeInput(value: unknown): DecodedInput {
  const snapshot = readClosedDataObject(value, INPUT_REQUIRED, INPUT_OPTIONAL);
  if (!snapshot) reject("BUDGET_INVALID");
  const idempotencyKey = snapshotValue(snapshot, "idempotencyKey");
  const runRef = copyExactRefForAgent(snapshotValue(snapshot, "runRef"), "agent-run");
  if (!isDomainId(idempotencyKey) || !runRef) reject("BUDGET_INVALID");
  const decoded: {
    store: AtomicStorePort;
    owner: OwnerScope;
    runRef: ExactRef<"agent-run">;
    command: unknown;
    facts: unknown;
    idempotencyKey: string;
    initialLedger?: unknown;
  } = {
    store: decodeStore(snapshotValue(snapshot, "store")),
    owner: decodeOwner(snapshotValue(snapshot, "owner")),
    runRef,
    command: snapshotValue(snapshot, "command"),
    facts: snapshotValue(snapshot, "facts"),
    idempotencyKey,
  };
  if (snapshotHas(snapshot, "initialLedger")) {
    decoded.initialLedger = snapshotValue(snapshot, "initialLedger");
  }
  return Object.freeze(decoded);
}

function isEmptyOpenLedger(input: unknown): boolean {
  const snapshot = readClosedDataObject(input, LEDGER_REQUIRED);
  if (!snapshot) return false;
  const open = snapshotValue(snapshot, "openReservations");
  return Array.isArray(open) && Object.getPrototypeOf(open) === Array.prototype && open.length === 0;
}

function isReplay(
  lastCommand: AgentBudgetStoreEnvelopeV1["lastCommand"],
  key: string,
  command: unknown,
): boolean {
  if (lastCommand.idempotencyKey !== key) return false;
  const copied = copyCommand(command);
  if (!copied) return false;
  return jsonDataEqual(lastCommand.command, copied);
}

function okValue(
  ledger: AgentBudgetLedgerV1,
  accounting: AgentBudgetAccountingV1,
  runRef: ExactRef<"agent-run">,
  storeRevision: number,
): PersistAgentBudgetResultV1 {
  return freezeDeep({
    status: "ok" as const,
    value: {
      ledger,
      accounting,
      runRef: cloneExactRef(runRef),
      storeRevision,
    },
  });
}

function replayValue(row: StoredEnvelope<AgentBudgetStoreEnvelopeV1>): PersistAgentBudgetResultV1 {
  return okValue(
    row.value.ledger,
    row.value.lastCommand.accounting,
    row.value.runRef,
    row.ref.revision,
  );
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

async function loadBudget(
  store: AtomicStorePort,
  owner: OwnerScope,
  runId: string,
): Promise<StoredEnvelope<AgentBudgetStoreEnvelopeV1> | null> {
  try {
    return await store.get({
      owner,
      kind: BUDGET_KIND,
      id: runId,
      codec: AGENT_BUDGET_STORE_CODEC,
    });
  } catch (error) {
    if (error instanceof DecodeFailure) throw error;
    reject("BUDGET_INVALID");
  }
}

async function commitBudget(input: Readonly<{
  store: AtomicStorePort;
  owner: OwnerScope;
  runRef: ExactRef<"agent-run">;
  expectedRevision: number;
  ledger: AgentBudgetLedgerV1;
  accounting: AgentBudgetAccountingV1;
  idempotencyKey: string;
  command: AgentBudgetPersistCommandV1;
}>): Promise<PersistAgentBudgetResultV1> {
  const value = freezeDeep({
    schemaVersion: 1 as const,
    runRef: cloneExactRef(input.runRef),
    ledger: input.ledger,
    lastCommand: {
      idempotencyKey: input.idempotencyKey,
      command: input.command,
      accounting: input.accounting,
    },
  });
  const commitInput = Object.freeze({
    owner: input.owner,
    kind: BUDGET_KIND,
    id: input.runRef.id,
    expectedRevision: input.expectedRevision,
    value,
    codec: AGENT_BUDGET_STORE_CODEC,
  });
  try {
    const receipt = await input.store.commit(Object.freeze({
      ...commitInput,
      idempotencyKey: input.idempotencyKey,
      inputFingerprint: computeAtomicCommitFingerprint(commitInput),
    }));
    return okValue(input.ledger, input.accounting, input.runRef, receipt.revision);
  } catch (error) {
    if (error instanceof DecodeFailure) throw error;
    const code = readErrorCode(error);
    if (code === "REVISION_CONFLICT") {
      const winner = await loadBudget(input.store, input.owner, input.runRef.id);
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
  ledger: unknown,
  command: unknown,
  facts: unknown,
): Readonly<{ ledger: AgentBudgetLedgerV1; accounting: AgentBudgetAccountingV1; command: AgentBudgetPersistCommandV1 }> {
  const transitioned = transitionAgentBudgetV1(Object.freeze({
    ledger,
    command,
    facts,
  }));
  if (transitioned.status !== "ok") reject(transitioned.code);
  const copied = copyCommand(command);
  if (!copied) reject("BUDGET_INVALID");
  return Object.freeze({
    ledger: transitioned.value.ledger,
    accounting: transitioned.value.accounting,
    command: copied,
  });
}

async function persistInner(raw: unknown): Promise<PersistAgentBudgetResultV1> {
  const input = decodeInput(raw);
  const runRow = await loadRun(input.store, input.owner, input.runRef.id);
  if (runRow === null) reject("BUDGET_INVALID");
  const budgetRow = await loadBudget(input.store, input.owner, input.runRef.id);
  if (budgetRow === null) {
    if (input.initialLedger === undefined || !isEmptyOpenLedger(input.initialLedger)) {
      reject("BUDGET_INVALID");
    }
    const applied = applyTransition(input.initialLedger, input.command, input.facts);
    return commitBudget({
      store: input.store,
      owner: input.owner,
      runRef: input.runRef,
      expectedRevision: 0,
      ledger: applied.ledger,
      accounting: applied.accounting,
      idempotencyKey: input.idempotencyKey,
      command: applied.command,
    });
  }
  if (input.initialLedger !== undefined) reject("BUDGET_INVALID");
  if (budgetRow.value.lastCommand.idempotencyKey === input.idempotencyKey) {
    if (isReplay(budgetRow.value.lastCommand, input.idempotencyKey, input.command)) {
      return replayValue(budgetRow);
    }
    reject("IDEMPOTENCY_CONFLICT");
  }
  const applied = applyTransition(budgetRow.value.ledger, input.command, input.facts);
  return commitBudget({
    store: input.store,
    owner: input.owner,
    runRef: input.runRef,
    expectedRevision: budgetRow.ref.revision,
    ledger: applied.ledger,
    accounting: applied.accounting,
    idempotencyKey: input.idempotencyKey,
    command: applied.command,
  });
}

export async function persistAgentBudgetV1(input: unknown): Promise<PersistAgentBudgetResultV1> {
  try {
    return await persistInner(input);
  } catch (caught) {
    if (caught instanceof DecodeFailure) return rejected(caught.code);
    throw caught;
  }
}
