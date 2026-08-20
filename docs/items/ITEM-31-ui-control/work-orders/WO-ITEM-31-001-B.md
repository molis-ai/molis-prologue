# WO-ITEM-31-001-B UI-control action-kind domain（pointer|key|text|navigate|wait，无 Host）

> 本页是 ACT-ITEM-31-001 的 **001-B** 唯一开工入口。实现者只读本页、CTR-ITEM-31-008、以及 `UiAction.kind` 五字面。不得从 001 整页 observe、adapter、Host、wait condition 或 001-A 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-31` / `ACT-ITEM-31-001` 切片 `31-001-B` / `CTR-ITEM-31-008` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | 纯 Domain `classifyUiActionKindV1`：闭集 `{ kind }`。**不覆盖** point、url、wait condition、adapter、Host |
| 已完成前置 | `WO-ITEM-31-001-A` `done/accepted`。本刀不调用它 |
| 直接后继 | [`WO-ITEM-31-001-TEXT`](./WO-ITEM-31-001-TEXT.md) / [`WO-ITEM-31-001-KEY`](./WO-ITEM-31-001-KEY.md) / [`WO-ITEM-31-001-POINTER`](./WO-ITEM-31-001-POINTER.md) / [`WO-ITEM-31-001-NAVIGATE`](./WO-ITEM-31-001-NAVIGATE.md) 领取 text/key/pointer/navigate 变体。001 整页仍 blocked。不得把 31-001 / 10-002 / 12-005 / 13-004 / 08-004 标 ready |
| 迁移分类 | `全新实现` action kind 分类；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` `UiAction.kind = pointer \| key \| text \| navigate \| wait` | **closed**（本页收窄到 `UI_ACTION_INVALID`） |
| `02` point / button / url / wait condition / timeout | **out of scope** |
| `03` observe / adapter / Host / fingerprint | **out of scope** |
| `04` 31-001 / 10-002 / 12-005 / 13-004 / 08-004 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 10/10；001-A 回归 9/9；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。001 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 wait condition / 坐标 / URL / adapter / Host。不得把 001 / 10-002 / 12-005 / 13-004 / 08-004 整页标 ready。未知字面一律 `UI_ACTION_INVALID`，不发明 `UI_ACTION_KIND_INVALID`，不发 `UI_ACTION_UNSUPPORTED` / `UI_CONTROL_UNAVAILABLE`。

## 1. 功能与目标

给 UI-control action 一条同步 Domain 分类：closed `{ kind }` → 冻结字面或稳定错误。不读 Host，不算 digest，不读 Date。

合同已写死：`pointer|key|text|navigate|wait`。

- `kind` 必须是这五字面之一
- extra-key / 缺字段 / 非 string / 空串 / 未知字面 / 禁止键 `point` / `button` / `key` / `modifiers` / `textResourceRef` / `url` / `condition` / `timeoutMs` / `fingerprint` / `callback` / `execute` / `grant` / `targetRef` → `UI_ACTION_INVALID`

本切片不发 `UI_ACTION_UNSUPPORTED` / `UI_CONTROL_UNAVAILABLE`。不发明 `UI_ACTION_KIND_INVALID`。不做 target kind。

成功 `{ status:"ok", value:{ kind } }`，递归 freeze。

### 1.1 非目标

wait condition；坐标 / URL；001-A observation；adapter / Host；public facade。

## 2. 必要背景与系统边界

`UiAction` 已写死五 discriminant。`UI_ACTION_INVALID` 已在 CTR-ITEM-31-001 目录。`UI_ACTION_UNSUPPORTED` 留给后继「合法 kind、本端不能做」。本刀只分类单字面。

ITEM-31 独占 `packages/sdk/src/ui-control/**` 与 `packages/sdk/test/item-31/**`。本刀产品代码只落在该 allowlist。

## 3. 架构位置与调用链

```text
classifyUiActionKindV1({ kind })
→ decode 闭集
→ pointer|key|text|navigate|wait
→ frozen { kind } 或 UI_ACTION_INVALID
```

无 I/O、无 Promise、无 `Date`。不 import observation-kind / ITEM-14。

### 3.1 只读 accepted source

`UiAction.kind`；CTR-ITEM-31-001。禁止发明 `UI_ACTION_KIND_INVALID`。禁止占用 `FX-ITEM-31-001`～`007`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-31-ui-control/contract.md
docs/items/ITEM-31-ui-control/behavior.md
docs/items/ITEM-31-ui-control/README.md
docs/items/ITEM-31-ui-control/work-orders/WO-ITEM-31-001.md
docs/items/ITEM-31-ui-control/work-orders/WO-ITEM-31-001-B.md
packages/sdk/src/ui-control/domain/action-kind.ts
packages/sdk/test/item-31/fixtures/action-kind.v1.json
packages/sdk/test/item-31/p0/action-kind.test.ts
```

禁止改 001 整页页首为 ready；禁止改 08/10/12/13/35 产品文件；禁止改 001-A 产品文件。

root 闭集：`kind`。

## 5. Contract

### CTR-ITEM-31-008

**Surface：** `packages/sdk/src/ui-control/domain/action-kind.ts#classifyUiActionKindV1`。无 public export。

**输入 / 输出：** closed `{ kind }` → frozen `{ kind }` 或 `{ status:"error", code }`。

**稳定错误：** `UI_ACTION_INVALID`。本切片不发 `UI_ACTION_UNSUPPORTED`。

**Mock / 消费方：** focused `FX-ITEM-31-008`。后继 001 prepareAction。Memory ≠ Host。

**版本：** `1`。把 wait condition / adapter / 001 整页放进本切片，或把 31-001 / 10-002 / 08-004 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock。无 `Date`。不做 observe。

## 7. 验收

`action-kind.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-31-008",contractVersion:1,cases:[...]}`。至少：`pointer` 合法、`key` 合法、`text` 合法、`navigate` 合法、`wait` 合法、未知字面非法、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-31/p0/action-kind.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-31/p0/observation-kind.test.ts
git diff --check -- packages/sdk/src/ui-control/domain/action-kind.ts packages/sdk/test/item-31/fixtures/action-kind.v1.json packages/sdk/test/item-31/p0/action-kind.test.ts
```

DoD：仅本切片；wait condition/adapter=0；001 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 wait condition / URL / 坐标，或把 31-001 / 10-002 / 08-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 001 页首。
