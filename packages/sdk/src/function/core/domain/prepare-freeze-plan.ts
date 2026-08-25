import { decodeExactRefV1 } from "../../../kernel/core/index.js";
import type { ExactRef } from "../../../kernel/identity.js";

export interface ProductFunctionPrepareFreezeResourceV1<
  K extends "product-function" | "contract",
> {
  readonly ref: ExactRef<K>;
  readonly expectedFingerprint: `sha256:${string}`;
}

export type ProductFunctionPrepareFreezePlanValueV1 = Readonly<{
  readonly functionResources: readonly [
    ProductFunctionPrepareFreezeResourceV1<"product-function">,
  ];
  readonly contractResources: readonly [
    ProductFunctionPrepareFreezeResourceV1<"contract">,
    ProductFunctionPrepareFreezeResourceV1<"contract">,
  ];
}>;

export type ProductFunctionPrepareFreezePlanResultV1 =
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
] as const);
const FORBIDDEN = Object.freeze([
  "capabilityContextDigest",
  "owner",
  "callback",
  "execute",
  "fingerprint",
  "ownerNamespaceDigest",
] as const);
const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;

function invalid(): ProductFunctionPrepareFreezePlanResultV1 {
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
): ProductFunctionPrepareFreezeResourceV1<K>["ref"] {
  const decoded = decodeExactRefV1(input, kind);
  if (decoded.status !== "ok") throw new TypeError("invalid exact ref");
  return decoded.value;
}

function sameRef(
  left: ProductFunctionPrepareFreezeResourceV1<"contract">["ref"],
  right: ProductFunctionPrepareFreezeResourceV1<"contract">["ref"],
): boolean {
  return left.kind === right.kind && left.id === right.id && left.revision === right.revision;
}

function compareContract(
  left: ProductFunctionPrepareFreezeResourceV1<"contract">,
  right: ProductFunctionPrepareFreezeResourceV1<"contract">,
): number {
  if (left.ref.id < right.ref.id) return -1;
  if (left.ref.id > right.ref.id) return 1;
  if (left.ref.revision < right.ref.revision) return -1;
  if (left.ref.revision > right.ref.revision) return 1;
  return 0;
}

export function compileProductFunctionPrepareFreezePlanV1(
  input: unknown,
): ProductFunctionPrepareFreezePlanResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const functionFingerprint = root.get("functionFingerprint");
    const inputContractFingerprint = root.get("inputContractFingerprint");
    const outputContractFingerprint = root.get("outputContractFingerprint");
    if (
      !isDigest(functionFingerprint) ||
      !isDigest(inputContractFingerprint) ||
      !isDigest(outputContractFingerprint)
    ) {
      return invalid();
    }
    const functionRef = copyRef(root.get("functionRef"), "product-function");
    const inputContractRef = copyRef(root.get("inputContractRef"), "contract");
    const outputContractRef = copyRef(root.get("outputContractRef"), "contract");
    if (sameRef(inputContractRef, outputContractRef)) return invalid();
    const inputEntry = Object.freeze({
      ref: inputContractRef,
      expectedFingerprint: inputContractFingerprint,
    });
    const outputEntry = Object.freeze({
      ref: outputContractRef,
      expectedFingerprint: outputContractFingerprint,
    });
    const ordered =
      compareContract(inputEntry, outputEntry) <= 0
        ? [inputEntry, outputEntry]
        : [outputEntry, inputEntry];
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        functionResources: Object.freeze([
          Object.freeze({
            ref: functionRef,
            expectedFingerprint: functionFingerprint,
          }),
        ]) as ProductFunctionPrepareFreezePlanValueV1["functionResources"],
        contractResources: Object.freeze(ordered) as ProductFunctionPrepareFreezePlanValueV1["contractResources"],
      }),
    });
  } catch {
    return invalid();
  }
}
