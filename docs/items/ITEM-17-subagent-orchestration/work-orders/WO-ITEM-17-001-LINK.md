# WO-ITEM-17-001-LINK Subagent ParentLink Domain（三键闭集，无 persist / fingerprint）

> 本页是 ACT-ITEM-17-001 的 **001-LINK** 唯一开工入口。实现者只读本页、CTR-ITEM-17-026、合同 `ParentLink`。这是一份可独立观察的 **Domain** 切片：闭集 parent link → 冻结三 ref 或稳定错误。**不是** classify 微 WO。**不是** persist。**不是** fingerprint tag。**不得把 17-001 / 10-002 / 08-004 整页标 ready。** 不得改 001-A～G 产品。不得占用 `FX-ITEM-17-001`～`019`。字母名是 **`LINK`**，不要用 `H`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-17` / `ACT-ITEM-17-001` 切片 `17-001-LINK` / `CTR-ITEM-17-026` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 7/7 + 001-G 8/8；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `validateParentLinkV1`。**不覆盖** spawn、budget、fingerprint、001 整页 |
| 已完成前置 | `WO-ITEM-17-001-A`～`001-G` `done/accepted`。本刀不调用它们 |
| 直接后继 | [`WO-ITEM-17-001-FANOUT`](./WO-ITEM-17-001-FANOUT.md) 领取 spawn 两界。001 整页仍 blocked。不得把 17-001 / 10-002 / 08-004 标 ready |
| 迁移分类 | `适配复用` 合同 `ParentLink` + 已验收 ExactRef 闭集；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 合同 `ParentLink` 三键 | **closed** |
| `02` spawn / budget / persist | **out of scope** |
| `03` `frozenResolutionFingerprint` / `effectiveCapabilityFingerprint` | **out of scope** |
| `04` 17-001 / 10-002 / 08-004 整页 | **out of scope** |

本页关闭 001 leftover 的 **ParentLink 闭集 Domain 半边**。spawn / budget 仍开。不把 001 标 ready。不发明 digest。

## 1. 功能与目标

给 child→parent 一条同步 Domain 校验：closed `ParentLink` → 冻结三 ref 或稳定错误。不写 Store，不算 digest，不读 `Date`。

- 根闭集恰好三键：`parentSessionRef`、`parentOperationRef`、`assignmentRef`
- `parentSessionRef.kind="session"`
- `parentOperationRef.kind="operation"`
- `assignmentRef.kind="task-assignment"`
- 每条 ref 闭集 `{kind,id,revision}`；id 文法同已验收 ExactRef；revision `1..2147483647` 非 `-0`
- extra-key / accessor / 非 `Object.prototype` / 缺键 / 错 kind / 坏 id → `SUBAGENT_ASSIGNMENT_INVALID`
- 不发明 `SUBAGENT_PARENT_LINK_INVALID`。不发 `SUBAGENT_BUDGET_INVALID` / `SUBAGENT_CAPABILITY_ESCALATION`
- 无 `Date`；不 import `session/**` / `host/` / `agent/**` / `character/**` / `taskboard/**`
- **禁止** `sha256Digest` / `new Date` / `AtomicStore` / fingerprint 字段

成功 `{ status:"ok", value:{ parentSessionRef, parentOperationRef, assignmentRef } }`，递归 freeze。

### 1.1 非目标

spawn / Session mint；budget 四键；fingerprint；persist；Worker lease；001 整页。

## 2. 必要背景与系统边界

001 leftover：spawn / ParentLink / budget。A～G 只关 classify。ParentLink 是合同已写死的三 ref，可独立观察。指纹字段仍无 tag/FRAME，本刀不解。架构 `classifyPath` 只认 `subagent/domain/`。

## 3. 架构位置与调用链

```text
validateParentLinkV1({ parentSessionRef, parentOperationRef, assignmentRef })
→ 根闭集
→ 三 ref kind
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
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001-G.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001-LINK.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/subagent/domain/parent-link.ts
packages/sdk/test/fixtures/item-17/parent-link.v1.json
packages/sdk/test/item-17/p0/parent-link.test.ts
```

禁止改 001-A～G 产品。禁止占用 `FX-ITEM-17-001`～`019`。禁止把 001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。

禁止键：`fingerprint` / `frozenResolutionFingerprint` / `effectiveCapabilityFingerprint` / `budget` / `callback` / `execute` / `grant` / `path` / `latest` / `owner` / `childRef`。

## 5. Contract

### CTR-ITEM-17-026

**Surface：** `packages/sdk/src/subagent/domain/parent-link.ts#validateParentLinkV1`。无 public export。

**输入 / 输出：** closed `ParentLink` → frozen 三 ref。

**稳定错误：** `SUBAGENT_ASSIGNMENT_INVALID`。不发 `SUBAGENT_BUDGET_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-17-020`。001-G 回归。不要冻 001 整页。

**版本：** `1`。spawn / budget / fingerprint / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数。不 persist。

## 7. 验收

`parent-link.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-17-020",contractVersion:1,cases:[...]}`。至少：

| id | expected |
|---|---|
| `legal-link` | 三 ref 合法 → `ok` |
| `extra-key` | 根 extra → `SUBAGENT_ASSIGNMENT_INVALID` |
| `bad-session-kind` | `parentSessionRef.kind=operation` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `missing-assignment` | 缺 `assignmentRef` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `bad-revision` | `assignmentRef.revision=0` → `SUBAGENT_ASSIGNMENT_INVALID` |

另证：源码不含 `sha256Digest` / `new Date` / `AtomicStore` / `from "../../session` / `from "../../host`。001-G 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-17/p0/parent-link.test.ts packages/sdk/test/item-17/p0/synthesis-result-state.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/subagent/domain/parent-link.ts packages/sdk/test/item-17/p0/parent-link.test.ts
git diff --check -- packages/sdk/src/subagent/domain/parent-link.ts packages/sdk/test/fixtures/item-17/parent-link.v1.json packages/sdk/test/item-17/p0/parent-link.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；I/O=0；不 persist；不算 SHA
- [x] 合法三 ref → freeze；extra-key / 错 kind / 缺键 / revision=0 为 `SUBAGENT_ASSIGNMENT_INVALID`
- [x] 不改 001-A～G 产品；001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 spawn / budget / fingerprint，或把 17-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001 整页保持 blocked。
