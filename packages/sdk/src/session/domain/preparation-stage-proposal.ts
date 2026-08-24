import { canonicalSafeIntegerDecimalBytes } from "../../kernel/canonical-integer.js";
import {
  copyAttemptRecordForDomain,
  copyExactRefForDomain,
  isDomainFingerprint,
} from "../core/domain/operation-aggregate.js";
import {
  copyOperationRecordForDomain,
  type OperationRecordV1,
} from "../core/domain/operation-aggregate.js";
import {
  classifyProductFunctionPreparationStageEdgeV1,
  type ProductFunctionPreparationFactKindV1,
  type ProductFunctionPreparationStageV1,
} from "./preparation-stage-edge.js";

export type ProductFunctionPreparationStageFactV1 =
  | Readonly<{
      readonly kind: "function_bundle";
      readonly ref: Readonly<{
        readonly kind: "frozen-resource-bundle";
        readonly id: string;
        readonly revision: number;
      }>;
      readonly receiptDigest: `sha256:${string}`;
    }>
  | Readonly<{
      readonly kind: "contract_bundle";
      readonly ref: Readonly<{
        readonly kind: "frozen-resource-bundle";
        readonly id: string;
        readonly revision: number;
      }>;
      readonly receiptDigest: `sha256:${string}`;
    }>
  | Readonly<{
      readonly kind: "input_resource";
      readonly ref: Readonly<{
        readonly kind: "result-resource";
        readonly id: string;
        readonly revision: number;
      }>;
      readonly receiptDigest: `sha256:${string}`;
    }>
  | Readonly<{
      readonly kind: "model_resolution";
      readonly ref: Readonly<{
        readonly kind: "model-resolution-receipt";
        readonly id: string;
        readonly revision: number;
      }>;
      readonly receiptDigest: `sha256:${string}`;
    }>;

export type ProductFunctionPreparationStageProposalValueV1 = Readonly<{
  readonly operationRef: Readonly<{
    readonly kind: "operation";
    readonly id: string;
    readonly revision: number;
  }>;
  readonly attemptRef: Readonly<{
    readonly kind: "attempt";
    readonly id: string;
    readonly revision: number;
  }>;
  readonly sessionRef: Readonly<{
    readonly kind: "session";
    readonly id: string;
    readonly revision: number;
  }>;
  readonly operationState: "running";
  readonly attemptState: "prepared";
  readonly attemptOrdinal: 1;
  readonly preparationStage: Exclude<ProductFunctionPreparationStageV1, "ready" | "operation_prepared">;
  readonly fact: ProductFunctionPreparationStageFactV1;
  readonly updatedAtMs: number;
  readonly after: OperationRecordV1;
}>;

export type ProductFunctionPreparationStageProposalResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ProductFunctionPreparationStageProposalValueV1;
    }>
  | Readonly<{ readonly status: "error"; readonly code: "OPERATION_INVALID" }>;

const ROOT_KEYS = Object.freeze(["record", "currentStage", "nextStage", "fact", "nowMs"] as const);
const FACT_KEYS = Object.freeze(["kind", "ref", "receiptDigest"] as const);
const FORBIDDEN = Object.freeze([
  "callback",
  "execute",
  "lease",
  "clock",
  "Date",
  "callContext",
  "binding",
] as const);
const REF_KIND_BY_FACT = Object.freeze({
  function_bundle: "frozen-resource-bundle",
  contract_bundle: "frozen-resource-bundle",
  input_resource: "result-resource",
  model_resolution: "model-resolution-receipt",
} as const);

function invalid(): ProductFunctionPreparationStageProposalResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "OPERATION_INVALID" as const,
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
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set<string>(required);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allow.has(key) || (FORBIDDEN as readonly string[]).includes(key)) {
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

function copyFact(
  input: unknown,
  expectedKind: ProductFunctionPreparationFactKindV1,
): ProductFunctionPreparationStageFactV1 | undefined {
  const root = readClosed(input, FACT_KEYS);
  if (!root || root.get("kind") !== expectedKind) return undefined;
  const receiptDigest = root.get("receiptDigest");
  if (!isDomainFingerprint(receiptDigest)) return undefined;
  const refKind = REF_KIND_BY_FACT[expectedKind];
  const ref = copyExactRefForDomain(root.get("ref"), refKind);
  if (!ref) return undefined;
  if (expectedKind === "function_bundle") {
    return Object.freeze({
      kind: expectedKind,
      ref,
      receiptDigest,
    });
  }
  if (expectedKind === "contract_bundle") {
    return Object.freeze({
      kind: expectedKind,
      ref,
      receiptDigest,
    });
  }
  if (expectedKind === "input_resource") {
    return Object.freeze({
      kind: expectedKind,
      ref,
      receiptDigest,
    });
  }
  return Object.freeze({
    kind: expectedKind,
    ref,
    receiptDigest,
  });
}

export function proposeProductFunctionPreparationStageV1(
  input: unknown,
): ProductFunctionPreparationStageProposalResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const nowMs = root.get("nowMs");
    if (canonicalSafeIntegerDecimalBytes(nowMs) === undefined) return invalid();
    if (typeof nowMs !== "number") return invalid();
    const record = copyOperationRecordForDomain(root.get("record"));
    if (!record) return invalid();
    const attempt = record.attempts[0];
    if (
      record.kind !== "product_function" ||
      record.state !== "running" ||
      record.attempts.length !== 1 ||
      attempt === undefined ||
      attempt.state !== "prepared" ||
      attempt.ordinal !== 1 ||
      nowMs < record.updatedAtMs
    ) {
      return invalid();
    }
    const edge = classifyProductFunctionPreparationStageEdgeV1(Object.freeze({
      currentStage: root.get("currentStage"),
      nextStage: root.get("nextStage"),
      factKind: readClosed(root.get("fact"), FACT_KEYS)?.get("kind"),
    }));
    if (edge.status !== "ok") return invalid();
    const fact = copyFact(root.get("fact"), edge.value.factKind);
    if (!fact) return invalid();
    const nextAttempt = copyAttemptRecordForDomain(Object.freeze({
      schemaVersion: 1 as const,
      id: attempt.id,
      revision: attempt.revision + 1,
      ordinal: attempt.ordinal,
      state: "prepared" as const,
      usageReceiptRefs: Object.freeze([]),
      resultResourceRefs: Object.freeze([]),
    }));
    if (!nextAttempt) return invalid();
    const afterInput: Record<string, unknown> = {
      schemaVersion: 1,
      ref: Object.freeze({
        kind: "operation" as const,
        id: record.ref.id,
        revision: record.ref.revision + 1,
      }),
      kind: record.kind,
      sessionRef: record.sessionRef,
      state: "running",
      inputFingerprint: record.inputFingerprint,
      attempts: Object.freeze([nextAttempt]),
      createdAtMs: record.createdAtMs,
      updatedAtMs: nowMs,
    };
    if (record.retryOf) afterInput.retryOf = record.retryOf;
    const after = copyOperationRecordForDomain(afterInput);
    if (
      !after ||
      after.state !== "running" ||
      after.ref.revision !== record.ref.revision + 1 ||
      after.attempts[0]?.state !== "prepared" ||
      after.attempts[0].revision !== attempt.revision + 1
    ) {
      return invalid();
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        operationRef: Object.freeze({
          kind: "operation" as const,
          id: after.ref.id,
          revision: after.ref.revision,
        }),
        attemptRef: Object.freeze({
          kind: "attempt" as const,
          id: nextAttempt.id,
          revision: nextAttempt.revision,
        }),
        sessionRef: Object.freeze({
          kind: "session" as const,
          id: record.sessionRef.id,
          revision: record.sessionRef.revision,
        }),
        operationState: "running" as const,
        attemptState: "prepared" as const,
        attemptOrdinal: 1 as const,
        preparationStage: edge.value.nextStage,
        fact,
        updatedAtMs: nowMs,
        after,
      }),
    });
  } catch {
    return invalid();
  }
}
