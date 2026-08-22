# WO-ITEM-13-004-SPAR Host HELD 输入十键 Domain（无 HELD wrap / 无 TREAD wrap / 无 004-C）

> 本页是 ACT-ITEM-13-004 的 **004-SPAR** 唯一开工入口。实现者只读本页、CTR-ITEM-13-053、已验收 [`004-HELD`](./WO-ITEM-13-004-HELD.md) 输入十键、[`004-TREAD`](./WO-ITEM-13-004-TREAD.md) / [`004-CLEAT`](./WO-ITEM-13-004-CLEAT.md) / [`004-HATCH`](./WO-ITEM-13-004-HATCH.md) 只作对照。这是一份可独立观察的 **组合 Domain** 切片：闭集 PATH 九键 + `proposalRef` → leftover 钉数字 `1` + identity + digest 形 + 段界 + `kind` 字面 + `proposalRef` `proposal:` / revision=`1`。**不是** HELD Host I/O。**不是** TREAD 九键。**不是** HATCH 十键。**不是** CLEAT 十一键。**不是** `004-C`。**不是** `005-E`。**不得把 13-004 / 12-005 整页标 ready。** 字母名是 **`SPAR`**。不得用 `C`。不得用 `E`。不得用 JOIN。禁止占用 `FX-ITEM-13-005`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-13` / `ACT-ITEM-13-004` 切片 `13-004-SPAR` / `CTR-ITEM-13-053` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Domain `validateHeldWritePathInputV1`。**不覆盖** HELD 产品 / TREAD / PATH / 004 整页 |
| 已完成前置 | `WO-ITEM-13-004-HELD` / `WO-ITEM-13-004-TREAD` `done`。输入十键已写死 |
| 直接后继 | leftover secret-scan / Grant / Host commit 仍开。13-004 整页仍 blocked |
| 迁移分类 | `适配复用` HELD 输入十键；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` HELD 输入十键闭集 Domain | **closed**（本刀 leftover 钉） |
| `02` HELD wrap / TREAD wrap / `004-C` / `005-E` | **out of scope** |
| `03` 13-004 / 12-005 整页 | **out of scope** |

**为什么能冻：** HELD 已写死输入十键（PATH 九键 + `proposalRef`）。TREAD leftover 钉 PATH **九键**。CLEAT leftover 钉 SCAN **十一键**（有 `checkpointId`/`pathRef`，无 `kind`）。本刀钉中间的 HELD **十键**（有 `kind` + `proposalRef`，无 `checkpointId`/`pathRef`）。零 I/O。不在 Grant / durable-queue / 009-C / 004-C / 005-E 簇。

**为什么不是 HELD wrap：** HELD 产品 inspect HOLD 再 PATH。本刀无 Host。禁止调用 `assert_held_write_path` / `assert_write_path_with_lease` / `assert_active`。

**为什么不是 TREAD：** TREAD 九键无 `proposalRef`。TREAD 合法九键对本刀非法。

**为什么不是 HATCH：** HATCH 十键有 `checkpointId`/`pathRef`，无 `kind`/`proposalRef`。HATCH 合法十键对本刀非法。

**为什么不是 CLEAT：** CLEAT 十一键有 `checkpointId`/`pathRef`，无 `kind`。CLEAT 合法十一键对本刀非法。

## 1. 功能与目标

`packages/sdk/src/agent/domain/held-write-path-input.ts#validateHeldWritePathInputV1`。无 public export。

闭集十键：TREAD 九键 + `proposalRef`。

- 提取 TREAD leftover 钉：schemaVersion=1；rootRef/leaseRef owner_part + revision `1..2147483647`；段界；两枚 `sha256:` 不得互比；`mode` owner_part；`kind` 仅 `"file"` 或 `"absent-leaf"`；`idempotencyKey` Host safe-ASCII
- `proposalRef` 三键：`kind==="patch-proposal"`；id owner_part 且以 `"proposal:"` 开头；`revision` leftover 钉 `Object.is(..., 1)`
- extra `checkpointId` / `pathRef` / `queueRef` / `writeIdempotencyKey` / `status` / `text` / `bytes` / `path` / `execute` / `touch` → `PATCH_INVALID`
- TREAD 九键对本刀非法；HATCH 十键对本刀非法；CLEAT 十一键对本刀非法；WALK 五键对本刀非法
- 禁止调用 HELD / TREAD / PATH / `validateExactRef` / `sha256Digest` / `validateWritePathInputV1` / `assert_held_write_path`
- 禁止 import `host/` / `checkpoint/**` / `policy/**` / `observability/**`
- 错误码 `PATCH_INVALID`。禁止发明 `PATCH_SPAR_INVALID`

### 1.2 非目标

HELD 产品；TREAD wrap；`004-C`；`005-E`；13-004 整页 ready。

## 4. 允许修改

```text
docs/items/ITEM-13-authorized-root-command/work-orders/WO-ITEM-13-004-SPAR.md
packages/sdk/src/agent/domain/held-write-path-input.ts
packages/sdk/test/item-13/p0/held-write-path-input.test.ts
packages/sdk/test/fixtures/item-13/held-write-path-input.v1.json
```

禁止改 HELD / TREAD / PATH / CLEAT 产品、crate、roadmap、README、behavior.md、contract.md、13-004.md、`lib.rs` / 42/13。禁止占用 `FX-ITEM-13-001`～`046` 与 `FX-ITEM-13-005`。fixture `FX-ITEM-13-047`。数字字面不得下划线。源码不得 `https://` / `fetch(` / `new Date` / `validateExactRef` / `sha256Digest` / `validateWritePathInputV1` / `assert_held_write_path`。

与 12-005-LIVE 正交：LIVE 不改本 allowlist。

## 5. Contract

### CTR-ITEM-13-053

**Surface：** `packages/sdk/src/agent/domain/held-write-path-input.ts#validateHeldWritePathInputV1`。无 public export。

**输入 / 输出：** closed 十键 → frozen 同十键或 `{status:"error", code:"PATCH_INVALID"}`。`kind` 为 `"file"` / `"absent-leaf"`。

**稳定错误：** `PATCH_INVALID`。禁止发明 `PATCH_SPAR_INVALID`。

**Mock：** focused `FX-ITEM-13-047`。不要冻 13-004 / 12-005。不要占用 `FX-ITEM-13-005`。

**版本：** `1`。HELD wrap / TREAD wrap / `004-C` / `005-E` / 标 004 ready 为 breaking。

## 7. 验收

至少：legal-min 十键 `kind=file` → ok 且冻结；缺 `proposalRef` 非法；extra `checkpointId` 非法；TREAD 九键非法；HATCH 十键非法；CLEAT 十一键非法；WALK 五键非法；`kind=directory` 非法；`proposalRef.revision=2` 非法；proposalRef id 不以 `proposal:` 开头非法；源码不得含 `assert_held_write_path` / `validateWritePathInputV1` / `validateExactRef` / `sha256Digest` / `host/` / `new Date`。同输入两次相等。`relativeSegments=["."]` 非法。两枚 fingerprint 允许不相等。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-13/p0/held-write-path-input.test.ts
node scripts/check-architecture.mjs --verify-only
```

**执行结果：** focused vitest 12/12；`ARCHITECTURE_VALID`。Vitest ESM native-config warning 已出现且测试通过。未跑 OBS-M2/M3、cargo、crates rustfmt。`validateHeldWritePathInputV1` 闭集十键 leftover 钉（TREAD 九键 + `proposalRef`）；`kind` 仅 `file|absent-leaf`；`idempotencyKey` Host safe-ASCII；`proposalRef.revision` leftover 钉 `1`。缺 `proposalRef` / extra `checkpointId` / TREAD 九键 / HATCH 十键 / CLEAT 十一键 / WALK 五键 / `kind=directory` / `proposalRef.revision=2` / proposalRef id 不以 `proposal:` 开头 / `relativeSegments=["."]` 均 `PATCH_INVALID`。同输入两次相等。两枚 fingerprint 允许不相等。源码无 `assert_held_write_path` / `validateWritePathInputV1` / `validateExactRef` / `sha256Digest` / `host/` / `new Date` / `PATCH_SPAR_INVALID`。fixture `FX-ITEM-13-047`。未占用 `FX-ITEM-13-005` 与 `FX-ITEM-13-001`～`046`。13-004 / 12-005 整页仍 blocked。未写 ACCEPT。

### Definition of Done

- [x] 十键 HELD 输入信封；零 I/O
- [x] 不是 HELD wrap / TREAD wrap / `004-C` / `005-E`
- [x] 13-004 / 12-005 整页仍 blocked
- [ ] review Blocker/P1=0

## 9. 开工顺序

页首已 `ready / done`。**不得**写 ACCEPT。13-004 整页保持 `incomplete/blocked`。
