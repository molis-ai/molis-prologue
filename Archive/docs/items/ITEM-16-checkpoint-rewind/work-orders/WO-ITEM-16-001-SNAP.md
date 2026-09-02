# WO-ITEM-16-001-SNAP Checkpoint snapshot 核心信封 Domain（无 persist / 无 Host / 无 Date）

> 本页是 ACT-ITEM-16-001 的 **001-SNAP** 唯一开工入口。实现者只读本页、CTR-ITEM-16-026、公共类型 `CheckpointSnapshot` 的六 leftover 键、已验收 [`001-CREATE`](./WO-ITEM-16-001-CREATE.md) ExactRef leftover。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ schemaVersion, ref, sessionRef, operationRef, rootRef, revision }` → leftover 钉数字 `1` + 四枚 ExactRef + 正整数。**不是** CREATE 再包一层 reason。**不是** 独立 `{ ref }` wrap。**不是** 抽出 CREATE。**不是** leftover 钉 `state`（001-B 是转移表）。**不是** persist。**不是** Host disk capture。**不是** classify 微 WO。**不得把 16-001 / 20-001 / 22-001-A / 21-001-A / 31-001 / 29-001 / 23-001-A / 28-001 / 17-001 整页标 ready。** 不得改 001-A～K / CREATE / PREVIEW / CONFIRM 产品函数体。不得占用 `FX-ITEM-16-001`～`020`。字母名是 **`SNAP`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-16` / `ACT-ITEM-16-001` 切片 `16-001-SNAP` / `CTR-ITEM-16-026` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + CREATE 12/12；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `validateCheckpointSnapshotCoreV1`。**不覆盖** persist / Host / state 转移 / createdAt / 001 整页 |
| 已完成前置 | `WO-ITEM-16-001-CREATE` `done/accepted`。本刀 **禁止** 调用 CREATE / 001-D / PREVIEW / CONFIRM / persist / 001-K |
| 直接后继 | leftover snapshot createdAt 信封已由 [`WO-ITEM-16-001-TIME`](./WO-ITEM-16-001-TIME.md) 领取。leftover parentCheckpointRef ExactRef / state classify / persist / Host / disk capture / list 仍开。001 整页仍 blocked。不得把 16-001 / 20-001 / 22-001-A / 21-001-A / 31-001 / 29-001 / 23-001-A / 28-001 / 17-001 标 ready |
| 迁移分类 | `适配复用` CREATE ExactRef leftover + schemaVersion leftover + 正整数 leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 六键 `{ schemaVersion, ref, sessionRef, operationRef, rootRef, revision }` leftover | **closed**（本刀 leftover 钉） |
| `02` persist / Host disk capture / list | **out of scope** |
| `03` CheckpointState 转移表 / createdAt Date / parentCheckpointRef | **out of scope** |
| `04` 16-001 / 20-001 / 22-001-A / 31-001 / 29-001 / 23-001-A / 17-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **Checkpoint snapshot 核心信封 Domain** 半边。不把 001 标 ready。persist / Host 仍开。禁止独立 `{ ref }` wrap。禁止抽出 CREATE。禁止发明 `CHECKPOINT_SNAPSHOT_INVALID`。禁止 leftover 钉 `ref.revision === revision`。禁止 leftover 钉 `state`（001-B 是 `transitionCheckpointV1`，不是 `{ state }` classify）。

CREATE 已收口六键 `{ sessionRef, operationRef, rootRef, reason, expectedSessionRevision, idempotencyKey }`。公共类型 `CheckpointSnapshot` 六 leftover 必填键已写死。本刀独立可观察：CREATE 合法六键对本刀非法。本刀合法六键对 CREATE 非法。CONFIRM 合法四键对本刀非法。

## 1. 功能与目标

给 Checkpoint snapshot 一条同步 Domain：closed 六键 → leftover 钉数字 `1`、四枚 ExactRef 与正整数，冻结六键或稳定错误。不 persist，不 Host，不算 digest，不读 Date。

### 1.1 leftover 钉

根闭集恰好六键：`schemaVersion`、`ref`、`sessionRef`、`operationRef`、`rootRef`、`revision`。

优先级：根信封 → leftover 钉 `schemaVersion` 数字 `1` → leftover 钉四枚 ExactRef → leftover 钉 `revision` 正整数。

- **禁止**调用 `validateCreateCheckpointInputV1` / `classifyCheckpointReasonV1` / `validatePreviewRewindInputV1` / `validateConfirmRewindInputV1` / `transitionCheckpointV1` / persist
- **禁止**独立闭集 `{ ref }`（ExactRef wrap 过薄）
- `schemaVersion` leftover 钉数字 `1`。用 `!== 1`（拒绝字符串 `"1"` 与 `-0`）
- `ref` leftover 钉 `ExactRef<"checkpoint">` 三键 `{ kind, id, revision }`：`kind==="checkpoint"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` 整数 `1..2147483647` 非 `-0`
- `sessionRef` leftover 钉 `ExactRef<"session">` 同形
- `operationRef` leftover 钉 `ExactRef<"operation">` 同形
- `rootRef` leftover 钉 `ExactRef<"authorized-root">` 同形
- 嵌套 ExactRef 读取走空 forbidden 集 `Object.freeze([])`，不得把根 FORBIDDEN 套到嵌套 `*.kind`
- 根 `revision` leftover 钉整数 `1..2147483647` 非 `-0`。字符串 `"1"` 非法。**不**要求等于 `ref.revision`
- extra-key including `state` / `createdAt` / `parentCheckpointRef` / `manifestFingerprint` / `coveredCount` / `excludedCount` / `toolReceiptRefs` / `effectRefs` / `reason` / `idempotencyKey` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `CHECKPOINT_INPUT_INVALID`
- CREATE 合法六键出现在根 → 本刀 `CHECKPOINT_INPUT_INVALID`
- 本刀合法六键对 CREATE 非法
- 不发明 `CHECKPOINT_SNAPSHOT_INVALID` / `CHECKPOINT_CREATE_INVALID`
- **禁止** leftover 钉 createdAt identity、parentCheckpointRef、state 字面、array 界、digest 公式
- **禁止**调用 `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `skill/domain` / `delivery/domain` / `artifact/domain` / `ui-control/domain` / `subagent/domain`

缺必填 → `CHECKPOINT_INPUT_INVALID`。

成功 `{ status:"ok", value:{ schemaVersion, ref, sessionRef, operationRef, rootRef, revision } }`，其中 `schemaVersion` 为 `1`。成功值不得含 `state` / `createdAt`。

### 1.2 非目标

persist；Host；state 转移；createdAt Date；抽出 CREATE；独立 `{ ref }`；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `CheckpointSnapshot` 六 leftover 键。架构 `classifyPath` 只认 `checkpoint/domain/`。不 import CREATE 产品。

## 3. 架构位置与调用链

```text
validateCheckpointSnapshotCoreV1({ schemaVersion, ref, sessionRef, operationRef, rootRef, revision })
→ 根六键
→ schemaVersion === 1
→ ExactRef checkpoint / session / operation / authorized-root
→ integer revision
→ freeze 或 CHECKPOINT_INPUT_INVALID
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`CheckpointSnapshot` 六 leftover 键；CREATE ExactRef leftover；CTR-ITEM-16 create 错误码 `CHECKPOINT_INPUT_INVALID`。禁止发明 `CHECKPOINT_SNAPSHOT_INVALID`。禁止占用 `FX-ITEM-16-001`～`020`。禁止调用 CREATE / 001-D / PREVIEW / CONFIRM 产品。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-16-checkpoint-rewind/contract.md
docs/items/ITEM-16-checkpoint-rewind/behavior.md
docs/items/ITEM-16-checkpoint-rewind/README.md
docs/items/ITEM-16-checkpoint-rewind/work-orders/WO-ITEM-16-001.md
docs/items/ITEM-16-checkpoint-rewind/work-orders/WO-ITEM-16-001-CREATE.md
docs/items/ITEM-16-checkpoint-rewind/work-orders/WO-ITEM-16-001-SNAP.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/checkpoint/domain/snapshot-core.ts
packages/sdk/test/fixtures/item-16/snapshot-core.v1.json
packages/sdk/test/item-16/p0/snapshot-core.test.ts
```

禁止改 001-A～K / CREATE / PREVIEW / CONFIRM 产品函数体。禁止占用 `FX-ITEM-16-001`～`020`。禁止把 16-001 / 20-001 / 22-001-A / 21-001-A / 31-001 / 29-001 / 23-001-A / 28-001 / 17-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。禁止 import `skill/domain` / `delivery/domain` / `subagent/domain`。禁止改 ITEM-17 / ITEM-20 文档或产品。

禁止键：`state` / `createdAt` / `parentCheckpointRef` / `manifestFingerprint` / `coveredCount` / `excludedCount` / `toolReceiptRefs` / `effectRefs` / `reason` / `idempotencyKey` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-16-026

**Surface：** `packages/sdk/src/checkpoint/domain/snapshot-core.ts#validateCheckpointSnapshotCoreV1`。无 public export。

**输入 / 输出：** closed 六键 → frozen `{ schemaVersion, ref, sessionRef, operationRef, rootRef, revision }`。`schemaVersion` 为 `1`。

**稳定错误：** `CHECKPOINT_INPUT_INVALID`。本切片不发 `CHECKPOINT_SNAPSHOT_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-16-021`。001-CREATE 回归。不要冻 001 整页。

**版本：** `1`。persist / Host / leftover 钉 state / createdAt / 独立 `{ ref }` / 抽出 CREATE / 调用 001-D / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。

## 7. 验收

`snapshot-core.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-16-021",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | `schemaVersion=1` + `ref.kind="checkpoint"` `id="ckpt.1"` + `revision=1` → `ok` |
| `extra-state` | 根含 `state` → `CHECKPOINT_INPUT_INVALID` |
| `extra-time` | 根含 `createdAt` → `CHECKPOINT_INPUT_INVALID` |
| `missing-ref` | 无 `ref` → `CHECKPOINT_INPUT_INVALID` |
| `missing-session` | 无 `sessionRef` → `CHECKPOINT_INPUT_INVALID` |
| `wrong-kind` | `ref.kind="session"` → `CHECKPOINT_INPUT_INVALID` |
| `extra-root` | 根含 `persist` → `CHECKPOINT_INPUT_INVALID` |
| `string-version` | `schemaVersion="1"` → `CHECKPOINT_INPUT_INVALID` |

另证：源码不得含 `validateCreateCheckpointInputV1` / `classifyCheckpointReasonV1` / `validatePreviewRewindInputV1` / `validateConfirmRewindInputV1` / `transitionCheckpointV1` / `CHECKPOINT_SNAPSHOT_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `skill/domain` / `delivery/domain` / `subagent/domain`。001-CREATE 回归仍绿。CREATE 合法六键对本刀非法。本刀合法六键对 CREATE 非法。`revision=-0` 在 focused TS 另证，不进 JSON。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-16/p0/snapshot-core.test.ts packages/sdk/test/item-16/p0/create-input.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/checkpoint/domain/snapshot-core.ts packages/sdk/test/item-16/p0/snapshot-core.test.ts
git diff --check -- packages/sdk/src/checkpoint/domain/snapshot-core.ts packages/sdk/test/fixtures/item-16/snapshot-core.v1.json packages/sdk/test/item-16/p0/snapshot-core.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；不调 CREATE / 001-D / persist / digest / Date；不发明 `CHECKPOINT_SNAPSHOT_INVALID`；不解 state 转移
- [x] legal-min 合法；extra state/time/root；missing-ref / missing-session / wrong-kind / string-version 为 `CHECKPOINT_INPUT_INVALID`
- [x] 不改 CREATE / PREVIEW / CONFIRM / 001-D 产品；16-001 / 20-001 / 22-001-A / 31-001 / 29-001 / 23-001-A / 17-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 persist / Host / leftover 钉 state / 独立 `{ ref }` / 抽出 CREATE / 调用 001-D / 把 16-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 16-001 / 20-001 / 22-001-A / 21-001-A / 31-001 / 29-001 / 23-001-A / 28-001 / 17-001 页首为 ready。
