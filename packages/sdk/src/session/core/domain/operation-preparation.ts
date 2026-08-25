import { canonicalSafeIntegerDecimalBytes } from "../../../kernel/canonical-integer.js";
import { decodeExactRefV1 as canonicalExactRefBytes } from "../../../kernel/core/index.js";
import {
  copyAttemptRecordForDomain,
  copyExactRefForDomain,
  copyOperationRecordForDomain,
  createOperation,
  isDomainFingerprint,
  transitionOperation,
  type OperationRecordV1,
} from "./operation-aggregate.js";

function isPreparationDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function readPreparationClosed(
  input: unknown,
  required: readonly string[],
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set<string>(required);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allow.has(key)) return undefined;
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (
        descriptor === undefined ||
        !isPreparationDataDescriptor(descriptor) ||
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


export type ProductFunctionPreparationBeginIntentValueV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly kind: "product_function";
  readonly sessionRef: Readonly<{
    readonly kind: "session";
    readonly id: string;
    readonly revision: number;
  }>;
  readonly operationId: string;
  readonly attemptId: string;
  readonly commandFingerprint: `sha256:${string}`;
  readonly inputValueFingerprint: `sha256:${string}`;
  readonly operationTotalMs: number;
  readonly idempotencyKey: string;
}>;

export type ProductFunctionPreparationBeginIntentResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ProductFunctionPreparationBeginIntentValueV1;
    }>
  | Readonly<{ readonly status: "error"; readonly code: "OPERATION_INVALID" }>;

const BEGIN_INTENT_ROOT_KEYS = Object.freeze([
  "sessionRef",
  "operationId",
  "attemptId",
  "commandFingerprint",
  "inputValueFingerprint",
  "operationTotalMs",
  "idempotencyKey",
] as const);
const BEGIN_INTENT_KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const BEGIN_INTENT_DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;
const BEGIN_INTENT_TEXT_ENCODER = new TextEncoder();
const BEGIN_INTENT_MIN_TOTAL_MS = 1;
const BEGIN_INTENT_MAX_TOTAL_MS = 900000;

function invalidBEGIN_INTENT(): ProductFunctionPreparationBeginIntentResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "OPERATION_INVALID" as const,
  });
}

function isDerivedKey(value: unknown): value is string {
  if (typeof value !== "string" || !BEGIN_INTENT_KEY_PATTERN.test(value)) return false;
  const bytes = BEGIN_INTENT_TEXT_ENCODER.encode(value).byteLength;
  return bytes >= 1 && bytes <= 256;
}

function isDigest(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && BEGIN_INTENT_DIGEST_PATTERN.test(value);
}

function isOperationTotalMs(value: unknown): value is number {
  if (canonicalSafeIntegerDecimalBytes(value) === undefined) return false;
  return typeof value === "number" && value >= BEGIN_INTENT_MIN_TOTAL_MS && value <= BEGIN_INTENT_MAX_TOTAL_MS;
}

function copySessionRef(
  input: unknown,
): ProductFunctionPreparationBeginIntentValueV1["sessionRef"] | undefined {
  const decoded = canonicalExactRefBytes(input, "session");
  if (decoded.status !== "ok") return undefined;
  return Object.freeze({
    kind: "session",
    id: decoded.value.id,
    revision: decoded.value.revision,
  });
}

export function compileProductFunctionPreparationBeginIntentV1(
  input: unknown,
): ProductFunctionPreparationBeginIntentResultV1 {
  try {
    const root = readPreparationClosed(input, BEGIN_INTENT_ROOT_KEYS);
    if (!root) return invalidBEGIN_INTENT();
    const operationId = root.get("operationId");
    const attemptId = root.get("attemptId");
    const commandFingerprint = root.get("commandFingerprint");
    const inputValueFingerprint = root.get("inputValueFingerprint");
    const operationTotalMs = root.get("operationTotalMs");
    const idempotencyKey = root.get("idempotencyKey");
    if (
      !isDerivedKey(operationId) ||
      !isDerivedKey(attemptId) ||
      !isDigest(commandFingerprint) ||
      !isDigest(inputValueFingerprint) ||
      !isDerivedKey(idempotencyKey) ||
      !isOperationTotalMs(operationTotalMs)
    ) {
      return invalidBEGIN_INTENT();
    }
    const sessionRef = copySessionRef(root.get("sessionRef"));
    if (!sessionRef) return invalidBEGIN_INTENT();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: 1 as const,
        kind: "product_function" as const,
        sessionRef,
        operationId,
        attemptId,
        commandFingerprint,
        inputValueFingerprint,
        operationTotalMs,
        idempotencyKey,
      }),
    });
  } catch {
    return invalidBEGIN_INTENT();
  }
}

export type ProductFunctionPreparationBeginProposalValueV1 = Readonly<{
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
  readonly preparationStage: "operation_prepared";
  readonly inputFingerprint: `sha256:${string}`;
  readonly createdAtMs: number;
}>;

export type ProductFunctionPreparationBeginProposalResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ProductFunctionPreparationBeginProposalValueV1;
    }>
  | Readonly<{ readonly status: "error"; readonly code: "OPERATION_INVALID" }>;

const BEGIN_PROPOSAL_ROOT_KEYS = Object.freeze(["intent", "nowMs"] as const);

function invalidBEGIN_PROPOSAL(): ProductFunctionPreparationBeginProposalResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "OPERATION_INVALID" as const,
  });
}

export function proposeProductFunctionPreparationBeginV1(
  input: unknown,
): ProductFunctionPreparationBeginProposalResultV1 {
  try {
    const root = readPreparationClosed(input, BEGIN_PROPOSAL_ROOT_KEYS);
    if (!root) return invalidBEGIN_PROPOSAL();
    const nowMs = root.get("nowMs");
    if (canonicalSafeIntegerDecimalBytes(nowMs) === undefined) return invalidBEGIN_PROPOSAL();
    if (typeof nowMs !== "number") return invalidBEGIN_PROPOSAL();
    const compiled = compileProductFunctionPreparationBeginIntentV1(root.get("intent"));
    if (compiled.status !== "ok") return invalidBEGIN_PROPOSAL();
    const created = createOperation({
      operationId: compiled.value.operationId,
      kind: "product_function",
      sessionRef: compiled.value.sessionRef,
      inputFingerprint: compiled.value.inputValueFingerprint,
      createdAtMs: nowMs,
    });
    if (created.status !== "ok") return invalidBEGIN_PROPOSAL();
    const transitioned = transitionOperation({
      record: created.value,
      command: {
        kind: "prepare-attempt",
        operationRef: created.value.ref,
        attemptId: compiled.value.attemptId,
        nowMs,
      },
    });
    if (transitioned.status !== "ok") return invalidBEGIN_PROPOSAL();
    const after = transitioned.value.after;
    const attempt = after.attempts[0];
    if (
      after.state !== "running" ||
      after.ref.revision !== 2 ||
      attempt === undefined ||
      attempt.state !== "prepared" ||
      attempt.ordinal !== 1
    ) {
      return invalidBEGIN_PROPOSAL();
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
          id: attempt.id,
          revision: attempt.revision,
        }),
        sessionRef: compiled.value.sessionRef,
        operationState: "running" as const,
        attemptState: "prepared" as const,
        attemptOrdinal: 1 as const,
        preparationStage: "operation_prepared" as const,
        inputFingerprint: compiled.value.inputValueFingerprint,
        createdAtMs: nowMs,
      }),
    });
  } catch {
    return invalidBEGIN_PROPOSAL();
  }
}

export type ProductFunctionPreparationDeadlineOutcomeV1 = "active" | "expired";

export type ProductFunctionPreparationDeadlineValueV1 = Readonly<{
  readonly outcome: ProductFunctionPreparationDeadlineOutcomeV1;
}>;

export type ProductFunctionPreparationDeadlineResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ProductFunctionPreparationDeadlineValueV1;
    }>
  | Readonly<{ readonly status: "error"; readonly code: "OPERATION_INVALID" }>;

const DEADLINE_ROOT_KEYS = Object.freeze([
  "startedAtMonotonicMs",
  "expiresAtMonotonicMs",
  "nowMonotonicMs",
] as const);

function invalidDEADLINE(): ProductFunctionPreparationDeadlineResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "OPERATION_INVALID" as const,
  });
}

function asSafeInteger(value: unknown): number | undefined {
  if (canonicalSafeIntegerDecimalBytes(value) === undefined) return undefined;
  return typeof value === "number" ? value : undefined;
}

export function classifyProductFunctionPreparationDeadlineV1(
  input: unknown,
): ProductFunctionPreparationDeadlineResultV1 {
  try {
    const root = readPreparationClosed(input, DEADLINE_ROOT_KEYS);
    if (!root) return invalidDEADLINE();
    const started = asSafeInteger(root.get("startedAtMonotonicMs"));
    const expires = asSafeInteger(root.get("expiresAtMonotonicMs"));
    const now = asSafeInteger(root.get("nowMonotonicMs"));
    if (started === undefined || expires === undefined || now === undefined) return invalidDEADLINE();
    if (expires < started) return invalidDEADLINE();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        outcome: now < expires ? ("active" as const) : ("expired" as const),
      }),
    });
  } catch {
    return invalidDEADLINE();
  }
}

export type ProductFunctionPreparationStageV1 =
  | "operation_prepared"
  | "function_frozen"
  | "contracts_frozen"
  | "input_persisted"
  | "model_resolved"
  | "ready";

export type ProductFunctionPreparationFactKindV1 =
  | "function_bundle"
  | "contract_bundle"
  | "input_resource"
  | "model_resolution";

export type ProductFunctionPreparationStageEdgeValueV1 = Readonly<{
  readonly currentStage: Exclude<ProductFunctionPreparationStageV1, "ready">;
  readonly nextStage: Exclude<ProductFunctionPreparationStageV1, "ready" | "operation_prepared">;
  readonly factKind: ProductFunctionPreparationFactKindV1;
}>;

export type ProductFunctionPreparationStageEdgeResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ProductFunctionPreparationStageEdgeValueV1;
    }>
  | Readonly<{ readonly status: "error"; readonly code: "OPERATION_INVALID" }>;

const STAGE_EDGE_ROOT_KEYS = Object.freeze(["currentStage", "nextStage", "factKind"] as const);
const PREPARATION_STAGE_EDGES = Object.freeze([
  Object.freeze({
    currentStage: "operation_prepared",
    nextStage: "function_frozen",
    factKind: "function_bundle",
  }),
  Object.freeze({
    currentStage: "function_frozen",
    nextStage: "contracts_frozen",
    factKind: "contract_bundle",
  }),
  Object.freeze({
    currentStage: "contracts_frozen",
    nextStage: "input_persisted",
    factKind: "input_resource",
  }),
  Object.freeze({
    currentStage: "input_persisted",
    nextStage: "model_resolved",
    factKind: "model_resolution",
  }),
] as const);

function invalidSTAGE_EDGE(): ProductFunctionPreparationStageEdgeResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "OPERATION_INVALID" as const,
  });
}

function matchEdge(
  currentStage: unknown,
  nextStage: unknown,
  factKind: unknown,
): ProductFunctionPreparationStageEdgeValueV1 | undefined {
  for (const edge of PREPARATION_STAGE_EDGES) {
    if (
      edge.currentStage === currentStage &&
      edge.nextStage === nextStage &&
      edge.factKind === factKind
    ) {
      return edge;
    }
  }
  return undefined;
}

export function classifyProductFunctionPreparationStageEdgeV1(
  input: unknown,
): ProductFunctionPreparationStageEdgeResultV1 {
  try {
    const root = readPreparationClosed(input, STAGE_EDGE_ROOT_KEYS);
    if (!root) return invalidSTAGE_EDGE();
    const edge = matchEdge(root.get("currentStage"), root.get("nextStage"), root.get("factKind"));
    if (!edge) return invalidSTAGE_EDGE();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        currentStage: edge.currentStage,
        nextStage: edge.nextStage,
        factKind: edge.factKind,
      }),
    });
  } catch {
    return invalidSTAGE_EDGE();
  }
}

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

const STAGE_PROPOSAL_ROOT_KEYS = Object.freeze(["record", "currentStage", "nextStage", "fact", "nowMs"] as const);
const STAGE_FACT_KEYS = Object.freeze(["kind", "ref", "receiptDigest"] as const);
const STAGE_REF_KIND_BY_FACT = Object.freeze({
  function_bundle: "frozen-resource-bundle",
  contract_bundle: "frozen-resource-bundle",
  input_resource: "result-resource",
  model_resolution: "model-resolution-receipt",
} as const);

function invalidSTAGE_PROPOSAL(): ProductFunctionPreparationStageProposalResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "OPERATION_INVALID" as const,
  });
}

function copyFact(
  input: unknown,
  expectedKind: ProductFunctionPreparationFactKindV1,
): ProductFunctionPreparationStageFactV1 | undefined {
  const root = readPreparationClosed(input, STAGE_FACT_KEYS);
  if (!root || root.get("kind") !== expectedKind) return undefined;
  const receiptDigest = root.get("receiptDigest");
  if (!isDomainFingerprint(receiptDigest)) return undefined;

  if (expectedKind === "function_bundle") {
    const ref = copyExactRefForDomain(root.get("ref"), "frozen-resource-bundle");
    return ref ? Object.freeze({ kind: expectedKind, ref, receiptDigest }) : undefined;
  }
  if (expectedKind === "contract_bundle") {
    const ref = copyExactRefForDomain(root.get("ref"), "frozen-resource-bundle");
    return ref ? Object.freeze({ kind: expectedKind, ref, receiptDigest }) : undefined;
  }
  if (expectedKind === "input_resource") {
    const ref = copyExactRefForDomain(root.get("ref"), "result-resource");
    return ref ? Object.freeze({ kind: expectedKind, ref, receiptDigest }) : undefined;
  }
  const ref = copyExactRefForDomain(root.get("ref"), "model-resolution-receipt");
  return ref ? Object.freeze({ kind: expectedKind, ref, receiptDigest }) : undefined;
}

export function proposeProductFunctionPreparationStageV1(
  input: unknown,
): ProductFunctionPreparationStageProposalResultV1 {
  try {
    const root = readPreparationClosed(input, STAGE_PROPOSAL_ROOT_KEYS);
    if (!root) return invalidSTAGE_PROPOSAL();
    const nowMs = root.get("nowMs");
    if (canonicalSafeIntegerDecimalBytes(nowMs) === undefined) return invalidSTAGE_PROPOSAL();
    if (typeof nowMs !== "number") return invalidSTAGE_PROPOSAL();
    const record = copyOperationRecordForDomain(root.get("record"));
    if (!record) return invalidSTAGE_PROPOSAL();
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
      return invalidSTAGE_PROPOSAL();
    }
    const edge = classifyProductFunctionPreparationStageEdgeV1(Object.freeze({
      currentStage: root.get("currentStage"),
      nextStage: root.get("nextStage"),
      factKind: readPreparationClosed(root.get("fact"), STAGE_FACT_KEYS)?.get("kind"),
    }));
    if (edge.status !== "ok") return invalidSTAGE_PROPOSAL();
    const fact = copyFact(root.get("fact"), edge.value.factKind);
    if (!fact) return invalidSTAGE_PROPOSAL();
    const nextAttempt = copyAttemptRecordForDomain(Object.freeze({
      schemaVersion: 1 as const,
      id: attempt.id,
      revision: attempt.revision + 1,
      ordinal: attempt.ordinal,
      state: "prepared" as const,
      usageReceiptRefs: Object.freeze([]),
      resultResourceRefs: Object.freeze([]),
    }));
    if (!nextAttempt) return invalidSTAGE_PROPOSAL();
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
      return invalidSTAGE_PROPOSAL();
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
    return invalidSTAGE_PROPOSAL();
  }
}

export type ProductFunctionPreparationFinalizeProposalValueV1 = Readonly<{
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
  readonly preparationStage: "ready";
  readonly updatedAtMs: number;
  readonly after: OperationRecordV1;
}>;

export type ProductFunctionPreparationFinalizeProposalResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ProductFunctionPreparationFinalizeProposalValueV1;
    }>
  | Readonly<{ readonly status: "error"; readonly code: "OPERATION_INVALID" }>;

const FINALIZE_ROOT_KEYS = Object.freeze(["record", "nowMs"] as const);

function invalidFINALIZE(): ProductFunctionPreparationFinalizeProposalResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "OPERATION_INVALID" as const,
  });
}

export function proposeProductFunctionPreparationFinalizeV1(
  input: unknown,
): ProductFunctionPreparationFinalizeProposalResultV1 {
  try {
    const root = readPreparationClosed(input, FINALIZE_ROOT_KEYS);
    if (!root) return invalidFINALIZE();
    const nowMs = root.get("nowMs");
    if (canonicalSafeIntegerDecimalBytes(nowMs) === undefined) return invalidFINALIZE();
    if (typeof nowMs !== "number") return invalidFINALIZE();
    const record = copyOperationRecordForDomain(root.get("record"));
    if (!record) return invalidFINALIZE();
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
      return invalidFINALIZE();
    }
    const nextAttempt = copyAttemptRecordForDomain(Object.freeze({
      schemaVersion: 1 as const,
      id: attempt.id,
      revision: attempt.revision + 1,
      ordinal: attempt.ordinal,
      state: "prepared" as const,
      usageReceiptRefs: Object.freeze([]),
      resultResourceRefs: Object.freeze([]),
    }));
    if (!nextAttempt) return invalidFINALIZE();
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
      return invalidFINALIZE();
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
        preparationStage: "ready" as const,
        updatedAtMs: nowMs,
        after,
      }),
    });
  } catch {
    return invalidFINALIZE();
  }
}
