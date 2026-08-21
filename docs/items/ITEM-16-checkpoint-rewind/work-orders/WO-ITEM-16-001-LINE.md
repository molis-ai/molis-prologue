# WO-ITEM-16-001-LINE Checkpoint snapshot parentCheckpointRef 信封 Domain（无 persist / 无 Host / 无转移表）

> 本页是 ACT-ITEM-16-001 的 **001-LINE** 唯一开工入口。实现者只读本页、CTR-ITEM-16-033、公共类型 `CheckpointSnapshot` 的 SKIP 九键 + `parentCheckpointRef`、已验收 [`001-SKIP`](./WO-ITEM-16-001-SKIP.md)、[`001-PARENT`](./WO-ITEM-16-001-PARENT.md) 兄弟信封。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ schemaVersion, ref, sessionRef, operationRef, rootRef, revision, createdAt, coveredCount, excludedCount, parentCheckpointRef }` → **必须抽出** SKIP 九键。**不是** SKIP 再包一层 excludedCount。**不是** 独立 `{ parentCheckpointRef }` wrap。**不是** 抽出 PARENT。**不是** 抽出 COVER。**不是** 抽出 TIME。**不是** leftover 钉 `state`（001-B 是转移表）。**不是** leftover 钉 toolReceiptRefs 数组。**不是** persist。**不是** Host disk capture。**不是** Date 解析器。**不是** classify 微 WO。**不得把 16-001 / 20-001 / 22-001-A / 21-001-A / 31-001 / 29-001 / 23-001-A / 28-001 / 17-001 整页标 ready。** 不得改 001-A～K / CREATE / PREVIEW / CONFIRM / SNAP / TIME / PARENT / PROPOSAL / TRACE / COVER / SKIP / `rewind.ts` 产品函数体。不得占用 `FX-ITEM-16-001`～`027`。字母名是 **`LINE`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-16` / `ACT-ITEM-16-001` 切片 `16-001-LINE` / `CTR-ITEM-16-033` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + SKIP 13/13；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `validateCheckpointSnapshotLineV1`。**不覆盖** Date / PARENT 抽出 / toolReceiptRefs / persist / Host / 001 整页 |
| 已完成前置 | `WO-ITEM-16-001-SKIP` `done/accepted`。本刀必须调用 SKIP。不得把 `parentCheckpointRef` 喂给 SKIP。**禁止**调用 PARENT / COVER / TIME / SNAP / CREATE / 001-D / PREVIEW / CONFIRM / TRACE |
| 直接后继 | leftover toolReceiptRefs 数组 / effectRefs 数组 / persist / Host / disk capture / list 仍开。001 整页仍 blocked。不得把 16-001 / 20-001 / 22-001-A / 21-001-A / 31-001 / 29-001 / 23-001-A / 28-001 / 17-001 标 ready |
| 迁移分类 | `适配复用` 001-SKIP + ExactRef leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 十键 SKIP 九键 + `parentCheckpointRef` ExactRef leftover | **closed**（本刀 leftover 钉） |
| `02` persist / Host disk capture / list | **out of scope** |
| `03` CheckpointState 转移表 / Date / 数组界 | **out of scope** |
| `04` 16-001 / 20-001 / 22-001-A / 31-001 / 29-001 / 23-001-A / 17-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **Checkpoint snapshot SKIP+parentCheckpointRef 信封 Domain** 半边。不把 001 标 ready。persist / Host / 数组 仍开。禁止独立 `{ parentCheckpointRef }` wrap。禁止发明 `CHECKPOINT_LINE_INVALID`。禁止 `new Date`。禁止抽出 PARENT（COVER wrapping PARENT 会把 optional parentCheckpointRef + required coveredCount 绑成双必填；本刀抽出 SKIP，leftover 钉 parent，与 HOLD 抽出 QUOTA leftover 钉 pendingRef 同形）。禁止抽出 COVER。禁止抽出 TIME。禁止 leftover 钉 `state`。禁止 leftover 钉 toolReceiptRefs 数组。禁止缺 `parentCheckpointRef` 退回 SKIP。

SKIP 已收口九键，把 `parentCheckpointRef` 当 extra（FORBIDDEN 含 `parentCheckpointRef`）。公共类型写 `parentCheckpointRef?: ExactRef<"checkpoint">`。本刀 leftover 钉该 ExactRef 为新信封必填键。本刀独立可观察：SKIP 合法九键对本刀非法。本刀合法十键对 SKIP 非法。PARENT 合法八键对本刀非法。COVER 合法八键对本刀非法。

## 1. 功能与目标

给 Checkpoint snapshot 一条同步 Domain：closed 十键 → 抽出 SKIP 九键，leftover 钉 `parentCheckpointRef`，冻结 SKIP 成功值 + `parentCheckpointRef` 或稳定错误。不算 digest，不解析 Date，不 persist。

### 1.1 leftover 钉

根闭集恰好十键：`schemaVersion`、`ref`、`sessionRef`、`operationRef`、`rootRef`、`revision`、`createdAt`、`coveredCount`、`excludedCount`、`parentCheckpointRef`。

优先级：根信封 → 抽出 SKIP 九键 → leftover 钉 `parentCheckpointRef` ExactRef `"checkpoint"`。

- **必须**调用 `validateCheckpointSnapshotSkipV1`。只传 SKIP 九键。SKIP / COVER / TIME 错误原样返回。**禁止**把 `parentCheckpointRef` 放进喂给 SKIP 的对象
- **禁止**把同一根对象整包喂给 SKIP
- **禁止**独立闭集 `{ parentCheckpointRef }`（ExactRef wrap 过薄）。**禁止**独立 SKIP 九键 wrap（SKIP 已验收）
- **禁止**调用 `validateCheckpointSnapshotParentV1` / `validateCheckpointSnapshotCoverV1` / `validateCheckpointSnapshotTimeV1` / `validateCheckpointSnapshotCoreV1` / `validateCreateCheckpointInputV1` / `classifyCheckpointReasonV1` / `validatePreviewRewindInputV1` / `validateConfirmRewindInputV1` / `validateRewindSnapshotCoreV1` / `transitionCheckpointV1`
- `parentCheckpointRef` leftover 钉 `ExactRef<"checkpoint">` 三键 `{ kind, id, revision }`：`kind==="checkpoint"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` 整数 `1..2147483647` 非 `-0`
- 嵌套 ExactRef 读取走空 forbidden 集 `Object.freeze([])`，不得把根 FORBIDDEN 套到嵌套 `*.kind`
- extra-key including `state` / `manifestFingerprint` / `toolReceiptRefs` / `effectRefs` / `reason` / `idempotencyKey` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `CHECKPOINT_INPUT_INVALID`
- SKIP 合法九键缺 `parentCheckpointRef` → 本刀 `CHECKPOINT_INPUT_INVALID`（SKIP 会接受；本刀独立可观察）
- 本刀合法十键对 SKIP 非法（SKIP extra `parentCheckpointRef`）
- PARENT 合法八键出现在根 → 本刀 `CHECKPOINT_INPUT_INVALID`
- COVER 合法八键出现在根 → 本刀 `CHECKPOINT_INPUT_INVALID`
- 不发明 `CHECKPOINT_LINE_INVALID` / `CHECKPOINT_SKIP_INVALID` / `CHECKPOINT_PARENT_INVALID`。SKIP 错误原样
- **禁止** leftover 钉 persist / Date / state / 数组界
- **禁止**调用 `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `skill/domain` / `delivery/domain` / `subagent/domain`

缺必填 → `CHECKPOINT_INPUT_INVALID`。

成功 `{ status:"ok", value:{ schemaVersion, ref, sessionRef, operationRef, rootRef, revision, createdAt, coveredCount, excludedCount, parentCheckpointRef } }`，其中前九键为 SKIP frozen 成功值，`parentCheckpointRef` leftover frozen。成功值不得含 `state` / `toolReceiptRefs`。

### 1.2 非目标

persist；Host；抽出 PARENT；抽出 COVER；抽出 TIME；独立 `{ parentCheckpointRef }`；整包喂 SKIP；缺 parentCheckpointRef 退回 SKIP；leftover 钉数组；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `parentCheckpointRef?: ExactRef<"checkpoint">`。SKIP FORBIDDEN 含 `parentCheckpointRef`。架构 `classifyPath` 只认 `checkpoint/domain/`。不 import PARENT / COVER / TIME 产品当根校验。

## 3. 架构位置与调用链

```text
validateCheckpointSnapshotLineV1({ schemaVersion, ref, sessionRef, operationRef, rootRef, revision, createdAt, coveredCount, excludedCount, parentCheckpointRef })
→ 根十键
→ extract SKIP 九键
→ validateCheckpointSnapshotSkipV1
→ ExactRef parentCheckpoint
→ freeze SKIP value + parentCheckpointRef 或 CHECKPOINT_INPUT_INVALID / SKIP 原样码
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`CheckpointSnapshot.parentCheckpointRef`；001-SKIP；001-PARENT 兄弟纪律；CTR-ITEM-16 checkpoint 错误码 `CHECKPOINT_INPUT_INVALID`。禁止发明 `CHECKPOINT_LINE_INVALID`。禁止占用 `FX-ITEM-16-001`～`027`。禁止调用 PARENT / COVER / TIME / SNAP / CREATE 产品。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-16-checkpoint-rewind/contract.md
docs/items/ITEM-16-checkpoint-rewind/behavior.md
docs/items/ITEM-16-checkpoint-rewind/README.md
docs/items/ITEM-16-checkpoint-rewind/work-orders/WO-ITEM-16-001.md
docs/items/ITEM-16-checkpoint-rewind/work-orders/WO-ITEM-16-001-SKIP.md
docs/items/ITEM-16-checkpoint-rewind/work-orders/WO-ITEM-16-001-LINE.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/checkpoint/domain/snapshot-line.ts
packages/sdk/test/fixtures/item-16/snapshot-line.v1.json
packages/sdk/test/item-16/p0/snapshot-line.test.ts
```

禁止改 001-A～K / CREATE / PREVIEW / CONFIRM / SNAP / TIME / PARENT / PROPOSAL / TRACE / COVER / SKIP / `rewind.ts` 产品函数体。禁止占用 `FX-ITEM-16-001`～`027`。禁止把 16-001 / 20-001 / 22-001-A / 21-001-A / 31-001 / 29-001 / 23-001-A / 28-001 / 17-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。禁止 import `skill/domain` / `delivery/domain` / `subagent/domain`。禁止改 ITEM-17 文档或 `subagent/domain` 产品。

禁止键：`state` / `manifestFingerprint` / `toolReceiptRefs` / `effectRefs` / `reason` / `idempotencyKey` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-16-033

**Surface：** `packages/sdk/src/checkpoint/domain/snapshot-line.ts#validateCheckpointSnapshotLineV1`。无 public export。

**输入 / 输出：** closed 十键 → frozen `{ schemaVersion, ref, sessionRef, operationRef, rootRef, revision, createdAt, coveredCount, excludedCount, parentCheckpointRef }`。前九键为 SKIP frozen 成功值。

**稳定错误：** `CHECKPOINT_INPUT_INVALID` 及 SKIP 原样码。本切片不发 `CHECKPOINT_LINE_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-16-028`。001-SKIP 回归。不要冻 001 整页。

**版本：** `1`。Date / persist / Host / leftover 钉 state / leftover 钉数组 / 独立 `{ parentCheckpointRef }` / 整包喂 SKIP / 缺 parentCheckpointRef 退回 SKIP / 抽出 PARENT/COVER/TIME / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。不解析 Date。

## 7. 验收

`snapshot-line.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-16-028",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | SKIP 九键 + `parentCheckpointRef.kind="checkpoint"` `id="ckpt.p"` → `ok` |
| `extra-state` | 根含 `state` → `CHECKPOINT_INPUT_INVALID` |
| `extra-hash` | 根含 `fingerprint` → `CHECKPOINT_INPUT_INVALID` |
| `missing-parent` | 无 `parentCheckpointRef` → `CHECKPOINT_INPUT_INVALID` |
| `missing-excluded` | 无 `excludedCount` → `CHECKPOINT_INPUT_INVALID` |
| `wrong-kind` | `parentCheckpointRef.kind="session"` → `CHECKPOINT_INPUT_INVALID` |
| `extra-root` | 根含 `persist` → `CHECKPOINT_INPUT_INVALID` |
| `extra-tools` | 根含 `toolReceiptRefs` → `CHECKPOINT_INPUT_INVALID` |

另证：源码必须含 `validateCheckpointSnapshotSkipV1`。源码不得含 `validateCheckpointSnapshotParentV1` / `validateCheckpointSnapshotCoverV1` / `validateCheckpointSnapshotTimeV1` / `validateCheckpointSnapshotCoreV1` / `validateCreateCheckpointInputV1` / `CHECKPOINT_LINE_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `skill/domain` / `delivery/domain` / `subagent/domain`。001-SKIP 回归仍绿。SKIP 合法九键对本刀非法。本刀合法十键对 SKIP 非法。PARENT 合法八键对本刀非法。`parentCheckpointRef.revision=-0` 在 focused TS 另证，不进 JSON。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-16/p0/snapshot-line.test.ts packages/sdk/test/item-16/p0/snapshot-skip.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/checkpoint/domain/snapshot-line.ts packages/sdk/test/item-16/p0/snapshot-line.test.ts
git diff --check -- packages/sdk/src/checkpoint/domain/snapshot-line.ts packages/sdk/test/fixtures/item-16/snapshot-line.v1.json packages/sdk/test/item-16/p0/snapshot-line.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 SKIP；抽出九键，不整包喂；不 persist / digest / Date；不发明 `CHECKPOINT_LINE_INVALID`；缺 parentCheckpointRef 不得退回 SKIP；不调用 PARENT / COVER / TIME / SNAP / CREATE
- [x] legal-min 合法；extra state/hash/root/tools；missing-parent / missing-excluded / wrong-kind 为 `CHECKPOINT_INPUT_INVALID`
- [x] 不改 SKIP / PARENT / COVER / TIME / SNAP 产品；16-001 / 20-001 / 22-001-A / 31-001 / 29-001 / 23-001-A / 17-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 Date 解析 / leftover 钉 state / leftover 钉数组 / 独立 `{ parentCheckpointRef }` / 整包喂 SKIP / 缺 parentCheckpointRef 退回 SKIP / 抽出 PARENT 或 COVER 或 TIME / 把 16-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 16-001 / 20-001 / 22-001-A / 21-001-A / 31-001 / 29-001 / 23-001-A / 28-001 / 17-001 页首为 ready。
