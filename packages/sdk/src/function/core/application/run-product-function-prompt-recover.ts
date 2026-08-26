import { createRuntimeHostError } from "../../../kernel/runtime-error.js";
import { decodeExactRefV1 } from "../../../kernel/core/index.js";
import { sha256Digest } from "../../../kernel/sha256.js";
import { createProductFunctionPrepareInspect } from "./prepare-inspect.js";
import { mapProductFunctionPrepareSourceErrorV1 } from "../domain/prepare-source-error.js";
import type { ProductFunctionPrepareSourceErrorValueV1 } from "../domain/prepare-source-error.js";
import type { PrepareInspectDependencyPort } from "../ports/prepare-dependencies.js";
import type {
  RunPromptReadIntentDependencyPort,
  RunPromptRecoverIntentDependencyPort,
} from "../ports/run-prompt-dependencies.js";

export type ProductFunctionRunPromptRecoverResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ProductFunctionRunPromptRecoverValueV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly error: ProductFunctionPrepareSourceErrorValueV1;
    }>;

export interface ProductFunctionRunPromptRecoverValueV1 {
  readonly schemaVersion: 1;
  readonly stage: "prompt_persisted";
  readonly operationRef: ExactRefV1;
  readonly attemptRef: ExactRefV1;
  readonly prompt: ProductFunctionRunPromptRecoverPromptV1;
  readonly bytes: Uint8Array;
}

export interface ProductFunctionRunPromptRecoverPromptV1 {
  readonly expectedStage: "builder_invocation_fenced";
  readonly resourceRef: ExactRefV1;
  readonly contentDigest: string;
  readonly messageIntentFingerprint: string;
  readonly promptFactDigest: string;
}

export interface ProductFunctionRunPromptRecoverPort {
  recover(input: unknown): Promise<ProductFunctionRunPromptRecoverResultV1>;
}

type ExactRefV1 = Readonly<{
  readonly kind: string;
  readonly id: string;
  readonly revision: number;
}>;

const FACTORY_KEYS = Object.freeze(["operation", "resource"] as const);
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
] as const);
const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;

function invalidInput(): ProductFunctionRunPromptRecoverResultV1 {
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

function mapThrown(error: unknown): ProductFunctionRunPromptRecoverResultV1 {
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

function decodeRef(
  input: unknown,
  kind: "result-resource" | "operation" | "attempt",
): ExactRefV1 | undefined {
  const decoded = decodeExactRefV1(input, kind);
  return decoded.status === "ok" ? decoded.value : undefined;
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

function readPrompt(input: unknown): ProductFunctionRunPromptRecoverPromptV1 | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  const expectedStage = ownValue(input, "expectedStage");
  const resourceRef = decodeRef(ownValue(input, "resourceRef"), "result-resource");
  const contentDigest = ownValue(input, "contentDigest");
  const messageIntentFingerprint = ownValue(input, "messageIntentFingerprint");
  const promptFactDigest = ownValue(input, "promptFactDigest");
  if (
    expectedStage !== "builder_invocation_fenced" ||
    resourceRef === undefined ||
    typeof contentDigest !== "string" ||
    typeof messageIntentFingerprint !== "string" ||
    typeof promptFactDigest !== "string" ||
    !DIGEST_PATTERN.test(contentDigest) ||
    !DIGEST_PATTERN.test(messageIntentFingerprint) ||
    !DIGEST_PATTERN.test(promptFactDigest)
  ) {
    return undefined;
  }
  return Object.freeze({
    expectedStage: "builder_invocation_fenced" as const,
    resourceRef,
    contentDigest,
    messageIntentFingerprint,
    promptFactDigest,
  });
}

export function createProductFunctionRunPromptRecover<InspectResult, RecoverResult, ReadResult>(input: Readonly<{
  readonly operation: PrepareInspectDependencyPort<InspectResult>;
  readonly resource: RunPromptRecoverIntentDependencyPort<RecoverResult> &
    RunPromptReadIntentDependencyPort<ReadResult>;
}>): ProductFunctionRunPromptRecoverPort;
export function createProductFunctionRunPromptRecover(input: unknown): ProductFunctionRunPromptRecoverPort;
export function createProductFunctionRunPromptRecover(input: unknown): ProductFunctionRunPromptRecoverPort {
  const factory = readClosed(input, FACTORY_KEYS, Object.freeze([]));
  const operation = factory?.get("operation");
  const resource = factory?.get("resource");
  const inspectHost = ownMethod(operation, "inspectProductFunctionPreparation");
  const recoverHost = ownMethod(resource, "recoverPromptIntent");
  const readHost = ownMethod(resource, "readPromptIntent");
  if (
    !factory ||
    typeof operation !== "object" ||
    operation === null ||
    typeof resource !== "object" ||
    resource === null ||
    !inspectHost ||
    !recoverHost ||
    !readHost
  ) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const inspect = createProductFunctionPrepareInspect(Object.freeze({
    operationInspect: operation,
  }));

  const recover = async (raw: unknown): Promise<ProductFunctionRunPromptRecoverResultV1> => {
    const root = readClosed(raw, INPUT_KEYS);
    if (!root) return invalidInput();
    const expectedContentDigest = root.get("expectedContentDigest");
    if (typeof expectedContentDigest !== "string" || !DIGEST_PATTERN.test(expectedContentDigest)) {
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
    const run = ownValue(inspected, "run");
    const operationRef = decodeRef(ownValue(inspected, "operationRef"), "operation");
    const liveAttempt = decodeRef(ownValue(inspected, "attemptRef"), "attempt");
    const attemptRef = decodeRef(root.get("attemptRef"), "attempt");
    if (
      typeof run !== "object" ||
      run === null ||
      operationRef === undefined ||
      liveAttempt === undefined ||
      attemptRef === undefined ||
      attemptRef.id !== liveAttempt.id
    ) {
      return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
    }
    const prompt = readPrompt(ownValue(run, "prompt"));
    if (ownValue(run, "stage") !== "prompt_persisted" || prompt === undefined) {
      return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
    }
    if (prompt.contentDigest !== expectedContentDigest) {
      return mapThrown(Object.freeze({ code: "IDEMPOTENCY_CONFLICT" }));
    }
    const recoverInput = Object.freeze({
      sessionRef: root.get("sessionRef"),
      operationRef,
      attemptRef,
      resourceRef: prompt.resourceRef,
      expectedContentDigest,
    });
    try {
      await recoverHost.call(resource, recoverInput);
    } catch (error) {
      return mapThrown(error);
    }
    let bytes: unknown;
    try {
      bytes = await readHost.call(resource, recoverInput);
    } catch (error) {
      return mapThrown(error);
    }
    if (!(bytes instanceof Uint8Array) || sha256Digest(bytes) !== expectedContentDigest) {
      return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: 1 as const,
        stage: "prompt_persisted" as const,
        operationRef,
        attemptRef: liveAttempt,
        prompt,
        bytes,
      }),
    });
  };

  return Object.freeze({ recover });
}
