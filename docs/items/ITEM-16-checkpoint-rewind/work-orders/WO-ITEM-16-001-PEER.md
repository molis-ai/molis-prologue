# WO-ITEM-16-001-PEER Host 001-K inspect 输入两键 Domain（无 001-K wrap / 无 SHOT wrap / 无 SEEK wrap）

> 本页是 ACT-ITEM-16-001 的 **001-PEER** 唯一开工入口。实现者只读本页、CTR-ITEM-16-041、已验收 [`001-K`](./WO-ITEM-16-001-K.md) inspect 两键、[`001-REEF`](./WO-ITEM-16-001-REEF.md) / [`001-SHOT`](./WO-ITEM-16-001-SHOT.md) / [`005-SEEK`](../../ITEM-13-authorized-root-command/work-orders/WO-ITEM-13-005-SEEK.md) 只作对照。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ schemaVersion, ref }` → leftover 钉数字 `1` + decode_snapshot_ref。**不是** 001-K 表。**不是** SHOT 九键输出。**不是** REEF 三键。**不是** SEEK 两键（qitem）。**不是** leftover 钉 `state`。**不是** 数组界。**不是** 16-003 durable。**不是** 13-004 `checkpointRef` ready。**不是** 独立 `{ ref }` wrap：两键已是 Host `decode_inspect` 既有闭集。**不得把 16-001 / 13-004 / 12-005 整页标 ready。** 字母名是 **`PEER`**。不得用 `L`。不得用 `C`。不得用 `E`。不得用 JOIN。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-16` / `ACT-ITEM-16-001` 切片 `16-001-PEER` / `CTR-ITEM-16-041` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 15/15；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `validateCheckpointInspectInputV1`。**不覆盖** 001-K 产品 / SHOT / persist / 001 整页 |
| 已完成前置 | `WO-ITEM-16-001-K` `done`。inspect 两键已写死 |
| 直接后继 | leftover 数组界 / persist / state / 16-003 / `checkpointRef` 仍开。16-001 整页仍 blocked |
| 迁移分类 | `适配复用` 001-K inspect 两键；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 001-K inspect 两键闭集 Domain | **closed**（本刀 leftover 钉） |
| `02` 001-K wrap / SHOT wrap / SEEK wrap / 16-003 / leftover 钉 `state` | **out of scope** |
| `03` 16-001 / 13-004 整页 | **out of scope** |

本页关闭 16-001 leftover 的 **001-K inspect 输入两键 Domain** 半边。不把 001 标 ready。禁止抽出 001-K 表。禁止发明 `CHECKPOINT_PEER_INVALID`。禁止 leftover 钉 `state`。禁止发明数组界。本刀不是 `checkpointRef` ready。本刀不解 secret-scan / Grant / Host commit / durable queue。

**为什么能冻：** 001-K 已写死 inspect 两键 `schemaVersion, ref`。`ref` 走 Host `decode_snapshot_ref`（`kind="checkpoint-snapshot"`，id 以 `snapshot:` 开头，revision 仅 `1`）。SHOT leftover 钉 inspect **九键输出**。REEF leftover 钉 revoke **三键输入**。SEEK leftover 钉 queue inspect **两键**（qitem）。本刀钉 checkpoint inspect **输入**。对照 SEEK 输入 vs LOOK 输出。零 I/O。

**为什么不是独立 `{ ref }` wrap：** 两键已是 Host 001-K inspect 输入闭集的既有键。REEF 合法三键对本刀非法（多 `idempotencyKey`）。本刀合法两键对 REEF 非法。

**为什么不是 SEEK：** SEEK `ref.kind="file-mutation-queue-item"` 且 id 以 `qitem:` 开头，错误码 `QUEUE_INPUT_INVALID`。SEEK 合法两键对本刀非法。本刀合法两键对 SEEK 非法。

**为什么不是 SHOT / PACK / REEF：** SHOT 九键有 `snapshotVersion`/`status`/`bytesHash`。PACK 七键有 `bytesHash`/`logicalSize`。REEF 有 `idempotencyKey`。三者合法根对本刀非法。

## 1. 功能与目标

`packages/sdk/src/checkpoint/domain/inspect-input.ts#validateCheckpointInspectInputV1`。无 public export。

```text
validateCheckpointInspectInputV1(input)
→ 根两键
→ leftover 钉 schemaVersion=1
→ leftover 钉 ref：kind + snapshot: 前缀 + revision=1 + owner_part
→ 冻结两键或 CHECKPOINT_INPUT_INVALID
```

### 1.1 leftover 钉

- 根闭集恰好两键。缺一键 / extra-key / 禁止键 → `CHECKPOINT_INPUT_INVALID`
- `schemaVersion` leftover 钉 `Object.is(..., 1)`
- `ref` 三键：`kind==="checkpoint-snapshot"`；`id` 非空 string，UTF-8 `1..256`，无 NUL，且以 `"snapshot:"` 开头（Host `decode_snapshot_ref`；**不**发明 ExactRef 正则）；`revision` leftover 钉 `Object.is(..., 1)`
- 嵌套 ref 用 `Object.freeze([])` 空 forbidden
- extra `idempotencyKey` / `status` / `bytesHash` / `logicalSize` / `checkpointId` / `rootRef` / `pathRef` / `state` / `snapshotVersion` / `started` / `durable` / `path` / `lease` / `execute` / `text` / `bytes` → `CHECKPOINT_INPUT_INVALID`
- REEF 三键对本刀非法
- SEEK 两键对本刀非法
- SHOT 九键对本刀非法
- PACK 七键对本刀非法
- FACT 四键对本刀非法
- 禁止调用 001-K / SHOT / REEF / SEEK / `validateExactRef` / `sha256Digest` / `CheckpointSnapshotState` inspect 产品
- 禁止 import `host/` / `agent/**` / `policy/**` / `observability/**`
- 禁止 leftover 钉 `state`。禁止发明 toolReceiptRefs / effectRefs 数组界

### 1.2 非目标

001-K 表；SHOT wrap；SEEK wrap；16-003 durable；persist；state 转移；secret-scan / Grant / Host commit；13-004 `checkpointRef` ready；16-001 整页 ready。

## 2–3. 边界与调用链

ITEM-16 Domain 落在 `packages/sdk/src/checkpoint/domain/**`。无 `Date`、无 Promise、无 Host。两键输入不是 `checkpointRef` 权。

```text
validateCheckpointInspectInputV1(两键)
→ leftover 钉
→ { status:"ok", value } | { status:"error", code:"CHECKPOINT_INPUT_INVALID" }
```

错误码是 `CHECKPOINT_INPUT_INVALID`（001-K inspect 形状码），不是 `QUEUE_INPUT_INVALID`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-16-checkpoint-rewind/work-orders/WO-ITEM-16-001-PEER.md
packages/sdk/src/checkpoint/domain/inspect-input.ts
packages/sdk/test/item-16/p0/inspect-input.test.ts
packages/sdk/test/fixtures/item-16/inspect-input.v1.json
```

禁止改 001-K / SHOT / REEF / PACK / FACT 产品、`checkpoint.rs`、roadmap、`lib.rs` / 42/13。禁止占用 `FX-ITEM-16-001`～`035`。fixture `FX-ITEM-16-036`。数字字面不得下划线。源码不得 `https://` / `fetch(` / `new Date` / `validateExactRef` / `sha256Digest` / `validateCheckpointRevokeInputV1` / `validateFileMutationQueueInspectInputV1`。

本刀无 ITEM-13 writer 正交 allowlist。不要改 SEEK 产品。

## 5. Contract

### CTR-ITEM-16-041

**Surface：** `packages/sdk/src/checkpoint/domain/inspect-input.ts#validateCheckpointInspectInputV1`。无 public export。

**输入 / 输出：** closed 两键 → frozen 同两键或 `{status:"error", code:"CHECKPOINT_INPUT_INVALID"}`。

**稳定错误：** `CHECKPOINT_INPUT_INVALID`。禁止发明 `CHECKPOINT_PEER_INVALID`。禁止发 `QUEUE_INPUT_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-16-036`。不要冻 16-001 / 13-004。不是 `checkpointRef` ready。

**版本：** `1`。001-K wrap / SHOT wrap / SEEK wrap / leftover 钉 `state` / 16-003 / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、secret。无 `Date`。同输入两次输出逐字段相同。不读盘。error 无绝对路径。

## 7. 验收

`inspect-input.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-16-036",contractVersion:1,cases:[...]}`。至少：

1. `legal-min` 两键 `ref.id` 以 `snapshot:` 开头 `revision=1` → ok 且冻结
2. 缺 `ref` 非法
3. extra `idempotencyKey` 非法
4. REEF 三键非法
5. SEEK 两键非法
6. SHOT 九键非法
7. PACK 七键非法
8. `ref.id` 不以 `snapshot:` 开头非法
9. `schemaVersion` 字符串 `"1"` 非法
10. `ref.revision=2` 非法
11. 源码不得含 `validateCheckpointRevokeInputV1` / `validateFileMutationQueueInspectInputV1` / `validateExactRef` / `sha256Digest` / `host/` / `new Date`

另：同输入两次相等。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-16/p0/inspect-input.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 两键 001-K inspect 输入信封；零 I/O
- [x] 不是 001-K wrap / SHOT wrap / SEEK wrap / leftover 钉 `state` / 16-003
- [x] 16-001 / 13-004 整页仍 blocked。不是 `checkpointRef` ready
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 leftover 钉 `state` / 数组界 / Host commit / Grant / secret-scan / 把 16-001 标 ready / 把本刀当 `checkpointRef` ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done / accepted`。16-001 整页保持 `incomplete/blocked`。禁止 `16-003`。

## 执行结果

- 落地 `packages/sdk/src/checkpoint/domain/inspect-input.ts#validateCheckpointInspectInputV1`：闭集两键 leftover 钉，零 I/O，无 001-K wrap / SHOT wrap / SEEK wrap，未 leftover 钉 `state` 为必填根键
- fixture `FX-ITEM-16-036` + focused `packages/sdk/test/item-16/p0/inspect-input.test.ts`：15/15 通过
- `node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-16/p0/inspect-input.test.ts` exit 0
- `node scripts/check-architecture.mjs --verify-only` → `ARCHITECTURE_VALID` exit 0
- 16-001 / 13-004 整页未改、仍 blocked。不是 `checkpointRef` ready
- 未改 crate / `lib.rs` / 42/13。未写 ACCEPT；review Blocker/P1 待独立复核
