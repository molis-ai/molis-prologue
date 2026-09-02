# WO-ITEM-01-030 Runtime Core public attached start and activate-turn

> ITEM-01 唯一 composition writer。阶段 3 Runtime Core：在已验收 `createM3RuntimeAttachmentV1` 上 **构造一次** `createM3AttachedAgentLoopSourceV1`，发布 additive public `runtime.agent.activate`，并以 4 键 `candidateRef` 分发 attached `start`。3 键 `start` 仍 08-016 leftover-pin。不写 `agent/adapters/**` 产品。不 import `agent/core/application`。不 import `policy/**`。不得占用 `CTR-ITEM-01-027` / `040` / `041` / `042` / `043` / `044` / `FX-ITEM-01-027`～`035`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior | `ITEM-01` / `ACT-ITEM-01-030` / `CTR-ITEM-01-045` / `BEH-ITEM-01-027` |
| 设计修订 | `2` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| Contract review | fresh scoped A 级 r2 `ACCEPT 0/0/0` |
| Implementation review | fresh scoped A 级 `ACCEPT 0/0/0` |
| Milestone / 风险 / 完成等级 | `Runtime Core` / `A` / `composition + public attach/activate` |
| 前置 | `WO-ITEM-01-029`、`WO-ITEM-08-018` accepted |
| 后继 | unique continue；不把 01-014 / 01-015 / 08-006 leftover 标 ready |
| 迁移分类 | `全新组装`；vendor copy=`0` |

08-018 已交付 module source `createM3AttachedAgentLoopSourceV1`，无 public importer。GOAL §7.2 禁止再堆无人消费的半边。wrapping `continueAgentRunV1` 在 08-018 activate 之后是 `TURN_ALREADY_ACTIVE`（lease 仍在），success continue 还要 settle-turn / 07 ceiling，不是本页。本页唯一把 attached start + activate 接到 `createRuntime`。修订 2 关闭 Contract review-1：CTR-045 唯一 supersede CTR-044 对 **恰 4 键** start 的输入/输出与四码；3 键与其它 extra-key 仍 leftover-pin 08-016；4 键 start/activate leftover-pin **`CTR-ITEM-08-041`**（禁止简写 `CTR-041`，以免占用 `CTR-ITEM-01-041`）。

## 1. 功能与目标

clean App `createRuntime` 闭集不变，`composition.preset="local_agent"` 后：

- `runtime.agent` own-keys 恰 `activate,prepare,start`（code-unit 排序）
- 3 键 `start({schemaVersion,bootstrap,toolCallHandle})` 仍 leftover-pin 08-016 unattached
- 4 键 `start({schemaVersion,bootstrap,toolCallHandle,candidateRef})` leftover-pin 08-018 attached start
- `activate({schemaVersion,handle,idempotencyKey})` leftover-pin 08-018 activate → running `m3-agent-turn`

用户结果：prepare → attached start → activate 在 public facade 上 prepared→running，且持 `activeTurnRef`。3 键 start 回归不变。

非目标：不 `continueAgentRunV1`。不 `AgentRuntimeFacade`。不 12 `issue(` / `revalidate(`。不 scripted driver / Model start / Tool execute。不 fat 编排 10-009/10-010/13-012/16-013。Host command 增量=`0`。不把 01-014 / 01-015 leftover 标 ready。

## 2. 必要背景与系统边界

01-027/01-029 已捕获 `store/clock/runtime/sessionGet/operationsPrepare`，构造 08-016 loop 与 07-011 start source。08-018 factory 七键含 `snapshots.get`。08 adapter 禁止 import `policy/**`；composition 只注入 get，不调 12 issue。

`snapshots.get` leftover-pin 08-011 形：入 `{schemaVersion,ref}`，出 `{schemaVersion,candidateRef,parent:null}`。本页闭集 echo `candidateRef`（三键 copy）。任何形状合法的 `permission-snapshot` ExactRef 被当作 published；echo 下 `PERMISSION_CURRENT_MISMATCH` 不可达；`PERMISSION_CURRENT_UNPUBLISHED` 仅当 get throw。这不是 12 issue 生产证据。

禁止：改 08-016 六键 factory；改 08-018 七键 factory；deep import `agent/core/application`；`activateAgentTurnV1` token 写入 composition 源；第二套 Run 状态机。

## 3. 架构位置与调用链

```text
createM3RuntimeAttachmentV1 工厂闭集 = 01-027
  {schemaVersion,store,clock,runtime,sessionGet,operationsPrepare}
→ 01-027/029 已构造 loop / startSource / tool / policy
→ 本页同步再构造一次 createM3AttachedAgentLoopSourceV1
     store/clock/runtime/session/operations = 已捕获
     snapshots = { get } 闭集 echo §4.1
→ wrapRuntime additive agent.activate；start 分发 §4.2

runtime.agent.start 3 键 → 08-016 loop.start
runtime.agent.start 恰 4 键含 candidateRef → 08-018 attached.start
runtime.agent.activate → 08-018 attached.activate
```

composition 从 `agent/adapters/m3-attached-agent-loop-source.ts` 具名 import factory。factory 不上 barrel。禁止 import `activateAgentTurnV1`。

## 4. 技术逻辑

### 4.1 snapshots.get

在 `createM3RuntimeAttachmentV1` 内冻结构造，不读 public options。own-key 恰 enumerable `get`。

```text
get({schemaVersion,ref})
schemaVersion Object.is 1
ref ExactRef permission-snapshot（id/revision 同 08-011）
→ {schemaVersion:1, candidateRef: 三键 copy(ref), parent:null}
其它/throw → 交给 08-018 映射 PERMISSION_CURRENT_*
```

捕获 `Reflect.apply` 原 receiver。非法 factory 仍 throw frozen `{code:"RUNTIME_OPTIONS_INVALID"}`。

### 4.2 public `start` 分发

3 键路径 leftover-pin CTR-044：own-keys 恰 `schemaVersion,bootstrap,toolCallHandle` → `loop.start`（08-016）。**恰** 4 键路径 own-keys 恰 `schemaVersion,bootstrap,toolCallHandle,candidateRef` → `attached.start`（08-018 / `CTR-ITEM-08-041`）。其它形状（缺键、extra-key、`zzz`、accessor）→ 08-016 `start`（extra-key 仍 `AGENT_INPUT_INVALID`，persist=0）。禁止用 `'candidateRef' in input` 或 truthy 分发。外层信封不改写：`{status:"ok",handle}` / `{status:"error",code}`。start 永不 throw。

CTR-ITEM-01-045 **唯一** supersede CTR-044「start 输入输出不变 / extra-key fail-closed / start 四码不变」**仅针对该恰 4 键闭集**。3 键与其它 extra-key 仍 leftover-pin 08-016 四码。4 键错误 leftover-pin `CTR-ITEM-08-041` 八码。不占用 CTR-044 编号。

4 键 success：`CTR-ITEM-08-041` 八键 prepared `m3-agent-loop`（row 含 currentBinding）。无 `candidateRef` 的 3 键 start 仍 unattached。

### 4.3 public `activate`

`activate` required 恰 `schemaVersion,handle,idempotencyKey`。委托 08-018 `activate` leftover-pin `CTR-ITEM-08-041`。外层 leftover-pin `{status:"ok",handle}` running 八键 `m3-agent-turn` 或 `{status:"error",code}`。3 键 08-016 handle activate → `PERMISSION_CURRENT_NOT_FOUND` persist=0。永不 throw。

### 4.4 类型 / package / Host

`M3AgentRuntimeP0V1` additive `activate`。`M3AgentActivateInputP0V1` / `M3AgentActivateResultP0V1` / `M3AgentTurnHandleP0V1` 入 `agent-p0.ts`。`M3AgentStartInputP0V1` 闭集 3|4 union：恰 `{schemaVersion,bootstrap,toolCallHandle}` 或恰 `{schemaVersion,bootstrap,toolCallHandle,candidateRef}`。`Runtime`/`M2RuntimeV1` 仍 `agent?: unknown`。examples/minimal-agent type-import keys 含 `activate,prepare,start`。API Report additive member。sourceBinding specifier 集不变（仍 8）。`EXPECTED_AGENT_P0` 与 `generate-api-report.mjs` / `generate-entrypoints.mjs` plan digest pin 随 `agent-p0.ts` bytes 更新。

`createM3RuntimeAttachmentV1` 工厂键闭集 **不变**。`m2-runtime.ts` 产品函数体 delta=`0`。Host command 增量=0。diff 不含 `crates/**`。禁止改 `packages/sdk/src/agent/adapters/**`。

## 5. Contract

### CTR-ITEM-01-045

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1` 同一函数。public 仍只 01-026 `createRuntime`。`runtime.agent` own-keys 恰 `activate,prepare,start`。3 键 `start` leftover-pin CTR-ITEM-01-044 / 08-016。恰 4 键 `start` 与 `activate` leftover-pin **CTR-ITEM-08-041**。不占用 CTR-ITEM-01-027/040/041/042/043/044 编号。不是 `AgentRuntimeFacade`。composition 源码不得含 `activateAgentTurnV1` token。
- **输入 / 输出：** attachment 工厂闭集不变。3 键 start → 08-016 八键 prepared handle。恰 4 键 start → `CTR-ITEM-08-041` 八键 prepared handle。activate → running `m3-agent-turn` 八键。digest tag `prologue-m3-agent-turn-v1` 由 CTR-ITEM-08-041 拥有。
- **稳定错误：** 3 键与其它 extra-key start 四码不变。恰 4 键 start 透传 CTR-ITEM-08-041 八码。activate 透传 CTR-ITEM-08-041 六码。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。start/activate 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-036`。01-029/01-027 start/prepare/policy/finite 回归（own-keys 断言改为 `{activate,prepare,start}`；不占用 FX-034/035 case id）。scripted `snapshots.get` 不是 12 issue 证据。Memory 不证明 Host。
- **版本：** `1`。改回 `{prepare,start}`、fat 编排 12 issue、升 execute/continue、改 08-016/08-018 factory 键、Host command 增量非 0、composition 源写入 `activateAgentTurnV1` 为 breaking。本条 **唯一** supersede：(1) CTR-044 own-keys `{prepare,start}`；(2) CTR-044「不 activate-turn」；(3) CTR-044「start 输入输出不变 / extra-key fail-closed / start 四码不变」**仅针对恰 4 键闭集** `{schemaVersion,bootstrap,toolCallHandle,candidateRef}`。3 键与其它 extra-key 仍 leftover-pin CTR-044 / 08-016。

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
packages/sdk/test/fixtures/item-01/m3-attached-activate.v1.json
docs/items/ITEM-01-repository-governance/{README.md,plan.md,contract.md,behavior.md}
docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-030.md
docs/items/ITEM-01-repository-governance/roadmap.md
GOAL.md
```

禁止改 07-011/08-016/08-018 公式与 adapter 产品。禁止 `architecture.md`、`crates/**`、Host ACL。禁止占用 `FX-ITEM-01-001`～`035` case id。允许改 01-027/01-029 测试 **仅** own-keys 断言为 `{activate,prepare,start}`，并保留 `activateAgentTurnV1` 源码扫描。禁止 `new Date`、`activateAgentTurnV1`、`scriptedAgentTurn`、`issue(`、`revalidate(`、Tool execute、Model start。禁止构造 10-009/10-010/13-012/16-013/20-011。数字字面不得下划线。禁止 import `agent/core/application`。禁止 **新增** `policy/**` import；不得删除 01-027 已有 `createM3PolicySourceV1`。

N/A：Host/Provider/Tauri smoke（无新 command）。secret：error/handle 不得含 prompt。

## 7. 验收

fixture `{schemaVersion:1,fixtureId:"FX-ITEM-01-036",contractVersion:1,cases:[...]}`。至少：

1. legal-min prepare → 恰 4 键 attached start ok；`CTR-ITEM-08-041` 八键 prepared；随后 activate ok running `m3-agent-turn`；turn digest 独立 oracle
2. 3 键 start 回归 unattached prepared；随后 activate → `PERMISSION_CURRENT_NOT_FOUND` persist=0
3. 缺 candidateRef 或 extra-key（含 `zzz`）不走 attached → 08-016 `AGENT_INPUT_INVALID` persist=0
4. same activate key replay digest/activeTurnRef 不变
5. `runtime.agent` own-keys sort 恰 `["activate","prepare","start"]`
6. 01-027/01-029 prepare/start extra-key / policy deny+ask / finite_ai_workflow 回归（own-keys 断言改为 `{activate,prepare,start}`；不占用 FX-034/035 case id）
7. factory extra 仍 throw `RUNTIME_OPTIONS_INVALID`
8. allowlist 源码无 `activateAgentTurnV1` / `scriptedAgentTurn` / `issue(`；含 `createM3AttachedAgentLoopSourceV1` 与既有 `createM3PolicySourceV1`
9. `m2-runtime.ts` 无 `createM3AttachedAgentLoopSourceV1`

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-01/p0/m3-attached-activate.test.ts packages/sdk/test/item-01/p0/m3-start-prepare.test.ts packages/sdk/test/item-01/p0/m3-runtime-composition.test.ts packages/sdk/test/item-08/p0/m3-attached-agent-loop.test.ts --maxWorkers=1 --fileParallelism=false
node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false
node scripts/check-architecture.mjs --verify-only
node scripts/check-write-owners.mjs
node scripts/check-docs.mjs
node scripts/generate-api-report.mjs --verify-baseline
```

## 8. 失败与恢复

3 键 start 不挂 current。4 键 start 在 get throw 前无 Run。activate 缺 sibling 写 0。崩溃后 caller 再 start/activate。

## 9. 开工顺序

01-029 + 08-018 accepted → 冻结 CTR-045 revision 2 → Contract review r1 `REJECT 0/2` → 修订 2 关闭 P1 → Contract review r2 `ACCEPT 0/0/0` → 实现 attachment 构造 + public 分发/activate + fixture → 回归 focused 26/26 两遍 + tsc/architecture/write-owners/docs/API baseline → implementation review `ACCEPT 0/0/0` → `ready/done/accepted`。
