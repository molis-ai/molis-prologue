# WO-ITEM-18-001-B Character state domain（active|disabled|tombstoned，无 transition）

> 本页是 ACT-ITEM-18-001 的 **001-B** 唯一开工入口。实现者只读本页、CTR-ITEM-18-015、以及 `CharacterState` 三字面。不得从 001 整页 draft/binding、001-A limit 或 fingerprint 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-18` / `ACT-ITEM-18-001` 切片 `18-001-B` / `CTR-ITEM-18-015` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | 纯 Domain `classifyCharacterStateV1`：闭集 `{ state }`。**不覆盖** active→disabled→tombstoned 转移、draft、binding |
| 已完成前置 | `WO-ITEM-18-001-A` `done/accepted`。本刀不调用它 |
| 直接后继 | leftover CharacterSnapshot 核心信封已由 [`WO-ITEM-18-001-SNAP`](./WO-ITEM-18-001-SNAP.md) `done/accepted` 领取。leftover integrityFingerprint / binding 数组 / createdAt 仍开。001 整页仍 blocked。不得把 18-001 / 10-002 / 08-004 标 ready |
| 迁移分类 | `全新实现` CharacterState 分类；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` `CharacterState = active \| disabled \| tombstoned` | **closed**（本页收窄到 `CHARACTER_INPUT_INVALID`） |
| `02` `active→disabled→tombstoned` 转移表 | **out of scope** |
| `03` 001 整页 draft / binding / fingerprint | **out of scope** |
| `04` 10-002 / 08-004 / 18-001 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 8/8；001-A 回归 7/7；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。001 整页仍 `incomplete/blocked`。

**已完成。** 不得实现转移表 / draft / binding / fingerprint。不得把 001 / 10-002 / 08-004 整页标 ready。未知字面一律 `CHARACTER_INPUT_INVALID`，不发明 `CHARACTER_STATE_INVALID`，不发 `CHARACTER_DISABLED`。

## 1. 功能与目标

给 Character 一条同步 Domain 分类：closed `{ state }` → 冻结字面量或稳定错误。不写 persist，不算 digest，不读 Date。

合同已写死：

- `state ∈ active | disabled | tombstoned`
- 本切片把未知字面钉到已有码 `CHARACTER_INPUT_INVALID`，不发明 `CHARACTER_STATE_INVALID`
- 本切片不发 `CHARACTER_DISABLED`（那是对 disabled Character 发起新 Run 的 policy 码）

extra-key / 缺字段 / 未知字面 / 禁止键 `fingerprint` / `callback` / `execute` / `grant` / `latest` / `draft` / `bindings` / `cursor` → `CHARACTER_INPUT_INVALID`。

成功 `{ status:"ok", value:{ state } }`，递归 freeze。

### 1.1 非目标

active/disabled/tombstoned 转移；001-A limit；draft / binding；fingerprint；public facade。

## 2. 必要背景与系统边界

`CharacterState` 已写死三字面。CTR-ITEM-18-023 已裁定 public delete 边是 `active → tombstoned`，`disabled` 不是该边中间态。disable 边仍归 001 整页。本刀只分类字面量。

## 3. 架构位置与调用链

```text
classifyCharacterStateV1({ state })
→ decode 闭集
→ active | disabled | tombstoned
→ frozen { state } 或 CHARACTER_INPUT_INVALID
```

无 I/O、无 Promise、无 `Date`。不 import list-limit。

### 3.1 只读 accepted source

`CharacterState`；CTR-ITEM-18-007。禁止发明 `CHARACTER_STATE_INVALID`。禁止占用 `FX-ITEM-18-001`～`009`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-18-character/contract.md
docs/items/ITEM-18-character/behavior.md
docs/items/ITEM-18-character/README.md
docs/items/ITEM-18-character/work-orders/WO-ITEM-18-001.md
docs/items/ITEM-18-character/work-orders/WO-ITEM-18-001-B.md
packages/sdk/src/character/domain/character-state.ts
packages/sdk/test/fixtures/item-18/character-state.v1.json
packages/sdk/test/item-18/p0/character-state.test.ts
```

禁止改 001 整页页首为 ready；禁止改 08/10/12/13 产品文件；禁止改 001-A 产品文件。

root 闭集：`state`。

## 5. Contract

### CTR-ITEM-18-015

**Surface：** `packages/sdk/src/character/domain/character-state.ts#classifyCharacterStateV1`。无 public export。

**输入 / 输出：** closed `{ state }` → frozen `{ state }` 或 `{ status:"error", code }`。

**稳定错误：** `CHARACTER_INPUT_INVALID`。本切片不发 `CHARACTER_DISABLED` / `CHARACTER_NOT_FOUND`。

**Mock / 消费方：** focused `FX-ITEM-18-010`。后继 001 persist。Memory ≠ Host。

**版本：** `1`。把转移表 / fingerprint / 001 整页放进本切片，或把 18-001 / 10-002 / 08-004 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock。无 `Date`。不写 persist。

## 7. 验收

`character-state.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-18-010",contractVersion:1,cases:[...]}`。至少：`active` 合法、`disabled` 合法、`tombstoned` 合法、未知字面非法、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-18/p0/character-state.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-18/p0/list-limit.test.ts
git diff --check -- packages/sdk/src/character/domain/character-state.ts packages/sdk/test/fixtures/item-18/character-state.v1.json packages/sdk/test/item-18/p0/character-state.test.ts
```

DoD：仅本切片；transition/fingerprint=0；001 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要转移表 / fingerprint / persist，或把 18-001 / 10-002 / 08-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 001 页首。
