# WO-ITEM-09-002 Board command/query service

> 本页是 `ACT-ITEM-09-002` 的唯一父页。当前不是 implementation-ready：不得写 Board Store/service/public 产品，不得新建 `002-N` 或其他微 WO。已验收的 002-A～M 保持只读。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-09` / `ACT-ITEM-09-002` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M4` |
| 迁移分类 | `适配复用` accepted TaskBoard Domain + ITEM-02 AtomicStore + ITEM-04 canonical event + ITEM-08 Run root；vendor copy=`0` |

## 0. 复杂度审查

### 当前必须

- 002 唯一拥有 `task-board-entry` authoritative snapshot/codec、Board/Node revision、last-command idempotency 与 retained Board event intent。
- create/mutate/get/listNodes/subscribe 走同一 service/repository 责任链，并复用 001 与 002-A～M，不复制 Domain 校验。
- Run root 只经 accepted 窄 read seam 验证；canonical event 只经 ITEM-04 writer/subscriber Port；跨域 application deep import 为 0。

### 可以延后

- Board identity mint、authoritative envelope exact keys、node-page cursor frame、Board event payload registry 与 public export exact allowlist，待 owner blocker 关闭后在本页一次性冻结。
- Plan ingestion、Goal mutation、Exit Plan、recovery projector 仍分别归 003/011/005/006；不夹入 002。

### 应当删除

- 001 的 persist/service/journal leftover。
- 把 CTR-ITEM-04-005 ResultResource 当 Board journal/CAS 前置。
- 第二 `task-board-entry-v1` codec、第二 event journal、伪 `operation-command-fact`、直接读取 `AGENT_RUN_STORE_CODEC`。
- 002-N 或按单函数继续拆微 WO。

结论：002 可以保持一份正常大小、self-contained 的 command/query service WO，不需要继续拆微切片；但当前不能冻结为 `ready/ready`。

## 1. 功能与目标

目标是在同一 ACT 内形成 create/mutate/get/listNodes/subscribe 的完整 Board service，输出 stable snapshot/page/events，并以唯一 authoritative Board envelope 承载 revision、idempotency 与 retained event intent。

现在冻结 exact schema、adapter 或 public surface 会迫使实现者 deep import 外国 application、伪造 Operation event source，或与 Goal-only codec 建立第二事实源，因此当前只记录稳定责任链和退出门，不开始实现。

## 2. 必要背景与系统边界

已关闭并可只读消费：

- ACT-001 pure DAG reducer 已 `ready/done/accepted`；persist/service/journal 不再属于 001。
- 002-A～J 的全部 `BoardCommand` / create Domain 变体均 `done/accepted`。
- 002-K～M 的 `states + boardRef + limit` Domain 信封均 `done/accepted`；原父页中 L/M “未标 ACCEPT”是 stale projection。
- ITEM-02 CTR-003 AtomicStore、ITEM-04 CTR-003 writer/page-reader 与 CTR-004 subscriber 均已 `done/accepted`。
- `WO-ITEM-08-004` 已 `ready/done`，但只交付 `activateAgentTurnV1`；它不等于 `CTR-ITEM-08-004` 的 Run `get` 半边。

当前 blocker：

| ID | 当前事实 | 唯一 owner | 退出条件 |
|---|---|---|---|
| `BLOCK-09-002-01` | 当前没有 taskboard application 可合法消费的 exact Run-root `get` seam。`WO-ITEM-08-004` activate-turn 已完成，但不是该 seam | ITEM-08 / `CTR-ITEM-08-004` get half；composition 只负责注入 | accepted 窄读面以 Runtime-derived owner + exact `runRef` 返回 immutable Run root 必要投影，并对 absent/foreign/stale fail closed；002 通过 taskboard-owned Port 消费，不 import `agent/application/**` 或 agent codec |
| `BLOCK-09-002-02` | ITEM-04 `CanonicalEventIntentV1.source.kind` 当前只接受 `operation-command-fact`；Board CAS 不是 Operation fact | ITEM-04 / CTR-003 payload/source/append owner | accepted additive Board-mutation producer/source seam；必须冻结 stream identity、payload registry、retained append identity、response-loss replay，且不新增 sequence/cursor/journal owner；不得把 Board aggregate 绑定或伪装为 Operation fact |
| `BLOCK-09-002-03` | accepted 011-F/G 把同名 `task-board-entry-v1` codec 放在 `persist-goal.ts`，但其 envelope 只有 Goal persist-intent，不是 Board snapshot | ITEM-09 主 Session 串行裁决；authoritative owner 必须是 ACT-002，ACT-011 仅消费 | 把 codec/snapshot owner 明确归 002；011 set/update/clear 改为同一 Board mutation surface 的 consumer；同 kind/id 只剩一个 codec、一个 revision、一个 idempotency ledger，现有 Goal intent 证据不得冒充完整 Board |

任一 blocker 未关闭时保持 `incomplete/blocked`，不得绕过 blocker 写兼容层或第二事实源。

## 3. 架构位置与调用链

```text
App adapter
→ taskboard public facade
→ Board service/query
   ├→ taskboard-owned RunRootReadPort → ITEM-08 accepted Run get
   ├→ 002-A～M command/query validators + 001 reducer
   ├→ Board repository → ITEM-02 AtomicStore
   └→ taskboard-owned BoardEventPort
       ├→ ITEM-04 canonical writer/page-reader
       └→ ITEM-04 canonical subscriber
→ BoardMutationReceipt / TaskBoardSnapshot / NodePage / BoardEvent
```

ACT-002 拥有 Board business fact 和安全 payload 语义；ITEM-02 只拥有物理 CAS/cursor primitive；ITEM-04 只拥有 event append/sequence/cursor/subscription；ITEM-08 只拥有 Run root。public facade 不直接读 Store、Run codec 或 Event Journal。

## 4. 技术逻辑

blocker 关闭后，本页必须一次冻结：

- `create`：验证 exact Run root/owner 后调用 002-A，确定性产生 Board identity，CAS revision 1，并把首个 bounded event intent 与 Board business fact 一起保留。
- `mutate`：读 authoritative Board；先裁决 same-key replay / changed-input conflict / expected Board+Node revision；调用对应 002-D～J 与 001 reducer；一次 CAS 提交新 snapshot + last command + event intent。
- `get/listNodes`：只读 authoritative Board snapshot。`listNodes.afterCursor` 是 002-owned stable node-page cursor，绑定 owner、board exact revision、states query fingerprint 与 snapshot revision；不复用 ITEM-04 event cursor 或裸 AtomicStore cursor。
- `subscribe`：只消费 ITEM-04 cursor/subscriber；不得 mint sequence/cursor，不得把 node-page cursor 当 event cursor。
- codec：只允许一个 `task-board-entry-v1` authoritative envelope。Goal、Plan 与后继 recovery 都修改或读取它，不创建 sibling Store kind/codec。

## 5. Contract

当前可消费 `CTR-ITEM-02-003`、`CTR-ITEM-09-013～023/025/039/040`。`CTR-ITEM-04-003/004` 只提供现有 canonical event writer/page-reader/subscriber；`CTR-ITEM-08-004` 当前未提供 002 所需的合法 exact Run-root read seam。

002 的 Board authoritative envelope、RunRootReadPort、BoardEventPort、node-page cursor、receipt/error 与 public surface 仍未冻结。只有 `BLOCK-09-002-01～03` 全部关闭，才能在本节补齐 exact Contract IDs、Surface、输入/输出、稳定错误、Mock/消费者和版本；实现者不得自行补猜。

## 6. 行为与边界

Board business fact 由 ACT-002 以一个 authoritative AtomicStore CAS 提交，并在同一 Board envelope 保留有界 event intent；canonical event append/sequence/cursor/subscription 只经 ITEM-04 journal drain。两者不是同一个物理 transaction，也不建立第二 outbox entity。

当前产品与测试 allowlist 为 **empty**。不得修改 `packages/sdk/src/**`、`packages/sdk/test/**`、package export、API Report、ITEM-04/08/11 文档或 roadmap；不得 stage/commit/push。

## 7. 验收

当前没有可诚实运行的 002 产品验收命令，因为 exact codec/event/run Port 尚未冻结；不得用 002-A～M 的 Domain green 代替 service readiness。

恢复设计后，本页至少覆盖：

- create + 七类 mutation + get/listNodes/subscribe 的正向、invalid、not-found、revision/idempotency conflict；
- same-key response loss、CAS 后 append 前 kill、append 后 response 前 kill、restart replay、concurrent mutation one-winner；
- absent/foreign Run、corrupt Board envelope、stale node-page cursor、event gap/overflow/cancel；
- production/Mock 同 Contract，且第二 codec/journal、agent/session deep import、raw 正文/path/secret 计数均为 0；
- focused Vitest、isolated strict TypeScript、architecture、API Report（若 public surface 变化）与 diff-check exact argv。

## 8. 失败与恢复

Board CAS 成功而 event append/response 未完成时，重启或 same-input replay 只补发 retained intent 并恢复原 receipt；后继 mutation 不得越过未对账 intent。event append 失败不回滚已提交 Board，也不得报告虚假 cursor。对应 stable error/reconciliation projection 必须在本页冻结后才可编码。

## 9. 开工顺序

1. 主 Session 串行关闭 `BLOCK-09-002-03` 的 ACT-002/011 codec owner 冲突，并由 ITEM-08、ITEM-04 owner 分别关闭 `01`、`02`。
2. fresh design writer 只在本文件冻结 local exact Contract、files、fixtures、commands 和 DoD，不新建 002-N。
3. fresh scoped review 确认 Blocker/P1=`0/0`，页首才可改为 `ready / ready`。
4. writer 只按冻结 allowlist 实现；主 Session 验收后再同步 roadmap。
