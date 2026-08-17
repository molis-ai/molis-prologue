# WO-ITEM-03-010-G existing-attempt intent + official prepare

> 本页是 ACT-ITEM-03-010 的 **010-G** 唯一开工入口。实现者只读本页、CTR-ITEM-03-032、已验收 010-D / 010-F / 008-SPLICE。这是一份可独立观察的切片：existing-attempt 上先编译 010-D intent，再走整把 010-F，交出 `intent + request + requestBodyDigest + profileRef`，**Provider effect 恒 0**，`execute` 仍不可达。不得调 Host / 发网，不得返回三态，不得发明 digest，不得把 origin / path 放进 JS，不得把 010 / 012 / 05-008 / 04-011 整页标 ready。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-03` / `ACT-ITEM-03-010` 切片 `03-010-G` / `CTR-ITEM-03-032` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createPreparedAttemptIntentNetworkPrepare`：010-D → 010-F。**不覆盖** Host execute、三态、010 整页 |
| 已完成前置 | `WO-ITEM-03-010-D` / `WO-ITEM-03-010-F` / `WO-ITEM-05-008-SPLICE` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-008-FUSE`](../../ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-FUSE.md) 已 `done`。下一主链路 [`WO-ITEM-03-010-I`](./WO-ITEM-03-010-I.md) 已冻 `ready/ready`。010 / 012 / 008 / 04-011 整页仍 blocked。不得把它们标 ready。不要冻 Host execute / 012-G / 004-AO |
| 迁移分类 | `适配复用` 010-D + 010-F；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 010-D / 010-F | **closed** |
| `02` Host execute / 三态 / origin | **out of scope** |
| `03` 010 / 012 / 008 整页 | **out of scope** |

本页关闭 `BLOCK-05-008-05` / 010 `runPreparedAttempt` 的 **prepare 收口半边**：008 以后只注入一把 010 Port。`execute` 三态仍开。

## 1. 功能与目标

010-D 只编译 intent。010-F 只吃已经编好的三键。本页把两步焊成一次调用：

- extra-key / `origin` / `path` / `url` / `authorization` / 新 `operationId`：`MODEL_INPUT_INVALID`，010-D=0，010-F=0
- 合法 openai / anthropic：`intent` 三键 + `request + requestBodyDigest + profileRef`，`providerEffect=0`，`newOperationCount=0`，`newAttemptCount=0`，010-F prepare=1，012-H compile=1
- `profileRef.id` 必须等于 `mnrp:` + 本次 `routeKey`
- 010-D 失败：010-F prepare=0，012-H compile=0
- compatible：`MODEL_INPUT_INVALID`，compile=0
- `execute` 任意输入：`MODEL_INPUT_INVALID`，Host=0
- 不 import `adapters/` / `session/application` / `function/**` / `host/`
- 不发明 digest；`requestBodyDigest` 只来自 010-F

### 1.1 非目标

Host execute / 三态；改 010-D / 010-F / SPLICE 产品文件；010 / 012 整页；004-AO；012-G。

## 2. 必要背景与系统边界

ITEM-03 独占 `model/**` 与 `test/item-03/**`。factory `{requestNetworkPrepare}`。`requestNetworkPrepare` 就是整把 010-F，禁止在本页再拼 010-E+012-H。无 `Date`。

## 3. 架构位置与调用链

```text
createPreparedAttemptIntentNetworkPrepare({ requestNetworkPrepare })
prepare({
  schemaVersion: 1,
  operationRef, attemptRef, sessionRef,
  promptContentDigest, messageIntentFingerprint, messagesFingerprint,
  policy,
  request, routeKey
})
→ compilePreparedAttemptModelCallIntentV1(010-D 八键)
→ requestNetworkPrepare.prepare({ intent, request, routeKey })
→ {
     intent: { disposition:"existing_attempt", newOperationCount:0, newAttemptCount:0 },
     request, requestBodyDigest, profileRef, providerEffect: 0
   }

execute(任意)
→ { status: "error", code: "MODEL_INPUT_INVALID" }
```

010-D 八键保持原样。`policy` 仍是空 tools + 010-C 三整数。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-03-model-credential-usage/contract.md
docs/items/ITEM-03-model-credential-usage/behavior.md
docs/items/ITEM-03-model-credential-usage/README.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-010.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-010-D.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-010-F.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-010-G.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-SPLICE.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/model/application/prepared-attempt-intent-network-prepare.ts
packages/sdk/test/item-03/prepared-attempt-intent-network-prepare.test.ts
```

禁止改 010-D / 010-F / SPLICE 产品文件。数字字面不得下划线。

factory `{requestNetworkPrepare}`。十键输入 = 010-D 八键 + `{request,routeKey}`。

## 5. Contract

### CTR-ITEM-03-032

**Surface：** `packages/sdk/src/model/application/prepared-attempt-intent-network-prepare.ts#createPreparedAttemptIntentNetworkPrepare`。无 public export。

**输入 / 输出：** 十键 → `{intent,request,requestBodyDigest,profileRef,providerEffect:0}`；execute 任意 → `MODEL_INPUT_INVALID`。

**稳定错误：** `MODEL_INPUT_INVALID`。

**Mock / 消费方：** 组合测试。后继不要冻 Host execute。

**版本：** `1`。execute 三态 / origin 进入 JS / 010 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。`execute` 不可达，不返回三态。

## 7. 验收

合法闭集交出 `intent` 三键 + `profileRef`，010-F prepare=1，012-H compile=1，execute=0。extra-key / 010-D 失败零 prepare。010-D / 010-F / SPLICE 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03/prepared-attempt-intent-network-prepare.test.ts packages/sdk/test/item-03/prepared-attempt-model-call.test.ts packages/sdk/test/item-03/prepared-attempt-network-host-prepare.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-splice.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

010-D 失败不进入 010-F。不自动 execute。

## 9. 开工顺序

页首已 `ready / done`。010 / 012 / 008 整页保持 blocked。
