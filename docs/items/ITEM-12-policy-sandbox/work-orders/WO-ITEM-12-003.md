# WO-ITEM-12-003 Named Permission Profile Resolver

> 本文件是这个 Work Order 的唯一技术需求书。执行者只需读取本页和第 3.1 节列出的 accepted source/tests；不得从后续 ITEM-12 Work Order、聊天记录或外部产品补猜语义。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-12` / `ACT-ITEM-12-003` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| Contract / fixture | `permission-profile-v1` / `FX-ITEM-12-005` |
| 精确前置 | `WO-ITEM-12-001`、`WO-ITEM-12-002` 均 `done/accepted`；ITEM-02/06 exact-ref owner current |
| 唯一 owner | ITEM-12 internal named-profile domain + pure resolver；无 Admin/public、rule repository、evaluator decision、approval/Effect ledger、Host 或执行器所有权 |

**最终裁决：`ready / done / accepted`。** exact四文件实现、focused `21/21`（cases `10/10`、mutants `6/6`）、strict TypeScript、accepted regressions `195/195`、scoped diff与独立Sol终验全部通过，Blocker/P1/P2=`0/0/0`。

## 1. 功能与目标

本任务把 `strict | auto | dangerous` 收敛为一个同步、无 I/O 的 named permission-profile resolver。输入是显式 posture 加 exact permission-rule-set refs；输出只能是 frozen posture、`SandboxMode`、`ApprovalPolicy` 与 canonical rule-set refs。映射固定为：

| posture | sandboxMode | approvalPolicy |
|---|---|---|
| `strict` | `read_only` | `untrusted` |
| `auto` | `workspace_write` | `on_request` |
| `dangerous` | `danger_full_access` | `never` |

用户结果是 App/Character/StartInput 的后续 resolution 只需选择一个名字，而 Policy 始终只消费两轴+rules，不会出现第三个 evaluator。`dangerous` 只是一组显式参数，不是 bypass：它不能删除 hard-deny 地板、制造 Host capability或自动授权任何 Effect。

### 1.1 Adeptify disposition：`全新实现`

窄源码检索覆盖 `adeptify-next/client-core/ts` 与 `rust` 的 `posture/profile/strict/auto/dangerous/sandboxMode/approvalPolicy`。Adeptify 只有 raw tool permission checker、dangerous-command checker及与本语义无关的 `strict` 测试用词，没有 named posture → two axes + exact rule refs resolver。因此没有可直接迁移、部分迁移或适配复用的代码；本任务按 Prologue Contract clean implementation，不复制 vendor 代码、不引入 runtime dependency，也不产生 VENDOR 登记。

## 2. 必要背景与系统边界

产品与架构已冻结：Security posture 是命名 preset，只展开为 sandbox、approval、rules，不是第三条策略链。WO-001 已拥有两轴类型和 safe error；WO-002 已拥有唯一 logical evaluator。WO-003 只拥有“名字如何投影”为 immutable fragment，不读取 rule bodies、不调用 evaluator，也不持有 current/default profile 状态。

输入中的 `ruleSetRefs` 是 caller 已选择的 exact refs；resolver 只验证、去重、排序并原样投影，不 dereference、不判断 stale、不创建 built-in/user/project/managed rules。Hard-deny corpus由 ACT-006 单独求交，不能塞进本 resolver；Admin/profile persistence、Runtime/Character/StartInput precedence、public request/receipt由 ACT-004 与 ITEM-07/18 后续 owner 组装。

明确非目标：profile CRUD/current/default/revision、Admin repository/query、public `PermissionProfileRequest`、Character/Start/spawn/parent ceiling precedence、rule body resolution、Policy evaluation/decision/winner、PolicyReceipt/SafeApprovalSummary、approval grant/ledger、Effect identity、Host/Sandbox Port、hard-deny corpus、API Report、Mock facade和UI。

## 3. 架构位置与调用链

本任务横跨 pure `domain` vocabulary 与 internal `application` projection，完整链路为：

```text
App / Character / StartInput selects posture + rule-set refs  # later owner
→ public/profile precedence and current snapshot resolution    # ACT-004 / ITEM-07/18
→ resolvePermissionProfile(closed posture + exact refs)        # 本任务，0 I/O
  → canonicalizePermissionProfileRequest                       # 本任务
  → validateExactRef(permission-rule-set) × bounded refs       # accepted ITEM-06
  → exact-ref tuple dedupe + deterministic sort                # 本任务
  → frozen two axes + ruleSetRefs fragment                     # 本任务
→ repository resolves frozen rule snapshots                    # ACT-004/later owner
→ evaluatePolicy(approval + capability + target + rules)       # accepted WO-002
→ approval / Effect / PolicyReceipt / Host assert              # later owners
```

唯一直接 consumer 是后续 permission facade/execution-profile composition；focused test 和未来 Mock 必须直接运行 production resolver。本模块不反调 consumer、repository、evaluator、Port 或 adapter。

### 3.1 Accepted source pins and real blockers

执行前只读核对下表。任一 export、shape、error或accepted test漂移时零产品写入并报告 `contract_review_required`；不得写 shim、第二 exact-ref validator或第二 evaluator。

| Owner | Accepted source / test | 本任务只消费 |
|---|---|---|
| WO-ITEM-12-001 | `packages/sdk/src/policy/domain/policy.ts`；`packages/sdk/test/item-12/p0/policy-domain.test.ts` | `SandboxMode`、`ApprovalPolicy`、唯一 `PolicyDomainError` factory；accepted regression当前 `41/41` |
| WO-ITEM-12-002 | `packages/sdk/src/policy/application/policy-evaluator.ts`；`packages/sdk/test/item-12/p0/policy-evaluator.test.ts` | consumer compatibility与“不得二次求值”source regression；accepted focused当前 `29/29` |
| WO-ITEM-02-002-D | `packages/sdk/src/kernel/identity.ts`；`packages/sdk/test/item-02/shared-kernel-type-owner.test.ts` | `ExactRef<K>`唯一 declaration owner；本任务只type-import |
| WO-ITEM-06-001 | `packages/sdk/src/kernel/admin/exact-ref.ts`；`packages/sdk/test/item-06/exact-ref.test.ts` | `validateExactRef` accepted lower-kebab kind/safe id/revision；dependency error在本boundary映射为safe policy error |

以上 seams current 且均已 accepted，因此没有 external source blocker，执行状态可为 `ready`。ITEM-07/18 的 public/execution-profile precedence、ITEM-06 Admin repository、ACT-004～007、Host与ITEM-10不是本任务前置。

## 4. 技术逻辑

### 4.1 Exact four-file allowlist

| 文件 | 唯一职责 |
|---|---|
| `packages/sdk/src/policy/domain/profile.ts` | exact posture/request/resolution types、closed request canonicalizer、exact-ref tuple comparator |
| `packages/sdk/src/policy/application/profile-resolver.ts` | fixed posture mapping、canonical ref dedupe/sort、detached/deep-frozen result |
| `packages/sdk/test/fixtures/item-12/permission-profile.v1.json` | hand-authored `FX-ITEM-12-005` 10-case/6-mutant closed oracle |
| `packages/sdk/test/item-12/p0/permission-profile.test.ts` | fixture parser、production resolver、boundary/determinism/security/mutant focused gate |

以上四个 path 是 exact write allowlist，允许创建。其余全部 deny，尤其 accepted WO-001/002 source/fixture/tests、package barrels/exports/API Report、Admin/public/Character/StartInput、rule repository/body、Effect/approval ledger、Host/Rust、hard-deny corpus、Mock、scripts/config/package/lock、其他 Item/docs和vendor/reference。不得用目录 glob 扩大写入范围。

### 4.2 Fixed control order

每次 `resolvePermissionProfile` 必须依次：

1. `canonicalizePermissionProfileRequest(input)` closed-read exact outer keys `schemaVersion,posture,ruleSetRefs`；拒绝 extra/missing/symbol/inherited/accessor/class/null-prototype/Proxy。
2. 验证 `schemaVersion===1`、posture exact literal，以及 `ruleSetRefs` 为 dense plain array、长度 `0..64`。每项调用 accepted `validateExactRef(value,"permission-rule-set")`；dependency/raw error统一成 `POLICY_INPUT_INVALID`，不穿透 `ADMIN_INPUT_INVALID`。
3. 按 exact tuple `kind` code-unit、`id` code-unit、`revision` numeric 升序排序；禁止 `localeCompare`。完全相同 exact ref 去重；同 id 不同 revision 是两个合法 refs，不擅自选 latest。
4. 只按第1节 exact table选择 sandbox/approval；复制 canonical refs，返回第5节 exact output。不得根据 refs 数量/id/source、环境、Host能力或 effect class改变映射。

所有 object/array output fresh、detached、递归 frozen。Resolver 没有状态转换、current pointer或持久化。`strict` 不创建 ask rule，`auto` 不创建 allow rule，`dangerous` 不创建 bypass rule；最终 default/precedence仍完全属于 accepted evaluator与后续 hard-deny owner。

## 5. Contract

### CTR-ITEM-12-004

**Surface：** internal `permission-profile-v1` domain/resolver；exact exports为下列一个type alias、两个interfaces、`canonicalizePermissionProfileRequest`、`comparePermissionRuleSetRefs`与`resolvePermissionProfile`，不从`@prologue/sdk`或subpath公开。

**输入 / 输出：** closed schema-1 posture + dense `0..64` exact permission-rule-set refs；输出fixed two-axis projection及deduped/sorted exact refs。无owner/current/revision、rule body、decision、receipt、approval result或Host fact。

**稳定错误：** 只使用accepted `PolicyDomainError`：`POLICY_INPUT_INVALID/validation/retryable=false/recovery=none`，outer/array shape=`invalid_shape`，schema/posture/ref/bound=`invalid_value`；dependency/raw cause不穿透。无fallback profile、normal partial result或第二error owner。

**Mock / 消费方：** focused test和未来Mock直接运行production resolver；后续 permission/execution-profile composition消费同一 result。Mock不能自定义映射，external consumer不成为本WO source前置。

**版本：** input schema `1` / resolver `permission-profile-v1`。posture vocabulary/mapping、outer/output keys、64 bound、ref kind、dedupe/sort或error mapping变化均须Contract review。

```ts
import type { ExactRef } from "../../kernel/identity.js";
import type { ApprovalPolicy, SandboxMode } from "./policy.js";

export type SecurityPosture = "strict" | "auto" | "dangerous";

export interface PermissionProfileRequest {
  readonly schemaVersion: 1;
  readonly posture: SecurityPosture;
  readonly ruleSetRefs: readonly ExactRef<"permission-rule-set">[];
}

export interface ResolvedPermissionProfile {
  readonly schemaVersion: 1;
  readonly resolverVersion: "permission-profile-v1";
  readonly posture: SecurityPosture;
  readonly sandboxMode: SandboxMode;
  readonly approvalPolicy: ApprovalPolicy;
  readonly ruleSetRefs: readonly ExactRef<"permission-rule-set">[];
}

export function canonicalizePermissionProfileRequest(
  input: unknown,
): PermissionProfileRequest;

export function comparePermissionRuleSetRefs(
  left: ExactRef<"permission-rule-set">,
  right: ExactRef<"permission-rule-set">,
): -1 | 0 | 1;

export function resolvePermissionProfile(input: unknown): ResolvedPermissionProfile;
```

Request exact key顺序为 `schemaVersion,posture,ruleSetRefs`；result exact key顺序为 `schemaVersion,resolverVersion,posture,sandboxMode,approvalPolicy,ruleSetRefs`。Canonical request保留输入首次出现顺序但已detached/deep-frozen；resolver result必须dedupe/sort。Comparator也先accepted-validate两侧refs；invalid dependency input仍映射safe policy error。

## 6. 行为与边界

本任务同步、纯计算、无 durable/process-local mutable state、clock、random、locale、cache、registry、singleton、async、AbortSignal、timeout、retry、rollback、event或I/O。取消/超时不适用；失败前没有副作用，调用方可用同一 literal重跑。并发调用不共享objects；input ref顺序、object key顺序、caller mutation和调度不能改变 resolved output。

安全边界：unknown posture/ref fail closed；dangerous仍只是 `danger_full_access+never+refs` 数据，不声明 hard deny关闭、Host已支持或Effect获准；output/error不含rule body、path、argv、origin、owner、secret或dependency cause。本模块不读取 env/config/current profile，也不根据 missing rule refs静默降级。

禁止替代实现：第三 evaluator、`if strict then decision=ask`、profile name参与rule precedence、dangerous/default bypass、unknown→auto、latest/name-only ref、storage/input order、`localeCompare`、dereference/CRUD、public facade/barrel、PolicyReceipt/approval prompt、Host capability探测或复制Adeptify/qm posture代码。

## 7. 验收

### 7.1 Closed fixture and exact cases

`FX-ITEM-12-005` 是 hand-authored JSON，root exact keys/order固定为 `schemaVersion,fixtureId,resolverVersion,caseCount,mutantCount,cases,mutants`。Parser必须从`unknown`验证exact root/case/mutant keys、dense arrays、全部 literal/type/count；不能用`as Fixture`代替runtime parse，不能由production output生成/更新expected。

```ts
type FixtureJson = null | boolean | number | string |
  readonly FixtureJson[] | Readonly<{ [key: string]: FixtureJson }>;

type PermissionProfileCaseV1 =
  | Readonly<{
      caseId: string;
      category: "resolve";
      input: FixtureJson;
      expected: FixtureJson;
    }>
  | Readonly<{
      caseId: string;
      category: "invalid";
      input: FixtureJson;
      expectedCode: "POLICY_INPUT_INVALID";
      expectedReason: "invalid_shape" | "invalid_value";
    }>;

interface PermissionProfileFixtureV1 {
  readonly schemaVersion: 1;
  readonly fixtureId: "FX-ITEM-12-005";
  readonly resolverVersion: "permission-profile-v1";
  readonly caseCount: 10;
  readonly mutantCount: 6;
  readonly cases: readonly PermissionProfileCaseV1[];
  readonly mutants: readonly {
    readonly mutantId: string;
    readonly expectedKilled: true;
  }[];
}
```

10个case ID和顺序固定：

| 类别 | Case IDs | exact oracle |
|---|---|---|
| resolve 6 | `PROFILE-STRICT`、`PROFILE-AUTO`、`PROFILE-DANGEROUS`、`PROFILE-RULE-SORT`、`PROFILE-RULE-DEDUPE`、`PROFILE-EMPTY-RULES` | exact full result；三组映射、exact tuple sort、same exact ref collapse、same id different revision保留、fresh/deep-frozen |
| invalid 4 | `INV-PROFILE-OUTER-EXTRA`、`INV-PROFILE-POSTURE`、`INV-PROFILE-REF-KIND`、`INV-PROFILE-SPARSE` | exact expectedCode/reason；无partial/fallback result；dependency error不穿透 |

6个mutant ID和顺序固定：`M01-unknown-default-auto`、`M02-strict-writable`、`M03-auto-never`、`M04-dangerous-untrusted`、`M05-input-order`、`M06-drop-rule-refs`。Focused test必须把每个fixture `expectedKilled`与同名test-only behavioral mutant killer绑定并实际执行，证明`6/6` killed；mutant不能复制production resolver再加flag。

### 7.2 Focused assertions

- 正向：10/10 fixture exact output/error；strict/auto/dangerous、0/1/many refs、sort/dedupe与same-id revisions真实经过production resolver和comparator。
- 负向：outer extra/missing/symbol/accessor/null-prototype/Proxy、sparse refs、invalid schema/posture/kind/id/revision、65 refs均为accepted safe error；无fallback/partial result。
- 边界：refs `0/64/65`；64 identical exact refs collapse为1，64 unique保留，65在per-ref validator前拒绝。
- 确定性：原序/反序/key-order扰动/两次/`Promise.all`并发/caller mutation逐字段相同；comparator不用locale或storage order。
- 恢复：一次 invalid throw 后用同一 valid literal重跑成功，无cache/state/cleanup；异常不改变input。
- 安全：source/output无Admin/public/evaluator invocation、rule body、receipt、approval ledger、Host、env/time/random；dangerous输出不含authority/bypass claim。

### 7.3 Definition of Done

- [x] 只创建/修改第4.1节四个allowlist path；scoped diff无其他文件、无barrel/API Report、无debug/generated/evidence目录、无vendor import/copy。
- [x] production exact exports、closed input、mapping、64 bound、ref error mapping/dedupe/sort与第5节一致；output detached/deep-frozen。
- [x] `FX-ITEM-12-005`为hand-authored closed 10-case/6-mutant oracle；expected不是candidate生成，parser真实消费全部expected字段。
- [x] focused test `10/10` cases与`6/6` behavioral mutants通过；boundary/determinism/recovery/security assertions通过。
- [x] strict TypeScript、accepted predecessor/exact-ref regression与scoped diff gate通过；失败不能用skip、snapshot update、broad cast、放宽validator或修改accepted source处理。
- [x] 确认没有实现profile persistence/current、Admin/public、rule resolution/evaluator、PolicyReceipt/approval ledger、Host/hard-deny corpus/Mock。

### 7.4 Direct validation argv

`cwd=/Users/yijunwang/code/prologue`，环境至少`CI=1, NO_COLOR=1`，expected exit均`0`。argv是direct process argv，不经shell展开；timeout不是argv成员。

| ID | argv | timeout | proves |
|---|---|---:|---|
| VAL-ITEM-12-009 | `["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-12/p0/permission-profile.test.ts"]` | 180000ms | 10/10 profile matrix、6/6 mutants、mapping/bounds/determinism/recovery/security |
| VAL-ITEM-12-010 | `["node","node_modules/typescript/bin/tsc","--noEmit","--pretty","false","--noEmitOnError","--target","ES2024","--lib","ES2024,DOM,DOM.Iterable","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/kernel/identity.ts","packages/sdk/src/kernel/admin/exact-ref.ts","packages/sdk/src/policy/domain/policy.ts","packages/sdk/src/policy/domain/profile.ts","packages/sdk/src/policy/application/profile-resolver.ts","packages/sdk/test/item-12/p0/permission-profile.test.ts"]` | 120000ms | exact TS surface、NodeNext imports、readonly unions与fixture consumption |
| VAL-ITEM-12-011 | `["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-06/exact-ref.test.ts","packages/sdk/test/item-12/p0/policy-domain.test.ts","packages/sdk/test/item-12/p0/policy-evaluator.test.ts"]` | 240000ms | accepted ref/domain/evaluator owners无漂移；当前 ITEM-12 baselines `41/41 + 29/29` |
| VAL-ITEM-12-012 | `["git","diff","--check","--","packages/sdk/src/policy/domain/profile.ts","packages/sdk/src/policy/application/profile-resolver.ts","packages/sdk/test/fixtures/item-12/permission-profile.v1.json","packages/sdk/test/item-12/p0/permission-profile.test.ts"]` | 30000ms | exact four-file allowlist whitespace/diff健康 |

仓库当前没有配置可调用的lint script，本WO不新增linter或依赖。Public/API Report、Admin repository、ITEM-07/18 integration、Tauri/Rust/Mock parity由后续owner在对应WO运行，不是本任务完成前置。

## 8. 失败与恢复

本任务没有外部或durable副作用。任一validation失败只修复四个allowlist文件；同一问题两次有目的尝试仍不能解释、accepted source/signature漂移、需要改变三组mapping/新增posture、需要current/default/owner/receipt/storage/Host/evaluator、或需要vendor copy时立即停止并报告`contract_review_required`。

回滚是同一 domain+resolver+fixture+focused-test patch整体revert；不修改accepted predecessor或后续Item迁就失败。Invalid profile/ref不能静默fallback到auto或empty refs，因为这会扩权或隐藏snapshot corruption。

Handoff只报告：四个changed paths、10/10 case、6/6 mutant、四条direct gate结果、migration=`全新实现`、无vendor copy、无Admin/public/profile persistence/evaluator/approval ledger/Host claim、未决问题。不要生成artifact/evidence/checksum/manifest/full-tree snapshot，也不要修改roadmap或WO状态。

## 9. 开工顺序

1. 只读核对第3.1节 accepted source/tests；任何漂移先停止报告。
2. 只创建第4.1节四个allowlist path：先closed profile domain/comparator，再pure resolver，最后hand-authored fixture/focused tests。
3. 逐条运行第7.4节四个direct gate并对照第7.3节DoD；失败只在allowlist内修正，不扩大Contract。
4. 按第8节self-contained handoff；review accepted后由维护者把本WO改为`done`，执行者不触碰后续WO或roadmap。
