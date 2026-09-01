import { decodePendingRecordV1, type PendingRecordV1 } from "./pending.js";

export type PendingStartupClassV1 = "recoverable-wait" | "local-replay";

export type ClassifyPendingStartupValueV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly class: PendingStartupClassV1;
}>;

export type ClassifyPendingStartupResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: ClassifyPendingStartupValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "PENDING_INVALID" }>;

const ROOT_KEYS = Object.freeze(["schemaVersion", "record"] as const);
const FORBIDDEN = Object.freeze([
  "execute",
  "path",
  "origin",
  "fetch",
  "grant",
  "fence",
  "inspect",
  "liveAuthority",
  "expire",
  "respond",
  "idempotencyKey",
] as const);

function invalid(): ClassifyPendingStartupResultV1 {
  return Object.freeze({ status: "error" as const, code: "PENDING_INVALID" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function readClosedOwn(
  input: unknown,
  allow: readonly string[],
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allowSet = new Set<string>(allow);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allowSet.has(key) || (FORBIDDEN as readonly string[]).includes(key)) {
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

function classOf(record: PendingRecordV1): PendingStartupClassV1 {
  if (record.state === "open") return "recoverable-wait";
  return "local-replay";
}

export function classifyPendingStartupV1(input: unknown): ClassifyPendingStartupResultV1 {
  const root = readClosedOwn(input, ROOT_KEYS);
  if (!root || root.size !== ROOT_KEYS.length || root.get("schemaVersion") !== 1) {
    return invalid();
  }
  const decoded = decodePendingRecordV1(root.get("record"));
  if (decoded.status !== "ok") return invalid();
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({
      schemaVersion: 1 as const,
      class: classOf(decoded.value),
    }),
  });
}
