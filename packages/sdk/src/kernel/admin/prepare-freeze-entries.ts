import { compileProductFunctionPrepareFreezePlanV1 } from "./prepare-freeze-plan.js";
import { canonicalExactRefBytes } from "./exact-ref.js";
import type { ProductFunctionPrepareFreezePlanValueV1 } from "./prepare-freeze-plan.js";

export type ProductFunctionPrepareFreezeEntriesResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ProductFunctionPrepareFreezePlanValueV1;
    }>
  | Readonly<{ readonly status: "error"; readonly code: "ADMIN_INPUT_INVALID" }>;

const ROOT_KEYS = Object.freeze([
  "functionRef",
  "functionFingerprint",
  "inputContractRef",
  "inputContractFingerprint",
  "outputContractRef",
  "outputContractFingerprint",
  "functionEntries",
  "contractEntries",
] as const);
const ENTRY_KEYS = Object.freeze(["ref", "expectedFingerprint"] as const);
const FORBIDDEN = Object.freeze([
  "capabilityContextDigest",
  "owner",
  "callback",
  "execute",
  "fingerprint",
  "ownerNamespaceDigest",
  "receiptDigest",
] as const);
const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;

function invalid(): ProductFunctionPrepareFreezeEntriesResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "ADMIN_INPUT_INVALID" as const,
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

function copyRef<K extends "product-function" | "contract">(
  input: unknown,
  kind: K,
): Readonly<{ readonly kind: K; readonly id: string; readonly revision: number }> | undefined {
  try {
    canonicalExactRefBytes(input as never, kind);
  } catch {
    return undefined;
  }
  const snapshot = input as { readonly kind: K; readonly id: string; readonly revision: number };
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

function readDenseArray(input: unknown, length: number): readonly unknown[] | undefined {
  if (!Array.isArray(input) || Object.getPrototypeOf(input) !== Array.prototype) return undefined;
  if (input.length !== length) return undefined;
  try {
    const keys = Reflect.ownKeys(input);
    if (keys.length !== length + 1) return undefined;
    for (let index = 0; index < length; index += 1) {
      const key = String(index);
      if (!keys.includes(key)) return undefined;
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (
        descriptor === undefined ||
        !isDataDescriptor(descriptor) ||
        descriptor.enumerable !== true
      ) {
        return undefined;
      }
    }
    if (!keys.includes("length")) return undefined;
    return input;
  } catch {
    return undefined;
  }
}

function readEntry<K extends "product-function" | "contract">(
  input: unknown,
  kind: K,
): Readonly<{
  readonly ref: Readonly<{ readonly kind: K; readonly id: string; readonly revision: number }>;
  readonly expectedFingerprint: `sha256:${string}`;
}> | undefined {
  const closed = readClosed(input, ENTRY_KEYS);
  if (!closed) return undefined;
  const fingerprint = closed.get("expectedFingerprint");
  const ref = copyRef(closed.get("ref"), kind);
  if (!ref || !isDigest(fingerprint)) return undefined;
  return Object.freeze({
    ref,
    expectedFingerprint: fingerprint,
  });
}

function sameEntry(
  left: Readonly<{
    readonly ref: Readonly<{ readonly kind: string; readonly id: string; readonly revision: number }>;
    readonly expectedFingerprint: string;
  }>,
  right: Readonly<{
    readonly ref: Readonly<{ readonly kind: string; readonly id: string; readonly revision: number }>;
    readonly expectedFingerprint: string;
  }>,
): boolean {
  return sameRef(left.ref, right.ref) && left.expectedFingerprint === right.expectedFingerprint;
}

export function verifyProductFunctionPrepareFreezeEntriesV1(
  input: unknown,
): ProductFunctionPrepareFreezeEntriesResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const planned = compileProductFunctionPrepareFreezePlanV1(Object.freeze({
      functionRef: root.get("functionRef"),
      functionFingerprint: root.get("functionFingerprint"),
      inputContractRef: root.get("inputContractRef"),
      inputContractFingerprint: root.get("inputContractFingerprint"),
      outputContractRef: root.get("outputContractRef"),
      outputContractFingerprint: root.get("outputContractFingerprint"),
    }));
    if (planned.status !== "ok") return invalid();
    const functionRows = readDenseArray(root.get("functionEntries"), 1);
    const contractRows = readDenseArray(root.get("contractEntries"), 2);
    if (!functionRows || !contractRows) return invalid();
    const functionEntry = readEntry(functionRows[0], "product-function");
    const contractEntry0 = readEntry(contractRows[0], "contract");
    const contractEntry1 = readEntry(contractRows[1], "contract");
    if (!functionEntry || !contractEntry0 || !contractEntry1) return invalid();
    if (!sameEntry(functionEntry, planned.value.functionResources[0])) return invalid();
    if (!sameEntry(contractEntry0, planned.value.contractResources[0])) return invalid();
    if (!sameEntry(contractEntry1, planned.value.contractResources[1])) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: planned.value,
    });
  } catch {
    return invalid();
  }
}
