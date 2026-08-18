# WO-ITEM-03-010-K existing-attempt execute-intent bind timeouts and refs

> 本页是 ACT-ITEM-03-010 的 **010-K** 唯一开工入口。实现者只读本页、CTR-ITEM-03-035、已验收 010-J / 010-C / 010-D / 008-APPLY。这是一份可独立观察的 Domain 切片：先用 010-C 校验 timeout 三界，再注入 010-J，交出 execute-intent + `operationRef` / `attemptRef` + 三 timeout。不得调用 `execute()`，不得 persist，不得发明 digest，不得把 origin / path 放进 JS，不得把 010 / 012 / 05-008 / 04-011 整页标 ready。字母故意跳过 `010-H`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-03` / `ACT-ITEM-03-010` 切片 `03-010-K` / `CTR-ITEM-03-035` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Domain `compilePreparedAttemptExecuteIntentBoundV1`。**不覆盖** Host execute、persist、010 整页 |
| 已完成前置 | `WO-ITEM-03-010-J` / `010-C` / `010-D` / `WO-ITEM-05-008-APPLY` `done/accepted` |
| 直接后继 | [`WO-ITEM-04-004-AP`](../../ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-AP.md) persist owner 已写，仍 `incomplete/blocked`，不得本轮标 `ready/ready`。010 / 012 / 008 / 04-011 整页仍 blocked。不得把它们标 ready。不要冻 Host execute / 012-G / 004-AO / 010-H |
| 迁移分类 | `适配复用` 010-J + 010-C + 010-D refs；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 010-J / 010-C / 010-D / 008-APPLY | **closed** |
| `02` Host execute / persist / origin | **out of scope** |
| `03` 010 / 012 / 008 整页 | **out of scope** |

本页关闭 `BLOCK-05-008-05` / `BLOCK-03-010-07` 的 **execute-intent 绑定已验收 timeout 三界与 existing-attempt 身份半边**。transport / sink / 三态仍开。

## 1. 功能与目标

010-J 只承认 `phase=execute` 和官方 digest/七键。execute 侧还缺 012.md §4.3 已点名的 Attempt 身份和 010-C 三整数：

- extra-key / `origin` / `path` / `url` / `authorization` / `profileRef` / `execute` / `dispatch` / `fetch` / `Date` / `prepareOrReplay` / 新 `operationId`：`MODEL_INPUT_INVALID`，010-J=0
- 缺/非法 timeout（越界、交叉、`-0`）：`MODEL_INPUT_INVALID`，010-J=0
- 缺 `operationRef` / `attemptRef`：`MODEL_INPUT_INVALID`
- 合法：`phase=execute`，digest/七键原样，`profile.phase` 仍是 `prepare`，附带两 ref 与三 timeout；010-C=1，010-J=1
- 无 `execute()`；不发明 `networkRequestDigest` / `dispatchFingerprint`；不 persist
- 不 import `function/**` / `session/application` / `adapters/` / `host/`

### 1.1 非目标

Host execute / 三态；004-AO / 004-AP；改 010-J / 010-C / 010-D / APPLY 产品文件；010 整页；008 再包一层。

## 2. 必要背景与系统边界

ITEM-03 独占 `model/**` 与 `test/item-03/**`。纯 Domain。测试喂 APPLY / ATTEST 同形字面量，不调 APPLY / ATTEST 产品。

## 3. 架构位置与调用链

```text
compilePreparedAttemptExecuteIntentBoundV1({
  schemaVersion: 1,
  operationRef, attemptRef,
  requestBodyDigest,
  profile: { 七键，phase 必须是 prepare },
  connectTimeoutMs, idleTimeoutMs, totalTimeoutMs
})
→ classifyModelCallTimeoutsV1
→ compilePreparedAttemptExecuteIntentV1
→ { 010-J 输出 + operationRef + attemptRef + 三 timeout }
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-03-model-credential-usage/contract.md
docs/items/ITEM-03-model-credential-usage/behavior.md
docs/items/ITEM-03-model-credential-usage/README.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-010.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-010-J.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-010-K.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-APPLY.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/model/domain/prepared-attempt-execute-intent-bound.ts
packages/sdk/test/item-03/prepared-attempt-execute-intent-bound.test.ts
```

禁止改 010-J / 010-C / 010-D / ADMIT / APPLY / PEEK 产品文件。数字字面不得下划线。

输入 = 010-J 三键 + `{operationRef,attemptRef,connectTimeoutMs,idleTimeoutMs,totalTimeoutMs}`。

## 5. Contract

### CTR-ITEM-03-035

**Surface：** `packages/sdk/src/model/domain/prepared-attempt-execute-intent-bound.ts#compilePreparedAttemptExecuteIntentBoundV1`。无 public export。

**输入 / 输出：** 010-J 形 + 两 ref + 三 timeout → execute-intent 闭集加绑定键。

**稳定错误：** `MODEL_INPUT_INVALID`。

**Mock / 消费方：** focused 测试。后继不要冻 Host execute / 004-AO / 004-AP。

**版本：** `1`。execute 三态 / persist / origin 进入 JS / 010 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。不 persist。无 `execute()`。

## 7. 验收

合法闭集交出 `phase=execute` + 两 ref + 三 timeout，digest/七键原样。非法 timeout 零 010-J。010-J / 010-C / 010-D 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03/prepared-attempt-execute-intent-bound.test.ts packages/sdk/test/item-03/prepared-attempt-execute-intent.test.ts packages/sdk/test/item-03/model-call-timeouts.test.ts packages/sdk/test/item-03/prepared-attempt-model-call.test.ts
node scripts/check-architecture.mjs --verify-only
```

禁止改 010-J / 010-C 产品文件。

## 8. 失败与恢复

010-C 失败不进入 010-J。不自动 execute。

## 9. 开工顺序

页首已 `ready / ready`。010 / 012 / 008 整页保持 blocked。
