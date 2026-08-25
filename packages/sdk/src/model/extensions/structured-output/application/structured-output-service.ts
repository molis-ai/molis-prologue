import { decodeExactRefV1 } from "../../../../kernel/core/index.js";
import type { ExactRef } from "../../../../kernel/identity.js";

export type StructuredOutputErrorCode = "MODEL_INPUT_INVALID";

export type StructuredOutputError = Readonly<{
  readonly name: "ModelDomainError";
  readonly code: StructuredOutputErrorCode;
  readonly retry: "never";
  readonly recovery: "fix_input";
}>;

export type StructuredOutputFinalizeResultV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly status: "valid";
}>;

export interface StructuredOutputServiceV1 {
  finalize(input: unknown): Promise<StructuredOutputFinalizeResultV1>;
}

const FACTORY_KEYS = Object.freeze(["contracts", "resources"] as const);
const FINALIZE_KEYS = Object.freeze(["schemaVersion", "resultRef"] as const);

type ClosedValues = ReadonlyMap<string, unknown>;

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function readClosed(input: unknown, required: readonly string[]): ClosedValues | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set(required);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allow.has(key)) return undefined;
      const descriptor = Reflect.getOwnPropertyDescriptor(input, key);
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

export function createStructuredOutputError(
  code: StructuredOutputErrorCode = "MODEL_INPUT_INVALID",
): StructuredOutputError {
  return Object.freeze({
    name: "ModelDomainError",
    code,
    retry: "never",
    recovery: "fix_input",
  });
}

function invalid(): never {
  throw createStructuredOutputError();
}

function copyRef<K extends string>(input: unknown, kind: K): ExactRef<K> {
  const decoded = decodeExactRefV1(input, kind);
  if (decoded.status !== "ok") return invalid();
  return decoded.value;
}

function isContracts(value: unknown): value is Readonly<{
  validate(input: unknown): Promise<unknown>;
}> {
  if (typeof value !== "object" || value === null) return false;
  try {
    return typeof Reflect.get(value, "validate") === "function";
  } catch {
    return false;
  }
}

function isResources(value: unknown): value is Readonly<{
  readBounded(input: unknown): Promise<unknown>;
}> {
  if (typeof value !== "object" || value === null) return false;
  try {
    return typeof Reflect.get(value, "readBounded") === "function";
  } catch {
    return false;
  }
}

export function createStructuredOutputServiceV1(input: unknown): StructuredOutputServiceV1 {
  const factory = readClosed(input, FACTORY_KEYS);
  if (!factory) return invalid();
  const contracts = factory.get("contracts");
  const resources = factory.get("resources");
  if (!isContracts(contracts) || !isResources(resources)) return invalid();
  return Object.freeze({
    async finalize(raw: unknown): Promise<StructuredOutputFinalizeResultV1> {
      const root = readClosed(raw, FINALIZE_KEYS);
      if (!root || root.get("schemaVersion") !== 1) return invalid();
      const resultRef = copyRef(root.get("resultRef"), "result-resource");
      const pin = Object.freeze({
        kind: resultRef.kind,
        id: resultRef.id,
        revision: resultRef.revision,
      });
      try {
        await resources.readBounded(Object.freeze({
          schemaVersion: 1 as const,
          kind: "validation-read" as const,
          resultRef: pin,
        }));
      } catch {
        return invalid();
      }
      try {
        await contracts.validate(Object.freeze({
          schemaVersion: 1 as const,
          kind: "output-contract" as const,
          resultRef: pin,
        }));
      } catch {
        return invalid();
      }
      return Object.freeze({
        schemaVersion: 1 as const,
        status: "valid" as const,
      });
    },
  });
}
