# WO-ITEM-17-001-SPAWN spawn 信封 Domain（无 persist / 不发明 kind-codec-tag）

> 本页是 ACT-ITEM-17-001 的 **001-SPAWN** 唯一开工入口。实现者只读本页、CTR-ITEM-17-029、CTR-001 `SpawnSubagentInput` 必填键、已验收 [`001-LINK`](./WO-ITEM-17-001-LINK.md) / [`001-BUDGET`](./WO-ITEM-17-001-BUDGET.md)、002-A / 011-C `idempotencyKey` 界。这是一份可独立观察的 **Domain** 切片：闭集必填 spawn 信封 → 冻结预备或稳定错误。**必须调用** `validateParentLinkV1` 与 `validateSubagentBudgetV1`。**不是** persist。**不是** 发明 kind/codec/fingerprint tag。**不是** journal。**不是** FANOUT 再包一层。**不是** classify 微 WO。**不是** 017 ledger。**不得把 17-001 / 09-001 / 09-002 整页标 ready。** 不得改 LINK / FANOUT / BUDGET / A～G 产品函数体。不得占用 `FX-ITEM-17-001`～`022`。字母名是 **`SPAWN`**，不要用 `H`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-17` / `ACT-ITEM-17-001` 切片 `17-001-SPAWN` / `CTR-ITEM-17-029` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 8/8 + 001-BUDGET 8/8；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `prepareSubagentSpawnV1`。**不覆盖** Store、FANOUT、可选覆盖字段、001 整页 |
| 已完成前置 | `WO-ITEM-17-001-BUDGET` `done/accepted`。必须调用 LINK / BUDGET |
| 直接后继 | leftover spawn characterRef 信封已由 [`WO-ITEM-17-001-CHAR`](./WO-ITEM-17-001-CHAR.md) 领取。leftover spawn refinement 信封已由 [`WO-ITEM-17-001-TONE`](./WO-ITEM-17-001-TONE.md) 领取。leftover spawn persist / modelResolution / toolAllowlist 仍开。001 整页仍 blocked |
| 迁移分类 | `适配复用` CTR-001 必填键 + LINK + BUDGET + 002-A key 界；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` CTR-001 必填键 + LINK/BUDGET | **closed**（本刀 leftover 钉信封） |
| `02` persist / kind / codec / fingerprint tag / journal | **out of scope** |
| `03` FANOUT / 可选 character/model/tool/skill/permission/refinement | **out of scope** |
| `04` 17-001 / 09-001 / 09-002 整页 | **out of scope** |

本页关闭 001 leftover 的 **spawn 必填信封 Domain 半边**。不 persist。不发明 tag。不把 001 标 ready。

## 1. 功能与目标

给 spawn 一条同步 Domain 信封校验：closed 必填键 → 冻结预备或稳定错误。不写 Store，不算 digest，不读 `Date`。

### 1.1 leftover 钉

根闭集恰好五键：

- `parentSessionRef` / `parentOperationRef` / `assignmentRef`：原样交给 `validateParentLinkV1`
- `budget`：原样交给 `validateSubagentBudgetV1`
- `idempotencyKey`：UTF-8 `1..256`，无 NUL / unpaired surrogate（002-A / 011-C leftover）

必须先核 key，再 LINK，再 BUDGET。禁止复制 LINK / BUDGET 函数体。

- extra-key / 缺键 / 坏 key / 根带 `fingerprint` / 根带 `characterRef` 等未钉可选键 → `SUBAGENT_ASSIGNMENT_INVALID`，LINK=0，BUDGET=0
- LINK 错误原样返回，BUDGET=0
- BUDGET 错误原样返回
- 不发明 `SUBAGENT_SPAWN_INVALID`。不发 `SUBAGENT_CAPABILITY_ESCALATION`
- 不调 FANOUT。不发明 `prologue.subagent.*` tag
- 无 `Date`；不 import `session/**` / `host/` / `agent/**` / `taskboard/**` / `model/**`
- **禁止** `sha256Digest` / `AtomicStore` / persist / journal

成功 `{ status:"ok", value:{ parentLink, budget, idempotencyKey } }`。`parentLink` / `budget` 用 LINK / BUDGET 冻结值。

优先级：根信封 → key → LINK → BUDGET。

### 1.2 非目标

persist；kind/codec/tag；journal；FANOUT；可选覆盖字段；017 ledger；001 整页。

## 2. 必要背景与系统边界

CTR-001 必填 `parentSessionRef` / `parentOperationRef` / `assignmentRef` / `budget` / `idempotencyKey`。可选覆盖字段未 leftover 钉，本刀当 extra。FANOUT 是运行时观察，不在 Spawn 信封上。架构 `classifyPath` 只认 `subagent/domain/`。

## 3. 架构位置与调用链

```text
prepareSubagentSpawnV1({ parentSessionRef, parentOperationRef, assignmentRef, budget, idempotencyKey })
→ 根五键闭集
→ idempotencyKey 界
→ validateParentLinkV1(...)
→ validateSubagentBudgetV1(budget)
→ freeze 或稳定错误
```

无 public facade。无 Promise。无 Port。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-17-subagent-orchestration/contract.md
docs/items/ITEM-17-subagent-orchestration/behavior.md
docs/items/ITEM-17-subagent-orchestration/README.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001-BUDGET.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001-SPAWN.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/subagent/domain/spawn.ts
packages/sdk/test/fixtures/item-17/spawn.v1.json
packages/sdk/test/item-17/p0/spawn.test.ts
```

禁止改 LINK / FANOUT / BUDGET / A～G 产品函数体。禁止占用 `FX-ITEM-17-001`～`022`。禁止把 001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。

禁止键：`fingerprint` / `callback` / `execute` / `grant` / `path` / `latest` / `owner` / `parentDepth` / `activeChildCount` / `characterRef` / `modelResolution` / `toolAllowlist` / `skillRefs` / `permissionProfile` / `refinement` / `store` / `journal`。

## 5. Contract

### CTR-ITEM-17-029

**Surface：** `packages/sdk/src/subagent/domain/spawn.ts#prepareSubagentSpawnV1`。无 public export。

**输入 / 输出：** closed 五键 → frozen `{ parentLink, budget, idempotencyKey }`。

**稳定错误：** `SUBAGENT_ASSIGNMENT_INVALID`、`SUBAGENT_BUDGET_INVALID`。不发 persist / journal 码。

**Mock / 消费方：** focused `FX-ITEM-17-023`。001-BUDGET 回归。不要冻 001 整页。

**版本：** `1`。persist / kind / codec / tag / journal / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数。不 persist。

## 7. 验收

`spawn.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-17-023",contractVersion:1,cases:[...]}`。至少：

| id | expected |
|---|---|
| `legal-min` | 五键合法 → `ok` |
| `extra-key` | 根 extra → `SUBAGENT_ASSIGNMENT_INVALID` |
| `missing-key` | 缺 `idempotencyKey` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `zero-turns` | `budget.maxTurns=0` → `SUBAGENT_BUDGET_INVALID` |
| `bad-session-kind` | session kind 错 → `SUBAGENT_ASSIGNMENT_INVALID` |

另证：空 key / NUL key 非法；源码必须调用 `validateParentLinkV1(` 与 `validateSubagentBudgetV1(`；不含 `sha256Digest` / `new Date` / `AtomicStore` / `prologue.subagent` / `from "../../session` / `from "../../host`。001-BUDGET 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-17/p0/spawn.test.ts packages/sdk/test/item-17/p0/budget.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/subagent/domain/spawn.ts packages/sdk/test/item-17/p0/spawn.test.ts
git diff --check -- packages/sdk/src/subagent/domain/spawn.ts packages/sdk/test/fixtures/item-17/spawn.v1.json packages/sdk/test/item-17/p0/spawn.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 LINK / BUDGET；不 persist；不发明 tag
- [x] 五键合法 ok；extra / 缺 key 为 `SUBAGENT_ASSIGNMENT_INVALID`；坏 budget 为 `SUBAGENT_BUDGET_INVALID`
- [x] 不改 LINK / BUDGET 产品；001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 persist / kind / codec / tag / journal，或把 17-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认本页 `ready / ready`。001 整页仍 blocked。
2. 新建 `spawn.ts` + FX-023 + focused。
3. 跑 §7。不得 commit。
