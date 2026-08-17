import { digestProductFunctionPreparedInputResourceReceiptV1 } from "./prepare-input-receipt.js";
import { canonicalExactRefBytes } from "../../kernel/admin/exact-ref.js";

export type ProductFunctionPreparationBindingInputResourceValueV1 = Readonly<{
  readonly inputResource: Readonly<{
    readonly schemaVersion: 1;
    readonly resourceRef: Readonly<{ readonly kind: "result-resource"; readonly id: string; readonly revision: number }>;
    readonly sessionRef: Readonly<{ readonly kind: "session"; readonly id: string; readonly revision: number }>;
    readonly operationRef: Readonly<{ readonly kind: "operation"; readonly id: string; readonly revision: number }>;
    readonly attemptRef: Readonly<{ readonly kind: "attempt"; readonly id: string; readonly revision: number }>;
    readonly role: "preparation_input";
    readonly mediaType: "application/json";
    readonly canonicalJsonUtf8Bytes: number;
    readonly valueFingerprint: `sha256:${string}`;
    readonly contentDigest: `sha256:${string}`;
    readonly receiptDigest: `sha256:${string}`;
  }>;
}>;

export type ProductFunctionPreparationBindingInputResourceResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ProductFunctionPreparationBindingInputResourceValueV1;
    }>
  | Readonly<{ readonly status: "error"; readonly code: "CONTRACT_MISMATCH" }>;

const ROOT_KEYS = Object.freeze([
  "sessionRef",
  "operationRef",
  "attemptRef",
  "inputResource",
] as const);
const RECEIPT_KEYS = Object.freeze([
  "schemaVersion",
  "resourceRef",
  "sessionRef",
  "operationRef",
  "attemptRef",
  "role",
  "mediaType",
  "canonicalJsonUtf8Bytes",
  "valueFingerprint",
  "contentDigest",
  "receiptDigest",
] as const);
const FORBIDDEN = Object.freeze([
  "bindingKind",
  "bindingDigest",
  "preparedFingerprint",
  "promptBuilder",
  "body",
  "source",
  "callback",
  "execute",
  "Date",
] as const);
const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;

function mismatch(): ProductFunctionPreparationBindingInputResourceResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "CONTRACT_MISMATCH" as const,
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

function copyRef<K extends "session" | "operation" | "attempt" | "result-resource">(
  input: unknown,
  kind: K,
): Readonly<{ readonly kind: K; readonly id: string; readonly revision: number }> | undefined {
  try {
    canonicalExactRefBytes(input as never, kind);
  } catch {
    return undefined;
  }
  const snapshot = input as {
    readonly kind: K;
    readonly id: string;
    readonly revision: number;
  };
  return Object.freeze({
    kind,
    id: snapshot.id,
    revision: snapshot.revision,
  });
}

function sameRef(
  left: Readonly<{ readonly kind: string; readonly id: string; readonly revision: number }>,
  right: Readonly<{ readonly kind: string; readonly id: string; readonly revision: number }>,
): boolean {
  return left.kind === right.kind && left.id === right.id && left.revision === right.revision;
}

export function verifyProductFunctionPreparationBindingInputResourceV1(
  input: unknown,
): ProductFunctionPreparationBindingInputResourceResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return mismatch();
    const sessionRef = copyRef(root.get("sessionRef"), "session");
    const operationRef = copyRef(root.get("operationRef"), "operation");
    const attemptRef = copyRef(root.get("attemptRef"), "attempt");
    const receipt = readClosed(root.get("inputResource"), RECEIPT_KEYS);
    if (!sessionRef || !operationRef || !attemptRef || !receipt) return mismatch();
    if (receipt.get("schemaVersion") !== 1) return mismatch();
    if (receipt.get("role") !== "preparation_input") return mismatch();
    if (receipt.get("mediaType") !== "application/json") return mismatch();
    const receiptDigest = receipt.get("receiptDigest");
    const valueFingerprint = receipt.get("valueFingerprint");
    const contentDigest = receipt.get("contentDigest");
    if (!isDigest(receiptDigest) || !isDigest(valueFingerprint) || !isDigest(contentDigest)) {
      return mismatch();
    }
    const resourceRef = copyRef(receipt.get("resourceRef"), "result-resource");
    const nestedSession = copyRef(receipt.get("sessionRef"), "session");
    const nestedOperation = copyRef(receipt.get("operationRef"), "operation");
    const nestedAttempt = copyRef(receipt.get("attemptRef"), "attempt");
    if (!resourceRef || !nestedSession || !nestedOperation || !nestedAttempt) return mismatch();
    if (
      !sameRef(sessionRef, nestedSession) ||
      !sameRef(operationRef, nestedOperation) ||
      !sameRef(attemptRef, nestedAttempt)
    ) {
      return mismatch();
    }
    const digested = digestProductFunctionPreparedInputResourceReceiptV1(Object.freeze({
      resourceRef,
      sessionRef: nestedSession,
      operationRef: nestedOperation,
      attemptRef: nestedAttempt,
      canonicalJsonUtf8Bytes: receipt.get("canonicalJsonUtf8Bytes"),
      valueFingerprint,
      contentDigest,
    }));
    if (digested.status !== "ok" || digested.value.preparedInputResourceReceiptDigest !== receiptDigest) {
      return mismatch();
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        inputResource: Object.freeze({
          schemaVersion: 1 as const,
          resourceRef,
          sessionRef: nestedSession,
          operationRef: nestedOperation,
          attemptRef: nestedAttempt,
          role: "preparation_input" as const,
          mediaType: "application/json" as const,
          canonicalJsonUtf8Bytes: receipt.get("canonicalJsonUtf8Bytes") as number,
          valueFingerprint,
          contentDigest,
          receiptDigest,
        }),
      }),
    });
  } catch {
    return mismatch();
  }
}
