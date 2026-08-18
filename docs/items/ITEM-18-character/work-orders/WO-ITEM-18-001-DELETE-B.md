# WO-ITEM-18-001-DELETE-B delete 源状态含 disabled

> 本页是 ACT-ITEM-18-001 的 **001-DELETE-B** 唯一开工入口。实现者只读本页、已纠偏 CTR-ITEM-18-023、已验收 001-DELETE。这是同一条 public `delete` 的源状态纠偏：`current.state∈{active,disabled}` 都可 CAS 到 `tombstoned`。**不得新 command、新 tag、新函数。** 不得写 Host，不得把 001 / 003 整页标 ready。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-18` / `ACT-ITEM-18-001` 切片 `18-001-DELETE-B` / `CTR-ITEM-18-030` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | 同一 `intersectAndPrepareCharacterDeleteV1`：源状态放宽。**不覆盖** Store、新 tombstone 边、001 整页 |
| 已完成前置 | `WO-ITEM-18-001-DELETE` / `001-DISABLE` `done/accepted` |
| 直接后继 | 001 / 003 整页仍 blocked。不得把 10-002 / 08-004 / 03-012 标 ready |
| 迁移分类 | `适配复用` 001-DELETE 同函数；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 001-DELETE + CTR-023 leftover | **closed**（本页纠偏） |
| `02` Host / 003 persist | **out of scope** |
| `03` 新 tombstone command / tag | **forbidden** |
| `04` 001 / 003 整页 | **out of scope** |

本页关闭 CTR-023 的 **`disabled→tombstoned` 走同一 delete** 半边。001 整页仍 blocked。

## 1. 功能与目标

CTR-023 原写：public delete 只从 `active` 前进；从 `disabled` 调 delete 发 `CHARACTER_STALE_REVISION`；`disabled→tombstoned` 仍开。

本刀最小纠偏：

- 同一函数、同一 tag=`prologue.character.delete.v1\0`、同一 payload `{command:"delete",characterRef}`
- `current.state∈{active,disabled}` 且 revision 匹配 → 下一 revision、`state=tombstoned`
- 合法 replay（同 key 同 fingerprint）保持 `tombstoned`、revision 不涨
- 非 replay 的 `tombstoned` 仍 `CHARACTER_STALE_REVISION`
- 不发 `CHARACTER_DISABLED` / `CHARACTER_NOT_FOUND`
- 001-DELETE extra-key / owner / fingerprint 规则不变

### 1.1 非目标

新 `tombstone` command；新 digest tag；改 001-DISABLE / ENABLE 产品；003 persist；001 整页。

## 2. 必要背景与系统边界

ITEM-18 独占 `character/**`。public 仍只有 `delete()`。disable 不是 delete 的中间态；只是 delete 的合法源状态之一。

## 3. 架构位置与调用链

```text
intersectAndPrepareCharacterDeleteV1(...)
→ 001-B 分类 state
→ active|disabled 且 revision 匹配 → tombstoned persist-intent
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-18-character/contract.md
docs/items/ITEM-18-character/behavior.md
docs/items/ITEM-18-character/README.md
docs/items/ITEM-18-character/work-orders/WO-ITEM-18-001.md
docs/items/ITEM-18-character/work-orders/WO-ITEM-18-001-DELETE.md
docs/items/ITEM-18-character/work-orders/WO-ITEM-18-001-DELETE-B.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/character/domain/delete-cas.ts
packages/sdk/test/fixtures/item-18/delete-cas-disabled.v1.json
packages/sdk/test/item-18/p0/delete-cas.test.ts
packages/sdk/test/item-18/p0/delete-cas-disabled.test.ts
```

禁止改 001-DISABLE / ENABLE / 003-* 产品。fixture `FX-ITEM-18-024`。禁止占用 `FX-ITEM-18-001`～`023`。

## 5. Contract

### CTR-ITEM-18-030

**Surface：** 仍是 `packages/sdk/src/character/domain/delete-cas.ts#intersectAndPrepareCharacterDeleteV1`。

**输入 / 输出：** 与 001-DELETE 相同闭集。`current.state∈{active,disabled}` → `tombstoned` persist-intent。

**稳定错误：** `CHARACTER_INPUT_INVALID`、`CHARACTER_STALE_REVISION`、`IDEMPOTENCY_CONFLICT`。

**Mock / 消费方：** focused `FX-ITEM-18-024`。001-DELETE 回归。不要冻 001 整页。

**版本：** `1`。新 command / 新 tag / 001 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。不 persist。无 `Date`。不发明 tag。

## 7. 验收

`delete-cas-disabled.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-18-024",contractVersion:1,cases:[...]}`。至少：disabled delete revision+1 且 state=`tombstoned`；tombstoned 非 replay 仍 STALE；extra-key。组合：001-DELETE 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-18/p0/delete-cas-disabled.test.ts packages/sdk/test/item-18/p0/delete-cas.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

需要新 tombstone 函数 / 新 tag / 把 001 / 003 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001 / 003 整页保持 blocked。
