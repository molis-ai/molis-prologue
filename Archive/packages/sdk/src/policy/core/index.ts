export {
  bindPermissionSnapshotCandidateStoreV1,
} from "./application/permission-snapshot-candidate.js";
export type {
  BindPermissionSnapshotCandidateStoreResultV1,
  PermissionSnapshotCandidateStoreV1,
} from "./application/permission-snapshot-candidate.js";
export {
  bindPermissionSnapshotServiceV1,
} from "./application/permission-snapshot-service.js";
export type {
  BindPermissionSnapshotServiceResultV1,
  PermissionSnapshotError,
  PermissionSnapshotServiceV1,
} from "./application/permission-snapshot-service.js";
export { evaluatePolicy } from "./application/policy-evaluator.js";
export type {
  EvaluatePolicyInput,
  PolicyDecisionKind,
  PolicyDecisionReasonCode,
  PolicyEvaluationResult,
} from "./application/policy-evaluator.js";
export { createM3PolicySourceV1 } from "./application/m3-policy-source.js";
export {
  computeM3PolicyDecisionHandleDigestV1,
  M3_POLICY_HASH_LIMITS_V1,
} from "./domain/m3-policy.js";
export type {
  M3PolicyDecisionHandleV1,
  M3PolicyDecisionKindV1,
  M3PolicyDecisionReasonCodeV1,
  M3PolicyDecisionResultV1,
  M3PolicySourceV1,
} from "./domain/m3-policy.js";
export { createPolicyReceiptService } from "./application/policy-receipt-service.js";
export { resolvePermissionProfile } from "./application/profile-resolver.js";

export {
  compileApplySandboxIntentV1,
} from "./domain/apply-sandbox-intent.js";
export type {
  ApplySandboxIntentResultV1,
  ApplySandboxIntentV1,
} from "./domain/apply-sandbox-intent.js";
export { classifyApprovalPolicyV1 } from "./domain/approval-policy.js";
export { getCurrentHardDenyCorpus, queryHardDenyCorpus } from "./domain/hard-deny.js";
export {
  compilePermissionSnapshotPersistIntentV1,
  readPermissionSnapshotExactRefV1,
} from "./domain/permission-snapshot-content.js";
export type {
  PermissionSnapshotRuleSetBindingV1,
  PermissionSnapshotV1,
  PublishedPermissionSnapshotV1,
} from "./domain/permission-snapshot-content.js";
export { validateVerifiedPermissionSnapshotV1 } from "./domain/permission-snapshot-handoff.js";
export type { VerifiedPermissionSnapshotV1 } from "./domain/permission-snapshot-handoff.js";
export { computePermissionSnapshotContentHashV1 } from "./domain/permission-snapshot-hash.js";
export type {
  PermissionDigestV1,
  PermissionSnapshotValueV1,
  PermissionSourceBindingV1,
} from "./domain/permission-snapshot-hash.js";
export { projectRootPermissionSnapshotValueV1 } from "./domain/permission-snapshot-project.js";
export { validatePermissionSnapshotV1 } from "./domain/permission-snapshot-view.js";
export {
  copyPolicyReceiptSnapshot,
  createPolicyReceiptError,
  decodePolicyReceiptInspectInput,
  decodePolicyReceiptIssueFacts,
  decodePolicyReceiptRevokeInput,
  errorPolicy,
  isPolicyReceiptError,
  isPolicyReceiptErrorCode,
  projectPolicyReceiptError,
} from "./domain/policy-receipt.js";
export type {
  PolicyReceiptError,
  PolicyReceiptErrorCode,
  PolicyReceiptOperation,
  PolicyReceiptSnapshotV1,
} from "./domain/policy-receipt.js";
export type {
  ApprovalPolicy,
  CapabilityDescriptor,
  PolicyDomainError,
  SandboxMode,
} from "./domain/policy.js";
export type { PermissionRuleSnapshot } from "./domain/rule.js";
export {
  canonicalPermissionRuleSetDefinitionBytes,
  canonicalizePermissionRuleSetDefinition,
  projectPermissionRuleSetSnapshot,
} from "./domain/rule-set.js";
export type {
  PermissionRuleSetDefinitionV1,
  PermissionRuleSetSnapshotV1,
  PermissionRuleSetSummaryV1,
} from "./domain/rule-set.js";
export { compileRevokeSandboxLeaseInputV1 } from "./domain/sandbox-lease-intent.js";
export { classifySandboxModeV1 } from "./domain/sandbox-mode.js";
export type { SandboxModeV1 } from "./domain/sandbox-mode.js";
export { classifySecurityPostureV1 } from "./domain/security-posture.js";
export { fingerprintPolicyTarget } from "./domain/target.js";
export type { PolicyTarget } from "./domain/target.js";

export type {
  HostSandboxCapabilitiesSnapshotV1,
  HostSandboxOperationV1,
  HostSandboxPort,
  SandboxLeaseAssertFactV1,
  SandboxLeaseSnapshotV1,
} from "./ports/host-sandbox-port.js";
export type {
  HostPhysicalCapabilityCurrentPort,
  PermissionCompositionSlotsReadPort,
  PermissionSnapshotCandidatePortV1,
  PermissionSnapshotCodecV1,
  PermissionSnapshotCurrentBindingReadPort,
} from "./ports/permission-snapshot-sources.js";
export type { PolicyReceiptPort } from "./ports/policy-receipt-port.js";
