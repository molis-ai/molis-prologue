# WO-ITEM-13-004-YAW Host NEXT 输入十二键 Domain（无 NEXT wrap / 无 CLEAT wrap / 无 004-C）

> 本页是 ACT-ITEM-13-004 的 **004-YAW** 唯一开工入口。实现者只读本页、CTR-ITEM-13-051、已验收 [`004-NEXT`](./WO-ITEM-13-004-NEXT.md) 输入十二键、[`004-CLEAT`](./WO-ITEM-13-004-CLEAT.md) / [`004-BOLT`](./WO-ITEM-13-004-BOLT.md) 只作对照。这是一份可独立观察的 **组合 Domain** 切片：闭集 SCAN 十一键 + `resultIdempotencyKey` → leftover 钉数字 `1` + identity + digest 形 + 段界 + `resultIdempotencyKey` Host safe-ASCII。**不是** NEXT Host I/O。**不是** CLEAT 十一键。**不是** BOLT 十二键。**不是** BIND 十二键。**不是** `004-C`。**不是** `checkpointRef` ready。**不得把 13-004 / 12-005 / 16-001 整页标 ready。** 字母名是 **`YAW`**。不得用 `C`。不得用 `E`。不得用 JOIN。禁止占用 `FX-ITEM-13-005`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-13` / `ACT-ITEM-13-004` 切片 `13-004-YAW` / `CTR-ITEM-13-051` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/2`（P2 later：缺 result key 与 CLEAT 十一键同形）；focused 11/11；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Domain `validateHeldResultInputV1`。**不覆盖** NEXT 产品 / CLEAT / BOLT / 004 整页 |
| 已完成前置 | `WO-ITEM-13-004-NEXT` / `WO-ITEM-13-004-CLEAT` `done`。输入十二键已写死 |
| 直接后继 | leftover secret-scan / Grant / Host commit 仍开。13-004 整页仍 blocked |
| 迁移分类 | `适配复用` NEXT 输入十二键；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` NEXT 输入十二键闭集 Domain | **closed**（本刀 leftover 钉） |
| `02` NEXT wrap / CLEAT wrap / `004-C` / `005-E` | **out of scope** |
| `03` 13-004 / 12-005 / 16-001 整页 | **out of scope** |

**为什么能冻：** NEXT 已写死输入十二键（SCAN 十一键 + `resultIdempotencyKey`）。CLEAT leftover 钉 SCAN **十一键**。BOLT leftover 钉 SWAP **十二键**（`writeIdempotencyKey`）。本刀钉 NEXT **十二键**（`resultIdempotencyKey`）。零 I/O。不在 16-001 / Grant / 009-C / 005-B 簇。本刀不是 `checkpointRef` ready。

**为什么不是 NEXT wrap：** NEXT 产品 SCAN 再 RESULT 注入。本刀无 Host。禁止调用 `preflight_held_capture_then_result` / `preflight_held_capture` / `materialize_result_snapshot`。

**为什么不是 dual-required NEW keys：** `resultIdempotencyKey` 已是 NEXT 输入闭集的既有键，NEXT Host decode 已 leftover 钉 Host safe-ASCII。

**为什么不是 CLEAT：** CLEAT 十一键无 `resultIdempotencyKey`。CLEAT 合法十一键对本刀非法。

**为什么不是 BOLT：** BOLT 十二键是 `writeIdempotencyKey`。BOLT 合法十二键对本刀非法。本刀十二键对 BOLT 非法。

**为什么不是 BIND/BEND：** BIND 十二键是 `queueRef`。BIND 合法十二键对本刀非法。extra `queueRef` 对本刀非法。

**为什么不把两把 key 相等钉成 `PATCH_INVALID`：** NEXT Host `decode_next` 只钉 `resultIdempotencyKey` 为 safe-ASCII，**不**在本函数比较 SCAN `idempotencyKey`。相等时走 RESULT 的 `CHECKPOINT_IDEMPOTENCY_CONFLICT`，不是本刀形状码。禁止发明「必须 ≠」为 `PATCH_INVALID`。对照 BOLT：SWAP decode **会**把两把 key 相等钉成 `PATCH_INVALID`。这是独立可观察差异。相等且其余键合法 → 本刀 **ok**。

## 1. 功能与目标

`packages/sdk/src/agent/domain/held-result-input.ts#validateHeldResultInputV1`。无 public export。

闭集十二键：CLEAT 十一键 + `resultIdempotencyKey`。

- 提取 CLEAT leftover 钉：schemaVersion=1；checkpointId/mode/idempotencyKey owner_part（空格合法）；rootRef/pathRef/leaseRef owner_part + revision `1..2147483647`；proposalRef `patch-proposal` + `proposal:` + revision=`1`；段界；两枚 `sha256:` 不得互比
- `resultIdempotencyKey` leftover 钉 Host safe-ASCII：UTF-8 `1..256`，`^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$`。空格非法。**不**要求 ≠ `idempotencyKey`
- extra `writeIdempotencyKey` / `queueRef` / `kind` / `status` / `text` / `bytes` / `path` / `execute` / `touch` / `started` → `PATCH_INVALID`
- CLEAT 十一键对本刀非法；BOLT 十二键对本刀非法；BIND 十二键对本刀非法；HATCH 十键对本刀非法；TOW 十三键对本刀非法
- 禁止调用 NEXT / CLEAT / BOLT / `validateExactRef` / `sha256Digest` / `validateHeldCaptureInputV1` / `preflight_held_capture_then_result`
- 禁止 import `host/` / `checkpoint/**` / `policy/**` / `observability/**`
- 错误码 `PATCH_INVALID`。禁止发明 `PATCH_YAW_INVALID`。禁止发 `CHECKPOINT_IDEMPOTENCY_CONFLICT`

### 1.2 非目标

NEXT 产品；CLEAT wrap；BOLT wrap；`004-C`；`005-E`；13-004 整页 ready；`checkpointRef` ready。

## 4. 允许修改

```text
docs/items/ITEM-13-authorized-root-command/work-orders/WO-ITEM-13-004-YAW.md
packages/sdk/src/agent/domain/held-result-input.ts
packages/sdk/test/item-13/p0/held-result-input.test.ts
packages/sdk/test/fixtures/item-13/held-result-input.v1.json
```

禁止改 NEXT / CLEAT / BOLT / RESULT / SCAN 产品、crate、roadmap、README、behavior.md、contract.md、13-004.md、`lib.rs` / 42/13。禁止占用 `FX-ITEM-13-001`～`044` 与 `FX-ITEM-13-005`。fixture `FX-ITEM-13-045`。数字字面不得下划线。源码不得 `https://` / `fetch(` / `new Date` / `validateExactRef` / `sha256Digest` / `validateHeldCaptureInputV1` / `preflight_held_capture_then_result`。

与 005-BEND 正交：BEND 不改本 allowlist。BEND 占用 `FX-ITEM-13-044`。

## 5. Contract

### CTR-ITEM-13-051

**Surface：** `packages/sdk/src/agent/domain/held-result-input.ts#validateHeldResultInputV1`。无 public export。

**输入 / 输出：** closed 十二键 → frozen 同十二键或 `{status:"error", code:"PATCH_INVALID"}`。`resultIdempotencyKey` 为 Host safe-ASCII。两把 key 允许相等。

**稳定错误：** `PATCH_INVALID`。禁止发明 `PATCH_YAW_INVALID`。禁止发 `CHECKPOINT_IDEMPOTENCY_CONFLICT`。

**Mock：** focused `FX-ITEM-13-045`。不要冻 13-004 / 12-005 / 16-001。不要占用 `FX-ITEM-13-005`。不是 `checkpointRef` ready。

**版本：** `1`。NEXT wrap / CLEAT wrap / `004-C` / 把两把 key 相等钉成 `PATCH_INVALID` / 标 004 ready 为 breaking。

## 7. 验收

至少：legal-min 十二键且两把 key 不等 → ok 且冻结；缺 `resultIdempotencyKey` 非法；extra `queueRef` 非法；CLEAT 十一键非法；BOLT 十二键非法；BIND 十二键非法；HATCH 十键非法；`resultIdempotencyKey` 含空格非法；`resultIdempotencyKey` 等于 `idempotencyKey` 且其余键合法 → **ok**；源码不得含 `preflight_held_capture_then_result` / `validateHeldCaptureInputV1` / `validateExactRef` / `sha256Digest` / `host/` / `new Date`。同输入两次相等。`idempotencyKey` 含空格合法。两枚 fingerprint 允许不相等。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-13/p0/held-result-input.test.ts
node scripts/check-architecture.mjs --verify-only
```

**执行结果：** focused vitest 11/11；`ARCHITECTURE_VALID`。Vitest ESM native-config warning 已出现且测试通过。未跑 OBS-M2/M3、cargo、crates rustfmt。`validateHeldResultInputV1` 闭集十二键 leftover 钉（SCAN 十一键 + `resultIdempotencyKey`）；`resultIdempotencyKey` Host safe-ASCII；两把 key 相等仍形状 ok，不是 `PATCH_INVALID`。缺 `resultIdempotencyKey` / extra `queueRef` / CLEAT 十一键 / BOLT 十二键 / BIND 十二键 / HATCH 十键 / `resultIdempotencyKey` 含空格 / TOW 十三键均 `PATCH_INVALID`。同输入两次相等。`idempotencyKey` 含空格合法。两枚 fingerprint 允许不相等。源码无 `preflight_held_capture_then_result` / `validateHeldCaptureInputV1` / `validateExactRef` / `sha256Digest` / `host/` / `new Date` / `PATCH_YAW_INVALID` / `CHECKPOINT_IDEMPOTENCY_CONFLICT`。fixture `FX-ITEM-13-045`。未占用 `FX-ITEM-13-005` 与 `FX-ITEM-13-001`～`044`。13-004 / 12-005 / 16-001 整页仍 blocked。

### Definition of Done

- [x] 十二键 NEXT 输入信封；零 I/O
- [x] 不是 NEXT wrap / CLEAT wrap / `004-C` / `005-E`
- [x] 两把 key 相等仍是形状 ok，不是 `PATCH_INVALID`
- [x] 13-004 / 12-005 / 16-001 整页仍 blocked
- [x] review Blocker/P1=0

## 9. 开工顺序

页首已 `ready / done / accepted`。13-004 整页保持 `incomplete/blocked`。独立复核 ACCEPT。P2 later。
