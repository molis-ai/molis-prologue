import {
  compileInspectDispatchFenceInputV1,
  compileIssueDispatchFenceIntentV1,
  compileRevokeDispatchFenceInputV1,
  createEffectCurrentLineagePortV1,
  persistPreparedEffectV1,
  persistPreparedEffectTerminalV1,
  persistPreparedEffectAuthorizeByPolicyV1,
  persistEffectBeginDispatchV1,
  persistEffectSettleV1,
  persistEffectRequireReconciliationV1,
  persistEffectReconcileSettleV1,
} from "../agent/core/index.js";
import type { EffectCurrentLineagePortV1 } from "../agent/core/index.js";
import { createM2AppDataSourceV1 } from "../app-data/adapters/m2-app-data-source.js";
import type { AppDataCollectionCallbackV1 } from "../app-data/adapters/admin-registration.js";
import type { M2AppDataSourceV1 } from "../app-data/adapters/m2-app-data-source.js";
import { createExecutableAttachmentRegistry } from "../admin/core/index.js";
import { createM2ProductFunctionSourceV1 } from "../function/adapters/m2-function-source.js";
import { createPromptBuilderRegistryPortV1 } from "../function/adapters/prompt-builder-admin-registry.js";
import { createValidatorRegistryPortV1 } from "../function/adapters/validator-admin-registry.js";
import { createContractRepositoryAdapterV1 } from "../function/adapters/contract-admin-repository.js";
import { createProductFunctionRepositoryAdapterV1 } from "../function/adapters/product-function-admin-repository.js";
import {
  createPromptBuilderAttachmentLifecycleV1,
  type M2ProductFunctionSourceV1,
  type PromptBuilderCallableV1,
  type SemanticValidatorCallableV1,
} from "../function/core/index.js";
import { decodeExactRefV1 } from "../kernel/core/index.js";
import type { ExactRef, OwnerScope, RuntimeIdentity, VerifiedHostIdentity } from "../kernel/identity.js";
import { sha256Digest } from "../kernel/sha256.js";
import { createRuntimeHostError } from "../kernel/runtime-error.js";
import type { AtomicStorePort, PrologueHost } from "../host/contract.js";
import {
  ITEM04_RESULT_RESOURCE_STORE_SOURCE,
} from "../host/tauri/item04-result-resource.js";
import type { M2ModelNetworkDurableDispatchAuthorityPortV1 } from "../model/adapters/tauri-model-network.js";

import {
  createM2AcceptedModelRuntimeBindingV1,
  createM2ModelCallSourceV1,
  invalidateM2AcceptedModelRuntimeBindingV1,
} from "../model/adapters/m2-model-call-source.js";
import { createM2FrozenToolSchemaResolverV1, createM2StructuredOutputContractResolverV1 } from "../model/adapters/m2-model-call-schema-resolution.js";
import { createModelAdminRegistration } from "../model/adapters/model-catalog-admin-registration.js";
import { createModelResolutionFreezeAdapter } from "../model/adapters/model-resolution-freeze.js";
import { createModelResolutionCredentialAdapter } from "../model/adapters/model-resolution-credential.js";
import { createProviderAdapterRegistry } from "../model/adapters/provider-adapter-registry.js";
import { createCredentialAdminRegistration } from "../model/adapters/credential-admin-registration.js";
import { createCredentialHostTauriAdapter } from "../model/adapters/credential-host-tauri.js";
import {
  OPENAI_CHAT_COMPLETIONS_V1_DESCRIPTOR,
  createOpenAIChatCompletionsAdapter,
} from "../model/adapters/openai.js";
import {
  computeModelNetworkDispatchFingerprintV1,
  computeModelNetworkGuardDigestV1,
  createCredentialAdminService,
  createModelAdminService,
  createModelInputService,
  createModelResolutionService,
} from "../model/core/index.js";
import type {
  CredentialAdminService,
  M2AcceptedModelRuntimeBindingV1,
  M2ModelCallSourceV1,
  M2ModelNetworkAuthorityPreparationPortV1,
  ModelAdminService,
  ModelNetworkHostPort,
  ProviderAdapter,
  ProviderAdapterRegistry,
} from "../model/core/index.js";
import {
  classifySandboxModeV1,
  compileApplySandboxIntentV1,
  compileRevokeSandboxLeaseInputV1,
  createPolicyReceiptService,
  fingerprintPolicyTarget,
} from "../policy/core/index.js";
import { createM2MemoryPolicyReceiptPortV1 } from "../policy/adapters/m2-memory-policy-receipt.js";
import { createM2SessionSourceV1 } from "../session/adapters/m2-session-source.js";
import { createM2SessionRecoveryStatusApiV1 } from "../session/adapters/m2-session-recovery.js";
import {
  createCanonicalEventRecoveryInspectionReaderV1,
  type M2SessionHostCapabilityTruthPortV1,
  type M2SessionHostCapabilityTruthV1,
} from "../session/core/index.js";
import type { M2SessionRuntimeV1 } from "../session/public/m2-session-runtime.js";
import {
  getCurrentRuntimeModuleRegistrySnapshot,
  resolveRuntimePreset,
  type RuntimeModuleId,
} from "./capability-presets.js";
import { validateRuntimeCompositionPlan } from "./capability-truth.js";
import { createRuntime as createLifecycleRuntime } from "./create-runtime.js";
import {
  composeItem04SessionOperationEventResourceV1,
  type Item04SessionOperationEventResourceV1,
} from "./item04-result-resource-application.js";
import { createM3RuntimeAttachmentV1, wrapHostStoreClock } from "./m3-runtime.js";
import type { M3RuntimeFacadesV1 } from "./m3-runtime.js";
import type { Runtime, RuntimeAdapter, RuntimeAdapterAttachment } from "./runtime-contract.js";
import {
  validateHostHandshakeReceipt,
} from "../host/manifest.js";
import { ATOMIC_COMMIT_RECOVERY_INSPECTION, RECOVERY_INSPECTION } from "../host/recovery-inspection.js";

const TEXT_ENCODER = new TextEncoder();
const DIGEST = /^sha256:[0-9a-f]{64}$/;
const AUTHORITY_KEY_TAG = "prologue-m2-model-authority-key-v1\0";
const BINDING_REF_TAG = "prologue-m2-model-authority-binding-ref-v1\0";
const FENCE_HASH_PREFIX = "prologue-model-network-execute-v1\0";
const EFFECT_RECEIPT_TAG = "prologue-m2-model-network-effect-receipt-v1\0";
const MODULE_FINGERPRINT_TAG = "prologue-m2-module-source-v1\0";
const STAGES = Object.freeze([
  "effect-prepare",
  "policy-issue",
  "policy-revoke",
  "effect-deny",
  "effect-ask",
  "sandbox-apply",
  "sandbox-revoke",
  "fence-issue",
  "fence-revoke",
  "effect-authorize",
  "effect-begin-dispatch",
  "effect-prepared-cancel",
  "effect-settle-success",
  "effect-settle-failure",
  "effect-reconciliation",
  "effect-reconcile-success",
  "effect-reconcile-failure",
] as const);
const DENY_REASONS = Object.freeze([
  "HARD_DENY_MATCHED",
  "POLICY_RULE_DENY",
  "POLICY_DEFAULT_DENY",
  "POLICY_APPROVAL_DISABLED",
] as const);
const POLICY_REASONS = Object.freeze([
  "HARD_DENY_MATCHED",
  "POLICY_RULE_DENY",
  "POLICY_RULE_ASK",
  "POLICY_RULE_ALLOW",
  "POLICY_DEFAULT_DENY",
  "POLICY_APPROVAL_DISABLED",
] as const);
const M2_NETWORK_CONNECT_ALLOW_RULE = Object.freeze({
  schemaVersion: 1 as const,
  ref: Object.freeze({ kind: "permission-rule" as const, id: "rule.network.allow", revision: 1 }),
  ruleSetRef: Object.freeze({ kind: "permission-rule-set" as const, id: "set.matrix", revision: 1 }),
  action: "allow" as const,
  source: "project" as const,
  capability: Object.freeze({ kind: "network" as const, operation: "connect" as const }),
  targetPattern: Object.freeze({ kind: "network" as const, origin: Object.freeze({ kind: "any" as const }) }),
  hard: false,
  enabled: true,
  fingerprint: "sha256:1acda05d54a9fe979a5e7dd6bb8a93cc23a3ab60813d46fa489051d581e6136e" as const,
});
const RECEIPT_KEYS = Object.freeze([
  "schemaVersion",
  "receiptVersion",
  "ref",
  "evaluatorVersion",
  "decision",
  "reasonCode",
  "hard",
  "capability",
  "targetFingerprint",
  "rulesFingerprint",
  "issuedAtMonotonicMs",
  "expiresAtMonotonicMs",
  "status",
  "receiptDigest",
] as const);
const BINDING_INSPECT_KEYS = Object.freeze([
  "schemaVersion",
  "kind",
  "authorityBindingRef",
  "authorityBindingDigest",
  "attemptRef",
  "sandboxLeaseRef",
  "policyReceiptRef",
  "originalPreparedEffectRef",
  "dispatchFenceRef",
  "dispatchFingerprint",
  "phase",
  "receiptDigest",
  "storeRevision",
] as const);
const M2_MODULES = Object.freeze(["app-data", "function", "model", "session"] as const);
const CAPABILITY_ID = /^[a-z0-9]+(?:[._-][a-z0-9]+)*(?:@[1-9][0-9]*)?$/;

type Digest = `sha256:${string}`;
type Stage = (typeof STAGES)[number];

type CapturedMethods<T extends object> = Readonly<{
  receiver: T;
  methods: Readonly<Record<string, (...args: never[]) => unknown>>;
}>;

export type M2ModelNetworkAuthorityProducerDependenciesV1 = Readonly<{
  schemaVersion: 1;
  runtimeIdentity: RuntimeIdentity;
  verifiedHostIdentity: VerifiedHostIdentity;
  policyReceipts: Readonly<{
    issue(input: unknown): Promise<unknown>;
    inspect(input: unknown): Promise<unknown>;
    revoke(input: unknown): Promise<unknown>;
  }>;
  sandbox: Pick<{
    capabilities(input: unknown): Promise<unknown>;
    apply(input: unknown): Promise<unknown>;
    assert(input: unknown): Promise<unknown>;
    revoke(input: unknown): Promise<unknown>;
  }, "capabilities" | "apply" | "assert" | "revoke">;
  effects: Readonly<{
    store: AtomicStorePort;
    runtimeOwner: OwnerScope;
  }>;
  dispatchFences: Pick<{
    issue(input: unknown): Promise<unknown>;
    inspect(input: unknown): Promise<unknown>;
    revoke(input: unknown): Promise<unknown>;
  }, "issue" | "inspect" | "revoke">;
  dispatchAuthority: M2ModelNetworkDurableDispatchAuthorityPortV1;
  effectLineage: EffectCurrentLineagePortV1;
  context: Readonly<{
    approvalPolicy: unknown;
    rules: readonly unknown[];
    permissionSnapshotRef: ExactRef<"permission-snapshot">;
    sandboxRootRef: ExactRef<"authorized-root">;
    sandboxMode: unknown;
    hostCapabilityDigest: Digest;
    ttlMs: number;
    implementationRef: ExactRef<"data-source-driver">;
  }>;
}>;

type M2ModelPublicLeftoverPinV1 = M2ModelCallSourceV1 & Readonly<{
  create: ModelAdminService["create"];
  bindPurpose: ModelAdminService["bindPurpose"];
  attachProvider: ProviderAdapterRegistry["attach"];
  createCredential: CredentialAdminService["create"];
  createOpenAIProvider: () => Readonly<{
    descriptor: typeof OPENAI_CHAT_COMPLETIONS_V1_DESCRIPTOR;
    adapter: ProviderAdapter;
  }>;
}>;

type AttachmentScope = {
  handshake?: ReturnType<typeof validateHostHandshakeReceipt>;
  identity?: RuntimeIdentity;
  item04?: Item04SessionOperationEventResourceV1;
  binding?: M2AcceptedModelRuntimeBindingV1;
  model?: M2ModelPublicLeftoverPinV1;
  session?: M2SessionRuntimeV1;
  operations?: Item04SessionOperationEventResourceV1["operations"];
  functions?: M2ProductFunctionSourceV1;
  appData?: M2AppDataSourceV1;
  agent?: M3RuntimeFacadesV1["agent"];
  checkpoint?: M3RuntimeFacadesV1["checkpoint"];
  effect?: M3RuntimeFacadesV1["effect"];
  root?: M3RuntimeFacadesV1["root"];
  skill?: M3RuntimeFacadesV1["skill"];
  tool?: M3RuntimeFacadesV1["tool"];
  policy?: M3RuntimeFacadesV1["policy"];
  sessionGet?: Item04SessionOperationEventResourceV1["sessions"]["get"];
  operationsPrepare?: Item04SessionOperationEventResourceV1["operations"]["prepare"];
  live: boolean;
};


function unavailableMethod(name: string): (...args: never[]) => Promise<never> {
  return async () => {
    throw createRuntimeHostError("RUNTIME_CAPABILITY_UNAVAILABLE");
  };
}

function rejectOptions(): never {
  throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
}

function sameRuntimeIdentity(left: RuntimeIdentity, right: RuntimeIdentity): boolean {
  return left.runtimeInstanceId === right.runtimeInstanceId &&
    left.namespaceDigest === right.namespaceDigest &&
    left.ownerSubjectId === right.ownerSubjectId &&
    left.app.appId === right.app.appId &&
    left.app.appVersion === right.app.appVersion &&
    left.app.dataCompatibilityVersion === right.app.dataCompatibilityVersion;
}

function isDataDescriptor(descriptor: PropertyDescriptor | undefined): descriptor is PropertyDescriptor & { value: unknown } {
  return descriptor !== undefined &&
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function";
}

function readClosed(input: unknown, required: readonly string[], optional: readonly string[] = []): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allowed = new Set([...required, ...optional]);
    const keys = Reflect.ownKeys(input);
    if (keys.length < required.length || keys.length > allowed.size) return undefined;
    const values = new Map<string, unknown>();
    for (const key of keys) {
      if (typeof key !== "string" || !allowed.has(key)) return undefined;
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (!isDataDescriptor(descriptor) || descriptor.enumerable !== true || descriptor.value === undefined) return undefined;
      values.set(key, descriptor.value);
    }
    return required.every((key) => values.has(key)) ? values : undefined;
  } catch {
    return undefined;
  }
}

function captureMethods<T extends object>(input: unknown, names: readonly string[]): CapturedMethods<T> | undefined {
  const values = readClosed(input, names);
  if (!values || typeof input !== "object" || input === null) return undefined;
  const methods: Record<string, (...args: never[]) => unknown> = {};
  for (const name of names) {
    const method = values.get(name);
    if (typeof method !== "function") return undefined;
    methods[name] = method as (...args: never[]) => unknown;
  }
  return Object.freeze({
    receiver: input as T,
    methods: Object.freeze(methods),
  });
}

function invoke<T>(captured: CapturedMethods<object>, name: string, ...args: unknown[]): T {
  const method = captured.methods[name];
  if (typeof method !== "function") return rejectOptions();
  return Reflect.apply(method, captured.receiver, args) as T;
}

function frameUtf8(value: string): Uint8Array {
  const bytes = TEXT_ENCODER.encode(value);
  const frame = new Uint8Array(4 + bytes.byteLength);
  new DataView(frame.buffer).setUint32(0, bytes.byteLength, false);
  frame.set(bytes, 4);
  return frame;
}

function concat(parts: readonly Uint8Array[]): Uint8Array {
  const length = parts.reduce((sum, part) => sum + part.byteLength, 0);
  const output = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.byteLength;
  }
  return output;
}

function ownerKey(idempotencyKey: string, stage: Stage): string {
  const digest = sha256Digest(concat([
    TEXT_ENCODER.encode(AUTHORITY_KEY_TAG),
    frameUtf8(idempotencyKey),
    frameUtf8(stage),
  ]));
  return `m2.${stage}.${digest.slice(7)}`;
}

function effectPrepareRef(idempotencyKey: string): ExactRef<"effect"> | undefined {
  const digest = sha256Digest(concat([
    TEXT_ENCODER.encode(AUTHORITY_KEY_TAG),
    frameUtf8(idempotencyKey),
    frameUtf8("effect-prepare"),
  ]));
  const ref = Object.freeze({
    kind: "effect" as const,
    id: `m2effect.${digest.slice(7)}`,
    revision: 1,
  });
  const decoded = decodeExactRefV1(ref, "effect");
  return decoded.status === "ok" ? decoded.value : undefined;
}

function authorityBindingRef(idempotencyKey: string): ExactRef<"model-network-authority-binding"> {
  const digest = sha256Digest(concat([
    TEXT_ENCODER.encode(BINDING_REF_TAG),
    frameUtf8(idempotencyKey),
  ]));
  return Object.freeze({
    kind: "model-network-authority-binding",
    id: `m2authority.${digest.slice(7)}`,
    revision: 1,
  });
}

function effectReceiptRef(preimage: string): ExactRef<"effect-receipt"> {
  const digest = sha256Digest(concat([
    TEXT_ENCODER.encode(EFFECT_RECEIPT_TAG),
    frameUtf8(preimage),
  ]));
  return Object.freeze({
    kind: "effect-receipt",
    id: `m2effectreceipt.${digest.slice(7)}`,
    revision: 1,
  });
}

function moduleFingerprint(module: RuntimeModuleId): string {
  return sha256Digest(TEXT_ENCODER.encode(`${MODULE_FINGERPRINT_TAG}${module}`));
}

function copyRef<K extends string>(input: unknown, kind: K): ExactRef<K> | undefined {
  const decoded = decodeExactRefV1(input, kind);
  return decoded.status === "ok" ? decoded.value : undefined;
}

export function projectM2ModelReplayTerminalRefV1(raw: unknown): ExactRef<"operation"> {
  const values = readClosed(raw, ["schemaVersion", "operationRef"]);
  const ref = copyRef(values?.get("operationRef"), "operation");
  if (!values || values.get("schemaVersion") !== 1 || !ref) return rejectOptions();
  return ref;
}

function sameRef(left: ExactRef<string>, right: ExactRef<string>): boolean {
  return left.kind === right.kind && left.id === right.id && left.revision === right.revision;
}

function isDigest(value: unknown): value is Digest {
  return typeof value === "string" && DIGEST.test(value);
}

function deepFreezeCopy<T>(input: T, seen = new WeakMap<object, unknown>()): T {
  if (input === null || (typeof input !== "object" && typeof input !== "function")) return input;
  if (typeof input === "function") return input;
  const previous = seen.get(input);
  if (previous !== undefined) return previous as T;
  if (Array.isArray(input)) {
    const output: unknown[] = [];
    seen.set(input, output);
    for (const item of input) output.push(deepFreezeCopy(item, seen));
    return Object.freeze(output) as T;
  }
  const output: Record<string, unknown> = {};
  seen.set(input, output);
  for (const key of Reflect.ownKeys(input)) {
    if (typeof key !== "string") continue;
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    if (!isDataDescriptor(descriptor) || descriptor.enumerable !== true) continue;
    output[key] = deepFreezeCopy(descriptor.value, seen);
  }
  return Object.freeze(output) as T;
}

function unavailable(
  reasonCode: "POLICY_RECEIPT_UNAVAILABLE" | "SANDBOX_UNAVAILABLE" | "EFFECT_UNAVAILABLE" | "FENCE_UNAVAILABLE" | "HOST_CAPABILITY_MISSING",
  targetFingerprint: Digest,
  authorityDigest: Digest,
) {
  return Object.freeze({
    schemaVersion: 1 as const,
    kind: "unavailable" as const,
    reasonCode,
    targetFingerprint,
    authorityDigest,
  });
}

function authorityError(
  reasonCode: "AUTHORITY_INPUT_INVALID" | "AUTHORITY_RELATION_INVALID" | "AUTHORITY_OUTCOME_UNKNOWN",
  targetFingerprint: Digest,
  authorityDigest: Digest,
) {
  return Object.freeze({
    schemaVersion: 1 as const,
    kind: "error" as const,
    reasonCode,
    targetFingerprint,
    authorityDigest,
  });
}

function echoDigest(targetFingerprint: Digest): Digest {
  return sha256Digest(concat([
    TEXT_ENCODER.encode("prologue-m2-model-authority-digest-v1\0"),
    frameUtf8(targetFingerprint),
  ]));
}

function copyBindingSnapshot(input: unknown) {
  const values = readClosed(input, BINDING_INSPECT_KEYS);
  if (!values || values.get("schemaVersion") !== 1 || values.get("kind") !== "binding") return undefined;
  const authorityBindingRefValue = copyRef(values.get("authorityBindingRef"), "model-network-authority-binding");
  const attemptRef = copyRef(values.get("attemptRef"), "attempt");
  const sandboxLeaseRef = copyRef(values.get("sandboxLeaseRef"), "sandbox-lease");
  const policyReceiptRef = copyRef(values.get("policyReceiptRef"), "policy-receipt");
  const originalPreparedEffectRef = copyRef(values.get("originalPreparedEffectRef"), "effect");
  const dispatchFenceRef = copyRef(values.get("dispatchFenceRef"), "dispatch-fence");
  const phase = values.get("phase");
  const phases = ["bound", "claimed", "dispatching_ambiguous", "known_not_dispatched", "active", "terminal", "unknown"] as const;
  if (
    !authorityBindingRefValue || !attemptRef || !sandboxLeaseRef || !policyReceiptRef ||
    !originalPreparedEffectRef || !dispatchFenceRef || !isDigest(values.get("authorityBindingDigest")) ||
    !isDigest(values.get("dispatchFingerprint")) || !isDigest(values.get("receiptDigest")) ||
    typeof values.get("storeRevision") !== "number" || !phases.includes(phase as typeof phases[number])
  ) {
    return undefined;
  }
  return Object.freeze({
    schemaVersion: 1 as const,
    kind: "binding" as const,
    authorityBindingRef: authorityBindingRefValue,
    authorityBindingDigest: values.get("authorityBindingDigest") as Digest,
    attemptRef,
    sandboxLeaseRef,
    policyReceiptRef,
    originalPreparedEffectRef,
    dispatchFenceRef,
    dispatchFingerprint: values.get("dispatchFingerprint") as Digest,
    phase: phase as typeof phases[number],
    receiptDigest: values.get("receiptDigest") as Digest,
    storeRevision: values.get("storeRevision") as number,
  });
}

function persistOk(result: unknown): result is Readonly<{ status: "ok"; value: Readonly<{ record: Readonly<{ state: string; ref: ExactRef<"effect"> }>; effectRef: ExactRef<"effect">; storeRevision: number }> }> {
  const values = readClosed(result, ["status", "value"]);
  if (!values || values.get("status") !== "ok") return false;
  const value = readClosed(values.get("value"), ["record", "effectRef", "storeRevision"], ["terminal"]);
  return value !== undefined;
}

export function createM2ModelNetworkAuthorityPreparationPortV1(
  input: M2ModelNetworkAuthorityProducerDependenciesV1 | unknown,
): M2ModelNetworkAuthorityPreparationPortV1 {
  const root = readClosed(input, [
    "schemaVersion",
    "runtimeIdentity",
    "verifiedHostIdentity",
    "policyReceipts",
    "sandbox",
    "effects",
    "dispatchFences",
    "dispatchAuthority",
    "effectLineage",
    "context",
  ]);
  if (!root || root.get("schemaVersion") !== 1) return rejectOptions();
  const policyReceipts = captureMethods(root.get("policyReceipts"), ["issue", "inspect", "revoke"]);
  const sandbox = captureMethods(root.get("sandbox"), ["capabilities", "apply", "assert", "revoke"]);
  const fences = captureMethods(root.get("dispatchFences"), ["issue", "inspect", "revoke"]);
  const dispatchAuthority = captureMethods(root.get("dispatchAuthority"), ["bindPrepared", "inspectBinding", "inspect"]);
  const lineage = captureMethods(root.get("effectLineage"), ["inspectCurrent"]);
  const effects = readClosed(root.get("effects"), ["store", "runtimeOwner"]);
  const context = readClosed(root.get("context"), [
    "approvalPolicy",
    "rules",
    "permissionSnapshotRef",
    "sandboxRootRef",
    "sandboxMode",
    "hostCapabilityDigest",
    "ttlMs",
    "implementationRef",
  ]);
  const store = effects?.get("store");
  const runtimeOwner = effects?.get("runtimeOwner");
  const permissionSnapshotRef = copyRef(context?.get("permissionSnapshotRef"), "permission-snapshot");
  const sandboxRootRef = copyRef(context?.get("sandboxRootRef"), "authorized-root");
  const implementationRef = copyRef(context?.get("implementationRef"), "data-source-driver");
  const hostCapabilityDigest = context?.get("hostCapabilityDigest");
  const ttlMs = context?.get("ttlMs");
  if (
    !policyReceipts || !sandbox || !fences || !dispatchAuthority || !lineage || !effects || !context ||
    !store || !runtimeOwner || !permissionSnapshotRef || !sandboxRootRef || !implementationRef ||
    !isDigest(hostCapabilityDigest) || typeof ttlMs !== "number"
  ) {
    return rejectOptions();
  }
  const capturedContext = Object.freeze({
    approvalPolicy: context.get("approvalPolicy"),
    rules: context.get("rules") as readonly unknown[],
    permissionSnapshotRef,
    sandboxRootRef,
    sandboxMode: context.get("sandboxMode"),
    hostCapabilityDigest,
    ttlMs,
    implementationRef,
  });

  async function cleanupPrepared(idempotencyKey: string, fenceRef?: ExactRef<"dispatch-fence">, sandboxRef?: ExactRef<"sandbox-lease">, policyRef?: ExactRef<"policy-receipt">, effectRef?: ExactRef<"effect">): Promise<void> {
    if (fenceRef) {
      try { await invoke(fences!, "revoke", Object.freeze({ schemaVersion: 1, ref: fenceRef, idempotencyKey: ownerKey(idempotencyKey, "fence-revoke") })); } catch { /* best-effort owner cleanup */ }
    }
    if (sandboxRef) {
      try { await invoke(sandbox!, "revoke", Object.freeze({ schemaVersion: 1, ref: sandboxRef, idempotencyKey: ownerKey(idempotencyKey, "sandbox-revoke") })); } catch { /* best-effort owner cleanup */ }
    }
    if (policyRef) {
      try { await invoke(policyReceipts!, "revoke", Object.freeze({ schemaVersion: 1, ref: policyRef, idempotencyKey: ownerKey(idempotencyKey, "policy-revoke") })); } catch { /* best-effort owner cleanup */ }
    }
    if (effectRef) {
      await persistPreparedEffectTerminalV1(Object.freeze({
        store,
        runtimeOwner,
        command: Object.freeze({ kind: "cancel", effectRef, reasonCode: "authority-preparation-failed" }),
        idempotencyKey: ownerKey(idempotencyKey, "effect-prepared-cancel"),
      }));
    }
  }

  const port: M2ModelNetworkAuthorityPreparationPortV1 = Object.freeze({
    async prepare(raw: Parameters<M2ModelNetworkAuthorityPreparationPortV1["prepare"]>[0]) {
      const values = readClosed(raw, ["schemaVersion", "currentAttempt", "target", "request", "dispatch"]);
      const attempt = values ? readClosed(values.get("currentAttempt"), ["sessionRef", "operationRef", "attemptRef", "state"]) : undefined;
      const target = values ? readClosed(values.get("target"), ["kind", "origin"]) : undefined;
      const request = values ? readClosed(values.get("request"), [
        "adapterRef", "routeProfileRef", "networkRequestDigest", "requestBodyDigest", "credentialRef",
        "credentialUseTokenRef", "credentialAuthorizationReceiptDigest", "hostCapabilityDigest", "expiresAtMs",
      ]) : undefined;
      const dispatch = values ? readClosed(values.get("dispatch"), ["idempotencyKey"], ["dispatchFingerprint"]) : undefined;
      const sessionRef = copyRef(attempt?.get("sessionRef"), "session");
      const operationRef = copyRef(attempt?.get("operationRef"), "operation");
      const attemptRef = copyRef(attempt?.get("attemptRef"), "attempt");
      const origin = target?.get("origin");
      const idempotencyKey = dispatch?.get("idempotencyKey");
      const zero = "sha256:0000000000000000000000000000000000000000000000000000000000000000" as Digest;
      if (
        !values || values.get("schemaVersion") !== 1 || !attempt || attempt.get("state") !== "prepared" ||
        !target || target.get("kind") !== "network" || typeof origin !== "string" || !request ||
        !dispatch || !sessionRef || !operationRef || !attemptRef || typeof idempotencyKey !== "string"
      ) {
        return authorityError("AUTHORITY_INPUT_INVALID", zero, echoDigest(zero));
      }
      if (request.get("hostCapabilityDigest") !== capturedContext.hostCapabilityDigest) {
        const fp = fingerprintPolicyTarget(Object.freeze({ kind: "network", origin }));
        return unavailable("HOST_CAPABILITY_MISSING", fp, echoDigest(fp));
      }
      const targetFingerprint = fingerprintPolicyTarget(Object.freeze({ kind: "network" as const, origin }));
      const authorityDigest = echoDigest(targetFingerprint);
      const effectRef = effectPrepareRef(idempotencyKey);
      if (!effectRef) return authorityError("AUTHORITY_INPUT_INVALID", targetFingerprint, authorityDigest);
      const prepared = await persistPreparedEffectV1(Object.freeze({
        store,
        runtimeOwner,
        prepare: Object.freeze({
          schemaVersion: 1,
          sessionRef,
          operationRef,
          capability: Object.freeze({ kind: "network", operation: "connect" }),
          implementationRef: capturedContext.implementationRef,
          effectClass: "mutating_external",
          canonicalInput: Object.freeze({
            schemaVersion: 1,
            currentAttempt: Object.freeze({ sessionRef, operationRef, attemptRef, state: "prepared" }),
            targetFingerprint,
            request: deepFreezeCopy(Object.fromEntries(request)),
            dispatch: Object.freeze({ idempotencyKey, ...(dispatch.has("dispatchFingerprint") ? { dispatchFingerprint: dispatch.get("dispatchFingerprint") } : {}) }),
          }),
          permissionSnapshotRef: capturedContext.permissionSnapshotRef,
          idempotencyKey,
        }),
        effectRef,
        idempotencyKey: ownerKey(idempotencyKey, "effect-prepare"),
      }));
      if (!persistOk(prepared) || prepared.value.record.state !== "prepared") {
        return unavailable("EFFECT_UNAVAILABLE", targetFingerprint, authorityDigest);
      }
      const preparedRef = prepared.value.effectRef;
      let receipt: unknown;
      try {
        receipt = await invoke(policyReceipts, "issue", Object.freeze({
          schemaVersion: 1,
          approvalPolicy: capturedContext.approvalPolicy,
          capability: Object.freeze({ kind: "network", operation: "connect" }),
          target: Object.freeze({ kind: "network", origin }),
          rules: capturedContext.rules,
          ttlMs: capturedContext.ttlMs,
          idempotencyKey: ownerKey(idempotencyKey, "policy-issue"),
        }));
      } catch {
        await cleanupPrepared(idempotencyKey, undefined, undefined, undefined, preparedRef);
        return unavailable("POLICY_RECEIPT_UNAVAILABLE", targetFingerprint, authorityDigest);
      }
      const receiptValues = readClosed(receipt, RECEIPT_KEYS);
      const policyRef = copyRef(receiptValues?.get("ref"), "policy-receipt");
      const decision = receiptValues?.get("decision");
      const reasonCode = receiptValues?.get("reasonCode");
      if (
        !receiptValues || receiptValues.get("schemaVersion") !== 1 || receiptValues.get("receiptVersion") !== "policy-receipt-v1" ||
        receiptValues.get("evaluatorVersion") !== "policy-v1" || receiptValues.get("status") !== "active" ||
        !policyRef || receiptValues.get("targetFingerprint") !== targetFingerprint ||
        (decision !== "allow" && decision !== "ask" && decision !== "deny") ||
        typeof reasonCode !== "string" || !(POLICY_REASONS as readonly string[]).includes(reasonCode)
      ) {
        await cleanupPrepared(idempotencyKey, undefined, undefined, policyRef, preparedRef);
        return unavailable("POLICY_RECEIPT_UNAVAILABLE", targetFingerprint, authorityDigest);
      }
      if (decision === "deny" || decision === "ask") {
        const terminalReason = decision === "deny" ? "policy-denied" : "policy-approval-unavailable";
        const stage = decision === "deny" ? "effect-deny" : "effect-ask";
        const terminal = await persistPreparedEffectTerminalV1(Object.freeze({
          store,
          runtimeOwner,
          command: Object.freeze({ kind: "deny", effectRef: preparedRef, reasonCode: terminalReason }),
          idempotencyKey: ownerKey(idempotencyKey, stage),
        }));
        if (!persistOk(terminal) || terminal.value.record.state !== "denied") {
          return unavailable("EFFECT_UNAVAILABLE", targetFingerprint, authorityDigest);
        }
        if (decision === "deny") {
          const denyReason = (DENY_REASONS as readonly string[]).includes(reasonCode)
            ? reasonCode as typeof DENY_REASONS[number]
            : "POLICY_RULE_DENY";
          return Object.freeze({ schemaVersion: 1 as const, kind: "deny" as const, reasonCode: denyReason, targetFingerprint, authorityDigest });
        }
        return Object.freeze({ schemaVersion: 1 as const, kind: "ask" as const, reasonCode: "POLICY_RULE_ASK" as const, targetFingerprint, authorityDigest });
      }
      let capabilities: unknown;
      try {
        capabilities = await invoke(sandbox, "capabilities", Object.freeze({ schemaVersion: 1 }));
      } catch {
        await cleanupPrepared(idempotencyKey, undefined, undefined, policyRef, preparedRef);
        return unavailable("SANDBOX_UNAVAILABLE", targetFingerprint, authorityDigest);
      }
      const capabilityValues = readClosed(capabilities as object, ["schemaVersion", "hostSandboxVersion", "osAdapter", "provenBoundaries"], ["schemaVersion", "hostSandboxVersion", "osAdapter", "provenBoundaries"]);
      const osAdapter = capabilityValues?.get("osAdapter");
      const proven = capabilityValues?.get("provenBoundaries");
      if (
        !capabilityValues
        || capabilityValues.get("schemaVersion") !== 1
        || capabilityValues.get("hostSandboxVersion") !== "host-sandbox-v1"
        || osAdapter !== "none"
        || !Array.isArray(proven)
        || proven.length !== 0
      ) {
        await cleanupPrepared(idempotencyKey, undefined, undefined, policyRef, preparedRef);
        return unavailable("SANDBOX_UNAVAILABLE", targetFingerprint, authorityDigest);
      }
      let lease: unknown;
      try {
        lease = await invoke(sandbox, "apply", Object.freeze({
          schemaVersion: 1,
          rootRef: capturedContext.sandboxRootRef,
          mode: capturedContext.sandboxMode,
          expectedCapabilityDigest: capturedContext.hostCapabilityDigest,
          ttlMs: capturedContext.ttlMs,
          idempotencyKey: ownerKey(idempotencyKey, "sandbox-apply"),
        }));
      } catch {
        await cleanupPrepared(idempotencyKey, undefined, undefined, policyRef, preparedRef);
        return unavailable("SANDBOX_UNAVAILABLE", targetFingerprint, authorityDigest);
      }
      const leaseValues = readClosed(lease as object, ["schemaVersion", "leaseVersion", "ref", "rootRef", "mode", "expectedCapabilityDigest", "issuedAtMonotonicMs", "expiresAtMonotonicMs", "status"]);
      const sandboxLeaseRef = copyRef(leaseValues?.get("ref"), "sandbox-lease");
      if (!leaseValues || leaseValues.get("status") !== "active" || !sandboxLeaseRef) {
        await cleanupPrepared(idempotencyKey, undefined, undefined, policyRef, preparedRef);
        return unavailable("SANDBOX_UNAVAILABLE", targetFingerprint, authorityDigest);
      }
      try {
        const asserted = await invoke(sandbox, "assert", Object.freeze({
          schemaVersion: 1,
          ref: sandboxLeaseRef,
          rootRef: capturedContext.sandboxRootRef,
          mode: capturedContext.sandboxMode,
          expectedCapabilityDigest: capturedContext.hostCapabilityDigest,
        }));
        const assertedValues = readClosed(asserted as object, ["schemaVersion", "leaseVersion", "ref", "status"]);
        if (!assertedValues || assertedValues.get("status") !== "active") {
          await cleanupPrepared(idempotencyKey, undefined, sandboxLeaseRef, policyRef, preparedRef);
          return unavailable("SANDBOX_UNAVAILABLE", targetFingerprint, authorityDigest);
        }
      } catch {
        await cleanupPrepared(idempotencyKey, undefined, sandboxLeaseRef, policyRef, preparedRef);
        return unavailable("SANDBOX_UNAVAILABLE", targetFingerprint, authorityDigest);
      }
      if (preparedRef.revision > 2147483645) {
        await cleanupPrepared(idempotencyKey, undefined, sandboxLeaseRef, policyRef, preparedRef);
        return authorityError("AUTHORITY_RELATION_INVALID", targetFingerprint, authorityDigest);
      }
      const plannedDispatchingEffectRef = Object.freeze({ kind: "effect" as const, id: preparedRef.id, revision: preparedRef.revision + 2 });
      const dispatchFingerprintInput = dispatch.get("dispatchFingerprint");
      const executeFenceInputHash = sha256Digest(TEXT_ENCODER.encode(
        `${FENCE_HASH_PREFIX}${attemptRef.id}\0${String(attemptRef.revision)}\0${typeof dispatchFingerprintInput === "string" ? dispatchFingerprintInput : targetFingerprint}`,
      ));
      let fence: unknown;
      try {
        fence = await invoke(fences, "issue", Object.freeze({
          schemaVersion: 1,
          effectRef: plannedDispatchingEffectRef,
          effectRevision: plannedDispatchingEffectRef.revision,
          inputHash: executeFenceInputHash,
          idempotencyKey: ownerKey(idempotencyKey, "fence-issue"),
        }));
      } catch {
        await cleanupPrepared(idempotencyKey, undefined, sandboxLeaseRef, policyRef, preparedRef);
        return unavailable("FENCE_UNAVAILABLE", targetFingerprint, authorityDigest);
      }
      const fenceValues = readClosed(fence as object, ["schemaVersion", "fenceVersion", "ref", "effectRef", "effectRevision", "inputHash", "status"]);
      const dispatchFenceRef = copyRef(fenceValues?.get("ref"), "dispatch-fence");
      if (!fenceValues || fenceValues.get("status") !== "active" || !dispatchFenceRef) {
        await cleanupPrepared(idempotencyKey, undefined, sandboxLeaseRef, policyRef, preparedRef);
        return unavailable("FENCE_UNAVAILABLE", targetFingerprint, authorityDigest);
      }
      const bindingRef = authorityBindingRef(idempotencyKey);
      const guardCheck = computeModelNetworkGuardDigestV1(Object.freeze({
        schemaVersion: 1,
        networkRequestDigest: request.get("networkRequestDigest"),
        credentialUseTokenRef: request.get("credentialUseTokenRef"),
        credentialAuthorizationReceiptDigest: request.get("credentialAuthorizationReceiptDigest"),
        enforcementLeaseRef: sandboxLeaseRef,
        policyReceiptRef: policyRef,
        effectRef: preparedRef,
        targetFingerprint,
        hostCapabilityDigest: request.get("hostCapabilityDigest"),
        expiresAtMs: request.get("expiresAtMs"),
      }));
      if (guardCheck.status !== "ok") {
        await cleanupPrepared(idempotencyKey, dispatchFenceRef, sandboxLeaseRef, policyRef, preparedRef);
        return authorityError("AUTHORITY_RELATION_INVALID", targetFingerprint, authorityDigest);
      }
      const dispatchCheck = computeModelNetworkDispatchFingerprintV1(Object.freeze({
        schemaVersion: 1,
        attemptRef,
        dispatchFenceRef,
        networkRequestDigest: request.get("networkRequestDigest"),
        guardDigest: guardCheck.value.guardDigest,
      }));
      if (dispatchCheck.status !== "ok") {
        await cleanupPrepared(idempotencyKey, dispatchFenceRef, sandboxLeaseRef, policyRef, preparedRef);
        return authorityError("AUTHORITY_RELATION_INVALID", targetFingerprint, authorityDigest);
      }
      const fingerprint = dispatchCheck.value.dispatchFingerprint;
      let bound: ReturnType<typeof copyBindingSnapshot>;
      try {
        bound = copyBindingSnapshot(await invoke(dispatchAuthority, "bindPrepared", Object.freeze({
          schemaVersion: 1,
          authorityBindingRef: bindingRef,
          attemptRef,
          sandboxLeaseRef,
          policyReceiptRef: policyRef,
          originalPreparedEffectRef: preparedRef,
          dispatchFenceRef,
          dispatchFingerprint: fingerprint,
        })));
      } catch {
        await cleanupPrepared(idempotencyKey, dispatchFenceRef, sandboxLeaseRef, policyRef, preparedRef);
        return authorityError("AUTHORITY_OUTCOME_UNKNOWN", targetFingerprint, authorityDigest);
      }
      if (!bound || bound.phase !== "bound" || bound.authorityBindingRef.revision !== 1 || !sameRef(bound.originalPreparedEffectRef, preparedRef)) {
        await cleanupPrepared(idempotencyKey, dispatchFenceRef, sandboxLeaseRef, policyRef, preparedRef);
        return authorityError("AUTHORITY_RELATION_INVALID", targetFingerprint, authorityDigest);
      }
      const authorized = await persistPreparedEffectAuthorizeByPolicyV1(Object.freeze({
        store,
        runtimeOwner,
        command: Object.freeze({ kind: "authorize-by-policy", effectRef: preparedRef, policyReceiptRef: policyRef }),
        idempotencyKey: ownerKey(idempotencyKey, "effect-authorize"),
      }));
      if (!persistOk(authorized) || authorized.value.record.state !== "authorized") {
        return authorityError("AUTHORITY_OUTCOME_UNKNOWN", targetFingerprint, authorityDigest);
      }
      const begun = await persistEffectBeginDispatchV1(Object.freeze({
        store,
        runtimeOwner,
        command: Object.freeze({ kind: "begin-dispatch", effectRef: authorized.value.effectRef, fenceRef: dispatchFenceRef }),
        idempotencyKey: ownerKey(idempotencyKey, "effect-begin-dispatch"),
      }));
      if (!persistOk(begun) || begun.value.record.state !== "dispatching") {
        return authorityError("AUTHORITY_OUTCOME_UNKNOWN", targetFingerprint, authorityDigest);
      }
      return Object.freeze({
        schemaVersion: 1 as const,
        kind: "authorized" as const,
        sandboxLeaseRef,
        policyReceiptRef: policyRef,
        authorityBindingRef: bound.authorityBindingRef,
        authorityBindingDigest: bound.authorityBindingDigest,
        originalPreparedEffectRef: preparedRef,
        currentEffectRef: begun.value.effectRef,
        dispatchFenceRef,
        dispatchFingerprint: fingerprint,
        targetFingerprint,
        authorityDigest,
      });
    },
    async inspectBinding(raw: Parameters<M2ModelNetworkAuthorityPreparationPortV1["inspectBinding"]>[0]) {
      const values = readClosed(raw, ["schemaVersion", "authorityBindingRef"]);
      const ref = copyRef(values?.get("authorityBindingRef"), "model-network-authority-binding");
      if (!values || values.get("schemaVersion") !== 1 || !ref) return rejectOptions();
      const snapshot = copyBindingSnapshot(await invoke(dispatchAuthority, "inspectBinding", Object.freeze({
        schemaVersion: 1,
        authorityBindingRef: ref,
      })));
      if (!snapshot) return rejectOptions();
      return snapshot;
    },
    async recoverPrepared(raw: Parameters<M2ModelNetworkAuthorityPreparationPortV1["recoverPrepared"]>[0]) {
      const values = readClosed(raw, ["schemaVersion", "currentAttempt", "authorityBindingRef", "originalPreparedEffectRef", "currentEffectRef"]);
      const attempt = values ? readClosed(values.get("currentAttempt"), ["sessionRef", "operationRef", "attemptRef", "state"]) : undefined;
      const authorityRef = copyRef(values?.get("authorityBindingRef"), "model-network-authority-binding");
      const original = copyRef(values?.get("originalPreparedEffectRef"), "effect");
      const current = copyRef(values?.get("currentEffectRef"), "effect");
      const attemptRef = copyRef(attempt?.get("attemptRef"), "attempt");
      if (!values || values.get("schemaVersion") !== 1 || !attempt || attempt.get("state") !== "prepared" || !authorityRef || !original || !current || !attemptRef) {
        return rejectOptions();
      }
      const stored = copyBindingSnapshot(await invoke(dispatchAuthority, "inspectBinding", Object.freeze({
        schemaVersion: 1,
        authorityBindingRef: authorityRef,
      })));
      if (!stored || !sameRef(stored.originalPreparedEffectRef, original) || (stored.phase !== "bound" && stored.phase !== "claimed" && stored.phase !== "known_not_dispatched")) {
        return rejectOptions();
      }
      const lineageResult = await invoke<unknown>(lineage, "inspectCurrent", Object.freeze({
        schemaVersion: 1,
        originalPreparedEffectRef: original,
      }));
      const lineageValues = readClosed(lineageResult as object, ["status", "value"]);
      const snapshot = lineageValues?.get("status") === "ok" ? readClosed(lineageValues.get("value"), [
        "schemaVersion", "originalPreparedEffectRef", "currentEffectRef", "state", "sessionRef", "operationRef", "inputHash", "storeRevision",
      ], ["policyReceiptRef", "fenceRef", "terminalReceiptRef"]) : undefined;
      const currentFromOwner = copyRef(snapshot?.get("currentEffectRef"), "effect");
      if (!currentFromOwner || !sameRef(currentFromOwner, current)) return rejectOptions();
      return Object.freeze({
        schemaVersion: 1 as const,
        kind: "bound_known_not_dispatched" as const,
        attemptRef: stored.attemptRef,
        authorityBindingRef: stored.authorityBindingRef,
        authorityBindingDigest: stored.authorityBindingDigest,
        sandboxLeaseRef: stored.sandboxLeaseRef,
        policyReceiptRef: stored.policyReceiptRef,
        originalPreparedEffectRef: stored.originalPreparedEffectRef,
        currentEffectRef: current,
        dispatchFenceRef: stored.dispatchFenceRef,
        dispatchFingerprint: stored.dispatchFingerprint,
        receiptDigest: stored.receiptDigest,
        storeRevision: stored.storeRevision,
      });
    },
    async complete(raw: Parameters<M2ModelNetworkAuthorityPreparationPortV1["complete"]>[0]) {
      const values = readClosed(raw, [
        "schemaVersion", "currentAttempt", "authorityBindingRef", "authorityBindingDigest",
        "originalPreparedEffectRef", "currentEffectRef", "dispatchFenceRef", "dispatchFingerprint", "idempotencyKey",
      ]);
      if (values && Object.prototype.hasOwnProperty.call(raw, "observation")) return rejectOptions();
      const attempt = values ? readClosed(values.get("currentAttempt"), ["sessionRef", "operationRef", "attemptRef", "state"]) : undefined;
      const authorityRef = copyRef(values?.get("authorityBindingRef"), "model-network-authority-binding");
      const original = copyRef(values?.get("originalPreparedEffectRef"), "effect");
      const current = copyRef(values?.get("currentEffectRef"), "effect");
      const fenceRef = copyRef(values?.get("dispatchFenceRef"), "dispatch-fence");
      const digest = values?.get("authorityBindingDigest");
      const fingerprint = values?.get("dispatchFingerprint");
      const idempotencyKey = values?.get("idempotencyKey");
      const state = attempt?.get("state");
      if (
        !values || values.get("schemaVersion") !== 1 || !attempt || !authorityRef || !original || !current ||
        !fenceRef || !isDigest(digest) || !isDigest(fingerprint) || typeof idempotencyKey !== "string" ||
        (state !== "dispatched" && state !== "unknown" && state !== "cancelled")
      ) {
        return Object.freeze({ schemaVersion: 1 as const, kind: "error" as const, reasonCode: "LIFECYCLE_RELATION_INVALID" as const });
      }
      const stored = copyBindingSnapshot(await invoke(dispatchAuthority, "inspectBinding", Object.freeze({
        schemaVersion: 1,
        authorityBindingRef: authorityRef,
      })));
      if (!stored || stored.authorityBindingDigest !== digest || !sameRef(stored.originalPreparedEffectRef, original)) {
        return Object.freeze({ schemaVersion: 1 as const, kind: "error" as const, reasonCode: "LIFECYCLE_RELATION_INVALID" as const });
      }
      const lineageResult = await invoke<unknown>(lineage, "inspectCurrent", Object.freeze({
        schemaVersion: 1,
        originalPreparedEffectRef: original,
      }));
      const lineageValues = readClosed(lineageResult as object, ["status", "value"]);
      const snapshot = lineageValues?.get("status") === "ok"
        ? readClosed(lineageValues.get("value"), [
          "schemaVersion", "originalPreparedEffectRef", "currentEffectRef", "state", "sessionRef", "operationRef", "inputHash", "storeRevision",
        ], ["policyReceiptRef", "fenceRef", "terminalReceiptRef"])
        : undefined;
      const ownerCurrent = copyRef(snapshot?.get("currentEffectRef"), "effect");
      const ownerState = snapshot?.get("state");
      if (!ownerCurrent) {
        return Object.freeze({ schemaVersion: 1 as const, kind: "error" as const, reasonCode: "LIFECYCLE_OUTCOME_UNKNOWN" as const });
      }
      if (ownerState === "prepared" && state === "cancelled") {
        const terminal = await persistPreparedEffectTerminalV1(Object.freeze({
          store,
          runtimeOwner,
          command: Object.freeze({ kind: "cancel", effectRef: ownerCurrent, reasonCode: "authority-preparation-failed" }),
          idempotencyKey: ownerKey(idempotencyKey, "effect-prepared-cancel"),
        }));
        if (!persistOk(terminal)) {
          return Object.freeze({ schemaVersion: 1 as const, kind: "error" as const, reasonCode: "LIFECYCLE_OUTCOME_UNKNOWN" as const });
        }
        await cleanupPrepared(idempotencyKey, stored.dispatchFenceRef, stored.sandboxLeaseRef, stored.policyReceiptRef);
        return Object.freeze({
          schemaVersion: 1 as const,
          kind: "settled" as const,
          outcome: "failed" as const,
          currentEffectRef: terminal.value.effectRef,
          effectReceiptRef: effectReceiptRef(`${terminal.value.effectRef.id}:${terminal.value.storeRevision}`),
          storeRevision: terminal.value.storeRevision,
        });
      }
      let inspection: unknown;
      try {
        inspection = await invoke(dispatchAuthority, "inspect", Object.freeze({
          schemaVersion: 1,
          authorityBindingRef: authorityRef,
          authorityBindingDigest: digest,
        }));
      } catch {
        const required = await persistEffectRequireReconciliationV1(Object.freeze({
          store,
          runtimeOwner,
          command: Object.freeze({ kind: "require-reconciliation", effectRef: ownerCurrent }),
          idempotencyKey: ownerKey(idempotencyKey, "effect-reconciliation"),
        }));
        if (!persistOk(required)) {
          return Object.freeze({ schemaVersion: 1 as const, kind: "error" as const, reasonCode: "LIFECYCLE_OUTCOME_UNKNOWN" as const });
        }
        return Object.freeze({
          schemaVersion: 1 as const,
          kind: "reconciliation_required" as const,
          currentEffectRef: required.value.effectRef,
          storeRevision: required.value.storeRevision,
        });
      }
      const inspected = readClosed(inspection as object, ["schemaVersion", "status", "receiptDigest", "storeRevision"], ["dispatchReceiptRef", "terminal", "reasonCode"]);
      const status = inspected?.get("status");
      if (status === "known_not_dispatched" || status === "dispatched_terminal") {
        const outcome = status === "dispatched_terminal" && inspected?.get("terminal") === "ended" ? "settle-succeeded" : "settle-failed";
        const settled = await persistEffectSettleV1(Object.freeze({
          store,
          runtimeOwner,
          command: Object.freeze({
            kind: outcome,
            effectRef: ownerCurrent,
            effectReceiptRef: effectReceiptRef(`${ownerCurrent.id}:${String(inspected?.get("storeRevision") ?? 0)}`),
          }),
          idempotencyKey: ownerKey(idempotencyKey, outcome === "settle-succeeded" ? "effect-settle-success" : "effect-settle-failure"),
        }));
        if (!persistOk(settled)) {
          return Object.freeze({ schemaVersion: 1 as const, kind: "error" as const, reasonCode: "LIFECYCLE_OUTCOME_UNKNOWN" as const });
        }
        try {
          await invoke(fences, "revoke", Object.freeze({ schemaVersion: 1, ref: stored.dispatchFenceRef, idempotencyKey: ownerKey(idempotencyKey, "fence-revoke") }));
          await invoke(sandbox, "revoke", Object.freeze({ schemaVersion: 1, ref: stored.sandboxLeaseRef, idempotencyKey: ownerKey(idempotencyKey, "sandbox-revoke") }));
          await invoke(policyReceipts, "revoke", Object.freeze({ schemaVersion: 1, ref: stored.policyReceiptRef, idempotencyKey: ownerKey(idempotencyKey, "policy-revoke") }));
        } catch {
          return Object.freeze({ schemaVersion: 1 as const, kind: "error" as const, reasonCode: "LIFECYCLE_OUTCOME_UNKNOWN" as const });
        }
        return Object.freeze({
          schemaVersion: 1 as const,
          kind: "settled" as const,
          outcome: outcome === "settle-succeeded" ? "succeeded" as const : "failed" as const,
          currentEffectRef: settled.value.effectRef,
          effectReceiptRef: effectReceiptRef(`${settled.value.effectRef.id}:${settled.value.storeRevision}`),
          storeRevision: settled.value.storeRevision,
        });
      }
      const required = await persistEffectRequireReconciliationV1(Object.freeze({
        store,
        runtimeOwner,
        command: Object.freeze({ kind: "require-reconciliation", effectRef: ownerCurrent }),
        idempotencyKey: ownerKey(idempotencyKey, "effect-reconciliation"),
      }));
      if (!persistOk(required)) {
        return Object.freeze({ schemaVersion: 1 as const, kind: "error" as const, reasonCode: "LIFECYCLE_OUTCOME_UNKNOWN" as const });
      }
      return Object.freeze({
        schemaVersion: 1 as const,
        kind: "reconciliation_required" as const,
        currentEffectRef: required.value.effectRef,
        storeRevision: required.value.storeRevision,
      });
    },
  });
  return port;
}

export function createM2SessionHostCapabilityTruthProducerV1(input: unknown): M2SessionHostCapabilityTruthPortV1 {
  const root = readClosed(input, ["truth"]);
  const truth = root ? readClosed(root.get("truth"), ["schemaVersion", "manifestDigest", "negotiatedDigest", "capabilities"]) : undefined;
  const capabilities = truth ? ((): readonly M2SessionHostCapabilityTruthV1["capabilities"][number][] | undefined => {
    const rows = truth.get("capabilities");
    if (!Array.isArray(rows)) return undefined;
    const output: M2SessionHostCapabilityTruthV1["capabilities"][number][] = [];
    const seen = new Set<string>();
    let previous: string | undefined;
    for (const row of rows) {
      const values = readClosed(row, ["id", "major", "minor"]);
      const id = values?.get("id");
      const major = values?.get("major");
      const minor = values?.get("minor");
      if (!values || typeof id !== "string" || !CAPABILITY_ID.test(id) || TEXT_ENCODER.encode(id).byteLength < 1 || TEXT_ENCODER.encode(id).byteLength > 128) return undefined;
      if (major !== 1 || typeof minor !== "number" || !Number.isSafeInteger(minor) || minor < 0 || minor > 65535) return undefined;
      if (seen.has(id) || (previous !== undefined && previous > id)) return undefined;
      seen.add(id);
      previous = id;
      output.push(Object.freeze({ id, major: 1 as const, minor }));
    }
    return Object.freeze(output);
  })() : undefined;
  if (
    !root || !truth || truth.get("schemaVersion") !== 1 || !isDigest(truth.get("manifestDigest")) ||
    !isDigest(truth.get("negotiatedDigest")) || !capabilities
  ) {
    return rejectOptions();
  }
  const captured: M2SessionHostCapabilityTruthV1 = Object.freeze({
    schemaVersion: 1,
    manifestDigest: truth.get("manifestDigest") as Digest,
    negotiatedDigest: truth.get("negotiatedDigest") as Digest,
    capabilities,
  });
  let live = true;
  const port = Object.freeze({
    async inspect(raw: Readonly<{ signal?: AbortSignal }>) {
      if (!live) throw createRuntimeHostError("RUNTIME_NOT_READY");
      const values = raw === undefined ? new Map() : readClosed(raw, [], ["signal"]);
      const signal = values?.get("signal");
      if (signal instanceof AbortSignal && signal.aborted) {
        throw Object.freeze({ code: "RECOVERY_STATUS_CANCELLED" as const });
      }
      return deepFreezeCopy(captured);
    },
    invalidate() {
      live = false;
    },
  });
  return port;
}

function projectSessionTruth(receipt: ReturnType<typeof validateHostHandshakeReceipt>): M2SessionHostCapabilityTruthV1 {
  const capabilities = [...receipt.manifest.capabilities]
    .map((row) => Object.freeze({ id: row.id, major: 1 as const, minor: row.minor }))
    .sort((left, right) => (left.id < right.id ? -1 : left.id > right.id ? 1 : 0));
  return Object.freeze({
    schemaVersion: 1,
    manifestDigest: receipt.manifest.manifestDigest as Digest,
    negotiatedDigest: receipt.negotiatedDigest as Digest,
    capabilities: Object.freeze(capabilities),
  });
}

export function createM2ModelRuntimeAttachmentV1(input: unknown): RuntimeAdapterAttachment & Readonly<{
  source: M2ModelCallSourceV1;
  binding: M2AcceptedModelRuntimeBindingV1;
}> {
  const values = readClosed(input, [
    "identity", "verifiedHostIdentity", "host", "store", "runtimeOwner", "operations", "resolution",
    "modelInput", "toolSchemas", "contractSchemas", "credential", "resultResources", "usage", "structuredOutput",
    "policyReceipts", "sandbox", "dispatchFences", "modelNetworkHost", "context",
  ]);
  if (!values) return rejectOptions();
  const host = values.get("host") as PrologueHost;
  void Object.getOwnPropertyDescriptor(host, ITEM04_RESULT_RESOURCE_STORE_SOURCE);
  const dispatchAuthority = createM2MemoryDispatchAuthorityPortV1() as M2ModelNetworkDurableDispatchAuthorityPortV1;
  const effectLineage = createEffectCurrentLineagePortV1(Object.freeze({
    store: values.get("store"),
    runtimeOwner: values.get("runtimeOwner"),
  }));
  const authorityPreparation = createM2ModelNetworkAuthorityPreparationPortV1(Object.freeze({
    schemaVersion: 1,
    runtimeIdentity: values.get("identity"),
    verifiedHostIdentity: values.get("verifiedHostIdentity"),
    policyReceipts: values.get("policyReceipts"),
    sandbox: values.get("sandbox"),
    effects: Object.freeze({ store: values.get("store"), runtimeOwner: values.get("runtimeOwner") }),
    dispatchFences: values.get("dispatchFences"),
    dispatchAuthority,
    effectLineage,
    context: values.get("context"),
  }));
  const modelNetworkHost = values.get("modelNetworkHost") as ModelNetworkHostPort;
  const binding = createM2AcceptedModelRuntimeBindingV1(Object.freeze({
    schemaVersion: 1,
    runtimeIdentity: values.get("identity") as RuntimeIdentity,
    verifiedHostIdentity: values.get("verifiedHostIdentity") as VerifiedHostIdentity,
    modelNetworkHost,
    authorityPreparation,
    effectLineage,
  }));
  const source = createM2ModelCallSourceV1(Object.freeze({
    schemaVersion: 1,
    runtimeBinding: binding,
    operations: values.get("operations"),
    resolution: values.get("resolution"),
    modelInput: values.get("modelInput"),
    toolSchemas: values.get("toolSchemas"),
    contractSchemas: values.get("contractSchemas"),
    credential: values.get("credential"),
    resultResources: values.get("resultResources"),
    usage: values.get("usage"),
    structuredOutput: values.get("structuredOutput"),
  }) as never);
  let detached = false;
  return Object.freeze({
    module: "model" as const,
    adapterId: "m2.model.source",
    fingerprint: moduleFingerprint("model"),
    source,
    binding,
    async detach() {
      if (detached) return;
      detached = true;
      invalidateM2AcceptedModelRuntimeBindingV1(binding);
    },
  });
}

function bindM2PolicyReceipts(
  host: PrologueHost,
  identity: RuntimeIdentity,
  verified: VerifiedHostIdentity,
): ReturnType<typeof createPolicyReceiptService> {
  const receiptPort = createM2MemoryPolicyReceiptPortV1(Object.freeze({
    clock: host.clock,
    ownerDigest: identity.namespaceDigest,
    runtimeInstanceId: identity.runtimeInstanceId,
    hostInstanceEpoch: verified.hostInstanceId,
  }));
  return createPolicyReceiptService(Object.freeze({ receiptPort }));
}

function createM2MemorySandboxLeasePortV1(clock: { now(): { monotonicMs: number } }): object {
  type LeaseRow = {
    ref: ExactRef<"sandbox-lease">;
    rootRef: ExactRef<"authorized-root">;
    mode: string;
    expectedCapabilityDigest: string;
    ttlMs: number;
    issuedAtMonotonicMs: number;
    expiresAtMonotonicMs: number;
    status: "active" | "expired" | "revoked";
  };
  const rows = new Map<string, LeaseRow>();
  function failLease(): never {
    throw createRuntimeHostError("HOST_CAPABILITY_MISSING");
  }
  function nowMs(): number {
    const value = clock.now().monotonicMs;
    if (!Number.isSafeInteger(value) || value < 0) failLease();
    return value;
  }
  function findRow(ref: ExactRef<"sandbox-lease">): LeaseRow | undefined {
    for (const row of rows.values()) {
      if (row.ref.id === ref.id && row.ref.revision === ref.revision) return row;
    }
    return undefined;
  }
  function snapshot(row: LeaseRow): object {
    return Object.freeze({
      schemaVersion: 1 as const,
      leaseVersion: "sandbox-lease-v1" as const,
      ref: Object.freeze({ kind: "sandbox-lease" as const, id: row.ref.id, revision: row.ref.revision }),
      rootRef: Object.freeze({ kind: "authorized-root" as const, id: row.rootRef.id, revision: row.rootRef.revision }),
      mode: row.mode,
      expectedCapabilityDigest: row.expectedCapabilityDigest,
      issuedAtMonotonicMs: row.issuedAtMonotonicMs,
      expiresAtMonotonicMs: row.expiresAtMonotonicMs,
      status: row.status,
    });
  }
  return Object.freeze({
    async capabilities(): Promise<object> {
      return Object.freeze({
        schemaVersion: 1 as const,
        hostSandboxVersion: "host-sandbox-v1" as const,
        osAdapter: "none" as const,
        provenBoundaries: Object.freeze([]),
      });
    },
    async apply(raw: unknown): Promise<object> {
      const compiled = compileApplySandboxIntentV1(raw);
      if (compiled.status !== "ok") failLease();
      const intent = compiled.value;
      const existing = rows.get(intent.idempotencyKey);
      if (existing) {
        if (
          existing.rootRef.id !== intent.rootRef.id
          || existing.rootRef.revision !== intent.rootRef.revision
          || existing.mode !== intent.mode
          || existing.expectedCapabilityDigest !== intent.expectedCapabilityDigest
          || existing.ttlMs !== intent.ttlMs
        ) {
          failLease();
        }
        if (existing.status === "active" && nowMs() >= existing.expiresAtMonotonicMs) existing.status = "expired";
        return snapshot(existing);
      }
      const issuedAtMonotonicMs = nowMs();
      if (intent.ttlMs > Number.MAX_SAFE_INTEGER - issuedAtMonotonicMs) failLease();
      const row: LeaseRow = {
        ref: Object.freeze({ kind: "sandbox-lease", id: `lease:${intent.idempotencyKey}`, revision: 1 }),
        rootRef: intent.rootRef,
        mode: intent.mode,
        expectedCapabilityDigest: intent.expectedCapabilityDigest,
        ttlMs: intent.ttlMs,
        issuedAtMonotonicMs,
        expiresAtMonotonicMs: issuedAtMonotonicMs + intent.ttlMs,
        status: "active",
      };
      rows.set(intent.idempotencyKey, row);
      return snapshot(row);
    },
    async assert(raw: unknown): Promise<object> {
      const values = readClosed(raw, ["schemaVersion", "ref", "rootRef", "mode", "expectedCapabilityDigest"]);
      const ref = copyRef(values?.get("ref"), "sandbox-lease");
      const rootRef = copyRef(values?.get("rootRef"), "authorized-root");
      const classified = values === undefined
        ? undefined
        : classifySandboxModeV1(Object.freeze({ sandboxMode: values.get("mode") }));
      const digest = values?.get("expectedCapabilityDigest");
      if (
        values === undefined
        || values.get("schemaVersion") !== 1
        || ref === undefined
        || rootRef === undefined
        || classified === undefined
        || classified.status !== "ok"
        || typeof digest !== "string"
        || !/^sha256:[0-9a-f]{64}$/.test(digest)
      ) {
        failLease();
      }
      const row = findRow(ref);
      if (row === undefined) failLease();
      if (row.status === "active" && nowMs() >= row.expiresAtMonotonicMs) row.status = "expired";
      if (row.status !== "active") failLease();
      if (
        row.rootRef.id !== rootRef.id
        || row.rootRef.revision !== rootRef.revision
        || row.mode !== classified.value.sandboxMode
        || row.expectedCapabilityDigest !== digest
      ) {
        failLease();
      }
      return Object.freeze({
        schemaVersion: 1 as const,
        leaseVersion: "sandbox-lease-v1" as const,
        ref: Object.freeze({ kind: "sandbox-lease" as const, id: row.ref.id, revision: row.ref.revision }),
        status: "active" as const,
      });
    },
    async revoke(raw: unknown): Promise<object> {
      const compiled = compileRevokeSandboxLeaseInputV1(raw);
      if (compiled.status !== "ok") failLease();
      const row = findRow(compiled.value.ref);
      if (row === undefined) failLease();
      if (row.status === "active" && nowMs() >= row.expiresAtMonotonicMs) row.status = "expired";
      if (row.status === "active") row.status = "revoked";
      return snapshot(row);
    },
  });
}

function createM2MemoryDispatchFencePortV1(): object {
  type FenceRow = {
    ref: ExactRef<"dispatch-fence">;
    effectRef: ExactRef<"effect">;
    effectRevision: number;
    inputHash: string;
    status: "active" | "revoked";
  };
  const rows = new Map<string, FenceRow>();
  function failFence(): never {
    throw createRuntimeHostError("HOST_CAPABILITY_MISSING");
  }
  function findRow(ref: ExactRef<"dispatch-fence">): FenceRow | undefined {
    for (const row of rows.values()) {
      if (row.ref.id === ref.id && row.ref.revision === ref.revision) return row;
    }
    return undefined;
  }
  function snapshot(row: FenceRow): object {
    return Object.freeze({
      schemaVersion: 1 as const,
      fenceVersion: "dispatch-fence-v1" as const,
      ref: Object.freeze({ kind: "dispatch-fence" as const, id: row.ref.id, revision: row.ref.revision }),
      effectRef: Object.freeze({ kind: "effect" as const, id: row.effectRef.id, revision: row.effectRef.revision }),
      effectRevision: row.effectRevision,
      inputHash: row.inputHash,
      status: row.status,
    });
  }
  return Object.freeze({
    async issue(raw: unknown): Promise<object> {
      const compiled = compileIssueDispatchFenceIntentV1(raw);
      if (compiled.status !== "ok") failFence();
      const intent = compiled.value;
      const existing = rows.get(intent.idempotencyKey);
      if (existing) {
        if (
          existing.effectRef.id !== intent.effectRef.id
          || existing.effectRef.revision !== intent.effectRef.revision
          || existing.effectRevision !== intent.effectRevision
          || existing.inputHash !== intent.inputHash
        ) {
          failFence();
        }
        return snapshot(existing);
      }
      const row: FenceRow = {
        ref: Object.freeze({ kind: "dispatch-fence", id: `fence:${intent.idempotencyKey}`, revision: 1 }),
        effectRef: intent.effectRef,
        effectRevision: intent.effectRevision,
        inputHash: intent.inputHash,
        status: "active",
      };
      rows.set(intent.idempotencyKey, row);
      return snapshot(row);
    },
    async inspect(raw: unknown): Promise<object> {
      const compiled = compileInspectDispatchFenceInputV1(raw);
      if (compiled.status !== "ok") failFence();
      const row = findRow(compiled.value.ref);
      if (row === undefined) failFence();
      return snapshot(row);
    },
    async revoke(raw: unknown): Promise<object> {
      const compiled = compileRevokeDispatchFenceInputV1(raw);
      if (compiled.status !== "ok") failFence();
      const row = findRow(compiled.value.ref);
      if (row === undefined) failFence();
      if (row.status === "active") row.status = "revoked";
      return snapshot(row);
    },
  });
}

function createM2MemoryModelNetworkPreparePortV1(): object {
  function failNetwork(): never {
    throw createRuntimeHostError("HOST_CAPABILITY_MISSING");
  }
  return Object.freeze({
    async prepare(raw: unknown): Promise<object> {
      const values = readClosed(raw, [
        "schemaVersion",
        "attemptRef",
        "routeKey",
        "profileRef",
        "networkRequestDigest",
        "guardDigest",
        "receiptDigest",
        "authorityBindingRef",
        "authorityBindingDigest",
        "dispatchFingerprint",
      ]);
      const attemptRef = copyRef(values?.get("attemptRef"), "attempt");
      const profileRef = copyRef(values?.get("profileRef"), "model-network-route-profile");
      const authorityBindingRef = copyRef(values?.get("authorityBindingRef"), "model-network-authority-binding");
      const routeKey = values?.get("routeKey");
      if (
        !values
        || values.get("schemaVersion") !== 1
        || !attemptRef
        || typeof routeKey !== "string"
        || !profileRef
        || profileRef.revision !== 1
        || profileRef.id !== `mnrp:${routeKey}`
        || !isDigest(values.get("networkRequestDigest"))
        || !isDigest(values.get("guardDigest"))
        || !isDigest(values.get("receiptDigest"))
        || !authorityBindingRef
        || authorityBindingRef.revision !== 1
        || !/^m2authority\.[0-9a-f]{64}$/.test(authorityBindingRef.id)
        || !isDigest(values.get("authorityBindingDigest"))
        || !isDigest(values.get("dispatchFingerprint"))
      ) {
        failNetwork();
      }
      return Object.freeze({
        schemaVersion: 1 as const,
        status: "prepared" as const,
        ref: Object.freeze({ kind: "model-network-preparation" as const, id: `mnprep:${attemptRef.id}`, revision: 1 as const }),
        attemptRef: Object.freeze({ kind: "attempt" as const, id: attemptRef.id, revision: attemptRef.revision }),
        routeKey,
        routeProfileRef: Object.freeze({
          kind: "model-network-route-profile" as const,
          id: profileRef.id,
          revision: profileRef.revision,
        }),
        networkRequestDigest: values.get("networkRequestDigest"),
        guardDigest: values.get("guardDigest"),
        receiptDigest: values.get("receiptDigest"),
      });
    },
    async execute(): Promise<never> {
      failNetwork();
    },
    async inspect(): Promise<never> {
      failNetwork();
    },
    async cancel(): Promise<never> {
      failNetwork();
    },
  });
}

function createM2MemoryDispatchAuthorityPortV1(): object {
  type BindingRow = {
    authorityBindingRef: ExactRef<"model-network-authority-binding">;
    authorityBindingDigest: Digest;
    attemptRef: ExactRef<"attempt">;
    sandboxLeaseRef: ExactRef<"sandbox-lease">;
    policyReceiptRef: ExactRef<"policy-receipt">;
    originalPreparedEffectRef: ExactRef<"effect">;
    dispatchFenceRef: ExactRef<"dispatch-fence">;
    dispatchFingerprint: Digest;
    receiptDigest: Digest;
    storeRevision: number;
  };
  const rows = new Map<string, BindingRow>();
  function failAuthority(): never {
    throw createRuntimeHostError("HOST_CAPABILITY_MISSING");
  }
  function failMissingBinding(): never {
    throw Object.freeze({
      code: "MODEL_NETWORK_NOT_FOUND" as const,
      retry: "never" as const,
      recovery: "fix_input" as const,
      operation: "inspect" as const,
    });
  }
  function rowKey(ref: ExactRef<"model-network-authority-binding">): string {
    return `${ref.id}@${String(ref.revision)}`;
  }
  function snapshot(row: BindingRow): object {
    return Object.freeze({
      schemaVersion: 1 as const,
      kind: "binding" as const,
      authorityBindingRef: Object.freeze({
        kind: "model-network-authority-binding" as const,
        id: row.authorityBindingRef.id,
        revision: row.authorityBindingRef.revision,
      }),
      authorityBindingDigest: row.authorityBindingDigest,
      attemptRef: Object.freeze({ kind: "attempt" as const, id: row.attemptRef.id, revision: row.attemptRef.revision }),
      sandboxLeaseRef: Object.freeze({
        kind: "sandbox-lease" as const,
        id: row.sandboxLeaseRef.id,
        revision: row.sandboxLeaseRef.revision,
      }),
      policyReceiptRef: Object.freeze({
        kind: "policy-receipt" as const,
        id: row.policyReceiptRef.id,
        revision: row.policyReceiptRef.revision,
      }),
      originalPreparedEffectRef: Object.freeze({
        kind: "effect" as const,
        id: row.originalPreparedEffectRef.id,
        revision: row.originalPreparedEffectRef.revision,
      }),
      dispatchFenceRef: Object.freeze({
        kind: "dispatch-fence" as const,
        id: row.dispatchFenceRef.id,
        revision: row.dispatchFenceRef.revision,
      }),
      dispatchFingerprint: row.dispatchFingerprint,
      phase: "bound" as const,
      receiptDigest: row.receiptDigest,
      storeRevision: row.storeRevision,
    });
  }
  return Object.freeze({
    async bindPrepared(raw: unknown): Promise<object> {
      const values = readClosed(raw, [
        "schemaVersion",
        "authorityBindingRef",
        "attemptRef",
        "sandboxLeaseRef",
        "policyReceiptRef",
        "originalPreparedEffectRef",
        "dispatchFenceRef",
        "dispatchFingerprint",
      ]);
      const authorityBindingRef = copyRef(values?.get("authorityBindingRef"), "model-network-authority-binding");
      const attemptRef = copyRef(values?.get("attemptRef"), "attempt");
      const sandboxLeaseRef = copyRef(values?.get("sandboxLeaseRef"), "sandbox-lease");
      const policyReceiptRef = copyRef(values?.get("policyReceiptRef"), "policy-receipt");
      const originalPreparedEffectRef = copyRef(values?.get("originalPreparedEffectRef"), "effect");
      const dispatchFenceRef = copyRef(values?.get("dispatchFenceRef"), "dispatch-fence");
      const dispatchFingerprint = values?.get("dispatchFingerprint");
      if (
        !values
        || values.get("schemaVersion") !== 1
        || !authorityBindingRef
        || authorityBindingRef.revision !== 1
        || !/^m2authority\.[0-9a-f]{64}$/.test(authorityBindingRef.id)
        || !attemptRef
        || !sandboxLeaseRef
        || !policyReceiptRef
        || !originalPreparedEffectRef
        || originalPreparedEffectRef.revision !== 1
        || !dispatchFenceRef
        || !isDigest(dispatchFingerprint)
      ) {
        failAuthority();
      }
      const key = rowKey(authorityBindingRef);
      const existing = rows.get(key);
      if (existing) {
        if (
          !sameRef(existing.attemptRef, attemptRef)
          || !sameRef(existing.sandboxLeaseRef, sandboxLeaseRef)
          || !sameRef(existing.policyReceiptRef, policyReceiptRef)
          || !sameRef(existing.originalPreparedEffectRef, originalPreparedEffectRef)
          || !sameRef(existing.dispatchFenceRef, dispatchFenceRef)
          || existing.dispatchFingerprint !== dispatchFingerprint
        ) {
          failAuthority();
        }
        return snapshot(existing);
      }
      const authorityBindingDigest = sha256Digest(concat([
        TEXT_ENCODER.encode(BINDING_REF_TAG),
        frameUtf8(authorityBindingRef.id),
      ]));
      const receiptDigest = sha256Digest(concat([
        TEXT_ENCODER.encode(BINDING_REF_TAG),
        frameUtf8(key),
      ]));
      const row: BindingRow = {
        authorityBindingRef,
        authorityBindingDigest,
        attemptRef,
        sandboxLeaseRef,
        policyReceiptRef,
        originalPreparedEffectRef,
        dispatchFenceRef,
        dispatchFingerprint,
        receiptDigest,
        storeRevision: 1,
      };
      rows.set(key, row);
      return snapshot(row);
    },
    async inspectBinding(raw: unknown): Promise<object> {
      const values = readClosed(raw, ["schemaVersion", "authorityBindingRef"]);
      const authorityBindingRef = copyRef(values?.get("authorityBindingRef"), "model-network-authority-binding");
      if (!values || values.get("schemaVersion") !== 1 || !authorityBindingRef) failAuthority();
      const row = rows.get(rowKey(authorityBindingRef));
      if (row === undefined) failMissingBinding();
      return snapshot(row);
    },
    async inspect(): Promise<never> {
      failAuthority();
    },
  });
}

function createM2Adapters(
  scope: AttachmentScope,
  host: PrologueHost,
  requested: readonly RuntimeModuleId[],
): readonly RuntimeAdapter[] {
  const modelPick = Object.freeze({
    prepare: (input: never) => {
      if (!scope.live) throw createRuntimeHostError("RUNTIME_NOT_READY");
      if (!scope.model) throw createRuntimeHostError("RUNTIME_NOT_READY");
      return scope.model.prepare(input);
    },
    resume: (input: never) => {
      if (!scope.live) throw createRuntimeHostError("RUNTIME_NOT_READY");
      if (!scope.model) throw createRuntimeHostError("RUNTIME_NOT_READY");
      return scope.model.resume(input);
    },
    abandon: (input: never) => {
      if (!scope.live) throw createRuntimeHostError("RUNTIME_NOT_READY");
      if (!scope.model) throw createRuntimeHostError("RUNTIME_NOT_READY");
      return scope.model.abandon(input);
    },
  });
  const sessionPick = Object.freeze({
    inspectResultResource: (input: never) => {
      if (!scope.live) throw createRuntimeHostError("RUNTIME_NOT_READY");
      if (!scope.session) throw createRuntimeHostError("RUNTIME_NOT_READY");
      return scope.session.inspectResultResource(input);
    },
  });
  const storePort: {
    get: (...args: never[]) => unknown;
    list: (...args: never[]) => unknown;
    commit: (...args: never[]) => unknown;
  } = host.atomicStore as never;
  const atomicStore = Object.freeze({
    get: Function.prototype.bind.call(storePort.get, storePort),
    list: Function.prototype.bind.call(storePort.list, storePort),
    commit: Function.prototype.bind.call(storePort.commit, storePort),
  });
  const createProviderExecutableAttachmentRegistry = createExecutableAttachmentRegistry;
  const adapters: RuntimeAdapter[] = [];
  for (const module of requested) {
    const fingerprint = moduleFingerprint(module);
    if (module === "agent" || module === "permissions" || module === "tool") {
      const adapterId = module === "agent"
        ? "m3.agent.source"
        : module === "permissions"
          ? "m3.permissions.source"
          : "m3.tool.source";
      adapters.push(Object.freeze({
        module,
        adapterId,
        version: "1.0.0",
        fingerprint,
        requiredCapabilities: Object.freeze([]),
        async attach() {
          return Object.freeze({
            module,
            adapterId,
            fingerprint,
            async detach() {},
          });
        },
      }));
      continue;
    }
    if (module === "session") {
      adapters.push(Object.freeze({
        module,
        adapterId: "m2.session.source",
        version: "1.0.0",
        fingerprint,
        requiredCapabilities: Object.freeze([]),
        async attach(attachInput: Parameters<RuntimeAdapter["attach"]>[0]) {
          const identity = attachInput.identity;
          const kit = scope.item04;
          if (
            !scope.live || !kit || !scope.identity || !sameRuntimeIdentity(scope.identity, identity) ||
            scope.session !== undefined || scope.operations !== kit.operations ||
            !scope.sessionGet || !scope.operationsPrepare
          ) {
            return rejectOptions();
          }
          const truth = createM2SessionHostCapabilityTruthProducerV1(Object.freeze({
            truth: projectSessionTruth(scope.handshake!),
          }));
          const clockNow = Function.prototype.bind.call(host.clock.now, host.clock);
          const resourceRead = Object.freeze({
            getPublished: unavailableMethod("getPublished"),
            getControl: unavailableMethod("getControl"),
          });
          const recovery = createM2SessionRecoveryStatusApiV1(Object.freeze({
            runtimeIdentity: identity,
            sessionRead: Object.freeze({
              getSession: (
                sessionId: Parameters<Item04SessionOperationEventResourceV1["recoveryDeps"]["getSession"]>[0],
              ) => kit.recoveryDeps.getSession(sessionId),
            }),
            operationRead: Object.freeze({
              list: (
                listInput: Parameters<Item04SessionOperationEventResourceV1["recoveryDeps"]["list"]>[0],
              ) => kit.recoveryDeps.list(listInput),
            }),
            eventRead: createCanonicalEventRecoveryInspectionReaderV1(Object.freeze({
              store: Object.freeze({
                inspect: (
                  inspectInput: Parameters<Item04SessionOperationEventResourceV1["recoveryDeps"]["inspect"]>[0],
                ) => kit.recoveryDeps.inspect(inspectInput),
              }),
            })),
            resourceRead,
            hostCapabilityTruth: Object.freeze({
              inspect: Function.prototype.bind.call(truth.inspect, truth),
            }),
            clock: Object.freeze({ now: () => clockNow() }),
          }));
          scope.session = createM2SessionSourceV1(Object.freeze({
            sessions: Object.freeze({
              create: (createInput: Parameters<Item04SessionOperationEventResourceV1["sessions"]["create"]>[0]) =>
                kit.sessions.create(createInput),
              get: (sessionRef: Parameters<Item04SessionOperationEventResourceV1["sessions"]["get"]>[0]) =>
                kit.sessions.get(sessionRef),
            }),
            operations: Object.freeze({
              prepare: (prepareInput: Parameters<Item04SessionOperationEventResourceV1["operations"]["prepare"]>[0]) =>
                kit.operations.prepare(prepareInput),
              prepareAttempt: kit.operations.prepareAttempt.bind(kit.operations),
              get: (operationRef: Parameters<Item04SessionOperationEventResourceV1["operations"]["get"]>[0]) =>
                kit.operations.get(operationRef),
            }),
            events: Object.freeze({
              read: (readInput: Parameters<Item04SessionOperationEventResourceV1["events"]["read"]>[0]) =>
                kit.events.read(readInput),
            }),
            resultResources: Object.freeze({
              get: (resourceRef: Parameters<Item04SessionOperationEventResourceV1["resultResources"]["get"]>[0]) =>
                kit.resultResources.get(resourceRef),
              read: (readInput: Parameters<Item04SessionOperationEventResourceV1["resultResources"]["read"]>[0]) =>
                kit.resultResources.read(readInput),
            }),
            recovery,
          }));
          return Object.freeze({
            module,
            adapterId: "m2.session.source",
            fingerprint,
            async detach() {
              scope.live = false;
            },
          });
        },
      }));
      continue;
    }
    if (module === "model") {
      adapters.push(Object.freeze({
        module,
        adapterId: "m2.model.source",
        version: "1.0.0",
        fingerprint,
        requiredCapabilities: Object.freeze([]),
        async attach(attachInput: Parameters<RuntimeAdapter["attach"]>[0]) {
          const identity = attachInput.identity;
          if (
            !scope.live || scope.item04 !== undefined || scope.identity !== undefined ||
            scope.operations !== undefined || scope.sessionGet !== undefined ||
            scope.operationsPrepare !== undefined || scope.model !== undefined || scope.binding !== undefined
          ) {
            return rejectOptions();
          }
          const kit = composeItem04SessionOperationEventResourceV1(Object.freeze({
            host,
            runtimeIdentity: identity,
          }));
          scope.item04 = kit;
          scope.identity = identity;
          scope.operations = kit.operations;
          scope.sessionGet = (sessionRef) => {
            if (!scope.live) throw createRuntimeHostError("RUNTIME_NOT_READY");
            return kit.sessions.get(sessionRef);
          };
          scope.operationsPrepare = (prepareInput) => {
            if (!scope.live) throw createRuntimeHostError("RUNTIME_NOT_READY");
            return kit.operations.prepare(prepareInput);
          };
          const verified = scope.handshake!.verifiedHostIdentity;
          const policyReceipts = bindM2PolicyReceipts(host, identity, verified);
          const sandbox = createM2MemorySandboxLeasePortV1(host.clock);
          const fences = createM2MemoryDispatchFencePortV1();
          const modelNetworkHost = createM2MemoryModelNetworkPreparePortV1();
          const runtimeOwner = Object.freeze({ appId: identity.app.appId, ownerSubjectId: identity.ownerSubjectId });
          const catalog = createModelAdminService(Object.freeze({
            admin: createModelAdminRegistration(Object.freeze({
              owner: runtimeOwner,
              store: atomicStore as never,
              clock: host.clock,
            })),
          }));
          const freeze = createModelResolutionFreezeAdapter(Object.freeze({
            owner: runtimeOwner,
            store: atomicStore as never,
            clock: host.clock,
          }));
          const providerAttachments = createProviderExecutableAttachmentRegistry<"provider-adapter", ProviderAdapter>(Object.freeze({
            runtimeInstanceId: identity.runtimeInstanceId,
          }));
          const providerRegistry = createProviderAdapterRegistry(Object.freeze({
            attachments: providerAttachments,
          }));
          const secureContentFacade: object = host.secureContent;
          const credentials = createCredentialAdminService(Object.freeze({
            owner: runtimeOwner,
            admin: createCredentialAdminRegistration(Object.freeze({
              owner: runtimeOwner,
              store: atomicStore as never,
              clock: host.clock,
            })),
            host: createCredentialHostTauriAdapter(Object.freeze({
              secureContent: secureContentFacade as never,
            })),
          }));
          const resolution = createModelResolutionService(Object.freeze({
            owner: runtimeOwner,
            models: catalog,
            credentials: createModelResolutionCredentialAdapter(Object.freeze({
              credentials,
            })),
            freeze,
            attachments: providerRegistry,
          }));
          const modelInput = createModelInputService(Object.freeze({
            resourceUse: Object.freeze({
              async bindForUse() {
                throw createRuntimeHostError("RUNTIME_CAPABILITY_UNAVAILABLE");
              },
            }),
          }));
          const attachment = createM2ModelRuntimeAttachmentV1(Object.freeze({
            identity,
            verifiedHostIdentity: verified,
            host,
            store: atomicStore as never,
            runtimeOwner,
            operations: Object.freeze({
              prepare: kit.operations.prepare,
              prepareAttempt: kit.operations.prepareAttempt.bind(kit.operations),
              markDispatched: kit.operations.markDispatched.bind(kit.operations),
              settleAttempt: kit.operations.settleAttempt.bind(kit.operations),
              markAttemptUnknown: kit.operations.markAttemptUnknown.bind(kit.operations),
              cancel: kit.operations.cancel,
              replayTerminal: (raw: unknown) => kit.operations.replayTerminal(projectM2ModelReplayTerminalRefV1(raw)),
              failAttemptPreparation: kit.operations.failAttemptPreparation.bind(kit.operations),
              inspectRetryableAttemptFailure: kit.operations.inspectRetryableAttemptFailure.bind(kit.operations),
            }),
            resolution,
            modelInput,
            toolSchemas: createM2FrozenToolSchemaResolverV1(Object.freeze({
              schemaVersion: 1,
              toolUse: Object.freeze({
                async resolveForUse() { throw createRuntimeHostError("RUNTIME_CAPABILITY_UNAVAILABLE"); },
              }),
            })),
            contractSchemas: createM2StructuredOutputContractResolverV1(Object.freeze({
              schemaVersion: 1,
              outputContractSchemas: Object.freeze({
                async resolve() { throw createRuntimeHostError("RUNTIME_CAPABILITY_UNAVAILABLE"); },
              }),
            })),
            credential: Object.freeze({
              authorizeUse: (input: unknown) =>
                Reflect.apply(credentials.authorizeUse, credentials, [input]),
            }),
            resultResources: Object.freeze({
              async create() { throw createRuntimeHostError("RUNTIME_CAPABILITY_UNAVAILABLE"); },
            }),
            usage: Object.freeze({
              async commit() { throw createRuntimeHostError("RUNTIME_CAPABILITY_UNAVAILABLE"); },
            }),
            structuredOutput: Object.freeze({
              async finalize() { throw createRuntimeHostError("RUNTIME_CAPABILITY_UNAVAILABLE"); },
            }),
            policyReceipts,
            sandbox,
            dispatchFences: fences,
            modelNetworkHost,
            context: Object.freeze({
              approvalPolicy: "untrusted",
              rules: Object.freeze([M2_NETWORK_CONNECT_ALLOW_RULE]),
              permissionSnapshotRef: Object.freeze({ kind: "permission-snapshot", id: "m2.permission.default", revision: 1 }),
              sandboxRootRef: Object.freeze({ kind: "authorized-root", id: "m2.root.default", revision: 1 }),
              sandboxMode: "read_only",
              hostCapabilityDigest: identity.namespaceDigest,
              ttlMs: 30_000,
              implementationRef: Object.freeze({ kind: "data-source-driver", id: "m2.model.network", revision: 1 }),
            }),
          }));
          const source = attachment.source;
          scope.model = Object.freeze({
            start: (input: Parameters<M2ModelCallSourceV1["start"]>[0]) =>
              Reflect.apply(source.start, source, [input]),
            prepare: (input: Parameters<M2ModelCallSourceV1["prepare"]>[0]) =>
              Reflect.apply(source.prepare, source, [input]),
            resume: (input: Parameters<M2ModelCallSourceV1["resume"]>[0]) =>
              Reflect.apply(source.resume, source, [input]),
            abandon: (input: Parameters<M2ModelCallSourceV1["abandon"]>[0]) =>
              Reflect.apply(source.abandon, source, [input]),
            create: (input: Parameters<ModelAdminService["create"]>[0]) =>
              Reflect.apply(catalog.create, catalog, [input]),
            bindPurpose: (input: Parameters<ModelAdminService["bindPurpose"]>[0]) =>
              Reflect.apply(catalog.bindPurpose, catalog, [input]),
            attachProvider: (input: Parameters<ProviderAdapterRegistry["attach"]>[0]) =>
              Reflect.apply(providerRegistry.attach, providerRegistry, [input]),
            createCredential: (input: Parameters<CredentialAdminService["create"]>[0]) =>
              Reflect.apply(credentials.create, credentials, [input]),
            createOpenAIProvider: () => Object.freeze({
              descriptor: OPENAI_CHAT_COMPLETIONS_V1_DESCRIPTOR,
              adapter: createOpenAIChatCompletionsAdapter(),
            }),
          });
          scope.binding = attachment.binding;
          return Object.freeze({
            module,
            adapterId: "m2.model.source",
            fingerprint,
            async detach() {
              scope.live = false;
              if (scope.binding) invalidateM2AcceptedModelRuntimeBindingV1(scope.binding);
            },
          });
        },
      }));
      continue;
    }
    if (module === "function") {
      adapters.push(Object.freeze({
        module,
        adapterId: "m2.function.source",
        version: "1.0.0",
        fingerprint,
        requiredCapabilities: Object.freeze([]),
        async attach(attachInput: Parameters<RuntimeAdapter["attach"]>[0]) {
          const identity = attachInput.identity;
          const owner = Object.freeze({
            appId: identity.app.appId,
            ownerSubjectId: identity.ownerSubjectId,
          });
          const promptRegistry = createExecutableAttachmentRegistry<
            "product-function",
            PromptBuilderCallableV1
          >(Object.freeze({
            runtimeInstanceId: identity.runtimeInstanceId,
          }));
          const validatorRegistry = createExecutableAttachmentRegistry<
            "contract",
            SemanticValidatorCallableV1
          >(Object.freeze({
            runtimeInstanceId: identity.runtimeInstanceId,
          }));
          const referenceTruth = Object.freeze({
            async inspect(input: { targetRef: ExactRef<"contract">; commandFingerprint: `sha256:${string}` }) {
              return Object.freeze({
                targetRef: input.targetRef,
                guardRevision: 1,
                referenceCount: 0,
                referenceSetDigest: sha256Digest(TEXT_ENCODER.encode("prologue-m2-function-reference-empty-v1")),
              });
            },
            async commitTombstone() {
              throw createRuntimeHostError("RUNTIME_CAPABILITY_UNAVAILABLE");
            },
          });
          const contracts = createContractRepositoryAdapterV1(Object.freeze({
            owner,
            store: atomicStore,
            clock: host.clock,
            referenceTruth,
          }));
          const functions = createProductFunctionRepositoryAdapterV1(Object.freeze({
            owner,
            store: atomicStore,
            clock: host.clock,
            referenceTruth: Object.freeze({
              async inspect(input: { targetRef: ExactRef<"product-function">; commandFingerprint: `sha256:${string}` }) {
                return Object.freeze({
                  targetRef: input.targetRef,
                  guardRevision: 1,
                  referenceCount: 0,
                  referenceSetDigest: sha256Digest(TEXT_ENCODER.encode("prologue-m2-product-function-reference-empty-v1")),
                });
              },
              async commitTombstone() {
                throw createRuntimeHostError("RUNTIME_CAPABILITY_UNAVAILABLE");
              },
            }),
          }));
          scope.functions = createM2ProductFunctionSourceV1(Object.freeze({
            schemaVersion: 1,
            functions,
            contracts,
            promptBuilders: createPromptBuilderAttachmentLifecycleV1(
              createPromptBuilderRegistryPortV1(promptRegistry),
            ),
            validators: createValidatorRegistryPortV1(validatorRegistry),
            session: sessionPick,
            model: modelPick,
            clock: attachInput.host.clock,
          }));
          return Object.freeze({
            module,
            adapterId: "m2.function.source",
            fingerprint,
            async detach() {
              scope.live = false;
            },
          });
        },
      }));
      continue;
    }
    if (module === "app-data") {
      adapters.push(Object.freeze({
        module,
        adapterId: "m2.app-data.source",
        version: "1.0.0",
        fingerprint,
        requiredCapabilities: Object.freeze([]),
        async attach(attachInput: Parameters<RuntimeAdapter["attach"]>[0]) {
          const identity = attachInput.identity;
          const attachments = createExecutableAttachmentRegistry<
            "app-data-collection",
            AppDataCollectionCallbackV1
          >(Object.freeze({
            runtimeInstanceId: identity.runtimeInstanceId,
          }));
          const companion = Object.getOwnPropertyDescriptor(host, RECOVERY_INSPECTION)?.value as
            | Readonly<{
                inspectAtomicCommit: (input: unknown) => Promise<unknown>;
                inspectSecureStage: (input: unknown) => Promise<unknown>;
                inspectSecurePublish: (input: unknown) => Promise<unknown>;
              }>
            | undefined;
          const inspectAtomic = companion && typeof companion.inspectAtomicCommit === "function"
            ? Function.prototype.bind.call(companion.inspectAtomicCommit, companion)
            : unavailableMethod("inspectAtomicCommit");
          const store = Object.freeze({
            get: atomicStore.get,
            list: atomicStore.list,
            commit: atomicStore.commit,
            [ATOMIC_COMMIT_RECOVERY_INSPECTION]: inspectAtomic,
          });
          const secureContentFacade: object = host.secureContent;
          scope.appData = createM2AppDataSourceV1(Object.freeze({
              owner: Object.freeze({ appId: identity.app.appId, ownerSubjectId: identity.ownerSubjectId }),
              runtimeInstanceId: identity.runtimeInstanceId,
              store: store as never,
              clock: host.clock,
              attachments,
              secureContent: secureContentFacade as never,
              secureRecoveryInspection: companion
                ? Object.freeze({
                    inspectSecureStage: Function.prototype.bind.call(companion.inspectSecureStage, companion),
                    inspectSecurePublish: Function.prototype.bind.call(companion.inspectSecurePublish, companion),
                  })
                : Object.freeze({
                    async inspectSecureStage() { throw createRuntimeHostError("HOST_CAPABILITY_MISSING"); },
                    async inspectSecurePublish() { throw createRuntimeHostError("HOST_CAPABILITY_MISSING"); },
                  }),
              secureAvailability: Object.freeze({ schemaVersion: 1 as const, state: "ready" as const }),
            }));
          return Object.freeze({
            module,
            adapterId: "m2.app-data.source",
            fingerprint,
            async detach() {
              scope.live = false;
            },
          });
        },
      }));
    }
  }
  return Object.freeze(adapters);
}

function guardM3Facades(scope: AttachmentScope, facades: M3RuntimeFacadesV1): M3RuntimeFacadesV1 {
  const assertLive = (): void => {
    if (!scope.live) throw createRuntimeHostError("RUNTIME_NOT_READY");
  };
  return Object.freeze({
    agent: Object.freeze({
      activate(input: unknown) { assertLive(); return facades.agent.activate(input); },
      continue(input: unknown) { assertLive(); return facades.agent.continue(input); },
      control(input: unknown) { assertLive(); return facades.agent.control(input); },
      prepare(input: unknown) { assertLive(); return facades.agent.prepare(input); },
      settle(input: unknown) { assertLive(); return facades.agent.settle(input); },
      start(input: unknown) { assertLive(); return facades.agent.start(input); },
    }),
    checkpoint: Object.freeze({
      inspect(input: unknown) { assertLive(); return facades.checkpoint.inspect(input); },
      prepare(input: unknown) { assertLive(); return facades.checkpoint.prepare(input); },
    }),
    effect: Object.freeze({
      authorize(input: unknown) { assertLive(); return facades.effect.authorize(input); },
      inspect(input: unknown) { assertLive(); return facades.effect.inspect(input); },
      prepare(input: unknown) { assertLive(); return facades.effect.prepare(input); },
    }),
    root: Object.freeze({
      prepare(input: unknown) { assertLive(); return facades.root.prepare(input); },
    }),
    skill: Object.freeze({
      invoke(input: unknown) { assertLive(); return facades.skill.invoke(input); },
    }),
    tool: Object.freeze({
      prepare(input: unknown) { assertLive(); return facades.tool.prepare(input); },
    }),
    policy: Object.freeze({
      evaluate(input: unknown) { assertLive(); return facades.policy.evaluate(input); },
    }),
  });
}

function wrapRuntime(inner: Runtime, scope: AttachmentScope): Runtime {
  const four = new Set<string>(M2_MODULES);
  const m3 = new Set<string>(["agent", "tool", "permissions"]);
  const projectModule: Runtime["projectModule"] = (input) => {
    if (!scope.live || inner.state !== "ready") throw createRuntimeHostError("RUNTIME_NOT_READY");
    const projection = inner.projectModule(input);
    if (projection.status === "ready" && four.has(projection.module)) {
      return Object.freeze({
        schemaVersion: 1 as const,
        module: projection.module,
        status: "ready" as const,
        facadeBound: true,
      });
    }
    if (
      projection.status === "ready" &&
      m3.has(projection.module) &&
      scope.agent &&
      (projection.module !== "agent" || scope.agent) &&
      (projection.module !== "tool" || scope.tool) &&
      (projection.module !== "permissions" || scope.policy)
    ) {
      return Object.freeze({
        schemaVersion: 1 as const,
        module: projection.module,
        status: "ready" as const,
        facadeBound: true,
      });
    }
    return projection;
  };
  const shutdown: Runtime["shutdown"] = async (input) => {
    scope.live = false;
    if (scope.binding) invalidateM2AcceptedModelRuntimeBindingV1(scope.binding);
    return inner.shutdown(input);
  };
  const gate = <T extends (...args: never[]) => unknown>(method: T): T => {
    return ((...args: never[]) => {
      if (!scope.live || inner.state !== "ready") throw createRuntimeHostError("RUNTIME_NOT_READY");
      return method(...args);
    }) as T;
  };
  return Object.freeze({
    get identity() { return inner.identity; },
    get state() { return inner.state; },
    get hostCapabilities() { return inner.hostCapabilities; },
    get capabilityTruth() { return inner.capabilityTruth; },
    get model() {
      if (!scope.live || inner.state !== "ready") throw createRuntimeHostError("RUNTIME_NOT_READY");
      return scope.model;
    },
    get session() {
      if (!scope.live || inner.state !== "ready") throw createRuntimeHostError("RUNTIME_NOT_READY");
      return scope.session;
    },
    get functions() {
      if (!scope.live || inner.state !== "ready") throw createRuntimeHostError("RUNTIME_NOT_READY");
      return scope.functions;
    },
    get appData() {
      if (!scope.live || inner.state !== "ready") throw createRuntimeHostError("RUNTIME_NOT_READY");
      return scope.appData;
    },
    get agent() {
      if (!scope.live || inner.state !== "ready" || !scope.agent) throw createRuntimeHostError("RUNTIME_NOT_READY");
      return scope.agent;
    },
    get tool() {
      if (!scope.live || inner.state !== "ready" || !scope.tool) throw createRuntimeHostError("RUNTIME_NOT_READY");
      return scope.tool;
    },
    get policy() {
      if (!scope.live || inner.state !== "ready" || !scope.policy) throw createRuntimeHostError("RUNTIME_NOT_READY");
      return scope.policy;
    },
    get checkpoint() {
      if (!scope.live || inner.state !== "ready" || !scope.checkpoint) throw createRuntimeHostError("RUNTIME_NOT_READY");
      return scope.checkpoint;
    },
    get effect() {
      if (!scope.live || inner.state !== "ready" || !scope.effect) throw createRuntimeHostError("RUNTIME_NOT_READY");
      return scope.effect;
    },
    get root() {
      if (!scope.live || inner.state !== "ready" || !scope.root) throw createRuntimeHostError("RUNTIME_NOT_READY");
      return scope.root;
    },
    get skill() {
      if (!scope.live || inner.state !== "ready" || !scope.skill) throw createRuntimeHostError("RUNTIME_NOT_READY");
      return scope.skill;
    },
    projectModule,
    shutdown,
    gate,
  }) as Runtime;
}


function wrapHostHandshake(host: PrologueHost, scope: AttachmentScope): PrologueHost {
  const originalHandshake = Function.prototype.bind.call(host.handshake, host) as PrologueHost["handshake"];
  const handshake = async (request: Parameters<PrologueHost["handshake"]>[0]) => {
    const receipt = await originalHandshake(request);
    scope.handshake = validateHostHandshakeReceipt(Object.freeze({ request, receipt }));
    return receipt;
  };
  const output: Record<PropertyKey, unknown> = {};
  for (const key of Reflect.ownKeys(host)) {
    if (key === "handshake") continue;
    const descriptor = Object.getOwnPropertyDescriptor(host, key);
    if (!descriptor) continue;
    Object.defineProperty(output, key, descriptor);
  }
  Object.defineProperty(output, "handshake", {
    configurable: false,
    enumerable: true,
    writable: false,
    value: handshake,
  });
  return Object.freeze(output) as unknown as PrologueHost;
}

export async function createRuntime(input: unknown): Promise<Runtime> {
  const values = readClosed(input, ["app", "host", "startup"], ["composition", "compositionPlan", "adapters"]);
  if (!values) return rejectOptions();
  if (values.has("adapters") || values.has("compositionPlan")) return rejectOptions();
  const host = values.get("host") as PrologueHost;
  const composition = values.has("composition")
    ? readClosed(values.get("composition"), ["preset"], ["enable", "disable"])
    : undefined;
  const preset = composition?.get("preset") ?? "finite_ai_workflow";
  if (preset !== "finite_ai_workflow" && preset !== "model_only" && preset !== "local_agent") return rejectOptions();
  const registry = getCurrentRuntimeModuleRegistrySnapshot();
  const plan = validateRuntimeCompositionPlan({
    compositionPlan: resolveRuntimePreset({
      request: Object.freeze({
        preset,
        ...(composition?.has("enable") ? { enable: composition.get("enable") } : {}),
        ...(composition?.has("disable") ? { disable: composition.get("disable") } : {}),
      }) as never,
      moduleRegistry: registry,
    }),
    moduleRegistry: registry,
  });
  const scope: AttachmentScope = { live: true };
  const wrappedHost = wrapHostHandshake(host, scope);
  const adapters = createM2Adapters(scope, wrappedHost, plan.requestedModules);
  const inner = await createLifecycleRuntime(Object.freeze({
    app: values.get("app"),
    host: wrappedHost,
    compositionPlan: plan,
    adapters,
    startup: values.get("startup"),
  }) as never);
  if (inner.state === "ready" && plan.requestedModules.includes("agent")) {
    const ports = wrapHostStoreClock(wrappedHost);
    const identity = scope.identity;
    const kit = scope.item04;
    if (
      !identity || !kit || scope.operations !== kit.operations ||
      !scope.sessionGet || !scope.operationsPrepare
    ) {
      return rejectOptions();
    }
    const facades = createM3RuntimeAttachmentV1(Object.freeze({
      schemaVersion: 1,
      store: ports.store,
      clock: ports.clock,
      runtime: Object.freeze({
        schemaVersion: 1,
        owner: Object.freeze({
          appId: identity.app.appId,
          ownerSubjectId: identity.ownerSubjectId,
        }),
      }),
      sessionGet: scope.sessionGet,
      operationsPrepare: scope.operationsPrepare,
    }));
    const guarded = guardM3Facades(scope, facades);
    scope.agent = guarded.agent;
    scope.checkpoint = guarded.checkpoint;
    scope.effect = guarded.effect;
    scope.root = guarded.root;
    scope.skill = guarded.skill;
    scope.tool = guarded.tool;
    scope.policy = guarded.policy;
  }
  return wrapRuntime(inner, scope);
}
