# WO-ITEM-08-019 M3 attached settle-turn

> ITEM-08 唯一 production settle-turn source。leftover-pin 08-018 running `m3-agent-turn` handle。unique-consume 新 Application `settleAgentTurnV1`（001 `transitionAgentV1` + 002 codec + 011 `currentBinding`）。不 wrapping 08-008 leftover 当 loop orchestrator。不 `continueAgentRunV1`。不写 `src/composition/**`。不 import `policy/**`。不得占用 `CTR-ITEM-08-016` / `039` / `040` / `041` / `FX-ITEM-08-033`～`035`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior | `ITEM-08` / `ACT-ITEM-08-019` / `CTR-ITEM-08-042` / `BEH-ITEM-08-034` |
| 设计修订 | `3` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| Contract review | fresh scoped A 级 r3 `ACCEPT 0/0/2` |
| Implementation review | fresh scoped A 级 `ACCEPT 0/0/2` then P2 closed |
| Milestone / 风险 / 完成等级 | `Runtime Core` / `A` / `module source` |
| 前置 | `WO-ITEM-08-018`、`WO-ITEM-08-004` leftover activate、`WO-ITEM-08-001` accepted |
| 后继 | unique continue；01 composition 接线；不把 08-006 leftover / 01-014 / 01-015 标 ready |
| 迁移分类 | `适配复用` 001 settle-turn；vendor copy=`0` |

08-018 activate 签发 running handle 且持 lease。`continueAgentRunV1` 在 active turn 上是 `TURN_ALREADY_ACTIVE`。001 `settle-turn completed` 要求 turn=`committing`；activate 后 turn 仍 `prepared`。本页 **新** Application 控制顺序（**不是** leftover-pin CTR-025 单命令；**不是** wrapping 08-008 leftover）：`turnId` 必填自 018 `activeTurnRef.id`；completed 在内存按 after.revision 线程化四步 001 命令后 **一次** CAS。不 duck-type `model.complete` / `tools.dispatch`。不 import `scripted-agent-turn.ts`。修订 2 关闭 review-1 Blocker。修订 3 关闭 review-2 P1：001 facts 闭集 leftover-pin CTR-003 `{nowMs,commandFingerprint,expectedRevision,resolutionCommitted,externalOutcome}`（同一 settle fingerprint、`resolutionCommitted:true`、`externalOutcome:"none"`、expectedRevision 线程化）；不是 leftover-pin 004 控制流。probe `settle-turn` 在 prepared+completed 上的 `INVALID_RUN_TRANSITION` 不是产品错误，只进入 mark 链；若 probe `applied` 则直接 CAS，不进 mark。Store CAS `expectedRevision` 恰物理 `row.ref.revision`。

## 1. 功能与目标

内部调用方构造 `createM3AttachedAgentSettleSourceV1`，注入 Store/Clock/Runtime。`settle` leftover-pin 08-018 running 八键 handle，unique-consume `settleAgentTurnV1`，签发 settled `m3-agent-turn` handle（无 `activeTurnRef`）。

用户结果：prepared→running→settled，后继 continue 才可在无 lease 的 running Run 上新 turn。

非目标：不 public facade。不 `continueAgentRunV1`。不 scripted driver / Model start / Tool execute。不 import `policy/**` / `composition/`。不改 08-016/08-018 factory。Host command 增量=`0`。

## 2. 必要背景与系统边界

001 `applySettle`：`outcome=completed` 且 turn≠`committing` → `INVALID_RUN_TRANSITION`。activate 只把 Run 标 running、挂 `activeTurnId`，turn 仍 `prepared`。completed 必须先 `mark-model-dispatched` → `mark-receiving` → `mark-committing`。failed/cancelled 可对 leased prepared turn 直接 settle。

08-008 leftover 在 `model.complete` 之后内存走同一 mark 链；本页不调 complete/dispatch，不 import `scripted-agent-turn.ts`。

08 adapter 只读 08-owned `currentBinding` sibling；缺 → `PERMISSION_CURRENT_NOT_FOUND` persist=0。禁止 `policy/**` import。

禁止：第二套 Run 状态机；伪造 08 才诞生的 refs；把 08-006 leftover 标 ready。

## 3. 架构位置与调用链

```text
createM3AttachedAgentSettleSourceV1({schemaVersion,store,clock,runtime})
→ 捕获 get/commit/now 与 owner
settle({schemaVersion,handle,idempotencyKey,outcome})
→ leftover-pin 08-018 八键 running m3-agent-turn；turnId=handle.activeTurnRef.id
→ settleAgentTurnV1({store,clock,owner,command:{runRef,idempotencyKey,outcome,turnId}})
→ 外层 settled 九键 handle
```

Application 唯一文件 `packages/sdk/src/agent/core/application/settle-agent-turn.ts`。Adapter 唯一文件 `packages/sdk/src/agent/adapters/m3-attached-agent-settle-source.ts`。**禁止**把 `settleAgentTurnV1` / `createM3AttachedAgentSettleSourceV1` 写入 `m3-agent-loop-source.ts` 或 `m3-attached-agent-loop-source.ts`。settle digest helper 可加在 `m3-agent-loop.ts`（不得出现 `settleAgentTurnV1` token）。types/digest 经 `agent/core/index.ts` 具名导出。factory 不上 barrel。

## 4. 技术逻辑

### 4.1 Application `settleAgentTurnV1`

信封 **新闭集**（不是 leftover-pin CTR-025 单命令）：required 恰 `store,clock,owner,command`。command required 恰 `runRef,idempotencyKey,outcome,turnId`。`outcome` ∈ `{completed,failed,cancelled}`。`turnId` leftover-pin 001 domain id。非法 → `AGENT_INPUT_INVALID` persist=0 clock=0。缺 sibling → `PERMISSION_CURRENT_NOT_FOUND` clock=0 commit=0。永不 throw（catch 映射）。

fingerprint tag `prologue-agent-settle-turn-v1\0` + canonical `{schemaVersion:1,op:"settle-turn",runId,idempotencyKey,outcome,turnId}`。

内层：load 002 codec 同行 → 要求 `currentBinding` → Clock.now **一次**。每步 facts leftover-pin CTR-003 闭集，**不是** leftover-pin 004 控制流：

```
nowMs = 该次 Clock.now().wallTimeMs（全链同一）
commandFingerprint = 本 settle fingerprint（全链同一）
expectedRevision = 当前 record.revision（第一步=decoded row run.revision；每步 applied 后换成 after.revision）
resolutionCommitted = true
externalOutcome = "none"
```

禁止缺键。禁止用第一步 revision 跑后续 mark。

控制顺序（本页唯一，不是 008 `lifecycleCommands` 产品）：

1. `transitionAgentV1({kind:"settle-turn",outcome,turnId})`。
   - `no_change`（该 `turnId` 已同 outcome 终态）→ `{status:"settled",handle}` persist=0 clock 已用。
   - `applied` → **直接** 一次 CAS 该 after，**不**进 mark 链。
   - `outcome=completed` 且 `INVALID_RUN_TRANSITION`（prepared 未 committing，001 预期）→ **不是**产品错误，进入步骤 2。
   - 其它 domain 码 → 产品错误 commit=0。
2. `outcome=completed` 且步骤 1 为该预期 `INVALID_RUN_TRANSITION`：内存 **顺序** 对同一 `turnId` 应用 `mark-model-dispatched` → `mark-receiving` → `mark-committing` → `settle-turn completed`。每步 `applied` 后 record=after 且 `expectedRevision=after.revision`。任一步失败原样，commit=0。
3. `outcome=failed|cancelled` 且步骤 1 非 `no_change`/`applied`：产品错误（direct settle 已在步骤 1）。

Store CAS `expectedRevision` 恰物理 `row.ref.revision`（002 同行），**不是** domain after.revision。

成功后 `copyAgentRunStoreValueV1` 保 relationRevision，**一次** CAS。`settledTurnRef` 源：`{kind:"agent-turn", id: command.turnId, revision: after.turns 中该 id 的 revision}`。无 `activeTurnRef`。禁止 `latestTurn` 当 ref 源。

内层成功 handle：

```
runRef/sessionRef/operationRef 三键 copy
state = 001 之后 Run state（completed→running；failed→failed；cancelled→cancelled）
revision
settledTurnRef
```

Replay：**不是** lastCommand（001 lifecycle 命令无 commandIdempotencyKey）。只走步骤 1 `no_change`。

六码：`AGENT_INPUT_INVALID`、`INVALID_RUN_TRANSITION`、`PERMISSION_CURRENT_NOT_FOUND`、`RESOLUTION_DENIED`、`IDEMPOTENCY_CONFLICT`、`RUN_REVISION_CONFLICT`。Host command 增量=0。

### 4.2 Adapter factory / settle

Factory closed-read 恰 `schemaVersion,store,clock,runtime`。非法 throw frozen `{code:"RUNTIME_OPTIONS_INVALID"}`。捕获 `Reflect.apply` 原 receiver。

`settle` required 恰 `schemaVersion,handle,idempotencyKey,outcome`。extra/missing/accessor/symbol → `AGENT_INPUT_INVALID` persist=0。handle leftover-pin 08-018 **turn** 八键：`kind=m3-agent-turn` `state=running` own-keys 恰 `{schemaVersion,kind,runRef,sessionRef,operationRef,state,activeTurnRef,handleDigest}`。08-016 **与** 08-018 prepared `m3-agent-loop` handle → `AGENT_INPUT_INVALID` persist=0（形状先于 `currentBinding`）。`turnId` = `handle.activeTurnRef.id`。`idempotencyKey` UTF-8 `1..256` 无 NUL。

内层 `{status:"settled",handle}` → 外层 `{status:"ok",handle}`。**不** leftover-pin 018「inner state 必须 running」闸：inner `state` 是 Run state（completed 后仍 `running`；failed/cancelled 为对应终态）。外层：

```
schemaVersion=1
kind="m3-agent-turn"
runRef/sessionRef/operationRef 三键 copy
state="settled"
settledTurnRef 三键 copy
outcome 原样
handleDigest
```

九键。`handleDigest` 唯一算法：

```text
value = { schemaVersion:1, kind:"m3-agent-turn-settle", runRef, sessionRef, operationRef, settledTurnRef, outcome, idempotencyKey }
encoded = encodeCanonicalJsonValueV1({ schemaVersion:1, value, limits: RESOLUTION_RECEIPT_FINGERPRINT_LIMITS })
encoded.status !== "valid" → AGENT_INPUT_INVALID
handleDigest = sha256Digest( UTF8("prologue-m3-agent-turn-settle-v1\0") CONCAT encoded.bytes )
```

独立 oracle 不得只用生产 helper。same settle key replay 同 digest / settledTurnRef / outcome。

外层 leftover-pin 08-018 信封：内层 settled → ok；内层 rejected 六码原样；其它/throw → `AGENT_INPUT_INVALID`。永不 throw。

## 5. Contract

### CTR-ITEM-08-042

- **Surface：** `packages/sdk/src/agent/core/application/settle-agent-turn.ts#settleAgentTurnV1` 与 `packages/sdk/src/agent/adapters/m3-attached-agent-settle-source.ts#createM3AttachedAgentSettleSourceV1`。digest helper 经 `agent/core/index.ts` 具名导出。factory 不上 barrel。无 public/package/composition。禁止写入 `m3-agent-loop-source.ts` / `m3-attached-agent-loop-source.ts`。不占用 CTR-ITEM-08-016/039/040/041 编号。`computeM3AgentTurnHandleDigestV1` 字节稳定。
- **输入 / 输出：** factory 四键。settle 四键 → 外层九键 `{schemaVersion,kind,runRef,sessionRef,operationRef,state,settledTurnRef,outcome,handleDigest}` 且 `state="settled"`。Application command **必填** `turnId`。digest 预像 `kind:"m3-agent-turn-settle"`（与 handle `kind:"m3-agent-turn"` 不同，故意）。Host command 增量=0。
- **稳定错误：** 六码原样 `{status:"error",code}`；其它/throw → `AGENT_INPUT_INVALID`。缺 sibling / 非法 handle / extra-key：clock=0 persist=0。settle 永不 throw。factory `RUNTIME_OPTIONS_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-08-036` + Memory store + 真实 08-018 prepare→attach→activate 再 settle。lease 证明=decode 002 行 `activeTurnId` 缺且该 `turnId` 终态。**禁止** 测试调用 `continueAgentRunV1`。08-018 leftover-pin 回归。scripted driver 不是生产证据。
- **版本：** `1`。改 factory/settle 键、digest tag、升 public/composition、mark 链多次 CAS、改 08-018 factory、把 completed 改回单 `settle-turn` 为 breaking。

## 6. 行为与边界

允许修改：

```text
packages/sdk/src/agent/core/application/settle-agent-turn.ts
packages/sdk/src/agent/adapters/m3-attached-agent-settle-source.ts
packages/sdk/src/agent/core/domain/m3-agent-loop.ts
packages/sdk/src/agent/core/index.ts
packages/sdk/test/item-08/p0/m3-attached-agent-settle.test.ts
packages/sdk/test/fixtures/item-08/m3-attached-agent-settle.v1.json
docs/items/ITEM-08-agent-loop-control/{README.md,plan.md,contract.md,behavior.md}
docs/items/ITEM-08-agent-loop-control/work-orders/WO-ITEM-08-019.md
docs/items/ITEM-01-repository-governance/roadmap.md
GOAL.md
```

禁止改 `start-agent.ts` / `activate-agent-turn.ts` / `scripted-agent-turn.ts` / `continue-agent.ts` 公式、07-011、composition 产品函数体、`architecture.md`、`crates/**`、`policy/**`。禁止占用 `FX-ITEM-08-001`～`035`。禁止 `new Date`、`composition/`、`issue(`、`scriptedAgentTurn`、`model.complete`、`tools.dispatch`。禁止把 08-006 leftover 标 ready。数字字面不得下划线。

N/A：Host/Provider/Tauri。secret：error/handle 不得含 prompt。

## 7. 验收

fixture `{schemaVersion:1,fixtureId:"FX-ITEM-08-036",contractVersion:1,cases:[...]}`。至少：

1. 08-018 prepare→attached start→activate → settle `completed` ok；九键 `state=settled` `outcome=completed`；digest 独立 oracle；decode 同行 `activeTurnId` 缺且 `settledTurnRef.id` 终态；Run `running`
2. 08-016 **与** 08-018 prepared `m3-agent-loop` handle settle → `AGENT_INPUT_INVALID` persist=0
3. same settle key replay digest/settledTurnRef/outcome 不变 extra commit=0
4. `outcome=failed` settle → outer `outcome=failed`；Run `failed`；inner 不因 state≠running 被 adapter 折成 `AGENT_INPUT_INVALID`
5. 源码 adapter/application 无 `scriptedAgentTurn` / `continueAgentRunV1` / `composition/` / `policy/` / `issue(`；08-018 源码无 `settleAgentTurnV1`
6. extra-key settle persist=0

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-08/p0/m3-attached-agent-settle.test.ts packages/sdk/test/item-08/p0/m3-attached-agent-loop.test.ts packages/sdk/test/item-08/p0/activate-agent-turn.test.ts --maxWorkers=1 --fileParallelism=false
node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false
node scripts/check-architecture.mjs --verify-only
node scripts/check-write-owners.mjs
node scripts/check-docs.mjs
```

## 8. 失败与恢复

缺 sibling / 非法 handle 写 0。same-key replay 走 001 no_change / store idempotency。崩溃后 caller 再 settle。

## 9. 开工顺序

08-018 + 08-004 leftover + 08-001 accepted → 冻结 CTR-042 revision 3 → Contract r1 `REJECT 2/2` → r2 P1 → r3 `ACCEPT 0/0/2` → 实现 application + adapter + fixture → 回归 23/23 两遍 + tsc/architecture/write-owners/docs → implementation `ACCEPT 0/0/2` → P2 关闭（replay commit delta=0；08-016 loop handle persist=0）→ `ready/done/accepted`。
