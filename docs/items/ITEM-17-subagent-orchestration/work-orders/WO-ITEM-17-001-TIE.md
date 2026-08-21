# WO-ITEM-17-001-TIE Subagent snapshot parentLink 信封 Domain（无 persist / 无 tag / 无 digest）

> 本页是 ACT-ITEM-17-001 的 **001-TIE** 唯一开工入口。实现者只读本页、CTR-ITEM-17-036、公共类型 `SubagentSnapshot` 的 SNAP 六键 + `parentLink`、已验收 [`001-SNAP`](./WO-ITEM-17-001-SNAP.md) / [`001-LINK`](./WO-ITEM-17-001-LINK.md)。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ schemaVersion, ref, revision, state, childSessionRef, childOperationRef, parentLink }` → **必须抽出** SNAP 六键，**必须抽出** nested `parentLink` 调用 LINK。**不是** SNAP 再包一层 state。**不是** 独立 `{ parentLink }` wrap。**不是** 抽出 HANDLE。**不是** 抽出 BUDGET。**不是** 抽出 SPAWN。**不是** 把 `parentLink` 摊成根 `parentSessionRef`。**不是** persist。**不是** leftover 钉 fingerprint digest。**不是** classify 微 WO。**不得把 17-001 / 09-001 / 09-002 / 20-001 / 16-001 整页标 ready。** 不得改 LINK / FANOUT / BUDGET / SPAWN / CHAR / RESULT / COMMIT / HANDLE / TONE / SNAP / A～G 产品函数体。不得占用 `FX-ITEM-17-001`～`029`。字母名是 **`TIE`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-17` / `ACT-ITEM-17-001` 切片 `17-001-TIE` / `CTR-ITEM-17-036` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + SNAP 13/13；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `validateSubagentSnapshotTieV1`。**不覆盖** persist / tag / budget 抽出 / fingerprint digest / 001 整页 |
| 已完成前置 | `WO-ITEM-17-001-SNAP` `done/accepted`。`WO-ITEM-17-001-LINK` `done/accepted`。本刀必须调用 SNAP 与 LINK。不得把 `parentLink` 喂给 SNAP。**禁止**调用 HANDLE / BUDGET / SPAWN / CHAR / TONE |
| 直接后继 | leftover snapshot budget 信封已由 [`WO-ITEM-17-001-QUOTA`](./WO-ITEM-17-001-QUOTA.md) 领取。leftover fingerprint digest / persist / reservedUsage 仍开。001 整页仍 blocked。不得把 17-001 / 09-001 / 09-002 / 20-001 / 16-001 标 ready |
| 迁移分类 | `适配复用` 001-SNAP + 001-LINK leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 七键 SNAP 六键 + nested `parentLink` leftover | **closed**（本刀 leftover 钉） |
| `02` persist / kind / codec / fingerprint tag | **out of scope** |
| `03` budget 抽出 / reservedUsage / fingerprint digest / 转移表 | **out of scope** |
| `04` 17-001 / 09-001 / 09-002 / 20-001 / 16-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **Subagent snapshot parentLink 信封 Domain** 半边。不把 001 标 ready。budget / persist 仍开。禁止独立 `{ parentLink }` wrap。禁止抽出 HANDLE。禁止抽出 BUDGET。禁止抽出 SPAWN。禁止发明 `SUBAGENT_TIE_INVALID`。禁止 `new Date`。禁止 leftover 钉 `childSessionRef.id === parentLink.parentSessionRef.id`。禁止把 `parentLink` 摊到根 `parentSessionRef`。禁止缺 `parentLink` 退回 SNAP。

SNAP 已收口六键，把 `parentLink` 当 extra（FORBIDDEN 含 `parentLink`）。公共类型写必填 `parentLink: ParentLink`。本刀 leftover 钉 nested ParentLink 为新信封必填键。本刀独立可观察：SNAP 合法六键对本刀非法。本刀合法七键对 SNAP 非法。HANDLE 合法五键对本刀非法。LINK 合法三键作为根对本刀非法。

## 1. 功能与目标

给 Subagent snapshot 一条同步 Domain：closed 七键 → 抽出 SNAP 六键，抽出 nested `parentLink` 调 LINK，冻结 SNAP 成功值 + `parentLink` 或稳定错误。不 persist，不算 digest，不读 Date。

### 1.1 leftover 钉

根闭集恰好七键：`schemaVersion`、`ref`、`revision`、`state`、`childSessionRef`、`childOperationRef`、`parentLink`。

优先级：根信封 → 抽出 SNAP 六键 → leftover 钉 nested `parentLink` 调 LINK。

- **必须**调用 `validateSubagentSnapshotCoreV1`。只传 SNAP 六键。SNAP 错误原样返回。**禁止**把 `parentLink` 放进喂给 SNAP 的对象
- **必须**调用 `validateParentLinkV1`。只传根 `parentLink`。LINK 错误原样返回。**禁止**把 SNAP 六键喂给 LINK
- **禁止**把同一根对象整包喂给 SNAP 或 LINK
- **禁止**独立闭集 `{ parentLink }`（LINK wrap 过薄）。**禁止**独立 SNAP 六键 wrap（SNAP 已验收）
- **禁止**调用 `validateSubagentHandleCoreV1` / `validateSubagentBudgetV1` / `prepareSubagentSpawnV1` / `validateSubagentSpawnCharacterV1` / `validateSubagentSpawnToneV1`
- **禁止**把 `parentLink` 摊成根 `parentSessionRef` / `parentOperationRef` / `assignmentRef`（那是 SPAWN 根形，对本公共类型不诚实）
- nested `parentLink` 走 LINK 三键 `{ parentSessionRef, parentOperationRef, assignmentRef }`。不内联 ExactRef
- extra-key including `budget` / `assignmentRef` / `replayed` / `frozenResolutionFingerprint` / `effectiveCapabilityFingerprint` / `reservedUsage` / `eventCursor` / `pendingRef` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `SUBAGENT_ASSIGNMENT_INVALID`
- SNAP 合法六键缺 `parentLink` → 本刀 `SUBAGENT_ASSIGNMENT_INVALID`（SNAP 会接受；本刀独立可观察）
- 本刀合法七键对 SNAP 非法（SNAP extra `parentLink`）
- HANDLE 合法五键出现在根 → 本刀 `SUBAGENT_ASSIGNMENT_INVALID`
- LINK 合法三键作为根 → 本刀 `SUBAGENT_ASSIGNMENT_INVALID`
- 不发明 `SUBAGENT_TIE_INVALID` / `SUBAGENT_SNAPSHOT_INVALID` / `SUBAGENT_HANDLE_INVALID`。SNAP / LINK 错误原样
- **禁止** leftover 钉 persist tag / Date / budget 抽出 / fingerprint digest
- **禁止**调用 `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `skill/domain` / `delivery/domain` / `checkpoint/domain`

缺必填 → `SUBAGENT_ASSIGNMENT_INVALID`。

成功 `{ status:"ok", value:{ schemaVersion, ref, revision, state, childSessionRef, childOperationRef, parentLink } }`，其中前六键为 SNAP frozen 成功值，`parentLink` 为 LINK frozen 成功值。成功值不得含 `budget` / `replayed`。

### 1.2 非目标

persist；tag；budget 抽出；抽出 HANDLE；抽出 SPAWN；独立 `{ parentLink }`；整包喂 SNAP；缺 parentLink 退回 SNAP；001 整页。

## 2. 必要背景与系统边界

公共类型已写死必填 `parentLink: ParentLink`。SNAP FORBIDDEN 含 `parentLink`。架构 `classifyPath` 只认 `subagent/domain/`。不 import HANDLE / BUDGET / SPAWN 产品当根校验。

## 3. 架构位置与调用链

```text
validateSubagentSnapshotTieV1({ schemaVersion, ref, revision, state, childSessionRef, childOperationRef, parentLink })
→ 根七键
→ extract SNAP 六键
→ validateSubagentSnapshotCoreV1
→ extract nested parentLink
→ validateParentLinkV1
→ freeze SNAP value + parentLink 或 SUBAGENT_ASSIGNMENT_INVALID / SNAP·LINK 原样码
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`SubagentSnapshot.parentLink`；001-SNAP；001-LINK；CTR-ITEM-17-007 `SUBAGENT_ASSIGNMENT_INVALID`。禁止发明 `SUBAGENT_TIE_INVALID`。禁止占用 `FX-ITEM-17-001`～`029`。禁止调用 HANDLE / BUDGET / SPAWN 产品。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-17-subagent-orchestration/contract.md
docs/items/ITEM-17-subagent-orchestration/behavior.md
docs/items/ITEM-17-subagent-orchestration/README.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001-SNAP.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001-TIE.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/subagent/domain/snapshot-tie.ts
packages/sdk/test/fixtures/item-17/snapshot-tie.v1.json
packages/sdk/test/item-17/p0/snapshot-tie.test.ts
```

禁止改 LINK / FANOUT / BUDGET / SPAWN / CHAR / RESULT / COMMIT / HANDLE / TONE / SNAP / A～G 产品函数体。禁止占用 `FX-ITEM-17-001`～`029`。禁止把 17-001 / 09-001 / 09-002 / 20-001 / 16-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。禁止 import `skill/domain` / `delivery/domain` / `checkpoint/domain`。禁止改 ITEM-16 文档或 `checkpoint/domain` 产品。

禁止键：`budget` / `assignmentRef` / `replayed` / `frozenResolutionFingerprint` / `effectiveCapabilityFingerprint` / `reservedUsage` / `eventCursor` / `pendingRef` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-17-036

**Surface：** `packages/sdk/src/subagent/domain/snapshot-tie.ts#validateSubagentSnapshotTieV1`。无 public export。

**输入 / 输出：** closed 七键 → frozen `{ schemaVersion, ref, revision, state, childSessionRef, childOperationRef, parentLink }`。前六键为 SNAP frozen 成功值。`parentLink` 为 LINK frozen 成功值。

**稳定错误：** `SUBAGENT_ASSIGNMENT_INVALID` 及 SNAP / LINK 原样码。本切片不发 `SUBAGENT_TIE_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-17-030`。001-SNAP 回归。不要冻 001 整页。

**版本：** `1`。persist / tag / 独立 `{ parentLink }` / 整包喂 SNAP / 缺 parentLink 退回 SNAP / 抽出 HANDLE/BUDGET/SPAWN / leftover 钉 digest / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。

## 7. 验收

`snapshot-tie.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-17-030",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | SNAP 六键 + `parentLink.parentSessionRef.id="s1"` → `ok` |
| `extra-budget` | 根含 `budget` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `extra-hash` | 根含 `fingerprint` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `missing-link` | 无 `parentLink` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `missing-ref` | 无 `ref` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `wrong-kind` | `ref.kind="session"` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `extra-root` | 根含 `persist` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `extra-cursor` | 根含 `eventCursor` → `SUBAGENT_ASSIGNMENT_INVALID` |

另证：源码必须含 `validateSubagentSnapshotCoreV1` 与 `validateParentLinkV1`。源码不得含 `validateSubagentHandleCoreV1` / `validateSubagentBudgetV1` / `prepareSubagentSpawnV1` / `SUBAGENT_TIE_INVALID` / `SUBAGENT_SNAPSHOT_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `skill/domain` / `delivery/domain` / `checkpoint/domain`。001-SNAP 回归仍绿。SNAP 合法六键对本刀非法。本刀合法七键对 SNAP 非法。HANDLE 合法五键对本刀非法。LINK 合法三键作为根对本刀非法。`revision=-0` 在 focused TS 另证，不进 JSON。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-17/p0/snapshot-tie.test.ts packages/sdk/test/item-17/p0/snapshot-core.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/subagent/domain/snapshot-tie.ts packages/sdk/test/item-17/p0/snapshot-tie.test.ts
git diff --check -- packages/sdk/src/subagent/domain/snapshot-tie.ts packages/sdk/test/fixtures/item-17/snapshot-tie.v1.json packages/sdk/test/item-17/p0/snapshot-tie.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 SNAP 与 LINK；抽出 SNAP 六键与 nested parentLink，不整包喂；不 persist / digest / Date；不发明 `SUBAGENT_TIE_INVALID`；缺 parentLink 不得退回 SNAP；不调用 HANDLE / BUDGET / SPAWN
- [x] legal-min 合法；extra budget/hash/root/cursor；missing-link / missing-ref / wrong-kind 为 `SUBAGENT_ASSIGNMENT_INVALID`
- [x] 不改 SNAP / LINK / HANDLE / BUDGET / SPAWN 产品；17-001 / 09-001 / 09-002 / 20-001 / 16-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 persist / tag / 独立 `{ parentLink }` / 整包喂 SNAP / 缺 parentLink 退回 SNAP / 抽出 HANDLE 或 BUDGET 或 SPAWN / 把 17-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 17-001 / 09-001 / 09-002 / 20-001 / 16-001 页首为 ready。
