# WO-ITEM-12-004-A Permission Rule-set Canonical Definition Content Digest

> 本文件是本 Work Order 的唯一技术需求书。只实现canonical definition bytes/content digest owner收敛，不实现permission snapshot relation。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-12` / `ACT-ITEM-12-004-A` / `CTR-ITEM-12-006` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | `accepted`；focused 9/9、Admin 23/23、strict/owner/diff全绿；fresh Terra review Blocker/P1/P2=`0/0/0` |
| 前置 | WO-ITEM-12-004 `done/accepted` |
| 优先级 / Milestone | `P0` / `M3` |
| 迁移分类 | `全新实现`；可借鉴stable hash与closed canonical posture；vendor copy=`0` |

## 1. 功能与目标

把permission rule-set definition的唯一canonical serializer从Admin adapter私有函数移到domain owner，并导出两个non-public SDK internal函数：

```ts
export function canonicalPermissionRuleSetDefinitionBytes(input: unknown): Uint8Array;
export function digestPermissionRuleSetDefinition(input: unknown): `sha256:${string}`;
```

后续permission snapshot resolver因此能按ACT-004真正accepted definition content重算digest，而不是误用Admin snapshot fingerprint、`CanonicalAdminDefinition.definitionFingerprint`或create/replace operation digest。Admin registration必须删除自己的第二serializer并消费同一domain bytes owner，既有persisted bytes和行为不能漂移。

本WO只把WO-009 `BLOCK-12-009-05`的definition digest半边冻结成可实现切片。Rule-set active-reference transaction、`no-active` declaration替换、snapshot row+edges原子publication/crash recovery、ITEM-02修改、public API与permission snapshot实现均不在范围内；即使本WO完成，BLOCK-05 relation半边仍保持blocked。

## 2. 必要背景与系统边界

Current source的`canonicalizePermissionRuleSetDefinition`已从`policy/domain/rule-set.ts`导出并拥有closed validation、0..1024 bound、accepted child validation、exact duplicate collapse和code-unit sort，但它不提供bytes/digest。真正accepted serializer是`policy/admin-registration.ts`私有`definitionBytes`：UTF-8 prefix `prologue-permission-rule-set-definition-v1\0`加fixed-key compact JSON，并在262144-byte ceiling后供definition codec和operation digests消费。CTR-ITEM-12-011明确要求direct SHA-256 of these bytes作为rule-set content digest；Admin fingerprint DAG均含其他facts，不能替代。

明确非目标：修改canonical rule/value、Admin CRUD/CAS/delete/query、fixture、codec、active-reference transaction、AtomicStore/ITEM-02、permission snapshot、public facade、API Report或vendor。Domain函数同步、pure、无I/O/clock/cache/state；Admin继续是唯一I/O orchestrator。

## 3. 架构位置与调用链

```text
unknown definition
→ canonicalizePermissionRuleSetDefinition                     # accepted domain owner
→ canonicalPermissionRuleSetDefinitionBytes                   # 本WO唯一serializer owner
→ digestPermissionRuleSetDefinition = sha256Digest(bytes)     # 本WOdirect content identity

create/replace Admin
→ canonicalPermissionRuleSetDefinitionBytes                   # 删除adapter duplicate
→ accepted definition codec / operation-specific digest       # 既有prefix与wire不变

future WO-009 rule-set resolver
→ digestPermissionRuleSetDefinition                            # future consumer；本WO不实现
```

内部module export不是package public surface，不修改barrel或API Report。唯一生产者是domain serializer/digest；当前真实消费者是Admin definition codec与create/replace operation digest，future consumer是WO-009 rule-set exact resolver。

## 4. 技术逻辑

`canonicalPermissionRuleSetDefinitionBytes(input)`固定顺序：

1. 调用accepted `canonicalizePermissionRuleSetDefinition(input)`，不得复制validation、rule fingerprint、dedupe或sort算法。
2. 用fixed top-level keys `schemaVersion,ref,rules`组装compact JSON；`ref`固定keys `kind,id,revision`，`rules`直接使用accepted canonical child values。prefix与JSON之间无额外frame/分隔符。
3. UTF-8编码完整`prologue-permission-rule-set-definition-v1\0${json}`；bytes必须在`1..262144`，overlimit抛accepted `ADMIN_INPUT_INVALID`。
4. 每次返回fresh owned `Uint8Array`；重复、反序与caller mutation不得改变其他调用结果。

`digestPermissionRuleSetDefinition(input)`只调用上述bytes函数并返回accepted synchronous `sha256Digest(bytes)`；不得增加content-digest prefix、使用ITEM-05 JCS、Admin definition/snapshot helper、operation digest或caller fingerprint。Validation/collision/1025都沿accepted canonicalizer fail closed；1025必须在child read前拒绝，encoded bytes overlimit必须在`sha256Digest`前拒绝，失败不返回partial bytes/digest。

Admin删除私有`definitionBytes`、`DEFINITION_PREFIX`和重复`TEXT_ENCODER` serializer ownership；definition codec、create changed-fields、replace typed-payload和replace changed-fields全部消费domain bytes函数。它们自己的operation-specific prefixes保持exact，不能直接改用content digest。下列现有Contract全部不变：

- `canonicalizePermissionRuleSetDefinition`仍为export，signature/behavior不变；
- max rules `1024`、definition bytes `262144`；
- registration ID/version=`permission-rule-set-admin-v1/1`；
- definition/filter/summary schema与snapshot/stored-record codec IDs/version；
- create/replace prefixes、delete=`enabled/revoke_on_next_use`、no-active declaration；
- `FX-ITEM-12-006` exact 14 cases/8 mutants及existing admin test。

Content digest只绑定definition content。Focused test必须证明它不同于：(1) Admin definitionFingerprint；(2)含owner/state/timestamps的snapshot fingerprint；(3)create-fields、replace-payload、replace-fields operation digests。以上值即使shape合法也不得作为content digest oracle或WO-009 binding。

## 5. Contract

### CTR-ITEM-12-006

**Surface：** exact exports是`canonicalizePermissionRuleSetDefinition`、`canonicalPermissionRuleSetDefinitionBytes`、`digestPermissionRuleSetDefinition`；Admin factory surface不变。三者只从internal module可见。

**输入 / 输出：** 两个新函数都接`unknown`，先得到accepted `PermissionRuleSetDefinitionV1`；bytes函数返回fresh `Uint8Array`，digest函数返回lowercase `sha256:<64hex>`。无owner/time/state/relation/receipt。

**稳定错误：** shape、value、collision、1025与encoded overlimit都使用accepted `ADMIN_INPUT_INVALID/retry=never/recovery=fix_input`，无partial output、raw rule/path/argv/origin或dependency cause。Digest计算本身无新错误owner。

**Mock / 消费方：** 无Mock；focused test调用production函数并用Node crypto oracle。Admin是current consumer，WO-009是future consumer；二者不能反向改变bytes。

**版本：** definition schema/registration仍为`permission-rule-set-definition-v1` / `permission-rule-set-admin-v1`，registrationVersion仍`1`。Prefix、fixed keys/order、1024/262144 bounds、digest algorithm或error mapping改变均须Contract review；本WO不新增content-digest version字段。

### 5.1 写范围与禁止范围

Exact allowlist只有：

1. `packages/sdk/src/policy/domain/rule-set.ts`
2. `packages/sdk/src/policy/admin-registration.ts`
3. `packages/sdk/test/item-12/p0/permission-rule-set-digest.test.ts`

其余全部deny，尤其`permission-rule-set-admin.v1.json`、existing admin test、ITEM-06、ITEM-02、AtomicStore、no-active/reference transaction、permission snapshot source、public/barrel/API Report、scripts/config/lock、其他Item docs与vendor。不得改fixture count、codec IDs、1024/262144 bounds、declaration或registrationVersion，也不得为测试增加产品hook/dependency。

## 6. 行为与边界

新test不创建fixture。Oracle必须hand-code prefix、fixed-key JSON与Node `createHash("sha256")`，不能调用production bytes/digest、`sha256Digest`、candidate output生成expected或按case ID分派。

- empty definition和1024个same-exact duplicates：bytes/digest与oracle exact相等，1024项collapse后与single rule identity相同；两次调用、caller mutation与并发稳定，bytes为fresh对象。
- 少量valid unique rules的原序/反序得到相同canonical sort/bytes/digest；same id不同exact fact=`ADMIN_INPUT_INVALID`且无digest。
- 1025 rules在任一hostile child read前拒绝；1024个valid long unique rules构成的encoded `>262144` definition在hash前拒绝；两者无Clock/Store/Admin mutation。
- representative definition的content digest与三类non-content digest DAG全部不同；direct digest只等于Node SHA-256(canonical definition bytes)。
- Admin仍使用same bytes：new test以legacy hand-coded oracle核对representative empty/non-empty definition，existing 14/8 admin focused test逐字段/call-count全绿；source不再保留第二serializer/prefix owner。
- Empty/1024 same-exact collapse、small unique sort、failure后valid重跑与`Promise.all`均deterministic；输出无authority/current/relation含义。

并发、crash、恢复、rollback为N/A：本WO新增函数pure且不写state；Admin的CAS/replay/restart继续由accepted WO-004/ITEM-06拥有并由原test回归。Security重点是closed input、pre-hash size fence、无raw dependency error与无public export。

## 7. 验收

### 7.1 Definition of Done

- [x] Exact三文件且只有三文件改变；无fixture、public、ITEM-06/02、relation或vendor变更。
- [x] Domain成为唯一definition bytes owner并导出exact两函数；Admin私有serializer删除且消费该owner。
- [x] Prefix/fixed-key bytes、direct SHA-256、fresh bytes、empty/1024 same-exact collapse、small unique sort/collision与1025/262144 pre-hash fence符合§4。
- [x] Independent Node crypto/hand-coded oracle覆盖§6；content digest与definition/snapshot/operation digest DAG全部区分。
- [x] Existing Admin 14/14 cases、8/8 mutants、codec/registration/no-active/delete行为与bytes不漂移。
- [x] §7五条direct gate全exit 0；fresh scoped reviewer无Blocker/P1。
- [x] Handoff明确只关闭WO-009 BLOCK-05 digest半边，relation transaction半边仍blocked；migration=`全新实现`、vendor copy=`0`。

### 7.2 Direct validation argv

`cwd=/Users/yijunwang/code/prologue`，环境至少`CI=1, NO_COLOR=1`，expected exit均`0`；argv是direct process argv，timeout不是argv成员。

| ID | argv | timeout | proves |
|---|---|---:|---|
| `VAL-ITEM-12-034` | `["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-12/p0/permission-rule-set-digest.test.ts"]` | 180000ms | independent bytes/digest oracle、bounds、collision与fingerprint distinction |
| `VAL-ITEM-12-035` | `["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-12/p0/permission-rule-set-admin.test.ts"]` | 240000ms | unchanged 14/14 + 8/8 Admin behavior/replay/restart |
| `VAL-ITEM-12-036` | `["node","node_modules/typescript/bin/tsc","--noEmit","--pretty","false","--noEmitOnError","--target","ES2024","--lib","ES2024,DOM,DOM.Iterable","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/policy/domain/rule-set.ts","packages/sdk/src/policy/admin-registration.ts","packages/sdk/test/item-12/p0/permission-rule-set-digest.test.ts"]` | 180000ms | exact internal exports、Admin consumption与test surface |
| `VAL-ITEM-12-037` | `["node","-e","const fs=require('node:fs');const d=fs.readFileSync('packages/sdk/src/policy/domain/rule-set.ts','utf8');const a=fs.readFileSync('packages/sdk/src/policy/admin-registration.ts','utf8');const uses=(a.match(/canonicalPermissionRuleSetDefinitionBytes/g)||[]).length;if(!d.includes('export function canonicalPermissionRuleSetDefinitionBytes')||!d.includes('export function digestPermissionRuleSetDefinition')||uses<4||a.includes('function definitionBytes(')||a.includes('const DEFINITION_PREFIX'))process.exit(1)"]` | 30000ms | domain sole serializer export、Admin consumption/duplicate removal |
| `VAL-ITEM-12-038` | `["git","diff","--check","--","packages/sdk/src/policy/domain/rule-set.ts","packages/sdk/src/policy/admin-registration.ts","packages/sdk/test/item-12/p0/permission-rule-set-digest.test.ts"]` | 30000ms | exact三文件diff健康 |

## 8. 失败与恢复

任一invalid/overlimit在pure call内结束；失败后valid重跑必须得到原bytes/digest。若实现需要改变accepted canonical value、codec/fixture/no-active topology、public export、ITEM-02或relation transaction，立即停止并回到Contract review，不用兼容serializer或临时digest绕过。

## 9. 开工顺序

1. Fresh实现Agent只读本WO、CTR-ITEM-12-006、exact两份source与existing admin test；确认WO-004仍accepted且exact三文件无重叠writer。
2. 先移动serializer并写direct digest，再让Admin消费domain bytes，最后写independent oracle；不触碰deny paths。
3. 按§7.2顺序运行五门；失败只在exact三文件内修正。若需要改public、fixture、ITEM-06/02或relation，停止并`contract_review`。
4. Handoff只报告三条changed paths、五门结果、existing 14/8 regression、fingerprint distinction、migration/vendor以及BLOCK-05剩余relation blocker；不更新README/plan/contract/behavior/roadmap，不提交，不生成artifact/evidence/checksum/manifest。
