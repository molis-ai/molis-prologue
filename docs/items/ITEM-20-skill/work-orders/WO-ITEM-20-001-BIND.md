# WO-ITEM-20-001-BIND FiniteSkillBinding 信封 Domain（无 JSON Pointer / 无 DAG）

> 本页是 ACT-ITEM-20-001 的 **001-BIND** 唯一开工入口。实现者只读本页、CTR-ITEM-20-028、公共类型 `FiniteSkillBinding`、已验收 [`001-J`](./WO-ITEM-20-001-J.md)、15-001-ID identity leftover。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ binding }` → **必须调用** 001-J，再钉 pointer 字符串。**不是** classify 微 WO。**不是** 001-J 再包一层 from。**不是** JSON Pointer 解析器。**不是** step id 文法。**不是** persist。**不得把 20-001 / 10-002 / 08-004 整页标 ready。** 不得改 001-A～K / INLINE / EXEC / CAP 产品函数体。不得占用 `FX-ITEM-20-001`～`025`。字母名是 **`BIND`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-20` / `ACT-ITEM-20-001` 切片 `20-001-BIND` / `CTR-ITEM-20-028` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 9/9 + 001-J 8/8；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | Domain `validateFiniteSkillBindingV1`。**不覆盖** JSON Pointer 文法、DAG / step id、persist、001 整页 |
| 已完成前置 | `WO-ITEM-20-001-J` `done/accepted`。本刀必须调用 001-J。不调用 CAP / EXEC / INLINE |
| 直接后继 | [`WO-ITEM-20-001-STEP`](./WO-ITEM-20-001-STEP.md) 领取 FiniteSkillStep。leftover DAG cycle / persist-intent 仍开。001 整页仍 blocked |
| 迁移分类 | `适配复用` 001-J from + identity leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 公共类型 `FiniteSkillBinding` 三键 + 001-J `from` | **closed**（本刀 leftover 钉） |
| `02` JSON Pointer 文法 / RFC 6901 | **out of scope** |
| `03` step id 文法 / dependsOn / persist-intent / `prologue.skill.input.v1` | **out of scope** |
| `04` 20-001 / 10-002 / 08-004 整页 | **out of scope** |

本页关闭 001 leftover 的 **FiniteSkillBinding 信封 Domain** 半边。不把 001 标 ready。step id 文法 / persist-intent 仍开。禁止发明 `prologue.skill.input.v1`。

## 1. 功能与目标

给 finite step binding 一条同步 Domain 校验：closed `{ binding }` → 冻结三键或稳定错误。不解析 JSON Pointer，不跑 DAG，不 persist。

### 1.1 leftover 钉

根闭集恰好一键：`binding`。`binding` 闭集恰好三键：`from`、`sourcePointer`、`targetPointer`。

优先级：根信封 → `from`（001-J）→ pointer 字符串。

- **必须**调用 `classifyFiniteStepBindingFromV1(from)`。传入 `from` 对象本身（001-J 入口是 from 闭集，不是 `{ from }`）
- 001-J 错误原样返回
- `sourcePointer` / `targetPointer` leftover 钉自 identity leftover：非空 string，UTF-8 `1..256`，无 NUL / unpaired surrogate。**不**发明 JSON Pointer 解析器或 ExactRef 正则（pointer 可含 `/`）
- extra-key（含 `dependsOn` / `capabilityRef` / `onError` / `deadlineMs` / `id` / `steps` / `fingerprint` / `callback` / `execute` / `grant` / `path`）/ 缺键 / 空 pointer → `SKILL_INVALID_MANIFEST`
- 不发明 `SKILL_BINDING_INVALID` / `SKILL_POINTER_INVALID`
- **禁止**调用 `validateFiniteStepCapabilityRefV1` / `validateSkillExecutionV1` / `sha256Digest`
- 无 `Date`；不 import `host/` / `session/**` / `agent/**`

成功 `{ status:"ok", value:{ from, sourcePointer, targetPointer } }`，递归 freeze。

### 1.2 非目标

JSON Pointer 文法；step id 文法；dependsOn；DAG；persist-intent；发明 `prologue.skill.input.v1`；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `FiniteSkillBinding` 三键。001-J 已钉 `from`。pointer 仍是 opaque 字符串，不在本刀发明 RFC 6901。架构 `classifyPath` 只认 `skill/domain/`。

## 3. 架构位置与调用链

```text
validateFiniteSkillBindingV1({ binding })
→ 根一键
→ classifyFiniteStepBindingFromV1(from)
→ identity pointer 两键
→ freeze 或 SKILL_INVALID_MANIFEST
```

无 public facade。无 Promise。无 Port。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-20-skill/contract.md
docs/items/ITEM-20-skill/behavior.md
docs/items/ITEM-20-skill/README.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-J.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-CAP.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-BIND.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/skill/domain/binding.ts
packages/sdk/test/fixtures/item-20/binding.v1.json
packages/sdk/test/item-20/p0/binding.test.ts
```

禁止改 001-A～K / INLINE / EXEC / CAP 产品函数体。禁止占用 `FX-ITEM-20-001`～`025`。禁止把 001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。

禁止键：`dependsOn` / `capabilityRef` / `onError` / `deadlineMs` / `id` / `steps` / `fingerprint` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-20-028

**Surface：** `packages/sdk/src/skill/domain/binding.ts#validateFiniteSkillBindingV1`。无 public export。

**输入 / 输出：** closed `{ binding }` → frozen `{ from, sourcePointer, targetPointer }`。

**稳定错误：** `SKILL_INVALID_MANIFEST`。

**Mock / 消费方：** focused `FX-ITEM-20-026`。001-J 回归。后继 DAG 成员。不要冻 001 整页。

**版本：** `1`。JSON Pointer 解析器 / step id 文法 / persist / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不解析 pointer。

## 7. 验收

`binding.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-20-026",contractVersion:1,cases:[...]}`。至少：

| id | expected |
|---|---|
| `legal-args` | `from={kind:args}` + 两 pointer → `ok` |
| `legal-step` | `from={kind:step,stepId}` + `/` pointer → `ok` |
| `unknown-from` | `from.kind=value` → `SKILL_INVALID_MANIFEST` |
| `extra-depends` | binding 含 `dependsOn` → `SKILL_INVALID_MANIFEST` |
| `empty-source` | `sourcePointer=""` → `SKILL_INVALID_MANIFEST` |
| `extra-root` | 根含 `id` → `SKILL_INVALID_MANIFEST` |
| `nul-target` | focused 另证 target 含 NUL → `SKILL_INVALID_MANIFEST` |

fixture 至少含前六案；NUL 放 focused 另证。另证：源码含 `classifyFiniteStepBindingFromV1` 调用；不得含 `validateFiniteStepCapabilityRefV1` / `sha256Digest` / `new Date` / `from "../../host` / JSON Pointer 解析器。001-J 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-20/p0/binding.test.ts packages/sdk/test/item-20/p0/binding-from.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/skill/domain/binding.ts packages/sdk/test/item-20/p0/binding.test.ts
git diff --check -- packages/sdk/src/skill/domain/binding.ts packages/sdk/test/fixtures/item-20/binding.v1.json packages/sdk/test/item-20/p0/binding.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 001-J；不调 CAP / EXEC
- [x] args/step 合法；unknown from / extra / 空 pointer 为 `SKILL_INVALID_MANIFEST`
- [x] 不改 001-A～K / INLINE / EXEC / CAP 产品；001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 JSON Pointer 解析器 / step id 文法 / persist / 把 001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001 整页保持 blocked。
