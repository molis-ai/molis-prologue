import { createRuntimeHostError } from "../../../kernel/runtime-error.js";
import { createProductFunctionPrepareInspect } from "./prepare-inspect.js";
import { mapProductFunctionPrepareSourceErrorV1 } from "../domain/prepare-source-error.js";
import type { ProductFunctionPrepareSourceErrorValueV1 } from "../domain/prepare-source-error.js";
import type { PrepareInspectDependencyPort } from "../ports/prepare-dependencies.js";
import type { RunPromptBuilderDependencyPort } from "../ports/run-prompt-dependencies.js";

export type ProductFunctionRunPromptBuildResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ProductFunctionRunPromptBuildValueV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly error: ProductFunctionPrepareSourceErrorValueV1;
    }>;

export interface ProductFunctionRunPromptBuildValueV1 {
  readonly schemaVersion: 1;
  readonly messages: readonly unknown[];
}

export interface ProductFunctionRunPromptBuildPort {
  invoke(input: unknown): Promise<ProductFunctionRunPromptBuildResultV1>;
}

const FACTORY_KEYS = Object.freeze(["operation", "builder"] as const);
const INPUT_KEYS = Object.freeze([
  "operationRef",
  "expectedStage",
  "context",
] as const);
const FORBIDDEN = Object.freeze([
  "execute",
  "owner",
  "callback",
  "Date",
  "sourceHex",
] as const);
const CLAIMS = new WeakMap<object, Map<string, object>>();

function invalidInput(): ProductFunctionRunPromptBuildResultV1 {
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

function mapThrown(error: unknown): ProductFunctionRunPromptBuildResultV1 {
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

function ownValue(input: object, key: string): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(input, key);
  if (descriptor === undefined || !isDataDescriptor(descriptor)) return undefined;
  return descriptor.value;
}

function ownMethod(input: unknown, key: string): ((payload: unknown) => unknown) | undefined {
  if ((typeof input !== "object" && typeof input !== "function") || input === null) {
    return undefined;
  }
  try {
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    return descriptor && "value" in descriptor && typeof descriptor.value === "function"
      ? descriptor.value as (payload: unknown) => unknown
      : undefined;
  } catch {
    return undefined;
  }
}

function readOperationId(input: unknown): string | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  const id = ownValue(input, "id");
  return typeof id === "string" && id.length > 0 ? id : undefined;
}

function copyMessages(input: unknown): readonly unknown[] | undefined {
  const source = Array.isArray(input)
    ? input
    : typeof input === "object" && input !== null
      ? ownValue(input, "messages")
      : undefined;
  if (!Array.isArray(source) || Object.getPrototypeOf(source) !== Array.prototype) return undefined;
  const output: unknown[] = [];
  for (let index = 0; index < source.length; index += 1) {
    const descriptor = Object.getOwnPropertyDescriptor(source, String(index));
    if (descriptor === undefined || !isDataDescriptor(descriptor) || descriptor.enumerable !== true) {
      return undefined;
    }
    output.push(descriptor.value);
  }
  return Object.freeze(output);
}

export function createProductFunctionRunPromptBuild<InspectResult, BuildResult>(input: Readonly<{
  readonly operation: PrepareInspectDependencyPort<InspectResult>;
  readonly builder: RunPromptBuilderDependencyPort<BuildResult>;
}>): ProductFunctionRunPromptBuildPort;
export function createProductFunctionRunPromptBuild(input: unknown): ProductFunctionRunPromptBuildPort;
export function createProductFunctionRunPromptBuild(input: unknown): ProductFunctionRunPromptBuildPort {
  const factory = readClosed(input, FACTORY_KEYS, Object.freeze([]));
  const operation = factory?.get("operation");
  const builder = factory?.get("builder");
  const inspectHost = ownMethod(operation, "inspectProductFunctionPreparation");
  const buildHost = ownMethod(builder, "build");
  if (
    !factory ||
    typeof operation !== "object" ||
    operation === null ||
    typeof builder !== "object" ||
    builder === null ||
    !inspectHost ||
    !buildHost
  ) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const inspect = createProductFunctionPrepareInspect(Object.freeze({
    operationInspect: operation,
  }));
  const token = Object.freeze({});
  const cache = new Map<string, readonly unknown[]>();

  const invoke = async (raw: unknown): Promise<ProductFunctionRunPromptBuildResultV1> => {
    const root = readClosed(raw, INPUT_KEYS);
    if (!root) return invalidInput();
    if (root.get("expectedStage") !== "builder_invocation_fenced") return invalidInput();
    const operationId = readOperationId(root.get("operationRef"));
    if (operationId === undefined) return invalidInput();
    const cached = cache.get(operationId);
    if (cached !== undefined) {
      return Object.freeze({
        status: "ok" as const,
        value: Object.freeze({
          schemaVersion: 1 as const,
          messages: cached,
        }),
      });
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
    const run = ownValue(inspected, "run");
    if (typeof run !== "object" || run === null) {
      return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
    }
    const stage = ownValue(run, "stage");
    if (stage === "prompt_persisted" || stage !== "builder_invocation_fenced") {
      return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
    }
    let owned = CLAIMS.get(operation);
    if (owned === undefined) {
      owned = new Map<string, object>();
      CLAIMS.set(operation, owned);
    }
    const owner = owned.get(operationId);
    if (owner !== undefined) {
      return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
    }
    owned.set(operationId, token);
    let built: unknown;
    try {
      built = await buildHost.call(builder, root.get("context"));
    } catch (error) {
      return mapThrown(error);
    }
    const messages = copyMessages(built);
    if (messages === undefined) {
      return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
    }
    cache.set(operationId, messages);
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: 1 as const,
        messages,
      }),
    });
  };

  return Object.freeze({ invoke });
}
