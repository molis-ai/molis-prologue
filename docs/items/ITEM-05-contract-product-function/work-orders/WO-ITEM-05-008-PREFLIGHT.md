# WO-ITEM-05-008-PREFLIGHT Product Function prompt + policy 预检

> 本页是 ACT-ITEM-05-008 的 **008-PREFLIGHT** 唯一开工入口。实现者只读本页、CTR-ITEM-05-094、已验收 008-PACKAGE / 008-POLICY。这是一份可独立观察的编排切片：fence 后一次 persist 交出 package 与 closed policy。不得 dispatch，不得发明 timeout 拆分，不得把 007 / 008 / 04-011 / 03-010 整页标 ready，不得占用 `FX-ITEM-05-015`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-008` 切片 `05-008-PREFLIGHT` / `CTR-ITEM-05-094` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createProductFunctionRunPromptPreflight`：008-PACKAGE → 008-POLICY。**不覆盖** dispatch、ModelCall、008 整页 |
| 已完成前置 | `WO-ITEM-05-008-PACKAGE` / `008-POLICY` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-008-HANDLE`](./WO-ITEM-05-008-HANDLE.md)。007 / 008 / 04-011 / 03-010 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` PACKAGE + POLICY；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 008-PACKAGE / 008-POLICY | **closed** |
| `02` dispatch / 两阶段 transport | **out of scope** |
| `03` modelTotalMs 拆分 | **out of scope** |
| `04` 007 / 008 / 04-011 / 03-010 / FX-015 | **out of scope** |

## 1. 功能与目标

008 §4.6 第 4–5 步收成一次 persist：

- extra-key：`FUNCTION_NOT_EXECUTABLE`，build=0，classify=0
- fenced 后：build=1，`prompt_persisted`，带 policy 空 tools
- 非法 timeout：build 已发生则保留 prompt，policy 失败不 dispatch
- 同 factory 再调：build=0
- 禁止键含 `callback` / `Date` / `modelTotalMs`
- 不 import `session/application` / `model/domain`

### 1.1 非目标

dispatch；改 PACKAGE / POLICY 产品文件；008 整页。

## 2. 必要背景与系统边界

ITEM-05 独占 `function/**` 与 `test/item-05/**`。operation / resource / intent / builder / modelInput / timeouts 注入。无 `Date`。

## 3. 架构位置与调用链

```text
createProductFunctionRunPromptPreflight({ operation, resource, intent, builder, modelInput, timeouts })
persist({ operationRef, expectedStage, sessionRef, resourceId, context,
          promptFactDigest, writeIdempotencyKey, stageIdempotencyKey,
          structuredMode, connectMs, idleMs, totalMs })
→ 008-PACKAGE persist
→ 008-POLICY mint
→ { ...package, policy }
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-POLICY.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-PREFLIGHT.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/function/application/run-product-function-prompt-preflight.ts
packages/sdk/test/item-05/run-product-function-prompt-preflight.test.ts
```

禁止改 PACKAGE / POLICY 产品文件。数字字面不得下划线。

factory `{operation,resource,intent,builder,modelInput,timeouts}`。十二键 persist。

## 5. Contract

### CTR-ITEM-05-094

**Surface：** `packages/sdk/src/function/application/run-product-function-prompt-preflight.ts#createProductFunctionRunPromptPreflight`。无 public export。

**输入 / 输出：** 十二键 → package 字段 + `policy`。

**稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；非法 timeout 走 007 映射。

**Mock / 消费方：** 组合测试。后继 dispatch。

**版本：** `1`。dispatch / 008 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host / Provider。N/A：secret。

## 7. 验收

fence 后 preflight → PARSE 同一 messages，带空 tools policy，build=1。再调 build=0。extra-key 零 build/classify。008-PACKAGE / 008-POLICY 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/run-product-function-prompt-preflight.test.ts packages/sdk/test/item-05/run-product-function-prompt-package.test.ts packages/sdk/test/item-05/run-product-function-prompt-policy.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

policy 失败不调 dispatch。不重调 builder（PACKAGE 已落 prompt）。

## 9. 开工顺序

页首已 `ready / done`。007 / 008 / 04-011 / 03-010 整页保持 blocked。
