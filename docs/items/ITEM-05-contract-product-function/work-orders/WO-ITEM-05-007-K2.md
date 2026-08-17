# WO-ITEM-05-007-K2 Prepared-core bytes（§4.7，无 binding / Port）

> 本页是 ACT-ITEM-05-007 的 **007-K2** 唯一开工入口。实现者只读本页、CTR-ITEM-05-044、已验收 007-K / 007-E2。不得改 007-K digest 返回形状，不得从 callContext、descriptor encoder 或 007 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-007` 切片 `05-007-K2` / `CTR-ITEM-05-044` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | 纯 Domain `encodeProductFunctionPreparedCoreV1`：007-K 同十九必选键 + 可选 validator bytes → `{ preparedCoreBytes, preparedFingerprint }`。**不覆盖** 改 007-K 只返回 fingerprint、`bindingDigest`、Ports、007 整页 |
| 已完成前置 | `WO-ITEM-05-007-K` / `WO-ITEM-05-007-E2` `done/accepted` |
| 直接后继 | 独立切片 [`WO-ITEM-05-007-L2`](./WO-ITEM-05-007-L2.md) 装配 binding digest。binding persist / 007 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `全新实现` 已冻结公式；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 007-K core + fingerprint | **closed**（本页导出已有 core，不重发明 SHA） |
| `02` 007-E2 receipt canonical bytes | **closed**（007-K 仍吃预编码 bytes） |
| `03` `bindingDigest` / Ports / descriptor encoder | **out of scope** |
| `04` 05-007 / 04-011 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 5/5；007-K 回归 7/7；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 整页仍 `incomplete/blocked`。`FX-ITEM-05-015` 未占用。

**已完成。** 不得把 007 整页标 ready。不改 007-K digest 返回。不装配 `bindingDigest`。

## 1. 功能与目标

007-L 要 `preparedCoreBytes`。007-K 已按 §4.7 组 core 并 `SHA256(tag || FRAME(core))`，但成功**禁止**返回 `preparedCoreBytes`。

本刀补：同闭集 → 冻结 `{ preparedCoreBytes, preparedFingerprint }`。`preparedCoreBytes` 是 fresh `Uint8Array`（hard max `65536`，append 下一 FRAME 前拒绝）。007-K digest 函数仍只返回 fingerprint。

### 1.1 非目标

改 007-K public 返回；`bindingDigest`；descriptor encoder；Ports；007 整页。

## 2. 必要背景与系统边界

ITEM-05 独占 `packages/sdk/src/function/**` 与 `packages/sdk/test/item-05/**`。无 I/O、无 Promise、无 `Date`。

## 3. 架构位置与调用链

```text
encodeProductFunctionPreparedCoreV1(007-K 同键)
→ 007-K 同一 decode + core + 65536 闸 + fingerprint
→ { preparedCoreBytes, preparedFingerprint }
```

### 3.1 只读 accepted source

007-K；007 §4.7。禁止占用 `FX-ITEM-05-001`～`046`（含 `015`）。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-K.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-K2.md
packages/sdk/src/function/domain/prepare-core.ts
packages/sdk/test/fixtures/item-05/prepare-core-bytes.v1.json
packages/sdk/test/item-05/prepare-core-bytes.test.ts
```

禁止改 007 整页页首。禁止改 kernel。禁止发明新 tag。数字字面不得使用下划线。源码不得出现 `ADMIN_INPUT_INVALID`。

闭集同 007-K。非法只发 `FUNCTION_PREPARE_INPUT_INVALID`。

## 5. Contract

### CTR-ITEM-05-044

**Surface：** `packages/sdk/src/function/domain/prepare-core.ts#encodeProductFunctionPreparedCoreV1`。无 public export。

**输入 / 输出：** 007-K 同键 → `{ status:"ok", value:{ preparedCoreBytes, preparedFingerprint } }` 或 `{ status:"error", code }`。

**稳定错误：** `FUNCTION_PREPARE_INPUT_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-05-047`。后继 007-L 消费方装配。

**版本：** `1`。改 007-K 返回 / `bindingDigest` / 007 整页进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。无 I/O。N/A：Host secret。

## 7. 验收

`prepare-core-bytes.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-05-047",contractVersion:1,cases:[...]}`。至少：extra-key。live：合法输入的 fingerprint 等于 007-K；`preparedCoreBytes.byteLength <= 65536`；007-K 回归仍只返回 fingerprint。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/prepare-core-bytes.test.ts packages/sdk/test/item-05/prepare-core.test.ts
git diff --check -- packages/sdk/src/function/domain/prepare-core.ts packages/sdk/test/fixtures/item-05/prepare-core-bytes.v1.json packages/sdk/test/item-05/prepare-core-bytes.test.ts
```

DoD：仅本切片；007 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要改 007-K 返回、装配 `bindingDigest`、或把 007 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 加 encode + focused。
3. 跑 §7。
