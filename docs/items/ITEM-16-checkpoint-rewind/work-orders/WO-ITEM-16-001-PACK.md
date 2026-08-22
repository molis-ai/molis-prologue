# WO-ITEM-16-001-PACK Host 001-K apply 输入七键 Domain（无 001-K wrap / 无 DRAW wrap / 无 16-003）

> 本页是 ACT-ITEM-16-001 的 **001-PACK** 唯一开工入口。实现者只读本页、CTR-ITEM-16-039、已验收 [`001-K`](./WO-ITEM-16-001-K.md) apply 七键、[`001-DRAW`](./WO-ITEM-16-001-DRAW.md) / [`001-SHOT`](./WO-ITEM-16-001-SHOT.md) 只作对照。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ schemaVersion, checkpointId, rootRef, pathRef, bytesHash, logicalSize, idempotencyKey }` → leftover 钉数字 `1` + identity + digest 形 + 整数界。**不是** 001-K 表。**不是** DRAW 七键。**不是** SHOT 九键。**不是** leftover 钉 `state`。**不是** 数组界。**不是** 16-003 durable。**不是** 13-004 `checkpointRef` ready。**不得把 16-001 / 13-004 / 12-005 整页标 ready。** 字母名是 **`PACK`**。不得用 `L`。不得用 `C`。不得用 `E`。不得用 JOIN。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-16` / `ACT-ITEM-16-001` 切片 `16-001-PACK` / `CTR-ITEM-16-039` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 16/16；主 Session 回归 28/28；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `validateCheckpointApplyInputV1`。**不覆盖** 001-K 产品 / DRAW / persist / 001 整页 |
| 已完成前置 | `WO-ITEM-16-001-K` `done`。apply 七键已写死 |
| 直接后继 | leftover 数组界 / persist / state / 16-003 / `checkpointRef` 仍开。16-001 整页仍 blocked |
| 迁移分类 | `适配复用` 001-K apply 七键；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 001-K apply 七键闭集 Domain | **closed**（本刀 leftover 钉） |
| `02` 001-K wrap / DRAW wrap / 16-003 / leftover 钉 `state` | **out of scope** |
| `03` 16-001 / 13-004 整页 | **out of scope** |

本页关闭 16-001 leftover 的 **001-K apply 输入七键 Domain** 半边。不把 001 标 ready。禁止独立 `{ ref }` wrap。禁止抽出 001-K 表。禁止发明 `CHECKPOINT_PACK_INVALID`。禁止 leftover 钉 `state`。禁止发明数组界。本刀不是 `checkpointRef` ready。

**为什么能冻：** 001-K 已写死 apply 七键 `schemaVersion, checkpointId, rootRef, pathRef, bytesHash, logicalSize, idempotencyKey`。`logicalSize` leftover 钉 Host `0..16777216`。DRAW leftover 钉 CAPTURE **输入**七键（有 `relativeSegments`/`targetFingerprint`）。SHOT leftover 钉 inspect **九键输出**。本刀钉 apply **输入**。零 I/O。

**为什么不是 001-K wrap：** 001-K 是 process-private snapshot 表 mint。本刀无 Host、无注入 bytes。禁止调用 `CheckpointSnapshotState.apply`。

**为什么不是 DRAW：** DRAW 有 `relativeSegments`/`targetFingerprint`，无 `bytesHash`/`logicalSize`。DRAW 合法七键对本刀非法。本刀七键对 DRAW 非法。

**为什么不是 SHOT：** SHOT 有 `snapshotVersion`/`ref`/`status`。SHOT 合法九键对本刀非法。

## 1. 功能与目标

`packages/sdk/src/checkpoint/domain/apply-input.ts#validateCheckpointApplyInputV1`。无 public export。

```text
validateCheckpointApplyInputV1(input)
→ 根七键
→ leftover 钉 schemaVersion=1
→ leftover 钉 rootRef / pathRef 三键 identity + revision range
→ leftover 钉 sha256:、checkpointId / idempotencyKey owner_part
→ leftover 钉 logicalSize 0..16777216
→ 冻结七键或 CHECKPOINT_INPUT_INVALID
```

### 1.1 leftover 钉

- 根闭集恰好七键。缺一键 / extra-key / 禁止键 → `CHECKPOINT_INPUT_INVALID`
- `schemaVersion` leftover 钉 `Object.is(..., 1)`
- `checkpointId` leftover 钉非空 string，UTF-8 `1..256`，无 NUL（owner_part；**不**发明 ExactRef 正则；**不**发明 safe-ASCII）
- `rootRef` 三键：`kind==="authorized-root"`；id owner_part；revision 整数 `1..2147483647` 非 `-0`
- `pathRef` 三键：`kind==="opaque-path"`；id owner_part；revision 同 range
- 嵌套 ref 用 `Object.freeze([])` 空 forbidden
- `bytesHash` leftover 钉 `/^sha256:[0-9a-f]{64}$/`。禁止调用 `sha256Digest`
- `logicalSize` leftover 钉整数 `0..16777216` 非 `-0`（Host `MAX_LOGICAL_SIZE`；数字字面不得下划线）
- `idempotencyKey` leftover 钉 owner_part（同 checkpointId；**不**发明 PATH safe-ASCII）
- extra `relativeSegments` / `targetFingerprint` / `leaseRef` / `mode` / `kind` / `status` / `snapshotVersion` / `ref` / `state` / `bytes` / `path` / `execute` / `touch` → `CHECKPOINT_INPUT_INVALID`
- DRAW 七键对本刀非法
- SHOT 九键对本刀非法
- FACT 四键对本刀非法
- GATE 十键对本刀非法
- 禁止调用 001-K / DRAW / SHOT / `validateExactRef` / `sha256Digest` / `capture_from_path` / `CheckpointSnapshotState.apply`
- 禁止 import `host/` / `agent/**` / `policy/**` / `observability/**`
- 禁止 leftover 钉 `state`。禁止发明 toolReceiptRefs / effectRefs 数组界

### 1.2 非目标

001-K 表；DRAW wrap；16-003 durable；persist；state 转移；13-004 `checkpointRef` ready；16-001 整页 ready。

## 2–3. 边界与调用链

ITEM-16 Domain 落在 `packages/sdk/src/checkpoint/domain/**`。无 `Date`、无 Promise、无 Host。七键输入不是 `checkpointRef` 权。

```text
validateCheckpointApplyInputV1(七键)
→ leftover 钉
→ { status:"ok", value } | { status:"error", code:"CHECKPOINT_INPUT_INVALID" }
```

错误码是 `CHECKPOINT_INPUT_INVALID`（001-K apply 形状码），不是 `PATCH_INVALID`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-16-checkpoint-rewind/work-orders/WO-ITEM-16-001-PACK.md
packages/sdk/src/checkpoint/domain/apply-input.ts
packages/sdk/test/item-16/p0/apply-input.test.ts
packages/sdk/test/fixtures/item-16/apply-input.v1.json
```

禁止改 001-K / DRAW / SHOT / FACT 产品、`checkpoint.rs`、roadmap、`lib.rs` / 42/13。禁止占用 `FX-ITEM-16-001`～`033`。fixture `FX-ITEM-16-034`。数字字面不得下划线。源码不得 `https://` / `fetch(` / `new Date` / `validateExactRef` / `sha256Digest` / `validateCheckpointCaptureInputV1` / `capture_from_path`。

与 13-005-FURL 正交：FURL 不改本 allowlist。

## 5. Contract

### CTR-ITEM-16-039

**Surface：** `packages/sdk/src/checkpoint/domain/apply-input.ts#validateCheckpointApplyInputV1`。无 public export。

**输入 / 输出：** closed 七键 → frozen 同七键或 `{status:"error", code:"CHECKPOINT_INPUT_INVALID"}`。

**稳定错误：** `CHECKPOINT_INPUT_INVALID`。禁止发明 `CHECKPOINT_PACK_INVALID`。禁止发 `PATCH_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-16-034`。不要冻 16-001 / 13-004。不是 `checkpointRef` ready。

**版本：** `1`。001-K wrap / DRAW wrap / leftover 钉 `state` / 16-003 / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、secret。无 `Date`。同输入两次输出逐字段相同。不注入 bytes。error 无绝对路径。

## 7. 验收

`apply-input.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-16-034",contractVersion:1,cases:[...]}`。至少：

1. `legal-min` 七键 `logicalSize=0` → ok 且冻结
2. 缺 `idempotencyKey` 非法
3. extra `relativeSegments` 非法
4. DRAW 七键非法
5. SHOT 九键非法
6. FACT 四键非法
7. GATE 十键非法
8. `logicalSize=-0` 非法
9. `schemaVersion` 字符串 `"1"` 非法
10. `rootRef.revision=0` 非法
11. 源码不得含 `validateCheckpointCaptureInputV1` / `validateExactRef` / `sha256Digest` / `capture_from_path` / `host/` / `new Date`

另：同输入两次相等。`logicalSize=16777217` 非法。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-16/p0/apply-input.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 七键 001-K apply 输入信封；零 I/O
- [x] 不是 001-K wrap / DRAW wrap / leftover 钉 `state` / 16-003
- [x] 16-001 / 13-004 整页仍 blocked。不是 `checkpointRef` ready
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 leftover 钉 `state` / 数组界 / 把 16-001 标 ready / 把本刀当 `checkpointRef` ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done / accepted`。16-001 整页保持 `incomplete/blocked`。禁止 `16-003`。

## 执行结果

- 落地 `packages/sdk/src/checkpoint/domain/apply-input.ts#validateCheckpointApplyInputV1`：闭集七键 leftover 钉，零 I/O，无 001-K wrap / DRAW wrap，未 leftover 钉 `state` 为必填根键
- fixture `FX-ITEM-16-034` + focused `packages/sdk/test/item-16/p0/apply-input.test.ts`：16/16 通过
- `node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-16/p0/apply-input.test.ts` exit 0
- `node scripts/check-architecture.mjs --verify-only` → `ARCHITECTURE_VALID` exit 0
- 16-001 / 13-004 整页未改、仍 blocked。不是 `checkpointRef` ready
- 未改 crate / `lib.rs` / 42/13。未写 ACCEPT；review Blocker/P1 待独立复核
