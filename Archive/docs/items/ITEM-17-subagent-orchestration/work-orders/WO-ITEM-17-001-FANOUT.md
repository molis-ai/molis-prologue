# WO-ITEM-17-001-FANOUT Subagent spawn depth/concurrency Domain

> 本页是 ACT-ITEM-17-001 的 **001-FANOUT** 唯一开工入口。实现者只读本页、CTR-ITEM-17-027、合同 CTR-ITEM-17-001 的 P0 `maxConcurrentAgentsPerSession=8` 与 spawn depth=1。这是一份可独立观察的 **Domain** 切片：闭集 `{ parentDepth, activeChildCount }` → 允许 freeze 或稳定拒绝。**不是** classify 微 WO。**不是** persist。**不是** fingerprint。**不是** budget 四键。**不得把 17-001 / 10-002 / 08-004 整页标 ready。** 不得改 001-LINK / 001-A～G 产品。不得占用 `FX-ITEM-17-001`～`020`。字母名是 **`FANOUT`**，不要用 `H`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-17` / `ACT-ITEM-17-001` 切片 `17-001-FANOUT` / `CTR-ITEM-17-027` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 8/8 + 001-LINK 7/7；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `validateSpawnFanoutV1`。**不覆盖** spawn persist、budget、fingerprint、001 整页 |
| 已完成前置 | `WO-ITEM-17-001-LINK` `done/accepted`。本刀不调用 LINK |
| 直接后继 | [`WO-ITEM-17-001-BUDGET`](./WO-ITEM-17-001-BUDGET.md) 领取 budget 四键。leftover spawn persist 仍开。001 整页仍 blocked |
| 迁移分类 | `适配复用` CTR-001 已写死 8/1 两界；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` P0 concurrent=8、depth=1 | **closed** |
| `02` spawn persist / Session mint | **out of scope** |
| `03` `SubagentBudget` 四键 / fingerprint | **out of scope** |
| `04` 17-001 / 10-002 / 08-004 整页 | **out of scope** |

本页关闭 001 leftover 的 **spawn depth/concurrency Domain 半边**。budget / persist 仍开。不把 001 标 ready。不发明 `SUBAGENT_FANOUT_EXCEEDED`。

## 1. 功能与目标

给 spawn 一条同步 Domain 门：closed `{ parentDepth, activeChildCount }` → 冻结允许计数或稳定错误。不写 Store，不算 digest，不读 `Date`。超过深度或并发时，在创建 Session/Operation 前拒绝。

- 根闭集恰好两键：`parentDepth`、`activeChildCount`
- 二者必须是 `Number.isInteger`、finite、safe integer、禁止 `-0`
- `parentDepth` 必须是 `0`（P0 深度 1：只有根 Session 可 spawn；child 不能再 spawn）
- `activeChildCount` 必须是 `0..7`（已有 8 个则下一 spawn 拒绝）
- extra-key / accessor / 非 `Object.prototype` / 非整数 / `-0` / `parentDepth!==0` / `activeChildCount` 越界 → `SUBAGENT_ASSIGNMENT_INVALID`
- 不发明新错误码。不发 `SUBAGENT_BUDGET_INVALID`
- 无 `Date`；不 import `session/**` / `host/` / `agent/**`
- **禁止** `sha256Digest` / `AtomicStore` / LINK / budget 字段

成功：

```text
{
  status: "ok",
  value: {
    parentDepth: 0,
    activeChildCount,
    maxDepth: 1,
    maxConcurrent: 8
  }
}
```

`maxDepth` / `maxConcurrent` 是合同字面，不是输入键。

### 1.1 非目标

spawn persist；budget 四键；fingerprint；ParentLink（已由 LINK 关）；Worker lease；001 整页。

## 2. 必要背景与系统边界

001 leftover 在 LINK 之后仍开 spawn / budget。合同已写死 P0 concurrent=8、depth=1。本刀只关这两界，不解预算 token/turns。架构 `classifyPath` 只认 `subagent/domain/`。

## 3. 架构位置与调用链

```text
validateSpawnFanoutV1({ parentDepth, activeChildCount })
→ 根闭集
→ 两整数界
→ freeze 或 SUBAGENT_ASSIGNMENT_INVALID
```

无 public facade。无 Promise。无 Port。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-17-subagent-orchestration/contract.md
docs/items/ITEM-17-subagent-orchestration/behavior.md
docs/items/ITEM-17-subagent-orchestration/README.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001-LINK.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001-FANOUT.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/subagent/domain/spawn-fanout.ts
packages/sdk/test/fixtures/item-17/spawn-fanout.v1.json
packages/sdk/test/item-17/p0/spawn-fanout.test.ts
```

禁止改 001-LINK / 001-A～G 产品。禁止占用 `FX-ITEM-17-001`～`020`。禁止把 001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。

禁止键：`fingerprint` / `budget` / `callback` / `execute` / `grant` / `path` / `latest` / `owner` / `childRef` / `parentLink`。

## 5. Contract

### CTR-ITEM-17-027

**Surface：** `packages/sdk/src/subagent/domain/spawn-fanout.ts#validateSpawnFanoutV1`。无 public export。

**输入 / 输出：** closed `{ parentDepth, activeChildCount }` → frozen `{ parentDepth, activeChildCount, maxDepth:1, maxConcurrent:8 }`。

**稳定错误：** `SUBAGENT_ASSIGNMENT_INVALID`。不发 `SUBAGENT_BUDGET_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-17-021`。001-LINK 回归。不要冻 001 整页。

**版本：** `1`。spawn persist / budget / fingerprint / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数。不 persist。

## 7. 验收

`spawn-fanout.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-17-021",contractVersion:1,cases:[...]}`。至少：

| id | expected |
|---|---|
| `legal-zero` | `parentDepth=0` `activeChildCount=0` → `ok`，`maxConcurrent=8` |
| `legal-seven` | `activeChildCount=7` → `ok` |
| `extra-key` | 根 extra → `SUBAGENT_ASSIGNMENT_INVALID` |
| `child-spawn` | `parentDepth=1` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `at-cap` | `activeChildCount=8` → `SUBAGENT_ASSIGNMENT_INVALID` |

另证：`activeChildCount=-0` 在 focused 测为非法；源码不含 `sha256Digest` / `new Date` / `AtomicStore` / `from "../../session` / `from "../../host`。001-LINK 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-17/p0/spawn-fanout.test.ts packages/sdk/test/item-17/p0/parent-link.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/subagent/domain/spawn-fanout.ts packages/sdk/test/item-17/p0/spawn-fanout.test.ts
git diff --check -- packages/sdk/src/subagent/domain/spawn-fanout.ts packages/sdk/test/fixtures/item-17/spawn-fanout.v1.json packages/sdk/test/item-17/p0/spawn-fanout.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；I/O=0；不 persist；不算 SHA
- [x] 0 与 7 合法；depth=1 或 count=8 拒绝；extra-key 拒绝
- [x] 不改 LINK / A～G 产品；001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 spawn persist / budget / fingerprint，或把 17-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001 整页保持 blocked。
