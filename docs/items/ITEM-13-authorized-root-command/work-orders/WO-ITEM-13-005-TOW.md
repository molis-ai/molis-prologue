# WO-ITEM-13-005-TOW Host HEAVE 输入十三键 Domain（无 HEAVE wrap / 无 BOLT wrap / 无 durable）

> 本页是 ACT-ITEM-13-005 的 **005-TOW** 唯一开工入口。实现者只读本页、CTR-ITEM-13-048、已验收 [`005-HEAVE`](./WO-ITEM-13-005-HEAVE.md) 输入十三键、[`004-BOLT`](./WO-ITEM-13-004-BOLT.md) / [`005-BIND`](./WO-ITEM-13-005-BIND.md) 只作对照。这是一份可独立观察的 **组合 Domain** 切片：闭集 SWAP 十二键 + `queueRef` → leftover 钉数字 `1` + identity + digest 形 + 段界 + `writeIdempotencyKey` Host safe-ASCII 且 ≠ SCAN `idempotencyKey` + `queueRef` `qitem:` / revision=`1`。**不是** HEAVE Host I/O。**不是** BOLT 十二键。**不是** BIND 十二键。**不是** durable。**不是** `005-B`。**不是** `004-C`。**不得把 13-005 / 13-004 整页标 ready。** 字母名是 **`TOW`**。不得用 `B` / `C` / `E`。不得用 JOIN。禁止占用 `FX-ITEM-13-005`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-13` / `ACT-ITEM-13-005` 切片 `13-005-TOW` / `CTR-ITEM-13-048` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Domain `validateHeadHeldTextWriteInputV1`。**不覆盖** HEAVE 产品 / BOLT / BIND / 005 整页 |
| 已完成前置 | `WO-ITEM-13-005-HEAVE` `done`。输入十三键已写死 |
| 直接后继 | leftover durable / started / Host commit 仍开。13-005 整页仍 blocked |
| 迁移分类 | `适配复用` HEAVE 输入十三键；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` HEAVE 输入十三键闭集 Domain | **closed**（本刀 leftover 钉） |
| `02` HEAVE wrap / BOLT wrap / durable / `005-B` / `004-C` | **out of scope** |
| `03` 13-005 / 13-004 整页 | **out of scope** |

**为什么能冻：** HEAVE 已写死输入十三键（SWAP 十二键 + `queueRef`）。BOLT leftover 钉 SWAP **十二键输入**。本刀钉 HEAVE **十三键输入**。对照 BOLT 输入 + HEAVE Host `HEAVE_KEYS`。零 I/O。

**为什么不是 HEAVE wrap：** HEAVE 产品 MATCH + SWAP 写盘。本刀无 Host。禁止调用 `assert_head_then_swap` / `apply_held_text_atomically` / `assert_head_held_proposal`。

**为什么不是 dual-required NEW keys：** `queueRef` 已是 HEAVE 输入闭集的既有键，已由 MATCH/MARK leftover 钉。不是在旧信封上新钉一对互为必填键。

**为什么不是 BOLT：** BOLT 十二键无 `queueRef`。BOLT 合法十二键对本刀非法。本刀十三键对 BOLT 非法。

**为什么不是 BIND：** BIND 十二键无 `writeIdempotencyKey`。BIND 合法十二键对本刀非法。

## 1. 功能与目标

`packages/sdk/src/agent/domain/head-held-text-write-input.ts#validateHeadHeldTextWriteInputV1`。无 public export。

闭集十三键：BOLT 十二键 + `queueRef`。

- 提取 BOLT leftover 钉：schemaVersion=1；checkpointId/mode/idempotencyKey owner_part（空格合法）；rootRef/pathRef/leaseRef owner_part + revision `1..2147483647`；proposalRef `patch-proposal` + `proposal:` + revision=`1`；段界；两枚 `sha256:` 不得互比；`writeIdempotencyKey` Host safe-ASCII 且 ≠ `idempotencyKey`
- `queueRef` 三键：`kind==="file-mutation-queue-item"`；id owner_part 且以 `"qitem:"` 开头；`revision` leftover 钉 `Object.is(..., 1)`
- extra `resultIdempotencyKey` / `kind` / `status` / `text` / `bytes` / `path` / `execute` / `touch` / `started` → `PATCH_INVALID`
- BOLT 十二键对本刀非法；BIND 十二键对本刀非法；HATCH 十键对本刀非法；SEAL 十三键对本刀非法；INK 五键对本刀非法
- 禁止调用 HEAVE / BOLT / BIND / `validateExactRef` / `sha256Digest` / `validateHeldTextWriteInputV1` / `assert_head_then_swap`
- 禁止 import `host/` / `checkpoint/**` / `policy/**` / `observability/**`
- 错误码 `PATCH_INVALID`。禁止发明 `PATCH_TOW_INVALID`

### 1.2 非目标

HEAVE 产品；BOLT wrap；durable；`005-B`；`004-C`；13-005 整页 ready。

## 4. 允许修改

```text
docs/items/ITEM-13-authorized-root-command/work-orders/WO-ITEM-13-005-TOW.md
packages/sdk/src/agent/domain/head-held-text-write-input.ts
packages/sdk/test/item-13/p0/head-held-text-write-input.test.ts
packages/sdk/test/fixtures/item-13/head-held-text-write-input.v1.json
```

禁止改 HEAVE / BOLT / BIND / SWAP 产品、crate、roadmap、README、behavior.md、contract.md、13-005.md、`lib.rs` / 42/13。禁止占用 `FX-ITEM-13-001`～`041` 与 `FX-ITEM-13-005`。fixture `FX-ITEM-13-042`。数字字面不得下划线。源码不得 `https://` / `fetch(` / `new Date` / `validateExactRef` / `sha256Digest` / `validateHeldTextWriteInputV1` / `assert_head_then_swap`。

与 004-CLEAT 正交：CLEAT 不改本 allowlist。CLEAT 占用 `FX-ITEM-13-043`。

## 5. Contract

### CTR-ITEM-13-048

**Surface：** `packages/sdk/src/agent/domain/head-held-text-write-input.ts#validateHeadHeldTextWriteInputV1`。无 public export。

**输入 / 输出：** closed 十三键 → frozen 同十三键或 `{status:"error", code:"PATCH_INVALID"}`。

**稳定错误：** `PATCH_INVALID`。禁止发明 `PATCH_TOW_INVALID`。

**Mock：** focused `FX-ITEM-13-042`。不要冻 13-005 / 13-004。不要占用 `FX-ITEM-13-005`。

**版本：** `1`。HEAVE wrap / BOLT wrap / durable / `005-B` / 标 005 ready 为 breaking。

## 7. 验收

至少：legal-min 十三键 → ok 且冻结；缺 `queueRef` 非法；extra `resultIdempotencyKey` 非法；BOLT 十二键非法；BIND 十二键非法；HATCH 十键非法；SEAL 十三键非法；`writeIdempotencyKey` 等于 `idempotencyKey` 非法；`queueRef.revision=2` 非法；queueRef id 不以 `qitem:` 开头非法；源码不得含 `assert_head_then_swap` / `validateHeldTextWriteInputV1` / `validateExactRef` / `sha256Digest` / `host/` / `new Date`。同输入两次相等。`idempotencyKey` 含空格合法。两枚 fingerprint 允许不相等。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-13/p0/head-held-text-write-input.test.ts
node scripts/check-architecture.mjs --verify-only
```

**执行结果：** focused vitest 12/12；`ARCHITECTURE_VALID`。Vitest ESM native-config warning 已出现且测试通过。未跑 OBS-M2/M3、cargo、crates rustfmt。`validateHeadHeldTextWriteInputV1` 闭集十三键 leftover 钉（SWAP 十二键 + `queueRef`）；缺 `queueRef` / extra `resultIdempotencyKey` / BOLT 十二键 / BIND 十二键 / HATCH 十键 / SEAL 十三键 / 两把 key 相等 / `queueRef.revision=2` / queueRef id 不以 `qitem:` 开头均 `PATCH_INVALID`。源码无 `validateHeldTextWriteInputV1` / `assert_head_then_swap` / `validateExactRef` / `sha256Digest` / `host/` / `new Date`。fixture `FX-ITEM-13-042`。未占用 `FX-ITEM-13-005`。13-005 / 13-004 整页仍 blocked。首次 architecture 因同工作树 CLEAT 并发写文件报 `ARCHITECTURE_PATH_INVALID`，CLEAT 落盘后重跑 `ARCHITECTURE_VALID`。

### Definition of Done

- [x] 十三键 HEAVE 输入信封；零 I/O
- [x] 不是 HEAVE wrap / BOLT wrap / durable / `005-B` / `004-C`
- [x] 13-005 / 13-004 整页仍 blocked
- [x] review Blocker/P1=0

## 9. 开工顺序

页首已 `ready / done / accepted`。13-005 整页保持 `incomplete/blocked`。独立复核 ACCEPT。
