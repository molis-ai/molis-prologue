# WO-ITEM-05-008-BUILD Product Function PromptBuilder 一次调用

> 本页是 ACT-ITEM-05-008 的 **008-BUILD** 唯一开工入口。实现者只读本页、CTR-ITEM-05-087、已验收 008-FENCE / 008-ENCODE。这是一份可独立观察的编排切片：`builder_invocation_fenced` 上对注入的 builder **至多调用一次**；无 durable prompt 的新实例不得重调。不得把 007 / 008 / 04-011 整页标 ready，不得占用 `FX-ITEM-05-015`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-008` 切片 `05-008-BUILD` / `CTR-ITEM-05-087` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createProductFunctionRunPromptBuild`：inspect fenced → 一次 `builder.build`。**不覆盖** codec 发明、dispatch、008 整页 |
| 已完成前置 | `WO-ITEM-05-008-FENCE` / `008-ENCODE` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-008-ASSEMBLE`](./WO-ITEM-05-008-ASSEMBLE.md)。007 / 008 / 04-011 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 008-FENCE inspect + process-local at-most-once；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 008-FENCE | **closed** |
| `02` 008-ENCODE | **closed**（本页只产 messages，不写正文） |
| `03` builder purity / 008 整页 | **out of scope**（无 prompt fact 的新实例 reconcile，不重调） |
| `04` 007 / 008 / 04-011 / FX-015 | **out of scope** |

## 1. 功能与目标

008 §4.6：fence 后 callback 最多一次；崩溃且无 prompt fact 则 reconcile，绝不重调。

- extra-key：`FUNCTION_NOT_EXECUTABLE`，build=0
- 同 factory 首次 fenced：`builder.build` 一次，返回 `{messages}`
- 同 factory 再调：返回缓存，build=0
- 新 factory、fenced、无 prompt：`RECONCILIATION_REQUIRED`，build=0
- 已 `prompt_persisted`：不调 builder
- 禁止键含 `callback` / `execute` / `Date`
- 不 import `session/application` / `model/domain`

### 1.1 非目标

发明 builder context；改 004-AF；008 整页 dispatch。

## 2. 必要背景与系统边界

ITEM-05 独占 `function/**` 与 `test/item-05/**`。builder 由 composition 注入。process-local Map，不 persist。无 `Date`。

## 3. 架构位置与调用链

```text
createProductFunctionRunPromptBuild({ operation, builder })
invoke({ operationRef, expectedStage:"builder_invocation_fenced", context })
→ inspect run.stage
→ 首次：builder.build(context) → cache messages
→ 同实例再调：cache，build=0
→ 新实例且无 prompt：RECONCILIATION_REQUIRED
→ { schemaVersion:1, messages }
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-ENCODE.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-BUILD.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/function/application/run-product-function-prompt-build.ts
packages/sdk/test/item-05/run-product-function-prompt-build.test.ts
```

禁止改 004-AF / 008-ENCODE 产品文件。数字字面不得下划线。

factory `{operation,builder}`。`builder.build` 注入。context 只转发，不发明键。

## 5. Contract

### CTR-ITEM-05-087

**Surface：** `packages/sdk/src/function/application/run-product-function-prompt-build.ts#createProductFunctionRunPromptBuild`。无 public export。

**输入 / 输出：** 三键 → `{schemaVersion:1,messages}`。

**稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；新实例无 prompt `RECONCILIATION_REQUIRED`。

**Mock / 消费方：** 组合测试。后继 ENCODE。

**版本：** `1`。自动重调 / persist lease / 008 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。builder 输出当 untrusted messages。

## 7. 验收

fence 后首次 build=1；再调 build=0 且 messages 相同；新 factory 不重调。extra-key 零 build。008-ENCODE / 008-FENCE 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/run-product-function-prompt-build.test.ts packages/sdk/test/item-05/run-product-function-prompt-encode.test.ts packages/sdk/test/item-05/run-product-function-fence.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

无 prompt 的新实例不重调。不自动 ENCODE。

## 9. 开工顺序

页首已 `ready / done`。007 / 008 / 04-011 整页保持 blocked。
