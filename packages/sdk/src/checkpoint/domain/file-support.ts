export type CheckpointFileKindV1 =
  | "regular"
  | "directory"
  | "symlink"
  | "hardlink"
  | "socket"
  | "fifo"
  | "device";

export type CheckpointFileOpV1 = "create" | "update" | "delete" | "rename";
export type CheckpointFileVerdictV1 = "supported" | "excluded";
export type CheckpointFileReasonCodeV1 =
  | "regular_within_limit"
  | "not_regular"
  | "oversized"
  | "cross_root_rename";

export type CheckpointFileSupportV1 = Readonly<{
  readonly verdict: CheckpointFileVerdictV1;
  readonly reasonCode: CheckpointFileReasonCodeV1;
}>;

export type CheckpointFileSupportResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: CheckpointFileSupportV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "CHECKPOINT_INPUT_INVALID" }>;

export const CHECKPOINT_FILE_SIZE_LIMIT = 16_777_216;

const KINDS = Object.freeze([
  "regular",
  "directory",
  "symlink",
  "hardlink",
  "socket",
  "fifo",
  "device",
] as const);

const OPS = Object.freeze(["create", "update", "delete", "rename"] as const);
const REQUIRED = Object.freeze(["kind", "op", "logicalSize"] as const);
const OPTIONAL = Object.freeze(["sameRoot"] as const);

function invalid(): CheckpointFileSupportResultV1 {
  return Object.freeze({ status: "error" as const, code: "CHECKPOINT_INPUT_INVALID" as const });
}

function ok(verdict: CheckpointFileVerdictV1, reasonCode: CheckpointFileReasonCodeV1): CheckpointFileSupportResultV1 {
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({ verdict, reasonCode }),
  });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isKind(value: unknown): value is CheckpointFileKindV1 {
  return typeof value === "string" && (KINDS as readonly string[]).includes(value);
}

function isOp(value: unknown): value is CheckpointFileOpV1 {
  return typeof value === "string" && (OPS as readonly string[]).includes(value);
}

function isNonNegInt(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    Number.isSafeInteger(value) &&
    !Object.is(value, -0) &&
    value >= 0
  );
}

function readClosed(input: unknown): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set<string>([...REQUIRED, ...OPTIONAL]);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allow.has(key) || key === "path") return undefined;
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
    for (const key of REQUIRED) {
      if (!values.has(key)) return undefined;
    }
    return values;
  } catch {
    return undefined;
  }
}

export function classifyCheckpointFileSupportV1(input: unknown): CheckpointFileSupportResultV1 {
  try {
    const values = readClosed(input);
    if (!values) return invalid();
    const kind = values.get("kind");
    const op = values.get("op");
    const logicalSize = values.get("logicalSize");
    const hasSameRoot = values.has("sameRoot");
    const sameRoot = values.get("sameRoot");
    if (!isKind(kind) || !isOp(op) || !isNonNegInt(logicalSize)) return invalid();
    if (op === "rename") {
      if (!hasSameRoot || typeof sameRoot !== "boolean") return invalid();
    } else if (hasSameRoot) {
      return invalid();
    }
    if (kind !== "regular") {
      return ok("excluded", "not_regular");
    }
    if (op === "rename" && sameRoot === false) {
      return ok("excluded", "cross_root_rename");
    }
    if (logicalSize > CHECKPOINT_FILE_SIZE_LIMIT) {
      return ok("excluded", "oversized");
    }
    return ok("supported", "regular_within_limit");
  } catch {
    return invalid();
  }
}
