# WO-ITEM-17-001-CURSOR Subagent snapshot eventCursor 信封 Domain（无 persist / 无 tag / 无 digest）

> 本页是 ACT-ITEM-17-001 的 **001-CURSOR** 唯一开工入口。实现者只读本页、CTR-ITEM-17-039、公共类型 `SubagentSnapshot` 的 HOLD 九键 + `eventCursor`、已验收 [`001-HOLD`](./WO-ITEM-17-001-HOLD.md)、16-001-TIME / 23-001-STAMP / 29-001-TIME 时间串 leftover 纪律。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ schemaVersion, ref, revision, state, childSessionRef, childOperationRef, parentLink, budget, pendingRef, eventCursor }` → **必须抽出** HOLD 九键。**不是** HOLD 再包一层 pendingRef。**不是** 独立 `{ eventCursor }` wrap。**不是** 抽出 QUOTA。**不是** 抽出 TIE。**不是** 抽出 SNAP。**不是** 抽出 BUDGET。**不是** leftover 钉 fingerprint digest。**不是** leftover 钉 reservedUsage。**不是** persist。**不是** classify 微 WO。**不得把 17-001 / 09-001 / 09-002 / 20-001 / 16-001 / 29-001 整页标 ready。** 不得改 LINK / FANOUT / BUDGET / SPAWN / CHAR / RESULT / COMMIT / HANDLE / TONE / SNAP / TIE / QUOTA / HOLD / A～G 产品函数体。不得占用 `FX-ITEM-17-001`～`032`。字母名是 **`CURSOR`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-17` / `ACT-ITEM-17-001` 切片 `17-001-CURSOR` / `CTR-ITEM-17-039` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + HOLD 13/13；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `validateSubagentSnapshotCursorV1`。**不覆盖** persist / tag / fingerprint digest / reservedUsage / 001 整页 |
| 已完成前置 | `WO-ITEM-17-001-HOLD` `done/accepted`。本刀必须调用 HOLD。不得把 `eventCursor` 喂给 HOLD。**禁止**调用 QUOTA / TIE / SNAP / LINK / BUDGET / HANDLE / SPAWN / CHAR / TONE |
| 直接后继 | leftover fingerprint digest / persist / reservedUsage 仍开。001 整页仍 blocked。不得把 17-001 / 09-001 / 09-002 / 20-001 / 16-001 / 29-001 标 ready |
| 迁移分类 | `适配复用` 001-HOLD + identity leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 十键 HOLD 九键 + `eventCursor` leftover | **closed**（本刀 leftover 钉） |
| `02` persist / kind / codec / fingerprint tag | **out of scope** |
| `03` reservedUsage / fingerprint digest / 转移表 | **out of scope** |
| `04` 17-001 / 09-001 / 09-002 / 20-001 / 16-001 / 29-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **Subagent snapshot eventCursor 信封 Domain** 半边。不把 001 标 ready。persist / digest 仍开。禁止独立 `{ eventCursor }` wrap。禁止抽出 QUOTA。禁止抽出 TIE。禁止抽出 SNAP。禁止抽出 BUDGET。禁止发明 `SUBAGENT_CURSOR_INVALID`。禁止 `new Date`。禁止 leftover 钉 fingerprint digest。禁止 leftover 钉 reservedUsage（属 ITEM-03）。禁止缺 `eventCursor` 退回 HOLD。

HOLD 已收口九键，把 `eventCursor` 当 extra（FORBIDDEN 含 `eventCursor`）。公共类型写 `eventCursor?: string`。本刀 leftover 钉该 identity 为新信封必填键。本刀独立可观察：HOLD 合法九键对本刀非法。本刀合法十键对 HOLD 非法。QUOTA 合法八键对本刀非法。

## 1. 功能与目标

给 Subagent snapshot 一条同步 Domain：closed 十键 → 抽出 HOLD 九键，leftover 钉 `eventCursor` identity，冻结 HOLD 成功值 + `eventCursor` 或稳定错误。不 persist，不算 digest，不读 Date。

### 1.1 leftover 钉

根闭集恰好十键：`schemaVersion`、`ref`、`revision`、`state`、`childSessionRef`、`childOperationRef`、`parentLink`、`budget`、`pendingRef`、`eventCursor`。

优先级：根信封 → 抽出 HOLD 九键 → leftover 钉 `eventCursor` identity。

- **必须**调用 `validateSubagentSnapshotHoldV1`。只传 HOLD 九键。HOLD / QUOTA / TIE / BUDGET 错误原样返回。**禁止**把 `eventCursor` 放进喂给 HOLD 的对象
- **禁止**把同一根对象整包喂给 HOLD
- **禁止**独立闭集 `{ eventCursor }`（identity wrap 过薄）。**禁止**独立 HOLD 九键 wrap（HOLD 已验收）
- **禁止**调用 `validateSubagentSnapshotQuotaV1` / `validateSubagentSnapshotTieV1` / `validateSubagentSnapshotCoreV1` / `validateParentLinkV1` / `validateSubagentBudgetV1` / `validateSubagentHandleCoreV1` / `prepareSubagentSpawnV1`
- `eventCursor` leftover 钉 identity：非空 string，UTF-8 `1..256`，无 NUL，无 unpaired surrogate。**不**发明 ExactRef 正则。**不**解析 Date。测试可用 `"cursor.1"`
- extra-key including `assignmentRef` / `replayed` / `frozenResolutionFingerprint` / `effectiveCapabilityFingerprint` / `reservedUsage` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `SUBAGENT_ASSIGNMENT_INVALID`
- HOLD 合法九键缺 `eventCursor` → 本刀 `SUBAGENT_ASSIGNMENT_INVALID`（HOLD 会接受；本刀独立可观察）
- 本刀合法十键对 HOLD 非法（HOLD extra `eventCursor`）
- QUOTA 合法八键出现在根 → 本刀 `SUBAGENT_ASSIGNMENT_INVALID`
- 不发明 `SUBAGENT_CURSOR_INVALID` / `SUBAGENT_HOLD_INVALID` / `SUBAGENT_QUOTA_INVALID`。HOLD 错误原样（含 `SUBAGENT_BUDGET_INVALID`）
- **禁止** leftover 钉 persist tag / Date / fingerprint digest / reservedUsage
- **禁止**调用 `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `skill/domain` / `delivery/domain` / `checkpoint/domain`

缺必填 → `SUBAGENT_ASSIGNMENT_INVALID`。

成功 `{ status:"ok", value:{ schemaVersion, ref, revision, state, childSessionRef, childOperationRef, parentLink, budget, pendingRef, eventCursor } }`，其中前九键为 HOLD frozen 成功值，`eventCursor` leftover frozen。成功值不得含 `reservedUsage` / `fingerprint`。

### 1.2 非目标

persist；tag；抽出 QUOTA；抽出 TIE；抽出 SNAP；抽出 BUDGET；独立 `{ eventCursor }`；整包喂 HOLD；缺 eventCursor 退回 HOLD；leftover 钉 digest；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `eventCursor?: string`。HOLD FORBIDDEN 含 `eventCursor`。架构 `classifyPath` 只认 `subagent/domain/`。不 import QUOTA / TIE / SNAP / BUDGET 产品当根校验。

## 3. 架构位置与调用链

```text
validateSubagentSnapshotCursorV1({ schemaVersion, ref, revision, state, childSessionRef, childOperationRef, parentLink, budget, pendingRef, eventCursor })
→ 根十键
→ extract HOLD 九键
→ validateSubagentSnapshotHoldV1
→ identity eventCursor
→ freeze HOLD value + eventCursor 或 SUBAGENT_ASSIGNMENT_INVALID / HOLD 原样码
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`SubagentSnapshot.eventCursor`；001-HOLD；16-001-TIME identity leftover；CTR-ITEM-17-007 `SUBAGENT_ASSIGNMENT_INVALID`。禁止发明 `SUBAGENT_CURSOR_INVALID`。禁止占用 `FX-ITEM-17-001`～`032`。禁止调用 QUOTA / TIE / SNAP / LINK / BUDGET / HANDLE / SPAWN 产品。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-17-subagent-orchestration/contract.md
docs/items/ITEM-17-subagent-orchestration/behavior.md
docs/items/ITEM-17-subagent-orchestration/README.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001-HOLD.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001-CURSOR.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/subagent/domain/snapshot-cursor.ts
packages/sdk/test/fixtures/item-17/snapshot-cursor.v1.json
packages/sdk/test/item-17/p0/snapshot-cursor.test.ts
```

禁止改 LINK / FANOUT / BUDGET / SPAWN / CHAR / RESULT / COMMIT / HANDLE / TONE / SNAP / TIE / QUOTA / HOLD / A～G 产品函数体。禁止占用 `FX-ITEM-17-001`～`032`。禁止把 17-001 / 09-001 / 09-002 / 20-001 / 16-001 / 29-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。禁止 import `skill/domain` / `delivery/domain` / `checkpoint/domain`。禁止改 ITEM-29 文档或 `delivery/domain` 产品。

禁止键：`assignmentRef` / `replayed` / `frozenResolutionFingerprint` / `effectiveCapabilityFingerprint` / `reservedUsage` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-17-039

**Surface：** `packages/sdk/src/subagent/domain/snapshot-cursor.ts#validateSubagentSnapshotCursorV1`。无 public export。

**输入 / 输出：** closed 十键 → frozen `{ schemaVersion, ref, revision, state, childSessionRef, childOperationRef, parentLink, budget, pendingRef, eventCursor }`。前九键为 HOLD frozen 成功值。

**稳定错误：** `SUBAGENT_ASSIGNMENT_INVALID` 及 HOLD 原样码（含 `SUBAGENT_BUDGET_INVALID`）。本切片不发 `SUBAGENT_CURSOR_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-17-033`。001-HOLD 回归。不要冻 001 整页。

**版本：** `1`。persist / tag / 独立 `{ eventCursor }` / 整包喂 HOLD / 缺 eventCursor 退回 HOLD / 抽出 QUOTA/TIE/SNAP/BUDGET/HANDLE / leftover 钉 digest / leftover 钉 reservedUsage / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。

## 7. 验收

`snapshot-cursor.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-17-033",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | HOLD 九键 + `eventCursor="cursor.1"` → `ok` |
| `extra-hash` | 根含 `fingerprint` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `extra-usage` | 根含 `reservedUsage` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `missing-cursor` | 无 `eventCursor` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `missing-pending` | 无 `pendingRef` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `extra-root` | 根含 `persist` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `empty-cursor` | `eventCursor=""` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `extra-replay` | 根含 `replayed` → `SUBAGENT_ASSIGNMENT_INVALID` |

另证：源码必须含 `validateSubagentSnapshotHoldV1`。源码不得含 `validateSubagentSnapshotQuotaV1` / `validateSubagentSnapshotTieV1` / `validateSubagentSnapshotCoreV1` / `validateParentLinkV1` / `validateSubagentBudgetV1` / `validateSubagentHandleCoreV1` / `prepareSubagentSpawnV1` / `SUBAGENT_CURSOR_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `skill/domain` / `delivery/domain` / `checkpoint/domain`。001-HOLD 回归仍绿。HOLD 合法九键对本刀非法。本刀合法十键对 HOLD 非法。QUOTA 合法八键对本刀非法。含 NUL 的 `eventCursor` 在 focused TS 另证，不进 JSON。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-17/p0/snapshot-cursor.test.ts packages/sdk/test/item-17/p0/snapshot-hold.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/subagent/domain/snapshot-cursor.ts packages/sdk/test/item-17/p0/snapshot-cursor.test.ts
git diff --check -- packages/sdk/src/subagent/domain/snapshot-cursor.ts packages/sdk/test/fixtures/item-17/snapshot-cursor.v1.json packages/sdk/test/item-17/p0/snapshot-cursor.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 HOLD；抽出九键，不整包喂；不 persist / digest / Date；不发明 `SUBAGENT_CURSOR_INVALID`；缺 eventCursor 不得退回 HOLD；不调用 QUOTA / TIE / SNAP / BUDGET / HANDLE / SPAWN
- [x] legal-min 合法；extra hash/usage/root/replay；missing-cursor / missing-pending / empty-cursor 为 `SUBAGENT_ASSIGNMENT_INVALID`
- [x] 不改 HOLD / QUOTA / TIE / SNAP / BUDGET 产品；17-001 / 09-001 / 09-002 / 20-001 / 16-001 / 29-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 persist / tag / 独立 `{ eventCursor }` / 整包喂 HOLD / 缺 eventCursor 退回 HOLD / 抽出 QUOTA 或 TIE 或 SNAP 或 BUDGET 或 HANDLE / leftover 钉 digest / leftover 钉 reservedUsage / 把 17-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 17-001 / 09-001 / 09-002 / 20-001 / 16-001 / 29-001 页首为 ready。
