import { encodeCanonicalJsonValueV1 } from "../../../kernel/canonical-json.js";
import type { ExactRef, OwnerScope } from "../../../kernel/identity.js";
import { deriveOwnerNamespaceDigest } from "../../../kernel/identity.js";
import { sha256Digest, sha256Hex } from "../../../kernel/sha256.js";
import type { AgentBudget } from "./budget.js";
import type { AgentExecutionMode } from "./execution-mode.js";
import type { PermissionCompositionSlotsV1 } from "./permission-composition-slots.js";

const UTF8 = new TextEncoder();
const UTF8_DECODER = new TextDecoder("utf-8", { fatal: true });

export const RESOLUTION_RECEIPT_FINGERPRINT_LIMITS = Object.freeze({
  maxDepth: 8,
  maxNodes: 4096,
  maxObjectProperties: 32,
  maxArrayItems: 64,
  maxStringUtf8Bytes: 65536,
  maxCanonicalBytes: 262144,
});

const ROW_ID_PREFIX = "prologue-agent-resolution-receipt-row-v1\0";
const RECEIPT_FINGERPRINT_PREFIX = "prologue-agent-resolution-receipt-v1\0";

export type AgentResolutionErrorCode =
  | "AGENT_INPUT_INVALID"
  | "SESSION_REF_STALE"
  | "CAPABILITY_UNAVAILABLE"
  | "REF_STALE"
  | "RESOLUTION_TIMEOUT"
  | "RESOLUTION_AMBIGUOUS"
  | "POLICY_ESCALATION_DENIED"
  | "IDEMPOTENCY_CONFLICT";

export type AgentResolutionErrorCategory = "validation" | "unavailable" | "conflict" | "timeout" | "policy";

export type AgentResolutionReasonCode =
  | "unknown_key"
  | "missing_field"
  | "invalid_shape"
  | "invalid_value"
  | "session_ref_stale"
  | "idempotency_conflict"
  | "ref_not_found"
  | "ref_stale"
  | "ref_disabled"
  | "capability_unavailable"
  | "cancelled"
  | "timeout"
  | "canonical_encode_failed"
  | string;

export type AgentResolutionSafeContext = Readonly<{
  field: string;
  reasonCode: AgentResolutionReasonCode;
  capability?: string;
  limit?: number;
  refKind?: string;
  refId?: string;
  refRevision?: number;
  layer?: string;
}>;

export type AgentResolutionError = Readonly<{
  name: "AgentResolutionError";
  code: AgentResolutionErrorCode;
  category: AgentResolutionErrorCategory;
  retryable: false;
  recovery: "none";
  safeContext: AgentResolutionSafeContext;
}>;

export type AgentExecutorReceiptV1 =
  | Readonly<{ kind: "default" }>
  | Readonly<{ kind: "character"; ref: ExactRef<"character"> }>;

export type AgentResolutionReceiptV1 = Readonly<{
  ref: ExactRef<"agent-resolution-receipt">;
  sessionRef: ExactRef<"session">;
  state: "committed";
  executor: AgentExecutorReceiptV1;
  skillRefs: readonly ExactRef<"skill">[];
  toolRefs: readonly ExactRef<"tool">[];
  mcpServerRefs: readonly ExactRef<"mcp-server">[];
  contextMountRefs: readonly ExactRef<"context-source">[];
  mode: AgentExecutionMode;
  inputFingerprint: `sha256:${string}`;
  receiptFingerprint: `sha256:${string}`;
  schemaVersion: 1;
  budget?: AgentBudget;
}>;

export type AgentResolveStartResultV1 =
  | Readonly<{ status: "committed"; receipt: AgentResolutionReceiptV1 }>
  | Readonly<{ status: "rejected"; error: AgentResolutionError }>;

export type ReceiptKindBundleV1 = Readonly<{
  bundleRef: ExactRef<"frozen-resource-bundle">;
  receiptDigest: `sha256:${string}`;
}>;

export type AgentResolutionDurableRecordV1 = Readonly<{
  schemaVersion: 1;
  receipt: AgentResolutionReceiptV1;
  bundles: Readonly<{
    character?: ReceiptKindBundleV1;
    skill?: ReceiptKindBundleV1;
    tool?: ReceiptKindBundleV1;
    "mcp-server"?: ReceiptKindBundleV1;
    artifact?: ReceiptKindBundleV1;
    "context-source"?: ReceiptKindBundleV1;
  }>;
  artifactRefs: readonly ExactRef<"artifact">[];
  collaboratorCharacterRefs: readonly ExactRef<"character">[];
  permissionComposition: PermissionCompositionSlotsV1;
}>;

const CATEGORY_BY_CODE: Readonly<Record<AgentResolutionErrorCode, AgentResolutionErrorCategory>> = Object.freeze({
  AGENT_INPUT_INVALID: "validation",
  SESSION_REF_STALE: "conflict",
  CAPABILITY_UNAVAILABLE: "unavailable",
  REF_STALE: "conflict",
  RESOLUTION_TIMEOUT: "timeout",
  RESOLUTION_AMBIGUOUS: "conflict",
  POLICY_ESCALATION_DENIED: "policy",
  IDEMPOTENCY_CONFLICT: "conflict",
});

export function createAgentResolutionError(input: Readonly<{
  code: AgentResolutionErrorCode;
  reasonCode: AgentResolutionReasonCode;
  field: string;
  category?: AgentResolutionErrorCategory;
  capability?: string;
  limit?: number;
  refKind?: string;
  refId?: string;
  refRevision?: number;
  layer?: string;
}>): AgentResolutionError {
  const safeContext: {
    field: string;
    reasonCode: AgentResolutionReasonCode;
    capability?: string;
    limit?: number;
    refKind?: string;
    refId?: string;
    refRevision?: number;
    layer?: string;
  } = {
    field: input.field,
    reasonCode: input.reasonCode,
  };
  if (input.capability !== undefined) safeContext.capability = input.capability;
  if (input.limit !== undefined) safeContext.limit = input.limit;
  if (input.refKind !== undefined) safeContext.refKind = input.refKind;
  if (input.refId !== undefined) safeContext.refId = input.refId;
  if (input.refRevision !== undefined) safeContext.refRevision = input.refRevision;
  if (input.layer !== undefined) safeContext.layer = input.layer;
  return Object.freeze({
    name: "AgentResolutionError",
    code: input.code,
    category: input.category ?? CATEGORY_BY_CODE[input.code],
    retryable: false,
    recovery: "none",
    safeContext: Object.freeze(safeContext),
  });
}

function encodeFacts(value: object): Uint8Array {
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value,
    limits: RESOLUTION_RECEIPT_FINGERPRINT_LIMITS,
  });
  if (encoded.status !== "valid") {
    throw createAgentResolutionError({
      code: "AGENT_INPUT_INVALID",
      reasonCode: "canonical_encode_failed",
      field: "/input",
    });
  }
  return encoded.bytes;
}

function prefixedDigest(prefix: string, bytes: Uint8Array): `sha256:${string}` {
  const prefixBytes = UTF8.encode(prefix);
  const combined = new Uint8Array(prefixBytes.byteLength + bytes.byteLength);
  combined.set(prefixBytes, 0);
  combined.set(bytes, prefixBytes.byteLength);
  return sha256Digest(combined);
}

function prefixedHex(prefix: string, bytes: Uint8Array): string {
  const prefixBytes = UTF8.encode(prefix);
  const combined = new Uint8Array(prefixBytes.byteLength + bytes.byteLength);
  combined.set(prefixBytes, 0);
  combined.set(bytes, prefixBytes.byteLength);
  return sha256Hex(combined);
}

export function computeReceiptRowId(input: Readonly<{
  owner: OwnerScope;
  sessionRef: ExactRef<"session">;
  idempotencyKey: string;
}>): string {
  const ownerNamespaceDigest = deriveOwnerNamespaceDigest(input.owner);
  const bytes = encodeFacts({
    ownerNamespaceDigest,
    sessionRef: {
      kind: input.sessionRef.kind,
      id: input.sessionRef.id,
      revision: input.sessionRef.revision,
    },
    idempotencyKey: input.idempotencyKey,
  });
  return prefixedHex(ROW_ID_PREFIX, bytes);
}

export function computeReceiptFingerprint(input: Readonly<{
  sessionRef: ExactRef<"session">;
  executor: AgentExecutorReceiptV1;
  skillRefs: readonly ExactRef<"skill">[];
  toolRefs: readonly ExactRef<"tool">[];
  mcpServerRefs: readonly ExactRef<"mcp-server">[];
  contextMountRefs: readonly ExactRef<"context-source">[];
  mode: AgentExecutionMode;
  inputFingerprint: `sha256:${string}`;
  budget?: AgentBudget;
}>): `sha256:${string}` {
  const facts: {
    schemaVersion: 1;
    sessionRef: ExactRef<"session">;
    state: "committed";
    executor: AgentExecutorReceiptV1;
    skillRefs: readonly ExactRef<"skill">[];
    toolRefs: readonly ExactRef<"tool">[];
    mcpServerRefs: readonly ExactRef<"mcp-server">[];
    contextMountRefs: readonly ExactRef<"context-source">[];
    mode: AgentExecutionMode;
    inputFingerprint: `sha256:${string}`;
    budget?: AgentBudget;
  } = {
    schemaVersion: 1,
    sessionRef: input.sessionRef,
    state: "committed",
    executor: input.executor,
    skillRefs: input.skillRefs,
    toolRefs: input.toolRefs,
    mcpServerRefs: input.mcpServerRefs,
    contextMountRefs: input.contextMountRefs,
    mode: input.mode,
    inputFingerprint: input.inputFingerprint,
  };
  if (input.budget !== undefined) facts.budget = input.budget;
  return prefixedDigest(RECEIPT_FINGERPRINT_PREFIX, encodeFacts(facts));
}

export function buildCommittedReceipt(input: Readonly<{
  owner: OwnerScope;
  sessionRef: ExactRef<"session">;
  idempotencyKey: string;
  executor: AgentExecutorReceiptV1;
  skillRefs: readonly ExactRef<"skill">[];
  toolRefs: readonly ExactRef<"tool">[];
  mcpServerRefs: readonly ExactRef<"mcp-server">[];
  contextMountRefs: readonly ExactRef<"context-source">[];
  mode: AgentExecutionMode;
  inputFingerprint: `sha256:${string}`;
  budget?: AgentBudget;
}>): AgentResolutionReceiptV1 {
  const id = computeReceiptRowId({
    owner: input.owner,
    sessionRef: input.sessionRef,
    idempotencyKey: input.idempotencyKey,
  });
  const fingerprintInput: {
    sessionRef: ExactRef<"session">;
    executor: AgentExecutorReceiptV1;
    skillRefs: readonly ExactRef<"skill">[];
    toolRefs: readonly ExactRef<"tool">[];
    mcpServerRefs: readonly ExactRef<"mcp-server">[];
    contextMountRefs: readonly ExactRef<"context-source">[];
    mode: AgentExecutionMode;
    inputFingerprint: `sha256:${string}`;
    budget?: AgentBudget;
  } = {
    sessionRef: input.sessionRef,
    executor: input.executor,
    skillRefs: input.skillRefs,
    toolRefs: input.toolRefs,
    mcpServerRefs: input.mcpServerRefs,
    contextMountRefs: input.contextMountRefs,
    mode: input.mode,
    inputFingerprint: input.inputFingerprint,
  };
  if (input.budget !== undefined) fingerprintInput.budget = input.budget;
  const receipt: {
    ref: ExactRef<"agent-resolution-receipt">;
    sessionRef: ExactRef<"session">;
    state: "committed";
    executor: AgentExecutorReceiptV1;
    skillRefs: readonly ExactRef<"skill">[];
    toolRefs: readonly ExactRef<"tool">[];
    mcpServerRefs: readonly ExactRef<"mcp-server">[];
    contextMountRefs: readonly ExactRef<"context-source">[];
    mode: AgentExecutionMode;
    inputFingerprint: `sha256:${string}`;
    receiptFingerprint: `sha256:${string}`;
    schemaVersion: 1;
    budget?: AgentBudget;
  } = {
    ref: Object.freeze({ kind: "agent-resolution-receipt", id, revision: 1 }),
    sessionRef: input.sessionRef,
    state: "committed",
    executor: input.executor,
    skillRefs: input.skillRefs,
    toolRefs: input.toolRefs,
    mcpServerRefs: input.mcpServerRefs,
    contextMountRefs: input.contextMountRefs,
    mode: input.mode,
    inputFingerprint: input.inputFingerprint,
    receiptFingerprint: computeReceiptFingerprint(fingerprintInput),
    schemaVersion: 1,
  };
  if (input.budget !== undefined) receipt.budget = input.budget;
  return Object.freeze(receipt);
}

export const AGENT_RESOLUTION_RECEIPT_CODEC = Object.freeze({
  codecId: "agent-resolution-receipt-v1",
  codecVersion: 1,
  encode(value: Readonly<AgentResolutionDurableRecordV1>): Uint8Array {
    return UTF8.encode(JSON.stringify(value));
  },
  decode(bytes: Uint8Array): Readonly<AgentResolutionDurableRecordV1> {
    const parsed: unknown = JSON.parse(UTF8_DECODER.decode(bytes));
    if (typeof parsed !== "object" || parsed === null || !("receipt" in parsed)) {
      throw createAgentResolutionError({
        code: "AGENT_INPUT_INVALID",
        reasonCode: "invalid_shape",
        field: "/input",
      });
    }
    return Object.freeze(parsed) as Readonly<AgentResolutionDurableRecordV1>;
  },
});
