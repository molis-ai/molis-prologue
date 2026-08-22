# WO-ITEM-16-001-COVER Checkpoint snapshot coveredCount 信封 Domain（无 persist / 无 Host / 无转移表）

> 本页是 ACT-ITEM-16-001 的 **001-COVER** 唯一开工入口。实现者只读本页、CTR-ITEM-16-031、公共类型 `CheckpointSnapshot` 的 TIME 七键 + `coveredCount`、已验收 [`001-TIME`](./WO-ITEM-16-001-TIME.md)。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ schemaVersion, ref, sessionRef, operationRef, rootRef, revision, createdAt, coveredCount }` → **必须抽出** TIME 七键。**不是** TIME 再包一层 createdAt。**不是** 独立 `{ coveredCount }` wrap。**不是** 抽出 PARENT。**不是** leftover 钉 `excludedCount`。**不是** leftover 钉 `state`（001-B 是转移表）。**不是** persist。**不是** Host disk capture。**不是** Date 解析器。**不是** classify 微 WO。**不得把 16-001 / 20-001 / 22-001-A / 21-001-A / 31-001 / 29-001 / 23-001-A / 28-001 / 17-001 整页标 ready。** 不得改 001-A～K / CREATE / PREVIEW / CONFIRM / SNAP / TIME / PARENT / PROPOSAL / TRACE / `rewind.ts` 产品函数体。不得占用 `FX-ITEM-16-001`～`025`。字母名是 **`COVER`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-16` / `ACT-ITEM-16-001` 切片 `16-001-COVER` / `CTR-ITEM-16-031` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 13/13 + TIME 12/12；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `validateCheckpointSnapshotCoverV1`。**不覆盖** Date / PARENT / excludedCount / persist / Host / 001 整页 |
| 已完成前置 | `WO-ITEM-16-001-TIME` `done/accepted`。本刀必须调用 TIME。不得把 `coveredCount` 喂给 TIME。**禁止**调用 PARENT / SNAP / CREATE / 001-D / PREVIEW / CONFIRM / TRACE |
| 直接后继 | leftover snapshot COVER+parentCheckpointRef 信封已由 [`WO-ITEM-16-001-JOIN`](./WO-ITEM-16-001-JOIN.md) 领取。extra `parentCheckpointRef` 仍为本刀 extra。extra-parent 仍为本刀 extra。leftover excludedCount 信封已由 [`WO-ITEM-16-001-SKIP`](./WO-ITEM-16-001-SKIP.md) 领取。leftover toolReceiptRefs 数组 / effectRefs 数组 / persist / Host / disk capture / list 仍开。001 整页仍 blocked。不得把 16-001 / 20-001 / 22-001-A / 21-001-A / 31-001 / 29-001 / 23-001-A / 28-001 / 17-001 标 ready |
| 迁移分类 | `适配复用` 001-TIME + 正整数 leftover（含 0）；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 八键 TIME 七键 + `coveredCount` leftover | **closed**（本刀 leftover 钉） |
| `02` persist / Host disk capture / list | **out of scope** |
| `03` CheckpointState 转移表 / Date / excludedCount 数组 | **out of scope** |
| `04` 16-001 / 20-001 / 22-001-A / 31-001 / 29-001 / 23-001-A / 17-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **Checkpoint snapshot coveredCount 信封 Domain** 半边。不把 001 标 ready。persist / Host / excludedCount 仍开。禁止独立 `{ coveredCount }` wrap。禁止发明 `CHECKPOINT_COVER_INVALID`。禁止 `new Date`。禁止抽出 PARENT（optional `parentCheckpointRef` + required `coveredCount` 会绑成双必填，对公共类型不诚实）。禁止抽出 SNAP。禁止 leftover 钉 `state`。禁止 leftover 钉 `excludedCount`。禁止缺 `coveredCount` 退回 TIME。

TIME 已收口七键，把 `coveredCount` 当 extra（FORBIDDEN 含 `coveredCount`）。公共类型写必填 `coveredCount: number`。本刀 leftover 钉该计数为新信封必填键，界 `0..2147483647` 非 `-0`（`0` 合法，与 revision `1..` 不同）。本刀独立可观察：TIME 合法七键对本刀非法。本刀合法八键对 TIME 非法。PARENT 合法八键对本刀非法。SNAP 合法六键对本刀非法。

## 1. 功能与目标

给 Checkpoint snapshot 一条同步 Domain：closed 八键 → 抽出 TIME 七键，leftover 钉 `coveredCount`，冻结 TIME 成功值 + `coveredCount` 或稳定错误。不算 digest，不解析 Date，不 persist。

### 1.1 leftover 钉

根闭集恰好八键：`schemaVersion`、`ref`、`sessionRef`、`operationRef`、`rootRef`、`revision`、`createdAt`、`coveredCount`。

优先级：根信封 → 抽出 TIME 七键 → leftover 钉 `coveredCount` 整数 `0..2147483647` 非 `-0`。

- **必须**调用 `validateCheckpointSnapshotTimeV1`。只传 TIME 七键。TIME / SNAP 错误原样返回。**禁止**把 `coveredCount` 放进喂给 TIME 的对象
- **禁止**把同一根对象整包喂给 TIME
- **禁止**独立闭集 `{ coveredCount }`。**禁止**独立 TIME 七键 wrap（TIME 已验收）
- **禁止**调用 `validateCheckpointSnapshotParentV1` / `validateCheckpointSnapshotCoreV1` / `validateCreateCheckpointInputV1` / `classifyCheckpointReasonV1` / `validatePreviewRewindInputV1` / `validateConfirmRewindInputV1` / `validateRewindSnapshotCoreV1` / `transitionCheckpointV1`
- `coveredCount` leftover 钉整数 `0..2147483647` 非 `-0`。`Number.isInteger` 且 `Number.isSafeInteger`。字符串 `"0"` / `"1"` 非法。`0` 合法
- extra-key including `parentCheckpointRef` / `state` / `manifestFingerprint` / `excludedCount` / `toolReceiptRefs` / `effectRefs` / `reason` / `idempotencyKey` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `CHECKPOINT_INPUT_INVALID`
- TIME 合法七键缺 `coveredCount` → 本刀 `CHECKPOINT_INPUT_INVALID`（TIME 会接受；本刀独立可观察）
- 本刀合法八键对 TIME 非法（TIME extra `coveredCount`）
- PARENT 合法八键出现在根 → 本刀 `CHECKPOINT_INPUT_INVALID`
- SNAP 合法六键出现在根 → 本刀 `CHECKPOINT_INPUT_INVALID`
- 不发明 `CHECKPOINT_COVER_INVALID` / `CHECKPOINT_TIME_INVALID` / `CHECKPOINT_PARENT_INVALID`。TIME 错误原样
- **禁止** leftover 钉 persist / Date / excludedCount / state / 数组界
- **禁止**调用 `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `skill/domain` / `delivery/domain` / `subagent/domain`

缺必填 → `CHECKPOINT_INPUT_INVALID`。

成功 `{ status:"ok", value:{ schemaVersion, ref, sessionRef, operationRef, rootRef, revision, createdAt, coveredCount } }`，其中前七键为 TIME frozen 成功值。成功值不得含 `parentCheckpointRef` / `excludedCount` / `state`。

### 1.2 非目标

persist；Host；抽出 PARENT；抽出 SNAP；独立 `{ coveredCount }`；整包喂 TIME；缺 coveredCount 退回 TIME；leftover 钉 excludedCount；001 整页。

## 2. 必要背景与系统边界

公共类型已写死必填 `coveredCount: number`。TIME FORBIDDEN 含 `coveredCount`。`parentCheckpointRef?` 仍 extra；wrapping leftover 已由 JOIN 领取。extra-parent 仍为本刀 extra。架构 `classifyPath` 只认 `checkpoint/domain/`。不 import PARENT / SNAP 产品。

## 3. 架构位置与调用链

```text
validateCheckpointSnapshotCoverV1({ schemaVersion, ref, sessionRef, operationRef, rootRef, revision, createdAt, coveredCount })
→ 根八键
→ extract TIME 七键
→ validateCheckpointSnapshotTimeV1
→ integer coveredCount 0..2147483647 非 -0
→ freeze TIME value + coveredCount 或 CHECKPOINT_INPUT_INVALID / TIME 原样码
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`CheckpointSnapshot.coveredCount`；001-TIME；CTR-ITEM-16 checkpoint 错误码 `CHECKPOINT_INPUT_INVALID`。禁止发明 `CHECKPOINT_COVER_INVALID`。禁止占用 `FX-ITEM-16-001`～`025`。禁止调用 PARENT / SNAP / CREATE 产品。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-16-checkpoint-rewind/contract.md
docs/items/ITEM-16-checkpoint-rewind/behavior.md
docs/items/ITEM-16-checkpoint-rewind/README.md
docs/items/ITEM-16-checkpoint-rewind/work-orders/WO-ITEM-16-001.md
docs/items/ITEM-16-checkpoint-rewind/work-orders/WO-ITEM-16-001-TIME.md
docs/items/ITEM-16-checkpoint-rewind/work-orders/WO-ITEM-16-001-COVER.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/checkpoint/domain/snapshot-cover.ts
packages/sdk/test/fixtures/item-16/snapshot-cover.v1.json
packages/sdk/test/item-16/p0/snapshot-cover.test.ts
```

禁止改 001-A～K / CREATE / PREVIEW / CONFIRM / SNAP / TIME / PARENT / PROPOSAL / TRACE / `rewind.ts` 产品函数体。禁止占用 `FX-ITEM-16-001`～`025`。禁止把 16-001 / 20-001 / 22-001-A / 21-001-A / 31-001 / 29-001 / 23-001-A / 28-001 / 17-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。禁止 import `skill/domain` / `delivery/domain` / `subagent/domain`。禁止改 ITEM-17 文档或 `subagent/domain` 产品。

禁止键：`parentCheckpointRef` / `state` / `manifestFingerprint` / `excludedCount` / `toolReceiptRefs` / `effectRefs` / `reason` / `idempotencyKey` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-16-031

**Surface：** `packages/sdk/src/checkpoint/domain/snapshot-cover.ts#validateCheckpointSnapshotCoverV1`。无 public export。

**输入 / 输出：** closed 八键 → frozen `{ schemaVersion, ref, sessionRef, operationRef, rootRef, revision, createdAt, coveredCount }`。前七键为 TIME frozen 成功值。

**稳定错误：** `CHECKPOINT_INPUT_INVALID` 及 TIME 原样码。本切片不发 `CHECKPOINT_COVER_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-16-026`。001-TIME 回归。不要冻 001 整页。

**版本：** `1`。Date / persist / Host / leftover 钉 state / leftover 钉 excludedCount / 独立 `{ coveredCount }` / 整包喂 TIME / 缺 coveredCount 退回 TIME / 抽出 PARENT/SNAP / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。不解析 Date。

## 7. 验收

`snapshot-cover.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-16-026",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | TIME 七键 + `coveredCount=0` → `ok` |
| `extra-parent` | 根含 `parentCheckpointRef` → `CHECKPOINT_INPUT_INVALID` |
| `extra-hash` | 根含 `fingerprint` → `CHECKPOINT_INPUT_INVALID` |
| `missing-count` | 无 `coveredCount` → `CHECKPOINT_INPUT_INVALID` |
| `missing-created` | 无 `createdAt` → `CHECKPOINT_INPUT_INVALID` |
| `extra-excluded` | 根含 `excludedCount` → `CHECKPOINT_INPUT_INVALID` |
| `extra-root` | 根含 `persist` → `CHECKPOINT_INPUT_INVALID` |
| `string-count` | `coveredCount="0"` → `CHECKPOINT_INPUT_INVALID` |

另证：源码必须含 `validateCheckpointSnapshotTimeV1`。源码不得含 `validateCheckpointSnapshotParentV1` / `validateCheckpointSnapshotCoreV1` / `validateCreateCheckpointInputV1` / `CHECKPOINT_COVER_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `skill/domain` / `delivery/domain` / `subagent/domain`。001-TIME 回归仍绿。TIME 合法七键对本刀非法。本刀合法八键对 TIME 非法。PARENT 合法八键对本刀非法。`coveredCount=-0` 在 focused TS 另证，不进 JSON。`coveredCount=1` 另证合法。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-16/p0/snapshot-cover.test.ts packages/sdk/test/item-16/p0/snapshot-time.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/checkpoint/domain/snapshot-cover.ts packages/sdk/test/item-16/p0/snapshot-cover.test.ts
git diff --check -- packages/sdk/src/checkpoint/domain/snapshot-cover.ts packages/sdk/test/fixtures/item-16/snapshot-cover.v1.json packages/sdk/test/item-16/p0/snapshot-cover.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 TIME；抽出七键，不整包喂；不 persist / digest / Date；不发明 `CHECKPOINT_COVER_INVALID`；缺 coveredCount 不得退回 TIME；不调用 PARENT / SNAP / CREATE；`0` 合法
- [x] legal-min 合法；extra parent/hash/excluded/root；missing-count / missing-created / string-count 为 `CHECKPOINT_INPUT_INVALID`
- [x] 不改 TIME / PARENT / SNAP / CREATE / TRACE 产品；16-001 / 20-001 / 22-001-A / 31-001 / 29-001 / 23-001-A / 17-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 Date 解析 / leftover 钉 state / leftover 钉 excludedCount / 独立 `{ coveredCount }` / 整包喂 TIME / 缺 coveredCount 退回 TIME / 抽出 PARENT 或 SNAP / 把 16-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 16-001 / 20-001 / 22-001-A / 21-001-A / 31-001 / 29-001 / 23-001-A / 28-001 / 17-001 页首为 ready。
