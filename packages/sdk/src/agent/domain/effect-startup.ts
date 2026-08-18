import { decodeEffectRecordV1, type EffectRecordV1 } from "./effect.js";

export type EffectStartupClassV1 =
  | "recoverable-wait"
  | "re-evaluate"
  | "reconcile"
  | "local-replay";

export type ClassifyEffectStartupValueV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly class: EffectStartupClassV1;
}>;

export type ClassifyEffectStartupResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: ClassifyEffectStartupValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "EFFECT_INVALID" }>;

const ROOT_KEYS = Object.freeze(["schemaVersion", "record"] as const);
const FORBIDDEN = Object.freeze([
  "execute",
  "path",
  "origin",
  "fetch",
  "grant",
  "fence",
  "policyReceiptRef",
  "liveAuthority",
  "inspect",
] as const);

function invalid(): ClassifyEffectStartupResultV1 {
  return Object.freeze({ status: "error" as const, code: "EFFECT_INVALID" as const });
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

function classOf(record: EffectRecordV1): EffectStartupClassV1 {
  if (record.state === "prepared" || record.state === "awaiting-approval") {
    return "recoverable-wait";
  }
  if (record.state === "authorized") {
    return "re-evaluate";
  }
  if (record.state === "dispatching" || record.state === "reconciliation-required") {
    return "reconcile";
  }
  return "local-replay";
}

export function classifyEffectStartupV1(input: unknown): ClassifyEffectStartupResultV1 {
  const root = readClosedOwn(input, ROOT_KEYS);
  if (!root || root.size !== ROOT_KEYS.length || root.get("schemaVersion") !== 1) {
    return invalid();
  }
  const decoded = decodeEffectRecordV1(root.get("record"));
  if (decoded.status !== "ok") return invalid();
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({
      schemaVersion: 1 as const,
      class: classOf(decoded.value),
    }),
  });
}
