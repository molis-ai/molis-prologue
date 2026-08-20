# WO-ITEM-20-001-FINITE Finite execution + DAG 信封 Domain（无 persist / 无 INLINE）

> 本页是 ACT-ITEM-20-001 的 **001-FINITE** 唯一开工入口。实现者只读本页、CTR-ITEM-20-031、公共类型 finite `execution`、已验收 [`001-EXEC`](./WO-ITEM-20-001-EXEC.md)、[`001-DAG`](./WO-ITEM-20-001-DAG.md)。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ execution }` → **必须调用** EXEC 与 DAG。**不是** classify 微 WO。**不是** EXEC 再包一层 INLINE。**不是** persist。**不是** 001 整页。**不得把 20-001 / 31-001 / 09-003 / 10-002 / 08-004 整页标 ready。** 不得改 001-A～K / INLINE / EXEC / CAP / BIND / STEP / DAG 产品函数体。不得占用 `FX-ITEM-20-001`～`028`。字母名是 **`FINITE`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-20` / `ACT-ITEM-20-001` 切片 `20-001-FINITE` / `CTR-ITEM-20-031` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 10/10 + EXEC 8/8 + DAG 12/12；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | Domain `validateFiniteSkillExecutionV1`。**不覆盖** persist / INLINE/FORK 正文 / 001 整页 |
| 已完成前置 | `WO-ITEM-20-001-DAG` `done/accepted`。本刀必须调用 EXEC / DAG。不调用 INLINE / STEP / Board 001-D |
| 直接后继 | [`WO-ITEM-20-001-CORE`](./WO-ITEM-20-001-CORE.md) 领取 SkillManifest 核心信封。leftover persist-intent / timeout / secrets 仍开。001 整页仍 blocked |
| 迁移分类 | `适配复用` EXEC 信封 + DAG 成员解码；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` finite `execution` = EXEC limits/计数 + DAG 成员 | **closed**（本刀 leftover 钉） |
| `02` persist-intent / `prologue.skill.input.v1` | **out of scope** |
| `03` INLINE/FORK 正文 | **out of scope** |
| `04` 20-001 / 31-001 / 09-003 整页 | **out of scope** |

本页关闭 001 leftover 的 **finite execution + DAG 信封 Domain** 半边。不把 001 标 ready。persist-intent 仍开。禁止发明 `prologue.skill.input.v1`。

## 1. 功能与目标

给 finite Skill execution 一条同步 Domain：closed `{ execution }` → 冻结 `{ kind:"finite", limits, steps }` 或稳定错误。不 persist，不解 INLINE 正文。

### 1.1 leftover 钉

根闭集恰好一键：`execution`。

优先级：根信封 → EXEC → finite 分支 → DAG。

- **必须**调用 `validateSkillExecutionV1({ execution })`。只传 `{ execution }`。EXEC 错误原样返回（含 `SKILL_LIMIT_EXCEEDED`）
- EXEC 成功且 `kind!=="finite"`（INLINE/FORK）→ `SKILL_INVALID_MANIFEST`。**禁止**调用 `validateSkillInlineForkContentV1`
- finite：**必须**调用 `validateFiniteSkillDagV1({ steps })`。`steps` 取自输入 `execution.steps`，不发明第二份数组。DAG 错误原样返回（含 `SKILL_DAG_CYCLE` / `SKILL_LIMIT_EXCEEDED`）
- leftover 钉：`exec.stepCount === dag.steps.length`，否则 `SKILL_INVALID_MANIFEST`
- EXEC 合法但成员为 `{}` → DAG `SKILL_INVALID_MANIFEST`（本刀独立可观察点；不是 EXEC 再包）
- extra-key / 缺 `execution` / 非对象 → `SKILL_INVALID_MANIFEST`
- 不发明 `SKILL_FINITE_INVALID` / `SKILL_EXECUTION_KIND_INVALID`
- **禁止**调用 `validateFiniteSkillStepV1` / `reduceBoardDagV1` / `sha256Digest` / `new Date`
- 无 `Date`；不 import `host/` / `session/**` / `agent/**`

成功 `{ status:"ok", value:{ kind:"finite", limits, steps } }`，递归 freeze。`steps` 用 DAG frozen value。不回写 `stepCount`。

### 1.2 非目标

persist-intent；INLINE/FORK 正文；001 整页；Board DAG reducer；发明 `prologue.skill.input.v1`。

## 2. 必要背景与系统边界

EXEC 已钉 `totalSteps===steps.length`，明文不解码成员。DAG 已钉 unique/exists/DFS，明文不调 EXEC。本刀 leftover 钉二者合成 finite 信封。架构 `classifyPath` 只认 `skill/domain/`。

## 3. 架构位置与调用链

```text
validateFiniteSkillExecutionV1({ execution })
→ 根一键
→ validateSkillExecutionV1
→ kind 必须 finite
→ validateFiniteSkillDagV1({ steps })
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
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-DAG.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-FINITE.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/skill/domain/finite-execution.ts
packages/sdk/test/fixtures/item-20/finite-execution.v1.json
packages/sdk/test/item-20/p0/finite-execution.test.ts
```

禁止改 001-A～K / INLINE / EXEC / CAP / BIND / STEP / DAG 产品函数体。禁止占用 `FX-ITEM-20-001`～`028`。禁止把 20-001 / 31-001 / 09-003 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。

禁止键：`fingerprint` / `callback` / `execute` / `grant` / `path` / `content` / `latest` / `persist`。

## 5. Contract

### CTR-ITEM-20-031

**Surface：** `packages/sdk/src/skill/domain/finite-execution.ts#validateFiniteSkillExecutionV1`。无 public export。

**输入 / 输出：** closed `{ execution }` → frozen finite `{ kind, limits, steps }`。

**稳定错误：** `SKILL_INVALID_MANIFEST`、`SKILL_LIMIT_EXCEEDED`、`SKILL_DAG_CYCLE`。

**Mock / 消费方：** focused `FX-ITEM-20-029`。EXEC / DAG 回归。不要冻 001 整页。

**版本：** `1`。persist / INLINE 正文 / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。

## 7. 验收

`finite-execution.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-20-029",contractVersion:1,cases:[...]}`。至少：

| id | expected |
|---|---|
| `legal-min` | 1 合法 step、`totalSteps=1` → `ok` |
| `legal-path` | step.1→step.2、`totalSteps=2` → `ok` |
| `dummy-member` | EXEC 合法 `steps=[{}]` → `SKILL_INVALID_MANIFEST` |
| `inline-kind` | INLINE → `SKILL_INVALID_MANIFEST` |
| `extra-key` | 根 extra → `SKILL_INVALID_MANIFEST` |
| `count-mismatch` | `totalSteps=2` 但 1 step → `SKILL_INVALID_MANIFEST` |
| `cycle` | step.1↔step.2 → `SKILL_DAG_CYCLE` |
| `too-many` | `totalSteps=65` → `SKILL_LIMIT_EXCEEDED` |

另证：源码含 `validateSkillExecutionV1` / `validateFiniteSkillDagV1` 调用；不得含 `validateSkillInlineForkContentV1` / `validateFiniteSkillStepV1` / `reduceBoardDagV1` / `sha256Digest` / `new Date` / `from "../../host` / `prologue.skill.input.v1`。EXEC / DAG 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-20/p0/finite-execution.test.ts packages/sdk/test/item-20/p0/execution.test.ts packages/sdk/test/item-20/p0/finite-dag.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/skill/domain/finite-execution.ts packages/sdk/test/item-20/p0/finite-execution.test.ts
git diff --check -- packages/sdk/src/skill/domain/finite-execution.ts packages/sdk/test/fixtures/item-20/finite-execution.v1.json packages/sdk/test/item-20/p0/finite-execution.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 EXEC / DAG；不调 INLINE / STEP / digest
- [x] legal-min 合法；dummy-member / INLINE extra；环为 `SKILL_DAG_CYCLE`；`totalSteps=65` 为 `SKILL_LIMIT_EXCEEDED`
- [x] 不改 EXEC / DAG 产品；20-001 / 31-001 / 09-003 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 persist / INLINE 正文 / 把 20-001 或 31-001 或 09-003 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 20-001 / 31-001 / 09-003 页首为 ready。
