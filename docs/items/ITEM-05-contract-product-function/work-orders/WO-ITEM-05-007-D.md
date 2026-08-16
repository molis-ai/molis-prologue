# WO-ITEM-05-007-D Prepare-deadline domain（§4.3 预像，无 prepare / Host）

> 本页是 ACT-ITEM-05-007 的 **007-D** 唯一开工入口。实现者只读本页、CTR-ITEM-05-021、007 §4.3 已写死的 `operationDeadlineDigest` 预像，以及已验收 `canonicalSafeIntegerDecimalBytes`。不得从 007 整页 prepare、Port、FX-015 或 Host Clock 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-007` 切片 `05-007-D` / `CTR-ITEM-05-021` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | 纯 Domain `digestProductFunctionPrepareDeadlineV1`：闭集 `{ operationId, attemptId, startedAtMonotonicMs, expiresAtMonotonicMs, clockFingerprint }`。**不覆盖** prepare service、Port、007 整页、Clock sample、`operationTotalMs` |
| 已完成前置 | `WO-ITEM-05-007-C` / `WO-ITEM-02-017` `done/accepted`。本刀不改它们的产品文件 |
| 直接后继 | 05 装配 `DeadlineV1` 须等 [`WO-ITEM-04-004-Y`](../../ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-Y.md) 交出 Clock 三元组。`deadlineDigest` = 本页 `operationDeadlineDigest`。`callContext.signal` 仍不进预像。007 整页仍 blocked。不得把它标 ready。不得占用 `FX-ITEM-05-015` |
| 迁移分类 | `全新实现` 已冻结预像；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 007 §4.3 `operationDeadlineDigest` 预像 | **closed**（本页按已写死 tag/FRAME/SHA + accepted 整数 bytes 收口） |
| `02` kernel `canonicalSafeIntegerDecimalBytes` | **closed**（`WO-ITEM-02-017` `done/accepted`） |
| `03` prepare / Ports / `FX-ITEM-05-015` | **out of scope** |
| `04` Host Clock sample / `operationTotalMs` Application 不变量 | **out of scope** |
| `05` 05-007 / 10-002 / 08-004 / 07-009 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 6/6；007-C 回归 6/6；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 整页仍 `incomplete/blocked`。`FX-ITEM-05-015` 未占用。

**已完成。** 不得实现 prepare / Ports / Host Clock。不得把 007 整页标 ready。非法输入只发 `FUNCTION_PREPARE_INPUT_INVALID`。

## 1. 功能与目标

给 prepare deadline 一条同步 Domain 预像：closed `{ operationId, attemptId, startedAtMonotonicMs, expiresAtMonotonicMs, clockFingerprint }` → 冻结 `{ operationDeadlineDigest }` 或稳定错误。

007 §4.3 已写死：

- `operationDeadlineDigest = SHA256(UTF8("prologue-product-function-operation-deadline-v1\0") || FRAME(UTF8(operationId)) || FRAME(UTF8(attemptId)) || FRAME(canonicalSafeIntegerDecimalBytes(startedAtMonotonicMs)) || FRAME(canonicalSafeIntegerDecimalBytes(expiresAtMonotonicMs)) || FRAME(UTF8(clockFingerprint)))`
- `UTF8` 无 BOM；`FRAME` = 4-byte unsigned big-endian length + bytes；SHA 只调用 `sha256Digest`
- `digestHex` 不进入本输出；成功字段是完整 `sha256:` + 64 lowercase hex
- 两数必须是 `0..9007199254740991` 整数；本刀只调用 accepted `canonicalSafeIntegerDecimalBytes`，`undefined` → `FUNCTION_PREPARE_INPUT_INVALID`
- `operationId` / `attemptId` 服从 007 已写死 derived-key：`^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$` 且 UTF-8 `1..256`
- `clockFingerprint` 服从已验收 kernel Clock：`^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$` 且 UTF-8 `1..256`。禁止发明 `sha256:` 指纹算法
- `expiresAtMonotonicMs >= startedAtMonotonicMs`。不把 `operationTotalMs` 放进闭集或预像（Application / Clock 不变量）

extra-key / 缺字段 / 非法 id / 非法 fingerprint / 整数 helper `undefined` / `expires < started` / 禁止键 `operationTotalMs` / `fingerprint` / `callback` / `execute` / `sessionRef` / `functionRef` / `Date` → `FUNCTION_PREPARE_INPUT_INVALID`。

成功递归 freeze。不占用 `FX-ITEM-05-015`。

### 1.1 非目标

007 prepare / Ports；Clock sample；`operationTotalMs` 编码；007-A/B/C 产品文件；`preparedCoreBytes` / binding digest。

## 2. 必要背景与系统边界

007 整页仍 blocked。§4.3 deadline 只依赖已写死 FRAME/SHA、007 derived-key、accepted Clock fingerprint 字面规则，以及 02-017 整数 bytes，是 007-C 之后最近可解切片。

ITEM-05 独占 `packages/sdk/src/function/**` 与 `packages/sdk/test/item-05/**`。kernel helper 只读 import，不得改 `canonical-integer.ts`。

## 3. 架构位置与调用链

```text
digestProductFunctionPrepareDeadlineV1({ operationId, attemptId, startedAtMonotonicMs, expiresAtMonotonicMs, clockFingerprint })
→ closed decode
→ canonicalSafeIntegerDecimalBytes(started/expires)
→ FRAME + sha256Digest
→ frozen { operationDeadlineDigest } 或 FUNCTION_PREPARE_INPUT_INVALID
```

无 I/O、无 Promise、无 `Date`。不 import `prepare-key.ts` / `prepare-command.ts` / `prepare-subkey.ts` / `clock.ts` / application / Host。

### 3.1 只读 accepted source

007 §4.3；`sha256Digest`；`canonicalSafeIntegerDecimalBytes`；kernel `clock.ts` fingerprint 字面。禁止发明新 tag / 新码。禁止占用 `FX-ITEM-05-001`～`023`（含 `015`）。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/plan.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-D.md
packages/sdk/src/function/domain/prepare-deadline.ts
packages/sdk/test/fixtures/item-05/prepare-deadline.v1.json
packages/sdk/test/item-05/prepare-deadline.test.ts
```

禁止改 007 整页页首为 ready；禁止改 007-A/B/C 产品文件；禁止改 `canonical-integer.ts`。

root 闭集：`operationId`、`attemptId`、`startedAtMonotonicMs`、`expiresAtMonotonicMs`、`clockFingerprint`。

## 5. Contract

### CTR-ITEM-05-021

**Surface：** `packages/sdk/src/function/domain/prepare-deadline.ts#digestProductFunctionPrepareDeadlineV1`。无 public export。

**输入 / 输出：** closed 五键 → frozen `{ operationDeadlineDigest }` 或 `{ status:"error", code }`。

**稳定错误：** `FUNCTION_PREPARE_INPUT_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-05-024`。后继 007 prepare。

**版本：** `1`。prepare / 007 整页 / `operationTotalMs` 进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host。无 `Date`。不读 Clock Port。`-0` 由整数 helper 拒绝，放 focused test。

## 7. 验收

`prepare-deadline.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-05-024",contractVersion:1,cases:[...]}`。至少：一组独立 oracle 合法、非法 started、extra-key（`operationTotalMs`）。expected digest 必须是 fixture 字面量，不得由 candidate 生成。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/prepare-deadline.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/prepare-subkey.test.ts
git diff --check -- packages/sdk/src/function/domain/prepare-deadline.ts packages/sdk/test/fixtures/item-05/prepare-deadline.v1.json packages/sdk/test/item-05/prepare-deadline.test.ts
```

DoD：仅本切片；007 整页仍 blocked；`FX-ITEM-05-015` 未占用；review Blocker/P1=0。

## 8. 失败与恢复

需要 prepare / Host Clock，或把 007 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 007 整页页首。
