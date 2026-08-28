import type { ExactRef } from "../../../kernel/identity.js";
import { validateOperationRef } from "./operation-ref.js";

export type Sha256Fingerprint = `sha256:${string}`;

export type AttemptState =
  | "prepared"
  | "dispatched"
  | "receiving"
  | "committed"
  | "failed"
  | "cancelled"
  | "unknown";

export type AttemptTerminalV1 =
  | Readonly<{
    readonly kind: "committed";
    readonly terminalFingerprint: Sha256Fingerprint;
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

export interface AttemptRecordV1 {
  readonly schemaVersion: 1;
  readonly id: string;
  readonly revision: number;
  readonly ordinal: number;
  readonly state: AttemptState;
  readonly dispatchFingerprint?: Sha256Fingerprint;
  readonly resolutionReceiptRef?: string;
  readonly usageReceiptRefs: readonly ExactRef<"usage-receipt">[];
  readonly usageReceiptDigests: readonly Sha256Fingerprint[];
  readonly resultResourceRefs: readonly ExactRef<"result-resource">[];
  readonly terminal?: AttemptTerminalV1;
  readonly evidenceDigest?: Sha256Fingerprint;
  readonly reasonCode?: string;
}

export interface AttemptSnapshot {
  readonly ref: ExactRef<"attempt">;
  readonly operationRef: ExactRef<"operation">;
  readonly ordinal: number;
  readonly state: AttemptState;
  readonly dispatchFingerprint?: string;
  readonly resolutionReceiptRef?: string;
  readonly usageReceiptRefs: readonly ExactRef<"usage-receipt">[];
  readonly usageReceiptDigests: readonly Sha256Fingerprint[];
  readonly resultResourceRefs: readonly ExactRef<"result-resource">[];
  readonly errorCode?: string;
}

export type AttemptRefValidationResult =
  | Readonly<{ readonly status: "valid"; readonly ref: ExactRef<"attempt"> }>
  | Readonly<{ readonly status: "invalid" }>;

export interface ProjectAttemptSnapshotInputV1 {
  readonly record: OperationRecordV1;
  readonly attemptRef: ExactRef<"attempt">;
}

export type ClosedDataSnapshot = Readonly<{
  readonly entries: readonly Readonly<{ readonly key: string; readonly value: unknown }>[];
}>;

const TEXT_ENCODER = new TextEncoder();
const MAX_REVISION = 2_147_483_647;
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;

export function readClosedDataObject(
  input: unknown,
  requiredKeys: readonly string[],
  optionalKeys: readonly string[] = [],
): ClosedDataSnapshot | undefined {
  if (typeof input !== "object" || input === null) {
    return undefined;
  }

  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) {
      return undefined;
    }
    const ownKeys = Reflect.ownKeys(input);
    if (ownKeys.length < requiredKeys.length || ownKeys.length > requiredKeys.length + optionalKeys.length) {
      return undefined;
    }

    const entries: Array<Readonly<{ key: string; value: unknown }>> = [];
    const seen = new Set<string>();
    for (const ownKey of ownKeys) {
      if (
        typeof ownKey !== "string" ||
        (!requiredKeys.includes(ownKey) && !optionalKeys.includes(ownKey)) ||
        seen.has(ownKey)
      ) {
        return undefined;
      }
      const descriptor = Object.getOwnPropertyDescriptor(input, ownKey);
      if (
        !descriptor ||
        !("value" in descriptor) ||
        descriptor.enumerable !== true ||
        descriptor.value === undefined
      ) {
        return undefined;
      }
      seen.add(ownKey);
      entries.push(Object.freeze({ key: ownKey, value: descriptor.value }));
    }
    if (requiredKeys.some((key) => !seen.has(key))) {
      return undefined;
    }
    return Object.freeze({ entries: Object.freeze(entries) });
  } catch {
    return undefined;
  }
}

export function snapshotHas(snapshot: ClosedDataSnapshot, key: string): boolean {
  return snapshot.entries.some((entry) => entry.key === key);
}

export function snapshotValue(snapshot: ClosedDataSnapshot, key: string): unknown {
  return snapshot.entries.find((entry) => entry.key === key)?.value;
}

export function isDomainId(value: unknown): value is string {
  return typeof value === "string" &&
    TEXT_ENCODER.encode(value).byteLength >= 1 &&
    TEXT_ENCODER.encode(value).byteLength <= 256 &&
    ID_PATTERN.test(value);
}

export function isDomainRevision(value: unknown): value is number {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    !Object.is(value, -0) &&
    value >= 1 &&
    value <= MAX_REVISION;
}

export function isDomainTime(value: unknown): value is number {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    !Object.is(value, -0) &&
    value >= 0 &&
    value <= Number.MAX_SAFE_INTEGER;
}

export function isDomainFingerprint(value: unknown): value is Sha256Fingerprint {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
}

export function isSafeDomainText(value: unknown): value is string {
  if (typeof value !== "string") {
    return false;
  }
  const length = TEXT_ENCODER.encode(value).byteLength;
  return length >= 1 && length <= 128;
}

export function isAttemptState(value: unknown): value is AttemptState {
  return value === "prepared" ||
    value === "dispatched" ||
    value === "receiving" ||
    value === "committed" ||
    value === "failed" ||
    value === "cancelled" ||
    value === "unknown";
}

export function copyExactRefForDomain<K extends string>(
  input: unknown,
  expectedKind: K,
): ExactRef<K> | undefined {
  const snapshot = readClosedDataObject(input, ["kind", "id", "revision"]);
  if (!snapshot) {
    return undefined;
  }
  const kind = snapshotValue(snapshot, "kind");
  const id = snapshotValue(snapshot, "id");
  const revision = snapshotValue(snapshot, "revision");
  if (kind !== expectedKind || !isDomainId(id) || !isDomainRevision(revision)) {
    return undefined;
  }
  return Object.freeze({ kind: expectedKind, id, revision });
}

export function copyExactRefArrayForDomain<K extends string>(
  input: unknown,
  expectedKind: K,
): readonly ExactRef<K>[] | undefined {
  if (!Array.isArray(input) || Object.getPrototypeOf(input) !== Array.prototype || input.length > 64) {
    return undefined;
  }
  try {
    const ownKeys = Reflect.ownKeys(input);
    const expectedKeys = Array.from({ length: input.length }, (_, index) => String(index));
    expectedKeys.push("length");
    if (ownKeys.length !== expectedKeys.length || ownKeys.some((key) => !expectedKeys.includes(String(key)))) {
      return undefined;
    }
    const refs: ExactRef<K>[] = [];
    const tuples = new Set<string>();
    for (let index = 0; index < input.length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(input, String(index));
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
        return undefined;
      }
      const ref = copyExactRefForDomain(descriptor.value, expectedKind);
      if (!ref) {
        return undefined;
      }
      const tuple = `${ref.kind}\u0000${ref.id}\u0000${ref.revision}`;
      if (tuples.has(tuple)) {
        return undefined;
      }
      tuples.add(tuple);
      refs.push(ref);
    }
    return Object.freeze(refs);
  } catch {
    return undefined;
  }
}

export function copyFingerprintArrayForDomain(
  input: unknown,
): readonly Sha256Fingerprint[] | undefined {
  if (!Array.isArray(input) || Object.getPrototypeOf(input) !== Array.prototype || input.length > 64) {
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

function invalidAttemptRef(): AttemptRefValidationResult {
  return Object.freeze({ status: "invalid" as const });
}

export function validateAttemptRef(input: unknown): AttemptRefValidationResult {
  const ref = copyExactRefForDomain(input, "attempt");
  if (!ref) {
    return invalidAttemptRef();
  }
  return Object.freeze({ status: "valid" as const, ref });
}

function copyAttemptTerminal(input: unknown): AttemptTerminalV1 | undefined {
  const base = readClosedDataObject(
    input,
    ["kind", "terminalFingerprint"],
    ["errorCode", "causeRef", "retryEligible", "reasonCode"],
  );
  if (!base) {
    return undefined;
  }
  const kind = snapshotValue(base, "kind");
  const terminalFingerprint = snapshotValue(base, "terminalFingerprint");
  if (!isDomainFingerprint(terminalFingerprint)) {
    return undefined;
  }
  if (kind === "committed" && base.entries.length === 2) {
    return Object.freeze({ kind, terminalFingerprint });
  }
  if (kind === "failed") {
    const errorCode = snapshotValue(base, "errorCode");
    const retryEligible = snapshotValue(base, "retryEligible");
    const hasCause = snapshotHas(base, "causeRef");
    const causeRef = snapshotValue(base, "causeRef");
    if (
      !isSafeDomainText(errorCode) ||
      typeof retryEligible !== "boolean" ||
      (hasCause && !isSafeDomainText(causeRef)) ||
      snapshotHas(base, "reasonCode")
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
    const hasReason = snapshotHas(base, "reasonCode");
    const reasonCode = snapshotValue(base, "reasonCode");
    if (
      snapshotHas(base, "errorCode") ||
      snapshotHas(base, "causeRef") ||
      snapshotHas(base, "retryEligible") ||
      (hasReason && !isSafeDomainText(reasonCode))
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

export function copyAttemptRecordForDomain(input: unknown): AttemptRecordV1 | undefined {
  const snapshot = readClosedDataObject(
    input,
    ["schemaVersion", "id", "revision", "ordinal", "state", "usageReceiptRefs", "resultResourceRefs"],
    ["dispatchFingerprint", "resolutionReceiptRef", "usageReceiptDigests", "terminal", "evidenceDigest", "reasonCode"],
  );
  if (!snapshot) {
    return undefined;
  }
  const schemaVersion = snapshotValue(snapshot, "schemaVersion");
  const id = snapshotValue(snapshot, "id");
  const revision = snapshotValue(snapshot, "revision");
  const ordinal = snapshotValue(snapshot, "ordinal");
  const state = snapshotValue(snapshot, "state");
  const usageReceiptRefs = copyExactRefArrayForDomain(snapshotValue(snapshot, "usageReceiptRefs"), "usage-receipt");
  const usageReceiptDigests = snapshotHas(snapshot, "usageReceiptDigests")
    ? copyFingerprintArrayForDomain(snapshotValue(snapshot, "usageReceiptDigests"))
    : Object.freeze([]);
  const resultResourceRefs = copyExactRefArrayForDomain(snapshotValue(snapshot, "resultResourceRefs"), "result-resource");
  if (
    schemaVersion !== 1 ||
    !isDomainId(id) ||
    !isDomainRevision(revision) ||
    typeof ordinal !== "number" ||
    !Number.isInteger(ordinal) ||
    Object.is(ordinal, -0) ||
    ordinal < 1 ||
    ordinal > 64 ||
    !isAttemptState(state) ||
    !usageReceiptRefs ||
    !usageReceiptDigests ||
    !resultResourceRefs
  ) {
    return undefined;
  }

  const hasDispatch = snapshotHas(snapshot, "dispatchFingerprint");
  const dispatchFingerprint = snapshotValue(snapshot, "dispatchFingerprint");
  const hasResolution = snapshotHas(snapshot, "resolutionReceiptRef");
  const resolutionReceiptRef = snapshotValue(snapshot, "resolutionReceiptRef");
  const hasTerminal = snapshotHas(snapshot, "terminal");
  const terminal = hasTerminal ? copyAttemptTerminal(snapshotValue(snapshot, "terminal")) : undefined;
  const hasEvidence = snapshotHas(snapshot, "evidenceDigest");
  const evidenceDigest = snapshotValue(snapshot, "evidenceDigest");
  const hasReason = snapshotHas(snapshot, "reasonCode");
  const reasonCode = snapshotValue(snapshot, "reasonCode");
  if (
    (hasDispatch && !isDomainFingerprint(dispatchFingerprint)) ||
    (hasResolution && !isSafeDomainText(resolutionReceiptRef)) ||
    (hasTerminal && !terminal) ||
    (hasEvidence && !isDomainFingerprint(evidenceDigest)) ||
    (hasReason && !isSafeDomainText(reasonCode)) ||
    (hasResolution && !hasDispatch)
  ) {
    return undefined;
  }

  const isOpen = state === "prepared" || state === "dispatched" || state === "receiving";
  if (isOpen && (hasTerminal || hasEvidence || hasReason || usageReceiptRefs.length > 0 || usageReceiptDigests.length > 0 || resultResourceRefs.length > 0)) {
    return undefined;
  }
  if (state === "prepared" && (hasDispatch || hasResolution)) {
    return undefined;
  }
  if ((state === "dispatched" || state === "receiving" || state === "unknown" || state === "committed") && !hasDispatch) {
    return undefined;
  }
  if (state === "unknown" && (!hasEvidence || !hasReason || hasTerminal || usageReceiptRefs.length > 0 || usageReceiptDigests.length > 0 || resultResourceRefs.length > 0)) {
    return undefined;
  }
  if (state === "committed" && (!terminal || terminal.kind !== "committed")) {
    return undefined;
  }
  if (state === "failed" && (!terminal || terminal.kind !== "failed")) {
    return undefined;
  }
  if (state === "cancelled" && (!terminal || terminal.kind !== "cancelled")) {
    return undefined;
  }
  if ((state === "committed" || state === "failed" || state === "cancelled") && (hasEvidence !== hasReason)) {
    return undefined;
  }

  return Object.freeze({
    schemaVersion: 1 as const,
    id,
    revision,
    ordinal,
    state,
    ...(hasDispatch ? { dispatchFingerprint: dispatchFingerprint as Sha256Fingerprint } : {}),
    ...(hasResolution ? { resolutionReceiptRef: resolutionReceiptRef as string } : {}),
    usageReceiptRefs,
    usageReceiptDigests,
    resultResourceRefs,
    ...(terminal ? { terminal } : {}),
    ...(hasEvidence ? { evidenceDigest: evidenceDigest as Sha256Fingerprint } : {}),
    ...(hasReason ? { reasonCode: reasonCode as string } : {}),
  });
}

export function projectAttemptSnapshot(input: unknown): OperationDomainResult<AttemptSnapshot> {
  try {
    const snapshot = readClosedDataObject(input, ["record", "attemptRef"]);
    if (!snapshot) {
      return Object.freeze({ status: "error" as const, code: "OPERATION_INVALID" as const });
    }
    const record = copyOperationRecordForDomain(snapshotValue(snapshot, "record"));
    const attemptVerdict = validateAttemptRef(snapshotValue(snapshot, "attemptRef"));
    if (!record || attemptVerdict.status !== "valid") {
      return Object.freeze({ status: "error" as const, code: "OPERATION_INVALID" as const });
    }
    const attempt = record.attempts.find((candidate) => candidate.id === attemptVerdict.ref.id);
    if (!attempt) {
      return Object.freeze({ status: "error" as const, code: "ATTEMPT_NOT_FOUND" as const });
    }
    if (attempt.revision !== attemptVerdict.ref.revision) {
      return Object.freeze({
        status: "error" as const,
        code: "REVISION_CONFLICT" as const,
        currentRevision: attempt.revision,
      });
    }
    const ref: ExactRef<"attempt"> = Object.freeze({
      kind: "attempt" as const,
      id: attempt.id,
      revision: attempt.revision,
    });
    const operationRef: ExactRef<"operation"> = Object.freeze({
      kind: "operation" as const,
      id: record.ref.id,
      revision: record.ref.revision,
    });
    const errorCode = attempt.terminal?.kind === "failed" ? attempt.terminal.errorCode : undefined;
    const value: AttemptSnapshot = Object.freeze({
      ref,
      operationRef,
      ordinal: attempt.ordinal,
      state: attempt.state,
      ...(attempt.dispatchFingerprint ? { dispatchFingerprint: attempt.dispatchFingerprint } : {}),
      ...(attempt.resolutionReceiptRef ? { resolutionReceiptRef: attempt.resolutionReceiptRef } : {}),
      usageReceiptRefs: Object.freeze(attempt.usageReceiptRefs.map((receiptRef) => Object.freeze({ ...receiptRef }))),
      usageReceiptDigests: Object.freeze([...attempt.usageReceiptDigests]),
      resultResourceRefs: Object.freeze(attempt.resultResourceRefs.map((resourceRef) => Object.freeze({ ...resourceRef }))),
      ...(errorCode ? { errorCode } : {}),
    });
    return Object.freeze({ status: "ok" as const, value });
  } catch {
    return Object.freeze({ status: "error" as const, code: "OPERATION_INVALID" as const });
  }
}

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

export type UsageSettleBindingValueV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly usageReceiptRefs: readonly ExactRef<"usage-receipt">[];
  readonly usageReceiptDigests: readonly Sha256Fingerprint[];
}>;

export type UsageSettleBindingResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: UsageSettleBindingValueV1;
    }>
  | Readonly<{ readonly status: "error"; readonly code: "OPERATION_INVALID" }>;

const ROOT_KEYS = Object.freeze([
  "schemaVersion",
  "usageReceiptRefs",
  "usageReceiptDigests",
] as const);

function invalid(): UsageSettleBindingResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "OPERATION_INVALID" as const,
  });
}

function copyExactFingerprintArrayForUsageBinding(
  input: unknown,
  expectedLength: number,
): readonly Sha256Fingerprint[] | undefined {
  if (!Array.isArray(input) || Object.getPrototypeOf(input) !== Array.prototype) {
    return undefined;
  }
  if (input.length !== expectedLength) {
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

export function compileUsageSettleBindingV1(
  input: unknown,
): UsageSettleBindingResultV1 {
  try {
    const snapshot = readClosedDataObject(input, ROOT_KEYS);
    if (!snapshot) return invalid();
    if (snapshotValue(snapshot, "schemaVersion") !== 1) return invalid();
    const usageReceiptRefs = copyExactRefArrayForDomain(
      snapshotValue(snapshot, "usageReceiptRefs"),
      "usage-receipt",
    );
    if (!usageReceiptRefs) return invalid();
    for (const ref of usageReceiptRefs) {
      if (ref.revision !== 1) return invalid();
    }
    const usageReceiptDigests = copyExactFingerprintArrayForUsageBinding(
      snapshotValue(snapshot, "usageReceiptDigests"),
      usageReceiptRefs.length,
    );
    if (!usageReceiptDigests) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: 1 as const,
        usageReceiptRefs,
        usageReceiptDigests,
      }),
    });
  } catch {
    return invalid();
  }
}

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
    readonly retryEligible?: boolean;
    readonly final?: boolean;
    readonly causeRef?: string;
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

function copyCommand(input: unknown): OperationAttemptCommandV1 | undefined {
  const header = readClosedDataObject(
    input,
    ["kind", "operationRef", "nowMs"],
    [
      "attemptId", "safeRetryFingerprint", "attemptRef", "dispatchFingerprint",
      "resolutionReceiptRef", "acceptedEventDigest", "outcome", "usageReceiptRefs",
      "usageReceiptDigests", "resultResourceRefs", "terminalFingerprint", "evidenceDigest", "reasonCode", "errorCode",
      "retryEligible", "final", "causeRef",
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
      "retryEligible",
      "final",
      "causeRef",
    ];
    const terminalFingerprint = snapshotValue(header, "terminalFingerprint");
    const errorCode = snapshotValue(header, "errorCode");
    const hasRetry = snapshotHas(header, "retryEligible");
    const hasFinal = snapshotHas(header, "final");
    const hasCause = snapshotHas(header, "causeRef");
    const retryEligible = snapshotValue(header, "retryEligible");
    const final = snapshotValue(header, "final");
    const causeRef = snapshotValue(header, "causeRef");
    if (
      header.entries.some((entry) => !allowed.includes(entry.key)) ||
      !attemptRef ||
      !isDomainFingerprint(terminalFingerprint) ||
      !isSafeDomainText(errorCode)
    ) {
      return undefined;
    }
    if (!hasRetry && !hasFinal && !hasCause) {
      if (!isPreparationFailCode(errorCode)) {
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
    if (
      hasRetry !== hasFinal ||
      typeof retryEligible !== "boolean" ||
      typeof final !== "boolean"
    ) {
      return undefined;
    }
    const legalFinal = final === true && retryEligible === false;
    const legalRetry = final === false && retryEligible === true;
    if (!legalFinal && !legalRetry) {
      return undefined;
    }
    if (hasCause && (!legalFinal || !isSafeDomainText(causeRef))) {
      return undefined;
    }
    return Object.freeze({
      kind,
      operationRef,
      attemptRef,
      terminalFingerprint,
      errorCode,
      nowMs,
      retryEligible,
      final,
      ...(hasCause ? { causeRef: causeRef as string } : {}),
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
  if (command.kind === "fail-validation") {
    return Object.freeze({
      kind: "failed" as const,
      terminalFingerprint: command.terminalFingerprint,
      errorCode: command.errorCode,
      retryEligible: false,
    });
  }
  if (command.kind === "fail-preparation") {
    const final = command.final ?? true;
    if (!final) {
      return undefined;
    }
    return Object.freeze({
      kind: "failed" as const,
      terminalFingerprint: command.terminalFingerprint,
      errorCode: command.errorCode,
      ...(command.causeRef ? { causeRef: command.causeRef } : {}),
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
      ...(command.causeRef ? { causeRef: command.causeRef } : {}),
      retryEligible: command.retryEligible ?? false,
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
    usageReceiptDigests?: readonly Sha256Fingerprint[];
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
    usageReceiptDigests: patch.usageReceiptDigests ?? attempt.usageReceiptDigests ?? Object.freeze([]),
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
      if (record.state === "reconciliation_required") {
        return errorResult("RECONCILIATION_REQUIRED");
      }
      const lastPrepared = record.attempts[record.attempts.length - 1];
      const matched = record.attempts.find((candidate) => candidate.id === command.attemptRef.id);
      if (
        record.state !== "running" ||
        record.terminal !== undefined ||
        !matched ||
        matched !== lastPrepared ||
        matched.state !== "prepared" ||
        matched.dispatchFingerprint !== undefined ||
        matched.resolutionReceiptRef !== undefined ||
        matched.terminal !== undefined ||
        matched.usageReceiptRefs.length !== 0 ||
        matched.usageReceiptDigests.length !== 0 ||
        matched.resultResourceRefs.length !== 0 ||
        matched.evidenceDigest !== undefined
      ) {
        return errorResult("INVALID_TRANSITION");
      }
      if (command.attemptRef.revision !== matched.revision) {
        return conflictResult(matched.revision);
      }
      const attemptTerminal = attemptTerminalForCommand(command);
      if (!attemptTerminal) {
        return invalidResult();
      }
      const changed = nextAttempt(matched, { state: "failed", terminal: attemptTerminal });
      if (!changed) {
        return invalidResult();
      }
      const final = command.final ?? true;
      const terminal = operationTerminalForCommand(command);
      if (final && !terminal) {
        return invalidResult();
      }
      return okProposal(makeProposal(
        record,
        final ? "failed" : "running",
        replaceLast(record.attempts, changed),
        command.nowMs,
        terminal,
        undefined,
        changed,
      ));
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
        usageReceiptDigests: Object.freeze([]),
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
        usageReceiptDigests: command.usageReceiptDigests,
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
