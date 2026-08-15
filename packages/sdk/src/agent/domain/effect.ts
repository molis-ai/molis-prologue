import type { ExactRef } from "../../kernel/identity.js";
import { validateExactRef } from "../../kernel/admin/exact-ref.js";

export type EffectAuthorizationSourceV1 = "policy" | "approval";

export type EffectCapabilityV1 =
  | Readonly<{ readonly kind: "path"; readonly operation: "read" | "list" | "search" | "create" | "write" | "delete" }>
  | Readonly<{ readonly kind: "process"; readonly operation: "execute" }>
  | Readonly<{ readonly kind: "network"; readonly operation: "connect" }>
  | Readonly<{ readonly kind: "tool"; readonly operation: "invoke" }>;

export type EffectImplementationKindV1 =
  | "tool"
  | "mcp-tool"
  | "hook"
  | "artifact-driver"
  | "data-source-driver"
  | "command"
  | "script";

export type EffectClassV1 =
  | "safe_read"
  | "mutating_local"
  | "mutating_external"
  | "user_visible_effect"
  | "unknown";

export type EffectStateV1 =
  | "prepared"
  | "awaiting-approval"
  | "authorized"
  | "dispatching"
  | "succeeded"
  | "failed"
  | "denied"
  | "cancelled"
  | "reconciliation-required";

export interface EffectRecordV1 {
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"effect">;
  readonly sessionRef: ExactRef<"session">;
  readonly operationRef: ExactRef<"operation">;
  readonly capability: EffectCapabilityV1;
  readonly implementationRef: ExactRef<EffectImplementationKindV1>;
  readonly effectClass: EffectClassV1;
  readonly state: EffectStateV1;
  readonly inputHash: `sha256:${string}`;
  readonly expiresAt?: string;
  readonly permissionSnapshotRef: ExactRef<"permission-snapshot">;
  readonly policyReceiptRef?: ExactRef<"policy-receipt">;
  readonly approvalPendingRef?: ExactRef<"pending">;
  readonly authorizationSource?: EffectAuthorizationSourceV1;
  readonly grantRef?: ExactRef<"authorization-grant">;
  readonly fenceRef?: ExactRef<"dispatch-fence">;
  readonly terminalReceiptRef?: ExactRef<"effect-receipt">;
  readonly denialReceiptRef?: ExactRef<"denial-receipt">;
  readonly denialReasonCode?: string;
}

export interface EffectSnapshotV1 {
  readonly ref: ExactRef<"effect">;
  readonly sessionRef: ExactRef<"session">;
  readonly operationRef: ExactRef<"operation">;
  readonly capability: EffectCapabilityV1;
  readonly implementationRef: ExactRef<EffectImplementationKindV1>;
  readonly effectClass: EffectClassV1;
  readonly state: EffectStateV1;
  readonly inputHash: string;
  readonly permissionSnapshotRef: ExactRef<"permission-snapshot">;
  readonly policyReceiptRef?: ExactRef<"policy-receipt">;
  readonly approvalPendingRef?: ExactRef<"pending">;
  readonly grantRef?: ExactRef<"authorization-grant">;
  readonly fenceRef?: ExactRef<"dispatch-fence">;
  readonly terminalReceiptRef?: ExactRef<"effect-receipt">;
  readonly revision: number;
}

export interface EffectTransitionProposalV1 {
  readonly beforeEffectRef: ExactRef<"effect">;
  readonly afterEffect: EffectRecordV1;
}

export type HitlDomainErrorCodeV1 =
  | "PENDING_INVALID"
  | "PENDING_NOT_FOUND"
  | "PENDING_STALE_REVISION"
  | "PENDING_NOT_OPEN"
  | "PENDING_KIND_MISMATCH"
  | "PENDING_RESPONSE_INVALID"
  | "PENDING_EFFECT_MISMATCH"
  | "PENDING_REVISION_EXHAUSTED"
  | "EFFECT_INVALID"
  | "EFFECT_NOT_FOUND"
  | "EFFECT_STALE_REVISION"
  | "EFFECT_INVALID_TRANSITION"
  | "EFFECT_REVISION_EXHAUSTED";

export type HitlDomainResultV1<T> =
  | Readonly<{ readonly status: "ok"; readonly value: T }>
  | Readonly<{
    readonly status: "error";
    readonly code: Exclude<HitlDomainErrorCodeV1, "PENDING_STALE_REVISION" | "EFFECT_STALE_REVISION">;
  }>
  | Readonly<{
    readonly status: "error";
    readonly code: "PENDING_STALE_REVISION" | "EFFECT_STALE_REVISION";
    readonly currentRevision: number;
  }>;

type ClosedDataSnapshot = Readonly<{
  readonly entries: readonly Readonly<{ readonly key: string; readonly value: unknown }>[];
}>;

type EffectCommandKindV1 =
  | "authorize-by-policy"
  | "deny"
  | "cancel"
  | "commit-adjusted-prepared"
  | "begin-dispatch"
  | "settle-succeeded"
  | "settle-failed"
  | "require-reconciliation"
  | "reconcile-succeeded"
  | "reconcile-failed"
  | "keep-reconciliation"
  | "request-approval"
  | "authorize-by-approval"
  | "expire";

type EffectAccessV1 = "standalone" | "linked";

type DecodedEffectCommandV1 = Readonly<{
  readonly kind: EffectCommandKindV1;
  readonly effectRef?: ExactRef<"effect">;
  readonly policyReceiptRef?: ExactRef<"policy-receipt">;
  readonly grantRef?: ExactRef<"authorization-grant">;
  readonly fenceRef?: ExactRef<"dispatch-fence">;
  readonly effectReceiptRef?: ExactRef<"effect-receipt">;
  readonly denialReceiptRef?: ExactRef<"denial-receipt">;
  readonly inputHash?: `sha256:${string}`;
  readonly reasonCode?: string;
  readonly pendingRef?: ExactRef<"pending">;
  readonly sessionRef?: ExactRef<"session">;
  readonly operationRef?: ExactRef<"operation">;
  readonly expectedAfterEffectRef?: ExactRef<"effect">;
}>;

type EffectEdgeV1 = Readonly<{
  readonly before: EffectStateV1;
  readonly command: EffectCommandKindV1;
  readonly access: EffectAccessV1;
  readonly after: EffectStateV1 | "no-change";
}>;

const TEXT_ENCODER = new TextEncoder();
const MAX_REVISION = 2_147_483_647;
const INPUT_HASH_PATTERN = /^sha256:[a-f0-9]{64}$/;
const REASON_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const EXPIRES_AT_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

const EFFECT_REQUIRED = Object.freeze([
  "schemaVersion",
  "ref",
  "sessionRef",
  "operationRef",
  "capability",
  "implementationRef",
  "effectClass",
  "state",
  "inputHash",
  "permissionSnapshotRef",
] as const);

const EFFECT_OPTIONAL = Object.freeze([
  "expiresAt",
  "policyReceiptRef",
  "approvalPendingRef",
  "authorizationSource",
  "grantRef",
  "fenceRef",
  "terminalReceiptRef",
  "denialReceiptRef",
  "denialReasonCode",
] as const);

const EFFECT_EDGES: readonly EffectEdgeV1[] = Object.freeze([
  Object.freeze({ before: "prepared", command: "request-approval", access: "linked", after: "awaiting-approval" }),
  Object.freeze({ before: "prepared", command: "authorize-by-policy", access: "standalone", after: "authorized" }),
  Object.freeze({ before: "prepared", command: "deny", access: "standalone", after: "denied" }),
  Object.freeze({ before: "prepared", command: "cancel", access: "standalone", after: "cancelled" }),
  Object.freeze({ before: "prepared", command: "commit-adjusted-prepared", access: "standalone", after: "prepared" }),
  Object.freeze({ before: "authorized", command: "cancel", access: "standalone", after: "cancelled" }),
  Object.freeze({ before: "authorized", command: "commit-adjusted-prepared", access: "standalone", after: "prepared" }),
  Object.freeze({ before: "authorized", command: "begin-dispatch", access: "standalone", after: "dispatching" }),
  Object.freeze({ before: "awaiting-approval", command: "deny", access: "linked", after: "denied" }),
  Object.freeze({ before: "awaiting-approval", command: "expire", access: "linked", after: "denied" }),
  Object.freeze({ before: "awaiting-approval", command: "cancel", access: "linked", after: "cancelled" }),
  Object.freeze({
    before: "awaiting-approval",
    command: "authorize-by-approval",
    access: "linked",
    after: "authorized",
  }),
  Object.freeze({
    before: "awaiting-approval",
    command: "commit-adjusted-prepared",
    access: "standalone",
    after: "prepared",
  }),
  Object.freeze({ before: "dispatching", command: "settle-succeeded", access: "standalone", after: "succeeded" }),
  Object.freeze({ before: "dispatching", command: "settle-failed", access: "standalone", after: "failed" }),
  Object.freeze({
    before: "dispatching",
    command: "require-reconciliation",
    access: "standalone",
    after: "reconciliation-required",
  }),
  Object.freeze({
    before: "reconciliation-required",
    command: "reconcile-succeeded",
    access: "standalone",
    after: "succeeded",
  }),
  Object.freeze({
    before: "reconciliation-required",
    command: "reconcile-failed",
    access: "standalone",
    after: "failed",
  }),
  Object.freeze({
    before: "reconciliation-required",
    command: "keep-reconciliation",
    access: "standalone",
    after: "no-change",
  }),
]);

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

function isInputHash(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && INPUT_HASH_PATTERN.test(value);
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

function isImplementationKind(value: unknown): value is EffectImplementationKindV1 {
  return value === "tool" ||
    value === "mcp-tool" ||
    value === "hook" ||
    value === "artifact-driver" ||
    value === "data-source-driver" ||
    value === "command" ||
    value === "script";
}

function isEffectClass(value: unknown): value is EffectClassV1 {
  return value === "safe_read" ||
    value === "mutating_local" ||
    value === "mutating_external" ||
    value === "user_visible_effect" ||
    value === "unknown";
}

function isEffectState(value: unknown): value is EffectStateV1 {
  return value === "prepared" ||
    value === "awaiting-approval" ||
    value === "authorized" ||
    value === "dispatching" ||
    value === "succeeded" ||
    value === "failed" ||
    value === "denied" ||
    value === "cancelled" ||
    value === "reconciliation-required";
}

function copyCapability(input: unknown): EffectCapabilityV1 | undefined {
  const snapshot = readClosedDataObject(input, ["kind", "operation"]);
  if (!snapshot) {
    return undefined;
  }
  const kind = snapshotValue(snapshot, "kind");
  const operation = snapshotValue(snapshot, "operation");
  if (kind === "path") {
    if (
      operation !== "read" &&
      operation !== "list" &&
      operation !== "search" &&
      operation !== "create" &&
      operation !== "write" &&
      operation !== "delete"
    ) {
      return undefined;
    }
    return Object.freeze({ kind, operation });
  }
  if (kind === "process" && operation === "execute") {
    return Object.freeze({ kind, operation });
  }
  if (kind === "network" && operation === "connect") {
    return Object.freeze({ kind, operation });
  }
  if (kind === "tool" && operation === "invoke") {
    return Object.freeze({ kind, operation });
  }
  return undefined;
}

function copyImplementationRef(input: unknown): ExactRef<EffectImplementationKindV1> | undefined {
  const snapshot = readClosedDataObject(input, ["kind", "id", "revision"]);
  if (!snapshot) {
    return undefined;
  }
  const kind = snapshotValue(snapshot, "kind");
  if (!isImplementationKind(kind)) {
    return undefined;
  }
  try {
    return validateExactRef(
      Object.freeze({
        kind,
        id: snapshotValue(snapshot, "id"),
        revision: snapshotValue(snapshot, "revision"),
      }),
      kind,
    );
  } catch {
    return undefined;
  }
}

function copyExpiresAt(input: unknown): string | undefined {
  return isCanonicalUtc(input) ? input : undefined;
}

function authorizationRetained(record: EffectRecordV1): boolean {
  if (record.policyReceiptRef === undefined || record.authorizationSource === undefined) {
    return false;
  }
  if (record.authorizationSource === "approval") {
    return record.approvalPendingRef !== undefined && record.grantRef !== undefined;
  }
  return record.authorizationSource === "policy" && record.grantRef === undefined && record.approvalPendingRef === undefined;
}

function effectFieldInvariant(record: EffectRecordV1): boolean {
  const hasPolicy = record.policyReceiptRef !== undefined;
  const hasApproval = record.approvalPendingRef !== undefined;
  const hasSource = record.authorizationSource !== undefined;
  const hasGrant = record.grantRef !== undefined;
  const hasFence = record.fenceRef !== undefined;
  const hasTerminal = record.terminalReceiptRef !== undefined;
  const hasDenialReceipt = record.denialReceiptRef !== undefined;
  const hasDenialReason = record.denialReasonCode !== undefined;

  if (record.state === "prepared") {
    return !hasPolicy && !hasApproval && !hasSource && !hasGrant && !hasFence &&
      !hasTerminal && !hasDenialReceipt && !hasDenialReason;
  }
  if (record.state === "awaiting-approval") {
    return hasPolicy && hasApproval && !hasSource && !hasGrant && !hasFence &&
      !hasTerminal && !hasDenialReceipt && !hasDenialReason;
  }
  if (record.state === "authorized") {
    return authorizationRetained(record) && !hasFence && !hasTerminal && !hasDenialReceipt && !hasDenialReason;
  }
  if (record.state === "dispatching") {
    return authorizationRetained(record) && hasFence && !hasTerminal && !hasDenialReceipt && !hasDenialReason;
  }
  if (record.state === "succeeded" || record.state === "failed") {
    return authorizationRetained(record) && hasFence && hasTerminal && !hasDenialReceipt && !hasDenialReason;
  }
  if (record.state === "reconciliation-required") {
    return authorizationRetained(record) && hasFence && !hasTerminal && !hasDenialReceipt && !hasDenialReason;
  }
  if (record.state === "denied") {
    const noLineage = !hasPolicy && !hasApproval && !hasSource && !hasGrant;
    const awaitingLineage = hasPolicy && hasApproval && !hasSource && !hasGrant;
    return (noLineage || awaitingLineage) && !hasFence && !hasTerminal;
  }
  if (record.state === "cancelled") {
    const noLineage = !hasPolicy && !hasApproval && !hasSource && !hasGrant;
    const awaitingLineage = hasPolicy && hasApproval && !hasSource && !hasGrant;
    const policyAuthorization =
      hasPolicy &&
      !hasApproval &&
      hasSource &&
      record.authorizationSource === "policy" &&
      !hasGrant;
    const approvalAuthorization =
      hasPolicy &&
      hasApproval &&
      hasSource &&
      record.authorizationSource === "approval" &&
      hasGrant;
    return (
      (noLineage || awaitingLineage || policyAuthorization || approvalAuthorization) &&
      !hasFence &&
      !hasTerminal &&
      !hasDenialReceipt &&
      !hasDenialReason
    );
  }
  return false;
}

function copyEffectRecord(input: unknown): EffectRecordV1 | undefined {
  const snapshot = readClosedDataObject(input, EFFECT_REQUIRED, EFFECT_OPTIONAL);
  if (!snapshot) {
    return undefined;
  }
  const schemaVersion = snapshotValue(snapshot, "schemaVersion");
  const ref = copyExactRef(snapshotValue(snapshot, "ref"), "effect");
  const sessionRef = copyExactRef(snapshotValue(snapshot, "sessionRef"), "session");
  const operationRef = copyExactRef(snapshotValue(snapshot, "operationRef"), "operation");
  const capability = copyCapability(snapshotValue(snapshot, "capability"));
  const implementationRef = copyImplementationRef(snapshotValue(snapshot, "implementationRef"));
  const effectClass = snapshotValue(snapshot, "effectClass");
  const state = snapshotValue(snapshot, "state");
  const inputHash = snapshotValue(snapshot, "inputHash");
  const permissionSnapshotRef = copyExactRef(snapshotValue(snapshot, "permissionSnapshotRef"), "permission-snapshot");
  if (
    schemaVersion !== 1 ||
    !ref ||
    !sessionRef ||
    !operationRef ||
    !capability ||
    !implementationRef ||
    !isEffectClass(effectClass) ||
    !isEffectState(state) ||
    !isInputHash(inputHash) ||
    !permissionSnapshotRef
  ) {
    return undefined;
  }

  const hasExpiresAt = snapshotHas(snapshot, "expiresAt");
  const expiresAt = hasExpiresAt ? copyExpiresAt(snapshotValue(snapshot, "expiresAt")) : undefined;
  const hasPolicy = snapshotHas(snapshot, "policyReceiptRef");
  const policyReceiptRef = hasPolicy ? copyExactRef(snapshotValue(snapshot, "policyReceiptRef"), "policy-receipt") : undefined;
  const hasApproval = snapshotHas(snapshot, "approvalPendingRef");
  const approvalPendingRef = hasApproval ? copyExactRef(snapshotValue(snapshot, "approvalPendingRef"), "pending") : undefined;
  const hasSource = snapshotHas(snapshot, "authorizationSource");
  const authorizationSource = snapshotValue(snapshot, "authorizationSource");
  const hasGrant = snapshotHas(snapshot, "grantRef");
  const grantRef = hasGrant ? copyExactRef(snapshotValue(snapshot, "grantRef"), "authorization-grant") : undefined;
  const hasFence = snapshotHas(snapshot, "fenceRef");
  const fenceRef = hasFence ? copyExactRef(snapshotValue(snapshot, "fenceRef"), "dispatch-fence") : undefined;
  const hasTerminal = snapshotHas(snapshot, "terminalReceiptRef");
  const terminalReceiptRef = hasTerminal ? copyExactRef(snapshotValue(snapshot, "terminalReceiptRef"), "effect-receipt") : undefined;
  const hasDenialReceipt = snapshotHas(snapshot, "denialReceiptRef");
  const denialReceiptRef = hasDenialReceipt
    ? copyExactRef(snapshotValue(snapshot, "denialReceiptRef"), "denial-receipt")
    : undefined;
  const hasDenialReason = snapshotHas(snapshot, "denialReasonCode");
  const denialReasonCode = snapshotValue(snapshot, "denialReasonCode");
  if (
    (hasExpiresAt && expiresAt === undefined) ||
    (hasPolicy && !policyReceiptRef) ||
    (hasApproval && !approvalPendingRef) ||
    (hasSource && authorizationSource !== "policy" && authorizationSource !== "approval") ||
    (hasGrant && !grantRef) ||
    (hasFence && !fenceRef) ||
    (hasTerminal && !terminalReceiptRef) ||
    (hasDenialReceipt && !denialReceiptRef) ||
    (hasDenialReason && !isReasonCode(denialReasonCode))
  ) {
    return undefined;
  }

  const record: EffectRecordV1 = Object.freeze({
    schemaVersion: 1 as const,
    ref,
    sessionRef,
    operationRef,
    capability,
    implementationRef,
    effectClass,
    state,
    inputHash,
    permissionSnapshotRef,
    ...(expiresAt !== undefined ? { expiresAt } : {}),
    ...(policyReceiptRef ? { policyReceiptRef } : {}),
    ...(approvalPendingRef ? { approvalPendingRef } : {}),
    ...(hasSource ? { authorizationSource: authorizationSource as EffectAuthorizationSourceV1 } : {}),
    ...(grantRef ? { grantRef } : {}),
    ...(fenceRef ? { fenceRef } : {}),
    ...(terminalReceiptRef ? { terminalReceiptRef } : {}),
    ...(denialReceiptRef ? { denialReceiptRef } : {}),
    ...(hasDenialReason ? { denialReasonCode: denialReasonCode as string } : {}),
  });
  return effectFieldInvariant(record) ? record : undefined;
}

function projectRecord(record: EffectRecordV1): EffectSnapshotV1 {
  return Object.freeze({
    ref: cloneRef(record.ref),
    sessionRef: cloneRef(record.sessionRef),
    operationRef: cloneRef(record.operationRef),
    capability: Object.freeze({ kind: record.capability.kind, operation: record.capability.operation }) as EffectCapabilityV1,
    implementationRef: cloneRef(record.implementationRef),
    effectClass: record.effectClass,
    state: record.state,
    inputHash: record.inputHash,
    permissionSnapshotRef: cloneRef(record.permissionSnapshotRef),
    ...(record.policyReceiptRef ? { policyReceiptRef: cloneRef(record.policyReceiptRef) } : {}),
    ...(record.approvalPendingRef ? { approvalPendingRef: cloneRef(record.approvalPendingRef) } : {}),
    ...(record.grantRef ? { grantRef: cloneRef(record.grantRef) } : {}),
    ...(record.fenceRef ? { fenceRef: cloneRef(record.fenceRef) } : {}),
    ...(record.terminalReceiptRef ? { terminalReceiptRef: cloneRef(record.terminalReceiptRef) } : {}),
    revision: record.ref.revision,
  });
}

function cloneIdentity(
  record: EffectRecordV1,
  revision: number,
  inputHash: `sha256:${string}`,
): Pick<
  EffectRecordV1,
  | "schemaVersion"
  | "ref"
  | "sessionRef"
  | "operationRef"
  | "capability"
  | "implementationRef"
  | "effectClass"
  | "inputHash"
  | "permissionSnapshotRef"
  | "expiresAt"
> {
  return Object.freeze({
    schemaVersion: 1 as const,
    ref: Object.freeze({ kind: "effect" as const, id: record.ref.id, revision }),
    sessionRef: cloneRef(record.sessionRef),
    operationRef: cloneRef(record.operationRef),
    capability: Object.freeze({ kind: record.capability.kind, operation: record.capability.operation }) as EffectCapabilityV1,
    implementationRef: cloneRef(record.implementationRef),
    effectClass: record.effectClass,
    inputHash,
    permissionSnapshotRef: cloneRef(record.permissionSnapshotRef),
    ...(record.expiresAt !== undefined ? { expiresAt: record.expiresAt } : {}),
  });
}

function withAuthorization(record: EffectRecordV1): Pick<
  EffectRecordV1,
  "policyReceiptRef" | "approvalPendingRef" | "authorizationSource" | "grantRef"
> {
  return Object.freeze({
    ...(record.policyReceiptRef ? { policyReceiptRef: cloneRef(record.policyReceiptRef) } : {}),
    ...(record.approvalPendingRef ? { approvalPendingRef: cloneRef(record.approvalPendingRef) } : {}),
    ...(record.authorizationSource ? { authorizationSource: record.authorizationSource } : {}),
    ...(record.grantRef ? { grantRef: cloneRef(record.grantRef) } : {}),
  });
}

function buildAfterRecord(
  record: EffectRecordV1,
  command: DecodedEffectCommandV1,
  edge: EffectEdgeV1,
  revision: number,
): EffectRecordV1 | undefined {
  const identity = cloneIdentity(
    record,
    revision,
    command.kind === "commit-adjusted-prepared" && command.inputHash ? command.inputHash : record.inputHash,
  );

  if (edge.after === "prepared") {
    return Object.freeze({ ...identity, state: "prepared" as const });
  }
  if (edge.after === "awaiting-approval") {
    if (!command.policyReceiptRef || !command.pendingRef) {
      return undefined;
    }
    return Object.freeze({
      ...identity,
      state: "awaiting-approval" as const,
      policyReceiptRef: cloneRef(command.policyReceiptRef),
      approvalPendingRef: cloneRef(command.pendingRef),
    });
  }
  if (edge.after === "authorized") {
    if (command.kind === "authorize-by-policy") {
      if (!command.policyReceiptRef) {
        return undefined;
      }
      return Object.freeze({
        ...identity,
        state: "authorized" as const,
        policyReceiptRef: cloneRef(command.policyReceiptRef),
        authorizationSource: "policy" as const,
      });
    }
    if (!command.grantRef || !record.policyReceiptRef || !record.approvalPendingRef) {
      return undefined;
    }
    return Object.freeze({
      ...identity,
      state: "authorized" as const,
      policyReceiptRef: cloneRef(record.policyReceiptRef),
      approvalPendingRef: cloneRef(record.approvalPendingRef),
      authorizationSource: "approval" as const,
      grantRef: cloneRef(command.grantRef),
    });
  }
  if (edge.after === "dispatching") {
    if (!command.fenceRef || !authorizationRetained(record)) {
      return undefined;
    }
    return Object.freeze({
      ...identity,
      ...withAuthorization(record),
      state: "dispatching" as const,
      fenceRef: cloneRef(command.fenceRef),
    });
  }
  if (edge.after === "succeeded" || edge.after === "failed") {
    if (!command.effectReceiptRef || !authorizationRetained(record) || !record.fenceRef) {
      return undefined;
    }
    return Object.freeze({
      ...identity,
      ...withAuthorization(record),
      state: edge.after,
      fenceRef: cloneRef(record.fenceRef),
      terminalReceiptRef: cloneRef(command.effectReceiptRef),
    });
  }
  if (edge.after === "reconciliation-required") {
    if (!authorizationRetained(record) || !record.fenceRef) {
      return undefined;
    }
    return Object.freeze({
      ...identity,
      ...withAuthorization(record),
      state: "reconciliation-required" as const,
      fenceRef: cloneRef(record.fenceRef),
    });
  }
  if (edge.after === "denied") {
    const reasonCode = command.kind === "expire" ? "approval-expired" : command.reasonCode;
    return Object.freeze({
      ...identity,
      state: "denied" as const,
      ...(record.policyReceiptRef ? { policyReceiptRef: cloneRef(record.policyReceiptRef) } : {}),
      ...(record.approvalPendingRef ? { approvalPendingRef: cloneRef(record.approvalPendingRef) } : {}),
      ...(command.denialReceiptRef ? { denialReceiptRef: cloneRef(command.denialReceiptRef) } : {}),
      ...(reasonCode !== undefined ? { denialReasonCode: reasonCode } : {}),
    });
  }
  if (edge.after === "cancelled") {
    return Object.freeze({
      ...identity,
      ...withAuthorization(record),
      state: "cancelled" as const,
    });
  }
  return undefined;
}

function lookupEdge(state: EffectStateV1, kind: EffectCommandKindV1): EffectEdgeV1 | undefined {
  return EFFECT_EDGES.find((edge) => edge.before === state && edge.command === kind);
}

function applyEffectCommand(
  record: EffectRecordV1,
  command: DecodedEffectCommandV1,
  access: EffectAccessV1,
): HitlDomainResultV1<EffectTransitionProposalV1> {
  const edge = lookupEdge(record.state, command.kind);
  if (!edge || edge.access !== access) {
    return errorResult("EFFECT_INVALID_TRANSITION");
  }
  if (command.kind === "request-approval") {
    if (
      !command.policyReceiptRef ||
      !command.pendingRef ||
      command.pendingRef.revision !== 1 ||
      !command.sessionRef ||
      !command.operationRef ||
      !command.expectedAfterEffectRef ||
      !sameRef(command.sessionRef, record.sessionRef) ||
      !sameRef(command.operationRef, record.operationRef) ||
      command.expectedAfterEffectRef.id !== record.ref.id
    ) {
      return errorResult("EFFECT_INVALID_TRANSITION");
    }
  }

  if (edge.after === "no-change") {
    return okResult({
      beforeEffectRef: cloneRef(record.ref),
      afterEffect: copyEffectRecord(record) ?? record,
    });
  }

  const revision = nextRevision(record.ref.revision);
  if (revision === undefined) {
    return errorResult("EFFECT_REVISION_EXHAUSTED");
  }
  if (command.kind === "request-approval" && command.expectedAfterEffectRef?.revision !== revision) {
    return errorResult("EFFECT_INVALID_TRANSITION");
  }
  const afterEffect = buildAfterRecord(record, command, edge, revision);
  if (!afterEffect || !effectFieldInvariant(afterEffect)) {
    return errorResult("EFFECT_INVALID_TRANSITION");
  }
  return okResult({
    beforeEffectRef: cloneRef(record.ref),
    afterEffect,
  });
}

function decodeStandaloneCommand(input: unknown): DecodedEffectCommandV1 | undefined {
  const snapshot = readClosedDataObject(
    input,
    ["kind", "effectRef"],
    ["policyReceiptRef", "grantRef", "fenceRef", "effectReceiptRef", "denialReceiptRef", "inputHash", "reasonCode"],
  );
  if (!snapshot) {
    return undefined;
  }
  const kind = snapshotValue(snapshot, "kind");
  const effectRef = copyExactRef(snapshotValue(snapshot, "effectRef"), "effect");
  if (!effectRef || typeof kind !== "string") {
    return undefined;
  }
  const hasPolicy = snapshotHas(snapshot, "policyReceiptRef");
  const policyReceiptRef = hasPolicy ? copyExactRef(snapshotValue(snapshot, "policyReceiptRef"), "policy-receipt") : undefined;
  const hasGrant = snapshotHas(snapshot, "grantRef");
  const grantRef = hasGrant ? copyExactRef(snapshotValue(snapshot, "grantRef"), "authorization-grant") : undefined;
  const hasFence = snapshotHas(snapshot, "fenceRef");
  const fenceRef = hasFence ? copyExactRef(snapshotValue(snapshot, "fenceRef"), "dispatch-fence") : undefined;
  const hasReceipt = snapshotHas(snapshot, "effectReceiptRef");
  const effectReceiptRef = hasReceipt ? copyExactRef(snapshotValue(snapshot, "effectReceiptRef"), "effect-receipt") : undefined;
  const hasDenial = snapshotHas(snapshot, "denialReceiptRef");
  const denialReceiptRef = hasDenial ? copyExactRef(snapshotValue(snapshot, "denialReceiptRef"), "denial-receipt") : undefined;
  const hasHash = snapshotHas(snapshot, "inputHash");
  const inputHash = snapshotValue(snapshot, "inputHash");
  const hasReason = snapshotHas(snapshot, "reasonCode");
  const reasonCode = snapshotValue(snapshot, "reasonCode");
  if (
    (hasPolicy && !policyReceiptRef) ||
    (hasGrant && !grantRef) ||
    (hasFence && !fenceRef) ||
    (hasReceipt && !effectReceiptRef) ||
    (hasDenial && !denialReceiptRef) ||
    (hasHash && !isInputHash(inputHash)) ||
    (hasReason && !isReasonCode(reasonCode))
  ) {
    return undefined;
  }

  if (kind === "authorize-by-policy") {
    if (!policyReceiptRef || hasGrant || hasFence || hasReceipt || hasDenial || hasHash || hasReason) {
      return undefined;
    }
    return Object.freeze({ kind, effectRef, policyReceiptRef });
  }
  if (kind === "deny") {
    return !hasPolicy && !hasGrant && !hasFence && !hasReceipt && !hasHash
      ? Object.freeze({
        kind,
        effectRef,
        ...(denialReceiptRef ? { denialReceiptRef } : {}),
        ...(hasReason ? { reasonCode: reasonCode as string } : {}),
      })
      : undefined;
  }
  if (kind === "cancel") {
    return !hasPolicy && !hasGrant && !hasFence && !hasReceipt && !hasDenial && !hasHash
      ? Object.freeze({ kind, effectRef, ...(hasReason ? { reasonCode: reasonCode as string } : {}) })
      : undefined;
  }
  if (kind === "commit-adjusted-prepared") {
    return hasHash && !hasPolicy && !hasGrant && !hasFence && !hasReceipt && !hasDenial && !hasReason
      ? Object.freeze({ kind, effectRef, inputHash: inputHash as `sha256:${string}` })
      : undefined;
  }
  if (kind === "begin-dispatch") {
    if (!fenceRef || hasPolicy || hasGrant || hasReceipt || hasDenial || hasHash || hasReason) {
      return undefined;
    }
    return Object.freeze({ kind, effectRef, fenceRef });
  }
  if (kind === "settle-succeeded" || kind === "settle-failed" || kind === "reconcile-succeeded" || kind === "reconcile-failed") {
    if (!effectReceiptRef || hasPolicy || hasGrant || hasFence || hasDenial || hasHash || hasReason) {
      return undefined;
    }
    return Object.freeze({ kind, effectRef, effectReceiptRef });
  }
  if (kind === "require-reconciliation" || kind === "keep-reconciliation" || kind === "expire") {
    return !hasPolicy && !hasGrant && !hasFence && !hasReceipt && !hasDenial && !hasHash && !hasReason
      ? Object.freeze({ kind, effectRef })
      : undefined;
  }
  if (kind === "request-approval") {
    if (!policyReceiptRef || hasGrant || hasFence || hasReceipt || hasDenial || hasHash || hasReason) {
      return undefined;
    }
    return Object.freeze({ kind, effectRef, policyReceiptRef });
  }
  if (kind === "authorize-by-approval") {
    if (!grantRef || hasPolicy || hasFence || hasReceipt || hasDenial || hasHash || hasReason) {
      return undefined;
    }
    return Object.freeze({ kind, effectRef, grantRef });
  }
  return undefined;
}

function decodeLinkedCommand(input: unknown): DecodedEffectCommandV1 | undefined {
  const snapshot = readClosedDataObject(
    input,
    ["kind"],
    [
      "policyReceiptRef",
      "grantRef",
      "denialReceiptRef",
      "reasonCode",
      "pendingRef",
      "sessionRef",
      "operationRef",
      "expectedAfterEffectRef",
    ],
  );
  if (!snapshot) {
    return undefined;
  }
  const kind = snapshotValue(snapshot, "kind");
  const hasPolicy = snapshotHas(snapshot, "policyReceiptRef");
  const policyReceiptRef = hasPolicy ? copyExactRef(snapshotValue(snapshot, "policyReceiptRef"), "policy-receipt") : undefined;
  const hasGrant = snapshotHas(snapshot, "grantRef");
  const grantRef = hasGrant ? copyExactRef(snapshotValue(snapshot, "grantRef"), "authorization-grant") : undefined;
  const hasDenial = snapshotHas(snapshot, "denialReceiptRef");
  const denialReceiptRef = hasDenial ? copyExactRef(snapshotValue(snapshot, "denialReceiptRef"), "denial-receipt") : undefined;
  const hasReason = snapshotHas(snapshot, "reasonCode");
  const reasonCode = snapshotValue(snapshot, "reasonCode");
  const hasPending = snapshotHas(snapshot, "pendingRef");
  const pendingRef = hasPending ? copyExactRef(snapshotValue(snapshot, "pendingRef"), "pending") : undefined;
  const hasSession = snapshotHas(snapshot, "sessionRef");
  const sessionRef = hasSession ? copyExactRef(snapshotValue(snapshot, "sessionRef"), "session") : undefined;
  const hasOperation = snapshotHas(snapshot, "operationRef");
  const operationRef = hasOperation ? copyExactRef(snapshotValue(snapshot, "operationRef"), "operation") : undefined;
  const hasExpected = snapshotHas(snapshot, "expectedAfterEffectRef");
  const expectedAfterEffectRef = hasExpected ? copyExactRef(snapshotValue(snapshot, "expectedAfterEffectRef"), "effect") : undefined;
  if (
    (hasPolicy && !policyReceiptRef) ||
    (hasGrant && !grantRef) ||
    (hasDenial && !denialReceiptRef) ||
    (hasReason && !isReasonCode(reasonCode)) ||
    (hasPending && !pendingRef) ||
    (hasSession && !sessionRef) ||
    (hasOperation && !operationRef) ||
    (hasExpected && !expectedAfterEffectRef)
  ) {
    return undefined;
  }
  if (kind === "request-approval") {
    if (
      !policyReceiptRef ||
      !pendingRef ||
      !sessionRef ||
      !operationRef ||
      !expectedAfterEffectRef ||
      hasGrant ||
      hasDenial ||
      hasReason
    ) {
      return undefined;
    }
    return Object.freeze({ kind, policyReceiptRef, pendingRef, sessionRef, operationRef, expectedAfterEffectRef });
  }
  if (kind === "authorize-by-approval") {
    if (!grantRef || hasPolicy || hasDenial || hasReason || hasPending || hasSession || hasOperation || hasExpected) {
      return undefined;
    }
    return Object.freeze({ kind, grantRef });
  }
  if (kind === "deny") {
    return !hasPolicy && !hasGrant && !hasPending && !hasSession && !hasOperation && !hasExpected
      ? Object.freeze({
        kind,
        ...(denialReceiptRef ? { denialReceiptRef } : {}),
        ...(hasReason ? { reasonCode: reasonCode as string } : {}),
      })
      : undefined;
  }
  if (kind === "expire") {
    return !hasPolicy && !hasGrant && !hasDenial && !hasReason && !hasPending && !hasSession && !hasOperation && !hasExpected
      ? Object.freeze({ kind })
      : undefined;
  }
  if (kind === "cancel") {
    return !hasPolicy && !hasGrant && !hasDenial && !hasPending && !hasSession && !hasOperation && !hasExpected
      ? Object.freeze({ kind, ...(hasReason ? { reasonCode: reasonCode as string } : {}) })
      : undefined;
  }
  return undefined;
}

export function decodeEffectRecordV1(input: unknown): HitlDomainResultV1<EffectRecordV1> {
  try {
    const record = copyEffectRecord(input);
    return record ? okResult(record) : errorResult("EFFECT_INVALID");
  } catch {
    return errorResult("EFFECT_INVALID");
  }
}

export function projectEffectSnapshotV1(input: unknown): HitlDomainResultV1<EffectSnapshotV1> {
  try {
    const record = copyEffectRecord(input);
    return record ? okResult(projectRecord(record)) : errorResult("EFFECT_INVALID");
  } catch {
    return errorResult("EFFECT_INVALID");
  }
}

export function proposeEffectTransitionV1(input: unknown): HitlDomainResultV1<EffectTransitionProposalV1> {
  try {
    const outer = readClosedDataObject(input, ["record", "command"]);
    if (!outer) {
      return errorResult("EFFECT_INVALID");
    }
    const record = copyEffectRecord(snapshotValue(outer, "record"));
    const command = decodeStandaloneCommand(snapshotValue(outer, "command"));
    if (!record || !command || !command.effectRef) {
      return errorResult("EFFECT_INVALID");
    }
    if (command.effectRef.id !== record.ref.id) {
      return errorResult("EFFECT_NOT_FOUND");
    }
    if (command.effectRef.revision !== record.ref.revision) {
      return staleResult("EFFECT_STALE_REVISION", record.ref.revision);
    }
    return applyEffectCommand(record, command, "standalone");
  } catch {
    return errorResult("EFFECT_INVALID");
  }
}

export function proposePendingBoundEffectTransitionV1(input: unknown): HitlDomainResultV1<EffectTransitionProposalV1> {
  try {
    const outer = readClosedDataObject(input, ["record", "command"]);
    if (!outer) {
      return errorResult("EFFECT_INVALID");
    }
    const record = copyEffectRecord(snapshotValue(outer, "record"));
    const command = decodeLinkedCommand(snapshotValue(outer, "command"));
    if (!record || !command) {
      return errorResult("EFFECT_INVALID");
    }
    return applyEffectCommand(record, command, "linked");
  } catch {
    return errorResult("EFFECT_INVALID");
  }
}
