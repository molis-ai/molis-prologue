import type { ExactRef } from "../../kernel/identity.js";
import {
  type AttemptRecordV1,
  copyAttemptRecordForDomain,
  copyExactRefForDomain,
  isDomainFingerprint,
  isDomainId,
  isDomainRevision,
  isDomainTime,
  isSafeDomainText,
  readClosedDataObject,
  snapshotHas,
  snapshotValue,
  type Sha256Fingerprint,
} from "./attempt.js";
import { validateOperationRef } from "./operation-ref.js";
import type { OperationDomainResult } from "./transitions.js";

export type OperationKind =
  | "model_call"
  | "product_function"
  | "agent_run"
  | "tool_execution"
  | "effect"
  | "app_data"
  | "background";

export type OperationState =
  | "prepared"
  | "running"
  | "completed"
  | "failed"
  | "cancelled"
  | "reconciliation_required";

export type OperationTerminalV1 =
  | Readonly<{
    readonly kind: "completed";
    readonly terminalFingerprint: Sha256Fingerprint;
    readonly terminalResultRef?: ExactRef<"result-resource">;
  }>
  | Readonly<{
    readonly kind: "failed";
    readonly terminalFingerprint: Sha256Fingerprint;
    readonly errorCode: string;
    readonly causeRef?: string;
    readonly retryEligible: boolean;
  }>
  | Readonly<{
    readonly kind: "cancelled";
    readonly terminalFingerprint: Sha256Fingerprint;
    readonly reasonCode?: string;
  }>;

export interface OperationRecordV1 {
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"operation">;
  readonly kind: OperationKind;
  readonly sessionRef: ExactRef<"session">;
  readonly state: OperationState;
  readonly inputFingerprint: Sha256Fingerprint;
  readonly retryOf?: ExactRef<"operation">;
  readonly attempts: readonly AttemptRecordV1[];
  readonly terminal?: OperationTerminalV1;
  readonly reconciliationEvidenceDigest?: Sha256Fingerprint;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
}

export interface CreateOperationInputV1 {
  readonly operationId: string;
  readonly kind: OperationKind;
  readonly sessionRef: ExactRef<"session">;
  readonly inputFingerprint: Sha256Fingerprint;
  readonly createdAtMs: number;
}

export interface RetryOperationAsNewInputV1 {
  readonly source: OperationRecordV1;
  readonly newOperationId: string;
  readonly inputFingerprint: Sha256Fingerprint;
  readonly allowedOverrideFingerprint?: Sha256Fingerprint;
  readonly createdAtMs: number;
}

export interface OperationSnapshot {
  readonly ref: ExactRef<"operation">;
  readonly kind: OperationKind;
  readonly sessionRef: ExactRef<"session">;
  readonly state: OperationState;
  readonly inputFingerprint: string;
  readonly retryOf?: ExactRef<"operation">;
  readonly attemptRefs: readonly ExactRef<"attempt">[];
  readonly terminalResultRef?: ExactRef<"result-resource">;
  readonly errorCode?: string;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
}

const MAX_REVISION = 2_147_483_647;

function invalidResult<T>(): OperationDomainResult<T> {
  return Object.freeze({ status: "error" as const, code: "OPERATION_INVALID" as const });
}

function errorResult<T>(code: "RETRY_NOT_SAFE"): OperationDomainResult<T> {
  return Object.freeze({ status: "error" as const, code });
}

function okResult<T>(value: Readonly<T>): OperationDomainResult<T> {
  return Object.freeze({ status: "ok" as const, value });
}

function isOperationKind(value: unknown): value is OperationKind {
  return value === "model_call" ||
    value === "product_function" ||
    value === "agent_run" ||
    value === "tool_execution" ||
    value === "effect" ||
    value === "app_data" ||
    value === "background";
}

function isOperationState(value: unknown): value is OperationState {
  return value === "prepared" ||
    value === "running" ||
    value === "completed" ||
    value === "failed" ||
    value === "cancelled" ||
    value === "reconciliation_required";
}

function copyOperationRef(input: unknown): ExactRef<"operation"> | undefined {
  try {
    const verdict = validateOperationRef(input);
    return verdict.status === "valid" ? verdict.ref : undefined;
  } catch {
    return undefined;
  }
}

function copyOperationTerminal(input: unknown): OperationTerminalV1 | undefined {
  const snapshot = readClosedDataObject(
    input,
    ["kind", "terminalFingerprint"],
    ["terminalResultRef", "errorCode", "causeRef", "retryEligible", "reasonCode"],
  );
  if (!snapshot) {
    return undefined;
  }
  const kind = snapshotValue(snapshot, "kind");
  const terminalFingerprint = snapshotValue(snapshot, "terminalFingerprint");
  if (!isDomainFingerprint(terminalFingerprint)) {
    return undefined;
  }
  if (kind === "completed") {
    const hasResult = snapshotHas(snapshot, "terminalResultRef");
    const terminalResultRef = hasResult
      ? copyExactRefForDomain(snapshotValue(snapshot, "terminalResultRef"), "result-resource")
      : undefined;
    if (
      (hasResult && !terminalResultRef) ||
      snapshotHas(snapshot, "errorCode") ||
      snapshotHas(snapshot, "causeRef") ||
      snapshotHas(snapshot, "retryEligible") ||
      snapshotHas(snapshot, "reasonCode")
    ) {
      return undefined;
    }
    return Object.freeze({
      kind,
      terminalFingerprint,
      ...(terminalResultRef ? { terminalResultRef } : {}),
    });
  }
  if (kind === "failed") {
    const errorCode = snapshotValue(snapshot, "errorCode");
    const retryEligible = snapshotValue(snapshot, "retryEligible");
    const hasCause = snapshotHas(snapshot, "causeRef");
    const causeRef = snapshotValue(snapshot, "causeRef");
    if (
      !isSafeDomainText(errorCode) ||
      typeof retryEligible !== "boolean" ||
      (hasCause && !isSafeDomainText(causeRef)) ||
      snapshotHas(snapshot, "terminalResultRef") ||
      snapshotHas(snapshot, "reasonCode")
    ) {
      return undefined;
    }
    return Object.freeze({
      kind,
      terminalFingerprint,
      errorCode,
      ...(hasCause ? { causeRef: causeRef as string } : {}),
      retryEligible,
    });
  }
  if (kind === "cancelled") {
    const hasReason = snapshotHas(snapshot, "reasonCode");
    const reasonCode = snapshotValue(snapshot, "reasonCode");
    if (
      (hasReason && !isSafeDomainText(reasonCode)) ||
      snapshotHas(snapshot, "terminalResultRef") ||
      snapshotHas(snapshot, "errorCode") ||
      snapshotHas(snapshot, "causeRef") ||
      snapshotHas(snapshot, "retryEligible")
    ) {
      return undefined;
    }
    return Object.freeze({
      kind,
      terminalFingerprint,
      ...(hasReason ? { reasonCode: reasonCode as string } : {}),
    });
  }
  return undefined;
}

function copyAttemptArray(input: unknown): readonly AttemptRecordV1[] | undefined {
  if (!Array.isArray(input)) {
    return undefined;
  }
  try {
    if (Object.getPrototypeOf(input) !== Array.prototype || input.length > 64) {
      return undefined;
    }
    const ownKeys = Reflect.ownKeys(input);
    const expected = Array.from({ length: input.length }, (_, index) => String(index));
    expected.push("length");
    if (ownKeys.length !== expected.length || ownKeys.some((key) => !expected.includes(String(key)))) {
      return undefined;
    }
    const attempts: AttemptRecordV1[] = [];
    const ids = new Set<string>();
    for (let index = 0; index < input.length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(input, String(index));
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
        return undefined;
      }
      const attempt = copyAttemptRecordForDomain(descriptor.value);
      if (!attempt || attempt.ordinal !== index + 1 || ids.has(attempt.id)) {
        return undefined;
      }
      ids.add(attempt.id);
      attempts.push(attempt);
    }
    return Object.freeze(attempts);
  } catch {
    return undefined;
  }
}

function matchingTerminal(
  operation: OperationTerminalV1,
  attempt: AttemptRecordV1,
): boolean {
  const terminal = attempt.terminal;
  if (!terminal || operation.terminalFingerprint !== terminal.terminalFingerprint) {
    return false;
  }
  if (operation.kind === "completed") {
    if (terminal.kind !== "committed") {
      return false;
    }
    return operation.terminalResultRef === undefined || attempt.resultResourceRefs.some((ref) =>
      ref.kind === operation.terminalResultRef?.kind &&
      ref.id === operation.terminalResultRef.id &&
      ref.revision === operation.terminalResultRef.revision
    );
  }
  if (operation.kind === "failed") {
    return terminal.kind === "failed" &&
      operation.errorCode === terminal.errorCode &&
      operation.causeRef === terminal.causeRef &&
      operation.retryEligible === terminal.retryEligible;
  }
  return terminal.kind === "cancelled" && operation.reasonCode === terminal.reasonCode;
}

function hasValidAttemptHistory(attempts: readonly AttemptRecordV1[]): boolean {
  for (let index = 0; index < attempts.length - 1; index += 1) {
    const attempt = attempts[index];
    if (!attempt || attempt.state !== "failed" || attempt.terminal?.kind !== "failed" || !attempt.terminal.retryEligible) {
      return false;
    }
  }
  return true;
}

function aggregateInvariant(record: OperationRecordV1): boolean {
  const attempts = record.attempts;
  const last = attempts[attempts.length - 1];
  const expectedRevision = attempts.length === 0
    ? (record.state === "prepared" ? 1 : 2)
    : 1 + attempts.reduce((sum, attempt) => sum + attempt.revision, 0);
  if (record.ref.revision !== expectedRevision || expectedRevision > MAX_REVISION || !hasValidAttemptHistory(attempts)) {
    return false;
  }

  if (record.state === "prepared") {
    return attempts.length === 0 && record.terminal === undefined && record.reconciliationEvidenceDigest === undefined;
  }
  if (record.state === "running") {
    return last !== undefined &&
      record.terminal === undefined &&
      record.reconciliationEvidenceDigest === undefined &&
      (
        last.state === "prepared" ||
        last.state === "dispatched" ||
        last.state === "receiving" ||
        (last.state === "failed" && last.terminal?.kind === "failed" && last.terminal.retryEligible)
      );
  }
  if (record.state === "reconciliation_required") {
    return last?.state === "unknown" &&
      record.terminal === undefined &&
      record.reconciliationEvidenceDigest !== undefined &&
      record.reconciliationEvidenceDigest === last.evidenceDigest;
  }
  if (!record.terminal) {
    return false;
  }
  if (record.state === "completed") {
    return record.terminal.kind === "completed" &&
      last?.state === "committed" &&
      matchingTerminal(record.terminal, last) &&
      record.reconciliationEvidenceDigest === last.evidenceDigest;
  }
  if (record.state === "failed") {
    return record.terminal.kind === "failed" &&
      (
        (attempts.length === 0 && record.reconciliationEvidenceDigest === undefined) ||
        (last?.state === "failed" && matchingTerminal(record.terminal, last) &&
          record.reconciliationEvidenceDigest === last.evidenceDigest)
      );
  }
  return record.terminal.kind === "cancelled" &&
    (
      (attempts.length === 0 && record.reconciliationEvidenceDigest === undefined) ||
      (last?.state === "cancelled" && matchingTerminal(record.terminal, last) &&
        record.reconciliationEvidenceDigest === last.evidenceDigest)
    );
}

export function copyOperationRecordForDomain(input: unknown): OperationRecordV1 | undefined {
  try {
    const snapshot = readClosedDataObject(
      input,
      [
        "schemaVersion", "ref", "kind", "sessionRef", "state", "inputFingerprint",
        "attempts", "createdAtMs", "updatedAtMs",
      ],
      ["retryOf", "terminal", "reconciliationEvidenceDigest"],
    );
    if (!snapshot) {
      return undefined;
    }
    const schemaVersion = snapshotValue(snapshot, "schemaVersion");
    const ref = copyOperationRef(snapshotValue(snapshot, "ref"));
    const kind = snapshotValue(snapshot, "kind");
    const sessionRef = copyExactRefForDomain(snapshotValue(snapshot, "sessionRef"), "session");
    const state = snapshotValue(snapshot, "state");
    const inputFingerprint = snapshotValue(snapshot, "inputFingerprint");
    const attempts = copyAttemptArray(snapshotValue(snapshot, "attempts"));
    const createdAtMs = snapshotValue(snapshot, "createdAtMs");
    const updatedAtMs = snapshotValue(snapshot, "updatedAtMs");
    if (
      schemaVersion !== 1 ||
      !ref ||
      !isOperationKind(kind) ||
      !sessionRef ||
      !isOperationState(state) ||
      !isDomainFingerprint(inputFingerprint) ||
      !attempts ||
      !isDomainTime(createdAtMs) ||
      !isDomainTime(updatedAtMs) ||
      updatedAtMs < createdAtMs
    ) {
      return undefined;
    }
    const hasRetryOf = snapshotHas(snapshot, "retryOf");
    const retryOf = hasRetryOf ? copyOperationRef(snapshotValue(snapshot, "retryOf")) : undefined;
    const hasTerminal = snapshotHas(snapshot, "terminal");
    const terminal = hasTerminal ? copyOperationTerminal(snapshotValue(snapshot, "terminal")) : undefined;
    const hasEvidence = snapshotHas(snapshot, "reconciliationEvidenceDigest");
    const reconciliationEvidenceDigest = snapshotValue(snapshot, "reconciliationEvidenceDigest");
    if (
      (hasRetryOf && !retryOf) ||
      (retryOf && retryOf.id === ref.id) ||
      (hasTerminal && !terminal) ||
      (hasEvidence && !isDomainFingerprint(reconciliationEvidenceDigest))
    ) {
      return undefined;
    }
    const record: OperationRecordV1 = Object.freeze({
      schemaVersion: 1 as const,
      ref,
      kind,
      sessionRef,
      state,
      inputFingerprint,
      ...(retryOf ? { retryOf } : {}),
      attempts,
      ...(terminal ? { terminal } : {}),
      ...(hasEvidence ? { reconciliationEvidenceDigest: reconciliationEvidenceDigest as Sha256Fingerprint } : {}),
      createdAtMs,
      updatedAtMs,
    });
    return aggregateInvariant(record) ? record : undefined;
  } catch {
    return undefined;
  }
}

export function createOperation(input: unknown): OperationDomainResult<OperationRecordV1> {
  try {
    const snapshot = readClosedDataObject(
      input,
      ["operationId", "kind", "sessionRef", "inputFingerprint", "createdAtMs"],
    );
    if (!snapshot) {
      return invalidResult();
    }
    const operationId = snapshotValue(snapshot, "operationId");
    const kind = snapshotValue(snapshot, "kind");
    const sessionRef = copyExactRefForDomain(snapshotValue(snapshot, "sessionRef"), "session");
    const inputFingerprint = snapshotValue(snapshot, "inputFingerprint");
    const createdAtMs = snapshotValue(snapshot, "createdAtMs");
    if (
      !isDomainId(operationId) ||
      !isOperationKind(kind) ||
      !sessionRef ||
      !isDomainFingerprint(inputFingerprint) ||
      !isDomainTime(createdAtMs)
    ) {
      return invalidResult();
    }
    const ref = copyOperationRef({ kind: "operation", id: operationId, revision: 1 });
    if (!ref) {
      return invalidResult();
    }
    return okResult(Object.freeze({
      schemaVersion: 1 as const,
      ref,
      kind,
      sessionRef,
      state: "prepared" as const,
      inputFingerprint,
      attempts: Object.freeze([]),
      createdAtMs,
      updatedAtMs: createdAtMs,
    }));
  } catch {
    return invalidResult();
  }
}

export function retryOperationAsNew(input: unknown): OperationDomainResult<OperationRecordV1> {
  try {
    const snapshot = readClosedDataObject(
      input,
      ["source", "newOperationId", "inputFingerprint", "createdAtMs"],
      ["allowedOverrideFingerprint"],
    );
    if (!snapshot) {
      return invalidResult();
    }
    const source = copyOperationRecordForDomain(snapshotValue(snapshot, "source"));
    const newOperationId = snapshotValue(snapshot, "newOperationId");
    const inputFingerprint = snapshotValue(snapshot, "inputFingerprint");
    const createdAtMs = snapshotValue(snapshot, "createdAtMs");
    const hasOverride = snapshotHas(snapshot, "allowedOverrideFingerprint");
    const allowedOverrideFingerprint = snapshotValue(snapshot, "allowedOverrideFingerprint");
    if (
      !source ||
      !isDomainId(newOperationId) ||
      newOperationId === source.ref.id ||
      !isDomainFingerprint(inputFingerprint) ||
      !isDomainTime(createdAtMs) ||
      createdAtMs < source.updatedAtMs ||
      (hasOverride && !isDomainFingerprint(allowedOverrideFingerprint))
    ) {
      return invalidResult();
    }
    if (source.state !== "failed" && source.state !== "cancelled") {
      return errorResult("RETRY_NOT_SAFE");
    }
    if (
      (source.state === "failed" && source.terminal?.kind === "failed" && !source.terminal.retryEligible && !hasOverride) ||
      (inputFingerprint !== source.inputFingerprint && !hasOverride)
    ) {
      return errorResult("RETRY_NOT_SAFE");
    }
    const ref = copyOperationRef({ kind: "operation", id: newOperationId, revision: 1 });
    if (!ref) {
      return invalidResult();
    }
    return okResult(Object.freeze({
      schemaVersion: 1 as const,
      ref,
      kind: source.kind,
      sessionRef: source.sessionRef,
      state: "prepared" as const,
      inputFingerprint,
      retryOf: source.ref,
      attempts: Object.freeze([]),
      createdAtMs,
      updatedAtMs: createdAtMs,
    }));
  } catch {
    return invalidResult();
  }
}

export function projectOperationSnapshot(input: unknown): OperationDomainResult<OperationSnapshot> {
  const record = copyOperationRecordForDomain(input);
  if (!record) {
    return invalidResult();
  }
  const attemptRefs: ExactRef<"attempt">[] = record.attempts.map((attempt) => Object.freeze({
    kind: "attempt" as const,
    id: attempt.id,
    revision: attempt.revision,
  }));
  const terminalResultRef = record.terminal?.kind === "completed"
    ? record.terminal.terminalResultRef
    : undefined;
  const errorCode = record.terminal?.kind === "failed" ? record.terminal.errorCode : undefined;
  const value: OperationSnapshot = Object.freeze({
    ref: record.ref,
    kind: record.kind,
    sessionRef: record.sessionRef,
    state: record.state,
    inputFingerprint: record.inputFingerprint,
    ...(record.retryOf ? { retryOf: record.retryOf } : {}),
    attemptRefs: Object.freeze(attemptRefs),
    ...(terminalResultRef ? { terminalResultRef } : {}),
    ...(errorCode ? { errorCode } : {}),
    createdAtMs: record.createdAtMs,
    updatedAtMs: record.updatedAtMs,
  });
  return okResult(value);
}
