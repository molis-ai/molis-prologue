# WO-ITEM-17-001-HOLD Subagent snapshot pendingRef 信封 Domain（无 persist / 无 tag / 无 digest）

> 本页是 ACT-ITEM-17-001 的 **001-HOLD** 唯一开工入口。实现者只读本页、CTR-ITEM-17-038、公共类型 `SubagentSnapshot` 的 QUOTA 八键 + `pendingRef`、已验收 [`001-QUOTA`](./WO-ITEM-17-001-QUOTA.md)。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ schemaVersion, ref, revision, state, childSessionRef, childOperationRef, parentLink, budget, pendingRef }` → **必须抽出** QUOTA 八键。**不是** QUOTA 再包一层 budget。**不是** 独立 `{ pendingRef }` wrap。**不是** 抽出 TIE。**不是** 抽出 SNAP。**不是** 抽出 BUDGET。**不是** leftover 钉 `eventCursor` identity。**不是** leftover 钉 fingerprint digest。**不是** persist。**不是** classify 微 WO。**不得把 17-001 / 09-001 / 09-002 / 20-001 / 16-001 整页标 ready。** 不得改 LINK / FANOUT / BUDGET / SPAWN / CHAR / RESULT / COMMIT / HANDLE / TONE / SNAP / TIE / QUOTA / A～G 产品函数体。不得占用 `FX-ITEM-17-001`～`031`。字母名是 **`HOLD`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-17` / `ACT-ITEM-17-001` 切片 `17-001-HOLD` / `CTR-ITEM-17-038` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 13/13 + QUOTA 12/12；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `validateSubagentSnapshotHoldV1`。**不覆盖** persist / tag / fingerprint digest / eventCursor / reservedUsage / 001 整页 |
| 已完成前置 | `WO-ITEM-17-001-QUOTA` `done/accepted`。本刀必须调用 QUOTA。不得把 `pendingRef` 喂给 QUOTA。**禁止**调用 TIE / SNAP / LINK / BUDGET / HANDLE / SPAWN / CHAR / TONE |
| 直接后继 | leftover snapshot eventCursor 信封已由 [`WO-ITEM-17-001-CURSOR`](./WO-ITEM-17-001-CURSOR.md) 领取。leftover fingerprint digest / persist / reservedUsage 仍开。001 整页仍 blocked。不得把 17-001 / 09-001 / 09-002 / 20-001 / 16-001 标 ready |
| 迁移分类 | `适配复用` 001-QUOTA + ExactRef leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 九键 QUOTA 八键 + `pendingRef` ExactRef leftover | **closed**（本刀 leftover 钉） |
| `02` persist / kind / codec / fingerprint tag | **out of scope** |
| `03` reservedUsage / eventCursor / fingerprint digest / 转移表 | **out of scope** |
| `04` 17-001 / 09-001 / 09-002 / 20-001 / 16-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **Subagent snapshot pendingRef 信封 Domain** 半边。不把 001 标 ready。persist / digest 仍开。禁止独立 `{ pendingRef }` wrap。禁止抽出 TIE。禁止抽出 SNAP。禁止抽出 BUDGET。禁止发明 `SUBAGENT_HOLD_INVALID`。禁止 `new Date`。禁止 leftover 钉 `eventCursor`（会把 optional `pendingRef` + optional `eventCursor` 绑成双必填）。禁止缺 `pendingRef` 退回 QUOTA。

QUOTA 已收口八键，把 `pendingRef` 当 extra（FORBIDDEN 含 `pendingRef`）。公共类型写 `pendingRef?: ExactRef<"pending">`。本刀 leftover 钉该 ExactRef 为新信封必填键。本刀独立可观察：QUOTA 合法八键对本刀非法。本刀合法九键对 QUOTA 非法。TIE 合法七键对本刀非法。

## 1. 功能与目标

给 Subagent snapshot 一条同步 Domain：closed 九键 → 抽出 QUOTA 八键，leftover 钉 `pendingRef`，冻结 QUOTA 成功值 + `pendingRef` 或稳定错误。不 persist，不算 digest，不读 Date。

### 1.1 leftover 钉

根闭集恰好九键：`schemaVersion`、`ref`、`revision`、`state`、`childSessionRef`、`childOperationRef`、`parentLink`、`budget`、`pendingRef`。

优先级：根信封 → 抽出 QUOTA 八键 → leftover 钉 `pendingRef` ExactRef `"pending"`。

- **必须**调用 `validateSubagentSnapshotQuotaV1`。只传 QUOTA 八键。QUOTA / TIE / BUDGET 错误原样返回。**禁止**把 `pendingRef` 放进喂给 QUOTA 的对象
- **禁止**把同一根对象整包喂给 QUOTA
- **禁止**独立闭集 `{ pendingRef }`（ExactRef wrap 过薄）。**禁止**独立 QUOTA 八键 wrap（QUOTA 已验收）
- **禁止**调用 `validateSubagentSnapshotTieV1` / `validateSubagentSnapshotCoreV1` / `validateParentLinkV1` / `validateSubagentBudgetV1` / `validateSubagentHandleCoreV1` / `prepareSubagentSpawnV1`
- `pendingRef` leftover 钉 `ExactRef<"pending">` 三键 `{ kind, id, revision }`：`kind==="pending"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` 整数 `1..2147483647` 非 `-0`
- 嵌套 ExactRef 读取走空 forbidden 集 `Object.freeze([])`，不得把根 FORBIDDEN 套到嵌套 `*.kind`
- extra-key including `assignmentRef` / `replayed` / `frozenResolutionFingerprint` / `effectiveCapabilityFingerprint` / `reservedUsage` / `eventCursor` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `SUBAGENT_ASSIGNMENT_INVALID`
- QUOTA 合法八键缺 `pendingRef` → 本刀 `SUBAGENT_ASSIGNMENT_INVALID`（QUOTA 会接受；本刀独立可观察）
- 本刀合法九键对 QUOTA 非法（QUOTA extra `pendingRef`）
- TIE 合法七键出现在根 → 本刀 `SUBAGENT_ASSIGNMENT_INVALID`
- 不发明 `SUBAGENT_HOLD_INVALID` / `SUBAGENT_QUOTA_INVALID` / `SUBAGENT_TIE_INVALID`。QUOTA 错误原样（含 `SUBAGENT_BUDGET_INVALID`）
- **禁止** leftover 钉 persist tag / Date / fingerprint digest / eventCursor / reservedUsage
- **禁止**调用 `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `skill/domain` / `delivery/domain` / `checkpoint/domain`

缺必填 → `SUBAGENT_ASSIGNMENT_INVALID`。

成功 `{ status:"ok", value:{ schemaVersion, ref, revision, state, childSessionRef, childOperationRef, parentLink, budget, pendingRef } }`，其中前八键为 QUOTA frozen 成功值，`pendingRef` leftover frozen。成功值不得含 `eventCursor` / `reservedUsage`。

### 1.2 非目标

persist；tag；抽出 TIE；抽出 SNAP；抽出 BUDGET；独立 `{ pendingRef }`；整包喂 QUOTA；缺 pendingRef 退回 QUOTA；leftover 钉 eventCursor；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `pendingRef?: ExactRef<"pending">`。QUOTA FORBIDDEN 含 `pendingRef`。架构 `classifyPath` 只认 `subagent/domain/`。不 import TIE / SNAP / BUDGET / HANDLE 产品当根校验。

## 3. 架构位置与调用链

```text
validateSubagentSnapshotHoldV1({ schemaVersion, ref, revision, state, childSessionRef, childOperationRef, parentLink, budget, pendingRef })
→ 根九键
→ extract QUOTA 八键
→ validateSubagentSnapshotQuotaV1
→ ExactRef pending
→ freeze QUOTA value + pendingRef 或 SUBAGENT_ASSIGNMENT_INVALID / QUOTA 原样码
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`SubagentSnapshot.pendingRef`；001-QUOTA；ExactRef leftover；CTR-ITEM-17-007 `SUBAGENT_ASSIGNMENT_INVALID`。禁止发明 `SUBAGENT_HOLD_INVALID`。禁止占用 `FX-ITEM-17-001`～`031`。禁止调用 TIE / SNAP / LINK / BUDGET / HANDLE / SPAWN 产品。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-17-subagent-orchestration/contract.md
docs/items/ITEM-17-subagent-orchestration/behavior.md
docs/items/ITEM-17-subagent-orchestration/README.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001-QUOTA.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001-HOLD.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/subagent/domain/snapshot-hold.ts
packages/sdk/test/fixtures/item-17/snapshot-hold.v1.json
packages/sdk/test/item-17/p0/snapshot-hold.test.ts
```

禁止改 LINK / FANOUT / BUDGET / SPAWN / CHAR / RESULT / COMMIT / HANDLE / TONE / SNAP / TIE / QUOTA / A～G 产品函数体。禁止占用 `FX-ITEM-17-001`～`031`。禁止把 17-001 / 09-001 / 09-002 / 20-001 / 16-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。禁止 import `skill/domain` / `delivery/domain` / `checkpoint/domain`。禁止改 ITEM-16 文档或 `checkpoint/domain` 产品。

禁止键：`assignmentRef` / `replayed` / `frozenResolutionFingerprint` / `effectiveCapabilityFingerprint` / `reservedUsage` / `eventCursor` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-17-038

**Surface：** `packages/sdk/src/subagent/domain/snapshot-hold.ts#validateSubagentSnapshotHoldV1`。无 public export。

**输入 / 输出：** closed 九键 → frozen `{ schemaVersion, ref, revision, state, childSessionRef, childOperationRef, parentLink, budget, pendingRef }`。前八键为 QUOTA frozen 成功值。

**稳定错误：** `SUBAGENT_ASSIGNMENT_INVALID` 及 QUOTA 原样码（含 `SUBAGENT_BUDGET_INVALID`）。本切片不发 `SUBAGENT_HOLD_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-17-032`。001-QUOTA 回归。不要冻 001 整页。

**版本：** `1`。persist / tag / 独立 `{ pendingRef }` / 整包喂 QUOTA / 缺 pendingRef 退回 QUOTA / 抽出 TIE/SNAP/BUDGET/HANDLE / leftover 钉 digest / leftover 钉 eventCursor / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。

## 7. 验收

`snapshot-hold.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-17-032",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | QUOTA 八键 + `pendingRef.kind="pending"` `id="pend.1"` → `ok` |
| `extra-hash` | 根含 `fingerprint` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `extra-cursor` | 根含 `eventCursor` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `missing-pending` | 无 `pendingRef` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `missing-budget` | 无 `budget` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `wrong-kind` | `pendingRef.kind="session"` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `extra-root` | 根含 `persist` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `extra-usage` | 根含 `reservedUsage` → `SUBAGENT_ASSIGNMENT_INVALID` |

另证：源码必须含 `validateSubagentSnapshotQuotaV1`。源码不得含 `validateSubagentSnapshotTieV1` / `validateSubagentSnapshotCoreV1` / `validateParentLinkV1` / `validateSubagentBudgetV1` / `validateSubagentHandleCoreV1` / `prepareSubagentSpawnV1` / `SUBAGENT_HOLD_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `skill/domain` / `delivery/domain` / `checkpoint/domain`。001-QUOTA 回归仍绿。QUOTA 合法八键对本刀非法。本刀合法九键对 QUOTA 非法。TIE 合法七键对本刀非法。`pendingRef.revision=-0` 在 focused TS 另证，不进 JSON。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-17/p0/snapshot-hold.test.ts packages/sdk/test/item-17/p0/snapshot-quota.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/subagent/domain/snapshot-hold.ts packages/sdk/test/item-17/p0/snapshot-hold.test.ts
git diff --check -- packages/sdk/src/subagent/domain/snapshot-hold.ts packages/sdk/test/fixtures/item-17/snapshot-hold.v1.json packages/sdk/test/item-17/p0/snapshot-hold.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 QUOTA；抽出八键，不整包喂；不 persist / digest / Date；不发明 `SUBAGENT_HOLD_INVALID`；缺 pendingRef 不得退回 QUOTA；不调用 TIE / SNAP / BUDGET / HANDLE / SPAWN
- [x] legal-min 合法；extra hash/cursor/root/usage；missing-pending / missing-budget / wrong-kind 为 `SUBAGENT_ASSIGNMENT_INVALID`
- [x] 不改 QUOTA / TIE / SNAP / BUDGET / HANDLE / SPAWN 产品；17-001 / 09-001 / 09-002 / 20-001 / 16-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 persist / tag / 独立 `{ pendingRef }` / 整包喂 QUOTA / 缺 pendingRef 退回 QUOTA / 抽出 TIE 或 SNAP 或 BUDGET 或 HANDLE / leftover 钉 eventCursor / 把 17-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 17-001 / 09-001 / 09-002 / 20-001 / 16-001 页首为 ready。
