# WO-ITEM-04-004-L ProductFunction inspect 多 stage 投影（无 callContext / facts payload）

> 本页是 ACT-ITEM-04-004 的 **004-L** 唯一开工入口。实现者只读本页、CTR-ITEM-04-037、已验收 004-H / 004-K。不得从 callContext、finalize、fact payload 或 007 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-004` 切片 `04-004-L` / `CTR-ITEM-04-037` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `inspectProductFunctionPreparation`：按已有 `record-preparation-stage` 条数投影当前 stage。facts 仍空。**不覆盖** callContext、finalize、007 整页 |
| 已完成前置 | `WO-ITEM-04-004-H` / `004-K` `done/accepted` |
| 直接后继 | 独立切片 [`WO-ITEM-04-004-V`](./WO-ITEM-04-004-V.md) 投影 inspect `facts`。05-007 整页仍 blocked。不得把它或 011 / 12-009 / 07-009 标 ready |
| 迁移分类 | `全新实现` 复用 004-K 推导表；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 004-K 四邻接 CAS | **closed** |
| `02` callContext / finalize / fact payload | **out of scope** |
| `03` 05-007 / 04-011 / 12-009 / 07-009 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused inspect 9/9（含 004-H 回归 5 + 后继 4）；004-K cas 10/10；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 / 011 整页仍 blocked。

**已完成。** 不得把 007 / 011 整页标 ready。不采样 Clock。不写 Store。

## 1. 功能与目标

004-H 只投影 `operation_prepared`。004-K 之后 inspect 必须认得后继 stage：

| `record-preparation-stage` 条数 | stage |
|---:|---|
| 0 | `operation_prepared` |
| 1 | `function_frozen` |
| 2 | `contracts_frozen` |
| 3 | `input_persisted` |
| 4 | `model_resolved` |

`facts` 仍是空数组：command fact 不持有 payload，本刀不发明第二存储。`outcome` 仍是 `resume`。`ready` / binding 归 finalize。

- extra-key：`OPERATION_INVALID`，I/O=0
- 无记录：`OPERATION_NOT_FOUND`
- 前缀不是 prepare-operation + prepare-attempt + 仅 stage facts：`RECONCILIATION_REQUIRED`
- `operationRef.revision` 必须等于 stored Domain rev

### 1.1 非目标

callContext；finalize / fail；从 fingerprint 重建 fact refs；007 整页。

## 2. 必要背景与系统边界

ITEM-04 独占 `packages/sdk/src/session/**` 与 `packages/sdk/test/item-04/**`。

## 3. 架构位置与调用链

```text
inspectProductFunctionPreparation({ operationRef })
→ repository.get
→ 004-K 同形前缀闸
→ 按 stage fact 条数取 stage
→ frozen resume 投影
```

Clock/commit=0。

## 4. 技术逻辑

允许修改：`operation-service.ts`、本页、contract/behavior/README、`WO-ITEM-04-004.md`、`WO-ITEM-04-004-H.md` 后继说明、`WO-ITEM-05-007.md`、`preparation-inspect.test.ts` 与 `preparation-inspect-follow.v1.json`。禁止改 `transitions.ts` / `operation.ts`。禁止改 007 整页页首。

闭集仍是 `{ operationRef }`。禁止键同 004-H。

## 5. Contract

### CTR-ITEM-04-037

**Surface：** 同一 `inspectProductFunctionPreparation`。无 public export。

**输入 / 输出：** closed `{ operationRef }` → `{ outcome:"resume", stage, facts:[], operationRef, attemptRef }`。

**稳定错误：** `OPERATION_INVALID`、`OPERATION_NOT_FOUND`、`RECONCILIATION_REQUIRED`。

**Mock / 消费方：** focused `FX-ITEM-04-047`。后继 05-007 inspect。

**版本：** `1`。callContext / finalize / 007 整页进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。一次 get，零 Clock，零 CAS。N/A：Host secret。

## 7. 验收

`preparation-inspect-follow.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-04-047",contractVersion:1,cases:[...]}`。至少：extra-key。live：004-K 写完第一边后 inspect 得 `function_frozen`；写完四边得 `model_resolved`；Clock/commit=0。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/preparation-inspect.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/preparation-stage-cas.test.ts
git diff --check -- packages/sdk/src/session/application/operation-service.ts
```

DoD：仅本切片；007 / 011 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 callContext、finalize、或把 007 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 放开 inspect stage 推导 + focused。
3. 跑 §7。
