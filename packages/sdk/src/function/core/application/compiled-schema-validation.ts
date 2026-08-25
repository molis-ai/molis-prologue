import { compileContractDefinitionV1 } from "../domain/contract.js";
import {
  validateJsonValueV1,
  type JsonValueValidationContextErrorV1,
  type JsonValueValidationResultV1,
} from "../domain/schema-validation.js";
import { validateCompiledJsonSchemaOutputV1 } from "../../../kernel/compiled-schema.js";

export type {
  JsonValueValidationContextErrorV1,
  JsonValueValidationResultV1,
};

const WRAPPER_KEYS = ["value", "schema", "limits"] as const;
const encoder = new TextEncoder();

function compareCodeUnits(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function pointerSegment(value: string): string {
  return value.replace(/~/g, "~0").replace(/\//g, "~1");
}

function boundedPath(path: string): string {
  return encoder.encode(path).byteLength <= 256 ? path : "";
}

function contextError(
  code: JsonValueValidationContextErrorV1["issueRefs"][number]["code"],
  path: string,
): JsonValueValidationContextErrorV1 {
  const issue = Object.freeze({ code, path: boundedPath(path) });
  const issueRefs = Object.freeze([issue]) as JsonValueValidationContextErrorV1["issueRefs"];
  const error = new Error("CONTRACT_MISMATCH") as JsonValueValidationContextErrorV1;
  Object.defineProperty(error, "name", { value: "Error", enumerable: false, writable: true, configurable: true });
  Object.defineProperty(error, "message", { value: "CONTRACT_MISMATCH", enumerable: false, writable: true, configurable: true });
  Object.defineProperty(error, "stack", { value: undefined, enumerable: false, writable: true, configurable: true });
  Object.defineProperty(error, "code", { value: "CONTRACT_MISMATCH", enumerable: true });
  Object.defineProperty(error, "retry", { value: "never", enumerable: true });
  Object.defineProperty(error, "recovery", { value: "contract_review", enumerable: true });
  Object.defineProperty(error, "issueRefs", { value: issueRefs, enumerable: true });
  return Object.freeze(error);
}

function isContextError(value: unknown): value is JsonValueValidationContextErrorV1 {
  try {
    return value instanceof Error
      && (value as Partial<JsonValueValidationContextErrorV1>).code === "CONTRACT_MISMATCH";
  } catch {
    return false;
  }
}

type ClosedRecord = Readonly<Record<string, unknown>>;

function ownDataValue(record: ClosedRecord, key: string): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(record, key);
  return descriptor !== undefined && "value" in descriptor ? descriptor.value : undefined;
}

function readCall(input: unknown): Readonly<{ value: unknown; schema: unknown; limits: unknown }> {
  try {
    if (input === null || typeof input !== "object" || Array.isArray(input)) {
      throw contextError("VALUE_VALIDATION_CALL_INVALID", "");
    }
    if (Object.getPrototypeOf(input) !== Object.prototype) {
      throw contextError("VALUE_VALIDATION_CALL_INVALID", "");
    }
    const keys = Reflect.ownKeys(input);
    if (keys.some((key) => typeof key !== "string")) {
      throw contextError("VALUE_VALIDATION_CALL_INVALID", "");
    }
    const stringKeys = keys as string[];
    for (const required of WRAPPER_KEYS) {
      if (!stringKeys.includes(required)) {
        throw contextError("VALUE_VALIDATION_CALL_INVALID", `/${required}`);
      }
    }
    const extras = stringKeys
      .filter((key) => !(WRAPPER_KEYS as readonly string[]).includes(key))
      .sort(compareCodeUnits);
    if (extras.length > 0) {
      throw contextError("VALUE_VALIDATION_CALL_INVALID", `/${pointerSegment(extras[0]!)}`);
    }
    for (const key of stringKeys) {
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (
        descriptor === undefined
        || descriptor.enumerable !== true
        || !("value" in descriptor)
        || typeof descriptor.get === "function"
        || typeof descriptor.set === "function"
      ) {
        throw contextError("VALUE_VALIDATION_CALL_INVALID", "");
      }
    }
    const record = input as ClosedRecord;
    return {
      value: ownDataValue(record, "value"),
      schema: ownDataValue(record, "schema"),
      limits: ownDataValue(record, "limits"),
    };
  } catch (error) {
    if (isContextError(error)) throw error;
    throw contextError("VALUE_VALIDATION_CALL_INVALID", "");
  }
}

function remapProvenancePath(path: string): string {
  return path === "" ? "/schema" : `/schema${path}`;
}

export function validateJsonValueAgainstCompiledSchemaV1(input: unknown): JsonValueValidationResultV1 {
  const call = readCall(input);
  let provenanced: ReturnType<typeof validateCompiledJsonSchemaOutputV1>;
  try {
    provenanced = validateCompiledJsonSchemaOutputV1(call.schema);
  } catch {
    throw contextError("VALUE_VALIDATION_CONTEXT_INVALID", "/schema");
  }
  if (provenanced.status !== "valid") {
    throw contextError("VALUE_VALIDATION_CONTEXT_INVALID", remapProvenancePath(provenanced.issue.path));
  }

  let compiled: ReturnType<typeof compileContractDefinitionV1>;
  try {
    compiled = compileContractDefinitionV1({
      contractId: "prologue.compiled-schema.instance.v1",
      direction: "input",
      schemaDialect: provenanced.schema.schemaDialect,
      schema: provenanced.schema.schema,
      limits: call.limits,
    });
  } catch {
    throw contextError("VALUE_VALIDATION_CONTEXT_INVALID", "/schema");
  }

  if (compiled.compiledSchema.schemaFingerprint !== provenanced.schema.schemaFingerprint) {
    throw contextError("VALUE_VALIDATION_CONTEXT_MISMATCH", "/schema/schemaFingerprint");
  }

  return validateJsonValueV1({
    value: call.value,
    contract: compiled,
  });
}
