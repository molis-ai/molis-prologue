# WO-ITEM-08-018 M3 attached loop start and activate-turn

> ITEM-08 唯一 attached start + activate-turn source。leftover-pin 08-017 bootstrap/tool-call/run-key。unique-consume `startAgentRunWithPermissionCurrentV1` 与 `activateAgentTurnV1`。新 factory，不改 08-016 六键 factory。不写 `src/composition/**`。不 import `policy/**`。不得占用 `CTR-ITEM-08-016` / `039` / `040` / `FX-ITEM-08-033` / `034`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior | `ITEM-08` / `ACT-ITEM-08-018` / `CTR-ITEM-08-041` / `BEH-ITEM-08-033` |
| 设计修订 | `2` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| Contract review | fresh scoped A 级 r2 `ACCEPT 0/0/3` |
| Implementation review | fresh scoped A 级 `ACCEPT 0/0/2` then P2 closed |
| Milestone / 风险 / 完成等级 | `Runtime Core` / `A` / `module source` |
| 前置 | `WO-ITEM-08-017`、`WO-ITEM-08-011`、`WO-ITEM-08-004` leftover activate accepted |
| 后继 | unique continue；01 composition 接线；不把 08-006 leftover / 01-014 / 01-015 标 ready |
| 迁移分类 | `适配复用` attach+activate；vendor copy=`0` |

08-016/08-017 `start` 签发 unattached prepared Run。`activateAgentTurnV1` 缺 `currentBinding` → `PERMISSION_CURRENT_NOT_FOUND`。本页同一 CAS 挂 current 后再 activate。不 wrapping 08-004 leftover 当 loop orchestrator。不 force 08-006 KEEP_BLOCKED。修订 2 关闭 Contract review-1：新 factory 独立 adapter 文件，避免 08-016/017 leftover-pin 源码扫描 `activateAgentTurnV1`；activate 外层错误映射 leftover-pin 08-016（永不 throw）。

## 1. 功能与目标

内部调用方构造 `createM3AttachedAgentLoopSourceV1`，注入 Store/Clock/Session/Operations/Runtime 与 08-011 `snapshots.get`。`start` leftover-pin 08-017 bootstrap+tool-call+run-key，再 unique-consume attach start，签发 prepared `m3-agent-loop` handle（row 含 currentBinding）。`activate` leftover-pin 该 handle 的 `runRef`，unique-consume `activateAgentTurnV1`，签发 running `m3-agent-turn` handle。

用户结果：prepared→running 且持 `activeTurnRef`。后继 continue 才可在 running 上新 turn。

非目标：不 public facade。不 `continueAgentRunV1`。不 scripted driver / Model start / Tool execute。不 import `policy/**` / `composition/`。不改 08-016 六键 factory。Host command 增量=`0`。

## 2. 必要背景与系统边界

08-011：禁止先 unattached start 再第二 commit 补挂。attach 入口 `startAgentRunWithPermissionCurrentV1` 信封 = 002 闭集 + 必填 `snapshots`、`candidateRef`。`snapshots.get({schemaVersion,ref})` 闭集返回 `{schemaVersion,candidateRef,parent:null}`。08 adapter 只注入 get，不调 12 `issue(`。

activate：`{store,clock,owner,command:{runRef,idempotencyKey,turnId?}}`。缺 sibling → `PERMISSION_CURRENT_NOT_FOUND`。

禁止：第二套 Run 状态机；伪造 08 才诞生的 operation/tool-call refs；`policy/**` import。

## 3. 架构位置与调用链

```text
createM3AttachedAgentLoopSourceV1({schemaVersion,store,clock,runtime,session,operations,snapshots})
→ 捕获 get/commit/now/session.get/operations.prepare/snapshots.get
start({schemaVersion,bootstrap,toolCallHandle,candidateRef})
→ leftover-pin 08-017 bootstrap/tool-call/run-key
→ startAgentRunWithPermissionCurrentV1({…, snapshots, candidateRef, idempotencyKey:runKey})
→ 外层 leftover-pin 08-016 八键 prepared handle
activate({schemaVersion,handle,idempotencyKey})
→ leftover-pin handle 八键且 kind=m3-agent-loop state=prepared
→ activateAgentTurnV1({store,clock,owner,command:{runRef,idempotencyKey}})
→ 外层 running m3-agent-turn handle
```

新 factory 唯一文件 `packages/sdk/src/agent/adapters/m3-attached-agent-loop-source.ts`。**禁止**把 `createM3AttachedAgentLoopSourceV1` / `activateAgentTurnV1` 写入 `m3-agent-loop-source.ts`。turn digest helper 可加在 `m3-agent-loop.ts`（不得出现 `activateAgentTurnV1` token）。types/digest 经 `agent/core/index.ts` 具名导出。两 factory 均不上 barrel。

## 4. 技术逻辑

Factory closed-read 恰 `schemaVersion,store,clock,runtime,session,operations,snapshots`。`snapshots` own-key 恰 `get`（enumerable function）。非法 throw frozen `{code:"RUNTIME_OPTIONS_INVALID"}`。捕获 `Reflect.apply` 原 receiver。

`start` required 恰 `schemaVersion,bootstrap,toolCallHandle,candidateRef`。bootstrap/tool-call leftover-pin 08-016。`candidateRef` ExactRef `permission-snapshot`（id/revision 同 08-011）。run-key leftover-pin `computeM3AgentRunIdempotencyKeyV1`。attach 内层 `{status:"started",handle,current}` → 外层 `{status:"ok",handle}` 八键 leftover-pin 08-016（digest 预像仍原 bootstrap key）。内层 start 四码与 attach 四码 `PERMISSION_CURRENT_UNPUBLISHED` / `MISMATCH` / `INVALID` / `NOT_FOUND` 原样 `{status:"error",code}`。其它 `PERMISSION_CURRENT_*` / throw → `AGENT_INPUT_INVALID`。永不 throw。无 inspect。

`activate` required 恰 `schemaVersion,handle,idempotencyKey`。handle leftover-pin 08-016 八键。`idempotencyKey` UTF-8 `1..256` 无 NUL。内层 `{status:"activated",handle}` → 外层 `{status:"ok",handle}`：

```
schemaVersion=1
kind="m3-agent-turn"
runRef/sessionRef/operationRef 三键 copy
state="running"
activeTurnRef 三键 copy
handleDigest
```

`handleDigest` 唯一算法：

```text
value = { schemaVersion:1, kind:"m3-agent-turn", runRef, sessionRef, operationRef, activeTurnRef, idempotencyKey }
encoded = encodeCanonicalJsonValueV1({ schemaVersion:1, value, limits: RESOLUTION_RECEIPT_FINGERPRINT_LIMITS })
encoded.status !== "valid" → AGENT_INPUT_INVALID
handleDigest = sha256Digest( UTF8("prologue-m3-agent-turn-v1\0") CONCAT encoded.bytes )
```

独立 oracle 不得只用生产 helper。预像不含 prompt/path。same activate key replay 同 digest / activeTurnRef。

activate 外层 leftover-pin 08-016 信封：内层 `{status:"activated",handle}` → `{status:"ok",handle}`；内层 rejected 六码 → `{status:"error",code}` 原样；其它/throw → `AGENT_INPUT_INVALID`。永不 throw。六码：`AGENT_INPUT_INVALID`、`INVALID_RUN_TRANSITION`、`PERMISSION_CURRENT_NOT_FOUND`、`RESOLUTION_DENIED`、`IDEMPOTENCY_CONFLICT`、`RUN_REVISION_CONFLICT`。未 attached 的 08-016 handle → `PERMISSION_CURRENT_NOT_FOUND` persist=0。

## 5. Contract

### CTR-ITEM-08-041

- **Surface：** `packages/sdk/src/agent/adapters/m3-attached-agent-loop-source.ts#createM3AttachedAgentLoopSourceV1`。turn digest helper 在 `agent/core/domain/m3-agent-loop.ts`，经 `agent/core/index.ts` 具名导出。factory 不上 barrel。无 public/package/composition。不占用 CTR-ITEM-08-016/039/040。禁止把本 factory / `activateAgentTurnV1` 写入 `m3-agent-loop-source.ts`。
- **输入 / 输出：** factory 七键含 `snapshots.get`。`start` 四键 → 08-016 八键 prepared handle。`activate` 三键 → running `m3-agent-turn` 八键。run-key leftover-pin CTR-040。
- **稳定错误：** start 四码 + `PERMISSION_CURRENT_UNPUBLISHED` / `MISMATCH` / `INVALID` / `NOT_FOUND`；其它/throw → `AGENT_INPUT_INVALID`。activate 六码原样 `{status:"error",code}`；其它/throw → `AGENT_INPUT_INVALID`。start/activate 永不 throw。factory `RUNTIME_OPTIONS_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-08-035` + Memory store + 真实 07-011 prepare + 08-011 形 `snapshots.get` + 真实 attach/activate。08-017 leftover-pin 回归。scripted get 不是 12 issue 生产证据。
- **版本：** `1`。改 factory/start/activate 键、digest tag、升 public/composition、scripted/execute 进入本页、改 08-016 六键 factory 为 breaking。

## 6. 行为与边界

允许修改：

```text
packages/sdk/src/agent/adapters/m3-attached-agent-loop-source.ts
packages/sdk/src/agent/core/domain/m3-agent-loop.ts
packages/sdk/src/agent/core/index.ts
packages/sdk/test/item-08/p0/m3-attached-agent-loop.test.ts
packages/sdk/test/fixtures/item-08/m3-attached-agent-loop.v1.json
docs/items/ITEM-08-agent-loop-control/{README.md,plan.md,contract.md,behavior.md}
docs/items/ITEM-08-agent-loop-control/work-orders/WO-ITEM-08-018.md
docs/items/ITEM-01-repository-governance/roadmap.md
GOAL.md
```

禁止改 `start-agent.ts` / `activate-agent-turn.ts` 公式、07-011、composition 产品函数体、`architecture.md`、`crates/**`、`policy/**`。禁止占用 `FX-ITEM-08-001`～`034`。禁止 `new Date`、`composition/`、`issue(`、`revalidate(`、`scriptedAgentTurn`。禁止把 08-006 leftover 标 ready。数字字面不得下划线。

N/A：Host/Provider/Tauri。secret：error/handle 不得含 prompt。

## 7. 验收

fixture `{schemaVersion:1,fixtureId:"FX-ITEM-08-035",contractVersion:1,cases:[...]}`。至少：

1. 07-011 legal-min prepare → attached start ok；08-016 八键 prepared；随后 activate ok running `m3-agent-turn`；turn digest 独立 oracle
2. 无 snapshots/candidateRef → factory 或 start `RUNTIME_OPTIONS_INVALID` / `AGENT_INPUT_INVALID`；activate=0
3. 08-016 unattached handle activate → `PERMISSION_CURRENT_NOT_FOUND` persist=0
4. snapshots.get throw → `PERMISSION_CURRENT_UNPUBLISHED` Run=0
5. same activate key replay digest/activeTurnRef 不变
6. 08-017 leftover-pin 六键 factory start 回归（不改 08-016/017 测试源）
7. 源码无 `composition/` / `policy/` / `issue(` / `scriptedAgentTurn`

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-08/p0/m3-attached-agent-loop.test.ts packages/sdk/test/item-08/p0/m3-agent-run-key.test.ts packages/sdk/test/item-08/p0/m3-agent-loop-source.test.ts packages/sdk/test/item-08/p0/activate-agent-turn.test.ts --maxWorkers=1 --fileParallelism=false
node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false
node scripts/check-architecture.mjs --verify-only
node scripts/check-write-owners.mjs
node scripts/check-docs.mjs
```

## 8. 失败与恢复

attach 前无 Run 行。activate 前缺 sibling 写 0。same-key replay 走 08-011 / 08-004 既有路径。崩溃后 caller 再 start/activate。

## 9. 开工顺序

08-017 + 08-011 + 08-004 leftover accepted → 冻结 CTR-041 revision 2 → Contract review `ACCEPT 0/0/3` → 实现独立 adapter + activate + fixture → 回归 focused 25/25 两遍 + tsc/architecture/write-owners/docs → implementation review `ACCEPT 0/0/2` → P2 关闭（start 八键 own-keys；unattached/unpublished commit delta=0）→ `ready/done/accepted`。修订 2 关闭 review-1 Blocker/P1。
