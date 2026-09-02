# WO-ITEM-16-001-DRAW Host CAPTURE 输入七键 Domain（无 CAPTURE wrap / 无 SHOT wrap / 无 16-003）

> 本页是 ACT-ITEM-16-001 的 **001-DRAW** 唯一开工入口。实现者只读本页、CTR-ITEM-16-038、已验收 [`001-CAPTURE`](./WO-ITEM-16-001-CAPTURE.md) 输入七键、[`001-SHOT`](./WO-ITEM-16-001-SHOT.md) / [`001-FACT`](./WO-ITEM-16-001-FACT.md) 只作对照。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ schemaVersion, checkpointId, rootRef, pathRef, relativeSegments, targetFingerprint, idempotencyKey }` → leftover 钉数字 `1` + identity + digest 形 + 段界。**不是** CAPTURE Host I/O。**不是** SHOT 九键。**不是** GATE 十键。**不是** leftover 钉 `state`。**不是** 数组界。**不是** 16-003 durable。**不是** 13-004 `checkpointRef` ready。**不得把 16-001 / 13-004 / 12-005 整页标 ready。** 字母名是 **`DRAW`**。不得用 `L`。不得用 `C`。不得用 `E`。不得用 JOIN。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-16` / `ACT-ITEM-16-001` 切片 `16-001-DRAW` / `CTR-ITEM-16-038` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/1`；focused 16/16；主 Session 回归 28/28；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `validateCheckpointCaptureInputV1`。**不覆盖** CAPTURE 产品 / SHOT / persist / 001 整页 |
| 已完成前置 | `WO-ITEM-16-001-CAPTURE` `done`。输入七键已写死 |
| 直接后继 | leftover 数组界 / persist / state / 16-003 / `checkpointRef` 仍开。16-001 整页仍 blocked |
| 迁移分类 | `适配复用` CAPTURE 输入七键；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` CAPTURE 输入七键闭集 Domain | **closed**（本刀 leftover 钉） |
| `02` CAPTURE wrap / SHOT wrap / 16-003 / leftover 钉 `state` | **out of scope** |
| `03` 16-001 / 13-004 整页 | **out of scope** |

本页关闭 16-001 leftover 的 **CAPTURE 输入七键 Domain** 半边。不把 001 标 ready。禁止独立 `{ ref }` wrap。禁止抽出 CAPTURE Host。禁止发明 `CAPTURE_INVALID`。禁止 leftover 钉 `state`。禁止发明数组界。禁止占用 `FX-ITEM-16-001`～`032`。本刀不是 `checkpointRef` ready。SHOT 已写明「不是 CAPTURE 七键输入」。

**为什么能冻：** CAPTURE 已写死输入七键。SHOT leftover 钉 inspect **九键输出**。本刀钉 CAPTURE **输入**。对照 SHOT/FACT 与 TREAD/GATE。零 I/O。

**为什么不是 CAPTURE wrap：** CAPTURE 产品 `assert_path` + 读盘 + 001-K apply。本刀无 Host。禁止调用 `capture_from_path` / `assert_path`。

**为什么不是 GATE：** GATE 十键有 `leaseRef`/`mode`/`expectedCapabilityDigest`。GATE 合法十键对本刀非法。本刀七键对 GATE 非法。

**为什么不是 SHOT：** SHOT 有 `snapshotVersion`/`ref`/`bytesHash`/`logicalSize`/`status`。SHOT 合法九键对本刀非法。

## 1. 功能与目标

`packages/sdk/src/checkpoint/domain/capture-input.ts#validateCheckpointCaptureInputV1`。无 public export。

```text
validateCheckpointCaptureInputV1(input)
→ 根七键
→ leftover 钉 schemaVersion=1
→ leftover 钉 rootRef / pathRef 三键 identity + revision range
→ leftover 钉 relativeSegments 段界
→ leftover 钉 sha256:、checkpointId / idempotencyKey owner_part
→ 冻结七键或 CHECKPOINT_INPUT_INVALID
```

### 1.1 leftover 钉

- 根闭集恰好七键。缺一键 / extra-key / 禁止键 → `CHECKPOINT_INPUT_INVALID`
- `schemaVersion` leftover 钉 `Object.is(..., 1)`
- `checkpointId` leftover 钉非空 string，UTF-8 `1..256`，无 NUL（owner_part；**不**发明 ExactRef 正则；**不**发明 safe-ASCII）
- `rootRef` 三键：`kind==="authorized-root"`；id owner_part；revision 整数 `1..2147483647` 非 `-0`
- `pathRef` 三键：`kind==="opaque-path"`；id owner_part；revision 同 range
- 嵌套 ref 用 `Object.freeze([])` 空 forbidden
- `relativeSegments` leftover 钉：数组；长度 `1..256`；每段 string UTF-8 `1..255`；合计 `<=4096`；禁止 `.` / `..` / NUL / `/` `\`
- `targetFingerprint` leftover 钉 `/^sha256:[0-9a-f]{64}$/`。禁止调用 `sha256Digest`
- `idempotencyKey` leftover 钉 owner_part（同 checkpointId；**不**发明 PATH safe-ASCII）
- extra `leaseRef` / `mode` / `expectedCapabilityDigest` / `kind` / `status` / `snapshotVersion` / `ref` / `bytesHash` / `logicalSize` / `state` / `bytes` / `path` / `execute` / `touch` → `CHECKPOINT_INPUT_INVALID`
- GATE 十键对本刀非法
- TREAD 九键对本刀非法
- SHOT 九键对本刀非法
- FACT 四键对本刀非法
- 禁止调用 CAPTURE / SHOT / FACT / `validateExactRef` / `sha256Digest` / `capture_from_path` / `assert_path`
- 禁止 import `host/` / `agent/**` / `policy/**` / `observability/**`
- 禁止 leftover 钉 `state`。禁止发明 toolReceiptRefs / effectRefs 数组界

### 1.2 非目标

CAPTURE 产品；SHOT wrap；16-003 durable；persist；state 转移；13-004 `checkpointRef` ready；16-001 整页 ready。

## 2–3. 边界与调用链

ITEM-16 Domain 落在 `packages/sdk/src/checkpoint/domain/**`。无 `Date`、无 Promise、无 Host。七键输入不是 `checkpointRef` 权。

```text
validateCheckpointCaptureInputV1(七键)
→ leftover 钉
→ { status:"ok", value } | { status:"error", code:"CHECKPOINT_INPUT_INVALID" }
```

错误码是 `CHECKPOINT_INPUT_INVALID`（CAPTURE 形状码），不是 `PATCH_INVALID`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-16-checkpoint-rewind/work-orders/WO-ITEM-16-001-DRAW.md
packages/sdk/src/checkpoint/domain/capture-input.ts
packages/sdk/test/item-16/p0/capture-input.test.ts
packages/sdk/test/fixtures/item-16/capture-input.v1.json
```

禁止改 CAPTURE / SHOT / FACT / 001-K 产品、`checkpoint_capture.rs`、roadmap、`lib.rs` / 42/13。禁止占用 `FX-ITEM-16-001`～`032`。fixture `FX-ITEM-16-033`。数字字面不得下划线。源码不得 `https://` / `fetch(` / `new Date` / `validateExactRef` / `sha256Digest` / `validateCheckpointHostSnapshotV1` / `capture_from_path`。

与 13-004-HATCH 正交：HATCH 不改本 allowlist。

## 5. Contract

### CTR-ITEM-16-038

**Surface：** `packages/sdk/src/checkpoint/domain/capture-input.ts#validateCheckpointCaptureInputV1`。无 public export。

**输入 / 输出：** closed 七键 → frozen 同七键或 `{status:"error", code:"CHECKPOINT_INPUT_INVALID"}`。

**稳定错误：** `CHECKPOINT_INPUT_INVALID`。禁止发明 `CAPTURE_INVALID`。禁止发 `PATCH_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-16-033`。不要冻 16-001 / 13-004。不是 `checkpointRef` ready。

**版本：** `1`。CAPTURE wrap / SHOT wrap / leftover 钉 `state` / 16-003 / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、secret。无 `Date`。同输入两次输出逐字段相同。不读盘。error 无绝对路径。

## 7. 验收

`capture-input.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-16-033",contractVersion:1,cases:[...]}`。至少：

1. `legal-min` 七键 `relativeSegments=["a"]` → ok 且冻结
2. 缺 `idempotencyKey` 非法
3. extra `leaseRef` 非法
4. GATE 十键非法
5. TREAD 九键非法
6. SHOT 九键非法
7. FACT 四键非法
8. `relativeSegments=["."]` 非法
9. `schemaVersion` 字符串 `"1"` 非法
10. `rootRef.revision=0` 非法
11. 源码不得含 `capture_from_path` / `validateCheckpointHostSnapshotV1` / `validateExactRef` / `sha256Digest` / `host/` / `new Date`

另：同输入两次相等。`relativeSegments=[]` 非法。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-16/p0/capture-input.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 七键 CAPTURE 输入信封；零 I/O
- [x] 不是 CAPTURE wrap / SHOT wrap / leftover 钉 `state` / 16-003
- [x] 16-001 / 13-004 整页仍 blocked。不是 `checkpointRef` ready
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 leftover 钉 `state` / 数组界 / 把 16-001 标 ready / 把本刀当 `checkpointRef` ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done / accepted`。16-001 整页保持 `incomplete/blocked`。禁止 `16-003`。

## 执行结果

- 落地 `packages/sdk/src/checkpoint/domain/capture-input.ts#validateCheckpointCaptureInputV1`：闭集七键 leftover 钉，零 I/O，无 CAPTURE wrap / SHOT wrap，未 leftover 钉 `state`
- fixture `FX-ITEM-16-033` + focused `packages/sdk/test/item-16/p0/capture-input.test.ts`：16/16 通过
- `node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-16/p0/capture-input.test.ts` exit 0
- `node scripts/check-architecture.mjs --verify-only` → `ARCHITECTURE_VALID` exit 0
- 16-001 / 13-004 整页未改、仍 blocked。不是 `checkpointRef` ready
- 未写 ACCEPT；review Blocker/P1 待独立复核
