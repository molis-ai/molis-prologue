import { createRuntimeHostError } from "../../../kernel/runtime-error.js";
import { decodeExactRefV1 } from "../../../kernel/core/index.js";
import type { ExactRef } from "../../../kernel/identity.js";
import type { ProductFunctionPrepareFreezeOnlyPortV1 } from "../ports/prepare-freeze.js";

export interface ProductFunctionPrepareContractFreezePort<Result = unknown> {
  freezeContracts(input: unknown): Promise<Result>;
}

type ContractResource = Readonly<{
  readonly ref: ExactRef<"contract">;
  readonly expectedFingerprint: `sha256:${string}`;
}>;

const FACTORY_KEYS = Object.freeze(["contractFreeze", "capabilityContextDigest"] as const);
const INPUT_KEYS = Object.freeze([
  "sessionRef",
  "operationRef",
  "inputContractRef",
  "inputContractFingerprint",
  "outputContractRef",
  "outputContractFingerprint",
  "idempotencyKey",
] as const);
const FORBIDDEN = Object.freeze([
  "capabilityContextDigest",
  "owner",
  "callback",
  "execute",
  "functionRef",
  "Date",
] as const);
const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;
const KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const TEXT_ENCODER = new TextEncoder();

function invalid(): never {
  throw Object.freeze({
    code: "FUNCTION_PREPARE_INPUT_INVALID" as const,
    retry: "never" as const,
    recovery: "fix_input" as const,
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
  forbidden: readonly string[] = FORBIDDEN,
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set<string>(required);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allow.has(key) || forbidden.includes(key)) {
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

function isIdempotencyKey(value: unknown): value is string {
  if (typeof value !== "string" || !KEY_PATTERN.test(value)) return false;
  const bytes = TEXT_ENCODER.encode(value).byteLength;
  return bytes >= 1 && bytes <= 256;
}

function ownMethod(input: unknown, key: string): ((payload: unknown) => Promise<unknown>) | undefined {
  if ((typeof input !== "object" && typeof input !== "function") || input === null) {
    return undefined;
  }
  try {
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    return descriptor && "value" in descriptor && typeof descriptor.value === "function"
      ? descriptor.value as (payload: unknown) => Promise<unknown>
      : undefined;
  } catch {
    return undefined;
  }
}

function copyRef<K extends "session" | "operation" | "contract">(
  input: unknown,
  kind: K,
): ExactRef<K> {
  const decoded = decodeExactRefV1(input, kind);
  if (decoded.status !== "ok") invalid();
  return decoded.value;
}

function sameRef(left: ExactRef<"contract">, right: ExactRef<"contract">): boolean {
  return left.kind === right.kind && left.id === right.id && left.revision === right.revision;
}

function compareContract(left: ContractResource, right: ContractResource): number {
  if (left.ref.id < right.ref.id) return -1;
  if (left.ref.id > right.ref.id) return 1;
  if (left.ref.revision < right.ref.revision) return -1;
  if (left.ref.revision > right.ref.revision) return 1;
  return 0;
}

export function createProductFunctionPrepareContractFreeze<Result>(
  input: Readonly<{
    readonly contractFreeze: ProductFunctionPrepareFreezeOnlyPortV1<"contract", Result>;
    readonly capabilityContextDigest: `sha256:${string}`;
  }>,
): ProductFunctionPrepareContractFreezePort<Result>;
export function createProductFunctionPrepareContractFreeze<Result = unknown>(
  input: unknown,
): ProductFunctionPrepareContractFreezePort<Result>;
export function createProductFunctionPrepareContractFreeze<Result = unknown>(
  input: unknown,
): ProductFunctionPrepareContractFreezePort<Result> {
  const factory = readClosed(input, FACTORY_KEYS, Object.freeze([]));
  const contractHost = factory?.get("contractFreeze");
  const capabilityContextDigest = factory?.get("capabilityContextDigest");
  const contractFreeze = ownMethod(contractHost, "freeze");
  if (!factory || !contractFreeze || !isDigest(capabilityContextDigest)) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const freezeContracts = async (
    raw: unknown,
  ): Promise<Result> => {
    try {
      const root = readClosed(raw, INPUT_KEYS);
      if (!root) invalid();
      const idempotencyKey = root.get("idempotencyKey");
      const inputContractFingerprint = root.get("inputContractFingerprint");
      const outputContractFingerprint = root.get("outputContractFingerprint");
      if (
        !isIdempotencyKey(idempotencyKey) ||
        !isDigest(inputContractFingerprint) ||
        !isDigest(outputContractFingerprint)
      ) {
        invalid();
      }
      const sessionRef = copyRef(root.get("sessionRef"), "session");
      const operationRef = copyRef(root.get("operationRef"), "operation");
      const inputContractRef = copyRef(root.get("inputContractRef"), "contract");
      const outputContractRef = copyRef(root.get("outputContractRef"), "contract");
      if (sameRef(inputContractRef, outputContractRef)) invalid();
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
      return await contractFreeze.call(contractHost, Object.freeze({
        sessionRef,
        operationRef,
        resources: Object.freeze(ordered),
        capabilityContextDigest,
        idempotencyKey,
      })) as Result;
    } catch (error) {
      if (
        typeof error === "object" &&
        error !== null &&
        Object.prototype.hasOwnProperty.call(error, "code")
      ) {
        throw error;
      }
      invalid();
    }
  };
  return Object.freeze({ freezeContracts });
}
