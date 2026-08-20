# WO-ITEM-16-001-PARENT Checkpoint snapshot parentCheckpointRef 信封 Domain（无 persist / 无 Host / 无转移表）

> 本页是 ACT-ITEM-16-001 的 **001-PARENT** 唯一开工入口。实现者只读本页、CTR-ITEM-16-028、公共类型 `CheckpointSnapshot` 的 TIME 七键 + `parentCheckpointRef`、已验收 [`001-TIME`](./WO-ITEM-16-001-TIME.md)。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ schemaVersion, ref, sessionRef, operationRef, rootRef, revision, createdAt, parentCheckpointRef }` → **必须抽出** TIME 七键。**不是** TIME 再包一层 createdAt。**不是** 独立 `{ parentCheckpointRef }` wrap。**不是** 抽出 SNAP。**不是** leftover 钉 `state`（001-B 是转移表）。**不是** persist。**不是** Host disk capture。**不是** Date 解析器。**不是** classify 微 WO。**不得把 16-001 / 20-001 / 22-001-A / 21-001-A / 31-001 / 29-001 / 23-001-A / 28-001 / 17-001 整页标 ready。** 不得改 001-A～K / CREATE / PREVIEW / CONFIRM / SNAP / TIME 产品函数体。不得占用 `FX-ITEM-16-001`～`022`。字母名是 **`PARENT`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-16` / `ACT-ITEM-16-001` 切片 `16-001-PARENT` / `CTR-ITEM-16-028` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + TIME 12/12；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `validateCheckpointSnapshotParentV1`。**不覆盖** Date / state 转移 / persist / Host / 001 整页 |
| 已完成前置 | `WO-ITEM-16-001-TIME` `done/accepted`。本刀必须调用 TIME。不得把 `parentCheckpointRef` 喂给 TIME。**禁止**调用 SNAP / CREATE / 001-D / PREVIEW / CONFIRM |
| 直接后继 | leftover state classify / persist / Host / disk capture / list 仍开。001 整页仍 blocked。不得把 16-001 / 20-001 / 22-001-A / 21-001-A / 31-001 / 29-001 / 23-001-A / 28-001 / 17-001 标 ready |
| 迁移分类 | `适配复用` 001-TIME + ExactRef leftover 纪律；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 八键 TIME 七键 + `parentCheckpointRef` ExactRef leftover | **closed**（本刀 leftover 钉） |
| `02` persist / Host disk capture / list | **out of scope** |
| `03` CheckpointState 转移表 / Date | **out of scope** |
| `04` 16-001 / 20-001 / 22-001-A / 31-001 / 29-001 / 23-001-A / 17-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **Checkpoint snapshot parentCheckpointRef 信封 Domain** 半边。不把 001 标 ready。persist / Host / state 仍开。禁止独立 `{ parentCheckpointRef }` wrap。禁止发明 `CHECKPOINT_PARENT_INVALID`。禁止 `new Date`。禁止调用 SNAP / CREATE。禁止 leftover 钉 `state`（001-B 是 `transitionCheckpointV1`，不是 `{ state }` classify）。禁止 leftover 钉 `ref.id === parentCheckpointRef.id`。禁止 leftover 钉 `ref.revision === parentCheckpointRef.revision`。

TIME 已收口七键，把 `parentCheckpointRef` 当 extra（FORBIDDEN 含 `parentCheckpointRef`）。公共类型写 `parentCheckpointRef?: ExactRef<"checkpoint">`。本刀 leftover 钉该 ExactRef 为新信封必填键。本刀独立可观察：TIME 合法七键对本刀非法。本刀合法八键对 TIME 非法。SNAP 合法六键对本刀非法。缺 `parentCheckpointRef` 不得退回 TIME。

## 1. 功能与目标

给 Checkpoint snapshot 一条同步 Domain：closed 八键 → 抽出 TIME 七键，leftover 钉 `parentCheckpointRef`，冻结 TIME 成功值 + `parentCheckpointRef` 或稳定错误。不算 digest，不解析 Date，不 persist。

### 1.1 leftover 钉

根闭集恰好八键：`schemaVersion`、`ref`、`sessionRef`、`operationRef`、`rootRef`、`revision`、`createdAt`、`parentCheckpointRef`。

优先级：根信封 → 抽出 TIME 七键 → `validateCheckpointSnapshotTimeV1` → leftover 钉 `parentCheckpointRef` ExactRef `"checkpoint"`。

- **必须**调用 `validateCheckpointSnapshotTimeV1`。只传 TIME 七键。TIME / SNAP 错误原样返回。**禁止**把 `parentCheckpointRef` 喂给 TIME
- **禁止**把同一根对象整包喂给 TIME。这不是薄 concat
- **禁止**独立闭集 `{ parentCheckpointRef }`（ExactRef wrap 过薄）。**禁止**独立 TIME 七键 wrap（TIME 已验收）
- **禁止**调用 `validateCheckpointSnapshotCoreV1` / `validateCreateCheckpointInputV1` / `classifyCheckpointReasonV1` / `validatePreviewRewindInputV1` / `validateConfirmRewindInputV1` / `transitionCheckpointV1`
- `parentCheckpointRef` leftover 钉 `ExactRef<"checkpoint">` 三键 `{ kind, id, revision }`：`kind==="checkpoint"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` 整数 `1..2147483647` 非 `-0`
- 嵌套 ExactRef 读取走空 forbidden 集 `Object.freeze([])`，不得把根 FORBIDDEN 套到嵌套 `*.kind`
- extra-key including `state` / `manifestFingerprint` / `coveredCount` / `excludedCount` / `toolReceiptRefs` / `effectRefs` / `reason` / `idempotencyKey` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `CHECKPOINT_INPUT_INVALID`
- TIME 合法七键缺 `parentCheckpointRef` → 本刀 `CHECKPOINT_INPUT_INVALID`（TIME 会接受；本刀独立可观察）
- 本刀合法八键对 TIME 非法（TIME extra `parentCheckpointRef`）
- SNAP 合法六键出现在根 → 本刀 `CHECKPOINT_INPUT_INVALID`
- 不发明 `CHECKPOINT_PARENT_INVALID` / `CHECKPOINT_TIME_INVALID` / `CHECKPOINT_SNAPSHOT_INVALID`
- **禁止** leftover 钉 Date 文法、state 字面、array 界、digest 公式、`ref.id === parentCheckpointRef.id`
- **禁止**调用 `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `skill/domain` / `delivery/domain` / `artifact/domain` / `ui-control/domain` / `subagent/domain`

缺必填 → `CHECKPOINT_INPUT_INVALID`。

成功 `{ status:"ok", value:{ schemaVersion, ref, sessionRef, operationRef, rootRef, revision, createdAt, parentCheckpointRef } }`。TIME 七键用 TIME frozen value。`parentCheckpointRef` leftover frozen。成功值不得含 `state`。

### 1.2 非目标

Date；state 转移；persist；Host；抽出 SNAP；独立 `{ parentCheckpointRef }`；整包喂 TIME；缺 parentCheckpointRef 退回 TIME；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `parentCheckpointRef?: ExactRef<"checkpoint">`。TIME FORBIDDEN 含 `parentCheckpointRef`。架构 `classifyPath` 只认 `checkpoint/domain/`。不 import SNAP / CREATE 产品。

## 3. 架构位置与调用链

```text
validateCheckpointSnapshotParentV1({ schemaVersion, ref, sessionRef, operationRef, rootRef, revision, createdAt, parentCheckpointRef })
→ 根八键
→ validateCheckpointSnapshotTimeV1(TIME 七键)
→ ExactRef checkpoint
→ freeze TIME value + parentCheckpointRef 或 TIME 错误原样
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`CheckpointSnapshot.parentCheckpointRef`；001-TIME；ExactRef leftover；CTR-ITEM-16 `CHECKPOINT_INPUT_INVALID`。禁止发明 `CHECKPOINT_PARENT_INVALID`。禁止占用 `FX-ITEM-16-001`～`022`。禁止调用 SNAP / CREATE / 001-D / PREVIEW / CONFIRM 产品。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-16-checkpoint-rewind/contract.md
docs/items/ITEM-16-checkpoint-rewind/behavior.md
docs/items/ITEM-16-checkpoint-rewind/README.md
docs/items/ITEM-16-checkpoint-rewind/work-orders/WO-ITEM-16-001.md
docs/items/ITEM-16-checkpoint-rewind/work-orders/WO-ITEM-16-001-TIME.md
docs/items/ITEM-16-checkpoint-rewind/work-orders/WO-ITEM-16-001-PARENT.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/checkpoint/domain/snapshot-parent.ts
packages/sdk/test/fixtures/item-16/snapshot-parent.v1.json
packages/sdk/test/item-16/p0/snapshot-parent.test.ts
```

禁止改 001-A～K / CREATE / PREVIEW / CONFIRM / SNAP / TIME 产品函数体。禁止占用 `FX-ITEM-16-001`～`022`。禁止把 16-001 / 20-001 / 22-001-A / 21-001-A / 31-001 / 29-001 / 23-001-A / 28-001 / 17-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。禁止 import `skill/domain` / `delivery/domain` / `subagent/domain`。禁止改 ITEM-17 文档或 `subagent/domain` 产品。

禁止键：`state` / `manifestFingerprint` / `coveredCount` / `excludedCount` / `toolReceiptRefs` / `effectRefs` / `reason` / `idempotencyKey` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-16-028

**Surface：** `packages/sdk/src/checkpoint/domain/snapshot-parent.ts#validateCheckpointSnapshotParentV1`。无 public export。

**输入 / 输出：** closed `{ schemaVersion, ref, sessionRef, operationRef, rootRef, revision, createdAt, parentCheckpointRef }` → frozen 同八键。TIME 七键为 TIME frozen 成功值。

**稳定错误：** `CHECKPOINT_INPUT_INVALID` 及 TIME 原样码。本切片不发 `CHECKPOINT_PARENT_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-16-023`。001-TIME 回归。不要冻 001 整页。

**版本：** `1`。Date / persist / Host / leftover 钉 state / 独立 `{ parentCheckpointRef }` / 整包喂 TIME / 缺 parentCheckpointRef 退回 TIME / 抽出 SNAP / 调用 CREATE / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。不解析 Date。

## 7. 验收

`snapshot-parent.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-16-023",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | TIME 合法七键 + `parentCheckpointRef.kind="checkpoint"` `id="ckpt.0"` → `ok` |
| `extra-state` | 根含 `state` → `CHECKPOINT_INPUT_INVALID` |
| `extra-hash` | 根含 `fingerprint` → `CHECKPOINT_INPUT_INVALID` |
| `missing-parent` | 无 `parentCheckpointRef` → `CHECKPOINT_INPUT_INVALID` |
| `missing-created` | 无 `createdAt` → `CHECKPOINT_INPUT_INVALID` |
| `wrong-kind` | `parentCheckpointRef.kind="session"` → `CHECKPOINT_INPUT_INVALID` |
| `extra-root` | 根含 `persist` → `CHECKPOINT_INPUT_INVALID` |
| `extra-snap` | 根为 SNAP 合法六键 → `CHECKPOINT_INPUT_INVALID` |

另证：源码含 `validateCheckpointSnapshotTimeV1` 调用；不得含 `validateCheckpointSnapshotCoreV1` / `validateCreateCheckpointInputV1` / `classifyCheckpointReasonV1` / `validatePreviewRewindInputV1` / `validateConfirmRewindInputV1` / `transitionCheckpointV1` / `new Date` / `CHECKPOINT_PARENT_INVALID` / `CHECKPOINT_TIME_INVALID` / `sha256Digest` / `from "../../host` / `skill/domain` / `delivery/domain` / `subagent/domain`。001-TIME 回归仍绿。TIME 合法七键对本刀非法。本刀合法八键对 TIME 非法。`parentCheckpointRef.revision=-0` 在 focused TS 另证，不进 JSON。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-16/p0/snapshot-parent.test.ts packages/sdk/test/item-16/p0/snapshot-time.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/checkpoint/domain/snapshot-parent.ts packages/sdk/test/item-16/p0/snapshot-parent.test.ts
git diff --check -- packages/sdk/src/checkpoint/domain/snapshot-parent.ts packages/sdk/test/fixtures/item-16/snapshot-parent.v1.json packages/sdk/test/item-16/p0/snapshot-parent.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 TIME；抽出七键，不整包喂；不 persist / digest / Date；不发明 `CHECKPOINT_PARENT_INVALID`；缺 parentCheckpointRef 不得退回 TIME；不调用 SNAP / CREATE；不解 state
- [x] legal-min 合法；extra state/hash/root/snap；missing-parent / missing-created / wrong-kind 为 `CHECKPOINT_INPUT_INVALID`
- [x] 不改 TIME / SNAP / CREATE / PREVIEW / CONFIRM 产品；16-001 / 20-001 / 22-001-A / 31-001 / 29-001 / 23-001-A / 17-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 Date 解析 / leftover 钉 state / 独立 `{ parentCheckpointRef }` / 整包喂 TIME / 缺 parentCheckpointRef 退回 TIME / 抽出 SNAP / 调用 CREATE / 把 16-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 16-001 / 20-001 / 22-001-A / 21-001-A / 31-001 / 29-001 / 23-001-A / 28-001 / 17-001 页首为 ready。
