# WO-ITEM-13-004-BOLT Host SWAP 输入十二键 Domain（无 SWAP wrap / 无 INK wrap / 无 004-C）

> 本页是 ACT-ITEM-13-004 的 **004-BOLT** 唯一开工入口。实现者只读本页、CTR-ITEM-13-047、已验收 [`004-SWAP`](./WO-ITEM-13-004-SWAP.md) 输入十二键、[`004-HATCH`](./WO-ITEM-13-004-HATCH.md) / [`004-INK`](./WO-ITEM-13-004-INK.md) / [`004-TREAD`](./WO-ITEM-13-004-TREAD.md) 只作对照。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ schemaVersion, checkpointId, rootRef, pathRef, relativeSegments, targetFingerprint, idempotencyKey, leaseRef, mode, expectedCapabilityDigest, proposalRef, writeIdempotencyKey }` → leftover 钉数字 `1` + identity + digest 形 + 段界 + `writeIdempotencyKey` Host safe-ASCII 且 ≠ SCAN `idempotencyKey`。**不是** SWAP Host I/O。**不是** INK 五键。**不是** HATCH 十键。**不是** BIND 十二键。**不是** `004-C`。**不是** 新 command。**不得把 13-004 / 12-005 / 16-001 整页标 ready。** 字母名是 **`BOLT`**。不得用 `C`。不得用 `E`。不得用 JOIN。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-13` / `ACT-ITEM-13-004` 切片 `13-004-BOLT` / `CTR-ITEM-13-047` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/2`（P2 later：`missing-write-idempotency-key` 与 LOCK 十一键同形；TREAD 九键未进具名 fixture）；focused 14/14；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Domain `validateHeldTextWriteInputV1`。**不覆盖** SWAP 产品 / INK / HEAVE / 004 整页 |
| 已完成前置 | `WO-ITEM-13-004-SWAP` `done`。输入十二键已写死 |
| 直接后继 | leftover secret-scan / Grant / Host commit 仍开。13-004 整页仍 blocked |
| 迁移分类 | `适配复用` SWAP 输入十二键；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` SWAP 输入十二键闭集 Domain | **closed**（本刀 leftover 钉） |
| `02` SWAP wrap / INK wrap / `004-C` / `005-E` | **out of scope** |
| `03` 13-004 / 12-005 / 16-001 整页 | **out of scope** |

本页关闭 13-004 leftover 的 **SWAP 输入十二键 Domain** 半边。不把 004 标 ready。禁止独立 `{ ref }` wrap。禁止抽出 SWAP Host。禁止发明 `PATCH_BOLT_INVALID`。禁止 `004-C`。禁止占用 `FX-ITEM-13-005`。本刀不是 `checkpointRef` ready。

**为什么能冻：** SWAP 已写死输入十二键（SCAN 十一键 + `writeIdempotencyKey`）。INK leftover 钉的是成功五键 **输出**。本刀钉 **输入**。对照 TREAD 输入 + PATH Host、HATCH 输入 + GATE Host。零 I/O。16-001 leftover-pin 已抽完；本刀在 ITEM-13 正交钉已写死信封。

**为什么不是 SWAP wrap：** SWAP 产品 LOCK + `stored_text` + atomic replace。本刀无 Host。禁止调用 `apply_held_text_atomically` / `assert_active` / `stored_text`。INK 合法五键对本刀非法。本刀合法十二键对 INK 非法。

**为什么不是 dual-required NEW keys：** `writeIdempotencyKey` 已是 SWAP 输入闭集的既有键，不是在旧信封上新钉一对互为必填键。`writeIdempotencyKey` 必须 ≠ SCAN `idempotencyKey` 是 SWAP Host 已写死的比较，不是新发明第二把必填键。

**为什么不是 BIND：** BIND 十二键是 SCAN 十一键 + `queueRef`，无 `writeIdempotencyKey`。BIND 合法十二键对本刀非法。本刀十二键对 BIND 非法。

**为什么不是 HATCH：** HATCH 十键无 `proposalRef` / `writeIdempotencyKey`。HATCH 合法十键对本刀非法。

**为什么不是 HEAVE：** HEAVE 十三键多 `queueRef`。extra `queueRef` 对本刀非法。本刀不依赖 HEAVE 实现。

## 1. 功能与目标

`packages/sdk/src/agent/domain/held-text-write-input.ts#validateHeldTextWriteInputV1`。无 public export。

```text
validateHeldTextWriteInputV1(input)
→ 根十二键
→ leftover 钉 schemaVersion=1
→ leftover 钉 rootRef / pathRef / leaseRef 三键 identity + kind + revision range
→ leftover 钉 proposalRef 三键 + proposal: 前缀 + revision=1
→ leftover 钉 relativeSegments 段界
→ leftover 钉两枚 sha256:、checkpointId / mode owner_part
→ leftover 钉 idempotencyKey owner_part
→ leftover 钉 writeIdempotencyKey Host safe-ASCII 且 ≠ idempotencyKey
→ 冻结十二键或 PATCH_INVALID
```

### 1.1 leftover 钉

- 根闭集恰好十二键。缺一键 / extra-key / 禁止键 → `PATCH_INVALID`
- `schemaVersion` leftover 钉 `Object.is(..., 1)`
- `checkpointId` leftover 钉非空 string，UTF-8 `1..256`，无 NUL（owner_part；**不**发明 ExactRef 正则；**不**发明 safe-ASCII）
- `rootRef` 三键：`kind==="authorized-root"`；id owner_part；revision 整数 `1..2147483647` 非 `-0`
- `pathRef` 三键：`kind==="opaque-path"`；id owner_part；revision 同 range
- `leaseRef` 三键：`kind==="sandbox-lease"`；id owner_part；revision 同 range
- `proposalRef` 三键：`kind==="patch-proposal"`；id owner_part 且以 `"proposal:"` 开头；`revision` leftover 钉 `Object.is(..., 1)`
- 嵌套 ref 用 `Object.freeze([])` 空 forbidden
- `relativeSegments` leftover 钉：数组；长度 `1..256`；每段 string UTF-8 `1..255`；合计 `<=4096`；禁止 `.` / `..` / NUL / `/` `\`
- `targetFingerprint` 与 `expectedCapabilityDigest` leftover 钉 `/^sha256:[0-9a-f]{64}$/`。禁止调用 `sha256Digest`。禁止要求二者相等
- `mode` leftover 钉 owner_part（非空 string，UTF-8 `1..256`，无 NUL；**不**发明 safe-ASCII）
- `idempotencyKey` leftover 钉 owner_part（同 checkpointId；空格合法；**不**发明 PATH safe-ASCII）
- `writeIdempotencyKey` leftover 钉 Host safe-ASCII：UTF-8 `1..256`，`^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$`。必须与 `idempotencyKey` **不相等**（`===` 则 `PATCH_INVALID`）。空格非法
- extra `queueRef` / `resultIdempotencyKey` / `kind` / `status` / `text` / `bytes` / `path` / `execute` / `touch` / `started` → `PATCH_INVALID`
- INK 五键对本刀非法
- HATCH 十键对本刀非法
- BIND 十二键对本刀非法
- LOCK 十一键对本刀非法
- TREAD 九键对本刀非法
- 禁止调用 SWAP / INK / HATCH / PATH / `validateExactRef` / `sha256Digest` / `apply_held_text_atomically` / `assert_active` / `stored_text` / `validateHeldTextWriteFactV1`
- 禁止 import `host/` / `checkpoint/**` / `policy/**` / `observability/**`
- 禁止占用 `FX-ITEM-13-005`

### 1.2 非目标

SWAP 产品；INK wrap；HEAVE wrap；`004-C`；`005-E`；13-004 整页 ready；`checkpointRef` ready。

## 2–3. 边界与调用链

ITEM-13 Domain 落在 `packages/sdk/src/agent/domain/**`。无 `Date`、无 Promise、无 Host。

```text
validateHeldTextWriteInputV1(十二键)
→ leftover 钉
→ { status:"ok", value } | { status:"error", code:"PATCH_INVALID" }
```

错误码是 `PATCH_INVALID`（SWAP 形状码），不是 `CHECKPOINT_INPUT_INVALID`，不是 `QUEUE_INPUT_INVALID`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-13-authorized-root-command/work-orders/WO-ITEM-13-004-BOLT.md
packages/sdk/src/agent/domain/held-text-write-input.ts
packages/sdk/test/item-13/p0/held-text-write-input.test.ts
packages/sdk/test/fixtures/item-13/held-text-write-input.v1.json
```

禁止改 SWAP / INK / HATCH / TREAD / HEAVE 产品、`patch_swap.rs`、roadmap、README、behavior.md、contract.md、13-004.md、`lib.rs` / 42/13。禁止占用 `FX-ITEM-13-001`～`040` 与 `FX-ITEM-13-005`。fixture `FX-ITEM-13-041`。数字字面不得下划线。源码不得 `https://` / `fetch(` / `new Date` / `validateExactRef` / `sha256Digest` / `validateHeldTextWriteFactV1` / `apply_held_text_atomically`。

与 005-HEAVE 正交：HEAVE 不改本 allowlist。HEAVE 占用 `FX-ITEM-13-040`；本刀占用 `FX-ITEM-13-041`。

## 5. Contract

### CTR-ITEM-13-047

**Surface：** `packages/sdk/src/agent/domain/held-text-write-input.ts#validateHeldTextWriteInputV1`。无 public export。

**输入 / 输出：** closed 十二键 → frozen 同十二键或 `{status:"error", code:"PATCH_INVALID"}`。`writeIdempotencyKey` 为 Host safe-ASCII 且 ≠ `idempotencyKey`。

**稳定错误：** `PATCH_INVALID`。禁止发明 `PATCH_BOLT_INVALID`。禁止发 `QUEUE_INPUT_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-13-041`。不要冻 13-004 / 12-005 / 16-001。不要占用 `FX-ITEM-13-005`。

**版本：** `1`。SWAP wrap / INK wrap / `004-C` / `005-E` / 标 004 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、secret。无 `Date`。同输入两次输出逐字段相同。不 walk。error 无绝对路径。

## 7. 验收

`held-text-write-input.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-13-041",contractVersion:1,cases:[...]}`。至少：

1. `legal-min` 十二键 `relativeSegments=["a"]` 且 `writeIdempotencyKey` ≠ `idempotencyKey` → ok 且冻结
2. 缺 `writeIdempotencyKey` 非法
3. extra `queueRef` 非法
4. INK 五键非法
5. HATCH 十键非法
6. BIND 十二键（SCAN 十一键 + `queueRef`）非法
7. LOCK 十一键非法
8. `writeIdempotencyKey` 等于 `idempotencyKey` 非法
9. `writeIdempotencyKey` 含空格非法
10. `schemaVersion` 字符串 `"1"` 非法
11. `proposalRef.revision=2` 非法
12. `proposalRef` id 不以 `proposal:` 开头非法
13. 源码不得含 `apply_held_text_atomically` / `validateHeldTextWriteFactV1` / `validateExactRef` / `sha256Digest` / `host/` / `new Date`

另：同输入两次相等。`relativeSegments=[]` 非法。`relativeSegments=["."]` 非法。`idempotencyKey` 含空格的合法十二键（其余键合法且 write key 仍 safe-ASCII 且 ≠ scan key）→ ok。两枚 fingerprint 允许不相等。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-13/p0/held-text-write-input.test.ts
node scripts/check-architecture.mjs --verify-only
```

architecture 可超过 120s，timeout ≥300s。

**执行结果：** focused vitest 14/14；`ARCHITECTURE_VALID`。Vitest ESM native-config warning 已出现且测试通过。未跑 OBS-M2/M3、cargo、crates rustfmt。`validateHeldTextWriteInputV1` 闭集十二键 leftover 钉；`writeIdempotencyKey` Host safe-ASCII 且 ≠ SCAN `idempotencyKey`；缺 `writeIdempotencyKey` / extra `queueRef` / INK 五键 / HATCH 十键 / BIND 十二键 / LOCK 十一键 / 两把 key 相等 / write key 含空格 / `schemaVersion="1"` / `proposalRef.revision=2` / proposalRef id 不以 `proposal:` 开头均 `PATCH_INVALID`。源码无 `apply_held_text_atomically` / `validateHeldTextWriteFactV1` / `validateExactRef` / `sha256Digest` / `host/` / `new Date`。fixture `FX-ITEM-13-041`。未占用 `FX-ITEM-13-005`。13-004 / 12-005 / 16-001 整页仍 blocked。

### Definition of Done

- [x] 十二键 SWAP 输入信封；零 I/O
- [x] 不是 SWAP wrap / INK wrap / `004-C` / `005-E`
- [x] 13-004 / 12-005 / 16-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 SWAP wrap / `004-C` / `005-E` / 把 13-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done / accepted`。13-004 整页保持 `incomplete/blocked`。禁止 `004-C`。独立复核 ACCEPT。P2 later。
