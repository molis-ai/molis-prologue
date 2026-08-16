# WO-ITEM-04-003 Operation / Attempt pure aggregate

> 这是本任务唯一技术需求书。accepted identity、Session foundation与operation-ref前置已经满足；本WO只实现pure Domain，不提前实现repository、lease、event、resource或public facade。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-04` / `ACT-ITEM-04-003` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| Contract / Behavior | `CTR-ITEM-04-002`；`BEH-ITEM-04-003～008` |
| 设计基线 | ITEM-04 `1.0.0-rc.9` / aggregate schema `1` / fixture schema `1` |
| 已完成直接前置 | `WO-ITEM-04-003-A`、`WO-ITEM-04-001/001-A`、ITEM-02 shared identity/hash source |
| 直接后继 | `WO-ITEM-04-004`，本任务accepted前不得开工 |
| 迁移分类 | `adaptation` |

**最终裁决：`ready / done / accepted`。** exact五文件实现、Operation `36/36`、operation-ref `6/6`、strict TypeScript、scoped diff与WO-ITEM-04-001-B合并终验全部通过，Blocker/P1/P2=`0/0/0`。独立切片 [`WO-ITEM-04-003-B`](./WO-ITEM-04-003-B.md) 已验收 `OperationKind` 7 字面。独立切片 [`WO-ITEM-04-003-C`](./WO-ITEM-04-003-C.md) 已验收 `AttemptState` 7 字面（`unknown` 合法）。独立切片 [`WO-ITEM-04-003-D`](./WO-ITEM-04-003-D.md) 收口 ProductFunction `recordStage` 四邻接，不改本页转移表。独立切片 [`WO-ITEM-04-003-E`](./WO-ITEM-04-003-E.md) 收口 `fail-preparation`。独立切片 [`WO-ITEM-04-003-F`](./WO-ITEM-04-003-F.md) 收口该 after-record 可 copy（`failed` 无 dispatch）。本页状态不变。不得把 011 整页标 ready。

## 1. 功能与目标

交付一个同步、确定、无I/O的Operation/Attempt状态核心：

- Operation表示一次用户意图与幂等边界，Attempt表示一次可能计费或产生副作用的尝试。
- Operation与其全部Attempt是一个logical aggregate；一个pure proposal可由WO-004一次CAS提交，不会产生半个Operation或悬空Attempt revision。
- dispatch前可安全取消；dispatch后结果不确定时只能进入`unknown / reconciliation_required`，不能自动重放。
- terminal immutable；相同terminal/evidence binding是零写replay，不同binding稳定冲突。
- Provider明确安全的non-final failed Attempt可在同Operation产生ordinal+1 Attempt；公开retry创建linked新Operation，旧Operation不reopen。
- snapshot只有有界metadata、fingerprint与opaque refs，无正文、secret、raw frame或路径。

覆盖`S-04`、`S-05`、`A-03`、`A-13`、`REL-05`、`SEC-05`的pure Domain部分。

### 1.1 迁移分类与参考

分类为`adaptation`，不是direct migration。Adeptify已有可恢复operation、reconciliation、terminal replay与安全retry行为，可参考：

- `adeptify-next/client-core/examples/tauri-ai-starter/src/main.ts`及其`tests/runtime.test.ts`：公开`reconciliation_required`与恢复观察。
- `adeptify-next/client-app-adeptify/pc/shell/src-tauri/src/commands/nexus_local_command.rs`及tests：prepare/query/confirm/settle、restart与不确定结果防重放。
- `nexus_local_script.rs`、`nexus_file_mutation.rs`及各自tests：相同的durable operation/recovery行为。

这些实现按具体副作用各自持有state/store，且没有Prologue共享的Operation/Attempt aggregate、ExactRef或pure TypeScript reducer，所以只迁移行为与测试场景，不复制其产品/Host结构或源码。

### 1.2 非目标

- 不实现Application service、repository、AtomicStore、lease、durable idempotency、Clock、event append、ResultResource materialization、Provider/Tool/Effect或network。
- 不实现public package export、`OperationHandle`、Memory/Host adapter、Rust storage、API Report或迁移脚本。
- 不修改accepted `operation-ref.ts`及其fixture/test，不复制其validator。
- 不声称pure test证明进程崩溃持久性、跨进程CAS或外部副作用at-most-once；这些归WO-004。

## 2. 必要背景与系统边界

accepted Session core提供owner-bound exact Session ref，accepted operation-ref前置提供唯一Operation ref verdict，ITEM-02提供shared `ExactRef<K>`结构与SHA-256实现；因此本任务没有外部source blocker。Adeptify调研只提供行为参考，不成为运行时或构建依赖。

## 3. 架构位置与调用链

```text
App/public（后置）
→ WO-004 Operation application：Clock / idempotency / lease / CAS
→ WO-003 pure aggregate：closed decode / transition / projection
→ WO-004 single-record atomic repository commit
→ event/resource/effect owner（后置）
```

| 文件 | 唯一生产事实 | 消费方 |
|---|---|---|
| `operation.ts` | Operation record、create、public-retry-as-new、Operation projector | `transitions.ts`、WO-004 |
| `attempt.ts` | Attempt record、唯一Attempt ref validator、Attempt projector | `transitions.ts`、WO-004 |
| `transitions.ts` | closed command、pure reducer、single-aggregate proposal | WO-004 |
| `operation-attempt-transitions-v1.json` | hand-authored expected literals | focused test |
| `operation-state.test.ts` | Contract/Behavior oracle | reviewer / CI |

Generic `ExactRef<K>`只来自ITEM-02 `kernel/identity.ts`；Operation value grammar只来自accepted `validateOperationRef`。Attempt value grammar由本任务`attempt.ts`唯一拥有。Session及receipt/resource refs是Application supplied typed facts；Domain检查closed shape/kind/id/revision，但不查owner、存在性或latest。

## 4. 技术逻辑

技术核心是把Attempt内嵌进一个Operation aggregate：Domain只计算一个immutable after record，WO-004再用一个CAS提交。这样无需让Operation/Attempt两个exact ref互相追逐revision，也不会要求本任务提前拥有repository transaction。

## 5. Contract

### 5.1 Contract 六要素

| Surface | Input | Output | Stable errors | Mock / consumer | Version |
|---|---|---|---|---|---|
| create / retry-as-new | closed create input或failed/cancelled source + new identity/time | frozen prepared `OperationRecordV1` | `OPERATION_INVALID`、`RETRY_NOT_SAFE` | literal fixture；WO-004 | aggregate schema 1 |
| transition | current aggregate + closed command + Application-supplied facts | applied single-record proposal、no-change replay或closed error | full `OperationDomainErrorCode` | deterministic driver；WO-004 | command/edge schema 1 |
| project | current aggregate；Attempt projector另带exact Attempt ref | frozen public-shaped snapshot | invalid/not-found/revision errors | focused test；future facade | projection schema 1 |
| Attempt ref validator | `unknown` | fresh frozen valid/invalid verdict | no thrown error | descriptor test；all Attempt consumers | grammar/verdict change breaking |

### CTR-ITEM-04-002

- **Surface：** internal Operation/Attempt single-aggregate create、public-retry-as-new、pure transition、projection与唯一Attempt ref validator；不从package public entrypoint导出。
- **输入 / 输出：** closed `unknown`输入按本节exact declarations解码，输出fresh recursively frozen `OperationRecordV1`、`OperationMutationProposalV1`、public-shaped snapshot、no-change replay或closed error；全程同步、pure、non-throwing。
- **稳定错误：** `OPERATION_INVALID`、`OPERATION_NOT_FOUND`、`ATTEMPT_NOT_FOUND`、`REVISION_CONFLICT(currentRevision)`、`INVALID_TRANSITION`、`IDEMPOTENCY_CONFLICT`、`RECONCILIATION_REQUIRED`、`RETRY_NOT_SAFE`；public Application的`LEASE_LOST`后置WO-004。
- **Mock / 消费方：** `FX-ITEM-04-002` + focused deterministic driver；直接消费者为WO-004，后续Model/Function/Agent/Effect只能经WO-004窄capability消费。
- **版本：** aggregate/operation/attempt/command/projection schema `1`；state、edge、ref grammar、revision、terminal/reconcile、error precedence变化为breaking Contract review。

实现必须逐字遵循ITEM-04 `contract.md` 的“Operation / Attempt pure Domain source（ACT-ITEM-04-003）”声明，关键exports为：

```text
// operation.ts
export interface OperationRecordV1;
export interface CreateOperationInputV1;
export interface RetryOperationAsNewInputV1;
export type OperationTerminalV1;
export function createOperation(input: unknown): OperationDomainResult<OperationRecordV1>;
export function retryOperationAsNew(input: unknown): OperationDomainResult<OperationRecordV1>;
export function projectOperationSnapshot(input: unknown): OperationDomainResult<OperationSnapshot>;

// attempt.ts
export interface AttemptRecordV1;
export type AttemptTerminalV1;
export type AttemptRefValidationResult;
export interface ProjectAttemptSnapshotInputV1;
export function validateAttemptRef(input: unknown): AttemptRefValidationResult;
export function projectAttemptSnapshot(input: unknown): OperationDomainResult<AttemptSnapshot>;

// transitions.ts
export type OperationAttemptCommandV1;
export interface TransitionOperationInputV1;
export interface OperationMutationProposalV1;
export type OperationDomainErrorCode;
export type OperationDomainResult<T>;
export function transitionOperation(input: unknown): OperationDomainResult<OperationMutationProposalV1>;
```

Type declarations、union members、optional presence与field bounds以`contract.md`为唯一source；本WO不另造平行版本。

### 5.2 Aggregate与projection

- `OperationRecordV1`内嵌`readonly attempts: readonly AttemptRecordV1[]`。Attempt internal record只存`id/revision/ordinal`，不存反向Operation exact ref。
- create固定产生revision-1、prepared、attempts空、`createdAtMs=updatedAtMs`。
- 每个applied command使Operation revision恰好`+1`；新Attempt revision 1，改变Attempt时其revision恰好`+1`；任何revision exhaustion拒绝。
- projector用aggregate当前Operation ref填每个`AttemptSnapshot.operationRef`，用Attempt当前revision生成`OperationSnapshot.attemptRefs`；因此两个方向始终指向同一snapshot generation。
- ordinal从1开始严格连续，最多64个Attempt；数组保持ordinal顺序，不按caller顺序重排。

### 5.3 Transition table

| Operation / Attempt before | command | after |
|---|---|---|
| prepared / no Attempt | `prepare-attempt` | Operation running + Attempt prepared ordinal 1 |
| running / last non-final failed且retryEligible | `prepare-attempt` + `safeRetryFingerprint` | Operation running + new Attempt prepared ordinal+1 |
| running / prepared | `mark-dispatched` | running / dispatched |
| running / dispatched | `mark-receiving` | running / receiving |
| running / dispatched或receiving | `settle-attempt completed` | completed / committed |
| running / dispatched或receiving | `settle-attempt failed(final=true)` | failed / failed |
| running / dispatched或receiving | `settle-attempt failed(final=false,retryEligible=true)` | running / failed，允许后续safe retry |
| running / dispatched或receiving | `settle-attempt cancelled` | cancelled / cancelled |
| running / dispatched或receiving | `mark-unknown` | reconciliation_required / unknown |
| reconciliation_required / unknown | `reconcile-attempt` | completed/failed/cancelled + matching terminal Attempt |
| prepared / no Attempt | `cancel-operation`或`fail-validation` | cancelled或failed，零Attempt |
| running / prepared | `cancel-operation` | cancelled / cancelled，仍属pre-dispatch |
| failed/cancelled source | `retryOperationAsNew` | old unchanged；new prepared revision-1，`retryOf=source.ref` |

未列edge一律`INVALID_TRANSITION`。尤其：

- unknown只允许reconcile；不得cancel、settle、safe retry或再建Attempt。
- committed/failed/cancelled Attempt不可回到prepared/dispatched/receiving。
- completed/failed/cancelled Operation不可被transition reopen；公开retry只能走`retryOperationAsNew`。
- `final=false`只与`failed + retryEligible=true`组合，不能用于completed/cancelled。
- failed source只有`retryEligible=true`或present override authorization时可public retry；改变input fingerprint也必须present `allowedOverrideFingerprint`。cancelled source可显式重跑，但仍创建新Operation。

### 5.4 Replay、errors与控制顺序

1. closed decode outer、record、command、refs与bounds；任意getter/Proxy trap只能得到error verdict，不能throw。
2. 验证aggregate invariant、accepted operation ref和唯一Attempt ref。
3. command的Operation/Attempt ref必须exact命中record当前revision；stale返回`REVISION_CONFLICT(currentRevision)`，missing返回`OPERATION_NOT_FOUND/ATTEMPT_NOT_FOUND`。
4. 对terminal Attempt/Operation，相同`terminalFingerprint`返回`no_change`；reconcile还要求相同`evidenceDigest`。不同binding返回`IDEMPOTENCY_CONFLICT`。
5. unknown错误优先于普通retry/transition，返回`RECONCILIATION_REQUIRED`；unsafe retry返回`RETRY_NOT_SAFE`；其余查transition table。
6. applied才生成fresh recursively frozen proposal；input mutation不改变输出。

稳定error union固定为：`OPERATION_INVALID | OPERATION_NOT_FOUND | ATTEMPT_NOT_FOUND | REVISION_CONFLICT | INVALID_TRANSITION | IDEMPOTENCY_CONFLICT | RECONCILIATION_REQUIRED | RETRY_NOT_SAFE`。错误不回显record、fingerprint、owner、path、正文或raw cause；`currentRevision`只出现在revision conflict。

### 5.5 Bounds与安全

- operation/attempt/ref ID：safe ASCII、UTF-8 1～256 bytes；Operation ref必须调用accepted validator，Attempt ref由本任务唯一validator处理。
- fingerprints：exact lowercase `sha256:` + 64 hex；safe error/reason/cause/resolution ref：UTF-8 1～128 bytes。
- timestamps：integer `0..Number.MAX_SAFE_INTEGER`且不回退；revision integer `1..2147483647`且拒绝`-0`。
- attempts、usage refs、result refs各最多64；exact tuple不得重复。
- closed objects拒绝missing/extra/symbol/inherited/accessor/class/array/explicit-undefined optional；函数finite、pure、non-throwing、无Clock/random/path/environment读取。

## 6. 行为与边界

- reducer只返回`beforeRef + after aggregate`；它不执行CAS。两个并发proposal可同时计算，但WO-004只能接受一个exact before revision，loser不得silent rebase。
- pure function在proposal前后崩溃都没有durable partial state；相同accepted input可重算同结果。
- dispatch后response loss由Application提供`mark-unknown` fact；Domain不自己观察Host，也不把timeout直接写成failed。
- terminal/evidence相同重放为零写；不同binding fail closed。restart inspect、command ledger、lease、receipt对账都归WO-004。
- same Session的different Operation aggregates互不锁定；本任务不创建Session全局mutex。

### 6.1 Allowlist与禁止范围

执行者只可修改：

```text
packages/sdk/src/session/domain/operation.ts
packages/sdk/src/session/domain/attempt.ts
packages/sdk/src/session/domain/transitions.ts
packages/sdk/test/fixtures/item-04/operation-attempt-transitions-v1.json
packages/sdk/test/item-04/operation-state.test.ts
```

明确禁止修改：accepted `operation-ref`三文件、kernel identity/hash、Session domain/application、任何ports/repository/Host/Rust/testing/public/package/API文件、docs及其他Item。若实现需要第六文件、I/O、第二validator owner或改变Contract/state/error，立即停止并回到设计。

## 7. 验收

`FX-ITEM-04-002`是ACT-003 output，不是前置。fixture root exact为：

```ts
interface OperationAttemptTransitionsFixtureV1 {
  readonly schemaVersion: 1;
  readonly contractVersion: "1.0.0-rc.9";
  readonly cases: readonly Readonly<{
    readonly id: string;
    readonly action: "create" | "transition" | "retry-as-new" | "project";
    readonly input: unknown;
    readonly expected: unknown;
  }>[];
}
```

fixture hand-authoredexact 30 cases，测试内另有6个无法用JSON表达的descriptor/alias cases，合计36：

- 14：create、全部合法transition family、projection。
- 6：within-operation safe retry、public retry、unknown/reconcile三个terminal outcome。
- 6：terminal identical replay、different binding、stale Operation/Attempt、missing Attempt、invalid transition。
- 4：invalid ref/fingerprint/time/aggregate cross-invariant。
- test内6：getter 0次、throwing/revoked Proxy、accessor、caller mutation、deep freeze/no alias。

每case直接比较literal status、code、refs/revisions/states/terminal/write/no-change；expected不得调用candidate生成。无需全状态×全command笛卡尔积，也不建立mutation-score/evidence目录。

### 7.1 必跑命令

均在`/Users/yijunwang/code/prologue`执行，expected exit `0`：

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-04/operation-state.test.ts"]
```

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-04/operation-ref.test.ts"]
```

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--noEmitOnError","--target","ES2024","--lib","ES2024","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/session/domain/operation-ref.ts","packages/sdk/src/session/domain/operation.ts","packages/sdk/src/session/domain/attempt.ts","packages/sdk/src/session/domain/transitions.ts","packages/sdk/test/item-04/operation-state.test.ts"]
```

```json
["git","diff","--check","--","packages/sdk/src/session/domain/operation.ts","packages/sdk/src/session/domain/attempt.ts","packages/sdk/src/session/domain/transitions.ts","packages/sdk/test/fixtures/item-04/operation-attempt-transitions-v1.json","packages/sdk/test/item-04/operation-state.test.ts"]
```

## 8. 失败与恢复

- pure proposal前后崩溃都没有durable partial state；同一accepted input可重算。
- dispatch后缺receipt只能由Application提供`mark-unknown`，Domain不得猜failed或自动retry。
- terminal response loss只允许相同binding no-change replay；不同binding fail closed。
- durable CAS、lease、command replay与restart inspect全部后置WO-004，本WO的Memory-style test不冒充这些证据。

## 9. 开工顺序

1. 只领取第6.1节五文件；先实现Attempt validator/record，再Operation create/retry/projector，再reducer。
2. 写30个literal fixture cases与6个in-test descriptor/alias cases，依次运行第7.1节命令。
3. 若需要改变Contract、增加第六文件或引入I/O/repository，立即停止并回到本Item设计。

### 9.1 Definition of Done与handoff

- [x] exact五文件patch，无allowlist外改动。
- [x] 三source只依赖Kernel types/hash、accepted operation-ref与同Domain modules；无I/O/Clock/random/repository/Application/Host edge。
- [x] single aggregate、revision、projection、全部合法edge与terminal/unknown/retry规则符合第3节。
- [x] exact36 cases全过；无skip/todo/only；expected为literal而非candidate自证。
- [x] outputs fresh recursively frozen、no alias；invalid descriptor non-throwing/getter 0。
- [x] 四组命令exit 0。

最短Terra handoff：读取本WO与ITEM-04 Contract对应小节；只领五文件；先实现`attempt.ts` validator/record，再`operation.ts` create/retry/projector，再`transitions.ts` reducer，最后补30+6 focused oracle。完成后把accepted aggregate API交给WO-004；WO-004拥有repository、Clock、lease、idempotency与CAS，不得复制本状态机。
