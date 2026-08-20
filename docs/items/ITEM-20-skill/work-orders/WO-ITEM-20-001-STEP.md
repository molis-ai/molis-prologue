# WO-ITEM-20-001-STEP FiniteSkillStep 信封 Domain（无 DAG cycle / 无 persist）

> 本页是 ACT-ITEM-20-001 的 **001-STEP** 唯一开工入口。实现者只读本页、CTR-ITEM-20-029、公共类型 `FiniteSkillStep`、已验收 [`001-D`](./WO-ITEM-20-001-D.md)、[`001-E`](./WO-ITEM-20-001-E.md)、[`001-CAP`](./WO-ITEM-20-001-CAP.md)、[`001-BIND`](./WO-ITEM-20-001-BIND.md)。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ step }` → **必须调用** 001-D / 001-E / CAP / BIND。**不是** classify 微 WO。**不是** DAG cycle。**不是** persist。**不是** 001-EXEC 再包一层。**不得把 20-001 / 31-001 / 10-002 / 08-004 整页标 ready。** 不得改 001-A～K / INLINE / EXEC / CAP / BIND 产品函数体。不得占用 `FX-ITEM-20-001`～`026`。字母名是 **`STEP`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-20` / `ACT-ITEM-20-001` 切片 `20-001-STEP` / `CTR-ITEM-20-029` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 14/14 + BIND 9/9 + 001-E 7/7；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | Domain `validateFiniteSkillStepV1`。**不覆盖** DAG cycle / persist / 001 整页 |
| 已完成前置 | `WO-ITEM-20-001-BIND` `done/accepted`。本刀必须调用 001-D / 001-E / CAP / BIND。不调用 EXEC / INLINE |
| 直接后继 | [`WO-ITEM-20-001-DAG`](./WO-ITEM-20-001-DAG.md) 已验收 finite steps DAG。leftover persist-intent 仍开。001 整页仍 blocked |
| 迁移分类 | `适配复用` 001-D/E + CAP + BIND 组合成 FiniteSkillStep；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 公共类型 `FiniteSkillStep` 七必填键 + 001-D/E/CAP/BIND | **closed**（本刀 leftover 钉） |
| `02` DAG cycle / 跨步 exists / compensate 目标解析 | **out of scope** |
| `03` persist-intent / `prologue.skill.input.v1` | **out of scope** |
| `04` 20-001 / 31-001 / 10-002 / 08-004 整页 | **out of scope** |

本页关闭 001 leftover 的 **FiniteSkillStep 信封 Domain** 半边。不把 001 标 ready。DAG cycle / persist-intent 仍开。禁止发明 `prologue.skill.input.v1`。

## 1. 功能与目标

给 finite step 一条同步 Domain 校验：closed `{ step }` → 冻结信封或稳定错误。不跑 DAG cycle，不 persist。

### 1.1 leftover 钉

根闭集恰好一键：`step`。`step` 必填七键：`id` / `capabilityRef` / `dependsOn` / `inputBindings` / `outputContractRef` / `onError` / `deadlineMs`。`compensationStepId` 可选。

优先级：根信封 → onError（001-D）→ deadlineMs（001-E）→ capabilityRef（CAP）→ id / outputContractRef / dependsOn / inputBindings。

- **必须**调用 `classifyFiniteStepOnErrorV1({ onError })`。只传 `{ onError }`
- **必须**调用 `validateFiniteStepDeadlineV1({ deadlineMs })`。只传 `{ deadlineMs }`。001-E 错误原样返回（含 `SKILL_LIMIT_EXCEEDED`）
- **必须**调用 `validateFiniteStepCapabilityRefV1({ capabilityRef })`。只传 `{ capabilityRef }`
- **必须**对每个 `inputBindings` 成员调用 `validateFiniteSkillBindingV1({ binding })`
- `id` leftover 钉自 001-J stepId + identity leftover：非空 string，UTF-8 `1..256`，无 NUL / unpaired surrogate。**不** mint ExactRef
- `outputContractRef` leftover 钉自 CAP ExactRef：三键 `{ kind, id, revision }`；`kind==="app-contract"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；revision `1..2147483647` 非 `-0`
- `dependsOn` leftover 钉：`Array.prototype`、dense、own keys 仅下标+`length`，长度 `0..64`（001-A `totalSteps` 界），成员同 `id` leftover、unique。不解跨步存在性
- `inputBindings` leftover 钉：dense `0..64`（001-A `capabilityCalls` 界）。空数组合法
- `compensationStepId` 若出现：同 `id` leftover。不解 compensate 目标
- extra-key / 缺必填 / 非 dense / 超长 / 重复 dependsOn → `SKILL_INVALID_MANIFEST`
- 不发明 `SKILL_STEP_INVALID`
- **禁止**调用 `validateSkillExecutionV1` / `sha256Digest`
- 无 `Date`；不 import `host/` / `session/**` / `agent/**`

成功 `{ status:"ok", value:{ id, capabilityRef, dependsOn, inputBindings, outputContractRef, onError, deadlineMs, compensationStepId? } }`，递归 freeze。

### 1.2 非目标

DAG cycle；跨步 exists；compensate 目标解析；persist-intent；发明 `prologue.skill.input.v1`；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `FiniteSkillStep`。001-D/E/CAP/BIND 已验收。本刀只组合，不发明 cycle 检测。架构 `classifyPath` 只认 `skill/domain/`。

## 3. 架构位置与调用链

```text
validateFiniteSkillStepV1({ step })
→ 根一键
→ classifyFiniteStepOnErrorV1
→ validateFiniteStepDeadlineV1
→ validateFiniteStepCapabilityRefV1
→ id / ExactRef / dependsOn / BIND[]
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
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-BIND.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-STEP.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/skill/domain/finite-step.ts
packages/sdk/test/fixtures/item-20/finite-step.v1.json
packages/sdk/test/item-20/p0/finite-step.test.ts
```

禁止改 001-A～K / INLINE / EXEC / CAP / BIND 产品函数体。禁止占用 `FX-ITEM-20-001`～`026`。禁止把 20-001 / 31-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。

禁止键：`steps` / `limits` / `execution` / `fingerprint` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-20-029

**Surface：** `packages/sdk/src/skill/domain/finite-step.ts#validateFiniteSkillStepV1`。无 public export。

**输入 / 输出：** closed `{ step }` → frozen `FiniteSkillStep`。

**稳定错误：** `SKILL_INVALID_MANIFEST`、`SKILL_LIMIT_EXCEEDED`。

**Mock / 消费方：** focused `FX-ITEM-20-027`。BIND / 001-E 回归。后继 DAG cycle。不要冻 001 整页。

**版本：** `1`。DAG cycle / persist / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不跑 cycle。

## 7. 验收

`finite-step.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-20-027",contractVersion:1,cases:[...]}`。至少：

| id | expected |
|---|---|
| `legal-stop` | 七必填键 + 空 dependsOn + 一 binding → `ok` |
| `deadline-exceeded` | `deadlineMs=300001` → `SKILL_LIMIT_EXCEEDED` |
| `unknown-onError` | `onError="retry"` → `SKILL_INVALID_MANIFEST` |
| `empty-id` | `id=""` → `SKILL_INVALID_MANIFEST` |
| `extra-key` | step 含 `execution` → `SKILL_INVALID_MANIFEST` |
| `duplicate-depends` | dependsOn 重复 → `SKILL_INVALID_MANIFEST` |
| `extra-root` | 根含 `id` → `SKILL_INVALID_MANIFEST` |
| `bad-binding` | binding 缺 pointer → `SKILL_INVALID_MANIFEST` |

另证：源码含 `classifyFiniteStepOnErrorV1` / `validateFiniteStepDeadlineV1` / `validateFiniteStepCapabilityRefV1` / `validateFiniteSkillBindingV1` 调用；不得含 `validateSkillExecutionV1` / `sha256Digest` / `new Date` / `from "../../host`。BIND 与 001-E 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-20/p0/finite-step.test.ts packages/sdk/test/item-20/p0/binding.test.ts packages/sdk/test/item-20/p0/step-deadline.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/skill/domain/finite-step.ts packages/sdk/test/item-20/p0/finite-step.test.ts
git diff --check -- packages/sdk/src/skill/domain/finite-step.ts packages/sdk/test/fixtures/item-20/finite-step.v1.json packages/sdk/test/item-20/p0/finite-step.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 001-D / 001-E / CAP / BIND；不调 EXEC
- [x] legal-stop 合法；deadline 越界为 `SKILL_LIMIT_EXCEEDED`；extra / 空 id / 重复 dependsOn 为 `SKILL_INVALID_MANIFEST`
- [x] 不改 001-A～K / INLINE / EXEC / CAP / BIND 产品；20-001 / 31-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 DAG cycle / persist / 把 20-001 或 31-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 20-001 / 31-001 页首为 ready。
