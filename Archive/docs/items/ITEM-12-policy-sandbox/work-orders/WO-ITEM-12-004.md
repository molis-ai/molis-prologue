# WO-ITEM-12-004 Immutable Permission Rule-set Admin Registration

> 本文件是本 Work Order 的唯一技术需求书。Exact四文件已实现并通过独立最终验收。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-12` / `ACT-ITEM-12-004` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | `accepted`；focused 23/23、strict、accepted owner regression 264/264、exact4 diff均通过 |
| 优先级 / Milestone | `P0` / `M2` |
| Contract / fixture | `permission-rule-set-admin-v1` / `FX-ITEM-12-006` |
| 迁移分类 | `全新实现`；Adeptify只提供raw in-memory permission checker/composite，无typed rule-set CRUD/CAS/owner/exact-ref persistence；不复制vendor代码 |

## 1. 功能与目标

本任务交付一个internal、Runtime-owner-derived的permission rule-set Admin registration。一个durable Admin row就是一个完整、不可变的`ExactRef<"permission-rule-set">` revision；create/replace/remove/get/list全部复用accepted ITEM-06 mutation/query/delete primitives。

用户结果是后续profile/rule resolver可按exact rule-set ref读取同一组frozen rules，不会因为成员逐条增删而让旧exact ref改变含义。List只返回安全摘要；full rules只从internal exact get返回。本任务不提供public API，也不执行policy evaluation。

### 1.1 Adeptify窄调研结论

Grok CLI在Adeptify repository完成多轮只读路径/关键词检索后因交互UI持续扩展而被终止；随后用`rg`定点验证`adeptify-next/client-core/ts/tool/permission.ts`及其test。现有能力是raw `Record<string, unknown>` checker chain、dangerous-command regex、path allow check与exception→deny；没有rule-set snapshot、owner isolation、CAS/idempotency、stable query或tombstone。

因此不是直接迁移、部分迁移或适配复用；classification=`全新实现`。只借鉴“deny优先、checker异常fail closed”的行为方向，不能复制其raw command/path、error text、alwaysAllow bypass、array order或源码。

## 2. 必要背景与系统边界

WO-001已冻结`PermissionRuleSnapshot`及其fingerprint；WO-002已冻结只消费完整rules数组的pure evaluator；WO-003已冻结profile只携带exact `permission-rule-set` refs且不dereference。若把一个set的rules拆成独立mutable rows后仍复用同一set ref，add/remove会改变旧exact ref的事实，违反ExactRef与snapshot immutability。因此本WO必须使用single-row aggregate；每次成员变化都生成set revision+1。

本WO处于domain-owned Admin adapter/application boundary：ITEM-12拥有rule-set definition/codec/registration，ITEM-06拥有generic mutation/query/delete/no-active-reference algorithms，ITEM-02/Host拥有AtomicStore/Clock durability，Runtime composition唯一注入OwnerScope。不存在第二repository、raw Store出口或public owner字段。

明确非目标：逐rule mutable repository、permission profile CRUD/current/default、Character/Start/parent precedence、public `runtime.permissions`、draft→rule fingerprint constructor、trusted public source/hard assignment、rule-set refs resolution/flattening、`evaluatePolicy`调用、decision/explanation、PolicyReceipt、approval grant/ledger、Effect/dispatch、Host sandbox、hard-deny corpus、Mock facade、API Report与UI。

## 3. 架构位置与调用链

```text
Runtime composition (verified RuntimeIdentity → OwnerScope)       # external accepted owner
→ createPermissionRuleSetAdminRegistration(owner, store, clock)   # 本WO
  → canonicalizePermissionRuleSetDefinition                       # 本WO
    → canonicalizePermissionRuleSnapshot × 0..1024                # accepted WO-001
  → createAdminMutationLedger / createAdminMutationService        # accepted ITEM-06
  → createAdminDeleteService / no-active-reference adapter        # accepted ITEM-06
  → createAdminQueryService                                       # accepted ITEM-06
  → AtomicStorePort / ClockPort                                   # accepted ITEM-02 Host boundary
→ PermissionRuleSetSnapshotV1 or bounded summary/page             # 本WO

future internal rule resolver                                     # later owner, not invoked here
→ exact admin.get(permission-rule-set ref)
→ accepted evaluatePolicy(rules)                                  # later composition only
```

Domain rule-set canonicalization同步且无I/O。Registration是唯一I/O orchestrator，但只经typed ITEM-06 services访问Store/Clock；它不持有cache/current pointer、不会直接签发cursor或重写Admin ledger结果。Public facade不能deep-import本模块。

## 4. 技术逻辑

### 4.1 Exact write allowlist

仅允许创建以下四个path：

1. `packages/sdk/src/policy/domain/rule-set.ts`
2. `packages/sdk/src/policy/admin-registration.ts`
3. `packages/sdk/test/fixtures/item-12/permission-rule-set-admin.v1.json`
4. `packages/sdk/test/item-12/p0/permission-rule-set-admin.test.ts`

其余全部deny，尤其accepted WO-001/002/003 source/tests/fixtures、ITEM-06 Kernel、`packages/sdk/src/public/**`、barrel/exports/API Report、profile current/repository、approval/receipt/ledger、Effect、Host/Tauri/Rust、hard-deny、Mock、scripts/config/package/lock、其他Item/docs与vendor/reference。不得用directory glob扩大写入。

### 4.2 Fixed control order

`canonicalizePermissionRuleSetDefinition(input)`必须依次：

1. closed-read exact outer keys `schemaVersion,ref,rules`，拒绝extra/missing/symbol/inherited/accessor/class/null-prototype/hostile Proxy；验证schema 1与accepted exact set ref。
2. 验证`rules`为dense plain array且长度`0..1024`；1025必须在读取/验证任一child前拒绝。
3. 每项调用accepted `canonicalizePermissionRuleSnapshot`；catch dependency/raw error并统一为safe `ADMIN_INPUT_INVALID`，不得复制或重算WO-001 fingerprint grammar。
4. 每项`ruleSetRef`必须exact等于definition `ref`，每个rule ref revision必须等于set revision；same exact ref+fingerprint collapse，same id不同exact fact拒绝。
5. 按rule ref `id` JavaScript code-unit升序排序；不得用input/storage/locale order。返回fresh、detached、recursive-frozen definition。

Registration固定顺序：

- `create`：closed input→canonical definition→要求set revision 1→以set id创建ITEM-06 canonical definition→generic mutation create→project/verify full snapshot。
- `replace`：closed input→validate current ref/expectedRevision→canonical replacement→要求same id、replacement revision=`expectedRevision+1`→generic update/CAS→project full snapshot。不能patch current in place。
- `remove`：closed input→generic delete，registration-fixed capability=`enabled`、policy=`revoke_on_next_use`；产生typed tombstone，不physical/null delete。
- `get`：accepted exact query get→验证Admin snapshot ref/value ref/children再次对齐→full immutable projection。
- `list`：固定empty filter schema 1→generic one-window query→只project `schemaVersion,ref,ruleCount,fingerprint,updatedAtMs`；limit/cursor沿用accepted ITEM-06 contract，不读取rule body。

Definition canonical bytes固定为UTF-8 `prologue-permission-rule-set-definition-v1\0` + fixed-key compact JSON；top keys exact为`schemaVersion,ref,rules`，rules已canonical sorted且nested value来自accepted WO-001 output。Changed-fields/typed-payload digest使用本aggregate canonical bytes与operation-specific prefix；不能用candidate output、storage bytes iteration或Adeptify grammar生成。

Registration constants exact为：definition codec schema=`permission-rule-set-definition-v1`、max canonical definition bytes=`262144`；query filter schema=`permission-rule-set-filter-v1`、max filter bytes=`64`；summary schema=`permission-rule-set-summary-v1`、max summary bytes=`1024`；stable sort fields=`["id","revision"]`。Filter唯一canonical value为`{"schemaVersion":1}`。Create changed-fields、replace typed-payload、replace changed-fields prefixes依次为`prologue-permission-rule-set-create-fields-v1\0`、`prologue-permission-rule-set-replace-payload-v1\0`、`prologue-permission-rule-set-replace-fields-v1\0`，各自只hash prefix+canonical definition bytes。Codec ID/version为`admin-snapshot-permission-rule-set/1`与`admin-stored-record-permission-rule-set/1`；不得接受alternate ID或best-effort decode。

### 4.3 精确前置与owner acceptance

已满足source prerequisites：

- WO-ITEM-12-001/002/003均`done/accepted`，exact production source与focused tests current。
- WO-ITEM-06-001/002/002-A/002-B/003/003-A/004均`done/accepted`；generic exact-ref、snapshot、mutation ledger/service、query、delete与no-active-reference source current。
- ITEM-02 accepted `OwnerScope`、AtomicStore/Clock/Runtime error owners current。

External owner decision已由`WO-ITEM-06-008-A`以docs-only correction `ready/done/accepted`关闭：14-row topology中的ITEM-12行是single-row aggregate `permission-rule-set`，future registration path=`packages/sdk/src/policy/admin-registration.ts`，delete固定`enabled/revoke_on_next_use`，current `activeReferenceCreatePaths="none"` eligibility由`CTR-ITEM-12-006`支撑。Generic Kernel source与ACT-008 shared matrix文件都不修改。

本WO因此`ready/ready`。唯一产品写owner仍是第4.1节exact四文件；ITEM-06 correction没有runtime source allowlist，未来ACT-008 conformance factory/matrix不反向成为本core registration前置。不得以逐rule rows、raw AtomicStore、kind alias或第二writer绕过。

## 5. Contract

### CTR-ITEM-12-006

**Surface：** internal `permission-rule-set-admin-v1`；exact exports为`PermissionRuleSetDefinitionV1`、`PermissionRuleSetSnapshotV1`、`PermissionRuleSetSummaryV1`、`PermissionRuleSetAdminPort`及`canonicalizePermissionRuleSetDefinition`、`projectPermissionRuleSetSnapshot`、`createPermissionRuleSetAdminRegistration`。无public/barrel export。

**输入 / 输出：** closed create/replace/remove/get/list；definition dense `0..1024` accepted rules；single aggregate revision、child exact alignment、same exact collapse/same id collision、code-unit canonical ordering；get full，list safe summary。

**稳定错误：** caller/domain validation=`ADMIN_INPUT_INVALID/retry=never/recovery=fix_input`；generic resource/idempotency/CAS/tombstone errors与Store/Clock Runtime errors保持accepted owner。Normal delete返回receipt；无Policy error、partial result、raw cause/value或第二error owner。

**Mock / 消费方：** focused fixture通过production registration + deterministic AtomicStore/Clock；future internal rule resolver exact-get full set。Public facade、profile current、approval/Host不成为source前置，Mock不得自定义aggregate/CAS语义。

**版本：** definition schema `1`、registration version `1`、registration ID `permission-rule-set-admin-v1`。Kind/bounds/ref alignment/order/canonical bytes/delete policy/summary/error mapping变化均须Contract review。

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

export function canonicalizePermissionRuleSetDefinition(
  input: unknown,
): PermissionRuleSetDefinitionV1;

export function projectPermissionRuleSetSnapshot(
  input: AdminSnapshot<"permission-rule-set", PermissionRuleSetDefinitionV1>,
): PermissionRuleSetSnapshotV1;

export function createPermissionRuleSetAdminRegistration(input: Readonly<{
  owner: OwnerScope;
  store: AtomicStorePort;
  clock: ClockPort;
}>): PermissionRuleSetAdminPort;
```

### 5.1 Owner、state与delete declaration

`owner`仅出现在registration factory options，由Runtime verified identity派生；任何operation/definition/filter/public shape都不含owner。Live state固定`active`；本WO不实现disable/current。Registration固定`PERMISSION_RULE_SET_NO_ACTIVE_REFERENCE_DECLARATION={schemaVersion:1,kind:"permission-rule-set",registrationVersion:1,contractId:"CTR-ITEM-12-006",activeReferenceCreatePaths:"none"}`，且只在第4.3节external acceptance后可用。

当前没有durable profile/rule-set reference create path；ephemeral evaluator/profile input不是Admin active relation。未来一旦profile/Character/Runtime persistence创建active refs，必须在激活前替换no-active adapter为同一domain transaction owner，不能继续count=0。

## 6. 行为与边界

Domain canonicalizer无I/O/clock/random/locale/cache。Registration的durable state、linearization、idempotency、query cursor与recovery完全归accepted ITEM-06/Host；本WO不创建Map cache、mutex、last receipt、cursor parser或second ledger。

Create/replace/remove成功只产生generic Admin commit与receipt；失败前后不得产生partial set。两个replace同expected revision只有一个成功；loser保持accepted `REVISION_CONFLICT`。Same idempotency key+same fingerprint replay byte-equivalent original；same key+different input=`IDEMPOTENCY_CONFLICT`。Response loss/restart后重试只读durable ledger并恢复原receipt，不重算Clock/definition或提交新revision。

安全边界：full get是internal data，可含canonical target pattern；list/error/log不得含rule body、path segment、argv、origin selector、owner、secret或dependency cause。Accepted rule validator仍唯一决定managed hard legality；本WO不赋予public caller构造`source=managed/hard=true`的入口，也不声称一个valid rule已获准执行。Remove/tombstone不改写已dispatch effect truth，approval/receipt/reconciliation仍归ITEM-10与later composition。

取消/timeout没有本地state machine：Store/Clock reject按accepted owner传播；caller只按retry/recovery重试原idempotency key。Rollback不适用于已commit revision；纠正通过new replace key/revision。Corrupt stored snapshot/ref/value alignment必须fail closed为accepted Runtime storage corruption，不猜测或重建latest。

## 7. 验收

### 7.1 Closed fixture

`FX-ITEM-12-006`为hand-authored JSON；root exact keys/order固定为`schemaVersion,fixtureId,registrationVersion,caseCount,mutantCount,cases,mutants`，literal为`1,"FX-ITEM-12-006","permission-rule-set-admin-v1",14,8`。Parser必须从`unknown`验证exact keys、dense arrays、case/mutant IDs/order、全部literal/type/count；不能`as Fixture`代替runtime parse，expected不能由production output生成。

```ts
type FixtureJson = null | boolean | number | string |
  readonly FixtureJson[] | Readonly<{ [key: string]: FixtureJson }>;

type PermissionRuleSetAdminCaseV1 =
  | Readonly<{
      caseId: string;
      category: "behavior";
      input: FixtureJson;
      expected: FixtureJson;
    }>
  | Readonly<{
      caseId: string;
      category: "invalid";
      input: FixtureJson;
      expectedCode: "ADMIN_INPUT_INVALID";
    }>;
```

14个case ID和顺序固定：

| 类别 | Case IDs | exact oracle |
|---|---|---|
| behavior 8 | `ADMIN-CREATE-GET`、`ADMIN-REPLACE`、`ADMIN-REMOVE`、`ADMIN-LIST-CURSOR`、`ADMIN-CREATE-REPLAY`、`ADMIN-RESTART-REPLAY`、`ADMIN-UPDATE-RACE`、`ADMIN-EMPTY-SET` | exact snapshot/summary/delete/error、revision、call counts与detached/frozen facts |
| invalid 6 | `INV-OUTER-EXTRA`、`INV-SET-REVISION`、`INV-CHILD-SET-REF`、`INV-CHILD-RULE-REVISION`、`INV-DUPLICATE-RULE-ID`、`INV-RULE-FINGERPRINT` | exact `ADMIN_INPUT_INVALID`；Clock/ledger/Store mutation 0；raw/dependency error不穿透 |

8个mutant ID和顺序固定：`M01-mutable-same-set-revision`、`M02-child-revision-not-bumped`、`M03-skip-accepted-rule-validation`、`M04-accept-same-id-different-fact`、`M05-input-order-output`、`M06-update-last-write-wins`、`M07-replay-reruns-clock`、`M08-delete-physical-row`。每个row含`expectedKilled:true`，focused test必须绑定同名test-only behavioral killer并实际证明8/8；不能复制production registration再加flag。

### 7.2 Focused assertions

- 正向：14/14 fixture rows的所有input/expected/code真实消费；create/get、replace、remove、list/cursor、empty set均走production registration。
- 负向：outer/definition/rules/ref/rule hostile shapes、bad accepted rule fingerprint、set/child ref drift、same id不同exact fact、wrong create/update revision、invalid key/limit/cursor统一closed owner error；effect count exact。
- 边界：rules `0/1024/1025`；1024 same exact accepted rules collapse为1，1025在child validator/Clock/Store前拒绝；definition/filter/summary canonical byte ceilings沿registration常量验证。
- 确定性：rules原序/反序、object key order、重复调用、caller mutation、`Promise.all`逐字段相同；code-unit ordering不依赖locale/storage。
- 并发/恢复：same-key replay、A→B→A conflict、response loss+new composition、two replace same expected revision；one winner/no LWW/no duplicate Clock/commit。
- 安全：source scan与runtime output证明无public/profile/evaluator/decision/explain/approval/receipt/Host imports或authority claim；summary/error不含raw rule pattern。
- 回归：accepted ITEM-06 mutation/query/delete与ITEM-12 WO-001～003 gates不漂移。

### 7.3 Definition of Done

- [x] 第4.3节ITEM-06 WO-008-A owner Contract correction已`done/accepted`，README execution status已投影为`ready`。
- [x] 只创建第4.1节exact四文件；无accepted source、public/barrel/API Report、Host/Rust、debug/generated/evidence/vendor改动。
- [x] production exact exports/types、aggregate canonical bytes、0..1024 bound、ref alignment/dedupe/collision/order、Admin composition与CTR-ITEM-12-006逐项一致。
- [x] `FX-ITEM-12-006`为hand-authored closed 14-case/8-mutant oracle；parser与tests真实消费全部expected字段，14/14 + 8/8通过。
- [x] owner只在factory composition输入；single-row CAS/idempotency/query/delete/no-active semantics全部来自accepted ITEM-06，无raw Store/second writer。
- [x] output detached/deep-frozen；error/summary redaction与source boundary通过；无profile current/public/evaluate/approval/Host越界。
- [x] 四条direct gate全部exit 0，无skip/snapshot update/broad cast/validator放宽或accepted source修改。

### 7.4 Direct validation argv

`cwd=/Users/yijunwang/code/prologue`，环境至少`CI=1, NO_COLOR=1`，expected exit均`0`。argv为direct process argv，不经shell展开；timeout不是argv成员。

| ID | argv | timeout | proves |
|---|---|---:|---|
| VAL-ITEM-12-013 | `["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-12/p0/permission-rule-set-admin.test.ts"]` | 240000ms | 14/14 cases、8/8 mutants、aggregate/CAS/replay/restart/security |
| VAL-ITEM-12-014 | `["node","node_modules/typescript/bin/tsc","--noEmit","--pretty","false","--noEmitOnError","--target","ES2024","--lib","ES2024,DOM,DOM.Iterable","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/policy/domain/rule-set.ts","packages/sdk/src/policy/admin-registration.ts","packages/sdk/test/item-12/p0/permission-rule-set-admin.test.ts"]` | 180000ms | exact TS surface、transitive accepted seams、fixture consumption |
| VAL-ITEM-12-015 | `["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-06/exact-ref.test.ts","packages/sdk/test/item-06/mutation-service.test.ts","packages/sdk/test/item-06/query-cursor.test.ts","packages/sdk/test/item-06/delete-policy.test.ts","packages/sdk/test/item-12/p0/policy-domain.test.ts","packages/sdk/test/item-12/p0/policy-evaluator.test.ts","packages/sdk/test/item-12/p0/permission-profile.test.ts"]` | 360000ms | accepted Admin owners与WO-001～003无漂移 |
| VAL-ITEM-12-016 | `["git","diff","--check","--","packages/sdk/src/policy/domain/rule-set.ts","packages/sdk/src/policy/admin-registration.ts","packages/sdk/test/fixtures/item-12/permission-rule-set-admin.v1.json","packages/sdk/test/item-12/p0/permission-rule-set-admin.test.ts"]` | 30000ms | exact four-file allowlist whitespace/diff健康 |

仓库没有可调用lint script，本WO不新增linter或依赖。ITEM-06 domain matrix/conformance aggregation、public/API Report、real Host与approval integration由各自owner后续运行，不是本focused source gate。

## 8. 失败与恢复

Owner blocker已解除；实现只在exact四文件内进行。Validation/domain failure在Clock/Store前结束；generic prepared/commit/replay、cursor consumption、Store/Clock error mapping完全沿用accepted ITEM-06，不能在本模块捕获后猜测成功或自动换key。

Crash before commit无resource revision；commit后response丢失用same key恢复原receipt；unknown/corrupt durable fact保持Runtime owner fail closed。Remove生成tombstone且下一次未dispatch use按`revoke_on_next_use`拒绝；已dispatch effect不回滚。Source patch失败只回退本WO exact四文件，不修改generic Kernel或已accepted domain。

## 9. 开工顺序

1. ITEM-06 WO-008-A aggregate topology已accepted；不需再等待ACT-008 matrix或其他consumer。
2. 合格Runtime只读本WO与其列明accepted imports，严格创建四个allowlist path；先实现domain aggregate/codec，再registration，再hand-authored fixture/test。
3. 逐条运行第7.4节四个direct gates并对照DoD；失败只在allowlist内修正，若需要public、profile current、accepted rule grammar、ITEM-06 Kernel或Host改变则停止并`contract_review`。
4. Handoff只报告四个changed paths、14/14 case、8/8 mutant、四条gate、migration=`全新实现`、无vendor copy、无public/evaluator/approval/Host越界及未决问题；不要生成artifact/evidence/checksum/manifest或模型绑定。
