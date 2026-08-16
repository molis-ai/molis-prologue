# WO-ITEM-04-004-W ProductFunction begin persist operationTotalMs

> 本页是 ACT-ITEM-04-004 的 **004-W** 唯一开工入口。实现者只读本页、CTR-ITEM-04-050、已验收 004-F / 004-C / 004-U / 004-V。不得改 `transitions.ts`，不得把 total 塞进 command fingerprint，不得改 checkDeadline 三键，不得从 callContext 或 007 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-004` 切片 `04-004-W` / `CTR-ITEM-04-050` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | 同一 `beginProductFunctionPreparation`：把 004-C 已校验的 `operationTotalMs` 写入 `prepare-operation` fact `payload`。**不覆盖** fingerprint、checkDeadline 改键、007-D digest、callContext |
| 已完成前置 | `WO-ITEM-04-004-F` / `004-C` / `004-U` / `004-V` `done/accepted` |
| 直接后继 | 独立切片 [`WO-ITEM-04-004-X`](./WO-ITEM-04-004-X.md) 对账 stored total。05-007 / 04-011 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 004-C 整数 + 004-U fact.payload 先例；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 004-C `operationTotalMs` 界 | **closed** |
| `02` 004-F begin CAS / 004-U payload copy | **closed** |
| `03` 007-D digest / callContext / checkDeadline 改键 | **out of scope** |
| `04` 05-007 / 04-011 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused begin-cas 12/12（含 004-F 回归）；004-T 13/13；004-U 15/15；004-P 6/6；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 / 011 整页仍 blocked。

**已完成。** 不得把 007 / 011 整页标 ready。不改 `transitions.ts`。不改 004-F fingerprint payload。不改 004-T 三键。不调 007-D。

## 1. 功能与目标

007 §6.1 写死 deadline 与 command fact durable。004-C 已收 `operationTotalMs` `1..900000`。004-F 只校验、不落盘；004-G/T/007-V 每次仍要调用方再交同一个整数。

本刀只把该整数写到已有 `prepare-operation` fact：

- 七键闭集、一次 Clock、一次 CAS、两条 fact 不变
- `prepare-operation` fact.payload = `{ operationTotalMs }`
- `prepare-attempt` fact 仍无 payload
- fingerprint 仍用 `{ inputFingerprint, kind:"product_function", sessionRef }`；007-B 预像不含 total
- repository copy 增加第三支闭集 `{ operationTotalMs }`；004-P/U 两支不变
- checkDeadline 仍吃调用方 total，本刀不对账

### 1.1 非目标

改 fingerprint；checkDeadline 改成两键或 mismatch；007-D `deadlineDigest`；callContext / `AbortSignal`；007 整页 Port。

## 2. 必要背景与系统边界

ITEM-04 独占 `packages/sdk/src/session/**` 与 `packages/sdk/test/item-04/**`。不得 import `function/**`。`fact.payload` 已是 004-P/U 两支之并；本刀加不相交的 `{ operationTotalMs }`。

## 3. 架构位置与调用链

```text
beginProductFunctionPreparation(七键)
→ 004-C / 004-F
→ prepareFact.payload = { operationTotalMs: intent.operationTotalMs }
→ 一次 guard.commit
```

### 3.1 只读 accepted source

004-C；004-F；004-U payload copy。禁止占用 `FX-ITEM-04-001`～`059`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-F.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-V.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-W.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
packages/sdk/src/session/application/operation-service.ts
packages/sdk/src/session/ports/operation-repository.ts
packages/sdk/test/fixtures/item-04/preparation-begin-total.v1.json
packages/sdk/test/item-04/preparation-begin-cas.test.ts
```

禁止改 `transitions.ts` / `operation.ts`。禁止改 007 整页页首。禁止改 004-T 三键。禁止改 004-F fingerprint 三键。

`copyCommandFactPayload`：finalize 三键 ∪ stage 三键 ∪ `{ operationTotalMs }`。`operationTotalMs` 先 `canonicalSafeIntegerDecimalBytes`，再整数 `1..900000`，拒绝 `-0`。数字字面不得使用下划线。

## 5. Contract

### CTR-ITEM-04-050

**Surface：** 同一 `beginProductFunctionPreparation`。无 public facade export。

**输入 / 输出：** closed 七键不变；`prepare-operation` fact 带 `{ operationTotalMs }`。

**稳定错误：** `OPERATION_INVALID`、`IDEMPOTENCY_CONFLICT`、`RECONCILIATION_REQUIRED`、`CLOCK_UNSAFE`。

**Mock / 消费方：** focused `FX-ITEM-04-060`。后继 checkDeadline 读 stored total。

**版本：** `1`。改 fingerprint / checkDeadline 闭集 / callContext / 007 整页进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。一次 Clock，一次 CAS。N/A：Host secret。same key replay 不改已写入的 total。004-T 仍用调用方 total。

## 7. 验收

`preparation-begin-total.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-04-060",contractVersion:1,cases:[...]}`。至少：extra-key。live：begin 后 get 第一条 fact.payload.operationTotalMs 等于输入；004-F 回归；checkDeadline 仍吃调用方 total。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/preparation-begin-cas.test.ts packages/sdk/test/item-04/preparation-deadline-check.test.ts
git diff --check -- packages/sdk/src/session/application/operation-service.ts packages/sdk/src/session/ports/operation-repository.ts packages/sdk/test/fixtures/item-04/preparation-begin-total.v1.json packages/sdk/test/item-04/preparation-begin-cas.test.ts
```

DoD：仅本切片；007 / 011 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要把 total 写入 fingerprint、改 checkDeadline 闭集、调 007-D、或把 007 / 011 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 prepare-operation payload + repository copy + focused。
3. 跑 §7。
