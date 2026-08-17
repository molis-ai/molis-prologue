# WO-ITEM-05-007-AJ BindingV1 claimed digests 闭集（无重算）

> 本页是 ACT-ITEM-05-007 的 **007-AJ** 唯一开工入口。实现者只读本页、CTR-ITEM-05-068、已验收 007-AI 与 007 §4.2 已写死字段。不得改 007-AI / 007-B / 007-K / 007-L，不得发明 digest 算法，不得从完整 BindingV1 或 007 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-007` 切片 `05-007-AJ` / `CTR-ITEM-05-068` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | 纯 Domain `verifyProductFunctionPreparationBindingClaimedDigestsV1`：007-AI 键 + `commandFingerprint` + `preparedFingerprint` + `bindingDigest` → 一次 007-AI，三串只验 `sha256:`+64 lowercase hex。**不覆盖** 重算 007-B/K/L、bundle entry、完整 BindingV1、007 整页 |
| 已完成前置 | `WO-ITEM-05-007-AI` `done/accepted` |
| 直接后继 | 独立切片 [`WO-ITEM-05-007-AK`](./WO-ITEM-05-007-AK.md) 已消费本页与 06-005-C 并 `done/accepted`。05-007 / 06-008 / 06-010 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 007-AI + 已写死 digest 语法；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 007-AI schemaVersion / bindingKind | **closed**（本页只调一次） |
| `02` BindingV1 三串 digest 语法 | **closed**（`sha256:` + 64 lowercase hex；不重算） |
| `03` 007-B/K/L 预像重算 | **out of scope**（禁止再切 K2+L 薄装配） |
| `04` Function/Contract bundle entry | **out of scope** |
| `05` 05-007 / 04-011 / 06-008 / 06-010 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 5/5；007-AI 回归 5/5；007-AH 回归 5/5；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 / 06-008 / 06-010 整页仍 blocked。`FX-ITEM-05-015` 未占用。

**已完成。** 不得把 007 / 06-008 / 06-010 整页标 ready。不改 007-AI / 007-B / 007-K / 007-L。不重算 digest。不实现完整 BindingV1 compiler。

本页不是 `compileProductFunctionPreparationBindingV1`。不得调用 `digestProductFunctionPrepareCommandV1` / `digestProductFunctionPreparedCoreV1` / `digestProductFunctionPreparationBindingV1`。

## 1. 功能与目标

BindingV1 已写死 `commandFingerprint`、`preparedFingerprint`、`bindingDigest`。重算仍缺独立 encoder / 被 03-008 挡住。本刀只收这三串字段语法：

- 外层：007-AI 必选键 + 三串 digest；`outputSemanticValidator` 仍可缺
- 一次 007-AI（不含这三串）
- 三串各自匹配 `^sha256:[a-f0-9]{64}$`
- extra-key / 007-AI error / 非法 digest：`CONTRACT_MISMATCH`
- 成功返回冻结 AI value + 三串

### 1.1 非目标

改 007-AI；重算任何 digest；bundle entry；完整 BindingV1；007 整页。

## 2. 必要背景与系统边界

ITEM-05 独占 `packages/sdk/src/function/**` 与 `packages/sdk/test/item-05/**`。只调用 007-AI。无 I/O、无 Promise、无 `Date`。

## 3. 架构位置与调用链

```text
verifyProductFunctionPreparationBindingClaimedDigestsV1(AI键 + 三串)
→ 一次 007-AI(AI键)
→ 三串 digest 语法
→ frozen { AI value + 三串 }
```

### 3.1 只读 accepted source

007-AI；007 §4.2 字段名。禁止占用 `FX-ITEM-05-001`～`070`（含 `015`）。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-AI.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-AJ.md
packages/sdk/src/function/domain/prepare-binding-claimed-digests.ts
packages/sdk/test/fixtures/item-05/prepare-binding-claimed-digests.v1.json
packages/sdk/test/item-05/prepare-binding-claimed-digests.test.ts
```

禁止改 007 整页页首；禁止改 007-AI / 007-B / 007-K / 007-L。数字字面不得使用下划线。源码不得出现 `callContext`、`ADMIN_INPUT_INVALID`、`model-resolution-receipt`。

三串只做语法闸，不 FRAME/SHA。

## 5. Contract

### CTR-ITEM-05-068

**Surface：** `packages/sdk/src/function/domain/prepare-binding-claimed-digests.ts#verifyProductFunctionPreparationBindingClaimedDigestsV1`。无 public export。

**输入 / 输出：** 007-AI 键 + 三串 digest → `{ status:"ok", value:{ ...AI, commandFingerprint, preparedFingerprint, bindingDigest } }` 或 `{ status:"error", code:"CONTRACT_MISMATCH" }`。

**稳定错误：** `CONTRACT_MISMATCH`。

**Mock / 消费方：** focused `FX-ITEM-05-071`。后继 BindingV1 compiler。

**版本：** `1`。改 007-AI / 重算 digest / 完整 BindingV1 / 007 整页进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。007-AI 最多一次。无 `Date`。N/A：Host secret。

## 7. 验收

`prepare-binding-claimed-digests.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-05-071",contractVersion:1,cases:[...]}`。至少：extra-key。live：三串 frozen；extra-key / 非法 digest 为 `CONTRACT_MISMATCH`。007-AI 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/prepare-binding-claimed-digests.test.ts packages/sdk/test/item-05/prepare-binding-schema-kind.test.ts
git diff --check -- packages/sdk/src/function/domain/prepare-binding-claimed-digests.ts packages/sdk/test/fixtures/item-05/prepare-binding-claimed-digests.v1.json packages/sdk/test/item-05/prepare-binding-claimed-digests.test.ts
```

DoD：仅本切片；007 / 06-008 / 06-010 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要重算 digest、完整 BindingV1、或把 007 / 06-008 / 06-010 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 加 Domain + focused。
3. 跑 §7。
