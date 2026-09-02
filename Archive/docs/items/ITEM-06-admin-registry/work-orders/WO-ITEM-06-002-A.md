# WO-ITEM-06-002-A 技术任务书

> 这是 accepted WO-ITEM-06-002 的窄兼容修正：只打开 registration-owned definition→live snapshot state 投影 seam。它不重做 command、ledger、stored-record、Clock 或 Store 语义，也不授权任何领域绕过自己的 reducer。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-06` / `ACT-ITEM-06-002-A` |
| Design anchor / revision | `admin-mutation-registration-state-projection-v1` / `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 唯一前置 | `WO-ITEM-06-002` 已 `done/accepted` |

**实现验收：** 本任务已更新为`ready / done`。exact两文件correction已通过focused Vitest 17/17、direct strict TypeScript与scoped diff-check；最终只读复验确认optional descriptor闭合、create/update先经immutable boundary取得detached/deep-frozen definition、projected state闭集、ledger-first、prepared/terminal replay projection=0及legacy fixture literal bytes均符合Contract。CASE-15覆盖forged create definition与update extra/accessor/forged definition，均在projection/Clock/ledger commit前以fresh nonterminal `CONTRACT_MISMATCH`关闭。未决项为无。

## 1. 功能与目标

修正 accepted `createAdminMutationService` 原有两个 hardcode：create 总写 `state="active"`，update 总保留 `currentSnapshot.state`。这会让拥有阶段化 definition 的 registration 无法表达“新 definition 已不可用”或“新 definition 已恢复可用”，并直接阻塞 CTR-ITEM-03-002 的 Credential `provisioning/rotation_pending/deletion_pending/reauth_required → disabled` 与 `ready/cleanup_pending → active` 映射。

本任务只增加一个 factory-fixed、registration-owned、同步纯投影：

- registration从**完整 canonical next definition**唯一派生`active|disabled`；
- ITEM-06验证 descriptor 与返回值的closed shape，并把结果交给原`createImmutableAdminSnapshot`；
- projected state随原snapshot/stored-record进入同一个prepared intent、resource CAS和terminal receipt；
- public method、App command、command preimage、ledger schema、stored-record schema与fixture v1 literal bytes不变。

没有投影的既有registration保持原语义：create=`active`，update=保留current state。这是兼容默认，不允许需要阶段映射的领域依赖默认分支。

## 2. 必要背景与系统边界

- ITEM-06仍是snapshot state闭集、mutation编排、prepared intent与shared ledger的唯一owner。
- domain registration仍是definition schema、reducer和definition→state映射的唯一owner；mapping改变必须同步review其Contract与`registrationVersion`。
- App/application input不得出现`state`、projection、owner、Store或ledger override。projection只在`createAdminMutationService`构造时注入并被concrete registration封装。
- 不新增command字段、第二fingerprint、第二ledger、second Store/repository、state cache、Map、mutex、query或freeze owner。
- 不修改`commands.ts`、`snapshot.ts`、`stored-record.ts`、任何delete/query/freeze/conformance source、package export、API Report或domain product文件。

## 3. 架构位置与调用链

```text
concrete domain registration
  └─ createAdminMutationService({ ..., stateProjection })
      ├─ public create/update command（无 state/projection 字段）
      ├─ shared AdminMutationLedger.execute（先 replay/recover）
      ├─ current resource / domain reducer
      ├─ projectState(canonical next definition.value)
      ├─ Clock → immutable live snapshot / prepared intent
      └─ same AtomicStore CAS → same terminal receipt
```

### 3.1 Internal surface

`mutation-service.ts` 增加以下internal-only type与optional factory field；不从public package entrypoint重导出：

```ts
export interface AdminMutationStateProjection<T> {
  readonly projectState: (
    definition: Readonly<T>,
  ) => AdminSnapshot<string, unknown>["state"];
}

export function createAdminMutationService<K extends string, T>(options: Readonly<{
  owner: OwnerScope;
  resourceKind: K;
  deletePolicy: DeletePolicy;
  ledger: AdminMutationLedger;
  store: AtomicStorePort;
  clock: ClockPort;
  storedRecordCodec: CanonicalStoreCodec<AdminStoredRecord<K, T>>;
  stateProjection?: AdminMutationStateProjection<T>;
}>): AdminMutationService<K, T>;
```

实际source可把返回类型写成等价的`"active" | "disabled"`，但不得扩为string、Promise、unknown bag或`tombstoned`。factory options上的optional `stateProjection`只认own property：own property完全absent（即使原型链存在同名属性也不消费）表示兼容默认；present时必须是own enumerable data property且value为descriptor，own accessor/显式`undefined`均malformed。descriptor own enumerable data keys必须恰好为`projectState`；prototype exact为`Object.prototype`，无extra/symbol/inherited/accessor/显式`undefined`，value必须callable。factory只读取并捕获该function一次，之后不重读可变descriptor属性、不读取function name/prototype/properties，也不bind caller `this`。

descriptor malformed在factory validation返回`ADMIN_INPUT_INVALID`，所有Store/Clock/ledger call为0。callback throw、Promise、`"tombstoned"`、其他string/object/null/undefined或任意非exact enum返回值均为fresh nonterminal `CONTRACT_MISMATCH`；不能投影为业务error或写shared ledger rejected row。

## 4. 技术逻辑

### 4.1 Create

顺序固定为：

1. existing closed method/command validation；
2. shared ledger first：terminal replay或prepared recovery均直接消费durable bytes，projection call=0；
3. ledger absent才读current resource；existing live/tombstone先按原business verdict terminalize，projection call=0；
4. resource absent且descriptor存在时，先通过accepted immutable definition/snapshot boundary验证并复制canonical create definition；malformed brand/value graph/accessor/proxy在projection前关闭，projection call=0；再exact调用`projectState(validatedDefinitionValue)`一次并验证返回`active|disabled`；descriptor缺省则取兼容默认`active`；
5. 只有合法state之后才调用Clock一次，再构造snapshot/live record/intent并CAS prepared；
6. apply、resource CAS、ledger finalize完全复用accepted WO-002。

projection contract failure发生在resource get之后、Clock之前：resource get=1，projection=1，Clock/resource commit/ledger commit=0，ledger保持absent。

### 4.2 Update

顺序固定为：

1. existing validation与ledger first；
2. ledger absent才读exact current live record；not-found/tombstone/stale/revision exhaustion先结束，`prepareNextDefinition`与projection均为0；
3. exact base只调用`prepareNextDefinition(currentSnapshot)`一次；rejected verdict沿原phase allowlist处理，projection=0；
4. ready结果必须是原closed `{outcome:"ready",definition}`，且definition先通过accepted immutable definition/snapshot boundary验证、复制；malformed ready shape/brand/value graph/accessor/proxy在projection前关闭，projection call=0；然后descriptor存在时exact调用`projectState(validatedNextDefinitionValue)`一次并验证返回；descriptor缺省则保留`currentSnapshot.state`；
5. 只有合法state之后才调用Clock一次；新snapshot必须使用projected state，不得继续无条件复制current state；
6. projected state随snapshot canonical bytes进入原stored-record digest、Store input fingerprint、prepared intent、receipt与ledger；prepared recovery/replay永不重跑reducer或projection。

generic service只验证闭集，不决定领域phase transition。`active→disabled`、`disabled→active`、同态更新都可由domain reducer产生完整next definition后投影；不能让App单独提交state来绕过reducer。

### 4.3 Determinism、fingerprint与版本

projection必须是registration-fixed、同步、无I/O且只依赖完整canonical definition。callback只接收accepted boundary产生的detached/deep-frozen validated value，永不接收raw App/reducer/adapter object；为满足Clock前失败，implementation可在本文件用原snapshot constructor形成不持久化的validation copy，其临时fingerprint不得进入intent/receipt或成为第二truth。state不是独立command input，因此command/ledger preimage不增加字段：create的definition fingerprint、update的typed patch fingerprint + exact base revision与domain reducer共同绑定next definition，projected state再由该definition唯一决定。state已进入snapshot fingerprint、stored-record bytes、resource commit fingerprint、intent与receipt，不需要第二digest或cache。

projection mapping、definition/state关系或default语义改变必须由domain owner更新Contract并递增`registrationVersion`；不得在同registration version按environment、Clock、random、current attachment、Store或caller option分支。response loss/restart只消费prepared intent中的state，不能重新求值projection。

## 5. Contract

### CTR-ITEM-06-001

- **Surface：** internal `createAdminMutationService` create path可选消费factory-fixed closed `AdminMutationStateProjection<T>`；public create input、canonical command与ledger surface不增加state字段。
- **输入 / 输出：** descriptor absent精确保留create=`active`；present时在ledger absent且resource absent后，先取得detached/deep-frozen validated canonical create definition value，再同步投影一次并只接受`active|disabled`，由原snapshot/intent/Store/receipt链保存该state。
- **稳定错误：** malformed optional field/descriptor为`ADMIN_INPUT_INVALID`且I/O 0；malformed definition不进入projection，callback throw、Promise、`tombstoned`或其他非法返回均为fresh nonterminal `CONTRACT_MISMATCH`，ledger absent、Clock/resource commit/ledger commit为0；原create business/Runtime错误不变。
- **Mock / 消费方：** 既有17-case mutation focused test在CASE-01/07/15/17增加手写subcase；concrete domain registration显式注入，Credential是首个消费者；Mock不得给App state override或声明第二Store owner。
- **版本：** create command、ledger、stored-record、intent、receipt schema与`FX-ITEM-06-001` literal bytes保持1/逐字不变；domain state mapping由其Contract与`registrationVersion`拥有演进。

### CTR-ITEM-06-002

- **Surface：** 同一internal optional projection覆盖typed update/replace；domain reducer仍唯一生成完整next definition，generic mutation service只验证live snapshot state闭集并编排原shared ledger/CAS。
- **输入 / 输出：** descriptor absent精确保留current state；present时在exact current与closed ready reducer result后，先取得detached/deep-frozen validated canonical next definition value，再同步投影一次，允许`active→disabled`、`disabled→active`及同态更新，projected state进入原snapshot/intent/receipt。
- **稳定错误：** malformed descriptor与projection contract failure沿CTR-ITEM-06-001关闭；not-found/tombstone/stale/revision exhaustion/reducer rejection在projection前沿原owner处理，projection不扩大可terminalize error allowlist。
- **Mock / 消费方：** focused CASE-02/11/15/17证明双向转换、prepared recovery零调用、contract failure与public boundary；阶段化domain registration必须显式注入，不能直接改snapshot或拿raw Store。
- **版本：** update command、ledger、stored-record、intent、receipt schema与fixture v1不变；projection mapping或definition/state关系变化要求domain Contract review并递增`registrationVersion`。

## 6. 行为与边界

### Exact implementation allowlist

只允许修改：

- `packages/sdk/src/kernel/admin/mutation-service.ts`
- `packages/sdk/test/item-06/mutation-service.test.ts`

`packages/sdk/test/fixtures/item-06/mutation-model-v1.json` **不修改**：optional seam的兼容默认使既有active create/update literal command/intent/receipt/ledger bytes逐字不变；v1 fixture又已冻结case集合和literal provenance，不能为纯factory seam原地改版。若实现发现必须改变任一 durable byte/preimage/schema，立即停止并回到Contract review，不扩本allowlist。

## 7. 验收

### 最小测试调整

focused test仍保持恰好17个top-level `CASE-01..17`，不增删fixture row，不用production helper生成expected。只在现有CASE内增加closed subcase：

- `CASE-01`：显式projection令create写`disabled`；返回snapshot与resource live record均为disabled，projection=1、Clock=1。
- `CASE-02`：同一typed service证明`disabled→active→disabled`；每个new-key exact update各projection=1，next snapshot取next definition映射而非current state。
- `CASE-07/11`：terminal replay与prepared recovery分别projection=0；durable intent中的state保持原值。
- `CASE-15`：projection throw及返回`tombstoned`/Promise/其他非法值都为`CONTRACT_MISMATCH`、ledger absent、Clock/resource commit/ledger commit=0；malformed create definition或update ready shape/definition不得触发projection且同样在Clock前nonterminal关闭；malformed optional field/descriptor在factory即`ADMIN_INPUT_INVALID`且全部I/O 0。
- `CASE-17`：静态检查public create/update input没有state/projection/Store/owner字段，source没有第二ledger/cache/Map，并确认前16 CASE仍真实执行。

existing default-path fixture literal assertions必须继续全绿，证明command/intent/receipt/ledger bytes没有漂移。

### 必跑命令与 Definition of Done

全部`cwd=/Users/yijunwang/code/prologue`、expected exit 0：

```text
["node","node_modules/vitest/vitest.mjs","run","--no-cache",
 "packages/sdk/test/item-06/mutation-service.test.ts"]

["node","node_modules/typescript/bin/tsc",
 "--noEmit","--pretty","false","--strict","--noUncheckedIndexedAccess",
 "--exactOptionalPropertyTypes","--useUnknownInCatchVariables",
 "--verbatimModuleSyntax","--isolatedModules","--noEmitOnError",
 "--forceConsistentCasingInFileNames","--skipLibCheck","false",
 "--target","ES2024","--module","NodeNext","--moduleResolution","NodeNext",
 "--lib","ES2024,DOM,DOM.Iterable","--types","node,vitest","--resolveJsonModule",
 "packages/sdk/src/kernel/admin/commands.ts",
 "packages/sdk/src/kernel/admin/stored-record.ts",
 "packages/sdk/src/kernel/admin/mutation-service.ts",
 "packages/sdk/test/item-06/mutation-service.test.ts"]

["git","diff","--check","--",
 "packages/sdk/src/kernel/admin/mutation-service.ts",
 "packages/sdk/test/item-06/mutation-service.test.ts"]
```

完成必须同时满足：projection descriptor/result closed；create及双向update state正确；projection failure不terminalize；prepared/replay不重跑projection；legacy literal fixture零改且全绿；actual diff恰好两文件；无public/API Report/domain source变更、第二owner或新依赖。

## 8. 失败与恢复

- actual accepted WO-002 surface无法在两文件内兼容扩展，或需要改command/ledger/stored-record bytes：停止，不写临时shim。
- projection失败后caller可修正registration implementation并以same command重试；因为ledger absent，重试重新执行正常prepare。prepared之后的任何失败按原WO-002恢复，state只来自durable intent。
- handoff只报告两文件diff、17-case focused结果、strict TypeScript、scoped diff-check及fixture零改；不创建spec/evidence/hash/snapshot目录。

## 9. 开工顺序

1. 先确认WO-002 actual source与本页hardcode证据仍存在，fixture v1 unchanged。
2. 只扩factory descriptor/type与create/update prepare中的投影调用；不触碰ledger/apply bytes。
3. 在既有17 CASE内增加本页subcases，依次运行三条direct gate。
4. 本correction现已完成并accepted，`WO-ITEM-03-005`可恢复执行；它必须显式注入Credential phase projection，不能依赖兼容默认。
