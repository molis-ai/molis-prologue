# WO-ITEM-19-001-F Memory scope-delete reason domain（owner-request|scope-retention|policy-expiry，无 purge）

> 本页是 ACT-ITEM-19-001 的 **001-F** 唯一开工入口。实现者只读本页、CTR-ITEM-19-017、以及 `MemoryScopeDeletePrepareInput.reason` 三字面。不得从 001 整页 scope/`ExactRef`、preview digest 或 purge 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-19` / `ACT-ITEM-19-001` 切片 `19-001-F` / `CTR-ITEM-19-017` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | 纯 Domain `classifyMemoryScopeDeleteReasonV1`：闭集 `{ reason }`。**不覆盖** scope、preview、purge、deadlineAt |
| 已完成前置 | `WO-ITEM-19-001-A`～`001-E` `done/accepted`。本刀不调用它们 |
| 直接后继 | 001 整页仍 blocked。不得把 19-001 / 10-002 / 08-004 / 18-001 标 ready |
| 迁移分类 | `全新实现` scope-delete reason 分类；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` `reason = owner-request \| scope-retention \| policy-expiry` | **closed**（本页收窄到 `MEMORY_INVALID_INPUT`） |
| `02` `MemoryScope` / ExactRef | **out of scope** |
| `03` preview / purge / deadlineAt | **out of scope** |
| `04` 19-001 / 10-002 / 08-004 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 8/8；001-E 回归 9/9；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。001 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 scope / preview / purge。不得把 001 / 10-002 / 08-004 整页标 ready。未知字面一律 `MEMORY_INVALID_INPUT`，不发明 `MEMORY_DELETE_REASON_INVALID`。

## 1. 功能与目标

给 Memory scope-delete 一条同步 Domain 分类：closed `{ reason }` → 冻结字面量或稳定错误。不读 scope，不算 preview，不读 Date。

合同已写死：

- `reason ∈ owner-request | scope-retention | policy-expiry`
- 本切片把未知字面钉到已有码 `MEMORY_INVALID_INPUT`，不发明 `MEMORY_DELETE_REASON_INVALID`

extra-key / 缺字段 / 未知字面 / 禁止键 `scope` / `deadlineAt` / `preview` / `fingerprint` / `callback` / `execute` / `grant` / `cursor` / `content` → `MEMORY_INVALID_INPUT`。

成功 `{ status:"ok", value:{ reason } }`，递归 freeze。

### 1.1 非目标

MemoryScope；preview digest；purge 转移；001-A～E；fingerprint；public facade。

## 2. 必要背景与系统边界

`MemoryScopeDeletePrepareInput.reason` 已写死三字面。scope 与 purge 仍归 001 整页。本刀只分类字面量。

## 3. 架构位置与调用链

```text
classifyMemoryScopeDeleteReasonV1({ reason })
→ decode 闭集
→ owner-request | scope-retention | policy-expiry
→ frozen { reason } 或 MEMORY_INVALID_INPUT
```

无 I/O、无 Promise、无 `Date`。不 import entry-state / candidate-state。

### 3.1 只读 accepted source

`MemoryScopeDeletePrepareInput.reason`；CTR-ITEM-19-003。禁止发明 `MEMORY_DELETE_REASON_INVALID`。禁止占用 `FX-ITEM-19-001`～`013`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-19-memory/contract.md
docs/items/ITEM-19-memory/behavior.md
docs/items/ITEM-19-memory/README.md
docs/items/ITEM-19-memory/work-orders/WO-ITEM-19-001.md
docs/items/ITEM-19-memory/work-orders/WO-ITEM-19-001-F.md
packages/sdk/src/memory/domain/scope-delete-reason.ts
packages/sdk/test/fixtures/item-19/scope-delete-reason.v1.json
packages/sdk/test/item-19/p0/scope-delete-reason.test.ts
```

禁止改 001 整页页首为 ready；禁止改 08/10/12/13 产品文件；禁止改 001-A～E 产品文件。

root 闭集：`reason`。

## 5. Contract

### CTR-ITEM-19-017

**Surface：** `packages/sdk/src/memory/domain/scope-delete-reason.ts#classifyMemoryScopeDeleteReasonV1`。无 public export。

**输入 / 输出：** closed `{ reason }` → frozen `{ reason }` 或 `{ status:"error", code }`。

**稳定错误：** `MEMORY_INVALID_INPUT`。本切片不发 `IDEMPOTENCY_CONFLICT`。

**Mock / 消费方：** focused `FX-ITEM-19-014`。后继 001 scope-delete。Memory ≠ Host。

**版本：** `1`。把 scope / purge / fingerprint / 001 整页放进本切片，或把 19-001 / 10-002 / 08-004 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock。无 `Date`。

## 7. 验收

`scope-delete-reason.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-19-014",contractVersion:1,cases:[...]}`。至少：`owner-request` 合法、`scope-retention` 合法、`policy-expiry` 合法、未知字面非法、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-19/p0/scope-delete-reason.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-19/p0/entry-state.test.ts
git diff --check -- packages/sdk/src/memory/domain/scope-delete-reason.ts packages/sdk/test/fixtures/item-19/scope-delete-reason.v1.json packages/sdk/test/item-19/p0/scope-delete-reason.test.ts
```

DoD：仅本切片；scope/purge=0；001 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 scope / ExactRef / preview / purge，或把 19-001 / 10-002 / 08-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 001 页首。
