# WO-ITEM-04-003 Operation / Attempt pure state core

> 本页已完成逐任务技术审计，但 Operation/Attempt Domain API、Attempt ref value owner、跨实体 exact-ref revision 关系、terminal/reconcile durable fields 与 `FX-ITEM-04-002` producer 尚未形成 accepted fixed point。第 4～8 节给出 source owner 必须上收的闭环目标和可独立验收边界；在这些 gap 关闭前，本页不授权实现者写产品 source、fixture 或测试，也不授权复制 `operation-ref` grammar。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-04` / `ACT-ITEM-04-003` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M2` |
| 当前基线 | ITEM-04 Contract `1.0.0-rc.8` / operation-attempt schema target `1` / `FX-ITEM-04-002` target `1` |
| 已接受前置 | `WO-ITEM-04-003-A`：operation ref validator source、fixture、test 均 accepted |
| 直接后继 | `WO-ITEM-04-004`：Operation application service/repository；本任务 accepted 前不得开工 |

## 0. 当前裁决与 exact blockers

**不可开始开发。** 当前 source Contract 冻结了 public snapshot、command input 和一张叙述性 transition table，却没有冻结实现本纯 Domain 所必需的 record/reducer boundary。执行者若现在开工，必然自行决定 Attempt identity、Operation/Attempt revision 联动、时间、terminal evidence 和错误映射，等价于在 WO 内创建第二 Contract owner。

`WO-ITEM-04-003-A` 已充分闭合 `ExactRef<"operation">` value grammar。它不是本页 blocker，也不得被本页重做。真正阻塞如下：

| ID | exact gap | 唯一 owner | 最小修订与解锁条件 |
|---|---|---|---|
| `BLOCK-04-003-01` | Plan 把 `FX-ITEM-04-002` 列为 ACT-003 input，但仓库没有该文件、没有 accepted producer，ACT-003 output/write scope 也没有 fixture 路径 | ITEM-04 `plan.md` 的 ACT-003 owner | 将 `packages/sdk/test/fixtures/item-04/operation-attempt-transitions-v1.json` 明确改为 ACT-003 output，并加入唯一 write allowlist；或先建立一个 accepted、无重叠 owner 的 predecessor。二选一，只能有一个 producer |
| `BLOCK-04-003-02` | CTR-ITEM-04-002 没有 Domain record、create/reducer/projector 的 exact export 名、输入、输出和 closed result union | ITEM-04 `contract.md` / CTR-ITEM-04-002 | 冻结第 5.2 节所列全部 declaration 决策：source record、command union、proposal/result、projector、schema/version；任何字段不得由执行者补猜 |
| `BLOCK-04-003-03` | Attempt 使用 `ExactRef<"attempt">`，但没有 accepted value grammar/validator/source；本页只获准消费 operation-ref validator | ITEM-04 identity Contract owner | 明确 Attempt ref 是复用哪个 accepted generic value rule，或新增唯一 Attempt ref validator predecessor；必须给 source path、exports、fixture 和 error mapping。本页不得把 operation regex 改成 generic helper后顺手接管 |
| `BLOCK-04-003-04` | “Operation prepared + begin first Attempt → running，Attempt prepared durable”没有冻结谁创建 prepared Attempt、ordinal 计算、operationRef/attemptRefs 绑定和同事务 proposal | CTR-ITEM-04-002 + BEH-ITEM-04-004/007 owner | 冻结 prepared Operation/Attempt create 入口、ID/ref minting owner、ordinal rule、重复 key和并发 begin 的 exact结果；Domain只提出 atomic mutation，不写 repository |
| `BLOCK-04-003-05` | `AttemptTransitionInput` 同时带 expected Operation/Attempt revisions，但 Contract 未规定 Attempt revision 增长时 Operation ref 是否增长、`Operation.attemptRefs` 如何替换、`Attempt.operationRef` 是否反向更新 | CTR-ITEM-04-002 owner | 冻结每条 coupled transition 的 before refs、after refs、revision increments 与 cross-link invariant。不能保留指向旧 revision 的悬空 exact ref，也不能偷偷把 exact ref降成 stable ID |
| `BLOCK-04-003-06` | `OperationSnapshot.updatedAtMs` 存在，但 Domain transition input没有 Clock sample；Attempt snapshot又没有 created/updated time | CTR-ITEM-04-002 + Clock owner | 冻结时间由 Application一次采样并作为 pure input，还是从 schema删除/迁出；禁止 Domain调用 `Date.now()` 或测试依赖 wall clock |
| `BLOCK-04-003-07` | `terminalFingerprint`、`evidenceRefs/evidenceDigest`、`causeRef`、`retryEligible`、cancel reason在 command input出现，但 durable record/snapshot/projection owner和保留规则缺失 | CTR-ITEM-04-002 owner | 冻结哪些字段写入 Operation、哪些写入 Attempt、哪些仅参与 command preimage；给 exact closed fields、bounds、digest algorithm/version及 safe projection规则 |
| `BLOCK-04-003-08` | error表只列部分 application errors；Domain malformed value、revision conflict与 transition conflict 的 closed code/result precedence不完整，CTR 表甚至漏列已有 `REVISION_CONFLICT` | CTR-ITEM-04-002 error owner | 冻结 pure Domain closed error union和优先级；确定 invalid ref/record/command、cross-link corrupt、stale revision、invalid transition分别映射到哪个 stable code，禁止 arbitrary string/throw |
| `BLOCK-04-003-09` | Architecture §5.3 说 retry 创建新 Attempt；CTR/BEH-ITEM-04-008 说 failed/cancelled public retry 创建新 prepared Operation，并带 `retryOf` | architecture + CTR-ITEM-04-008 owner | 明确两层语义：同 Operation 的 internal retry 是否允许、由谁触发、在哪些状态；public re-run 是否始终新 Operation。若 schema 1 只允许后者，应修正文架构“new Attempt”叙述 |
| `BLOCK-04-003-10` | terminal replay、unknown reconcile与 response-loss要求依赖 terminal/dispatch/evidence preimage，但 current Domain schema无法证明 identical replay或异 input conflict | CTR-ITEM-04-002 + BEH-ITEM-04-004/005 owner | 冻结 canonical preimage bytes、digest version、terminal binding、reconciliation binding和 replay result；Domain只比较已给定 digest，不自行做 I/O |
| `BLOCK-04-003-11` | `FX-ITEM-04-002` 只有“transition table”名称，没有 closed JSON schema、exact case count、独立 oracle或 corrupt descriptor corpus | ACT-003 fixture owner | accepted 第 7 节 fixture schema/count；fixture hand-authored，test不得调用 candidate reducer生成 expected |
| `BLOCK-04-003-12` | ACT-004/ITEM-03 等消费者需要 deterministic proposal、atomic pair commit和 exact revision facts，而 current source只给 Promise Port command，没有 pure Domain handoff | CTR-ITEM-04-002 / ACT-004 owner | CTR 先冻结 pure proposal；ACT-004随后冻结 repository atomic CAS/ledger。pure Domain不能通过导入 application/repository来弥补 |

解锁顺序是：先关闭 `02/03/05/06/07/08/09/10` 的 Contract/Architecture fixed point，再关闭 `01/04/11/12` 的 Plan/Behavior/consumer handoff，重新 pin source SHA，最后才可把 `设计状态` 改为 `ready`。即使设计已 ready，执行仍须等所有真实 predecessors accepted；不得只因 `003-A` done 就把执行状态改为 ready。

## 1. 功能与目标

### 1.1 用户结果

本任务最终应交付一个同步、纯、确定性的 Operation/Attempt state core，使 Model Call、Product Function、Agent、Tool、Effect和后台任务共享同一套状态事实：

- Operation 表示一次用户意图与幂等边界；Attempt 表示一次可能计费或产生 effect 的尝试。
- 每个合法 command 只得到一个 closed mutation proposal；Application可把 Operation与Attempt的变化放进同一repository CAS transaction。
- pre-dispatch cancel保证零dispatch；post-dispatch证据不明进入unknown/reconciliation，不能自动重放。
- terminal state immutable；相同terminal binding replay只返回同一事实，异binding稳定冲突。
- snapshot只含安全、有界的metadata/ref；正文、Provider raw frame、secret、原始path都不进入Domain。
- 所有 Operation ref 均只消费 accepted `validateOperationRef`；不存在第二grammar。

覆盖 `S-04`、`S-05`、`A-03`、`A-13`、`REL-05`、`SEC-05`，并实现 CTR-ITEM-04-002、BEH-ITEM-04-003～008 的纯 Domain 部分。

### 1.2 明确非目标

- 不实现 public facade、`OperationHandle`、Application service、repository、AtomicStore、idempotency ledger、lease、event append、Provider、Tool、Effect、Host或network。
- 不创建/mint随机 ID，不读取 Clock，不持久化，不调度取消，不执行 retry，不做自动recovery。
- 不拥有 Session lifecycle、ResultResource、usage receipt、resolution receipt或canonical event；只保存其 Contract允许的exact refs/safe strings。
- 不重新声明 `ExactRef<K>`、不复制/泛化 operation ID regex、不改 `operation-ref.ts`/fixture/test。
- 不把 public Promise Port直接实现到 Domain；本页只产 pure record/proposal供 ACT-004 orchestration消费。
- 不用 in-memory success伪造 atomic durability、crash recovery、Host receipt或真实并发保证。
- 不建立额外验收归档目录；验收事实来自source、fixture、tests和Git diff。

## 2. 必要背景与系统边界

### 2.1 唯一 owner 矩阵

| 事实 / 模块 | 唯一 owner | 本任务行为 |
|---|---|---|
| generic `ExactRef<K>` structure | ITEM-02 `kernel/identity.ts` | type-only consume |
| Operation ref grammar/verdict | accepted ACT-ITEM-04-003-A `operation-ref.ts` | direct import `validateOperationRef`；不复制 |
| Attempt ref grammar/verdict | **source gap**，应由 ITEM-04 identity Contract 指定唯一owner | 阻塞；不猜 grammar |
| Operation/Attempt record、pure transition、projection | ITEM-04 ACT-003 | 本任务唯一生产者，待 CTR 冻结 exact API |
| command idempotency、lease、atomic persistence/recovery | ITEM-04 ACT-004 | 只消费 Domain proposal；本任务零 I/O |
| event、resource、usage/resolution receipt | 各自 Item/Action owner | 本任务只接受已验证 exact ref/safe digest |
| Model/Function/Agent/Effect orchestration | ITEM-03/05/08/10/14 等 | 经 ACT-004 command Port消费，不deep import Domain |

## 3. 架构位置与调用链

### 3.1 唯一调用链

```text
App adapter
→ public facade（后续 ACT-014）
→ Operation application service（后续 ACT-004：idempotency/lease/CAS/Clock）
→ ACT-003 pure Domain closed-decode + validateOperationRef/accepted Attempt-ref verdict
→ deterministic Operation+Attempt mutation proposal
→ ACT-004 repository atomic compare-and-swap
→ event/resource/receipt owners
→ immutable public snapshot / stable error
```

本任务可单独执行时只实现链路中间的 pure Domain 一段。任何 source 文件反向 import `application/`、`ports/`、Host、storage或public facade都违反依赖方向。

### 3.2 三个生产模块

| 文件 | 生产 | 消费 | 副作用 / 并发 |
|---|---|---|---|
| `operation.ts` | frozen Operation domain record、create/project/validate（exact exports待CTR接受） | `transitions.ts`、ACT-004 | pure；I/O/Clock/lock均无 |
| `attempt.ts` | frozen Attempt domain record、create/project/validate（Attempt ref source待闭合） | `transitions.ts`、ACT-004 | pure；I/O/Clock/lock均无 |
| `transitions.ts` | closed command reducer、atomic pair proposal、stable Domain result | ACT-004 repository service、focused test | pure；CAS只表达preimage，不执行commit |

### 3.3 Source Contract 与 preimage 审计

#### 3.3.1 本轮锁定输入

| Source | SHA-256 | 本任务可依赖的事实 |
|---|---|---|
| `docs/product/requirements.md` | `01c4215e5a4de6f058185e98ad2c03b7108ee2201b4482e0234cfb8b152c70fc` | requirements IDs与安全/恢复目标 |
| `docs/product/architecture.md` | `7a334b5adb192bc016cc999b157a1a85386071e72ecf255780ac2a394d31e35d` | Domain无I/O、Operation/Attempt状态、unknown/reconcile硬边界 |
| ITEM-04 `plan.md` | `a023c68912f97416ef29540b8096b68b7c2c007fd90620a88f04096c753106c2` | ACT-003三source一test owner；fixture owner有gap |
| ITEM-04 `contract.md` | `2c696f27ba54368fcc9d7d94d87e056e7714560fbde6236cdb03f818bbbe91dd` | public states/snapshots/command inputs/transition table；Domain API有gap |
| ITEM-04 `behavior.md` | `baf57d1350b3d008c969533f2d7fcea477647e8d22e81447eeac05c8876af65e` | cancel/idempotency/crash/concurrency/retry目标 |
| `WO-ITEM-04-003-A.md` | `40068a4397d00b52b3fa96212d20eb0773afe27e07979ad87c858a4c72c46722` | accepted operation-ref predecessor scope |
| `kernel/identity.ts` | `c69d754bcf8f74690257daa12b9925812f732e01043eb13fcafb4ef2121ed360` | generic exact-ref type唯一owner |
| `operation-ref.ts` | `bb17eb740e9e57fc7a24ad5c5df3ac021378c42d33ab1aca28c38b65a0b4f54d` | exact non-throwing validator API |
| `operation-ref-v1.json` | `f176151fbbb90758c37806d68a884a7017eaae4378e4f2600a44830de4781080` | accepted ref boundary corpus |
| `operation-ref.test.ts` | `4d2fdbf51bf4cc8a5c3181326b2e6740134a8bff60743b5e680e330472c710d9` | accepted descriptor/value oracle |

任何 source SHA 漂移先重审语义和下游 consumer；不能只更新hash继续实现。未存在的四个ACT-003产品文件不拥有反向定义 Contract 的权力。

#### 3.3.2 唯一已冻结的 Domain import API

```ts
export type OperationRefValidationResult =
  | Readonly<{ readonly status: "valid"; readonly ref: ExactRef<"operation"> }>
  | Readonly<{ readonly status: "invalid" }>;

export function validateOperationRef(input: unknown): OperationRefValidationResult;
```

所有 Operation record、command、snapshot和retry linkage进入本任务前都必须走该函数。函数返回invalid时 Domain不得继续读字段、调用Attempt validator或产生proposal。它不创建public error；error mapping仍由CTR-ITEM-04-002冻结。

#### 3.3.3 Current public types不是可执行 Domain API

current Contract已冻结以下state sets：

```ts
type OperationState =
  | "prepared" | "running" | "completed" | "failed" | "cancelled"
  | "reconciliation_required";

type AttemptState =
  | "prepared" | "dispatched" | "receiving" | "committed"
  | "failed" | "cancelled" | "unknown";
```

current public inputs为 `PrepareOperationInput`、`BeginAttemptInput`、`AttemptTransitionInput`、`SettleAttemptInput<T>`、`MarkAttemptUnknownInput`、`ReconcileAttemptInput`、`CancelOperationInput`、`RetryOperationInput`；outputs为 `OperationSnapshot`、`AttemptSnapshot`、`TerminalResult<T>`。这些是 application/public意图，不等于 pure Domain record或reducer signature。特别是它们没有闭合：

- prepared Attempt create command与 `ordinal`；
- dispatch/first-content command的字段；
- `nowMs`/created time；
- operation+attempt before pair与after pair；
- command/terminal/evidence canonical digest；
- exact ref revision replacement规则；
- stable Domain result/error union。

因此本页不能把任意候选函数名伪装成accepted API。CTR owner必须先接受第5.2节的exact decision checklist并把真实declaration写进 `contract.md`；本页随后byte-identical引用。

## 4. 技术逻辑

### 4.1 closed decode与安全顺序

对每个未来 Domain入口，source Contract必须固定同一控制顺序：

1. 在finite/non-throwing boundary中验证outer是plain closed own-data object；拒绝missing/extra/symbol/inherited/accessor/class/array/proxy/coercion/explicit `undefined`。getter不得执行。
2. 先验证schema version、primitive bounds和accepted exact refs；Operation ref只调用 `validateOperationRef`。Attempt ref只调用未来accepted唯一validator。
3. 验证before Operation/Attempt各自record内部shape、state和cross-link；任何corrupt preimage不进入transition判断。
4. 比较expected revisions；stale preimage在任何state mutation前返回closed revision error。
5. 比较command/terminal/reconciliation digest或幂等binding；相同已应用command可返回exact replay proposal，异digest稳定conflict。
6. 查exact transition table；未列edge返回 `INVALID_TRANSITION`，terminal永不被覆盖。
7. 计算after records、exact refs和snapshot，fresh copy/deep freeze；输入后续mutation不得改变结果。

error precedence目标必须由CTR接受为：malformed descriptor/value → invalid/corrupt exact ref/record → revision mismatch → idempotency/digest conflict → invalid transition → proposal。现有source尚未给每一层machine code，故执行仍blocked。

### 4.2 Operation transition target

| Before | Command family | After | 必须同时证明 |
|---|---|---|---|
| `prepared` | begin first Attempt | `running` | prepared Attempt与双向refs属于一个atomic proposal；ordinal与两侧after revisions exact |
| `prepared` | cancel | `cancelled` | dispatch count 0；reason的durable/projection规则已冻结 |
| `prepared` | fail validation | `failed` | Attempt count 0；safe error owner已冻结 |
| `running` | settle completed | `completed` | paired Attempt `committed`；terminal binding与resource/usage refs exact |
| `running` | settle failed | `failed` | paired Attempt `failed`；error/cause/retryEligible owner exact |
| `running` | settle cancelled | `cancelled` | paired Attempt `cancelled`；reason owner exact |
| `running` | lose evidence | `reconciliation_required` | paired Attempt `unknown`；证据不足时不得 terminal/重试 |
| `reconciliation_required` | reconcile terminal | `completed|failed|cancelled` | pairedunknown Attempt同步terminal；exact evidence digest仅应用一次 |
| any terminal | replay identical | unchanged | no new Attempt/no dispatch/no revision write，或明确no-op receipt语义 |
| `failed|cancelled` | public retry | old unchanged + new prepared Operation | 仅在 architecture/CTR gap关闭后；不得reopen old Operation |

除表中accepted edge外均拒绝。`reconciliation_required`不是普通failed，不允许cancel、retry或new Attempt绕过reconcile。

### 4.3 Attempt transition target

| Before | Command family | After | 必须同时证明 |
|---|---|---|---|
| newly created `prepared` | dispatch fence | `dispatched` | lease/fingerprint/resolution binding在dispatch前冻结；Domain只记录facts |
| `prepared` | cancel pre-dispatch | `cancelled` | external dispatch 0；Operation paired terminal语义由CTR冻结 |
| `dispatched` | first accepted content | `receiving` | event append成功是Application supplied fact；Domain不append |
| `dispatched|receiving` | settle completed | `committed` | paired Operation completed；terminal fingerprint exact |
| `dispatched|receiving` | settle failed | `failed` | paired Operation failed；一次terminal binding |
| `dispatched|receiving` | settle cancelled | `cancelled` | paired Operation cancelled；已dispatch abort receipt语义在Application |
| `dispatched|receiving` | lose evidence | `unknown` | paired Operation reconciliation_required；自动new Attempt禁止 |
| `unknown` | reconcile receipt | `committed|failed|cancelled` | paired Operation同步terminal；evidence digest exact |
| any terminal | replay identical | unchanged | no revision write；异binding conflict |

`receiving`不得在Domain凭raw provider frame进入；caller只传accepted event fact。Attempt terminal不能回到prepared/dispatched/receiving。

### 4.4 cross-entity invariants

CTR必须逐edge冻结并由test逐row证明：

- `attempt.operationRef` 与 owning Operation after-ref exact相等；`operation.attemptRefs`含Attempt after-ref恰好一次、按accepted ordinal排序。
- ref revision与record revision始终一致；任何mutation只增长被CTR指定的revision且不跳号、不回退、不使用`-0`。
- 同Operation同时最多一个可dispatch的nonterminal Attempt，除非Contract明确允许另一结构；`unknown`存在时绝不自动创建新Attempt。
- `ordinal`从哪个值开始、是否连续、retry/new Operation如何重置必须source-defined，不从数组长度猜。
- terminal Operation必须对应terminal Attempt或明确的zero-Attempt prepared validation/cancel edge；不能出现completed + unknown/prepared Attempt。
- resource/usage refs去重、排序、bounds和revision acceptance必须由各ref owner/CTR冻结；Domain不做latest lookup。
- terminal/evidence fingerprints不携带正文，且被绑定到exact Operation/Attempt refs和schema version，不能仅比较caller字符串。

## 5. Contract

### 5.1 Contract六要素

| Surface | Input | Output | Stable errors | Mock / consumer | Versioning |
|---|---|---|---|---|---|
| Operation record create/project | closed create fact + accepted refs/time/fingerprints | frozen record/snapshot或closed Domain error | **source gap** | literal fixture；ACT-004 | record/schema `1`，field/ref/revision change breaking |
| Attempt record create/project | owning before Operation + accepted Attempt ref + ordinal/bindings | frozen paired proposal/snapshots或closed error | **source gap** | literal fixture；ACT-004 | record/schema `1`，Attempt identity change breaking |
| coupled transition reducer | frozen before pair + closed command + expected refs/revisions/digests | frozen atomic proposal/no-op/error | **source gap** | deterministic driver；ACT-004 repository | command/proposal schema `1`；edge/error precedence breaking |
| operation-ref validation | `unknown` | accepted frozen valid/invalid verdict | none at validator | accepted fixture; runtime/ACT003 | accepted grammar; do not change here |
| Attempt-ref validation | `unknown` | **not defined** | **not defined** | ACT003/004 | blocker; unique source required |

### 5.2 CTR必须补齐的 exact declaration checklist

为避免把本WO候选当成第二owner，以下是最小**声明清单**，不是可编码签名。CTR-ITEM-04-002必须一次性给出byte-exact TypeScript declarations：

1. `OperationRecordV1` 与 `AttemptRecordV1`：exact keys、optional presence semantics、primitive/ref bounds、freeze/alias规则、record revision与ref revision关系。
2. pure create APIs：准备Operation、在Operation上准备Attempt分别由哪个函数创建；ID/ref由caller还是Domain形成；time与ordinal从何而来。
3. one closed `OperationAttemptCommandV1` union：每个discriminant及exact payload；必须覆盖第4.2/4.3节所有accepted edge，不包含I/O command。
4. one closed before/preimage input：Operation required/optional、Attempt required/optional、expected revisions、command identity/fingerprint、schema version和Application-supplied facts。
5. one closed result union：`applied`、identical `replay/no_change`（若允许）、`rejected`；每个variant exact keys和fresh/deep-frozen要求。
6. atomic mutation proposal：before refs/digests、after Operation、after Attempt/new Operation optionality、write-set exact order、repository CAS expectations；不能只返回两个失去关系的snapshots。
7. projectors：record→public `OperationSnapshot`/`AttemptSnapshot` 的exact mapping，以及Domain-private terminal/evidence fields是否隐藏。
8. error union：每个machine code、safe context、recovery hint；malformed、corrupt cross-link、revision conflict、idempotency conflict、invalid transition的唯一优先级。
9. canonical preimage specs：UTF-8/JSON或其他encoding、key order、absence/undefined、number/bigint、array order/duplicates、hash algorithm、domain separator和version。
10. Attempt ref唯一validator source及export；不得在 `attempt.ts` 内复制operation grammar，除非Contract明确使一个generic resource validator成为新的唯一owner并迁移所有consumer。

这些declaration accepted后，本WO只逐字消费；实现者不得为了“让测试通过”删字段、改optional、扩大error string或加入`Record<string, unknown>`。

### 5.3 幂等、CAS与并发边界

- Domain是pure proposal engine，**不实现CAS**。它必须把exact before refs/revisions/digests和after write-set返回给ACT-004；repository才负责atomic compare-and-swap。
- 同一command identity + 同一canonical fingerprint在same durable fact上得到同一semantic proposal；不同fingerprint使用同key必须closed conflict。Domain不能拥有durable ledger，因此跨进程 replay判定依赖ACT-004 supplied fact。
- 两个并发 `beginAttempt`读取同一Operation revision，最多一个CAS commit；loser重读exact current后得到replay/conflict/invalid transition，不能last-write-wins或生成第二dispatchable Attempt。
- Operation与Attempt coupled settle必须一个transaction；不能先terminal Attempt再terminal Operation，也不能反向分两次“最终会一致”。
- different Operations在同Session可并行；本Domain不得建立Session全局mutex。相同Operation mutation由repository CAS串行化。
- terminal replay若 Contract选择zero-write，则proposal必须明确empty write-set；不能递增revision假装幂等。

### 5.4 crash / response-loss / restart

本任务是同步纯函数，所以自身没有进程外状态、partial commit、response-loss或restart恢复：这些维度对**source execution均为 N/A**。但proposal必须让ACT-004能够证明：

| Failure point | Domain truth | ACT-004后续责任 |
|---|---|---|
| proposal前崩溃 | no mutation | same command可重新计算 |
| proposal后、commit前崩溃 | no durable mutation | same preimage重新计算 |
| atomic commit成功、response loss | Domain不声称未知结果 | repository按same idempotency fact inspect/replay，不新Attempt |
| dispatch fence后receipt未知 | accepted before pair进入unknown/reconcile edge | 不自动dispatch/new Attempt |
| terminal commit后response loss | identical terminal binding得到no-op/replay | 不覆盖terminal、不重复resource/usage/effect |
| restart读到corrupt cross-link | closed corrupt-domain error，proposal write-set空 | fail closed；由recovery owner处理，不自修复 |

测试可在JSON serialize/deserialize边界重新调用pure reducer模拟restart，但不得声称这证明Store durability或crash atomicity。

## 6. 行为与边界

- record/command/result是closed descriptor；不得接受任意 prototype、getter、Proxy、class instance、symbol key、unknown extra field或coercion。
- `inputFingerprint`、dispatch/terminal/evidence digest、errorCode、reasonCode和causeRef必须有source-defined byte/character bounds；错误只返回safe bounded context，不回显原输入。
- 正文、binary、raw Model/Tool/Provider frame、secret、credential值、环境变量、绝对路径、native handle不得进入Operation/Attempt或fixture。
- usage/result/resolution等只保存exact opaque refs；Domain不得验证存在性、读取内容或latest-resolve。
- 不得把`JSON.stringify`默认行为、object insertion order、locale、wall clock或randomness当canonical truth。
- 不得捕获异常后返回“成功空proposal”；descriptor trap与malformed值必须closed reject且零alias/零mutation。
- Mock只证明pure Contract parity，不宣称lease、CAS、durability、encryption、Host policy或at-most-once external effect。

## 7. 验收

### 7.1 `FX-ITEM-04-002` closed target

在 `BLOCK-04-003-01/11` accepted后，fixture唯一path固定为：

```text
packages/sdk/test/fixtures/item-04/operation-attempt-transitions-v1.json
```

fixture root必须是exact JSON object：

```ts
interface OperationAttemptTransitionsFixtureV1 {
  readonly schemaVersion: 1;
  readonly sourceContractVersion: "1.0.0-rc.8" | string; // accepted amendment的exact version
  readonly operationStates: readonly string[];
  readonly attemptStates: readonly string[];
  readonly operationCommands: readonly string[];
  readonly attemptCommands: readonly string[];
  readonly operationMatrix: readonly TransitionCaseV1[];
  readonly attemptMatrix: readonly TransitionCaseV1[];
  readonly coupledCases: readonly CoupledCaseV1[];
  readonly descriptorCases: readonly DescriptorCaseV1[];
}
```

`TransitionCaseV1`、`CoupledCaseV1`、`DescriptorCaseV1` 的exact keys、value encodings和expected result union仍须与第5.2节Contract一起接受，不能由test自创。禁止comments、optional unknown metadata、implementation class names或raw body。

### 7.2 target exact case counts

以下计数是ACT-003最小验收门，必须与accepted command union逐项一致；若source Contract改变command set，应先修订本页和fixture schema，不能在实现中静默改数字：

- Operation exhaustive matrix：`6 states × 12 command families = 72` rows。
- Attempt exhaustive matrix：`7 states × 11 command families = 77` rows。
- coupled invariant/race/replay cases：exact `18` rows。
- descriptor/ref/bounds/alias adversarial cases：exact `24` rows。
- total：exact `191` fixture rows；root state/command arrays另做set equality，不计入rows。

12个Operation command families目标为：begin-first-attempt、cancel-prepared、fail-validation、settle-completed、settle-failed、settle-cancelled、mark-unknown、reconcile-completed、reconcile-failed、reconcile-cancelled、terminal-replay、public-retry-as-new-operation。11个Attempt families目标为：dispatch-fence、cancel-pre-dispatch、first-content、settle-committed、settle-failed、settle-cancelled、mark-unknown、reconcile-committed、reconcile-failed、reconcile-cancelled、terminal-replay。它们只是当前transition table的closed matrix target；最终discriminant必须来自accepted CTR，test不得按自然语言自行命名。

18个coupled cases至少一对一包含：prepared create、first Attempt attach、two concurrent begin winner/loser、dispatch fence、first content、三个settle、mark unknown、三个reconcile、pre-dispatch cancel、validation fail with zero Attempt、identical terminal replay、different terminal conflict、stale Operation revision、stale Attempt revision。不得用一个looped assertion替代每row literal expected before/after refs/write-set/error。

24个descriptor cases必须覆盖：missing/extra/symbol/inherited/accessor/class/array、throwing Proxy、getter count 0、explicit undefined、caller mutation、output freeze/no alias、invalid Operation ref、invalid Attempt ref、revision 0/-0/max+1/float/string、unknown state/command、mismatched operationRef、duplicate attemptRef、ordinal gap或非法ordinal、oversized safe string、duplicate/invalid opaque receipt ref。若Attempt grammar尚未accepted，对应cases不能伪造成功。

### 7.3 independent oracle

- fixture hand-authored；测试先closed-decode fixture并验证root exact keys、exact counts、uniquecase IDs、enum set equality和每个state×command pair恰好一次。
- expected record/ref/revision/write-set/error均为fixture literal；禁止调用candidate create/reducer/projector生成expected。
- test为 operation-ref import做source-conformance：ACT-003 source必须import accepted `./operation-ref.js`（按真实module path），且三candidate source不得出现accepted ID regex或第二 `validateOperationRef` declaration。
- independent reference只实现小型literal edge table和revision arithmetic；不得复制candidate switch/函数。
- 每case比较exact own keys、absence与explicit undefined、deep-freeze、no alias、input immutability、call count。JSON fixture无法表示的getter/Proxy/-0/bigint在test内手写，但仍占descriptor exact 24计数中的指定case IDs。
- race oracle以两个proposal对同一before revision + fake atomic winner演示最多一个commit；它只证明proposal/CAS handoff，不宣称真实repository并发。

### 7.4 positive / negative / cancel / terminal / concurrency / recovery

| 类别 | 必须通过 |
|---|---|
| positive | 所有accepted Operation/Attempt legal edges、paired after refs、projection和terminal linkage literal相等 |
| negative | 其余state×command全部closed `INVALID_TRANSITION`或accepted更高优先级error；write-set空 |
| cancel | prepared cancel零dispatch/零Attempt或paired prepared Attempt cancel按Contract；post-dispatch cancel不得伪装pre-dispatch |
| terminal | completed/failed/cancelled及Attempt committed/failed/cancelled immutable；identical replay零写，different binding conflict |
| unknown/reconcile | unknown只能reconcile；evidence digest mismatch拒绝；不得自动new Attempt |
| concurrency | same Operation stale begin/settle loser零commit；different Operation proposals相互独立 |
| recovery | serialize/reload后同preimage同result；corrupt cross-link fail closed；纯函数crash/restart自身N/A |
| safety | descriptor traps不throw/getter0；no secret/body/path/raw frame；safe error有界 |

### 7.5 唯一 write allowlist / denylist

#### 7.5.1 解锁后建议的唯一 allowlist

Plan先接受fixture producer修订后，本任务应且只应修改：

```text
packages/sdk/src/session/domain/operation.ts
packages/sdk/src/session/domain/attempt.ts
packages/sdk/src/session/domain/transitions.ts
packages/sdk/test/fixtures/item-04/operation-attempt-transitions-v1.json
packages/sdk/test/item-04/operation-state.test.ts
```

当前Plan只允许其中四个并把fixture误列input，因此**此allowlist尚不生效**；执行者不能凭本页提前创建fixture。

#### 7.5.2 exact denylist

```text
packages/sdk/src/session/domain/operation-ref.ts
packages/sdk/test/fixtures/item-04/operation-ref-v1.json
packages/sdk/test/item-04/operation-ref.test.ts
packages/sdk/src/kernel/identity.ts
packages/sdk/src/session/application/**
packages/sdk/src/session/ports/**
packages/sdk/src/session/public*.ts
packages/sdk/src/host/**
packages/sdk/src/storage/**
packages/sdk/src/testing/**
packages/sdk/src/index.ts
packages/sdk/etc/**
packages/sdk/api/**
crates/**
docs/product/**
docs/items/ITEM-*/**
```

例外仅是设计阶段维护本 `WO-ITEM-04-003.md`；未来产品执行不得修改任何docs。禁止新增barrel/public export、package/API report、repository、Memory adapter、Host/Rust、迁移脚本或其他fixture/test。

### 7.6 Direct validation argv

下面命令只在 blockers关闭、五文件存在后执行。所有命令 cwd 固定 `/Users/yijunwang/code/prologue`，环境固定 `CI=1`、`NO_COLOR=1`；不得通过package script隐藏额外文件或放宽compiler flags。

#### 7.6.1 focused Vitest

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-04/operation-state.test.ts"]
```

- timeout：`180000 ms`
- success：exit `0`，exact `191` fixture rows和所有in-test adversarial cases executed，no skipped/todo/only。

#### 7.6.2 predecessor regression

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-04/operation-ref.test.ts"]
```

- timeout：`120000 ms`
- success：exit `0`，accepted operation-ref全部cases保持通过。

#### 7.6.3 direct ES2024 strict TypeScript

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--noEmitOnError","--target","ES2024","--lib","ES2024","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/session/domain/operation-ref.ts","packages/sdk/src/session/domain/operation.ts","packages/sdk/src/session/domain/attempt.ts","packages/sdk/src/session/domain/transitions.ts","packages/sdk/test/item-04/operation-state.test.ts"]
```

- timeout：`180000 ms`
- success：exit `0`，无emit、无diagnostic、无tsconfig ambient drift。

#### 7.6.4 scoped whitespace

```json
["git","diff","--check","--","packages/sdk/src/session/domain/operation.ts","packages/sdk/src/session/domain/attempt.ts","packages/sdk/src/session/domain/transitions.ts","packages/sdk/test/fixtures/item-04/operation-attempt-transitions-v1.json","packages/sdk/test/item-04/operation-state.test.ts"]
```

- timeout：`60000 ms`
- success：exit `0`。

本任务无Rust output、无Rust consumer，因此Rust compile/test为真实 `N/A`；新增Rust gate属于越界。lint命令须由ITEM-01 accepted package tooling提供；本WO不得发明脚本。上述JSON argv必须能被`JSON.parse`，执行器逐元素原样传参，不经shell重组。

### 7.7 Definition of Done 与 handoff

#### 7.7.1 设计解锁 DoD

- [ ] `BLOCK-04-003-01～12` 全部由各唯一source owner accepted，Contract/Behavior/Plan/Architecture版本和SHA回填本页。
- [ ] CTR给出第5.2节byte-exact declarations、closed error precedence、cross-ref revision和preimage spec。
- [ ] Attempt ref只有一个accepted value owner；ACT-003只消费，不复制。
- [ ] `FX-ITEM-04-002` producer和五文件allowlist唯一、无重叠。
- [ ] public retry/new Operation与architecture internal retry/new Attempt语义一致。
- [ ] 本页随后评审改为 `设计状态=ready`；此前任何产品写入均越界。

#### 7.7.2 执行 DoD（仅解锁后适用）

- [ ] exact五文件patch；三source无I/O/Clock/randomness/application/Host/repository依赖。
- [ ] operation refs唯一import accepted validator；operation-ref三文件与kernel byte-identical。
- [ ] records/results fresh deep-frozen、closed keys、无alias；descriptor trap non-throwing/getter0。
- [ ] exact 72+77+18+24=`191` fixture rows通过，independent oracle不由candidate生成expected。
- [ ] legal/illegal/cancel/terminal/unknown/reconcile/replay/concurrency/reload/safety矩阵全部通过。
- [ ] coupled proposal含exact CAS preimage/write-set，不分步声称atomic；pure crash/restart边界明确N/A。
- [ ] 四组direct argv按cwd/env/timeout执行且exit `0`；无skip/todo/only。
- [ ] diff只含五文件，无public/API/package/上游Contract/其他Item改动。

#### 7.7.3 ACT-004 handoff

交付给 `WO-ITEM-04-004` 的只能是accepted frozen Domain records、closed commands、atomic proposal/result和focused fixture。ACT-004负责idempotency ledger、Clock injection、lease、repository atomic CAS、response-loss inspect/replay及public error mapping；不得deep-copy reducer或另建state table。若ACT-004需要改变字段、revision、transition、error、安全或owner，先回到CTR/BEH和本WO修订，不能在application层适配出第二事实。

## 8. 失败与恢复

- 当前 `incomplete / blocked` 时任何五文件产品写入都属于越界；发现试验代码也只能作为审计输入，不能反向替代CTR、BEH或fixture oracle。
- 纯Domain在proposal前后崩溃均没有durable partial state；同accepted preimage可重算。atomic commit、response loss、restart inspect和external effect at-most-once全部由ACT-004负责，本任务不得用Memory fake声称已证明。
- dispatch后证据不全只能提出unknown/reconciliation状态；不得自动new Attempt、换idempotency key或把timeout直接写成failed。
- corrupt record/cross-link、source SHA漂移、Attempt ref owner缺失、需要第六文件或任何Contract变化时，write-set保持空并停止执行，交回第0节唯一owner。
- terminal replay只按accepted identical binding返回no-op/replay；无法证明相同时fail closed，不覆盖已有terminal事实。

## 9. 开工顺序

1. source owners按第0节顺序接受最小修订；重新审计SHA与consumer，不写产品。
2. 设计Agent把accepted declarations逐字投影到本WO、fixture schema和direct argv；通过docs review后才可设design ready。
3. 所有前置 accepted 且README execution row明确ready后，执行者领取exact五文件。
4. 实现中若发现需要新字段、第二ref owner、不同revision联动、额外error、I/O、repository或第六文件，立即停止并把gap交回唯一source owner。
5. 完成交付只报告改动文件、四组命令结果和未决Contract；不生成额外结果目录。
