# WO-ITEM-20-001-H Skill intent state domain（prepared|accepted|rejected|expired，无 transition）

> 本页是 ACT-ITEM-20-001 的 **001-H** 唯一开工入口。实现者只读本页、CTR-ITEM-20-021、以及 `SkillIntentState` 四字面。不得从 001 整页 intent persist、fingerprint 或 001-G snapshot state 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-20` / `ACT-ITEM-20-001` 切片 `20-001-H` / `CTR-ITEM-20-021` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | 纯 Domain `classifySkillIntentStateV1`：闭集 `{ state }`。**不覆盖** prepare/accept/reject/expire 转移、fingerprint |
| 已完成前置 | `WO-ITEM-20-001-A`～`001-G` `done/accepted`。本刀不调用它们 |
| 直接后继 | leftover Skill intent 核心信封已由 [`WO-ITEM-20-001-INTENT`](./WO-ITEM-20-001-INTENT.md) 领取（**禁止**调用本页：SkillIntent 无 `state`）。001 整页仍 blocked。不得把 20-001 / 10-002 / 08-004 / 21-001-A / 29-001 标 ready |
| 迁移分类 | `全新实现` intent state 分类；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` `SkillIntentState = prepared \| accepted \| rejected \| expired` | **closed**（本页收窄到 `SKILL_INVALID_MANIFEST`） |
| `02` 001 整页 intent persist / CAS | **out of scope** |
| `03` 001-G snapshot state / invocation 状态机 | **out of scope** |
| `04` 10-002 / 08-004 / 20-001 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 9/9；001-G 回归 8/8；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。001 整页仍 `incomplete/blocked`。

**已完成。** 不得实现转移表 / persist / fingerprint。不得把 001 / 10-002 / 08-004 整页标 ready。未知字面一律 `SKILL_INVALID_MANIFEST`，不发明 `SKILL_INTENT_STATE_INVALID`。

## 1. 功能与目标

给 SkillIntent 一条同步 Domain 分类：closed `{ state }` → 冻结字面量或稳定错误。不写 persist，不算 digest，不读 Date。

合同已写死：

- `state ∈ prepared | accepted | rejected | expired`
- 本切片把未知字面钉到已有码 `SKILL_INVALID_MANIFEST`，不发明 `SKILL_INTENT_STATE_INVALID`

extra-key / 缺字段 / 未知字面 / 禁止键 `fingerprint` / `expiresAt` / `callback` / `execute` / `grant` / `latest` → `SKILL_INVALID_MANIFEST`。

成功 `{ status:"ok", value:{ state } }`，递归 freeze。

### 1.1 非目标

prepare/accept/reject/expire 转移；001-G snapshot state；invocation 状态机；fingerprint；改 001-A～G 产品文件；public facade。

## 2. 必要背景与系统边界

`SkillIntentState` 已写死四字面。行为段写 `prepared → accepted | expired | rejected`。转移边与 persist 仍归 001 整页。本刀只分类字面量。

## 3. 架构位置与调用链

```text
classifySkillIntentStateV1({ state })
→ decode 闭集
→ prepared | accepted | rejected | expired
→ frozen { state } 或 SKILL_INVALID_MANIFEST
```

无 I/O、无 Promise、无 `Date`。不 import skill-state / 001-A～F。

### 3.1 只读 accepted source

`SkillIntentState`；CTR-ITEM-20-003。禁止发明 `SKILL_INTENT_STATE_INVALID`。禁止占用 `FX-ITEM-20-001`～`018`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-20-skill/contract.md
docs/items/ITEM-20-skill/behavior.md
docs/items/ITEM-20-skill/README.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-H.md
packages/sdk/src/skill/domain/intent-state.ts
packages/sdk/test/fixtures/item-20/intent-state.v1.json
packages/sdk/test/item-20/p0/intent-state.test.ts
```

禁止改 001 整页页首为 ready；禁止改 08/10/12/13 产品文件；禁止改 001-A～G 产品文件。

root 闭集：`state`。

## 5. Contract

### CTR-ITEM-20-021

**Surface：** `packages/sdk/src/skill/domain/intent-state.ts#classifySkillIntentStateV1`。无 public export。

**输入 / 输出：** closed `{ state }` → frozen `{ state }` 或 `{ status:"error", code }`。

**稳定错误：** `SKILL_INVALID_MANIFEST`。本切片不发 `SKILL_REVISION_CONFLICT` / `SKILL_NOT_FOUND`。

**Mock / 消费方：** focused `FX-ITEM-20-019`。后继 001 intent persist。Memory ≠ Host。

**版本：** `1`。把转移表 / fingerprint / 001 整页放进本切片，或把 20-001 / 10-002 / 08-004 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock。无 `Date`。不写 persist。

## 7. 验收

`intent-state.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-20-019",contractVersion:1,cases:[...]}`。至少：`prepared` 合法、`accepted` 合法、`rejected` 合法、`expired` 合法、未知字面非法、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-20/p0/intent-state.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-20/p0/skill-state.test.ts
git diff --check -- packages/sdk/src/skill/domain/intent-state.ts packages/sdk/test/fixtures/item-20/intent-state.v1.json packages/sdk/test/item-20/p0/intent-state.test.ts
```

DoD：仅本切片；transition/fingerprint=0；001 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要转移表 / fingerprint / persist，或把 20-001 / 10-002 / 08-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 001 页首。
