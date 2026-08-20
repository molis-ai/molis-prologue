# WO-ITEM-20-001-CAP Finite step capabilityRef Domain（无 step id / 无 persist）

> 本页是 ACT-ITEM-20-001 的 **001-CAP** 唯一开工入口。实现者只读本页、CTR-ITEM-20-027、已验收 [`001-EXEC`](./WO-ITEM-20-001-EXEC.md)、公共类型 `FiniteStepCapabilityRef`。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ capabilityRef }` → ExactRef 四 kind。**不是** step id 文法。**不是** classify 微 WO。**不是** 001-EXEC 再包一层。**不是** persist。**不得把 20-001 / 10-002 / 08-004 整页标 ready。** 不得改 001-A～K / INLINE / EXEC 产品函数体。不得占用 `FX-ITEM-20-001`～`024`。字母名是 **`CAP`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-20` / `ACT-ITEM-20-001` 切片 `20-001-CAP` / `CTR-ITEM-20-027` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 8/8 + EXEC 8/8；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | Domain `validateFiniteStepCapabilityRefV1`。**不覆盖** step id / DAG / persist / 001 整页 |
| 已完成前置 | `WO-ITEM-20-001-EXEC` `done/accepted`。本刀不调用 EXEC / INLINE / 001-A |
| 直接后继 | [`WO-ITEM-20-001-BIND`](./WO-ITEM-20-001-BIND.md) 领取 binding 信封。leftover step id 文法 / persist-intent 仍开。001 整页仍 blocked |
| 迁移分类 | `适配复用` 公共类型四 kind ExactRef + 001-INLINE leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 公共类型 `FiniteStepCapabilityRef` 四 kind ExactRef | **closed**（本刀 leftover 钉） |
| `02` step id 文法 / dependsOn / 整步信封 | **out of scope** |
| `03` persist-intent / `prologue.skill.input.v1` | **out of scope** |
| `04` 20-001 / 10-002 / 08-004 整页 | **out of scope** |

本页关闭 001 leftover 的 **finite step capabilityRef Domain** 半边。不把 001 标 ready。step id 文法 / persist-intent 仍开。禁止发明 `prologue.skill.input.v1`。

## 1. 功能与目标

给 finite step 一条同步 Domain 校验：closed `{ capabilityRef }` → 冻结 ExactRef 或稳定错误。不读 step id，不跑 DAG，不 persist。

### 1.1 leftover 钉

根闭集恰好一键：`capabilityRef`。

`capabilityRef` leftover 钉：三键闭集 `{ kind, id, revision }`。

- `kind` leftover 钉自公共类型：`product-function | tool | mcp-tool | pure-transform`
- `id` leftover 钉自 001-INLINE ExactRef：UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`
- `revision` leftover 钉：`1..2147483647` 非 `-0`
- extra-key（含 `steps` / `id` / `dependsOn` / `onError` / `deadlineMs` / `path` / `callback`）/ 缺键 / 未知 kind / 坏 id / 坏 revision → `SKILL_INVALID_MANIFEST`
- 不发明 `SKILL_CAPABILITY_INVALID`
- **禁止**调用 `validateSkillExecutionV1` / `classifyFiniteStepOnErrorV1` / `sha256Digest`
- 无 `Date`；不 import `host/` / `session/**` / `agent/**`

成功 `{ status:"ok", value:{ capabilityRef } }`，递归 freeze。

### 1.2 非目标

step id 文法；dependsOn；整步信封；INLINE；persist-intent；发明 `prologue.skill.input.v1`；001 整页。

## 2. 必要背景与系统边界

公共类型已写死四 kind ExactRef。001-EXEC 只数量不解码成员。本刀只钉 capabilityRef。架构 `classifyPath` 只认 `skill/domain/`。

## 3. 架构位置与调用链

```text
validateFiniteStepCapabilityRefV1({ capabilityRef })
→ 根一键
→ ExactRef 四 kind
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
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-EXEC.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-CAP.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/skill/domain/capability-ref.ts
packages/sdk/test/fixtures/item-20/capability-ref.v1.json
packages/sdk/test/item-20/p0/capability-ref.test.ts
```

禁止改 001-A～K / INLINE / EXEC 产品函数体。禁止占用 `FX-ITEM-20-001`～`024`。禁止把 001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。

禁止键：`steps` / `id` / `dependsOn` / `onError` / `deadlineMs` / `path` / `fingerprint` / `callback` / `execute` / `grant`。

## 5. Contract

### CTR-ITEM-20-027

**Surface：** `packages/sdk/src/skill/domain/capability-ref.ts#validateFiniteStepCapabilityRefV1`。无 public export。

**输入 / 输出：** closed `{ capabilityRef }` → frozen ExactRef 四 kind。

**稳定错误：** `SKILL_INVALID_MANIFEST`。

**Mock / 消费方：** focused `FX-ITEM-20-025`。001-EXEC 回归。后继 DAG 成员。不要冻 001 整页。

**版本：** `1`。step id 文法 / persist / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数。不 persist。

## 7. 验收

`capability-ref.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-20-025",contractVersion:1,cases:[...]}`。至少：

| id | expected |
|---|---|
| `legal-tool` | `kind=tool` 合法 ref → `ok` |
| `legal-mcp` | `kind=mcp-tool` 合法 ref → `ok` |
| `unknown-kind` | `kind=skill` → `SKILL_INVALID_MANIFEST` |
| `extra-key` | 根 extra → `SKILL_INVALID_MANIFEST` |
| `empty-id` | `id=""` → `SKILL_INVALID_MANIFEST` |
| `neg-zero-rev` | focused 另证 `revision=-0` → `SKILL_INVALID_MANIFEST` |

fixture 至少含前五案；`-0` 因 JSON 无法表达，放 focused 另证。另证：源码不含 `validateSkillExecutionV1` / `sha256Digest` / `new Date` / `from "../../host`。001-EXEC 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-20/p0/capability-ref.test.ts packages/sdk/test/item-20/p0/execution.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/skill/domain/capability-ref.ts packages/sdk/test/item-20/p0/capability-ref.test.ts
git diff --check -- packages/sdk/src/skill/domain/capability-ref.ts packages/sdk/test/fixtures/item-20/capability-ref.v1.json packages/sdk/test/item-20/p0/capability-ref.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；不调 EXEC；不解码 step id
- [x] tool/mcp-tool 合法；未知 kind / extra / 空 id 为 `SKILL_INVALID_MANIFEST`
- [x] 不改 001-A～K / INLINE / EXEC 产品；001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 step id 文法 / persist / 把 001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001 整页保持 blocked。
