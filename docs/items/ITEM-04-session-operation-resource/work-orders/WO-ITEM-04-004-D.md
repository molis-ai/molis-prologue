# WO-ITEM-04-004-D ProductFunction begin after-record domain（一次 create+prepare-attempt，无 CAS）

> 本页是 ACT-ITEM-04-004 的 **004-D** 唯一开工入口。实现者只读本页、CTR-ITEM-04-026、已验收 `createOperation` / `transitionOperation(prepare-attempt)`、以及 05-007「一次 aggregate 创建 Operation+Attempt prepared」。不得从 Store CAS、Clock Port、004 Application 或 011 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-004` 切片 `04-004-D` / `CTR-ITEM-04-026` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | 纯 Domain `proposeProductFunctionPreparationBeginV1`：闭集 `{ intent, nowMs }` → 一次 after-record 投影。**不覆盖** Store CAS、Clock sample、Port、007 整页 |
| 已完成前置 | `WO-ITEM-04-004-C` / `003` / `003-B` `done/accepted`。本刀不改 `operation.ts` / `transitions.ts` / `operation-service.ts` |
| 直接后继 | 05-007 整页仍 blocked。不得把它或 011 / 12-009 标 ready |
| 迁移分类 | `全新实现` 组合已验收 create+prepare-attempt；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 05-007 一次 CAS 的 Domain after-record | **closed**（本页组合已验收 create + `prepare-attempt`） |
| `02` Store / Clock / lease CAS | **out of scope**（004 Application） |
| `03` 003 转移表扩写 | **out of scope**（禁止改 `transitions.ts`） |
| `04` 05-007 / 04-011 / 12-009 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 6/6；004-C 回归 6/6；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 / 011 整页仍 blocked。

**已完成。** 不得实现 Store CAS / Clock。不得把 007 / 011 整页标 ready。非法只发 `OPERATION_INVALID`。不改 `transitions.ts`。

## 1. 功能与目标

给 ProductFunction `begin` 一条同步 Domain 提案：closed `{ intent, nowMs }` → 冻结 after 投影或稳定错误。不读 Host，不写 Store。

05-007 已写死、且指定 ITEM-04 为唯一 aggregate writer：

- 一次逻辑提案必须同时得到 Operation + Attempt `prepared`，调用方不得顺序写两 row
- 本刀只组合已验收 `createOperation`（`kind=product_function`）与 `transitionOperation({kind:"prepare-attempt"})`
- `intent` 只交给已验收 `compileProductFunctionPreparationBeginIntentV1`
- `nowMs` 走 `canonicalSafeIntegerDecimalBytes` 且 `0..9007199254740991`，禁止 `-0`
- create 的 `createdAtMs=nowMs`，`inputFingerprint=intent.inputValueFingerprint`
- 成功 after：Operation `state=running` revision `2`；Attempt `state=prepared` ordinal `1` revision `1`
- 派生 `preparationStage="operation_prepared"`（facts 前缀空，本刀不存 facts）

extra-key / 缺字段 / 非法 intent / 非法 nowMs / 禁止键 `callback` / `execute` / `lease` / `clock` / `fingerprint` / `Date` → `OPERATION_INVALID`。

成功冻结：

```text
{
  operationRef, attemptRef, sessionRef,
  operationState: "running",
  attemptState: "prepared",
  attemptOrdinal: 1,
  preparationStage: "operation_prepared",
  inputFingerprint, createdAtMs
}
```

### 1.1 非目标

Store CAS / Clock Port / lease；扩写 003 转移表；recordStage facts；007 整页。

## 2. 必要背景与系统边界

05-007 整页仍 blocked。一次 after-record 只依赖已验收 create/transition/004-C，是 CAS 最近可解 Domain 半边。

ITEM-04 独占 `packages/sdk/src/session/**` 与 `packages/sdk/test/item-04/**`。

## 3. 架构位置与调用链

```text
proposeProductFunctionPreparationBeginV1({ intent, nowMs })
→ compileProductFunctionPreparationBeginIntentV1(intent)
→ createOperation(product_function)
→ transitionOperation(prepare-attempt)
→ frozen after 投影 或 OPERATION_INVALID
```

无 I/O、无 Promise、无 `Date`。不 import `operation-service.ts` / Host / adapters。

### 3.1 只读 accepted source

004-C；`createOperation`；`transitionOperation`；`canonicalSafeIntegerDecimalBytes`；`OPERATION_INVALID`。禁止占用 `FX-ITEM-04-001`～`035`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-D.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
packages/sdk/src/session/domain/preparation-begin-proposal.ts
packages/sdk/test/fixtures/item-04/preparation-begin-proposal.v1.json
packages/sdk/test/item-04/preparation-begin-proposal.test.ts
```

禁止改 007 / 011 / 12-009 整页页首；禁止改 `transitions.ts` / `operation.ts` / `operation-service.ts`。

root 闭集：`intent`、`nowMs`。

## 5. Contract

### CTR-ITEM-04-026

**Surface：** `packages/sdk/src/session/domain/preparation-begin-proposal.ts#proposeProductFunctionPreparationBeginV1`。无 public export。

**输入 / 输出：** closed `{ intent, nowMs }` → frozen after 投影或 `{ status:"error", code }`。

**稳定错误：** `OPERATION_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-04-036`。后继 004 CAS Application。

**版本：** `1`。CAS / Port / 007 整页进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host。无 `Date`。不读 Clock Port。

## 7. 验收

`preparation-begin-proposal.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-04-036",contractVersion:1,cases:[...]}`。至少：一组合法（running + prepared ordinal 1）、非法 nowMs、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/preparation-begin-proposal.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/preparation-begin-intent.test.ts
git diff --check -- packages/sdk/src/session/domain/preparation-begin-proposal.ts packages/sdk/test/fixtures/item-04/preparation-begin-proposal.v1.json packages/sdk/test/item-04/preparation-begin-proposal.test.ts
```

DoD：仅本切片；007 / 011 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 Store / Clock，或把 007 / 011 整页标 ready，或改 `transitions.ts` 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 007 / 011 整页页首。
