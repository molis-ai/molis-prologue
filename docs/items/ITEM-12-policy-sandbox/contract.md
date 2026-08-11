# ITEM-12 Policy 与 Sandbox Contract

Contract version `1`. Public facade=`runtime.permissions`; internal evaluator receives Runtime-derived owner. Host implements `HostSandboxPort`. Canonical Effect class is exactly `safe_read | mutating_local | mutating_external | user_visible_effect | unknown`.

## CTR-ITEM-12-001 Policy input

```ts
type SandboxMode = "read_only" | "workspace_write" | "danger_full_access";
type ApprovalPolicy = "untrusted" | "on_request" | "never";
type RuleAction = "allow" | "ask" | "deny";
type RuleSource = "managed" | "runtime" | "project" | "user";

interface EvaluatePolicyInput {             // internal; owner injected by Runtime
  owner: OwnerScope;
  sessionRef?: ExactRef<"session">;
  operationRef: ExactRef<"operation">;
  effectRef?: ExactRef<"effect">;
  effectClass: EffectClass;
  capability: CapabilityDescriptor;
  target: PolicyTarget;
  canonicalInputHash: string;
  sandboxMode: SandboxMode;
  approvalPolicy: ApprovalPolicy;
  ruleSnapshotRefs: readonly ExactRef<"permission-rule-set">[];
  capabilityIsland?: CapabilityIsland;
  parentCeilingHash?: string;
}
```

`PolicyTarget`是tagged union：opaque root/path operation、exact executable basename+argv classes、canonical origin/effective redirect target、Tool exact ref。Non-canonical/unknown target fail closed。

## CTR-ITEM-12-002 Decision output

```ts
type PolicyDecision =
  | { kind: "allow"; receipt: PolicyReceipt }
  | { kind: "ask"; summary: SafeApprovalSummary; receipt: PolicyReceipt }
  | { kind: "deny"; reasonCode: string; hard: boolean; receipt: PolicyReceipt };
```

Receipt固定owner/session/operation/effect、effectClass、Host capability digest、sandbox/approval、rule refs/revisions、island/parent ceiling、target/input fingerprints、evaluatorVersion=`policy-v1`和winner reason。它进入ITEM-10 Effect identity，不是Host execution authority。

## CTR-ITEM-12-003 Total evaluation algorithm

1. Host physical capability不支持→deny unavailable。
2. capability不在parent/island/StartInput ceiling→deny。
3. 任一matching hard rule→hard deny。
4. 收集普通matching rules：任一deny→deny；否则任一ask→ask；否则任一allow→allow；否则default deny。
5. `approvalPolicy=never`把最终ask改为deny `POLICY_APPROVAL_DISABLED`；从不改allow/deny。

Source/specificity不允许allow覆盖deny；仅用于选择稳定winner/explanation。在同一action集合内排序：source rank `managed > runtime > project > user`；target specificity依次比较literal segment count降序、wildcard count升序、canonical pattern length降序；再按rule exact ref tuple升序。无法比较/相同identity同revision异内容=`POLICY_INPUT_INVALID`。

## CTR-ITEM-12-004 Posture/never/Dangerous

`strict/auto/dangerous`只由versioned ProfileResolver展开成`sandboxMode + approvalPolicy + exact rule refs`。Receipt不保存第三个决策轴。Dangerous不能关闭hard deny或制造Host capability；never不问人但越界/本应ask的调用deny。Profile改变创建新revision，运行中Effect继续用其frozen snapshot，后续Effect用新snapshot。

## CTR-ITEM-12-005 Host enforcement

```ts
interface ApplySandboxInput {
  runtimeInstanceRef: ExactRef<"runtime-instance">;
  mode: SandboxMode;
  hostCapabilityDigest: string;
  expiresAt: string; // now < expiresAt <= now + 5 minutes
}
interface AssertCapabilityInput {
  leaseRef: ExactRef<"sandbox-lease">;
  policyReceiptRef: ExactRef<"policy-receipt">;
  effectRef: ExactRef<"effect">;
  dispatchFenceRef: ExactRef<"dispatch-fence">;
  capability: CapabilityDescriptor;
  targetFingerprint: string;
}
interface HostSandboxPort {
  capabilities(): Promise<HostSandboxCapabilities>;
  apply(input: ApplySandboxInput): Promise<SandboxLease>;
  assert(input: AssertCapabilityInput): Promise<HostEnforcementReceipt>;
  revoke(input: { leaseRef: ExactRef<"sandbox-lease">; expectedRevision: number }): Promise<RevocationReceipt>;
}
```

Lease绑定Runtime-derived owner、runtime instance、mode、capability digest、expiry和revocation epoch；不跨process restart恢复。Host每次真实path/process/network触达前assert current physical fact、lease、Policy/Effect/fence/target绑定。缺失/过期/revoked/mismatch全部在executor前拒绝。Apply partial失败必须清理并不返回lease。

P0 `HostSandboxCapabilities` 必须逐项声明并证明 root confinement、network default/egress、process executable+argv/workspace boundary 与当前不可证明项；receipt 只能声称实际验证过的物理边界。完整 namespace/container/VM/OS profile 隔离属于 P1，P0 adapter 不得用 JS rules、工作目录或 Mock capability 冒充。无论 local/container/remote，Policy/Approval/Effect/Host assert 单链始终执行，`isolation=container` 也不能跳过 hard deny。

## CTR-ITEM-12-006 Public Admin/evaluate/explain

```ts
interface PermissionsFacade {
  rules: PermissionRuleAdmin;
  resolveProfile(input: ResolveProfileInput): Promise<PermissionProfileSnapshot>;
  evaluate(input: PublicPolicyEvaluationRequest): Promise<PolicyDecision>;
  explain(ref: ExactRef<"policy-receipt">): Promise<SafePolicyExplanation>;
}
interface PermissionRuleDraft {
  action: RuleAction;
  source: RuleSource;
  capability: CapabilityDescriptor;
  targetPattern: PolicyTargetPattern;
  hard: boolean;
  enabled: boolean;
}
interface PermissionRuleSnapshot extends PermissionRuleDraft {
  ref: ExactRef<"permission-rule">;
  revision: number;
  fingerprint: string;
}
interface PermissionRuleAdmin {
  add(input: { ruleSetRef: ExactRef<"permission-rule-set">; expectedRevision: number; draft: PermissionRuleDraft; idempotencyKey: string }): Promise<PermissionRuleSnapshot>;
  update(input: { ruleRef: ExactRef<"permission-rule">; expectedRevision: number; draft: PermissionRuleDraft; idempotencyKey: string }): Promise<PermissionRuleSnapshot>;
  remove(input: { ruleRef: ExactRef<"permission-rule">; expectedRevision: number; idempotencyKey: string }): Promise<ExactRef<"permission-rule-removal-receipt">>;
  get(ref: ExactRef<"permission-rule">): Promise<PermissionRuleSnapshot>;
  list(input: { ruleSetRef: ExactRef<"permission-rule-set">; afterCursor?: string; limit: number }): Promise<{ items: readonly PermissionRuleSnapshot[]; nextCursor?: string; snapshotRevision: number }>;
}
```

Public request不含owner、Host receipt、managed-rule body或raw principal。Rule add/update/remove使用key/expectedRevision；get/list稳定排序+cursor+bounded limit。

## CTR-ITEM-12-007 Errors

| code | category | retryable | recovery |
|---|---|---:|---|
| `POLICY_INPUT_INVALID` | validation | false | none |
| `POLICY_DENIED` | policy | false | none |
| `POLICY_APPROVAL_DISABLED` | policy | false | none |
| `POLICY_RULE_STALE` | conflict | true | resume |
| `POLICY_CAPABILITY_UNAVAILABLE` | unavailable | true | resume |
| `SANDBOX_MODE_UNSUPPORTED` | unavailable | false | none |
| `SANDBOX_APPLY_FAILED` | unavailable | true | retry |
| `SANDBOX_LEASE_EXPIRED` | policy | true | resume |
| `SANDBOX_LEASE_REVOKED` | policy | true | resume |
| `SANDBOX_ASSERT_MISMATCH` | policy | false | none |
| `HARD_DENY_MATCHED` | policy | false | none |

## CTR-ITEM-12-008 Mock

MockPolicyEvaluator运行production pure evaluator。MockSandboxHost默认只声明logical test capability，不声明OS/process enforcement；测试必须显式注入lease clock/revocation/capability loss。Mock不能关闭Tauri security gate。

## CTR-ITEM-12-009 Consumer

Consumer选择profile、管理允许的user/project/runtime rules并显示safe summary/explanation。Consumer不能创建Host/Policy receipts、hard-deny例外、managed override或internal owner。

## CTR-ITEM-12-010 Versioning

`policy-v1`、rule schema、profile expansion、matcher/specificity、precedence、default、sandbox含义、lease binding、hard-deny范围均versioned。放宽为breaking；更严格hard-deny可security release但必须更新fixture/release note/migration evidence。
