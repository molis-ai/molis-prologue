import type { ExactRef } from "../../kernel/identity.js";
import {
  type AttemptRecordV1,
  type AttemptTerminalV1,
  copyExactRefArrayForDomain,
  copyExactRefForDomain,
  isDomainFingerprint,
  isDomainId,
  isDomainTime,
  isSafeDomainText,
  readClosedDataObject,
  snapshotHas,
  snapshotValue,
  type Sha256Fingerprint,
  validateAttemptRef,
} from "./attempt.js";
import {
  copyOperationRecordForDomain,
  type OperationRecordV1,
  type OperationState,
  type OperationTerminalV1,
} from "./operation.js";
import { validateOperationRef } from "./operation-ref.js";

type SettleOutcomeV1 =
  | Readonly<{ readonly kind: "completed"; readonly terminalResultRef?: ExactRef<"result-resource"> }>
  | Readonly<{
    readonly kind: "failed";
    readonly errorCode: string;
    readonly causeRef?: string;
    readonly retryEligible: boolean;
    readonly final: boolean;
  }>
  | Readonly<{ readonly kind: "cancelled"; readonly reasonCode?: string }>;

type ReconcileOutcomeV1 =
  | Readonly<{ readonly kind: "completed"; readonly terminalResultRef?: ExactRef<"result-resource"> }>
  | Readonly<{ readonly kind: "failed"; readonly errorCode: string; readonly causeRef?: string }>
  | Readonly<{ readonly kind: "cancelled"; readonly reasonCode?: string }>;

export type OperationAttemptCommandV1 =
  | Readonly<{
    readonly kind: "prepare-attempt";
    readonly operationRef: ExactRef<"operation">;
    readonly attemptId: string;
    readonly nowMs: number;
    readonly safeRetryFingerprint?: Sha256Fingerprint;
  }>
  | Readonly<{
    readonly kind: "mark-dispatched";
    readonly operationRef: ExactRef<"operation">;
    readonly attemptRef: ExactRef<"attempt">;
    readonly dispatchFingerprint: Sha256Fingerprint;
    readonly resolutionReceiptRef?: string;
    readonly nowMs: number;
  }>
  | Readonly<{
    readonly kind: "mark-receiving";
    readonly operationRef: ExactRef<"operation">;
    readonly attemptRef: ExactRef<"attempt">;
    readonly acceptedEventDigest: Sha256Fingerprint;
    readonly nowMs: number;
  }>
  | Readonly<{
    readonly kind: "settle-attempt";
    readonly operationRef: ExactRef<"operation">;
    readonly attemptRef: ExactRef<"attempt">;
    readonly outcome: SettleOutcomeV1;
    readonly usageReceiptRefs: readonly ExactRef<"usage-receipt">[];
    readonly resultResourceRefs: readonly ExactRef<"result-resource">[];
    readonly terminalFingerprint: Sha256Fingerprint;
    readonly usageReceiptDigests: readonly Sha256Fingerprint[];
    readonly nowMs: number;
  }>
  | Readonly<{
    readonly kind: "mark-unknown";
    readonly operationRef: ExactRef<"operation">;
    readonly attemptRef: ExactRef<"attempt">;
    readonly evidenceDigest: Sha256Fingerprint;
    readonly reasonCode: string;
    readonly nowMs: number;
  }>
  | Readonly<{
    readonly kind: "reconcile-attempt";
    readonly operationRef: ExactRef<"operation">;
    readonly attemptRef: ExactRef<"attempt">;
    readonly evidenceDigest: Sha256Fingerprint;
    readonly outcome: ReconcileOutcomeV1;
    readonly terminalFingerprint: Sha256Fingerprint;
    readonly nowMs: number;
  }>
  | Readonly<{
    readonly kind: "cancel-operation";
    readonly operationRef: ExactRef<"operation">;
    readonly attemptRef?: ExactRef<"attempt">;
    readonly terminalFingerprint: Sha256Fingerprint;
    readonly reasonCode?: string;
    readonly nowMs: number;
  }>
  | Readonly<{
    readonly kind: "fail-validation";
    readonly operationRef: ExactRef<"operation">;
    readonly terminalFingerprint: Sha256Fingerprint;
    readonly errorCode: string;
    readonly nowMs: number;
  }>
  | Readonly<{
    readonly kind: "fail-preparation";
    readonly operationRef: ExactRef<"operation">;
    readonly attemptRef: ExactRef<"attempt">;
    readonly terminalFingerprint: Sha256Fingerprint;
    readonly errorCode: string;
    readonly nowMs: number;
  }>;

export interface TransitionOperationInputV1 {
  readonly record: OperationRecordV1;
  readonly command: OperationAttemptCommandV1;
}

export interface OperationMutationProposalV1 {
  readonly beforeRef: ExactRef<"operation">;
  readonly after: OperationRecordV1;
  readonly changedAttemptRef?: ExactRef<"attempt">;
}

export type OperationDomainErrorCode =
  | "OPERATION_INVALID"
  | "OPERATION_NOT_FOUND"
  | "ATTEMPT_NOT_FOUND"
  | "REVISION_CONFLICT"
  | "INVALID_TRANSITION"
  | "IDEMPOTENCY_CONFLICT"
  | "RECONCILIATION_REQUIRED"
  | "RETRY_NOT_SAFE";

export type OperationDomainResult<T> =
  | Readonly<{ readonly status: "ok"; readonly value: Readonly<T> }>
  | Readonly<{ readonly status: "no_change"; readonly value: Readonly<T> }>
  | Readonly<{
    readonly status: "error";
    readonly code: Exclude<OperationDomainErrorCode, "REVISION_CONFLICT">;
  }>
  | Readonly<{
    readonly status: "error";
    readonly code: "REVISION_CONFLICT";
    readonly currentRevision: number;
  }>;

const MAX_REVISION = 2_147_483_647;
const PREPARATION_FAIL_CODES = Object.freeze([
  "FUNCTION_REVISION_UNAVAILABLE",
  "FUNCTION_NOT_EXECUTABLE",
  "MODEL_RESOLUTION_FAILED",
  "FUNCTION_TIMEOUT",
  "FUNCTION_CANCELLED",
  "FUNCTION_PREPARE_UNAVAILABLE",
  "RECONCILIATION_REQUIRED",
] as const);

function isPreparationFailCode(
  value: unknown,
): value is (typeof PREPARATION_FAIL_CODES)[number] {
  return typeof value === "string" && (PREPARATION_FAIL_CODES as readonly string[]).includes(value);
}

function invalidResult<T>(): OperationDomainResult<T> {
  return Object.freeze({ status: "error" as const, code: "OPERATION_INVALID" as const });
}

function errorResult<T>(
  code: Exclude<OperationDomainErrorCode, "OPERATION_INVALID" | "REVISION_CONFLICT">,
): OperationDomainResult<T> {
  return Object.freeze({ status: "error" as const, code });
}

function conflictResult<T>(currentRevision: number): OperationDomainResult<T> {
  return Object.freeze({
    status: "error" as const,
    code: "REVISION_CONFLICT" as const,
    currentRevision,
  });
}

function copyOperationRef(input: unknown): ExactRef<"operation"> | undefined {
  try {
    const verdict = validateOperationRef(input);
    return verdict.status === "valid" ? verdict.ref : undefined;
  } catch {
    return undefined;
  }
}

function copyAttemptRef(input: unknown): ExactRef<"attempt"> | undefined {
  const verdict = validateAttemptRef(input);
  return verdict.status === "valid" ? verdict.ref : undefined;
}

function copySettleOutcome(input: unknown): SettleOutcomeV1 | undefined {
  const snapshot = readClosedDataObject(
    input,
    ["kind"],
    ["terminalResultRef", "errorCode", "causeRef", "retryEligible", "final", "reasonCode"],
  );
  if (!snapshot) {
    return undefined;
  }
  const kind = snapshotValue(snapshot, "kind");
  if (kind === "completed") {
    const hasResult = snapshotHas(snapshot, "terminalResultRef");
    const terminalResultRef = hasResult
      ? copyExactRefForDomain(snapshotValue(snapshot, "terminalResultRef"), "result-resource")
      : undefined;
    if (snapshot.entries.length !== (hasResult ? 2 : 1) || (hasResult && !terminalResultRef)) {
      return undefined;
    }
    return Object.freeze({ kind, ...(terminalResultRef ? { terminalResultRef } : {}) });
  }
  if (kind === "failed") {
    const errorCode = snapshotValue(snapshot, "errorCode");
    const hasCause = snapshotHas(snapshot, "causeRef");
    const causeRef = snapshotValue(snapshot, "causeRef");
    const retryEligible = snapshotValue(snapshot, "retryEligible");
    const final = snapshotValue(snapshot, "final");
    if (
      !isSafeDomainText(errorCode) ||
      (hasCause && !isSafeDomainText(causeRef)) ||
      typeof retryEligible !== "boolean" ||
      typeof final !== "boolean" ||
      (!final && !retryEligible) ||
      snapshotHas(snapshot, "terminalResultRef") ||
      snapshotHas(snapshot, "reasonCode")
    ) {
      return undefined;
    }
    return Object.freeze({
      kind,
      errorCode,
      ...(hasCause ? { causeRef: causeRef as string } : {}),
      retryEligible,
      final,
    });
  }
  if (kind === "cancelled") {
    const hasReason = snapshotHas(snapshot, "reasonCode");
    const reasonCode = snapshotValue(snapshot, "reasonCode");
    if (snapshot.entries.length !== (hasReason ? 2 : 1) || (hasReason && !isSafeDomainText(reasonCode))) {
      return undefined;
    }
    return Object.freeze({ kind, ...(hasReason ? { reasonCode: reasonCode as string } : {}) });
  }
  return undefined;
}

function copyReconcileOutcome(input: unknown): ReconcileOutcomeV1 | undefined {
  const snapshot = readClosedDataObject(
    input,
    ["kind"],
    ["terminalResultRef", "errorCode", "causeRef", "reasonCode"],
  );
  if (!snapshot) {
    return undefined;
  }
  const kind = snapshotValue(snapshot, "kind");
  if (kind === "completed") {
    const hasResult = snapshotHas(snapshot, "terminalResultRef");
    const terminalResultRef = hasResult
      ? copyExactRefForDomain(snapshotValue(snapshot, "terminalResultRef"), "result-resource")
      : undefined;
    if (snapshot.entries.length !== (hasResult ? 2 : 1) || (hasResult && !terminalResultRef)) {
      return undefined;
    }
    return Object.freeze({ kind, ...(terminalResultRef ? { terminalResultRef } : {}) });
  }
  if (kind === "failed") {
    const errorCode = snapshotValue(snapshot, "errorCode");
    const hasCause = snapshotHas(snapshot, "causeRef");
    const causeRef = snapshotValue(snapshot, "causeRef");
    if (
      !isSafeDomainText(errorCode) ||
      (hasCause && !isSafeDomainText(causeRef)) ||
      snapshotHas(snapshot, "terminalResultRef") ||
      snapshotHas(snapshot, "reasonCode")
    ) {
      return undefined;
    }
    return Object.freeze({ kind, errorCode, ...(hasCause ? { causeRef: causeRef as string } : {}) });
  }
  if (kind === "cancelled") {
    const hasReason = snapshotHas(snapshot, "reasonCode");
    const reasonCode = snapshotValue(snapshot, "reasonCode");
    if (snapshot.entries.length !== (hasReason ? 2 : 1) || (hasReason && !isSafeDomainText(reasonCode))) {
      return undefined;
    }
    return Object.freeze({ kind, ...(hasReason ? { reasonCode: reasonCode as string } : {}) });
  }
  return undefined;
}

function copyFingerprintArrayForDomain(input: unknown): readonly Sha256Fingerprint[] | undefined {
  if (!Array.isArray(input) || Object.getPrototypeOf(input) !== Array.prototype) {
    return undefined;
  }
  try {
    const ownKeys = Reflect.ownKeys(input);
    const expectedKeys = Array.from({ length: input.length }, (_, index) => String(index));
    expectedKeys.push("length");
    if (ownKeys.length !== expectedKeys.length || ownKeys.some((key) => !expectedKeys.includes(String(key)))) {
      return undefined;
    }
    const digests: Sha256Fingerprint[] = [];
    for (let index = 0; index < input.length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(input, String(index));
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
        return undefined;
      }
      if (!isDomainFingerprint(descriptor.value)) {
        return undefined;
      }
      digests.push(descriptor.value);
    }
    return Object.freeze(digests);
  } catch {
    return undefined;
  }
}

function copyCommand(input: unknown): OperationAttemptCommandV1 | undefined {
  const header = readClosedDataObject(
    input,
    ["kind", "operationRef", "nowMs"],
    [
      "attemptId", "safeRetryFingerprint", "attemptRef", "dispatchFingerprint",
      "resolutionReceiptRef", "acceptedEventDigest", "outcome", "usageReceiptRefs",
      "usageReceiptDigests", "resultResourceRefs", "terminalFingerprint", "evidenceDigest", "reasonCode", "errorCode",
    ],
  );
  if (!header) {
    return undefined;
  }
  const kind = snapshotValue(header, "kind");
  const operationRef = copyOperationRef(snapshotValue(header, "operationRef"));
  const nowMs = snapshotValue(header, "nowMs");
  if (!operationRef || !isDomainTime(nowMs)) {
    return undefined;
  }

  if (kind === "prepare-attempt") {
    const allowed = ["kind", "operationRef", "attemptId", "nowMs", "safeRetryFingerprint"];
    const attemptId = snapshotValue(header, "attemptId");
    const hasSafe = snapshotHas(header, "safeRetryFingerprint");
    const safeRetryFingerprint = snapshotValue(header, "safeRetryFingerprint");
    if (
      header.entries.some((entry) => !allowed.includes(entry.key)) ||
      !snapshotHas(header, "attemptId") ||
      !isDomainId(attemptId) ||
      (hasSafe && !isDomainFingerprint(safeRetryFingerprint))
    ) {
      return undefined;
    }
    return Object.freeze({
      kind,
      operationRef,
      attemptId,
      nowMs,
      ...(hasSafe ? { safeRetryFingerprint: safeRetryFingerprint as Sha256Fingerprint } : {}),
    });
  }

  const attemptRef = snapshotHas(header, "attemptRef")
    ? copyAttemptRef(snapshotValue(header, "attemptRef"))
    : undefined;
  if (snapshotHas(header, "attemptRef") && !attemptRef) {
    return undefined;
  }
  if (kind === "mark-dispatched") {
    const allowed = ["kind", "operationRef", "attemptRef", "dispatchFingerprint", "resolutionReceiptRef", "nowMs"];
    const dispatchFingerprint = snapshotValue(header, "dispatchFingerprint");
    const hasResolution = snapshotHas(header, "resolutionReceiptRef");
    const resolutionReceiptRef = snapshotValue(header, "resolutionReceiptRef");
    if (
      header.entries.some((entry) => !allowed.includes(entry.key)) ||
      !attemptRef ||
      !isDomainFingerprint(dispatchFingerprint) ||
      (hasResolution && !isSafeDomainText(resolutionReceiptRef))
    ) {
      return undefined;
    }
    return Object.freeze({
      kind,
      operationRef,
      attemptRef,
      dispatchFingerprint,
      ...(hasResolution ? { resolutionReceiptRef: resolutionReceiptRef as string } : {}),
      nowMs,
    });
  }
  if (kind === "mark-receiving") {
    const allowed = ["kind", "operationRef", "attemptRef", "acceptedEventDigest", "nowMs"];
    const acceptedEventDigest = snapshotValue(header, "acceptedEventDigest");
    if (
      header.entries.some((entry) => !allowed.includes(entry.key)) ||
      !attemptRef ||
      !isDomainFingerprint(acceptedEventDigest)
    ) {
      return undefined;
    }
    return Object.freeze({ kind, operationRef, attemptRef, acceptedEventDigest, nowMs });
  }
  if (kind === "settle-attempt") {
    const allowed = [
      "kind", "operationRef", "attemptRef", "outcome", "usageReceiptRefs",
      "usageReceiptDigests", "resultResourceRefs", "terminalFingerprint", "nowMs",
    ];
    const outcome = copySettleOutcome(snapshotValue(header, "outcome"));
    const usageReceiptRefs = copyExactRefArrayForDomain(snapshotValue(header, "usageReceiptRefs"), "usage-receipt");
    const usageReceiptDigests = snapshotHas(header, "usageReceiptDigests")
      ? copyFingerprintArrayForDomain(snapshotValue(header, "usageReceiptDigests"))
      : Object.freeze([]);
    const resultResourceRefs = copyExactRefArrayForDomain(snapshotValue(header, "resultResourceRefs"), "result-resource");
    const terminalFingerprint = snapshotValue(header, "terminalFingerprint");
    if (
      header.entries.some((entry) => !allowed.includes(entry.key)) ||
      !attemptRef ||
      !outcome ||
      !usageReceiptRefs ||
      !usageReceiptDigests ||
      !resultResourceRefs ||
      !isDomainFingerprint(terminalFingerprint)
    ) {
      return undefined;
    }
    if (outcome.kind === "completed" && outcome.terminalResultRef && !resultResourceRefs.some((ref) =>
      ref.id === outcome.terminalResultRef?.id && ref.revision === outcome.terminalResultRef.revision
    )) {
      return undefined;
    }
    return Object.freeze({
      kind,
      operationRef,
      attemptRef,
      outcome,
      usageReceiptRefs,
      resultResourceRefs,
      terminalFingerprint,
      usageReceiptDigests,
      nowMs,
    });
  }
  if (kind === "mark-unknown") {
    const allowed = ["kind", "operationRef", "attemptRef", "evidenceDigest", "reasonCode", "nowMs"];
    const evidenceDigest = snapshotValue(header, "evidenceDigest");
    const reasonCode = snapshotValue(header, "reasonCode");
    if (
      header.entries.some((entry) => !allowed.includes(entry.key)) ||
      !attemptRef ||
      !isDomainFingerprint(evidenceDigest) ||
      !isSafeDomainText(reasonCode)
    ) {
      return undefined;
    }
    return Object.freeze({ kind, operationRef, attemptRef, evidenceDigest, reasonCode, nowMs });
  }
  if (kind === "reconcile-attempt") {
    const allowed = [
      "kind", "operationRef", "attemptRef", "evidenceDigest", "outcome", "terminalFingerprint", "nowMs",
    ];
    const evidenceDigest = snapshotValue(header, "evidenceDigest");
    const outcome = copyReconcileOutcome(snapshotValue(header, "outcome"));
    const terminalFingerprint = snapshotValue(header, "terminalFingerprint");
    if (
      header.entries.some((entry) => !allowed.includes(entry.key)) ||
      !attemptRef ||
      !isDomainFingerprint(evidenceDigest) ||
      !outcome ||
      !isDomainFingerprint(terminalFingerprint)
    ) {
      return undefined;
    }
    return Object.freeze({
      kind,
      operationRef,
      attemptRef,
      evidenceDigest,
      outcome,
      terminalFingerprint,
      nowMs,
    });
  }
  if (kind === "cancel-operation") {
    const allowed = ["kind", "operationRef", "attemptRef", "terminalFingerprint", "reasonCode", "nowMs"];
    const terminalFingerprint = snapshotValue(header, "terminalFingerprint");
    const hasReason = snapshotHas(header, "reasonCode");
    const reasonCode = snapshotValue(header, "reasonCode");
    if (
      header.entries.some((entry) => !allowed.includes(entry.key)) ||
      !isDomainFingerprint(terminalFingerprint) ||
      (hasReason && !isSafeDomainText(reasonCode))
    ) {
      return undefined;
    }
    return Object.freeze({
      kind,
      operationRef,
      ...(attemptRef ? { attemptRef } : {}),
      terminalFingerprint,
      ...(hasReason ? { reasonCode: reasonCode as string } : {}),
      nowMs,
    });
  }
  if (kind === "fail-validation") {
    const allowed = ["kind", "operationRef", "terminalFingerprint", "errorCode", "nowMs"];
    const terminalFingerprint = snapshotValue(header, "terminalFingerprint");
    const errorCode = snapshotValue(header, "errorCode");
    if (
      header.entries.some((entry) => !allowed.includes(entry.key)) ||
      !isDomainFingerprint(terminalFingerprint) ||
      !isSafeDomainText(errorCode)
    ) {
      return undefined;
    }
    return Object.freeze({ kind, operationRef, terminalFingerprint, errorCode, nowMs });
  }
  if (kind === "fail-preparation") {
    const allowed = [
      "kind",
      "operationRef",
      "attemptRef",
      "terminalFingerprint",
      "errorCode",
      "nowMs",
    ];
    const terminalFingerprint = snapshotValue(header, "terminalFingerprint");
    const errorCode = snapshotValue(header, "errorCode");
    if (
      header.entries.some((entry) => !allowed.includes(entry.key)) ||
      !attemptRef ||
      !isDomainFingerprint(terminalFingerprint) ||
      !isPreparationFailCode(errorCode)
    ) {
      return undefined;
    }
    return Object.freeze({
      kind,
      operationRef,
      attemptRef,
      terminalFingerprint,
      errorCode,
      nowMs,
    });
  }
  return undefined;
}

function sameRef<K extends string>(left: ExactRef<K>, right: ExactRef<K>): boolean {
  return left.kind === right.kind && left.id === right.id && left.revision === right.revision;
}

function sameRefArrays<K extends string>(left: readonly ExactRef<K>[], right: readonly ExactRef<K>[]): boolean {
  return left.length === right.length && left.every((ref, index) => {
    const other = right[index];
    return other !== undefined && sameRef(ref, other);
  });
}

function sameOperationTerminal(left: OperationTerminalV1, right: OperationTerminalV1): boolean {
  if (left.kind !== right.kind || left.terminalFingerprint !== right.terminalFingerprint) {
    return false;
  }
  if (left.kind === "completed" && right.kind === "completed") {
    return left.terminalResultRef === undefined
      ? right.terminalResultRef === undefined
      : right.terminalResultRef !== undefined && sameRef(left.terminalResultRef, right.terminalResultRef);
  }
  if (left.kind === "failed" && right.kind === "failed") {
    return left.errorCode === right.errorCode &&
      left.causeRef === right.causeRef &&
      left.retryEligible === right.retryEligible;
  }
  return left.kind === "cancelled" && right.kind === "cancelled" && left.reasonCode === right.reasonCode;
}

function sameAttemptTerminal(left: AttemptTerminalV1, right: AttemptTerminalV1): boolean {
  if (left.kind !== right.kind || left.terminalFingerprint !== right.terminalFingerprint) {
    return false;
  }
  if (left.kind === "failed" && right.kind === "failed") {
    return left.errorCode === right.errorCode &&
      left.causeRef === right.causeRef &&
      left.retryEligible === right.retryEligible;
  }
  if (left.kind === "cancelled" && right.kind === "cancelled") {
    return left.reasonCode === right.reasonCode;
  }
  return left.kind === "committed" && right.kind === "committed";
}

function operationTerminalForCommand(command: OperationAttemptCommandV1): OperationTerminalV1 | undefined {
  if (command.kind === "settle-attempt") {
    if (command.outcome.kind === "completed") {
      return Object.freeze({
        kind: "completed" as const,
        terminalFingerprint: command.terminalFingerprint,
        ...(command.outcome.terminalResultRef ? { terminalResultRef: command.outcome.terminalResultRef } : {}),
      });
    }
    if (command.outcome.kind === "failed" && command.outcome.final) {
      return Object.freeze({
        kind: "failed" as const,
        terminalFingerprint: command.terminalFingerprint,
        errorCode: command.outcome.errorCode,
        ...(command.outcome.causeRef ? { causeRef: command.outcome.causeRef } : {}),
        retryEligible: command.outcome.retryEligible,
      });
    }
    if (command.outcome.kind === "cancelled") {
      return Object.freeze({
        kind: "cancelled" as const,
        terminalFingerprint: command.terminalFingerprint,
        ...(command.outcome.reasonCode ? { reasonCode: command.outcome.reasonCode } : {}),
      });
    }
  }
  if (command.kind === "reconcile-attempt") {
    if (command.outcome.kind === "completed") {
      return Object.freeze({
        kind: "completed" as const,
        terminalFingerprint: command.terminalFingerprint,
        ...(command.outcome.terminalResultRef ? { terminalResultRef: command.outcome.terminalResultRef } : {}),
      });
    }
    if (command.outcome.kind === "failed") {
      return Object.freeze({
        kind: "failed" as const,
        terminalFingerprint: command.terminalFingerprint,
        errorCode: command.outcome.errorCode,
        ...(command.outcome.causeRef ? { causeRef: command.outcome.causeRef } : {}),
        retryEligible: false,
      });
    }
    return Object.freeze({
      kind: "cancelled" as const,
      terminalFingerprint: command.terminalFingerprint,
      ...(command.outcome.reasonCode ? { reasonCode: command.outcome.reasonCode } : {}),
    });
  }
  if (command.kind === "cancel-operation") {
    return Object.freeze({
      kind: "cancelled" as const,
      terminalFingerprint: command.terminalFingerprint,
      ...(command.reasonCode ? { reasonCode: command.reasonCode } : {}),
    });
  }
  if (command.kind === "fail-validation" || command.kind === "fail-preparation") {
    return Object.freeze({
      kind: "failed" as const,
      terminalFingerprint: command.terminalFingerprint,
      errorCode: command.errorCode,
      retryEligible: false,
    });
  }
  return undefined;
}

function attemptTerminalForCommand(command: OperationAttemptCommandV1): AttemptTerminalV1 | undefined {
  if (command.kind === "settle-attempt") {
    if (command.outcome.kind === "completed") {
      return Object.freeze({ kind: "committed" as const, terminalFingerprint: command.terminalFingerprint });
    }
    if (command.outcome.kind === "failed") {
      return Object.freeze({
        kind: "failed" as const,
        terminalFingerprint: command.terminalFingerprint,
        errorCode: command.outcome.errorCode,
        ...(command.outcome.causeRef ? { causeRef: command.outcome.causeRef } : {}),
        retryEligible: command.outcome.retryEligible,
      });
    }
    return Object.freeze({
      kind: "cancelled" as const,
      terminalFingerprint: command.terminalFingerprint,
      ...(command.outcome.reasonCode ? { reasonCode: command.outcome.reasonCode } : {}),
    });
  }
  if (command.kind === "reconcile-attempt") {
    if (command.outcome.kind === "completed") {
      return Object.freeze({ kind: "committed" as const, terminalFingerprint: command.terminalFingerprint });
    }
    if (command.outcome.kind === "failed") {
      return Object.freeze({
        kind: "failed" as const,
        terminalFingerprint: command.terminalFingerprint,
        errorCode: command.outcome.errorCode,
        ...(command.outcome.causeRef ? { causeRef: command.outcome.causeRef } : {}),
        retryEligible: false,
      });
    }
    return Object.freeze({
      kind: "cancelled" as const,
      terminalFingerprint: command.terminalFingerprint,
      ...(command.outcome.reasonCode ? { reasonCode: command.outcome.reasonCode } : {}),
    });
  }
  if (command.kind === "cancel-operation") {
    return Object.freeze({
      kind: "cancelled" as const,
      terminalFingerprint: command.terminalFingerprint,
      ...(command.reasonCode ? { reasonCode: command.reasonCode } : {}),
    });
  }
  if (command.kind === "fail-preparation") {
    return Object.freeze({
      kind: "failed" as const,
      terminalFingerprint: command.terminalFingerprint,
      errorCode: command.errorCode,
      retryEligible: false,
    });
  }
  return undefined;
}

function nextAttempt(
  attempt: AttemptRecordV1,
  patch: Readonly<{
    state: AttemptRecordV1["state"];
    dispatchFingerprint?: Sha256Fingerprint;
    resolutionReceiptRef?: string;
    usageReceiptRefs?: readonly ExactRef<"usage-receipt">[];
    resultResourceRefs?: readonly ExactRef<"result-resource">[];
    terminal?: AttemptTerminalV1;
    evidenceDigest?: Sha256Fingerprint;
    reasonCode?: string;
  }>,
): AttemptRecordV1 | undefined {
  if (attempt.revision >= MAX_REVISION) {
    return undefined;
  }
  return Object.freeze({
    schemaVersion: 1 as const,
    id: attempt.id,
    revision: attempt.revision + 1,
    ordinal: attempt.ordinal,
    state: patch.state,
    ...(patch.dispatchFingerprint ?? attempt.dispatchFingerprint
      ? { dispatchFingerprint: (patch.dispatchFingerprint ?? attempt.dispatchFingerprint) as Sha256Fingerprint }
      : {}),
    ...(patch.resolutionReceiptRef ?? attempt.resolutionReceiptRef
      ? { resolutionReceiptRef: (patch.resolutionReceiptRef ?? attempt.resolutionReceiptRef) as string }
      : {}),
    usageReceiptRefs: patch.usageReceiptRefs ?? attempt.usageReceiptRefs,
    resultResourceRefs: patch.resultResourceRefs ?? attempt.resultResourceRefs,
    ...(patch.terminal ? { terminal: patch.terminal } : {}),
    ...(patch.evidenceDigest ? { evidenceDigest: patch.evidenceDigest } : {}),
    ...(patch.reasonCode ? { reasonCode: patch.reasonCode } : {}),
  });
}

function makeProposal(
  record: OperationRecordV1,
  state: OperationState,
  attempts: readonly AttemptRecordV1[],
  nowMs: number,
  terminal: OperationTerminalV1 | undefined,
  evidenceDigest: Sha256Fingerprint | undefined,
  changedAttempt: AttemptRecordV1 | undefined,
): OperationMutationProposalV1 | undefined {
  if (record.ref.revision >= MAX_REVISION) {
    return undefined;
  }
  const beforeRef: ExactRef<"operation"> = Object.freeze({ ...record.ref });
  const afterRef: ExactRef<"operation"> = Object.freeze({
    kind: "operation" as const,
    id: record.ref.id,
    revision: record.ref.revision + 1,
  });
  const after: OperationRecordV1 = Object.freeze({
    schemaVersion: 1 as const,
    ref: afterRef,
    kind: record.kind,
    sessionRef: Object.freeze({ ...record.sessionRef }),
    state,
    inputFingerprint: record.inputFingerprint,
    ...(record.retryOf ? { retryOf: Object.freeze({ ...record.retryOf }) } : {}),
    attempts: Object.freeze([...attempts]),
    ...(terminal ? { terminal } : {}),
    ...(evidenceDigest ? { reconciliationEvidenceDigest: evidenceDigest } : {}),
    createdAtMs: record.createdAtMs,
    updatedAtMs: nowMs,
  });
  return Object.freeze({
    beforeRef,
    after,
    ...(changedAttempt
      ? {
        changedAttemptRef: Object.freeze({
          kind: "attempt" as const,
          id: changedAttempt.id,
          revision: changedAttempt.revision,
        }),
      }
      : {}),
  });
}

function noChangeProposal(record: OperationRecordV1): OperationDomainResult<OperationMutationProposalV1> {
  const value: OperationMutationProposalV1 = Object.freeze({
    beforeRef: Object.freeze({ ...record.ref }),
    after: record,
  });
  return Object.freeze({ status: "no_change" as const, value });
}

function okProposal(
  proposal: OperationMutationProposalV1 | undefined,
): OperationDomainResult<OperationMutationProposalV1> {
  return proposal
    ? Object.freeze({ status: "ok" as const, value: proposal })
    : invalidResult();
}

function replaceLast(
  attempts: readonly AttemptRecordV1[],
  changed: AttemptRecordV1,
): readonly AttemptRecordV1[] {
  return Object.freeze([...attempts.slice(0, -1), changed]);
}

function matchesTerminalReplay(
  record: OperationRecordV1,
  attempt: AttemptRecordV1 | undefined,
  command: OperationAttemptCommandV1,
): boolean | undefined {
  const expectedOperationTerminal = operationTerminalForCommand(command);
  const expectedAttemptTerminal = attemptTerminalForCommand(command);
  if (record.terminal) {
    if (!expectedOperationTerminal) {
      return undefined;
    }
    if (!sameOperationTerminal(record.terminal, expectedOperationTerminal)) {
      return false;
    }
    if (command.kind === "reconcile-attempt" && record.reconciliationEvidenceDigest !== command.evidenceDigest) {
      return false;
    }
    if (attempt?.terminal && expectedAttemptTerminal && !sameAttemptTerminal(attempt.terminal, expectedAttemptTerminal)) {
      return false;
    }
    if (command.kind === "settle-attempt" && attempt) {
      return sameRefArrays(attempt.usageReceiptRefs, command.usageReceiptRefs) &&
        sameRefArrays(attempt.resultResourceRefs, command.resultResourceRefs);
    }
    return true;
  }
  if (attempt?.terminal && command.kind === "settle-attempt") {
    return expectedAttemptTerminal !== undefined &&
      sameAttemptTerminal(attempt.terminal, expectedAttemptTerminal) &&
      sameRefArrays(attempt.usageReceiptRefs, command.usageReceiptRefs) &&
      sameRefArrays(attempt.resultResourceRefs, command.resultResourceRefs);
  }
  return undefined;
}

export function transitionOperation(input: unknown): OperationDomainResult<OperationMutationProposalV1> {
  try {
    const outer = readClosedDataObject(input, ["record", "command"]);
    if (!outer) {
      return invalidResult();
    }
    const record = copyOperationRecordForDomain(snapshotValue(outer, "record"));
    const command = copyCommand(snapshotValue(outer, "command"));
    if (!record || !command || command.nowMs < record.updatedAtMs) {
      return invalidResult();
    }
    if (command.operationRef.id !== record.ref.id) {
      return errorResult("OPERATION_NOT_FOUND");
    }
    if (command.operationRef.revision !== record.ref.revision) {
      return conflictResult(record.ref.revision);
    }

    if (command.kind === "fail-preparation") {
      const lastPrepared = record.attempts[record.attempts.length - 1];
      const matched = record.attempts.find((candidate) => candidate.id === command.attemptRef.id);
      if (
        record.state !== "running" ||
        !matched ||
        matched !== lastPrepared ||
        matched.state !== "prepared"
      ) {
        return errorResult("INVALID_TRANSITION");
      }
      if (command.attemptRef.revision !== matched.revision) {
        return conflictResult(matched.revision);
      }
      const terminal = operationTerminalForCommand(command);
      const attemptTerminal = attemptTerminalForCommand(command);
      if (!terminal || !attemptTerminal) {
        return invalidResult();
      }
      const changed = nextAttempt(matched, { state: "failed", terminal: attemptTerminal });
      return changed
        ? okProposal(makeProposal(
          record,
          "failed",
          replaceLast(record.attempts, changed),
          command.nowMs,
          terminal,
          undefined,
          changed,
        ))
        : invalidResult();
    }

    const attemptRef = "attemptRef" in command ? command.attemptRef : undefined;
    const attempt = attemptRef
      ? record.attempts.find((candidate) => candidate.id === attemptRef.id)
      : undefined;
    if (attemptRef && !attempt) {
      return errorResult("ATTEMPT_NOT_FOUND");
    }
    if (attemptRef && attempt && attemptRef.revision !== attempt.revision) {
      return conflictResult(attempt.revision);
    }

    const replay = matchesTerminalReplay(record, attempt, command);
    if (replay === true) {
      return noChangeProposal(record);
    }
    if (replay === false && (record.terminal || attempt?.terminal)) {
      return errorResult("IDEMPOTENCY_CONFLICT");
    }
    if (record.terminal) {
      return errorResult("INVALID_TRANSITION");
    }
    if (record.state === "reconciliation_required" && command.kind !== "reconcile-attempt") {
      return errorResult("RECONCILIATION_REQUIRED");
    }

    const last = record.attempts[record.attempts.length - 1];
    if (command.kind === "prepare-attempt") {
      if (record.attempts.some((candidate) => candidate.id === command.attemptId) || record.attempts.length >= 64) {
        return invalidResult();
      }
      if (record.state === "prepared") {
        if (last || command.safeRetryFingerprint) {
          return errorResult("INVALID_TRANSITION");
        }
      } else if (record.state === "running") {
        if (!last || last.state !== "failed" || last.terminal?.kind !== "failed") {
          return errorResult("INVALID_TRANSITION");
        }
        if (!last.terminal.retryEligible || !command.safeRetryFingerprint) {
          return errorResult("RETRY_NOT_SAFE");
        }
      } else {
        return errorResult("INVALID_TRANSITION");
      }
      const created: AttemptRecordV1 = Object.freeze({
        schemaVersion: 1 as const,
        id: command.attemptId,
        revision: 1,
        ordinal: record.attempts.length + 1,
        state: "prepared" as const,
        usageReceiptRefs: Object.freeze([]),
        resultResourceRefs: Object.freeze([]),
      });
      return okProposal(makeProposal(
        record,
        "running",
        Object.freeze([...record.attempts, created]),
        command.nowMs,
        undefined,
        undefined,
        created,
      ));
    }

    if (command.kind === "mark-dispatched") {
      if (record.state !== "running" || attempt !== last || attempt?.state !== "prepared") {
        return errorResult("INVALID_TRANSITION");
      }
      const changed = nextAttempt(attempt, {
        state: "dispatched",
        dispatchFingerprint: command.dispatchFingerprint,
        ...(command.resolutionReceiptRef ? { resolutionReceiptRef: command.resolutionReceiptRef } : {}),
      });
      return changed
        ? okProposal(makeProposal(record, "running", replaceLast(record.attempts, changed), command.nowMs, undefined, undefined, changed))
        : invalidResult();
    }

    if (command.kind === "mark-receiving") {
      if (record.state !== "running" || attempt !== last || attempt?.state !== "dispatched") {
        return errorResult("INVALID_TRANSITION");
      }
      const changed = nextAttempt(attempt, { state: "receiving" });
      return changed
        ? okProposal(makeProposal(record, "running", replaceLast(record.attempts, changed), command.nowMs, undefined, undefined, changed))
        : invalidResult();
    }

    if (command.kind === "settle-attempt") {
      if (
        record.state !== "running" ||
        attempt !== last ||
        (attempt?.state !== "dispatched" && attempt?.state !== "receiving")
      ) {
        return errorResult("INVALID_TRANSITION");
      }
      const attemptTerminal = attemptTerminalForCommand(command);
      if (!attemptTerminal) {
        return invalidResult();
      }
      const nextState = command.outcome.kind === "completed"
        ? "committed"
        : command.outcome.kind === "failed"
          ? "failed"
          : "cancelled";
      const changed = nextAttempt(attempt, {
        state: nextState,
        usageReceiptRefs: command.usageReceiptRefs,
        resultResourceRefs: command.resultResourceRefs,
        terminal: attemptTerminal,
      });
      if (!changed) {
        return invalidResult();
      }
      const terminal = operationTerminalForCommand(command);
      const operationState: OperationState = command.outcome.kind === "failed" && !command.outcome.final
        ? "running"
        : command.outcome.kind === "completed"
          ? "completed"
          : command.outcome.kind === "failed"
            ? "failed"
            : "cancelled";
      return okProposal(makeProposal(
        record,
        operationState,
        replaceLast(record.attempts, changed),
        command.nowMs,
        terminal,
        undefined,
        changed,
      ));
    }

    if (command.kind === "mark-unknown") {
      if (
        record.state !== "running" ||
        attempt !== last ||
        (attempt?.state !== "dispatched" && attempt?.state !== "receiving")
      ) {
        return errorResult("INVALID_TRANSITION");
      }
      const changed = nextAttempt(attempt, {
        state: "unknown",
        evidenceDigest: command.evidenceDigest,
        reasonCode: command.reasonCode,
      });
      return changed
        ? okProposal(makeProposal(
          record,
          "reconciliation_required",
          replaceLast(record.attempts, changed),
          command.nowMs,
          undefined,
          command.evidenceDigest,
          changed,
        ))
        : invalidResult();
    }

    if (command.kind === "reconcile-attempt") {
      if (record.state !== "reconciliation_required" || attempt !== last || attempt?.state !== "unknown") {
        return errorResult("INVALID_TRANSITION");
      }
      if (attempt.evidenceDigest !== command.evidenceDigest || record.reconciliationEvidenceDigest !== command.evidenceDigest) {
        return errorResult("IDEMPOTENCY_CONFLICT");
      }
      const attemptTerminal = attemptTerminalForCommand(command);
      const operationTerminal = operationTerminalForCommand(command);
      if (!attemptTerminal || !operationTerminal) {
        return invalidResult();
      }
      const resultResourceRefs = command.outcome.kind === "completed" && command.outcome.terminalResultRef
        ? Object.freeze([command.outcome.terminalResultRef])
        : Object.freeze([]);
      const nextState = command.outcome.kind === "completed"
        ? "committed"
        : command.outcome.kind === "failed"
          ? "failed"
          : "cancelled";
      const changed = nextAttempt(attempt, {
        state: nextState,
        resultResourceRefs,
        terminal: attemptTerminal,
        evidenceDigest: command.evidenceDigest,
        ...(attempt.reasonCode ? { reasonCode: attempt.reasonCode } : {}),
      });
      if (!changed) {
        return invalidResult();
      }
      const operationState: OperationState = command.outcome.kind === "completed"
        ? "completed"
        : command.outcome.kind === "failed"
          ? "failed"
          : "cancelled";
      return okProposal(makeProposal(
        record,
        operationState,
        replaceLast(record.attempts, changed),
        command.nowMs,
        operationTerminal,
        command.evidenceDigest,
        changed,
      ));
    }

    if (command.kind === "cancel-operation") {
      const terminal = operationTerminalForCommand(command);
      if (!terminal) {
        return invalidResult();
      }
      if (record.state === "prepared" && record.attempts.length === 0 && !command.attemptRef) {
        return okProposal(makeProposal(record, "cancelled", record.attempts, command.nowMs, terminal, undefined, undefined));
      }
      if (record.state === "running" && attempt === last && attempt?.state === "prepared") {
        const attemptTerminal = attemptTerminalForCommand(command);
        if (!attemptTerminal) {
          return invalidResult();
        }
        const changed = nextAttempt(attempt, { state: "cancelled", terminal: attemptTerminal });
        return changed
          ? okProposal(makeProposal(
            record,
            "cancelled",
            replaceLast(record.attempts, changed),
            command.nowMs,
            terminal,
            undefined,
            changed,
          ))
          : invalidResult();
      }
      return errorResult("INVALID_TRANSITION");
    }

    if (command.kind === "fail-validation") {
      if (record.state !== "prepared" || record.attempts.length !== 0) {
        return errorResult("INVALID_TRANSITION");
      }
      const terminal = operationTerminalForCommand(command);
      return terminal
        ? okProposal(makeProposal(record, "failed", record.attempts, command.nowMs, terminal, undefined, undefined))
        : invalidResult();
    }

    return errorResult("INVALID_TRANSITION");
  } catch {
    return invalidResult();
  }
}
