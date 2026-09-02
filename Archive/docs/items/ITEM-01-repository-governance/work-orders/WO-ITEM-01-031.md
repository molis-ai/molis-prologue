# WO-ITEM-01-031 Runtime Core public attached settle and continue

> ITEM-01 唯一 composition writer。阶段 3 Runtime Core：在已验收 `createM3RuntimeAttachmentV1` 上 **各构造一次** `createM3AttachedAgentSettleSourceV1` 与 `createM3AttachedAgentContinueSourceV1`，发布 additive public `runtime.agent.settle` / `runtime.agent.continue`。不写 `agent/adapters/**` 产品。不 import `agent/core/application`。不 import `policy/**`。不得占用 `CTR-ITEM-01-027` / `040`～`045` / `FX-ITEM-01-027`～`036`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior | `ITEM-01` / `ACT-ITEM-01-031` / `CTR-ITEM-01-046` / `BEH-ITEM-01-028` |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| Contract review | fresh scoped A 级 r1 `ACCEPT 0/0/1`（P2 已关：snapshots.get leftover-pin CTR-045） |
| Implementation review | fresh scoped A 级 `ACCEPT 0/0/2` |
| Milestone / 风险 / 完成等级 | `Runtime Core` / `A` / `composition + public settle/continue` |
| 前置 | `WO-ITEM-01-030`、`WO-ITEM-08-019`、`WO-ITEM-08-020` accepted |
| 后继 | 阶段 3 Runtime Core 后继 unique 切片；不把 01-014 / 01-015 / 08-006 leftover 标 ready |
| 迁移分类 | `全新组装`；vendor copy=`0` |

08-019/08-020 已交付 module source，无 public importer。GOAL §7.2 禁止再堆无人消费的半边。本页唯一把 settle + continue 接到 `createRuntime`。一份 WO：两 factory 同属一条用户结果 prepare→attach→activate→settle→continue，且一次 own-keys supersede。不是 wrapping 08-006 leftover。不是 08-008 leftover 编排。

## 1. 功能与目标

clean App `createRuntime` 闭集不变，`composition.preset="local_agent"` 后：

- `runtime.agent` own-keys 恰 `activate,continue,prepare,settle,start`（code-unit 排序）
- `settle({schemaVersion,handle,idempotencyKey,outcome})` leftover-pin **`CTR-ITEM-08-042`**
- `continue({schemaVersion,handle,turnIdempotencyKey,continuation,ceiling,remainingBudget})` leftover-pin **`CTR-ITEM-08-043`**
- 01-030 3 键 / 4 键 `start` 与 `activate` 回归不变

用户结果：public facade 上 prepared→running→settled→新 prepared turn，无 pending。

非目标：不 `AgentRuntimeFacade`。不 12 `issue(` / `revalidate(`。不 scripted driver / Model start / Tool execute。不 fat 编排 10-009/10-010/13-012/16-013。不 continue-pending。Host command 增量=`0`。不把 01-014 / 01-015 leftover 标 ready。

## 2. 必要背景与系统边界

01-030 已捕获 `store/clock/runtime/sessionGet/operationsPrepare`，构造 08-016 loop、08-018 attached、07-011 start。08-019/08-020 factory 各四键 `{schemaVersion,store,clock,runtime}`。08 adapter 禁止 import `policy/**`；composition 只注入已捕获 store/clock/runtime，不调 12 issue。`snapshots.get` leftover-pin CTR-ITEM-01-045 闭集 echo（合法 `permission-snapshot` ExactRef 三键 copy；MISMATCH 不可达；UNPUBLISHED 仅 get throw）；不是 12 issue 证据。本页不改该 echo。

禁止：改 08-016/018/019/020 factory 键；deep import `agent/core/application`；`settleAgentTurnV1` / `continueAgentRunV1` token 写入 composition 源；第二套 Run 状态机；wrapping 08-006 leftover。

## 3. 架构位置与调用链

```text
createM3RuntimeAttachmentV1 工厂闭集 = 01-027
  {schemaVersion,store,clock,runtime,sessionGet,operationsPrepare}
→ 01-027/029/030 已构造 loop / attached / startSource / tool / policy
→ 本页同步再构造一次 createM3AttachedAgentSettleSourceV1
     store/clock/runtime = 已捕获
→ 本页同步再构造一次 createM3AttachedAgentContinueSourceV1
     store/clock/runtime = 已捕获
→ wrapRuntime additive agent.settle / agent.continue

runtime.agent.settle → 08-019 attached.settle
runtime.agent.continue → 08-020 attached.continue
```

composition 从 `agent/adapters/m3-attached-agent-settle-source.ts` 与 `agent/adapters/m3-attached-agent-continue-source.ts` 具名 import factory。factory 不上 barrel。禁止 import `settleAgentTurnV1` / `continueAgentRunV1`。

## 4. 技术逻辑

### 4.1 双构造

在 `createM3RuntimeAttachmentV1` 既有 try 内同步构造。factory `runtime` leftover-pin 018/019/020 两键 copy `{schemaVersion:1,owner}`。非法仍 throw frozen `{code:"RUNTIME_OPTIONS_INVALID"}`。捕获 `Reflect.apply` 原 receiver。attachment 工厂键闭集 **不变**。

### 4.2 public `settle`

required 恰 `schemaVersion,handle,idempotencyKey,outcome`。委托 08-019 `settle` leftover-pin **`CTR-ITEM-08-042`**。外层 leftover-pin `{status:"ok",handle}` 九键 settled `m3-agent-turn` 或 `{status:"error",code}`。永不 throw。

handle leftover-pin 08-018 running 八键。08-016/08-018 prepared loop、08-020 prepared turn、08-019 settled → adapter `AGENT_INPUT_INVALID` persist=0。`outcome∈{completed,failed,cancelled}`。completed 释放 lease，Run 仍 running。failed/cancelled 合法九键 settled，Run 终态。

### 4.3 public `continue`

required 恰六键 `schemaVersion,handle,turnIdempotencyKey,continuation,ceiling,remainingBudget`。委托 08-020 `continue` leftover-pin **`CTR-ITEM-08-043`**。外层 leftover-pin `{status:"ok",handle}` 八键 `state="prepared"` `kind="m3-agent-turn"`（有 `turnRef`，无 `activeTurnRef`）或 `{status:"error",code}`。永不 throw。

handle leftover-pin 08-019 九键 settled。08-018 running 八键 → adapter `AGENT_INPUT_INVALID` persist=0（**不是** `TURN_ALREADY_ACTIVE`）。`outcome=failed|cancelled` 合法九键仍调内层，003 映射 `CONTINUE_INPUT_INVALID` persist=0（**不是** `RUN_NOT_CONTINUABLE`）。`continuation` own-keys 恰 `{kind:"user-input"}`。`ceiling` / `remainingBudget` 原样交给 08-020（07-006 decode；本页不重写 lists）。`outcome` **不**写入 continue 信封。

### 4.4 类型 / package / Host

`M3AgentRuntimeP0V1` additive `settle` / `continue`。own-keys 声明序 `activate,continue,prepare,settle,start`。新增：

- `M3AgentSettleHandleP0V1` 九键 `state:"settled"`
- `M3AgentSettleInputP0V1` / `M3AgentSettleResultP0V1`
- `M3AgentContinueHandleP0V1` 八键 `state:"prepared"` + `turnRef`
- `M3AgentContinueInputP0V1` / `M3AgentContinueResultP0V1`

**不**改 `M3AgentTurnHandleP0V1`（仍 running leftover-pin 01-030）。`Runtime`/`M2RuntimeV1` 仍 `agent?: unknown`。examples/minimal-agent type-import keys 含 `activate,continue,prepare,settle,start`。API Report additive member。sourceBinding specifier 集不变（仍 8）。`EXPECTED_AGENT_P0` 与 `generate-api-report.mjs` / `generate-entrypoints.mjs` plan digest pin 随 `agent-p0.ts` bytes 更新。

`createM3RuntimeAttachmentV1` 工厂键闭集 **不变**。`m2-runtime.ts` 产品函数体 delta=`0`。Host command 增量=0。diff 不含 `crates/**`。禁止改 `packages/sdk/src/agent/adapters/**`。

## 5. Contract

### CTR-ITEM-01-046

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1` 同一函数。public 仍只 01-026 `createRuntime`。`runtime.agent` own-keys 恰 `activate,continue,prepare,settle,start`。3/4 键 `start` 与 `activate` leftover-pin CTR-ITEM-01-045。`settle` leftover-pin **CTR-ITEM-08-042**。`continue` leftover-pin **CTR-ITEM-08-043**。不占用 CTR-ITEM-01-027/040/041/042/043/044/045 编号。不是 `AgentRuntimeFacade`。composition 源码不得含 `settleAgentTurnV1` / `continueAgentRunV1` / `activateAgentTurnV1` token。
- **输入 / 输出：** attachment 工厂闭集不变。settle 四键 → `CTR-ITEM-08-042` 九键 settled handle。continue 六键 → `CTR-ITEM-08-043` 八键 prepared turn handle。digest tag 由 08-019/08-020 拥有。`snapshots.get` leftover-pin CTR-ITEM-01-045 闭集 echo；不是 12 issue。
- **稳定错误：** settle 透传 CTR-ITEM-08-042 六码。continue 透传 CTR-ITEM-08-043 八码 + adapter `AGENT_INPUT_INVALID`。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。settle/continue 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-037`。01-027/01-029/01-030 回归（own-keys 断言改为 `{activate,continue,prepare,settle,start}`；不占用 FX-034/035/036 case id）。Memory 不证明 Host。
- **版本：** `1`。改回 `{activate,prepare,start}`、fat 编排 12 issue、升 execute、改 08-019/08-020 factory 键、Host command 增量非 0、composition 源写入 `settleAgentTurnV1`/`continueAgentRunV1`、wrapping 08-006 leftover 为 breaking。本条 **唯一** supersede CTR-ITEM-01-045：(1) own-keys `{activate,prepare,start}`；(2) CTR-045「不 continue」。start/activate 输入输出仍 leftover-pin CTR-045。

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
packages/sdk/test/fixtures/item-01/m3-attached-settle-continue.v1.json
docs/items/ITEM-01-repository-governance/{README.md,plan.md,contract.md,behavior.md}
docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-031.md
docs/items/ITEM-01-repository-governance/roadmap.md
GOAL.md
```

禁止改 07-011/08-016/08-018/08-019/08-020 公式与 adapter 产品。禁止 `architecture.md`、`crates/**`、Host ACL。禁止占用 `FX-ITEM-01-001`～`036` case id。允许改 01-027/01-029/01-030 测试 **仅** own-keys 断言为 `{activate,continue,prepare,settle,start}`，并保留 `activateAgentTurnV1` / `settleAgentTurnV1` / `continueAgentRunV1` 源码扫描。禁止 `new Date`、`settleAgentTurnV1`、`continueAgentRunV1`、`scriptedAgentTurn`、`continue-pending`、`issue(`、`revalidate(`、Tool execute、Model start。禁止构造 10-009/10-010/13-012/16-013/20-011。数字字面不得下划线。禁止 import `agent/core/application`。禁止 **新增** `policy/**` import；不得删除 01-027 已有 `createM3PolicySourceV1`。

N/A：Host/Provider/Tauri smoke（无新 command）。secret：error/handle 不得含 prompt。

## 7. 验收

fixture `{schemaVersion:1,fixtureId:"FX-ITEM-01-037",contractVersion:1,cases:[...]}`。至少：

1. legal-min prepare → 4 键 attached start → activate → settle completed ok 九键 settled；digest 独立 oracle leftover-pin 08-019；随后 continue ok 八键 `state=prepared`；`turnRef.id` 为 `turn-2`；无 `activeTurnRef`；digest 独立 oracle leftover-pin 08-020
2. 08-018 running handle continue → `AGENT_INPUT_INVALID` persist=0
3. settle `outcome=failed` 后 continue → `CONTINUE_INPUT_INVALID` persist=0
4. same settle key / same continue key replay digest/ref 不变
5. `runtime.agent` own-keys sort 恰 `["activate","continue","prepare","settle","start"]`
6. 01-027/01-029/01-030 prepare/start/activate/policy/finite 回归（own-keys 断言改为 `{activate,continue,prepare,settle,start}`；不占用 FX-034/035/036 case id）
7. factory extra 仍 throw `RUNTIME_OPTIONS_INVALID`
8. allowlist 源码无 `settleAgentTurnV1` / `continueAgentRunV1` / `activateAgentTurnV1` / `scriptedAgentTurn` / `continue-pending` / `issue(`；含 `createM3AttachedAgentSettleSourceV1` 与 `createM3AttachedAgentContinueSourceV1` 与既有 `createM3PolicySourceV1`
9. `m2-runtime.ts` 无 `createM3AttachedAgentSettleSourceV1` / `createM3AttachedAgentContinueSourceV1`

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-01/p0/m3-attached-settle-continue.test.ts packages/sdk/test/item-01/p0/m3-attached-activate.test.ts packages/sdk/test/item-01/p0/m3-start-prepare.test.ts packages/sdk/test/item-01/p0/m3-runtime-composition.test.ts packages/sdk/test/item-08/p0/m3-attached-agent-continue.test.ts --maxWorkers=1 --fileParallelism=false
node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false
node scripts/check-architecture.mjs --verify-only
node scripts/check-write-owners.mjs
node scripts/check-docs.mjs
node scripts/generate-api-report.mjs --verify-baseline
```

## 8. 失败与恢复

形状失败 persist=0。same-key replay 走 08-019 probe `no_change` / 08-020 lastCommand。崩溃后 caller 再 settle/continue。

## 9. 开工顺序

01-030 + 08-019 + 08-020 accepted → 冻结 CTR-046 revision 1 → Contract r1 `ACCEPT 0/0/1`（P2 已关）→ 实现 attachment 双构造 + public settle/continue + fixture → 回归 focused 32/32 两遍 + tsc/architecture/write-owners/docs/API baseline → implementation `ACCEPT 0/0/2` → `ready/done/accepted`。
