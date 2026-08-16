# WO-ITEM-04-004-U ProductFunction recordStage fact payload

> 本页是 ACT-ITEM-04-004 的 **004-U** 唯一开工入口。实现者只读本页、CTR-ITEM-04-048、已验收 004-J / 004-K / 004-P / 007-V。不得改 `transitions.ts`，不得从 fingerprint 反解，不得投影 inspect facts，不得 persist `operationTotalMs`，不得从 callContext 或 007 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-004` 切片 `04-004-U` / `CTR-ITEM-04-048` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | 同一 `recordProductFunctionPreparationStage`：把 004-J 已写入 fingerprint 的 `{ currentStage, nextStage, fact }` 原样写入 `record-preparation-stage` command fact `payload`。**不覆盖** inspect 投影、persist total、callContext、007 整页 |
| 已完成前置 | `WO-ITEM-04-004-J` / `004-K` / `004-P` / `WO-ITEM-05-007-V` `done/accepted` |
| 直接后继 | 独立切片 [`WO-ITEM-04-004-V`](./WO-ITEM-04-004-V.md) 投影 inspect `facts`。05-007 / 04-011 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 004-J fingerprint payload + 004-P fact.payload 先例；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 004-J/K recordStage CAS | **closed** |
| `02` 004-P `fact.payload` 先例 | **closed**（本页不得改 finalize 三键 copy） |
| `03` inspect `facts` 投影 | **out of scope**（对标 004-P→004-Q，归后继） |
| `04` persist total / callContext / 05-007 / 04-011 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused stage-cas 15/15（含 004-J/K 回归）；004-P 6/6；inspect 21/21；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 / 011 整页仍 blocked。

**已完成。** 不得把 007 / 011 整页标 ready。不改 `transitions.ts`。不从 fingerprint 反解。inspect `facts` 仍空。不 persist total。

## 1. 功能与目标

004-J 已把 `{ currentStage, nextStage, fact }` 送进 command fingerprint，但 stored `record-preparation-stage` fact 没有 `payload`。004-L 因此只能返回空 `facts`，并写死不得发明第二存储。004-P 已证明同一 aggregate 的 command fact 可以带闭集 `payload`。

本刀只把 004-J 已经命名的那份对象写到 fact 上：

- 方法、六键闭集、前缀闸、CAS、replay 规则不变
- `record-preparation-stage` fact 增加 `payload: { currentStage, nextStage, fact }`
- `fact` 仍是 004-I 三键：`kind`、`ref`、`receiptDigest`
- repository copy 必须能 round-trip 该闭集；004-P finalize 三键 copy 不变
- inspect 仍返回 `facts: []`
- 004-J/K 回归仍必须绿

### 1.1 非目标

inspect 投影 `facts`；persist `operationTotalMs`；callContext；改 004-P finalize payload；扩 003 转移表；007 整页 Port。

## 2. 必要背景与系统边界

007 §3.3 已写死 `facts` 是 durable ordered prefix。004-P 把 `OperationCommandFactV1.payload` 收成 finalize binding 三键。本刀把它扩成已写死的两份闭集之并：finalize 三键或 stage 三键。不得发明第三份 payload，不得从 fingerprint 重建。

ITEM-04 独占 `packages/sdk/src/session/**` 与 `packages/sdk/test/item-04/**`。

## 3. 架构位置与调用链

```text
recordProductFunctionPreparationStage({ operationRef, attemptRef, currentStage, nextStage, fact, stageIdempotencyKey })
→ 004-J/K 闭集 decode + 前缀闸
→ binding.payload = { currentStage, nextStage, fact }
→ stageFact.payload = 同一对象
→ 一次 guard.commit
```

不 import `adapters` / `function/**`。

### 3.1 只读 accepted source

004-J；004-K；004-I fact 三键；004-P `fact.payload` copy。禁止占用 `FX-ITEM-04-001`～`057`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-J.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-K.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-U.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-V.md
packages/sdk/src/session/application/operation-service.ts
packages/sdk/src/session/ports/operation-repository.ts
packages/sdk/test/fixtures/item-04/preparation-stage-payload.v1.json
packages/sdk/test/item-04/preparation-stage-cas.test.ts
```

禁止改 `transitions.ts` / `operation.ts`。禁止改 007 整页页首。禁止改 004-J 六键闭集。禁止改 004-P finalize 三键。

`payload` 按闭集键分流：`expectedStage`+两 digest 仍走 004-P copy；`currentStage`+`nextStage`+`fact` 走本页 copy。两份键集不相交。数字字面不得使用下划线。

## 5. Contract

### CTR-ITEM-04-048

**Surface：** 同一 `recordProductFunctionPreparationStage`。无 public facade export。

**输入 / 输出：** closed 六键不变；stored `record-preparation-stage` fact 带 `{ currentStage, nextStage, fact }`。

**稳定错误：** `OPERATION_INVALID`、`OPERATION_NOT_FOUND`、`ATTEMPT_NOT_FOUND`、`IDEMPOTENCY_CONFLICT`、`RECONCILIATION_REQUIRED`、`CLOCK_UNSAFE`。

**Mock / 消费方：** focused `FX-ITEM-04-058`。后继 inspect `facts` 投影。

**版本：** `1`。inspect 投影 / persist total / callContext / 007 整页进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。一次 Clock，一次 CAS。N/A：Host secret。payload round-trip 后与输入三元组 deep-equal。004-P finalize fact 不受影响。

## 7. 验收

`preparation-stage-payload.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-04-058",contractVersion:1,cases:[...]}`。至少：extra-key。live：一条 recordStage 后第三条 fact 带 payload 且 get 后仍在；四边后四条 stage fact 都带各自 payload；004-P finalize payload 仍是两 digest；inspect `facts` 仍 `[]`。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/preparation-stage-cas.test.ts packages/sdk/test/item-04/preparation-finalize-binding-cas.test.ts packages/sdk/test/item-04/preparation-inspect.test.ts
git diff --check -- packages/sdk/src/session/application/operation-service.ts packages/sdk/src/session/ports/operation-repository.ts packages/sdk/test/fixtures/item-04/preparation-stage-payload.v1.json packages/sdk/test/item-04/preparation-stage-cas.test.ts
```

DoD：仅本切片；007 / 011 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要从 fingerprint 反解、投影 inspect facts、persist total、或把 007 / 011 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 stage payload + repository copy + focused。
3. 跑 §7。
