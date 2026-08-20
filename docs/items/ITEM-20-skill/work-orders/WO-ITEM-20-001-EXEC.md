# WO-ITEM-20-001-EXEC Skill execution 信封 Domain（无 step id / 无 persist）

> 本页是 ACT-ITEM-20-001 的 **001-EXEC** 唯一开工入口。实现者只读本页、CTR-ITEM-20-026、已验收 [`001-A`](./WO-ITEM-20-001-A.md)、[`001-B`](./WO-ITEM-20-001-B.md)、[`001-INLINE`](./WO-ITEM-20-001-INLINE.md)。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ execution }` → 必须调用 001-B，INLINE/FORK 必须调用 001-INLINE，finite 必须调用 001-A 并 leftover 钉 `totalSteps===steps.length`。**不是** step id 文法。**不是** 再 classify 一次。**不是** persist。**不得把 20-001 / 10-002 / 08-004 整页标 ready。** 不得改 001-A～K / INLINE 产品函数体。不得占用 `FX-ITEM-20-001`～`023`。字母名是 **`EXEC`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-20` / `ACT-ITEM-20-001` 切片 `20-001-EXEC` / `CTR-ITEM-20-026` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 8/8 + INLINE 8/8；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | Domain `validateSkillExecutionV1`。**不覆盖** DAG 成员 / persist / 001 整页 |
| 已完成前置 | `WO-ITEM-20-001-INLINE` `done/accepted`。本刀必须调用 001-A / 001-B / 001-INLINE |
| 直接后继 | [`WO-ITEM-20-001-CAP`](./WO-ITEM-20-001-CAP.md) 领取 capabilityRef。leftover step id 文法 / persist-intent 仍开。001 整页仍 blocked |
| 迁移分类 | `适配复用` 001-A/B/INLINE 组合成 execution 信封；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` CTR-010 execution 三分支 + 001-A `totalSteps 1..64` | **closed**（本刀 leftover 钉） |
| `02` step id 文法 / dependsOn / onError 成员 | **out of scope** |
| `03` persist-intent / `prologue.skill.input.v1` | **out of scope** |
| `04` 20-001 / 10-002 / 08-004 整页 | **out of scope** |

本页关闭 001 leftover 的 **execution 信封 Domain** 半边。不把 001 标 ready。DAG 成员 / persist-intent 仍开。禁止发明 `prologue.skill.input.v1`。

## 1. 功能与目标

给 Skill execution 一条同步 Domain 校验：closed `{ execution }` → 冻结信封或稳定错误。不解码 step 成员，不读正文，不 persist。

### 1.1 leftover 钉

根闭集恰好一键：`execution`。`execution` 必须是 `Object.prototype` 数据描述符对象。

优先级：根信封 → `kind`（001-B）→ 分支。

- **必须**调用 `classifySkillExecutionKindV1({ kind })`。只传 `{ kind }`
- `kind="INLINE"|"FORK"`：**必须**调用 `validateSkillInlineForkContentV1({ execution })`。001-INLINE 错误原样返回
- `kind="finite"`：`execution` 闭集恰好三键 `kind` / `limits` / `steps`
  - **必须**调用 `validateFiniteSkillLimitsV1(limits)`。001-A 错误原样返回
  - `steps` leftover 钉：`Array.prototype`、dense、own keys 仅下标+`length`，长度 `1..64`（001-A `totalSteps` 界）
  - leftover 钉：`limits.totalSteps === steps.length`，否则 `SKILL_INVALID_MANIFEST`
  - **禁止**解码数组成员（step id 文法仍开）
- extra-key / 缺键 / 非 dense / 长度越界 / 计数不一致 → `SKILL_INVALID_MANIFEST`
- 不发明 `SKILL_STEP_COUNT_MISMATCH` / `SKILL_EXECUTION_KIND_INVALID`
- **禁止**调用 `classifyFiniteStepOnErrorV1` / `validateFiniteStepDeadlineV1` / `sha256Digest`
- 无 `Date`；不 import `host/` / `session/**` / `agent/**`

成功：

```text
{ status:"ok", value:{ kind:"INLINE"|"FORK", contentRef } }
{ status:"ok", value:{ kind:"finite", limits, stepCount } }
```

递归 freeze。finite 不回写未解码的 `steps`。

### 1.2 非目标

step id 文法；dependsOn / onError / deadline 成员；INLINE 正文；persist-intent；发明 `prologue.skill.input.v1`；001 整页。

## 2. 必要背景与系统边界

CTR-010 写死 execution 三分支。001-A 已钉 `totalSteps 1..64`。001-INLINE 已钉 INLINE/FORK content。本刀只组合，不发明 DAG 文法。架构 `classifyPath` 只认 `skill/domain/`。

## 3. 架构位置与调用链

```text
validateSkillExecutionV1({ execution })
→ 根一键
→ classifySkillExecutionKindV1({ kind })
→ INLINE/FORK: validateSkillInlineForkContentV1
   finite: validateFiniteSkillLimitsV1 + steps.length===totalSteps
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
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-INLINE.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-EXEC.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/skill/domain/execution.ts
packages/sdk/test/fixtures/item-20/execution.v1.json
packages/sdk/test/item-20/p0/execution.test.ts
```

禁止改 001-A～K / INLINE 产品函数体。禁止占用 `FX-ITEM-20-001`～`023`。禁止把 001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。

禁止键：`fingerprint` / `callback` / `execute` / `grant` / `path` / `content` / `deadlineMs` / `onError`。

## 5. Contract

### CTR-ITEM-20-026

**Surface：** `packages/sdk/src/skill/domain/execution.ts#validateSkillExecutionV1`。无 public export。

**输入 / 输出：** closed `{ execution }` → frozen INLINE/FORK content 或 finite `{ limits, stepCount }`。

**稳定错误：** `SKILL_INVALID_MANIFEST`、`SKILL_LIMIT_EXCEEDED`。

**Mock / 消费方：** focused `FX-ITEM-20-024`。001-INLINE 回归。后继 DAG 成员。不要冻 001 整页。

**版本：** `1`。step id 文法 / persist / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数。不 persist。不解码 step 成员。

## 7. 验收

`execution.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-20-024",contractVersion:1,cases:[...]}`。至少：

| id | expected |
|---|---|
| `legal-inline` | INLINE → `ok`，带回 `contentRef` |
| `legal-finite` | 一步 + `totalSteps=1` → `ok`，`stepCount=1` |
| `count-mismatch` | `totalSteps=2` 但 `steps.length=1` → `SKILL_INVALID_MANIFEST` |
| `extra-key` | 根 extra → `SKILL_INVALID_MANIFEST` |
| `finite-limit` | `totalSteps=65` → `SKILL_LIMIT_EXCEEDED` |
| `inline-steps` | INLINE 带 `steps` → `SKILL_INVALID_MANIFEST` |

另证：源码含 `classifySkillExecutionKindV1` / `validateSkillInlineForkContentV1` / `validateFiniteSkillLimitsV1` 调用；不得含 `classifyFiniteStepOnErrorV1` / `sha256Digest` / `new Date` / `from "../../host`。001-INLINE 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-20/p0/execution.test.ts packages/sdk/test/item-20/p0/inline-fork-content.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/skill/domain/execution.ts packages/sdk/src/skill/domain/inline-fork-content.ts packages/sdk/test/item-20/p0/execution.test.ts
git diff --check -- packages/sdk/src/skill/domain/execution.ts packages/sdk/test/fixtures/item-20/execution.v1.json packages/sdk/test/item-20/p0/execution.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 001-A / 001-B / 001-INLINE；不解码 step 成员
- [x] INLINE 合法；finite 计数一致合法；mismatch / extra / INLINE+steps 为 `SKILL_INVALID_MANIFEST`
- [x] 不改 001-A～K / INLINE 产品；001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 step id 文法 / persist / 把 001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001 整页保持 blocked。
