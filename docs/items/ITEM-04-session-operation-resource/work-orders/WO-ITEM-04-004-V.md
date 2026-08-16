# WO-ITEM-04-004-V ProductFunction inspect facts 前缀

> 本页是 ACT-ITEM-04-004 的 **004-V** 唯一开工入口。实现者只读本页、CTR-ITEM-04-049、已验收 004-U / 004-L / 004-Q / 004-S。不得改 `transitions.ts`，不得从 fingerprint 反解，不得 persist `operationTotalMs`，不得从 callContext 或 007 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-004` 切片 `04-004-V` / `CTR-ITEM-04-049` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | 同一 `inspectProductFunctionPreparation`：resume 路径把 004-U stage fact `payload.fact` 按序投影为 `facts`。**不覆盖** fail 的空 facts、callContext、persist total、007 整页 |
| 已完成前置 | `WO-ITEM-04-004-U` / `004-L` / `004-Q` / `004-S` `done/accepted` |
| 直接后继 | 独立切片 [`WO-ITEM-04-004-W`](./WO-ITEM-04-004-W.md) persist `operationTotalMs`。05-007 / 04-011 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 004-U payload + 007 §3.3 前缀；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 004-U stage fact payload | **closed** |
| `02` 004-L/Q/S inspect 闸 | **closed**（本页不得改 fail 空 facts） |
| `03` callContext / persist total | **out of scope** |
| `04` 05-007 / 04-011 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused inspect 27/27（含 004-H/L/O/Q/S 回归）；004-U stage-cas 15/15；007-P 5/5；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 / 011 整页仍 blocked。

**已完成。** 不得把 007 / 011 整页标 ready。不改 `transitions.ts`。不从 fingerprint 反解。fail 的 `facts` 仍 `[]`。

## 1. 功能与目标

004-L 因 command fact 无 payload，把 `facts` 写成空数组。004-U 已把 `{ currentStage, nextStage, fact }` 写入 stage fact。007 §3.3 已写死 durable prefix：

- `operation_prepared` → `[]`
- `function_frozen` → `[function_bundle]`
- `contracts_frozen` → 再追加 `contract_bundle`
- `input_persisted` → 再追加 `input_resource`
- `model_resolved` / `ready` → 再追加 `model_resolution`

本刀只读 004-U `payload.fact`，按 stage fact 顺序投影。缺 payload 或 `fact.kind` 与条数推导不一致 → `RECONCILIATION_REQUIRED`。004-S fail 仍空 facts。

### 1.1 非目标

改 fail 投影；persist total；callContext；从 fingerprint 重建；007 整页 Port。

## 2. 必要背景与系统边界

ITEM-04 独占 `packages/sdk/src/session/**` 与 `packages/sdk/test/item-04/**`。`facts` 元素形状即 004-I / 004-U 的 `fact` 三键。

## 3. 架构位置与调用链

```text
inspectProductFunctionPreparation({ operationRef })
→ 004-L/Q/S 闸
→ resume：按 record-preparation-stage 顺序收集 payload.fact
→ 长度必须等于 stageFacts，且第 i 条 kind 对应第 i 条邻接
→ failed：facts 仍 []
```

不 import `adapters` / `function/**`。

### 3.1 只读 accepted source

004-U；004-L；004-Q；004-S；007 §3.3。禁止占用 `FX-ITEM-04-001`～`058`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-L.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-U.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-V.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
packages/sdk/src/session/application/operation-service.ts
packages/sdk/test/fixtures/item-04/preparation-inspect-facts.v1.json
packages/sdk/test/item-04/preparation-inspect.test.ts
```

禁止改 `transitions.ts` / `operation.ts`。禁止改 007 整页页首。禁止改 fail 空 facts。禁止改 004-U 写入。

resume `facts` 类型从 `readonly []` 改为 `readonly ProductFunctionPreparationStageFactV1[]`。数字字面不得使用下划线。

## 5. Contract

### CTR-ITEM-04-049

**Surface：** 同一 `inspectProductFunctionPreparation`。无 public facade export。

**输入 / 输出：** closed `{ operationRef }` → resume `facts` 为 durable prefix；fail 仍 `[]`。

**稳定错误：** `OPERATION_INVALID`、`OPERATION_NOT_FOUND`、`RECONCILIATION_REQUIRED`。

**Mock / 消费方：** focused `FX-ITEM-04-059`。后继 05-007 inspect。

**版本：** `1`。callContext / persist total / 007 整页进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。Clock/CAS=0。N/A：Host secret。缺 payload = `RECONCILIATION_REQUIRED`。

## 7. 验收

`preparation-inspect-facts.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-04-059",contractVersion:1,cases:[...]}`。至少：extra-key。live：begin 后 `facts=[]`；一条 recordStage 后 `facts` 只有 `function_bundle`；四边后四条；ready 后仍是这四条；fail 仍 `[]`。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/preparation-inspect.test.ts packages/sdk/test/item-04/preparation-stage-cas.test.ts
git diff --check -- packages/sdk/src/session/application/operation-service.ts packages/sdk/test/fixtures/item-04/preparation-inspect-facts.v1.json packages/sdk/test/item-04/preparation-inspect.test.ts
```

DoD：仅本切片；007 / 011 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要改 fail facts、从 fingerprint 反解、persist total、或把 007 / 011 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 投影 resume facts + 更新 004-L 空数组断言。
3. 跑 §7。
