import { createRuntimeHostError } from "../../../kernel/runtime-error.js";
import { decodeExactRefV1 } from "../../../kernel/core/index.js";
import { compileProductFunctionPrepareFreezePlanV1 } from "../domain/prepare-freeze-plan.js";
import type { ProductFunctionPrepareFreezeOnlyPortV1 } from "../ports/prepare-freeze.js";

export type ProductFunctionPrepareFreezePersistValueV1<
  FunctionReceipt,
  ContractReceipt,
> = Readonly<{
  readonly functionReceipt: FunctionReceipt;
  readonly contractReceipt: ContractReceipt;
}>;

export interface ProductFunctionPrepareFreezePersistPort<
  FunctionReceipt = unknown,
  ContractReceipt = unknown,
> {
  persist(
    input: unknown,
  ): Promise<ProductFunctionPrepareFreezePersistValueV1<FunctionReceipt, ContractReceipt>>;
}

const FACTORY_KEYS = Object.freeze([
  "functionFreeze",
  "contractFreeze",
  "capabilityContextDigest",
] as const);
const PERSIST_KEYS = Object.freeze([
  "sessionRef",
  "operationRef",
  "functionRef",
  "functionFingerprint",
  "inputContractRef",
  "inputContractFingerprint",
  "outputContractRef",
  "outputContractFingerprint",
  "functionIdempotencyKey",
  "contractIdempotencyKey",
] as const);
const FORBIDDEN = Object.freeze([
  "capabilityContextDigest",
  "owner",
  "callback",
  "execute",
  "ownerNamespaceDigest",
  "Date",
  "clock",
] as const);
const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;
const KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const TEXT_ENCODER = new TextEncoder();

function invalid(): never {
  const error = new Error("ADMIN_INPUT_INVALID");
  Object.defineProperties(error, {
    code: { configurable: false, enumerable: true, value: "ADMIN_INPUT_INVALID", writable: false },
    retry: { configurable: false, enumerable: true, value: "never", writable: false },
    recovery: { configurable: false, enumerable: true, value: "fix_input", writable: false },
    stack: { configurable: false, enumerable: false, value: undefined, writable: false },
  });
  throw Object.freeze(error);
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

function copyRef<K extends "session" | "operation">(
  input: unknown,
  kind: K,
): Readonly<{ readonly kind: K; readonly id: string; readonly revision: number }> {
  const decoded = decodeExactRefV1(input, kind);
  if (decoded.status !== "ok") invalid();
  return decoded.value;
}

export function createProductFunctionPrepareFreezePersist<FunctionReceipt, ContractReceipt>(
  input: Readonly<{
    readonly functionFreeze: ProductFunctionPrepareFreezeOnlyPortV1<
      "product-function",
      FunctionReceipt
    >;
    readonly contractFreeze: ProductFunctionPrepareFreezeOnlyPortV1<"contract", ContractReceipt>;
    readonly capabilityContextDigest: `sha256:${string}`;
  }>,
): ProductFunctionPrepareFreezePersistPort<FunctionReceipt, ContractReceipt>;
export function createProductFunctionPrepareFreezePersist<
  FunctionReceipt = unknown,
  ContractReceipt = unknown,
>(
  input: unknown,
): ProductFunctionPrepareFreezePersistPort<FunctionReceipt, ContractReceipt>;
export function createProductFunctionPrepareFreezePersist<
  FunctionReceipt = unknown,
  ContractReceipt = unknown,
>(
  input: unknown,
): ProductFunctionPrepareFreezePersistPort<FunctionReceipt, ContractReceipt> {
  const factory = readClosed(input, FACTORY_KEYS, Object.freeze([]));
  const functionHost = factory?.get("functionFreeze");
  const contractHost = factory?.get("contractFreeze");
  const capabilityContextDigest = factory?.get("capabilityContextDigest");
  const functionFreeze = ownMethod(functionHost, "freeze");
  const contractFreeze = ownMethod(contractHost, "freeze");
  if (!factory || !functionFreeze || !contractFreeze || !isDigest(capabilityContextDigest)) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const persist = async (
    raw: unknown,
  ): Promise<ProductFunctionPrepareFreezePersistValueV1<FunctionReceipt, ContractReceipt>> => {
    try {
      const root = readClosed(raw, PERSIST_KEYS);
      if (!root) invalid();
      const functionIdempotencyKey = root.get("functionIdempotencyKey");
      const contractIdempotencyKey = root.get("contractIdempotencyKey");
      if (!isIdempotencyKey(functionIdempotencyKey) || !isIdempotencyKey(contractIdempotencyKey)) {
        invalid();
      }
      const sessionRef = copyRef(root.get("sessionRef"), "session");
      const operationRef = copyRef(root.get("operationRef"), "operation");
      const planInput = Object.freeze({
        functionRef: root.get("functionRef"),
        functionFingerprint: root.get("functionFingerprint"),
        inputContractRef: root.get("inputContractRef"),
        inputContractFingerprint: root.get("inputContractFingerprint"),
        outputContractRef: root.get("outputContractRef"),
        outputContractFingerprint: root.get("outputContractFingerprint"),
      });
      const compiled = compileProductFunctionPrepareFreezePlanV1(planInput);
      if (compiled.status !== "ok") invalid();
      const functionReceipt = await functionFreeze.call(functionHost, Object.freeze({
        sessionRef,
        operationRef,
        resources: compiled.value.functionResources,
        capabilityContextDigest,
        idempotencyKey: functionIdempotencyKey,
      })) as FunctionReceipt;
      const contractReceipt = await contractFreeze.call(contractHost, Object.freeze({
        sessionRef,
        operationRef,
        resources: compiled.value.contractResources,
        capabilityContextDigest,
        idempotencyKey: contractIdempotencyKey,
      })) as ContractReceipt;
      return Object.freeze({
        functionReceipt,
        contractReceipt,
      });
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
  return Object.freeze({ persist });
}
