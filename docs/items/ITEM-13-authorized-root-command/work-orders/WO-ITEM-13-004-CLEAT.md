# WO-ITEM-13-004-CLEAT Host SCAN 输入十一键 Domain（无 SCAN wrap / 无 HATCH wrap / 无 004-C）

> 本页是 ACT-ITEM-13-004 的 **004-CLEAT** 唯一开工入口。实现者只读本页、CTR-ITEM-13-049、已验收 [`004-SCAN`](./WO-ITEM-13-004-SCAN.md) / [`004-LOCK`](./WO-ITEM-13-004-LOCK.md) 输入十一键、[`004-HATCH`](./WO-ITEM-13-004-HATCH.md) / [`004-BOLT`](./WO-ITEM-13-004-BOLT.md) 只作对照。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ schemaVersion, checkpointId, rootRef, pathRef, relativeSegments, targetFingerprint, idempotencyKey, leaseRef, mode, expectedCapabilityDigest, proposalRef }` → leftover 钉数字 `1` + identity + digest 形 + 段界 + proposalRef `proposal:` / revision=`1`。**不是** SCAN Host I/O。**不是** LOCK wrap。**不是** HATCH 十键。**不是** BOLT 十二键。**不是** `004-C`。**不得把 13-004 / 12-005 / 16-001 整页标 ready。** 字母名是 **`CLEAT`**。不得用 `C`。不得用 `E`。不得用 JOIN。禁止占用 `FX-ITEM-13-005`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-13` / `ACT-ITEM-13-004` 切片 `13-004-CLEAT` / `CTR-ITEM-13-049` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/2`（P2 later：缺 proposalRef 与 HATCH 十键同形；extra write key 与 BOLT 十二键同形）；focused 12/12；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Domain `validateHeldCaptureInputV1`。**不覆盖** SCAN/LOCK 产品 / HATCH / BOLT / 004 整页 |
| 已完成前置 | `WO-ITEM-13-004-SCAN` / `WO-ITEM-13-004-LOCK` `done`。输入十一键已写死 |
| 直接后继 | leftover secret-scan / Grant / Host commit 仍开。13-004 整页仍 blocked |
| 迁移分类 | `适配复用` SCAN/LOCK 输入十一键；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` SCAN/LOCK 输入十一键闭集 Domain | **closed**（本刀 leftover 钉） |
| `02` SCAN wrap / LOCK wrap / HATCH wrap / `004-C` / `005-E` | **out of scope** |
| `03` 13-004 / 12-005 / 16-001 整页 | **out of scope** |

**为什么能冻：** SCAN/LOCK 已写死同一份输入十一键。HATCH leftover 钉 GATE **十键**（无 `proposalRef`）。BOLT leftover 钉 SWAP **十二键**（多 `writeIdempotencyKey`）。本刀钉中间的 SCAN **十一键**。零 I/O。LOCK 十一键与 SCAN 十一键是同一信封，不是双胞胎微 WO。

**为什么不是 SCAN wrap：** SCAN 产品 inspect HOLD 再 PAIR。本刀无 Host。禁止调用 `preflight_held_capture` / `preflight_held_capture_then_stage` / `assert_active`。

**为什么不是 HATCH：** HATCH 十键无 `proposalRef`。HATCH 合法十键对本刀非法。

**为什么不是 BOLT：** BOLT 十二键多 `writeIdempotencyKey`。BOLT 合法十二键对本刀非法。本刀十一键对 BOLT 非法。

**为什么不是 HEAVE/TOW：** 十三键多 `queueRef` + `writeIdempotencyKey`。extra `queueRef` 对本刀非法。

## 1. 功能与目标

`packages/sdk/src/agent/domain/held-capture-input.ts#validateHeldCaptureInputV1`。无 public export。

闭集十一键：HATCH 十键 + `proposalRef`。

- 提取 HATCH leftover 钉：schemaVersion=1；checkpointId/mode/idempotencyKey owner_part（空格合法，**不**发明 PATH safe-ASCII）；rootRef/pathRef/leaseRef owner_part + revision `1..2147483647`；段界；两枚 `sha256:` 不得互比
- `proposalRef` 三键：`kind==="patch-proposal"`；id owner_part 且以 `"proposal:"` 开头；`revision` leftover 钉 `Object.is(..., 1)`
- extra `writeIdempotencyKey` / `queueRef` / `resultIdempotencyKey` / `kind` / `status` / `text` / `bytes` / `path` / `execute` / `touch` → `PATCH_INVALID`
- HATCH 十键对本刀非法；BOLT 十二键对本刀非法；BIND 十二键对本刀非法；TREAD 九键对本刀非法；WALK 五键对本刀非法
- 禁止调用 SCAN / LOCK / HATCH / BOLT / `validateExactRef` / `sha256Digest` / `validateLeaseCaptureInputV1` / `preflight_held_capture`
- 禁止 import `host/` / `checkpoint/**` / `policy/**` / `observability/**`
- 错误码 `PATCH_INVALID`。禁止发明 `PATCH_CLEAT_INVALID`

### 1.2 非目标

SCAN/LOCK 产品；HATCH wrap；BOLT wrap；`004-C`；`005-E`；13-004 整页 ready。

## 4. 允许修改

```text
docs/items/ITEM-13-authorized-root-command/work-orders/WO-ITEM-13-004-CLEAT.md
packages/sdk/src/agent/domain/held-capture-input.ts
packages/sdk/test/item-13/p0/held-capture-input.test.ts
packages/sdk/test/fixtures/item-13/held-capture-input.v1.json
```

禁止改 SCAN / LOCK / HATCH / BOLT / HEAVE 产品、crate、roadmap、README、behavior.md、contract.md、13-004.md、`lib.rs` / 42/13。禁止占用 `FX-ITEM-13-001`～`042` 与 `FX-ITEM-13-005`。fixture `FX-ITEM-13-043`。数字字面不得下划线。源码不得 `https://` / `fetch(` / `new Date` / `validateExactRef` / `sha256Digest` / `validateLeaseCaptureInputV1` / `preflight_held_capture`。

与 005-TOW 正交：TOW 不改本 allowlist。TOW 占用 `FX-ITEM-13-042`。

## 5. Contract

### CTR-ITEM-13-049

**Surface：** `packages/sdk/src/agent/domain/held-capture-input.ts#validateHeldCaptureInputV1`。无 public export。

**输入 / 输出：** closed 十一键 → frozen 同十一键或 `{status:"error", code:"PATCH_INVALID"}`。

**稳定错误：** `PATCH_INVALID`。禁止发明 `PATCH_CLEAT_INVALID`。

**Mock：** focused `FX-ITEM-13-043`。不要冻 13-004 / 12-005 / 16-001。

**版本：** `1`。SCAN wrap / LOCK wrap / HATCH wrap / `004-C` / 标 004 ready 为 breaking。

## 7. 验收

至少：legal-min 十一键 → ok 且冻结；缺 `proposalRef` 非法；extra `writeIdempotencyKey` 非法；HATCH 十键非法；BOLT 十二键非法；BIND 十二键非法；TREAD 九键非法；`proposalRef.revision=2` 非法；proposalRef id 不以 `proposal:` 开头非法；源码不得含 `preflight_held_capture` / `validateLeaseCaptureInputV1` / `validateExactRef` / `sha256Digest` / `host/` / `new Date`。同输入两次相等。`relativeSegments=["."]` 非法。`idempotencyKey` 含空格合法。两枚 fingerprint 允许不相等。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-13/p0/held-capture-input.test.ts
node scripts/check-architecture.mjs --verify-only
```

architecture 可超过 120s，timeout ≥300s。

**执行结果：** focused vitest 12/12；`ARCHITECTURE_VALID`。Vitest ESM native-config warning 已出现且测试通过。未跑 OBS-M2/M3、cargo、crates rustfmt。`validateHeldCaptureInputV1` 闭集十一键 leftover 钉（HATCH 十键 + `proposalRef`）；SCAN 十一键与 LOCK 十一键同一信封只钉一次；缺 `proposalRef` / extra `writeIdempotencyKey` / HATCH 十键 / BOLT 十二键 / BIND 十二键 / TREAD 九键 / WALK 五键 / `proposalRef.revision=2` / proposalRef id 不以 `proposal:` 开头均 `PATCH_INVALID`。同输入两次相等。`relativeSegments=["."]` 非法。`idempotencyKey` 含空格合法。两枚 fingerprint 允许不相等。源码无 `preflight_held_capture` / `validateLeaseCaptureInputV1` / `validateExactRef` / `sha256Digest` / `host/` / `new Date` / `PATCH_CLEAT_INVALID`。fixture `FX-ITEM-13-043`。未占用 `FX-ITEM-13-005` 与 `FX-ITEM-13-001`～`042`。13-004 / 12-005 / 16-001 整页仍 blocked。

### Definition of Done

- [x] 十一键 SCAN/LOCK 输入信封；零 I/O
- [x] 不是 SCAN wrap / LOCK wrap / HATCH wrap / `004-C` / `005-E`
- [x] 13-004 / 12-005 / 16-001 整页仍 blocked
- [x] review Blocker/P1=0

## 9. 开工顺序

页首已 `ready / done / accepted`。13-004 整页保持 `incomplete/blocked`。独立复核 ACCEPT。P2 later。
