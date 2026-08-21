# WO-ITEM-16-001-TIME Checkpoint snapshot createdAt 信封 Domain（无 Date / 无 persist / 无 Host）

> 本页是 ACT-ITEM-16-001 的 **001-TIME** 唯一开工入口。实现者只读本页、CTR-ITEM-16-027、公共类型 `CheckpointSnapshot` 的 SNAP 六键 + `createdAt`、已验收 [`001-SNAP`](./WO-ITEM-16-001-SNAP.md)、23-001-STAMP / 31-001-EXPIRE / 29-001-TIME 时间串 leftover 纪律。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ schemaVersion, ref, sessionRef, operationRef, rootRef, revision, createdAt }` → **必须抽出** SNAP 六键。**不是** SNAP 再包一层 revision。**不是** 独立 `{ createdAt }` wrap。**不是** Date 解析器。**不是** leftover 钉 `parentCheckpointRef`。**不是** leftover 钉 `state`（001-B 是转移表）。**不是** persist。**不是** Host disk capture。**不是** classify 微 WO。**不得把 16-001 / 20-001 / 22-001-A / 21-001-A / 31-001 / 29-001 / 23-001-A / 28-001 / 17-001 整页标 ready。** 不得改 001-A～K / CREATE / PREVIEW / CONFIRM / SNAP 产品函数体。不得占用 `FX-ITEM-16-001`～`021`。字母名是 **`TIME`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-16` / `ACT-ITEM-16-001` 切片 `16-001-TIME` / `CTR-ITEM-16-027` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + SNAP 12/12；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `validateCheckpointSnapshotTimeV1`。**不覆盖** Date / parentCheckpointRef / state 转移 / persist / Host / 001 整页 |
| 已完成前置 | `WO-ITEM-16-001-SNAP` `done/accepted`。本刀必须调用 SNAP。不得把 `createdAt` 喂给 SNAP。**禁止**调用 CREATE / 001-D / PREVIEW / CONFIRM |
| 直接后继 | leftover snapshot parentCheckpointRef 信封已由 [`WO-ITEM-16-001-PARENT`](./WO-ITEM-16-001-PARENT.md) 领取。leftover coveredCount 信封已由 [`WO-ITEM-16-001-COVER`](./WO-ITEM-16-001-COVER.md) 领取。leftover state classify / persist / Host / disk capture / list 仍开。001 整页仍 blocked。不得把 16-001 / 20-001 / 22-001-A / 21-001-A / 31-001 / 29-001 / 23-001-A / 28-001 / 17-001 标 ready |
| 迁移分类 | `适配复用` 001-SNAP + identity leftover（STAMP / EXPIRE / 29-TIME 时间串纪律）；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 七键 SNAP 六键 + `createdAt` + SNAP + identity leftover | **closed**（本刀 leftover 钉） |
| `02` persist / Host disk capture / list | **out of scope** |
| `03` CheckpointState 转移表 / createdAt Date / parentCheckpointRef | **out of scope** |
| `04` 16-001 / 20-001 / 22-001-A / 31-001 / 29-001 / 23-001-A / 17-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **Checkpoint snapshot createdAt 信封 Domain** 半边。不把 001 标 ready。parentCheckpointRef / persist / Host 仍开。禁止独立 `{ createdAt }` wrap。禁止发明 `CHECKPOINT_TIME_INVALID`。禁止 `new Date`。禁止调用 CREATE。禁止 leftover 钉 `parentCheckpointRef`（与 `createdAt` 绑成双必填对公共类型不诚实：`parentCheckpointRef?` 仍可选）。禁止 leftover 钉 `state`（001-B 是 `transitionCheckpointV1`，不是 `{ state }` classify）。

SNAP 已收口六键，把 `createdAt` 当 extra（FORBIDDEN 含 `createdAt`）。公共类型已写死 `createdAt: string`。本刀 leftover 钉 identity，不解 ISO/Date。`parentCheckpointRef` / `state` extra。本刀独立可观察：SNAP 合法六键对本刀非法。本刀合法七键对 SNAP 非法。CREATE 合法六键对本刀非法。

## 1. 功能与目标

给 Checkpoint snapshot 一条同步 Domain：closed `{ schemaVersion, ref, sessionRef, operationRef, rootRef, revision, createdAt }` → 抽出 SNAP 六键，leftover 钉 `createdAt` identity，冻结七键信封或稳定错误。不算 digest，不解析 Date，不 persist。

### 1.1 leftover 钉

根闭集恰好七键：`schemaVersion`、`ref`、`sessionRef`、`operationRef`、`rootRef`、`revision`、`createdAt`。

优先级：根信封 → 抽出 SNAP 六键 → `validateCheckpointSnapshotCoreV1` → leftover 钉 `createdAt` identity。

- **必须**调用 `validateCheckpointSnapshotCoreV1`。只传 SNAP 六键。SNAP 错误原样返回。**禁止**把 `createdAt` 喂给 SNAP
- **禁止**把同一根对象整包喂给 SNAP。这不是薄 concat
- **禁止**独立闭集 `{ createdAt }`（identity wrap 过薄）。**禁止**独立 SNAP 六键 wrap（SNAP 已验收）
- **禁止**调用 `validateCreateCheckpointInputV1` / `classifyCheckpointReasonV1` / `validatePreviewRewindInputV1` / `validateConfirmRewindInputV1` / `transitionCheckpointV1`
- `createdAt` leftover 钉 identity：非空 string，UTF-8 `1..256`，无 NUL，无 unpaired surrogate。**不**发明 ExactRef 正则。**不**解析 Date / ISO。测试可用 `"created.1"`
- extra-key including `state` / `parentCheckpointRef` / `manifestFingerprint` / `coveredCount` / `excludedCount` / `toolReceiptRefs` / `effectRefs` / `reason` / `idempotencyKey` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `CHECKPOINT_INPUT_INVALID`
- SNAP 合法六键缺 `createdAt` → 本刀 `CHECKPOINT_INPUT_INVALID`（SNAP 会接受；本刀独立可观察）
- 本刀合法七键对 SNAP 非法（SNAP extra `createdAt`）
- CREATE 合法六键出现在根 → 本刀 `CHECKPOINT_INPUT_INVALID`
- 不发明 `CHECKPOINT_TIME_INVALID` / `CHECKPOINT_SNAPSHOT_INVALID` / `CHECKPOINT_CREATE_INVALID`
- **禁止** leftover 钉 Date 文法、parentCheckpointRef、state 字面、array 界、digest 公式
- **禁止**调用 `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `skill/domain` / `delivery/domain` / `artifact/domain` / `ui-control/domain` / `subagent/domain`
- 嵌套 ExactRef 读取走 SNAP，本刀不另读 ExactRef

缺必填 → `CHECKPOINT_INPUT_INVALID`。

成功 `{ status:"ok", value:{ schemaVersion, ref, sessionRef, operationRef, rootRef, revision, createdAt } }`。SNAP 六键用 SNAP frozen value。`createdAt` leftover frozen。成功值不得含 `state` / `parentCheckpointRef`。

### 1.2 非目标

Date；parentCheckpointRef；state 转移；persist；Host；抽出 CREATE；独立 `{ createdAt }`；整包喂 SNAP；缺 createdAt 退回 SNAP；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `CheckpointSnapshot.createdAt` 为 string。SNAP FORBIDDEN 含 `createdAt`。架构 `classifyPath` 只认 `checkpoint/domain/`。不 import CREATE 产品。

## 3. 架构位置与调用链

```text
validateCheckpointSnapshotTimeV1({ schemaVersion, ref, sessionRef, operationRef, rootRef, revision, createdAt })
→ 根七键
→ validateCheckpointSnapshotCoreV1(SNAP 六键)
→ identity createdAt
→ freeze 或 SNAP 错误原样
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`CheckpointSnapshot` SNAP 六键 + `createdAt`；001-SNAP；23-001-STAMP / 31-001-EXPIRE / 29-001-TIME 时间串 leftover；CTR-ITEM-16 `CHECKPOINT_INPUT_INVALID`。禁止发明 `CHECKPOINT_TIME_INVALID`。禁止占用 `FX-ITEM-16-001`～`021`。禁止调用 CREATE / 001-D / PREVIEW / CONFIRM 产品。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-16-checkpoint-rewind/contract.md
docs/items/ITEM-16-checkpoint-rewind/behavior.md
docs/items/ITEM-16-checkpoint-rewind/README.md
docs/items/ITEM-16-checkpoint-rewind/work-orders/WO-ITEM-16-001.md
docs/items/ITEM-16-checkpoint-rewind/work-orders/WO-ITEM-16-001-SNAP.md
docs/items/ITEM-16-checkpoint-rewind/work-orders/WO-ITEM-16-001-TIME.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/checkpoint/domain/snapshot-time.ts
packages/sdk/test/fixtures/item-16/snapshot-time.v1.json
packages/sdk/test/item-16/p0/snapshot-time.test.ts
```

禁止改 001-A～K / CREATE / PREVIEW / CONFIRM / SNAP 产品函数体。禁止占用 `FX-ITEM-16-001`～`021`。禁止把 16-001 / 20-001 / 22-001-A / 21-001-A / 31-001 / 29-001 / 23-001-A / 28-001 / 17-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。禁止 import `skill/domain` / `delivery/domain` / `subagent/domain`。禁止改 ITEM-17 / ITEM-20 文档或产品。

禁止键：`state` / `parentCheckpointRef` / `manifestFingerprint` / `coveredCount` / `excludedCount` / `toolReceiptRefs` / `effectRefs` / `reason` / `idempotencyKey` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-16-027

**Surface：** `packages/sdk/src/checkpoint/domain/snapshot-time.ts#validateCheckpointSnapshotTimeV1`。无 public export。

**输入 / 输出：** closed `{ schemaVersion, ref, sessionRef, operationRef, rootRef, revision, createdAt }` → frozen 同七键。SNAP 六键为 SNAP frozen 成功值。

**稳定错误：** `CHECKPOINT_INPUT_INVALID` 及 SNAP 原样码。本切片不发 `CHECKPOINT_TIME_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-16-022`。001-SNAP 回归。不要冻 001 整页。

**版本：** `1`。Date / parentCheckpointRef / persist / Host / 独立 `{ createdAt }` / 整包喂 SNAP / 缺 createdAt 退回 SNAP / 调用 CREATE / leftover 钉 state / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。不解析 Date。

## 7. 验收

`snapshot-time.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-16-022",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | SNAP 合法六键 + `createdAt="created.1"` → `ok` |
| `extra-parent` | 根含 `parentCheckpointRef` → `CHECKPOINT_INPUT_INVALID` |
| `extra-state` | 根含 `state` → `CHECKPOINT_INPUT_INVALID` |
| `missing-created` | 无 `createdAt` → `CHECKPOINT_INPUT_INVALID` |
| `missing-ref` | 无 `ref` → `CHECKPOINT_INPUT_INVALID` |
| `extra-hash` | 根含 `fingerprint` → `CHECKPOINT_INPUT_INVALID` |
| `extra-root` | 根含 `persist` → `CHECKPOINT_INPUT_INVALID` |
| `empty-created` | `createdAt=""` → `CHECKPOINT_INPUT_INVALID` |

另证：源码含 `validateCheckpointSnapshotCoreV1` 调用；不得含 `validateCreateCheckpointInputV1` / `classifyCheckpointReasonV1` / `validatePreviewRewindInputV1` / `validateConfirmRewindInputV1` / `transitionCheckpointV1` / `new Date` / `CHECKPOINT_TIME_INVALID` / `CHECKPOINT_SNAPSHOT_INVALID` / `sha256Digest` / `from "../../host` / `skill/domain` / `delivery/domain` / `subagent/domain`。001-SNAP 回归仍绿。SNAP 合法六键对本刀非法。本刀合法七键对 SNAP 非法。`createdAt` 含 NUL 在 focused TS 另证，不进 JSON。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-16/p0/snapshot-time.test.ts packages/sdk/test/item-16/p0/snapshot-core.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/checkpoint/domain/snapshot-time.ts packages/sdk/test/item-16/p0/snapshot-time.test.ts
git diff --check -- packages/sdk/src/checkpoint/domain/snapshot-time.ts packages/sdk/test/fixtures/item-16/snapshot-time.v1.json packages/sdk/test/item-16/p0/snapshot-time.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 SNAP；抽出六键，不整包喂；不 persist / digest / Date；不发明 `CHECKPOINT_TIME_INVALID`；缺 createdAt 不得退回 SNAP；不调用 CREATE；不解 parentCheckpointRef / state
- [x] legal-min 合法；extra parent/state/hash/root；missing-created / missing-ref / empty-created 为 `CHECKPOINT_INPUT_INVALID`
- [x] 不改 SNAP / CREATE / PREVIEW / CONFIRM 产品；16-001 / 20-001 / 22-001-A / 31-001 / 29-001 / 23-001-A / 17-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 Date 解析 / leftover 钉 parentCheckpointRef / leftover 钉 state / 独立 `{ createdAt }` / 整包喂 SNAP / 缺 createdAt 退回 SNAP / 调用 CREATE / 把 16-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 16-001 / 20-001 / 22-001-A / 21-001-A / 31-001 / 29-001 / 23-001-A / 28-001 / 17-001 页首为 ready。
