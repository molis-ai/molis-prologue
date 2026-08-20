# WO-ITEM-31-001-A UI-control observation-kind domain（dom|accessibility-tree|screenshot|window-metadata，无 Host）

> 本页是 ACT-ITEM-31-001 的 **001-A** 唯一开工入口。实现者只读本页、CTR-ITEM-31-007、以及 `UiObservationKind` 四字面。不得从 001 整页 observe、adapter、Host 或 fingerprint 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-31` / `ACT-ITEM-31-001` 切片 `31-001-A` / `CTR-ITEM-31-007` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | 纯 Domain `classifyUiObservationKindV1`：闭集 `{ kind }`。**不覆盖** observe、adapter、Host、fingerprint |
| 已完成前置 | 无产品代码前置。只读 CTR-ITEM-31-001 |
| 直接后继 | [`WO-ITEM-31-001-KINDS`](./WO-ITEM-31-001-KINDS.md) 领取 kinds 数组。001 整页仍 blocked。不得把 31-001 / 10-002 / 12-005 / 13-004 / 08-004 标 ready |
| 迁移分类 | `全新实现` observation kind 分类；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` `UiObservationKind = dom \| accessibility-tree \| screenshot \| window-metadata` | **closed**（本页收窄到 `UI_OBSERVATION_INVALID`） |
| `02` observe / adapter / Host I/O | **out of scope** |
| `03` fingerprint / bounds / abortSignal | **out of scope** |
| `04` 31-001 / 10-002 / 12-005 / 13-004 / 08-004 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 9/9；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。001 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 observe / adapter / Host。不得把 001 / 10-002 / 12-005 / 13-004 / 08-004 整页标 ready。未知字面一律 `UI_OBSERVATION_INVALID`，不发明 `UI_OBSERVATION_KIND_INVALID`，不发 `UI_CONTROL_UNAVAILABLE`。

## 1. 功能与目标

给 UI-control observation 一条同步 Domain 分类：closed `{ kind }` → 冻结字面或稳定错误。不读 Host，不算 digest，不读 Date。

合同已写死：`dom|accessibility-tree|screenshot|window-metadata`。

- `kind` 必须是这四字面之一
- extra-key / 缺字段 / 非 string / 空串 / 未知字面 / 禁止键 `targetRef` / `fingerprint` / `callback` / `execute` / `grant` / `abortSignal` / `bounds` / `screenshot` → `UI_OBSERVATION_INVALID`

本切片不发 `UI_CONTROL_UNAVAILABLE`。不发明 `UI_OBSERVATION_KIND_INVALID`。不做 target kind / action kind。

成功 `{ status:"ok", value:{ kind } }`，递归 freeze。

### 1.1 非目标

observe / adapter / Host；target kind；UiAction；fingerprint；public facade。

## 2. 必要背景与系统边界

CTR-ITEM-31-001 已写死 `UiObservationKind` 四字面，并把 `UI_OBSERVATION_INVALID` 列为稳定错误。observe / Host 仍归 001 整页。本刀只分类单字面。

ITEM-31 独占 `packages/sdk/src/ui-control/**` 与 `packages/sdk/test/item-31/**`。本刀产品代码只落在该 allowlist。

## 3. 架构位置与调用链

```text
classifyUiObservationKindV1({ kind })
→ decode 闭集
→ dom|accessibility-tree|screenshot|window-metadata
→ frozen { kind } 或 UI_OBSERVATION_INVALID
```

无 I/O、无 Promise、无 `Date`。不 import ITEM-14 / ITEM-12 / context-source。

### 3.1 只读 accepted source

`UiObservationKind`；CTR-ITEM-31-001。禁止发明 `UI_OBSERVATION_KIND_INVALID`。禁止占用 `FX-ITEM-31-001`～`006`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-31-ui-control/contract.md
docs/items/ITEM-31-ui-control/behavior.md
docs/items/ITEM-31-ui-control/README.md
docs/items/ITEM-31-ui-control/work-orders/WO-ITEM-31-001.md
docs/items/ITEM-31-ui-control/work-orders/WO-ITEM-31-001-A.md
packages/sdk/src/ui-control/domain/observation-kind.ts
packages/sdk/test/item-31/fixtures/observation-kind.v1.json
packages/sdk/test/item-31/p0/observation-kind.test.ts
```

禁止改 001 整页页首为 ready；禁止改 08/10/12/13/32 产品文件。

root 闭集：`kind`。

## 5. Contract

### CTR-ITEM-31-007

**Surface：** `packages/sdk/src/ui-control/domain/observation-kind.ts#classifyUiObservationKindV1`。无 public export。

**输入 / 输出：** closed `{ kind }` → frozen `{ kind }` 或 `{ status:"error", code }`。

**稳定错误：** `UI_OBSERVATION_INVALID`。本切片不发 `UI_CONTROL_UNAVAILABLE`。

**Mock / 消费方：** focused `FX-ITEM-31-007`。后继 001 observe。Memory ≠ Host。

**版本：** `1`。把 observe / adapter / 001 整页放进本切片，或把 31-001 / 10-002 / 08-004 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock、network。无 `Date`。不做 observe。

## 7. 验收

`observation-kind.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-31-007",contractVersion:1,cases:[...]}`。至少：`dom` 合法、`accessibility-tree` 合法、`screenshot` 合法、`window-metadata` 合法、未知字面非法、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-31/p0/observation-kind.test.ts
git diff --check -- packages/sdk/src/ui-control/domain/observation-kind.ts packages/sdk/test/item-31/fixtures/observation-kind.v1.json packages/sdk/test/item-31/p0/observation-kind.test.ts
```

DoD：仅本切片；observe/adapter=0；001 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 observe / adapter / Host / fingerprint，或把 31-001 / 10-002 / 08-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 001 页首。
