import { validateExactRef } from "../../kernel/admin/exact-ref.js";
import type { CanonicalJson } from "../../kernel/contract-schema.js";
import type { ExactRef } from "../../kernel/identity.js";
import {
  decodeEffectRecordV1,
  proposePendingBoundEffectTransitionV1,
  type EffectRecordV1,
  type EffectTransitionProposalV1,
  type HitlDomainErrorCodeV1,
  type HitlDomainResultV1,
} from "./effect.js";

export type PendingStateV1 = "open" | "resolved" | "cancelled" | "expired";
export type PendingKindV1 = "text" | "single_choice" | "confirmation" | "effect_approval";

export interface PendingOptionV1 {
  readonly id: string;
  readonly value: string;
}

export type PendingRecordV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"pending">;
  readonly sessionRef: ExactRef<"session">;
  readonly operationRef: ExactRef<"operation">;
  readonly state: PendingStateV1;
  readonly kind: PendingKindV1;
  readonly safePromptSummary: string;
  readonly expiresAt: string;
  readonly textMaxUtf8Bytes?: number;
  readonly options?: readonly PendingOptionV1[];
  readonly effectRef?: ExactRef<"effect">;
}>;

export type PendingResponseCommandV1 =
  | Readonly<{ readonly kind: "text"; readonly text: string }>
  | Readonly<{ readonly kind: "single_choice"; readonly optionId: string }>
  | Readonly<{ readonly kind: "confirmation"; readonly confirmed: boolean }>
  | Readonly<{ readonly kind: "allow" }>
  | Readonly<{ readonly kind: "adjust"; readonly canonicalInput: CanonicalJson }>
  | Readonly<{ readonly kind: "deny"; readonly reasonCode?: string }>
  | Readonly<{ readonly kind: "later" }>;

export type AcceptedPendingResponseV1 =
  | Readonly<{ readonly kind: "text"; readonly text: string }>
  | Readonly<{ readonly kind: "single_choice"; readonly optionId: string; readonly selectedValue: string }>
  | Readonly<{ readonly kind: "confirmation"; readonly confirmed: boolean }>
  | Readonly<{ readonly kind: "allow" }>
  | Readonly<{ readonly kind: "adjust"; readonly canonicalInput: CanonicalJson }>
  | Readonly<{ readonly kind: "deny"; readonly reasonCode?: string }>
  | Readonly<{ readonly kind: "later" }>;

export interface PendingRecordTransitionProposalV1 {
  readonly proposalKind: "pending-transition";
  readonly beforePendingRef: ExactRef<"pending">;
  readonly afterPending: PendingRecordV1;
  readonly acceptedResponse?: AcceptedPendingResponseV1;
  readonly effectMutation?: Readonly<{
    readonly beforeEffectRef: ExactRef<"effect">;
    readonly afterEffect: EffectRecordV1;
  }>;
}

export interface PendingAdjustmentIntentProposalV1 {
  readonly proposalKind: "adjustment-intent";
  readonly beforePendingRef: ExactRef<"pending">;
  readonly afterPending: PendingRecordV1;
  readonly acceptedResponse: Readonly<{ readonly kind: "adjust"; readonly canonicalInput: CanonicalJson }>;
  readonly adjustmentIntent: Readonly<{ readonly beforeEffectRef: ExactRef<"effect"> }>;
}

export type PendingTransitionProposalV1 =
  | PendingRecordTransitionProposalV1
  | PendingAdjustmentIntentProposalV1;

export interface PendingCreationProposalV1 {
  readonly pendingCreate: PendingRecordV1;
  readonly beforeEffectRef: ExactRef<"effect">;
  readonly afterEffect: EffectRecordV1;
}

export interface PendingSnapshotV1 {
  readonly ref: ExactRef<"pending">;
  readonly sessionRef: ExactRef<"session">;
  readonly operationRef: ExactRef<"operation">;
  readonly effectRef?: ExactRef<"effect">;
  readonly state: PendingStateV1;
  readonly kind: PendingKindV1;
  readonly optionIds?: readonly string[];
  readonly safePromptSummary: string;
  readonly expiresAt: string;
  readonly revision: number;
}

type PendingCommandKindV1 = "open-effect-approval" | "respond" | "cancel" | "expire";

type DecodedApprovalFactsV1 = Readonly<{
  readonly grantRef?: ExactRef<"authorization-grant">;
  readonly denialReceiptRef?: ExactRef<"denial-receipt">;
}>;

type DecodedPendingCommandV1 = Readonly<{
  readonly kind: PendingCommandKindV1;
  readonly pendingRef?: ExactRef<"pending">;
  readonly policyReceiptRef?: ExactRef<"policy-receipt">;
  readonly response?: PendingResponseCommandV1;
  readonly rawConfirmed?: unknown;
  readonly invalidCanonical?: true;
  readonly approvalFacts?: DecodedApprovalFactsV1;
  readonly reasonCode?: string;
}>;

type ClosedOuterV1 = Readonly<{
  readonly mode: "create" | "transition";
  readonly recordUnknown: unknown;
  readonly commandUnknown: unknown;
  readonly boundEffectPresent: boolean;
  readonly boundEffectUnknown: unknown;
}>;

const TEXT_ENCODER = new TextEncoder();
const OPTION_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,127}$/;
const CANONICAL_MAX_DEPTH = 64;
const CANONICAL_MAX_NODES = 100_000;
const CANONICAL_MAX_UTF8 = 1_048_576;
const PENDING_REQUIRED = Object.freeze([
  "schemaVersion",
  "ref",
  "sessionRef",
  "operationRef",
  "state",
  "kind",
  "safePromptSummary",
  "expiresAt",
] as const);
const PENDING_OPTIONAL = Object.freeze(["textMaxUtf8Bytes", "options", "effectRef"] as const);
const MAX_REVISION = 2_147_483_647;
const REASON_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const EXPIRES_AT_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

type ClosedDataSnapshot = Readonly<{
  readonly entries: readonly Readonly<{ readonly key: string; readonly value: unknown }>[];
}>;

function freezeDeep<T>(value: T, seen = new Set<object>()): T {
  if (value === null || typeof value !== "object") {
    return value;
  }
  if (seen.has(value)) {
    return value;
  }
  seen.add(value);
  if (Array.isArray(value)) {
    for (let index = 0; index < value.length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(value, index);
      if (descriptor && "value" in descriptor) {
        freezeDeep(descriptor.value, seen);
      }
    }
  } else {
    for (const key of Reflect.ownKeys(value)) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (descriptor && "value" in descriptor) {
        freezeDeep(descriptor.value, seen);
      }
    }
  }
  return Object.freeze(value);
}

function okResult<T>(value: T): HitlDomainResultV1<T> {
  return freezeDeep({ status: "ok" as const, value });
}

function errorResult<T>(
  code: Exclude<HitlDomainErrorCodeV1, "PENDING_STALE_REVISION" | "EFFECT_STALE_REVISION">,
): HitlDomainResultV1<T> {
  return Object.freeze({ status: "error" as const, code });
}

function staleResult<T>(
  code: "PENDING_STALE_REVISION" | "EFFECT_STALE_REVISION",
  currentRevision: number,
): HitlDomainResultV1<T> {
  return Object.freeze({ status: "error" as const, code, currentRevision });
}

function readClosedDataObject(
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
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true || descriptor.value === undefined) {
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

function snapshotHas(snapshot: ClosedDataSnapshot, key: string): boolean {
  return snapshot.entries.some((entry) => entry.key === key);
}

function snapshotValue(snapshot: ClosedDataSnapshot, key: string): unknown {
  return snapshot.entries.find((entry) => entry.key === key)?.value;
}

function cloneRef<K extends string>(ref: ExactRef<K>): ExactRef<K> {
  return Object.freeze({ kind: ref.kind, id: ref.id, revision: ref.revision });
}

function sameRef<K extends string>(left: ExactRef<K>, right: ExactRef<K>): boolean {
  return left.kind === right.kind && left.id === right.id && left.revision === right.revision;
}

function nextRevision(current: number): number | undefined {
  if (current >= MAX_REVISION) {
    return undefined;
  }
  return current + 1;
}

function isReasonCode(value: unknown): value is string {
  if (typeof value !== "string") {
    return false;
  }
  const bytes = TEXT_ENCODER.encode(value).byteLength;
  return bytes >= 1 && bytes <= 128 && REASON_PATTERN.test(value);
}

function isCanonicalUtc(value: unknown): value is string {
  if (typeof value !== "string" || !EXPIRES_AT_PATTERN.test(value)) {
    return false;
  }
  try {
    const parsed = new Date(value);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString() === value;
  } catch {
    return false;
  }
}

function copyExactRef<K extends string>(input: unknown, expectedKind: K): ExactRef<K> | undefined {
  const snapshot = readClosedDataObject(input, ["kind", "id", "revision"]);
  if (!snapshot) {
    return undefined;
  }
  const kind = snapshotValue(snapshot, "kind");
  const id = snapshotValue(snapshot, "id");
  const revision = snapshotValue(snapshot, "revision");
  if (kind !== expectedKind) {
    return undefined;
  }
  try {
    return validateExactRef(Object.freeze({ kind: expectedKind, id, revision }), expectedKind);
  } catch {
    return undefined;
  }
}

function isPendingState(value: unknown): value is PendingStateV1 {
  return value === "open" || value === "resolved" || value === "cancelled" || value === "expired";
}

function isPendingKind(value: unknown): value is PendingKindV1 {
  return value === "text" || value === "single_choice" || value === "confirmation" || value === "effect_approval";
}

function hasUnpairedSurrogate(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) {
        return true;
      }
      index += 1;
      continue;
    }
    if (code >= 0xdc00 && code <= 0xdfff) {
      return true;
    }
  }
  return false;
}

function hasNulOrControl(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code < 0x20 || code === 0x7f) {
      return true;
    }
  }
  return false;
}

function utf8Bytes(value: string): number {
  return TEXT_ENCODER.encode(value).byteLength;
}

function isSafePromptSummary(value: unknown): value is string {
  if (typeof value !== "string" || hasUnpairedSurrogate(value) || hasNulOrControl(value)) {
    return false;
  }
  const bytes = utf8Bytes(value);
  return bytes >= 0 && bytes <= 512;
}

function isOptionId(value: unknown): value is string {
  return typeof value === "string" && utf8Bytes(value) >= 1 && utf8Bytes(value) <= 128 && OPTION_ID_PATTERN.test(value);
}

function isOptionValue(value: unknown): value is string {
  if (typeof value !== "string" || hasUnpairedSurrogate(value) || hasNulOrControl(value)) {
    return false;
  }
  const bytes = utf8Bytes(value);
  return bytes >= 1 && bytes <= 4096;
}

function isTextMaxUtf8Bytes(value: unknown): value is number {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    !Object.is(value, -0) &&
    value >= 1 &&
    value <= 65_536;
}

function copyCanonicalJson(input: unknown): CanonicalJson | undefined {
  let nodes = 0;
  let utf8 = 0;

  const walk = (value: unknown, depth: number): { readonly ok: true; readonly value: CanonicalJson } | undefined => {
    if (depth > CANONICAL_MAX_DEPTH) {
      return undefined;
    }
    nodes += 1;
    if (nodes > CANONICAL_MAX_NODES) {
      return undefined;
    }
    if (value === null || typeof value === "boolean") {
      return { ok: true, value };
    }
    if (typeof value === "number") {
      if (!Number.isFinite(value) || Object.is(value, -0) || Math.abs(value) > Number.MAX_SAFE_INTEGER) {
        return undefined;
      }
      return { ok: true, value };
    }
    if (typeof value === "string") {
      if (hasUnpairedSurrogate(value)) {
        return undefined;
      }
      utf8 += utf8Bytes(value);
      if (utf8 > CANONICAL_MAX_UTF8) {
        return undefined;
      }
      return { ok: true, value };
    }
    if (typeof value !== "object") {
      return undefined;
    }
    try {
      if (Array.isArray(value)) {
        if (Object.getPrototypeOf(value) !== Array.prototype) {
          return undefined;
        }
        const ownKeys = Reflect.ownKeys(value);
        const expected = Array.from({ length: value.length }, (_, index) => String(index));
        expected.push("length");
        if (ownKeys.length !== expected.length || ownKeys.some((key) => !expected.includes(String(key)))) {
          return undefined;
        }
        const output: CanonicalJson[] = [];
        for (let index = 0; index < value.length; index += 1) {
          const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
          if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
            return undefined;
          }
          const child = walk(descriptor.value, depth + 1);
          if (!child) {
            return undefined;
          }
          output.push(child.value);
        }
        return { ok: true, value: Object.freeze(output) };
      }
      if (Object.getPrototypeOf(value) !== Object.prototype) {
        return undefined;
      }
      const ownKeys = Reflect.ownKeys(value);
      const output = Object.create(Object.prototype) as { [key: string]: CanonicalJson };
      for (const key of ownKeys) {
        if (typeof key !== "string" || hasUnpairedSurrogate(key)) {
          return undefined;
        }
        utf8 += utf8Bytes(key);
        if (utf8 > CANONICAL_MAX_UTF8) {
          return undefined;
        }
        const descriptor = Object.getOwnPropertyDescriptor(value, key);
        if (
          !descriptor ||
          !("value" in descriptor) ||
          descriptor.enumerable !== true ||
          descriptor.value === undefined
        ) {
          return undefined;
        }
        const child = walk(descriptor.value, depth + 1);
        if (!child) {
          return undefined;
        }
        Object.defineProperty(output, key, {
          configurable: true,
          enumerable: true,
          writable: true,
          value: child.value,
        });
      }
      return { ok: true, value: Object.freeze(output) };
    } catch {
      return undefined;
    }
  };

  const copied = walk(input, 1);
  return copied?.value;
}

function copyOption(input: unknown): PendingOptionV1 | undefined {
  const snapshot = readClosedDataObject(input, ["id", "value"]);
  if (!snapshot) {
    return undefined;
  }
  const id = snapshotValue(snapshot, "id");
  const value = snapshotValue(snapshot, "value");
  if (!isOptionId(id) || !isOptionValue(value)) {
    return undefined;
  }
  return Object.freeze({ id, value });
}

function copyOptions(input: unknown): readonly PendingOptionV1[] | undefined {
  if (!Array.isArray(input)) {
    return undefined;
  }
  try {
    if (Object.getPrototypeOf(input) !== Array.prototype || input.length < 1 || input.length > 64) {
      return undefined;
    }
    const ownKeys = Reflect.ownKeys(input);
    const expected = Array.from({ length: input.length }, (_, index) => String(index));
    expected.push("length");
    if (ownKeys.length !== expected.length || ownKeys.some((key) => !expected.includes(String(key)))) {
      return undefined;
    }
    const options: PendingOptionV1[] = [];
    const ids = new Set<string>();
    const values = new Set<string>();
    for (let index = 0; index < input.length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(input, String(index));
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
        return undefined;
      }
      const option = copyOption(descriptor.value);
      if (!option || ids.has(option.id) || values.has(option.value)) {
        return undefined;
      }
      ids.add(option.id);
      values.add(option.value);
      options.push(option);
    }
    return Object.freeze(options);
  } catch {
    return undefined;
  }
}

function pendingKindInvariant(record: PendingRecordV1): boolean {
  if (record.kind === "text") {
    return record.textMaxUtf8Bytes !== undefined && record.options === undefined && record.effectRef === undefined;
  }
  if (record.kind === "single_choice") {
    return record.options !== undefined && record.textMaxUtf8Bytes === undefined && record.effectRef === undefined;
  }
  if (record.kind === "confirmation") {
    return record.textMaxUtf8Bytes === undefined && record.options === undefined && record.effectRef === undefined;
  }
  return record.effectRef !== undefined && record.textMaxUtf8Bytes === undefined && record.options === undefined;
}

function copyPendingRecord(input: unknown): PendingRecordV1 | undefined {
  const snapshot = readClosedDataObject(input, PENDING_REQUIRED, PENDING_OPTIONAL);
  if (!snapshot) {
    return undefined;
  }
  const schemaVersion = snapshotValue(snapshot, "schemaVersion");
  const ref = copyExactRef(snapshotValue(snapshot, "ref"), "pending");
  const sessionRef = copyExactRef(snapshotValue(snapshot, "sessionRef"), "session");
  const operationRef = copyExactRef(snapshotValue(snapshot, "operationRef"), "operation");
  const state = snapshotValue(snapshot, "state");
  const kind = snapshotValue(snapshot, "kind");
  const safePromptSummary = snapshotValue(snapshot, "safePromptSummary");
  const expiresAt = snapshotValue(snapshot, "expiresAt");
  if (
    schemaVersion !== 1 ||
    !ref ||
    !sessionRef ||
    !operationRef ||
    !isPendingState(state) ||
    !isPendingKind(kind) ||
    !isSafePromptSummary(safePromptSummary) ||
    !isCanonicalUtc(expiresAt)
  ) {
    return undefined;
  }
  const hasTextMax = snapshotHas(snapshot, "textMaxUtf8Bytes");
  const textMaxUtf8Bytes = snapshotValue(snapshot, "textMaxUtf8Bytes");
  const hasOptions = snapshotHas(snapshot, "options");
  const options = hasOptions ? copyOptions(snapshotValue(snapshot, "options")) : undefined;
  const hasEffectRef = snapshotHas(snapshot, "effectRef");
  const effectRef = hasEffectRef ? copyExactRef(snapshotValue(snapshot, "effectRef"), "effect") : undefined;
  if (
    (hasTextMax && !isTextMaxUtf8Bytes(textMaxUtf8Bytes)) ||
    (hasOptions && !options) ||
    (hasEffectRef && !effectRef)
  ) {
    return undefined;
  }
  const record: PendingRecordV1 = Object.freeze({
    schemaVersion: 1 as const,
    ref,
    sessionRef,
    operationRef,
    state,
    kind,
    safePromptSummary,
    expiresAt,
    ...(hasTextMax ? { textMaxUtf8Bytes: textMaxUtf8Bytes as number } : {}),
    ...(options ? { options } : {}),
    ...(effectRef ? { effectRef } : {}),
  });
  return pendingKindInvariant(record) ? record : undefined;
}

function projectRecord(record: PendingRecordV1): PendingSnapshotV1 {
  return Object.freeze({
    ref: cloneRef(record.ref),
    sessionRef: cloneRef(record.sessionRef),
    operationRef: cloneRef(record.operationRef),
    ...(record.effectRef ? { effectRef: cloneRef(record.effectRef) } : {}),
    state: record.state,
    kind: record.kind,
    ...(record.kind === "single_choice" && record.options
      ? { optionIds: Object.freeze(record.options.map((option) => option.id)) }
      : {}),
    safePromptSummary: record.safePromptSummary,
    expiresAt: record.expiresAt,
    revision: record.ref.revision,
  });
}

function clonePending(record: PendingRecordV1, state: PendingStateV1, revision: number, effectRef?: ExactRef<"effect">): PendingRecordV1 {
  return Object.freeze({
    schemaVersion: 1 as const,
    ref: Object.freeze({ kind: "pending" as const, id: record.ref.id, revision }),
    sessionRef: cloneRef(record.sessionRef),
    operationRef: cloneRef(record.operationRef),
    state,
    kind: record.kind,
    safePromptSummary: record.safePromptSummary,
    expiresAt: record.expiresAt,
    ...(record.textMaxUtf8Bytes !== undefined ? { textMaxUtf8Bytes: record.textMaxUtf8Bytes } : {}),
    ...(record.options
      ? { options: Object.freeze(record.options.map((option) => Object.freeze({ id: option.id, value: option.value }))) }
      : {}),
    ...(effectRef ? { effectRef: cloneRef(effectRef) } : record.effectRef ? { effectRef: cloneRef(record.effectRef) } : {}),
  });
}

function decodeResponse(input: unknown): {
  readonly response?: PendingResponseCommandV1;
  readonly rawConfirmed?: unknown;
  readonly invalidCanonical?: true;
  readonly invalid: boolean;
} {
  const snapshot = readClosedDataObject(input, ["kind"], ["text", "optionId", "confirmed", "canonicalInput", "reasonCode"]);
  if (!snapshot) {
    return { invalid: true };
  }
  const kind = snapshotValue(snapshot, "kind");
  const hasText = snapshotHas(snapshot, "text");
  const hasOptionId = snapshotHas(snapshot, "optionId");
  const hasConfirmed = snapshotHas(snapshot, "confirmed");
  const hasCanonical = snapshotHas(snapshot, "canonicalInput");
  const hasReason = snapshotHas(snapshot, "reasonCode");
  if (kind === "text") {
    const text = snapshotValue(snapshot, "text");
    return hasText && typeof text === "string" && !hasOptionId && !hasConfirmed && !hasCanonical && !hasReason
      ? { response: Object.freeze({ kind, text }), invalid: false }
      : { invalid: true };
  }
  if (kind === "single_choice") {
    const optionId = snapshotValue(snapshot, "optionId");
    return hasOptionId && typeof optionId === "string" && !hasText && !hasConfirmed && !hasCanonical && !hasReason
      ? { response: Object.freeze({ kind, optionId }), invalid: false }
      : { invalid: true };
  }
  if (kind === "confirmation") {
    if (!hasConfirmed || hasText || hasOptionId || hasCanonical || hasReason) {
      return { invalid: true };
    }
    return { rawConfirmed: snapshotValue(snapshot, "confirmed"), invalid: false };
  }
  if (kind === "allow" || kind === "later") {
    return !hasText && !hasOptionId && !hasConfirmed && !hasCanonical && !hasReason
      ? { response: Object.freeze({ kind }), invalid: false }
      : { invalid: true };
  }
  if (kind === "adjust") {
    if (!hasCanonical || hasText || hasOptionId || hasConfirmed || hasReason) {
      return { invalid: true };
    }
    const canonicalInput = copyCanonicalJson(snapshotValue(snapshot, "canonicalInput"));
    return canonicalInput !== undefined
      ? { response: Object.freeze({ kind, canonicalInput }), invalid: false }
      : { response: Object.freeze({ kind, canonicalInput: null }), invalidCanonical: true, invalid: false };
  }
  if (kind === "deny") {
    const reasonCode = snapshotValue(snapshot, "reasonCode");
    if (hasText || hasOptionId || hasConfirmed || hasCanonical || (hasReason && typeof reasonCode !== "string")) {
      return { invalid: true };
    }
    return {
      response: Object.freeze({ kind, ...(hasReason ? { reasonCode: reasonCode as string } : {}) }),
      invalid: false,
    };
  }
  return { invalid: true };
}

function decodeApprovalFacts(input: unknown): DecodedApprovalFactsV1 | undefined {
  const snapshot = readClosedDataObject(input, [], ["grantRef", "denialReceiptRef"]);
  if (!snapshot || snapshot.entries.length === 0) {
    return undefined;
  }
  const hasGrant = snapshotHas(snapshot, "grantRef");
  const grantRef = hasGrant ? copyExactRef(snapshotValue(snapshot, "grantRef"), "authorization-grant") : undefined;
  const hasDenial = snapshotHas(snapshot, "denialReceiptRef");
  const denialReceiptRef = hasDenial ? copyExactRef(snapshotValue(snapshot, "denialReceiptRef"), "denial-receipt") : undefined;
  if ((hasGrant && !grantRef) || (hasDenial && !denialReceiptRef) || (hasGrant && hasDenial)) {
    return undefined;
  }
  return Object.freeze({
    ...(grantRef ? { grantRef } : {}),
    ...(denialReceiptRef ? { denialReceiptRef } : {}),
  });
}

function decodePendingCommand(input: unknown): DecodedPendingCommandV1 | undefined {
  const snapshot = readClosedDataObject(
    input,
    ["kind"],
    ["pendingRef", "policyReceiptRef", "response", "approvalFacts", "reasonCode"],
  );
  if (!snapshot) {
    return undefined;
  }
  const kind = snapshotValue(snapshot, "kind");
  if (kind === "open-effect-approval") {
    const policyReceiptRef = snapshotHas(snapshot, "policyReceiptRef")
      ? copyExactRef(snapshotValue(snapshot, "policyReceiptRef"), "policy-receipt")
      : undefined;
    if (
      !policyReceiptRef ||
      snapshotHas(snapshot, "pendingRef") ||
      snapshotHas(snapshot, "response") ||
      snapshotHas(snapshot, "approvalFacts") ||
      snapshotHas(snapshot, "reasonCode")
    ) {
      return undefined;
    }
    return Object.freeze({ kind, policyReceiptRef });
  }
  if (kind === "respond") {
    const pendingRef = snapshotHas(snapshot, "pendingRef")
      ? copyExactRef(snapshotValue(snapshot, "pendingRef"), "pending")
      : undefined;
    if (
      !pendingRef ||
      !snapshotHas(snapshot, "response") ||
      snapshotHas(snapshot, "policyReceiptRef") ||
      snapshotHas(snapshot, "reasonCode")
    ) {
      return undefined;
    }
    const decodedResponse = decodeResponse(snapshotValue(snapshot, "response"));
    if (decodedResponse.invalid) {
      return undefined;
    }
    const hasFacts = snapshotHas(snapshot, "approvalFacts");
    const approvalFacts = hasFacts ? decodeApprovalFacts(snapshotValue(snapshot, "approvalFacts")) : undefined;
    if (hasFacts && !approvalFacts) {
      return undefined;
    }
    return Object.freeze({
      kind,
      pendingRef,
      ...(decodedResponse.response ? { response: decodedResponse.response } : {}),
      ...(decodedResponse.rawConfirmed !== undefined ? { rawConfirmed: decodedResponse.rawConfirmed } : {}),
      ...(decodedResponse.invalidCanonical ? { invalidCanonical: true as const } : {}),
      ...(approvalFacts ? { approvalFacts } : {}),
    });
  }
  if (kind === "cancel" || kind === "expire") {
    const pendingRef = snapshotHas(snapshot, "pendingRef")
      ? copyExactRef(snapshotValue(snapshot, "pendingRef"), "pending")
      : undefined;
    const hasReason = snapshotHas(snapshot, "reasonCode");
    const reasonCode = snapshotValue(snapshot, "reasonCode");
    if (
      !pendingRef ||
      snapshotHas(snapshot, "policyReceiptRef") ||
      snapshotHas(snapshot, "response") ||
      snapshotHas(snapshot, "approvalFacts") ||
      (kind === "expire" && hasReason) ||
      (hasReason && !isReasonCode(reasonCode))
    ) {
      return undefined;
    }
    return Object.freeze({
      kind,
      pendingRef,
      ...(hasReason ? { reasonCode: reasonCode as string } : {}),
    });
  }
  return undefined;
}

function decodeOuter(input: unknown): ClosedOuterV1 | undefined {
  const snapshot = readClosedDataObject(input, ["command"], ["record", "pendingCreate", "boundEffect"]);
  if (!snapshot) {
    return undefined;
  }
  const hasRecord = snapshotHas(snapshot, "record");
  const hasCreate = snapshotHas(snapshot, "pendingCreate");
  const boundEffectPresent = snapshotHas(snapshot, "boundEffect");
  if (hasRecord === hasCreate) {
    return undefined;
  }
  return Object.freeze({
    mode: hasCreate ? "create" as const : "transition" as const,
    recordUnknown: hasCreate ? snapshotValue(snapshot, "pendingCreate") : snapshotValue(snapshot, "record"),
    commandUnknown: snapshotValue(snapshot, "command"),
    boundEffectPresent,
    boundEffectUnknown: boundEffectPresent ? snapshotValue(snapshot, "boundEffect") : undefined,
  });
}

function responseFamily(command: DecodedPendingCommandV1): string | undefined {
  if (command.kind !== "respond") {
    return undefined;
  }
  if (command.response) {
    return command.response.kind;
  }
  if (command.rawConfirmed !== undefined) {
    return "confirmation";
  }
  return undefined;
}

function kindCompatible(kind: PendingKindV1, family: string): boolean {
  if (kind === "text") {
    return family === "text";
  }
  if (kind === "single_choice") {
    return family === "single_choice";
  }
  if (kind === "confirmation") {
    return family === "confirmation";
  }
  return family === "allow" || family === "adjust" || family === "deny" || family === "later";
}

function validateResponse(
  record: PendingRecordV1,
  command: DecodedPendingCommandV1,
): HitlDomainResultV1<AcceptedPendingResponseV1> | undefined {
  if (command.kind !== "respond") {
    return undefined;
  }
  if (command.invalidCanonical || (command.approvalFacts && record.kind !== "effect_approval")) {
    return errorResult("PENDING_RESPONSE_INVALID");
  }
  if (command.response?.kind === "text") {
    if (record.textMaxUtf8Bytes === undefined || hasUnpairedSurrogate(command.response.text) || command.response.text.includes("\u0000")) {
      return errorResult("PENDING_RESPONSE_INVALID");
    }
    if (utf8Bytes(command.response.text) > record.textMaxUtf8Bytes) {
      return errorResult("PENDING_RESPONSE_INVALID");
    }
    return okResult(Object.freeze({ kind: "text" as const, text: command.response.text }));
  }
  if (command.response?.kind === "single_choice") {
    const optionId = command.response.optionId;
    const option = record.options?.find((candidate) => candidate.id === optionId);
    if (!option) {
      return errorResult("PENDING_RESPONSE_INVALID");
    }
    return okResult(Object.freeze({
      kind: "single_choice" as const,
      optionId: option.id,
      selectedValue: option.value,
    }));
  }
  if (command.rawConfirmed !== undefined) {
    if (typeof command.rawConfirmed !== "boolean") {
      return errorResult("PENDING_RESPONSE_INVALID");
    }
    return okResult(Object.freeze({ kind: "confirmation" as const, confirmed: command.rawConfirmed }));
  }
  if (command.response?.kind === "allow") {
    if (!command.approvalFacts?.grantRef || command.approvalFacts.denialReceiptRef) {
      return errorResult("PENDING_RESPONSE_INVALID");
    }
    return okResult(Object.freeze({ kind: "allow" as const }));
  }
  if (command.response?.kind === "adjust") {
    if (command.approvalFacts || command.response.canonicalInput === undefined) {
      return errorResult("PENDING_RESPONSE_INVALID");
    }
    const canonicalInput = copyCanonicalJson(command.response.canonicalInput);
    if (canonicalInput === undefined) {
      return errorResult("PENDING_RESPONSE_INVALID");
    }
    return okResult(Object.freeze({ kind: "adjust" as const, canonicalInput }));
  }
  if (command.response?.kind === "deny") {
    if (command.approvalFacts?.grantRef) {
      return errorResult("PENDING_RESPONSE_INVALID");
    }
    if (command.response.reasonCode !== undefined && !isReasonCode(command.response.reasonCode)) {
      return errorResult("PENDING_RESPONSE_INVALID");
    }
    return okResult(Object.freeze({
      kind: "deny" as const,
      ...(command.response.reasonCode !== undefined ? { reasonCode: command.response.reasonCode } : {}),
    }));
  }
  if (command.response?.kind === "later") {
    if (command.approvalFacts) {
      return errorResult("PENDING_RESPONSE_INVALID");
    }
    return okResult(Object.freeze({ kind: "later" as const }));
  }
  return errorResult("PENDING_RESPONSE_INVALID");
}

function issuanceMatches(pending: PendingRecordV1, effect: EffectRecordV1): boolean {
  if (!pending.effectRef || !sameRef(pending.effectRef, effect.ref)) {
    return false;
  }
  if (!sameRef(pending.sessionRef, effect.sessionRef) || !sameRef(pending.operationRef, effect.operationRef)) {
    return false;
  }
  if (!effect.approvalPendingRef) {
    return false;
  }
  return effect.approvalPendingRef.kind === "pending" &&
    effect.approvalPendingRef.id === pending.ref.id &&
    effect.approvalPendingRef.revision === 1;
}

function decodeBoundEffect(present: boolean, value: unknown): HitlDomainResultV1<EffectRecordV1> | undefined {
  if (!present) {
    return undefined;
  }
  const decoded = decodeEffectRecordV1(value);
  if (decoded.status !== "ok") {
    return errorResult("EFFECT_INVALID");
  }
  return decoded;
}

function linkedMutation(
  effect: EffectRecordV1,
  command: unknown,
): HitlDomainResultV1<EffectTransitionProposalV1> {
  return proposePendingBoundEffectTransitionV1({
    record: effect,
    command,
  });
}

function wrapLinked(
  pending: PendingRecordV1,
  afterPending: PendingRecordV1,
  acceptedResponse: AcceptedPendingResponseV1 | undefined,
  linked: HitlDomainResultV1<EffectTransitionProposalV1>,
): HitlDomainResultV1<PendingTransitionProposalV1 | PendingCreationProposalV1> {
  if (linked.status !== "ok") {
    return linked;
  }
  if (!sameRef(afterPending.effectRef ?? pending.effectRef ?? linked.value.afterEffect.ref, linked.value.afterEffect.ref)) {
    return errorResult("PENDING_EFFECT_MISMATCH");
  }
  return okResult({
    proposalKind: "pending-transition" as const,
    beforePendingRef: cloneRef(pending.ref),
    afterPending,
    ...(acceptedResponse ? { acceptedResponse } : {}),
    effectMutation: Object.freeze({
      beforeEffectRef: cloneRef(linked.value.beforeEffectRef),
      afterEffect: linked.value.afterEffect,
    }),
  });
}

export function decodePendingRecordV1(input: unknown): HitlDomainResultV1<PendingRecordV1> {
  try {
    const record = copyPendingRecord(input);
    return record ? okResult(record) : errorResult("PENDING_INVALID");
  } catch {
    return errorResult("PENDING_INVALID");
  }
}

export function projectPendingSnapshotV1(input: unknown): HitlDomainResultV1<PendingSnapshotV1> {
  try {
    const record = copyPendingRecord(input);
    return record ? okResult(projectRecord(record)) : errorResult("PENDING_INVALID");
  } catch {
    return errorResult("PENDING_INVALID");
  }
}

export function proposePendingTransitionV1(
  input: unknown,
): HitlDomainResultV1<PendingTransitionProposalV1 | PendingCreationProposalV1> {
  try {
    const outer = decodeOuter(input);
    if (!outer) {
      return errorResult("PENDING_INVALID");
    }
    const record = copyPendingRecord(outer.recordUnknown);
    const command = decodePendingCommand(outer.commandUnknown);
    if (!record || !command) {
      return errorResult("PENDING_INVALID");
    }
    if (outer.mode === "create") {
      if (
        command.kind !== "open-effect-approval" ||
        record.state !== "open" ||
        record.kind !== "effect_approval" ||
        record.ref.revision !== 1 ||
        !record.effectRef ||
        !command.policyReceiptRef
      ) {
        return errorResult("PENDING_INVALID");
      }
      const bound = decodeBoundEffect(outer.boundEffectPresent, outer.boundEffectUnknown);
      if (bound && bound.status !== "ok") {
        return bound;
      }
      if (!bound || bound.status !== "ok") {
        return errorResult("PENDING_EFFECT_MISMATCH");
      }
      const effect = bound.value;
      const nextEffectRevision = nextRevision(effect.ref.revision);
      if (
        effect.state !== "prepared" ||
        !sameRef(record.sessionRef, effect.sessionRef) ||
        !sameRef(record.operationRef, effect.operationRef) ||
        record.effectRef.id !== effect.ref.id ||
        nextEffectRevision === undefined ||
        record.effectRef.revision !== nextEffectRevision
      ) {
        return errorResult("PENDING_EFFECT_MISMATCH");
      }
      const linked = linkedMutation(effect, {
        kind: "request-approval",
        policyReceiptRef: command.policyReceiptRef,
        pendingRef: cloneRef(record.ref),
        sessionRef: cloneRef(record.sessionRef),
        operationRef: cloneRef(record.operationRef),
        expectedAfterEffectRef: cloneRef(record.effectRef),
      });
      if (linked.status !== "ok") {
        return linked;
      }
      return okResult({
        pendingCreate: clonePending(record, "open", 1, linked.value.afterEffect.ref),
        beforeEffectRef: cloneRef(linked.value.beforeEffectRef),
        afterEffect: linked.value.afterEffect,
      });
    }

    if (command.kind === "open-effect-approval" || !command.pendingRef) {
      return errorResult("PENDING_INVALID");
    }
    if (command.pendingRef.id !== record.ref.id) {
      return errorResult("PENDING_NOT_FOUND");
    }
    if (command.pendingRef.revision !== record.ref.revision) {
      return staleResult("PENDING_STALE_REVISION", record.ref.revision);
    }
    if (record.state !== "open") {
      return errorResult("PENDING_NOT_OPEN");
    }

    if (command.kind === "respond") {
      const family = responseFamily(command);
      if (!family) {
        return errorResult("PENDING_INVALID");
      }
      if (!kindCompatible(record.kind, family)) {
        return errorResult("PENDING_KIND_MISMATCH");
      }
      const accepted = validateResponse(record, command);
      if (!accepted) {
        return errorResult("PENDING_RESPONSE_INVALID");
      }
      if (accepted.status !== "ok") {
        return accepted;
      }

      const bound = decodeBoundEffect(outer.boundEffectPresent, outer.boundEffectUnknown);
      if (bound && bound.status !== "ok") {
        return bound;
      }
      if (record.kind !== "effect_approval") {
        if (bound) {
          return errorResult("PENDING_EFFECT_MISMATCH");
        }
        const revision = nextRevision(record.ref.revision);
        if (revision === undefined) {
          return errorResult("PENDING_REVISION_EXHAUSTED");
        }
        return okResult({
          proposalKind: "pending-transition" as const,
          beforePendingRef: cloneRef(record.ref),
          afterPending: clonePending(record, "resolved", revision),
          acceptedResponse: accepted.value,
        });
      }
      if (!bound || bound.status !== "ok" || bound.value.state !== "awaiting-approval" || !issuanceMatches(record, bound.value)) {
        return errorResult("PENDING_EFFECT_MISMATCH");
      }
      const effect = bound.value;
      if (accepted.value.kind === "later") {
        const revision = nextRevision(record.ref.revision);
        if (revision === undefined) {
          return errorResult("PENDING_REVISION_EXHAUSTED");
        }
        return okResult({
          proposalKind: "pending-transition" as const,
          beforePendingRef: cloneRef(record.ref),
          afterPending: clonePending(record, "open", revision, record.effectRef),
          acceptedResponse: accepted.value,
        });
      }
      if (accepted.value.kind === "adjust") {
        const pendingRevision = nextRevision(record.ref.revision);
        const effectRevision = nextRevision(effect.ref.revision);
        if (pendingRevision === undefined) {
          return errorResult("PENDING_REVISION_EXHAUSTED");
        }
        if (effectRevision === undefined) {
          return errorResult("EFFECT_REVISION_EXHAUSTED");
        }
        return okResult({
          proposalKind: "adjustment-intent" as const,
          beforePendingRef: cloneRef(record.ref),
          afterPending: clonePending(
            record,
            "resolved",
            pendingRevision,
            Object.freeze({ kind: "effect" as const, id: effect.ref.id, revision: effectRevision }),
          ),
          acceptedResponse: accepted.value,
          adjustmentIntent: Object.freeze({ beforeEffectRef: cloneRef(effect.ref) }),
        });
      }
      const pendingRevision = nextRevision(record.ref.revision);
      if (pendingRevision === undefined) {
        return errorResult("PENDING_REVISION_EXHAUSTED");
      }
      if (accepted.value.kind === "allow") {
        const grantRef = command.approvalFacts?.grantRef;
        if (!grantRef) {
          return errorResult("PENDING_RESPONSE_INVALID");
        }
        const linked = linkedMutation(effect, { kind: "authorize-by-approval", grantRef: cloneRef(grantRef) });
        if (linked.status !== "ok") {
          return linked;
        }
        return wrapLinked(
          record,
          clonePending(record, "resolved", pendingRevision, linked.value.afterEffect.ref),
          accepted.value,
          linked,
        );
      }
      const linked = linkedMutation(effect, {
        kind: "deny",
        ...(accepted.value.kind === "deny" && accepted.value.reasonCode !== undefined
          ? { reasonCode: accepted.value.reasonCode }
          : {}),
        ...(command.approvalFacts?.denialReceiptRef
          ? { denialReceiptRef: cloneRef(command.approvalFacts.denialReceiptRef) }
          : {}),
      });
      if (linked.status !== "ok") {
        return linked;
      }
      return wrapLinked(
        record,
        clonePending(record, "resolved", pendingRevision, linked.value.afterEffect.ref),
        accepted.value,
        linked,
      );
    }

    const bound = decodeBoundEffect(outer.boundEffectPresent, outer.boundEffectUnknown);
    if (bound && bound.status !== "ok") {
      return bound;
    }
    if (record.kind !== "effect_approval") {
      if (bound) {
        return errorResult("PENDING_EFFECT_MISMATCH");
      }
      const revision = nextRevision(record.ref.revision);
      if (revision === undefined) {
        return errorResult("PENDING_REVISION_EXHAUSTED");
      }
      return okResult({
        proposalKind: "pending-transition" as const,
        beforePendingRef: cloneRef(record.ref),
        afterPending: clonePending(record, command.kind === "cancel" ? "cancelled" : "expired", revision),
      });
    }
    if (!bound || bound.status !== "ok" || bound.value.state !== "awaiting-approval" || !issuanceMatches(record, bound.value)) {
      return errorResult("PENDING_EFFECT_MISMATCH");
    }
    const pendingRevision = nextRevision(record.ref.revision);
    if (pendingRevision === undefined) {
      return errorResult("PENDING_REVISION_EXHAUSTED");
    }
    const linked = linkedMutation(
      bound.value,
      command.kind === "cancel"
        ? { kind: "cancel", ...(command.reasonCode !== undefined ? { reasonCode: command.reasonCode } : {}) }
        : { kind: "expire" },
    );
    if (linked.status !== "ok") {
      return linked;
    }
    return wrapLinked(
      record,
      clonePending(
        record,
        command.kind === "cancel" ? "cancelled" : "expired",
        pendingRevision,
        linked.value.afterEffect.ref,
      ),
      undefined,
      linked,
    );
  } catch {
    return errorResult("PENDING_INVALID");
  }
}
