import {
  canonicalizePermissionProfileRequest,
  comparePermissionRuleSetRefs,
  type ResolvedPermissionProfile,
  type SecurityPosture,
} from "../domain/profile.js";
import type { ApprovalPolicy, SandboxMode } from "../domain/policy.js";

type PostureAxes = Readonly<{
  readonly sandboxMode: SandboxMode;
  readonly approvalPolicy: ApprovalPolicy;
}>;

function axesForPosture(posture: SecurityPosture): PostureAxes {
  switch (posture) {
    case "strict":
      return Object.freeze({ sandboxMode: "read_only", approvalPolicy: "untrusted" });
    case "auto":
      return Object.freeze({ sandboxMode: "workspace_write", approvalPolicy: "on_request" });
    case "dangerous":
      return Object.freeze({ sandboxMode: "danger_full_access", approvalPolicy: "never" });
  }
}

export function resolvePermissionProfile(input: unknown): ResolvedPermissionProfile {
  const request = canonicalizePermissionProfileRequest(input);
  const sorted = [...request.ruleSetRefs].sort(comparePermissionRuleSetRefs);
  const canonical = sorted.filter((ref, index) =>
    index === 0 || comparePermissionRuleSetRefs(sorted[index - 1]!, ref) !== 0
  ).map((ref) => Object.freeze({
    kind: "permission-rule-set" as const,
    id: ref.id,
    revision: ref.revision,
  }));
  const axes = axesForPosture(request.posture);
  return Object.freeze({
    schemaVersion: 1 as const,
    resolverVersion: "permission-profile-v1" as const,
    posture: request.posture,
    sandboxMode: axes.sandboxMode,
    approvalPolicy: axes.approvalPolicy,
    ruleSetRefs: Object.freeze(canonical),
  });
}
