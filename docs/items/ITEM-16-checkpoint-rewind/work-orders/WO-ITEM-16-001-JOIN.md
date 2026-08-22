# WO-ITEM-16-001-JOIN Checkpoint snapshot COVER+parentCheckpointRef 信封 Domain（无 persist / 无 Host / 无转移表）

> 本页是 ACT-ITEM-16-001 的 **001-JOIN** 唯一开工入口。实现者只读本页、CTR-ITEM-16-034、公共类型 `CheckpointSnapshot` 的 COVER 八键 + `parentCheckpointRef`、已验收 [`001-COVER`](./WO-ITEM-16-001-COVER.md)、[`001-PARENT`](./WO-ITEM-16-001-PARENT.md) 兄弟信封。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ schemaVersion, ref, sessionRef, operationRef, rootRef, revision, createdAt, coveredCount, parentCheckpointRef }` → **必须抽出** COVER 八键。**不是** COVER 再包一层 coveredCount。**不是** 独立 `{ parentCheckpointRef }` wrap。**不是** 抽出 PARENT。**不是** wrapping PARENT leftover-pin coveredCount（dual-required veto）。**不是** 抽出 SKIP。**不是** 抽出 LINE。**不是** 抽出 TIME。**不是** leftover 钉 `excludedCount`（SKIP 已收口）。**不是** leftover 钉 `state`（001-B 是转移表）。**不是** leftover 钉 toolReceiptRefs / effectRefs 数组。**不是** persist。**不是** Host disk capture。**不是** Date 解析器。**不是** 可选缺省退回 COVER。**不是** classify 微 WO。**不得把 16-001 / 20-001 / 22-001-A / 21-001-A / 31-001 / 29-001 / 23-001-A / 28-001 / 17-001 整页标 ready。** 不得改 001-A～K / CREATE / PREVIEW / CONFIRM / SNAP / TIME / PARENT / PROPOSAL / TRACE / COVER / SKIP / LINE / `rewind.ts` 产品函数体。不得占用 `FX-ITEM-16-001`～`028`。字母名是 **`JOIN`**。路径 `WO-ITEM-16-001-JOIN`。不得用 LINE（`WO-ITEM-16-001-LINE` 已存在；29-LINE 是 veto 名）。路径与 `WO-ITEM-17-001-JOIN` / `WO-ITEM-29-001-JOIN` 不同。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-16` / `ACT-ITEM-16-001` 切片 `16-001-JOIN` / `CTR-ITEM-16-034` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + COVER 13/13；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `validateCheckpointSnapshotJoinV1`。**不覆盖** Date / persist / Host / wrapping PARENT leftover-pin coveredCount / leftover 钉数组 / leftover 钉 state / leftover 钉 hashes / 001 整页 |
| 已完成前置 | `WO-ITEM-16-001-COVER` `done/accepted`。本刀必须调用 COVER。不得把 `parentCheckpointRef` 喂给 COVER。**禁止**调用 PARENT / SKIP / LINE / TIME / SNAP / CREATE / 001-D / PREVIEW / CONFIRM / TRACE / kernel `validateExactRef` |
| 直接后继 | leftover Host-internal disk capture 已由 [`WO-ITEM-16-001-CAPTURE`](./WO-ITEM-16-001-CAPTURE.md) 实现。leftover toolReceiptRefs 数组 / effectRefs 数组 / persist / state 转移表 / list 仍开。001 整页仍 blocked。不得把 16-001 / 20-001 / 22-001-A / 21-001-A / 31-001 / 29-001 / 23-001-A / 28-001 / 17-001 标 ready |
| 迁移分类 | `适配复用` 001-COVER + ExactRef leftover（29-JOIN wrapping LINK leftover-pin parentDeliveryRef / 17-JOIN wrapping TONE leftover-pin characterRef 纪律）；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 九键 COVER 八键 + `parentCheckpointRef` ExactRef leftover | **closed**（本刀 leftover 钉 ExactRef `"checkpoint"`） |
| `02` persist / Host disk capture / list | **out of scope** |
| `03` wrapping PARENT leftover-pin coveredCount / leftover 钉 excludedCount / leftover 钉 state / leftover 钉数组 / leftover 钉 hashes / Date / dual-required | **out of scope** |
| `04` 16-001 / 20-001 / 22-001-A / 31-001 / 29-001 / 23-001-A / 17-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **Checkpoint snapshot COVER+parentCheckpointRef 信封 Domain** 半边。不把 001 标 ready。persist / Host / 数组 / state 转移表 仍开。禁止独立 `{ parentCheckpointRef }` wrap。禁止可选缺省退回 COVER（缺 `parentCheckpointRef` 必须 `CHECKPOINT_INPUT_INVALID`，不得当 COVER 成功）。禁止发明 `CHECKPOINT_JOIN_INVALID` / `CHECKPOINT_PARENT_INVALID` / `CHECKPOINT_COVER_INVALID`。禁止 `new Date`。禁止调用 PARENT（PARENT 八键缺 `coveredCount`；抽出 PARENT 会把本刀变成 wrapping PARENT leftover-pin `coveredCount`，对公共类型不诚实）。禁止 wrapping PARENT leftover-pin coveredCount（COVER 已 wrapping TIME leftover-pin coveredCount；COVER wrapping PARENT 是 dual-required veto）。禁止抽出 SKIP。禁止抽出 LINE。禁止抽出 TIME。禁止 leftover 钉 `excludedCount`。禁止 leftover 钉 `state`。禁止 leftover 钉 toolReceiptRefs / effectRefs 数组。禁止 leftover 钉 hashes / persist / Host / Date。禁止 dual-required 两枚 NEW 键。禁止调用 SKIP / LINE / TIME / SNAP / CREATE / PREVIEW / CONFIRM / TRACE 产品。禁止调用 kernel `validateExactRef`。禁止重冻 LINE。

COVER 已收口八键，把 `parentCheckpointRef` 当 extra（FORBIDDEN 含 `parentCheckpointRef`）。COVER extra-parent 仍为 COVER extra。公共类型写 `parentCheckpointRef?: ExactRef<"checkpoint">`。PARENT 已 leftover 钉 TIME 七键 + `parentCheckpointRef` 兄弟信封（同祖先 TIME 的 sibling wrap）。本刀 leftover 钉该 ExactRef 为新信封必填键（sequential optional-as-required **一枚 NEW 键**）。`coveredCount` 已由 COVER 收口，本刀 **只** NEW 一枚 `parentCheckpointRef`。这与 29-JOIN 抽出 LINK leftover 钉 `parentDeliveryRef`（该字段已由兄弟 PARENT leftover 钉在同祖先 wrap 上）同形；与 17-JOIN 抽出 TONE leftover 钉 `characterRef`（CHAR 已 leftover 钉 SPAWN+characterRef 兄弟信封）同形。LINE wrapping SKIP leftover-pin `parentCheckpointRef` 是另一闭集（SKIP 九键 = COVER 八键 + `excludedCount`，再加 `parentCheckpointRef`）；不得重冻 LINE。本刀独立可观察：COVER 合法八键对本刀非法。本刀合法九键对 COVER 非法。PARENT 合法八键对本刀非法。LINE 合法十键对本刀非法。SKIP 合法九键对本刀非法。

## 1. 功能与目标

给 Checkpoint snapshot 一条同步 Domain：closed 九键 → 抽出 COVER 八键，leftover 钉 `parentCheckpointRef` ExactRef `"checkpoint"`，冻结 COVER 成功值 + `parentCheckpointRef` 或稳定错误。不算 digest，不解析 Date，不 persist。

用户结果：合法九键得到 frozen 信封；缺 `parentCheckpointRef`、extra-key、错误 kind、或 COVER/TIME 失败则稳定 `CHECKPOINT_INPUT_INVALID`（COVER/TIME 原样码）。

### 1.1 leftover 钉

根闭集恰好九键：COVER 八键 + `parentCheckpointRef`。

LEGAL_JOIN = LEGAL_COVER + `parentCheckpointRef:{kind:"checkpoint",id:"ckpt.0",revision:1}` = `{ schemaVersion:1, ref:{kind:"checkpoint",id:"ckpt.1",revision:1}, sessionRef:{kind:"session",id:"sess.1",revision:1}, operationRef:{kind:"operation",id:"op.1",revision:1}, rootRef:{kind:"authorized-root",id:"root.1",revision:1}, revision:1, createdAt:"created.1", coveredCount:0, parentCheckpointRef:{kind:"checkpoint",id:"ckpt.0",revision:1} }`。LEGAL_COVER 取自 `FX-ITEM-16-026` `legal-min`（八键，无 `parentCheckpointRef`）。LEGAL_JOIN 即 COVER extra-parent fixture 输入。

优先级：根信封 → 抽出 COVER 八键 → leftover 钉 `parentCheckpointRef` ExactRef `"checkpoint"`。

- **必须**调用 `validateCheckpointSnapshotCoverV1`。只传 COVER 八键。COVER / TIME 错误原样返回（`CHECKPOINT_INPUT_INVALID` 及 COVER/TIME 原样码）。**禁止**把 `parentCheckpointRef` 放进喂给 COVER 的对象
- **禁止**把同一根对象整包喂给 COVER。这不是薄 concat
- **禁止**独立闭集 `{ parentCheckpointRef }`（ExactRef wrap 过薄）。**禁止**独立 COVER 八键 wrap（COVER 已验收）
- **禁止**调用 `validateCheckpointSnapshotParentV1`。PARENT 与本刀是兄弟，不是前置抽出
- **禁止**调用 `validateCheckpointSnapshotSkipV1` / `validateCheckpointSnapshotLineV1` / `validateCheckpointSnapshotTimeV1` / `validateCheckpointSnapshotCoreV1` / `validateCreateCheckpointInputV1` / `classifyCheckpointReasonV1` / `validatePreviewRewindInputV1` / `validateConfirmRewindInputV1` / `validateRewindSnapshotCoreV1` / `transitionCheckpointV1` / `validateExactRef`
- `parentCheckpointRef` leftover 钉 ExactRef `"checkpoint"` 三键 `{kind,id,revision}`：`kind==="checkpoint"`；id UTF-8 1..256 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；revision 整数 1..2147483647 非 `-0`
- 嵌套 ExactRef 读取走空 forbidden 集 `Object.freeze([])`，不得把根 FORBIDDEN 套到嵌套 `*.kind`。跟 PARENT / LINE 同一套 in-domain ExactRef leftover，**不**调用 kernel `validateExactRef`
- extra including `excludedCount` / `state` / `toolReceiptRefs` / `effectRefs` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` / `manifestFingerprint` / `reason` / `idempotencyKey` → `CHECKPOINT_INPUT_INVALID`，子 Domain=0
- COVER 合法八键缺 `parentCheckpointRef` → 本刀 `CHECKPOINT_INPUT_INVALID`（COVER 会接受；本刀独立可观察）。**禁止**缺省退回 COVER
- 本刀合法九键对 COVER 非法（COVER extra `parentCheckpointRef`；COVER extra-parent 仍为 COVER extra）
- PARENT 合法八键出现在根 → 本刀 `CHECKPOINT_INPUT_INVALID`（缺 `coveredCount`；不得抽出 PARENT）
- LINE 合法十键出现在根 → 本刀 `CHECKPOINT_INPUT_INVALID`（含 `excludedCount`）
- SKIP 合法九键出现在根 → 本刀 `CHECKPOINT_INPUT_INVALID`
- 不发明 `CHECKPOINT_JOIN_INVALID` / `CHECKPOINT_PARENT_INVALID` / `CHECKPOINT_COVER_INVALID`。COVER/TIME 错误原样
- **禁止** leftover 钉 excludedCount / persist / Date / state / 数组界 / hashes
- **禁止** wrapping PARENT leftover-pin coveredCount（callee 必须是 COVER）
- **禁止** dual-required。`coveredCount` 已由 COVER 收口。本刀只 NEW `parentCheckpointRef`
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `skill/domain` / `delivery/domain` / `subagent/domain` / `hooks/domain`

缺必填 → `CHECKPOINT_INPUT_INVALID`。

成功 `{ status:"ok", value:{ schemaVersion, ref, sessionRef, operationRef, rootRef, revision, createdAt, coveredCount, parentCheckpointRef } }`，其中前八键为 COVER frozen 成功值，`parentCheckpointRef` leftover frozen。成功值不得含 `excludedCount` / `state` / `toolReceiptRefs` / `effectRefs` / `fingerprint` / `persist`。

### 1.2 非目标

persist；Host；抽出 PARENT；抽出 SKIP；抽出 LINE；抽出 TIME；抽出 SNAP；独立 `{ parentCheckpointRef }` wrap；缺 parentCheckpointRef 退回 COVER；wrapping PARENT leftover-pin coveredCount；dual-required；leftover 钉 excludedCount；leftover 钉数组；leftover 钉 state；leftover 钉 hashes；重冻 LINE；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `parentCheckpointRef?: ExactRef<"checkpoint">`。COVER FORBIDDEN 含 `parentCheckpointRef`。extra-parent 仍为 COVER extra。`coveredCount` 已由 COVER leftover 钉，本刀只 NEW 一枚键。PARENT 已 leftover 钉 TIME+parentCheckpointRef 兄弟信封；JOIN 是 COVER 八键 + parentCheckpointRef。LINE wrapping SKIP leftover-pin parentCheckpointRef 是另一闭集，不得重冻。架构 `classifyPath` 只认 `checkpoint/domain/`。路径 `WO-ITEM-16-001-JOIN`。不 import PARENT / SKIP / LINE / TIME / SNAP 产品。COVER 八键信封保持关闭；本刀是新的九键包装信封，不改 COVER 产品。本刀不解 persist / Date。

## 3. 架构位置与调用链

```text
validateCheckpointSnapshotJoinV1(LEGAL_JOIN)
→ 根九键
→ extract COVER 八键
→ validateCheckpointSnapshotCoverV1
→ parentCheckpointRef ExactRef "checkpoint"
→ freeze COVER value + parentCheckpointRef
   或 CHECKPOINT_INPUT_INVALID / COVER-TIME 原样码
```

无 public facade。无 Promise。无 Port。Owner：ITEM-16 Domain。上游：COVER。下游：focused 测试。不跨 ITEM-15 / ITEM-17 / ITEM-29。

### 3.1 只读 accepted source

`CheckpointSnapshot.parentCheckpointRef`；001-COVER；001-PARENT 兄弟纪律；001-LINE 另一闭集不得重冻；29-JOIN wrapping LINK leftover-pin parentDeliveryRef；17-JOIN wrapping TONE leftover-pin characterRef；CTR-ITEM-16 checkpoint 错误码 `CHECKPOINT_INPUT_INVALID`。禁止发明 `CHECKPOINT_JOIN_INVALID` / `CHECKPOINT_PARENT_INVALID` / `CHECKPOINT_COVER_INVALID`。禁止占用 `FX-ITEM-16-001`～`028`。禁止调用 PARENT / SKIP / LINE / TIME / SNAP / CREATE / PREVIEW / CONFIRM / TRACE / kernel `validateExactRef`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-16-checkpoint-rewind/contract.md
docs/items/ITEM-16-checkpoint-rewind/behavior.md
docs/items/ITEM-16-checkpoint-rewind/README.md
docs/items/ITEM-16-checkpoint-rewind/work-orders/WO-ITEM-16-001.md
docs/items/ITEM-16-checkpoint-rewind/work-orders/WO-ITEM-16-001-COVER.md
docs/items/ITEM-16-checkpoint-rewind/work-orders/WO-ITEM-16-001-JOIN.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/checkpoint/domain/snapshot-join.ts
packages/sdk/test/fixtures/item-16/snapshot-join.v1.json
packages/sdk/test/item-16/p0/snapshot-join.test.ts
```

禁止改 001-A～K / CREATE / PREVIEW / CONFIRM / SNAP / TIME / PARENT / PROPOSAL / TRACE / COVER / SKIP / LINE / `rewind.ts` 产品函数体。禁止占用 `FX-ITEM-16-001`～`028`。禁止把 16-001 / 20-001 / 22-001-A / 21-001-A / 31-001 / 29-001 / 23-001-A / 28-001 / 17-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 ready 一句；主 Session 串行。本刀设计关闭不写 roadmap。禁止 import `skill/domain` / `delivery/domain` / `subagent/domain` / `hooks/domain`。禁止改 ITEM-15 / ITEM-17 / ITEM-29 文档或产品。禁止改 `docs/wyj-verify` / `docs/ox-check`。

禁止键：`excludedCount` / `state` / `toolReceiptRefs` / `effectRefs` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` / `manifestFingerprint` / `reason` / `idempotencyKey`。

模块职责：根闭集校验；抽出 COVER 八键；in-domain ExactRef leftover；冻结成功值。不复制 COVER 八键校验。不调用 PARENT。不调用 SKIP。不调用 LINE。不调用 TIME。

## 5. Contract

### CTR-ITEM-16-034

**Surface：** `packages/sdk/src/checkpoint/domain/snapshot-join.ts#validateCheckpointSnapshotJoinV1`。无 public export。

**输入 / 输出：** closed 九键 → frozen COVER 成功值 + `parentCheckpointRef`。前八键为 COVER frozen 成功值。`parentCheckpointRef` leftover ExactRef `"checkpoint"`。

**稳定错误：** `CHECKPOINT_INPUT_INVALID` 及 COVER/TIME 原样码。本切片不发 `CHECKPOINT_JOIN_INVALID` / `CHECKPOINT_PARENT_INVALID` / `CHECKPOINT_COVER_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-16-029`。001-COVER 回归。不要冻 001 整页。

**版本：** `1`。Date / persist / Host / leftover 钉 state / leftover 钉数组 / leftover 钉 hashes / leftover 钉 excludedCount / wrapping PARENT leftover-pin coveredCount / 独立 `{ parentCheckpointRef }` / 整包喂 COVER / 缺 parentCheckpointRef 退回 COVER / 抽出 PARENT/SKIP/LINE/TIME / dual-required / 重冻 LINE / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数，无共享可变状态。幂等：无副作用。失败：稳定码，不抛。崩溃 / 恢复 / 回滚：N/A，无 I/O。不 persist。不算 digest。不解析 Date。不钉 hopCount。不钉数组界。

## 7. 验收

`snapshot-join.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-16-029",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | COVER 八键 + `parentCheckpointRef={kind:"checkpoint",id:"ckpt.0",revision:1}` → `ok` |
| `extra-refs` | 根含 `toolReceiptRefs` → `CHECKPOINT_INPUT_INVALID` |
| `extra-hash` | 根含 `fingerprint` → `CHECKPOINT_INPUT_INVALID` |
| `missing-parent` | COVER 八键无 `parentCheckpointRef` → `CHECKPOINT_INPUT_INVALID` |
| `missing-count` | 无 `coveredCount`（仍有 `parentCheckpointRef`）→ `CHECKPOINT_INPUT_INVALID` |
| `wrong-kind` | `parentCheckpointRef.kind="session"` → `CHECKPOINT_INPUT_INVALID` |
| `extra-root` | 根含 `persist` → `CHECKPOINT_INPUT_INVALID` |
| `extra-excluded` | 根含 `excludedCount`（LINE 十键形，不必再抄 LINE 其余 extra）→ `CHECKPOINT_INPUT_INVALID` |

另证：源码必须含 `validateCheckpointSnapshotCoverV1`。源码不得含 `validateCheckpointSnapshotParentV1` / `validateCheckpointSnapshotSkipV1` / `validateCheckpointSnapshotLineV1` / `validateCheckpointSnapshotTimeV1` / `validateExactRef` / `CHECKPOINT_JOIN_INVALID` / `sha256Digest` / `new Date` / `hooks/domain` / `from "../../host`。001-COVER 回归仍绿。COVER 合法八键对本刀非法。本刀合法九键对 COVER 非法。PARENT 合法八键作为根对本刀非法。LINE 合法十键作为根对本刀非法。SKIP 合法九键作为根对本刀非法。`parentCheckpointRef.revision=-0` 在 focused TS 另证，不进 JSON。不得 leftover 钉 excludedCount / 数组 / state / hashes / Date / persist。不得 wrapping PARENT leftover-pin coveredCount。不得 dual-required。不得重冻 LINE。不得冻 001 整页。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-16/p0/snapshot-join.test.ts packages/sdk/test/item-16/p0/snapshot-cover.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/checkpoint/domain/snapshot-join.ts packages/sdk/test/item-16/p0/snapshot-join.test.ts
git diff --check -- packages/sdk/src/checkpoint/domain/snapshot-join.ts packages/sdk/test/fixtures/item-16/snapshot-join.v1.json packages/sdk/test/item-16/p0/snapshot-join.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 COVER；抽出八键，不整包喂；不 persist / digest / Date；不发明 `CHECKPOINT_JOIN_INVALID` / `CHECKPOINT_PARENT_INVALID` / `CHECKPOINT_COVER_INVALID`；缺 parentCheckpointRef 不得退回 COVER；不调用 PARENT / SKIP / LINE / TIME / SNAP / CREATE / PREVIEW / CONFIRM / TRACE / kernel `validateExactRef`；不钉 excludedCount / 数组 / state / hashes；不 wrapping PARENT leftover-pin coveredCount；不 dual-required；不重冻 LINE
- [x] legal-min 合法；extra refs/hash/root/excluded；missing-parent / missing-count / wrong-kind 为 `CHECKPOINT_INPUT_INVALID`
- [x] 不改 COVER / PARENT / SKIP / LINE / TIME / SNAP 产品；16-001 / 20-001 / 22-001-A / 31-001 / 29-001 / 23-001-A / 17-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 leftover 钉 excludedCount / leftover 钉数组 / leftover 钉 state / leftover 钉 hashes / leftover 钉 Date / leftover 钉 persist / wrapping PARENT leftover-pin coveredCount / 调用 PARENT 产品 / 调用 SKIP / LINE / TIME / SNAP 产品 / 独立 `{ parentCheckpointRef }` wrap / 缺 parentCheckpointRef 退回 COVER / dual-required / 重冻 LINE / 把 001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001 整页保持 blocked。

1. 确认页首 `ready/ready`。
2. 本刀设计关闭不写产品、不 commit、不改 roadmap。
3. 实现阶段写 Domain + fixture + focused test，跑 §7。
4. 不得改 16-001 / 20-001 / 22-001-A / 21-001-A / 31-001 / 29-001 / 23-001-A / 28-001 / 17-001 页首为 ready。
