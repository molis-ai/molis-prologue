# WO-ITEM-16-001-SHOT Host checkpoint inspect 九键 Domain（无 persist / 无 CAPTURE / 无 command）

> 本页是 ACT-ITEM-16-001 的 **001-SHOT** 唯一开工入口。实现者只读本页、CTR-ITEM-16-036、已验收 [`001-K`](./WO-ITEM-16-001-K.md) inspect 九键、[`001-CAPTURE`](./WO-ITEM-16-001-CAPTURE.md) 只作对照。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ schemaVersion, snapshotVersion, ref, checkpointId, rootRef, pathRef, bytesHash, logicalSize, status }` → leftover 钉数字 `1` + 闭集字面 + ExactRef + identity + digest 形 + 整数界。**不是** SNAP 六键。**不是** LINE 十键。**不是** CAPTURE 七键输入。**不是** 001-K 再注入。**不是** 新 Tauri command。**不是** leftover 钉 `state` / toolReceiptRefs 数组。**不是** 13-004 `checkpointRef` ready。**不得把 16-001 / 13-004 / 12-005 / 10-003 整页标 ready。** 字母名是 **`SHOT`**。不得用 `L`。不得用 `DISK`。不得用 JOIN。不得用 `E`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-16` / `ACT-ITEM-16-001` 切片 `16-001-SHOT` / `CTR-ITEM-16-036` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 17/17；主 Session 回归 31/31；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `validateCheckpointHostSnapshotV1`。**不覆盖** CAPTURE / persist / list / 16-003 / 001 整页 |
| 已完成前置 | `WO-ITEM-16-001-K` `done`。inspect 九键已写死 |
| 直接后继 | leftover 数组界 / persist / list / 16-003 durable / 13-004 `checkpointRef` 仍开。001 整页仍 blocked |
| 迁移分类 | `适配复用` 001-K inspect 九键；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 001-K inspect 九键闭集 Domain | **closed**（本刀 leftover 钉） |
| `02` CAPTURE / persist / list / 16-003 / 新 command | **out of scope** |
| `03` 16-001 / 13-004 / 12-005 整页 | **out of scope** |

本页关闭 16-001 leftover 的 **Host inspect 九键 Domain** 半边。不把 001 标 ready。不关 `BLOCK-13-004-03`。禁止独立 `{ ref }` wrap。禁止抽出 SNAP。禁止发明 `CHECKPOINT_HOST_INVALID`。禁止 leftover 钉 toolReceiptRefs 数组。禁止 `005-E`。

**为什么能冻：** 001-K 已写死 inspect 键序 `schemaVersion, snapshotVersion, ref, checkpointId, rootRef, pathRef, bytesHash, logicalSize, status`，`snapshotVersion="checkpoint-snapshot-v1"`，`ref.kind="checkpoint-snapshot"`，`ref.revision=1`，`status=ready|revoked`，`logicalSize` `0..16777216`，`bytesHash` 为 `sha256:`+64 小写 hex。本刀只把该九键收成闭集编译器。不读盘，不 persist。

**为什么不是 SNAP：** SNAP 根闭集是 `{schemaVersion,ref,sessionRef,operationRef,rootRef,revision}`，`ref.kind="checkpoint"`。本刀无 `sessionRef`，`ref.kind="checkpoint-snapshot"`。SNAP 合法六键对本刀非法。本刀合法九键对 SNAP 非法。

**为什么不是 CAPTURE：** CAPTURE 输入七键无 `bytesHash`/`status`。CAPTURE 合法七键对本刀非法。本刀不调 `assert_path`。

## 1. 功能与目标

`packages/sdk/src/checkpoint/domain/host-snapshot.ts#validateCheckpointHostSnapshotV1`。无 public export。

```text
validateCheckpointHostSnapshotV1(input)
→ 根九键
→ leftover 钉 schemaVersion=1、snapshotVersion="checkpoint-snapshot-v1"
→ leftover 钉 ref ExactRef "checkpoint-snapshot" revision=1、id 以 "snapshot:" 开头
→ leftover 钉 checkpointId identity 1..256 无 NUL
→ leftover 钉 rootRef / pathRef ExactRef
→ leftover 钉 bytesHash sha256:+64 小写 hex、logicalSize 0..16777216
→ leftover 钉 status ready|revoked
→ 冻结九键或 CHECKPOINT_INPUT_INVALID
```

### 1.1 leftover 钉

- 根闭集恰好九键。缺一键 / extra-key / 禁止键 → `CHECKPOINT_INPUT_INVALID`
- `schemaVersion` leftover 钉 `Object.is(..., 1)`
- `snapshotVersion` leftover 钉 `"checkpoint-snapshot-v1"`
- `ref` 三键：`kind==="checkpoint-snapshot"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$` 且以 `"snapshot:"` 开头；`revision` leftover 钉 `Object.is(..., 1)`（001-K inspect 恒写 1）
- `checkpointId` leftover 钉 identity：非空 string，UTF-8 `1..256`，无 NUL。**不**发明 ExactRef 正则
- `rootRef` leftover 钉 `ExactRef<"authorized-root">`；revision `1..2147483647` 非 `-0`
- `pathRef` leftover 钉 `ExactRef<"opaque-path">` 同形。shape-only，不是 path 权威
- 嵌套 ExactRef 走空 forbidden 集
- `bytesHash` leftover 钉 `/^sha256:[0-9a-f]{64}$/`。**不**重算 digest。禁止调用 `sha256Digest`
- `logicalSize` leftover 钉整数 `0..16777216` 非 `-0`。`0` 合法。字符串 `"0"` 非法
- `status` leftover 钉 `"ready"` 或 `"revoked"`
- extra `sessionRef` / `state` / `createdAt` / `parentCheckpointRef` / `toolReceiptRefs` / `effectRefs` / `bytes` / `path` / `lease` / `execute` / `capture` / `list` → `CHECKPOINT_INPUT_INVALID`
- SNAP / TIME / LINE 合法根对本刀非法
- CAPTURE 七键对本刀非法
- 禁止调用 `validateCheckpointSnapshotCoreV1` / CAPTURE / 001-K / `validateExactRef`
- 禁止 import `host/` / `agent/**` / `policy/**`
- 不关 `BLOCK-13-004-03`

### 1.2 非目标

CAPTURE；persist；list；16-003；新 command；16-001 整页 ready。

## 2. 必要背景与系统边界

架构 `classifyPath` 只认 `checkpoint/domain/`。无 `Date`、无 Promise、无 Host。001-K inspect 九键是 consume-side 形状，不是 16 实现 Host 授权，也不是 13-004 `checkpointRef` ready。

## 3. 架构位置与调用链

```text
validateCheckpointHostSnapshotV1(九键)
→ leftover 钉
→ { status:"ok", value } | { status:"error", code:"CHECKPOINT_INPUT_INVALID" }
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-16-checkpoint-rewind/work-orders/WO-ITEM-16-001-SHOT.md
packages/sdk/src/checkpoint/domain/host-snapshot.ts
packages/sdk/test/item-16/p0/host-snapshot.test.ts
packages/sdk/test/fixtures/item-16/host-snapshot.v1.json
```

禁止改 001-A～K / CREATE～CAPTURE 产品、`rewind.ts`、roadmap、`lib.rs` / 42/13。禁止占用 `FX-ITEM-16-001`～`030`。fixture `FX-ITEM-16-031`。数字字面不得下划线。源码不得 `https://` / `fetch(` / `new Date` / `validateExactRef` / `sha256Digest` / `assert_path` / `capture_from_path`。

与 13-005-LOOK 正交：LOOK 不改本 allowlist。

## 5. Contract

### CTR-ITEM-16-036

**Surface：** `packages/sdk/src/checkpoint/domain/host-snapshot.ts#validateCheckpointHostSnapshotV1`。无 public export。

**输入 / 输出：** closed 九键 → frozen 同九键或 `{status:"error", code:"CHECKPOINT_INPUT_INVALID"}`。

**稳定错误：** `CHECKPOINT_INPUT_INVALID`。禁止发明 `CHECKPOINT_HOST_INVALID` / `CHECKPOINT_SHOT_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-16-031`。不要冻 16-001 / 13-004。13-004 不得把本刀当 `checkpointRef` ready。

**版本：** `1`。CAPTURE wrap / persist / list / leftover 钉数组 / 新 command / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、secret。无 `Date`。同输入两次输出逐字段相同。不声明 current。不读盘。error 无绝对路径、bytes。

## 7. 验收

`host-snapshot.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-16-031",contractVersion:1,cases:[...]}`。至少：

1. `legal-min` 九键 `status=ready` → ok 且冻结
2. 缺 `snapshotVersion` 非法
3. extra `sessionRef` 非法
4. extra `bytes` 非法
5. SNAP 六键非法
6. kind=`checkpoint` 非法
7. `status` 非 ready/revoked 非法
8. `logicalSize` 字符串 `"0"` 非法
9. `bytesHash` 非 `sha256:` 非法
10. CAPTURE 七键非法
11. 源码不得含 `validateExactRef` / `sha256Digest` / `assert_path` / `capture_from_path` / `host/` / `new Date`

另：`legal-min` 的 `revision=2` 非法；`logicalSize=0` 合法；`status=revoked` 合法。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-16/p0/host-snapshot.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 九键 Host inspect 信封；零 I/O
- [x] 不是 SNAP / CAPTURE / 13-004 `checkpointRef` ready
- [x] 16-001 / 13-004 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 leftover 钉数组 / CAPTURE wrap / 新 command / 把 16-001 或 13-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。16-001 整页保持 `incomplete/blocked`。独立复核 `ACCEPT`。

## 执行结果

- 落地 `packages/sdk/src/checkpoint/domain/host-snapshot.ts#validateCheckpointHostSnapshotV1`：闭集九键 leftover 钉，零 I/O，无 SNAP / CAPTURE 调用
- fixture `FX-ITEM-16-031` + focused `packages/sdk/test/item-16/p0/host-snapshot.test.ts`：17/17 通过
- `node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-16/p0/host-snapshot.test.ts` exit 0
- `node scripts/check-architecture.mjs --verify-only` → `ARCHITECTURE_VALID` exit 0
- 16-001 / 13-004 整页未改、仍 blocked
- 独立复核 ACCEPT，Blocker/P1/P2=`0/0/0`
