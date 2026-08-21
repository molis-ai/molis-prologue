# WO-ITEM-17-001-QUOTA Subagent snapshot budget 信封 Domain（无 persist / 无 tag / 无 digest）

> 本页是 ACT-ITEM-17-001 的 **001-QUOTA** 唯一开工入口。实现者只读本页、CTR-ITEM-17-037、公共类型 `SubagentSnapshot` 的 TIE 七键 + `budget`、已验收 [`001-TIE`](./WO-ITEM-17-001-TIE.md) / [`001-BUDGET`](./WO-ITEM-17-001-BUDGET.md)。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ schemaVersion, ref, revision, state, childSessionRef, childOperationRef, parentLink, budget }` → **必须抽出** TIE 七键，**必须抽出** nested `budget` 调用 BUDGET。**不是** TIE 再包一层 parentLink。**不是** 独立 `{ budget }` wrap。**不是** 抽出 SNAP。**不是** 抽出 LINK。**不是** 抽出 HANDLE。**不是** 抽出 SPAWN。**不是** 把 `budget` 摊成根 `maxTurns`。**不是** persist。**不是** leftover 钉 fingerprint digest。**不是** leftover 钉 reservedUsage。**不是** classify 微 WO。**不得把 17-001 / 09-001 / 09-002 / 20-001 / 16-001 整页标 ready。** 不得改 LINK / FANOUT / BUDGET / SPAWN / CHAR / RESULT / COMMIT / HANDLE / TONE / SNAP / TIE / A～G 产品函数体。不得占用 `FX-ITEM-17-001`～`030`。字母名是 **`QUOTA`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-17` / `ACT-ITEM-17-001` 切片 `17-001-QUOTA` / `CTR-ITEM-17-037` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + TIE 12/12；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `validateSubagentSnapshotQuotaV1`。**不覆盖** persist / tag / fingerprint digest / reservedUsage / 001 整页 |
| 已完成前置 | `WO-ITEM-17-001-TIE` `done/accepted`。`WO-ITEM-17-001-BUDGET` `done/accepted`。本刀必须调用 TIE 与 BUDGET。不得把 `budget` 喂给 TIE。**禁止**调用 SNAP / LINK / HANDLE / SPAWN / CHAR / TONE |
| 直接后继 | leftover snapshot pendingRef 信封已由 [`WO-ITEM-17-001-HOLD`](./WO-ITEM-17-001-HOLD.md) 领取。leftover fingerprint digest / persist / reservedUsage / eventCursor 仍开。001 整页仍 blocked。不得把 17-001 / 09-001 / 09-002 / 20-001 / 16-001 标 ready |
| 迁移分类 | `适配复用` 001-TIE + 001-BUDGET leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 八键 TIE 七键 + nested `budget` leftover | **closed**（本刀 leftover 钉） |
| `02` persist / kind / codec / fingerprint tag | **out of scope** |
| `03` reservedUsage / fingerprint digest / 转移表 | **out of scope** |
| `04` 17-001 / 09-001 / 09-002 / 20-001 / 16-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **Subagent snapshot budget 信封 Domain** 半边。不把 001 标 ready。persist / digest 仍开。禁止独立 `{ budget }` wrap。禁止抽出 SNAP。禁止抽出 LINK。禁止抽出 HANDLE。禁止抽出 SPAWN。禁止发明 `SUBAGENT_QUOTA_INVALID`。禁止 `new Date`。禁止把 `budget` 摊到根 `maxTurns`。禁止缺 `budget` 退回 TIE。

TIE 已收口七键，把 `budget` 当 extra（FORBIDDEN 含 `budget`）。公共类型写必填 `budget: SubagentBudget`。本刀 leftover 钉 nested SubagentBudget 为新信封必填键。本刀独立可观察：TIE 合法七键对本刀非法。本刀合法八键对 TIE 非法。SNAP 合法六键对本刀非法。BUDGET 合法四键作为根对本刀非法。

## 1. 功能与目标

给 Subagent snapshot 一条同步 Domain：closed 八键 → 抽出 TIE 七键，抽出 nested `budget` 调 BUDGET，冻结 TIE 成功值 + `budget` 或稳定错误。不 persist，不算 digest，不读 Date。

### 1.1 leftover 钉

根闭集恰好八键：`schemaVersion`、`ref`、`revision`、`state`、`childSessionRef`、`childOperationRef`、`parentLink`、`budget`。

优先级：根信封 → 抽出 TIE 七键 → leftover 钉 nested `budget` 调 BUDGET。

- **必须**调用 `validateSubagentSnapshotTieV1`。只传 TIE 七键。TIE / SNAP / LINK 错误原样返回。**禁止**把 `budget` 放进喂给 TIE 的对象
- **必须**调用 `validateSubagentBudgetV1`。只传根 `budget`。BUDGET 错误原样返回（含 `SUBAGENT_BUDGET_INVALID`）。**禁止**把 TIE 七键喂给 BUDGET
- **禁止**把同一根对象整包喂给 TIE 或 BUDGET
- **禁止**独立闭集 `{ budget }`（BUDGET wrap 过薄）。**禁止**独立 TIE 七键 wrap（TIE 已验收）
- **禁止**调用 `validateSubagentSnapshotCoreV1` / `validateParentLinkV1` / `validateSubagentHandleCoreV1` / `prepareSubagentSpawnV1` / `validateSubagentSpawnCharacterV1` / `validateSubagentSpawnToneV1`
- **禁止**把 `budget` 摊成根 `maxTurns` / `maxModelTokens` / `maxToolCalls` / `maxDurationMs`（那是 BUDGET 根形，对本公共类型不诚实）
- nested `budget` 走 BUDGET 四键 `{ maxTurns, maxModelTokens, maxToolCalls, maxDurationMs }`。不内联正整数
- extra-key including `assignmentRef` / `replayed` / `frozenResolutionFingerprint` / `effectiveCapabilityFingerprint` / `reservedUsage` / `eventCursor` / `pendingRef` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `SUBAGENT_ASSIGNMENT_INVALID`
- TIE 合法七键缺 `budget` → 本刀 `SUBAGENT_ASSIGNMENT_INVALID`（TIE 会接受；本刀独立可观察）
- 本刀合法八键对 TIE 非法（TIE extra `budget`）
- SNAP 合法六键出现在根 → 本刀 `SUBAGENT_ASSIGNMENT_INVALID`
- BUDGET 合法四键作为根 → 本刀 `SUBAGENT_ASSIGNMENT_INVALID`
- 不发明 `SUBAGENT_QUOTA_INVALID` / `SUBAGENT_TIE_INVALID` / `SUBAGENT_SNAPSHOT_INVALID`。TIE / BUDGET 错误原样
- **禁止** leftover 钉 persist tag / Date / fingerprint digest / reservedUsage
- **禁止**调用 `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `skill/domain` / `delivery/domain` / `checkpoint/domain`

缺必填 → `SUBAGENT_ASSIGNMENT_INVALID`。

成功 `{ status:"ok", value:{ schemaVersion, ref, revision, state, childSessionRef, childOperationRef, parentLink, budget } }`，其中前七键为 TIE frozen 成功值，`budget` 为 BUDGET frozen 成功值。成功值不得含 `reservedUsage` / `replayed`。

### 1.2 非目标

persist；tag；抽出 SNAP；抽出 LINK；抽出 HANDLE；抽出 SPAWN；独立 `{ budget }`；整包喂 TIE；缺 budget 退回 TIE；001 整页。

## 2. 必要背景与系统边界

公共类型已写死必填 `budget: SubagentBudget`。TIE FORBIDDEN 含 `budget`。架构 `classifyPath` 只认 `subagent/domain/`。不 import SNAP / LINK / HANDLE / SPAWN 产品当根校验。

## 3. 架构位置与调用链

```text
validateSubagentSnapshotQuotaV1({ schemaVersion, ref, revision, state, childSessionRef, childOperationRef, parentLink, budget })
→ 根八键
→ extract TIE 七键
→ validateSubagentSnapshotTieV1
→ extract nested budget
→ validateSubagentBudgetV1
→ freeze TIE value + budget 或 SUBAGENT_ASSIGNMENT_INVALID / TIE·BUDGET 原样码
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`SubagentSnapshot.budget`；001-TIE；001-BUDGET；CTR-ITEM-17-007 `SUBAGENT_ASSIGNMENT_INVALID`。禁止发明 `SUBAGENT_QUOTA_INVALID`。禁止占用 `FX-ITEM-17-001`～`030`。禁止调用 SNAP / LINK / HANDLE / SPAWN 产品。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-17-subagent-orchestration/contract.md
docs/items/ITEM-17-subagent-orchestration/behavior.md
docs/items/ITEM-17-subagent-orchestration/README.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001-TIE.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001-QUOTA.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/subagent/domain/snapshot-quota.ts
packages/sdk/test/fixtures/item-17/snapshot-quota.v1.json
packages/sdk/test/item-17/p0/snapshot-quota.test.ts
```

禁止改 LINK / FANOUT / BUDGET / SPAWN / CHAR / RESULT / COMMIT / HANDLE / TONE / SNAP / TIE / A～G 产品函数体。禁止占用 `FX-ITEM-17-001`～`030`。禁止把 17-001 / 09-001 / 09-002 / 20-001 / 16-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。禁止 import `skill/domain` / `delivery/domain` / `checkpoint/domain`。禁止改 ITEM-16 文档或 `checkpoint/domain` 产品。

禁止键：`assignmentRef` / `replayed` / `frozenResolutionFingerprint` / `effectiveCapabilityFingerprint` / `reservedUsage` / `eventCursor` / `pendingRef` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-17-037

**Surface：** `packages/sdk/src/subagent/domain/snapshot-quota.ts#validateSubagentSnapshotQuotaV1`。无 public export。

**输入 / 输出：** closed 八键 → frozen `{ schemaVersion, ref, revision, state, childSessionRef, childOperationRef, parentLink, budget }`。前七键为 TIE frozen 成功值。`budget` 为 BUDGET frozen 成功值。

**稳定错误：** `SUBAGENT_ASSIGNMENT_INVALID` 及 TIE / BUDGET 原样码（含 `SUBAGENT_BUDGET_INVALID`）。本切片不发 `SUBAGENT_QUOTA_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-17-031`。001-TIE 回归。不要冻 001 整页。

**版本：** `1`。persist / tag / 独立 `{ budget }` / 整包喂 TIE / 缺 budget 退回 TIE / 抽出 SNAP/LINK/HANDLE/SPAWN / leftover 钉 digest / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。

## 7. 验收

`snapshot-quota.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-17-031",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | TIE 七键 + `budget.maxTurns=1` → `ok` |
| `extra-hash` | 根含 `fingerprint` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `extra-usage` | 根含 `reservedUsage` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `missing-budget` | 无 `budget` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `missing-link` | 无 `parentLink` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `extra-root` | 根含 `persist` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `extra-cursor` | 根含 `eventCursor` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `zero-turns` | nested `budget.maxTurns=0` → `SUBAGENT_BUDGET_INVALID` |

另证：源码必须含 `validateSubagentSnapshotTieV1` 与 `validateSubagentBudgetV1`。源码不得含 `validateSubagentSnapshotCoreV1` / `validateParentLinkV1` / `validateSubagentHandleCoreV1` / `prepareSubagentSpawnV1` / `SUBAGENT_QUOTA_INVALID` / `SUBAGENT_TIE_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `skill/domain` / `delivery/domain` / `checkpoint/domain`。001-TIE 回归仍绿。TIE 合法七键对本刀非法。本刀合法八键对 TIE 非法。SNAP 合法六键对本刀非法。BUDGET 合法四键作为根对本刀非法。`revision=-0` 在 focused TS 另证，不进 JSON。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-17/p0/snapshot-quota.test.ts packages/sdk/test/item-17/p0/snapshot-tie.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/subagent/domain/snapshot-quota.ts packages/sdk/test/item-17/p0/snapshot-quota.test.ts
git diff --check -- packages/sdk/src/subagent/domain/snapshot-quota.ts packages/sdk/test/fixtures/item-17/snapshot-quota.v1.json packages/sdk/test/item-17/p0/snapshot-quota.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 TIE 与 BUDGET；抽出 TIE 七键与 nested budget，不整包喂；不 persist / digest / Date；不发明 `SUBAGENT_QUOTA_INVALID`；缺 budget 不得退回 TIE；不调用 SNAP / LINK / HANDLE / SPAWN
- [x] legal-min 合法；extra hash/usage/root/cursor；missing-budget / missing-link 为 `SUBAGENT_ASSIGNMENT_INVALID`；zero-turns 为 `SUBAGENT_BUDGET_INVALID`
- [x] 不改 TIE / BUDGET / SNAP / LINK / HANDLE / SPAWN 产品；17-001 / 09-001 / 09-002 / 20-001 / 16-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 persist / tag / 独立 `{ budget }` / 整包喂 TIE / 缺 budget 退回 TIE / 抽出 SNAP 或 LINK 或 HANDLE 或 SPAWN / 把 17-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 17-001 / 09-001 / 09-002 / 20-001 / 16-001 页首为 ready。
