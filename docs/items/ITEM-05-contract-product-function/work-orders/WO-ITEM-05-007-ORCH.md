# WO-ITEM-05-007-ORCH Product Function prepare 编排（error mapping + 组合控制序）

> 本页是 ACT-ITEM-05-007 的 **007-ORCH** 唯一开工入口。实现者只读本页、CTR-ITEM-05-070、已验收 007-G/H/M/N/P/Q/R/S/T。这是一份可独立观察的编排切片，不是单函数微 WO。不得把 007 / 008 / 013 整页标 ready，不得占用 `FX-ITEM-05-015`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-007` 切片 `05-007-ORCH` / `CTR-ITEM-05-070` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Domain `mapProductFunctionPrepareSourceErrorV1` + Application `createProductFunctionPrepare`：注入已有 05 Ports，按 007 §4.5 跑 begin→freeze/stage→write/stage→model/stage→finalize→inspect；Port `{code}` 经闭集映射成 public error。**不覆盖** public facade、FX-015、callContext、007 整页 |
| 已完成前置 | `WO-ITEM-05-007-G` / `007-H` / `007-M` / `007-N` / `007-P` / `007-Q` / `007-R` / `007-S` / `007-T` `done/accepted` |
| 直接后继 | 独立切片 [`WO-ITEM-05-007-TERM`](./WO-ITEM-05-007-TERM.md) 补 begin 后 fail。007 / 008 / 013 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 已有 05 Ports + 007-M 政策表；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 007-G/H/N/P/Q/R/S/T Ports | **closed**（本页只组合一次） |
| `02` 007-M public 政策表 | **closed**（映射后只调一次） |
| `03` §5.3 source 字面 | **closed**（本页冻已出现的 Port code，不发明新算法） |
| `04` public facade / FX-015 / 007 整页 | **out of scope** |

## 1. 功能与目标

调用方给一组已校验的 prepare 键和注入 Ports，得到：

- 成功：`{ status:"ok", value: inspect }`，`inspect.stage==="ready"` 且带两 digest
- 失败：`{ status:"error", error:{ code, retry, recovery } }`，enumerable 只这三键
- extra-key / 缺字段：映射前就停，所有 Port call=0
- 同一 Store 重建后 `inspect` 与成功值 byte-equivalent

### 1.1 非目标

007 整页 public `prepare`；FX-015；callContext；metadata.getFunction；WO-002 现场校验；fail-on-error CAS；008 run。

## 2. 必要背景与系统边界

ITEM-05 独占 `packages/sdk/src/function/**` 与 `packages/sdk/test/item-05/**`。只组合已验收 05 Ports。不 import `session/application`、`adapters`、`freeze-service` 值。无 `Date`。

## 3. 架构位置与调用链

```text
createProductFunctionPrepare({ operation, functionFreeze, contractFreeze, inputResourceWrite, modelResolve, capabilityContextDigest })
prepare(闭集键)
→ begin → freezeFunction → recordStage
→ freezeContracts → recordStage
→ writePreparedInput → recordStage
→ resolveModel → recordStage
→ finalizeBinding → inspect
→ 成功 frozen inspect；catch {code} → mapSource → 007-M
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-ORCH.md
packages/sdk/src/function/domain/prepare-source-error.ts
packages/sdk/src/function/application/prepare-product-function.ts
packages/sdk/test/fixtures/item-05/prepare-source-error.v1.json
packages/sdk/test/item-05/prepare-source-error.test.ts
packages/sdk/test/item-05/prepare-product-function.test.ts
```

禁止改 007 整页页首；禁止占用 `FX-ITEM-05-015`。数字字面不得下划线。

### 4.1 source→public 闭集

| sourceCode | publicCode |
|---|---|
| `FUNCTION_NOT_FOUND` | `FUNCTION_NOT_FOUND` |
| `FUNCTION_INPUT_INVALID` | `FUNCTION_INPUT_INVALID` |
| `FUNCTION_REVISION_UNAVAILABLE` / `REF_STALE` / `RESOURCE_TOMBSTONED` / `FINGERPRINT_MISMATCH` | `FUNCTION_REVISION_UNAVAILABLE` |
| `FUNCTION_NOT_EXECUTABLE` / `FUNCTION_PREPARE_INPUT_INVALID` / `OPERATION_INVALID` / `RESOURCE_INVALID` / `RESOLUTION_DENIED` / `RESOURCE_DISABLED` / `RESOURCE_REVOKED` | `FUNCTION_NOT_EXECUTABLE` |
| `MODEL_RESOLUTION_FAILED` / `MODEL_RESOLUTION_DENIED` / `MODEL_REF_STALE` / `MODEL_INPUT_INVALID` | `MODEL_RESOLUTION_FAILED` |
| `IDEMPOTENCY_CONFLICT` | `IDEMPOTENCY_CONFLICT` |
| `FUNCTION_TIMEOUT` | `FUNCTION_TIMEOUT` |
| `FUNCTION_CANCELLED` | `FUNCTION_CANCELLED` |
| `FUNCTION_PREPARE_UNAVAILABLE` / `RESOURCE_UNAVAILABLE` | `FUNCTION_PREPARE_UNAVAILABLE` |
| `RECONCILIATION_REQUIRED` / `RESOURCE_NOT_FOUND` / 未知字面 | `RECONCILIATION_REQUIRED` |
| `CONTRACT_MISMATCH` | `CONTRACT_MISMATCH` |

映射成功后再调一次 007-M。mapper extra-key / 缺 `sourceCode` → `FUNCTION_PREPARE_INPUT_INVALID`。

### 4.2 编排闭集

factory：`operation`、`functionFreeze`、`contractFreeze`、`inputResourceWrite`、`modelResolve`、`capabilityContextDigest`。非法 factory → `RUNTIME_OPTIONS_INVALID`。

prepare 键：`sessionRef`、`operationId`、`attemptId`、`commandFingerprint`、`inputValueFingerprint`、`operationTotalMs`、`idempotencyKey`、`functionRef`、`functionFingerprint`、`inputContractRef`、`inputContractFingerprint`、`outputContractRef`、`outputContractFingerprint`、`resourceId`、`sourceHex`、`canonicalJsonUtf8Bytes`、`valueFingerprint`、`selection`、`requiredCapabilities`、`bindingDigest`、`preparedFingerprint`。

禁止键：`callContext`、`capabilityContextDigest`、`modelOverride`、`execute`、`owner`、`callback`、`Date`。

## 5. Contract

### CTR-ITEM-05-070

**Surface：** `packages/sdk/src/function/domain/prepare-source-error.ts#mapProductFunctionPrepareSourceErrorV1`；`packages/sdk/src/function/application/prepare-product-function.ts#createProductFunctionPrepare`。无 public export。

**输入 / 输出：** `{ sourceCode }` → `{ status:"ok", value:{ code, retry, recovery } }` 或 mapper 形状错。`prepare` → `{ status:"ok", value:inspect }` 或 `{ status:"error", error }`。

**稳定错误：** mapper 形状 `FUNCTION_PREPARE_INPUT_INVALID`；prepare 只发上表 public code。factory `RUNTIME_OPTIONS_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-05-073` + 组合测试。后继 007 / 013。

**版本：** `1`。改 007-M 十一字面 / 007 整页进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。N/A：Host secret。无 `Date`。application 不 import adapters / session application。capability digest 只 factory 注入。

## 7. 验收

`prepare-source-error.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-05-073",contractVersion:1,cases:[...]}`。至少：extra-key。live：`REF_STALE`→`FUNCTION_REVISION_UNAVAILABLE`+007-M 政策；未知字面→`RECONCILIATION_REQUIRED`。

组合：真实 Operation Store 上 `prepare` 得到 `stage==="ready"`；同 Store 重建后 inspect 相等；extra-key Port=0；freeze 抛 `REF_STALE` 映射为 `FUNCTION_REVISION_UNAVAILABLE` 且不再写后续 stage。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/prepare-source-error.test.ts packages/sdk/test/item-05/prepare-product-function.test.ts
git diff --check -- packages/sdk/src/function/domain/prepare-source-error.ts packages/sdk/src/function/application/prepare-product-function.ts packages/sdk/test/fixtures/item-05/prepare-source-error.v1.json packages/sdk/test/item-05/prepare-source-error.test.ts packages/sdk/test/item-05/prepare-product-function.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

未知 Port code 映射 `RECONCILIATION_REQUIRED`，不自动 fail/replay。本切片不调用 `failPreparation`。

## 9. 开工顺序

**最终验收：`ACCEPT`。** focused 5/5；组合 4/4；007-M 16/16；pipeline 1/1；`git diff --check` 0；`ARCHITECTURE_VALID`。主 Session scoped self-review Blocker/P1=`0/0`。007 整页仍 `incomplete/blocked`。`FX-ITEM-05-015` 未占用。
