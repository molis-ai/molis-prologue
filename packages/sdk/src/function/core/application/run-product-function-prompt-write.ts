import { createRuntimeHostError } from "../../../kernel/runtime-error.js";
import { decodeExactRefV1 } from "../../../kernel/core/index.js";
import { createProductFunctionPrepareInspect } from "./prepare-inspect.js";
import { mapProductFunctionPrepareSourceErrorV1 } from "../domain/prepare-source-error.js";
import type { ProductFunctionPrepareSourceErrorValueV1 } from "../domain/prepare-source-error.js";
import type { PrepareInspectDependencyPort } from "../ports/prepare-dependencies.js";
import type {
  RunPromptRecordDependencyPort,
  RunPromptWriteIntentDependencyPort,
} from "../ports/run-prompt-dependencies.js";

export type ProductFunctionRunPromptWriteResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ProductFunctionRunPromptWriteValueV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly error: ProductFunctionPrepareSourceErrorValueV1;
    }>;

export interface ProductFunctionRunPromptWriteValueV1 {
  readonly schemaVersion: 1;
  readonly stage: "prompt_persisted";
  readonly operationRef: ExactRefV1;
  readonly attemptRef: ExactRefV1;
  readonly resourceRef: ExactRefV1;
  readonly contentDigest: string;
  readonly prompt: ProductFunctionRunPromptWritePromptV1;
}

export interface ProductFunctionRunPromptWritePromptV1 {
  readonly expectedStage: "builder_invocation_fenced";
  readonly resourceRef: ExactRefV1;
  readonly contentDigest: string;
  readonly messageIntentFingerprint: string;
  readonly promptFactDigest: string;
}

export interface ProductFunctionRunPromptWritePort {
  persist(input: unknown): Promise<ProductFunctionRunPromptWriteResultV1>;
}

type ExactRefV1 = Readonly<{
  readonly kind: string;
  readonly id: string;
  readonly revision: number;
}>;

const FACTORY_KEYS = Object.freeze(["operation", "resource"] as const);
const INPUT_KEYS = Object.freeze([
  "operationRef",
  "expectedStage",
  "sessionRef",
  "resourceId",
  "sourceHex",
  "canonicalUtf8Bytes",
  "messageIntentFingerprint",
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
  "receiptDigest",
  "source",
] as const);
const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;
const HEX_PATTERN = /^([0-9a-f]{2})+$/;

function invalidInput(): ProductFunctionRunPromptWriteResultV1 {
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

function mapThrown(error: unknown): ProductFunctionRunPromptWriteResultV1 {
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

function readPrompt(input: unknown): ProductFunctionRunPromptWritePromptV1 | undefined {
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

export function createProductFunctionRunPromptWrite<InspectResult, RecordResult, WriteResult>(input: Readonly<{
  readonly operation: PrepareInspectDependencyPort<InspectResult> &
    RunPromptRecordDependencyPort<RecordResult>;
  readonly resource: RunPromptWriteIntentDependencyPort<WriteResult>;
}>): ProductFunctionRunPromptWritePort;
export function createProductFunctionRunPromptWrite(input: unknown): ProductFunctionRunPromptWritePort;
export function createProductFunctionRunPromptWrite(input: unknown): ProductFunctionRunPromptWritePort {
  const factory = readClosed(input, FACTORY_KEYS, Object.freeze([]));
  const operation = factory?.get("operation");
  const resource = factory?.get("resource");
  const persistHost = ownMethod(operation, "recordProductFunctionPrompt");
  const inspectHost = ownMethod(operation, "inspectProductFunctionPreparation");
  const writeHost = ownMethod(resource, "writePromptIntent");
  if (
    !factory ||
    typeof operation !== "object" ||
    operation === null ||
    typeof resource !== "object" ||
    resource === null ||
    !persistHost ||
    !inspectHost ||
    !writeHost
  ) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const inspect = createProductFunctionPrepareInspect(Object.freeze({
    operationInspect: operation,
  }));

  const persist = async (raw: unknown): Promise<ProductFunctionRunPromptWriteResultV1> => {
    const root = readClosed(raw, INPUT_KEYS);
    if (!root) return invalidInput();
    if (root.get("expectedStage") !== "builder_invocation_fenced") return invalidInput();
    const sourceHex = root.get("sourceHex");
    const canonicalUtf8Bytes = root.get("canonicalUtf8Bytes");
    const messageIntentFingerprint = root.get("messageIntentFingerprint");
    const promptFactDigest = root.get("promptFactDigest");
    if (
      typeof sourceHex !== "string" ||
      !HEX_PATTERN.test(sourceHex) ||
      typeof canonicalUtf8Bytes !== "number" ||
      sourceHex.length !== canonicalUtf8Bytes * 2 ||
      typeof messageIntentFingerprint !== "string" ||
      typeof promptFactDigest !== "string" ||
      !DIGEST_PATTERN.test(messageIntentFingerprint) ||
      !DIGEST_PATTERN.test(promptFactDigest)
    ) {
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
    const liveAttempt = decodeRef(ownValue(inspected, "attemptRef"), "attempt");
    if (
      typeof run !== "object" ||
      run === null ||
      ownValue(run, "stage") !== "builder_invocation_fenced" ||
      liveAttempt === undefined
    ) {
      return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
    }
    let written: unknown;
    try {
      written = await writeHost.call(resource, Object.freeze({
        sessionRef: root.get("sessionRef"),
        operationRef: root.get("operationRef"),
        attemptRef: liveAttempt,
        resourceId: root.get("resourceId"),
        sourceHex,
        canonicalUtf8Bytes,
        messageIntentFingerprint,
        idempotencyKey: root.get("writeIdempotencyKey"),
      }));
    } catch (error) {
      return mapThrown(error);
    }
    if (typeof written !== "object" || written === null) {
      return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
    }
    const resourceRef = decodeRef(ownValue(written, "resourceRef"), "result-resource");
    const contentDigest = ownValue(written, "contentDigest");
    if (
      resourceRef === undefined ||
      typeof contentDigest !== "string" ||
      !DIGEST_PATTERN.test(contentDigest)
    ) {
      return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
    }
    let recorded: unknown;
    try {
      recorded = await persistHost.call(operation, Object.freeze({
        operationRef: root.get("operationRef"),
        expectedStage: "builder_invocation_fenced",
        resourceRef,
        contentDigest,
        messageIntentFingerprint,
        promptFactDigest,
        stageIdempotencyKey: root.get("stageIdempotencyKey"),
      }));
    } catch (error) {
      return mapThrown(error);
    }
    if (typeof recorded !== "object" || recorded === null) {
      return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
    }
    const operationRef = decodeRef(ownValue(recorded, "committedOperationRef"), "operation");
    const attemptRef = decodeRef(ownValue(recorded, "changedAttemptRef"), "attempt");
    if (operationRef === undefined || attemptRef === undefined) {
      return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
    }
    try {
      const after = await inspect.inspectPreparation(Object.freeze({
        operationRef,
      }));
      if (typeof after !== "object" || after === null) {
        return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
      }
      const afterRun = ownValue(after, "run");
      if (typeof afterRun !== "object" || afterRun === null) {
        return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
      }
      const prompt = readPrompt(ownValue(afterRun, "prompt"));
      if (
        ownValue(afterRun, "stage") !== "prompt_persisted" ||
        prompt === undefined ||
        prompt.resourceRef.id !== resourceRef.id ||
        prompt.contentDigest !== contentDigest ||
        prompt.messageIntentFingerprint !== messageIntentFingerprint ||
        prompt.promptFactDigest !== promptFactDigest
      ) {
        return mapThrown(Object.freeze({ code: "RECONCILIATION_REQUIRED" }));
      }
      return Object.freeze({
        status: "ok" as const,
        value: Object.freeze({
          schemaVersion: 1 as const,
          stage: "prompt_persisted" as const,
          operationRef,
          attemptRef,
          resourceRef,
          contentDigest,
          prompt,
        }),
      });
    } catch (error) {
      return mapThrown(error);
    }
  };

  return Object.freeze({ persist });
}
