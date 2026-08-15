# WO-ITEM-04-009 Recovery classifier / safe status projection

> 本页已冻结 CTR-ITEM-04-007 observation / window / 18-code reason / consistent-read Port / FX-007/011。WO-003～008 与 ITEM-02 Clock 已 accepted。第 4～8 节是 execution Contract。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-04` / `ACT-ITEM-04-009` |
| 设计状态 | `ready` |
| 执行状态 | `done` |

**最终验收：`ACCEPT`。** 首次 scoped review REJECT（capability fail-open、union truth、terminal binding）。定点修正后 classifier 134/134、status 100/100、scoped tsc 与 7.7.5–9 绿。review 补测：missing capability 即使 source degraded=0 仍 degraded；window union 按 observation 投影；CLOCK_UNSAFE 不映射 corrupt。
| 优先级 / Milestone | `P0` / `M2` |
| 当前基线 | ITEM-04 Contract `1.0.0-rc.15` / Behavior `1.0.0-rc.16` / Plan `1.0.0-rc.15` / observation `1` / classification `1` / status snapshot `1` / FX-007 `1` / FX-011 `1` |
| 直接前置 | WO-ITEM-04-003～008 `done/accepted`（008 `b17b725`）；accepted ITEM-02 `ClockPort` / `HostCapabilityRequest` |
| 直接后继 | ACT-010 Memory parity、ACT-011 native window、ACT-014 public composition、Runtime startup；ITEM-03 model call、ITEM-05 Function、ITEM-17 Subagent、ITEM-25 Headless、ITEM-27 App status、ITEM-30 migration |

## 0. 当前裁决与 exact blockers

**可开始开发。** ACT-009 的真实唯一 owner 是：对已经由各authoritative owner产出的durable safe facts做pure recovery classification，以及把同一只读consistent window投影成bounded Runtime/Session recovery status。它不扫描raw repositories，不写Operation/Event/Resource/Usage/Attachment/GC ledger，不调用Provider/Tool/Effect/Host，不执行resume/retry/reconcile/cleanup，也不生产App status-bar DTO。

CTR-ITEM-04-007 `1.0.0-rc.15` 已删除 `evidenceRefs` / caller `hostManifestDigest`，改为 closed observation + `decision + health` + 18-code reasons + 七文件 allowlist。scripted `RecoveryStatusSourcePort` / `RecoveryCapabilityTruthPort` 对本 WO 足够；Memory 生产窗口归 ACT-010，native SQLite same-DB snapshot 归 ACT-011。ITEM-02 不为本切片新增 generic 跨 store 事务。

**已关闭**

| ID | 关闭依据 |
|---|---|
| `BLOCK-04-009-01` | WO-003～008 均 `done/accepted`（008 `b17b725`）。本页只消费第 5.1 节 narrow projections |
| `BLOCK-04-009-02` | ACT-002 `inspectRecovery` / `get` 已 accepted。factory 绑定 owner；scope 只 `{kind:"runtime"}` 或 `{kind:"session",sessionRef}`；missing/foreign 同形 `SESSION_NOT_FOUND`；ACT-009 不读 Session repository |
| `BLOCK-04-009-03` | WO-003 accepted single aggregate / terminal / reconcile。第 5.1 节 `RecoveryOperationFactV1` 是 safe projection，classifier 不解析 raw aggregate |
| `BLOCK-04-009-04` | WO-004 accepted repository / command facts。第 5.1/5.2 节只读 projection；ACT-009 repository/commit/lease calls 0 |
| `BLOCK-04-009-05` | accepted `validateAttemptRef`；observation attempts max32、ordinal 升序、至多一个 controlling nonterminal；classifier 不 mint/normalize/latest-resolve |
| `BLOCK-04-009-06` | 第 5.1 节 `RecoveryExternalOutcomeV1` closed proof。Abort/exception/absence ≠ `known-not-dispatched` |
| `BLOCK-04-009-07` | terminal 只比较 `receiptDigest` / `terminalBindingDigest` / state；不读 raw response/body/tool args |
| `BLOCK-04-009-08` | P0 收窄为 Operation-owned `externalOutcome`。不复制 ITEM-12/14 Effect ledger；后继 Effect owner 只投影进同一 closed union |
| `BLOCK-04-009-09` | WO-005 accepted。第 5.1 节 event summary：pending ≠ external unknown；gap/corruption 不由 classifier 修复 |
| `BLOCK-04-009-10` | ACT-006 只交 error/gap vocabulary。durable 事实来自 ACT-005 reader；ACT-009 subscriber/wake calls 0。Plan 不再把 006 当 durable predecessor |
| `BLOCK-04-009-11` | WO-007 accepted。第 5.1 节 resource summary / binding digest；ResourceStore/read/chunk calls 0 |
| `BLOCK-04-009-12` | WO-008 accepted `available/purging/purged/cleanup-pending`。cleanup/reconciliation 只消费 summary；destroy/inspect/cleanup/GC calls 0 |
| `BLOCK-04-009-13` | 第 4.9/5.2 节：`cleanupPendingCount` 由 source 一次给出（Session key-destroyed + resource cleanup）；`resourceReconciliationRequiredCount` 单独计 unknown。ACT-009 不列举/删除 resource |
| `BLOCK-04-009-14` | 第 5.2 节 semantic `readWindow` 已冻。本 WO 七文件用 scripted consistent window。Memory 归 ACT-010，native same-DB snapshot 归 ACT-011。ITEM-02 不新增 generic 跨 store txn；顺序 get/recheck 仍不合格 |
| `BLOCK-04-009-15` | public/classify 删除 `evidenceRefs` 与 caller `hostManifestDigest`。只接受 closed observation + `RecoveryCapabilityTruthV1` |
| `BLOCK-04-009-16` | 第 5.3 节 `RecoveryCapabilityTruthPort` 是 009-owned 消费缝。只返回 digest + available/missing/incompatible。本 WO 用 fake；生产 adapter 后置，009 不 import `validateHostManifest` |
| `BLOCK-04-009-17` | observation 携带 dispatch 冻结的 `requiredCapabilities` + optional `dispatchManifestDigest`。missing/drift → degraded/reconcile，不 silent fallback |
| `BLOCK-04-009-18` | 第 5.4 节 orthogonal `decision + health`；status scalar 由第 4.9 节 precedence 计算 |
| `BLOCK-04-009-19` | 第 4.5/5.4 节 closed 18-code、priority、unique max8、digest binding |
| `BLOCK-04-009-20` | 第 4.6 节 exact matrix。`resumable` ≠ 自动 dispatch |
| `BLOCK-04-009-21` | 第 4.9 节 `degraded > attention_required > running > idle` |
| `BLOCK-04-009-22` | 第 5.5 节 six exact counts。禁止从 limited items 反推 |
| `BLOCK-04-009-23` | factory 绑定 owner。public scope 无 OwnerScope。foreign/absent 同形。`itemLimit=0` 仍跑 window/capability/Clock |
| `BLOCK-04-009-24` | 第 4.8 节 `updatedAtMs DESC → ref.id ASC → revision DESC`，limit `0..64`，full counts + bounded items + window digest |
| `BLOCK-04-009-25` | accepted `ClockPort`（WO-02-009/012）。一次 sample 只填 `checkedAtMs`；`stateDigest` 排除它 |
| `BLOCK-04-009-26` | status 接受 `AbortSignal`。timeout 只 external abort。错误含 `RECOVERY_STATUS_INVALID/CANCELLED` 与第 4.10 节 precedence |
| `BLOCK-04-009-27` | 第 4.4 节 FRAME/SHA-256 preimages。禁止 `JSON.stringify` / locale / self-hash expected |
| `BLOCK-04-009-28` | `classify` 纯 sync。只有 status API 经只读 Port 异步 |
| `BLOCK-04-009-29` | Plan `1.0.0-rc.15`：`FX-ITEM-04-007` 由 ACT-009 唯一生产；ACT-011 只消费 |
| `BLOCK-04-009-30` | Plan 接受 `FX-ITEM-04-011` exact96，ACT-009 唯一生产 |
| `BLOCK-04-009-31` | Plan 接受第 7.6 节 exact 七文件。Port 是 read-only seam，不是 repository alias |
| `BLOCK-04-009-32` | 第 2.3 节 startup handoff 已冻。本 WO 不实现 Runtime lifecycle。startup 只分类，Provider/Tool/Effect/recovery write 0 |
| `BLOCK-04-009-33` | ACT-010/011 消费 FX-007/011 与第 5 节 Port。Memory `securityEvidence="none"`。本 WO 不实现它们 |
| `BLOCK-04-009-34` | public 只暴露 `RecoveryStatusApi.inspect`。consumer 得 decision 后仍走各自显式 command。无 UI DTO |
| `BLOCK-04-009-35` | 本轮重 pin 第 3.1 节 working-tree SHA。七文件由 execution 创建，不得发明第二 projection |

**仍开放**

无设计/执行 blocker。ACT-010/011/014 与 Runtime startup 是后继消费者，不是本 WO 七文件开工前置。

## 1. 功能与目标

### 1.1 最终用户结果

- Runtime启动或App查询时，可稳定看到哪些Operation可安全继续本地编排、哪些已有terminal local truth、哪些必须人工/显式reconcile。
- Status在Runtime或单Session范围内给出有界安全摘要：running、terminal-local pending、reconciliation、degraded与cleanup counts，以及最多64个Operation items。
- 缺capability或source coverage时fail closed为degraded/reconciliation；corrupt cross-link/digest不会被误报为healthy或自动修复。
- 同一durable facts与capability truth在重启前后得到相同classification/state digest；查询时间只作展示。

### 1.2 明确非目标

- 不创建、修改、settle、retry、resume、reconcile或cancel Operation/Attempt，不append/read-repair Event，不publish/read/delete Resource，不destroy key或运行GC。
- 不调用Provider、Model adapter、Tool、MCP、Effect executor、Host command、network、filesystem、repository writer、lease或mutation queue。
- 不保存subscriber/wake queue、不恢复一次性grant、不自动重发未知副作用、不把`resumable`解释为startup auto-dispatch。
- 不读取正文、raw Provider/Tool frame、event payload、resource chunks、secret、key、path、owner、Host identity/attestation/commands或raw cause。
- 不提供status-bar route、copy、color、action、layout、draft、split-view或AppData entity；这些由ITEM-27/App组合。

## 2. 必要背景与系统边界

### 2.1 requirement与architecture anchor

| Anchor | 本WO必须证明的事实 |
|---|---|
| `A-13` | 不确定副作用进入reconciliation，自动重放数为0 |
| architecture §5.3 | Operation/Attempt unknown只可显式reconcile，terminal local replay不再次外调 |
| architecture §6 | Runtime startup在ready前scan/classify，但不发Provider/Tool请求或恢复grant |
| architecture §9 | dispatching无durable receipt→reconciliation；known receipt只读回，不重放effect |
| `CTR-ITEM-04-007` | bounded owner-bound classifier/status，stable errors、safe digests、no UI DTO |
| `BEH-ITEM-04-005/006/010/018` | every-fence、resource/key-first cleanup、unknown/degraded与zero recovery execution |

### 2.2 唯一owner矩阵

| Fact / capability | 唯一写 owner | ACT-009关系 |
|---|---|---|
| Operation/Attempt aggregate、command stage、dispatch/terminal state | ACT-003/004 | 只消费safe recovery projection |
| canonical Event sequence/cursor/intent | ACT-005 | 只消费tail/gap/projection summary；ACT-006 queue不持久化 |
| ResultResource manifest/stage/binding | ACT-007 | 只消费safe digest/state summary |
| retention/purge/orphan/cleanup | ACT-008 | 只消费aggregate safe summary；effect calls0 |
| Session scope/purge cleanup | ACT-002/012-A | 只验证scope并计数，不写Session |
| external Provider/Tool/Effect outcome | respective executor/Effect owner | 只消费closed proof，不查询/执行external status |
| verified Host capability truth/Clock | ITEM-02 | 通过narrow Port读取，不复制manifest validator |
| recovery classification/status | ACT-009 | 本WO唯一计算owner；没有durable ledger |
| App view/status-bar state | ITEM-27/App | 只消费snapshot，不进入SDK type |

### 2.3 唯一调用链

```text
Runtime startup after verified identity + migrations
→ owner-bound RecoveryStatusSourcePort.readWindow(context="startup")
→ RecoveryCapabilityTruthPort.inspectRequired
→ pure RecoveryClassifier.classify(each bounded observation)
→ startup receives decisions only
→ RuntimeReady

Provider / Tool / Effect / retry / reconcile / cleanup calls = 0
```

```text
App adapter
→ public RecoveryStatusApi.inspect(scope, itemLimit, signal)
→ owner-bound consistent read window
→ one verified capability truth + one Clock reading
→ pure classify items + validate full aggregate counts
→ status precedence + state digest
→ immutable bounded snapshot
→ App combines with ITEM-27 view profile
```

禁止链路：`classifier → repository/Host/executor`、`status → commit/append/destroy/gc`、`App → source Port/capability manifest`、`startup decision → automatic dispatch`。

### 2.4 producer / consumer handoff

| Producer | ACT-009消费 | ACT-009产出 | Consumer |
|---|---|---|---|
| ACT-004 | Operation/Attempt/command/external-outcome projection | decision + health + reasons | Runtime/ITEM-03/05/17/25 |
| ACT-005 | event tail/gap/projection intent summary | corrupt/degraded/local-terminal classification | recovery/status |
| ACT-007/008 | resource binding/stage/purge/cleanup summary | cleanup/reconcile counts | App/Runtime |
| ITEM-02 | request verdicts + Clock | capability health/checked time | status snapshot |
| ACT-010/011 | same Port implementation | parity/storage window | tests/runtime |
| ACT-014 | public read-only facade | status handle | ITEM-27/30 Apps |

## 3. 架构位置与调用链

### 3.1 current source pins

这些 SHA 证明本轮冻结输入。execution 不得改这些文件；若维护者另改 Contract/Plan，必须先重审本页。

| Source | SHA-256 | disposition |
|---|---|---|
| `AGENTS.md` | `f04bfe5760353b1c509b9422c0ce5a5e7911b4d096440889fd3129936c624a39` | 开发/文档边界 |
| `docs/product/requirements.md` | `c90d68e9d535cf79be84b83f4f3f1b41c4a31dab6effbafa78ea8b13f896a762` | A-13/consumer scope |
| `docs/product/architecture.md` | `8a9371ad9aaebf7c6bfae28d34613d4c8a3afae1002a7ef13ee58ced060c8bce` | startup/Operation/Effect recovery hard rules |
| ITEM-02 `contract.md` | `2abcd31351c694f7a6f265767df9ed634abdf41e6ae160591f6676b352f1cfb5` | verified capability/Clock 唯一 source |
| ITEM-04 `plan.md` | `d0a361b3c81c00cccc08fb5ec8cea9eec21247eaddb3cc0af6b5e9ccd33e788d` | ACT-009 七文件与 FX-007/011 唯一 producer |
| ITEM-04 `contract.md` | `446968cca253163909418e3a6636508b8dc9847ff1e3fde6de61e5eb485bd2ea` | CTR-007 closed observation / window / 18-code |
| ITEM-04 `behavior.md` | `bad1a0b3c79d8aa2550855ab2a45cb570386565cd4ef36889eee323ae99e14f3` | BEH-005/006/010/018 |
| WO-003 / 004 | `2772d2934e2a867e98a052504c3225ca6712d43e26c7be7e33a56706a0d20cfb` / `8fe9b4c0d94195282636ab76182db31113fcfd60a095493c7982586894419fcd` | Operation pure/application accepted |
| WO-005 / 006 | `c48cba300ad2d9bbb214e7295bc868d52be9f1d7b0dfaa807c2076e0b1c05e02` / `1e46fb4c41301750f15ed6887402fd225a5a8ce0fdeae13bdd15aede34fb6bc5` | Event durable/ephemeral accepted |
| WO-007 / 008 | `e560bdbbd75c46ca20321c4e53e6003f3bdb046a69c6411a0712308e6d055b34` / `ea7a3fe89a35233979d0d5f18f590a18f4ed5126af2e1c1ad020706608ac3785` | Resource/purge accepted |

### 3.2 Adeptify reference disposition

| Reference | SHA-256 | 可取 / 禁止照搬 |
|---|---|---|
| `task-command/run-recovery-snapshot-owner.ts` | `6f34f527fb79b7a1a87bfece89b409b54958ef520ed1b16bfaea8c0be8c1023f` | 可取dispatch前freeze exact context；禁止file store/TaskBoard write进入classifier |
| `session/session-recovery.ts` | `820ed1d36100bfb5fda177ff55d9b84d63b41c1605179daa18baac997a034b78` | 说明旧recovery会执行写入；ACT-009明确不复制，真实repair仍归source owner |

本WO只吸收“事实先冻结、unknown不重放、状态安全投影”的行为，不复制Adeptify文件路径、lock、catalog repair、TaskBoard或product status。

## 4. 技术逻辑

### 4.1 模块职责

| Module | 只负责 | 禁止 |
|---|---|---|
| `application/recovery-classifier.ts` | closed decode、observation relation、pure decision/health/reasons/digest | Promise I/O、source read、Clock、write/executor、第二state machine |
| `application/recovery-status.ts` | status input、read-only window、capability truth、one Clock、classification aggregation/projection | repair/retry/reconcile/cleanup、UI DTO、raw repository |
| `ports/recovery-status-source.ts` | owner-bound consistent observation window与verified capability verdict seam | writer/generic repository/raw manifest/Host/Store/lease/owner exposure |
| classifier test | FX-007 loader、independent classification/preimage oracle、mutation-kill | fake external effect或candidate-generated expected |
| status test | FX-011 loader、consistent-window/cancel/concurrency/source fake | UI snapshot、wall timer、writer/security claim |

### 4.2 closed decode与source coverage

1. outer descriptor必须plain closed own-data；missing/extra/symbol/inherited/accessor/class/array/Proxy/coercion/explicit undefined均拒绝，getter调用0。
2. exact refs只调用accepted unique validators；revision safe integer `1..2147483647`，digest exact lowercase SHA-256。
3. Operation是mandatory authoritative source；缺/foreign/malformed不是“idle”。Attempt/Event/Resource/external source按observation `coverage`验证required/not-required/available。
4. attempts max32，按ordinal升序且refs/revisions/cross-links exact；至多一个controlling nonterminal Attempt。terminal history不能含unknown/newer gap。
5. required capability requests max16、code-unit sorted unique，必须是dispatch source冻结的exact requests；current truth rows同序同数量。
6. event/resource summaries只比较safe counts/refs/digests/state；不读取payload/chunks/raw receipt。
7. any relation/digest/impossible state先返回`RECOVERY_EVIDENCE_CORRUPT`；不能降级成empty/idle或跳过item。

### 4.3 authoritative observation window

- `readWindow`必须在一个authoritative read transaction/snapshot generation上生成Session scope verdict、full aggregate counts、bounded Operation observations、resource cleanup summary与required capability union。
- window只能是mutation线性化前的完整old或后的完整new。Operation N + Attempt N+1、terminal aggregate + old event intent、purged body + available control等torn组合非法。
- public `itemLimit`只限制returned observation rows，不限制full counts。Port不得先取64项再由Application推断全局status。
- window不持久化新的recovery projection/ledger；它是现有authoritative records的read-only semantic projection。若storage无法做consistent snapshot，本WO保持blocked。
- stable source order exact `operation.updatedAtMs DESC → operationRef.id code-unit ASC → operationRef.revision DESC`；itemLimit0返回items[]但full counts仍exact。

### 4.4 exact canonical preimages

`FRAME(bytes)=u32be(byteLength)||bytes`；string先UTF-8，integer canonical unsigned decimal ASCII，optional absence用literal`-` frame；arrays按accepted order逐项FRAME。不得用`JSON.stringify`、object insertion order、locale或caller hash。

```text
recovery-observation-digest-v1 = SHA256(
  FRAME(UTF8("prologue-recovery-observation-v1")) ||
  FRAME(operationFactDigest) || FRAME(attemptSetDigest) ||
  FRAME(eventFactDigest-or-dash) || FRAME(resourceFactDigest-or-dash) ||
  FRAME(externalOutcomeDigest) || FRAME(sourceCoverageDigest) ||
  FRAME(requiredCapabilitySetDigest)
)

recovery-classification-digest-v1 = SHA256(
  FRAME(UTF8("prologue-recovery-classification-v1")) ||
  FRAME(context) || FRAME(observationDigest) ||
  FRAME(decision) || FRAME(health) || FRAME(each ordered reasonCode)
)

recovery-status-state-digest-v1 = SHA256(
  FRAME(UTF8("prologue-recovery-status-state-v1")) ||
  FRAME(scopeDigest) || FRAME(windowDigest) || FRAME(capabilityTruthDigest) ||
  FRAME(status) || FRAME(all six decimal counts) ||
  FRAME(truncated ? "1" : "0") || FRAME(each classificationDigest)
)
```

`checkedAtMs`明确不进入state digest；同durable window/capability truth/itemLimit得到相同digest，Clock前进只改变display field。scope/itemLimit改变会改变window/state digest。

### 4.5 closed reason vocabulary与order

`RecoveryReasonCode` exact闭集与priority如下，输出只保留适用项、unique、按此表顺序、最多8项：

| Priority | code | meaning |
|---:|---|---|
| 1 | `source_projection_incomplete` | required safe projection unavailable，但shape未corrupt |
| 2 | `required_capability_missing` | current verified truth不能满足frozen required request |
| 3 | `capability_manifest_drift` | dispatch-time/current manifest binding drift且不能安全resume |
| 4 | `operation_reconciliation_required` | authoritative Operation已在reconciliation state |
| 5 | `attempt_outcome_unknown` | controlling Attempt unknown或dispatch outcome不可证明 |
| 6 | `external_outcome_unknown` | executor/effect proof unknown |
| 7 | `resource_outcome_unknown` | stage/purge/body relation影响operation且unknown |
| 8 | `event_gap_detected` | canonical event window有gap且不可由pending intent解释 |
| 9 | `terminal_receipt_available` | exact terminal external receipt已durable，可local settle/replay |
| 10 | `terminal_operation_committed` | Operation/Attempt terminal facts exact一致 |
| 11 | `event_projection_pending` | authoritative business fact已存在，event append intent未完成 |
| 12 | `resource_publish_pending` | terminal-bound resource publication可local finish，无second external effect |
| 13 | `current_runtime_active` | live context有accepted current-runtime liveness proof |
| 14 | `dispatch_proved_not_started` | fence存在但executor证明zero external dispatch |
| 15 | `attempt_prepared_no_dispatch` | Attempt prepared且dispatch fence不存在 |
| 16 | `operation_prepared_no_attempt` | Operation prepared且Attempt count0 |
| 17 | `resource_cleanup_pending` | key destroyed、only ciphertext cleanup remains；不改变operation decision |
| 18 | `orphan_reconciliation_pending` | unpublished stage unknown，须source owner reconcile |

reason不是UI copy或next action；consumer不得依据单个reason绕过decision/health与原owner command。

### 4.6 exact classifier decision matrix

先执行shape/digest/cross-link validation；corrupt直接error，不产classification。合法input按首个matching row决定：

| Priority | observation | decision | health | required reasons / external calls |
|---:|---|---|---|---|
| 1 | required coverage/capability missing或manifest drift，且不能证明terminal-local完整 | `reconciliation_required` | `degraded` | gap reasons；calls0 |
| 2 | Operation=`reconciliation_required`或Attempt=`unknown` | `reconciliation_required` | complete或degraded | exact unknown reasons；calls0 |
| 3 | dispatch/external/resource outcome unknown | `reconciliation_required` | `complete` | corresponding unknown；calls0 |
| 4 | Operation terminal + controlling terminal Attempt + terminal bindings exact | `terminal_local` | `complete` | `terminal_operation_committed`；calls0 |
| 5 | nonterminal Operation但exact terminal receipt/resource result已durable且binding一致 | `terminal_local` | `complete` | terminal receipt，可含projection pending；calls0 |
| 6 | context=`live`且current-runtime liveness proof、fence/outcome relation exact | `resumable` | `complete` | `current_runtime_active`；只表示继续观察，不新dispatch |
| 7 | dispatch fence + unique source proof `known_not_dispatched` | `resumable` | `complete` | `dispatch_proved_not_started`；执行仍需显式owner command |
| 8 | Attempt prepared、无dispatch fence、external outcome=`not_applicable` | `resumable` | `complete` | `attempt_prepared_no_dispatch` |
| 9 | Operation prepared、Attempt count0、external outcome=`not_applicable` | `resumable` | `complete` | `operation_prepared_no_attempt` |
| 10 | fence存在但startup无liveness/known-not-dispatched/terminal proof | `reconciliation_required` | `complete` | `external_outcome_unknown` |

`terminal_local`只表示无需再次发生external effect；它不授权ACT-009 commit terminal/Event/Resource。`resumable`只表示source owner可从已知pre-dispatch/local state继续其既有显式流程；startup和status inspect外部调用始终0。

### 4.7 Event / Resource / cleanup interpretation

- authoritative Operation terminal + durable event intent pending：仍`terminal_local`，reason `event_projection_pending`；actual append只归ACT-005 writer owner。
- Event gap、digest/cursor generation mismatch：若是malformed/torn则`RECOVERY_EVIDENCE_CORRUPT`；well-formed known gap影响该Operation则reconcile，ACT-009不跳cursor/补event。
- complete published Resource binding可支持terminal-local；unpublished stage且external outcome unknown→reconcile；releasable orphan只进入cleanup summary，不让Operation自动terminal。
- purge `keyDestroyed=true,cleanup=pending`只增加cleanup count/reason，正文仍不可读；`destruction_unknown`增加resource reconciliation count，绝不调用Host inspect/destroy。
- cleanup pending本身不是degraded或attention；resource outcome unknown才是attention。capability/source缺口使status degraded。

### 4.8 status window、scope、limit与concurrency

- public scope exact `{kind:"runtime"}`或`{kind:"session",sessionRef}`；owner由factory绑定。itemLimit integer`0..64`，拒绝-0/float/string/coercion。
- source full counts在一个window内计算；observations按第4.3节order，最多itemLimit。`truncated = relevantOperationCount > items.length`。
- status items保持source order，不按classification重新排序；否则limited window无法证明全局severity top-N。UI可在自己的view state排序，不能改变state digest。
- concurrent mutation只允许整个old或new window。两次inspect可返回不同window/state digest；单次不得混合。ACT-009不CAS/retry-to-stability或持lease。
- itemLimit0仍执行window/capability/Clock并返回full counts、items[]与正确truncated；不是fast empty/idle。

### 4.9 status precedence与exact counts

full window必须提供并由Application关系校验：

1. `runningOperationCount`：Operation state `prepared|running`，不含reconciliation/terminal。
2. `terminalLocalPendingCount`：nonterminal record已有exact terminal-local fact，等待原owner local commit/projection。
3. `reconciliationRequiredCount`：Operation/Attempt/external outcome要求reconcile。
4. `degradedOperationCount`：required source/capability不完整的Operation；可与reconciliation count重叠。
5. `cleanupPendingCount`：Session/Resource key已destroyed、只剩cleanup。
6. `resourceReconciliationRequiredCount`：purge/stage/resource authority outcome unknown。

status exact precedence：

```text
if source/capability global degraded OR degradedOperationCount > 0 => degraded
else if reconciliationRequiredCount > 0 OR resourceReconciliationRequiredCount > 0 => attention_required
else if runningOperationCount > 0 OR terminalLocalPendingCount > 0 OR cleanupPendingCount > 0 => running
else => idle
```

`degraded`优先不隐藏attention counts；App仍可同时展示reconciliationRequiredCount。scalar status不是完整状态机，不可写回任何entity。

### 4.10 error precedence、cancel与timeout

| Priority | condition | result / calls |
|---:|---|---|
| 1 | malformed public scope/limit/signal descriptor | `RECOVERY_STATUS_INVALID`；source/capability/Clock0 |
| 2 | pre-aborted | `RECOVERY_STATUS_CANCELLED`；all Ports0 |
| 3 | Session absent/foreign | `SESSION_NOT_FOUND`；capability/Clock0，safe same shape |
| 4 | mandatory Operation/read-window capability unavailable | `RECOVERY_CAPABILITY_MISSING`；no partial snapshot |
| 5 | source/capability output malformed、digest/cross-link/torn window | `RECOVERY_EVIDENCE_CORRUPT`；no classification/snapshot |
| 6 | abort during/after read-only Port | `RECOVERY_STATUS_CANCELLED`；writes/effects0；safe rerun |
| 7 | Clock unsafe/malformed | accepted Clock error；snapshot absent |
| 8 | valid window | immutable classification/status |

timeout只由caller触发AbortSignal；本Action无timer/deadline。read-only response loss可显式重调，无idempotency key/ledger。Port raw error/exception只映central safe error，不回显owner、manifest、fact、path或raw cause。

### 4.11 crash / response-loss / restart

| point | durable mutation | restart/retry |
|---|---:|---|
| classifier validation/decision任一点 | 0 | same input exact same output/error |
| readWindow调用前/中response loss | 0 | caller可重调；不创建command fact |
| window返回、capability读取前crash | 0 | 丢弃ephemeral window并重读 |
| capability返回、Clock前crash | 0 | 重读完整window+truth，不缓存partial |
| Clock后、snapshot response loss | 0 | 重调；state digest由facts决定，checkedAt可变 |
| concurrent upstream commit | upstream owner only | 单次old或newwindow；下次可能new digest |
| Runtime restart | 0 | startup context重新分类；old current-runtime liveness proof不得沿用 |

本WO crash/recovery全部是read-only N/A mutation boundary；它不能用“recovery”名称建立recovery ledger、lease或startup loop。

## 5. Contract

### CTR-ITEM-04-007

**Surface：** pure `RecoveryClassifier.classify` + `RecoveryStatusApi.inspect`；`RecoveryStatusSourcePort` / `RecoveryCapabilityTruthPort` 只读缝；无 repository / Host / executor。

**输入 / 输出：** closed observation + capability truth → `decision + health` + ≤8 reason codes；owner-bound scope + `itemLimit ∈ [0,64]` + signal → six full counts + ≤64 items + `stateDigest`。无 `evidenceRefs`、caller manifest、OwnerScope、body、raw receipt。

**稳定错误：** `RECOVERY_STATUS_INVALID`、`RECOVERY_STATUS_CANCELLED`、`SESSION_NOT_FOUND`、`RECOVERY_CAPABILITY_MISSING`、`RECOVERY_EVIDENCE_CORRUPT`。corrupt 无 partial snapshot。

**Mock / 消费方：** scripted consistent window + verdict + VirtualClock；`securityEvidence="none"`。Runtime startup / ACT-010/011/014 / ITEM-03/05/17/25/27 只读。

**版本：** observation / classification / status / preimage / FX-007 / FX-011 schema `1`。reason / count / window / change 均 Contract review。

### 5.1 upstream safe observation projections

这些types由ACT-009 Port声明、由各fact owner生产；它们不是raw record mirror：

```ts
import type { HostCapabilityRequest } from "../../host/contract.js";
import type { ExactRef } from "../../kernel/identity.js";
import type { AttemptState } from "../domain/attempt.js";
import type { OperationState } from "../domain/operation.js";
import type { Sha256Digest } from "../domain/result-resource.js";

export type RecoveryInspectionContext = "startup" | "live";

export type RecoverySourceCoverage = Readonly<{
  operation: "complete";
  event: "complete" | "pending" | "not-required" | "unavailable";
  resource: "complete" | "not-required" | "unavailable";
  externalOutcome: "complete" | "not-required" | "unavailable";
}>;

export interface RecoveryOperationFactV1 {
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"operation">;
  readonly sessionRef: ExactRef<"session">;
  readonly state: OperationState;
  readonly updatedAtMs: number;
  readonly aggregateDigest: Sha256Digest;
  readonly terminalBindingDigest?: Sha256Digest;
}

export type RecoveryExternalOutcomeV1 =
  | Readonly<{ kind: "not-applicable" }>
  | Readonly<{
      kind: "current-runtime-active";
      dispatchFenceDigest: Sha256Digest;
      livenessProofDigest: Sha256Digest;
    }>
  | Readonly<{
      kind: "known-not-dispatched";
      dispatchFenceDigest: Sha256Digest;
      proofDigest: Sha256Digest;
    }>
  | Readonly<{
      kind: "terminal-receipt";
      terminal: "completed" | "failed" | "cancelled";
      dispatchFenceDigest: Sha256Digest;
      receiptDigest: Sha256Digest;
      terminalBindingDigest: Sha256Digest;
    }>
  | Readonly<{
      kind: "outcome-unknown";
      dispatchFenceDigest: Sha256Digest;
      unknownFactDigest: Sha256Digest;
    }>;

export interface RecoveryAttemptFactV1 {
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"attempt">;
  readonly operationRef: ExactRef<"operation">;
  readonly state: AttemptState;
  readonly ordinal: number;
  readonly aggregateDigest: Sha256Digest;
  readonly dispatchFenceDigest?: Sha256Digest;
  readonly terminalBindingDigest?: Sha256Digest;
}

export type RecoveryEventSummaryV1 =
  | Readonly<{ kind: "not-required" }>
  | Readonly<{
      kind: "complete";
      streamRef: ExactRef<"event-stream">;
      lastSequence: bigint;
      tailDigest: Sha256Digest;
      terminalEventBindingDigest?: Sha256Digest;
    }>
  | Readonly<{
      kind: "projection-pending";
      streamRef: ExactRef<"event-stream">;
      intentDigest: Sha256Digest;
      durableThroughSequence: bigint;
    }>
  | Readonly<{
      kind: "gap";
      streamRef: ExactRef<"event-stream">;
      reliablePrefixDigest: Sha256Digest;
      gapDigest: Sha256Digest;
    }>;

export type RecoveryResourceSummaryV1 =
  | Readonly<{ kind: "not-required" }>
  | Readonly<{
      kind: "complete";
      publishedCount: number;
      bindingSetDigest: Sha256Digest;
      staging: "none" | "writing" | "releasable";
    }>
  | Readonly<{
      kind: "publish-pending";
      stageBindingDigest: Sha256Digest;
      terminalBindingDigest: Sha256Digest;
    }>
  | Readonly<{
      kind: "outcome-unknown";
      stageBindingDigest: Sha256Digest;
      unknownFactDigest: Sha256Digest;
    }>
  | Readonly<{
      kind: "cleanup-pending";
      bindingSetDigest: Sha256Digest;
    }>;

export interface RecoveryOperationObservationV1 {
  readonly schemaVersion: 1;
  readonly context: RecoveryInspectionContext;
  readonly operation: RecoveryOperationFactV1;
  readonly attempts: readonly RecoveryAttemptFactV1[];
  readonly controllingAttemptRef?: ExactRef<"attempt">;
  readonly externalOutcome: RecoveryExternalOutcomeV1;
  readonly event: RecoveryEventSummaryV1;
  readonly resource: RecoveryResourceSummaryV1;
  readonly coverage: RecoverySourceCoverage;
  readonly requiredCapabilities: readonly HostCapabilityRequest[];
  readonly dispatchManifestDigest?: Sha256Digest;
  readonly observationDigest: Sha256Digest;
}
```

optional fields own-key absence与explicit undefined不同；source must exact-omit不适用字段。`current-runtime-active`只允许live context且proof绑定本次Runtime instance的opaque liveness digest；digest不公开runtimeInstanceId。

### 5.2 consistent status window Port

```ts
export type RecoveryStatusScope =
  | Readonly<{ kind: "runtime" }>
  | Readonly<{ kind: "session"; sessionRef: ExactRef<"session"> }>;

export interface RecoveryWindowCountsV1 {
  readonly relevantOperationCount: number;
  readonly runningOperationCount: number;
  readonly terminalLocalPendingCount: number;
  readonly reconciliationRequiredCount: number;
  readonly degradedOperationCount: number;
  readonly cleanupPendingCount: number;
  readonly resourceReconciliationRequiredCount: number;
}

export interface RecoveryStatusWindowV1 {
  readonly schemaVersion: 1;
  readonly scope: RecoveryStatusScope;
  readonly snapshotGenerationDigest: Sha256Digest;
  readonly sourceHealth:
    | "complete"
    | "event-degraded"
    | "resource-degraded"
    | "external-outcome-degraded";
  readonly counts: RecoveryWindowCountsV1;
  readonly observations: readonly RecoveryOperationObservationV1[];
  readonly requiredCapabilities: readonly HostCapabilityRequest[];
  readonly windowDigest: Sha256Digest;
}

export interface RecoveryStatusSourcePort {
  readWindow(input: Readonly<{
    context: RecoveryInspectionContext;
    scope: RecoveryStatusScope;
    itemLimit: number;
    signal?: AbortSignal;
  }>): Promise<RecoveryStatusWindowV1>;
}
```

Port factory绑定owner且只读；input无owner/cursor/repository/fence/lease。source验证Session scope并返回old-or-new consistent window。counts是full window aggregate，observations只含stable first `itemLimit`；`observations.length<=itemLimit`且must equal `min(relevantOperationCount,itemLimit)`，否则corrupt。

### 5.3 verified capability truth Port

```ts
export type RecoveryCapabilityVerdict =
  | "available"
  | "missing"
  | "incompatible";

export interface RecoveryCapabilityTruthV1 {
  readonly schemaVersion: 1;
  readonly manifestDigest: Sha256Digest;
  readonly negotiatedDigest: Sha256Digest;
  readonly verdicts: readonly Readonly<{
    request: HostCapabilityRequest;
    verdict: RecoveryCapabilityVerdict;
  }>[];
  readonly truthDigest: Sha256Digest;
}

export interface RecoveryCapabilityTruthPort {
  inspectRequired(input: Readonly<{
    requests: readonly HostCapabilityRequest[];
    signal?: AbortSignal;
  }>): Promise<RecoveryCapabilityTruthV1>;
}
```

implementation由ITEM-02 verified Runtime identity/capability owner提供。Port不返回hostInstanceId、platform、attestation、commandIds、proof或OwnerScope；ACT-009不import`validateHostManifest`或解析raw handshake receipt。

### 5.4 pure classifier API

```ts
export type RecoveryDecision =
  | "resumable"
  | "terminal_local"
  | "reconciliation_required";

export type RecoveryHealth = "complete" | "degraded";

export type RecoveryReasonCode =
  | "source_projection_incomplete"
  | "required_capability_missing"
  | "capability_manifest_drift"
  | "operation_reconciliation_required"
  | "attempt_outcome_unknown"
  | "external_outcome_unknown"
  | "resource_outcome_unknown"
  | "event_gap_detected"
  | "terminal_receipt_available"
  | "terminal_operation_committed"
  | "event_projection_pending"
  | "resource_publish_pending"
  | "current_runtime_active"
  | "dispatch_proved_not_started"
  | "attempt_prepared_no_dispatch"
  | "operation_prepared_no_attempt"
  | "resource_cleanup_pending"
  | "orphan_reconciliation_pending";

export interface RecoveryClassification {
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef?: ExactRef<"attempt">;
  readonly decision: RecoveryDecision;
  readonly health: RecoveryHealth;
  readonly reasonCodes: readonly RecoveryReasonCode[];
  readonly observationDigest: Sha256Digest;
  readonly classificationDigest: Sha256Digest;
}

export interface RecoveryClassifier {
  classify(input: Readonly<{
    observation: RecoveryOperationObservationV1;
    capabilities: RecoveryCapabilityTruthV1;
  }>): RecoveryClassification;
}

export function createRecoveryClassifier(): RecoveryClassifier;
```

factory无dependency；返回object own enumerable method exact `classify`。classifier pure sync/fresh frozen/no alias；不接受Clock/signal/Port/owner/repository/executor。

### 5.5 public safe status API

```ts
import type { ClockPort } from "../../host/contract.js";

export type RecoveryStatusKind =
  | "idle"
  | "running"
  | "attention_required"
  | "degraded";

export interface RecoveryStatusItem {
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef?: ExactRef<"attempt">;
  readonly decision: RecoveryDecision;
  readonly health: RecoveryHealth;
  readonly reasonCodes: readonly RecoveryReasonCode[];
  readonly classificationDigest: Sha256Digest;
}

export interface RecoveryStatusSnapshot {
  readonly scope: RecoveryStatusScope;
  readonly status: RecoveryStatusKind;
  readonly runningOperationCount: number;
  readonly terminalLocalPendingCount: number;
  readonly reconciliationRequiredCount: number;
  readonly degradedOperationCount: number;
  readonly cleanupPendingCount: number;
  readonly resourceReconciliationRequiredCount: number;
  readonly items: readonly RecoveryStatusItem[];
  readonly truncated: boolean;
  readonly checkedAtMs: number;
  readonly sourceSnapshotDigest: Sha256Digest;
  readonly stateDigest: Sha256Digest;
}

export interface RecoveryStatusApi {
  inspect(input: Readonly<{
    scope: RecoveryStatusScope;
    itemLimit: number;
    signal?: AbortSignal;
  }>): Promise<RecoveryStatusSnapshot>;
}

export function createRecoveryStatusApi(input: Readonly<{
  source: RecoveryStatusSourcePort;
  capabilities: RecoveryCapabilityTruthPort;
  clock: ClockPort;
  classifier: RecoveryClassifier;
}>): RecoveryStatusApi;
```

factory exact dependencies、capture+bind once；Port/callback object的extra/accessor/inherited/symbol method拒绝。public facade只返回`RecoveryStatusApi`，不返回source/capability/classifier/Clock。

### 5.6 Contract六要素

- **Input/output：** Runtime-derived owner + closed scope/limit/signal或authoritative observation/capability truth → pure classification或immutable safe status。
- **Errors：** 第4.10节central codes；corrupt无partial snapshot，missing capability不伪装idle，foreign Session不泄漏。
- **Version：** observation/classification/status/preimage/FX-007/FX-011 schema `1`；reason/state/count/window/change均Contract review。
- **Mock：** scripted consistent window、verified capability verdict、VirtualClock；零真实Host/security/durability claim。
- **Consumers：** Runtime startup、ACT-010/011/014、ITEM-03/05/17/25/27/30；只读。
- **Owner：** ACT-009唯一分类/投影owner；事实与recovery command仍归各source owner。

## 6. 行为与边界

### 6.1 idempotency / CAS / lease / concurrency

- classifier纯函数，同input exact sameoutput；status/read Ports无idempotency key、command fact或replay ledger。response loss可重新查询。
- 本WO writes0，因此CAS/lease/mutation queue真实N/A。consistent read由source transaction实现，不允许ACT-009取得raw lease/fence。
- concurrent upstream mutation：single query只能old或new window；two queries可不同。Application不silent retry/reclassify直到“稳定”。
- source/capability/Clock calls顺序exact `readWindow once → inspectRequired once → clock.now once → classify each returned observation once`。任一失败后下游calls0。
- classifier可按items顺序sync循环；不得Promise并发或乱序。capability truth一次覆盖window union，不能per-item读manifest。

### 6.2 cancel / timeout / response loss

- preabort all calls0；readWindow中abort由Port结束，capability/Clock/classifier0；capability中abort则Clock/classifier0。
- Clock后abort若snapshot尚未返回，可返回cancel且无mutation；若snapshot已resolve，late abort不撤回结果。
- timeout是consumer external abort，ACT-009无setTimeout/interval/Date。
- read-only response loss/restart不需要inspect command；explicit rerun只读取current facts，不执行任何恢复。

### 6.3 safety / privacy / bounded data

- fixture/source/output/error/log不得含body、prompt、reasoning、Tool args/result、binary/base64、secret/token/AAD、key/cipher、path/URL、raw owner、runtimeInstanceId、attestation、Host command、physical offset/fence或raw cause。
- observations≤64、attempts≤32/observation、required capability requests≤16/observation且window union≤32、reasonCodes≤8、counts safe integer、digest fixed 71 ASCII。
- status item只含Operation/Attempt exact refs和safe digests/reasons；不含resource refs、consumer refs、title、product entity、next action或UI text。
- errors最多safe `operationRef`/`attemptRef`/`causeRef`；corruption不回显fact fields/digests that reveal existence across owner。
- Mock manifest/truth只能证明deterministic verdict，`securityEvidence="none"`；不能声称Host attestation、cross-process durability或external status。

### 6.4 every-race assertions

| race | allowed | forbidden |
|---|---|---|
| upstream commit vs readWindow | whole old orwhole new window | torn Operation/Attempt/Event/Resource |
| abort vs readWindow/capability/Clock | cancel before next call orcomplete snapshot | partial items/status |
| terminal commit vs classifier | resumable old orterminal-local new | terminal state + old binding |
| current-runtime liveness vs startup | live mayresumable；startup rejects old liveness | startup auto-dispatch |
| event append vs status | pending old orcomplete new | repair/duplicate append |
| resource publish vs status | publish-pending old orcomplete new | classifier publish/delete |
| key destroy vs cleanup | attention unknown，or running cleanup-pending，or complete | key recreation/Host inspect |
| capability truth drift vs query | complete old truth ordegraded new truth | fallback/ignore required capability |
| two concurrent status queries | independent immutable snapshots | shared mutable items/reason arrays |

## 7. 验收

### 7.1 `FX-ITEM-04-007` crash classifier fixture

Plan接受producer后path exact：

```text
packages/sdk/test/fixtures/item-04/crash-fences-v1.json
```

root exact schema：

```ts
interface CrashFencesFixtureV1 {
  readonly schemaVersion: 1;
  readonly sourceContractVersion: "CTR-ITEM-04-007-target-1";
  readonly constants: Readonly<{
    maxAttempts: 32;
    maxReasons: 8;
    maxCapabilitiesPerObservation: 16;
  }>;
  readonly operationAttemptCases: readonly ClassifierFixtureCase[];
  readonly eventCases: readonly ClassifierFixtureCase[];
  readonly resourceCases: readonly ClassifierFixtureCase[];
  readonly dispatchCapabilityCases: readonly ClassifierFixtureCase[];
  readonly recoveryRestartCases: readonly ClassifierFixtureCase[];
  readonly descriptorSecurityCases: readonly ClassifierFixtureCase[];
}

interface ClassifierFixtureCase {
  readonly caseId: string;
  readonly context: "startup" | "live";
  readonly operationState: "prepared" | "running" | "completed" | "failed" | "cancelled" | "reconciliation_required";
  readonly attemptState: "none" | "prepared" | "dispatched" | "receiving" | "committed" | "failed" | "cancelled" | "unknown";
  readonly externalOutcome: "not-applicable" | "current-runtime-active" | "known-not-dispatched" | "terminal-receipt" | "outcome-unknown";
  readonly eventState: "not-required" | "complete" | "projection-pending" | "gap" | "unavailable";
  readonly resourceState: "not-required" | "complete" | "publish-pending" | "outcome-unknown" | "cleanup-pending" | "unavailable";
  readonly capabilityState: "available" | "missing" | "incompatible" | "manifest-drift";
  readonly mutation: "none" | "extra" | "accessor" | "symbol" | "prototype" | "alias" | "digest" | "cross-link" | "order" | "bound";
  readonly expected: Readonly<{
    result: "classification" | "error";
    decision: "resumable" | "terminal_local" | "reconciliation_required" | null;
    health: "complete" | "degraded" | null;
    reasonCodes: readonly RecoveryReasonCode[];
    code: "RECOVERY_EVIDENCE_CORRUPT" | null;
    classificationDigest: Sha256Digest | null;
    effectCalls: 0;
    writerCalls: 0;
  }>;
}
```

JSON只含literal safe aliases/digests；hostile objects由test constructor按`mutation`生成。expected digest由independent FRAME+Node crypto oracle计算，不importcandidate。

exact counts：

- `operationAttemptCases`: 32；all state/fence/terminal/cross-link edges。
- `eventCases`: 16；complete/pending/gap/unavailable与terminal relation。
- `resourceCases`: 24；published/pending/stage/purge/cleanup/unknown。
- `dispatchCapabilityCases`: 20；liveness/known-no/terminal/unknown与capability drift。
- `recoveryRestartCases`: 20；each response-loss/startup-vs-live/restart equality。
- `descriptorSecurityCases`: 16；closed descriptor/ref/digest/order/bound/freeze/no-alias。
- total exact128，caseId全局unique且code-unit sorted。

### 7.2 `FX-ITEM-04-011` status fixture

Plan接受producer后path exact：

```text
packages/sdk/test/fixtures/item-04/recovery-status-v1.json
```

root exact schema：

```ts
interface RecoveryStatusFixtureV1 {
  readonly schemaVersion: 1;
  readonly sourceContractVersion: "CTR-ITEM-04-007-target-1";
  readonly constants: Readonly<{
    itemLimitMax: 64;
    maxReasons: 8;
    maxWindowCapabilities: 32;
  }>;
  readonly statusCases: readonly StatusFixtureCase[];
  readonly scopeLimitCases: readonly StatusFixtureCase[];
  readonly degradedCapabilityCases: readonly StatusFixtureCase[];
  readonly cancelResponseLossCases: readonly StatusFixtureCase[];
  readonly concurrencyCases: readonly StatusFixtureCase[];
  readonly descriptorSecurityCases: readonly StatusFixtureCase[];
}

interface StatusFixtureCase {
  readonly caseId: string;
  readonly scope: "runtime" | "session-a" | "session-foreign";
  readonly itemLimit: number;
  readonly sourceMode: "complete" | "event-degraded" | "resource-degraded" | "external-degraded" | "malformed" | "response-loss";
  readonly capabilityMode: "available" | "missing" | "incompatible" | "malformed";
  readonly abortFence: "none" | "pre-call" | "during-window" | "during-capability" | "after-clock";
  readonly schedule: readonly ("window.begin" | "window.resolve" | "capability.resolve" | "clock" | "upstream.commit" | "abort" | "assert")[];
  readonly expected: Readonly<{
    result: "snapshot" | "error";
    status: "idle" | "running" | "attention_required" | "degraded" | null;
    counts: Readonly<{
      running: number;
      terminalLocal: number;
      reconciliation: number;
      degraded: number;
      cleanupPending: number;
      resourceReconciliation: number;
    }>;
    itemCount: number;
    truncated: boolean;
    code: "RECOVERY_STATUS_INVALID" | "RECOVERY_STATUS_CANCELLED" | "RECOVERY_CAPABILITY_MISSING" | "RECOVERY_EVIDENCE_CORRUPT" | "SESSION_NOT_FOUND" | null;
    calls: Readonly<{
      source: number;
      capability: number;
      clock: number;
      classify: number;
      writer: 0;
      executor: 0;
    }>;
  }>;
}
```

exact counts：

- `statusCases`: 24；four status precedence、six counts、pending/empty combinations。
- `scopeLimitCases`: 16；runtime/session/foreign、limit0/1/63/64、order/truncated。
- `degradedCapabilityCases`: 16；source/capability missing/incompatible/drift与counts overlap。
- `cancelResponseLossCases`: 12；each read-only boundary、safe rerun、Clock display digest exclusion。
- `concurrencyCases`: 16；old/new window、two queries、terminal/event/resource/capability races。
- `descriptorSecurityCases`: 12；closed scope/signal/source output/freeze/no leak。
- total exact96，caseId全局unique且code-unit sorted。

### 7.3 independent oracle

- 两fixture hand-authored；load先验证root/nested exact keys、counts、enums、sorted IDs、bounds、digest grammar与zero sensitive vocabulary。
- classifier oracle独立实现state/relation table、reason priority与三preimages；不调用candidate classifier/status/hash helper。
- status oracle从fixture literal full counts计算precedence/truncated/order/state digest；不从candidate items反推。
- source fake一次返回literal immutable window；capability fake一次返回literal verdict；Clock fake一次reading。所有calls/timing由barrier schedule控制，不sleep/wall time。
- mutation-kill翻转每个matrix row、reason order、capability verdict、digest field、count overlap、status precedence、checkedAt digest exclusion与old/new window；focused suite必须失败。
- Operation/Event/Resource/Retention/Usage/Attachment/GC writers、Provider/Tool/Effect/Host/Store/Lease/Network/FS calls exact0。

### 7.4 positive / negative / cancel / recovery / concurrency matrix

| Matrix | 必须覆盖 |
|---|---|
| positive | prepared/no-attempt、attempt prepared、known-not-dispatched、current-live、terminal receipt、terminal aggregate |
| negative | malformed refs/digests/order/cross-links/impossible states/torn window、foreign Session、capability missing |
| event/resource | projection pending/gap、publish pending/stage unknown、purge unknown/cleanup pending |
| cancel/timeout | pre-call、window、capability、after Clock；external abort only、writes0 |
| crash/restart | every read boundary、startup vs live liveness、same state digest/time exclusion |
| concurrency | old/new atomic window、terminal/event/resource/capability races、two immutable queries |
| safety/owner | no payload/body/secret/path/raw owner/manifest/receipt；all writers/executors0 |

### 7.5 exact status/source assertions

- source observations length exact `min(relevantOperationCount,itemLimit)` and stable order；duplicates/unsorted/cross-scope corrupt。
- source full counts satisfy nonnegative safe integers and defined overlap; `degraded<=relevant`, `terminalLocal<=running+reconciliation` relation由accepted source冻结。
- every returned item classifier call exact1；classification operationRef must match observation；output fresh/deep frozen/no alias。
- capability requests union exact first-occurrence then code-unit canonical source order；truth verdict exact same set/order，无extra。
- Clock exactly once only after source+capability validation；`checkedAtMs=reading.wallTimeMs`，monotonic/fingerprint不public。
- status kind按第4.9节，没有UI severity override。

### 7.6 unique write allowlist / denylist

Plan `1.0.0-rc.15` 已接受 Port 与 fixture producers。execution 唯一 allowlist：

```text
packages/sdk/src/session/application/recovery-classifier.ts
packages/sdk/src/session/application/recovery-status.ts
packages/sdk/src/session/ports/recovery-status-source.ts
packages/sdk/test/fixtures/item-04/crash-fences-v1.json
packages/sdk/test/fixtures/item-04/recovery-status-v1.json
packages/sdk/test/item-04/recovery-classifier.test.ts
packages/sdk/test/item-04/recovery-status.test.ts
```

execution exact denylist：

```text
packages/sdk/src/session/domain/operation.ts
packages/sdk/src/session/domain/attempt.ts
packages/sdk/src/session/domain/event.ts
packages/sdk/src/session/domain/result-resource*.ts
packages/sdk/src/session/application/operation-service.ts
packages/sdk/src/session/application/event-*.ts
packages/sdk/src/session/application/resource-*.ts
packages/sdk/src/session/ports/operation-*.ts
packages/sdk/src/session/ports/event-*.ts
packages/sdk/src/session/ports/resource-*.ts
packages/sdk/src/session/application/session-*.ts
packages/sdk/src/host/**
packages/sdk/src/storage/**
packages/sdk/src/model/**
packages/sdk/src/tool/**
packages/sdk/src/agent/**
packages/sdk/src/testing/**
packages/sdk/src/index.ts
packages/sdk/etc/**
packages/sdk/api/**
crates/**
docs/product/**
docs/items/ITEM-*/**
```

execution 不得改本页以外的文档。任何 upstream / public / API report / consumer 修订先由对应 owner 单独 accepted；不得夹入 ACT-009 execution。

### 7.7 direct validation argv

以下命令在页首 `ready / ready` 后运行。cwd 固定 `/Users/yijunwang/code/prologue`，env 固定 `CI=1`、`NO_COLOR=1`；逐元素传参，不经 shell 重组。

#### 7.7.1 classifier focused Vitest

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-04/recovery-classifier.test.ts"]
```

- timeout`240000 ms`；exit0；exact128 fixture rows、no skip/todo/only。

#### 7.7.2 status focused Vitest

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-04/recovery-status.test.ts"]
```

- timeout`240000 ms`；exit0；exact96 rows、no skip/todo/only。

#### 7.7.3 direct predecessor regression

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-04/operation-service.test.ts","packages/sdk/test/item-04/event-journal.test.ts","packages/sdk/test/item-04/event-subscription.test.ts","packages/sdk/test/item-04/result-resource.test.ts","packages/sdk/test/item-04/resource-gc-purge.test.ts"]
```

- timeout`360000 ms`；exit0；ACT-009零改变upstream facts/errors/fixtures。

#### 7.7.4 direct ES2024 strict TypeScript

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--noEmitOnError","--target","ES2024","--lib","ES2024,DOM","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/session/application/recovery-classifier.ts","packages/sdk/src/session/application/recovery-status.ts","packages/sdk/src/session/ports/recovery-status-source.ts","packages/sdk/test/item-04/recovery-classifier.test.ts","packages/sdk/test/item-04/recovery-status.test.ts"]
```

- timeout`240000 ms`；exit0；不得降strict/ES2024或借ambient tsconfig。

#### 7.7.5 FX-007 JSON parse / exact counts

```json
["node","--input-type=module","--eval","import fs from 'node:fs';const x=JSON.parse(fs.readFileSync('packages/sdk/test/fixtures/item-04/crash-fences-v1.json','utf8'));const keys=['schemaVersion','sourceContractVersion','constants','operationAttemptCases','eventCases','resourceCases','dispatchCapabilityCases','recoveryRestartCases','descriptorSecurityCases'];if(JSON.stringify(Object.keys(x))!==JSON.stringify(keys))throw new Error('root');const e={operationAttemptCases:32,eventCases:16,resourceCases:24,dispatchCapabilityCases:20,recoveryRestartCases:20,descriptorSecurityCases:16};for(const [k,n] of Object.entries(e))if(!Array.isArray(x[k])||x[k].length!==n)throw new Error(k);const ids=Object.keys(e).flatMap(k=>x[k].map(v=>v.caseId));if(new Set(ids).size!==128||JSON.stringify(ids)!==JSON.stringify([...ids].sort()))throw new Error('ids');"]
```

- timeout`30000 ms`；exit0。

#### 7.7.6 FX-011 JSON parse / exact counts

```json
["node","--input-type=module","--eval","import fs from 'node:fs';const x=JSON.parse(fs.readFileSync('packages/sdk/test/fixtures/item-04/recovery-status-v1.json','utf8'));const keys=['schemaVersion','sourceContractVersion','constants','statusCases','scopeLimitCases','degradedCapabilityCases','cancelResponseLossCases','concurrencyCases','descriptorSecurityCases'];if(JSON.stringify(Object.keys(x))!==JSON.stringify(keys))throw new Error('root');const e={statusCases:24,scopeLimitCases:16,degradedCapabilityCases:16,cancelResponseLossCases:12,concurrencyCases:16,descriptorSecurityCases:12};for(const [k,n] of Object.entries(e))if(!Array.isArray(x[k])||x[k].length!==n)throw new Error(k);const ids=Object.keys(e).flatMap(k=>x[k].map(v=>v.caseId));if(new Set(ids).size!==96||JSON.stringify(ids)!==JSON.stringify([...ids].sort()))throw new Error('ids');"]
```

- timeout`30000 ms`；exit0。

#### 7.7.7 source ownership/conformance Node

```json
["node","--input-type=module","--eval","import fs from 'node:fs';const a=fs.readFileSync('packages/sdk/src/session/application/recovery-classifier.ts','utf8');const s=fs.readFileSync('packages/sdk/src/session/application/recovery-status.ts','utf8');const p=fs.readFileSync('packages/sdk/src/session/ports/recovery-status-source.ts','utf8');for(const q of ['Date.now','performance.now','setTimeout','setInterval','OperationRepository','EventJournalStorePort','ResultResourceStorePort','RetentionStorePort','LeaseStorePort','SecureContentHostPort','HostCapabilityManifest','HostHandshakeReceipt','validateHostManifest','PrologueHost','.commit(','.append(','.destroy(','.execute(','fetch(','node:fs','node:path','child_process','process.env','Record<string, unknown>',': any',' as any','as unknown as'])if((a+s+p).includes(q))throw new Error(q);for(const q of ['recovery-status-source.js','createRecoveryClassifier','classificationDigest','stateDigest'])if(!(a+s).includes(q))throw new Error('missing '+q);for(const q of ['storage/','repository'])if(p.includes(q))throw new Error('port '+q);"]
```

- timeout`30000 ms`；exit0；classifier/status/Port零writer/executor/Host/Store/timer。

#### 7.7.8 preimage/constants/zero-owner Node

```json
["node","--input-type=module","--eval","import fs from 'node:fs';const a=fs.readFileSync('packages/sdk/src/session/application/recovery-classifier.ts','utf8');const s=fs.readFileSync('packages/sdk/src/session/application/recovery-status.ts','utf8');const t=fs.readFileSync('packages/sdk/test/item-04/recovery-status.test.ts','utf8');for(const q of ['prologue-recovery-observation-v1','prologue-recovery-classification-v1'])if(!a.includes(q))throw new Error(q);if(!s.includes('prologue-recovery-status-state-v1'))throw new Error('status preimage');for(const q of ['writerCalls: 0','executorCalls: 0','hostCalls: 0','providerCalls: 0','toolCalls: 0','gcCalls: 0'])if(!t.includes(q))throw new Error(q);"]
```

- timeout`30000 ms`；exit0。

#### 7.7.9 scoped whitespace

```json
["git","diff","--check","--","packages/sdk/src/session/application/recovery-classifier.ts","packages/sdk/src/session/application/recovery-status.ts","packages/sdk/src/session/ports/recovery-status-source.ts","packages/sdk/test/fixtures/item-04/crash-fences-v1.json","packages/sdk/test/fixtures/item-04/recovery-status-v1.json","packages/sdk/test/item-04/recovery-classifier.test.ts","packages/sdk/test/item-04/recovery-status.test.ts"]
```

- timeout`30000 ms`；exit0。

本Action无Rust output；ACT-011实现production consistent window codec/adapter，ACT-010实现Memory fake，因此本WO Rust/cargo argv真实N/A。lint使用未来ITEM-01 accepted direct tooling，不发明package script。

## 8. 失败与恢复

### 8.1 every-fence table

| last point | observable fact | only allowed next step | forbidden |
|---|---|---|---|
| no dispatch fence | prepared local facts | classify resumable；owner explicit continue | classifier dispatch |
| fence + proved not-dispatched | durable zero-effect proof | resumable；owner re-evaluate explicit flow | assume already dispatched/auto call |
| fence + current live proof | existing runner active | resumable asobserve-only | second runner/effect |
| fence + no outcome proof | possible external effect | reconciliation_required | retry/new Attempt |
| terminal receipt, aggregate lag | terminal-local fact | source owner local commit/replay | external call |
| terminal aggregate, event lag | terminal_local + pending reason | ACT-005 projection owner append | ACT-009 append |
| resource publish pending | terminal-bound local stage | resource owner finish/inspect | ACT-009 publish/delete |
| purge destruction unknown | resource reconciliation count | ACT-008 explicit reconcile | Host inspect/destroy here |
| key destroyed/cleanup pending | safe cleanup count | ACT-008 GC/cleanup | key recreate/body read |
| source/capability unavailable | degraded/reconcile | reattach/repair source owner | healthy/idle fallback |
| corrupt/torn window | stable error | repair storage owner | skip bad item/partial snapshot |

### 8.2 Definition of Done

- [x] `DOD-01` 第0节35项blocker已关闭；CTR-007 / BEH-018 / Plan 七文件已冻；页首 `ready / ready`。execution 仍须跑 7.7 节九条 argv。
- [ ] `DOD-02` upstream Operation/Event/Resource/Purge/Session/external outcome只产narrow safe projections；ACT-009不读raw repository/receipt/body。
- [ ] `DOD-03` consistent read window old-or-new、full counts/limited items/order/scope/foreign semantics与production owneraccepted。
- [ ] `DOD-04` verified capability truth/Clock只通过narrow Port；manifest/owner/attestation/commands不进入ACT-009。
- [x] `DOD-05` focused classifier 131/131（128 fixture + factory/kill）；三 decision × health × 18 reason。
- [x] `DOD-06` focused status 97/97；precedence / six counts / limit / truncated。
- [x] `DOD-07` cancel/response-loss 路径 writes/effects 0；inspect 不 dispatch。
- [x] `DOD-08` FX-007 exact128 + FX-011 exact96；Node crypto 独立 preimage。
- [x] `DOD-09` 7.7.1–2、5–9 与 scoped tsc 绿；7.7.3 predecessor 525/525。
- [x] `DOD-10` 产品 diff 仅第 7.6 节七文件。设计阶段另改 ITEM-04 Contract/Behavior/Plan/README 与本页。
- [ ] `DOD-11` outputs/errors/logs/fixtures无body/secret/path/raw owner/Host manifest/receipt/cause，fresh frozen/no alias。
- [ ] `DOD-12` Runtime/ACT-010/011/014与ITEM-03/05消费者只读handoff accepted，无第二recovery executor/UI DTO。

### 8.3 handoff

完成后只交七个allowlist文件、direct argv结果与未决问题：

- Runtime startup取得classifier/status source，但仍只分类到ready；实际resume/reconcile由各Operation/Effect owner显式执行。
- ACT-010 Memory运行同FX-007/011但security/durability evidence为none；ACT-011实现真实consistent window/codec。
- ACT-014仅公开`RecoveryStatusApi.inspect`；不公开classifier/source/capability Port。
- ITEM-03 model call只把WO009当recovery gate，Operation/Event/Resource producer仍来自WO004/005/007；unknown Provider second dispatch0。
- ITEM-05/17/25消费decision/status但不reopen old Operation或自动重放external effect。
- ITEM-27/30只组合snapshot与App view profile/migration mapping，不写回status。

### 8.4 stop conditions

- implementation需要commit/append/destroy/execute/Host status/raw repository/cross-item source时立即停止，回到唯一owner修订。
- consistent window无法证明old-or-new、dispatch outcome无唯一proof、或capability truth只能靠raw manifest时保持blocked；不得用sequential reads/booleans/fake降级。
- 新decision/reason/status/count/error/preimage/fixture row改变必须先Contract/Behavior/Plan review；不能在test里兼容任意string。
- checker通过不等于ready；所有source/consumer blocker与真实前置仍须accepted。

## 9. 开工顺序

1. 页首已是 `ready / ready`。前置 WO-003～008 accepted。执行者只改第 7.6 节七个 allowlist 文件。
2. 先实现 pure `classify` + FX-007 128 行独立 oracle，再实现 status + FX-011 96 行。
3. 按第 7.7 节九条 argv 验收；零 writer / executor / Host / auto-dispatch。
4. fresh scoped review Blocker/P1 = 0 后，主 Session 串行更新 README / roadmap 并做 focused checkpoint。
5. 之后才进入 ACT-010/011/014；ACT-009 自身永不执行 recovery。
