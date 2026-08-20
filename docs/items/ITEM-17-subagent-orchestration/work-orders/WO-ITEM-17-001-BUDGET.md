# WO-ITEM-17-001-BUDGET SubagentBudget 四键 Domain

> 本页是 ACT-ITEM-17-001 的 **001-BUDGET** 唯一开工入口。实现者只读本页、CTR-ITEM-17-028、合同 `SubagentBudget` 与 `SUBAGENT_BUDGET_INVALID`。这是一份可独立观察的 **Domain** 切片：闭集四键 → 冻结预算或稳定错误。**不是** classify 微 WO。**不是** persist。**不是** fingerprint。**不是** 017 ledger / reserve / settle。**不得把 17-001 / 09-001 / 09-002 整页标 ready。** 不得改 001-FANOUT / LINK / A～G 产品。不得占用 `FX-ITEM-17-001`～`021`。字母名是 **`BUDGET`**，不要用 `H`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-17` / `ACT-ITEM-17-001` 切片 `17-001-BUDGET` / `CTR-ITEM-17-028` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 8/8 + 001-FANOUT 8/8；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `validateSubagentBudgetV1`。**不覆盖** spawn persist、FANOUT、fingerprint、001 整页 |
| 已完成前置 | `WO-ITEM-17-001-FANOUT` `done/accepted`。本刀不调用 FANOUT / LINK |
| 直接后继 | [`WO-ITEM-17-001-SPAWN`](./WO-ITEM-17-001-SPAWN.md) 领取 spawn 必填信封。001 整页仍 blocked |
| 迁移分类 | `适配复用` 合同四键 + CTR-007 `SUBAGENT_BUDGET_INVALID`；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 合同四键 + `SUBAGENT_BUDGET_INVALID` | **closed** |
| `02` spawn persist / Session mint | **out of scope** |
| `03` fingerprint / 017 ledger | **out of scope** |
| `04` 17-001 / 09-001 / 09-002 整页 | **out of scope** |

本页关闭 001 leftover 的 **budget 四键 Domain 半边**。spawn persist 仍开。不把 001 标 ready。不发明 duration 专属上限。

## 1. 功能与目标

给 spawn 一条同步 Domain 预算校验：closed `SubagentBudget` → 冻结四元组或稳定错误。不写 Store，不算 digest，不读 `Date`。

- 根闭集恰好四键：`maxTurns`、`maxModelTokens`、`maxToolCalls`、`maxDurationMs`
- 四键都必须是 `Number.isInteger`、finite、safe integer、禁止 `-0`
- 每键范围 leftover 钉：`1..9007199254740991`（正安全整数；不发明 `300000` 墙钟上限）
- extra-key / accessor / 非 `Object.prototype` / 缺键 / `0` / 负数 / 非整数 → `SUBAGENT_BUDGET_INVALID`
- 不发明 `SUBAGENT_BUDGET_LIMIT_INVALID`。不发 `SUBAGENT_ASSIGNMENT_INVALID`
- 无 `Date`；不 import `session/**` / `host/` / `model/**`
- **禁止** `sha256Digest` / `AtomicStore` / FANOUT / LINK

成功 `{ status:"ok", value:{ maxTurns, maxModelTokens, maxToolCalls, maxDurationMs } }`，递归 freeze。

### 1.1 非目标

spawn persist；FANOUT 两界（已关）；fingerprint；017 ledger / reserve / settle；SynthesisBudget；001 整页。

## 2. 必要背景与系统边界

001 leftover 在 FANOUT 之后仍开 spawn persist / budget。合同已命名四键和 `SUBAGENT_BUDGET_INVALID`。本刀只关四键闭集与正安全整数，不解 persist。架构 `classifyPath` 只认 `subagent/domain/`。

## 3. 架构位置与调用链

```text
validateSubagentBudgetV1({ maxTurns, maxModelTokens, maxToolCalls, maxDurationMs })
→ 根闭集
→ 四键正安全整数
→ freeze 或 SUBAGENT_BUDGET_INVALID
```

无 public facade。无 Promise。无 Port。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-17-subagent-orchestration/contract.md
docs/items/ITEM-17-subagent-orchestration/behavior.md
docs/items/ITEM-17-subagent-orchestration/README.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001-FANOUT.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001-BUDGET.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/subagent/domain/budget.ts
packages/sdk/test/fixtures/item-17/budget.v1.json
packages/sdk/test/item-17/p0/budget.test.ts
```

禁止改 FANOUT / LINK / A～G 产品。禁止占用 `FX-ITEM-17-001`～`021`。禁止把 001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。

禁止键：`fingerprint` / `callback` / `execute` / `grant` / `path` / `latest` / `owner` / `parentDepth` / `activeChildCount`。

## 5. Contract

### CTR-ITEM-17-028

**Surface：** `packages/sdk/src/subagent/domain/budget.ts#validateSubagentBudgetV1`。无 public export。

**输入 / 输出：** closed 四键 → frozen 四元组。

**稳定错误：** `SUBAGENT_BUDGET_INVALID`。不发 `SUBAGENT_ASSIGNMENT_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-17-022`。001-FANOUT 回归。不要冻 001 整页。

**版本：** `1`。spawn persist / fingerprint / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数。不 persist。

## 7. 验收

`budget.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-17-022",contractVersion:1,cases:[...]}`。至少：

| id | expected |
|---|---|
| `legal-min` | 四键皆 `1` → `ok` |
| `extra-key` | 根 extra → `SUBAGENT_BUDGET_INVALID` |
| `zero-turns` | `maxTurns=0` → `SUBAGENT_BUDGET_INVALID` |
| `missing-duration` | 缺 `maxDurationMs` → `SUBAGENT_BUDGET_INVALID` |
| `float-tokens` | `maxModelTokens=1.5` → `SUBAGENT_BUDGET_INVALID` |

另证：`maxTurns=-0` 在 focused 测为非法；源码不含 `sha256Digest` / `new Date` / `AtomicStore` / `from "../../session` / `from "../../model`。001-FANOUT 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-17/p0/budget.test.ts packages/sdk/test/item-17/p0/spawn-fanout.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/subagent/domain/budget.ts packages/sdk/test/item-17/p0/budget.test.ts
git diff --check -- packages/sdk/src/subagent/domain/budget.ts packages/sdk/test/fixtures/item-17/budget.v1.json packages/sdk/test/item-17/p0/budget.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；I/O=0；不 persist；不算 SHA
- [x] 四键 `1` 合法；0 / extra / 缺键 / 小数 为 `SUBAGENT_BUDGET_INVALID`
- [x] 不改 FANOUT / LINK 产品；001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 spawn persist / fingerprint，或把 17-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001 整页保持 blocked。
