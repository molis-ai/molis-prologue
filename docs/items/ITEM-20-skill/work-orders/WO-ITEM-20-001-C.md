# WO-ITEM-20-001-C Skill idempotency domain（none|caller_key|pure，无 persist / fingerprint）

> 本页是 ACT-ITEM-20-001 的 **001-C** 唯一开工入口。实现者只读本页、CTR-ITEM-20-016、以及公共类型 `idempotency` 三字面。不得从 001 整页 manifest、001-A/B、DAG 或 fingerprint 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-20` / `ACT-ITEM-20-001` 切片 `20-001-C` / `CTR-ITEM-20-016` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | 纯 Domain `classifySkillIdempotencyV1`：闭集 `{ idempotency }`。**不覆盖** persist、receipt replay、fingerprint |
| 已完成前置 | `WO-ITEM-20-001-A` / `001-B` `done/accepted`。本刀不调用它们 |
| 直接后继 | 001 整页仍 blocked。不得把 20-001 / 10-002 / 08-004 / 21-001-A / 29-001 标 ready |
| 迁移分类 | `全新实现` idempotency 分类；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 公共类型 `none \| caller_key \| pure` | **closed**（本页收窄到 `SKILL_INVALID_MANIFEST`） |
| `02` 001 整页 persist / receipt replay | **out of scope** |
| `03` DAG / INLINE 正文 / 001-A/B | **out of scope** |
| `04` 10-002 / 08-004 / 20-001 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 8/8；001-B 回归 8/8；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。001 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 persist / fingerprint / DAG。不得把 001 / 10-002 / 08-004 整页标 ready。未知字面一律 `SKILL_INVALID_MANIFEST`，不发明 `SKILL_IDEMPOTENCY_INVALID`。

## 1. 功能与目标

给 Skill manifest 一条同步 Domain 分类：closed `{ idempotency }` → 冻结字面量或稳定错误。不写 receipt，不算 digest，不读 Date。

合同已写死：

- `idempotency ∈ none | caller_key | pure`
- 本切片把未知字面钉到已有码 `SKILL_INVALID_MANIFEST`，不发明 `SKILL_IDEMPOTENCY_INVALID`

extra-key / 缺字段 / 未知字面 / 禁止键 `idempotencyKey` / `fingerprint` / `callback` / `execute` / `grant` / `steps` / `contentRef` → `SKILL_INVALID_MANIFEST`。

成功 `{ status:"ok", value:{ idempotency } }`，递归 freeze。

### 1.1 非目标

001-A limits；001-B kind；DAG；INLINE 组装；receipt replay；fingerprint；改 001-A/B 产品文件；public facade。

## 2. 必要背景与系统边界

公共类型已写死三字面。CTR-ITEM-20-009 的 persist/replay 仍归 001 整页。本刀只分类字面量。

## 3. 架构位置与调用链

```text
classifySkillIdempotencyV1({ idempotency })
→ decode 闭集
→ none | caller_key | pure
→ frozen { idempotency } 或 SKILL_INVALID_MANIFEST
```

无 I/O、无 Promise、无 `Date`。不 import finite-limits / execution-kind。

### 3.1 只读 accepted source

公共类型 `idempotency`；CTR-ITEM-20-003。禁止发明 `SKILL_IDEMPOTENCY_INVALID`。禁止占用 `FX-ITEM-20-001`～`013`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-20-skill/contract.md
docs/items/ITEM-20-skill/behavior.md
docs/items/ITEM-20-skill/README.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-C.md
packages/sdk/src/skill/domain/idempotency.ts
packages/sdk/test/fixtures/item-20/idempotency.v1.json
packages/sdk/test/item-20/p0/idempotency.test.ts
```

禁止改 001 整页页首为 ready；禁止改 08/10/12/13 产品文件；禁止改 001-A/B 产品文件。

root 闭集：`idempotency`。

## 5. Contract

### CTR-ITEM-20-016

**Surface：** `packages/sdk/src/skill/domain/idempotency.ts#classifySkillIdempotencyV1`。无 public export。

**输入 / 输出：** closed `{ idempotency }` → frozen `{ idempotency }` 或 `{ status:"error", code }`。

**稳定错误：** `SKILL_INVALID_MANIFEST`。本切片不发 `SKILL_LIMIT_EXCEEDED` / `SKILL_DAG_CYCLE`。

**Mock / 消费方：** focused `FX-ITEM-20-014`。后继 001 manifest。Memory ≠ Host。

**版本：** `1`。把 persist / fingerprint / 001 整页放进本切片，或把 20-001 / 10-002 / 08-004 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock。无 `Date`。不写 receipt。

## 7. 验收

`idempotency.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-20-014",contractVersion:1,cases:[...]}`。至少：`none` 合法、`caller_key` 合法、`pure` 合法、未知字面非法、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-20/p0/idempotency.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-20/p0/execution-kind.test.ts
git diff --check -- packages/sdk/src/skill/domain/idempotency.ts packages/sdk/test/fixtures/item-20/idempotency.v1.json packages/sdk/test/item-20/p0/idempotency.test.ts
```

DoD：仅本切片；persist/fingerprint=0；001 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 persist / fingerprint / DAG，或把 20-001 / 10-002 / 08-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 001 页首。
