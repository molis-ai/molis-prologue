# WO-ITEM-08-020 M3 attached continue source

> ITEM-08 唯一 production continue source。leftover-pin 08-019 settled `m3-agent-turn` handle。unique-consume `continueAgentRunV1`（kind=`continue`）。不 continue-pending。不 public/composition。不 wrapping 08-006 leftover。不 import `policy/**`。不得占用 `CTR-ITEM-08-016` / `039`～`042` / `FX-ITEM-08-033`～`036`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior | `ITEM-08` / `ACT-ITEM-08-020` / `CTR-ITEM-08-043` / `BEH-ITEM-08-035` |
| 设计修订 | `2` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| Contract review | fresh scoped A 级 r2 `ACCEPT 0/0/0` |
| Implementation review | fresh scoped A 级 `ACCEPT 0/0/0` |
| Milestone / 风险 / 完成等级 | `Runtime Core` / `A` / `module source` |
| 前置 | `WO-ITEM-08-019`、`WO-ITEM-08-003` accepted |
| 后继 | 01 composition 接线；不把 08-006 leftover / 01-014 / 01-015 标 ready |
| 迁移分类 | `适配复用` continueAgentRunV1；vendor copy=`0` |

08-019 completed settle 释放 lease，Run 仍 `running`、零非终态 Turn。本页把该 settled handle 交给 003 `continue`，签发新 `turn-N` prepared。08-018 running handle 形状不是 019 九键 → adapter `AGENT_INPUT_INVALID` persist=0。不 wrapping 08-006 leftover 当 loop orchestrator。修订 2 关闭 Contract review-1：failed/cancelled settled 内层 leftover-pin 003 `INVALID_RUN_TRANSITION`→`CONTINUE_INPUT_INVALID`（不是 `RUN_NOT_CONTINUABLE`）；`outcome` 不写入 003 信封；factory `runtime` leftover-pin 018 两键 copy。

## 1. 功能与目标

内部调用方构造 `createM3AttachedAgentContinueSourceV1`。`continue` leftover-pin 08-019 九键 settled handle + 003 `ceiling` / `remainingBudget` / `continuation`，unique-consume `continueAgentRunV1`。

用户结果：prepare→attach→activate→settle completed→continue 得到新 prepared turn，无 `activeTurnRef`。

非目标：不 public facade。不 `continue-pending`。不 scripted driver / Model / Tool execute。不 import `policy/**` / `composition/`。不改 08-016/018/019 factory。Host command 增量=`0`。

## 2. 必要背景与系统边界

003 continuable = `running` + 零非终态 Turn + merge 成功。019 completed 满足前两项。`continue` 必须带 `ceiling` + `remainingBudget`（CTR-ITEM-07-009）。`continuation.kind` 仅 `user-input`。`expectedRunRevision` = 019 handle `runRef.revision`（domain run revision，不是 store `row.ref.revision`）。Store CAS 仍物理 `row.ref.revision`（003 已有）。

禁止：pending 路径；伪 user message；`activate-turn`；08-006 leftover ready。

## 3. 架构位置与调用链

```text
createM3AttachedAgentContinueSourceV1({schemaVersion,store,clock,runtime})
→ 捕获 get/commit/now 与 owner
continue({schemaVersion,handle,turnIdempotencyKey,continuation,ceiling,remainingBudget})
→ leftover-pin 08-019 九键 settled handle
→ continueAgentRunV1({schemaVersion,runtime,store,clock,command,ceiling,remainingBudget})
→ 外层 prepared m3-agent-turn handle
```

唯一文件 `packages/sdk/src/agent/adapters/m3-attached-agent-continue-source.ts`。**禁止**写入 `m3-agent-loop-source.ts` / `m3-attached-agent-loop-source.ts` / `m3-attached-agent-settle-source.ts` / `continue-agent.ts`。digest helper 可加在 `m3-agent-loop.ts`（不得出现 `continueAgentRunV1` token）。factory 不上 barrel。无 composition。

## 4. 技术逻辑

Factory closed-read 恰 `schemaVersion,store,clock,runtime`。非法 throw frozen `{code:"RUNTIME_OPTIONS_INVALID"}`。捕获 `Reflect.apply` 原 receiver。

`continue` required 恰六键 `schemaVersion,handle,turnIdempotencyKey,continuation,ceiling,remainingBudget`。extra/missing/accessor/symbol → `AGENT_INPUT_INVALID` persist=0。永不 throw。

handle leftover-pin 08-019 九键：`kind="m3-agent-turn"` `state="settled"` own-keys 恰 `{schemaVersion,kind,runRef,sessionRef,operationRef,state,settledTurnRef,outcome,handleDigest}`。08-016/08-018 prepared loop 八键、08-018 running 八键 → `AGENT_INPUT_INVALID` persist=0。`outcome` **不**写入 003 信封。`completed` 走内层 continue；`failed|cancelled` 合法九键仍调内层，003 对非 running Run 映射 `CONTINUE_INPUT_INVALID` persist=0。factory `runtime` leftover-pin 018 `copyRuntime` 恰 `{schemaVersion:1,owner}`。

`turnIdempotencyKey` leftover-pin 003 `isDomainId`（UTF-8 `1..256` 无 `/` 无 NUL）。`continuation` own-keys 恰 `{kind}` 且 `kind==="user-input"`；extra/`retry-boundary` → `AGENT_INPUT_INVALID` persist=0（adapter 形状闸；003 `CONTINUE_INPUT_INVALID` 不在 adapter 闭读失败路径）。`ceiling` / `remainingBudget` 原样交给 003（07-006 decode；本页不重写 lists）。

内层信封：

```
schemaVersion=1
runtime = factory runtime
store/clock = 捕获
command = {
  kind:"continue",
  schemaVersion:1,
  runRef = handle.runRef 三键 copy,
  sessionRef = handle.sessionRef 三键 copy,
  expectedRunRevision = handle.runRef.revision,
  turnIdempotencyKey,
  continuation
}
ceiling, remainingBudget 原样
```

无 `facts`（003 缺省 `{externalOutcome:"none"}`）。无 `signal`。无 `overrides`。无 pending。

内层 `{status:"continued",handle}` → 外层 `{status:"ok",handle}`：

```
schemaVersion=1
kind="m3-agent-turn"
runRef/sessionRef/operationRef 三键 copy
state="prepared"
turnRef 三键 copy（内层 turnRef；禁止 activeTurnRef）
handleDigest
```

八键。内层 `state` 是 Run `running`；外层 `state="prepared"` 是新 Turn。**不** leftover-pin 018 running 闸。内层带 `activeTurnRef` → `AGENT_INPUT_INVALID`（本页只 kind=continue）。

`handleDigest` 唯一算法：

```text
value = { schemaVersion:1, kind:"m3-agent-continue", runRef, sessionRef, operationRef, turnRef, turnIdempotencyKey }
encoded = encodeCanonicalJsonValueV1({ schemaVersion:1, value, limits: RESOLUTION_RECEIPT_FINGERPRINT_LIMITS })
encoded.status !== "valid" → AGENT_INPUT_INVALID
handleDigest = sha256Digest( UTF8("prologue-m3-agent-continue-v1\0") CONCAT encoded.bytes )
```

独立 oracle 不得只用生产 helper。same key replay 同 digest / turnRef extra commit=0。

内层 rejected 八码原样 `{status:"error",code}`：`CONTINUE_INPUT_INVALID`、`RUN_NOT_CONTINUABLE`、`TURN_ALREADY_ACTIVE`、`RESOLUTION_DENIED`、`OBSERVATION_NOT_COMMITTED`、`IDEMPOTENCY_CONFLICT`、`RUN_REVISION_CONFLICT`、`AGENT_CONTINUE_TIMEOUT`。其它/throw → `AGENT_INPUT_INVALID`。永不 throw。

## 5. Contract

### CTR-ITEM-08-043

- **Surface：** `packages/sdk/src/agent/adapters/m3-attached-agent-continue-source.ts#createM3AttachedAgentContinueSourceV1`。digest helper 经 `agent/core/index.ts` 具名导出。factory 不上 barrel。无 public/package/composition。禁止写入 08-016/018/019 adapter 与 `continue-agent.ts`。不占用 CTR-ITEM-08-016/039/040/041/042。
- **输入 / 输出：** factory 四键。continue 六键 → 外层八键 `state="prepared"`。digest 预像 `kind:"m3-agent-continue"`。Host command 增量=0。
- **稳定错误：** 003 八码原样；adapter 形状/throw → `AGENT_INPUT_INVALID` persist=0。continue 永不 throw。factory `RUNTIME_OPTIONS_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-08-037` + Memory + 真实 08-018→08-019 completed 再 continue。08-019 leftover-pin 回归。禁止 scripted driver。
- **版本：** `1`。改 factory/continue 键、digest tag、升 public/composition/pending、改 08-019 factory 为 breaking。

## 6. 行为与边界

允许修改：

```text
packages/sdk/src/agent/adapters/m3-attached-agent-continue-source.ts
packages/sdk/src/agent/core/domain/m3-agent-loop.ts
packages/sdk/src/agent/core/index.ts
packages/sdk/test/item-08/p0/m3-attached-agent-continue.test.ts
packages/sdk/test/fixtures/item-08/m3-attached-agent-continue.v1.json
docs/items/ITEM-08-agent-loop-control/{README.md,plan.md,contract.md,behavior.md}
docs/items/ITEM-08-agent-loop-control/work-orders/WO-ITEM-08-020.md
docs/items/ITEM-01-repository-governance/roadmap.md
GOAL.md
```

禁止改 `continue-agent.ts` / `settle-agent-turn.ts` / `activate-agent-turn.ts` / `start-agent.ts` / 08-016/018/019 adapter 产品、composition、`architecture.md`、`crates/**`、`policy/**`。禁止占用 `FX-ITEM-08-001`～`036`。禁止 `new Date`、`scriptedAgentTurn`、`continue-pending`、`issue(`。禁止把 08-006 leftover 标 ready。数字字面不得下划线。禁止 import `agent/core/application` 除 `continueAgentRunV1` 具名。

N/A：Host/Provider/Tauri。secret：error/handle 不得含 prompt。

## 7. 验收

fixture `{schemaVersion:1,fixtureId:"FX-ITEM-08-037",contractVersion:1,cases:[...]}`。至少：

1. 08-018 attach+activate → 08-019 settle completed → continue ok；八键 `state=prepared`；`turnRef.id` 为 `turn-2`；无 `activeTurnRef`；digest 独立 oracle；decode 同行 `activeTurnId` 缺且最新 turn `prepared`
2. 08-018 running handle continue → `AGENT_INPUT_INVALID` persist=0
3. 08-019 `outcome=failed` settled handle continue → `CONTINUE_INPUT_INVALID` persist=0
4. same continue key replay digest/turnRef 不变 extra commit=0
5. extra-key persist=0
6. 源码无 `scriptedAgentTurn` / `continue-pending` / `composition/` / `policy/` / `issue(`；08-019 源码无 `createM3AttachedAgentContinueSourceV1`

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-08/p0/m3-attached-agent-continue.test.ts packages/sdk/test/item-08/p0/m3-attached-agent-settle.test.ts packages/sdk/test/item-08/p0/continue-agent.test.ts --maxWorkers=1 --fileParallelism=false
node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false
node scripts/check-architecture.mjs --verify-only
node scripts/check-write-owners.mjs
node scripts/check-docs.mjs
```

## 8. 失败与恢复

形状失败 persist=0。same-key replay 走 003 lastCommand。崩溃后 caller 再 continue。

## 9. 开工顺序

08-019 + 08-003 accepted → 冻结 CTR-043 revision 2 → Contract r1 `REJECT 0/1` → 修订 2 关闭 P1 → Contract r2 `ACCEPT 0/0/0` → 实现 adapter + fixture → 回归 33/33 两遍 + tsc/architecture/write-owners/docs → implementation `ACCEPT 0/0/0` → `ready/done/accepted`。
