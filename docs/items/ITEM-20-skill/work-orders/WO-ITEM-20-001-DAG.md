# WO-ITEM-20-001-DAG Finite steps DAG Domain（无 persist / 无 EXEC 再包）

> 本页是 ACT-ITEM-20-001 的 **001-DAG** 唯一开工入口。实现者只读本页、CTR-ITEM-20-030、公共类型 finite `steps`、已验收 [`001-STEP`](./WO-ITEM-20-001-STEP.md)、001-A `totalSteps 1..64`、09-002-D DFS leftover。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ steps }` → **必须调用** STEP。**不是** classify 微 WO。**不是** EXEC 再包一层。**不是** persist。**不是** 001 整页。**不得把 20-001 / 31-001 / 09-003 / 10-002 / 08-004 整页标 ready。** 不得改 001-A～K / INLINE / EXEC / CAP / BIND / STEP 产品函数体。不得占用 `FX-ITEM-20-001`～`027`。字母名是 **`DAG`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-20` / `ACT-ITEM-20-001` 切片 `20-001-DAG` / `CTR-ITEM-20-030` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + STEP 14/14；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | Domain `validateFiniteSkillDagV1`。**不覆盖** persist / EXEC 整信封 / 001 整页 |
| 已完成前置 | `WO-ITEM-20-001-STEP` `done/accepted`。本刀必须调用 STEP。不调用 EXEC / INLINE / Board 001-D |
| 直接后继 | [`WO-ITEM-20-001-FINITE`](./WO-ITEM-20-001-FINITE.md) 领取 finite execution+DAG 信封。leftover persist-intent 仍开。001 整页仍 blocked |
| 迁移分类 | `适配复用` STEP 成员 + 001-A 量纲 + 09-002-D DFS leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 跨步 unique / exists / DFS / 错误切分 | **closed**（本刀 leftover 钉 CTR-010） |
| `02` persist-intent / `prologue.skill.input.v1` | **out of scope** |
| `03` EXEC 整信封 / INLINE | **out of scope** |
| `04` 20-001 / 31-001 / 09-003 整页 | **out of scope** |

本页关闭 001 leftover 的 **finite steps DAG Domain** 半边。不把 001 标 ready。persist-intent 仍开。禁止发明 `prologue.skill.input.v1`。

## 1. 功能与目标

给 finite `steps` 一条同步 Domain：closed `{ steps }` → 冻结 DAG 或稳定错误。不 persist，不调 EXEC。

### 1.1 leftover 钉

根闭集恰好一键：`steps`。

优先级：根信封 → 个数门 → 每员 STEP → unique id → exists / 自依赖 / compensation → DFS cycle。

- **必须**对每个成员调用 `validateFiniteSkillStepV1({ step })`。只传 `{ step: member }`。STEP 错误原样返回（含 `SKILL_LIMIT_EXCEEDED`）
- `steps` leftover 钉：`Array.prototype`、dense、own keys 仅下标+`length`
- 长度 leftover 钉 001-A `totalSteps`：`1..64`。`length>64` → `SKILL_LIMIT_EXCEEDED`（先于 STEP，65 个 `{}` 仍是 LIMIT）。空数组 / 非数组 / 非 dense → `SKILL_INVALID_MANIFEST`
- 跨步 `id` unique；重复 → `SKILL_INVALID_MANIFEST`
- `dependsOn` 成员必须落在本图 id 集；悬空 → `SKILL_INVALID_MANIFEST`
- 自依赖（`dependsOn` 含 own `id`）→ `SKILL_INVALID_MANIFEST`（002-C 自边模拟；不是 cycle 码）
- `compensationStepId` 若出现：必须落在本图且 ≠ own id；否则 `SKILL_INVALID_MANIFEST`。**不**把 compensate 当 DAG 边
- dependsOn 图 leftover 钉 09-002-D `visiting`/`visited` DFS。长度≥2 环 → `SKILL_DAG_CYCLE`。**禁止**调用 `reduceBoardDagV1` / `validatePlanGraphDraftsV1` / `validateSkillExecutionV1`
- extra-key / 缺 `steps` → `SKILL_INVALID_MANIFEST`
- 不发明 `SKILL_DAG_INVALID`
- 无 `Date`；不 import `host/` / `session/**` / `agent/**`
- **禁止** `sha256Digest`

成功 `{ status:"ok", value:{ steps } }`，递归 freeze。成员用 STEP frozen value，保持输入顺序。

### 1.2 非目标

persist-intent；EXEC 整信封；001 整页；Board DAG reducer。

## 2. 必要背景与系统边界

STEP 已关单步信封，明文不解 cycle。CTR-010 已写「注册时 DAG 必须无环」与码 `SKILL_DAG_CYCLE`。本刀 leftover 钉 unique / exists / DFS 与错误切分。架构 `classifyPath` 只认 `skill/domain/`。

## 3. 架构位置与调用链

```text
validateFiniteSkillDagV1({ steps })
→ 根一键
→ dense 1..64
→ 每员 validateFiniteSkillStepV1
→ unique / exists / 自依赖 / compensation
→ DFS cycle
→ freeze 或稳定错误
```

无 public facade。无 Promise。无 Port。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-20-skill/contract.md
docs/items/ITEM-20-skill/behavior.md
docs/items/ITEM-20-skill/README.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-STEP.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-DAG.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/skill/domain/finite-dag.ts
packages/sdk/test/fixtures/item-20/finite-dag.v1.json
packages/sdk/test/item-20/p0/finite-dag.test.ts
```

禁止改 001-A～K / INLINE / EXEC / CAP / BIND / STEP 产品函数体。禁止占用 `FX-ITEM-20-001`～`027`。禁止把 20-001 / 31-001 / 09-003 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。

禁止键：`execution` / `limits` / `fingerprint` / `callback` / `execute` / `grant` / `path` / `content`。

## 5. Contract

### CTR-ITEM-20-030

**Surface：** `packages/sdk/src/skill/domain/finite-dag.ts#validateFiniteSkillDagV1`。无 public export。

**输入 / 输出：** closed `{ steps }` → frozen `FiniteSkillStep[]`。

**稳定错误：** `SKILL_INVALID_MANIFEST`、`SKILL_LIMIT_EXCEEDED`、`SKILL_DAG_CYCLE`。

**Mock / 消费方：** focused `FX-ITEM-20-028`。STEP 回归。后继 persist。不要冻 001 整页。

**版本：** `1`。persist / EXEC 再包 / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。compensate 不是 DAG 边。

## 7. 验收

`finite-dag.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-20-028",contractVersion:1,cases:[...]}`。至少：

| id | expected |
|---|---|
| `legal-min` | 1 step、空 dependsOn → `ok` |
| `legal-path` | step.1→step.2 无环 → `ok` |
| `too-many` | 65 个 `{}` → `SKILL_LIMIT_EXCEEDED` |
| `extra-key` | 根 extra → `SKILL_INVALID_MANIFEST` |
| `duplicate-id` | 两步同 `id` → `SKILL_INVALID_MANIFEST` |
| `dangling-depends` | dependsOn 指向缺席 id → `SKILL_INVALID_MANIFEST` |
| `cycle` | step.1↔step.2 → `SKILL_DAG_CYCLE` |
| `bad-step` | 成员 `id=""` → `SKILL_INVALID_MANIFEST` |

另证：源码含 `validateFiniteSkillStepV1` 调用；不得含 `validateSkillExecutionV1` / `reduceBoardDagV1` / `validatePlanGraphDraftsV1` / `sha256Digest` / `new Date` / `from "../../host`。STEP 回归仍绿。空数组与自依赖在 focused TS 另证为 `SKILL_INVALID_MANIFEST`。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-20/p0/finite-dag.test.ts packages/sdk/test/item-20/p0/finite-step.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/skill/domain/finite-dag.ts packages/sdk/test/item-20/p0/finite-dag.test.ts
git diff --check -- packages/sdk/src/skill/domain/finite-dag.ts packages/sdk/test/fixtures/item-20/finite-dag.v1.json packages/sdk/test/item-20/p0/finite-dag.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 STEP；不调 EXEC / Board reducer
- [x] legal-min 合法；65 步为 `SKILL_LIMIT_EXCEEDED`；环为 `SKILL_DAG_CYCLE`；重复 / 悬空为 `SKILL_INVALID_MANIFEST`
- [x] 不改 STEP / EXEC 产品；20-001 / 31-001 / 09-003 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 persist / EXEC 再包 / 把 20-001 或 31-001 或 09-003 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 20-001 / 31-001 / 09-003 页首为 ready。
