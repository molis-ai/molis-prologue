# WO-ITEM-04-004-O ProductFunction inspect `ready` 投影（finalize 之后）

> 本页是 ACT-ITEM-04-004 的 **004-O** 唯一开工入口。实现者只读本页、CTR-ITEM-04-040、已验收 004-L / 004-N。不得从 callContext、binding、fact payload 或 007 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-004` 切片 `04-004-O` / `CTR-ITEM-04-040` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `inspectProductFunctionPreparation`：最后一条 fact 是 `finalize-preparation` 时投影 `stage=ready`。facts 仍空。**不覆盖** binding、callContext、007 整页 |
| 已完成前置 | `WO-ITEM-04-004-L` / `004-N` `done/accepted` |
| 直接后继 | 05-007 整页仍 blocked。不得把它或 011 / 12-009 / 07-009 标 ready |
| 迁移分类 | `全新实现` 复用 004-L 前缀闸；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 004-N finalize CAS | **closed** |
| `02` callContext / binding / fact payload | **out of scope** |
| `03` 05-007 / 04-011 / 12-009 / 07-009 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused inspect 13/13（含 004-H/L 回归）；004-N finalize 6/6；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 / 011 整页仍 blocked。

**已完成。** 不得把 007 / 011 整页标 ready。不采样 Clock。不写 Store。不写 binding。

## 1. 功能与目标

004-L 在 4 条 stage fact 时投影 `model_resolved`。finalize 之后 facts.length=7，004-L 前缀闸会 `RECONCILIATION_REQUIRED`。本刀补：

- 前 6 条仍是 prepare-operation + prepare-attempt + 4 条 `record-preparation-stage`
- 第 7 条是 `finalize-preparation`
- Domain rev === 7，attempt rev === 6
- 投影 `{ outcome:"resume", stage:"ready", facts:[], operationRef, attemptRef }`

未 finalize 的路径保持 004-L。`outcome` 仍是 `resume`。binding 归 ITEM-05。

### 1.1 非目标

callContext；ITEM-05 binding；fail；007 整页。

## 2. 必要背景与系统边界

ITEM-04 独占 `packages/sdk/src/session/**` 与 `packages/sdk/test/item-04/**`。

## 3. 架构位置与调用链

```text
inspectProductFunctionPreparation({ operationRef })
→ get
→ 若最后 fact 是 finalize-preparation：核对 7 fact / rev 7 → stage=ready
→ 否则走 004-L 推导
```

Clock/commit=0。

## 4. 技术逻辑

允许修改：`operation-service.ts`、本页、contract/behavior/README、`WO-ITEM-04-004.md`、`WO-ITEM-04-004-L.md` 后继说明、`WO-ITEM-05-007.md`、`preparation-inspect.test.ts` 与 `preparation-inspect-ready.v1.json`。禁止改 `transitions.ts` / `operation.ts`。禁止改 007 整页页首。

闭集仍是 `{ operationRef }`。

## 5. Contract

### CTR-ITEM-04-040

**Surface：** 同一 `inspectProductFunctionPreparation`。无 public export。

**输入 / 输出：** closed `{ operationRef }` → `{ outcome:"resume", stage:"ready", facts:[], operationRef, attemptRef }`（finalize 后）。

**稳定错误：** `OPERATION_INVALID`、`OPERATION_NOT_FOUND`、`RECONCILIATION_REQUIRED`。

**Mock / 消费方：** focused `FX-ITEM-04-050`。后继 05-007 inspect ready。

**版本：** `1`。callContext / binding / 007 整页进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。一次 get，零 Clock，零 CAS。N/A：Host secret。

## 7. 验收

`preparation-inspect-ready.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-04-050",contractVersion:1,cases:[...]}`。至少：extra-key。live：004-N finalize 后 inspect 得 `ready`、rev 7；未 finalize 仍是 004-L stage；Clock/commit=0。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/preparation-inspect.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/preparation-finalize-cas.test.ts
git diff --check -- packages/sdk/src/session/application/operation-service.ts
```

DoD：仅本切片；007 / 011 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 binding、callContext、或把 007 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 放开 inspect `ready` + focused。
3. 跑 §7。
