# WO-ITEM-01-032 Runtime Core public attached control

> ITEM-01 唯一 composition writer。阶段 3 Runtime Core：在已验收 `createM3RuntimeAttachmentV1` 上 **构造一次** `createM3AttachedAgentControlSourceV1`，发布 additive public `runtime.agent.control` leftover-pin **`CTR-ITEM-08-044`**。不写 `agent/adapters/**` 产品。不 import `agent/core/application`。不 import `policy/**`。不得占用 `CTR-ITEM-01-027` / `040`～`046` / `FX-ITEM-01-027`～`037`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior | `ITEM-01` / `ACT-ITEM-01-032` / `CTR-ITEM-01-047` / `BEH-ITEM-01-029` |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| Contract review | fresh scoped A 级 r1 `ACCEPT 0/0/1`（P2 已关：composition 不提 inner `applied`） |
| Implementation review | fresh scoped A 级 `ACCEPT 0/0/1` |
| Milestone / 风险 / 完成等级 | `Runtime Core` / `A` / `composition + public control` |
| 前置 | `WO-ITEM-01-031`、`WO-ITEM-08-021` accepted |
| 后继 | 阶段 3 Runtime Core 后继 unique 切片；不把 01-014 / 01-015 / 08-006 leftover 标 ready |
| 迁移分类 | `全新组装`；vendor copy=`0` |

08-021 已交付 module source，无 public importer。GOAL §7.2 禁止再堆无人消费的半边。本页唯一把 control 接到 `createRuntime`。不是 wrapping 08-006 leftover。不是 retry。

## 1. 功能与目标

clean App `createRuntime` 闭集不变，`composition.preset="local_agent"` 后：

- `runtime.agent` own-keys 恰 `activate,continue,control,prepare,settle,start`（code-unit 排序）
- `control({schemaVersion,handle,idempotencyKey,kind})` leftover-pin **`CTR-ITEM-08-044`**
- 01-031 `settle` / `continue` 与 01-030 `start` / `activate` 回归不变

用户结果：public facade 上 activate 后可 abort；settle completed 后可 stop/pause；pause 后 resume。无 pending。无 retry。

非目标：不 `AgentRuntimeFacade`。不 `kind:"retry"`。不 12 `issue(` / `revalidate(`。不 scripted driver / Model start / Tool execute。不 fat 编排 10-009/10-010/13-012/16-013。Host command 增量=`0`。不把 01-014 / 01-015 leftover 标 ready。

## 2. 必要背景与系统边界

01-031 已捕获 `store/clock/runtime/sessionGet/operationsPrepare`，构造 08-016/018/019/020 与 07-011。08-021 factory 四键 `{schemaVersion,store,clock,runtime}`。composition 只注入已捕获 store/clock/runtime。`snapshots.get` leftover-pin CTR-ITEM-01-045 闭集 echo；不是 12 issue。本页不改该 echo。

control leftover-pin 08-021：018 running 八键 **或** 019 settled 九键，exact own-keys 分发。`kind∈{stop,pause,resume}`。外层 leftover-pin 005-A `{status:"ok",receipt}` 三键 `{previousState,state,runRevision}`。same-key replay leftover-pin 08-021：`state`/`runRevision` 与首次 identical；`previousState` 等于 current（不是首次 previousState）；extra commit=0；clock=0。failed settled 首次 stop leftover-pin 08-021：`previousState="failed"` `state="failed"` persist=0 **clock=1**（clock=0 只属于已提交 control `lastCommand` replay）。本页 **不**发送 `expectedRevision` / `expectedRunRevision`。`outcome` **不**写入 control 信封。

禁止：改 08-016/018/019/020/021 factory 键；deep import `agent/core/application`；`controlAgentRunV1` token 写入 composition 源；wrapping 08-006 leftover。

## 3. 架构位置与调用链

```text
createM3RuntimeAttachmentV1 工厂闭集 = 01-027
  {schemaVersion,store,clock,runtime,sessionGet,operationsPrepare}
→ 01-027/029/030/031 已构造 loop / attached / settle / continue / startSource / tool / policy
→ 本页同步再构造一次 createM3AttachedAgentControlSourceV1
     store/clock/runtime = 已捕获
→ wrapRuntime additive agent.control

runtime.agent.control → 08-021 attached.control
```

composition 从 `agent/adapters/m3-attached-agent-control-source.ts` 具名 import factory。factory 不上 barrel。禁止 import `controlAgentRunV1`。

## 4. 技术逻辑

### 4.1 构造

在 `createM3RuntimeAttachmentV1` 既有 try 内同步构造。factory `runtime` leftover-pin 018/021 两键 copy `{schemaVersion:1,owner}`。非法仍 throw frozen `{code:"RUNTIME_OPTIONS_INVALID"}`。捕获 `Reflect.apply` 原 receiver。attachment 工厂键闭集 **不变**。

### 4.2 public `control`

required 恰四键 `schemaVersion,handle,idempotencyKey,kind`。委托 08-021 `control` leftover-pin **`CTR-ITEM-08-044`**。外层 leftover-pin `{status:"ok",receipt}` 三键 receipt 或 `{status:"error",code}`。永不 throw。

handle leftover-pin 08-021 两种闭集。08-016/08-018 prepared loop、08-020 prepared turn、`kind:"retry"` → adapter `AGENT_INPUT_INVALID` persist=0。completed settled stop → `cancelled`。failed settled stop leftover-pin 08-021 `no_change` 外层 `{status:"ok",receipt}`（composition 只委托，不提 inner `applied`）。

### 4.3 类型 / package / Host

`M3AgentRuntimeP0V1` additive `control`。own-keys 声明序 `activate,continue,control,prepare,settle,start`。新增：

- `M3AgentControlReceiptP0V1` 三键 `{previousState,state,runRevision}`
- `M3AgentControlInputP0V1` 四键 `{schemaVersion,handle,idempotencyKey,kind}`
- `M3AgentControlResultP0V1` `{status:"ok",receipt}` | `{status:"error",code}`

**不**发明 `m3-agent-control` handle / digest。**不**改 `M3AgentTurnHandleP0V1`。`Runtime`/`M2RuntimeV1` 仍 `agent?: unknown`。examples/minimal-agent type-import keys 含 `activate,continue,control,prepare,settle,start`。API Report additive member。sourceBinding specifier 集不变（仍 8）。`EXPECTED_AGENT_P0` 与 `generate-api-report.mjs` / `generate-entrypoints.mjs` plan digest pin 随 `agent-p0.ts` bytes 更新。

`createM3RuntimeAttachmentV1` 工厂键闭集 **不变**。`m2-runtime.ts` 产品函数体 delta=`0`。Host command 增量=0。diff 不含 `crates/**`。禁止改 `packages/sdk/src/agent/adapters/**`。

## 5. Contract

### CTR-ITEM-01-047

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1` 同一函数。public 仍只 01-026 `createRuntime`。`runtime.agent` own-keys 恰 `activate,continue,control,prepare,settle,start`。3/4 键 `start` 与 `activate` leftover-pin CTR-ITEM-01-045。`settle` leftover-pin CTR-ITEM-08-042。`continue` leftover-pin CTR-ITEM-08-043。`control` leftover-pin **CTR-ITEM-08-044**。不占用 CTR-ITEM-01-027/040/041/042/043/044/045/046 编号。不是 `AgentRuntimeFacade`。composition 源码不得含 `controlAgentRunV1` / `settleAgentTurnV1` / `continueAgentRunV1` / `activateAgentTurnV1` token。
- **输入 / 输出：** attachment 工厂闭集不变。control 四键 → `CTR-ITEM-08-044` `{status:"ok",receipt}` 三键 receipt。digest/handle 由 08-021 不发明；本页亦不发明。`snapshots.get` leftover-pin CTR-ITEM-01-045 闭集 echo；不是 12 issue。
- **稳定错误：** control 透传 CTR-ITEM-08-044 八码 + adapter `AGENT_INPUT_INVALID`。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。control 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-038`。01-027/01-029/01-030/01-031 回归（own-keys 断言改为 `{activate,continue,control,prepare,settle,start}`；不占用 FX-034/035/036/037 case id）。persist/clock 计数 leftover-pin `FX-ITEM-08-038`；Memory 不证明 Host。
- **版本：** `1`。改回 `{activate,continue,prepare,settle,start}`、fat 编排 12 issue、升 execute/retry、改 08-021 factory 键、Host command 增量非 0、composition 源写入 `controlAgentRunV1`、wrapping 08-006 leftover 为 breaking。本条 **唯一** supersede CTR-ITEM-01-046 own-keys `{activate,continue,prepare,settle,start}`。settle/continue/start/activate 输入输出仍 leftover-pin CTR-046/045。

## 6. 行为与边界

允许修改：

```text
packages/sdk/src/composition/m3-runtime.ts
packages/sdk/src/agent-p0.ts
packages/sdk/src/package-info.ts
scripts/generate-entrypoints.mjs
scripts/generate-api-report.mjs
api-report/@prologue-sdk.api.md
examples/minimal-agent/src/index.ts
packages/sdk/test/item-01/p0/m3-runtime-composition.test.ts
packages/sdk/test/item-01/p0/m3-start-prepare.test.ts
packages/sdk/test/item-01/p0/m3-attached-activate.test.ts
packages/sdk/test/item-01/p0/m3-attached-settle-continue.test.ts
packages/sdk/test/item-01/p0/m3-attached-control.test.ts
packages/sdk/test/fixtures/item-01/m3-attached-control.v1.json
docs/items/ITEM-01-repository-governance/{README.md,plan.md,contract.md,behavior.md}
docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-032.md
docs/items/ITEM-01-repository-governance/roadmap.md
GOAL.md
```

禁止改 07-011/08-016/08-018/08-019/08-020/08-021 公式与 adapter 产品。禁止 `architecture.md`、`crates/**`、Host ACL。禁止占用 `FX-ITEM-01-001`～`037` case id。允许改 01-027/01-029/01-030/01-031 测试 **仅** own-keys 断言为 `{activate,continue,control,prepare,settle,start}`，并保留 `activateAgentTurnV1` / `settleAgentTurnV1` / `continueAgentRunV1` / `controlAgentRunV1` 源码扫描。禁止 `new Date`、`controlAgentRunV1`、`settleAgentTurnV1`、`continueAgentRunV1`、`scriptedAgentTurn`、`continue-pending`、`issue(`、`revalidate(`、Tool execute、Model start。禁止构造 10-009/10-010/13-012/16-013/20-011。数字字面不得下划线。禁止 import `agent/core/application`。禁止 **新增** `policy/**` import；不得删除 01-027 已有 `createM3PolicySourceV1`。

N/A：Host/Provider/Tauri smoke（无新 command）。secret：error/receipt 不得含 prompt。

## 7. 验收

fixture `{schemaVersion:1,fixtureId:"FX-ITEM-01-038",contractVersion:1,cases:[...]}`。至少：

1. legal-min prepare → 4 键 attached start → activate → public control stop ok；receipt `previousState="running"` `state="cancelled"`
2. activate → settle completed → public control stop ok；receipt `state="cancelled"` `previousState="running"`
3. activate → settle completed → pause ok `state="paused"` → resume ok `state="running"`
4. activate → settle completed → continue 后对该 prepared turn handle control → `AGENT_INPUT_INVALID`
5. `kind:"retry"` → `AGENT_INPUT_INVALID`
6. settle `outcome=failed` 后 control stop → `{status:"ok",receipt}` `previousState="failed"` `state="failed"`（persist/clock leftover-pin FX-ITEM-08-038）
7. same stop key replay：`state`/`runRevision` 与首次 identical；`previousState` 等于 current（cancelled）
8. `runtime.agent` own-keys sort 恰 `["activate","continue","control","prepare","settle","start"]`
9. 01-027/01-029/01-030/01-031 回归（own-keys 断言改为含 `control`；不占用 FX-034/035/036/037 case id）
10. factory extra 仍 throw `RUNTIME_OPTIONS_INVALID`
11. allowlist 源码无 `controlAgentRunV1` / `settleAgentTurnV1` / `continueAgentRunV1` / `activateAgentTurnV1` / `scriptedAgentTurn` / `continue-pending` / `issue(`；含 `createM3AttachedAgentControlSourceV1` 与既有 `createM3PolicySourceV1`
12. `m2-runtime.ts` 无 `createM3AttachedAgentControlSourceV1`

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-01/p0/m3-attached-control.test.ts packages/sdk/test/item-01/p0/m3-attached-settle-continue.test.ts packages/sdk/test/item-01/p0/m3-attached-activate.test.ts packages/sdk/test/item-01/p0/m3-start-prepare.test.ts packages/sdk/test/item-01/p0/m3-runtime-composition.test.ts packages/sdk/test/item-08/p0/m3-attached-agent-control.test.ts --maxWorkers=1 --fileParallelism=false
node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false
node scripts/check-architecture.mjs --verify-only
node scripts/check-write-owners.mjs
node scripts/check-docs.mjs
node scripts/generate-api-report.mjs --verify-baseline
```

## 8. 失败与恢复

形状失败 persist=0。same-key replay leftover-pin 08-021 lastCommand。崩溃后 caller 再 control。

## 9. 开工顺序

01-031 + 08-021 accepted → 冻结 CTR-047 revision 1 → Contract r1 `ACCEPT 0/0/1`（P2 已关）→ 实现 attachment 构造 + public control + fixture → 回归 focused 45/45 两遍 + tsc/architecture/write-owners/docs/API baseline → implementation `ACCEPT 0/0/1` → `ready/done/accepted`。
