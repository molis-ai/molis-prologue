import type { OwnerScope } from "../../../kernel/identity.js";
import { deriveOwnerNamespaceDigest } from "../../../kernel/identity.js";
import type { AtomicStorePort } from "../../../kernel/store.js";
import { validatePermissionCompositionLocatorV1 } from "../domain/permission-composition-locator.js";
import {
  validatePermissionCompositionSlotsV1,
  type PermissionCompositionSlotsV1,
} from "../domain/permission-composition-slots.js";
import { AGENT_RESOLUTION_RECEIPT_CODEC } from "../domain/resolution-receipt.js";

export type GetPermissionCompositionSlotsResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: PermissionCompositionSlotsV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "RESOLUTION_RECEIPT_INVALID" }>;

const ROOT_KEYS = Object.freeze(["schemaVersion", "compositionRef", "owner", "store"] as const);
const FORBIDDEN = Object.freeze([
  "permissionSnapshotRef",
  "executionPermissionSnapshotRef",
  "current",
  "currentRef",
  "contextRef",
  "runRef",
  "parent",
  "issue",
  "execute",
  "path",
  "ref",
  "sessionRef",
  "value",
  "candidateRef",
  "contentHash",
  "relationRevision",
  "subagent",
  "islands",
  "absent",
  "latest",
  "fingerprint",
  "profile",
  "inline",
] as const);
const RECEIPT_KIND = "agent-resolution-receipt";

function invalid(): GetPermissionCompositionSlotsResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "RESOLUTION_RECEIPT_INVALID" as const,
  });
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
    if (typeof get !== "function") return undefined;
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

function ownData(value: object, key: string): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(value, key);
  if (descriptor === undefined || !isDataDescriptor(descriptor)) return undefined;
  return descriptor.value;
}

function receiptRevision(record: object): number | undefined {
  try {
    const receipt = ownData(record, "receipt");
    if (typeof receipt !== "object" || receipt === null) return undefined;
    const ref = ownData(receipt, "ref");
    if (typeof ref !== "object" || ref === null) return undefined;
    const revision = ownData(ref, "revision");
    return typeof revision === "number" ? revision : undefined;
  } catch {
    return undefined;
  }
}

export async function getPermissionCompositionSlotsV1(
  input: unknown,
): Promise<GetPermissionCompositionSlotsResultV1> {
  const root = readClosed(input, ROOT_KEYS, FORBIDDEN);
  if (!root || root.size !== ROOT_KEYS.length) return invalid();
  const locator = validatePermissionCompositionLocatorV1(Object.freeze({
    schemaVersion: root.get("schemaVersion"),
    compositionRef: root.get("compositionRef"),
  }));
  if (locator.status !== "ok") return invalid();
  const owner = decodeOwner(root.get("owner"));
  const store = decodeStore(root.get("store"));
  if (!owner || !store) return invalid();

  const row = await store.get({
    owner,
    kind: RECEIPT_KIND,
    id: locator.value.compositionRef.id,
    codec: AGENT_RESOLUTION_RECEIPT_CODEC,
  });
  if (row === null) return invalid();
  const record = row.value;
  if (typeof record !== "object" || record === null) return invalid();
  if (!Object.prototype.hasOwnProperty.call(record, "permissionComposition")) return invalid();
  const slots = validatePermissionCompositionSlotsV1(ownData(record, "permissionComposition"));
  if (slots.status !== "ok") return invalid();
  const storedRef = slots.value.compositionRef;
  const requested = locator.value.compositionRef;
  if (
    storedRef.kind !== requested.kind ||
    storedRef.id !== requested.id ||
    storedRef.revision !== requested.revision
  ) {
    return invalid();
  }
  if (receiptRevision(record) !== requested.revision) return invalid();
  return Object.freeze({
    status: "ok" as const,
    value: slots.value,
  });
}
