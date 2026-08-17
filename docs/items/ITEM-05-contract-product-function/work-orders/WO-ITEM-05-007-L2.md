# WO-ITEM-05-007-L2 Binding digest 装配（K2 + L，无 persist）

> 本页是 ACT-ITEM-05-007 的 **007-L2** 唯一开工入口。实现者只读本页、CTR-ITEM-05-045、已验收 007-K2 / 007-L / 007-B。不得改 007-K / 007-L 返回形状，不得 persist binding，不得从 callContext 或 007 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-007` 切片 `05-007-L2` / `CTR-ITEM-05-045` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | 纯 Domain `assembleProductFunctionPreparationBindingDigestV1`：007-K 同键 + `prepareCommandFingerprint` → 一次 007-K2 + 一次 007-L → `{ preparedCoreBytes, preparedFingerprint, bindingDigest }`。**不覆盖** 改 007-K/L 返回、完整 `BindingV1` 对象、Ports、007 整页 |
| 已完成前置 | `WO-ITEM-05-007-K2` / `WO-ITEM-05-007-L` / `WO-ITEM-05-007-B` `done/accepted` |
| 直接后继 | 独立切片 [`WO-ITEM-05-007-S2`](./WO-ITEM-05-007-S2.md) 用本页两 digest finalize。完整 binding / callContext / 007 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 已有 007-K2 + 007-L；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 007-K2 `preparedCoreBytes` | **closed** |
| `02` 007-L `bindingDigest` 三键 | **closed** |
| `03` 完整 `ProductFunctionPreparationBindingV1` / persist | **out of scope** |
| `04` `callContext` / live abort / 007 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 5/5；007-K2 回归 5/5；007-L 回归 6/6；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 整页仍 `incomplete/blocked`。`FX-ITEM-05-015` 未占用。

**已完成。** 不得把 007 整页标 ready。不改 007-K / 007-L 返回。不 persist。不装配完整 BindingV1。

## 1. 功能与目标

007-K2 已导出 core bytes。007-L 已按 §4.7 吃三键算 `bindingDigest`，但不组 19 键。004-P / 007-S 要的是两 digest。本刀把已写死的两段预像串成一次 Domain 调用。

- 闭集 = 007-K 十九必选 + `prepareCommandFingerprint` + 可选 `outputSemanticValidatorDescriptorCanonicalBytes`
- 先 `encodeProductFunctionPreparedCoreV1`（不含 command fingerprint）
- 再 `digestProductFunctionPreparationBindingV1({ prepareCommandFingerprint, preparedFingerprint, preparedCoreBytes })`
- 成功 → `{ preparedCoreBytes, preparedFingerprint, bindingDigest }`
- 任一段 error → `FUNCTION_PREPARE_INPUT_INVALID`，不再调下一段
- 不核对 `preparedFingerprint` 是否等于 core 的 007-K digest（007-L 已钉死不核对）
- 不改 007-K / 007-L 函数返回

### 1.1 非目标

完整 BindingV1 compiler；ITEM-04 persist；`callContext`；007 整页 Port。

## 2. 必要背景与系统边界

ITEM-05 独占 `packages/sdk/src/function/**` 与 `packages/sdk/test/item-05/**`。可 value-import 007-K2 / 007-L。无 I/O、无 Promise、无 `Date`。

## 3. 架构位置与调用链

```text
assembleProductFunctionPreparationBindingDigestV1(K 键 + prepareCommandFingerprint)
→ encodeProductFunctionPreparedCoreV1(K 键)
→ digestProductFunctionPreparationBindingV1(三键)
→ { preparedCoreBytes, preparedFingerprint, bindingDigest }
```

### 3.1 只读 accepted source

007-K2；007-L；007-B digest 形状。禁止占用 `FX-ITEM-05-001`～`047`（含 `015`）。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-K2.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-L.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-L2.md
packages/sdk/src/function/domain/prepare-binding-assemble.ts
packages/sdk/test/fixtures/item-05/prepare-binding-assemble.v1.json
packages/sdk/test/item-05/prepare-binding-assemble.test.ts
```

禁止改 007 整页页首。禁止改 `prepare-core.ts` / `prepare-binding.ts`。禁止 persist。数字字面不得使用下划线。源码不得出现 `ADMIN_INPUT_INVALID`。源码字符串不得出现 `callContext`。

闭集：007-K 十九必选 + `prepareCommandFingerprint`；可选 validator。禁止键：`binding`、`bindingDigest`、`owner`、`callback`、`execute`、`input`。`prepareCommandFingerprint` 必须是 `sha256:` + 64 lowercase hex，否则 K2=0。

`preparedCoreBytes` 是 fresh `Uint8Array`。wrapper 冻结。

## 5. Contract

### CTR-ITEM-05-045

**Surface：** `packages/sdk/src/function/domain/prepare-binding-assemble.ts#assembleProductFunctionPreparationBindingDigestV1`。无 public export。

**输入 / 输出：** 007-K 同键 + `prepareCommandFingerprint` → `{ status:"ok", value:{ preparedCoreBytes, preparedFingerprint, bindingDigest } }` 或 `{ status:"error", code }`。

**稳定错误：** `FUNCTION_PREPARE_INPUT_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-05-048`。后继 004-P / 007-S 两 digest。

**版本：** `1`。完整 BindingV1 / persist / callContext / 007 整页进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。K2 最多一次；L 最多一次。无 I/O。N/A：Host secret。

## 7. 验收

`prepare-binding-assemble.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-05-048",contractVersion:1,cases:[...]}`。至少：extra-key。live：合法输入的 `preparedFingerprint` 等于 007-K2；`bindingDigest` 等于对这组三键调 007-L；extra-key / 非法 command fingerprint 时 K2=0。007-K2 7/7、007-L 6/6 回归。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/prepare-binding-assemble.test.ts packages/sdk/test/item-05/prepare-core-bytes.test.ts packages/sdk/test/item-05/prepare-binding.test.ts
git diff --check -- packages/sdk/src/function/domain/prepare-binding-assemble.ts packages/sdk/test/fixtures/item-05/prepare-binding-assemble.v1.json packages/sdk/test/item-05/prepare-binding-assemble.test.ts
```

DoD：仅本切片；007 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要完整 BindingV1、persist、`callContext`、或把 007 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 加 assemble + focused。
3. 跑 §7。
