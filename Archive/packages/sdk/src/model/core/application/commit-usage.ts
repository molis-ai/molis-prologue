import { createUsageDomainError } from "../domain/usage.js";
import type {
  UsageReceiptInspectResultV2,
  UsageReceiptPersistInputV2,
  UsageReceiptReadInputV2,
  UsageReceiptRepositoryV2,
} from "../ports/usage-repository.js";

export type BindUsageReceiptCommitInputV2 = Readonly<{
  readonly schemaVersion: 1;
  readonly repository: UsageReceiptRepositoryV2;
}>;

export type UsageReceiptCommitApplicationV2 = Readonly<{
  commit(input: UsageReceiptPersistInputV2): Promise<UsageReceiptPersistInputV2["receipt"]>;
  get(input: UsageReceiptReadInputV2): Promise<UsageReceiptPersistInputV2["receipt"]>;
  inspect(input: UsageReceiptReadInputV2): Promise<UsageReceiptInspectResultV2>;
}>;

type CapturedRepository = Readonly<{
  readonly receiver: UsageReceiptRepositoryV2;
  readonly persist: UsageReceiptRepositoryV2["persist"];
  readonly get: UsageReceiptRepositoryV2["get"];
  readonly inspect: UsageReceiptRepositoryV2["inspect"];
}>;

const BIND_KEYS = Object.freeze(["schemaVersion", "repository"] as const);
const REPOSITORY_KEYS = Object.freeze(["persist", "get", "inspect"] as const);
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

function captureRepository(input: unknown): CapturedRepository {
  const values = readClosed(input, REPOSITORY_KEYS);
  const persist = values.get("persist");
  const get = values.get("get");
  const inspect = values.get("inspect");
  if (typeof persist !== "function" || typeof get !== "function" || typeof inspect !== "function") {
    return invalid();
  }
  return Object.freeze({
    receiver: input as UsageReceiptRepositoryV2,
    persist: persist as UsageReceiptRepositoryV2["persist"],
    get: get as UsageReceiptRepositoryV2["get"],
    inspect: inspect as UsageReceiptRepositoryV2["inspect"],
  });
}

export function bindUsageReceiptCommitV2(input: unknown): UsageReceiptCommitApplicationV2 {
  const root = readClosed(input, BIND_KEYS);
  if (root.get("schemaVersion") !== 1) return invalid();
  const repository = captureRepository(root.get("repository"));

  const commit: UsageReceiptCommitApplicationV2["commit"] = async (raw) => {
    const command = readClosed(raw, COMMIT_KEYS);
    if (command.get("schemaVersion") !== 1) return invalid();
    return repository.persist.call(repository.receiver, Object.freeze({
      schemaVersion: 1 as const,
      receipt: command.get("receipt"),
      idempotencyKey: command.get("idempotencyKey"),
    }) as never);
  };
  const get: UsageReceiptCommitApplicationV2["get"] = async (raw) => {
    const command = readClosed(raw, READ_KEYS);
    if (command.get("schemaVersion") !== 1) return invalid();
    return repository.get.call(repository.receiver, Object.freeze({
      schemaVersion: 1 as const,
      ref: command.get("ref"),
    }) as never);
  };
  const inspect: UsageReceiptCommitApplicationV2["inspect"] = async (raw) => {
    const command = readClosed(raw, READ_KEYS);
    if (command.get("schemaVersion") !== 1) return invalid();
    return repository.inspect.call(repository.receiver, Object.freeze({
      schemaVersion: 1 as const,
      ref: command.get("ref"),
    }) as never);
  };
  return Object.freeze({ commit, get, inspect });
}
