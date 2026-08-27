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
  decodeOrdinaryAcceptedPendingResponseV1,
  PENDING_RECORD_KIND,
  PENDING_RECORD_STORE_CODEC,
  type OrdinaryAcceptedPendingResponseV1,
  type PendingRecordStoreEnvelopeV1,
} from "./persist-pending.js";

export type PersistOrdinaryPendingRespondErrorCodeV1 =
  | "PENDING_INVALID"
  | "PENDING_NOT_FOUND"
  | "PENDING_NOT_OPEN"
  | "PENDING_KIND_MISMATCH"
  | "PENDING_RESPONSE_INVALID"
  | "PENDING_STALE_REVISION"
  | "PENDING_REVISION_EXHAUSTED"
  | "PENDING_EFFECT_MISMATCH"
  | "IDEMPOTENCY_CONFLICT";

export type PersistOrdinaryPendingRespondValueV1 = Readonly<{
  readonly record: PendingRecordV1;
  readonly pendingRef: ExactRef<"pending">;
  readonly storeRevision: number;
  readonly acceptedResponse: OrdinaryAcceptedPendingResponseV1;
}>;

export type PersistOrdinaryPendingRespondResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: PersistOrdinaryPendingRespondValueV1 }>
  | Readonly<{
      readonly status: "error";
      readonly code: PersistOrdinaryPendingRespondErrorCodeV1;
    }>;

type OrdinaryRespondCommandV1 = Readonly<{
  readonly kind: "respond";
  readonly pendingRef: ExactRef<"pending">;
  readonly response:
    | Readonly<{ readonly kind: "text"; readonly text: string }>
    | Readonly<{ readonly kind: "single_choice"; readonly optionId: string }>
    | Readonly<{ readonly kind: "confirmation"; readonly confirmed: boolean }>;
}>;

const ROOT_KEYS = Object.freeze([
  "store",
  "runtimeOwner",
  "command",
  "idempotencyKey",
] as const);
const COMMAND_KEYS = Object.freeze(["kind", "pendingRef", "response"] as const);
const RESPONSE_KEYS = Object.freeze(["kind", "text", "optionId", "confirmed"] as const);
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
  "approvalFacts",
] as const);
const DOMAIN_CODES = Object.freeze([
  "PENDING_INVALID",
  "PENDING_NOT_FOUND",
  "PENDING_NOT_OPEN",
  "PENDING_KIND_MISMATCH",
  "PENDING_RESPONSE_INVALID",
  "PENDING_STALE_REVISION",
  "PENDING_REVISION_EXHAUSTED",
  "PENDING_EFFECT_MISMATCH",
] as const);
const TEXT_ENCODER = new TextEncoder();

function invalid(): PersistOrdinaryPendingRespondResultV1 {
  return Object.freeze({ status: "error" as const, code: "PENDING_INVALID" as const });
}

function notFound(): PersistOrdinaryPendingRespondResultV1 {
  return Object.freeze({ status: "error" as const, code: "PENDING_NOT_FOUND" as const });
}

function conflict(): PersistOrdinaryPendingRespondResultV1 {
  return Object.freeze({ status: "error" as const, code: "IDEMPOTENCY_CONFLICT" as const });
}

function stale(): PersistOrdinaryPendingRespondResultV1 {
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

function decodeResponse(
  value: unknown,
): OrdinaryRespondCommandV1["response"] | undefined {
  const values = readClosed(value, RESPONSE_KEYS, FORBIDDEN);
  if (!values) return undefined;
  const kind = values.get("kind");
  if (kind === "text") {
    if (values.size !== 2) return undefined;
    const text = values.get("text");
    if (typeof text !== "string") return undefined;
    return Object.freeze({ kind: "text" as const, text });
  }
  if (kind === "single_choice") {
    if (values.size !== 2) return undefined;
    const optionId = values.get("optionId");
    if (typeof optionId !== "string") return undefined;
    return Object.freeze({ kind: "single_choice" as const, optionId });
  }
  if (kind === "confirmation") {
    if (values.size !== 2) return undefined;
    const confirmed = values.get("confirmed");
    if (typeof confirmed !== "boolean") return undefined;
    return Object.freeze({ kind: "confirmation" as const, confirmed });
  }
  return undefined;
}

function decodeCommand(value: unknown): OrdinaryRespondCommandV1 | undefined {
  const values = readClosed(value, COMMAND_KEYS, FORBIDDEN);
  if (!values || values.size !== COMMAND_KEYS.length) return undefined;
  if (values.get("kind") !== "respond") return undefined;
  const pendingRef = decodePendingRef(values.get("pendingRef"));
  const response = decodeResponse(values.get("response"));
  if (!pendingRef || !response) return undefined;
  return Object.freeze({
    kind: "respond" as const,
    pendingRef,
    response,
  });
}

function sameOwner(left: OwnerScope, right: OwnerScope): boolean {
  return left.appId === right.appId && left.ownerSubjectId === right.ownerSubjectId;
}

function sameAccepted(
  left: OrdinaryAcceptedPendingResponseV1,
  right: OrdinaryAcceptedPendingResponseV1,
): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function acceptedFromCommand(
  command: OrdinaryRespondCommandV1,
  record: PendingRecordV1,
): OrdinaryAcceptedPendingResponseV1 | undefined {
  const response = command.response;
  if (response.kind === "text") {
    return Object.freeze({ kind: "text" as const, text: response.text });
  }
  if (response.kind === "single_choice") {
    const option = record.options?.find((candidate) => candidate.id === response.optionId);
    if (!option) return undefined;
    return Object.freeze({
      kind: "single_choice" as const,
      optionId: option.id,
      selectedValue: option.value,
    });
  }
  return Object.freeze({
    kind: "confirmation" as const,
    confirmed: response.confirmed,
  });
}

function okValue(
  record: PendingRecordV1,
  pendingRef: ExactRef<"pending">,
  storeRevision: number,
  acceptedResponse: OrdinaryAcceptedPendingResponseV1,
): PersistOrdinaryPendingRespondResultV1 {
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({ record, pendingRef, storeRevision, acceptedResponse }),
  });
}

function readErrorCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const code = Object.getOwnPropertyDescriptor(error, "code")?.value;
  return typeof code === "string" ? code : undefined;
}

function domainError(code: string): PersistOrdinaryPendingRespondResultV1 {
  if ((DOMAIN_CODES as readonly string[]).includes(code)) {
    return Object.freeze({
      status: "error" as const,
      code: code as Exclude<PersistOrdinaryPendingRespondErrorCodeV1, "IDEMPOTENCY_CONFLICT">,
    });
  }
  return invalid();
}

export async function persistOrdinaryPendingRespondV1(
  input: unknown,
): Promise<PersistOrdinaryPendingRespondResultV1> {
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

  if (row.value.lastCommand.idempotencyKey === idempotencyKey) {
    const expected = acceptedFromCommand(command, row.value.record);
    if (
      expected &&
      row.value.acceptedResponse &&
      sameAccepted(row.value.acceptedResponse, expected) &&
      row.value.record.state === "resolved"
    ) {
      return okValue(
        row.value.record,
        row.value.record.ref,
        row.ref.revision,
        row.value.acceptedResponse,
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
  if (proposal.value.afterPending.state !== "resolved") return invalid();
  const acceptedResponse = decodeOrdinaryAcceptedPendingResponseV1(proposal.value.acceptedResponse);
  if (!acceptedResponse) return invalid();

  const envelope: PendingRecordStoreEnvelopeV1 = Object.freeze({
    schemaVersion: 1 as const,
    owner,
    pendingId: command.pendingRef.id,
    record: proposal.value.afterPending,
    lastCommand: Object.freeze({ idempotencyKey }),
    acceptedResponse,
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
      acceptedResponse,
    );
  } catch (error) {
    const code = readErrorCode(error);
    if (code === "REVISION_CONFLICT") return stale();
    if (code === "IDEMPOTENCY_CONFLICT") return conflict();
    return invalid();
  }
}
