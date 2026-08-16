export type CheckpointReasonV1 = "before_mutation" | "after_batch" | "manual";

export type CheckpointReasonValueV1 = Readonly<{
  readonly reason: CheckpointReasonV1;
}>;

export type CheckpointReasonResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: CheckpointReasonValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "CHECKPOINT_INPUT_INVALID" }>;

const REASONS = Object.freeze(["before_mutation", "after_batch", "manual"] as const);
const ROOT_KEYS = Object.freeze(["reason"] as const);
const FORBIDDEN = Object.freeze([
  "sessionRef",
  "operationRef",
  "rootRef",
  "targetRefs",
  "expectedSessionRevision",
  "idempotencyKey",
  "fingerprint",
  "callback",
  "execute",
  "grant",
  "path",
] as const);

function invalid(): CheckpointReasonResultV1 {
  return Object.freeze({ status: "error" as const, code: "CHECKPOINT_INPUT_INVALID" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isReason(value: unknown): value is CheckpointReasonV1 {
  return typeof value === "string" && (REASONS as readonly string[]).includes(value);
}

function readClosed(
  input: unknown,
  required: readonly string[],
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set<string>(required);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allow.has(key) || (FORBIDDEN as readonly string[]).includes(key)) {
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
    for (const key of required) {
      if (!values.has(key)) return undefined;
    }
    return values;
  } catch {
    return undefined;
  }
}

export function classifyCheckpointReasonV1(input: unknown): CheckpointReasonResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const reason = root.get("reason");
    if (!isReason(reason)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ reason }),
    });
  } catch {
    return invalid();
  }
}
