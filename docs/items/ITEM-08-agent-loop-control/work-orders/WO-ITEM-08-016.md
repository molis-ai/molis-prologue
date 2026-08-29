# WO-ITEM-08-016 M3 production Agent loop source

> ITEM-08 唯一 composition-facing production loop start source。leftover-pin 07-011 bootstrap 与 14-013 tool-call handle，再把已验收 `startAgentRunV1` 收成 `start`。只签发 prepared Run handle。不跑 scripted driver、不 activate-turn、不 dispatch Model/Tool、不写 `src/composition/**`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior | `ITEM-08` / `ACT-ITEM-08-016` / `CTR-ITEM-08-039` / `BEH-ITEM-08-031` |
| 设计修订 | `2` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| Contract review | fresh scoped A 级 `ACCEPT 0/0/4` |
| Implementation review | fresh scoped A 级 `ACCEPT 0/0/0` |
| Milestone / 风险 / 完成等级 | `M3` / `A` / `module source` |
| 前置 | M2 Model source、`WO-ITEM-07-011`、`WO-ITEM-04-032`、`WO-ITEM-14-013` accepted |
| 后继 | `WO-ITEM-01-027` |
| 迁移分类 | `适配复用` startAgentRunV1；vendor copy=`0` |

## 1. 功能与目标

内部调用方构造 `createM3AgentLoopSourceV1`，注入 AtomicStore、Clock、Session、Operations 与 Runtime owner。`start` leftover-pin 07-011 八键 bootstrap 与 14-013 八键 prepared tool-call，再 `startAgentRunV1` 落盘 prepared Run 并签发 handle。same key replay 走 start 既有路径。无 inspect、无 scripted turn。

非目标：不 `scriptedAgentTurnV1`、不 `activateAgentTurnV1`、不 Model `start`、不 Tool execute、不 mint Grant/Fence、不写 composition/public。04-032 lifecycle 只经 start 已捕获的 `operations.prepare`。scripted driver 不是 production evidence。

## 2. 必要背景与系统边界

07-011 不创建 Run。本页是唯一消费 bootstrap 并调用 `startAgentRunV1` 的 M3 source。14-013 handle 只作 admission/digest 绑定，不 dispatch。重启后 caller 再 start。不 import `composition/**`。adapter 不得直接调用 `AtomicStorePort.commit`。

## 3. 架构位置与调用链

```text
createM3AgentLoopSourceV1({schemaVersion,store,clock,runtime,session,operations})
→ 捕获 store.get/commit、clock.now、session.get、operations.prepare 与 owner
start({schemaVersion,bootstrap,toolCallHandle})
→ leftover-pin 07-011 八键 bootstrap
→ leftover-pin 14-013 八键 tool-call
→ startAgentRunV1({schemaVersion,receipt:bootstrap.receipt,runtime,session,operations,store,clock,idempotencyKey:bootstrap.idempotencyKey})
→ handle
```

## 4. 技术逻辑

Factory closed-read 恰 `schemaVersion,store,clock,runtime,session,operations`。`schemaVersion` `Object.is(...,1)`。捕获 `store.get`/`commit` `Reflect.apply` 原 receiver；`clock.now`、`session.get`、`operations.prepare` 同；frozen runtime `{schemaVersion:1,owner:{appId,ownerSubjectId}}`。非法 throw frozen `{code:"RUNTIME_OPTIONS_INVALID"}`（非 Error），start=0。捕获后替换 raw 方法不得改变结果。

`start` 返回 `Promise`。required 恰 `schemaVersion,bootstrap,toolCallHandle`。extra/missing/accessor/symbol/non-1 → `AGENT_INPUT_INVALID` persist=0。永不 throw。**外层** ok 信封 own-keys 恰 `status,handle` 且 `status==="ok"`；error 恰 `status,code` 且 `status==="error"`。外层不得使用 `status:"started"`。无 inspect。

`bootstrap` leftover-pin（不 import 07-011 factory，不重算 digest）：own keys 恰 `schemaVersion,kind,receipt,sessionRef,idempotencyKey,compositionRef,receiptFingerprint,bootstrapDigest`；`schemaVersion` `Object.is(...,1)`；`kind==="m3-start-bootstrap"`；`receiptFingerprint`/`bootstrapDigest` 匹配 `^sha256:[0-9a-f]{64}$`；`idempotencyKey` 禁止 NUL，UTF-8 `1..256`。`sessionRef`/`compositionRef` 各 own keys 恰 `kind,id,revision`；kind 字面量 `"session"` / `"agent-resolution-receipt"`；id 匹配 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$` 且 UTF-8 `1..256`；revision `Number.isInteger` 且 `Number.isSafeInteger`、非 `-0`、`1..2147483647`。`receipt` 为 ordinary object，原样交给 `startAgentRunV1`。不重验 07-011 producer 等式（`compositionRef` vs `receipt.ref`、`sessionRef` vs `receipt.sessionRef`）。失败 → `AGENT_INPUT_INVALID` persist=0。

`toolCallHandle` leftover-pin（不 import 14-013 factory，不重算 digest）：own keys 恰 `schemaVersion,kind,callRef,effectRef,toolRef,state,commandKind,handleDigest`；`schemaVersion` `Object.is(...,1)`；`kind==="m3-tool-call"`；`state==="prepared"`；`commandKind==="execute-program"`；`handleDigest` 匹配 `^sha256:[0-9a-f]{64}$`。`callRef`/`effectRef`/`toolRef` 各 own keys 恰 `kind,id,revision`；kind 字面量 `"tool-call"` / `"effect"` / `"tool"`；id 与 revision 同 bootstrap ExactRef 界。失败 → `AGENT_INPUT_INVALID` persist=0。

**内层** `startAgentRunV1` 信封保持 CTR-ITEM-08-001：`{status:"started",handle}` 或 `{status:"rejected",error}`。映射唯一：

- 内层抛出（含 `operations.prepare` Runtime 上抛）→ 外层 `{status:"error",code:"AGENT_INPUT_INVALID"}`，start 永不 throw
- 内层 `rejected` 且 `error.code` 属于四码 → 外层 `{status:"error",code}` 原样
- 内层 `rejected` 且 code 不在四码 → `AGENT_INPUT_INVALID`
- 内层 `started` 且 `handle.state!=="prepared"` → `AGENT_INPUT_INVALID`
- 内层 `started` 且 `handle.state==="prepared"` → 外层 `{status:"ok",handle}`

start 四码：`AGENT_INPUT_INVALID`、`AGENT_START_DENIED`、`AGENT_START_TIMEOUT`、`IDEMPOTENCY_CONFLICT`。

handle 八 own-keys 恰 `schemaVersion,kind,runRef,sessionRef,operationRef,state,toolCallRef,handleDigest`；`schemaVersion=1`；`kind="m3-agent-loop"`；`state="prepared"`。`runRef`/`sessionRef`/`operationRef` 只取内层 started handle 三键 copy。`toolCallRef` 取 leftover-pin `callRef` 三键 copy。recursively frozen。不含 prompt/path/argv。

`handleDigest` 唯一算法：

```text
limits = RESOLUTION_RECEIPT_FINGERPRINT_LIMITS
value = {
  schemaVersion: 1,
  kind: "m3-agent-loop",
  runRef: {kind,id,revision},
  sessionRef: {kind,id,revision},
  operationRef: {kind,id,revision},
  toolCallRef: {kind,id,revision},
  bootstrapDigest,
  toolCallHandleDigest,
  idempotencyKey
}
encoded = encodeCanonicalJsonValueV1({ schemaVersion:1, value, limits })
encoded.status !== "valid" → {status:"error", code:"AGENT_INPUT_INVALID"}
handleDigest = sha256Digest( UTF8("prologue-m3-agent-loop-v1\0") CONCAT encoded.bytes )
         branded `sha256:` + 64 lowercase hex
```

独立 oracle 不得只用生产 helper。

## 5. Contract

### CTR-ITEM-08-039

- **Surface：** `packages/sdk/src/agent/adapters/m3-agent-loop-source.ts#createM3AgentLoopSourceV1`。types / digest 从 `agent/core/index.ts` 具名导出；factory 不得上 barrel。无 public/package/composition。不占用 CTR-ITEM-08-016。
- **输入 / 输出：** factory `{schemaVersion,store,clock,runtime,session,operations}`。`start` 三键 → 外层 `{status:"ok",handle}` 或 `{status:"error",code}`。无 inspect。handle 八 own-keys 见 §4；`schemaVersion=1`。
- **稳定错误：** start 四码 + leftover-pin `AGENT_INPUT_INVALID`。factory throw frozen `{code:"RUNTIME_OPTIONS_INVALID"}`。
- **Mock / 消费方：** focused `FX-ITEM-08-033` + Memory AtomicStore + 真实 `startAgentRunV1`。后继 01-027。
- **版本：** `1`。改 handle 键、digest tag/preimage/branding/NUL、升 public/composition、scripted driver 进入本页、加 inspect 为 breaking。

## 6. 行为与边界

允许修改：

```text
packages/sdk/src/agent/adapters/m3-agent-loop-source.ts
packages/sdk/src/agent/core/domain/m3-agent-loop.ts
packages/sdk/src/agent/core/ports/m3-agent-loop.ts
packages/sdk/src/agent/core/index.ts
packages/sdk/test/item-08/p0/m3-agent-loop-source.test.ts
packages/sdk/test/fixtures/item-08/m3-agent-loop-source.v1.json
docs/items/ITEM-08-agent-loop-control/{README.md,plan.md,contract.md,behavior.md}
docs/items/ITEM-08-agent-loop-control/work-orders/WO-ITEM-08-016.md
docs/items/ITEM-01-repository-governance/roadmap.md
GOAL.md
```

禁止改 start-agent 公式、scripted-agent-turn、07-011、14-013、composition、`architecture.md`。禁止占用 `FX-ITEM-08-001`～`032`。禁止 `new Date`。禁止 `composition/` / `host/` / `scriptedAgentTurn` / `activateAgentTurnV1` / `policy/` / `checkpoint/`。

## 7. 验收

fixture root `{schemaVersion:1,fixtureId:"FX-ITEM-08-033",contractVersion:1,cases:[...]}`。至少：legal start ok 且 digest 独立重算；same key replay digest/runRef 不变且 extra commit=0；extra-key persist=0；bootstrap kind mismatch；toolCall state mismatch；factory extra throw；内层 throw → `AGENT_INPUT_INVALID`；源码无 `composition/` / `host/` / `scriptedAgentTurn` / `activateAgentTurnV1`。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-08/p0/m3-agent-loop-source.test.ts packages/sdk/test/item-08/p0/start-agent.test.ts --maxWorkers=1 --fileParallelism=false
node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false
node scripts/check-architecture.mjs --verify-only
node scripts/check-write-owners.mjs
node scripts/check-docs.mjs
```

## 8. 失败与恢复

start 前无 Run 行。persist 失败写 0。same key same receipt replay 同一 handleDigest。本 handle 不能替代 Model/Tool execute。崩溃后 caller 再 start。

## 9. 开工顺序

07-011 + 04-032 + 14-013 + M2 Model accepted → 冻结 CTR-039 → Contract review → 实现 → focused + start 回归 → review → `done`。当前 `ready / done / accepted`。修订 2 关闭 leftover-pin ExactRef 闭集与内层 `started` / 外层 `ok` 映射。Contract `ACCEPT 0/0/4`，implementation `ACCEPT 0/0/0`。
