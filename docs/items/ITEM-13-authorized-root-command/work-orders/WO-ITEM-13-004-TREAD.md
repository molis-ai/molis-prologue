# WO-ITEM-13-004-TREAD Host PATH 输入九键 Domain（无 PATH wrap / 无 WALK wrap / 无 004-C）

> 本页是 ACT-ITEM-13-004 的 **004-TREAD** 唯一开工入口。实现者只读本页、CTR-ITEM-13-041、已验收 [`004-PATH`](./WO-ITEM-13-004-PATH.md) 输入九键、[`004-WALK`](./WO-ITEM-13-004-WALK.md) / [`004-GATE`](./WO-ITEM-13-004-GATE.md) 只作对照。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ schemaVersion, rootRef, relativeSegments, targetFingerprint, leaseRef, mode, expectedCapabilityDigest, kind, idempotencyKey }` → leftover 钉数字 `1` + identity + digest 形 + 段界 + 闭集字面。**不是** PATH Host I/O。**不是** WALK 五键。**不是** GATE 十键。**不是** `004-C`。**不是** 新 command。**不得把 13-004 / 12-005 整页标 ready。** 字母名是 **`TREAD`**。不得用 `C`。不得用 `E`。不得用 JOIN。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-13` / `ACT-ITEM-13-004` 切片 `13-004-TREAD` / `CTR-ITEM-13-041` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 13/13；主 Session 回归 26/26；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Domain `validateWritePathInputV1`。**不覆盖** PATH 产品 / WALK / GATE / 004 整页 |
| 已完成前置 | `WO-ITEM-13-004-PATH` `done`。输入九键已写死 |
| 直接后继 | leftover secret-scan / Grant / Host commit 仍开。13-004 整页仍 blocked |
| 迁移分类 | `适配复用` PATH 输入九键；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` PATH 输入九键闭集 Domain | **closed**（本刀 leftover 钉） |
| `02` PATH wrap / WALK wrap / `004-C` / `005-E` | **out of scope** |
| `03` 13-004 / 12-005 整页 | **out of scope** |

本页关闭 13-004 leftover 的 **PATH 输入九键 Domain** 半边。不把 004 标 ready。禁止独立 `{ ref }` wrap。禁止抽出 PATH Host。禁止发明 `PATCH_TREAD_INVALID`。禁止 `004-C`。禁止占用 `FX-ITEM-13-005`。

**为什么能冻：** PATH 已写死输入九键。WALK leftover 钉的是成功五键 **输出**。本刀钉 **输入**。对照 TIE 输出 + LACE 输入。零 I/O。

**为什么不是 PATH wrap：** PATH 产品 `assert_active` + `assert_path`。本刀无 Host。PATH 合法五键输出对本刀非法。本刀合法九键对 WALK 非法。禁止调用 `assert_write_path_with_lease`。

**为什么不是 GATE：** GATE 十键有 `checkpointId`/`pathRef`，无 `kind`。GATE 合法十键对本刀非法。本刀九键对 GATE 非法。

## 1. 功能与目标

`packages/sdk/src/agent/domain/write-path-input.ts#validateWritePathInputV1`。无 public export。

```text
validateWritePathInputV1(input)
→ 根九键
→ leftover 钉 schemaVersion=1
→ leftover 钉 rootRef / leaseRef 三键 identity + kind + revision range
→ leftover 钉 relativeSegments 段界
→ leftover 钉两枚 sha256:、kind 字面、idempotencyKey
→ 冻结九键或 PATCH_INVALID
```

### 1.1 leftover 钉

- 根闭集恰好九键。缺一键 / extra-key / 禁止键 → `PATCH_INVALID`
- `schemaVersion` leftover 钉 `Object.is(..., 1)`
- `rootRef` 三键：`kind==="authorized-root"`；`id` 非空 string，UTF-8 `1..256`，无 NUL（**不**发明 ExactRef 正则，PATH Host `owner_part`）；`revision` 整数 `1..2147483647` 非 `-0`
- `leaseRef` 三键：`kind==="sandbox-lease"`；id 同形；revision 同 range
- `relativeSegments` leftover 钉：数组；长度 `1..256`；每段 string UTF-8 `1..255`；合计 `<=4096`；禁止 `.` / `..` / NUL / `/` `\`
- `targetFingerprint` 与 `expectedCapabilityDigest` leftover 钉 `/^sha256:[0-9a-f]{64}$/`。禁止调用 `sha256Digest`
- `mode` leftover 钉非空 string，UTF-8 `1..256`，无 NUL（PATH `owner_part`）
- `kind` leftover 钉 `"file"` 或 `"absent-leaf"`
- `idempotencyKey` leftover 钉 Host safe-ASCII：UTF-8 `1..256`，`^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$`
- extra `checkpointId` / `pathRef` / `text` / `bytes` / `path` / `execute` / `touch` / `proposalRef` / `status` → `PATCH_INVALID`
- WALK 五键对本刀非法
- GATE 十键对本刀非法
- LACE 四键对本刀非法
- 禁止调用 PATH / WALK / GATE / `validateExactRef` / `sha256Digest` / `assert_write_path_with_lease` / `assert_active`
- 禁止 import `host/` / `checkpoint/**` / `policy/**` / `observability/**`
- 禁止占用 `FX-ITEM-13-005`

### 1.2 非目标

PATH 产品；WALK wrap；`004-C`；`005-E`；13-004 整页 ready。

## 2–3. 边界与调用链

ITEM-13 Domain 落在 `packages/sdk/src/agent/domain/**`。无 `Date`、无 Promise、无 Host。

```text
validateWritePathInputV1(九键)
→ leftover 钉
→ { status:"ok", value } | { status:"error", code:"PATCH_INVALID" }
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-13-authorized-root-command/work-orders/WO-ITEM-13-004-TREAD.md
packages/sdk/src/agent/domain/write-path-input.ts
packages/sdk/test/item-13/p0/write-path-input.test.ts
packages/sdk/test/fixtures/item-13/write-path-input.v1.json
```

禁止改 PATH / WALK / GATE / SWAP 产品、`patch_write_path.rs`、roadmap、`lib.rs` / 42/13。禁止占用 `FX-ITEM-13-001`～`034` 与 `FX-ITEM-13-005`。fixture `FX-ITEM-13-035`。数字字面不得下划线。源码不得 `https://` / `fetch(` / `new Date` / `validateExactRef` / `sha256Digest` / `validateWritePathFactV1` / `assert_write_path_with_lease`。

与 005-ENQ 正交：ENQ 不改本 allowlist。

## 5. Contract

### CTR-ITEM-13-041

**Surface：** `packages/sdk/src/agent/domain/write-path-input.ts#validateWritePathInputV1`。无 public export。

**输入 / 输出：** closed 九键 → frozen 同九键或 `{status:"error", code:"PATCH_INVALID"}`。

**稳定错误：** `PATCH_INVALID`。禁止发明 `PATCH_TREAD_INVALID`。禁止发 `QUEUE_INPUT_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-13-035`。不要冻 13-004 / 12-005。不要占用 `FX-ITEM-13-005`。

**版本：** `1`。PATH wrap / WALK wrap / `004-C` / `005-E` / 标 004 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、secret。无 `Date`。同输入两次输出逐字段相同。不 walk。error 无绝对路径。

## 7. 验收

`write-path-input.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-13-035",contractVersion:1,cases:[...]}`。至少：

1. `legal-min` 九键 `kind=file` `relativeSegments=["a"]` → ok 且冻结
2. `legal-absent-leaf` `kind=absent-leaf` → ok
3. 缺 `kind` 非法
4. extra `checkpointId` 非法
5. WALK 五键非法
6. GATE 十键非法
7. LACE 四键非法
8. `kind=directory` 非法
9. `relativeSegments=["."]` 非法
10. `schemaVersion` 字符串 `"1"` 非法
11. `rootRef.revision=0` 非法
12. 源码不得含 `assert_write_path_with_lease` / `validateWritePathFactV1` / `validateExactRef` / `sha256Digest` / `host/` / `new Date`

另：同输入两次相等。`relativeSegments=[]` 非法。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-13/p0/write-path-input.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 九键 PATH 输入信封；零 I/O
- [x] 不是 PATH wrap / WALK wrap / `004-C` / `005-E`
- [x] 13-004 / 12-005 整页仍 blocked
- [x] review Blocker/P1=0

## 执行结果

focused 13/13；`ARCHITECTURE_VALID`。`validateWritePathInputV1` 闭集九键 leftover 钉；`kind` 仅 `file|absent-leaf`；两枚 `sha256:` 允许不相等；WALK 五键 / GATE 十键 / LACE 四键 / extra `checkpointId` / 缺 `kind` / `kind=directory` / `relativeSegments=["."]` / `relativeSegments=[]` / `schemaVersion="1"` / `rootRef.revision=0` 均 `PATCH_INVALID`。输出冻结 `result` / `value` / `rootRef` / `leaseRef` / 新 `relativeSegments` 数组。源码无 `validateWritePathFactV1` / `validateExactRef` / `sha256Digest` / `assert_write_path_with_lease` / `assert_active` / `host/` / `new Date` / `PATCH_TREAD_INVALID`。fixture `FX-ITEM-13-035`。未占用 `FX-ITEM-13-005`。未改 crate / `lib.rs` / 42/13。13-004 / 12-005 整页仍 blocked。未写 ACCEPT。

## 8. 失败与恢复

需要 PATH wrap / `004-C` / `005-E` / 把 13-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done / accepted`。13-004 整页保持 `incomplete/blocked`。禁止 `004-C`。
