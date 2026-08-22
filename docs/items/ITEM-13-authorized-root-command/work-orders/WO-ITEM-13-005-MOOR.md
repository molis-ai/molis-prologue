# WO-ITEM-13-005-MOOR Host SEAL 输入十三键 Domain（无 SEAL wrap / 无 YAW wrap / 无 durable）

> 本页是 ACT-ITEM-13-005 的 **005-MOOR** 唯一开工入口。实现者只读本页、CTR-ITEM-13-052、已验收 [`005-SEAL`](./WO-ITEM-13-005-SEAL.md) 输入十三键、[`004-YAW`](./WO-ITEM-13-004-YAW.md) / [`005-TOW`](./WO-ITEM-13-005-TOW.md) / [`005-BEND`](./WO-ITEM-13-005-BEND.md) 只作对照。这是一份可独立观察的 **组合 Domain** 切片：闭集 NEXT 十二键 + `queueRef` → leftover 钉数字 `1` + identity + digest 形 + 段界 + `resultIdempotencyKey` Host safe-ASCII + `queueRef` `qitem:` / revision=`1`。**不是** SEAL Host I/O。**不是** YAW 十二键。**不是** TOW 十三键。**不是** BEND 十二键。**不是** durable。**不是** `005-B`。**不是** `004-C`。**不是** `checkpointRef` ready。**不得把 13-005 / 13-004 / 16-001 整页标 ready。** 字母名是 **`MOOR`**。不得用 `B` / `C` / `E`。不得用 JOIN。禁止占用 `FX-ITEM-13-005`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-13` / `ACT-ITEM-13-005` 切片 `13-005-MOOR` / `CTR-ITEM-13-052` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/1`（P2 later：缺 queueRef 与 YAW 十二键同形）；focused 13/13；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Domain `validateHeadResultInputV1`。**不覆盖** SEAL 产品 / YAW / TOW / 005 整页 |
| 已完成前置 | `WO-ITEM-13-005-SEAL` / `WO-ITEM-13-004-YAW` `done`。输入十三键已写死 |
| 直接后继 | leftover durable / started / Host commit 仍开。13-005 整页仍 blocked |
| 迁移分类 | `适配复用` SEAL 输入十三键；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` SEAL 输入十三键闭集 Domain | **closed**（本刀 leftover 钉） |
| `02` SEAL wrap / YAW wrap / durable / `005-B` / `004-C` | **out of scope** |
| `03` 13-005 / 13-004 / 16-001 整页 | **out of scope** |

**为什么能冻：** SEAL 已写死输入十三键（NEXT 十二键 + `queueRef`）。YAW leftover 钉 NEXT **十二键**。TOW leftover 钉 HEAVE **十三键**（`writeIdempotencyKey`）。BEND leftover 钉 BIND **十二键**（`queueRef`，无 result key）。本刀钉 SEAL **十三键**。零 I/O。不在 16-001 / Grant / 009-C / 005-B 簇。本刀不是 `checkpointRef` ready。

**为什么不是 SEAL wrap：** SEAL 产品 MATCH 再 NEXT。本刀无 Host。禁止调用 `assert_head_then_result` / `assert_head_held_proposal` / `preflight_held_capture_then_result`。

**为什么不是 dual-required NEW keys：** `queueRef` 与 `resultIdempotencyKey` 已是 SEAL 输入闭集的既有键。`queueRef` 已由 MATCH/MARK leftover 钉；`resultIdempotencyKey` 已由 NEXT/YAW leftover 钉。不是在旧信封上新钉一对互为必填键。

**为什么不是 YAW：** YAW 十二键无 `queueRef`。YAW 合法十二键对本刀非法。

**为什么不是 TOW：** TOW 十三键是 `writeIdempotencyKey`，无 `resultIdempotencyKey`。TOW 合法十三键对本刀非法。extra `writeIdempotencyKey` 对本刀非法。

**为什么不是 BEND：** BEND 十二键无 `resultIdempotencyKey`。BEND 合法十二键对本刀非法。

**为什么不把两把 key 相等钉成 `PATCH_INVALID`：** SEAL Host `decode_seal` 只钉 `resultIdempotencyKey` 为 safe-ASCII，**不**比较 SCAN `idempotencyKey`。与 YAW 相同。相等且其余键合法 → 本刀 **ok**。

## 1. 功能与目标

`packages/sdk/src/agent/domain/head-result-input.ts#validateHeadResultInputV1`。无 public export。

闭集十三键：YAW 十二键 + `queueRef`。

- 提取 YAW leftover 钉：schemaVersion=1；checkpointId/mode/idempotencyKey owner_part（空格合法）；rootRef/pathRef/leaseRef owner_part + revision `1..2147483647`；proposalRef `patch-proposal` + `proposal:` + revision=`1`；段界；两枚 `sha256:` 不得互比；`resultIdempotencyKey` Host safe-ASCII，**不**要求 ≠ `idempotencyKey`
- `queueRef` 三键：`kind==="file-mutation-queue-item"`；id owner_part 且以 `"qitem:"` 开头；`revision` leftover 钉 `Object.is(..., 1)`
- extra `writeIdempotencyKey` / `kind` / `status` / `text` / `bytes` / `path` / `execute` / `touch` / `started` → `PATCH_INVALID`
- YAW 十二键对本刀非法；TOW 十三键对本刀非法；BEND 十二键对本刀非法；BOLT 十二键对本刀非法；CLEAT 十一键对本刀非法；HATCH 十键对本刀非法
- 禁止调用 SEAL / YAW / TOW / BEND / `validateExactRef` / `sha256Digest` / `validateHeldResultInputV1` / `assert_head_then_result`
- 禁止 import `host/` / `checkpoint/**` / `policy/**` / `observability/**`
- 错误码 `PATCH_INVALID`。禁止发明 `PATCH_MOOR_INVALID`。禁止发 `CHECKPOINT_IDEMPOTENCY_CONFLICT`

### 1.2 非目标

SEAL 产品；YAW wrap；TOW wrap；durable；`005-B`；`004-C`；13-005 整页 ready；`checkpointRef` ready。

## 4. 允许修改

```text
docs/items/ITEM-13-authorized-root-command/work-orders/WO-ITEM-13-005-MOOR.md
packages/sdk/src/agent/domain/head-result-input.ts
packages/sdk/test/item-13/p0/head-result-input.test.ts
packages/sdk/test/fixtures/item-13/head-result-input.v1.json
```

禁止改 SEAL / YAW / TOW / BEND / NEXT / BIND 产品、crate、roadmap、README、behavior.md、contract.md、13-005.md、`lib.rs` / 42/13。禁止占用 `FX-ITEM-13-001`～`045` 与 `FX-ITEM-13-005`。fixture `FX-ITEM-13-046`。数字字面不得下划线。源码不得 `https://` / `fetch(` / `new Date` / `validateExactRef` / `sha256Digest` / `validateHeldResultInputV1` / `assert_head_then_result`。

## 5. Contract

### CTR-ITEM-13-052

**Surface：** `packages/sdk/src/agent/domain/head-result-input.ts#validateHeadResultInputV1`。无 public export。

**输入 / 输出：** closed 十三键 → frozen 同十三键或 `{status:"error", code:"PATCH_INVALID"}`。`resultIdempotencyKey` 为 Host safe-ASCII。两把 key 允许相等。

**稳定错误：** `PATCH_INVALID`。禁止发明 `PATCH_MOOR_INVALID`。禁止发 `CHECKPOINT_IDEMPOTENCY_CONFLICT`。

**Mock：** focused `FX-ITEM-13-046`。不要冻 13-005 / 13-004 / 16-001。不要占用 `FX-ITEM-13-005`。不是 `checkpointRef` ready。

**版本：** `1`。SEAL wrap / YAW wrap / durable / `005-B` / 把两把 key 相等钉成 `PATCH_INVALID` / 标 005 ready 为 breaking。

## 7. 验收

至少：legal-min 十三键且两把 key 不等 → ok 且冻结；缺 `queueRef` 非法；extra `writeIdempotencyKey` 非法；YAW 十二键非法；TOW 十三键非法；BEND 十二键非法；BOLT 十二键非法；`queueRef.revision=2` 非法；queueRef id 不以 `qitem:` 开头非法；`resultIdempotencyKey` 含空格非法；`resultIdempotencyKey` 等于 `idempotencyKey` 且其余键合法 → **ok**；源码不得含 `assert_head_then_result` / `validateHeldResultInputV1` / `validateExactRef` / `sha256Digest` / `host/` / `new Date`。同输入两次相等。`idempotencyKey` 含空格合法。两枚 fingerprint 允许不相等。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-13/p0/head-result-input.test.ts
node scripts/check-architecture.mjs --verify-only
```

**执行结果：** focused vitest 13/13；`ARCHITECTURE_VALID`。Vitest ESM native-config warning 已出现且测试通过。未跑 OBS-M2/M3、cargo、crates rustfmt。`validateHeadResultInputV1` 闭集十三键 leftover 钉（NEXT 十二键 + `queueRef`）；`resultIdempotencyKey` Host safe-ASCII；两把 key 相等仍形状 ok，不是 `PATCH_INVALID`。缺 `queueRef` / extra `writeIdempotencyKey` / YAW 十二键 / TOW 十三键 / BEND 十二键 / BOLT 十二键 / `queueRef.revision=2` / queueRef id 不以 `qitem:` 开头 / `resultIdempotencyKey` 含空格 / CLEAT 十一键 / HATCH 十键均 `PATCH_INVALID`。同输入两次相等。`idempotencyKey` 含空格合法。两枚 fingerprint 允许不相等。源码无 `assert_head_then_result` / `validateHeldResultInputV1` / `validateExactRef` / `sha256Digest` / `host/` / `new Date` / `PATCH_MOOR_INVALID` / `CHECKPOINT_IDEMPOTENCY_CONFLICT`。fixture `FX-ITEM-13-046`。未占用 `FX-ITEM-13-005` 与 `FX-ITEM-13-001`～`045`。13-005 / 13-004 / 16-001 整页仍 blocked。

### Definition of Done

- [x] 十三键 SEAL 输入信封；零 I/O
- [x] 不是 SEAL wrap / YAW wrap / durable / `005-B` / `004-C`
- [x] 两把 key 相等仍是形状 ok，不是 `PATCH_INVALID`
- [x] 13-005 / 13-004 / 16-001 整页仍 blocked
- [x] review Blocker/P1=0

## 9. 开工顺序

页首已 `ready / done / accepted`。13-005 整页保持 `incomplete/blocked`。独立复核 ACCEPT。P2 later。
