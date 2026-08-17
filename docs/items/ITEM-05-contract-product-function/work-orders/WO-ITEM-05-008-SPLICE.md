# WO-ITEM-05-008-SPLICE Product Function official two-stage prepare

> 本页是 ACT-ITEM-05-008 的 **008-SPLICE** 唯一开工入口。实现者只读本页、CTR-ITEM-05-161、已验收 008-CONFIRM / 008-SEAL / 010-F。这是一份可独立观察的编排切片：CONFIRM 后再注入整把 010-F，交出 handle + `request + requestBodyDigest + profileRef`，**Provider effect 恒 0**，`execute` 仍不可达。不得调 Host / 发网，不得返回三态，不得发明 digest，不得把 origin / path 放进 JS，不得把 007 / 008 / 04-011 / 03-010 / 03-012 整页标 ready，不得占用 `FX-ITEM-05-015`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-008` 切片 `05-008-SPLICE` / `CTR-ITEM-05-161` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createProductFunctionRunPreparedAttemptSplice`：008-CONFIRM → 010-F。**不覆盖** Host execute、三态、008 整页 |
| 已完成前置 | `WO-ITEM-05-008-SEAL` / `008-CONFIRM` / `WO-ITEM-03-010-F` `done/accepted` |
| 直接后继 | [`WO-ITEM-03-010-G`](../../ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-010-G.md) 已 `done`。下一主链路 [`WO-ITEM-05-008-FUSE`](./WO-ITEM-05-008-FUSE.md) 已冻 `ready/ready`。007 / 008 / 04-011 / 03-010 / 03-012 整页仍 blocked。不得把它们标 ready。不要冻 Host execute / 012-G / 004-AO |
| 迁移分类 | `适配复用` CONFIRM + 010-F；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 008-CONFIRM / 010-F | **closed** |
| `02` Host execute / 三态 / origin | **out of scope** |
| `03` 007 / 008 / 04-011 / 03-012 / FX-015 | **out of scope** |

本页关闭 `BLOCK-05-008-05` 的 **官方两阶段 prepare 消费半边**：existing-attempt 在 durable handle 之后走 010-F，而不是只走 010-E。`execute` 三态仍开。

## 1. 功能与目标

WIRE 只注入 010-E。010-F 已把 010-E 与 012-H 焊成官方两阶段 prepare。008 必须第一次消费这把官方组合：

- extra-key / `origin` / `path` / `url` / `authorization`：`FUNCTION_NOT_EXECUTABLE`，010-E prepare=0，compile=0
- SEAL 后合法 openai / anthropic：`runStage=prompt_persisted`，handle + `request + requestBodyDigest + profileRef`，`providerEffect=0`，010-E prepare=1，012-H compile=1，execute=0
- `profileRef.id` 必须等于 `mnrp:` + 本次 `routeKey`
- 未 seal：`RECONCILIATION_REQUIRED`，prepare=0
- compatible：`MODEL_INPUT_INVALID` 映射后 `MODEL_RESOLUTION_FAILED`，compile=0
- `execute` 任意输入：映射后 `MODEL_RESOLUTION_FAILED`，010-F execute 仍是 `MODEL_INPUT_INVALID`，Host=0
- 禁止键含 `execute` / `dispatch` / `fetch` / `Date` / `prepareOrReplay`
- 不 import `session/application` / `model/domain` / `model/application` / `adapters/` / `host/`
- 不发明 digest；`requestBodyDigest` 只来自 010-F

### 1.1 非目标

Host execute / 三态；改 CONFIRM / 010-F 产品文件；008 整页；004-AO；012-G；再拆 008 航海词孪生。

## 2. 必要背景与系统边界

ITEM-05 独占 `function/**` 与 `test/item-05/**`。factory `{operation,requestNetworkPrepare}`。`requestNetworkPrepare` 就是整把 010-F，禁止在 008 里再拼 010-E+012-H。无 `Date`。

## 3. 架构位置与调用链

```text
createProductFunctionRunPreparedAttemptSplice({ operation, requestNetworkPrepare })
prepare({ operationRef, intent, request, routeKey })
→ 008-CONFIRM project({ operationRef })
→ requestNetworkPrepare.prepare({ intent, request, routeKey })
→ { ...handle, request, requestBodyDigest, profileRef, providerEffect: 0 }

execute(任意)
→ 映射 MODEL_INPUT_INVALID → MODEL_RESOLUTION_FAILED
→ 不得发网；010-F execute 仍是 MODEL_INPUT_INVALID
```

04 `{code}` 与 010 `{code}` 走已有 007 source 映射。function 不得 import `model/application`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-CONFIRM.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-WIRE.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-SPLICE.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-010-F.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/function/application/run-product-function-prepared-attempt-splice.ts
packages/sdk/test/item-05/run-product-function-prepared-attempt-splice.test.ts
```

禁止改 CONFIRM / 010-F 产品文件。数字字面不得下划线。

factory `{operation,requestNetworkPrepare}`。四键 `{operationRef,intent,request,routeKey}`。intent 必须 010-D 三键。

## 5. Contract

### CTR-ITEM-05-161

**Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-splice.ts#createProductFunctionRunPreparedAttemptSplice`。无 public export。

**输入 / 输出：** 四键 → CONFIRM handle + `{request,requestBodyDigest,profileRef,providerEffect:0}`；execute 任意 → 映射后 `MODEL_RESOLUTION_FAILED`。

**稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 seal `RECONCILIATION_REQUIRED`；010-F `MODEL_INPUT_INVALID` 映射为 `MODEL_RESOLUTION_FAILED`。

**Mock / 消费方：** 组合测试。后继不要冻 Host execute。

**版本：** `1`。execute 三态 / origin 进入 JS / 008 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。`execute` 不可达，不返回三态。

## 7. 验收

SEAL 后 prepare → handle + digest + `profileRef.id` 等于 `mnrp:` + routeKey，010-E prepare=1，012-H compile=1，execute=0。extra-key 零 prepare。未 seal reconcile。008-CONFIRM / 010-F 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/run-product-function-prepared-attempt-splice.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-confirm.test.ts packages/sdk/test/item-03/prepared-attempt-network-host-prepare.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

CONFIRM 失败不 prepare。010-F 失败不 compile 012-H。不自动 execute。

## 9. 开工顺序

页首已 `ready / done`。007 / 008 / 04-011 / 03-010 / 03-012 整页保持 blocked。
