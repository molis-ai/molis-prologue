# WO-ITEM-05-021 M2 Product Function production source

> M2 Function 模块唯一实现入口；消费已 accepted 的 Model 与 Session module sources，不直接装配 foreign repositories。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-021` / `CTR-ITEM-05-178` |
| 设计状态 | `ready` |
| 执行状态 | `blocked` |
| Milestone / 风险 / 完成等级 | `M2` / `A` / `内部完整、module source` |
| 前置 | `WO-ITEM-03-029`、`WO-ITEM-04-031` accepted |
| 后继 | `WO-ITEM-01-026` |
| 迁移分类 | `部分直接迁移 + 全新组装`；不新增 vendor copy |

## 1. 功能与目标

把 Product Function catalog/contract/schema/prompt/prepare/run shell 与 M2 Session、ModelCall source 接成一个 typed production use case：调用方给 function ref 与 typed input，成功得到经 frozen output contract 验证的值及 Operation/ResultResource/Usage refs。

非目标：不提供通用 prompt chat、不新增 Model Provider、Function planner 或 Agent；不修改 foreign owner 状态机、public package 或 composition root。

## 2. 必要背景与系统边界

ITEM-05 core 已完成 catalog、schema、builder、prepare 与 run shell 的 module consolidation，但历史微切片没有形成生产入口。本 WO 只把同一 Action 的现有原语收成一条可观察纵切。Function 是输入/输出 Contract owner；Session 是 lifecycle/resource owner；Model 是外部 inference owner。

## 3. 架构位置与调用链

```text
Function source.run(functionRef,input)
→ resolve frozen function version + validator + prompt builder
→ create/resume Session Operation/Attempt
→ persist canonical prompt intent/resource
→ Model source.call
→ recover output body by ResultResource ref
→ validate typed output
→ Function terminal receipt
```

## 4. 技术逻辑

Function/version/schema/builder/model resolution 在副作用前冻结并生成 fingerprint。输入校验失败为零 Operation/Model call。prepare 只执行一次，response loss 用原 idempotency key 与 existing Attempt 恢复。Model completed 后再按 frozen output schema 验证；验证失败使 Function failed，但不删除已确定的 Model Resource/Usage evidence。取消/timeout 在每个可取消边界检查；dispatch 后 unknown 不重跑。

## 5. Contract

`CTR-ITEM-05-178` / `BEH-ITEM-05-023`：

- 输入：`RunProductFunctionV1{functionRef,input,idempotencyKey,deadline,signal?}`，closed decode 后绑定 exact function revision 与 contract digest。
- 输出：`completed{value,operationRef,attemptRef,resultResourceRef,usageReceiptRef,functionReceiptDigest}` 或 `failed|cancelled|reconciliation_required` closed union。
- `value` 只在 output schema validation 成功后存在；大正文不嵌入 receipt/event。
- adapter 只消费 `M2SessionSourceV1` 与 `M2ModelCallSourceV1`，不得 deep import foreign Application。
- stable errors 保持 Function owner code；foreign errors closed map 且保留 safe cause ref。

## 6. 行为与边界

允许修改：

```text
packages/sdk/src/function/core/application/run-function.ts
packages/sdk/src/function/adapters/m2-function-source.ts
packages/sdk/src/function/public/m2-function-runtime.ts
packages/sdk/test/item-05/m2-function-production.test.ts
packages/sdk/test/item-05/m2-function-recovery.test.ts
docs/items/ITEM-05-contract-product-function/{README.md,plan.md,contract.md,behavior.md}
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-021.md
```

禁止修改 Model/Session owner、global composition、package/API、Agent/Tool。不得保留历史微步骤的第二 production orchestrator。

## 7. 验收

typed happy path、input/output invalid、missing version/builder/validator、deny、timeout、cancel、Provider failure、response loss、restart、same-key replay、different-input conflict、concurrent duplicate run。要求 focused/ITEM-05 full、strict、architecture/write-owner/API/docs、RC/clean truth与 fresh A 级 review。

## 8. 失败与恢复

pre-dispatch 可确定失败不调用 Model；post-dispatch unknown 返回 reconciliation。恢复从 Function frozen receipt、Session/Operation/Attempt 与 Model terminal refs join，不重建或替换 frozen function version。

## 9. 开工顺序

等待 03-029 与 04-031 accepted → 先绑定 ports/typed terminal → 跑 crash/replay → accepted 后交 01-026 集成。
