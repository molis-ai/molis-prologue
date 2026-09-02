# WO-ITEM-05-002-C Compiled JSON schema instance validator

> 这是本 Work Order 的唯一开工入口。消费已 accepted `validateJsonValueV1` / `compileContractDefinitionV1` / `validateCompiledJsonSchemaOutputV1`。不得复制 keyword engine，不得改 `WO-ITEM-05-007`，不得改已 accepted 002 / 002-A / 002-B 正文。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-05` / `ACT-ITEM-05-002-C` |
| Design anchor / revision | `compiled-schema-instance-validator-v1` / `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| Contract / Behavior | `CTR-ITEM-05-015` / `BEH-ITEM-05-002`、`BEH-ITEM-05-016` |
| 前置 | `WO-ITEM-05-002` `done/accepted`；`WO-ITEM-05-002-A` `done/accepted`；`WO-ITEM-05-002-B` `done/accepted` |
| 直接消费者 | ITEM-27 Application（`WO-ITEM-27-003` / `BLOCK-27-003-04`）。关闭该 blocker 须等本 WO `accepted` |
| 迁移分类 | `适配复用`；不复制 keyword engine；vendor copy=`0` |

**最终验收：`ACCEPT`。** focused 3/3；002/002-B regression 16/16；allowlist tsc 0。fresh review Blocker/P1=`0/0`。无 keyword engine / Admin / 007。ITEM-27 现可关 `BLOCK-27-003-04`；003 仍 blocked on factory/codec。

## 0. Blockers

| Blocker | 状态 | 事实 |
|---|---|---|
| `BLOCK-05-002-C-01` 直接前置 | **closed** | `validateJsonValueV1` 吃 `CompiledContractDefinitionV1`。`validateCompiledJsonSchemaOutputV1` 只复验 compiled output |
| `BLOCK-05-002-C-02` surface / limits | **closed** | 本页冻结函数名、wrapper keys、caller `ContractLimitsV1`、ephemeral id/direction、context throw 分界 |
| `BLOCK-05-002-C-03` 文件 owner | **closed** | 唯一生产文件 `packages/sdk/src/function/domain/compiled-schema-validation.ts` |
| `BLOCK-05-002-C-04` fixture | **closed** | `FX-ITEM-05-018` 8 个 caseId。只抄 FX-001 / FX-017 |
| `BLOCK-05-002-C-05` ITEM-05 Contract | **closed** | `CTR-ITEM-05-015` 已写入 `contract.md`。不改 007 |
| `BLOCK-05-002-C-06` WO-007 / Admin / callback | **out of scope** | 不改 007。零 Admin 行。零 semantic validator |

## 当前结论

**可以开始开发。** ITEM-27 需要的「对 `CompiledJsonSchemaV1` 校验 instance」ITEM-05 owner 已冻完。

## 1. 功能与目标

交付 ITEM-05 唯一的 compiled-schema instance validator：调用方持有声称的 `CompiledJsonSchemaV1`、一份 in-memory `unknown` value、一份已 accepted `ContractLimitsV1`，同步得到与 `validateJsonValueV1` 同形的 valid/invalid result。

明确非目标：不解释第二套 keyword；不改 `validateJsonValueV1` 签名；不把 seam 放进 kernel；不新增 package/API Report；不实现 AppData CRUD。

## 2. 必要背景与系统边界

| Source | 只消费 |
|---|---|
| `function/domain/schema-validation.ts#validateJsonValueV1` | 唯一 keyword engine |
| `function/domain/contract.ts#compileContractDefinitionV1` | 构造 ephemeral Contract |
| `kernel/compiled-schema.ts#validateCompiledJsonSchemaOutputV1` | compiled provenance |
| `kernel/contract-schema.ts` | `CompiledJsonSchemaV1` type-only |

跨域先例：已 accepted `collection-registry-service.ts` 已 import Function Domain compiler。本 seam 同类。

## 3. 架构位置与调用链

```text
ITEM-27 Application（WO-003，本 WO 不实现）
→ validateJsonValueAgainstCompiledSchemaV1
   ├─ validateCompiledJsonSchemaOutputV1
   ├─ compileContractDefinitionV1(ephemeral, 零 Admin)
   └─ validateJsonValueV1
```

## 4. 技术逻辑

1. closed-read wrapper：ordinary plain object；keys 恰好 `value, schema, limits`。先缺必填，再 extra。不 walk value graph。
2. `validateCompiledJsonSchemaOutputV1(schema)`。invalid → throw `VALUE_VALIDATION_CONTEXT_INVALID`，path = provenance.path==="" ? "/schema" : "/schema"+path。
3. `compileContractDefinitionV1({ contractId:"prologue.compiled-schema.instance.v1", direction:"input", schemaDialect, schema, limits })`。throw → `VALUE_VALIDATION_CONTEXT_INVALID` `"/schema"`。
4. fingerprint 不等 → `VALUE_VALIDATION_CONTEXT_MISMATCH` `"/schema/schemaFingerprint"`。
5. `return validateJsonValueV1({ value, contract: compiled })`。

`limits` 由 caller 传入；本 seam 不默认、不 clamp。

## 5. Contract

见 `CTR-ITEM-05-015`。

## 6. 行为与边界

唯一 write allowlist：

```text
packages/sdk/src/function/domain/compiled-schema-validation.ts
packages/sdk/test/item-05/compiled-schema-validation.test.ts
packages/sdk/test/fixtures/item-05/compiled-schema-instance-v1.json
```

`FX-ITEM-05-018` root exact `schemaVersion,fixtureId,cases` = `1`、`FX-ITEM-05-018`。8 行：`valid-scalar-null`、`invalid-scalar-null-type`、`valid-object-closed`、`invalid-object-closed-additional`、`throw-wrapper-extra`、`throw-schema-wrapper-extra`、`throw-schema-fingerprint-tamper`、`throw-limits-invalid`。schema / limits / value 只抄 FX-017 / FX-001。result 行用独立 oracle（candidate import 前）：provenance → ephemeral compile → `validateJsonValueV1`。throw 行断言 context code/path。禁止 caseId 分派。

## 7. 验收

`cwd=/Users/yijunwang/code/prologue`，exit `0`：

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","--pool=forks","--maxWorkers=1","packages/sdk/test/item-05/compiled-schema-validation.test.ts"]
```

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","--pool=forks","--maxWorkers=1","packages/sdk/test/item-05/schema-validation.test.ts","packages/sdk/test/item-05/compiled-schema.test.ts"]
```

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--strict","--exactOptionalPropertyTypes","--module","NodeNext","--moduleResolution","NodeNext","--target","ES2024","packages/sdk/src/function/domain/compiled-schema-validation.ts","packages/sdk/test/item-05/compiled-schema-validation.test.ts"]
```

## 8. 失败与恢复

无 I/O。return 前 crash 无事实。context throw 无 partial value。必须改 002 / kernel import / 007 时停止并回 CTR-015 review。

## 9. 开工顺序

1. 核对前置与三路径不存在。
2. 先写 FX-018 与 oracle，使缺席函数的 focused test 红灯。
3. 实现 wrapper → provenance → compile → fingerprint → `validateJsonValueV1`。
4. 跑 focused + 002/002-B regression + tsc。
5. fresh review Blocker/P1=0 后，ITEM-27 才可关 `BLOCK-27-003-04`。
