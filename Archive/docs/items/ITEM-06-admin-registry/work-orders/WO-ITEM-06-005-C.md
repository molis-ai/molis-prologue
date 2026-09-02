# WO-ITEM-06-005-C ProductFunction freeze-entry 对账（消费 005-A，无 receipt）

> 本页是 ACT-ITEM-06-005 的 **005-C** 唯一开工入口。实现者只读本页、CTR-ITEM-06-014、已验收 005-A。不得改 `freeze-service.ts` / 005-A，不得复制 receipt FRAME/SHA，不得从 FrozenResourceReceipt 整张或 008 / 010 / 05-007 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-06` / `ACT-ITEM-06-005` 切片 `06-005-C` / `CTR-ITEM-06-014` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | 纯 Domain `verifyProductFunctionPrepareFreezeEntriesV1`：005-A 六键 + `functionEntries` + `contractEntries` → 一次 005-A，再对账 1+2 `{ref,expectedFingerprint}` exact。**不覆盖** persist、receiptDigest、snapshot/clock/capability、008 / 010 / 007 整页 |
| 已完成前置 | `WO-ITEM-06-005-A` `done/accepted` |
| 直接后继 | 独立切片 [`WO-ITEM-05-007-AK`](../../ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-AK.md) 已消费本页并 `done/accepted`。05-007 / 008 / 010 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 005-A 1+2 计划；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 005-A Function 1 + Contract 2 计划 | **closed**（本页只调一次） |
| `02` §3.5 / §4.2 entry 对账（ref + fingerprint） | **closed**（对 005-A 输出 exact，含 contract 已排序顺序） |
| `03` FrozenResourceReceipt snapshot / clock / capability / receiptDigest | **out of scope**（不打开整张 receipt；不改 freeze-service） |
| `04` prompt / validator descriptor 对账 | **out of scope**（005-A 计划不含 descriptor） |
| `05` 05-007 / 06-008 / 06-010 / 04-011 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 5/5；005-A 回归 6/6；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 / 008 / 010 整页仍 blocked。

**已完成。** 不得把 007 / 008 / 010 整页标 ready。不改 005-A / `freeze-service.ts`。不打开 FrozenResourceReceipt。

本页不是 FrozenResourceReceipt compiler。不得返回 `receiptDigest` / `capabilityContextDigest`。不得 `JSON.stringify` snapshot。

## 1. 功能与目标

005-A 已写死 Function 1 + Contract 2 的 `{ref, expectedFingerprint}` 计划。007 §4.2 要 entry 与 function/contract ref/fingerprint 一致。本刀只收这一对账，不打开整张 receipt：

- 外层闭集八键：005-A 六键 + `functionEntries` + `contractEntries`
- 一次 `compileProductFunctionPrepareFreezePlanV1`
- `functionEntries`：`Array.prototype` 密数组，`length===1`；元素闭集 `{ref, expectedFingerprint}`
- `contractEntries`：`Array.prototype` 密数组，`length===2`；元素同上
- 与 005-A `functionResources` / `contractResources` 逐条 `kind/id/revision` + fingerprint exact（contract 顺序必须已是 005-A 排序）
- extra-key / 005-A error / 长度不等 / 顺序或 fingerprint 不等：`ADMIN_INPUT_INVALID`
- 成功返回冻结 005-A value（fresh `{ functionResources, contractResources }`）

### 1.1 非目标

改 005-A；persist；receiptDigest；AdminSnapshot 整张；descriptor；008 / 010 / 007 整页。

## 2. 必要背景与系统边界

ITEM-06 独占 `packages/sdk/src/kernel/admin/**` 与 `packages/sdk/test/item-06/**`。只调用 005-A。无 I/O、无 Promise、无 `Date`。不 import `freeze-service.ts`。

## 3. 架构位置与调用链

```text
verifyProductFunctionPrepareFreezeEntriesV1(八键)
→ 一次 005-A(前六键)
→ closed decode functionEntries[1] + contractEntries[2]
→ exact 对账 005-A 计划
→ frozen { functionResources, contractResources }
```

### 3.1 只读 accepted source

005-A；05-007 §3.5 / §4.2 entry 句。禁止占用 `FX-ITEM-06-001`～`011`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-06-admin-registry/contract.md
docs/items/ITEM-06-admin-registry/behavior.md
docs/items/ITEM-06-admin-registry/README.md
docs/items/ITEM-06-admin-registry/work-orders/WO-ITEM-06-005.md
docs/items/ITEM-06-admin-registry/work-orders/WO-ITEM-06-005-A.md
docs/items/ITEM-06-admin-registry/work-orders/WO-ITEM-06-005-C.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
packages/sdk/src/kernel/admin/prepare-freeze-entries.ts
packages/sdk/test/fixtures/item-06/prepare-freeze-entries.v1.json
packages/sdk/test/item-06/prepare-freeze-entries.test.ts
```

禁止改 007 / 008 / 010 / 04-011 整页页首；禁止改 005-A / `freeze-service.ts`。数字字面不得使用下划线。源码不得出现 `callContext`。

数组必须是 `Array.prototype` 且只含 enumerable data index。entry 闭集恰好 `ref` + `expectedFingerprint`。

## 5. Contract

### CTR-ITEM-06-014

**Surface：** `packages/sdk/src/kernel/admin/prepare-freeze-entries.ts#verifyProductFunctionPrepareFreezeEntriesV1`。无 public export。

**输入 / 输出：** 005-A 六键 + 两数组 → `{ status:"ok", value:{ functionResources, contractResources } }` 或 `{ status:"error", code:"ADMIN_INPUT_INVALID" }`。

**稳定错误：** `ADMIN_INPUT_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-06-012`。后继 007 BindingV1 消费 / persist。

**版本：** `1`。改 005-A / freeze-service / 007 整页进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。005-A 最多一次。无 `Date`。N/A：Host secret。

## 7. 验收

`prepare-freeze-entries.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-06-012",contractVersion:1,cases:[...]}`。至少：extra-key。live：1+2 exact 对账成功；extra-key / 长度不等 / fingerprint 不等为 `ADMIN_INPUT_INVALID`。005-A 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-06/prepare-freeze-entries.test.ts packages/sdk/test/item-06/prepare-freeze-plan.test.ts
git diff --check -- packages/sdk/src/kernel/admin/prepare-freeze-entries.ts packages/sdk/test/fixtures/item-06/prepare-freeze-entries.v1.json packages/sdk/test/item-06/prepare-freeze-entries.test.ts
```

DoD：仅本切片；007 / 008 / 010 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要改 005-A、freeze-service、或把 007 / 008 / 010 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 加 Domain + focused。
3. 跑 §7。
