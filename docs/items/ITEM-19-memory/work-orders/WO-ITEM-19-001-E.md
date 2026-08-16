# WO-ITEM-19-001-E Memory entry state domain（active|tombstoned|purge_pending|purged，无 purge 转移）

> 本页是 ACT-ITEM-19-001 的 **001-E** 唯一开工入口。实现者只读本页、CTR-ITEM-19-016、以及 `MemoryEntryState` 四字面。不得从 001 整页 purge pipeline、preview digest 或 fingerprint 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-19` / `ACT-ITEM-19-001` 切片 `19-001-E` / `CTR-ITEM-19-016` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | 纯 Domain `classifyMemoryEntryStateV1`：闭集 `{ state }`。**不覆盖** active→tombstoned→purge_pending→purged 转移、preview、retention |
| 已完成前置 | `WO-ITEM-19-001-A`～`001-D` `done/accepted`。本刀不调用它们 |
| 直接后继 | 001 整页仍 blocked。不得把 19-001 / 10-002 / 08-004 / 18-001 标 ready |
| 迁移分类 | `全新实现` entry state 分类；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` `MemoryEntryState = active \| tombstoned \| purge_pending \| purged` | **closed**（本页收窄到 `MEMORY_INVALID_INPUT`） |
| `02` purge pipeline / preview digest | **out of scope** |
| `03` 001-D candidate state / fingerprint | **out of scope** |
| `04` 19-001 / 10-002 / 08-004 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 9/9；001-D 回归 9/9；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。001 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 purge / 转移表 / fingerprint。不得把 001 / 10-002 / 08-004 整页标 ready。未知字面一律 `MEMORY_INVALID_INPUT`，不发明 `MEMORY_ENTRY_STATE_INVALID`。

## 1. 功能与目标

给 Memory entry 一条同步 Domain 分类：closed `{ state }` → 冻结字面量或稳定错误。不写 persist，不算 digest，不读 Date。

合同已写死：

- `state ∈ active | tombstoned | purge_pending | purged`
- 本切片把未知字面钉到已有码 `MEMORY_INVALID_INPUT`，不发明 `MEMORY_ENTRY_STATE_INVALID`

extra-key / 缺字段 / 未知字面 / 禁止键 `fingerprint` / `callback` / `execute` / `grant` / `latest` / `content` / `cursor` / `preview` / `retention` → `MEMORY_INVALID_INPUT`。

成功 `{ status:"ok", value:{ state } }`，递归 freeze。

### 1.1 非目标

purge 转移；preview / retention；001-A～D；fingerprint；public facade。

## 2. 必要背景与系统边界

`MemoryEntryState` 已写死四字面。行为段写 `active→tombstoned→purge_pending→purged`。转移边与 purge 仍归 001 整页。本刀只分类字面量。

## 3. 架构位置与调用链

```text
classifyMemoryEntryStateV1({ state })
→ decode 闭集
→ active | tombstoned | purge_pending | purged
→ frozen { state } 或 MEMORY_INVALID_INPUT
```

无 I/O、无 Promise、无 `Date`。不 import candidate-state / query-strategy。

### 3.1 只读 accepted source

`MemoryEntryState`；CTR-ITEM-19-003。禁止发明 `MEMORY_ENTRY_STATE_INVALID`。禁止占用 `FX-ITEM-19-001`～`012`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-19-memory/contract.md
docs/items/ITEM-19-memory/behavior.md
docs/items/ITEM-19-memory/README.md
docs/items/ITEM-19-memory/work-orders/WO-ITEM-19-001.md
docs/items/ITEM-19-memory/work-orders/WO-ITEM-19-001-E.md
packages/sdk/src/memory/domain/entry-state.ts
packages/sdk/test/fixtures/item-19/entry-state.v1.json
packages/sdk/test/item-19/p0/entry-state.test.ts
```

禁止改 001 整页页首为 ready；禁止改 08/10/12/13 产品文件；禁止改 001-A～D 产品文件。

root 闭集：`state`。

## 5. Contract

### CTR-ITEM-19-016

**Surface：** `packages/sdk/src/memory/domain/entry-state.ts#classifyMemoryEntryStateV1`。无 public export。

**输入 / 输出：** closed `{ state }` → frozen `{ state }` 或 `{ status:"error", code }`。

**稳定错误：** `MEMORY_INVALID_INPUT`。本切片不发 `IDEMPOTENCY_CONFLICT`。

**Mock / 消费方：** focused `FX-ITEM-19-013`。后继 001 purge。Memory ≠ Host。

**版本：** `1`。把转移表 / purge / fingerprint / 001 整页放进本切片，或把 19-001 / 10-002 / 08-004 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock。无 `Date`。不写 persist。

## 7. 验收

`entry-state.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-19-013",contractVersion:1,cases:[...]}`。至少：`active` 合法、`tombstoned` 合法、`purge_pending` 合法、`purged` 合法、未知字面非法、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-19/p0/entry-state.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-19/p0/candidate-state.test.ts
git diff --check -- packages/sdk/src/memory/domain/entry-state.ts packages/sdk/test/fixtures/item-19/entry-state.v1.json packages/sdk/test/item-19/p0/entry-state.test.ts
```

DoD：仅本切片；purge/transition/fingerprint=0；001 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要转移表 / purge / fingerprint / persist，或把 19-001 / 10-002 / 08-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 001 页首。
