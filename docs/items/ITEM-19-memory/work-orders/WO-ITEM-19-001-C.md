# WO-ITEM-19-001-C Memory query-strategy domain（keyword|full_text|vector|auto，无 ranking / fallback）

> 本页是 ACT-ITEM-19-001 的 **001-C** 唯一开工入口。实现者只读本页、CTR-ITEM-19-014、以及 `MemoryQueryStrategy` 四字面。不得从 001 整页 ranking、auto fallback、cursor 或 fingerprint 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-19` / `ACT-ITEM-19-001` 切片 `19-001-C` / `CTR-ITEM-19-014` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | 纯 Domain `classifyMemoryQueryStrategyV1`：闭集 `{ strategy }`。**不覆盖** auto fallback、effectiveStrategy、ranking、cursor |
| 已完成前置 | `WO-ITEM-19-001-A` / `001-B` `done/accepted`。本刀不调用它们 |
| 直接后继 | 001 整页仍 blocked。不得把 19-001 / 10-002 / 08-004 / 18-001 / 21-001-A 标 ready |
| 迁移分类 | `全新实现` query strategy 分类；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` `MemoryQueryStrategy = keyword \| full_text \| vector \| auto` | **closed**（本页收窄到 `MEMORY_INVALID_INPUT`） |
| `02` auto → effectiveStrategy fallback | **out of scope** |
| `03` ranking / cursor / fingerprint | **out of scope** |
| `04` 19-001 / 10-002 / 08-004 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 9/9；001-B 回归 7/7；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。001 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 auto fallback / ranking / cursor / fingerprint。不得把 001 / 10-002 / 08-004 整页标 ready。未知字面一律 `MEMORY_INVALID_INPUT`，不发明 `MEMORY_STRATEGY_INVALID`。`auto` 只是 requested 字面。

## 1. 功能与目标

给 Memory query 一条同步 Domain 分类：closed `{ strategy }` → 冻结字面量或稳定错误。不选 effectiveStrategy，不算 score，不读 Date。

合同已写死：

- `strategy ∈ keyword | full_text | vector | auto`
- 本切片把未知字面钉到已有码 `MEMORY_INVALID_INPUT`，不发明 `MEMORY_STRATEGY_INVALID`
- `auto` 在本刀只是合法 requested 字面，不计算 `effectiveStrategy`，不读 capabilityGap

extra-key / 缺字段 / 未知字面 / 禁止键 `effectiveStrategy` / `capabilityGap` / `cursor` / `fingerprint` / `callback` / `execute` / `grant` / `text` / `limit` → `MEMORY_INVALID_INPUT`。

成功 `{ status:"ok", value:{ strategy } }`，递归 freeze。

### 1.1 非目标

auto fallback；ranking；cursor codec；001-A tags / 001-B limit；content 16 KiB；fingerprint；public facade。

## 2. 必要背景与系统边界

`MemoryQuery.strategy` 已写死四字面。`MemoryQueryReceipt.effectiveStrategy` 与 `MemorySearchInput.strategy` 不含 `auto`。fallback / ranking 仍归 001 整页。本刀只分类 requested 字面量。

## 3. 架构位置与调用链

```text
classifyMemoryQueryStrategyV1({ strategy })
→ decode 闭集
→ keyword | full_text | vector | auto
→ frozen { strategy } 或 MEMORY_INVALID_INPUT
```

无 I/O、无 Promise、无 `Date`。不 import tags / query-limit。

### 3.1 只读 accepted source

`MemoryQueryStrategy`；CTR-ITEM-19-003。禁止发明 `MEMORY_STRATEGY_INVALID`。禁止占用 `FX-ITEM-19-001`～`010`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-19-memory/contract.md
docs/items/ITEM-19-memory/behavior.md
docs/items/ITEM-19-memory/README.md
docs/items/ITEM-19-memory/work-orders/WO-ITEM-19-001.md
docs/items/ITEM-19-memory/work-orders/WO-ITEM-19-001-C.md
packages/sdk/src/memory/domain/query-strategy.ts
packages/sdk/test/fixtures/item-19/query-strategy.v1.json
packages/sdk/test/item-19/p0/query-strategy.test.ts
```

禁止改 001 整页页首为 ready；禁止改 08/10/12/13 产品文件；禁止改 001-A / 001-B 产品文件。

root 闭集：`strategy`。

## 5. Contract

### CTR-ITEM-19-014

**Surface：** `packages/sdk/src/memory/domain/query-strategy.ts#classifyMemoryQueryStrategyV1`。无 public export。

**输入 / 输出：** closed `{ strategy }` → frozen `{ strategy }` 或 `{ status:"error", code }`。

**稳定错误：** `MEMORY_INVALID_INPUT`。本切片不发 `IDEMPOTENCY_CONFLICT`。

**Mock / 消费方：** focused `FX-ITEM-19-011`。后继 001 query / ranking。Memory ≠ Host。

**版本：** `1`。把 fallback / ranking / cursor / 001 整页放进本切片，或把 19-001 / 10-002 / 08-004 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock、index。无 `Date`。

## 7. 验收

`query-strategy.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-19-011",contractVersion:1,cases:[...]}`。至少：`keyword` 合法、`full_text` 合法、`vector` 合法、`auto` 合法、未知字面非法、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-19/p0/query-strategy.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-19/p0/query-limit.test.ts
git diff --check -- packages/sdk/src/memory/domain/query-strategy.ts packages/sdk/test/fixtures/item-19/query-strategy.v1.json packages/sdk/test/item-19/p0/query-strategy.test.ts
```

DoD：仅本切片；fallback/ranking/cursor=0；001 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 auto fallback / ranking / cursor codec / fingerprint，或把 19-001 / 10-002 / 08-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 001 页首。
