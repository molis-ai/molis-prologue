# WO-ITEM-04-004-AP Product Function execute-intent persist

> 本页是 ACT-ITEM-04-004 的 **004-AP** persist owner。实现者在页首变成 `ready / ready` 之前不得写产品代码。只读本页、CTR-ITEM-04-069、已验收 004-AN / 010-K / 008-APPLY。这是一份可独立观察的切片：在 `prompt_persisted` 且已有 `run.profile` / `run.request` / `run.attempt` 之后，把 010-K 已验收的 Attempt 身份和 timeout 三界写成 durable `run.executeIntent`。不得改 `transitions.ts`，不得 import `function/**` / `model/domain` / `model/application`，不得 `mark-dispatched`，不得发明 digest，不得把 origin / path 放进 JS，不得把 04-011 / 05-007 / 05-008 / 03-010 / 03-012 整页标 ready。字母故意跳过 `004-AO`（durable `profileRef` 禁刀）。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-004` 切片 `04-004-AP` / `CTR-ITEM-04-069` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `recordProductFunctionExecuteIntent`：`prompt_persisted` 上一次 CAS 追加 `record-product-function-execute-intent`，inspect 投影 `run.executeIntent`。**不覆盖** Host execute、三态、`mark-dispatched`、008 整页 |
| 已完成前置 | `WO-ITEM-04-004-AN` / `WO-ITEM-03-010-K` / `WO-ITEM-05-008-APPLY` `done/accepted` |
| 直接后继 | 不得把本页标 `ready/ready`，除非主 Session 单独批准冻成开工入口。010-K 明确不要本轮冻 004-AP。008 消费本页必须等本页 **accepted**。04-011 / 007 / 008 / 03-010 / 03-012 整页仍 blocked。不要冻 Host execute / 004-AO / 012-G / 010-H |
| 迁移分类 | `适配复用` 004-AN after-record + 010-K 五键闭集；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 004-AN / 010-K / 008-APPLY | **closed**（前置已验收） |
| `02` 本页尚未获准冻成 `ready/ready` 开工入口 | **open**。owner 页存在，但 010-K 后继禁令仍在。主 Session 单独批准前不得实现 |
| `03` Host execute / 004-AO / origin | **out of scope** |
| `04` 04-011 / 007 / 008 / 03-010 / 03-012 | **out of scope** |

本页将来 accepted 才关闭 `BLOCK-05-008-05` / `BLOCK-03-010-07` 的 **execute-intent 五键可 durable 半边**。transport / sink / 三态仍开。APPLY 继续不写 `run.executeIntent`。

## 1. 功能与目标

010-K 已经能编出「这是哪次 Attempt、三个超时各是多少」。重启后这些字面还活在调用方手里，Operation 上看不到。本页像 004-AN 记下 `run.profile` 一样，把 010-K 五键写成 durable `run.executeIntent`。它不是发网，也不是把 APPLY 再包一层，也不是 004-AJ 那种只标 `phase` 的两键微 WO。

- extra-key / `origin` / `path` / `url` / `authorization` / `profileRef` / `execute` / `dispatch` / `fetch` / `Date` / `prepareOrReplay` / 新 `operationId`：`OPERATION_INVALID`，Clock/commit=0
- 未 `run.profile` / 未 `run.request` / 未 `run.attempt`：`RECONCILIATION_REQUIRED`
- `operationRef` / `attemptRef` 必须等于 durable 身份，否则 `OPERATION_INVALID`
- 缺/非法 timeout（越界、交叉、`-0`）：`OPERATION_INVALID`。界按 010-C 已冻字面：connect `100..120000`、idle `100..300000`、total `100..1800000`，且 connect/idle ≤ total。不 import `model/domain`
- 合法：facts 17→18 / op 17→18 / attempt 16→17。inspect `run.stage=prompt_persisted`，`run.executeIntent={phase:"execute",operationRef,attemptRef,connectTimeoutMs,idleTimeoutMs,totalTimeoutMs}`
- `profile.phase` 仍是 `prepare`。Attempt 仍 `prepared`
- 同 key replay
- 无 `execute()`；不发明 `networkRequestDigest` / `dispatchFingerprint`；不写 `profileRef`；不 `mark-dispatched`

### 1.1 非目标

Host execute / 三态 / 发网；004-AO / durable `profileRef`；改 `transitions.ts`；改 010-K / 010-C / APPLY / ADMIT 产品文件；008 再包一层；发明 digest；origin / path 进入 JS；把 007 / 008 / 04-011 / 03-010 / 03-012 整页标 ready。

## 2. 必要背景与系统边界

ITEM-04 独占 `session/**` 与 `test/item-04/**`。复用 finalize after-record。无 `Date`。不发明 digest：只存 010-K 已验收字面。不 import `function/**` / `model/domain` / `model/application`。

## 3. 架构位置与调用链

```text
recordProductFunctionExecuteIntent({
  operationRef, expectedStage: "prompt_persisted",
  attemptRef,
  connectTimeoutMs, idleTimeoutMs, totalTimeoutMs,
  stageIdempotencyKey
})
→ inspect：prompt_persisted + run.profile + run.request + run.attempt
→ operationRef / attemptRef 必须等于 durable 身份
→ timeout 按 010-C 已冻字面校验
→ 一次 CAS
→ inspect run.executeIntent = {
     phase: "execute",
     operationRef, attemptRef,
     connectTimeoutMs, idleTimeoutMs, totalTimeoutMs
   }
```

prefix facts 17 / op rev 17 / attempt rev 16；after facts 18 / op rev 18 / attempt rev 17。

## 4. 技术逻辑

允许修改（只有将来页首变成 `ready / ready` 才动产品）：

```text
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-AN.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-AP.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-APPLY.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-010-K.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/session/application/operation-service.ts
packages/sdk/src/session/ports/operation-repository.ts
packages/sdk/test/item-04/product-function-execute-intent.test.ts
packages/sdk/test/fixtures/item-04/product-function-execute-intent.v1.json
```

禁止改 `transitions.ts` / `function/**` / 010-K / 010-C / APPLY / ADMIT 产品文件。数字字面不得下划线。fixture `FX-ITEM-04-079`。command kind 必须加入 `OperationCommandKindV1` 与 `COMMAND_KINDS`。inspect 允许 facts.length===18。内部 persist 与 inspect 留在本 WO。

## 5. Contract

### CTR-ITEM-04-069

**Surface：** `packages/sdk/src/session/application/operation-service.ts#recordProductFunctionExecuteIntent`。无 public export。

**输入 / 输出：** 八键 → mutation receipt；inspect `run.executeIntent` 六键（`phase` + 两 ref + 三 timeout）。

**稳定错误：** `OPERATION_INVALID`、`IDEMPOTENCY_CONFLICT`、`RECONCILIATION_REQUIRED`。

**Mock / 消费方：** focused `FX-ITEM-04-079`。008 后继必须等本页 accepted。不要冻 Host execute / 004-AO。

**版本：** `1`。改 run.stage / mark-dispatched / origin / persist `profileRef` / 04-011 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。不写 Resource 正文。无 `execute()`。

## 7. 验收

010-K 形 persist → inspect `run.executeIntent` 等于 `phase=execute` + 两 ref + 三 timeout。非法 timeout / extra-key Clock/commit=0。未 profile / request / attempt reconcile。004-AN / 010-K 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/product-function-execute-intent.test.ts packages/sdk/test/item-04/product-function-dispatch-profile.test.ts packages/sdk/test/item-03/prepared-attempt-execute-intent-bound.test.ts
node scripts/check-architecture.mjs --verify-only
```

本页当前不是开工入口。上述命令只在将来 `ready / ready` 后执行。

## 8. 失败与恢复

未 profile / request / attempt 不写 executeIntent。不自动 execute。

## 9. 开工顺序

页首保持 `incomplete / blocked`。主 Session 单独把执行状态改为 `ready` 之前，不得写产品代码。04-011 / 007 / 008 / 03-010 / 03-012 整页保持 blocked。
