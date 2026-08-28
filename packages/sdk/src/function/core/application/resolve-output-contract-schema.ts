import { decodeExactRefV1 } from "../../../kernel/core/index.js";
import type { ExactRef } from "../../../kernel/identity.js";
import type { ContractAdminServiceV1 } from "./contract-admin.js";
import {
  compileContractDefinitionV1,
  type CompiledJsonSchemaV1,
  type ContractSnapshot,
} from "../domain/contract.js";

export type OutputContractSchemaResolutionErrorCodeV1 =
  | "OUTPUT_CONTRACT_RESOLVER_INVALID"
  | "OUTPUT_CONTRACT_INPUT_INVALID"
  | "OUTPUT_CONTRACT_STALE"
  | "OUTPUT_CONTRACT_RELATION_MISMATCH";

export type OutputContractSchemaResolutionErrorV1 =
  | (Error & Readonly<{
      code: "OUTPUT_CONTRACT_RESOLVER_INVALID";
      retry: "never";
      recovery: "recompose_runtime";
    }>)
  | (Error & Readonly<{
      code: "OUTPUT_CONTRACT_INPUT_INVALID";
      retry: "never";
      recovery: "fix_input";
    }>)
  | (Error & Readonly<{
      code: "OUTPUT_CONTRACT_STALE";
      retry: "never";
      recovery: "refresh_ref";
    }>)
  | (Error & Readonly<{
      code: "OUTPUT_CONTRACT_RELATION_MISMATCH";
      retry: "never";
      recovery: "reconcile";
    }>);

export interface OutputContractSchemaResolutionInputV1 {
  readonly schemaVersion: 1;
  readonly outputContract: ExactRef<"contract">;
}

export interface OutputContractSchemaResolutionV1 {
  readonly schemaVersion: 1;
  readonly outputContract: ExactRef<"contract">;
  readonly compiledSchema: CompiledJsonSchemaV1;
  readonly schemaFingerprint: `sha256:${string}`;
  readonly definitionFingerprint: `sha256:${string}`;
}

export interface OutputContractSchemaResolverV1 {
  resolve(
    input: OutputContractSchemaResolutionInputV1,
  ): Promise<OutputContractSchemaResolutionV1>;
}

type CapturedContractGetV1 = (
  this: object,
  ref: ExactRef<"contract">,
) => Promise<ContractSnapshot<unknown>>;

type ErrorRecoveryV1 = OutputContractSchemaResolutionErrorV1["recovery"];

const FACTORY_KEYS = Object.freeze(["schemaVersion", "contracts"] as const);
const CONTRACT_SERVICE_KEYS = Object.freeze([
  "create",
  "update",
  "delete",
  "get",
  "list",
] as const);
const RESOLVE_KEYS = Object.freeze(["schemaVersion", "outputContract"] as const);

function hasExactStringKeys(
  keys: readonly PropertyKey[],
  expected: readonly string[],
): boolean {
  if (keys.length !== expected.length) {
    return false;
  }
  return keys.every((key) => typeof key === "string" && expected.includes(key));
}

function readClosedOwnDataValues(
  input: unknown,
  expectedKeys: readonly string[],
): readonly unknown[] | undefined {
  if (typeof input !== "object" || input === null) {
    return undefined;
  }
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) {
      return undefined;
    }
    const keys = Reflect.ownKeys(input);
    if (!hasExactStringKeys(keys, expectedKeys)) {
      return undefined;
    }
    const values: unknown[] = [];
    for (const key of expectedKeys) {
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (
        descriptor === undefined ||
        !("value" in descriptor) ||
        descriptor.enumerable !== true
      ) {
        return undefined;
      }
      values.push(descriptor.value);
    }
    return values;
  } catch {
    return undefined;
  }
}

function createResolutionError(
  code: OutputContractSchemaResolutionErrorCodeV1,
): OutputContractSchemaResolutionErrorV1 {
  let recovery: ErrorRecoveryV1;
  switch (code) {
    case "OUTPUT_CONTRACT_RESOLVER_INVALID":
      recovery = "recompose_runtime";
      break;
    case "OUTPUT_CONTRACT_INPUT_INVALID":
      recovery = "fix_input";
      break;
    case "OUTPUT_CONTRACT_STALE":
      recovery = "refresh_ref";
      break;
    case "OUTPUT_CONTRACT_RELATION_MISMATCH":
      recovery = "reconcile";
      break;
  }
  const error = new Error(code) as OutputContractSchemaResolutionErrorV1;
  Object.defineProperties(error, {
    message: {
      configurable: false,
      enumerable: false,
      value: code,
      writable: false,
    },
    stack: {
      configurable: false,
      enumerable: false,
      value: undefined,
      writable: false,
    },
    code: {
      configurable: false,
      enumerable: true,
      value: code,
      writable: false,
    },
    retry: {
      configurable: false,
      enumerable: true,
      value: "never",
      writable: false,
    },
    recovery: {
      configurable: false,
      enumerable: true,
      value: recovery,
      writable: false,
    },
  });
  return Object.freeze(error);
}

function resolverInvalid(): never {
  throw createResolutionError("OUTPUT_CONTRACT_RESOLVER_INVALID");
}

function inputInvalid(): never {
  throw createResolutionError("OUTPUT_CONTRACT_INPUT_INVALID");
}

function stale(): never {
  throw createResolutionError("OUTPUT_CONTRACT_STALE");
}

function relationMismatch(): never {
  throw createResolutionError("OUTPUT_CONTRACT_RELATION_MISMATCH");
}

function readDependencyErrorCode(error: unknown): unknown {
  if (typeof error !== "object" || error === null) {
    return undefined;
  }
  try {
    const descriptor = Object.getOwnPropertyDescriptor(error, "code");
    return descriptor !== undefined && "value" in descriptor
      ? descriptor.value
      : undefined;
  } catch {
    return undefined;
  }
}

function sameContractRef(
  left: ExactRef<"contract">,
  right: ExactRef<"contract">,
): boolean {
  return left.kind === right.kind &&
    left.id === right.id &&
    left.revision === right.revision;
}

export function createOutputContractSchemaResolverV1(input: Readonly<{
  schemaVersion: 1;
  contracts: ContractAdminServiceV1;
}>): OutputContractSchemaResolverV1 {
  const factoryValues = readClosedOwnDataValues(input, FACTORY_KEYS);
  if (factoryValues === undefined || factoryValues[0] !== 1) {
    return resolverInvalid();
  }
  const originalReceiver = factoryValues[1];
  const serviceValues = readClosedOwnDataValues(originalReceiver, CONTRACT_SERVICE_KEYS);
  if (
    serviceValues === undefined ||
    serviceValues.some((method) => typeof method !== "function")
  ) {
    return resolverInvalid();
  }
  const capturedGet = serviceValues[3] as CapturedContractGetV1;

  const resolve = async (
    raw: OutputContractSchemaResolutionInputV1,
  ): Promise<OutputContractSchemaResolutionV1> => {
    const resolveValues = readClosedOwnDataValues(raw, RESOLVE_KEYS);
    if (resolveValues === undefined || resolveValues[0] !== 1) {
      return inputInvalid();
    }
    const decoded = decodeExactRefV1(resolveValues[1], "contract");
    if (decoded.status !== "ok") {
      return inputInvalid();
    }
    const outputContract = decoded.value;

    let snapshot: ContractSnapshot<unknown>;
    try {
      snapshot = await Reflect.apply(capturedGet, originalReceiver, [outputContract]);
    } catch (error) {
      const code = readDependencyErrorCode(error);
      if (code === "CONTRACT_NOT_FOUND" || code === "CONTRACT_REVISION_CONFLICT") {
        return stale();
      }
      return relationMismatch();
    }

    try {
      if (!sameContractRef(snapshot.ref, outputContract) || snapshot.state !== "active") {
        return relationMismatch();
      }
      if (snapshot.definition.direction !== "output") {
        return relationMismatch();
      }
      const compiled = compileContractDefinitionV1(snapshot.definition);
      if (
        compiled.definition.contractId !== outputContract.id ||
        compiled.compiledSchema.schemaFingerprint !== snapshot.schemaFingerprint ||
        compiled.limitsFingerprint !== snapshot.limitsFingerprint ||
        compiled.definitionFingerprint !== snapshot.definitionFingerprint
      ) {
        return relationMismatch();
      }
      return Object.freeze({
        schemaVersion: 1 as const,
        outputContract,
        compiledSchema: compiled.compiledSchema,
        schemaFingerprint: compiled.compiledSchema.schemaFingerprint,
        definitionFingerprint: compiled.definitionFingerprint,
      });
    } catch {
      return relationMismatch();
    }
  };

  return Object.freeze({ resolve });
}
