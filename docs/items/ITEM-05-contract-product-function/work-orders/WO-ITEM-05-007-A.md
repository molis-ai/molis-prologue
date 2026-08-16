# WO-ITEM-05-007-A Prepare-key domain（§4.3 预像，无 prepare / Host）

> 本页是 ACT-ITEM-05-007 的 **007-A** 唯一开工入口。实现者只读本页、CTR-ITEM-05-018、以及 007 §4.3 已写死的 prepare-key / derived-id 预像。不得从 007 整页 prepare、Port、FX-015 或 Host 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-007` 切片 `05-007-A` / `CTR-ITEM-05-018` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | 纯 Domain `digestProductFunctionPrepareKeyV1`：闭集 `{ ownerNamespaceDigest, idempotencyKey }` → prepare-key digest 与三个 derived id。**不覆盖** prepare service、Port、007 整页 |
| 已完成前置 | `WO-ITEM-05-001`～`006` / `006-D` / `002-A` `done/accepted`。本刀不调用 prepare，也不改 `product-function.ts` |
| 直接后继 | 007 整页仍 blocked。不得把它标 ready。不得占用 `FX-ITEM-05-015` |
| 迁移分类 | `全新实现` 已冻结预像；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 007 §4.3 prepare-key / derived-id 预像 | **closed**（本页按已写死 tag/FRAME/SHA 收口） |
| `02` prepare service / five Ports / `FX-ITEM-05-015` | **out of scope**（007） |
| `03` ITEM-04 Operation / `preparation_input` / 012 Host | **out of scope** |
| `04` 05-007 / 10-002 / 08-004 / 07-009 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 7/7；006-D 回归 8/8；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 整页仍 `incomplete/blocked`。`FX-ITEM-05-015` 未占用。

**已完成。** 不得实现 prepare / Ports / Host。不得把 007 整页标 ready。形状 / 非法 digest / 非法 key / extra-key 只发 `FUNCTION_PREPARE_INPUT_INVALID`。

## 1. 功能与目标

给 Product Function prepare 一条同步 Domain 预像：closed `{ ownerNamespaceDigest, idempotencyKey }` → 冻结 `{ prepareKeyDigest, operationId, attemptId, inputResourceId }` 或稳定错误。不读 Host，不读 Date，不算 definition digest。

007 §4.3 已写死：

- `UTF8` 无 BOM
- `FRAME` = 4-byte unsigned big-endian length + bytes
- `SHA256` 只调用 accepted `sha256Digest`
- `digestHex` = `sha256:` 后 64 lowercase hex
- `prepareKeyDigest = SHA256(UTF8("prologue-product-function-prepare-key-v1\0") \|\| FRAME(UTF8(ownerNamespaceDigest)) \|\| FRAME(UTF8(rawIdempotencyKey)))`
- `operationId = "pfop:" + digestHex(prepareKeyDigest)`
- `attemptId = "pfat:" + digestHex(SHA256(UTF8("prologue-product-function-prepare-attempt-v1\0") \|\| FRAME(UTF8(prepareKeyDigest))))`
- `inputResourceId = "pfin:" + digestHex(SHA256(UTF8("prologue-product-function-prepared-input-id-v1\0") \|\| FRAME(UTF8(prepareKeyDigest))))`
- `ownerNamespaceDigest` 已是 `sha256:` + 64 lowercase hex（本刀不调用 `deriveOwnerNamespaceDigest`）
- `idempotencyKey` exact safe ASCII UTF-8 `1..256`、regex `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`，不 trim/default

extra-key / 缺字段 / 非法 digest / 非法 key / 禁止键 `functionRef` / `sessionRef` / `input` / `modelOverride` / `fingerprint` / `callback` / `execute` / `operationId` / `attemptId` → `FUNCTION_PREPARE_INPUT_INVALID`。

成功递归 freeze。不发明 `FUNCTION_PREPARE_KEY_INVALID`。不占用 `FX-ITEM-05-015`。

### 1.1 非目标

007 prepare / Ports / FX-015；004 Operation；`preparation_input` Resource；command/subkey/deadline/binding 其余预像。

## 2. 必要背景与系统边界

007 整页仍被 04 Operation stage、04 `preparation_input`、03 resolution、06 freeze composition 挡住。§4.3 前三个预像只依赖 kernel SHA 与已写死 FRAME，是最近可解的外国前置纠偏切片。

ITEM-05 独占 `packages/sdk/src/function/**` 与 `packages/sdk/test/item-05/**`。本刀产品代码只落在该 allowlist。新文件不占用 007 五文件 allowlist 里的 `prepared-function.ts`。

## 3. 架构位置与调用链

```text
digestProductFunctionPrepareKeyV1({ ownerNamespaceDigest, idempotencyKey })
→ closed decode
→ FRAME + sha256Digest
→ frozen ids 或 FUNCTION_PREPARE_INPUT_INVALID
```

无 I/O、无 Promise、无 `Date`。不 import `product-function.ts` / `function-admin.ts` / application / Host。

### 3.1 只读 accepted source

007 §4.3；`packages/sdk/src/kernel/sha256.ts#sha256Digest`。禁止发明新 tag / 新码。禁止占用 `FX-ITEM-05-001`～`020`（含 `015`）。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-A.md
packages/sdk/src/function/domain/prepare-key.ts
packages/sdk/test/fixtures/item-05/prepare-key.v1.json
packages/sdk/test/item-05/prepare-key.test.ts
```

禁止改 007 整页页首为 ready；禁止改 `product-function.ts` / 006-D 产品文件。

root 闭集：`ownerNamespaceDigest`、`idempotencyKey`。

## 5. Contract

### CTR-ITEM-05-018

**Surface：** `packages/sdk/src/function/domain/prepare-key.ts#digestProductFunctionPrepareKeyV1`。无 public export。

**输入 / 输出：** closed `{ ownerNamespaceDigest, idempotencyKey }` → frozen `{ prepareKeyDigest, operationId, attemptId, inputResourceId }` 或 `{ status:"error", code }`。

**稳定错误：** `FUNCTION_PREPARE_INPUT_INVALID`。本切片不发 Host 码。

**Mock / 消费方：** focused `FX-ITEM-05-021`。后继 007 prepare。Memory ≠ Host。

**版本：** `1`。把 prepare / Ports / 007 整页放进本切片，或把 007 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock。无 `Date`。不写 persist。不实现 prepare。

## 7. 验收

`prepare-key.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-05-021",contractVersion:1,cases:[...]}`。至少：一组独立 oracle 合法三 id、非法 digest、非法 key、extra-key。expected digest 必须是 fixture 字面量，不得由 candidate 生成。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/prepare-key.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/retry-override.test.ts
git diff --check -- packages/sdk/src/function/domain/prepare-key.ts packages/sdk/test/fixtures/item-05/prepare-key.v1.json packages/sdk/test/item-05/prepare-key.test.ts
```

DoD：仅本切片；prepare / Host=0；007 整页仍 blocked；`FX-ITEM-05-015` 未占用；review Blocker/P1=0。

## 8. 失败与恢复

需要 prepare / Host / Operation，或把 007 整页标 ready，或占用 `FX-ITEM-05-015` 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 007 整页页首。
