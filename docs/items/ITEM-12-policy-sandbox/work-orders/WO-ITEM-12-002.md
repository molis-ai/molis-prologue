# WO-ITEM-12-002 Pure Policy Evaluator

> 本文件是这个 Work Order 的唯一技术需求书。执行者只需读取本页和第 3.1 节列出的 accepted source；不得从后续 ITEM-12 Work Order、聊天记录或 Adeptify 实现补猜语义。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-12` / `ACT-ITEM-12-002` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| Contract / fixture | `policy-v1` / `FX-ITEM-12-001` |
| 精确前置 | `WO-ITEM-12-001` 已 `done/accepted`，且第 3.1 节 source/test current |
| 唯一 owner | ITEM-12 internal application evaluator；无 public facade、Admin/profile、approval/Effect ledger、Host 或执行器所有权 |

**最终裁决：`ready / done / accepted`。** exact三文件实现、focused `29/29`（matrix `14/14`、mutants `8/8`）、strict TypeScript、WO-001 regression `41/41`、scoped diff与独立Sol终验全部通过，Blocker/P1/P2=`0/0/0`。

## 1. 功能与目标

本任务在 accepted `policy-domain-v1` matcher 之上交付一个同步、无 I/O 的 application evaluator。给定一个 closed approval policy、canonical capability/target 和同一时点的 frozen permission-rule snapshots，它必须固定执行 `hard deny → deny → ask → allow → default deny`，在同一 action 内使用 accepted total ordering 选择唯一 winner，并返回 bounded、detached、deep-frozen 的 decision/explanation。

用户结果是：后续 facade、Effect/approval 编排和 Mock 只消费同一个确定性 rule decision，不再自行实现“更具体 allow 覆盖 deny”、first-match、空规则 default allow 或 storage-order winner。本任务只回答 logical rule decision；它不创建 `PolicyReceipt`、不请求人类批准、不判断 Host physical capability，也不授权执行。

### 1.1 Adeptify disposition：`借鉴`

窄源码核对结论：`adeptify-next/client-core/ts/tool/permission.ts` 的 `createCompositeChecker` 可借鉴 deny 优先、ask 次之和 checker 异常 fail closed 的思想；直接测试也覆盖 deny/ask/allow 与异常拒绝。它不能直接或部分迁移，因为其输入是 raw `Tool + Record<string, unknown>`，空 checker 默认 allow，winner 依赖 checker 顺序，错误复制 raw message，且没有 exact snapshot、hard deny、total ordering、bounded explanation 或 target fingerprint。

本任务按 frozen Prologue Contract clean implementation，不复制 Adeptify 源码、不引入 runtime dependency，也不产生 VENDOR 登记。若执行者决定复制任何 vendor 代码，立即停止并先走 ITEM-30 来源登记。

## 2. 必要背景与系统边界

WO-ITEM-12-001 已交付 typed capability/target/rule、closed canonicalizer、matcher、safe match record 与 total comparator。WO-002 只把这些 pure facts 收敛为最终 logical action；当前不需要 Admin repository、rule-set ref resolution、Runtime owner、session/operation/effect ref、effect class、sandbox mode、profile、capability island、StartInput/parent ceiling、Host capability manifest、receipt 或 approval result。

这些后续 facts 必须由其 owner 在 evaluator 前后求交，不能为了未来 consumer 把未冻结字段塞进本 input，也不能让外部 consumer 反向阻塞这个 pure slice。`approvalPolicy` 在本任务只有一个语义：`never` 把本来为 `ask` 的结果变成 deny；`untrusted` 与 `on_request` 都不创造隐式 allow/ask/deny，默认和 effect-class matrix 由后续 profile/rule owner materialize。

明确非目标：profile/Admin/public API、rule storage/query、PolicyReceipt/SafeApprovalSummary、approval grant/ledger、Effect identity、Host/Sandbox Port、path containment、DNS/redirect/egress、process isolation、hard-deny corpus、event/audit persistence、Mock facade 和 API Report。

## 3. 架构位置与调用链

本任务位于 internal `application`，调用链固定为：

```text
App adapter / Effect prepare                                 # 后续 owner
→ public permissions facade + profile/Admin snapshot resolve # ACT-003/004
→ ceiling/island/Host availability preconditions             # 后续 owner
→ evaluatePolicy(closed approval+capability+target+rules)     # 本任务，0 I/O
  → canonicalize accepted domain input                       # WO-001
  → matchPolicyRule × unique frozen rule                     # WO-001
  → orderPolicyRuleMatches                                   # WO-001
  → hard deny > deny > ask > allow > default deny            # 本任务
  → never: ask → deny only                                   # 本任务
→ approval / Effect / PolicyReceipt orchestration            # ITEM-10 / later ITEM-12
→ Host assert + executor                                     # ACT-005 / ITEM-13
→ receipt / event                                             # 后续 owner
```

唯一直接 consumer 是后续 ITEM-12 application/facade composition；focused test 和未来 Mock 必须直接运行 production `evaluatePolicy`。本模块不反调 consumer、Port 或 adapter。

### 3.1 Accepted source pins

执行前只读核对下表。任一 export、shape、error 或 accepted test 漂移时零产品写入并报告 `contract_review_required`；不得写 shim、第二 comparator 或兼容 checker。

| Owner | Accepted source / test | 本任务只消费 |
|---|---|---|
| WO-ITEM-12-001 | `packages/sdk/src/policy/domain/policy.ts` | `ApprovalPolicy`、`CapabilityDescriptor`、`canonicalizeCapabilityDescriptor`、`createPolicyDomainError` 与唯一 `PolicyDomainError` |
| WO-ITEM-12-001 | `packages/sdk/src/policy/domain/target.ts` | `PolicyTarget`、`canonicalizePolicyTarget`、`fingerprintPolicyTarget` |
| WO-ITEM-12-001 | `packages/sdk/src/policy/domain/rule.ts` | `PermissionRuleSnapshot`、`canonicalizePermissionRuleSnapshot`、`matchPolicyRule` |
| WO-ITEM-12-001 | `packages/sdk/src/policy/domain/decision.ts` | `PolicyRuleMatch`、`orderPolicyRuleMatches` |
| WO-ITEM-12-001 | `packages/sdk/test/item-12/p0/policy-domain.test.ts` | accepted regression gate；当前 focused baseline `41/41` |

`ExactRef`/SHA/Admin owner 只由 accepted domain 间接消费，不是本任务的新 source dependency。CTR-ITEM-06-005、Host、ITEM-10、ACT-003～007 和任何 external consumer 都不是本任务前置。

## 4. 技术逻辑

### 4.1 Exact three-file allowlist

| 文件 | 唯一职责 |
|---|---|
| `packages/sdk/src/policy/application/policy-evaluator.ts` | closed input canonicalization、duplicate/collision guard、matcher collection、fixed precedence、winner selection与bounded output |
| `packages/sdk/test/fixtures/item-12/policy-matrix.v1.json` | hand-authored `FX-ITEM-12-001` 14-case/8-mutant closed oracle |
| `packages/sdk/test/item-12/p0/policy-evaluator.test.ts` | fixture parser、production evaluator、determinism/security/boundary/mutant focused gate |

以上三个 path 是 exact write allowlist，允许创建。其余全部 deny，尤其 WO-001 五个 accepted domain source/fixture/test、package barrels/exports/API Report、profile/Admin/public、Effect/approval ledger、Host/Rust、hard-deny corpus、Mock、scripts/config/package/lock、其他 Item/docs 和 vendor/reference。不得用目录 glob 扩大写入范围。

### 4.2 Fixed control order

每次 `evaluatePolicy` 必须依次：

1. closed-read outer object，exact keys 为 `schemaVersion,approvalPolicy,capability,target,rules`；拒绝 extra/missing/symbol/inherited/accessor/class/null-prototype/Proxy。
2. 验证 `schemaVersion===1` 和 approval literal；调用 accepted canonicalizers 得到 detached capability、target 和 rules。capability/target kind 不一致立即保留 accepted `capability_target_mismatch`。
3. `rules` 必须是 dense plain array，长度 `0..1024`。按 exact rule ref 去重：同 ref+同 validated fingerprint 只求值一次；同 ref+不同 fingerprint 在是否匹配之前即 `rule_collision`，不能让冲突规则因 disabled/unmatched 被隐藏。
4. 对每个 unique rule 调用 `matchPolicyRule`，丢弃 `null`，把 matches 一次性交给 `orderPolicyRuleMatches`。`matchedRuleCount` 是 unique non-null match 数。
5. 从 ordered matches 依次选择：第一个 `hard===true`；否则第一个 non-hard `action=deny`；否则第一个 `ask`；否则第一个 `allow`；否则无 winner 的 default deny。action precedence 永远先于 source/specificity。
6. 只有 selected action 为 ask 且 `approvalPolicy=never` 时，把 public logical decision 改为 deny，reason=`POLICY_APPROVAL_DISABLED`；winner 仍是原 ask match。never 不改变 allow、deny 或 hard deny。
7. 返回第 5 节 exact output。所有 nested data fresh/detached/deep-frozen；不复制 raw target/pattern/rule body。

同 action winner 只能来自 accepted comparator；不得重新实现 source rank、用 array/storage insertion order、`localeCompare`、action/hard sorting 或随机 tie-break。不得 short-circuit rule scan 后漏掉后续更高 precedence action或collision。

## 5. Contract

### CTR-ITEM-12-002

**Surface：** internal pure application module `packages/sdk/src/policy/application/policy-evaluator.ts`；exact exports 为下列两个interface、两个type alias和 `evaluatePolicy`，不从 `@prologue/sdk` 或 subpath 公开。

**输入 / 输出：** closed schema-1 input；approval、capability、target和最多1024个frozen rule snapshots进入同步 evaluator，输出 `policy-v1` bounded decision/reason/target fingerprint/match count/safe winner。无owner、receipt、approval result、Host fact或raw target。

**稳定错误：** 只传播 accepted `PolicyDomainError`：`POLICY_INPUT_INVALID/validation/retryable=false/recovery=none` 与 closed reason；invalid input/collision抛错，正常 deny 是返回值而非异常。不得引入任意字符串 error、raw cause或第二 error owner。

**Mock / 消费方：** focused test和未来 `MockPolicyEvaluator`直接运行同一 production function；后续 ITEM-12 composition是唯一真实 consumer。Mock不能重写 precedence，外部 consumer不成为本WO source前置。

**版本：** input schema `1`，evaluator=`policy-v1`。outer keys、rule bound、dedupe/collision、precedence/default、never transform、reason、winner或output keys变化均须 Contract review。

```ts
import type { ApprovalPolicy, CapabilityDescriptor } from "../domain/policy.js";
import type { PolicyRuleMatch } from "../domain/decision.js";
import type { PermissionRuleSnapshot } from "../domain/rule.js";
import type { PolicyTarget } from "../domain/target.js";

export interface EvaluatePolicyInput {
  readonly schemaVersion: 1;
  readonly approvalPolicy: ApprovalPolicy;
  readonly capability: CapabilityDescriptor;
  readonly target: PolicyTarget;
  readonly rules: readonly PermissionRuleSnapshot[];
}

export type PolicyDecisionKind = "allow" | "ask" | "deny";

export type PolicyDecisionReasonCode =
  | "HARD_DENY_MATCHED"
  | "POLICY_RULE_DENY"
  | "POLICY_RULE_ASK"
  | "POLICY_RULE_ALLOW"
  | "POLICY_DEFAULT_DENY"
  | "POLICY_APPROVAL_DISABLED";

export interface PolicyEvaluationResult {
  readonly schemaVersion: 1;
  readonly evaluatorVersion: "policy-v1";
  readonly decision: PolicyDecisionKind;
  readonly reasonCode: PolicyDecisionReasonCode;
  readonly hard: boolean;
  readonly targetFingerprint: `sha256:${string}`;
  readonly matchedRuleCount: number;
  readonly winner: PolicyRuleMatch | null;
}

export function evaluatePolicy(input: unknown): PolicyEvaluationResult;
```

Exact output keys按上方接口顺序。`hard===true` 当且仅当 reason=`HARD_DENY_MATCHED`；`winner===null` 当且仅当 reason=`POLICY_DEFAULT_DENY`；`POLICY_APPROVAL_DISABLED` 的 winner action 必须是 `ask`。其余 reason、decision、winner action固定映射：hard/normal deny→deny，ask→ask，allow→allow。winner 是 accepted bounded match，仅含 exact refs、fingerprints、enum/boolean和specificity counts。

## 6. 行为与边界

本任务同步、纯计算、无 durable 或 process-local mutable state、clock、random、locale、cache、registry、singleton、async、AbortSignal、timeout、retry、rollback、approval prompt、event或I/O。取消/超时不适用；失败前没有副作用，调用方可用同一 frozen snapshot重跑。并发调用不共享对象，输入顺序、对象 key 顺序、caller mutation和并发调度不能改变逐字段 output。

安全边界：default deny；hard deny不可被任何 allow/ask/approval 覆盖；invalid/collision fail closed；输出与 error 不含 path segments、argv、origin、tool input、target pattern、rule body、owner或secret。target 只留下 fingerprint。JS evaluator不声称 path containment、DNS/redirect安全、process isolation、Host capability或execution authority。

禁止的替代实现：空规则/default allow、first-match/first-ask、allow specificity覆盖deny、source-specific第二 evaluator、never→allow、catch后deny value掩盖 invalid input、raw checker chain、对 accepted matcher/comparator fork/copy、输出 prompt/receipt、读取 Admin/Host/Effect state或加入 public barrel。

## 7. 验收

### 7.1 Closed fixture 与 exact cases

`FX-ITEM-12-001` 是 hand-authored JSON，root exact keys/order：`schemaVersion,fixtureId,evaluatorVersion,caseCount,mutantCount,cases,mutants`。parser必须从 `unknown` 验证 exact root/case/mutant keys、dense arrays、所有 literal/type/count；不能用 `as Fixture` 代替 runtime parse，也不能由 production output生成/更新 expected。

```ts
type FixtureJson = null | boolean | number | string |
  readonly FixtureJson[] | Readonly<{ [key: string]: FixtureJson }>;

type PolicyMatrixCaseV1 =
  | Readonly<{
      caseId: string;
      category: "decision";
      input: FixtureJson;
      expected: FixtureJson;
    }>
  | Readonly<{
      caseId: string;
      category: "invalid";
      input: FixtureJson;
      expectedCode: "POLICY_INPUT_INVALID";
      expectedReason: "invalid_shape" | "invalid_value" |
        "capability_target_mismatch" | "rule_collision";
    }>;

interface PolicyMatrixFixtureV1 {
  readonly schemaVersion: 1;
  readonly fixtureId: "FX-ITEM-12-001";
  readonly evaluatorVersion: "policy-v1";
  readonly caseCount: 14;
  readonly mutantCount: 8;
  readonly cases: readonly PolicyMatrixCaseV1[];
  readonly mutants: readonly {
    readonly mutantId: string;
    readonly expectedKilled: true;
  }[];
}
```

14个case ID和顺序固定：

| 类别 | Case IDs | exact oracle |
|---|---|---|
| decision 11 | `EVAL-HARD-DENY-WINS`、`EVAL-DENY-WINS`、`EVAL-ASK-WINS`、`EVAL-ALLOW`、`EVAL-DEFAULT-DENY`、`EVAL-NEVER-ASK-DENY`、`EVAL-NEVER-ALLOW`、`EVAL-NEVER-DENY`、`EVAL-WINNER-TOTAL-ORDER`、`EVAL-DUPLICATE-COLLAPSE`、`EVAL-DISABLED-UNMATCHED` | exact full result；四类target至少各出现一次；reversed rule input、matched count、winner safe shape与target fingerprint逐字段比较 |
| invalid 3 | `INV-OUTER-EXTRA`、`INV-CAPABILITY-TARGET`、`INV-RULE-COLLISION` | exact `expectedCode/expectedReason`；collision即使一条unmatched/disabled也拒绝；output/consumer/I/O 0 |

8个mutant ID和顺序固定：`M01-default-allow`、`M02-allow-over-deny`、`M03-allow-over-ask`、`M04-specificity-over-action`、`M05-hard-deny-ignored`、`M06-never-ask-survives`、`M07-first-match-winner`、`M08-rule-collision-hidden`。Focused test必须把每个 fixture `expectedKilled` 与同名 test-only mutant killer绑定并实际执行，证明 `8/8` killed；mutant不能复制 production evaluator再加flag。

### 7.2 Focused assertions

- 正向：14/14 fixture exact output/error；hard/deny/ask/allow/default/never、unique matched count、winner和四类target均真实经过 production evaluator。
- 负向：outer extra/missing/symbol/accessor/null-prototype/Proxy、sparse rules、invalid approval/schema、rule collision、capability-target mismatch全部是 accepted safe error；无 catch-to-decision。
- 边界：rules `0/1024/1025`，1024 identical ref/fingerprint collapse为一次；1025在 matcher 调用前拒绝。empty rules exact default deny。
- 确定性：同一 case 原序/反序/两次运行/`Promise.all`并发/caller mutation得到逐字段相同 frozen output；winner不读取locale/clock/random/env或input order。
- 恢复：一次 invalid throw 后用同一 valid literal重跑成功，无cache/state/cleanup；异常不改变 frozen rule/target。
- 安全：decision/winner/error/message/stack 中 raw path/argv/origin/pattern/rule body泄漏0；source不越过action precedence；Host/public/receipt/approval调用与claim均0。

### 7.3 Definition of Done

- [x] 只创建/修改第4.1节三个allowlist path；scoped diff无其他文件、无barrel/API Report、无debug/generated/evidence目录、无vendor import/copy。
- [x] production module exact exports/input/output/reason与第5节一致；outer/rules closed，unique/collision guard在matching前，fixed precedence与never transform没有第二语义。
- [x] `FX-ITEM-12-001`为hand-authored closed 14-case/8-mutant oracle；expected不是candidate生成，parser真实消费所有expected字段。
- [x] focused test `14/14` cases与`8/8` named mutants通过；boundary/determinism/recovery/security assertions通过。
- [x] strict TypeScript、accepted WO-001 regression与scoped diff gate通过；失败不能用skip、snapshot update、broad cast、放宽validator或改accepted source处理。
- [x] 确认没有实现profile/Admin/public、PolicyReceipt/approval ledger、Host/hard-deny corpus/Mock，也没有声明execution authority。

### 7.4 Direct validation argv

`cwd=/Users/yijunwang/code/prologue`，环境至少 `CI=1, NO_COLOR=1`，expected exit均 `0`。argv是direct process argv，不经shell展开；timeout不是argv成员。

| ID | argv | timeout | proves |
|---|---|---:|---|
| VAL-ITEM-12-005 | `["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-12/p0/policy-evaluator.test.ts"]` | 180000ms | 14/14 policy matrix、8/8 mutants、boundary/determinism/recovery/security |
| VAL-ITEM-12-006 | `["node","node_modules/typescript/bin/tsc","--noEmit","--pretty","false","--noEmitOnError","--target","ES2024","--lib","ES2024,DOM,DOM.Iterable","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/policy/domain/effect-class.ts","packages/sdk/src/policy/domain/policy.ts","packages/sdk/src/policy/domain/target.ts","packages/sdk/src/policy/domain/rule.ts","packages/sdk/src/policy/domain/decision.ts","packages/sdk/src/policy/application/policy-evaluator.ts","packages/sdk/test/item-12/p0/policy-evaluator.test.ts"]` | 120000ms | exact TS surface、NodeNext imports、readonly union narrowing与fixture consumption |
| VAL-ITEM-12-007 | `["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-12/p0/policy-domain.test.ts"]` | 180000ms | accepted WO-001 dependency仍为focused `41/41` |
| VAL-ITEM-12-008 | `["git","diff","--check","--","packages/sdk/src/policy/application/policy-evaluator.ts","packages/sdk/test/fixtures/item-12/policy-matrix.v1.json","packages/sdk/test/item-12/p0/policy-evaluator.test.ts"]` | 30000ms | exact three-file allowlist whitespace/diff健康 |

仓库当前没有配置可调用的lint script，本WO不新增linter或依赖。ITEM-12 aggregate、API Report、public/Tauri/Rust/Mock parity由后续 owner在对应WO运行，不是本任务完成前置。

## 8. 失败与恢复

本任务没有外部或durable副作用。任一validation失败只修复三个allowlist文件；同一问题两次有目的尝试仍不能解释、accepted source/signature漂移、需要新decision reason/input field、需要owner/receipt/Host/approval/storage、或需要复制vendor代码时立即停止并报告 `contract_review_required`。

回滚是同一 evaluator+fixture+focused-test patch整体revert；不修改 accepted WO-001 source或后续 Item 来迁就失败。invalid/collision不能被降级成 normal deny，因为这会隐藏 snapshot corruption。

Handoff只报告：三个changed paths、14/14 case、8/8 mutant、四条direct gate结果、migration=`借鉴`、无vendor copy、无public/Admin/profile/approval ledger/Host/receipt claim、未决问题。不要生成artifact/evidence/checksum/manifest/full-tree snapshot，也不要修改roadmap或WO状态。

## 9. 开工顺序

1. 只读核对第3.1节 accepted source 与 `policy-domain.test.ts` focused gate；任何漂移先停止报告。
2. 只创建第4.1节三个allowlist path：先 closed parser/canonical evaluator，再 hand-authored fixture，最后 focused assertions/mutant killers。
3. 逐条运行第7.4节四个direct gate并对照第7.3节DoD；失败只在allowlist内修正，不扩大Contract。
4. 按第8节 self-contained handoff；review accepted后由维护者把本WO改为`done`，执行者不触碰后续WO或roadmap。
