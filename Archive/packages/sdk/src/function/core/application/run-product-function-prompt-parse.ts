import { createRuntimeHostError } from "../../../kernel/runtime-error.js";
import { createProductFunctionRunPromptRecover } from "./run-product-function-prompt-recover.js";
import { mapProductFunctionPrepareSourceErrorV1 } from "../domain/prepare-source-error.js";
import type { ProductFunctionPrepareSourceErrorValueV1 } from "../domain/prepare-source-error.js";
import type { RunPromptParseModelInputDependencyPort } from "../ports/run-prompt-dependencies.js";
import type {
  ProductFunctionRunPromptRecoverPromptV1,
} from "./run-product-function-prompt-recover.js";

export type ProductFunctionRunPromptParseResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ProductFunctionRunPromptParseValueV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly error: ProductFunctionPrepareSourceErrorValueV1;
    }>;

export interface ProductFunctionRunPromptParseValueV1 {
  readonly schemaVersion: 1;
  readonly stage: "prompt_persisted";
  readonly operationRef: ExactRefV1;
  readonly attemptRef: ExactRefV1;
  readonly prompt: ProductFunctionRunPromptRecoverPromptV1;
  readonly messages: readonly unknown[];
}

export interface ProductFunctionRunPromptParsePort {
  parse(input: unknown): Promise<ProductFunctionRunPromptParseResultV1>;
}

type ExactRefV1 = Readonly<{
  readonly kind: string;
  readonly id: string;
  readonly revision: number;
}>;

const FACTORY_KEYS = Object.freeze(["operation", "resource", "intent"] as const);
const INPUT_KEYS = Object.freeze([
  "operationRef",
  "sessionRef",
  "attemptRef",
  "expectedContentDigest",
] as const);
const FORBIDDEN = Object.freeze([
  "execute",
  "owner",
  "callback",
  "builder",
  "Date",
  "sourceHex",
  "receiptDigest",
  "messages",
] as const);

function invalidInput(): ProductFunctionRunPromptParseResultV1 {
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

function mapThrown(error: unknown): ProductFunctionRunPromptParseResultV1 {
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

function copyMessages(input: unknown): readonly unknown[] | undefined {
  if (!Array.isArray(input) || Object.getPrototypeOf(input) !== Array.prototype) return undefined;
  const output: unknown[] = [];
  for (let index = 0; index < input.length; index += 1) {
    const descriptor = Object.getOwnPropertyDescriptor(input, String(index));
    if (descriptor === undefined || !isDataDescriptor(descriptor) || descriptor.enumerable !== true) {
      return undefined;
    }
    output.push(descriptor.value);
  }
  return Object.freeze(output);
}

export function createProductFunctionRunPromptParse<ParseResult>(input: Readonly<{
  readonly operation: unknown;
  readonly resource: unknown;
  readonly intent: RunPromptParseModelInputDependencyPort<ParseResult>;
}>): ProductFunctionRunPromptParsePort;
export function createProductFunctionRunPromptParse(input: unknown): ProductFunctionRunPromptParsePort;
export function createProductFunctionRunPromptParse(input: unknown): ProductFunctionRunPromptParsePort {
  const factory = readClosed(input, FACTORY_KEYS, Object.freeze([]));
  const operation = factory?.get("operation");
  const resource = factory?.get("resource");
  const intent = factory?.get("intent");
  const parseHost = ownMethod(intent, "parseModelInputIntent");
  if (
    !factory ||
    typeof operation !== "object" ||
    operation === null ||
    typeof resource !== "object" ||
    resource === null ||
    typeof intent !== "object" ||
    intent === null ||
    !parseHost
  ) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const recover = createProductFunctionRunPromptRecover(Object.freeze({
    operation,
    resource,
  }));

  const parse = async (raw: unknown): Promise<ProductFunctionRunPromptParseResultV1> => {
    const root = readClosed(raw, INPUT_KEYS);
    if (!root) return invalidInput();
    const recovered = await recover.recover(Object.freeze({
      operationRef: root.get("operationRef"),
      sessionRef: root.get("sessionRef"),
      attemptRef: root.get("attemptRef"),
      expectedContentDigest: root.get("expectedContentDigest"),
    }));
    if (recovered.status !== "ok") {
      return recovered;
    }
    let parsed: unknown;
    try {
      parsed = await parseHost.call(intent, Object.freeze({
        source: recovered.value.bytes,
        expectedMessageIntentFingerprint: recovered.value.prompt.messageIntentFingerprint,
      }));
    } catch (error) {
      return mapThrown(error);
    }
    if (typeof parsed !== "object" || parsed === null) {
      return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
    }
    if (ownValue(parsed, "status") === "error") {
      return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
    }
    const value = ownValue(parsed, "status") === "ok" ? ownValue(parsed, "value") : parsed;
    if (typeof value !== "object" || value === null) {
      return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
    }
    const messages = copyMessages(ownValue(value, "messages"));
    const fingerprint = ownValue(value, "messageIntentFingerprint");
    if (
      messages === undefined ||
      typeof fingerprint !== "string" ||
      fingerprint !== recovered.value.prompt.messageIntentFingerprint
    ) {
      return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: 1 as const,
        stage: "prompt_persisted" as const,
        operationRef: recovered.value.operationRef,
        attemptRef: recovered.value.attemptRef,
        prompt: recovered.value.prompt,
        messages,
      }),
    });
  };

  return Object.freeze({ parse });
}
