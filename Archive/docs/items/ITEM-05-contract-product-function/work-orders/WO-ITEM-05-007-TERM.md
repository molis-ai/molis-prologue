# WO-ITEM-05-007-TERM Product Function prepare begin 后终态化

> 本页是 ACT-ITEM-05-007 的 **007-TERM** 唯一开工入口。实现者只读本页、CTR-ITEM-05-071、已验收 007-ORCH / 007-O / 007-F / 007-P。这是一份可独立观察的编排切片，不是单函数微 WO。不得把 007 / 008 / 013 整页标 ready，不得占用 `FX-ITEM-05-015`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-007` 切片 `05-007-TERM` / `CTR-ITEM-05-071` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createProductFunctionPrepare`：begin 成功后，mapped public code ∈ 终态闭集时先 007-F 再一次 007-O；inspect 为 `failed`。`RECONCILIATION_REQUIRED` 不 fail。**不覆盖** mid-stage resume、public facade、007 整页 |
| 已完成前置 | `WO-ITEM-05-007-ORCH` / `007-O` / `007-F` / `007-P` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-007-RESUME`](./WO-ITEM-05-007-RESUME.md)。007 / 008 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 007-ORCH 编排 + 007-O/F；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 007-ORCH prepare 编排 | **closed** |
| `02` 007-O fail Port / 007-F fingerprint | **closed** |
| `03` 007-P inspect fail 投影 | **closed** |
| `04` resume / 007 整页 | **out of scope** |

## 1. 功能与目标

007 §5.2：begin 之后每个 known failure 先 `operation.fail`。ORCH 只映射错误，会留下 prepared Operation。本刀补上终态：

- begin 前 extra-key：fail=0，无 Operation
- begin 后 `REF_STALE` 等已知 deny：一次 007-F + 一次 007-O，返回 mapped public error；inspect `outcome==="failed"`
- begin 后未知 / `RECONCILIATION_REQUIRED`：不 fail，inspect 仍是当前 prepared stage
- 同 Store 重建后 failed 投影不变

### 1.1 非目标

mid-stage resume；改 007-O/F 五键；public facade；FX-015；007 整页。

## 2. 必要背景与系统边界

ITEM-05 独占 `function/**` 与 `test/item-05/**`。只组合已验收 Ports。不 import `session/application` / adapters。无 `Date`。

## 3. 架构位置与调用链

```text
prepare(...)
→ begin 成功
→ 后续 Port 抛 {code}
→ mapProductFunctionPrepareSourceErrorV1
→ 若 public ∈ 终态闭集：
    digestProductFunctionPrepareFailureV1
    failPreparation 一次
→ 返回 mapped error
→ inspect 读 failed
```

终态闭集（007-O FAIL_CODES 去掉 `RECONCILIATION_REQUIRED`）：

`FUNCTION_REVISION_UNAVAILABLE` | `FUNCTION_NOT_EXECUTABLE` | `MODEL_RESOLUTION_FAILED` | `FUNCTION_TIMEOUT` | `FUNCTION_CANCELLED` | `FUNCTION_PREPARE_UNAVAILABLE`

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-ORCH.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-TERM.md
packages/sdk/src/function/application/prepare-product-function.ts
packages/sdk/test/item-05/prepare-product-function.test.ts
```

禁止改 007 整页页首；禁止改 007-O/F 产品文件；禁止占用 `FX-ITEM-05-015`。

`operation` 已有 `failProductFunctionPreparation`。factory 不再加键。fail 的 `idempotencyKey` 固定 `pfp:fail:orch`。`currentStage` 用 begin 后、当前未提交 stage（freeze 失败则为 `operation_prepared`）。fail 自身抛错 → 对外改为 `RECONCILIATION_REQUIRED`。

## 5. Contract

### CTR-ITEM-05-071

**Surface：** 既有 `createProductFunctionPrepare`。无 public export。

**输入 / 输出：** 同 007-ORCH。begin 后已知 deny 额外一次 fail CAS。

**稳定错误：** 同 007-ORCH 映射表。终态 inspect `errorCode` 等于 mapped public code。

**Mock / 消费方：** 组合测试（REF_STALE → failed inspect；unknown → 不 fail）。后继 resume / 007。

**版本：** `1`。改 007-O FAIL_CODES / 对 `RECONCILIATION_REQUIRED` 自动 fail 为 breaking。

## 6. 行为与边界

每输入结果唯一。N/A：Host secret。fail 最多一次。无 `Date`。

## 7. 验收

真实 Operation Store：

1. extra-key：`FUNCTION_NOT_EXECUTABLE`，fail=0
2. freeze `REF_STALE`：error `FUNCTION_REVISION_UNAVAILABLE`；inspect `failed` + 同 errorCode；重启 inspect 相等
3. freeze 未知 code：error `RECONCILIATION_REQUIRED`；inspect `resume` 且 stage `operation_prepared`
4. 合法 prepare 仍 `ready`（ORCH 回归）

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/prepare-product-function.test.ts packages/sdk/test/item-05/prepare-source-error.test.ts packages/sdk/test/item-05/prepare-fail.test.ts
git diff --check -- packages/sdk/src/function/application/prepare-product-function.ts packages/sdk/test/item-05/prepare-product-function.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

`RECONCILIATION_REQUIRED` 保留 prepared，不 fail、不 replay。fail CAS 失败不得假装终态。

## 9. 开工顺序

**最终验收：`ACCEPT`。** 组合 5/5（含 ORCH ready 回归）；007-O 6/6；007-F 6/6；mapper 5/5；`git diff --check` 0；`ARCHITECTURE_VALID`。主 Session scoped self-review Blocker/P1=`0/0`。007 整页仍 `incomplete/blocked`。`FX-ITEM-05-015` 未占用。
