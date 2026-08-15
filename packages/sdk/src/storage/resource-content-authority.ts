import {
  deriveOwnerNamespaceDigest,
  type ExactRef,
  type OwnerScope,
} from "../kernel/identity.js";
import { sha256Digest } from "../kernel/sha256.js";

export type Sha256Hex = `sha256:${string}`;

export type ResourceContentAuthorityErrorCode =
  | "RUNTIME_OPTIONS_INVALID"
  | "IDEMPOTENCY_CONFLICT"
  | "RESOURCE_NOT_FOUND"
  | "PURGE_UNCERTAIN"
  | "STORAGE_UNAVAILABLE"
  | "RECONCILIATION_REQUIRED";

export type ResourceContentAuthorityError = Readonly<{
  name: "ResourceContentAuthorityError";
  message: ResourceContentAuthorityErrorCode;
  code: ResourceContentAuthorityErrorCode;
  retryable: false;
  recovery: "none";
  safeContext: Readonly<{ resourceRef?: ExactRef<"result-resource">; stageId?: string }>;
}>;

export type ResourceContentAuthorityResult<T> =
  | (T & { readonly status: "ok" })
  | { readonly status: "error"; readonly error: ResourceContentAuthorityError };

export type DestroyedPublished = Readonly<{
  kind: "destroyed";
  ref: ExactRef<"result-resource">;
  manifestDigest: Sha256Hex;
  purgeGuardDigest: Sha256Hex;
  keyDestroyed: true;
  destructionReceiptDigest: Sha256Hex;
  cleanup: "pending" | "complete";
}>;

export type DestroyedOrphan = Readonly<{
  kind: "destroyed";
  stageId: string;
  purgeGuardDigest: Sha256Hex;
  keyDestroyed: true;
  destructionReceiptDigest: Sha256Hex;
  cleanup: "pending" | "complete";
}>;

export interface ResourceContentAuthorityPort {
  putContentAuthority(input: unknown): Promise<ResourceContentAuthorityResult<{ revision: 1 }>>;
  destroyContentAuthority(input: unknown): Promise<ResourceContentAuthorityResult<DestroyedPublished>>;
  inspectContentDestruction(input: unknown): Promise<ResourceContentAuthorityResult<
    | { kind: "active" }
    | { kind: "unknown" }
    | DestroyedPublished
  >>;
  putOrphanAuthority(input: unknown): Promise<ResourceContentAuthorityResult<{ revision: 1 }>>;
  destroyOrphanAuthority(input: unknown): Promise<ResourceContentAuthorityResult<DestroyedOrphan>>;
  inspectOrphanDestruction(input: unknown): Promise<ResourceContentAuthorityResult<
    | { kind: "active" }
    | { kind: "unknown" }
    | DestroyedOrphan
  >>;
  cleanupCiphertext(input: unknown): Promise<ResourceContentAuthorityResult<{
    cleanup: "pending" | "complete";
    cleanupReceiptDigest: Sha256Hex;
  }>>;
}

export interface ResourceContentMemoryAuthority extends ResourceContentAuthorityPort {
  readonly securityEvidence: "none";
  injectInconsistentAuthority(input: unknown): void;
}

const DIGEST = /^sha256:[a-f0-9]{64}$/;
const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const PUT_KEYS = Object.freeze(["ref", "manifestDigest", "idempotencyKey", "inputFingerprint"]);
const DESTROY_KEYS = Object.freeze([
  "ref",
  "manifestDigest",
  "purgeGuardDigest",
  "commandFingerprint",
  "idempotencyKey",
]);
const INSPECT_KEYS = Object.freeze([
  "ref",
  "manifestDigest",
  "purgeGuardDigest",
  "commandFingerprint",
]);
const PUT_ORPHAN_KEYS = Object.freeze([
  "stageId",
  "authorityDigest",
  "idempotencyKey",
  "inputFingerprint",
]);
const DESTROY_ORPHAN_KEYS = Object.freeze([
  "stageId",
  "authorityDigest",
  "purgeGuardDigest",
  "commandFingerprint",
]);
const INSPECT_ORPHAN_KEYS = Object.freeze([
  "stageId",
  "authorityDigest",
  "purgeGuardDigest",
  "commandFingerprint",
]);
const CLEANUP_KEYS = Object.freeze([
  "target",
  "purgeGuardDigest",
  "destructionReceiptDigest",
  "commandFingerprint",
]);
const TARGET_PUBLISHED_KEYS = Object.freeze(["kind", "ref"]);
const TARGET_ORPHAN_KEYS = Object.freeze(["kind", "stageId"]);
const INJECT_KEYS = Object.freeze(["kind", "ref", "defect"]);
const UTF8 = new TextEncoder();

type ClosedObject = Readonly<{ keys: readonly string[]; values: ReadonlyMap<string, unknown> }>;

class AuthorityFailure extends Error {
  readonly error: ResourceContentAuthorityError;
  constructor(error: ResourceContentAuthorityError) {
    super(error.code);
    this.name = "ResourceContentAuthorityError";
    this.error = error;
  }
}

interface PublishedRow {
  ref: ExactRef<"result-resource">;
  manifestDigest: Sha256Hex;
  state: "active" | "destroyed";
  keyPresent: boolean;
  destructionReceiptDigest: Sha256Hex | null;
  cleanup: "pending" | "complete" | null;
  idempotencyKey: string;
  inputFingerprint: Sha256Hex;
  purgeGuardDigest: Sha256Hex | null;
}

interface OrphanRow {
  stageId: string;
  authorityDigest: Sha256Hex;
  state: "active" | "destroyed";
  keyPresent: boolean;
  destructionReceiptDigest: Sha256Hex | null;
  cleanup: "pending" | "complete" | null;
  lastCommandFingerprint: Sha256Hex | null;
  putIdempotencyKey: string | null;
  putInputFingerprint: Sha256Hex | null;
  purgeGuardDigest: Sha256Hex | null;
}

interface MemoryState {
  published: Map<string, PublishedRow>;
  orphan: Map<string, OrphanRow>;
}

type SafeExtra =
  | { resourceRef: ExactRef<"result-resource"> }
  | { stageId: string };

function fail(code: ResourceContentAuthorityErrorCode, extra?: SafeExtra): never {
  throw new AuthorityFailure(
    Object.freeze({
      name: "ResourceContentAuthorityError",
      message: code,
      code,
      retryable: false,
      recovery: "none",
      safeContext: Object.freeze(extra ?? {}),
    }),
  );
}

function readClosedObject(value: unknown): ClosedObject | undefined {
  if (value === null || typeof value !== "object") return undefined;
  const keys: string[] = [];
  const values = new Map<string, unknown>();
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== "string") return undefined;
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !("value" in descriptor) || descriptor.get || descriptor.set) {
      return undefined;
    }
    keys.push(key);
    values.set(key, descriptor.value);
  }
  return { keys, values };
}

function requireObject(value: unknown): ClosedObject {
  const object = readClosedObject(value);
  if (!object) fail("RUNTIME_OPTIONS_INVALID");
  return object;
}

function extraKey(keys: readonly string[], allow: readonly string[]): string | undefined {
  const allowSet = new Set(allow);
  const extras = keys.filter((key) => !allowSet.has(key)).sort((left, right) => (left < right ? -1 : 1));
  return extras[0];
}

function requireClosed(
  raw: unknown,
  allow: readonly string[],
  required: readonly string[],
): ClosedObject {
  const object = requireObject(raw);
  if (extraKey(object.keys, allow)) fail("RUNTIME_OPTIONS_INVALID");
  for (const key of required) {
    if (!object.values.has(key)) fail("RUNTIME_OPTIONS_INVALID");
  }
  return object;
}

function copyRef<K extends string>(ref: ExactRef<K>): ExactRef<K> {
  return Object.freeze({ kind: ref.kind, id: ref.id, revision: ref.revision });
}

function decodeExactRef<K extends string>(
  value: unknown,
  expectedKind: K,
): ExactRef<K> {
  const object = requireObject(value);
  if (extraKey(object.keys, ["kind", "id", "revision"])) {
    fail("RUNTIME_OPTIONS_INVALID");
  }
  const kind = object.values.get("kind");
  const id = object.values.get("id");
  const revision = object.values.get("revision");
  if (
    kind !== expectedKind
    || typeof id !== "string"
    || !SAFE_ID.test(id)
    || typeof revision !== "number"
    || !Number.isInteger(revision)
    || Object.is(revision, -0)
    || revision < 1
    || revision > 2_147_483_647
  ) {
    fail("RUNTIME_OPTIONS_INVALID");
  }
  return copyRef({ kind: expectedKind, id, revision });
}

function decodeDigest(value: unknown): Sha256Hex {
  if (typeof value !== "string" || !DIGEST.test(value)) {
    fail("RUNTIME_OPTIONS_INVALID");
  }
  return value as Sha256Hex;
}

function decodeSafeId(value: unknown): string {
  if (typeof value !== "string" || !SAFE_ID.test(value)) {
    fail("RUNTIME_OPTIONS_INVALID");
  }
  return value;
}

function publishedSlot(ref: ExactRef<"result-resource">): string {
  return `${ref.id}\0${ref.revision}`;
}

function publishedKind(row: PublishedRow): "active" | "destroyed" | "unknown" {
  if (
    row.state === "active"
    && row.keyPresent
    && row.destructionReceiptDigest === null
    && row.cleanup === null
  ) {
    return "active";
  }
  if (
    row.state === "destroyed"
    && !row.keyPresent
    && row.destructionReceiptDigest !== null
    && (row.cleanup === "pending" || row.cleanup === "complete")
  ) {
    return "destroyed";
  }
  return "unknown";
}

function orphanKind(row: OrphanRow): "active" | "destroyed" | "unknown" {
  if (
    row.state === "active"
    && row.keyPresent
    && row.destructionReceiptDigest === null
    && row.cleanup === null
  ) {
    return "active";
  }
  if (
    row.state === "destroyed"
    && !row.keyPresent
    && row.destructionReceiptDigest !== null
    && (row.cleanup === "pending" || row.cleanup === "complete")
  ) {
    return "destroyed";
  }
  return "unknown";
}

function destroyPublishedPreimage(input: Readonly<{
  ownerDigest: Sha256Hex;
  id: string;
  revision: number;
  manifestDigest: Sha256Hex;
  purgeGuardDigest: Sha256Hex;
  commandFingerprint: Sha256Hex;
}>): Sha256Hex {
  return sha256Digest(UTF8.encode(
    `prologue-resource-content-authority-destroy-v1\0${input.ownerDigest}\0${input.id}\0${input.revision}\0${input.manifestDigest}\0${input.purgeGuardDigest}\0${input.commandFingerprint}`,
  ));
}

function destroyOrphanPreimage(input: Readonly<{
  ownerDigest: Sha256Hex;
  stageId: string;
  authorityDigest: Sha256Hex;
  purgeGuardDigest: Sha256Hex;
  commandFingerprint: Sha256Hex;
}>): Sha256Hex {
  return sha256Digest(UTF8.encode(
    `prologue-resource-orphan-authority-destroy-v1\0${input.ownerDigest}\0${input.stageId}\0${input.authorityDigest}\0${input.purgeGuardDigest}\0${input.commandFingerprint}`,
  ));
}

function cleanupPublishedPreimage(input: Readonly<{
  ownerDigest: Sha256Hex;
  id: string;
  revision: number;
  destructionReceiptDigest: Sha256Hex;
}>): Sha256Hex {
  return sha256Digest(UTF8.encode(
    `prologue-resource-content-authority-cleanup-v1\0${input.ownerDigest}\0${input.id}\0${input.revision}\0${input.destructionReceiptDigest}`,
  ));
}

function cleanupOrphanPreimage(input: Readonly<{
  ownerDigest: Sha256Hex;
  stageId: string;
  destructionReceiptDigest: Sha256Hex;
}>): Sha256Hex {
  return sha256Digest(UTF8.encode(
    `prologue-resource-orphan-authority-cleanup-v1\0${input.ownerDigest}\0${input.stageId}\0${input.destructionReceiptDigest}`,
  ));
}

function publishedProof(row: PublishedRow, purgeGuardDigest: Sha256Hex): DestroyedPublished {
  if (row.destructionReceiptDigest === null || row.cleanup === null) {
    fail("PURGE_UNCERTAIN", { resourceRef: copyRef(row.ref) });
  }
  return Object.freeze({
    kind: "destroyed",
    ref: copyRef(row.ref),
    manifestDigest: row.manifestDigest,
    purgeGuardDigest,
    keyDestroyed: true,
    destructionReceiptDigest: row.destructionReceiptDigest,
    cleanup: row.cleanup,
  });
}

function orphanProof(row: OrphanRow, purgeGuardDigest: Sha256Hex): DestroyedOrphan {
  if (row.destructionReceiptDigest === null || row.cleanup === null) {
    fail("PURGE_UNCERTAIN", { stageId: row.stageId });
  }
  return Object.freeze({
    kind: "destroyed",
    stageId: row.stageId,
    purgeGuardDigest,
    keyDestroyed: true,
    destructionReceiptDigest: row.destructionReceiptDigest,
    cleanup: row.cleanup,
  });
}

function cloneMemory(state: MemoryState): MemoryState {
  return {
    published: new Map([...state.published].map(([key, row]) => [key, { ...row }])),
    orphan: new Map([...state.orphan].map(([key, row]) => [key, { ...row }])),
  };
}

function restoreMemory(target: MemoryState, source: MemoryState): void {
  target.published = source.published;
  target.orphan = source.orphan;
}

export function createResourceContentMemoryAuthority(input: Readonly<{
  owner: OwnerScope;
}>): ResourceContentMemoryAuthority {
  const ownerDigest = deriveOwnerNamespaceDigest(input.owner);
  const state: MemoryState = {
    published: new Map(),
    orphan: new Map(),
  };

  function wrap<T>(run: () => ResourceContentAuthorityResult<T>): ResourceContentAuthorityResult<T> {
    try {
      return run();
    } catch (error) {
      if (error instanceof AuthorityFailure) return { status: "error", error: error.error };
      fail("STORAGE_UNAVAILABLE");
    }
  }

  function injectInconsistentAuthority(raw: unknown): void {
    const object = requireClosed(raw, INJECT_KEYS, INJECT_KEYS);
    if (object.values.get("kind") !== "published") fail("RUNTIME_OPTIONS_INVALID");
    if (object.values.get("defect") !== "destroyed_with_nonzero_key_blob") {
      fail("RUNTIME_OPTIONS_INVALID");
    }
    const ref = decodeExactRef(object.values.get("ref"), "result-resource");
    const row = state.published.get(publishedSlot(ref));
    if (!row) fail("RESOURCE_NOT_FOUND", { resourceRef: ref });
    row.state = "destroyed";
    row.keyPresent = true;
  }

  const port: ResourceContentMemoryAuthority = {
    securityEvidence: "none",
    injectInconsistentAuthority,
    async putContentAuthority(raw: unknown) {
      return wrap<{ revision: 1 }>(() => {
        const object = requireClosed(raw, PUT_KEYS, PUT_KEYS);
        const ref = decodeExactRef(object.values.get("ref"), "result-resource");
        const manifestDigest = decodeDigest(object.values.get("manifestDigest"));
        const idempotencyKey = decodeSafeId(object.values.get("idempotencyKey"));
        const inputFingerprint = decodeDigest(object.values.get("inputFingerprint"));
        const slot = publishedSlot(ref);
        const existing = state.published.get(slot);
        if (existing) {
          if (existing.idempotencyKey === idempotencyKey) {
            if (existing.inputFingerprint !== inputFingerprint) {
              fail("IDEMPOTENCY_CONFLICT", { resourceRef: ref });
            }
            return { status: "ok" as const, revision: 1 as const };
          }
          if (existing.state === "destroyed") {
            fail("RESOURCE_NOT_FOUND", { resourceRef: ref });
          }
          return { status: "ok" as const, revision: 1 as const };
        }
        state.published.set(slot, {
          ref: copyRef(ref),
          manifestDigest,
          state: "active",
          keyPresent: true,
          destructionReceiptDigest: null,
          cleanup: null,
          idempotencyKey,
          inputFingerprint,
          purgeGuardDigest: null,
        });
        return { status: "ok" as const, revision: 1 as const };
      });
    },

    async destroyContentAuthority(raw: unknown) {
      return wrap<DestroyedPublished>(() => {
        const object = requireClosed(raw, DESTROY_KEYS, DESTROY_KEYS);
        const ref = decodeExactRef(object.values.get("ref"), "result-resource");
        const manifestDigest = decodeDigest(object.values.get("manifestDigest"));
        const purgeGuardDigest = decodeDigest(object.values.get("purgeGuardDigest"));
        const commandFingerprint = decodeDigest(object.values.get("commandFingerprint"));
        const idempotencyKey = decodeSafeId(object.values.get("idempotencyKey"));
        const existing = state.published.get(publishedSlot(ref));
        const kind = existing && existing.manifestDigest === manifestDigest
          ? publishedKind(existing)
          : undefined;
        if (kind === "destroyed" && existing) {
          if (
            existing.idempotencyKey === idempotencyKey
            && existing.inputFingerprint === commandFingerprint
          ) {
            return { status: "ok" as const, ...publishedProof(existing, existing.purgeGuardDigest ?? purgeGuardDigest) };
          }
          return { status: "ok" as const, ...publishedProof(existing, existing.purgeGuardDigest ?? purgeGuardDigest) };
        }
        if (kind === "active" && existing && existing.idempotencyKey === idempotencyKey
          && existing.inputFingerprint !== commandFingerprint) {
          fail("IDEMPOTENCY_CONFLICT", { resourceRef: ref });
        }
        if (!existing || existing.manifestDigest !== manifestDigest) {
          fail("RESOURCE_NOT_FOUND", { resourceRef: ref });
        }
        if (kind === "unknown") {
          fail("PURGE_UNCERTAIN", { resourceRef: ref });
        }
        const snapshot = cloneMemory(state);
        try {
          const destructionReceiptDigest = destroyPublishedPreimage({
            ownerDigest,
            id: ref.id,
            revision: ref.revision,
            manifestDigest,
            purgeGuardDigest,
            commandFingerprint,
          });
          existing.state = "destroyed";
          existing.keyPresent = false;
          existing.destructionReceiptDigest = destructionReceiptDigest;
          existing.cleanup = "pending";
          existing.idempotencyKey = idempotencyKey;
          existing.inputFingerprint = commandFingerprint;
          existing.purgeGuardDigest = purgeGuardDigest;
          return { status: "ok" as const, ...publishedProof(existing, purgeGuardDigest) };
        } catch (error) {
          restoreMemory(state, snapshot);
          throw error;
        }
      });
    },

    async inspectContentDestruction(raw: unknown) {
      return wrap<{ kind: "active" } | { kind: "unknown" } | DestroyedPublished>(() => {
        const object = requireClosed(raw, INSPECT_KEYS, INSPECT_KEYS);
        const ref = decodeExactRef(object.values.get("ref"), "result-resource");
        const manifestDigest = decodeDigest(object.values.get("manifestDigest"));
        const purgeGuardDigest = decodeDigest(object.values.get("purgeGuardDigest"));
        decodeDigest(object.values.get("commandFingerprint"));
        const existing = state.published.get(publishedSlot(ref));
        if (!existing || existing.manifestDigest !== manifestDigest) {
          fail("RESOURCE_NOT_FOUND", { resourceRef: ref });
        }
        const kind = publishedKind(existing);
        if (kind === "active") return { status: "ok" as const, kind: "active" as const };
        if (kind === "unknown") return { status: "ok" as const, kind: "unknown" as const };
        return {
          status: "ok" as const,
          ...publishedProof(existing, existing.purgeGuardDigest ?? purgeGuardDigest),
        };
      });
    },

    async putOrphanAuthority(raw: unknown) {
      return wrap<{ revision: 1 }>(() => {
        const object = requireClosed(raw, PUT_ORPHAN_KEYS, PUT_ORPHAN_KEYS);
        const stageId = decodeSafeId(object.values.get("stageId"));
        const authorityDigest = decodeDigest(object.values.get("authorityDigest"));
        const idempotencyKey = decodeSafeId(object.values.get("idempotencyKey"));
        const inputFingerprint = decodeDigest(object.values.get("inputFingerprint"));
        const existing = state.orphan.get(stageId);
        if (existing) {
          if (existing.putIdempotencyKey === idempotencyKey) {
            if (existing.putInputFingerprint !== inputFingerprint) {
              fail("IDEMPOTENCY_CONFLICT", { stageId });
            }
            return { status: "ok" as const, revision: 1 as const };
          }
          if (existing.state === "destroyed") {
            fail("RESOURCE_NOT_FOUND", { stageId });
          }
          return { status: "ok" as const, revision: 1 as const };
        }
        state.orphan.set(stageId, {
          stageId,
          authorityDigest,
          state: "active",
          keyPresent: true,
          destructionReceiptDigest: null,
          cleanup: null,
          lastCommandFingerprint: null,
          putIdempotencyKey: idempotencyKey,
          putInputFingerprint: inputFingerprint,
          purgeGuardDigest: null,
        });
        return { status: "ok" as const, revision: 1 as const };
      });
    },

    async destroyOrphanAuthority(raw: unknown) {
      return wrap<DestroyedOrphan>(() => {
        const object = requireClosed(raw, DESTROY_ORPHAN_KEYS, DESTROY_ORPHAN_KEYS);
        const stageId = decodeSafeId(object.values.get("stageId"));
        const authorityDigest = decodeDigest(object.values.get("authorityDigest"));
        const purgeGuardDigest = decodeDigest(object.values.get("purgeGuardDigest"));
        const commandFingerprint = decodeDigest(object.values.get("commandFingerprint"));
        const existing = state.orphan.get(stageId);
        const kind = existing && existing.authorityDigest === authorityDigest
          ? orphanKind(existing)
          : undefined;
        if (kind === "destroyed" && existing) {
          return {
            status: "ok" as const,
            ...orphanProof(existing, existing.purgeGuardDigest ?? purgeGuardDigest),
          };
        }
        if (!existing || existing.authorityDigest !== authorityDigest) {
          fail("RESOURCE_NOT_FOUND", { stageId });
        }
        if (kind === "unknown") {
          fail("PURGE_UNCERTAIN", { stageId });
        }
        const snapshot = cloneMemory(state);
        try {
          const destructionReceiptDigest = destroyOrphanPreimage({
            ownerDigest,
            stageId,
            authorityDigest,
            purgeGuardDigest,
            commandFingerprint,
          });
          existing.state = "destroyed";
          existing.keyPresent = false;
          existing.destructionReceiptDigest = destructionReceiptDigest;
          existing.cleanup = "pending";
          existing.lastCommandFingerprint = commandFingerprint;
          existing.purgeGuardDigest = purgeGuardDigest;
          return { status: "ok" as const, ...orphanProof(existing, purgeGuardDigest) };
        } catch (error) {
          restoreMemory(state, snapshot);
          throw error;
        }
      });
    },

    async inspectOrphanDestruction(raw: unknown) {
      return wrap<{ kind: "active" } | { kind: "unknown" } | DestroyedOrphan>(() => {
        const object = requireClosed(raw, INSPECT_ORPHAN_KEYS, INSPECT_ORPHAN_KEYS);
        const stageId = decodeSafeId(object.values.get("stageId"));
        const authorityDigest = decodeDigest(object.values.get("authorityDigest"));
        const purgeGuardDigest = decodeDigest(object.values.get("purgeGuardDigest"));
        decodeDigest(object.values.get("commandFingerprint"));
        const existing = state.orphan.get(stageId);
        if (!existing || existing.authorityDigest !== authorityDigest) {
          fail("RESOURCE_NOT_FOUND", { stageId });
        }
        const kind = orphanKind(existing);
        if (kind === "active") return { status: "ok" as const, kind: "active" as const };
        if (kind === "unknown") return { status: "ok" as const, kind: "unknown" as const };
        return {
          status: "ok" as const,
          ...orphanProof(existing, existing.purgeGuardDigest ?? purgeGuardDigest),
        };
      });
    },

    async cleanupCiphertext(raw: unknown) {
      return wrap<{ cleanup: "pending" | "complete"; cleanupReceiptDigest: Sha256Hex }>(() => {
        const object = requireClosed(raw, CLEANUP_KEYS, CLEANUP_KEYS);
        decodeDigest(object.values.get("purgeGuardDigest"));
        const destructionReceiptDigest = decodeDigest(object.values.get("destructionReceiptDigest"));
        decodeDigest(object.values.get("commandFingerprint"));
        const targetObject = requireObject(object.values.get("target"));
        const kind = targetObject.values.get("kind");
        if (kind === "published") {
          if (extraKey(targetObject.keys, TARGET_PUBLISHED_KEYS) || !targetObject.values.has("ref")) {
            fail("RUNTIME_OPTIONS_INVALID");
          }
          const ref = decodeExactRef(targetObject.values.get("ref"), "result-resource");
          const existing = state.published.get(publishedSlot(ref));
          if (!existing || publishedKind(existing) !== "destroyed") {
            fail("RESOURCE_NOT_FOUND", { resourceRef: ref });
          }
          if (existing.destructionReceiptDigest !== destructionReceiptDigest) {
            fail("RECONCILIATION_REQUIRED", { resourceRef: ref });
          }
          const cleanupReceiptDigest = cleanupPublishedPreimage({
            ownerDigest,
            id: ref.id,
            revision: ref.revision,
            destructionReceiptDigest,
          });
          existing.cleanup = "complete";
          return { status: "ok" as const, cleanup: "complete" as const, cleanupReceiptDigest };
        }
        if (kind === "orphan") {
          if (extraKey(targetObject.keys, TARGET_ORPHAN_KEYS) || !targetObject.values.has("stageId")) {
            fail("RUNTIME_OPTIONS_INVALID");
          }
          const stageId = decodeSafeId(targetObject.values.get("stageId"));
          const existing = state.orphan.get(stageId);
          if (!existing || orphanKind(existing) !== "destroyed") {
            fail("RESOURCE_NOT_FOUND", { stageId });
          }
          if (existing.destructionReceiptDigest !== destructionReceiptDigest) {
            fail("RECONCILIATION_REQUIRED", { stageId });
          }
          const cleanupReceiptDigest = cleanupOrphanPreimage({
            ownerDigest,
            stageId,
            destructionReceiptDigest,
          });
          existing.cleanup = "complete";
          return { status: "ok" as const, cleanup: "complete" as const, cleanupReceiptDigest };
        }
        fail("RUNTIME_OPTIONS_INVALID");
      });
    },
  };
  return Object.freeze(port);
}
