import { canonicalSafeIntegerDecimalBytes } from "../../kernel/canonical-integer.js";
import { createOperation } from "../core/domain/operation-aggregate.js";
import { compileProductFunctionPreparationBeginIntentV1 } from "./preparation-begin-intent.js";
import { transitionOperation } from "../core/domain/operation-aggregate.js";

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

const ROOT_KEYS = Object.freeze(["intent", "nowMs"] as const);
const FORBIDDEN = Object.freeze([
  "callback",
  "execute",
  "lease",
  "clock",
  "fingerprint",
  "Date",
] as const);

function invalid(): ProductFunctionPreparationBeginProposalResultV1 {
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

export function proposeProductFunctionPreparationBeginV1(
  input: unknown,
): ProductFunctionPreparationBeginProposalResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const nowMs = root.get("nowMs");
    if (canonicalSafeIntegerDecimalBytes(nowMs) === undefined) return invalid();
    if (typeof nowMs !== "number") return invalid();
    const compiled = compileProductFunctionPreparationBeginIntentV1(root.get("intent"));
    if (compiled.status !== "ok") return invalid();
    const created = createOperation({
      operationId: compiled.value.operationId,
      kind: "product_function",
      sessionRef: compiled.value.sessionRef,
      inputFingerprint: compiled.value.inputValueFingerprint,
      createdAtMs: nowMs,
    });
    if (created.status !== "ok") return invalid();
    const transitioned = transitionOperation({
      record: created.value,
      command: {
        kind: "prepare-attempt",
        operationRef: created.value.ref,
        attemptId: compiled.value.attemptId,
        nowMs,
      },
    });
    if (transitioned.status !== "ok") return invalid();
    const after = transitioned.value.after;
    const attempt = after.attempts[0];
    if (
      after.state !== "running" ||
      after.ref.revision !== 2 ||
      attempt === undefined ||
      attempt.state !== "prepared" ||
      attempt.ordinal !== 1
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
    return invalid();
  }
}
