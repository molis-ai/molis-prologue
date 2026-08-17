# WO-ITEM-05-007-L Preparation binding digest domain（§4.7 预像，无 persist）

> 本页是 ACT-ITEM-05-007 的 **007-L** 唯一开工入口。实现者只读本页、CTR-ITEM-05-029、以及 007 §4.7 已写死的 `bindingDigest` 预像。不得从 callContext、binding persist 或 007 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-007` 切片 `05-007-L` / `CTR-ITEM-05-029` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | 纯 Domain `digestProductFunctionPreparationBindingV1`：闭集 `{ prepareCommandFingerprint, preparedFingerprint, preparedCoreBytes }` → `bindingDigest`。**不覆盖** binding persist、Ports、007 整页 |
| 已完成前置 | `WO-ITEM-05-007-K` / `007-B` `done/accepted`。本刀不改它们的产品文件 |
| 直接后继 | 独立切片 [`WO-ITEM-05-007-L2`](./WO-ITEM-05-007-L2.md) 用 K2 bytes 调本页。05-007 整页仍 blocked。不得把它或 008 / 04-011 / 06-008 标 ready |
| 迁移分类 | `全新实现` 已冻结预像；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 007 §4.7 bindingDigest 预像 | **closed**（本页按已写死 tag/FRAME/SHA/`product_function_v1` 收口） |
| `02` 007-K preparedFingerprint | **closed**（本页消费已有 digest + 已编码 core bytes，不重装配 19 键） |
| `03` ITEM-04 binding persist | **out of scope** |
| `04` callContext / Ports / 007 整页 | **out of scope** |
| `05` 05-007 / 10-002 / 08-004 / 07-009 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 6/6；007-K 回归 7/7；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 整页仍 `incomplete/blocked`。`FX-ITEM-05-015` 未占用。

**已完成。** 不得实现 binding persist / Ports / Host。不得把 007 整页标 ready。非法输入只发 `FUNCTION_PREPARE_INPUT_INVALID`。源码不得出现 `ADMIN_INPUT_INVALID`。

## 1. 功能与目标

给 preparation binding 一条同步 Domain 预像：closed 三键 → 冻结 `{ bindingDigest }` 或稳定错误。

007 §4.7 已写死：

```text
bindingDigest = SHA256(
  UTF8("prologue-product-function-preparation-binding-v1\0")
  || FRAME(UTF8("product_function_v1"))
  || FRAME(UTF8(prepareCommandFingerprint))
  || FRAME(UTF8(preparedFingerprint))
  || FRAME(preparedCoreBytes)
)
```

- `UTF8` 无 BOM；`FRAME` = 4-byte unsigned big-endian length + bytes；SHA 只调用 `sha256Digest`
- `product_function_v1` 是预像字面量，不是输入键
- 两 digest 已是 `sha256:` + 64 lowercase hex
- `preparedCoreBytes` 是已编码 `Uint8Array`（`Object.prototype.toString` 为 `[object Uint8Array]`），hard max `65536`
- 本页不重算 007-K core，不核对 `preparedFingerprint` 是否等于 core 的 007-K digest
- 不得 `Object.freeze` 带元素的 `Uint8Array`

用户结果：

- 合法：冻结 `{ bindingDigest }`
- extra-key / 缺字段 / 非法 digest / 非法 bytes / core 超 `65536`：`FUNCTION_PREPARE_INPUT_INVALID`

### 1.1 非目标

ITEM-04 binding persist；007-K 产品文件；Ports；callContext；007 整页。

## 2. 必要背景与系统边界

007 整页仍 blocked。§4.7 binding digest 只依赖已验收 SHA/FRAME 与已写死字面 kind。007-K 不返回 core bytes，故本页把 core 当已编码输入。

ITEM-05 独占 `packages/sdk/src/function/**` 与 `packages/sdk/test/item-05/**`。kernel helper 只读 import。无 I/O、无 Promise、无 `Date`。

## 3. 架构位置与调用链

```text
digestProductFunctionPreparationBindingV1({
  prepareCommandFingerprint, preparedFingerprint, preparedCoreBytes
})
→ closed decode
→ FRAME(UTF8("product_function_v1")) + 两 digest + core bytes
→ sha256Digest
→ frozen { bindingDigest } 或 FUNCTION_PREPARE_INPUT_INVALID
```

### 3.1 只读 accepted source

007 §4.7；`sha256Digest`；007-K FRAME 形状。禁止发明新 tag / 新码。禁止占用 `FX-ITEM-05-015`。禁止占用 `FX-ITEM-05-001`～`031`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-L.md
packages/sdk/src/function/domain/prepare-binding.ts
packages/sdk/test/fixtures/item-05/prepare-binding.v1.json
packages/sdk/test/item-05/prepare-binding.test.ts
```

禁止改 007 整页页首；禁止改 007-A～K 产品文件；禁止改 kernel。

闭集：`prepareCommandFingerprint`、`preparedFingerprint`、`preparedCoreBytes`。禁止键：`owner`、`callback`、`execute`、`input`、`preparedCore`、`binding`。

数字字面不得使用下划线。`65536` 写成十进制。

## 5. Contract

### CTR-ITEM-05-029

**Surface：** `packages/sdk/src/function/domain/prepare-binding.ts#digestProductFunctionPreparationBindingV1`。无 public export。

**输入 / 输出：** closed 三键 → frozen `{ bindingDigest }`。

**稳定错误：** `FUNCTION_PREPARE_INPUT_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-05-032`。后继 007 binding persist / 007 整页。

**版本：** `1`。binding persist / Ports / 007 整页进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。N/A：Host secret。无 I/O。无 `Date`。不返回 core bytes。

## 7. 验收

`prepare-binding.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-05-032",contractVersion:1,cases:[...]}`。至少：extra-key。live：合法 digest 稳定、core 超 `65536` 非法。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/prepare-binding.test.ts
git diff --check -- packages/sdk/src/function/domain/prepare-binding.ts packages/sdk/test/fixtures/item-05/prepare-binding.v1.json packages/sdk/test/item-05/prepare-binding.test.ts
```

DoD：仅本切片；007 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 binding persist、或把 007 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 加 Domain digest + focused test。
3. 跑 §7。
