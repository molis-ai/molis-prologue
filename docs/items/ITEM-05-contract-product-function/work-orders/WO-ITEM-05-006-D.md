# WO-ITEM-05-006-D Retry-override domain（三字面，无 compiler）

> 本页是 ACT-ITEM-05-006 的 **006-D** 唯一开工入口。实现者只读本页、CTR-ITEM-05-017、以及 `retryOverrides` 元素三字面。不得从 006 compiler、010 retry patch 或 007 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-006` 切片 `05-006-D` / `CTR-ITEM-05-017` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | 纯 Domain `classifyFunctionRetryOverrideV1`：闭集 `{ override }`。**不覆盖** 数组、顺序、digest、007 整页 |
| 已完成前置 | `WO-ITEM-05-006` / `006-A` / `006-B` / `006-C` / `001-B` `done/accepted`。本刀不调用它们，也不改 `product-function.ts` |
| 直接后继 | 007 整页仍 blocked。不得把它标 ready |
| 迁移分类 | `全新实现` retry override 单 token 分类；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` `timeouts\|budget\|model_selection` 三字面 | **closed**（本页收窄到 `FUNCTION_RETRY_OVERRIDE_INVALID`） |
| `02` 数组 / 去重 / 固定顺序 | **out of scope**（006 compiler） |
| `03` 007 prepare / 010 retry patch | **out of scope** |
| `04` 12-005 / 07-009 / 10-002 / 08-004 | **out of scope** |

**最终验收：`ACCEPT`。** focused 8/8；001-B 回归 7/7；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 整页仍 `incomplete/blocked`。

**已完成。** 不得实现数组 / digest / Host。不得把 007 整页标 ready。未知字面（含 `modelSelection` / `timeout` / `retry` / `model-selection`）与 extra-key 只发 `FUNCTION_RETRY_OVERRIDE_INVALID`。

## 1. 功能与目标

给 Function definition `retryOverrides` 元素一条同步 Domain 分类：closed `{ override }` → 冻结字面或稳定错误。不读 Host，不算 digest，不读 Date。

合同已写死：

- `override ∈ timeouts | budget | model_selection`（下划线）
- 本切片把未知字面钉到已有码 `FUNCTION_RETRY_OVERRIDE_INVALID`，不发明新码，不发 `FUNCTION_RETRY_OVERRIDES_INVALID`（那是 010 复数 patch 码）
- 本切片不实现数组、去重、相对顺序或 definition digest
- `modelSelection` / `timeout` / `retry` / `model-selection` 非法

extra-key / 缺字段 / 未知字面 / 禁止键 `retryOverrides` / `digest` / `fingerprint` / `callback` / `execute` / `definition` / `definitionDigest` → `FUNCTION_RETRY_OVERRIDE_INVALID`。

成功 `{ status:"ok", value:{ override } }`，递归 freeze。

输入键钉 `{ override }`，避免撞 006 数组字段 `retryOverrides`。

### 1.1 非目标

006 compiler / Admin；010 retry patch；007 prepare；definition digest。

## 2. 必要背景与系统边界

`RETRY_OVERRIDES` 已写死三字面。`parseRetryOverrides` 是 006 字段闸 + 数组。本刀抽出独立单 token classify，不改 `product-function.ts`。

ITEM-05 独占 `packages/sdk/src/function/**` 与 `packages/sdk/test/item-05/**`。本刀产品代码只落在该 allowlist。

## 3. 架构位置与调用链

```text
classifyFunctionRetryOverrideV1({ override })
→ decode 闭集
→ timeouts|budget|model_selection
→ frozen { override } 或 FUNCTION_RETRY_OVERRIDE_INVALID
```

无 I/O、无 Promise、无 `Date`。不 import `product-function.ts` / `function-admin.ts` / application / Host。

### 3.1 只读 accepted source

`RETRY_OVERRIDES`；`FUNCTION_RETRY_OVERRIDE_INVALID`。禁止发明新码。禁止占用 `FX-ITEM-05-001`～`019`（含留给 blocked 007 的 `FX-ITEM-05-015`）。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-006.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-006-D.md
packages/sdk/src/function/domain/retry-override.ts
packages/sdk/test/fixtures/item-05/retry-override.v1.json
packages/sdk/test/item-05/retry-override.test.ts
```

禁止改 007 整页页首为 ready；禁止改 `product-function.ts` / 001-B 产品文件。

root 闭集：`override`。

## 5. Contract

### CTR-ITEM-05-017

**Surface：** `packages/sdk/src/function/domain/retry-override.ts#classifyFunctionRetryOverrideV1`。无 public export。

**输入 / 输出：** closed `{ override }` → frozen `{ override }` 或 `{ status:"error", code }`。

**稳定错误：** `FUNCTION_RETRY_OVERRIDE_INVALID`。本切片不发 Host 码，不发 `FUNCTION_RETRY_OVERRIDES_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-05-020`。后继 006 compiler。Memory ≠ Host。

**版本：** `1`。把数组 / digest / 007 整页放进本切片，或把 007 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock。无 `Date`。不写 persist。不实现 compiler。不编数组。

## 7. 验收

`retry-override.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-05-020",contractVersion:1,cases:[...]}`。至少：三字面各合法、未知字面非法（含 `modelSelection`）、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/retry-override.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/contract-direction.test.ts
git diff --check -- packages/sdk/src/function/domain/retry-override.ts packages/sdk/test/fixtures/item-05/retry-override.v1.json packages/sdk/test/item-05/retry-override.test.ts
```

DoD：仅本切片；compiler / Host=0；007 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 compiler / digest / Host，或把 007 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 007 整页页首。
