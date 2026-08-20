# WO-ITEM-31-001-C UI-control pointer-button domain（primary|secondary，无坐标 / Host）

> 本页是 ACT-ITEM-31-001 的 **001-C** 唯一开工入口。实现者只读本页、CTR-ITEM-31-009、以及 `UiAction` pointer 的 `button` 两字面。不得从 001 整页 observe、adapter、Host、坐标或 001-A/B 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-31` / `ACT-ITEM-31-001` 切片 `31-001-C` / `CTR-ITEM-31-009` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | 纯 Domain `classifyUiPointerButtonV1`：闭集 `{ button }`。**不覆盖** point、action kind、adapter、Host |
| 已完成前置 | `WO-ITEM-31-001-A` / `001-B` `done/accepted`。本刀不调用它们 |
| 直接后继 | [`WO-ITEM-31-001-POINTER`](./WO-ITEM-31-001-POINTER.md) 领取 pointer 变体。001 整页仍 blocked。不得把 31-001 / 10-002 / 12-005 / 13-004 / 08-004 标 ready |
| 迁移分类 | `全新实现` pointer button 分类；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` `button = primary \| secondary` | **closed**（本页收窄到 `UI_ACTION_INVALID`） |
| `02` point / 坐标 / wait condition / url | **out of scope** |
| `03` 001-A/B / adapter / Host / fingerprint | **out of scope** |
| `04` 31-001 / 10-002 / 12-005 / 13-004 / 08-004 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 7/7；001-B 回归 10/10；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。001 整页仍 `incomplete/blocked`。

**已完成。** 不得实现坐标 / adapter / Host。不得把 001 / 10-002 / 12-005 / 13-004 / 08-004 整页标 ready。未知字面一律 `UI_ACTION_INVALID`，不发明 `UI_BUTTON_INVALID`，不发 `UI_ACTION_UNSUPPORTED`。

## 1. 功能与目标

给 UI-control pointer 一条同步 Domain 分类：closed `{ button }` → 冻结字面或稳定错误。不读 Host，不算 digest，不读 Date。

合同已写死：`primary|secondary`。

- `button` 必须是这两字面之一
- extra-key / 缺字段 / 非 string / 空串 / 未知字面 / 禁止键 `point` / `kind` / `x` / `y` / `fingerprint` / `callback` / `execute` / `grant` / `targetRef` / `url` → `UI_ACTION_INVALID`

本切片不发 `UI_ACTION_UNSUPPORTED` / `UI_CONTROL_UNAVAILABLE`。不发明 `UI_BUTTON_INVALID`。不做 action kind / target kind。

成功 `{ status:"ok", value:{ button } }`，递归 freeze。

### 1.1 非目标

坐标 / point；001-A/B；adapter / Host；public facade。

## 2. 必要背景与系统边界

`UiAction` pointer 已写死 `button: "primary" | "secondary"`。`UI_ACTION_INVALID` 已由 001-B 使用。坐标仍归 001 整页。

ITEM-31 独占 `packages/sdk/src/ui-control/**` 与 `packages/sdk/test/item-31/**`。本刀产品代码只落在该 allowlist。

## 3. 架构位置与调用链

```text
classifyUiPointerButtonV1({ button })
→ decode 闭集
→ primary|secondary
→ frozen { button } 或 UI_ACTION_INVALID
```

无 I/O、无 Promise、无 `Date`。不 import action-kind / observation-kind。

### 3.1 只读 accepted source

`UiAction` pointer `button`；CTR-ITEM-31-001。禁止发明 `UI_BUTTON_INVALID`。禁止占用 `FX-ITEM-31-001`～`008`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-31-ui-control/contract.md
docs/items/ITEM-31-ui-control/behavior.md
docs/items/ITEM-31-ui-control/README.md
docs/items/ITEM-31-ui-control/work-orders/WO-ITEM-31-001.md
docs/items/ITEM-31-ui-control/work-orders/WO-ITEM-31-001-C.md
packages/sdk/src/ui-control/domain/pointer-button.ts
packages/sdk/test/item-31/fixtures/pointer-button.v1.json
packages/sdk/test/item-31/p0/pointer-button.test.ts
```

禁止改 001 整页页首为 ready；禁止改 08/10/11/12/13 产品文件；禁止改 001-A/B 产品文件。

root 闭集：`button`。

## 5. Contract

### CTR-ITEM-31-009

**Surface：** `packages/sdk/src/ui-control/domain/pointer-button.ts#classifyUiPointerButtonV1`。无 public export。

**输入 / 输出：** closed `{ button }` → frozen `{ button }` 或 `{ status:"error", code }`。

**稳定错误：** `UI_ACTION_INVALID`。本切片不发 `UI_ACTION_UNSUPPORTED`。

**Mock / 消费方：** focused `FX-ITEM-31-009`。后继 001 prepareAction。Memory ≠ Host。

**版本：** `1`。把坐标 / adapter / 001 整页放进本切片，或把 31-001 / 10-002 / 08-004 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock。无 `Date`。不做 observe。

## 7. 验收

`pointer-button.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-31-009",contractVersion:1,cases:[...]}`。至少：`primary` 合法、`secondary` 合法、未知字面非法、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-31/p0/pointer-button.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-31/p0/action-kind.test.ts
git diff --check -- packages/sdk/src/ui-control/domain/pointer-button.ts packages/sdk/test/item-31/fixtures/pointer-button.v1.json packages/sdk/test/item-31/p0/pointer-button.test.ts
```

DoD：仅本切片；坐标/adapter=0；001 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要坐标 / wait condition / adapter，或把 31-001 / 10-002 / 08-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 001 页首。
