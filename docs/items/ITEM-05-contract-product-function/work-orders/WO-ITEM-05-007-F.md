# WO-ITEM-05-007-F Prepare-failure fingerprint domain（§4.7 预像，无 prepare / Host）

> 本页是 ACT-ITEM-05-007 的 **007-F** 唯一开工入口。实现者只读本页、CTR-ITEM-05-023、以及 007 §4.7 已写死的 `failureFingerprint` 预像。不得从 007 整页 prepare、错误映射表、FX-015 或 Host 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-007` 切片 `05-007-F` / `CTR-ITEM-05-023` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | 纯 Domain `digestProductFunctionPrepareFailureV1`：必选闭集 `{ operationRef, attemptRef, currentStage, publicTerminalCode }` + 可选 `safeCauseDigest`。**不覆盖** 错误映射、Port、007 整页、`preparedCoreBytes` |
| 已完成前置 | `WO-ITEM-05-007-E` `done/accepted`。本刀不改它的产品文件 |
| 直接后继 | 007 整页仍 blocked。不得把它标 ready。不得占用 `FX-ITEM-05-015` |
| 迁移分类 | `全新实现` 已冻结预像；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 007 §4.7 `failureFingerprint` 预像 | **closed**（本页按已写死 tag/FRAME/SHA/stage/code/EMPTY 收口） |
| `02` ExactRef bytes | **closed**（007-B accepted） |
| `03` 错误码映射 / prepare / Ports / `FX-ITEM-05-015` | **out of scope** |
| `04` `preparedCoreBytes` / binding | **out of scope** |
| `05` 05-007 / 10-002 / 08-004 / 07-009 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 6/6；007-E 回归 6/6；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 整页仍 `incomplete/blocked`。`FX-ITEM-05-015` 未占用。

**已完成。** 不得实现错误映射 / Ports / Host。不得把 007 整页标 ready。非法输入只发 `FUNCTION_PREPARE_INPUT_INVALID`。源码不得出现 `ADMIN_INPUT_INVALID`。

## 1. 功能与目标

给 prepare failure 一条同步 Domain 预像：closed 四键 + 可选 digest → 冻结 `{ failureFingerprint }` 或稳定错误。

007 §4.7 已写死：

- `failureFingerprint = SHA256(UTF8("prologue-product-function-prepare-failure-v1\0") || FRAME(canonicalExactRefBytes(operationRef,"operation")) || FRAME(canonicalExactRefBytes(attemptRef,"attempt")) || FRAME(UTF8(currentStage)) || FRAME(UTF8(publicTerminalCode)) || FRAME(safeCauseDigest ? UTF8(safeCauseDigest) : EMPTY))`
- `EMPTY` = 零长度 bytes；缺省 `safeCauseDigest` 时 FRAME 长度为 0。不是 literal `null` / `undefined`
- `UTF8` 无 BOM；`FRAME` = 4-byte unsigned big-endian length + bytes；SHA 只调用 `sha256Digest`
- `currentStage ∈ operation_prepared | function_frozen | contracts_frozen | input_persisted | model_resolved | ready`
- `publicTerminalCode ∈ FUNCTION_REVISION_UNAVAILABLE | FUNCTION_NOT_EXECUTABLE | MODEL_RESOLUTION_FAILED | FUNCTION_TIMEOUT | FUNCTION_CANCELLED | FUNCTION_PREPARE_UNAVAILABLE | RECONCILIATION_REQUIRED`
- `safeCauseDigest` 若出现必须是 `sha256:` + 64 lowercase hex
- `canonicalExactRefBytes` throw 映射为本页码，源码字符串不得出现 `ADMIN_INPUT_INVALID`

未知 stage / 未知 code / extra-key / 缺必选 / 非法 ref / 非法 digest / 禁止键 `callback` / `execute` / `input` / `fingerprint` / `cause` → `FUNCTION_PREPARE_INPUT_INVALID`。

成功递归 freeze。不占用 `FX-ITEM-05-015`。不实现错误映射表。

### 1.1 非目标

007 prepare / Ports；错误映射；`preparedCoreBytes`；007-A～E 产品文件。

## 2. 必要背景与系统边界

007 整页仍 blocked。§4.7 failure 预像只依赖已验收 ExactRef/SHA 与已写死 stage/code/EMPTY，是 007-E 之后最近可解切片。`preparedCoreBytes` 仍等 descriptor encoder。

ITEM-05 独占 `packages/sdk/src/function/**` 与 `packages/sdk/test/item-05/**`。

## 3. 架构位置与调用链

```text
digestProductFunctionPrepareFailureV1({ operationRef, attemptRef, currentStage, publicTerminalCode, safeCauseDigest? })
→ closed decode
→ ExactRef bytes + stage/code 闸 + 可选 digest 或 EMPTY
→ FRAME + sha256Digest
→ frozen { failureFingerprint } 或 FUNCTION_PREPARE_INPUT_INVALID
```

无 I/O、无 Promise、无 `Date`。不 import `prepare-input-receipt.ts` / application / Host。

### 3.1 只读 accepted source

007 §4.7；`canonicalExactRefBytes`；`sha256Digest`。禁止发明新 tag / 新码。禁止占用 `FX-ITEM-05-001`～`025`（含 `015`）。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/plan.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-F.md
packages/sdk/src/function/domain/prepare-failure.ts
packages/sdk/test/fixtures/item-05/prepare-failure.v1.json
packages/sdk/test/item-05/prepare-failure.test.ts
```

禁止改 007 整页页首为 ready；禁止改 007-A～E 产品文件。

必选闭集：`operationRef`、`attemptRef`、`currentStage`、`publicTerminalCode`。可选键仅 `safeCauseDigest`。

## 5. Contract

### CTR-ITEM-05-023

**Surface：** `packages/sdk/src/function/domain/prepare-failure.ts#digestProductFunctionPrepareFailureV1`。无 public export。

**输入 / 输出：** closed 四键 + 可选 `safeCauseDigest` → frozen `{ failureFingerprint }` 或 `{ status:"error", code }`。

**稳定错误：** `FUNCTION_PREPARE_INPUT_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-05-026`。后继 007 prepare。

**版本：** `1`。prepare / 错误映射 / 007 整页进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock。无 `Date`。

## 7. 验收

`prepare-failure.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-05-026",contractVersion:1,cases:[...]}`。至少：一组独立 oracle 合法（无 cause）、未知 stage 非法、extra-key。expected digest 必须是 fixture 字面量。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/prepare-failure.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/prepare-input-receipt.test.ts
git diff --check -- packages/sdk/src/function/domain/prepare-failure.ts packages/sdk/test/fixtures/item-05/prepare-failure.v1.json packages/sdk/test/item-05/prepare-failure.test.ts
```

DoD：仅本切片；007 整页仍 blocked；`FX-ITEM-05-015` 未占用；review Blocker/P1=0。

## 8. 失败与恢复

需要 prepare / 错误映射，或把 007 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 007 整页页首。
