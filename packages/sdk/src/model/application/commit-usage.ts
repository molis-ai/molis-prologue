import { bindUsageReceiptStoreV1 } from "./usage-receipt-store.js";
import {
  createUsageDomainError,
  prepareUsageReceiptV1,
  type UsageReceiptV1,
} from "../domain/usage.js";

const BIND_KEYS = Object.freeze(["schemaVersion", "store", "owner"] as const);
const COMMIT_KEYS = Object.freeze(["schemaVersion", "source", "idempotencyKey"] as const);

function invalid(): never {
  throw createUsageDomainError();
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
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return undefined;
  }
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allowSet = new Set<string>(allow);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allowSet.has(key)) {
        return undefined;
      }
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (
        descriptor === undefined ||
        !isDataDescriptor(descriptor) ||
        descriptor.enumerable !== true ||
        descriptor.value === undefined
      ) {
        return undefined;
      }
      values.set(key, descriptor.value);
    }
    for (const key of allow) {
      if (!values.has(key)) return undefined;
    }
    return values;
  } catch {
    return undefined;
  }
}

export function bindUsageReceiptCommitV1(input: unknown): Readonly<{
  readonly commit: (raw: unknown) => Promise<UsageReceiptV1>;
  readonly get: (raw: unknown) => Promise<UsageReceiptV1>;
}> {
  const root = readClosed(input, BIND_KEYS);
  if (!root) return invalid();
  if (root.get("schemaVersion") !== 1) return invalid();
  const repository = bindUsageReceiptStoreV1(Object.freeze({
    schemaVersion: 1 as const,
    store: root.get("store"),
    owner: root.get("owner"),
  }));
  const persist = repository.persist;
  const get = repository.get;
  const commit = async (raw: unknown): Promise<UsageReceiptV1> => {
    const closed = readClosed(raw, COMMIT_KEYS);
    if (!closed) return invalid();
    if (closed.get("schemaVersion") !== 1) return invalid();
    const receipt = prepareUsageReceiptV1(closed.get("source"));
    return persist(Object.freeze({
      schemaVersion: 1 as const,
      receipt,
      idempotencyKey: closed.get("idempotencyKey"),
    }));
  };
  return Object.freeze({ commit, get });
}
