# WO-ITEM-08-021 M3 attached control source

> ITEM-08 唯一 production control source。leftover-pin 08-018 running 八键 **或** 08-019 settled 九键 `m3-agent-turn` handle。unique-consume `controlAgentRunV1`（kind=`stop|pause|resume`）。不 retry。不 public/composition。不 wrapping 08-006 leftover。不 import `policy/**`。不得占用 `CTR-ITEM-08-016` / `039`～`043` / `FX-ITEM-08-033`～`037`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior | `ITEM-08` / `ACT-ITEM-08-021` / `CTR-ITEM-08-044` / `BEH-ITEM-08-036` |
| 设计修订 | `3` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| Contract review | fresh scoped A 级 r3 `ACCEPT 0/0/0` |
| Implementation review | fresh scoped A 级 `ACCEPT 0/0/1` |
| Milestone / 风险 / 完成等级 | `Runtime Core` / `A` / `module source` |
| 前置 | `WO-ITEM-08-005-A`、`WO-ITEM-08-018`、`WO-ITEM-08-019`、`WO-ITEM-01-031` accepted |
| 后继 | 01 public control；不把 08-006 leftover / 01-014 / 01-015 标 ready |
| 迁移分类 | `适配复用` controlAgentRunV1；vendor copy=`0` |

01-031 已把 settle/continue 接到 public。Run 在 completed settle 后仍 `running`；activate 后持 lease。本页把这两种 handle 交给 005-A `stop|pause|resume`，关闭 Run。08-016 prepared loop、08-020 prepared turn、`kind:"retry"` → adapter `AGENT_INPUT_INVALID` persist=0。不 wrapping 08-006 leftover。不 public。

## 1. 功能与目标

内部调用方构造 `createM3AttachedAgentControlSourceV1`。`control` leftover-pin 018 running 八键或 019 settled 九键，unique-consume `controlAgentRunV1`。

用户结果：activate 后可 abort；settle completed 后可 stop/pause；pause 后 resume。无 pending。无 retry facts。

非目标：不 public facade。不 `kind:"retry"`。不 scripted driver / Model / Tool execute。不 import `policy/**` / `composition/`。不改 08-016/018/019/020 factory。Host command 增量=`0`。

## 2. 必要背景与系统边界

005-A continuable control：`running` 上 stop/pause（`externalOutcome:"none"` → 无 active dispatch → 直接 `cancelled`/`paused`，清 `activeTurnId`）；`paused` 上 resume（control 注入 `revalidationPassed:true`）。Run state 为 `failed|cancelled|completed` 时 stop 为 001 `no_change` → 005-A `{status:"applied",receipt}` persist=0 **clock=1**（首次仍 `clock.now()`；只有 `lastCommand` 命中才 clock=0）。08-019 `outcome="completed"` 后 Run 仍 `running`，不是 Domain `completed`；对该 settled handle stop → `cancelled`。本页 **不**发送 `expectedRevision` / `expectedRunRevision`；005-A 内部 Domain facts 用 `record.revision`，Store CAS 用物理 `row.ref.revision`。

same-key replay leftover-pin 005-A：`lastCommand` 命中后 receipt `{previousState: 当前 Run state, state: 当前 Run state, runRevision: 当前 revision}`。首次 applied 的 `previousState` 是转移前 state；replay **不**字节等于首次 receipt（`previousState` 变为 current）。外层 `{status:"ok",receipt}`；`state` 与 `runRevision` 与首次 applied 相同；extra commit=0；clock=0。禁止 adapter 缓存首次 receipt。

禁止：pending；retry facts；伪 user message；wrapping 08-006 leftover ready。

## 3. 架构位置与调用链

```text
createM3AttachedAgentControlSourceV1({schemaVersion,store,clock,runtime})
→ 捕获 get/commit/now 与 owner
control({schemaVersion,handle,idempotencyKey,kind})
→ leftover-pin 018 running 八键或 019 settled 九键
→ controlAgentRunV1({store,clock,owner,command:{kind,runRef,idempotencyKey}})
→ 外层 leftover-pin 005-A receipt
```

唯一文件 `packages/sdk/src/agent/adapters/m3-attached-agent-control-source.ts`。**禁止**写入 `m3-agent-loop-source.ts` / `m3-attached-agent-loop-source.ts` / `m3-attached-agent-settle-source.ts` / `m3-attached-agent-continue-source.ts` / `control-agent.ts`。factory 不上 barrel。无 composition。

## 4. 技术逻辑

Factory closed-read 恰 `schemaVersion,store,clock,runtime`。非法 throw frozen `{code:"RUNTIME_OPTIONS_INVALID"}`。捕获 `Reflect.apply` 原 receiver。factory `runtime` leftover-pin 018 `copyRuntime` 恰 `{schemaVersion:1,owner}`。

`control` required 恰四键 `schemaVersion,handle,idempotencyKey,kind`。extra/missing/accessor/symbol → `AGENT_INPUT_INVALID` persist=0。永不 throw。`kind` ∈ `{stop,pause,resume}`；`retry` 形状闸 `AGENT_INPUT_INVALID` persist=0（不调内层）。`idempotencyKey` leftover-pin 005-A UTF-8 `1..256` 无 NUL。

handle **恰两种**闭集，按 own-keys 分发（禁止 `'settledTurnRef' in handle` / truthy）：

1. 018 running 八键：`kind="m3-agent-turn"` `state="running"` own-keys 恰 `{schemaVersion,kind,runRef,sessionRef,operationRef,state,activeTurnRef,handleDigest}`
2. 019 settled 九键：`kind="m3-agent-turn"` `state="settled"` own-keys 恰 `{schemaVersion,kind,runRef,sessionRef,operationRef,state,settledTurnRef,outcome,handleDigest}`

08-016/08-018 prepared `m3-agent-loop`、08-020 prepared turn（`turnRef`、无 `activeTurnRef`）→ `AGENT_INPUT_INVALID` persist=0。`outcome` **不**写入 005-A 信封。failed/cancelled 合法九键仍调内层；005-A 对终态 Run stop 为 `no_change` applied persist=0。

内层信封：

```
store/clock = 捕获
owner = factory runtime.owner
command = { kind, runRef = handle.runRef 三键 copy, idempotencyKey }
```

无 `facts`。无 `signal`。无 `reasonCode`（可选键不传）。无 retry 字段。

内层 `{status:"applied",receipt}` → 外层 `{status:"ok",receipt}`。receipt leftover-pin 005-A 三键 `{previousState,state,runRevision}`。**不**发明 m3-agent-control handle / digest tag。same-key replay leftover-pin 005-A：`state`/`runRevision` 与首次 applied 相同；`previousState` 等于 current Run state（不是首次 previousState）；extra commit=0；clock=0。

内层 `{status:"rejected",error}` 八码原样 `{status:"error",code}`：`AGENT_INPUT_INVALID`、`AGENT_COMMAND_INVALID`、`INVALID_RUN_TRANSITION`、`RESOLUTION_DENIED`、`IDEMPOTENCY_CONFLICT`、`RUN_REVISION_CONFLICT`、`RETRY_NOT_SAFE`、`RETRY_RECONCILIATION_REQUIRED`。其它/throw → `AGENT_INPUT_INVALID`。永不 throw。

## 5. Contract

### CTR-ITEM-08-044

- **Surface：** `packages/sdk/src/agent/adapters/m3-attached-agent-control-source.ts#createM3AttachedAgentControlSourceV1`。factory 不上 barrel。无 public/package/composition。禁止写入 08-016/018/019/020 adapter 与 `control-agent.ts`。不占用 CTR-ITEM-08-016/039/040/041/042/043。
- **输入 / 输出：** factory 四键。control 四键 → 外层 leftover-pin 005-A `{status:"ok",receipt}` 三键 receipt。Host command 增量=0。
- **稳定错误：** 005-A/005 leftover 八码原样；adapter 形状/throw/`retry` → `AGENT_INPUT_INVALID` persist=0。control 永不 throw。factory `RUNTIME_OPTIONS_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-08-038` + Memory + 真实 08-018 running 与 08-019 completed settled。08-019 leftover-pin 回归。禁止 scripted driver。
- **版本：** `1`。改 factory/control 键、升 public/composition/retry、改 08-019 factory、wrapping 08-006 leftover 为 breaking。

## 6. 行为与边界

允许修改：

```text
packages/sdk/src/agent/adapters/m3-attached-agent-control-source.ts
packages/sdk/test/item-08/p0/m3-attached-agent-control.test.ts
packages/sdk/test/fixtures/item-08/m3-attached-agent-control.v1.json
docs/items/ITEM-08-agent-loop-control/{README.md,plan.md,contract.md,behavior.md}
docs/items/ITEM-08-agent-loop-control/work-orders/WO-ITEM-08-021.md
docs/items/ITEM-01-repository-governance/roadmap.md
GOAL.md
```

禁止改 `control-agent.ts` / `continue-agent.ts` / `settle-agent-turn.ts` / `activate-agent-turn.ts` / 08-016/018/019/020 adapter 产品、composition、`architecture.md`、`crates/**`、`policy/**`。禁止占用 `FX-ITEM-08-001`～`037`。禁止 `new Date`、`scriptedAgentTurn`、`continue-pending`、`issue(`。禁止把 08-006 leftover 标 ready。数字字面不得下划线。禁止 import `agent/core/application` 除 `controlAgentRunV1` 具名。

N/A：Host/Provider/Tauri。secret：error/receipt 不得含 prompt。

## 7. 验收

fixture `{schemaVersion:1,fixtureId:"FX-ITEM-08-038",contractVersion:1,cases:[...]}`。至少：

1. 08-018 attach+activate → control stop ok；receipt `previousState=running` `state=cancelled`；decode 同行 `state=cancelled` 且 `activeTurnId` 缺；extra commit>0
2. 08-018 attach+activate → 08-019 settle completed → control stop ok；receipt `state=cancelled`
3. 08-018 attach+activate → 08-019 settle completed → pause ok `state=paused` → resume ok `state=running`
4. 08-020 prepared turn handle control → `AGENT_INPUT_INVALID` persist=0
5. `kind:"retry"` → `AGENT_INPUT_INVALID` persist=0
6. 08-019 `outcome=failed` settled handle stop → 外层 `{status:"ok",receipt}` 且 `previousState="failed"` `state="failed"` persist=0 **clock=1**（leftover-pin 005-A 终态首次 `no_change`；clock=0 只属于已提交 control `lastCommand` replay）
7. same stop key replay：外层 `{status:"ok",receipt}`；`state`/`runRevision` 与首次 identical；`previousState` 等于 current（cancelled）；extra commit=0；clock=0
8. extra-key persist=0
9. 源码无 `scriptedAgentTurn` / `continue-pending` / `composition/` / `policy/` / `issue(`；08-019/020 源码无 `createM3AttachedAgentControlSourceV1`

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-08/p0/m3-attached-agent-control.test.ts packages/sdk/test/item-08/p0/m3-attached-agent-loop.test.ts packages/sdk/test/item-08/p0/m3-attached-agent-settle.test.ts packages/sdk/test/item-08/p0/m3-attached-agent-continue.test.ts packages/sdk/test/item-08/p0/agent-control.test.ts --maxWorkers=1 --fileParallelism=false
node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false
node scripts/check-architecture.mjs --verify-only
node scripts/check-write-owners.mjs
node scripts/check-docs.mjs
```

## 8. 失败与恢复

形状失败 persist=0。same-key replay 走 005-A lastCommand。崩溃后 caller 再 control。

## 9. 开工顺序

08-005-A + 08-018 + 08-019 + 01-031 accepted → 冻结 CTR-044 → Contract r1 `REJECT 0/1` → r2 关 replay `previousState` → r2 `REJECT 0/1` → r3 关终态首次 clock=1 → Contract r3 `ACCEPT 0/0/0` → 实现 adapter + fixture → 回归 36/36 两遍 + tsc/architecture/write-owners/docs → implementation `ACCEPT 0/0/1` → `ready/done/accepted`。
