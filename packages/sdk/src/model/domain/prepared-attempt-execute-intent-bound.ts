import { canonicalExactRefBytes } from "../../kernel/admin/exact-ref.js";
import type { ExactRef } from "../../kernel/identity.js";
import {
  compilePreparedAttemptExecuteIntentV1,
  type PreparedAttemptExecuteIntentProfileV1,
} from "./prepared-attempt-execute-intent.js";
import { classifyModelCallTimeoutsV1 } from "../core/domain/timeouts.js";

export type PreparedAttemptExecuteIntentBoundValueV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly disposition: "existing_attempt";
  readonly newOperationCount: 0;
  readonly newAttemptCount: 0;
  readonly phase: "execute";
  readonly providerEffect: 0;
  readonly requestBodyDigest: `sha256:${string}`;
  readonly profile: PreparedAttemptExecuteIntentProfileV1;
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly connectTimeoutMs: number;
  readonly idleTimeoutMs: number;
  readonly totalTimeoutMs: number;
}>;

export type PreparedAttemptExecuteIntentBoundResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: PreparedAttemptExecuteIntentBoundValueV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly code: "MODEL_INPUT_INVALID";
    }>;

const ROOT_KEYS = Object.freeze([
  "schemaVersion",
  "operationRef",
  "attemptRef",
  "requestBodyDigest",
  "profile",
  "connectTimeoutMs",
  "idleTimeoutMs",
  "totalTimeoutMs",
] as const);
const FORBIDDEN = Object.freeze([
  "origin",
  "path",
  "url",
  "authorization",
  "profileRef",
  "execute",
  "dispatch",
  "fetch",
  "Date",
  "prepareOrReplay",
  "operationId",
] as const);

function invalid(): PreparedAttemptExecuteIntentBoundResultV1 {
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

function readRef(input: unknown, kind: "operation" | "attempt"): boolean {
  try {
    canonicalExactRefBytes(input as never, kind);
    return true;
  } catch {
    return false;
  }
}

export function compilePreparedAttemptExecuteIntentBoundV1(
  input: unknown,
): PreparedAttemptExecuteIntentBoundResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    if (root.get("schemaVersion") !== 1) return invalid();
    const classified = classifyModelCallTimeoutsV1(Object.freeze({
      connectMs: root.get("connectTimeoutMs"),
      idleMs: root.get("idleTimeoutMs"),
      totalMs: root.get("totalTimeoutMs"),
    }));
    if (classified.status !== "ok") return invalid();
    const operationRef = root.get("operationRef");
    const attemptRef = root.get("attemptRef");
    if (!readRef(operationRef, "operation") || !readRef(attemptRef, "attempt")) {
      return invalid();
    }
    const compiled = compilePreparedAttemptExecuteIntentV1(Object.freeze({
      schemaVersion: 1,
      requestBodyDigest: root.get("requestBodyDigest"),
      profile: root.get("profile"),
    }));
    if (compiled.status !== "ok") return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        ...compiled.value,
        operationRef: operationRef as ExactRef<"operation">,
        attemptRef: attemptRef as ExactRef<"attempt">,
        connectTimeoutMs: classified.value.connectMs,
        idleTimeoutMs: classified.value.idleMs,
        totalTimeoutMs: classified.value.totalMs,
      }),
    });
  } catch {
    return invalid();
  }
}
