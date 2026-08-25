import { canonicalExactRefBytes } from "../../kernel/admin/exact-ref.js";
import { classifyModelCallTimeoutsV1 } from "../core/domain/timeouts.js";

export type PreparedAttemptModelCallIntentValueV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly disposition: "existing_attempt";
  readonly newOperationCount: 0;
  readonly newAttemptCount: 0;
}>;

export type PreparedAttemptModelCallIntentResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: PreparedAttemptModelCallIntentValueV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly code: "MODEL_INPUT_INVALID";
    }>;

const ROOT_KEYS = Object.freeze([
  "schemaVersion",
  "operationRef",
  "attemptRef",
  "sessionRef",
  "promptContentDigest",
  "messageIntentFingerprint",
  "messagesFingerprint",
  "policy",
] as const);
const POLICY_KEYS = Object.freeze([
  "connectTimeoutMs",
  "idleTimeoutMs",
  "totalTimeoutMs",
  "tools",
  "toolChoice",
  "parallelToolCalls",
] as const);
const FORBIDDEN = Object.freeze([
  "prepare",
  "prepareOrReplay",
  "operationId",
  "attemptId",
  "execute",
  "callback",
  "Date",
  "dispatch",
] as const);
const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;

function invalid(): PreparedAttemptModelCallIntentResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "MODEL_INPUT_INVALID" as const,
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

function isDigest(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
}

function readRef(input: unknown, kind: "operation" | "attempt" | "session"): boolean {
  try {
    canonicalExactRefBytes(input as never, kind);
    return true;
  } catch {
    return false;
  }
}

function copyEmptyTools(input: unknown): boolean {
  if (!Array.isArray(input) || Object.getPrototypeOf(input) !== Array.prototype) return false;
  return input.length === 0;
}

export function compilePreparedAttemptModelCallIntentV1(
  input: unknown,
): PreparedAttemptModelCallIntentResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    if (root.get("schemaVersion") !== 1) return invalid();
    if (!readRef(root.get("operationRef"), "operation")) return invalid();
    if (!readRef(root.get("attemptRef"), "attempt")) return invalid();
    if (!readRef(root.get("sessionRef"), "session")) return invalid();
    if (
      !isDigest(root.get("promptContentDigest")) ||
      !isDigest(root.get("messageIntentFingerprint")) ||
      !isDigest(root.get("messagesFingerprint"))
    ) {
      return invalid();
    }
    const policy = readClosed(root.get("policy"), POLICY_KEYS);
    if (!policy) return invalid();
    if (
      policy.get("toolChoice") !== "none" ||
      policy.get("parallelToolCalls") !== false ||
      !copyEmptyTools(policy.get("tools"))
    ) {
      return invalid();
    }
    const classified = classifyModelCallTimeoutsV1(Object.freeze({
      connectMs: policy.get("connectTimeoutMs"),
      idleMs: policy.get("idleTimeoutMs"),
      totalMs: policy.get("totalTimeoutMs"),
    }));
    if (classified.status !== "ok") return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: 1 as const,
        disposition: "existing_attempt" as const,
        newOperationCount: 0 as const,
        newAttemptCount: 0 as const,
      }),
    });
  } catch {
    return invalid();
  }
}
