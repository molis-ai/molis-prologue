import { createRuntimeHostError } from "../../../kernel/runtime-error.js";
import { createProductFunctionRunPromptWrite } from "./run-product-function-prompt-write.js";
import { mapProductFunctionPrepareSourceErrorV1 } from "../domain/prepare-source-error.js";
import type { ProductFunctionPrepareSourceErrorValueV1 } from "../domain/prepare-source-error.js";
import type { RunPromptCompileModelInputDependencyPort } from "../ports/run-prompt-dependencies.js";
import type { ProductFunctionRunPromptWritePromptV1 } from "./run-product-function-prompt-write.js";

export type ProductFunctionRunPromptEncodeResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ProductFunctionRunPromptEncodeValueV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly error: ProductFunctionPrepareSourceErrorValueV1;
    }>;

export interface ProductFunctionRunPromptEncodeValueV1 {
  readonly schemaVersion: 1;
  readonly stage: "prompt_persisted";
  readonly operationRef: ExactRefV1;
  readonly attemptRef: ExactRefV1;
  readonly resourceRef: ExactRefV1;
  readonly contentDigest: string;
  readonly prompt: ProductFunctionRunPromptWritePromptV1;
  readonly messages: readonly unknown[];
}

export interface ProductFunctionRunPromptEncodePort {
  persist(input: unknown): Promise<ProductFunctionRunPromptEncodeResultV1>;
}

type ExactRefV1 = Readonly<{
  readonly kind: string;
  readonly id: string;
  readonly revision: number;
}>;

const FACTORY_KEYS = Object.freeze(["operation", "resource", "intent"] as const);
const INPUT_KEYS = Object.freeze([
  "operationRef",
  "expectedStage",
  "sessionRef",
  "resourceId",
  "messages",
  "promptFactDigest",
  "writeIdempotencyKey",
  "stageIdempotencyKey",
] as const);
const FORBIDDEN = Object.freeze([
  "execute",
  "owner",
  "callback",
  "builder",
  "Date",
  "sourceHex",
  "receiptDigest",
  "source",
] as const);
const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;

function invalidInput(): ProductFunctionRunPromptEncodeResultV1 {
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

function mapThrown(error: unknown): ProductFunctionRunPromptEncodeResultV1 {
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

function toHex(bytes: Uint8Array): string {
  let output = "";
  for (const unit of bytes) {
    const hex = unit.toString(16);
    output += hex.length === 1 ? `0${hex}` : hex;
  }
  return output;
}

export function createProductFunctionRunPromptEncode<CompileResult>(input: Readonly<{
  readonly operation: unknown;
  readonly resource: unknown;
  readonly intent: RunPromptCompileModelInputDependencyPort<CompileResult>;
}>): ProductFunctionRunPromptEncodePort;
export function createProductFunctionRunPromptEncode(input: unknown): ProductFunctionRunPromptEncodePort;
export function createProductFunctionRunPromptEncode(input: unknown): ProductFunctionRunPromptEncodePort {
  const factory = readClosed(input, FACTORY_KEYS, Object.freeze([]));
  const operation = factory?.get("operation");
  const resource = factory?.get("resource");
  const intent = factory?.get("intent");
  const compileHost = ownMethod(intent, "compileModelInputIntent");
  if (
    !factory ||
    typeof operation !== "object" ||
    operation === null ||
    typeof resource !== "object" ||
    resource === null ||
    typeof intent !== "object" ||
    intent === null ||
    !compileHost
  ) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const write = createProductFunctionRunPromptWrite(Object.freeze({
    operation,
    resource,
  }));

  const persist = async (raw: unknown): Promise<ProductFunctionRunPromptEncodeResultV1> => {
    const root = readClosed(raw, INPUT_KEYS);
    if (!root) return invalidInput();
    if (root.get("expectedStage") !== "builder_invocation_fenced") return invalidInput();
    const promptFactDigest = root.get("promptFactDigest");
    if (typeof promptFactDigest !== "string" || !DIGEST_PATTERN.test(promptFactDigest)) {
      return invalidInput();
    }
    let compiled: unknown;
    try {
      compiled = await compileHost.call(intent, Object.freeze({
        schemaVersion: 1,
        messages: root.get("messages"),
      }));
    } catch (error) {
      return mapThrown(error);
    }
    if (typeof compiled !== "object" || compiled === null) {
      return mapThrown(Object.freeze({ code: "MODEL_INPUT_INVALID" }));
    }
    if (ownValue(compiled, "status") === "error") {
      const code = ownValue(compiled, "code");
      return mapThrown(Object.freeze({
        code: typeof code === "string" ? code : "MODEL_INPUT_INVALID",
      }));
    }
    const value = ownValue(compiled, "status") === "ok" ? ownValue(compiled, "value") : compiled;
    if (typeof value !== "object" || value === null) {
      return mapThrown(Object.freeze({ code: "MODEL_INPUT_INVALID" }));
    }
    const messages = copyMessages(ownValue(value, "messages"));
    const fingerprint = ownValue(value, "messageIntentFingerprint");
    const canonicalBytes = ownValue(value, "canonicalBytes");
    const canonicalUtf8Bytes = ownValue(value, "canonicalUtf8Bytes");
    if (
      messages === undefined ||
      typeof fingerprint !== "string" ||
      !DIGEST_PATTERN.test(fingerprint) ||
      !(canonicalBytes instanceof Uint8Array) ||
      canonicalUtf8Bytes !== canonicalBytes.byteLength
    ) {
      return mapThrown(Object.freeze({ code: "MODEL_INPUT_INVALID" }));
    }
    const written = await write.persist(Object.freeze({
      operationRef: root.get("operationRef"),
      expectedStage: "builder_invocation_fenced",
      sessionRef: root.get("sessionRef"),
      resourceId: root.get("resourceId"),
      sourceHex: toHex(canonicalBytes),
      canonicalUtf8Bytes,
      messageIntentFingerprint: fingerprint,
      promptFactDigest,
      writeIdempotencyKey: root.get("writeIdempotencyKey"),
      stageIdempotencyKey: root.get("stageIdempotencyKey"),
    }));
    if (written.status !== "ok") return written;
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: 1 as const,
        stage: "prompt_persisted" as const,
        operationRef: written.value.operationRef,
        attemptRef: written.value.attemptRef,
        resourceRef: written.value.resourceRef,
        contentDigest: written.value.contentDigest,
        prompt: written.value.prompt,
        messages,
      }),
    });
  };

  return Object.freeze({ persist });
}
