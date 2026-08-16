# WO-ITEM-04-004-I ProductFunction recordStage after-record domain（revision +1，无转移表）

> 本页是 ACT-ITEM-04-004 的 **004-I** 唯一开工入口。实现者只读本页、CTR-ITEM-04-034、已验收 003-D / 004-D / `copyOperationRecordForDomain`。不得改 `transitions.ts` / `operation.ts`，不得从 CAS、callContext 或 007 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-004` 切片 `04-004-I` / `CTR-ITEM-04-034` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | 纯 Domain `proposeProductFunctionPreparationStageV1`：闭集 `{ record, currentStage, nextStage, fact, nowMs }` → after 投影。Attempt revision +1，Operation revision 随之 +1，状态仍是 `running` / `prepared`。**不覆盖** CAS、新 command kind、007 整页 |
| 已完成前置 | `WO-ITEM-04-003-D` / `004-D` / `004-H` `done/accepted`。本刀不改 `transitions.ts` / `operation.ts` / `operation-service.ts` |
| 直接后继 | 004-J Application CAS。05-007 整页仍 blocked。不得把它或 011 / 12-009 / 07-009 标 ready |
| 迁移分类 | `全新实现` 组合已验收 003-D 邻接 + 003 revision 公式；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 003 revision 公式 / 003-D 四邻接 | **closed**（`expectedRevision = 1 + sum(attempt.revision)`；running 允许 last=`prepared`） |
| `02` 003 转移表扩写 | **out of scope**（禁止改 `transitions.ts`；不走 `nextAttempt` export） |
| `03` Store / Clock / CAS | **out of scope**（004-J） |
| `04` 05-007 / 04-011 / 12-009 / 07-009 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 5/5；003-D 回归 10/10；004-D 回归 6/6；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 / 011 整页仍 blocked。

**已完成。** 不得把 007 / 011 整页标 ready。非法只发 `OPERATION_INVALID`。不改 `transitions.ts`。

## 1. 功能与目标

给 `recordStage` 一条同步 Domain after-record：在**不改** Operation/Attempt 状态机的前提下，让下一次 aggregate 写入合法涨 revision。

已写死事实：

- `operation.ref.revision === 1 + sum(attempt.revision)`（有 Attempt 时）
- 004-F after：Operation `running` rev 2，Attempt `prepared` rev 1
- 再写一条 command fact 时，repository 仍要求 `operation.ref.revision === commandFacts.length`
- 因此本刀把同一 Attempt 的 revision 从 `n` 提到 `n+1`，状态仍是 `prepared`；Operation revision 从 `n+1` 提到 `n+2`，状态仍是 `running`

用户结果：

- 合法 004-D/F 记录 + 003-D 邻接 + 合法 fact + 合法 nowMs：after Operation rev `current+1`、Attempt rev `current+1`、`preparationStage=nextStage`、回显 fact
- extra-key / 跳边 / 错 fact kind / 错 ref kind / 非法 digest / nowMs &lt; `updatedAtMs`：`OPERATION_INVALID`

成功冻结投影：

```text
{
  operationRef, attemptRef, sessionRef,
  operationState: "running",
  attemptState: "prepared",
  attemptOrdinal: 1,
  preparationStage,
  fact,
  updatedAtMs,
  after
}
```

`after` 必须能再过 `copyOperationRecordForDomain`。本刀不把 facts 写进 OperationRecord。

### 1.1 非目标

Store CAS / Clock / 新 command kind；扩写 003 转移表；callContext；007 整页。

## 2. 必要背景与系统边界

`transitions.nextAttempt` / `makeProposal` 是 003 私有函数，本刀不得 export 或改该文件。本刀在新 Domain 文件里用已验收 `copyAttemptRecordForDomain` / `copyOperationRecordForDomain` 组装 after，让 003 invariant 自己验收。

ITEM-04 独占 `packages/sdk/src/session/**` 与 `packages/sdk/test/item-04/**`。

## 3. 架构位置与调用链

```text
proposeProductFunctionPreparationStageV1({ record, currentStage, nextStage, fact, nowMs })
→ copyOperationRecordForDomain(record)
→ classifyProductFunctionPreparationStageEdgeV1
→ 闭集 fact（kind 必须等于 edge.factKind；ref kind 按下表）
→ Attempt rev+1 / Operation rev+1 / updatedAtMs=nowMs
→ copyOperationRecordForDomain(after)
→ frozen 投影
```

无 I/O、无 Promise、无 `Date`。不 import `operation-service.ts` / Host / `function/**`。

fact.kind → ref.kind：

| fact.kind | ref.kind |
|---|---|
| `function_bundle` | `frozen-resource-bundle` |
| `contract_bundle` | `frozen-resource-bundle` |
| `input_resource` | `result-resource` |
| `model_resolution` | `model-resolution-receipt` |

`receiptDigest` 走已有 `sha256:` + 64 lowercase hex。

### 3.1 只读 accepted source

003-D；004-D 形状；`copyOperationRecordForDomain`；`copyAttemptRecordForDomain`；`copyExactRefForDomain`；`canonicalSafeIntegerDecimalBytes`；`OPERATION_INVALID`。禁止占用 `FX-ITEM-04-001`～`043`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-I.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
packages/sdk/src/session/domain/preparation-stage-proposal.ts
packages/sdk/test/fixtures/item-04/preparation-stage-proposal.v1.json
packages/sdk/test/item-04/preparation-stage-proposal.test.ts
```

禁止改 `transitions.ts` / `operation.ts` / `operation-service.ts`。禁止改 007 / 011 整页页首。

root 闭集：`record`、`currentStage`、`nextStage`、`fact`、`nowMs`。禁止键：`callback`、`execute`、`lease`、`clock`、`Date`、`callContext`、`binding`。

`record` 必须是 `product_function` + `running` + 恰好一个 Attempt `prepared` ordinal 1。`nowMs` 先走 `canonicalSafeIntegerDecimalBytes`，且 `>= record.updatedAtMs`。数字字面不得使用下划线。

## 5. Contract

### CTR-ITEM-04-034

**Surface：** `packages/sdk/src/session/domain/preparation-stage-proposal.ts#proposeProductFunctionPreparationStageV1`。无 public export。

**输入 / 输出：** closed 五键 → frozen after 投影（含 `after` OperationRecord）或 `{ status:"error", code }`。

**稳定错误：** `OPERATION_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-04-044`。后继 004-J CAS。

**版本：** `1`。CAS / 扩 003 转移表 / 007 整页进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host。无 `Date`。不读 Clock Port。不改 003 转移表。

## 7. 验收

`preparation-stage-proposal.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-04-044",contractVersion:1,cases:[...]}`。至少：合法第一邻接（op rev 3 / attempt rev 2 / `function_frozen`）、跳边非法、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/preparation-stage-proposal.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/preparation-stage-edge.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/preparation-begin-proposal.test.ts
git diff --check -- packages/sdk/src/session/domain/preparation-stage-proposal.ts packages/sdk/test/fixtures/item-04/preparation-stage-proposal.v1.json packages/sdk/test/item-04/preparation-stage-proposal.test.ts
```

DoD：仅本切片；007 / 011 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要改 `transitions.ts`、改 Operation/Attempt 状态、或把 007 / 011 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 007 / 011 整页页首。
