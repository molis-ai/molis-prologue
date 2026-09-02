# WO-ITEM-04-003-B Operation-kind domain（7 字面，无 aggregate）

> 本页是 ACT-ITEM-04-003 的 **003-B** 唯一开工入口。实现者只读本页、CTR-ITEM-04-018、以及 `OperationKind` 7 字面。不得从 003 aggregate、转移表或 011 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-003` 切片 `04-003-B` / `CTR-ITEM-04-018` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | 纯 Domain `classifyOperationKindV1`：闭集 `{ kind }`。**不覆盖** aggregate、转移表、011 整页 |
| 已完成前置 | `WO-ITEM-04-003` / `003-A` `done/accepted`。本刀不调用它们，也不改 `operation.ts` |
| 直接后继 | 011 整页仍 blocked。不得把它标 ready |
| 迁移分类 | `全新实现` operation kind 分类；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` `OperationKind` 7 字面 | **closed**（本页收窄到 `OPERATION_INVALID`） |
| `02` aggregate / 转移表 | **out of scope**（003） |
| `03` Host / 011 整页 | **out of scope** |
| `04` 12-005 / 07-009 / 10-002 / 08-004 | **out of scope** |

**最终验收：`ACCEPT`。** focused 13/13；003 state 回归 36/36；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。011 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 aggregate / 转移表 / Host。不得把 011 整页标 ready。未知字面（含 `unknown` 与 `model-call`）与 extra-key 只发 `OPERATION_INVALID`。

## 1. 功能与目标

给 OperationKind 一条同步 Domain 分类：closed `{ kind }` → 冻结字面或稳定错误。不读 Host，不算 digest，不读 Date。

合同已写死：

- `kind ∈ model_call | product_function | agent_run | tool_execution | effect | app_data | background`
- 本切片把未知字面钉到已有码 `OPERATION_INVALID`，不发明 `OPERATION_KIND_INVALID`
- 本切片不实现 aggregate 或 转移表
- `model-call` / `function` / `unknown` 非法

extra-key / 缺字段 / 未知字面 / 禁止键 `state` / `sessionRef` / `fingerprint` / `callback` / `execute` / `digest` / `attempt` / `lease` → `OPERATION_INVALID`。

成功 `{ status:"ok", value:{ kind } }`，递归 freeze。

### 1.1 非目标

003 aggregate；001 session core；011 native storage。

## 2. 必要背景与系统边界

`OperationKind` 已写死 7 字面。003 `isOperationKind` 只是 aggregate 字段 helper。本刀抽出独立 classify，不改 `operation.ts`。

ITEM-04 独占 `packages/sdk/src/session/**` 与 `packages/sdk/test/item-04/**`。本刀产品代码只落在该 allowlist。

## 3. 架构位置与调用链

```text
classifyOperationKindV1({ kind })
→ decode 闭集
→ 7 字面之一
→ frozen { kind } 或 OPERATION_INVALID
```

无 I/O、无 Promise、无 `Date`。不 import `operation.ts` / `session.ts` / application / Host。

### 3.1 只读 accepted source

`OperationKind`；CTR-ITEM-04-002 已命名 `OPERATION_INVALID`。禁止发明 `OPERATION_KIND_INVALID`。禁止占用 `FX-ITEM-04-001`～`027`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-003.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-003-B.md
packages/sdk/src/session/domain/operation-kind.ts
packages/sdk/test/fixtures/item-04/operation-kind.v1.json
packages/sdk/test/item-04/operation-kind.test.ts
```

禁止改 011 整页页首为 ready；禁止改 `operation.ts` / 003 产品文件。

root 闭集：`kind`。

## 5. Contract

### CTR-ITEM-04-018

**Surface：** `packages/sdk/src/session/domain/operation-kind.ts#classifyOperationKindV1`。无 public export。

**输入 / 输出：** closed `{ kind }` → frozen `{ kind }` 或 `{ status:"error", code }`。

**稳定错误：** `OPERATION_INVALID`。本切片不发 Host 码。

**Mock / 消费方：** focused `FX-ITEM-04-028`。后继 003 aggregate。Memory ≠ Host。

**版本：** `1`。把 aggregate / 011 整页放进本切片，或把 011 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock。无 `Date`。不写 persist。不实现 aggregate。

## 7. 验收

`operation-kind.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-04-028",contractVersion:1,cases:[...]}`。至少：7 字面各合法、未知字面非法（含 `model-call` 与 `unknown`）、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/operation-kind.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/operation-state.test.ts
git diff --check -- packages/sdk/src/session/domain/operation-kind.ts packages/sdk/test/fixtures/item-04/operation-kind.v1.json packages/sdk/test/item-04/operation-kind.test.ts
```

DoD：仅本切片；aggregate / Host=0；011 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 aggregate / Host，或把 011 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 011 整页页首。
