import type { ExactRef } from "../../kernel/identity.js";
import {
  copyOperationRecordForDomain,
  type OperationRecordV1,
} from "./operation.js";
import type { OperationDomainResult } from "./transitions.js";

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
