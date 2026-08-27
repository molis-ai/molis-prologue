import { requireExactRef } from "../domain/exact-ref.js";
import type { ExactRef, OwnerScope } from "../../../kernel/identity.js";
import { deriveOwnerNamespaceDigest } from "../../../kernel/identity.js";
import type { AtomicStorePort, StoredEnvelope } from "../../../kernel/store.js";
import { computeAtomicCommitFingerprint } from "../../../kernel/atomic-commit-fingerprint.js";
import {
  proposeEffectTransitionV1,
  type EffectRecordV1,
} from "../domain/effect.js";
import {
  EFFECT_RECORD_KIND,
  EFFECT_RECORD_STORE_CODEC,
  type EffectRecordStoreEnvelopeV1,
} from "./persist-effect.js";

export type PersistEffectBeginDispatchErrorCodeV1 =
  | "EFFECT_INVALID"
  | "EFFECT_NOT_FOUND"
  | "EFFECT_INVALID_TRANSITION"
  | "EFFECT_STALE_REVISION"
  | "EFFECT_REVISION_EXHAUSTED"
  | "IDEMPOTENCY_CONFLICT";

export type PersistEffectBeginDispatchValueV1 = Readonly<{
  readonly record: EffectRecordV1;
  readonly effectRef: ExactRef<"effect">;
  readonly storeRevision: number;
}>;

export type PersistEffectBeginDispatchResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: PersistEffectBeginDispatchValueV1 }>
  | Readonly<{
      readonly status: "error";
      readonly code: PersistEffectBeginDispatchErrorCodeV1;
    }>;

type BeginDispatchCommandV1 = Readonly<{
  readonly kind: "begin-dispatch";
  readonly effectRef: ExactRef<"effect">;
  readonly fenceRef: ExactRef<"dispatch-fence">;
}>;

const ROOT_KEYS = Object.freeze([
  "store",
  "runtimeOwner",
  "command",
  "idempotencyKey",
] as const);
const COMMAND_KEYS = Object.freeze(["kind", "effectRef", "fenceRef"] as const);
const FORBIDDEN = Object.freeze([
  "execute",
  "path",
  "origin",
  "fetch",
  "grant",
  "adjust",
  "record",
  "inspect",
  "liveAuthority",
  "settle",
  "policyReceiptRef",
] as const);
const DOMAIN_CODES = Object.freeze([
  "EFFECT_INVALID",
  "EFFECT_NOT_FOUND",
  "EFFECT_INVALID_TRANSITION",
  "EFFECT_STALE_REVISION",
  "EFFECT_REVISION_EXHAUSTED",
] as const);
const TEXT_ENCODER = new TextEncoder();

function invalid(): PersistEffectBeginDispatchResultV1 {
  return Object.freeze({ status: "error" as const, code: "EFFECT_INVALID" as const });
}

function notFound(): PersistEffectBeginDispatchResultV1 {
  return Object.freeze({ status: "error" as const, code: "EFFECT_NOT_FOUND" as const });
}

function conflict(): PersistEffectBeginDispatchResultV1 {
  return Object.freeze({ status: "error" as const, code: "IDEMPOTENCY_CONFLICT" as const });
}

function stale(): PersistEffectBeginDispatchResultV1 {
  return Object.freeze({ status: "error" as const, code: "EFFECT_STALE_REVISION" as const });
}

function invalidTransition(): PersistEffectBeginDispatchResultV1 {
  return Object.freeze({ status: "error" as const, code: "EFFECT_INVALID_TRANSITION" as const });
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

function decodeEffectRef(value: unknown): ExactRef<"effect"> | undefined {
  try {
    return requireExactRef(value, "effect");
  } catch {
    return undefined;
  }
}

function decodeFenceRef(value: unknown): ExactRef<"dispatch-fence"> | undefined {
  try {
    return requireExactRef(value, "dispatch-fence");
  } catch {
    return undefined;
  }
}

function decodeCommand(value: unknown): BeginDispatchCommandV1 | undefined {
  const values = readClosed(value, COMMAND_KEYS, FORBIDDEN);
  if (!values || values.size !== 3) return undefined;
  if (values.get("kind") !== "begin-dispatch") return undefined;
  const effectRef = decodeEffectRef(values.get("effectRef"));
  const fenceRef = decodeFenceRef(values.get("fenceRef"));
  if (!effectRef || !fenceRef) return undefined;
  return Object.freeze({ kind: "begin-dispatch" as const, effectRef, fenceRef });
}

function sameOwner(left: OwnerScope, right: OwnerScope): boolean {
  return left.appId === right.appId && left.ownerSubjectId === right.ownerSubjectId;
}

function sameFence(
  left: ExactRef<"dispatch-fence"> | undefined,
  right: ExactRef<"dispatch-fence">,
): boolean {
  return left !== undefined && left.id === right.id && left.revision === right.revision;
}

function okValue(
  record: EffectRecordV1,
  effectRef: ExactRef<"effect">,
  storeRevision: number,
): PersistEffectBeginDispatchResultV1 {
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({ record, effectRef, storeRevision }),
  });
}

function readErrorCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const code = Object.getOwnPropertyDescriptor(error, "code")?.value;
  return typeof code === "string" ? code : undefined;
}

function domainError(code: string): PersistEffectBeginDispatchResultV1 {
  if ((DOMAIN_CODES as readonly string[]).includes(code)) {
    return Object.freeze({
      status: "error" as const,
      code: code as Exclude<PersistEffectBeginDispatchErrorCodeV1, "IDEMPOTENCY_CONFLICT">,
    });
  }
  return invalid();
}

export async function persistEffectBeginDispatchV1(
  input: unknown,
): Promise<PersistEffectBeginDispatchResultV1> {
  const root = readClosed(input, ROOT_KEYS, FORBIDDEN);
  if (!root || root.size !== ROOT_KEYS.length) return invalid();
  const store = decodeStore(root.get("store"));
  const owner = decodeOwner(root.get("runtimeOwner"));
  const command = decodeCommand(root.get("command"));
  const idempotencyKey = decodeOwnerPart(root.get("idempotencyKey"));
  if (!store || !owner || !command || !idempotencyKey) return invalid();

  let row: StoredEnvelope<EffectRecordStoreEnvelopeV1> | null;
  try {
    row = await store.get({
      owner,
      kind: EFFECT_RECORD_KIND,
      id: command.effectRef.id,
      codec: EFFECT_RECORD_STORE_CODEC,
    });
  } catch {
    return invalid();
  }
  if (row === null) return notFound();
  if (!sameOwner(row.value.owner, owner) || row.value.effectId !== command.effectRef.id) {
    return invalid();
  }

  if (row.value.lastCommand.idempotencyKey === idempotencyKey) {
    if (
      row.value.record.state === "dispatching" &&
      sameFence(row.value.record.fenceRef, command.fenceRef)
    ) {
      return okValue(row.value.record, row.value.record.ref, row.ref.revision);
    }
    return conflict();
  }

  if (row.value.record.state !== "authorized") return invalidTransition();

  const proposal = proposeEffectTransitionV1(Object.freeze({
    record: row.value.record,
    command,
  }));
  if (proposal.status !== "ok") {
    return domainError(proposal.code);
  }
  if (proposal.value.afterEffect.state !== "dispatching") return invalid();

  const envelope: EffectRecordStoreEnvelopeV1 = Object.freeze({
    schemaVersion: 1 as const,
    owner,
    effectId: command.effectRef.id,
    record: proposal.value.afterEffect,
    lastCommand: Object.freeze({ idempotencyKey }),
  });
  const commitInput = Object.freeze({
    owner,
    kind: EFFECT_RECORD_KIND,
    id: command.effectRef.id,
    expectedRevision: row.ref.revision,
    value: envelope,
    codec: EFFECT_RECORD_STORE_CODEC,
  });
  try {
    const receipt = await store.commit(Object.freeze({
      ...commitInput,
      idempotencyKey,
      inputFingerprint: computeAtomicCommitFingerprint(commitInput),
    }));
    return okValue(
      proposal.value.afterEffect,
      proposal.value.afterEffect.ref,
      receipt.revision,
    );
  } catch (error) {
    const code = readErrorCode(error);
    if (code === "REVISION_CONFLICT") return stale();
    if (code === "IDEMPOTENCY_CONFLICT") return conflict();
    return invalid();
  }
}
