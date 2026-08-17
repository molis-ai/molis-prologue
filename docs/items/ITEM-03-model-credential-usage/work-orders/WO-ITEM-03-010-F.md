# WO-ITEM-03-010-F existing-attempt two-stage prepare

> 本页是 ACT-ITEM-03-010 的 **010-F** 唯一开工入口。实现者只读本页、CTR-ITEM-03-031、已验收 010-E / 012-H。这是一份可独立观察的切片：existing-attempt 上先 010-E 再 012-H，交出 `request + requestBodyDigest + profileRef`，**Provider effect 恒 0**，`execute` 仍不可达。不得调 Host / 发网，不得返回三态，不得发明 digest，不得把 origin / path 放进 JS，不得把 010 / 012 / 05-008 / 04-011 整页标 ready。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-03` / `ACT-ITEM-03-010` 切片 `03-010-F` / `CTR-ITEM-03-031` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createPreparedAttemptNetworkHostPrepare`：010-E → 012-H。**不覆盖** Host execute、三态、010 整页 |
| 已完成前置 | `WO-ITEM-03-010-E` / `WO-ITEM-03-012-H` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-008-SPLICE`](../../ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-SPLICE.md) 已 `done`。下一主链路 [`WO-ITEM-03-010-G`](./WO-ITEM-03-010-G.md) 已冻 `ready/ready`。010 / 012 / 008 / 04-011 整页仍 blocked。不得把它们标 ready。不要冻 Host execute |
| 迁移分类 | `适配复用` 010-E + 012-H；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 010-E / 012-H | **closed** |
| `02` Host execute / 三态 / origin | **out of scope** |
| `03` 010 / 012 / 008 整页 | **out of scope** |

本页关闭 `BLOCK-03-010-07` 的 **prepare 消费半边**：ModelCall 编排注入已验收两阶段 prepare。`execute` 三态仍归 012-01/03/04/08。

## 1. 功能与目标

010 §4 步骤 6 的 prepare 消费缝：adapter 已交出 body digest 之后，才能走官方两阶段 prepare Port：

- extra-key / `execute` / `origin` / `path` / `url` / `authorization`：`MODEL_INPUT_INVALID`，compile=0
- 合法 openai / anthropic：`request + requestBodyDigest + profileRef`，`providerEffect=0`，010-E prepare=1，012-H compile=1
- `profileRef.id` 必须等于 `mnrp:` + `routeKey`
- compatible：`MODEL_INPUT_INVALID`
- `execute` 任意输入：`MODEL_INPUT_INVALID`，Host=0
- 不 import `adapters/` / `session/application` / `function/**` / `host/`
- 不发明 digest；`requestBodyDigest` 只来自 010-E

### 1.1 非目标

Host execute / 三态；改 010-E / 012-H 产品文件；010 / 012 整页；004-AO。

## 2. 必要背景与系统边界

ITEM-03 独占 `model/**` 与 `test/item-03/**`。factory `{requestPrepare,networkHost}`。无 `Date`。

## 3. 架构位置与调用链

```text
createPreparedAttemptNetworkHostPrepare({ requestPrepare, networkHost })
prepare({ intent, request, routeKey })
→ 010-E requestPrepare({ intent, request })
→ 012-H networkHost.prepare({
     schemaVersion: 1,
     requestBodyDigest,   // 只来自 010-E
     routeKey,
     providerEffect: 0
   })
→ { request, requestBodyDigest, profileRef, providerEffect: 0 }

execute(任意)
→ { status: "error", code: "MODEL_INPUT_INVALID" }
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-03-model-credential-usage/contract.md
docs/items/ITEM-03-model-credential-usage/behavior.md
docs/items/ITEM-03-model-credential-usage/README.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-010.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-010-E.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012-H.md
docs/items/ITEM-02-runtime-host-storage/work-orders/WO-ITEM-02-018.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/model/application/prepared-attempt-network-host-prepare.ts
packages/sdk/test/item-03/prepared-attempt-network-host-prepare.test.ts
```

禁止改 010-A～E / 012-A～H 产品文件。数字字面不得下划线。

factory `{requestPrepare,networkHost}`。三键输入 `{intent,request,routeKey}`。

## 5. Contract

### CTR-ITEM-03-031

**Surface：** `packages/sdk/src/model/application/prepared-attempt-network-host-prepare.ts#createPreparedAttemptNetworkHostPrepare`。无 public export。

**输入 / 输出：** 三键 → `{request,requestBodyDigest,profileRef,providerEffect:0}`；execute 任意 → `MODEL_INPUT_INVALID`。

**稳定错误：** `MODEL_INPUT_INVALID`。

**Mock / 消费方：** 组合测试。后继 008 已收口；不要冻 Host execute。

**版本：** `1`。execute 三态 / origin 进入 JS / 010 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。`execute` 不可达，不返回三态。

## 7. 验收

合法闭集交出 `profileRef`，010-E prepare=1，012-H compile=1，execute=0。extra-key 零 compile。010-E / 012-H 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03/prepared-attempt-network-host-prepare.test.ts packages/sdk/test/item-03/prepared-attempt-request-prepare.test.ts packages/sdk/test/item-03/model-network-host-prepare.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

010-E 失败不 compile 012-H。不自动 execute。

## 9. 开工顺序

页首已 `ready / done`。010 / 012 / 008 整页保持 blocked。
