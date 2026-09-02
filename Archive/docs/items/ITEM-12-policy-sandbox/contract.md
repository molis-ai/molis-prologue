# ITEM-12 Policy 与 Sandbox Contract

Contract version `1.0.0-rc.9`；domain schema=`policy-domain-v1`；pure evaluator=`policy-v1`；hard-deny source=`hard-deny-corpus-v1`；Host authority schema=`policy-receipt-v1`；named profile resolver=`permission-profile-v1`；internal rule-set Admin=`permission-rule-set-admin-v1`。Future public facade=`runtime.permissions`; internal composition receives Runtime-derived owner. Candidate Host boundary is named `HostSandboxPort` but is not frozen or implemented. Durable permission aggregate=`permission-snapshot-v1`，由ACT-ITEM-12-009 / CTR-ITEM-12-011 + CTR-ITEM-12-031唯一拥有，现为implementation-ready root `issue`/`get`/`revalidate`；content relation transaction前置已由ACT-ITEM-12-009-A交付并`done/accepted`。Canonical Effect class is exactly `safe_read | mutating_local | mutating_external | user_visible_effect | unknown`。

当前冻结范围：ACT-ITEM-12-001 domain、ACT-ITEM-12-002 pure evaluator、ACT-ITEM-12-003 named posture projection、ACT-ITEM-12-004 immutable permission-rule-set Admin、ACT-ITEM-12-004-A canonical definition bytes/content digest、ACT-ITEM-12-008 PolicyReceipt authority、ACT-ITEM-12-006-A hard-deny pure source、ACT-ITEM-12-009-A relation transaction与009-B/C/D/HAND/VIEW字母切片均已 `done/accepted`。ACT-ITEM-12-010 已 `done/accepted`。ACT-ITEM-12-011 / CTR-ITEM-12-033 已 `ready/done`：Policy core ExactRef 只消费 Kernel decoder/encoder，core 零 `kernel/admin` import；产品错误码与 public/permissions unavailable 不变。ACT-ITEM-12-009 parent 现 `ready/ready`：root issue 读 07-010 slots、Host 读 02-028 `current()`、revalidate 只读 08-011 inspect；current attach 仍是 ITEM-08 唯一写入。不得把 10-002 / 12-005 / 13-004 整页标 ready。ACT-ITEM-12-009-A只交付accepted WO-ITEM-02-008-C的permission snapshot↔permission-rule-set relation transaction与CTR-006 injection correction，不扩大原aggregate。Profile current/precedence、public/evaluate/explain、approval ledger、sandbox Host 与ACT-006-B仍由后续WO逐项细化，不能反向阻塞已accepted slice。Adeptify disposition：ACT-001/002/006-A=`借鉴`，ACT-003/004/004-A/005/008/009/009-A=`全新实现`；均不复制vendor代码。

## ACT-ITEM-12-001 frozen domain surface

唯一source owner为`packages/sdk/src/policy/core/domain/{effect-class,policy,target,rule,decision}.ts`；它只type-import`ExactRef`唯一owner，value-importaccepted `sha256Digest`与 Kernel `decodeExactRefV1`（`WO-ITEM-12-011` / `CTR-ITEM-12-033` 把 core 从 Admin `validateExactRef` 脱钩；Admin ExactRef helper 只留在 adapter），无I/O、clock、cache、registry、public export、receipt或Host claim。

```ts
type EffectClass = "safe_read" | "mutating_local" | "mutating_external" |
  "user_visible_effect" | "unknown";
type SandboxMode = "read_only" | "workspace_write" | "danger_full_access"; // P0 Domain classifySandboxModeV1({ sandboxMode })；未知字面 POLICY_INPUT_INVALID
type ApprovalPolicy = "untrusted" | "on_request" | "never"; // P0 Domain classifyApprovalPolicyV1({ approvalPolicy })；未知字面 POLICY_INPUT_INVALID

type CapabilityDescriptor =
  | Readonly<{ kind: "path"; operation: "read" | "list" | "search" | "create" | "write" | "delete" }>
  | Readonly<{ kind: "process"; operation: "execute" }>
  | Readonly<{ kind: "network"; operation: "connect" }>
  | Readonly<{ kind: "tool"; operation: "invoke" }>;

type PolicyTarget =
  | Readonly<{ kind: "path"; rootRef: ExactRef<"authorized-root">; relativeSegments: readonly string[] }>
  | Readonly<{ kind: "process"; executableBasename: string; argv: readonly string[] }>
  | Readonly<{ kind: "network"; origin: string }>
  | Readonly<{ kind: "tool"; toolRef: ExactRef<"tool"> }>;

type PolicyPatternAtom =
  | Readonly<{ kind: "literal"; value: string }>
  | Readonly<{ kind: "one" }>
  | Readonly<{ kind: "rest" }>;
type PolicyRefSelector<K extends string> =
  | Readonly<{ kind: "exact"; ref: ExactRef<K> }>
  | Readonly<{ kind: "any" }>;
type PolicyTextSelector =
  | Readonly<{ kind: "exact"; value: string }>
  | Readonly<{ kind: "any" }>;

type PolicyTargetPattern =
  | Readonly<{ kind: "path"; root: PolicyRefSelector<"authorized-root">; relativeSegments: readonly PolicyPatternAtom[] }>
  | Readonly<{ kind: "process"; executable: PolicyTextSelector; argv: readonly PolicyPatternAtom[] }>
  | Readonly<{ kind: "network"; origin: PolicyTextSelector }>
  | Readonly<{ kind: "tool"; tool: PolicyRefSelector<"tool"> }>;

type RuleAction = "allow" | "ask" | "deny"; // P0 Domain classifyRuleActionV1({ action })；未知字面 POLICY_INPUT_INVALID
type RuleSource = "managed" | "runtime" | "project" | "user"; // P0 Domain classifyRuleSourceV1({ source })；未知字面 POLICY_INPUT_INVALID
interface PermissionRuleSnapshot {
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"permission-rule">;
  readonly ruleSetRef: ExactRef<"permission-rule-set">;
  readonly action: RuleAction;
  readonly source: RuleSource;
  readonly capability: CapabilityDescriptor;
  readonly targetPattern: PolicyTargetPattern;
  readonly hard: boolean;
  readonly enabled: boolean;
  readonly fingerprint: `sha256:${string}`;
}

interface PolicyRuleSpecificity {
  readonly literalSegmentCount: number;
  readonly wildcardCount: number;
  readonly canonicalPatternByteLength: number;
}
interface PolicyRuleMatch {
  readonly ruleRef: ExactRef<"permission-rule">;
  readonly ruleSetRef: ExactRef<"permission-rule-set">;
  readonly ruleFingerprint: `sha256:${string}`;
  readonly action: RuleAction;
  readonly source: RuleSource;
  readonly hard: boolean;
  readonly targetFingerprint: `sha256:${string}`;
  readonly specificity: PolicyRuleSpecificity;
}
```

Typed wildcard只有`literal/one/rest`；`rest`最多一个且只在末尾。Path只含opaque root ref+relative lexical segments，不含绝对路径；process只含basename+argv token array，不接受shell string；network只接受逐字canonical `http(s)` origin，不在JS做DNS/IP/redirect安全证明；tool只接受exact ref。Rule canonicalizer按`prologue-permission-rule-v1\0` fixed-key preimage重算并验证fingerprint，不信任caller文本。完整bounds、canonical preimage与safe error shape由WO-ITEM-12-001第5节冻结。

ACT-001 exact functions是`validateEffectClass`、`canonicalizeCapabilityDescriptor`、`canonicalizePolicyTarget`、`canonicalizePolicyTargetPattern`、`canonicalPolicyTargetBytes`、`canonicalPolicyTargetPatternBytes`、`fingerprintPolicyTarget`、`canonicalizePermissionRuleSnapshot`、`matchPolicyRule`、`comparePolicyRuleMatches`、`orderPolicyRuleMatches`。所有output detached/deep-frozen；唯一错误为`POLICY_INPUT_INVALID/validation/retryable=false/recovery=none`和closed reason。Match output不含raw target/pattern。

Ordering负值表示left优先：source `managed < runtime < project < user`，literal count降序，wildcard count升序，canonical pattern UTF-8 byte length降序，rule exact-ref tuple code-unit/numeric升序。Action/hard不参与排序；同ref不同fact为input invalid。Action precedence只归ACT-002。

## ACT-ITEM-12-002 frozen pure evaluator surface

唯一source owner为`packages/sdk/src/policy/core/application/policy-evaluator.ts`。它只消费accepted ACT-001 domain functions/types，无I/O、owner、effect/session/operation refs、effect class、sandbox/profile、Admin/repository、Host capability、ceiling/island、receipt、approval result或public export。

### CTR-ITEM-12-002

**Surface：** internal `policy-v1` pure evaluator，exact function为`evaluatePolicy(input: unknown): PolicyEvaluationResult`；不从`@prologue/sdk`或subpath公开。

**输入 / 输出：** exact schema-1 outer input只含`approvalPolicy,capability,target,rules`，rules是dense `0..1024` accepted snapshots；输出只含schema/evaluator version、decision/reason/hard、target fingerprint、unique matched count和accepted bounded winner/null。

**稳定错误：** invalid/collision只保留accepted `POLICY_INPUT_INVALID/validation/retryable=false/recovery=none`和closed reason；normal deny是返回值。无raw cause/value、fallback allow或第二error owner。

**Mock / 消费方：** focused test和未来Mock直接运行production evaluator；后续 facade/Effect/approval/Host composition消费结果但不成为本WO source前置。

**版本：** input schema `1` / evaluator `policy-v1`；outer keys、rule bound、dedupe/collision、precedence/default、never transform、reason/winner/output shape变化均须Contract review。

```ts
interface EvaluatePolicyInput {
  readonly schemaVersion: 1;
  readonly approvalPolicy: ApprovalPolicy;
  readonly capability: CapabilityDescriptor;
  readonly target: PolicyTarget;
  readonly rules: readonly PermissionRuleSnapshot[];
}

type PolicyDecisionKind = "allow" | "ask" | "deny";
type PolicyDecisionReasonCode =
  | "HARD_DENY_MATCHED"
  | "POLICY_RULE_DENY"
  | "POLICY_RULE_ASK"
  | "POLICY_RULE_ALLOW"
  | "POLICY_DEFAULT_DENY"
  | "POLICY_APPROVAL_DISABLED";

interface PolicyEvaluationResult {
  readonly schemaVersion: 1;
  readonly evaluatorVersion: "policy-v1";
  readonly decision: PolicyDecisionKind;
  readonly reasonCode: PolicyDecisionReasonCode;
  readonly hard: boolean;
  readonly targetFingerprint: `sha256:${string}`;
  readonly matchedRuleCount: number;
  readonly winner: PolicyRuleMatch | null;
}
```

Fixed algorithm：closed/canonical validation → exact-ref duplicate/collision guard → match all unique rules → accepted total ordering → first hard deny → first non-hard deny → first ask → first allow → no-winner default deny。只有selected ask且`approvalPolicy=never`时返回deny/`POLICY_APPROVAL_DISABLED`并保留ask winner；never不改变allow/deny。Source/specificity只选择同一precedence bucket的winner，不能让allow覆盖deny。

同ref+同validated fingerprint重复snapshot只求值一次；同ref不同fingerprint无论disabled/unmatched均在match前`rule_collision`。Output detached/deep-frozen；winner沿用ACT-001 safe match，不含raw target/pattern/rule body。Host physical capability、parent/island/StartInput ceiling与hard-deny corpus在本pure result前后由后续owner独立求交；PolicyReceipt binding只由下述CTR-ITEM-12-003消费本result，不反向扩大pure evaluator。

## ACT-ITEM-12-008 frozen PolicyReceipt authority design

### CTR-ITEM-12-003

**Surface：** internal `policy-receipt-v1` domain/service/Port与Host process-private issue/inspect/revoke/active-assert；source owner与exact wire由WO-ITEM-12-008/ITEM-02 WO-008-B冻结并已`done/accepted`。它不从package root/subpath公开。

**输入 / 输出：** issue只接受accepted evaluator的`approvalPolicy/capability/target/rules`、TTL `1..300000`和idempotency key；caller不能提供decision/fingerprint/owner/runtime/epoch。Service closed-validate后调用`evaluatePolicy` exactly once并计算canonical rules fingerprint；Host绑定attested owner/runtime/host epoch并返回deep-frozen `PolicyReceiptSnapshotV1`。Snapshot只含opaque ref、decision/reason/hard、canonical capability、target/rules fingerprints、Host monotonic issued/expiry、status与receipt digest；不含rule body/path/argv/origin/owner或authority token。

**Authority：** 唯一事实源为HostState内bounded `PolicyReceiptState`，每authority最多16384行；AtomicStore/Admin/JS cache/shape-valid ref均无authority。Active按Host monotonic推进expired，revoke terminal，restart清空。Private active-assert在同一mutex内验证attested authority/status/capability/target；它不查Effect/fence/lease、不touch，返回投影也不授权独立IPC execute。

**稳定错误：** exact code/policy为`POLICY_RECEIPT_INPUT_INVALID/never/fix_input`、`POLICY_RECEIPT_NOT_FOUND/never/re_evaluate`、`POLICY_RECEIPT_EXPIRED/same_input/re_evaluate`、`POLICY_RECEIPT_REVOKED/never/re_evaluate`、`POLICY_RECEIPT_AUTHORITY_INVALID/never/reopen_runtime`、`POLICY_RECEIPT_IDEMPOTENCY_CONFLICT/never/fix_input`、`POLICY_RECEIPT_UNAVAILABLE/after_restart/reopen_runtime`、`POLICY_RECEIPT_PROTOCOL_INVALID/after_restart/reopen_runtime`。Error只含code/retry/recovery/operation。Malformed typed Host envelope不映射为domain code，而沿用ITEM-02 `HOST_RESPONSE_INVALID`并whole-adapter quarantine；well-formed `POLICY_RECEIPT_PROTOCOL_INVALID`也terminal quarantine whole adapter。

**Mock / 消费方：** 本Action无Mock与public consumer；真实证据是Tauri plugin/Rust state test。Future ITEM-10消费ref并拥有grant/fence；future ITEM-12/13 native executor只能在same command继续做fence/lease/physical checks。Ask/allow/deny receipt都不是touch authority。

**版本：** outer keys、rules preimage `prologue-policy-receipt-rules-v1\0`、issue preimage `prologue-policy-receipt-issue-v1\0`、receipt preimage `prologue-policy-receipt-v1\0`、TTL/capacity/epoch/restart/idempotency、optional `policy-receipt@1` exact3 commands或ACL变化均须ITEM-02+12 security Contract review。Exact preimage fields/order由WO-ITEM-12-008 §5冻结；receipt preimage排除自身digest与live status。

## ACT-ITEM-12-003 frozen named profile surface

Source owners为`packages/sdk/src/policy/core/domain/profile.ts`与`packages/sdk/src/policy/core/application/profile-resolver.ts`。它们只消费accepted `SandboxMode`、`ApprovalPolicy`、`PolicyDomainError`、`ExactRef`和`validateExactRef`，无I/O、current/default profile、owner、repository、rule body、decision、receipt、approval result或Host claim。

### CTR-ITEM-12-004

**Surface：** internal `permission-profile-v1` pure domain/resolver，exact functions为`canonicalizePermissionProfileRequest`、`comparePermissionRuleSetRefs`与`resolvePermissionProfile`；不从`@prologue/sdk`或subpath公开。

**输入 / 输出：** schema-1 exact posture与dense `0..64` permission-rule-set exact refs；输出fixed sandbox/approval projection及deduped/sorted refs。无owner/current/revision、rule body、decision/receipt或Host fact。

**稳定错误：** 只使用accepted `POLICY_INPUT_INVALID/validation/retryable=false/recovery=none`：shape=`invalid_shape`，schema/posture/ref/bound=`invalid_value`；dependency/raw cause不穿透，无fallback/partial result或第二error owner。

**Mock / 消费方：** focused test和未来Mock运行同一production resolver；后续 permission/execution-profile composition消费result。Mock不能自定义mapping，external consumer不成为source前置。

**版本：** input schema `1` / resolver `permission-profile-v1`；posture vocabulary/mapping、outer/output keys、64 bound、ref kind、dedupe/sort或error mapping变化均须Contract review。

```ts
type SecurityPosture = "strict" | "auto" | "dangerous"; // P0 Domain classifySecurityPostureV1({ posture })；未知字面 POLICY_INPUT_INVALID

interface PermissionProfileRequest {
  readonly schemaVersion: 1;
  readonly posture: SecurityPosture;
  readonly ruleSetRefs: readonly ExactRef<"permission-rule-set">[];
}

interface ResolvedPermissionProfile {
  readonly schemaVersion: 1;
  readonly resolverVersion: "permission-profile-v1";
  readonly posture: SecurityPosture;
  readonly sandboxMode: SandboxMode;
  readonly approvalPolicy: ApprovalPolicy;
  readonly ruleSetRefs: readonly ExactRef<"permission-rule-set">[];
}
```

Mapping exact为 `strict→read_only+untrusted`、`auto→workspace_write+on_request`、`dangerous→danger_full_access+never`。Request exact keys为`schemaVersion,posture,ruleSetRefs`；result exact keys为`schemaVersion,resolverVersion,posture,sandboxMode,approvalPolicy,ruleSetRefs`。Refs按kind/id code-unit、revision numeric升序，same exact ref collapse；same id different revision均保留，不读latest或storage order。

Resolver只投影caller已选择的refs，不dereference、不创建ask/allow/bypass/hard-deny rule，也不调用`evaluatePolicy`。Dangerous不能关闭hard-deny地板或制造Host capability；never不弹审批但也不越权。Profile current/default/revision、Character/Start/parent precedence与running Effect snapshot pinning由后续owner冻结，不属于本pure Contract。

## CTR-ITEM-12-005 Host enforcement（candidate；WO-005 blocked）

Current-byte audit证明旧placeholder interface不可冻结：它没有authorized-root binding，shape-valid PolicyReceipt/dispatch-fence refs不是Host authority，且独立`assert()`后另一次execute存在TOCTOU。Accepted ITEM-02 Host也只有exact 16 commands/6 capabilities，无sandbox transport/ACL/bridge/workspace registration。

唯一已确认的不变量是：lease最多5分钟，绑定Host-attested owner/runtime/host epoch、authorized-root exact revision、mode、capability digest和revocation epoch，不跨Host restart恢复；production assertion必须在同一native executor command/critical section内authoritatively验证current PolicyReceipt、Effect revision、executor、dispatch fence、canonical input/target、lease/root/capability及实际物理事实，然后才touch。缺失/过期/revoked/mismatch/unprovable全部executor=0；partial apply不能返回lease。

P0 capability/receipt只允许逐项声称native conformance实际证明的root confinement、network default/egress、process executable+argv/workspace boundary。完整namespace/container/VM/OS profile隔离属于P1；JS rules、cwd、Mock或Seatbelt availability不能冒充。Exact types/wire/error/allowlist/gates仍等待WO-005 `BLOCK-12-005-01～04`的PolicyReceipt source、authorized-root、sandbox Host topology和Effect/fence owner source全部accepted；此前CTR-ITEM-12-005不构成实现授权。

**2026-08-28 applicability amendment：** CTR-ITEM-12-005的Policy/Approval执行门属于“外层领域命令准备造成受控副作用”的授权边界，不按该命令内部每一个AtomicStore、SecureContent stage/publish或recovery checkpoint子步骤重复建立。Agent、Tool或其他领域命令在其Contract要求授权时，必须先由外层owner完成唯一`Effect → Policy/Approval → authorized execute`链；进入AppData source后的Atomic/SecureContent调用只是该已授权命令的内部durable persistence，不得再mint第二个Effect、PolicyReceipt或ApprovalRequest，也不得重跑审批。直接由App拥有、其产品Contract不要求Policy/Approval的AppData CRUD不会仅因使用Host storage primitive而自动变成审批事件；它仍须通过既有owner identity、Host capability/ACL、closed input、CAS/idempotency与recovery门。该解释不允许AppData替外层需要授权的Agent/Tool命令补签、绕过或伪造authority，也不把CTR-ITEM-12-005其余candidate Host enforcement细节标为ready。

## ACT-ITEM-12-004 frozen internal rule-set Admin surface

唯一new source owners为`packages/sdk/src/policy/core/domain/rule-set.ts`与`packages/sdk/src/policy/adapters/admin-registration.ts`。它们消费accepted ACT-001 rule validator、ITEM-06 mutation/query/delete/no-active-reference primitives及Runtime composition传入的`OwnerScope/AtomicStorePort/ClockPort`。一个Admin row就是一个完整`permission-rule-set` revision；禁止把成员拆成独立mutable rows后仍复用同一exact set ref。

### CTR-ITEM-12-006

**Surface：** internal `permission-rule-set-admin-v1` canonical aggregate与registration；exact functions为`canonicalizePermissionRuleSetDefinition`、`canonicalPermissionRuleSetDefinitionBytes`、`digestPermissionRuleSetDefinition`、`projectPermissionRuleSetSnapshot`、`createPermissionRuleSetAdminRegistration`。这些是内部模块export，不从`@prologue/sdk`或subpath公开。

**输入 / 输出：** create/replace/remove/get/list只操作exact `permission-rule-set` aggregate；definition含dense `0..1024` accepted `PermissionRuleSnapshot`。每个child `ruleSetRef`必须等于set ref，child rule revision必须等于set revision；same exact rule collapse，same id不同exact fact拒绝；canonical output按rule id code-unit升序。Full get返回rules；list只返回bounded safe summary。

**稳定错误：** malformed/oversize/ref或revision drift/duplicate id/accepted rule failure统一`ADMIN_INPUT_INVALID`且mutation/Clock/Store write为0；accepted Admin resource/idempotency/CAS/tombstone errors与Runtime Store/Clock errors保持owner，不转换为Policy错误。任何dependency/raw cause、rule body/path/argv不进error。

**Mock / 消费方：** focused test以同一production registration配deterministic AtomicStore/Clock；未来internal rule-set resolver exact-get后才把rules交给accepted evaluator。Public facade、profile current、approval/receipt/Host不是source consumer，也不成为本Action前置。

**版本：** definition schema `1` / registration `permission-rule-set-admin-v1` / registration version `1`；aggregate kind、1024 bound、child alignment/ordering、canonical bytes、delete policy或summary shape变化均须Contract review。

```ts
interface PermissionRuleSetDefinitionV1 {
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"permission-rule-set">;
  readonly rules: readonly PermissionRuleSnapshot[];
}

interface PermissionRuleSetSnapshotV1 {
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"permission-rule-set">;
  readonly rules: readonly PermissionRuleSnapshot[];
  readonly fingerprint: `sha256:${string}`;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
}

interface PermissionRuleSetSummaryV1 {
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"permission-rule-set">;
  readonly ruleCount: number;
  readonly fingerprint: `sha256:${string}`;
  readonly updatedAtMs: number;
}

interface PermissionRuleSetAdminPort {
  create(input: Readonly<{
    definition: PermissionRuleSetDefinitionV1;
    idempotencyKey: string;
  }>): Promise<PermissionRuleSetSnapshotV1>;
  replace(input: Readonly<{
    ref: ExactRef<"permission-rule-set">;
    expectedRevision: number;
    definition: PermissionRuleSetDefinitionV1;
    idempotencyKey: string;
  }>): Promise<PermissionRuleSetSnapshotV1>;
  remove(input: Readonly<{
    ref: ExactRef<"permission-rule-set">;
    expectedRevision: number;
    idempotencyKey: string;
  }>): Promise<AdminDeleteReceipt<"permission-rule-set">>;
  get(ref: ExactRef<"permission-rule-set">): Promise<PermissionRuleSetSnapshotV1>;
  list(input: Readonly<{
    limit: number;
    cursor?: string;
  }>): Promise<StablePage<PermissionRuleSetSummaryV1>>;
}

function canonicalizePermissionRuleSetDefinition(
  input: unknown,
): PermissionRuleSetDefinitionV1;

function canonicalPermissionRuleSetDefinitionBytes(
  input: unknown,
): Uint8Array;

function digestPermissionRuleSetDefinition(
  input: unknown,
): `sha256:${string}`;

function projectPermissionRuleSetSnapshot(
  input: AdminSnapshot<"permission-rule-set", PermissionRuleSetDefinitionV1>,
): PermissionRuleSetSnapshotV1;

function createPermissionRuleSetAdminRegistration(input: Readonly<{
  owner: OwnerScope;
  store: AtomicStorePort;
  clock: ClockPort;
  referenceTruth: AdminReferenceTruthAdapter<
    "permission-rule-set",
    PermissionRuleSetDefinitionV1
  >;
}>): PermissionRuleSetAdminPort;
```

Factory input为closed required exact `{owner,store,clock,referenceTruth}`；`referenceTruth`exact type为`AdminReferenceTruthAdapter<"permission-rule-set", PermissionRuleSetDefinitionV1>`。不存在optional/default/overload/no-active fallback；missing/extra、`inspect`/`commitTombstone`不可调用时统一`ADMIN_INPUT_INVALID`且Clock/Store/relation I/O为0。Production internal composition必须用`createTauriPermissionSnapshotRelation(...)`产生同一relation object并显式注入；existing permission-rule-set 14-case/8-mutant Memory suite只显式注入deterministic count-zero scripted double，不得import production no-active factory或声称Host/SQLite durability。

Definition exact keys为`schemaVersion,ref,rules`；snapshot exact keys为`schemaVersion,ref,rules,fingerprint,createdAtMs,updatedAtMs`；summary exact keys为`schemaVersion,ref,ruleCount,fingerprint,updatedAtMs`。Create只接受set revision 1；replace要求input ref revision=`expectedRevision`且definition ref为same id/revision+1。Rules先逐项调用accepted `canonicalizePermissionRuleSnapshot`，不复制其fingerprint grammar；再按id code-unit排序、collapse same exact ref+fingerprint并拒绝same id不同exact fact。Definition canonical bytes为UTF-8 prefix `prologue-permission-rule-set-definition-v1\0`加fixed-key compact JSON；nested rules使用accepted canonicalized output，candidate不能从public/raw text信任fingerprint。

WO-004-A把唯一serializer owner从Admin adapter移到`policy/domain/rule-set.ts`：`canonicalPermissionRuleSetDefinitionBytes(input)`先调用accepted canonicalizer，再编码并在返回前执行`1..262144` byte fence，每次返回fresh owned `Uint8Array`；`digestPermissionRuleSetDefinition(input)`只计算`sha256Digest(canonical bytes)`，不增加第二prefix。两者validation/collision均保持`ADMIN_INPUT_INVALID`，1025 rules在child read前拒绝，canonical bytes overlimit在hash前拒绝。

Content digest只表示definition content。它不得等同或替代ITEM-06 `CanonicalAdminDefinition.definitionFingerprint`、含owner/state/timestamps的Admin snapshot fingerprint，也不得替代create changed-fields、replace typed-payload或replace changed-fields operation digest。WO-004-A已保持operation-specific prefixes、codec IDs/version、registrationVersion、1024 rule bound、262144 byte ceiling与fixture 14/8逐字节不变；WO-009-A只把production delete reference truth从内建no-active切换为required injected relation，不改上述bytes或digest owner。

Registration exact ceilings为definition `262144` bytes、filter `64` bytes、summary `1024` bytes；codec schema/IDs分别为`permission-rule-set-definition-v1`、`permission-rule-set-filter-v1`、`permission-rule-set-summary-v1`、`admin-snapshot-permission-rule-set/1`与`admin-stored-record-permission-rule-set/1`。Filter唯一value为`{schemaVersion:1}`，stable sort fields只为`id,revision`。Create/replace digests只使用operation-specific v1 prefix + canonical definition bytes；任何prefix/codec/ceiling变化均属本Contract version review。

Registration固定delete capability=`enabled`、policy=`revoke_on_next_use`。`activeReferenceCreatePaths="none"`只保留为旧prepared ledger的closed compatibility digest，不再是production current reference truth或factory default。Public drafts、trusted `source/hard` assignment、rule fingerprint construction、profile current、ruleset resolution/evaluate/explain、PolicyReceipt/approval ledger与Host仍是later owner，不能塞入本internal port。

ITEM-06 aggregate topology correction与ACT-004 exact四文件均已`done/accepted`；`permission-rule-set` single-row kind、`enabled/revoke_on_next_use`已有source。WO-009-A是一次性真实relation transaction adapter owner，不反向改写accepted aggregate bytes。

**Legacy prepared compatibility：** relation上线后只接受一个old no-active prepared形态：`guardRevision=0`、`referenceCount=0`，`referenceSetDigest`必须由accepted declaration exact `{schemaVersion:1,kind:"permission-rule-set",registrationVersion:1,contractId:"CTR-ITEM-12-006",activeReferenceCreatePaths:"none"}`按ITEM-06 v1 grammar计算，且current relation edge count=0、guard head absent（等价revision 0）。仅此时等价empty；成功仍把原prepared逐字段作为`committedGuard`返回。任一edge/head/digest漂移都是`guard_changed`。Matching old atomic receipt只允许完成这一same command并补specialized receipt；old committed Admin ledger仍ledger-first直接replay且relation call=0。这不是codec bump、row/ledger migration或raw publication adoption；registration/stored-record codec继续exact `1/1`。

## ACT-ITEM-12-006-A hard-deny canonical source（done/accepted；Host integration blocked）

### CTR-ITEM-12-012

**Surface / owner：** internal `packages/sdk/src/policy/core/domain/hard-deny.ts`唯一拥有`hard-deny-corpus-v1` value、canonical bytes、digest和package-fixed current singleton；exact runtime functions为`getCurrentHardDenyCorpus()`与`queryHardDenyCorpus(input)`，不从package root/subpath公开。它只value-import accepted `sha256Digest`，不读Admin/profile/env/storage/Host，也不创建second evaluator。WO-009 hard-deny source resolver只消费current `sourceVersion/sourceRef/contentDigest`；`sourceRef` exact为`null`，因为本source是不可配置的package singleton。

```ts
export type HardDenyDomainV1 = "process" | "path" | "network";
export type HardDenyProcessClassificationV1 =
  | "filesystem-format"
  | "process-amplification"
  | "shell-eval-bypass";
export type HardDenyPathClassificationV1 =
  | "absolute-or-noncanonical"
  | "outside-authorized-root"
  | "sensitive-root"
  | "symlink-or-identity-escape"
  | "unsupported-device-or-special-file";
export type HardDenyNetworkClassificationV1 =
  | "dns-empty-mixed-or-rebound"
  | "plaintext-credential-transport"
  | "private-linklocal-metadata-or-reserved"
  | "redirect-unverified-or-downgraded";
export interface HardDenySemanticGuaranteeByClassificationV1 {
  readonly "filesystem-format": "The Host proves that the command intent creates, formats, or replaces a filesystem on a disk, volume, or device.";
  readonly "process-amplification": "The Host proves that the command intent recursively creates unbounded process amplification.";
  readonly "shell-eval-bypass": "The Host proves that free-form shell or interpreter evaluation bypasses the executable-plus-argv no-shell boundary; ordinary inline code, a bounded ScriptTool, or ordinary interpreter argv is not sufficient.";
  readonly "absolute-or-noncanonical": "The request cannot be represented as the current opaque authorized root plus canonical relative segments.";
  readonly "outside-authorized-root": "The Host proves that the target is not a strict component-wise descendant of the current authorized-root grant.";
  readonly "sensitive-root": "The ITEM-13 Host owner proves that the current root or target is in its protected system-or-credential location class.";
  readonly "symlink-or-identity-escape": "The ITEM-13 Host owner proves that symlink, canonicalization, rename, or identity drift makes the target escape or differ from the previously proven object.";
  readonly "unsupported-device-or-special-file": "The ITEM-13 Host owner proves that the target or an ancestor is in its prohibited device, special-file, or special-subtree class.";
  readonly "dns-empty-mixed-or-rebound": "The Host proves that DNS results are empty or mix allowed and disallowed address classes, or that the connect target no longer matches the verified resolution.";
  readonly "plaintext-credential-transport": "The Host proves that credential material would be sent over plaintext HTTP; URL userinfo or an ordinary plaintext public request alone is not sufficient.";
  readonly "private-linklocal-metadata-or-reserved": "The Host proves that an effective connect target is private, link-local, metadata, reserved, or a mapped equivalent.";
  readonly "redirect-unverified-or-downgraded": "The Host proves that a redirect lacks a fresh Policy and Host check or reduces verified transport or credential safety.";
}
type HardDenyEntryForV1<
  D extends HardDenyDomainV1,
  C extends keyof HardDenySemanticGuaranteeByClassificationV1 & string,
> = Readonly<{
  schemaVersion: 1;
  entryId: `hard-deny.${D}.${C}`;
  domain: D;
  classification: C;
  semanticGuarantee: HardDenySemanticGuaranteeByClassificationV1[C];
}>;
export type HardDenyCorpusEntryV1 =
  | { [C in HardDenyProcessClassificationV1]: HardDenyEntryForV1<"process", C> }[HardDenyProcessClassificationV1]
  | { [C in HardDenyPathClassificationV1]: HardDenyEntryForV1<"path", C> }[HardDenyPathClassificationV1]
  | { [C in HardDenyNetworkClassificationV1]: HardDenyEntryForV1<"network", C> }[HardDenyNetworkClassificationV1];
export interface HardDenyCorpusV1 {
  readonly schemaVersion: 1;
  readonly corpusVersion: "hard-deny-corpus-v1";
  readonly entries: readonly HardDenyCorpusEntryV1[];
}
export interface HardDenyCorpusSnapshotV1 {
  readonly schemaVersion: 1;
  readonly sourceVersion: "hard-deny-corpus-v1";
  readonly sourceRef: null;
  readonly contentDigest: `sha256:${string}`;
  readonly value: HardDenyCorpusV1;
}
export interface HardDenyCorpusQueryV1 {
  readonly schemaVersion: 1;
  readonly sourceVersion: "hard-deny-corpus-v1";
  readonly domain: HardDenyDomainV1;
  readonly classification: string;
}
export interface HardDenyCatalogHitV1 {
  readonly schemaVersion: 1;
  readonly sourceVersion: "hard-deny-corpus-v1";
  readonly contentDigest: `sha256:${string}`;
  readonly entry: HardDenyCorpusEntryV1;
}
export type HardDenySourceErrorReason = "invalid_shape" | "invalid_value" | "version_unavailable";
export interface HardDenySourceError extends Error {
  readonly name: "HardDenySourceError";
  readonly code: "HARD_DENY_INPUT_INVALID" | "HARD_DENY_VERSION_UNAVAILABLE";
  readonly category: "validation" | "unavailable";
  readonly retryable: false;
  readonly recovery: "none" | "upgrade_runtime";
  readonly reasonCode: HardDenySourceErrorReason;
}
export function getCurrentHardDenyCorpus(): HardDenyCorpusSnapshotV1;
export function queryHardDenyCorpus(input: unknown): HardDenyCatalogHitV1 | null;
```

**Value / canonical identity：** entries exact为：

- process `filesystem-format | process-amplification | shell-eval-bypass`；
- path `absolute-or-noncanonical | outside-authorized-root | sensitive-root | symlink-or-identity-escape | unsupported-device-or-special-file`；
- network `dns-empty-mixed-or-rebound | plaintext-credential-transport | private-linklocal-metadata-or-reserved | redirect-unverified-or-downgraded`。

Authoritative value/hit是上述按domain判别的closed union；`entryId`只能由同一domain/classification pair以模板字面量exact派生，`semanticGuarantee`也由同一classification索引到exact literal，二者都不能接收独立caller string，known classification放在错误domain也不能命中。Classification/ID只允许ASCII `1..96` bytes且exact regex `^[a-z0-9]+(?:[.-][a-z0-9]+)*$`；entries按domain rank `process < path < network`、再按entryId code-unit升序，same exact collapse、same id不同fact拒绝。Canonical bytes是UTF-8 `prologue-hard-deny-corpus-v1\0` + fixed-key compact JSON，root key order=`schemaVersion,corpusVersion,entries`、entry order=`schemaVersion,entryId,domain,classification,semanticGuarantee`；`contentDigest=sha256Digest(bytes)`且digest不进入自身preimage。因此每句normative guarantee的exact UTF-8 bytes都受content digest约束，不只是文档标签。所有output fresh/detached/deep-frozen。

上面`HardDenySemanticGuaranteeByClassificationV1`的十二个exact sentence是每个class随v1 digest冻结的normative semantic guarantee，不是Host predicate实现；其逐项含义为：

- process / `filesystem-format`：verified command intent会在disk、volume或device上创建、格式化或替换filesystem；qm的`mkfs` hard denial是当前P-04c证据。
- process / `process-amplification`：verified command intent会递归地产生无界process amplification（fork-bomb语义）；qm fork-bomb hard denial是当前P-04c证据。
- process / `shell-eval-bypass`：verified command intent使用free-form shell/interpreter evaluation绕过P0 executable+argv/no-shell边界或形成SEC-03 interpreter-eval后门；仅出现inline code、运行accepted bounded ScriptTool或普通解释器argv都不足以归类。
- path / `absolute-or-noncanonical`：request不能表示为当前opaque authorized-root加canonical relative segments，包括absolute、traversal或控制字符形态；本source不保存这些raw值。
- path / `outside-authorized-root`：Host physical resolution证明target不是current grant root的strict component-wise descendant。
- path / `sensitive-root`：ITEM-13 physical owner证明current root或target落入其受保护system/credential location class。
- path / `symlink-or-identity-escape`：ITEM-13 physical owner证明symlink/canonicalization/rename/identity drift使target逃逸或不再是先前证明的同一对象。
- path / `unsupported-device-or-special-file`：ITEM-13 physical owner证明target或ancestor属于其禁止的device、special-file或special-subtree class。
- network / `dns-empty-mixed-or-rebound`：Host resolver证明DNS结果为空、同时含allowed/disallowed address class，或connect target不再匹配该次verified resolution。
- network / `plaintext-credential-transport`：Host request/transport owner证明credential material将通过plaintext HTTP发送；只有locator含userinfo或普通plaintext public request本身都不足以归类。
- network / `private-linklocal-metadata-or-reserved`：Host classifier证明任一effective connect target属于private、link-local、metadata、reserved或其mapped-equivalent address class。
- network / `redirect-unverified-or-downgraded`：Host redirect owner证明redirect未经过fresh Policy/Host check，或降低已验证transport/credential safety。

Future Host fact owner只有在证明对应整句semantic guarantee时才可投影。Detection algorithm、address/range table、physical predicate与same-touch evidence归ACT-006-B及Host semantic digest；它们不得进入本source。已发布class的含义不得静默扩大、缩小或重解释；任何semantic change都必须新sourceVersion、new contentDigest、security review与release note。当前证据只把qm `mkfs`/fork-bomb及Prologue no-shell bypass放入process hard floor：qm中recursive delete、destructive SQL与remote pipe-to-shell是approval而非hard denial，因此v1不收录；broad `inline-code-eval`、privilege escalation、raw-device write与generic resource exhaustion也因current requirement/owner语义不足而删除。

**Query / error：** validation/control precedence固定为：(1) shape/descriptors/prototype；(2) schema/value；(3) version unavailable；(4) exact lookup。第一步只接受non-null、non-array、`Object.getPrototypeOf(input)===Object.prototype`且exact own keys=`schemaVersion,sourceVersion,domain,classification`的record；不得有symbol/extra key/accessor，四个required key不得继承且都必须是own enumerable data descriptor。Validation只能读取已取得descriptor的`.value`，不得执行property `Get`或caller getter。任何`ownKeys/getOwnPropertyDescriptor/getPrototypeOf`等reflective Proxy trap抛错都catch并映射`HARD_DENY_INPUT_INVALID/invalid_shape`；raw exception/message/stack/cause不得外泄。第二步依次验证`schemaVersion===1`、domain exact、sourceVersion/classification type/bytes/grammar；sourceVersion exact为ASCII `1..64` bytes及`^hard-deny-corpus-v[1-9][0-9]*$`，classification exact为ASCII `1..96` bytes及`^[a-z0-9]+(?:[.-][a-z0-9]+)*$`，失败为`invalid_value`。第三步才把canonical但非current sourceVersion映射`HARD_DENY_VERSION_UNAVAILABLE/version_unavailable`。第四步按exact domain/classification pair查询：known pair返回带current digest且entry为closed union的safe hit，canonical unknown或known class放在错误domain都返回`null`。Hit/null只回答catalog membership，不含`decision/authorized/hostVerified`，null永远不是allow。Error exact visible fields=`name,code,category,retryable,recovery,reasonCode,message`，message=code、stack/cause不可见，无raw input/path/argv/origin/IP。

**Mock / consumer / version：** focused test和future Mock都调用production singleton/query，不得注入更小entry set。Corpus classification及上述semantic guarantees是ITEM-12 stable semantic vocabulary，不是假装accepted的Host fact DTO或fact truth。ACT-006-B必须等待ITEM-13 command/root-guard和ITEM-03/Host network owner冻结verified projection、Host semantic digest及same-touch control order；它不得复制absolute sensitive prefixes、DNS/IP tables或transport。任何entry、semantic guarantee、frame/order变化发布新corpus/source version并做security review/release note；user/project/Admin/Plugin/Skill、Dangerous、never、always-allow均无override surface。Package downgrade面对future version必须version-unavailable，不能以v1替代current。

**迁移：** `借鉴`，vendor copy=`0`。Adeptify shell regex/raw checker/path prefix不可迁；authorized-root sensitive truth继续由ITEM-13唯一拥有；IP/DNS/redirect只借鉴fail-closed方向且继续由Host owner分类。既有P-04c/P-06/T-20/SCEN-05/SEC-02/03/04/10与Architecture §9/§10已足够，无新增requirement/architecture owner。

## ACT-ITEM-12-009 permission snapshot aggregate（implementation-ready root issue / revalidate）

### CTR-ITEM-12-011

**唯一身份与边界：** `permission-snapshot-v1` 是一个执行上下文最终权限 ceiling 的唯一 durable content identity owner。owner-scoped content store可同时存在多个historical snapshot；content row及其rule-set active-reference edges只证明immutable candidate已发布，不证明它已成为任何context的current snapshot。每个可执行root Run、child Run、Skill/Subagent invocation必须由其既有context owner通过authoritative mutable relation恰好绑定一个current snapshot exact ref；该owner以durable CAS随context state/lineage原子attach或replace，ITEM-12不写这条relation，也不从content row、reference edge或latest scan推断current。child 的 parent snapshot 是 lineage/source，不是与 `executionPermissionSnapshotRef` 并存的第二 snapshot。ITEM-10 application 必须调用本 Contract 的`revalidate`，由ITEM-12先核对传入ref正是该exact context的current binding并复验source，随后只把返回的`ref + hash`交给Effect domain；ITEM-10 domain不解析source、不重算Policy，也不接受caller hash。PolicyReceipt、approval grant、dispatch fence、sandbox lease与Host process-private authority继续各自拥有短期执行权限，不能由durable snapshot恢复。

**Aggregate value：** 下列shape是持久化语义，不含owner、clock或mutable status。`PermissionSourceBindingV1`只冻结source owner给出的immutable content identity；snapshot issuer不得接收caller自报的`sourceVersion/contentDigest`。

```ts
type PermissionDigest = `sha256:${string}`;

interface PermissionSourceBindingV1 {
  readonly schemaVersion: 1;
  readonly sourceVersion: string;
  readonly sourceRef: ExactRef<string> | null;
  readonly contentDigest: PermissionDigest;
}

interface PermissionSnapshotParentV1 {
  readonly ref: ExactRef<"permission-snapshot">;
  readonly hash: PermissionDigest;
}

interface PermissionRuleLayerDigestsV1 {
  readonly managed: PermissionDigest;
  readonly user: PermissionDigest;
  readonly project: PermissionDigest;
  readonly runtime: PermissionDigest;
}

interface PermissionCapabilityIslandsV1 {
  readonly character: readonly PermissionSourceBindingV1[];
  readonly skill: readonly PermissionSourceBindingV1[];
  readonly subagent: readonly PermissionSourceBindingV1[];
}

interface PermissionSnapshotValueV1 {
  readonly schemaVersion: 1;
  readonly snapshotVersion: "permission-snapshot-v1";
  readonly composition: PermissionSourceBindingV1;
  readonly parent: PermissionSnapshotParentV1 | null;
  readonly hostPhysicalCapability: PermissionSourceBindingV1;
  readonly sandboxMode: SandboxMode;
  readonly approvalPolicy: ApprovalPolicy;
  readonly ruleSets: readonly PermissionSourceBindingV1[];
  readonly ruleLayers: PermissionRuleLayerDigestsV1;
  readonly islands: PermissionCapabilityIslandsV1;
  readonly startInputOverride: PermissionSourceBindingV1 | null;
  readonly hardDeny: PermissionSourceBindingV1;
}

interface PermissionSnapshotV1 {
  readonly schemaVersion: 1;
  readonly snapshotVersion: "permission-snapshot-v1";
  readonly ref: ExactRef<"permission-snapshot">;
  readonly hash: PermissionDigest;
  readonly value: PermissionSnapshotValueV1;
}

interface PublishedPermissionSnapshotV1 {
  readonly schemaVersion: 1;
  readonly publicationVersion: "permission-snapshot-publication-v1";
  readonly candidateRef: ExactRef<"permission-snapshot">;
  readonly contentHash: PermissionDigest;
}

interface VerifiedPermissionSnapshotV1 {
  readonly schemaVersion: 1;
  readonly snapshotVersion: "permission-snapshot-v1";
  readonly ref: ExactRef<"permission-snapshot">;
  readonly hash: PermissionDigest;
}
```

所有`sourceVersion`必须是1..64 UTF-8 bytes、lower-kebab并以`-v<positive integer>`结尾；所有digest必须是lowercase `sha256:<64hex>`。`composition` 是profile current/precedence、Runtime/Character/Start/parent选择结果的authoritative immutable source binding，且`sourceRef`必填；它不能是caller拼装的摘要。`hostPhysicalCapability`必须是跨Host instance稳定、只覆盖真实可证明permission ceiling的semantic digest；它至少随所选opaque authorized-root exact revision、root read/write boundary、process/network/sandbox capability semantics变化，但不携带raw path或可执行grant。Current `HostCapabilityManifest.manifestDigest` 不得代入。v1 消费 CTR-ITEM-02-020 `createHostPhysicalCapabilitySourceV1().current()`；诚实表 file-write/network/process 仍为 closed/none，不解 13-004 / 12-005 / ACT-006-B。root grant/lease仍须Host live reissue/assert。`ruleSets`每项必须有`permission-rule-set` exact ref，`contentDigest = sha256Digest(canonical permission-rule-set definition bytes)`；canonical definition bytes沿用ACT-004已accepted `prologue-permission-rule-set-definition-v1\0` + fixed-key definition，不得使用含owner/state/timestamps的Admin snapshot fingerprint。`ruleLayers`分别对resolved rules按source分桶；raw rule/path/argv/origin不进入snapshot preimage。Plugin建议权限只能进入runtime rules，Skill manifest ceiling只能进入skill island，不能悄悄增加第七authority layer。

`islands.character/skill/subagent`与`startInputOverride`的空列表/null是有意义的canonical absent，不允许直接省字段；list member和present Start binding都必须带source owner可复验的exact locator，null `sourceRef`只可由Host/hard-deny singleton source Contract显式允许。`hardDeny`永远必填，exact消费CTR-ITEM-12-012 current `{sourceVersion:"hard-deny-corpus-v1",sourceRef:null,contentDigest}`；Dangerous/never/allow不能令它absent或减少entry。该binding只证明catalog identity，不证明ACT-006-B Host classification/enforcement已完成。`parent=null`只允许root context；child/Skill/Subagent context必须绑定parent ref+hash并在签发时证明`childEffective ⊆ parentFrozen ∩ requested ∩ Host ∩ Policy`。相等可接受，扩大拒绝。

**Root v1 consume（本页 ready）：** `compositionRef.kind` leftover 钉 `agent-resolution-receipt`（CTR-ITEM-07-019 / 07-010）。七键 slots canonical absent=`null`（CTR-ITEM-07-007）：`character/skill === null` → `islands.character/skill = []`；`start === null` → `startInputOverride = null`；`parent === null` → snapshot `parent = null`；无 `subagent` 键 → `islands.subagent = []`。ITEM-18/20 contribution 未就绪时 **不得等待 CRUD**：只消费 `null` 为空 island。present 非 `null` 的 Character/Skill/Start locator 本切片 `PERMISSION_SNAPSHOT_SOURCE_UNAVAILABLE`，禁止静默映射成空列表。`contextRef.kind` leftover 钉 `agent-run`（CTR-ITEM-08-023 / 08-011）。`hostPhysicalCapability` leftover 钉消费 `createHostPhysicalCapabilitySourceV1({schemaVersion:1,selectedAuthorizedRoot}).current()`（CTR-ITEM-02-020）；七键 slots 无 authorized-root 槽，factory 捕获已绑定的 `current()`，本页不发明 path、不复用 `manifestDigest`。v1 无 posture 槽：`sandboxMode="read_only"`、`approvalPolicy="untrusted"`、`ruleSets=[]`、四 `ruleLayers` 用 empty-layer digest。child/Skill current 与 child subset 不在本页。

**Canonical bytes与ref↔hash：** 不依赖ITEM-05 JCS。`U32(n)`是四字节big-endian unsigned integer；`F(bytes)=U32(bytes.byteLength)||bytes`；`T(s)=F(UTF8(s))`；`X(ref)=F(canonicalExactRefBytes(ref, ref.kind))`；`O(null)=0x00`，`O(value)=0x01||value`；`L(items)=U32(items.length)||Σ(F(itemBytes))`；`D`只接受lowercase 71-byte `sha256:<64hex>`并按`T`编码。`B(binding)=U32(1)||T(sourceVersion)||O(X(sourceRef))||D(contentDigest)`；`P(parent)=O(X(ref)||D(hash))`。所有list先按exact ref tuple排序；same exact ref + same sourceVersion + same digest collapse，same exact ref但任一binding fact不同为integrity failure。

每个rule source的inner digest也固定，不信任Admin summary：`ruleLayerDigest(source,rules)=sha256Digest(UTF8("prologue-permission-rule-layer-v1\0")||T(source)||L(rules.map(rule => X(rule.ref)||D(rule.fingerprint))))`；`rules`先按exact rule ref tuple排序/dedupe，且每项已经ACT-001 canonical validator复验。空layer仍用count=0计算独立digest，因此managed/user/project/runtime都显式进入outer preimage。

Snapshot preimage是下列唯一顺序；field name不另编码，任何顺序、tag、marker或member bytes改变均须新`snapshotVersion`：

```text
UTF8("prologue-permission-snapshot-v1\0")
|| U32(schemaVersion=1)
|| T(snapshotVersion)
|| B(composition)
|| P(parent)
|| B(hostPhysicalCapability)
|| T(sandboxMode)
|| T(approvalPolicy)
|| L(ruleSets.map(B))
|| D(ruleLayers.managed)
|| D(ruleLayers.user)
|| D(ruleLayers.project)
|| D(ruleLayers.runtime)
|| L(islands.character.map(B))
|| L(islands.skill.map(B))
|| L(islands.subagent.map(B))
|| (startInputOverride === null ? O(null) : O(B(startInputOverride)))
|| B(hardDeny)
```

`hash=sha256Digest(preimage)`；`ref={kind:"permission-snapshot", id:hash, revision:1}`。因此ref是content-addressed，不mint random id，revision永远为1，hash/preimage不自指。该id已核对accepted ExactRef validator source `packages/sdk/src/kernel/admin/exact-ref.ts`：`ID_PATTERN=/^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/`允许冒号且上限256字符，`sha256:<64hex>`共71个ASCII字符；本处只复用该accepted语法，不改变ExactRef语义。Preimage明确排除owner/plain identity、timestamps、decision、PolicyReceipt、approval/grant/fence/lease、Host/runtime instance、某次Effect的capability/target、raw path/argv/network body与secret。Snapshot store位于owner-derived AtomicStore namespace，所以hash相同不授予跨owner读取。

**Store与生命周期：** ITEM-12 content publication只消费internal typed `PermissionSnapshotRelationPort`；不向aggregate/service注入generic `AtomicStorePort`，不调用generic `commit/get/list`。它不是Admin registration，不把ITEM-06 14-kind topology扩为第15 kind。Snapshot commit固定`kind=permission-snapshot`、`id=hash`、`expectedRevision=0`、codec `permission-snapshot-value-v1@1`，codec bytes就是上述canonical value bytes；internal idempotency key由hash确定，`inputFingerprint=hash`。Concurrent same-content publish只能产生同一revision-1 row；same id/different bytes为`STORAGE_CORRUPT`，不得replace/last-write-wins。

Relation Port把“snapshot atomic row + mandatory publication marker + snapshot→每个permission-rule-set exact ref edge + each target guard head + specialized/atomic receipts”放在唯一SQLite `BEGIN IMMEDIATE`。没有externally committed staging；generic get在COMMIT前看不到row，COMMIT后即使edge count=0也必须有marker。Typed `get`从marker出发核对row/full edge set，是唯一production published read；generic `atomic_get_v1`可raw-observe旧/unmarked row但没有authority，public Rust generic `atomic::commit/list`必须在Clock/connection/SQL前对literal `permission-snapshot` fail closed。Reference inspect/add、ACT-004 guarded tombstone与future release必须共用该owner；本切片不提供release/remove/GC。Crash只允许“全无”或“row+marker+all edges+heads+receipts全有”；后者也只是`PublishedPermissionSnapshotV1` candidate，不是context current或ITEM-10 handoff。

```ts
interface PermissionSnapshotRuleSetBindingV1 {
  readonly ruleSetRef: ExactRef<"permission-rule-set">;
  readonly contentDigest: `sha256:${string}`;
}

interface PermissionSnapshotRelationPublicationV1 {
  readonly storeReceipt: StoreCommitReceipt;
  readonly edgeCount: number;
  readonly edgeSetDigest: `sha256:${string}`;
}

interface PermissionSnapshotRelationRecordV1<T extends CanonicalStoreData> {
  readonly snapshot: Readonly<{
    readonly ref: ExactRef<"permission-snapshot">;
    readonly codecId: string;
    readonly codecVersion: number;
    readonly value: Readonly<T>;
    readonly valueDigest: `sha256:${string}`;
  }>;
  readonly ruleSetBindings: readonly PermissionSnapshotRuleSetBindingV1[];
  readonly edgeCount: number;
  readonly edgeSetDigest: `sha256:${string}`;
}

interface PermissionSnapshotRelationPort
  extends AdminReferenceTruthAdapter<
    "permission-rule-set",
    PermissionRuleSetDefinitionV1
  > {
  publish<T extends CanonicalStoreData>(input: Readonly<{
    snapshotCommit: StoreCommit<T>;
    ruleSetBindings: readonly PermissionSnapshotRuleSetBindingV1[];
  }>): Promise<PermissionSnapshotRelationPublicationV1>;
  get<T extends CanonicalStoreData>(input: Readonly<{
    snapshotRef: ExactRef<"permission-snapshot">;
    codec: CanonicalStoreCodec<T>;
  }>): Promise<PermissionSnapshotRelationRecordV1<T>>;
}
```

Semantic `publish` input exact keys为`snapshotCommit,ruleSetBindings`，`get`为`snapshotRef,codec`；commit value必须non-null，kind/id/revision/codec exact匹配。Bindings按exact ref tuple code-unit严格升序，任何duplicate（包括same digest）都拒绝。Port输出均copy/deep-freeze。Internal `createTauriPermissionSnapshotRelation(...)`按owner scope构造这一个Port并把四个operation一一投影到accepted exact bridge methods；它不挂到`PrologueHost`或public `createTauriHost`。

Native target proof只decode accepted outer stored-record `FRAME` → `admin-snapshot-permission-rule-set/1` fixed-key JSON → embedded `PermissionRuleSetDefinitionV1` fixed-key JSON，再按ACT-004-A exact `UTF8("prologue-permission-rule-set-definition-v1\0") || compact fixed-key definition JSON`重算direct SHA-256；Rust不得复制rule validator、fingerprint、sort或dedupe canonicalizer。Caller/wire/base64/bounds/order/duplicate与caller binding digest mismatch统一`RUNTIME_OPTIONS_INVALID`且DB 0；durable frame/JSON/codec/ref/digest malformed、unmarked collision及任一row/marker/edge/head/receipt half state统一`STORAGE_CORRUPT`；typed marker miss/initial missing-or-tombstoned target=`NOT_FOUND`，target race=`REVISION_CONFLICT(currentRevision)`，same-key drift=`IDEMPOTENCY_CONFLICT`，SQLite failure=`STORAGE_UNAVAILABLE`。Transport只沿用existing Host errors；ITEM-06 tombstone closed outcomes不改成异常。

Context-current attachment是content publication之后的另一条authoritative relation：context owner只能把已published且通过integrity/source preflight的candidate attach到其exact context locator，并以同一context revision/CAS线性化initial attach或replace；一个CAS winner产生唯一current ref，loser不得覆盖。replace不改写或删除旧content row，旧row转为historical；publication后attach前crash只留下unattached candidate，current和verified handoff均为0。ITEM-12只通过context owner提供的窄 `PermissionSnapshotCurrentBindingReadPort.inspect` 核对relation，不创建shadow mapping、latest index或第二writer。root write owner 已由 `WO-ITEM-08-011` / CTR-ITEM-08-009 accepted：`startAgentRunWithPermissionCurrentV1` / `replaceRootPermissionCurrentV1` 唯一写入；`inspect` 只读 `{schemaVersion,contextRef,currentRef,relationRevision}`，`contextRef.kind="agent-run"`，`relationRevision` 整数 `1..2147483647`。本页 **禁止** attach/replace。

Port不提供public list/update/delete。Snapshot至少保留到所有Run/Effect/reconcile/audit引用退出retention；未来GC只能由同一reference-aware lifecycle/transaction owner撤销edges并删除unreferenced row，ACT-009-A不创建public delete或第二retention ledger。Runtime/Host restart后typed `get(ref)`仍返回同一published bytes/edge proof；这只证明durable integrity，不恢复live Host authority。BLOCK-12-009-05的relation design/owner gap已由accepted 008-C与done/accepted 009-A关闭。root issue/revalidate 现由 parent 009 实现；current 仍只由 08-011 写入。

**签发、get、复验与handoff：** internal `PermissionSnapshotService`提供以下语义command shape；Service从捕获 Port 派生，public input没有owner/hash/source digest。`compositionRef.kind` leftover 钉 `agent-resolution-receipt`；`contextRef.kind` leftover 钉 `agent-run`。`PublishedPermissionSnapshotV1`故意使用`candidateRef/contentHash`，不与ITEM-10消费的`VerifiedPermissionSnapshotV1.ref/hash`结构兼容，也不是validation receipt或authority token。

```ts
interface IssuePermissionSnapshotInputV1 {
  readonly schemaVersion: 1;
  readonly compositionRef: ExactRef<"agent-resolution-receipt">;
}
interface GetPermissionSnapshotInputV1 {
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"permission-snapshot">;
}
interface RevalidatePermissionSnapshotInputV1 {
  readonly schemaVersion: 1;
  readonly contextRef: ExactRef<"agent-run">;
  readonly ref: ExactRef<"permission-snapshot">;
}

interface PermissionSnapshotService {
  issue(input: IssuePermissionSnapshotInputV1): Promise<PublishedPermissionSnapshotV1>;
  get(input: GetPermissionSnapshotInputV1): Promise<PermissionSnapshotV1>;
  revalidate(input: RevalidatePermissionSnapshotInputV1): Promise<VerifiedPermissionSnapshotV1>;
}
```

Source Port按authority拆成五类。ITEM-12 已有 accepted source 的 exact consume shape：rule-set、hard-deny、composition slots（07-010）、Host `current()`（02-028）、current-binding inspect（08-011）。本页不冻结 08 attach write API。

```ts
interface PermissionRuleSetExactContent {
  readonly schemaVersion: 1;
  readonly binding: PermissionSourceBindingV1;
  readonly definition: PermissionRuleSetDefinitionV1;
}

interface PermissionRuleSetExactContentResolver {
  get(input: Readonly<{
    schemaVersion: 1;
    ref: ExactRef<"permission-rule-set">;
  }>): Promise<PermissionRuleSetExactContent>;
}

interface HardDenyCurrentResolver {
  current(): PermissionSourceBindingV1;
}

interface PermissionSnapshotCurrentBindingViewV1 {
  readonly schemaVersion: 1;
  readonly contextRef: ExactRef<"agent-run">;
  readonly currentRef: ExactRef<"permission-snapshot">;
  readonly relationRevision: number;
}

interface PermissionSnapshotCurrentBindingReadPort {
  inspect(input: Readonly<{
    schemaVersion: 1;
    contextRef: ExactRef<"agent-run">;
  }>): Promise<PermissionSnapshotCurrentBindingViewV1>;
}

interface PermissionCompositionIssueViewV1 {
  readonly schemaVersion: 1;
  readonly compositionRef: ExactRef<"agent-resolution-receipt">;
  readonly binding: PermissionSourceBindingV1;
  readonly character: ExactRef<"character"> | null;
  readonly skill: readonly ExactRef<"skill">[] | null;
  readonly start: ExactRef<"agent-start-permission-source"> | null;
  readonly parent: null;
}

interface PermissionCompositionSlotsReadPort {
  get(input: Readonly<{
    schemaVersion: 1;
    compositionRef: ExactRef<"agent-resolution-receipt">;
  }>): Promise<
    | { readonly status: "ok"; readonly value: PermissionCompositionIssueViewV1 }
    | { readonly status: "error"; readonly code: "RESOLUTION_RECEIPT_INVALID" }
  >;
}

interface HostPhysicalCapabilityCurrentPort {
  current(): PermissionSourceBindingV1;
}
```

`PermissionRuleSetExactContentResolver.get` 只 exact-get live `permission-rule-set`；`binding` exact 为 `{schemaVersion:1,sourceVersion:"permission-rule-set-definition-v1",sourceRef:ref,contentDigest}`，且 `contentDigest` 必须等于 accepted `digestPermissionRuleSetDefinition(definition)`。不得使用 Admin snapshot/operation fingerprint。tombstone/missing 走 source stale/not-found，不把 definition body 写入 snapshot/Event/Effect/error。

`HardDenyCurrentResolver.current()` exact 返回 CTR-ITEM-12-012 current `{schemaVersion:1,sourceVersion:"hard-deny-corpus-v1",sourceRef:null,contentDigest}`；不把 corpus `value` 写入 snapshot。Dangerous/never 不能使其 absent。

`PermissionSnapshotCurrentBindingReadPort.inspect` 是 ITEM-12 对 08-011 Port 的只读 consume 合同：before/after 必须同一 `contextRef/currentRef/relationRevision`；无 attach/replace/list/latest/owner override。成功直接返回四键 view；08 reject 的 `PERMISSION_CURRENT_NOT_FOUND` / `CONFLICT` / `INVALID` 映射为 `PERMISSION_SNAPSHOT_SOURCE_STALE`（lifecycle stale），**禁止**映射为 `PERMISSION_SNAPSHOT_INTEGRITY_INVALID`。

`PermissionCompositionSlotsReadPort.get` 包装 07-010 `getPermissionCompositionSlotsV1` + `digestPermissionCompositionSlotsV1`：`binding.sourceVersion="permission-composition-slots-v1"`，`binding.sourceRef=compositionRef`，`contentDigest` 归 07 公式。Host `current()` 包装 02-028；不得把 `HostCapabilityManifest.manifestDigest` 代入。island/Start present 非 null 本切片不 exact-get 18/20 body。第六个`PermissionSnapshotRelationPort`只接受typed candidate publish/get并维护rule-set dependency；root issue 经 009-D 调用它。Port返回的raw canonical permission bodies仅在issue/revalidate内用于完整性核对，绝不落snapshot store、Effect record、event或error；snapshot owner只冻结binding/digest，不成为这些source或context relation的第二writer。

`issue`固定执行：`composition.get` → `hostPhysical.current()` + `getCurrentHardDenyCorpus()` 四键 binding → 把 `null` island/Start/parent 映射为空列表/`null` → Domain project（v1 两轴 leftover 钉 `read_only`/`untrusted`，`ruleSets=[]`，empty-layer digest）→ 二次复验 composition/host/hard-deny digest 未漂移 → 009-D persist → 009-D get 重做 integrity → 只返回`PublishedPermissionSnapshotV1`。它不得调用generic Atomic、读写context-current relation，或把post-publication复验解释为“candidate已current”。present island、source change、content publication不确定均不产生usable handoff；已经COMMIT但尚未attach的candidate仍可作为historical content存在。

`get`只经 009-D / typed relation owner-scoped durable read，核对publication marker/full edges，strict codec/value validation、重算hash以及`ref.id===hash && ref.revision===1`后返回full internal snapshot；它不调用generic Atomic，不声称source仍current，更不声称row已attach。Context owner（08-011）在自己的transaction内完成initial attach/replace后，caller才可调用`revalidate({contextRef,ref})`。`revalidate`先 009-D get并读取 08 inspect，要求exact `contextRef → ref`匹配；再按 stored composition binding 重读 07 slots、02-028 `current()` 与 hard-deny current，重跑 Domain project + 009-B；root stored `parent !== null` → `PERMISSION_SNAPSHOT_NOT_SUBSET`。返回前再次 inspect 并要求三事实未变化。unattached/replaced/relation change leftover 钉 `SOURCE_STALE`。成功只返回 HAND 四字段deep-frozen handoff，不产生可持久化validation receipt、TTL、authority token或cache。ITEM-10 application在prepare Effect同一控制流消费该handoff；crash/restart或下一次use重新调用revalidate，ITEM-10 Domain只接收已复验hash。本页 `done/accepted` 前不得关闭 `BLOCK-10-002-02`。

**并发与恢复：** 跨source owner没有伪造的全局transaction。Issuer使用“resolve完整immutable refs → pre-commit二次复验 → typed relation transaction内content-addressed publish → post-publication integrity/source revalidate”；漂移时从current source显式重签，禁止混合半新半旧成员。COMMIT前不存在external staging；response loss后same fingerprint先replay并核对同一published truth，facts已变则产生新ref/operation。不同facts的多个published rows可合法并存；context owner另以其CAS决定唯一attach winner，response loss只inspect/replay同一context mutation，不用content latest猜current。replace后旧snapshot仍可typed `get`做审计，但用旧ref做current revalidate必须失败；source tombstone、hard-deny升级或Host semantic capability loss也使revalidate失败。已进入dispatching的Effect沿ITEM-10 receipt/reconcile处理，未dispatch不得继续。

**稳定错误：** `PERMISSION_SNAPSHOT_INPUT_INVALID/never/fix_input`、`PERMISSION_SNAPSHOT_NOT_FOUND/never/re_evaluate`、`PERMISSION_SNAPSHOT_SOURCE_STALE/never/re_evaluate`、`PERMISSION_SNAPSHOT_SOURCE_UNAVAILABLE/after_restart/re_evaluate`、`PERMISSION_SNAPSHOT_NOT_SUBSET/never/fix_input`、`PERMISSION_SNAPSHOT_INTEGRITY_INVALID/never/reopen_runtime`、`PERMISSION_SNAPSHOT_PERSISTENCE_UNAVAILABLE/after_restart/reopen_runtime`。Unattached、replace loser或relation revision change leftover 钉 `PERMISSION_SNAPSHOT_SOURCE_STALE`，不是content integrity corruption，禁止借`INTEGRITY_INVALID`掩盖。Error只含`operation`、source slot enum（`composition` / `hostPhysicalCapability` / `hardDeny` / `islands.character` / `islands.skill` / `islands.subagent` / `startInputOverride` / `ruleSets` / `parent` / `currentBinding`）、safe ref/digest prefix或count；不含owner、raw source、rule/target/body、path或dependency cause。Application `name:"PermissionSnapshotError"`。

**Blockers / consumers：** `BLOCK-12-009-01/02/04/06` 已由 07-010 / 08-011 / 02-028 以 canonical absent 收口；03/05 早已解除。WO-ITEM-12-009 parent 现 `ready/ready`。ITEM-10 在本页 `done/accepted` 之前不得关闭 `BLOCK-10-002-02`，也不得把 009-C/D `publication` 当 identity fact。child/Skill current、18/20 contribution CRUD、12-005 lease、13-004 file-write、ACT-006-B physical class 仍 out of scope，**不得**把那些整页标 ready。现有`P-01/P-06/P-07/A-17/C-09/SEC-10`与Architecture §9/§10已覆盖，无需新增requirement ID。

## CTR-ITEM-12-007 Errors

Policy/Admin已accepted code按各自frozen Contract解释；下表`SANDBOX_*`行仍是Item-level candidate mapping，不是可实现的exact错误集合。WO-005的authority/transport owners accepted后必须一次性冻结完整sandbox code/category/retry/recovery并更新本表，执行者不得从当前候选自行删补。

| code | category | retryable | recovery |
|---|---|---:|---|
| `POLICY_INPUT_INVALID` | validation | false | none |
| `POLICY_DENIED` | policy | false | none |
| `POLICY_APPROVAL_DISABLED` | policy | false | none |
| `POLICY_RULE_STALE` | conflict | true | resume |
| `POLICY_CAPABILITY_UNAVAILABLE` | unavailable | true | resume |
| `POLICY_RECEIPT_INPUT_INVALID` | validation | false | fix_input |
| `POLICY_RECEIPT_NOT_FOUND` | policy | false | re_evaluate |
| `POLICY_RECEIPT_EXPIRED` | policy | true | re_evaluate |
| `POLICY_RECEIPT_REVOKED` | policy | false | re_evaluate |
| `POLICY_RECEIPT_AUTHORITY_INVALID` | policy | false | reopen_runtime |
| `POLICY_RECEIPT_IDEMPOTENCY_CONFLICT` | conflict | false | fix_input |
| `POLICY_RECEIPT_UNAVAILABLE` | unavailable | true | reopen_runtime |
| `POLICY_RECEIPT_PROTOCOL_INVALID` | unavailable | true | reopen_runtime |
| `HARD_DENY_INPUT_INVALID` | validation | false | none |
| `HARD_DENY_VERSION_UNAVAILABLE` | unavailable | false | upgrade_runtime |
| `PERMISSION_SNAPSHOT_INPUT_INVALID` | validation | false | fix_input |
| `PERMISSION_SNAPSHOT_NOT_FOUND` | policy | false | re_evaluate |
| `PERMISSION_SNAPSHOT_SOURCE_STALE` | policy | false | re_evaluate |
| `PERMISSION_SNAPSHOT_SOURCE_UNAVAILABLE` | unavailable | true | re_evaluate |
| `PERMISSION_SNAPSHOT_NOT_SUBSET` | policy | false | fix_input |
| `PERMISSION_SNAPSHOT_INTEGRITY_INVALID` | policy | false | reopen_runtime |
| `PERMISSION_SNAPSHOT_PERSISTENCE_UNAVAILABLE` | unavailable | true | reopen_runtime |
| `SANDBOX_MODE_UNSUPPORTED` | unavailable | false | none |
| `SANDBOX_APPLY_FAILED` | unavailable | true | retry |
| `SANDBOX_LEASE_EXPIRED` | policy | true | resume |
| `SANDBOX_LEASE_REVOKED` | policy | true | resume |
| `SANDBOX_ASSERT_MISMATCH` | policy | false | none |
| `HARD_DENY_MATCHED` | policy | false | none |

## CTR-ITEM-12-008 Mock

MockPolicyEvaluator运行production pure evaluator。MockSandboxHost默认只声明logical test capability，不声明OS/process enforcement；测试必须显式注入lease clock/revocation/capability loss。Mock不能关闭Tauri security gate。

### CTR-ITEM-12-024 MockPolicyEvaluator（012-007-A）

`WO-ITEM-12-007-A` 已验收 testing `bindMockPolicyEvaluatorV1`。`evaluate` 必须调用生产 `evaluatePolicy`。无 sandbox Host mock。无 crate。不声称 OS isolation。

- **Surface：** `packages/sdk/src/policy/testing/mock-policy.ts#bindMockPolicyEvaluatorV1`。无 public export。
- **输入 / 输出：** `{schemaVersion}` → `{ evaluate }`。
- **稳定错误：** factory 仅 `RUNTIME_OPTIONS_INVALID`。`evaluate` 错误仍归 12-002。
- **Mock / 消费方：** focused `FX-ITEM-12-020` + 只读 `FX-ITEM-12-001`。不得当 OS / 12-005 已通。
- **版本：** `1`。重写 precedence / 加 Host mock / 标 12-005 ready 为 breaking。

### CTR-ITEM-12-025 MockSandboxHost（012-007-C）

`WO-ITEM-12-007-C` 已验收 testing `bindMockSandboxHostV1`。实现 `HostSandboxPort` 四方法。capabilities 必须 `osAdapter="none"` 且 `provenBoundaries=[]`。clock / revoke / capability loss 可注入。无 crate。不声称 OS isolation。

- **Surface：** `packages/sdk/src/policy/testing/mock-sandbox-host.ts#bindMockSandboxHostV1`。无 public export。
- **输入 / 输出：** `{schemaVersion, clock}` → `{ capabilities, apply, assert, revoke, loseCapability }`。
- **稳定错误：** factory `RUNTIME_OPTIONS_INVALID`。方法：`SANDBOX_INPUT_INVALID` / `SANDBOX_LEASE_NOT_FOUND` / `SANDBOX_LEASE_EXPIRED` / `SANDBOX_LEASE_REVOKED` / `SANDBOX_ASSERT_MISMATCH` / `SANDBOX_IDEMPOTENCY_CONFLICT` / `SANDBOX_UNAVAILABLE`。
- **Mock / 消费方：** focused `FX-ITEM-12-021`。不得当 OS / 12-005 已通。
- **版本：** `1`。把 `osAdapter` 写成非 `none` / 加 crate / 标 12-005 / 007-B ready 为 breaking。

### CTR-ITEM-12-026 Mock policy+sandbox kit（012-007-D）

`WO-ITEM-12-007-D` 已验收 testing `bindMockPolicyKitV1`。一次绑定 007-A evaluate 与 007-C sandbox。不重写。无 crate。不声称 OS isolation。

- **Surface：** `packages/sdk/src/policy/testing/mock-policy-kit.ts#bindMockPolicyKitV1`。无 public export。
- **输入 / 输出：** `{schemaVersion, clock}` → `{ evaluate, capabilities, apply, assert, revoke, loseCapability }`。
- **稳定错误：** factory 仅 `RUNTIME_OPTIONS_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-12-022`。不得当 OS / 12-005 已通。
- **版本：** `1`。重写 evaluate/lease / 加 crate / 标 12-005 / 007-B ready 为 breaking。

## CTR-ITEM-12-009 Consumer

Consumer选择profile、管理允许的user/project/runtime rules并显示safe summary/explanation。Consumer不能创建Host/Policy receipts、hard-deny例外、managed override或internal owner。

## CTR-ITEM-12-013 Sandbox-mode domain（001-A）

`WO-ITEM-12-001-A` 已验收 `classifySandboxModeV1` 的三字面。不实现 posture 映射或 Host lease。

- **Surface：** `packages/sdk/src/policy/core/domain/sandbox-mode.ts#classifySandboxModeV1`。无 public export。
- **输入 / 输出：** closed `{ sandboxMode }` → frozen `{ sandboxMode }`。
- **稳定错误：** `POLICY_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-12-009`。后继 07-009 / 003 resolver。
- **版本：** `1`。posture 映射 / 12-005 整页进入本切片为 breaking。

## CTR-ITEM-12-014 Approval-policy domain（001-B）

`WO-ITEM-12-001-B` 已验收 `classifyApprovalPolicyV1` 的三字面。不实现 approval ledger 或 Host。

- **Surface：** `packages/sdk/src/policy/core/domain/approval-policy.ts#classifyApprovalPolicyV1`。无 public export。
- **输入 / 输出：** closed `{ approvalPolicy }` → frozen `{ approvalPolicy }`。
- **稳定错误：** `POLICY_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-12-010`。后继 003 / 008。
- **版本：** `1`。ledger / 12-005 整页进入本切片为 breaking。

## CTR-ITEM-12-015 Security-posture domain（001-C）

`WO-ITEM-12-001-C` 已验收 `classifySecurityPostureV1` 的三字面。不实现 posture 映射或 Host。

- **Surface：** `packages/sdk/src/policy/core/domain/security-posture.ts#classifySecurityPostureV1`。无 public export。
- **输入 / 输出：** closed `{ posture }` → frozen `{ posture }`。
- **稳定错误：** `POLICY_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-12-011`。后继 003 resolver。
- **版本：** `1`。posture 映射 / 12-005 整页进入本切片为 breaking。

## CTR-ITEM-12-016 Rule-action domain（001-D）

`WO-ITEM-12-001-D` 已验收 `classifyRuleActionV1` 的三字面。不实现 evaluator precedence 或 Host。

- **Surface：** `packages/sdk/src/policy/core/domain/rule-action.ts#classifyRuleActionV1`。无 public export。
- **输入 / 输出：** closed `{ action }` → frozen `{ action }`。
- **稳定错误：** `POLICY_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-12-012`。后继 001 matcher / 002 evaluator。
- **版本：** `1`。evaluator / 12-005 整页进入本切片为 breaking。

## CTR-ITEM-12-017 Rule-source domain（001-E）

`WO-ITEM-12-001-E` 已验收 `classifyRuleSourceV1` 的四字面。不实现 source rank 或 Host。

- **Surface：** `packages/sdk/src/policy/core/domain/rule-source.ts#classifyRuleSourceV1`。无 public export。
- **输入 / 输出：** closed `{ source }` → frozen `{ source }`。
- **稳定错误：** `POLICY_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-12-013`。后继 001 matcher / 002 evaluator。
- **版本：** `1`。source rank / 12-005 整页进入本切片为 breaking。

## CTR-ITEM-12-018 apply 信封 Domain（005-A）

`WO-ITEM-12-005-A` 已验收 Domain `compileApplySandboxIntentV1`：12-005 §4.1 五键 + `schemaVersion` → 冻结 apply 信封。不签发 lease。不发明 `expectedCapabilityDigest` 预像。不调 Host。已关闭 `BLOCK-12-005` apply 信封 Domain 半边。

- **Surface：** `packages/sdk/src/policy/core/domain/apply-sandbox-intent.ts#compileApplySandboxIntentV1`。无 public export。
- **输入 / 输出：** 6 键闭集 → `{schemaVersion:1,rootRef,mode,expectedCapabilityDigest,ttlMs,idempotencyKey}`。
- **稳定错误：** `SANDBOX_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-12-014`。12-001-A 回归。不要冻 12-005 整页。
- **版本：** `1`。Host lease / assert / 12-005 整页进入本切片为 breaking。

## CTR-ITEM-12-019 revoke / 收窄 assert 信封 Domain（005-B）

`WO-ITEM-12-005-B` 已验收：编译 revoke 三键与收窄 assert 五键。不发明 `expectedCapabilityDigest` 预像。不写 `executorRef`。不调 Host。

- **Surface：** `packages/sdk/src/policy/core/domain/sandbox-lease-intent.ts`。无 public export。
- **输入 / 输出：** revoke `{schemaVersion,ref,idempotencyKey}`；assert `{schemaVersion,policyReceiptRef,effectRef,effectRevision,dispatchFenceRef}`。
- **稳定错误：** `SANDBOX_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-12-015`。不要冻 12-005 整页。
- **版本：** `1`。`executorRef` / digest 公式 / Host lease 进入本切片为 breaking。

## CTR-ITEM-12-021 Host-private sandbox lease 表（005-C）

`WO-ITEM-12-005-C` 已验收：`SandboxLeaseState` apply/inspect/revoke + private `assert_active`。`#[path]` 测试，不改 `lib.rs` / 34/11，不领 02-016 §4.3。

- **Surface：** `crates/prologue-host-tauri/src/sandbox.rs`。无 public JS export。无 Tauri command。无 `HostState` 字段。
- **输入 / 输出：** apply=005-A 六键 + `now_ms` → 九键 snapshot；inspect 两键；revoke=005-B 三键；`assert_active` 成功四键 fact。
- **稳定错误：** `SANDBOX_INPUT_INVALID`、`SANDBOX_LEASE_NOT_FOUND`、`SANDBOX_LEASE_EXPIRED`、`SANDBOX_LEASE_REVOKED`、`SANDBOX_ASSERT_MISMATCH`、`SANDBOX_AUTHORITY_INVALID`、`SANDBOX_IDEMPOTENCY_CONFLICT`、`SANDBOX_UNAVAILABLE`、`SANDBOX_PROTOCOL_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-12-017` + Rust `item_12_sandbox_lease`。不要冻 12-005 整页。
- **版本：** `1`。改 34/11 / 加 JS command / 改 `lib.rs` / 发明 digest / 12-005 整页进入本切片为 breaking。

## CTR-ITEM-12-023 lease 产品接线（005-D）

`WO-ITEM-12-005-D` 已落地 `createTauriHostSandboxPort` + 四 typed command + `HostState.sandbox`。02-016 §4.3 已领取。JS 只见 ExactRef / bounded snapshot，无 path。capabilities 诚实 `osAdapter="none"` 且 `provenBoundaries=[]`。不实现 OS / same-command touch。不解 `BLOCK-03-012-02` 整行。12-005 整页仍 blocked。

- **Surface：** `packages/sdk/src/policy/core/ports/host-sandbox-port.ts` + `packages/sdk/src/host/tauri/host-sandbox.ts` + 四 `host_sandbox_*_v1`。无 public export。无 `PrologueHost` field。
- **输入 / 输出：** apply=005-A 六键 → 九键 snapshot；revoke=005-B 三键 → 九键 snapshot；assert=`schemaVersion,ref,rootRef,mode,expectedCapabilityDigest` → 四键 fact；capabilities=`{schemaVersion:1}` → 诚实四键。
- **稳定错误：** 005-C 九码 + `HOST_*` / `CLOCK_UNSAFE`。
- **Mock / 消费方：** focused `FX-ITEM-12-019` + plugin 38/12。不要冻 12-005 整页。不要关 `BLOCK-03-012-02` 整行。
- **版本：** `1`。第五 command / Host field / 改 default16 / 发明 digest / 非空 `provenBoundaries` / 12-005 整页进入本切片为 breaking。本页 accepted 后 accepted 拓扑是 38/12。

## CTR-ITEM-12-030 Host lease `assert_active` 四键 fact Domain（005-LIVE）

`WO-ITEM-12-005-LIVE` 冻结 Domain `validateSandboxLeaseActiveFactV1`：闭集四键 `assert_active` fact。`status` 仅 `"active"`。不是 005-C wrap。不是 inspect 九键。不是 `005-E`。不要冻 12-005 整页。禁止占用 `FX-ITEM-12-003`。

- **Surface：** `packages/sdk/src/policy/core/domain/sandbox-lease-active-fact.ts#validateSandboxLeaseActiveFactV1`。无 public export。
- **输入 / 输出：** closed `{schemaVersion, leaseVersion, ref, status}` → frozen `{schemaVersion:1, leaseVersion:"sandbox-lease-v1", ref, status:"active"}` 或 `SANDBOX_INPUT_INVALID`。
- **稳定错误：** `SANDBOX_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-12-026`。不要冻 12-005 / 12-009 / 13-004。
- **版本：** `1`。005-C wrap / 005-E / leftover 钉非 `active` / 标 005 ready 为 breaking。

## CTR-ITEM-12-020 permission-snapshot content hash（009-B）

`WO-ITEM-12-009-B` 已验收：`computePermissionSnapshotContentHashV1`。按 CTR-ITEM-12-011 已写死 preimage。不 issue / current / revalidate。

- **Surface：** `packages/sdk/src/policy/core/domain/permission-snapshot-hash.ts#computePermissionSnapshotContentHashV1`。无 public export。
- **输入 / 输出：** `{schemaVersion,value}` → `{schemaVersion:1,hash,ref}`。
- **稳定错误：** `SNAPSHOT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-12-016`。不要冻 12-009 / 10-002 整页。
- **版本：** `1`。改 tag / issue / current / 12-009 整页进入本切片为 breaking。

## CTR-ITEM-12-022 permission-snapshot persist-intent + exact-ref get（009-C）

`WO-ITEM-12-009-C` 已验收：`compilePermissionSnapshotPersistIntentV1` 与 `readPermissionSnapshotExactRefV1`。成功只出 `PublishedPermissionSnapshotV1` candidate 或 `PermissionSnapshotV1`。不 issue / attach / revalidate。不调 Host。不关 `BLOCK-10-002-02`。ITEM-10 不得把 `publication` 当 identity fact。

- **Surface：** `packages/sdk/src/policy/core/domain/permission-snapshot-content.ts#compilePermissionSnapshotPersistIntentV1` 与 `#readPermissionSnapshotExactRefV1`。无 public export。
- **输入 / 输出：** persist `{schemaVersion,value}` → `{schemaVersion,snapshotCommit,ruleSetBindings,publication}`。get `{schemaVersion,ref,snapshot}` → `PermissionSnapshotV1`。
- **稳定错误：** `SNAPSHOT_INVALID`。不实现 `PERMISSION_SNAPSHOT_*`。
- **Mock / 消费方：** focused `FX-ITEM-12-018`。不要冻 12-009 / 10-002 / 12-005 / 07-009 整页。不要关 `BLOCK-10-002-02`。
- **版本：** `1`。issue / attach / revalidate / 改 publication 形 / 12-009 整页进入本切片为 breaking。

### CTR-ITEM-12-027 permission-snapshot candidate persist/get（009-D）

`WO-ITEM-12-009-D` 已交付 application `bindPermissionSnapshotCandidateStoreV1`。捕获 009-A 形 Port，persist 必须先 009-C compile 再 `publish`，get 必须先 Port `get` 再 009-C read。不 issue。不 attach。不关 `BLOCK-10-002-02`。12-009 / 10-002 / 12-005 / 03-012 / 05-008 整页仍 blocked。

- **Surface：** `packages/sdk/src/policy/core/application/permission-snapshot-candidate.ts#bindPermissionSnapshotCandidateStoreV1`。无 public export。
- **输入 / 输出：** `{schemaVersion, port}` → `{ persist, get }`。persist `{schemaVersion,value}` → `{publication, storeReceipt}`。get `{schemaVersion,ref,codec}` → `PermissionSnapshotV1`。
- **稳定错误：** factory `RUNTIME_OPTIONS_INVALID`；方法 `SNAPSHOT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-12-023`。009 parent issue 经本刀 persist/get。不得当 current / verified / 10-002 整页已通。
- **版本：** `1`。把 candidate 当 current / 标 10-002 ready 为 breaking。

## CTR-ITEM-12-028 verified `{ref,hash}` 信封（009-HAND）

`WO-ITEM-12-009-HAND` 冻结 `validateVerifiedPermissionSnapshotV1`：闭集四键 `VerifiedPermissionSnapshotV1`。`hash` leftover 钉等于 `ref.id`。不是 revalidate。不是 current。不关 `BLOCK-10-002-02`。ITEM-10 不得把本刀当 identity fact。

- **Surface：** `packages/sdk/src/policy/core/domain/permission-snapshot-handoff.ts#validateVerifiedPermissionSnapshotV1`。无 public export。
- **输入 / 输出：** closed 四键 → frozen 四键或 `SNAPSHOT_INVALID`。
- **Mock：** focused `FX-ITEM-12-024`。不要冻 12-009 / 10-002。
- **版本：** `1`。把 HAND 四键当 revalidate / current / `009-E` 为 breaking。

## CTR-ITEM-12-029 PermissionSnapshot 自洽信封（009-VIEW）

`WO-ITEM-12-009-VIEW` 冻结 `validatePermissionSnapshotV1`：闭集五键，必须调用 009-B CAS `ref/hash`。不是 HAND。不是 009-C get。不是 revalidate。不关 `BLOCK-10-002-02`。

- **Surface：** `packages/sdk/src/policy/core/domain/permission-snapshot-view.ts#validatePermissionSnapshotV1`。无 public export。
- **输入 / 输出：** closed 五键 → frozen `PermissionSnapshotV1` 或 `SNAPSHOT_INVALID`。必须调用 `computePermissionSnapshotContentHashV1`。
- **Mock：** focused `FX-ITEM-12-025`。不要冻 12-009 / 10-002。
- **版本：** `1`。revalidate / current / 改 009-B 函数体 / 把 attach 塞进 VIEW 为 breaking。

## CTR-ITEM-12-031 root permission-snapshot issue / revalidate（009）

`WO-ITEM-12-009` 冻结 root Application `bindPermissionSnapshotServiceV1`：`issue` 读 07-010 slots（null island = 空列表）、Host 读 02-028 `current()`、persist/get 走 009-D；`revalidate` 只读 08-011 inspect，成功 HAND 四键。不 attach。不等 18/20 CRUD。不得把 10-002 / 12-005 / 13-004 整页标 ready。

- **Surface：** `packages/sdk/src/policy/core/application/permission-snapshot-service.ts#bindPermissionSnapshotServiceV1`；`packages/sdk/src/policy/core/domain/permission-snapshot-project.ts`；`packages/sdk/src/policy/core/ports/permission-snapshot-sources.ts`。无 public export。
- **输入 / 输出：** factory `{schemaVersion,composition,hostPhysical,candidates,currentBinding,codec}` → `{issue,get,revalidate}`。issue `{schemaVersion,compositionRef}` → `PublishedPermissionSnapshotV1`。get `{schemaVersion,ref}` → `PermissionSnapshotV1`。revalidate `{schemaVersion,contextRef,ref}` → `VerifiedPermissionSnapshotV1`。
- **稳定错误：** factory `RUNTIME_OPTIONS_INVALID`。方法 CTR-ITEM-12-011 七码。unattached/replace=`PERMISSION_SNAPSHOT_SOURCE_STALE`。
- **Mock / 消费方：** focused `FX-ITEM-12-027`。ITEM-10 只在本页 `done/accepted` 后接 verified hash。不要冻 10-002 / 12-005 / 13-004。
- **版本：** `1`。加 attach / `009-E` / 标 10-002 ready 为 breaking。

## CTR-ITEM-12-032 Policy module-core topology

Policy 当前内部唯一装配面为 `packages/sdk/src/policy/core/index.ts`；production core 位于 `core/domain|application|ports`，Admin与Host-storage relation seam位于 `adapters`，Policy-owned Mock位于 `testing`。core不得依赖adapter/testing/Host/Composition/Public或foreign Application；外国production consumer不得deep-import core子层。该surface不进入package export，`@prologue/sdk/permissions`与`/testing`继续unavailable。重分包只改变内部specifier，不改变既有函数/type、Port shape、error、canonical bytes、receipt/ref、Host command/ACL、DB/wire或capability truth；legacy内部路径不保留shim。

### CTR-ITEM-12-035 M3 Policy evaluate-only source（12-013）

`WO-ITEM-12-013` 唯一拥有 `createM3PolicySourceV1`。`evaluate` leftover-pin 10-009 七键 prepared handle 后委托 `evaluatePolicy`。deny/ask/allow（含 `HARD_DENY_MATCHED`）均为 ok handle。handleDigest 唯一算法见 WO §4（tag `prologue-m3-policy-decision-v1\0` + 本地六键 limits + hard-deny catalog digest）。不 mint PolicyReceipt、不 apply lease、不写 composition、不 import `agent/**`。

- **Surface：** `packages/sdk/src/policy/core/application/m3-policy-source.ts#createM3PolicySourceV1`。types/digest 从 `policy/core/index.ts` 具名导出。不新增 `core/ports` 文件。无 public/package/composition。
- **输入 / 输出：** factory `{schemaVersion}`。`evaluate` 返回 Promise；六键 → `{status:"ok",handle}` 或 `{status:"error",code:"POLICY_INPUT_INVALID"}`。handle 九 own-keys 见 WO §4。
- **稳定错误：** `POLICY_INPUT_INVALID`。factory throw frozen `{code:"RUNTIME_OPTIONS_INVALID"}`。不发明 `POLICY_SOURCE_*` / `POLICY_DENIED` / `SANDBOX_*` 作 evaluate 码。
- **Mock / 消费方：** focused `FX-ITEM-12-028`。后继 10-010 / 13-012 / 01-027。
- **版本：** `1`。改 handle 键、digest tag/preimage/branding/NUL、升 public/composition、receipt/lease 进入本页为 breaking。

### CTR-ITEM-12-036 M2 PolicyReceipt leftover-pin（12-014）

- **Surface：** 无新 public/command/ACL。composition 装配 `createPolicyReceiptService`；本 leftover-pin 一律 ITEM-12 in-memory Port。禁止 wrap Tauri Host `policyReceipt.issue`。
- **输入 / 输出：** `approvalPolicy="untrusted"` + `rules=[]` + network connect → `evaluatePolicy` `deny` `POLICY_DEFAULT_DENY` → `model.start` `kind=failed` `NETWORK_DENIED`。`functions.run` `FUNCTION_NOT_EXECUTABLE` issue `/model`=`NETWORK_DENIED`。
- **稳定错误：** 不新增码。未接线仍可 `NETWORK_ENFORCEMENT_UNAVAILABLE`。禁止 allow 规则把本页收成发网。不解冻 12-005 / 03-012。
- **Mock / 消费方：** `FX-ITEM-03-075` shipped `createRuntime` compose。01-109 WebView 观察。Memory Host `start` `dispatch_prepare` ≠ 本条。
- **版本：** `1`。生产留 `{kind:disabled}` 直传 Host issue、或解冻 03-012 / 12-005 均为 breaking。

### CTR-ITEM-12-037 M2 sandbox honest-none leftover-pin（12-015）

- **Surface：** 无新 public/command/ACL。composition 装配 honest-none sandbox Port + 一条 network allow。
- **输入 / 输出：** allow network connect + `capabilities()` 诚实 none → `kind=deny` `POLICY_DEFAULT_DENY` → `model.start` `kind=failed` `NETWORK_DENIED`。`functions.run` `FUNCTION_NOT_EXECUTABLE` issue `/model`=`NETWORK_DENIED`。`apply=0`。
- **稳定错误：** 不新增码。capabilities throw / 畸形仍 `SANDBOX_UNAVAILABLE`。禁止把 none 当 isolation。禁止 allow 收成发网。不解冻 12-005 / 007-B / 03-012。
- **Mock / 消费方：** `FX-ITEM-03-075` shipped `createRuntime` compose。01-109 WebView 观察。Memory Host `start` `dispatch_prepare` ≠ 本条。
- **版本：** `1`。把诚实 none 标回 unavailable、或解冻 03-012 / 12-005 / 007-B 均为 breaking。

### CTR-ITEM-12-038 M2 sandbox logical-lease leftover-pin（12-016）

- **Surface：** 无新 public/command/ACL。composition 装配 in-memory 005-D 形 lease Port。
- **输入 / 输出：** allow network + 诚实 none → `apply`/`assert` active → fence 缺席则 `FENCE_UNAVAILABLE` → `model.start` `kind=failed` `NETWORK_ENFORCEMENT_UNAVAILABLE`。`functions.run` `FUNCTION_NOT_EXECUTABLE` issue `/model`=`NETWORK_ENFORCEMENT_UNAVAILABLE`。
- **稳定错误：** 不新增码。apply/assert 非法仍 `SANDBOX_UNAVAILABLE`。禁止把 none 写成 isolation。禁止 allow 收成发网。不解冻 12-005 / 007-B / 03-012。
- **Mock / 消费方：** `FX-ITEM-03-075` shipped `createRuntime` compose。01-109 WebView 观察。Memory Host `start` `dispatch_prepare` ≠ 本条。
- **版本：** `1`。additive supersede CTR-ITEM-12-037 的 none→deny。把 none 标回 deny、或解冻 12-005 / 007-B / 03-012 均为 breaking。

## CTR-ITEM-12-034 Policy adapter 脱离 Host contract（012）

`WO-ITEM-12-012` 把 Policy production adapter 的 Clock/Store 类型从 `host/contract` 改到 Kernel。`packages/sdk/src/policy/**` 零 `host/` specifier。不改变 Admin registration / relation 行为与错误码；无 public export、无旧路径 shim。Host Tauri 仍实现 Policy Port，不属于本刀。

- **Surface：** Policy adapter 继续是内部装配面。Clock/Store 类型 owner 是 `kernel/clock.ts` 与 `kernel/store.ts`。
- **输入 / 输出：** 既有函数/类型/错误保持；只改 specifier。
- **稳定错误：** 不新增、删除或映射产品错误码。
- **Mock / 消费方：** item-12/p0 topology + 既有 focused suites。测试可继续 import Host 实现。
- **版本：** topology revision `1`。Policy production 再 import Host contract 为 breaking。

## CTR-ITEM-12-010 Versioning

`policy-domain-v1`已冻结ACT-001 rule/target schema、canonical bytes、matcher与specificity；放宽输入、改变preimage/wildcard/ordering/error均breaking review。`policy-v1`已冻结ACT-002 pure evaluator outer shape、1024 rule bound、dedupe/collision、precedence/default、never transform和bounded winner。`hard-deny-corpus-v1`由ACT-006-A冻结exact semantic entries、canonical frame、digest、required singleton current/query与safe error；任何entry增删、frame/order变化均发布新source version并security review，不能被Admin/姿态减少。它不冻结ACT-006-B Host fact projection。`policy-receipt-v1`已由ACT-008交付并冻结Host process-private binding、rules/receipt preimage、TTL/revoke/restart/idempotency/capacity与exact optional topology。`permission-profile-v1`已冻结ACT-003三组mapping、64 refs bound、exact ref canonicalization与safe error。`permission-rule-set-admin-v1`冻结ACT-004 single-row aggregate definition/ref alignment、1024 bound、canonical order/bytes、direct content digest、Runtime-derived owner、CAS/idempotency/delete/query surface；registration/stored-record仍为`1/1`，WO-009-A已把factory改为required typed `referenceTruth`并保留closed legacy replay，不升版、不迁移。`permission-snapshot-relation@1`已按accepted 008-C交付exact4/27·9、typed marker get、reserved-kind fence、single transaction、guard/replay/legacy/error语义与public-unavailable边界。`permission-snapshot-v1` 现冻结 ACT-009 单一 identity、outer value/member 顺序、domain frame、root `issue`/`get`/`revalidate` 与“publication candidate ≠ context current ≠ verified handoff”。`compositionRef.kind="agent-resolution-receipt"`、`contextRef.kind="agent-run"`、null island 映射与 Host `current()` 消费现已 leftover 钉。verified 四键改键、把 current/revalidate/`009-E` 塞进 CTR-ITEM-12-028 亦属 breaking。PermissionSnapshot 五键改键、不调用 009-B / 把 current 塞进 CTR-ITEM-12-029 亦属 breaking。把 attach 写进 ITEM-12、把 08 lifecycle stale 标成 `INTEGRITY_INVALID`、或把 10-002 / 12-005 / 13-004 整页标 ready 亦属 breaking。Profile current/precedence、public/evaluate/explain、sandbox Host exact含义/lease binding与ACT-006-B由后续WO逐项冻结。
