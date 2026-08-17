# WO-ITEM-05-008-POLICY Product Function ModelCall policy

> 本页是 ACT-ITEM-05-008 的 **008-POLICY** 唯一开工入口。实现者只读本页、CTR-ITEM-05-093、已验收 008-PACKAGE / 010-A / 010-C。这是一份可独立观察的编排切片：`prompt_persisted` 后用已有 010-C 三整数与空 tools 交出 closed policy。不得发明 timeout 拆分，不得 dispatch，不得把 007 / 008 / 04-011 / 03-010 整页标 ready，不得占用 `FX-ITEM-05-015`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-008` 切片 `05-008-POLICY` / `CTR-ITEM-05-093` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createProductFunctionRunPromptPolicy`：注入 010-C classify → closed policy。**不覆盖** 从 `modelTotalMs` 拆三界、dispatch、008 整页 |
| 已完成前置 | `WO-ITEM-05-008-PACKAGE` / `WO-ITEM-03-010-A` / `010-C` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-008-PREFLIGHT`](./WO-ITEM-05-008-PREFLIGHT.md)。007 / 008 / 04-011 / 03-010 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 010-C + 010-A 空 tools；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 008-PACKAGE / 010-C | **closed** |
| `02` modelTotalMs → 三界 | **out of scope**（不发明拆分） |
| `03` 两阶段 transport / dispatch | **out of scope** |
| `04` 007 / 008 / 04-011 / 03-010 / FX-015 | **out of scope** |

## 1. 功能与目标

008 §4.6 第 5 步：structured mode + empty Tool policy + exact 三 timeout。

- extra-key：`FUNCTION_NOT_EXECUTABLE`，classify=0
- 合法三整数：`tools=[]`，`toolChoice="none"`，`parallelToolCalls=false`
- 非法 timeout：007 映射 `MODEL_INPUT_INVALID`
- 禁止键含 `callback` / `Date` / `execute`
- 不 import `session/application` / `model/domain`

### 1.1 非目标

发明 connect/idle/total；改 010-C；dispatch；008 整页。

## 2. 必要背景与系统边界

ITEM-05 独占 `function/**` 与 `test/item-05/**`。`timeouts.classifyModelCallTimeouts` 注入。无 `Date`。

## 3. 架构位置与调用链

```text
createProductFunctionRunPromptPolicy({ timeouts })
mint({ structuredMode, connectMs, idleMs, totalMs })
→ timeouts.classifyModelCallTimeouts
→ { schemaVersion:1, structuredMode, connectTimeoutMs, idleTimeoutMs, totalTimeoutMs,
    tools:[], toolChoice:"none", parallelToolCalls:false }
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-PACKAGE.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-POLICY.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/function/application/run-product-function-prompt-policy.ts
packages/sdk/test/item-05/run-product-function-prompt-policy.test.ts
```

禁止改 010-C / 008-PACKAGE 产品文件。数字字面不得下划线。

factory `{timeouts}`。`structuredMode` 只接受 009-B 三 variant 字面。

## 5. Contract

### CTR-ITEM-05-093

**Surface：** `packages/sdk/src/function/application/run-product-function-prompt-policy.ts#createProductFunctionRunPromptPolicy`。无 public export。

**输入 / 输出：** 四键 → closed policy。

**稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；非法 timeout 走 007 映射。

**Mock / 消费方：** 组合测试。后继 dispatch。

**版本：** `1`。发明 timeout 拆分 / dispatch / 008 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host / Provider。N/A：secret。

## 7. 验收

合法三整数 + `json` → 空 tools policy。extra-key 零 classify。非法 timeout 映射且不产出 policy。008-PACKAGE 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/run-product-function-prompt-policy.test.ts packages/sdk/test/item-05/run-product-function-prompt-package.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

classify 失败不 invent default。不自动 dispatch。

## 9. 开工顺序

页首已 `ready / done`。007 / 008 / 04-011 / 03-010 整页保持 blocked。
