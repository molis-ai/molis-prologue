import { createRuntimeHostError } from "../runtime-error.js";
import { createAdminError } from "./errors.js";
import { canonicalExactRefBytes } from "./exact-ref.js";
import type { FrozenResourceReceipt } from "./freeze-service.js";
import { compileProductFunctionPrepareFreezePlanV1 } from "./prepare-freeze-plan.js";

export type ProductFunctionPrepareFreezePersistValueV1<
  FunctionDefinition,
  ContractDefinition,
> = Readonly<{
  readonly functionReceipt: FrozenResourceReceipt<"product-function", FunctionDefinition>;
  readonly contractReceipt: FrozenResourceReceipt<"contract", ContractDefinition>;
}>;

export interface ProductFunctionPrepareFreezePersistPort<
  FunctionDefinition,
  ContractDefinition,
> {
  persist(
    input: unknown,
  ): Promise<ProductFunctionPrepareFreezePersistValueV1<FunctionDefinition, ContractDefinition>>;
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

type FreezeFn<K extends "product-function" | "contract", Definition> = (
  input: unknown,
) => Promise<FrozenResourceReceipt<K, Definition>>;

function invalid(): never {
  throw createAdminError({ code: "ADMIN_INPUT_INVALID" });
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
  canonicalExactRefBytes(input as never, kind);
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

export function createProductFunctionPrepareFreezePersist<
  FunctionDefinition,
  ContractDefinition,
>(
  input: unknown,
): ProductFunctionPrepareFreezePersistPort<FunctionDefinition, ContractDefinition> {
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
  ): Promise<ProductFunctionPrepareFreezePersistValueV1<FunctionDefinition, ContractDefinition>> => {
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
      })) as FrozenResourceReceipt<"product-function", FunctionDefinition>;
      const contractReceipt = await contractFreeze.call(contractHost, Object.freeze({
        sessionRef,
        operationRef,
        resources: compiled.value.contractResources,
        capabilityContextDigest,
        idempotencyKey: contractIdempotencyKey,
      })) as FrozenResourceReceipt<"contract", ContractDefinition>;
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
