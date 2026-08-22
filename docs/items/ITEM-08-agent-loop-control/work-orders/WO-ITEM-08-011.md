# WO-ITEM-08-011 root Run permission current owner 技术任务书

> 本文件只冻结 root `agent-run` 的 owner responsibility 与解除条件；当前不能用于开发。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-08` / `ACT-ITEM-08-011` / `CTR-ITEM-08-009` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | `P-01/P-06/P-07/A-17/C-09/SEC-10`；Architecture §10；不新增requirement ID |
| 迁移分类 | permission-current attachment为`全新实现`；只借鉴Adeptify与ITEM-04的owner/CAS/replay/restart姿势，不复制源码 |

## 当前结论

**不可开始开发。** 已确认root执行context的既有state owner是ITEM-08 `ExactRef<"agent-run">`，不是ITEM-07/18、ITEM-12、ITEM-10或ITEM-04 Operation。可冻结“root current relation必须内嵌Run owner”这一责任，但ITEM-07 composition、ITEM-17 child lineage和ITEM-20 Skill mode locator尚未accepted，不能据此猜public/internal API、stable errors、fixture、文件路径、codec、数值bound或测试argv。

本WO只把BLOCK-12-009-01/06从“owner未知”缩到三个精确owner action；不宣称两项blocker已解除，也不把CTR-ITEM-12-011 candidate shape冒充accepted implementation source。

**本页仍 `incomplete/blocked`，不得标 ready。** leftover 半边 [`WO-ITEM-08-011-CUR`](./WO-ITEM-08-011-CUR.md) 只钉 inspect 输入的 `contextRef` kind，不解 relationRevision / inspect Port / write CAS。禁止 `011-A`。

| ID | 事实 | 状态 |
|---|---|---|
| `BLOCK-08-011-01` | root context locator kind=`agent-run` | **closed**（[`011-CUR`](./WO-ITEM-08-011-CUR.md) `done/accepted`）。view/Port 仍开 |
| `BLOCK-08-011-02` | relationRevision 起始值/上限/codec | **open**。不得 leftover 钉整数界 |
| `BLOCK-08-011-03` | inspect view `{contextRef,currentRef,relationRevision}` / attach CAS / parent 整页 | **open**。CUR 不是 inspect 授权；不得把 `currentRef` 与 `contextRef` 绑成双必填 |

## 1. 功能与目标

为root Agent Run建立唯一可解释的current permission identity：每个可执行`agent-run`恰有一个由其既有Run owner持有的current `permission-snapshot` exact ref。initial attach、后续显式narrowing replace、并发winner、response-loss、restart与ITEM-12 revalidate都围绕同一owner state运行；用户不会因重启、竞态或live latest变化而在同一Run上获得另一套“当前权限”。

这不实现permission aggregate或Effect。ITEM-12继续唯一拥有immutable snapshot value/hash/content publication；ITEM-10继续只消费current-binding与source均复验后的hash。

## 2. 必要背景与系统边界

- ITEM-08 Contract已明确“ITEM-08 stores Agent Run/Turn projections and commands”，`AgentRunSnapshot`以`ExactRef<"agent-run">`和Run revision标识root state；因此它是root context locator/state owner。
- ITEM-07只负责Runtime defaults → Character → Start override → Host/Policy/parent ceiling的composition与immutable `AgentResolutionReceipt`；当前receipt同时出现`permissionSnapshotRef`和`executionPermissionSnapshotRef`，是待收敛的双身份风险，不是current owner证据。
- ITEM-18只拥有Character/default executor来源与FrozenExecutor事实；它没有Run state/CAS，不能持current relation。
- ITEM-04 accepted Operation aggregate提供single-record CAS、embedded command facts、same-key replay与restart inspect的可靠实现姿势，但Operation是通用intent/attempt owner，既不拥有Run composition也不拥有child ParentLink。把current写进Operation会与ITEM-08 Run形成第二事实源。
- ITEM-17拥有`subagent-run`/ParentLink，ITEM-20拥有Skill invocation/finite run候选状态；两者都不是本root-only切片的写范围。

### 2.1 迁移调研结论

按要求对Adeptify进行了两轮Grok CLI xhigh窄查。Adeptify没有durable permission-current relation、独立relation revision或ITEM-12 before/after Port，因此attachment本身必须全新实现。

只借鉴以下模式：

- `adeptify-next/client-core/ts/ai/task-board/run-types.ts`与`run-records.ts#bindTaskBoardRunRecoverySnapshot`：Run owner持exact locator；只迁owner姿势，不把TaskContext当permission；
- `execution-store/task-context-snapshot-store.ts`：immutable exact write与same-content replay；它不可replace，只是content反例；
- `execution-store/capability-invocation-journal.ts`：same key/fingerprint outcome replay；
- ResultResource owner/current generation：current pointer与historical content分离。

Prologue侧只借鉴accepted ITEM-04 WO-004 Operation aggregate的single CAS/embedded command facts/response-loss recovery，以及WO-007 ResultResource current-head与immutable generations。上述source都不取得root permission current write ownership。

## 3. 架构位置与调用链

```text
ITEM-07 resolve authoritative composition locator（不写current）
→ ITEM-12 issue/publish immutable candidate
→ ITEM-07 committed AgentResolutionReceipt
   └─ freeze exactly one candidate fact + the composition locator
      （receipt仍不写current）
→ ITEM-08 root start/explicit narrowing preflight
→ ITEM-08 same Run-owner CAS
   ├─ Run state/lineage
   ├─ exactly one current permission ref
   ├─ independent relation revision
   └─ embedded idempotency/replay fact
→ ITEM-12 read-only current-binding read
→ ITEM-12 source/parent/Host revalidation
→ ITEM-12 second read of the same binding
→ verified ref/hash handoff
→ ITEM-10 application prepare
```

ITEM-12 publication成功不等于attach；ITEM-04 Operation ref、ITEM-07 receipt、content row/reference edge、event projection、hash或latest query均不能替代上图的ITEM-08 CAS。

## 4. 技术逻辑

### 4.1 一个root Run一个current ref

binding属于同一Run aggregate/mutation owner，而不是独立mapping module。它保存唯一current exact ref与独立monotonic relation revision；无关Run/Turn/control mutation不推进relation revision。Run revision与relation revision语义不同，ref和hash也不能代替任一revision。

root candidate的permission parent必须为null；可dispatch root Run不能处于无current状态。initial attach必须与Run create/state-lineage在同一owner CAS中提交；publish后attach前crash只留下unattached historical candidate，不产生verified handoff。

### 4.2 replace、并发与历史

replace只允许在未来owner Contract明确的安全narrowing/recomposition boundary发生。mutation必须核对observed Run revision与relation revision；一个winner原子写入new ref和next relation revision，loser零写、不得silent rebase。old content row、content dependency edge和historical ref不改写、不tombstone、不删除；current read只返回winner的新ref。

### 4.3 response loss与restart

same idempotency key + same canonical input只回放原mutation结果；同key异input冲突。commit后响应丢失只能inspect exact Run owner state及其同owner command fact，不能重新publish/attach。

restart只从exact `agent-run` durable state恢复current ref/relation revision。恢复current identity时，ITEM-12 content latest/list、reference edge、receipt、Operation、journal、Character/Skill live registry读取均为零；恢复后每次use仍由ITEM-12按stored exact bindings复验source/Host，但复验失败不能改写current或选择另一个row。

### 4.4 ITEM-12 read-only revalidate

未来Port只能读取exact root Run current binding，不提供attach/replace/list/latest/repository/owner override。before/after read至少证明同一context locator、current ref与relation revision；中间发生replace/missing/change则fail closed。exact DTO、Run lifecycle eligibility、stable stale code和Port version要等跨owner Contract accepted后一次冻结。

## 5. Contract

CTR-ITEM-08-009当前只冻结root owner responsibility与第4节不变量。Exact input/output DTO、mutation/read Port、stable error、Mock、consumer version与compatibility surface均未冻结；missing/change/replace loser必须保持expected lifecycle stale，不能借用content integrity corruption掩盖。以下三项是进入exact Contract设计的全部跨owner解锁条件：

### 5.1 精确 unblock owner/actions

| Owner | accepted前缺口 | 必须接受的最小动作 |
|---|---|---|
| ITEM-07 | receipt双snapshot字段、profile current/precedence和composition locator未收敛 | 收敛为single candidate fact + authoritative composition exact locator；冻结slot precedence/source contribution；明确receipt永不写或宣布current |
| ITEM-17 | `subagent-run`、child `agent-run`与ParentLink关系不清，lineage只有候选 | 冻结child唯一context locator/state owner、parent snapshot lineage输入、有限遍历上限与cycle/overflow行为；禁止两个aggregate各持current |
| ITEM-20 | INLINE/FORK/finite/standalone locator与owner未统一，`effectivePermissionHash`无authority provenance | 逐mode冻结：INLINE继承哪个Run、FORK只消费ITEM-17哪个child locator、finite/standalone是否自有context及其state owner；caller/live latest hash不得成为authority |

三项必须是对应Item Contract中的`done/accepted`事实，聊天约定、candidate interface、shape-valid ref、Mock或本WO文字都不能解除。之后用fresh context重读current source，再冻结本WO的exact surface、错误、bounds、fixture、files与validation。

## 6. 行为与边界

当前产品代码、测试与fixture写范围为零；本轮只更新ITEM-08的README/plan/contract/behavior和本WO。未来implementation allowlist尚未冻结。

明确非目标：修改requirements/architecture/roadmap；修改ITEM-07/12/17/20/10；实现permission snapshot aggregate、permission evaluator、Effect、approval/fence/reconcile、child/Skill context；新增generic current module、second ledger/latest index；删除historical content；复制Adeptify源码。

## 7. 验收

本WO保持blocked时，只能验收文档一致性和以下设计事实：

1. root locator/state owner唯一指向ITEM-08 `agent-run`；
2. ITEM-07 receipt、ITEM-04 Operation、ITEM-12 content/edge和ITEM-10 Effect均明确非current owner；
3. initial attach/replace使用Run-owner CAS并维护独立relation revision；
4. same-key replay、restart exact restore、ITEM-12 before/after只读复验和old content retention均有明确oracle；
5. 三个cross-owner unblock action精确且没有猜API、fixture、argv、数值bound或文件allowlist。

Implementation tests与可直接运行的产品验收命令尚不能安全定义；把本页改为`ready`前必须补齐正向、负向、并发、response-loss、restart、relation-change与historical-retention案例，并依据当时真实source给出命令。

## 8. 失败与恢复

- 任一owner只能提供mutable latest、caller hash或receipt双字段时，保持blocked，不在ITEM-08/12/10加兼容mapping。
- 如果child/Skill被要求复用root locator但对应state/ParentLink无法同transaction证明，停止并回到ITEM-17/20，不扩张本WO。
- 如果实现需要顺序双写Run与独立relation row、用Operation或content edge对账，说明owner设计已偏离，停止而不是加补偿层。
- 目标已缩小到root owner且三项依赖未accepted时停止；不为了提前开发而冻结猜测细节。

## 9. 开工顺序

1. ITEM-07、ITEM-17、ITEM-20各自完成第5.1节accepted correction。
2. fresh designer重读这些Contract、CTR-ITEM-12-011与ITEM-08 current source，确认无第二事实源。
3. 补齐exact API/Port/error/version/bounds、implementation files、fixtures、validation argv与完整DoD。
4. 只有页首同时更新为`ready / ready`后，writer才可实现。
