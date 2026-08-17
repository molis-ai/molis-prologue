import { verifyProductFunctionPreparationBindingInputResourceV1 } from "./prepare-binding-input-resource.js";

export type ProductFunctionPreparationBindingInputValidationValueV1 = Readonly<{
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
  readonly inputValidationReceipt: Readonly<{
    readonly schemaVersion: 1;
    readonly outcome: "valid";
    readonly completedStage: "schema";
    readonly definitionFingerprint: `sha256:${string}`;
    readonly schemaFingerprint: `sha256:${string}`;
    readonly limitsFingerprint: `sha256:${string}`;
    readonly canonicalJsonUtf8Bytes: number;
    readonly valueFingerprint: `sha256:${string}`;
    readonly issues: readonly [];
    readonly issuesTruncated: false;
    readonly issuesDigest: `sha256:${string}`;
    readonly receiptDigest: `sha256:${string}`;
  }>;
}>;

export type ProductFunctionPreparationBindingInputValidationResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ProductFunctionPreparationBindingInputValidationValueV1;
    }>
  | Readonly<{ readonly status: "error"; readonly code: "CONTRACT_MISMATCH" }>;

const ROOT_KEYS = Object.freeze([
  "sessionRef",
  "operationRef",
  "attemptRef",
  "inputResource",
  "inputValidationReceipt",
] as const);
const RECEIPT_KEYS = Object.freeze([
  "schemaVersion",
  "outcome",
  "completedStage",
  "definitionFingerprint",
  "schemaFingerprint",
  "limitsFingerprint",
  "canonicalJsonUtf8Bytes",
  "valueFingerprint",
  "issues",
  "issuesTruncated",
  "issuesDigest",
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

function mismatch(): ProductFunctionPreparationBindingInputValidationResultV1 {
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

function isEmptyIssues(value: unknown): value is readonly [] {
  return Array.isArray(value) &&
    Object.getPrototypeOf(value) === Array.prototype &&
    value.length === 0;
}

export function verifyProductFunctionPreparationBindingInputValidationV1(
  input: unknown,
): ProductFunctionPreparationBindingInputValidationResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return mismatch();
    const resource = verifyProductFunctionPreparationBindingInputResourceV1(Object.freeze({
      sessionRef: root.get("sessionRef"),
      operationRef: root.get("operationRef"),
      attemptRef: root.get("attemptRef"),
      inputResource: root.get("inputResource"),
    }));
    if (resource.status !== "ok") return mismatch();
    const receipt = readClosed(root.get("inputValidationReceipt"), RECEIPT_KEYS);
    if (!receipt) return mismatch();
    if (receipt.get("schemaVersion") !== 1) return mismatch();
    if (receipt.get("outcome") !== "valid") return mismatch();
    if (receipt.get("completedStage") !== "schema") return mismatch();
    if (receipt.get("issuesTruncated") !== false) return mismatch();
    const issues = receipt.get("issues");
    const definitionFingerprint = receipt.get("definitionFingerprint");
    const schemaFingerprint = receipt.get("schemaFingerprint");
    const limitsFingerprint = receipt.get("limitsFingerprint");
    const valueFingerprint = receipt.get("valueFingerprint");
    const issuesDigest = receipt.get("issuesDigest");
    const receiptDigest = receipt.get("receiptDigest");
    const canonicalJsonUtf8Bytes = receipt.get("canonicalJsonUtf8Bytes");
    if (
      !isEmptyIssues(issues) ||
      !isDigest(definitionFingerprint) ||
      !isDigest(schemaFingerprint) ||
      !isDigest(limitsFingerprint) ||
      !isDigest(valueFingerprint) ||
      !isDigest(issuesDigest) ||
      !isDigest(receiptDigest)
    ) {
      return mismatch();
    }
    const verified = resource.value.inputResource;
    if (
      !Object.is(canonicalJsonUtf8Bytes, verified.canonicalJsonUtf8Bytes) ||
      valueFingerprint !== verified.valueFingerprint
    ) {
      return mismatch();
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        inputResource: verified,
        inputValidationReceipt: Object.freeze({
          schemaVersion: 1 as const,
          outcome: "valid" as const,
          completedStage: "schema" as const,
          definitionFingerprint,
          schemaFingerprint,
          limitsFingerprint,
          canonicalJsonUtf8Bytes: verified.canonicalJsonUtf8Bytes,
          valueFingerprint,
          issues: Object.freeze([]) as readonly [],
          issuesTruncated: false as const,
          issuesDigest,
          receiptDigest,
        }),
      }),
    });
  } catch {
    return mismatch();
  }
}
