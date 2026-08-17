import { createRuntimeHostError } from "../../kernel/runtime-error.js";
import { canonicalExactRefBytes } from "../../kernel/admin/exact-ref.js";
import { canonicalSafeIntegerDecimalBytes } from "../../kernel/canonical-integer.js";
import type { OperationMutationReceipt } from "../../session/application/operation-service.js";

export interface ProductFunctionPrepareRecordStageFromContextPort {
  recordStageFromContext(input: unknown): Promise<OperationMutationReceipt>;
}

const FACTORY_KEYS = Object.freeze(["operationRecordStage"] as const);
const INPUT_KEYS = Object.freeze([
  "sessionRef",
  "operationRef",
  "attemptRef",
  "deadline",
  "signal",
  "currentStage",
  "nextStage",
  "fact",
  "stageIdempotencyKey",
] as const);
const DEADLINE_KEYS = Object.freeze([
  "schemaVersion",
  "startedAtMonotonicMs",
  "expiresAtMonotonicMs",
  "clockFingerprint",
  "deadlineDigest",
] as const);
const FACT_KEYS = Object.freeze(["kind", "ref", "receiptDigest"] as const);
const FORBIDDEN = Object.freeze([
  "binding",
  "callback",
  "execute",
  "Date",
  "schemaVersion",
  "failureFingerprint",
  "errorCode",
  "expectedStage",
] as const);
const EDGES = Object.freeze([
  Object.freeze({
    currentStage: "operation_prepared",
    nextStage: "function_frozen",
    kind: "function_bundle",
    refKind: "frozen-resource-bundle",
  }),
  Object.freeze({
    currentStage: "function_frozen",
    nextStage: "contracts_frozen",
    kind: "contract_bundle",
    refKind: "frozen-resource-bundle",
  }),
  Object.freeze({
    currentStage: "contracts_frozen",
    nextStage: "input_persisted",
    kind: "input_resource",
    refKind: "result-resource",
  }),
  Object.freeze({
    currentStage: "input_persisted",
    nextStage: "model_resolved",
    kind: "model_resolution",
    refKind: "model-resolution-receipt",
  }),
] as const);
const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;
const KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const CLOCK_FINGERPRINT_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/;
const TEXT_ENCODER = new TextEncoder();
const MIN_TOTAL_MS = 1;
const MAX_TOTAL_MS = 900000;

function invalid(): never {
  throw Object.freeze({
    code: "FUNCTION_PREPARE_INPUT_INVALID" as const,
    retry: "never" as const,
    recovery: "fix_input" as const,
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

function isDerivedKey(value: unknown): value is string {
  if (typeof value !== "string" || !KEY_PATTERN.test(value)) return false;
  const bytes = TEXT_ENCODER.encode(value).byteLength;
  return bytes >= 1 && bytes <= 256;
}

function isDigest(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
}

function isClockFingerprint(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const bytes = TEXT_ENCODER.encode(value).byteLength;
  return bytes >= 1 && bytes <= 256 && CLOCK_FINGERPRINT_PATTERN.test(value);
}

function isTotalMs(value: unknown): value is number {
  if (canonicalSafeIntegerDecimalBytes(value) === undefined) return false;
  return typeof value === "number" &&
    Number.isInteger(value) &&
    !Object.is(value, -0) &&
    value >= MIN_TOTAL_MS &&
    value <= MAX_TOTAL_MS;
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

function copyRef<K extends string>(
  input: unknown,
  kind: K,
): Readonly<{ readonly kind: K; readonly id: string; readonly revision: number }> {
  try {
    canonicalExactRefBytes(input as never, kind);
  } catch {
    invalid();
  }
  const snapshot = input as {
    readonly kind: K;
    readonly id: string;
    readonly revision: number;
  };
  return Object.freeze({
    kind,
    id: snapshot.id,
    revision: snapshot.revision,
  });
}

function matchEdge(
  currentStage: unknown,
  nextStage: unknown,
  kind: unknown,
): (typeof EDGES)[number] | undefined {
  for (const edge of EDGES) {
    if (edge.currentStage === currentStage && edge.nextStage === nextStage && edge.kind === kind) {
      return edge;
    }
  }
  return undefined;
}

function copyDeadline(deadline: unknown): void {
  const root = readClosed(deadline, DEADLINE_KEYS, Object.freeze([]));
  if (!root) invalid();
  if (root.get("schemaVersion") !== 1) invalid();
  if (!isDigest(root.get("deadlineDigest"))) invalid();
  if (!isClockFingerprint(root.get("clockFingerprint"))) invalid();
  const started = root.get("startedAtMonotonicMs");
  const expires = root.get("expiresAtMonotonicMs");
  if (
    canonicalSafeIntegerDecimalBytes(started) === undefined ||
    canonicalSafeIntegerDecimalBytes(expires) === undefined
  ) {
    invalid();
  }
  const total = (expires as number) - (started as number);
  if (!isTotalMs(total)) invalid();
}

export function createProductFunctionPrepareRecordStageFromContext(
  input: unknown,
): ProductFunctionPrepareRecordStageFromContextPort {
  const factory = readClosed(input, FACTORY_KEYS, Object.freeze([]));
  const stageHost = factory?.get("operationRecordStage");
  const recordProductFunctionPreparationStage = ownMethod(
    stageHost,
    "recordProductFunctionPreparationStage",
  );
  if (!factory || !recordProductFunctionPreparationStage) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const recordStageFromContext = async (raw: unknown): Promise<OperationMutationReceipt> => {
    try {
      const root = readClosed(raw, INPUT_KEYS);
      if (!root) invalid();
      copyRef(root.get("sessionRef"), "session");
      copyDeadline(root.get("deadline"));
      const currentStage = root.get("currentStage");
      const nextStage = root.get("nextStage");
      const stageIdempotencyKey = root.get("stageIdempotencyKey");
      const factRoot = readClosed(root.get("fact"), FACT_KEYS, Object.freeze([]));
      if (!factRoot || !isDerivedKey(stageIdempotencyKey)) invalid();
      const kind = factRoot.get("kind");
      const receiptDigest = factRoot.get("receiptDigest");
      const edge = matchEdge(currentStage, nextStage, kind);
      if (!edge || !isDigest(receiptDigest)) invalid();
      const operationRef = copyRef(root.get("operationRef"), "operation");
      const attemptRef = copyRef(root.get("attemptRef"), "attempt");
      const ref = copyRef(factRoot.get("ref"), edge.refKind);
      return await recordProductFunctionPreparationStage.call(stageHost, Object.freeze({
        operationRef,
        attemptRef,
        currentStage,
        nextStage,
        fact: Object.freeze({
          kind,
          ref,
          receiptDigest,
        }),
        stageIdempotencyKey,
      })) as OperationMutationReceipt;
    } catch (error) {
      if (
        typeof error === "object" &&
        error !== null &&
        Object.prototype.hasOwnProperty.call(error, "code")
      ) {
        throw error;
      }
      invalid();
    }
  };
  return Object.freeze({ recordStageFromContext });
}
