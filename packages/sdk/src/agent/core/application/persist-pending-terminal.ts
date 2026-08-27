import { requireExactRef } from "../domain/exact-ref.js";
import type { ExactRef, OwnerScope } from "../../../kernel/identity.js";
import { deriveOwnerNamespaceDigest } from "../../../kernel/identity.js";
import type { AtomicStorePort, StoredEnvelope } from "../../../kernel/store.js";
import { computeAtomicCommitFingerprint } from "../../../kernel/atomic-commit-fingerprint.js";
import {
  proposePendingTransitionV1,
  type PendingRecordV1,
} from "../domain/pending.js";
import {
  decodeOrdinaryPendingTerminalV1,
  PENDING_RECORD_KIND,
  PENDING_RECORD_STORE_CODEC,
  type OrdinaryPendingTerminalV1,
  type PendingRecordStoreEnvelopeV1,
} from "./persist-pending.js";

export type PersistOrdinaryPendingTerminalErrorCodeV1 =
  | "PENDING_INVALID"
  | "PENDING_NOT_FOUND"
  | "PENDING_NOT_OPEN"
  | "PENDING_STALE_REVISION"
  | "PENDING_REVISION_EXHAUSTED"
  | "PENDING_EFFECT_MISMATCH"
  | "IDEMPOTENCY_CONFLICT";

export type PersistOrdinaryPendingTerminalValueV1 = Readonly<{
  readonly record: PendingRecordV1;
  readonly pendingRef: ExactRef<"pending">;
  readonly storeRevision: number;
  readonly terminal: OrdinaryPendingTerminalV1;
}>;

export type PersistOrdinaryPendingTerminalResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: PersistOrdinaryPendingTerminalValueV1 }>
  | Readonly<{
      readonly status: "error";
      readonly code: PersistOrdinaryPendingTerminalErrorCodeV1;
    }>;

type OrdinaryTerminalCommandV1 =
  | Readonly<{
      readonly kind: "cancel";
      readonly pendingRef: ExactRef<"pending">;
      readonly reasonCode?: string;
    }>
  | Readonly<{
      readonly kind: "expire";
      readonly pendingRef: ExactRef<"pending">;
    }>;

const ROOT_KEYS = Object.freeze([
  "store",
  "runtimeOwner",
  "command",
  "idempotencyKey",
] as const);
const COMMAND_KEYS = Object.freeze(["kind", "pendingRef", "reasonCode"] as const);
const FORBIDDEN = Object.freeze([
  "execute",
  "path",
  "origin",
  "fetch",
  "grant",
  "fence",
  "adjust",
  "boundEffect",
  "record",
  "response",
  "approvalFacts",
] as const);
const DOMAIN_CODES = Object.freeze([
  "PENDING_INVALID",
  "PENDING_NOT_FOUND",
  "PENDING_NOT_OPEN",
  "PENDING_STALE_REVISION",
  "PENDING_REVISION_EXHAUSTED",
  "PENDING_EFFECT_MISMATCH",
] as const);
const TEXT_ENCODER = new TextEncoder();

function invalid(): PersistOrdinaryPendingTerminalResultV1 {
  return Object.freeze({ status: "error" as const, code: "PENDING_INVALID" as const });
}

function notFound(): PersistOrdinaryPendingTerminalResultV1 {
  return Object.freeze({ status: "error" as const, code: "PENDING_NOT_FOUND" as const });
}

function conflict(): PersistOrdinaryPendingTerminalResultV1 {
  return Object.freeze({ status: "error" as const, code: "IDEMPOTENCY_CONFLICT" as const });
}

function stale(): PersistOrdinaryPendingTerminalResultV1 {
  return Object.freeze({ status: "error" as const, code: "PENDING_STALE_REVISION" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function readClosed(
  input: unknown,
  allow: readonly string[],
  forbidden: readonly string[],
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allowSet = new Set<string>(allow);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allowSet.has(key) || forbidden.includes(key)) {
        return undefined;
      }
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (
        descriptor === undefined ||
        !isDataDescriptor(descriptor) ||
        descriptor.enumerable !== true
      ) {
        return undefined;
      }
      values.set(key, descriptor.value);
    }
    return values;
  } catch {
    return undefined;
  }
}

function decodeStore(value: unknown): AtomicStorePort | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  try {
    const get = Reflect.get(value, "get");
    const commit = Reflect.get(value, "commit");
    if (typeof get !== "function" || typeof commit !== "function") return undefined;
  } catch {
    return undefined;
  }
  return value as AtomicStorePort;
}

function decodeOwner(value: unknown): OwnerScope | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  try {
    const appId = Object.getOwnPropertyDescriptor(value, "appId")?.value;
    const ownerSubjectId = Object.getOwnPropertyDescriptor(value, "ownerSubjectId")?.value;
    if (typeof appId !== "string" || typeof ownerSubjectId !== "string") return undefined;
    const owner = Object.freeze({ appId, ownerSubjectId });
    deriveOwnerNamespaceDigest(owner);
    return owner;
  } catch {
    return undefined;
  }
}

function decodeOwnerPart(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  if (value.includes("\0")) return undefined;
  const bytes = TEXT_ENCODER.encode(value);
  if (bytes.byteLength < 1 || bytes.byteLength > 256) return undefined;
  return value;
}

function decodePendingRef(value: unknown): ExactRef<"pending"> | undefined {
  try {
    return requireExactRef(value, "pending");
  } catch {
    return undefined;
  }
}

function decodeCommand(value: unknown): OrdinaryTerminalCommandV1 | undefined {
  const values = readClosed(value, COMMAND_KEYS, FORBIDDEN);
  if (!values) return undefined;
  const pendingRef = decodePendingRef(values.get("pendingRef"));
  if (!pendingRef) return undefined;
  const kind = values.get("kind");
  if (kind === "expire") {
    if (values.size !== 2) return undefined;
    return Object.freeze({ kind: "expire" as const, pendingRef });
  }
  if (kind !== "cancel") return undefined;
  if (values.size === 2) return Object.freeze({ kind: "cancel" as const, pendingRef });
  if (values.size !== 3) return undefined;
  const reasonCode = values.get("reasonCode");
  if (typeof reasonCode !== "string") return undefined;
  return Object.freeze({ kind: "cancel" as const, pendingRef, reasonCode });
}

function sameOwner(left: OwnerScope, right: OwnerScope): boolean {
  return left.appId === right.appId && left.ownerSubjectId === right.ownerSubjectId;
}

function sameTerminal(left: OrdinaryPendingTerminalV1, right: OrdinaryPendingTerminalV1): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function terminalFromCommand(command: OrdinaryTerminalCommandV1): OrdinaryPendingTerminalV1 {
  if (command.kind === "expire") {
    return Object.freeze({ kind: "expire" as const });
  }
  return Object.freeze({
    kind: "cancel" as const,
    ...(command.reasonCode !== undefined ? { reasonCode: command.reasonCode } : {}),
  });
}

function isTerminalState(state: PendingRecordV1["state"]): boolean {
  return state === "cancelled" || state === "expired";
}

function okValue(
  record: PendingRecordV1,
  pendingRef: ExactRef<"pending">,
  storeRevision: number,
  terminal: OrdinaryPendingTerminalV1,
): PersistOrdinaryPendingTerminalResultV1 {
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({ record, pendingRef, storeRevision, terminal }),
  });
}

function readErrorCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const code = Object.getOwnPropertyDescriptor(error, "code")?.value;
  return typeof code === "string" ? code : undefined;
}

function domainError(code: string): PersistOrdinaryPendingTerminalResultV1 {
  if ((DOMAIN_CODES as readonly string[]).includes(code)) {
    return Object.freeze({
      status: "error" as const,
      code: code as Exclude<PersistOrdinaryPendingTerminalErrorCodeV1, "IDEMPOTENCY_CONFLICT">,
    });
  }
  return invalid();
}

export async function persistOrdinaryPendingTerminalV1(
  input: unknown,
): Promise<PersistOrdinaryPendingTerminalResultV1> {
  const root = readClosed(input, ROOT_KEYS, FORBIDDEN);
  if (!root || root.size !== ROOT_KEYS.length) return invalid();
  const store = decodeStore(root.get("store"));
  const owner = decodeOwner(root.get("runtimeOwner"));
  const command = decodeCommand(root.get("command"));
  const idempotencyKey = decodeOwnerPart(root.get("idempotencyKey"));
  if (!store || !owner || !command || !idempotencyKey) return invalid();

  let row: StoredEnvelope<PendingRecordStoreEnvelopeV1> | null;
  try {
    row = await store.get({
      owner,
      kind: PENDING_RECORD_KIND,
      id: command.pendingRef.id,
      codec: PENDING_RECORD_STORE_CODEC,
    });
  } catch {
    return invalid();
  }
  if (row === null) return notFound();
  if (!sameOwner(row.value.owner, owner) || row.value.pendingId !== command.pendingRef.id) {
    return invalid();
  }

  const expected = terminalFromCommand(command);
  if (row.value.lastCommand.idempotencyKey === idempotencyKey) {
    if (
      row.value.terminal &&
      sameTerminal(row.value.terminal, expected) &&
      isTerminalState(row.value.record.state)
    ) {
      return okValue(
        row.value.record,
        row.value.record.ref,
        row.ref.revision,
        row.value.terminal,
      );
    }
    return conflict();
  }

  const proposal = proposePendingTransitionV1(Object.freeze({
    record: row.value.record,
    command,
  }));
  if (proposal.status !== "ok") {
    return domainError(proposal.code);
  }
  if (!("proposalKind" in proposal.value)) return invalid();
  if (proposal.value.proposalKind !== "pending-transition") return invalid();
  if (proposal.value.effectMutation) return invalid();
  if (proposal.value.acceptedResponse) return invalid();
  if (!isTerminalState(proposal.value.afterPending.state)) return invalid();
  const terminal = decodeOrdinaryPendingTerminalV1(expected);
  if (!terminal) return invalid();

  const envelope: PendingRecordStoreEnvelopeV1 = Object.freeze({
    schemaVersion: 1 as const,
    owner,
    pendingId: command.pendingRef.id,
    record: proposal.value.afterPending,
    lastCommand: Object.freeze({ idempotencyKey }),
    terminal,
  });
  const commitInput = Object.freeze({
    owner,
    kind: PENDING_RECORD_KIND,
    id: command.pendingRef.id,
    expectedRevision: row.ref.revision,
    value: envelope,
    codec: PENDING_RECORD_STORE_CODEC,
  });
  try {
    const receipt = await store.commit(Object.freeze({
      ...commitInput,
      idempotencyKey,
      inputFingerprint: computeAtomicCommitFingerprint(commitInput),
    }));
    return okValue(
      proposal.value.afterPending,
      proposal.value.afterPending.ref,
      receipt.revision,
      terminal,
    );
  } catch (error) {
    const code = readErrorCode(error);
    if (code === "REVISION_CONFLICT") return stale();
    if (code === "IDEMPOTENCY_CONFLICT") return conflict();
    return invalid();
  }
}
