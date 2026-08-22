# WO-ITEM-16-001-FACT Host assert_ready 四键 Domain（无 SHOT wrap / 无 CAPTURE / 无 command）

> 本页是 ACT-ITEM-16-001 的 **001-FACT** 唯一开工入口。实现者只读本页、CTR-ITEM-16-037、已验收 [`001-K`](./WO-ITEM-16-001-K.md) `assert_ready` 四键、[`001-SHOT`](./WO-ITEM-16-001-SHOT.md) 只作对照。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ schemaVersion, snapshotVersion, ref, status }` → leftover 钉数字 `1` + 闭集字面 + ExactRef + `status="ready"`。**不是** SHOT 九键。**不是** SNAP。**不是** CAPTURE。**不是** 抽出 SHOT。**不是** leftover 钉 `revoked`。**不是** 13-004 `checkpointRef` ready。**不得把 16-001 / 13-004 / 12-005 整页标 ready。** 字母名是 **`FACT`**。不得用 `L`。不得用 `E`。不得用 JOIN。不得用 `DISK`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-16` / `ACT-ITEM-16-001` 切片 `16-001-FACT` / `CTR-ITEM-16-037` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 16/16；主 Session 回归 29/29；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `validateCheckpointReadyFactV1`。**不覆盖** SHOT 产品 / CAPTURE / persist / 001 整页 |
| 已完成前置 | `WO-ITEM-16-001-K` `done`。`assert_ready` 四键已写死 |
| 直接后继 | leftover 数组界 / persist / list / 16-003 durable 仍开。001 整页仍 blocked |
| 迁移分类 | `适配复用` 001-K `assert_ready` 四键；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 001-K `assert_ready` 四键闭集 Domain | **closed**（本刀 leftover 钉） |
| `02` SHOT wrap / CAPTURE / persist / 16-003 / 新 command | **out of scope** |
| `03` 16-001 / 13-004 整页 | **out of scope** |

本页关闭 16-001 leftover 的 **Host `assert_ready` 四键 Domain** 半边。不把 001 标 ready。不关 `BLOCK-13-004-03`。禁止独立 `{ ref }` wrap。禁止抽出 SHOT。禁止发明 `CHECKPOINT_FACT_INVALID`。禁止 `005-E`。禁止 leftover 钉 16-003 durable。

**为什么能冻：** 001-K 已写死 `assert_ready` 成功四键 `schemaVersion, snapshotVersion, ref, status`，`snapshotVersion="checkpoint-snapshot-v1"`，`status` 仅 `"ready"`，`ref.kind="checkpoint-snapshot"`，`revision=1`。该 fact 不能授权写盘。本刀只把该四键收成闭集编译器。

**为什么不是 SHOT：** SHOT 根是九键，且允许 `status=revoked`。本刀只有四键，`status` 只能 `ready`。SHOT 合法九键对本刀非法。本刀合法四键对 SHOT 非法。禁止调用 `validateCheckpointHostSnapshotV1`。

## 1. 功能与目标

`packages/sdk/src/checkpoint/domain/ready-fact.ts#validateCheckpointReadyFactV1`。无 public export。

```text
validateCheckpointReadyFactV1(input)
→ 根四键
→ leftover 钉 schemaVersion=1、snapshotVersion="checkpoint-snapshot-v1"
→ leftover 钉 ref ExactRef "checkpoint-snapshot" revision=1、id 以 "snapshot:" 开头
→ leftover 钉 status="ready"
→ 冻结四键或 CHECKPOINT_INPUT_INVALID
```

### 1.1 leftover 钉

- 根闭集恰好四键。缺一键 / extra-key / 禁止键 → `CHECKPOINT_INPUT_INVALID`
- `schemaVersion` leftover 钉 `Object.is(..., 1)`
- `snapshotVersion` leftover 钉 `"checkpoint-snapshot-v1"`
- `ref` 三键：`kind==="checkpoint-snapshot"`；`id` UTF-8 `1..256` 且 ExactRef 正则且以 `"snapshot:"` 开头；`revision` leftover 钉 `Object.is(..., 1)`
- 嵌套 ExactRef 走空 forbidden 集
- `status` leftover 钉 `"ready"`。`revoked` 非法
- extra `checkpointId` / `rootRef` / `pathRef` / `bytesHash` / `logicalSize` / `sessionRef` / `state` / `bytes` / `path` / `lease` / `execute` / `capture` → `CHECKPOINT_INPUT_INVALID`
- SHOT 九键对本刀非法
- SNAP 六键对本刀非法
- 禁止调用 SHOT / SNAP / CAPTURE / `validateExactRef` / `sha256Digest`
- 禁止 import `host/` / `agent/**` / `policy/**`
- 不关 `BLOCK-13-004-03`

### 1.2 非目标

SHOT 产品；CAPTURE；persist；16-003；16-001 整页 ready。

## 2. 必要背景与系统边界

架构 `classifyPath` 只认 `checkpoint/domain/`。无 `Date`、无 Promise、无 Host。四键 fact 不是写盘权，也不是 13-004 `checkpointRef` ready。

## 3. 架构位置与调用链

```text
validateCheckpointReadyFactV1(四键)
→ leftover 钉
→ { status:"ok", value } | { status:"error", code:"CHECKPOINT_INPUT_INVALID" }
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-16-checkpoint-rewind/work-orders/WO-ITEM-16-001-FACT.md
packages/sdk/src/checkpoint/domain/ready-fact.ts
packages/sdk/test/item-16/p0/ready-fact.test.ts
packages/sdk/test/fixtures/item-16/ready-fact.v1.json
```

禁止改 SHOT / SNAP / CAPTURE / 001-K 产品、roadmap、`lib.rs` / 42/13。禁止占用 `FX-ITEM-16-001`～`031`。fixture `FX-ITEM-16-032`。数字字面不得下划线。源码不得 `https://` / `fetch(` / `new Date` / `validateExactRef` / `sha256Digest` / `validateCheckpointHostSnapshotV1` / `capture_from_path`。

与 13-005-PEAK 正交：PEAK 不改本 allowlist。

## 5. Contract

### CTR-ITEM-16-037

**Surface：** `packages/sdk/src/checkpoint/domain/ready-fact.ts#validateCheckpointReadyFactV1`。无 public export。

**输入 / 输出：** closed 四键 → frozen `{schemaVersion:1, snapshotVersion:"checkpoint-snapshot-v1", ref, status:"ready"}` 或 `{status:"error", code:"CHECKPOINT_INPUT_INVALID"}`。

**稳定错误：** `CHECKPOINT_INPUT_INVALID`。禁止发明 `CHECKPOINT_FACT_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-16-032`。不要冻 16-001 / 13-004。13-004 不得把本刀当 `checkpointRef` ready。

**版本：** `1`。SHOT wrap / CAPTURE / persist / 16-003 / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、secret。无 `Date`。同输入两次输出逐字段相同。不读盘。error 无绝对路径。

## 7. 验收

`ready-fact.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-16-032",contractVersion:1,cases:[...]}`。至少：

1. `legal-min` 四键 `status=ready` → ok 且冻结
2. 缺 `snapshotVersion` 非法
3. `status=revoked` 非法
4. extra `checkpointId` 非法
5. extra `bytesHash` 非法
6. SHOT 九键形非法
7. SNAP 六键非法
8. kind=`checkpoint` 非法
9. `schemaVersion` 字符串 `"1"` 非法
10. `ref.revision=2` 非法
11. 源码不得含 `validateCheckpointHostSnapshotV1` / `validateExactRef` / `sha256Digest` / `capture_from_path` / `host/` / `new Date`

另：同输入两次相等。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-16/p0/ready-fact.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 四键 `assert_ready` 信封；`status` 仅 `ready`；零 I/O
- [x] 不是 SHOT wrap / CAPTURE / 13-004 `checkpointRef` ready
- [x] 16-001 / 13-004 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 SHOT wrap / leftover 钉 durable / 新 command / 把 16-001 或 13-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。16-001 整页保持 `incomplete/blocked`。独立复核 `ACCEPT`。

## 执行结果

- 落地 `packages/sdk/src/checkpoint/domain/ready-fact.ts#validateCheckpointReadyFactV1`：闭集四键 leftover 钉，`status` 仅 `"ready"`，零 I/O，无 SHOT / SNAP / CAPTURE 调用
- fixture `FX-ITEM-16-032` + focused `packages/sdk/test/item-16/p0/ready-fact.test.ts`：16/16 通过
- `node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-16/p0/ready-fact.test.ts` exit 0
- `node scripts/check-architecture.mjs --verify-only` → `ARCHITECTURE_VALID` exit 0
- 16-001 / 13-004 整页未改、仍 blocked
- 未写 ACCEPT；review Blocker/P1 待独立复核
