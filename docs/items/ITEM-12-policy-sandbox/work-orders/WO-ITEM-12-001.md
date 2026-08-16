# WO-ITEM-12-001 Policy Domain 与确定性 Matcher

> 本文件是这个 Work Order 的唯一技术需求书。执行者只需读取本页和第 3.1 节列出的 accepted source；不得从后续 ITEM-12 Work Order、聊天记录或 Adeptify 实现补猜语义。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-12` / `ACT-ITEM-12-001` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| Contract / fixture | `policy-domain-v1` / `FX-ITEM-12-002` |
| 精确前置 | `WO-ITEM-02-001`、`WO-ITEM-02-002-D`、`WO-ITEM-06-001` 均 `done/accepted`，且第 3.1 节 source/tests 已核对 |
| 唯一 owner | ITEM-12 Policy domain；无 public facade、repository、Host、Effect ledger 或执行器所有权 |
| 最终验收 | `ACCEPT`；Blocker/P1/P2=`0/0/0`；focused `41/41`、strict TypeScript、accepted owner `140/140` 与 scoped diff 均通过 |

独立切片 [`WO-ITEM-12-001-A`](./WO-ITEM-12-001-A.md) 已验收 `SandboxMode` 三字面。独立切片 [`WO-ITEM-12-001-B`](./WO-ITEM-12-001-B.md) 已验收 `ApprovalPolicy` 三字面。独立切片 [`WO-ITEM-12-001-C`](./WO-ITEM-12-001-C.md) 已验收 `SecurityPosture` 三字面。独立切片 [`WO-ITEM-12-001-D`](./WO-ITEM-12-001-D.md) 已验收 `RuleAction` 三字面。独立切片 [`WO-ITEM-12-001-E`](./WO-ITEM-12-001-E.md) 已验收 `RuleSource` 四字面。本页状态不变。不得把 12-005 / 12-009 标 ready。

## 1. 功能与目标

本任务建立 ITEM-12 后续所有 Policy 求值共用的纯 TypeScript 词汇和确定性匹配内核：canonical Effect class、Sandbox/Approval 枚举、请求 capability、四类 typed target、typed wildcard pattern、permission-rule snapshot、rule match 与 total ordering。相同 frozen 输入在任意调用顺序和并发下必须得到逐字段相同的 target fingerprint、match 结果和排序结果；非法、非 canonical 或互相矛盾的输入必须在 I/O 前 fail closed。

用户结果不是“已经有沙箱”，而是后续 evaluator、profile、Admin facade 和 Host enforcement 都无法再各自解释 path/argv/origin/tool 规则。此任务不作最终 allow/ask/deny 决策，不创建 PolicyReceipt，也不触发 Host。

### 1.1 Adeptify disposition：`借鉴`

只读调研范围与结论如下；本任务不复制任何 Adeptify 代码，因此不产生 VENDOR 登记：

- `adeptify-next/client-core/ts/tool/permission.ts` 与直接测试提供了“deny 优先于 ask，checker 异常按拒绝处理”的行为参考，但它默认空链 allow、接收无约束 `Record<string, unknown>`、输出含 raw command/path，且没有 exact ref、snapshot、source/specificity total ordering 或 canonical fingerprint。
- `adeptify-next/client-core/rust/network/src/url_policy.rs` 可借鉴 URL canonicalization 与 fail-closed 思路；DNS/IP/redirect 的物理安全判断仍归 Host/ITEM-13，不迁入本 pure domain。
- `adeptify-next/client-core/rust/host/src/authorized_root_command_execution_commands/registry_policy.rs` 可借鉴 executable+argv、bounded input、root-relative 与 execution-time revalidation 思路；它是 Host 特定注册表，不是通用 rule matcher。
- `runtime-execution-mode-policy.ts` 只处理 Task planning mode，与本 Contract 无可迁移类型或算法。

因此不能直接或部分迁移现有 checker。实现必须按本页 clean implementation；若执行者决定复制任何 Adeptify 源码，立即停止，并先由 ITEM-30 owner 完成来源、commit、许可证、文件和改造登记。

## 2. 必要背景与系统边界

本任务只把安全架构已经要求的四类Policy target收敛为pure domain输入，不把JS matcher称为Host sandbox，也不等待后续consumer。真实source前置只有accepted SHA与exact-ref owners。

## 3. 架构位置与调用链

本任务位于 `domain`，调用链固定为：

```text
App adapter / Tool / Effect prepare                         # 后续 owner
→ runtime.permissions / Policy application evaluator       # ACT-004 / ACT-002
→ canonicalize capability + target + frozen rule snapshots # 本任务
→ matchPolicyRule × frozen snapshot                        # 本任务，0 I/O
→ orderPolicyRuleMatches                                   # 本任务，0 I/O
→ deny > ask > allow evaluator / explanation               # ACT-002
→ approval / Effect ledger                                 # ITEM-10
→ Host assert + path/process/network execution             # ACT-005 / ITEM-13
→ receipt / event                                           # 后续 owner
```

本任务的真实消费者是 ACT-ITEM-12-002 evaluator；ACT-003 profile resolver、ACT-004 permission facade、ACT-006 hard-deny corpus 和 ACT-007 Mock/conformance 只通过同一 domain surface 间接消费。它不调用 consumer，也不依赖后续文件存在。

### 3.1 Accepted source pins

执行前只读核对下表。路径、export、语义或 accepted 状态漂移时零产品写入并报告 `contract_review_required`；不得写 shim、compat re-export 或第二 owner。

| Owner | Accepted source / test | 本任务只消费 |
|---|---|---|
| WO-ITEM-02-001 | `packages/sdk/src/kernel/sha256.ts`；`packages/sdk/test/item-02/identity.test.ts` | 唯一同步、browser-safe `sha256Digest(Uint8Array)`；不得复制 SHA 常量或改用 Node/Web Crypto |
| WO-ITEM-02-002-D | `packages/sdk/src/kernel/identity.ts`；`packages/sdk/test/item-02/shared-kernel-type-owner.test.ts` | `ExactRef<K>`唯一 declaration owner；本任务只 type-import该类型，不需要`OwnerScope`，Host compatibility re-export 不是 owner |
| WO-ITEM-06-001 | `packages/sdk/src/kernel/admin/exact-ref.ts`；`packages/sdk/test/item-06/exact-ref.test.ts` | `validateExactRef` 与 lower-kebab kind / safe ID / revision grammar；不得复制 ref validator 或 canonical-ref 算法 |

`HostCapabilityManifest`、AtomicStore、Clock、Admin mutation/query/freeze、ITEM-10 Effect ledger、ITEM-13 authorized-root 和 ACT-ITEM-12-002～007 都不是本任务前置。当前三项 accepted owner focused gate 为 `140/140`；执行者仍须运行第 8 节 direct gate，不能只相信文档状态。

## 4. 技术逻辑

### 4.1 Production modules

| 文件 | 唯一职责 | 禁止 |
|---|---|---|
| `packages/sdk/src/policy/domain/effect-class.ts` | canonical `EffectClass` 与 closed validator | alias、Provider/Tool 自定义 effect class、I/O |
| `packages/sdk/src/policy/domain/policy.ts` | `SandboxMode`、`ApprovalPolicy`、`CapabilityDescriptor`、唯一 `PolicyDomainError` factory/validator | 最终求值、profile、Host capability 推断、第二 Runtime error owner |
| `packages/sdk/src/policy/domain/target.ts` | typed target/pattern、closed canonical copy、pattern semantics、target/pattern canonical bytes与 fingerprint | 绝对路径、shell string、DNS、symlink/containment、URL fetch |
| `packages/sdk/src/policy/domain/rule.ts` | rule snapshot canonicalization、capability/target coherence、pure rule matching | Admin CRUD/storage、action precedence求值、hard-deny corpus |
| `packages/sdk/src/policy/domain/decision.ts` | bounded `PolicyRuleMatch` / specificity types、total comparator与ordered copy | `PolicyDecision`、`PolicyReceipt` 持久化或 approval |

### 4.2 Focused fixture/test

| 文件 | 职责 |
|---|---|
| `packages/sdk/test/fixtures/item-12/target-specificity.v1.json` | hand-authored `FX-ITEM-12-002` closed oracle；不得由 candidate 输出生成或更新 expected |
| `packages/sdk/test/item-12/p0/policy-domain.test.ts` | production surface、closed fixture、independent hash oracle、matching/ordering/error/security/mutant gate |

上述七个 path 是 exact write allowlist，允许创建。其余全部 deny，尤其 package barrels/exports/API Report、`packages/sdk/src/kernel/**`、Host/Rust、Admin、Effect ledger、ITEM-13、其他 fixture/test、其他 Item/docs、scripts/config/package/lock、Adeptify/reference 和 vendor 文件。不得使用目录 glob 扩大写入范围。

## 5. Contract

以下是 `policy-domain-v1` source contract。所有导出的 object/array output 都是 fresh detached、递归 frozen 的 plain data；输入 mutation、prototype、getter、Proxy、symbol、sparse array 或 inherited key 不能影响结果。所有 production import 使用 NodeNext `.js` specifier。

### CTR-ITEM-12-001

**Surface：** ITEM-12 internal pure domain：canonical effect/capability/target/pattern/rule types、target bytes/fingerprint、rule matcher、specificity和total comparator；不从`@prologue/sdk`或subpath公开。

**输入 / 输出：** closed unknown输入或已canonical domain value进入第5.1～5.4节exact函数；只输出detached/deep-frozen canonical value、fresh bytes、lowercase SHA-256 fingerprint、bounded safe match/null或sorted copy。无owner、I/O、decision/receipt/approval/Host output。

**稳定错误：** 第5.5节唯一`POLICY_INPUT_INVALID`与closed reason；dependency/raw cause/target不穿透，无retry或fallback allow。

**Mock / 消费方：** focused test直接运行production pure functions；未来Mock也必须复用它们。唯一直接consumer是ACT-ITEM-12-002 evaluator；ACT-003/004/006/007与ITEM-10/13均不反向成为本任务前置。

**版本：** `policy-domain-v1` / target-pattern-rule schema `1`；type字段、bounds、canonical preimage、wildcard、matcher、specificity、ordering或error语义变化均须Contract review。

### 5.1 Effect、两轴与 capability

```ts
export type EffectClass =
  | "safe_read"
  | "mutating_local"
  | "mutating_external"
  | "user_visible_effect"
  | "unknown";

export type SandboxMode =
  | "read_only"
  | "workspace_write"
  | "danger_full_access";

export type ApprovalPolicy = "untrusted" | "on_request" | "never";

export type CapabilityDescriptor =
  | Readonly<{ kind: "path"; operation: "read" | "list" | "search" | "create" | "write" | "delete" }>
  | Readonly<{ kind: "process"; operation: "execute" }>
  | Readonly<{ kind: "network"; operation: "connect" }>
  | Readonly<{ kind: "tool"; operation: "invoke" }>;
```

Exact functions：

```ts
export function validateEffectClass(input: unknown): EffectClass;
export function canonicalizeCapabilityDescriptor(input: unknown): CapabilityDescriptor;
```

没有 `read|write|command|external` alias，没有任意 string capability，也不把 effect class 推导成 capability。后续 evaluator必须显式接收二者并核对，不得从 Tool 名或 input key 猜测。

### 5.2 Target 与 pattern

```ts
export type PolicyTarget =
  | Readonly<{
      kind: "path";
      rootRef: ExactRef<"authorized-root">;
      relativeSegments: readonly string[];
    }>
  | Readonly<{
      kind: "process";
      executableBasename: string;
      argv: readonly string[];
    }>
  | Readonly<{ kind: "network"; origin: string }>
  | Readonly<{ kind: "tool"; toolRef: ExactRef<"tool"> }>;

export type PolicyPatternAtom =
  | Readonly<{ kind: "literal"; value: string }>
  | Readonly<{ kind: "one" }>
  | Readonly<{ kind: "rest" }>;

export type PolicyRefSelector<K extends string> =
  | Readonly<{ kind: "exact"; ref: ExactRef<K> }>
  | Readonly<{ kind: "any" }>;

export type PolicyTextSelector =
  | Readonly<{ kind: "exact"; value: string }>
  | Readonly<{ kind: "any" }>;

export type PolicyTargetPattern =
  | Readonly<{
      kind: "path";
      root: PolicyRefSelector<"authorized-root">;
      relativeSegments: readonly PolicyPatternAtom[];
    }>
  | Readonly<{
      kind: "process";
      executable: PolicyTextSelector;
      argv: readonly PolicyPatternAtom[];
    }>
  | Readonly<{ kind: "network"; origin: PolicyTextSelector }>
  | Readonly<{ kind: "tool"; tool: PolicyRefSelector<"tool"> }>;
```

Exact functions：

```ts
export function canonicalizePolicyTarget(input: unknown): PolicyTarget;
export function canonicalizePolicyTargetPattern(input: unknown): PolicyTargetPattern;
export function canonicalPolicyTargetBytes(input: PolicyTarget): Uint8Array;
export function canonicalPolicyTargetPatternBytes(input: PolicyTargetPattern): Uint8Array;
export function fingerprintPolicyTarget(input: PolicyTarget): `sha256:${string}`;
```

Target rules：

- path只含 opaque `authorized-root` ref 与 lexical relative segments。segment数量 `0..256`，单项 UTF-8 `1..255` bytes，总 UTF-8 bytes `0..4096`；拒绝 `.`, `..`, slash、backslash、NUL/control、空项和 Unicode normalization/coercion。空数组只表示root。它不证明真实 path containment；Host 每次触达仍 canonicalize/symlink revalidate。
- process basename UTF-8 `1..128` bytes，exact regex `^[A-Za-z0-9][A-Za-z0-9._+-]{0,127}$`，禁止 slash/backslash/shell；argv `0..64` 项，单项 UTF-8 `0..4096` bytes，总 bytes `0..32768`，拒绝 NUL/control。空字符串是合法 argv token；argv 永远是 token array，不接受 command string。
- network origin UTF-8 `1..512` bytes，只允许 canonical `http://host[:port]` 或 `https://host[:port]` origin；输入必须逐字等于 platform URL parser 的 `.origin`，无 username/password/path/query/fragment，hostname已 lowercase/ASCII。这里只验证 canonical syntax；DNS、IP range、redirect hop、credential downgrade和实际 egress归Host。
- tool ref必须由 accepted `validateExactRef(input,"tool")`验证。path root同理；AdminError或任何 dependency failure在本 boundary统一变为本任务的 `POLICY_INPUT_INVALID`，不泄漏 dependency error。
- sequence pattern最多256项（process argv最多64项）；`rest`最多一个且只能是最后一项，匹配零或多项；`one`匹配恰好一项；`literal`按 code unit exact 匹配。Tagged wildcard使 literal `"*"` 与 wildcard无歧义。不支持 substring regex、brace、locale、case-fold或反向路径匹配。
- `canonical*Bytes`每次返回 fresh bytes。preimage分别为 UTF-8 `prologue-policy-target-v1\0` 或 `prologue-policy-target-pattern-v1\0` 加 fixed-key、无空白 JSON；union键顺序逐字按上方接口顺序，ref键顺序固定 `kind,id,revision`，selector/atom键顺序固定 `kind` 后 `ref|value`。`fingerprintPolicyTarget`只调用 accepted `sha256Digest`。

### 5.3 Rule snapshot 与 match

```ts
export type RuleAction = "allow" | "ask" | "deny";
export type RuleSource = "managed" | "runtime" | "project" | "user";

export interface PermissionRuleSnapshot {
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

export interface PolicyRuleSpecificity {
  readonly literalSegmentCount: number;
  readonly wildcardCount: number;
  readonly canonicalPatternByteLength: number;
}

export interface PolicyRuleMatch {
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

Exact functions：

```ts
export function canonicalizePermissionRuleSnapshot(input: unknown): PermissionRuleSnapshot;
export function matchPolicyRule(input: Readonly<{
  rule: PermissionRuleSnapshot;
  capability: CapabilityDescriptor;
  target: PolicyTarget;
}>): PolicyRuleMatch | null;
export function comparePolicyRuleMatches(left: PolicyRuleMatch, right: PolicyRuleMatch): -1 | 0 | 1;
export function orderPolicyRuleMatches(input: readonly PolicyRuleMatch[]): readonly PolicyRuleMatch[];
```

Rule invariants：

- ref kinds exact，fingerprint必须 lowercase `sha256:<64 hex>`。`hard=true`只允许 `source=managed` 且 `action=deny`；任何其他组合非法。`enabled=false`永远返回`null`。
- canonicalizer必须独立重算并exact验证`fingerprint`，不能信任caller文本。preimage为UTF-8 `prologue-permission-rule-v1\0`加fixed-key无空白JSON，键顺序exact为`schemaVersion,ref,ruleSetRef,action,source,capability,targetPattern,hard,enabled`；nested ref/capability/pattern使用本Contract canonical key顺序。hash不匹配=`invalid_value`，不返回部分snapshot。
- rule capability kind必须等于pattern kind；求值时 capability 与 rule capability逐字段相等，target kind还必须与 capability kind相同，否则不匹配。Cross-kind不做字符串适配。
- path按root selector+relative sequence匹配；process按executable selector+argv sequence匹配；network origin/tool ref只做exact或any。Exact ref比较全部 `kind/id/revision`，不做latest/name-only。
- specificity：每个exact selector和每个literal atom计一个literal；每个any/one/rest计一个wildcard；canonical pattern byte length来自本任务 canonical bytes。只在已经匹配且kind相同的规则之间有意义。
- `PolicyRuleMatch`不携带raw path、argv、origin或pattern。target只留下fingerprint；因此后续 explanation、error、audit没有理由复制敏感输入。

### 5.4 Total ordering

`comparePolicyRuleMatches`返回负数表示left优先，顺序固定为：

1. source rank：`managed(0) < runtime(1) < project(2) < user(3)`；
2. `literalSegmentCount`降序；
3. `wildcardCount`升序；
4. `canonicalPatternByteLength`降序；
5. rule ref tuple按`kind` code-unit升序、`id` code-unit升序、`revision`数值升序。

禁止使用`localeCompare`、storage iteration order、array原位置、action或hard flag打破 tie。Action precedence `hard deny → deny → ask → allow → default deny`只属于ACT-002；本 comparator不能让allow因“更具体”覆盖deny。

同一`ruleRef`若`ruleFingerprint`或任一 match字段不同，是`rule_collision`并 fail closed。逐字段完全相同的重复项compare为`0`；`orderPolicyRuleMatches`返回detached frozen sorted copy，不修改输入。不同ref即使前四项完全相同也由第5项得到确定次序。

### 5.5 Stable error

`policy.ts`拥有且只拥有本 domain 的一个错误：

```ts
export type PolicyDomainErrorReason =
  | "invalid_shape"
  | "invalid_value"
  | "noncanonical_target"
  | "capability_target_mismatch"
  | "rule_collision";

export interface PolicyDomainError extends Error {
  readonly name: "PolicyDomainError";
  readonly code: "POLICY_INPUT_INVALID";
  readonly category: "validation";
  readonly retryable: false;
  readonly recovery: "none";
  readonly reasonCode: PolicyDomainErrorReason;
}
```

factory input是closed `{reasonCode}`，返回frozen Error，`message === code`，`stack/cause`不可见，不接受/复制raw cause、field value、path、argv、URL、pattern、owner或ref。无 matcher“异常即allow”路径。ACT-002可在 application boundary直接保留此稳定shape；不得包装成任意字符串。

## 6. 行为与边界

### 6.1 控制顺序、状态、并发与恢复

每次调用固定执行：closed outer read → bounds/canonical validation → accepted exact-ref validation → detached recursive copy/freeze → fixed canonical bytes/fingerprint → match → bounded safe match record。任一步失败立即抛`PolicyDomainError`；之后步骤、I/O和consumer调用计数均为0。

本任务没有 durable 或 process-local mutable state、clock、random、cache、registry、singleton、async、AbortSignal、timeout、retry、rollback和事件。取消/超时不适用：全部函数同步且输入有界。崩溃前没有副作用；调用方可从同一 frozen snapshot重新运行。并发调用不共享对象，`Promise.all`/worker顺序不能改变结果。不存在“latest rule”读取，因此规则更新竞争由后续 Admin snapshot owner处理；本任务只认传入exact revision。

禁止的替代实现：

- raw `Record<string, unknown>` checker chain、empty chain default allow或catch后allow；
- `path.startsWith`冒充Host containment、接受绝对路径、JS规则冒充OS sandbox；
- command/shell string拆词、basename path、未绑定的argv regex；
- URL/DNS/network fetch或把canonical syntax当作public-network证明；
- source-specific evaluator、action参与specificity、more-specific allow覆盖deny；
-公开 owner override、raw target进入match/error、第二SHA/ref/error owner；
-从Adeptify、qm、CodePilot复制pattern或把它们作为runtime dependency。

### 6.2 Closed fixture 与 focused cases

`FX-ITEM-12-002` root必须是closed exact object，键顺序与shape固定：

```ts
type FixtureJson = null | boolean | number | string |
  readonly FixtureJson[] | Readonly<{ [key: string]: FixtureJson }>;

type TargetSpecificityCaseV1 =
  | Readonly<{
      caseId: string;
      category: "canonical";
      target: FixtureJson;
      expectedCanonicalHex: string;
      expectedFingerprint: `sha256:${string}`;
      expectedFrozen: true;
    }>
  | Readonly<{
      caseId: string;
      category: "invalid";
      subject: "target" | "pattern" | "rule";
      input: FixtureJson;
      expectedCode: "POLICY_INPUT_INVALID";
      expectedReason: PolicyDomainErrorReason;
    }>
  | Readonly<{
      caseId: string;
      category: "match";
      rule: FixtureJson;
      capability: FixtureJson;
      target: FixtureJson;
      expected: "none" | PolicyRuleMatch;
    }>
  | Readonly<{
      caseId: string;
      category: "order";
      matches: readonly FixtureJson[];
      expectedRuleIds: readonly string[];
    }>
  | Readonly<{
      caseId: "SEC-RULE-COLLISION";
      category: "security";
      matches: readonly [FixtureJson, FixtureJson];
      expectedCode: "POLICY_INPUT_INVALID";
      expectedReason: "rule_collision";
    }>;

interface TargetSpecificityFixtureV1 {
  readonly schemaVersion: 1;
  readonly fixtureId: "FX-ITEM-12-002";
  readonly policyDomainVersion: "policy-domain-v1";
  readonly caseCount: 24;
  readonly mutantCount: 8;
  readonly cases: readonly TargetSpecificityCaseV1[];
  readonly mutants: readonly { readonly mutantId: string; readonly expectedKilled: true }[];
}
```

必须恰好有以下24个case ID，顺序固定，不得用生成器/candidate输出回填：

| 类别 | Case IDs | literal oracle |
|---|---|---|
| canonical 5 | `CAN-PATH-NESTED`、`CAN-PROCESS-ARGV`、`CAN-NETWORK-PORT`、`CAN-TOOL`、`CAN-DETACH-FREEZE` | exact canonical JSON/hex、target SHA-256与frozen copy；hash expected由test-only Node `createHash`独立计算，并至少2行hard-coded digest |
| invalid 6 | `INV-PATH-DOTDOT`、`INV-PROCESS-SLASH`、`INV-NETWORK-CREDENTIAL`、`INV-NETWORK-NONCANONICAL`、`INV-REF-KIND`、`INV-HARD-INVARIANT` | exact `POLICY_INPUT_INVALID` reason；candidate后续调用0，error无raw值 |
| match 6 | `MAT-PATH-EXACT`、`MAT-PATH-ONE`、`MAT-PATH-REST-ZERO`、`MAT-PROCESS-ARGV`、`MAT-NETWORK-EXACT`、`MAT-TOOL-ANY` | exact match/null、specificity与target fingerprint；cross-kind/disabled由table-driven assertion覆盖 |
| order 6 | `ORD-SOURCE`、`ORD-LITERAL`、`ORD-WILDCARD`、`ORD-BYTE-LENGTH`、`ORD-REF-TUPLE`、`ORD-ACTION-IGNORED` | exact ordered rule IDs；输入反转与并发重复仍相同 |
| security 1 | `SEC-RULE-COLLISION` | same ref/different fact fail closed且raw target泄漏0 |

8个mutant ID也固定：`M01-default-allow`、`M02-path-prefix`、`M03-shell-split`、`M04-url-normalize-accept`、`M05-disabled-match`、`M06-hard-allow`、`M07-action-sort`、`M08-rule-collision-ignore`。Focused test必须证明8/8被杀死；source/wildcard/ref/locale顺序仍由fixture literal order cases直接覆盖。Mutant只在test内作为独立错误实现，不能复制production函数改flag。

## 7. 验收

### 7.1 必须通过的行为

- 正向：四类target和typed pattern均按closed schema canonicalize；path/process wildcard按第5.2节；match输出只有bounded refs/fingerprints/enum/count。
- 负向：extra/missing/symbol/inherited/accessor/class/null-prototype/Proxy/sparse array、bounds、非canonical target、wrong ref kind、capability-target mismatch与hard invariant全部稳定拒绝。
- 边界：path `0/256/257` segments、argv `0/64/65`、byte ceilings、empty argv token、root path、`rest`匹配0项、revision `1/2147483647`、network default/explicit port均有case或table-driven assertion。
- 确定性：independent bytes/hash oracle、输入key顺序扰动、两次运行、输入reverse、并发运行和caller mutation均产生相同结果；production不读取locale/clock/random/env。
- 并发/恢复：同一objects同时调用无alias/cache；模拟一次throw后用同一literal输入重跑成功，无状态需要cleanup。
- 安全：raw path/argv/origin/pattern不出现在match/error/message/stack；cross-kind、disabled、collision、invalid dependency error均fail closed；Host/DNS/containment claim为0。

### 7.2 DoD

- [x] 只修改第4节七个allowlist path，scoped diff无其他文件、无debug/generated/evidence目录、无Adeptify import或复制。
- [x] 五个production module exact export/type/function surface与第5节一致；没有public barrel/API Report改动。
- [x] `FX-ITEM-12-002`为hand-authored closed 24-case/8-mutant fixture；fixture expected不由candidate计算。
- [x] focused Vitest `24/24` cases与`8/8` mutants通过，independent SHA oracle和至少2个hard-coded digest通过。
- [x] strict TypeScript与accepted owner regression均通过；任何失败不得以skip、snapshot update、broad cast或放宽validator处理。
- [x] 逐条复核 CTR-ITEM-12-001 的本Action部分及 BEH-ITEM-12-002/004/007/010；确认本任务没有实现最终Policy decision、Admin、Host或Effect。

### 7.3 Direct validation argv

`cwd=/Users/yijunwang/code/prologue`，环境至少`CI=1, NO_COLOR=1`，expected exit均`0`。argv是direct process argv，不经shell展开；timeout不是argv成员。

| ID | argv | timeout | proves |
|---|---|---:|---|
| VAL-ITEM-12-001 | `["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-12/p0/policy-domain.test.ts"]` | 180000ms | 24/24 cases、8/8 mutants、canonical bytes/hash、matching/ordering/error/security |
| VAL-ITEM-12-002 | `["node","node_modules/typescript/bin/tsc","--noEmit","--pretty","false","--noEmitOnError","--target","ES2024","--lib","ES2024,DOM,DOM.Iterable","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/policy/domain/effect-class.ts","packages/sdk/src/policy/domain/policy.ts","packages/sdk/src/policy/domain/target.ts","packages/sdk/src/policy/domain/rule.ts","packages/sdk/src/policy/domain/decision.ts","packages/sdk/test/item-12/p0/policy-domain.test.ts"]` | 120000ms | exact TS surface、NodeNext imports、readonly/union narrowing |
| VAL-ITEM-12-003 | `["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-02/identity.test.ts","packages/sdk/test/item-02/shared-kernel-type-owner.test.ts","packages/sdk/test/item-06/exact-ref.test.ts"]` | 180000ms | accepted SHA/ref/type owner未漂移；当前baseline 140/140 |
| VAL-ITEM-12-004 | `["git","diff","--check","--","packages/sdk/src/policy/domain/effect-class.ts","packages/sdk/src/policy/domain/policy.ts","packages/sdk/src/policy/domain/target.ts","packages/sdk/src/policy/domain/rule.ts","packages/sdk/src/policy/domain/decision.ts","packages/sdk/test/fixtures/item-12/target-specificity.v1.json","packages/sdk/test/item-12/p0/policy-domain.test.ts"]` | 30000ms | exact allowlist whitespace/diff健康 |

仓库当前没有配置可调用的lint script，本WO不新增linter或依赖。ITEM-12 aggregate、API Report、Tauri/Rust和后续Mock parity由其owner在对应WO运行，不能替代上述四条direct gate，也不是本任务完成前置。

## 8. 失败与恢复

本任务没有外部或durable副作用。任一validation失败只修复七个allowlist文件；无法解释的第二补丁、依赖signature漂移、需要改变public/Host/Effect Contract、需要绝对路径或shell、或需要复制vendor代码时立即停止并进入`contract_review_required`。回滚是同一focused patch整体revert；不修改accepted owner或后续Item来迁就失败。

Handoff只报告：七个changed paths、24/24 case、8/8 mutant、四条direct command结果、两条hard-coded digest、migration=`借鉴`、无vendor copy、无public/Host/security claim、未决问题。不要生成artifact/evidence/checksum/manifest/full-tree snapshot，也不要修改roadmap。

## 9. 开工顺序

1. 只读核对第3.1节三项accepted source与`140/140` owner regression；任何漂移先停止报告。
2. 只创建/修改第4节七个allowlist path，先完成canonical types/validator，再matcher/comparator，最后closed fixture/test。
3. 逐条运行第7.3节四个direct gate并对照第7.2节DoD；失败只在allowlist内修正，不扩大Contract。
4. 按第8节handoff；review accepted后由维护者把本WO改为`done`，执行者不触碰后续WO或roadmap。
