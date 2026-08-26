import { createRuntimeHostError } from "../../../kernel/runtime-error.js";
import { decodeExactRefV1 } from "../../../kernel/core/index.js";
import { createProductFunctionRunPromptParse } from "./run-product-function-prompt-parse.js";
import { mapProductFunctionPrepareSourceErrorV1 } from "../domain/prepare-source-error.js";
import type { ProductFunctionPrepareSourceErrorValueV1 } from "../domain/prepare-source-error.js";
import type { RunPromptResolveModelInputDependencyPort } from "../ports/run-prompt-dependencies.js";
import type { ProductFunctionRunPromptRecoverPromptV1 } from "./run-product-function-prompt-recover.js";

export type ProductFunctionRunPromptResolveResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ProductFunctionRunPromptResolveValueV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly error: ProductFunctionPrepareSourceErrorValueV1;
    }>;

export interface ProductFunctionRunPromptResolveValueV1 {
  readonly schemaVersion: 1;
  readonly stage: "prompt_persisted";
  readonly operationRef: ExactRefV1;
  readonly attemptRef: ExactRefV1;
  readonly prompt: ProductFunctionRunPromptRecoverPromptV1;
  readonly messages: readonly unknown[];
  readonly resolved: ProductFunctionRunPromptResolvedInputV1;
}

export interface ProductFunctionRunPromptResolvedInputV1 {
  readonly schemaVersion: 1;
  readonly sessionRef: ExactRefV1;
  readonly messages: readonly unknown[];
  readonly resourceBindings: readonly unknown[];
  readonly batchGuardDigest: string;
  readonly messageIntentFingerprint: string;
  readonly messagesFingerprint: string;
}

export interface ProductFunctionRunPromptResolvePort {
  resolve(input: unknown): Promise<ProductFunctionRunPromptResolveResultV1>;
}

type ExactRefV1 = Readonly<{
  readonly kind: string;
  readonly id: string;
  readonly revision: number;
}>;

const FACTORY_KEYS = Object.freeze(["operation", "resource", "intent", "modelInput"] as const);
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
  "resourceGuardSetDigest",
] as const);
const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;

function invalidInput(): ProductFunctionRunPromptResolveResultV1 {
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

function mapThrown(error: unknown): ProductFunctionRunPromptResolveResultV1 {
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

function copyBindings(input: unknown): readonly unknown[] | undefined {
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

function decodeRef(input: unknown): ExactRefV1 | undefined {
  const decoded = decodeExactRefV1(input, "session");
  return decoded.status === "ok" ? decoded.value : undefined;
}

function copyResolved(input: unknown): ProductFunctionRunPromptResolvedInputV1 | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  const schemaVersion = ownValue(input, "schemaVersion");
  const sessionRef = decodeRef(ownValue(input, "sessionRef"));
  const messages = copyMessages(ownValue(input, "messages"));
  const resourceBindings = copyBindings(ownValue(input, "resourceBindings"));
  const batchGuardDigest = ownValue(input, "batchGuardDigest");
  const messageIntentFingerprint = ownValue(input, "messageIntentFingerprint");
  const messagesFingerprint = ownValue(input, "messagesFingerprint");
  if (
    schemaVersion !== 1 ||
    sessionRef === undefined ||
    messages === undefined ||
    resourceBindings === undefined ||
    typeof batchGuardDigest !== "string" ||
    typeof messageIntentFingerprint !== "string" ||
    typeof messagesFingerprint !== "string" ||
    !DIGEST_PATTERN.test(batchGuardDigest) ||
    !DIGEST_PATTERN.test(messageIntentFingerprint) ||
    !DIGEST_PATTERN.test(messagesFingerprint)
  ) {
    return undefined;
  }
  return Object.freeze({
    schemaVersion: 1 as const,
    sessionRef,
    messages,
    resourceBindings,
    batchGuardDigest,
    messageIntentFingerprint,
    messagesFingerprint,
  });
}

export function createProductFunctionRunPromptResolve<ResolveResult>(input: Readonly<{
  readonly operation: unknown;
  readonly resource: unknown;
  readonly intent: unknown;
  readonly modelInput: RunPromptResolveModelInputDependencyPort<ResolveResult>;
}>): ProductFunctionRunPromptResolvePort;
export function createProductFunctionRunPromptResolve(input: unknown): ProductFunctionRunPromptResolvePort;
export function createProductFunctionRunPromptResolve(input: unknown): ProductFunctionRunPromptResolvePort {
  const factory = readClosed(input, FACTORY_KEYS, Object.freeze([]));
  const operation = factory?.get("operation");
  const resource = factory?.get("resource");
  const intent = factory?.get("intent");
  const modelInput = factory?.get("modelInput");
  const resolveHost = ownMethod(modelInput, "resolve");
  if (
    !factory ||
    typeof operation !== "object" ||
    operation === null ||
    typeof resource !== "object" ||
    resource === null ||
    typeof intent !== "object" ||
    intent === null ||
    typeof modelInput !== "object" ||
    modelInput === null ||
    !resolveHost
  ) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const parse = createProductFunctionRunPromptParse(Object.freeze({
    operation,
    resource,
    intent,
  }));

  const resolve = async (raw: unknown): Promise<ProductFunctionRunPromptResolveResultV1> => {
    const root = readClosed(raw, INPUT_KEYS);
    if (!root) return invalidInput();
    const parsed = await parse.parse(Object.freeze({
      operationRef: root.get("operationRef"),
      sessionRef: root.get("sessionRef"),
      attemptRef: root.get("attemptRef"),
      expectedContentDigest: root.get("expectedContentDigest"),
    }));
    if (parsed.status !== "ok") return parsed;
    let resolvedRaw: unknown;
    try {
      resolvedRaw = await resolveHost.call(modelInput, Object.freeze({
        sessionRef: root.get("sessionRef"),
        messages: parsed.value.messages,
      }));
    } catch (error) {
      return mapThrown(error);
    }
    const resolved = copyResolved(resolvedRaw);
    if (resolved === undefined) {
      return mapThrown(Object.freeze({ code: "MODEL_INPUT_INVALID" }));
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: 1 as const,
        stage: "prompt_persisted" as const,
        operationRef: parsed.value.operationRef,
        attemptRef: parsed.value.attemptRef,
        prompt: parsed.value.prompt,
        messages: parsed.value.messages,
        resolved,
      }),
    });
  };

  return Object.freeze({ resolve });
}
