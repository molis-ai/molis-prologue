# WO-ITEM-05-007-M Prepare public-error policy domain（§5.3 表，无 source 映射）

> 本页是 ACT-ITEM-05-007 的 **007-M** 唯一开工入口。实现者只读本页、CTR-ITEM-05-030、以及 007 §5.3 已写死的 public code → retry/recovery 表。不得从 source→public 映射、callContext 或 007 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-007` 切片 `05-007-M` / `CTR-ITEM-05-030` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | 纯 Domain `classifyProductFunctionPrepareErrorPolicyV1`：闭集 `{ publicCode }` → `{ retry, recovery }`。十一字面。**不覆盖** source→public 映射、Ports、007 整页 |
| 已完成前置 | `WO-ITEM-05-007-F` / `007-L` `done/accepted`。本刀不改它们的产品文件 |
| 直接后继 | 05-007 整页仍 blocked。不得把它或 008 / 04-011 / 06-008 标 ready |
| 迁移分类 | `全新实现` 已冻结政策表；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 007 §5.3 policy 表 | **closed**（本页按已写死十一 code / retry / recovery 收口） |
| `02` source→public 映射 / 第5.2节 precedence | **out of scope** |
| `03` safe factory / Ports / Host | **out of scope** |
| `04` 05-007 / 10-002 / 08-004 / 07-009 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 16/16；007-F 回归 6/6；007-L 回归 6/6；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 整页仍 `incomplete/blocked`。`FX-ITEM-05-015` 未占用。

**已完成。** 不得实现 source→public 映射 / Ports / Host。不得把 007 整页标 ready。非法输入只发 `FUNCTION_PREPARE_INPUT_INVALID`。源码不得出现 `ADMIN_INPUT_INVALID`。

## 1. 功能与目标

给 prepare public error 一条同步 Domain 政策分类：closed `{ publicCode }` → 冻结 `{ retry, recovery }` 或稳定错误。

007 §5.3 已写死：

| publicCode | retry | recovery |
|---|---|---|
| `FUNCTION_NOT_FOUND` | `never` | `refresh_ref` |
| `FUNCTION_INPUT_INVALID` | `never` | `fix_input` |
| `FUNCTION_REVISION_UNAVAILABLE` | `never` | `refresh_ref` |
| `FUNCTION_NOT_EXECUTABLE` | `never` | `refresh_ref` |
| `MODEL_RESOLUTION_FAILED` | `new_operation` | `refresh_ref` |
| `IDEMPOTENCY_CONFLICT` | `never` | `fix_input` |
| `FUNCTION_TIMEOUT` | `new_operation` | `retry_as_new` |
| `FUNCTION_CANCELLED` | `new_operation` | `retry_as_new` |
| `FUNCTION_PREPARE_UNAVAILABLE` | `never` | `reconcile` |
| `RECONCILIATION_REQUIRED` | `never` | `reconcile` |
| `CONTRACT_MISMATCH` | `never` | `contract_review` |

未知字面 / extra-key / 缺字段 / 禁止键 → `FUNCTION_PREPARE_INPUT_INVALID`。

### 1.1 非目标

source→public 映射；safe factory；Ports；007 整页。

## 2. 必要背景与系统边界

007 整页仍 blocked。§5.3 policy 只依赖已写死十一字面，不依赖 freeze/model source owner。ITEM-05 独占 `packages/sdk/src/function/**` 与 `packages/sdk/test/item-05/**`。无 I/O、无 Promise、无 `Date`。

## 3. 架构位置与调用链

```text
classifyProductFunctionPrepareErrorPolicyV1({ publicCode })
→ closed decode
→ 十一字面表
→ frozen { retry, recovery } 或 FUNCTION_PREPARE_INPUT_INVALID
```

### 3.1 只读 accepted source

007 §5.3 policy 表。禁止发明新 code / retry / recovery。禁止占用 `FX-ITEM-05-015`。禁止占用 `FX-ITEM-05-001`～`032`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-M.md
packages/sdk/src/function/domain/prepare-error-policy.ts
packages/sdk/test/fixtures/item-05/prepare-error-policy.v1.json
packages/sdk/test/item-05/prepare-error-policy.test.ts
```

禁止改 007 整页页首；禁止改 007-A～L 产品文件。

闭集：`publicCode`。禁止键：`sourceCode`、`message`、`cause`、`callback`、`execute`、`input`。

数字字面不得使用下划线。

## 5. Contract

### CTR-ITEM-05-030

**Surface：** `packages/sdk/src/function/domain/prepare-error-policy.ts#classifyProductFunctionPrepareErrorPolicyV1`。无 public export。

**输入 / 输出：** closed `{ publicCode }` → frozen `{ retry, recovery }`。

**稳定错误：** `FUNCTION_PREPARE_INPUT_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-05-033`。后继 007 source 映射 / 007 整页。

**版本：** `1`。source 映射 / Ports / 007 整页进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。N/A：Host secret。无 I/O。无 `Date`。

## 7. 验收

`prepare-error-policy.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-05-033",contractVersion:1,cases:[...]}`。至少：extra-key、未知字面。live：十一字面各得表中 retry/recovery。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/prepare-error-policy.test.ts
git diff --check -- packages/sdk/src/function/domain/prepare-error-policy.ts packages/sdk/test/fixtures/item-05/prepare-error-policy.v1.json packages/sdk/test/item-05/prepare-error-policy.test.ts
```

DoD：仅本切片；007 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 source→public 映射、或把 007 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 加 Domain classify + focused test。
3. 跑 §7。
