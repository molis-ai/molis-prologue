# WO-ITEM-05-007-C Prepare-subkey domain（§4.3 预像，无 prepare / Host）

> 本页是 ACT-ITEM-05-007 的 **007-C** 唯一开工入口。实现者只读本页、CTR-ITEM-05-020、以及 007 §4.3 已写死的 `subkey(label)` 预像。不得从 007 整页 prepare、Port、FX-015 或 Host 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-007` 切片 `05-007-C` / `CTR-ITEM-05-020` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | 纯 Domain `digestProductFunctionPrepareSubkeyV1`：闭集 `{ prepareKeyDigest, label }`。**不覆盖** prepare service、Port、007 整页 |
| 已完成前置 | `WO-ITEM-05-007-A` / `007-B` `done/accepted`。本刀不改它们的产品文件 |
| 直接后继 | 007 整页仍 blocked。不得把它标 ready。不得占用 `FX-ITEM-05-015` |
| 迁移分类 | `全新实现` 已冻结预像；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 007 §4.3 `subkey(label)` 预像 | **closed**（本页按已写死 tag/FRAME/SHA/11 label 收口） |
| `02` prepare / Ports / `FX-ITEM-05-015` | **out of scope** |
| `03` Clock / deadline 整数编码 | **out of scope** |
| `04` 05-007 / 10-002 / 08-004 / 07-009 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 6/6；007-B 回归 7/7；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 整页仍 `incomplete/blocked`。`FX-ITEM-05-015` 未占用。

**已完成。** 不得实现 prepare / Ports / Host。不得把 007 整页标 ready。未知 label / extra-key 只发 `FUNCTION_PREPARE_INPUT_INVALID`。

## 1. 功能与目标

给 prepare stage subkey 一条同步 Domain 预像：closed `{ prepareKeyDigest, label }` → 冻结 `{ subkey }` 或稳定错误。

007 §4.3 已写死：

- `label ∈ operation | function | contracts | input | model | stage-function | stage-contracts | stage-input | stage-model | finalize | fail`
- `subkey(label) = "pfp:" + label + ":" + digestHex(SHA256(UTF8("prologue-product-function-prepare-subkey-v1\0") \|\| FRAME(UTF8(prepareKeyDigest)) \|\| FRAME(UTF8(label))))`
- `UTF8` 无 BOM；`FRAME` = 4-byte unsigned big-endian length + bytes；SHA 只调用 `sha256Digest`
- `digestHex` = `sha256:` 后 64 lowercase hex
- `prepareKeyDigest` 已是 `sha256:` + 64 lowercase hex（本刀不重算 007-A）

未知 label / extra-key / 缺字段 / 非法 digest / 禁止键 `idempotencyKey` / `fingerprint` / `callback` / `execute` / `sessionRef` / `functionRef` → `FUNCTION_PREPARE_INPUT_INVALID`。

成功递归 freeze。不占用 `FX-ITEM-05-015`。

### 1.1 非目标

007 prepare / Ports；deadline 预像；007-A/B 产品文件。

## 2. 必要背景与系统边界

007 整页仍 blocked。§4.3 subkey 只依赖已写死 11 label 与 kernel SHA，是 007-B 之后最近可解切片。

ITEM-05 独占 `packages/sdk/src/function/**` 与 `packages/sdk/test/item-05/**`。

## 3. 架构位置与调用链

```text
digestProductFunctionPrepareSubkeyV1({ prepareKeyDigest, label })
→ closed decode
→ FRAME + sha256Digest
→ frozen { subkey } 或 FUNCTION_PREPARE_INPUT_INVALID
```

无 I/O、无 Promise、无 `Date`。不 import `prepare-key.ts` / `prepare-command.ts` / application / Host。

### 3.1 只读 accepted source

007 §4.3；`sha256Digest`。禁止发明新 tag / 新码。禁止占用 `FX-ITEM-05-001`～`022`（含 `015`）。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-C.md
packages/sdk/src/function/domain/prepare-subkey.ts
packages/sdk/test/fixtures/item-05/prepare-subkey.v1.json
packages/sdk/test/item-05/prepare-subkey.test.ts
```

禁止改 007 整页页首为 ready；禁止改 007-A/B 产品文件。

root 闭集：`prepareKeyDigest`、`label`。

## 5. Contract

### CTR-ITEM-05-020

**Surface：** `packages/sdk/src/function/domain/prepare-subkey.ts#digestProductFunctionPrepareSubkeyV1`。无 public export。

**输入 / 输出：** closed `{ prepareKeyDigest, label }` → frozen `{ subkey }` 或 `{ status:"error", code }`。

**稳定错误：** `FUNCTION_PREPARE_INPUT_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-05-023`。后继 007 prepare。

**版本：** `1`。prepare / 007 整页进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock。无 `Date`。

## 7. 验收

`prepare-subkey.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-05-023",contractVersion:1,cases:[...]}`。至少：`operation` 合法独立 oracle、未知 label 非法、extra-key。expected 必须是 fixture 字面量。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/prepare-subkey.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/prepare-command.test.ts
git diff --check -- packages/sdk/src/function/domain/prepare-subkey.ts packages/sdk/test/fixtures/item-05/prepare-subkey.v1.json packages/sdk/test/item-05/prepare-subkey.test.ts
```

DoD：仅本切片；007 整页仍 blocked；`FX-ITEM-05-015` 未占用；review Blocker/P1=0。

## 8. 失败与恢复

需要 prepare / Host，或把 007 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 007 整页页首。
