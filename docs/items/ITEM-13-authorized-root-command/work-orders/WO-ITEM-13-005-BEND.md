# WO-ITEM-13-005-BEND Host BIND 输入十二键 Domain（无 BIND wrap / 无 CLEAT wrap / 无 durable）

> 本页是 ACT-ITEM-13-005 的 **005-BEND** 唯一开工入口。实现者只读本页、CTR-ITEM-13-050、已验收 [`005-BIND`](./WO-ITEM-13-005-BIND.md) 输入十二键、[`004-CLEAT`](./WO-ITEM-13-004-CLEAT.md) / [`005-TOW`](./WO-ITEM-13-005-TOW.md) 只作对照。这是一份可独立观察的 **组合 Domain** 切片：闭集 SCAN 十一键 + `queueRef` → leftover 钉数字 `1` + identity + digest 形 + 段界 + `queueRef` `qitem:` / revision=`1`。**不是** BIND Host I/O。**不是** CLEAT 十一键。**不是** TOW 十三键。**不是** BOLT 十二键。**不是** durable。**不是** `005-B`。**不是** `004-C`。**不得把 13-005 / 13-004 整页标 ready。** 字母名是 **`BEND`**。不得用 `B` / `C` / `E`。不得用 JOIN。禁止占用 `FX-ITEM-13-005`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-13` / `ACT-ITEM-13-005` 切片 `13-005-BEND` / `CTR-ITEM-13-050` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/2`（P2 later：缺 queueRef 与 CLEAT 十一键同形；extra write key 与 TOW 十三键同形）；focused 11/11；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Domain `validateHeadLockInputV1`。**不覆盖** BIND 产品 / CLEAT / TOW / 005 整页 |
| 已完成前置 | `WO-ITEM-13-005-BIND` / `WO-ITEM-13-004-CLEAT` `done`。输入十二键已写死 |
| 直接后继 | leftover durable / started / Host commit 仍开。13-005 整页仍 blocked |
| 迁移分类 | `适配复用` BIND 输入十二键；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` BIND 输入十二键闭集 Domain | **closed**（本刀 leftover 钉） |
| `02` BIND wrap / CLEAT wrap / durable / `005-B` / `004-C` | **out of scope** |
| `03` 13-005 / 13-004 整页 | **out of scope** |

**为什么能冻：** BIND 已写死输入十二键（SCAN 十一键 + `queueRef`）。CLEAT leftover 钉 SCAN **十一键**。TOW leftover 钉 HEAVE **十三键**（多 `writeIdempotencyKey`）。本刀钉中间的 BIND **十二键**。零 I/O。不在 16-001 / Grant / 009-C / 005-B 簇。

**为什么不是 BIND wrap：** BIND 产品 MATCH 再 LOCK。本刀无 Host。禁止调用 `assert_head_then_lock` / `assert_head_held_proposal` / `preflight_held_capture_then_stage`。

**为什么不是 dual-required NEW keys：** `queueRef` 已是 BIND 输入闭集的既有键，已由 MATCH/MARK leftover 钉。

**为什么不是 CLEAT：** CLEAT 十一键无 `queueRef`。CLEAT 合法十一键对本刀非法。

**为什么不是 TOW：** TOW 十三键多 `writeIdempotencyKey`。TOW 合法十三键对本刀非法。extra `writeIdempotencyKey` 对本刀非法。

**为什么不是 BOLT / YAW：** BOLT 十二键是 `writeIdempotencyKey`，无 `queueRef`。YAW/NEXT 十二键是 `resultIdempotencyKey`，无 `queueRef`。二者对本刀非法。本刀十二键对二者非法。

## 1. 功能与目标

`packages/sdk/src/agent/domain/head-lock-input.ts#validateHeadLockInputV1`。无 public export。

闭集十二键：CLEAT 十一键 + `queueRef`。

- 提取 CLEAT leftover 钉：schemaVersion=1；checkpointId/mode/idempotencyKey owner_part（空格合法）；rootRef/pathRef/leaseRef owner_part + revision `1..2147483647`；proposalRef `patch-proposal` + `proposal:` + revision=`1`；段界；两枚 `sha256:` 不得互比
- `queueRef` 三键：`kind==="file-mutation-queue-item"`；id owner_part 且以 `"qitem:"` 开头；`revision` leftover 钉 `Object.is(..., 1)`
- extra `writeIdempotencyKey` / `resultIdempotencyKey` / `kind` / `status` / `text` / `bytes` / `path` / `execute` / `touch` / `started` → `PATCH_INVALID`
- CLEAT 十一键对本刀非法；TOW 十三键对本刀非法；BOLT 十二键对本刀非法；HATCH 十键对本刀非法；MARK 四键对本刀非法
- 禁止调用 BIND / CLEAT / TOW / `validateExactRef` / `sha256Digest` / `validateHeldCaptureInputV1` / `assert_head_then_lock`
- 禁止 import `host/` / `checkpoint/**` / `policy/**` / `observability/**`
- 错误码 `PATCH_INVALID`。禁止发明 `PATCH_BEND_INVALID`

### 1.2 非目标

BIND 产品；CLEAT wrap；TOW wrap；durable；`005-B`；`004-C`；13-005 整页 ready。

## 4. 允许修改

```text
docs/items/ITEM-13-authorized-root-command/work-orders/WO-ITEM-13-005-BEND.md
packages/sdk/src/agent/domain/head-lock-input.ts
packages/sdk/test/item-13/p0/head-lock-input.test.ts
packages/sdk/test/fixtures/item-13/head-lock-input.v1.json
```

禁止改 BIND / CLEAT / TOW / HEAVE / SWAP 产品、crate、roadmap、README、behavior.md、contract.md、13-005.md、`lib.rs` / 42/13。禁止占用 `FX-ITEM-13-001`～`043` 与 `FX-ITEM-13-005`。fixture `FX-ITEM-13-044`。数字字面不得下划线。源码不得 `https://` / `fetch(` / `new Date` / `validateExactRef` / `sha256Digest` / `validateHeldCaptureInputV1` / `assert_head_then_lock`。

与 004-YAW 正交：YAW 不改本 allowlist。YAW 占用 `FX-ITEM-13-045`。

## 5. Contract

### CTR-ITEM-13-050

**Surface：** `packages/sdk/src/agent/domain/head-lock-input.ts#validateHeadLockInputV1`。无 public export。

**输入 / 输出：** closed 十二键 → frozen 同十二键或 `{status:"error", code:"PATCH_INVALID"}`。

**稳定错误：** `PATCH_INVALID`。禁止发明 `PATCH_BEND_INVALID`。

**Mock：** focused `FX-ITEM-13-044`。不要冻 13-005 / 13-004。不要占用 `FX-ITEM-13-005`。

**版本：** `1`。BIND wrap / CLEAT wrap / durable / `005-B` / 标 005 ready 为 breaking。

## 7. 验收

至少：legal-min 十二键 → ok 且冻结；缺 `queueRef` 非法；extra `writeIdempotencyKey` 非法；CLEAT 十一键非法；TOW 十三键非法；BOLT 十二键非法；HATCH 十键非法；`queueRef.revision=2` 非法；queueRef id 不以 `qitem:` 开头非法；源码不得含 `assert_head_then_lock` / `validateHeldCaptureInputV1` / `validateExactRef` / `sha256Digest` / `host/` / `new Date`。同输入两次相等。`idempotencyKey` 含空格合法。两枚 fingerprint 允许不相等。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-13/p0/head-lock-input.test.ts
node scripts/check-architecture.mjs --verify-only
```

**执行结果：** focused vitest 11/11；`ARCHITECTURE_VALID`。Vitest ESM native-config warning 已出现且测试通过。未跑 OBS-M2/M3、cargo、crates rustfmt。`validateHeadLockInputV1` 闭集十二键 leftover 钉（SCAN 十一键 + `queueRef`）；缺 `queueRef` / extra `writeIdempotencyKey` / CLEAT 十一键 / TOW 十三键 / BOLT 十二键 / HATCH 十键 / `queueRef.revision=2` / queueRef id 不以 `qitem:` 开头均 `PATCH_INVALID`。同输入两次相等。`idempotencyKey` 含空格合法。两枚 fingerprint 允许不相等。源码无 `assert_head_then_lock` / `validateHeldCaptureInputV1` / `validateExactRef` / `sha256Digest` / `host/` / `new Date` / `PATCH_BEND_INVALID`。fixture `FX-ITEM-13-044`。未占用 `FX-ITEM-13-005` 与 `FX-ITEM-13-001`～`043`。13-005 / 13-004 整页仍 blocked。

### Definition of Done

- [x] 十二键 BIND 输入信封；零 I/O
- [x] 不是 BIND wrap / CLEAT wrap / durable / `005-B` / `004-C`
- [x] 13-005 / 13-004 整页仍 blocked
- [x] review Blocker/P1=0

## 9. 开工顺序

页首已 `ready / done / accepted`。13-005 整页保持 `incomplete/blocked`。独立复核 ACCEPT。P2 later。
