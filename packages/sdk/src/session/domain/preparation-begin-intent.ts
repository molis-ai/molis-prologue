import { canonicalExactRefBytes } from "../../kernel/admin/exact-ref.js";
import { canonicalSafeIntegerDecimalBytes } from "../../kernel/canonical-integer.js";

export type ProductFunctionPreparationBeginIntentValueV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly kind: "product_function";
  readonly sessionRef: Readonly<{
    readonly kind: "session";
    readonly id: string;
    readonly revision: number;
  }>;
  readonly operationId: string;
  readonly attemptId: string;
  readonly commandFingerprint: `sha256:${string}`;
  readonly inputValueFingerprint: `sha256:${string}`;
  readonly operationTotalMs: number;
  readonly idempotencyKey: string;
}>;

export type ProductFunctionPreparationBeginIntentResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ProductFunctionPreparationBeginIntentValueV1;
    }>
  | Readonly<{ readonly status: "error"; readonly code: "OPERATION_INVALID" }>;

const ROOT_KEYS = Object.freeze([
  "sessionRef",
  "operationId",
  "attemptId",
  "commandFingerprint",
  "inputValueFingerprint",
  "operationTotalMs",
  "idempotencyKey",
] as const);
const FORBIDDEN = Object.freeze([
  "functionRef",
  "callback",
  "execute",
  "fingerprint",
  "binding",
  "kind",
] as const);
const KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;
const TEXT_ENCODER = new TextEncoder();
const MIN_TOTAL_MS = 1;
const MAX_TOTAL_MS = 900000;

function invalid(): ProductFunctionPreparationBeginIntentResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "OPERATION_INVALID" as const,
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

function isDerivedKey(value: unknown): value is string {
  if (typeof value !== "string" || !KEY_PATTERN.test(value)) return false;
  const bytes = TEXT_ENCODER.encode(value).byteLength;
  return bytes >= 1 && bytes <= 256;
}

function isDigest(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
}

function isOperationTotalMs(value: unknown): value is number {
  if (canonicalSafeIntegerDecimalBytes(value) === undefined) return false;
  return typeof value === "number" && value >= MIN_TOTAL_MS && value <= MAX_TOTAL_MS;
}

function copySessionRef(
  input: unknown,
): ProductFunctionPreparationBeginIntentValueV1["sessionRef"] {
  canonicalExactRefBytes(input as never, "session");
  const snapshot = input as {
    readonly kind: "session";
    readonly id: string;
    readonly revision: number;
  };
  return Object.freeze({
    kind: "session" as const,
    id: snapshot.id,
    revision: snapshot.revision,
  });
}

export function compileProductFunctionPreparationBeginIntentV1(
  input: unknown,
): ProductFunctionPreparationBeginIntentResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const operationId = root.get("operationId");
    const attemptId = root.get("attemptId");
    const commandFingerprint = root.get("commandFingerprint");
    const inputValueFingerprint = root.get("inputValueFingerprint");
    const operationTotalMs = root.get("operationTotalMs");
    const idempotencyKey = root.get("idempotencyKey");
    if (
      !isDerivedKey(operationId) ||
      !isDerivedKey(attemptId) ||
      !isDigest(commandFingerprint) ||
      !isDigest(inputValueFingerprint) ||
      !isDerivedKey(idempotencyKey) ||
      !isOperationTotalMs(operationTotalMs)
    ) {
      return invalid();
    }
    const sessionRef = copySessionRef(root.get("sessionRef"));
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: 1 as const,
        kind: "product_function" as const,
        sessionRef,
        operationId,
        attemptId,
        commandFingerprint,
        inputValueFingerprint,
        operationTotalMs,
        idempotencyKey,
      }),
    });
  } catch {
    return invalid();
  }
}
