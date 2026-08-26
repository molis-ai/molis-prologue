import { createRuntimeHostError } from "../../../kernel/runtime-error.js";
import { decodeExactRefV1 } from "../../../kernel/core/index.js";
import { mapProductFunctionPrepareSourceErrorV1 } from "../domain/prepare-source-error.js";
import type { ProductFunctionPrepareSourceErrorValueV1 } from "../domain/prepare-source-error.js";
import type { RunPromptClassifyTimeoutsDependencyPort } from "../ports/run-prompt-dependencies.js";

export type ProductFunctionRunPromptPolicyResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ProductFunctionRunPromptPolicyValueV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly error: ProductFunctionPrepareSourceErrorValueV1;
    }>;

export interface ProductFunctionRunPromptPolicyValueV1 {
  readonly schemaVersion: 1;
  readonly structuredMode: ProductFunctionRunPromptStructuredModeV1;
  readonly connectTimeoutMs: number;
  readonly idleTimeoutMs: number;
  readonly totalTimeoutMs: number;
  readonly tools: readonly [];
  readonly toolChoice: "none";
  readonly parallelToolCalls: false;
}

export type ProductFunctionRunPromptStructuredModeV1 =
  | Readonly<{ readonly kind: "none" }>
  | Readonly<{
      readonly kind: "native_required" | "validated_json";
      readonly outputContract: ExactRefV1;
    }>;

export interface ProductFunctionRunPromptPolicyPort {
  mint(input: unknown): Promise<ProductFunctionRunPromptPolicyResultV1>;
}

type ExactRefV1 = Readonly<{
  readonly kind: string;
  readonly id: string;
  readonly revision: number;
}>;

const FACTORY_KEYS = Object.freeze(["timeouts"] as const);
const INPUT_KEYS = Object.freeze([
  "structuredMode",
  "connectMs",
  "idleMs",
  "totalMs",
] as const);
const FORBIDDEN = Object.freeze([
  "execute",
  "owner",
  "callback",
  "Date",
  "builder",
  "modelTotalMs",
] as const);

function invalidInput(): ProductFunctionRunPromptPolicyResultV1 {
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

function mapThrown(error: unknown): ProductFunctionRunPromptPolicyResultV1 {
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

function decodeRef(input: unknown, kind: string): ExactRefV1 | undefined {
  const decoded = decodeExactRefV1(input, kind);
  return decoded.status === "ok" ? decoded.value : undefined;
}

function copyStructuredMode(input: unknown): ProductFunctionRunPromptStructuredModeV1 | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  const kind = ownValue(input, "kind");
  if (kind === "none") {
    const keys = Reflect.ownKeys(input);
    if (keys.length !== 1 || keys[0] !== "kind") return undefined;
    return Object.freeze({ kind: "none" as const });
  }
  if (kind !== "native_required" && kind !== "validated_json") return undefined;
  const outputContract = decodeRef(ownValue(input, "outputContract"), "contract");
  const keys = Reflect.ownKeys(input);
  if (outputContract === undefined || keys.length !== 2) return undefined;
  return Object.freeze({
    kind,
    outputContract,
  });
}

export function createProductFunctionRunPromptPolicy<ClassifyResult>(input: Readonly<{
  readonly timeouts: RunPromptClassifyTimeoutsDependencyPort<ClassifyResult>;
}>): ProductFunctionRunPromptPolicyPort;
export function createProductFunctionRunPromptPolicy(input: unknown): ProductFunctionRunPromptPolicyPort;
export function createProductFunctionRunPromptPolicy(input: unknown): ProductFunctionRunPromptPolicyPort {
  const factory = readClosed(input, FACTORY_KEYS, Object.freeze([]));
  const timeouts = factory?.get("timeouts");
  const classifyHost = ownMethod(timeouts, "classifyModelCallTimeouts");
  if (!factory || typeof timeouts !== "object" || timeouts === null || !classifyHost) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }

  const mint = async (raw: unknown): Promise<ProductFunctionRunPromptPolicyResultV1> => {
    const root = readClosed(raw, INPUT_KEYS);
    if (!root) return invalidInput();
    const structuredMode = copyStructuredMode(root.get("structuredMode"));
    if (structuredMode === undefined) return invalidInput();
    let classified: unknown;
    try {
      classified = await classifyHost.call(timeouts, Object.freeze({
        connectMs: root.get("connectMs"),
        idleMs: root.get("idleMs"),
        totalMs: root.get("totalMs"),
      }));
    } catch (error) {
      return mapThrown(error);
    }
    if (typeof classified !== "object" || classified === null) {
      return mapThrown(Object.freeze({ code: "MODEL_INPUT_INVALID" }));
    }
    if (ownValue(classified, "status") === "error") {
      const code = ownValue(classified, "code");
      return mapThrown(Object.freeze({
        code: typeof code === "string" ? code : "MODEL_INPUT_INVALID",
      }));
    }
    const value = ownValue(classified, "status") === "ok" ? ownValue(classified, "value") : classified;
    if (typeof value !== "object" || value === null) {
      return mapThrown(Object.freeze({ code: "MODEL_INPUT_INVALID" }));
    }
    const connectTimeoutMs = ownValue(value, "connectMs");
    const idleTimeoutMs = ownValue(value, "idleMs");
    const totalTimeoutMs = ownValue(value, "totalMs");
    if (
      typeof connectTimeoutMs !== "number" ||
      typeof idleTimeoutMs !== "number" ||
      typeof totalTimeoutMs !== "number"
    ) {
      return mapThrown(Object.freeze({ code: "MODEL_INPUT_INVALID" }));
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: 1 as const,
        structuredMode,
        connectTimeoutMs,
        idleTimeoutMs,
        totalTimeoutMs,
        tools: Object.freeze([]) as readonly [],
        toolChoice: "none" as const,
        parallelToolCalls: false as const,
      }),
    });
  };

  return Object.freeze({ mint });
}
