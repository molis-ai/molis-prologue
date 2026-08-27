import { encodeCanonicalJsonValueV1 } from "../../../kernel/canonical-json.js";
import type { ExactRef, OwnerScope } from "../../../kernel/identity.js";
import { deriveOwnerNamespaceDigest } from "../../../kernel/identity.js";
import { sha256Digest } from "../../../kernel/sha256.js";
import type { AtomicStorePort, StoredEnvelope } from "../../../kernel/store.js";
import {
  PENDING_SESSION_INDEX_CODEC,
  PENDING_SESSION_INDEX_KIND,
  type PendingSessionIndexEnvelopeV1,
} from "./persist-pending-session-index.js";

export type ListPendingSessionIndexErrorCodeV1 =
  | "PENDING_INVALID"
  | "PENDING_CURSOR_INVALID";

export type ListPendingSessionIndexItemV1 = Readonly<{
  readonly pendingId: string;
  readonly sessionRef: ExactRef<"session">;
  readonly operationRef: ExactRef<"operation">;
  readonly storeRevision: number;
}>;

export type ListPendingSessionIndexResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: Readonly<{
        readonly items: readonly ListPendingSessionIndexItemV1[];
        readonly nextCursor?: string;
      }>;
    }>
  | Readonly<{ readonly status: "error"; readonly code: ListPendingSessionIndexErrorCodeV1 }>;

const ROOT_KEYS = Object.freeze(["store", "runtimeOwner", "limit", "cursor"] as const);
const FORBIDDEN = Object.freeze([
  "execute",
  "path",
  "origin",
  "fetch",
  "queryFingerprint",
  "states",
  "sessionRef",
  "identityFingerprint",
  "requestFingerprint",
  "permissionSnapshotHash",
  "Date",
] as const);
const LIST_LIMITS = Object.freeze({
  maxDepth: 4,
  maxNodes: 16,
  maxObjectProperties: 8,
  maxArrayItems: 8,
  maxStringUtf8Bytes: 256,
  maxCanonicalBytes: 1024,
});
const LIST_TAG = "prologue.pending.list.v1\0";
const TEXT_ENCODER = new TextEncoder();

function fail(code: ListPendingSessionIndexErrorCodeV1): ListPendingSessionIndexResultV1 {
  return Object.freeze({ status: "error" as const, code });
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
      if (typeof key !== "string" || !allowSet.has(key) || (forbidden as readonly string[]).includes(key)) {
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
    const list = Reflect.get(value, "list");
    if (typeof get !== "function" || typeof commit !== "function" || typeof list !== "function") {
      return undefined;
    }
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

function sameOwner(left: OwnerScope, right: OwnerScope): boolean {
  return left.appId === right.appId && left.ownerSubjectId === right.ownerSubjectId;
}

function frame(bytes: Uint8Array): Uint8Array {
  const out = new Uint8Array(4 + bytes.byteLength);
  new DataView(out.buffer).setUint32(0, bytes.byteLength, false);
  out.set(bytes, 4);
  return out;
}

function queryFingerprint(): `sha256:${string}` | undefined {
  const encoded = encodeCanonicalJsonValueV1(Object.freeze({
    schemaVersion: 1,
    value: Object.freeze({ kind: PENDING_SESSION_INDEX_KIND }),
    limits: LIST_LIMITS,
  }));
  if (encoded.status !== "valid") return undefined;
  const tag = TEXT_ENCODER.encode(LIST_TAG);
  const framed = frame(encoded.bytes);
  const preimage = new Uint8Array(tag.byteLength + framed.byteLength);
  preimage.set(tag, 0);
  preimage.set(framed, tag.byteLength);
  return sha256Digest(preimage);
}

function readErrorCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const code = Object.getOwnPropertyDescriptor(error, "code")?.value;
  return typeof code === "string" ? code : undefined;
}

export async function listPendingSessionIndexV1(
  input: unknown,
): Promise<ListPendingSessionIndexResultV1> {
  const root = readClosed(input, ROOT_KEYS, FORBIDDEN);
  if (!root) return fail("PENDING_INVALID");
  if (root.size !== 3 && root.size !== 4) return fail("PENDING_INVALID");
  if (root.size === 4 && !root.has("cursor")) return fail("PENDING_INVALID");
  if (root.size === 3 && root.has("cursor")) return fail("PENDING_INVALID");
  const store = decodeStore(root.get("store"));
  const owner = decodeOwner(root.get("runtimeOwner"));
  const limit = root.get("limit");
  if (!store || !owner) return fail("PENDING_INVALID");
  if (
    typeof limit !== "number"
    || !Number.isInteger(limit)
    || Object.is(limit, -0)
    || limit < 1
    || limit > 200
  ) {
    return fail("PENDING_INVALID");
  }
  const cursor = root.get("cursor");
  if (root.has("cursor") && typeof cursor !== "string") return fail("PENDING_INVALID");
  const fingerprint = queryFingerprint();
  if (fingerprint === undefined) return fail("PENDING_INVALID");
  let page: Awaited<ReturnType<AtomicStorePort["list"]>>;
  try {
    page = await store.list(Object.freeze({
      owner,
      kind: PENDING_SESSION_INDEX_KIND,
      queryFingerprint: fingerprint,
      limit,
      ...(typeof cursor === "string" ? { cursor } : {}),
      codec: PENDING_SESSION_INDEX_CODEC,
    }));
  } catch (error) {
    const code = readErrorCode(error);
    if (code === "CURSOR_INVALID" || code === "STORAGE_CORRUPT") return fail("PENDING_CURSOR_INVALID");
    return fail("PENDING_INVALID");
  }
  const items: ListPendingSessionIndexItemV1[] = [];
  for (const row of page.items as readonly StoredEnvelope<PendingSessionIndexEnvelopeV1>[]) {
    if (!sameOwner(row.value.owner, owner)) return fail("PENDING_INVALID");
    items.push(Object.freeze({
      pendingId: row.value.pendingId,
      sessionRef: row.value.sessionRef,
      operationRef: row.value.operationRef,
      storeRevision: row.ref.revision,
    }));
  }
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({
      items: Object.freeze(items),
      ...(typeof page.nextCursor === "string" ? { nextCursor: page.nextCursor } : {}),
    }),
  });
}
