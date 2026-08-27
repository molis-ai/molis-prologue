import { decodeExactRefV1 } from "../../kernel/core/index.js";
import { encodeCanonicalJsonValueV1 } from "../../kernel/canonical-json.js";
import type { ExactRef } from "../../kernel/identity.js";
import type { ToolAttachmentService } from "./tool-attachment-service.js";
import {
  createToolRegistryError,
  mapToolRegistryFailure,
  type ToolRegistry,
} from "./tool-registry.js";
import { canonicalizeToolManifest } from "../core/domain/tool-manifest.js";
import {
  canonicalizeToolCall,
  hashToolCallInputV1,
  mintToolCallRefV1,
  projectToolCallHandle,
  proposeToolCallTransition,
  TOOL_CALL_INPUT_CANONICAL_LIMITS,
  type ToolCallHandle,
  type ToolCallPolicyDecision,
  type ToolCallRecordV1,
} from "../core/domain/tool-call.js";

export type BrokerApprovalPolicy = "untrusted" | "on_request" | "never";
export type BrokerPolicyDecision = "allow" | "ask" | "deny";

export interface ToolBrokerCollaborators {
  validateInput(input: { value: unknown; schema: unknown }):
    | { status: "valid" }
    | { status: "invalid" };
  evaluateInvoke(input: {
    schemaVersion: 1;
    approvalPolicy: BrokerApprovalPolicy;
    toolRef: ExactRef<"tool">;
    rules: unknown;
  }): {
    decision: BrokerPolicyDecision;
    reasonCode: string;
    hard: boolean;
    targetFingerprint: `sha256:${string}`;
  };
  proposeEffect(input: {
    preparedEffect: unknown;
    command:
      | { kind: "authorize-by-policy"; policyReceiptRef: ExactRef<"policy-receipt"> }
      | { kind: "deny"; reasonCode: string }
      | {
          kind: "request-approval";
          policyReceiptRef: ExactRef<"policy-receipt">;
          pendingCreate: unknown;
        }
      | { kind: "cancel"; reasonCode?: string };
  }):
    | { status: "ok"; effectRef: ExactRef<"effect">; afterState: string }
    | { status: "error"; code: string };
}

export interface ToolBroker {
  prepare(input: unknown): Promise<ToolCallHandle>;
  confirm(input: unknown): Promise<ToolCallHandle>;
  cancel(input: unknown): Promise<ToolCallHandle>;
}

export type ToolBrokerErrorCode =
  | "TOOL_POLICY_DENIED"
  | "TOOL_CONFIRMATION_REQUIRED"
  | "TOOL_CANCELLED";

export type ToolBrokerError = Readonly<{
  name: "ToolBrokerError";
  code: ToolBrokerErrorCode;
  category: "policy" | "unavailable";
  retryable: false;
  recovery: "none" | "resume";
}>;

const ERROR_POLICY = Object.freeze({
  TOOL_POLICY_DENIED: Object.freeze({
    category: "policy" as const,
    recovery: "none" as const,
  }),
  TOOL_CONFIRMATION_REQUIRED: Object.freeze({
    category: "policy" as const,
    recovery: "resume" as const,
  }),
  TOOL_CANCELLED: Object.freeze({
    category: "unavailable" as const,
    recovery: "none" as const,
  }),
});

const FACTORY_KEYS = new Set(["code"]);
const BROKER_CODES = Object.freeze([
  "TOOL_POLICY_DENIED",
  "TOOL_CONFIRMATION_REQUIRED",
  "TOOL_CANCELLED",
] as const satisfies readonly ToolBrokerErrorCode[]);

const PREPARE_REQUIRED = Object.freeze([
  "sessionRef",
  "operationRef",
  "toolRef",
  "input",
  "permissionSnapshotRef",
  "idempotencyKey",
  "approvalPolicy",
  "rules",
  "preparedEffect",
  "policyReceiptRef",
] as const);
const PREPARE_OPTIONAL = Object.freeze(["timeoutMs", "pendingCreate"] as const);
const PREPARE_FORBIDDEN = Object.freeze([
  "owner",
  "callback",
  "execute",
  "executor",
  "grant",
  "fence",
  "latest",
  "hook",
  "version",
] as const);
const PREPARE_FORBIDDEN_SET = new Set<string>(PREPARE_FORBIDDEN);
const CONFIRM_KEYS = Object.freeze([
  "callRef",
  "expectedRevision",
  "approvalPolicy",
  "rules",
] as const);
const CANCEL_KEYS = Object.freeze(["callRef"] as const);
const DEPS_KEYS = Object.freeze(["registry", "attachments", "collaborators"] as const);
const COLLABORATOR_KEYS = Object.freeze([
  "validateInput",
  "evaluateInvoke",
  "proposeEffect",
] as const);
const TIMEOUT_MIN = 100;
const TIMEOUT_MAX = 300000;
const REASON_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

type MemoSlot = {
  record: ToolCallRecordV1;
  preparedEffect: unknown;
};

function isBrokerCode(value: unknown): value is ToolBrokerErrorCode {
  return typeof value === "string" && (BROKER_CODES as readonly string[]).includes(value);
}

function fallbackBrokerError(): ToolBrokerError {
  return Object.freeze({
    name: "ToolBrokerError",
    code: "TOOL_POLICY_DENIED",
    category: "policy",
    retryable: false,
    recovery: "none",
  });
}

export function createToolBrokerError(input: unknown): ToolBrokerError {
  try {
    if (typeof input !== "object" || input === null || Array.isArray(input)) {
      return fallbackBrokerError();
    }
    if (Object.getPrototypeOf(input) !== Object.prototype) return fallbackBrokerError();
    const ownKeys = Reflect.ownKeys(input);
    for (const key of ownKeys) {
      if (typeof key !== "string" || !FACTORY_KEYS.has(key)) return fallbackBrokerError();
    }
    const descriptor = Object.getOwnPropertyDescriptor(input, "code");
    if (
      !descriptor ||
      !("value" in descriptor) ||
      descriptor.enumerable !== true ||
      !isBrokerCode(descriptor.value)
    ) {
      return fallbackBrokerError();
    }
    const policy = ERROR_POLICY[descriptor.value];
    return Object.freeze({
      name: "ToolBrokerError",
      code: descriptor.value,
      category: policy.category,
      retryable: false,
      recovery: policy.recovery,
    });
  } catch {
    return fallbackBrokerError();
  }
}

function inputInvalid(): never {
  throw createToolRegistryError({ code: "TOOL_INPUT_INVALID" });
}

function readClosedOptional(
  input: unknown,
  required: readonly string[],
  optional: readonly string[],
  forbidden: ReadonlySet<string> = new Set(),
): ReadonlyMap<string, unknown> {
  try {
    if (typeof input !== "object" || input === null || Array.isArray(input)) return inputInvalid();
    if (Object.getPrototypeOf(input) !== Object.prototype) return inputInvalid();
    const allowed = new Set<string>([...required, ...optional]);
    const ownKeys = Reflect.ownKeys(input);
    const values = new Map<string, unknown>();
    for (const ownKey of ownKeys) {
      if (typeof ownKey !== "string") return inputInvalid();
      if (forbidden.has(ownKey) || !allowed.has(ownKey)) return inputInvalid();
      const descriptor = Object.getOwnPropertyDescriptor(input, ownKey);
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
        return inputInvalid();
      }
      values.set(ownKey, descriptor.value);
    }
    for (const key of required) {
      if (!values.has(key)) return inputInvalid();
    }
    return values;
  } catch {
    return inputInvalid();
  }
}

function readExactValues(input: unknown, expectedKeys: readonly string[]): readonly unknown[] {
  const values = readClosedOptional(input, expectedKeys, []);
  return Object.freeze(expectedKeys.map((key) => values.get(key)));
}

function readErrorCode(error: unknown): string | undefined {
  try {
    if (typeof error !== "object" || error === null) return undefined;
    const descriptor = Object.getOwnPropertyDescriptor(error, "code");
    if (!descriptor || !("value" in descriptor) || typeof descriptor.value !== "string") {
      return undefined;
    }
    return descriptor.value;
  } catch {
    return undefined;
  }
}

function requireRef<K extends string>(value: unknown, kind: K): ExactRef<K> {
  const decoded = decodeExactRefV1(value, kind);
  if (decoded.status !== "ok") return inputInvalid();
  return decoded.value;
}

function cloneRef<K extends string>(ref: ExactRef<K>): ExactRef<K> {
  return Object.freeze({ kind: ref.kind, id: ref.id, revision: ref.revision });
}

function isApprovalPolicy(value: unknown): value is BrokerApprovalPolicy {
  return value === "untrusted" || value === "on_request" || value === "never";
}

function decodeTimeoutMs(value: unknown): number {
  if (
    typeof value !== "number" ||
    !Number.isInteger(value) ||
    Object.is(value, -0) ||
    value < TIMEOUT_MIN ||
    value > TIMEOUT_MAX
  ) {
    return inputInvalid();
  }
  return value;
}

function decodeIdempotencyKey(value: unknown): string {
  if (typeof value !== "string" || value.length < 1) return inputInvalid();
  return value;
}

function kebabReason(value: string): string {
  const mapped = value.toLowerCase().replace(/_/g, "-");
  return REASON_PATTERN.test(mapped) ? mapped : "policy-denied";
}

function keepUpstreamCode(code: string): never {
  throw Object.freeze({ code });
}

function idempotencyConflict(): never {
  throw Object.freeze({
    name: "IdempotencyConflict",
    code: "IDEMPOTENCY_CONFLICT",
  });
}

function readDecision(value: unknown): {
  decision: BrokerPolicyDecision;
  reasonCode: string;
  hard: boolean;
  targetFingerprint: `sha256:${string}`;
} {
  if (typeof value !== "object" || value === null) return inputInvalid();
  const decision = Object.getOwnPropertyDescriptor(value, "decision")?.value;
  const reasonCode = Object.getOwnPropertyDescriptor(value, "reasonCode")?.value;
  const hard = Object.getOwnPropertyDescriptor(value, "hard")?.value;
  const targetFingerprint = Object.getOwnPropertyDescriptor(value, "targetFingerprint")?.value;
  if (
    (decision !== "allow" && decision !== "ask" && decision !== "deny") ||
    typeof reasonCode !== "string" ||
    typeof hard !== "boolean" ||
    typeof targetFingerprint !== "string"
  ) {
    return inputInvalid();
  }
  return {
    decision,
    reasonCode,
    hard,
    targetFingerprint: targetFingerprint as `sha256:${string}`,
  };
}

function readEffectResult(value: unknown):
  | { status: "ok"; effectRef: ExactRef<"effect">; afterState: string }
  | { status: "error"; code: string } {
  if (typeof value !== "object" || value === null) return inputInvalid();
  const status = Object.getOwnPropertyDescriptor(value, "status")?.value;
  if (status === "error") {
    const code = Object.getOwnPropertyDescriptor(value, "code")?.value;
    if (typeof code !== "string") return inputInvalid();
    return { status: "error", code };
  }
  if (status !== "ok") return inputInvalid();
  const effectRef = requireRef(Object.getOwnPropertyDescriptor(value, "effectRef")?.value, "effect");
  const afterState = Object.getOwnPropertyDescriptor(value, "afterState")?.value;
  if (typeof afterState !== "string") return inputInvalid();
  return { status: "ok", effectRef, afterState };
}

function readValidateResult(value: unknown): "valid" | "invalid" {
  if (typeof value !== "object" || value === null) return inputInvalid();
  const status = Object.getOwnPropertyDescriptor(value, "status")?.value;
  if (status === "valid" || status === "invalid") return status;
  return inputInvalid();
}

function manifestFingerprintOf(manifest: unknown): `sha256:${string}` {
  const result = canonicalizeToolManifest(manifest);
  if (result.status !== "valid") return inputInvalid();
  return result.manifestFingerprint;
}

function readDeps(input: unknown): Readonly<{
  registry: ToolRegistry;
  attachments: ToolAttachmentService;
  collaborators: ToolBrokerCollaborators;
}> {
  const values = readExactValues(input, DEPS_KEYS);
  const registry = values[0];
  const attachments = values[1];
  const collaborators = values[2];
  if (
    typeof registry !== "object" ||
    registry === null ||
    typeof (registry as ToolRegistry).get !== "function" ||
    typeof attachments !== "object" ||
    attachments === null ||
    typeof (attachments as ToolAttachmentService).inspect !== "function" ||
    typeof (attachments as ToolAttachmentService).resolveLease !== "function"
  ) {
    return inputInvalid();
  }
  const collaboratorValues = readExactValues(collaborators, COLLABORATOR_KEYS);
  if (
    typeof collaboratorValues[0] !== "function" ||
    typeof collaboratorValues[1] !== "function" ||
    typeof collaboratorValues[2] !== "function"
  ) {
    return inputInvalid();
  }
  return Object.freeze({
    registry: registry as ToolRegistry,
    attachments: attachments as ToolAttachmentService,
    collaborators: collaborators as ToolBrokerCollaborators,
  });
}

export function createToolBroker(input: Readonly<{
  registry: ToolRegistry;
  attachments: ToolAttachmentService;
  collaborators: ToolBrokerCollaborators;
}>): ToolBroker {
  const deps = readDeps(input);
  const byKey = new Map<string, MemoSlot>();
  const byCallId = new Map<string, MemoSlot>();

  const prepare = async (raw: unknown): Promise<ToolCallHandle> => {
    try {
      const values = readClosedOptional(raw, PREPARE_REQUIRED, PREPARE_OPTIONAL, PREPARE_FORBIDDEN_SET);
      const sessionRef = requireRef(values.get("sessionRef"), "session");
      const operationRef = requireRef(values.get("operationRef"), "operation");
      const toolRef = requireRef(values.get("toolRef"), "tool");
      const permissionSnapshotRef = requireRef(values.get("permissionSnapshotRef"), "permission-snapshot");
      const policyReceiptRef = requireRef(values.get("policyReceiptRef"), "policy-receipt");
      if (values.has("timeoutMs")) decodeTimeoutMs(values.get("timeoutMs"));
      const approvalPolicy = values.get("approvalPolicy");
      if (!isApprovalPolicy(approvalPolicy)) return inputInvalid();
      const idempotencyKey = decodeIdempotencyKey(values.get("idempotencyKey"));
      const rules = values.get("rules");
      const preparedEffect = values.get("preparedEffect");

      const snapshot = await deps.registry.get(toolRef);
      const attachmentState = deps.attachments.inspect(snapshot.ref, snapshot.manifest);
      if (attachmentState !== "attached") {
        throw createToolRegistryError({
          code: attachmentState === "missing"
            ? "TOOL_IMPLEMENTATION_UNAVAILABLE"
            : "TOOL_ATTACHMENT_MISMATCH",
        });
      }
      deps.attachments.resolveLease(snapshot.ref, snapshot.manifest);

      const validated = readValidateResult(deps.collaborators.validateInput({
        value: values.get("input"),
        schema: snapshot.manifest.inputSchema,
      }));
      if (validated !== "valid") return inputInvalid();

      const encoded = encodeCanonicalJsonValueV1({
        schemaVersion: 1,
        value: values.get("input"),
        limits: TOOL_CALL_INPUT_CANONICAL_LIMITS,
      });
      if (encoded.status !== "valid") return inputInvalid();
      const inputHash = hashToolCallInputV1(encoded.bytes);
      const minted = mintToolCallRefV1({
        toolId: snapshot.ref.id,
        toolRevision: snapshot.ref.revision,
        inputHash,
        idempotencyKey,
      });
      if (minted === undefined) return inputInvalid();

      const existing = byKey.get(idempotencyKey);
      if (existing !== undefined) {
        if (existing.record.callRef.id === minted.id) {
          return projectToolCallHandle(existing.record);
        }
        return idempotencyConflict();
      }

      let evaluated: ReturnType<typeof readDecision>;
      try {
        evaluated = readDecision(deps.collaborators.evaluateInvoke({
          schemaVersion: 1,
          approvalPolicy,
          toolRef: cloneRef(snapshot.ref),
          rules,
        }));
      } catch (error) {
        if (readErrorCode(error) === "POLICY_INPUT_INVALID") return inputInvalid();
        throw error;
      }

      if (evaluated.decision === "deny" || evaluated.hard) {
        const denied = readEffectResult(deps.collaborators.proposeEffect({
          preparedEffect,
          command: { kind: "deny", reasonCode: kebabReason(evaluated.reasonCode) },
        }));
        if (denied.status === "error") return keepUpstreamCode(denied.code);
        throw createToolBrokerError({ code: "TOOL_POLICY_DENIED" });
      }

      let effectRef: ExactRef<"effect">;
      let state: "authorized" | "awaiting-approval";
      if (evaluated.decision === "ask") {
        if (!values.has("pendingCreate")) return inputInvalid();
        const asked = readEffectResult(deps.collaborators.proposeEffect({
          preparedEffect,
          command: {
            kind: "request-approval",
            policyReceiptRef: cloneRef(policyReceiptRef),
            pendingCreate: values.get("pendingCreate"),
          },
        }));
        if (asked.status === "error") return keepUpstreamCode(asked.code);
        effectRef = asked.effectRef;
        state = "awaiting-approval";
      } else {
        const authorized = readEffectResult(deps.collaborators.proposeEffect({
          preparedEffect,
          command: {
            kind: "authorize-by-policy",
            policyReceiptRef: cloneRef(policyReceiptRef),
          },
        }));
        if (authorized.status === "error") return keepUpstreamCode(authorized.code);
        effectRef = authorized.effectRef;
        state = "authorized";
      }

      const canonical = canonicalizeToolCall({
        schemaVersion: 1,
        callRef: minted,
        sessionRef: cloneRef(sessionRef),
        operationRef: cloneRef(operationRef),
        toolRef: cloneRef(snapshot.ref),
        effectRef: cloneRef(effectRef),
        state,
        revision: 1,
        inputHash,
        permissionSnapshotRef: cloneRef(permissionSnapshotRef),
        idempotencyKey,
        manifestFingerprint: manifestFingerprintOf(snapshot.manifest),
        implementationFingerprint: snapshot.manifest.implementationFingerprint,
        attachmentState,
        policyDecision: evaluated.decision as ToolCallPolicyDecision,
        policyReasonCode: evaluated.reasonCode,
        policyTargetFingerprint: evaluated.targetFingerprint,
      });
      if (canonical.status !== "valid") return inputInvalid();

      const raced = byKey.get(idempotencyKey);
      if (raced !== undefined) {
        if (raced.record.callRef.id === minted.id) {
          return projectToolCallHandle(raced.record);
        }
        return idempotencyConflict();
      }

      const slot: MemoSlot = {
        record: canonical.value,
        preparedEffect,
      };
      byKey.set(idempotencyKey, slot);
      byCallId.set(minted.id, slot);
      return projectToolCallHandle(slot.record);
    } catch (error) {
      return mapToolRegistryFailure(error);
    }
  };

  const confirm = async (raw: unknown): Promise<ToolCallHandle> => {
    try {
      const values = readExactValues(raw, CONFIRM_KEYS);
      const callRef = requireRef(values[0], "tool-call");
      const expectedRevision = values[1];
      if (
        typeof expectedRevision !== "number" ||
        !Number.isInteger(expectedRevision) ||
        Object.is(expectedRevision, -0)
      ) {
        return inputInvalid();
      }
      const approvalPolicy = values[2];
      if (!isApprovalPolicy(approvalPolicy)) return inputInvalid();
      const slot = byCallId.get(callRef.id);
      if (slot === undefined) return inputInvalid();
      if (expectedRevision !== slot.record.revision) {
        throw createToolRegistryError({ code: "TOOL_VERSION_STALE" });
      }
      if (slot.record.state !== "authorized") {
        throw createToolBrokerError({ code: "TOOL_CONFIRMATION_REQUIRED" });
      }

      let snapshot;
      try {
        snapshot = await deps.registry.get(slot.record.toolRef);
      } catch (error) {
        const code = readErrorCode(error);
        if (code === "TOOL_NOT_FOUND" || code === "TOOL_VERSION_STALE") {
          throw createToolBrokerError({ code: "TOOL_CONFIRMATION_REQUIRED" });
        }
        return mapToolRegistryFailure(error);
      }

      const attachmentState = deps.attachments.inspect(snapshot.ref, snapshot.manifest);
      const currentFingerprint = manifestFingerprintOf(snapshot.manifest);
      let evaluated: ReturnType<typeof readDecision>;
      try {
        evaluated = readDecision(deps.collaborators.evaluateInvoke({
          schemaVersion: 1,
          approvalPolicy,
          toolRef: cloneRef(snapshot.ref),
          rules: values[3],
        }));
      } catch (error) {
        if (readErrorCode(error) === "POLICY_INPUT_INVALID") return inputInvalid();
        throw error;
      }

      if (
        snapshot.ref.revision !== slot.record.toolRef.revision ||
        currentFingerprint !== slot.record.manifestFingerprint ||
        snapshot.manifest.implementationFingerprint !== slot.record.implementationFingerprint ||
        attachmentState !== slot.record.attachmentState ||
        evaluated.decision !== slot.record.policyDecision ||
        evaluated.reasonCode !== slot.record.policyReasonCode ||
        evaluated.targetFingerprint !== slot.record.policyTargetFingerprint
      ) {
        throw createToolBrokerError({ code: "TOOL_CONFIRMATION_REQUIRED" });
      }

      const proposed = proposeToolCallTransition({
        record: slot.record,
        command: { kind: "confirm" },
      });
      if (proposed.status !== "ok") return inputInvalid();
      slot.record = proposed.value.after;
      return projectToolCallHandle(slot.record);
    } catch (error) {
      return mapToolRegistryFailure(error);
    }
  };

  const cancel = async (raw: unknown): Promise<ToolCallHandle> => {
    try {
      const values = readExactValues(raw, CANCEL_KEYS);
      const callRef = requireRef(values[0], "tool-call");
      const slot = byCallId.get(callRef.id);
      if (slot === undefined) return inputInvalid();
      if (
        slot.record.state !== "prepared" &&
        slot.record.state !== "awaiting-approval" &&
        slot.record.state !== "authorized"
      ) {
        throw createToolBrokerError({ code: "TOOL_CANCELLED" });
      }

      const cancelled = readEffectResult(deps.collaborators.proposeEffect({
        preparedEffect: slot.preparedEffect,
        command: { kind: "cancel" },
      }));
      if (cancelled.status === "error") return keepUpstreamCode(cancelled.code);

      const proposed = proposeToolCallTransition({
        record: slot.record,
        command: { kind: "cancel" },
      });
      if (proposed.status !== "ok") return inputInvalid();
      slot.record = proposed.value.after;
      return projectToolCallHandle(slot.record);
    } catch (error) {
      return mapToolRegistryFailure(error);
    }
  };

  return Object.freeze({ prepare, confirm, cancel });
}

export type { ToolCallHandle };
