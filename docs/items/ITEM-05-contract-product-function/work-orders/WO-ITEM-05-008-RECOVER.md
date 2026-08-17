# WO-ITEM-05-008-RECOVER Product Function prompt body 恢复

> 本页是 ACT-ITEM-05-008 的 **008-RECOVER** 唯一开工入口。实现者只读本页、CTR-ITEM-05-084、已验收 008-WRITE / 007-K。这是一份可独立观察的编排切片：`prompt_persisted` 之后只凭 Operation 读回同一正文，builder 恒 0。不得发明 codec，不得重调 PromptBuilder，不得把 007 / 008 / 04-011 整页标 ready，不得占用 `FX-ITEM-05-015`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-008` 切片 `05-008-RECOVER` / `CTR-ITEM-05-084` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createProductFunctionRunPromptRecover`：inspect `prompt_persisted` → 007-K recover/read。**不覆盖** codec parse、PromptBuilder、dispatch、008 整页 |
| 已完成前置 | `WO-ITEM-05-008-WRITE` / `007-K` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-008-PARSE`](./WO-ITEM-05-008-PARSE.md)。007 / 008 / 04-011 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 008-WRITE inspect + 007-K read；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 008-WRITE write+record | **closed** |
| `02` 007-K recover/read | **closed** |
| `03` codec / builder / dispatch | **out of scope** |
| `04` 007 / 008 / 04-011 / FX-015 | **out of scope** |

## 1. 功能与目标

正文提交后，重启只凭 Operation 取回同一 bytes：

- extra-key：`FUNCTION_NOT_EXECUTABLE`，read=0
- persisted 后 recover：bytes 与 write 相同，inspect 仍 `prompt_persisted`
- 未 persisted：`RECONCILIATION_REQUIRED`，read=0
- 禁止键含 `callback` / `builder` / `sourceHex`
- 不 import `session/application`

### 1.1 非目标

codec parse；调用 PromptBuilder；改 007-K / 008-WRITE；008 整页。

## 2. 必要背景与系统边界

ITEM-05 独占 `function/**` 与 `test/item-05/**`。operation / resource 由 composition 注入。无 `Date`。008 §4.6 `prompt_persisted` 的 read 半边；parse 仍归 ITEM-03。

## 3. 架构位置与调用链

```text
createProductFunctionRunPromptRecover({ operation, resource })
recover({ operationRef, sessionRef, attemptRef, expectedContentDigest })
→ inspect run.stage===prompt_persisted
→ resource.recoverPromptIntent / readPromptIntent
→ { stage, operationRef, attemptRef, prompt, bytes }
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-WRITE.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-RECOVER.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/function/application/run-product-function-prompt-recover.ts
packages/sdk/test/item-05/run-product-function-prompt-recover.test.ts
```

禁止改 007-K / 008-WRITE 产品文件；禁止占用 `FX-ITEM-05-015`。数字字面不得下划线。

factory `{operation,resource}` 须有 inspect、`recoverPromptIntent`、`readPromptIntent`。04 `{code}` 走已有 007 source 映射。返回 fresh `Uint8Array` copy。

## 5. Contract

### CTR-ITEM-05-084

**Surface：** `packages/sdk/src/function/application/run-product-function-prompt-recover.ts#createProductFunctionRunPromptRecover`。无 public export。

**输入 / 输出：** 四键 → `{stage:"prompt_persisted",operationRef,attemptRef,prompt,bytes}` 或 mapped error。`attemptRef` 必须是 write 当时的 produced-by Attempt（record 后 live revision 会 +1）。

**稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 persisted `RECONCILIATION_REQUIRED`。

**Mock / 消费方：** 组合测试。后继 codec parse。

**版本：** `1`。codec / 调用 builder / 008 整页进入本切片为 breaking。

## 6. 行为与边界

不调 callback，不 parse messages。N/A：Host secret。

## 7. 验收

008-WRITE 后 recover 同一 bytes。extra-key 零 read。未 persisted `RECONCILIATION_REQUIRED`。008-WRITE / 007-K 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/run-product-function-prompt-recover.test.ts packages/sdk/test/item-05/run-product-function-prompt-write.test.ts packages/sdk/test/item-04/prompt-intent-resource.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

04 抛错按映射返回。不自动 rewrite。不重调 builder。

## 9. 开工顺序

页首已 `ready / done`。007 / 008 / 04-011 整页保持 blocked。
