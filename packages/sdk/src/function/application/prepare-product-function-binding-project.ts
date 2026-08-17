import { createRuntimeHostError } from "../../kernel/runtime-error.js";
import { createProductFunctionPrepareInspect } from "./prepare-inspect.js";
import { compileProductFunctionPreparationBindingV1 } from "../domain/prepare-binding-compile.js";
import { mapProductFunctionPrepareSourceErrorV1 } from "../domain/prepare-source-error.js";
import type { ProductFunctionPrepareSourceErrorValueV1 } from "../domain/prepare-source-error.js";
import type { ProductFunctionPreparationBindingV1 } from "../domain/prepare-binding-compile.js";

export type ProductFunctionPrepareBindingProjectResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ProductFunctionPreparationBindingV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly error: ProductFunctionPrepareSourceErrorValueV1;
    }>;

export interface ProductFunctionPrepareBindingProjectPort {
  project(input: unknown): Promise<ProductFunctionPrepareBindingProjectResultV1>;
}

const FACTORY_KEYS = Object.freeze(["operation"] as const);
const INPUT_KEYS = Object.freeze([
  "operationRef",
  "commandFingerprint",
  "inputResource",
  "inputValidationReceipt",
  "promptBuilder",
  "functionRef",
  "inputContractRef",
  "outputContractRef",
  "functionFingerprint",
  "inputContractFingerprint",
  "outputContractFingerprint",
  "operationDeadlineDigest",
  "modelResolution",
] as const);
const OPTIONAL_KEYS = Object.freeze(["outputSemanticValidator"] as const);
const FORBIDDEN = Object.freeze([
  "signal",
  "execute",
  "owner",
  "callback",
  "Date",
  "bindingDigest",
  "preparedFingerprint",
  "functionBundleRef",
  "contractBundleRef",
  "functionEntries",
  "contractEntries",
] as const);
const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;

function invalidInput(): ProductFunctionPrepareBindingProjectResultV1 {
  const mapped = mapProductFunctionPrepareSourceErrorV1(Object.freeze({
    sourceCode: "FUNCTION_PREPARE_INPUT_INVALID",
  }));
  if (mapped.status !== "ok") {
    return Object.freeze({
      status: "error" as const,
      error: Object.freeze({
        code: "FUNCTION_NOT_EXECUTABLE" as const,
        retry: "never" as const,
        recovery: "refresh_ref" as const,
      }),
    });
  }
  return Object.freeze({
    status: "error" as const,
    error: mapped.value,
  });
}

function mapThrown(error: unknown): ProductFunctionPrepareBindingProjectResultV1 {
  if (typeof error === "object" && error !== null) {
    const descriptor = Object.getOwnPropertyDescriptor(error, "code");
    if (descriptor !== undefined && typeof descriptor.value === "string") {
      const mapped = mapProductFunctionPrepareSourceErrorV1(Object.freeze({
        sourceCode: descriptor.value,
      }));
      if (mapped.status === "ok") {
        return Object.freeze({
          status: "error" as const,
          error: mapped.value,
        });
      }
    }
  }
  const mapped = mapProductFunctionPrepareSourceErrorV1(Object.freeze({
    sourceCode: "RECONCILIATION_REQUIRED",
  }));
  if (mapped.status !== "ok") return invalidInput();
  return Object.freeze({
    status: "error" as const,
    error: mapped.value,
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
  optional: readonly string[] = Object.freeze([]),
  forbidden: readonly string[] = FORBIDDEN,
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set<string>([...required, ...optional]);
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

function readRef(
  input: unknown,
): Readonly<{ readonly kind: string; readonly id: string; readonly revision: number }> | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  try {
    const kind = Object.getOwnPropertyDescriptor(input, "kind");
    const id = Object.getOwnPropertyDescriptor(input, "id");
    const revision = Object.getOwnPropertyDescriptor(input, "revision");
    if (
      kind === undefined ||
      id === undefined ||
      revision === undefined ||
      typeof kind.value !== "string" ||
      typeof id.value !== "string" ||
      typeof revision.value !== "number"
    ) {
      return undefined;
    }
    return Object.freeze({
      kind: kind.value,
      id: id.value,
      revision: revision.value,
    });
  } catch {
    return undefined;
  }
}

function sameRef(
  left: Readonly<{ readonly kind: string; readonly id: string; readonly revision: number }>,
  right: Readonly<{ readonly kind: string; readonly id: string; readonly revision: number }>,
): boolean {
  return left.kind === right.kind && left.id === right.id && left.revision === right.revision;
}

function readStageFact(
  input: unknown,
  kind: "function_bundle" | "contract_bundle" | "input_resource" | "model_resolution",
): Readonly<{
  readonly kind: typeof kind;
  readonly ref: Readonly<{ readonly kind: string; readonly id: string; readonly revision: number }>;
  readonly receiptDigest: `sha256:${string}`;
}> | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  try {
    const factKind = Object.getOwnPropertyDescriptor(input, "kind");
    const receiptDigest = Object.getOwnPropertyDescriptor(input, "receiptDigest");
    const ref = readRef(Object.getOwnPropertyDescriptor(input, "ref")?.value);
    if (
      factKind === undefined ||
      factKind.value !== kind ||
      ref === undefined ||
      !isDigest(receiptDigest?.value)
    ) {
      return undefined;
    }
    return Object.freeze({
      kind,
      ref,
      receiptDigest: receiptDigest.value,
    });
  } catch {
    return undefined;
  }
}

export function createProductFunctionPrepareBindingProject(
  input: unknown,
): ProductFunctionPrepareBindingProjectPort {
  const factory = readClosed(input, FACTORY_KEYS, Object.freeze([]), Object.freeze([]));
  const operation = factory?.get("operation");
  if (!factory || typeof operation !== "object" || operation === null) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const inspect = createProductFunctionPrepareInspect(Object.freeze({
    operationInspect: operation,
  }));

  const project = async (raw: unknown): Promise<ProductFunctionPrepareBindingProjectResultV1> => {
    const root = readClosed(raw, INPUT_KEYS, OPTIONAL_KEYS);
    if (!root || !isDigest(root.get("commandFingerprint"))) return invalidInput();
    const inputResource = root.get("inputResource");
    if (typeof inputResource !== "object" || inputResource === null) return invalidInput();
    const sessionRef = readRef(Object.getOwnPropertyDescriptor(inputResource, "sessionRef")?.value);
    const operationRef = readRef(Object.getOwnPropertyDescriptor(inputResource, "operationRef")?.value);
    const attemptRef = readRef(Object.getOwnPropertyDescriptor(inputResource, "attemptRef")?.value);
    const resourceRef = readRef(Object.getOwnPropertyDescriptor(inputResource, "resourceRef")?.value);
    if (sessionRef === undefined || operationRef === undefined || attemptRef === undefined || resourceRef === undefined) {
      return invalidInput();
    }
    let inspected: unknown;
    try {
      inspected = await inspect.inspectPreparation(Object.freeze({
        operationRef: root.get("operationRef"),
      }));
    } catch (error) {
      return mapThrown(error);
    }
    if (typeof inspected !== "object" || inspected === null) {
      return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
    }
    const stage = (inspected as { readonly stage?: unknown }).stage;
    const outcome = (inspected as { readonly outcome?: unknown }).outcome;
    const facts = (inspected as { readonly facts?: unknown }).facts;
    const binding = (inspected as { readonly binding?: unknown }).binding;
    if (outcome !== "resume" || stage !== "ready" || !Array.isArray(facts) || facts.length !== 4) {
      return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
    }
    if (typeof binding !== "object" || binding === null) {
      return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
    }
    const bindingDigest = Object.getOwnPropertyDescriptor(binding, "bindingDigest")?.value;
    const preparedFingerprint = Object.getOwnPropertyDescriptor(binding, "preparedFingerprint")?.value;
    const functionFact = readStageFact(facts[0], "function_bundle");
    const contractFact = readStageFact(facts[1], "contract_bundle");
    const inputFact = readStageFact(facts[2], "input_resource");
    const modelFact = readStageFact(facts[3], "model_resolution");
    if (
      !isDigest(bindingDigest) ||
      !isDigest(preparedFingerprint) ||
      functionFact === undefined ||
      contractFact === undefined ||
      inputFact === undefined ||
      modelFact === undefined ||
      !sameRef(inputFact.ref, resourceRef)
    ) {
      return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
    }
    const functionRef = root.get("functionRef");
    const inputContractRef = root.get("inputContractRef");
    const outputContractRef = root.get("outputContractRef");
    const compiled = compileProductFunctionPreparationBindingV1(Object.freeze({
      sessionRef,
      operationRef,
      attemptRef,
      inputResource,
      inputValidationReceipt: root.get("inputValidationReceipt"),
      promptBuilder: root.get("promptBuilder"),
      functionRef,
      inputContractRef,
      outputContractRef,
      functionFingerprint: root.get("functionFingerprint"),
      inputContractFingerprint: root.get("inputContractFingerprint"),
      outputContractFingerprint: root.get("outputContractFingerprint"),
      operationDeadlineDigest: root.get("operationDeadlineDigest"),
      functionBundleRef: functionFact.ref,
      functionBundleReceiptDigest: functionFact.receiptDigest,
      contractBundleRef: contractFact.ref,
      contractBundleReceiptDigest: contractFact.receiptDigest,
      modelResolution: root.get("modelResolution"),
      schemaVersion: 1,
      bindingKind: "product_function_v1",
      commandFingerprint: root.get("commandFingerprint"),
      preparedFingerprint,
      bindingDigest,
      functionEntries: Object.freeze([
        Object.freeze({
          ref: functionRef,
          expectedFingerprint: root.get("functionFingerprint"),
        }),
      ]),
      contractEntries: Object.freeze([
        Object.freeze({
          ref: inputContractRef,
          expectedFingerprint: root.get("inputContractFingerprint"),
        }),
        Object.freeze({
          ref: outputContractRef,
          expectedFingerprint: root.get("outputContractFingerprint"),
        }),
      ]),
      ...(root.has("outputSemanticValidator")
        ? { outputSemanticValidator: root.get("outputSemanticValidator") }
        : {}),
    }));
    if (compiled.status !== "ok") {
      return mapThrown(Object.freeze({ code: "CONTRACT_MISMATCH" }));
    }
    return Object.freeze({
      status: "ok" as const,
      value: compiled.value,
    });
  };
  return Object.freeze({ project });
}
