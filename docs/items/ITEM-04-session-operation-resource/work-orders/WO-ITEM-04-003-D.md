# WO-ITEM-04-003-D ProductFunction preparation stage-edge domain（§3.3 四邻接，无 Port / CAS）

> 本页是 ACT-ITEM-04-003 的 **003-D** 唯一开工入口。实现者只读本页、CTR-ITEM-04-022、以及 05-007 §3.3 已写死的 `recordStage` 四邻接。不得从 003 转移表、Preparation Port、CAS、FX-015 或 011 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-003` 切片 `04-003-D` / `CTR-ITEM-04-022` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | 纯 Domain `classifyProductFunctionPreparationStageEdgeV1`：闭集 `{ currentStage, nextStage, factKind }`。**不覆盖** 003 转移表、Port、CAS、007 整页 |
| 已完成前置 | `WO-ITEM-04-003-C` `done/accepted`。本刀不改 `transitions.ts` / `operation.ts` / `attempt.ts` |
| 直接后继 | 05-007 整页仍 blocked。不得把它或 011 / 02-011 / 12-009 标 ready |
| 迁移分类 | `全新实现` 已写死邻接表；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 05-007 §3.3 `recordStage` 四邻接 | **closed**（本页按已写死四元组收口 ITEM-04 Domain owner） |
| `02` 003 OperationState 转移表 | **out of scope**（禁止镜像 003 36 行 oracle） |
| `03` Preparation Port / CAS / Clock / persist | **out of scope** |
| `04` 05-007 / 04-011 / 02-011 / 12-009 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 10/10；003-C 回归 12/12；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 / 011 整页仍 blocked。

**已完成。** 不得实现 Port / CAS / 003 转移表。不得把 007 / 011 整页标 ready。非法只发 `OPERATION_INVALID`。

## 1. 功能与目标

给 ProductFunction prepare `recordStage` 一条同步 Domain 邻接闸：closed `{ currentStage, nextStage, factKind }` → 冻结三元组或稳定错误。不读 Host，不算 digest，不写 aggregate。

05-007 §3.3 已写死、且指定 ITEM-04 为 aggregate 唯一 writer：

- `recordStage` 只接受相邻四对，且 `fact.kind` 必须等于目标 stage 新增项
- 合法四元组：
  1. `operation_prepared` → `function_frozen` + `function_bundle`
  2. `function_frozen` → `contracts_frozen` + `contract_bundle`
  3. `contracts_frozen` → `input_persisted` + `input_resource`
  4. `input_persisted` → `model_resolved` + `model_resolution`
- `ready` 不是 `recordStage` 的 `nextStage`（finalize 另页）
- 跳 stage / 错 fact / 未知字面非法

本切片把非法钉到已有码 `OPERATION_INVALID`，不发明 `PREPARATION_STAGE_INVALID`，不发 `RECONCILIATION_REQUIRED`（那是 Port/Application）。

extra-key / 缺字段 / 跳边 / `nextStage=ready` / 禁止键 `binding` / `fingerprint` / `callback` / `execute` / `lease` / `facts` → `OPERATION_INVALID`。

成功递归 freeze。不改 003 转移表。

### 1.1 非目标

003 OperationState 转移表；Preparation Port / begin / finalize / fail；CAS / Clock；`preparation_input` persist；007 / 011 整页。

## 2. 必要背景与系统边界

05-007 整页仍 blocked。§3.3 四邻接只依赖已写死字面，是 ITEM-04 最近可解的 prepare-stage 合同纠偏。003-C 抽的是 AttemptState，不是本表。

ITEM-04 独占 `packages/sdk/src/session/**` 与 `packages/sdk/test/item-04/**`。

## 3. 架构位置与调用链

```text
classifyProductFunctionPreparationStageEdgeV1({ currentStage, nextStage, factKind })
→ closed decode
→ 四元组闸
→ frozen 三元组 或 OPERATION_INVALID
```

无 I/O、无 Promise、无 `Date`。不 import `transitions.ts` / `operation.ts` / `attempt.ts` / application / Host。

### 3.1 只读 accepted source

05-007 §3.3；CTR-ITEM-04-002 已命名 `OPERATION_INVALID`。禁止发明新码。禁止占用 `FX-ITEM-04-001`～`031`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-003.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-003-D.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
packages/sdk/src/session/domain/preparation-stage-edge.ts
packages/sdk/test/fixtures/item-04/preparation-stage-edge.v1.json
packages/sdk/test/item-04/preparation-stage-edge.test.ts
```

禁止改 007 / 011 / 02-011 / 12-009 整页页首为 ready；禁止改 `transitions.ts`。

root 闭集：`currentStage`、`nextStage`、`factKind`。

## 5. Contract

### CTR-ITEM-04-022

**Surface：** `packages/sdk/src/session/domain/preparation-stage-edge.ts#classifyProductFunctionPreparationStageEdgeV1`。无 public export。

**输入 / 输出：** closed 三键 → frozen `{ currentStage, nextStage, factKind }` 或 `{ status:"error", code }`。

**稳定错误：** `OPERATION_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-04-032`。后继 004 Preparation Port。

**版本：** `1`。Port / CAS / 007 整页进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock。无 `Date`。不实现 003 转移表。

## 7. 验收

`preparation-stage-edge.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-04-032",contractVersion:1,cases:[...]}`。至少：四合法邻接、跳边非法、错 fact 非法、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/preparation-stage-edge.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/attempt-state.test.ts
git diff --check -- packages/sdk/src/session/domain/preparation-stage-edge.ts packages/sdk/test/fixtures/item-04/preparation-stage-edge.v1.json packages/sdk/test/item-04/preparation-stage-edge.test.ts
```

DoD：仅本切片；Port / CAS / Host=0；007 / 011 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 Port / CAS，或把 007 / 011 整页标 ready，或镜像 003 转移表时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 007 / 011 整页页首。
