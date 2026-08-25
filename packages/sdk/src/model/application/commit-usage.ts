import { bindUsageReceiptStoreV2 } from "./usage-receipt-store.js";
import { createUsageDomainError } from "../domain/usage.js";
import type { UsageReceiptCommitApplicationV2 } from "../ports/usage-repository.js";

const BIND_KEYS = Object.freeze(["schemaVersion", "store", "owner"] as const);
const COMMIT_KEYS = Object.freeze(["schemaVersion", "receipt", "idempotencyKey"] as const);
const READ_KEYS = Object.freeze(["schemaVersion", "ref"] as const);

function invalid(): never { throw createUsageDomainError("MODEL_INPUT_INVALID"); }

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" && typeof descriptor.set !== "function";
}

function readClosed(input: unknown, keys: readonly string[]): ReadonlyMap<string, unknown> {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return invalid();
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return invalid();
    const allowed = new Set(keys);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allowed.has(key)) return invalid();
      const descriptor = Reflect.getOwnPropertyDescriptor(input, key);
      if (descriptor === undefined || !isDataDescriptor(descriptor) ||
        descriptor.enumerable !== true || descriptor.value === undefined) return invalid();
      values.set(key, descriptor.value);
    }
    for (const key of keys) if (!values.has(key)) return invalid();
    return values;
  } catch { return invalid(); }
}

function captureMethod(input: object, key: "persist" | "get" | "inspect"): (...args: never[]) => unknown {
  try {
    const descriptor = Reflect.getOwnPropertyDescriptor(input, key);
    if (descriptor === undefined || !isDataDescriptor(descriptor) ||
      descriptor.enumerable !== true || typeof descriptor.value !== "function") return invalid();
    return descriptor.value as (...args: never[]) => unknown;
  } catch { return invalid(); }
}

export function bindUsageReceiptCommitV2(input: unknown): UsageReceiptCommitApplicationV2 {
  const root = readClosed(input, BIND_KEYS);
  if (root.get("schemaVersion") !== 1) return invalid();
  const repository = bindUsageReceiptStoreV2(Object.freeze({
    schemaVersion: 1 as const,
    store: root.get("store"),
    owner: root.get("owner"),
  }));
  const persist = captureMethod(repository, "persist") as UsageReceiptCommitApplicationV2["commit"];
  const capturedGet = captureMethod(repository, "get") as UsageReceiptCommitApplicationV2["get"];
  const capturedInspect = captureMethod(repository, "inspect") as UsageReceiptCommitApplicationV2["inspect"];

  const commit: UsageReceiptCommitApplicationV2["commit"] = async (raw) => {
    const command = readClosed(raw, COMMIT_KEYS);
    if (command.get("schemaVersion") !== 1) return invalid();
    return persist.call(repository, Object.freeze({
      schemaVersion: 1 as const,
      receipt: command.get("receipt"),
      idempotencyKey: command.get("idempotencyKey"),
    }) as never);
  };
  const get: UsageReceiptCommitApplicationV2["get"] = async (raw) => {
    const command = readClosed(raw, READ_KEYS);
    if (command.get("schemaVersion") !== 1) return invalid();
    return capturedGet.call(repository, Object.freeze({
      schemaVersion: 1 as const,
      ref: command.get("ref"),
    }) as never);
  };
  const inspect: UsageReceiptCommitApplicationV2["inspect"] = async (raw) => {
    const command = readClosed(raw, READ_KEYS);
    if (command.get("schemaVersion") !== 1) return invalid();
    return capturedInspect.call(repository, Object.freeze({
      schemaVersion: 1 as const,
      ref: command.get("ref"),
    }) as never);
  };
  return Object.freeze({ commit, get, inspect });
}
