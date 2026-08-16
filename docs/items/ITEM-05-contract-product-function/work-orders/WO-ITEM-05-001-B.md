# WO-ITEM-05-001-B Contract-direction domain（input|output，无 compiler）

> 本页是 ACT-ITEM-05-001 的 **001-B** 唯一开工入口。实现者只读本页、CTR-ITEM-05-016、以及 `direction` 二字面。不得从 001 compiler、fingerprint 或 007 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-001` 切片 `05-001-B` / `CTR-ITEM-05-016` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | 纯 Domain `classifyContractDirectionV1`：闭集 `{ direction }`。**不覆盖** compiler、fingerprint、007 整页 |
| 已完成前置 | `WO-ITEM-05-001` / `001-A` `done/accepted`。本刀不调用它们，也不改 `contract.ts` |
| 直接后继 | 007 整页仍 blocked。不得把它标 ready |
| 迁移分类 | `全新实现` contract direction 分类；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` `direction` 二字面 | **closed**（本页收窄到 `CONTRACT_DIRECTION_INVALID`） |
| `02` compiler / fingerprint | **out of scope**（001） |
| `03` 007 prepare / run | **out of scope** |
| `04` 12-005 / 07-009 / 10-002 / 08-004 | **out of scope** |

**最终验收：`ACCEPT`。** focused 7/7；001 schema 回归 6/6；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 compiler / fingerprint / Host。不得把 007 整页标 ready。未知字面（含 `inout`）与 extra-key 只发 `CONTRACT_DIRECTION_INVALID`。

## 1. 功能与目标

给 Contract direction 一条同步 Domain 分类：closed `{ direction }` → 冻结字面或稳定错误。不读 Host，不算 digest，不读 Date。

合同已写死：

- `direction ∈ input | output`
- 本切片把未知字面钉到已有码 `CONTRACT_DIRECTION_INVALID`，不发明新码
- 本切片不实现 compiler 或 fingerprint
- `inout` / `both` / `in` 非法

extra-key / 缺字段 / 未知字面 / 禁止键 `schema` / `fingerprint` / `callback` / `execute` / `digest` / `id` / `dialect` / `limits` → `CONTRACT_DIRECTION_INVALID`。

成功 `{ status:"ok", value:{ direction } }`，递归 freeze。

### 1.1 非目标

001 compiler；001-A kernel move；007 prepare/run。

## 2. 必要背景与系统边界

Contract `direction` 已写死二字面。001 compiler 只把它当 definition 字段。本刀抽出独立 classify，不改 `contract.ts`。

ITEM-05 独占 `packages/sdk/src/function/**` 与 `packages/sdk/test/item-05/**`。本刀产品代码只落在该 allowlist。

## 3. 架构位置与调用链

```text
classifyContractDirectionV1({ direction })
→ decode 闭集
→ input|output
→ frozen { direction } 或 CONTRACT_DIRECTION_INVALID
```

无 I/O、无 Promise、无 `Date`。不 import `contract.ts` / application / Host。

### 3.1 只读 accepted source

`direction`；`CONTRACT_DIRECTION_INVALID`。禁止发明新码。禁止占用 `FX-ITEM-05-001`～`018`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-001.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-001-B.md
packages/sdk/src/function/domain/contract-direction.ts
packages/sdk/test/fixtures/item-05/contract-direction.v1.json
packages/sdk/test/item-05/contract-direction.test.ts
```

禁止改 007 整页页首为 ready；禁止改 `contract.ts` / 001 产品文件。

root 闭集：`direction`。

## 5. Contract

### CTR-ITEM-05-016

**Surface：** `packages/sdk/src/function/domain/contract-direction.ts#classifyContractDirectionV1`。无 public export。

**输入 / 输出：** closed `{ direction }` → frozen `{ direction }` 或 `{ status:"error", code }`。

**稳定错误：** `CONTRACT_DIRECTION_INVALID`。本切片不发 Host 码。

**Mock / 消费方：** focused `FX-ITEM-05-019`。后继 001 compiler。Memory ≠ Host。

**版本：** `1`。把 compiler / fingerprint / 007 整页放进本切片，或把 007 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock。无 `Date`。不写 persist。不实现 compiler。

## 7. 验收

`contract-direction.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-05-019",contractVersion:1,cases:[...]}`。至少：二字面各合法、未知字面非法（含 `inout`）、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/contract-direction.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/contract-schema.test.ts
git diff --check -- packages/sdk/src/function/domain/contract-direction.ts packages/sdk/test/fixtures/item-05/contract-direction.v1.json packages/sdk/test/item-05/contract-direction.test.ts
```

DoD：仅本切片；compiler / Host=0；007 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 compiler / fingerprint / Host，或把 007 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 007 整页页首。
