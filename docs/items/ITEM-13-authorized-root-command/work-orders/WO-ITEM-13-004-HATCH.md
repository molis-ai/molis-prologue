# WO-ITEM-13-004-HATCH Host GATE 输入十键 Domain（无 GATE wrap / 无 TREAD wrap / 无 004-C）

> 本页是 ACT-ITEM-13-004 的 **004-HATCH** 唯一开工入口。实现者只读本页、CTR-ITEM-13-043、已验收 [`004-GATE`](./WO-ITEM-13-004-GATE.md) 输入十键、[`004-TREAD`](./WO-ITEM-13-004-TREAD.md) / [`004-PATH`](./WO-ITEM-13-004-PATH.md) 只作对照。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ schemaVersion, checkpointId, rootRef, pathRef, relativeSegments, targetFingerprint, idempotencyKey, leaseRef, mode, expectedCapabilityDigest }` → leftover 钉数字 `1` + identity + digest 形 + 段界。**不是** GATE Host I/O。**不是** TREAD 九键。**不是** CAPTURE 七键。**不是** `004-C`。**不是** `005-E`。**不是** 新 command。**不得把 13-004 / 12-005 / 16-001 整页标 ready。** 字母名是 **`HATCH`**。不得用 `C`。不得用 `E`。不得用 JOIN。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-13` / `ACT-ITEM-13-004` 切片 `13-004-HATCH` / `CTR-ITEM-13-043` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/1`；focused 12/12；主 Session 回归 28/28；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Domain `validateLeaseCaptureInputV1`。**不覆盖** GATE 产品 / TREAD / CAPTURE / 004 整页 |
| 已完成前置 | `WO-ITEM-13-004-GATE` `done`。输入十键已写死 |
| 直接后继 | leftover secret-scan / Grant / Host commit 仍开。13-004 整页仍 blocked |
| 迁移分类 | `适配复用` GATE 输入十键；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` GATE 输入十键闭集 Domain | **closed**（本刀 leftover 钉） |
| `02` GATE wrap / TREAD wrap / `004-C` / `005-E` | **out of scope** |
| `03` 13-004 / 12-005 / 16-001 整页 | **out of scope** |

本页关闭 13-004 leftover 的 **GATE 输入十键 Domain** 半边。不把 004 标 ready。禁止独立 `{ ref }` wrap。禁止抽出 GATE Host。禁止发明 `PATCH_HATCH_INVALID`。禁止 `004-C`。禁止占用 `FX-ITEM-13-005`。本刀不是 `checkpointRef` ready。

**为什么能冻：** GATE 已写死输入十键。TREAD leftover 钉 PATH **九键**（有 `kind`，无 `checkpointId`/`pathRef`）。本刀钉 GATE **十键**（有 `checkpointId`/`pathRef`/`leaseRef`，无 `kind`）。对照 TREAD 输入 + GATE Host `GATE_KEYS`。零 I/O。

**为什么不是 GATE wrap：** GATE 产品 `assert_active` + CAPTURE。本刀无 Host。禁止调用 `capture_with_lease` / `assert_active` / `capture_from_path`。

**为什么不是 CAPTURE 七键：** CAPTURE 七键无 `leaseRef`/`mode`/`expectedCapabilityDigest`。CAPTURE 合法七键对本刀非法。本刀十键对 CAPTURE 非法。

**为什么不是 TREAD：** TREAD 有 `kind`，无 `checkpointId`/`pathRef`。TREAD 合法九键对本刀非法。

## 1. 功能与目标

`packages/sdk/src/agent/domain/lease-capture-input.ts#validateLeaseCaptureInputV1`。无 public export。

```text
validateLeaseCaptureInputV1(input)
→ 根十键
→ leftover 钉 schemaVersion=1
→ leftover 钉 rootRef / leaseRef / pathRef 三键 identity + revision range
→ leftover 钉 relativeSegments 段界
→ leftover 钉 sha256:、checkpointId / mode / idempotencyKey owner_part
→ 冻结十键或 PATCH_INVALID
```

### 1.1 leftover 钉

- 根闭集恰好十键。缺一键 / extra-key / 禁止键 → `PATCH_INVALID`
- `schemaVersion` leftover 钉 `Object.is(..., 1)`
- `checkpointId` leftover 钉非空 string，UTF-8 `1..256`，无 NUL（owner_part；**不**发明 ExactRef 正则；**不**发明 safe-ASCII）
- `rootRef` 三键：`kind==="authorized-root"`；id owner_part；revision 整数 `1..2147483647` 非 `-0`
- `pathRef` 三键：`kind==="opaque-path"`；id owner_part；revision 同 range
- `leaseRef` 三键：`kind==="sandbox-lease"`；id owner_part；revision 同 range
- 嵌套 ref 用 `Object.freeze([])` 空 forbidden
- `relativeSegments` leftover 钉：数组；长度 `1..256`；每段 string UTF-8 `1..255`；合计 `<=4096`；禁止 `.` / `..` / NUL / `/` `\`
- `targetFingerprint` 与 `expectedCapabilityDigest` leftover 钉 `/^sha256:[0-9a-f]{64}$/`。禁止调用 `sha256Digest`。禁止要求二者相等
- `mode` leftover 钉 owner_part（非空 string，UTF-8 `1..256`，无 NUL；**不**发明 safe-ASCII）
- `idempotencyKey` leftover 钉 owner_part（同 checkpointId；**不**发明 PATH safe-ASCII）
- extra `kind` / `status` / `text` / `bytes` / `path` / `execute` / `touch` / `proposalRef` / `started` → `PATCH_INVALID`
- TREAD 九键对本刀非法
- CAPTURE 七键对本刀非法
- WALK 五键对本刀非法
- 禁止调用 GATE / TREAD / PATH / `validateExactRef` / `sha256Digest` / `capture_with_lease` / `assert_active` / `capture_from_path`
- 禁止 import `host/` / `checkpoint/**` / `policy/**` / `observability/**`
- 禁止占用 `FX-ITEM-13-005`

### 1.2 非目标

GATE 产品；TREAD wrap；CAPTURE wrap；`004-C`；`005-E`；13-004 整页 ready；`checkpointRef` ready。

## 2–3. 边界与调用链

ITEM-13 Domain 落在 `packages/sdk/src/agent/domain/**`。无 `Date`、无 Promise、无 Host。

```text
validateLeaseCaptureInputV1(十键)
→ leftover 钉
→ { status:"ok", value } | { status:"error", code:"PATCH_INVALID" }
```

错误码是 `PATCH_INVALID`（GATE 形状码），不是 `CHECKPOINT_INPUT_INVALID`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-13-authorized-root-command/work-orders/WO-ITEM-13-004-HATCH.md
packages/sdk/src/agent/domain/lease-capture-input.ts
packages/sdk/test/item-13/p0/lease-capture-input.test.ts
packages/sdk/test/fixtures/item-13/lease-capture-input.v1.json
```

禁止改 GATE / TREAD / PATH / SWAP 产品、`patch_lease_capture.rs`、roadmap、`lib.rs` / 42/13。禁止占用 `FX-ITEM-13-001`～`036` 与 `FX-ITEM-13-005`。fixture `FX-ITEM-13-037`。数字字面不得下划线。源码不得 `https://` / `fetch(` / `new Date` / `validateExactRef` / `sha256Digest` / `validateWritePathInputV1` / `capture_with_lease`。

与 16-001-DRAW 正交：DRAW 不改本 allowlist。

## 5. Contract

### CTR-ITEM-13-043

**Surface：** `packages/sdk/src/agent/domain/lease-capture-input.ts#validateLeaseCaptureInputV1`。无 public export。

**输入 / 输出：** closed 十键 → frozen 同十键或 `{status:"error", code:"PATCH_INVALID"}`。

**稳定错误：** `PATCH_INVALID`。禁止发明 `PATCH_HATCH_INVALID`。禁止发 `CHECKPOINT_INPUT_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-13-037`。不要冻 13-004 / 12-005 / 16-001。

**版本：** `1`。GATE wrap / TREAD wrap / `004-C` / `005-E` / 标 004 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、secret。无 `Date`。同输入两次输出逐字段相同。不 walk。error 无绝对路径。

## 7. 验收

`lease-capture-input.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-13-037",contractVersion:1,cases:[...]}`。至少：

1. `legal-min` 十键 `relativeSegments=["a"]` → ok 且冻结
2. 缺 `leaseRef` 非法
3. extra `kind` 非法
4. TREAD 九键非法
5. CAPTURE 七键非法
6. WALK 五键非法
7. `relativeSegments=["."]` 非法
8. `schemaVersion` 字符串 `"1"` 非法
9. `rootRef.revision=0` 非法
10. `pathRef.kind` 非 `opaque-path` 非法
11. 源码不得含 `capture_with_lease` / `validateWritePathInputV1` / `validateExactRef` / `sha256Digest` / `host/` / `new Date`

另：同输入两次相等。`relativeSegments=[]` 非法。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-13/p0/lease-capture-input.test.ts
node scripts/check-architecture.mjs --verify-only
```

**执行结果：** focused vitest 12/12；`ARCHITECTURE_VALID`。Vitest ESM native-config warning 已出现且测试通过。未跑 OBS-M2/M3、cargo、crates rustfmt。

### Definition of Done

- [x] 十键 GATE 输入信封；零 I/O
- [x] 不是 GATE wrap / TREAD wrap / `004-C` / `005-E`
- [x] 13-004 / 12-005 / 16-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 GATE wrap / `004-C` / `005-E` / 把 13-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done / accepted`。13-004 整页保持 `incomplete/blocked`。禁止 `004-C`。
