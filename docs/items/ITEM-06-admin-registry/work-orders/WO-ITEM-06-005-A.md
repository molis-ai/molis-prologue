# WO-ITEM-06-005-A ProductFunction freeze-plan domain（§3.5 1+2 组合，无 persist）

> 本页是 ACT-ITEM-06-005 的 **005-A** 唯一开工入口。实现者只读本页、CTR-ITEM-06-012、以及 05-007 §3.5 已写死的 Function 一 entry / Contract 两 distinct entries。不得从 freeze-service persist、capability digest、008 / 010 整页或 05-007 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-06` / `ACT-ITEM-06-005` 切片 `06-005-A` / `CTR-ITEM-06-012` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | 纯 Domain `compileProductFunctionPrepareFreezePlanV1`：闭集六键 → Function 1 entry + Contract 2 sorted distinct entries。**不覆盖** freeze persist、two-pass、capability digest、008 / 010 整页 |
| 已完成前置 | `WO-ITEM-06-005` / `004-B` `done/accepted`。本刀不改 `freeze-service.ts` |
| 直接后继 | 独立切片 [`WO-ITEM-06-005-C`](./WO-ITEM-06-005-C.md) 对账声称 1+2 entries。05-007 / 008 / 010 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `全新实现` 已写死 1+2 组合；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 05-007 §3.5 Function 1 / Contract 2 distinct + id code-unit 排序 | **closed**（本页按已写死规则收口 ITEM-06 Domain owner） |
| `02` freeze persist / two-pass / Clock | **out of scope**（005） |
| `03` capability digest / owner / callback | **out of scope**（composition 注入，App 不交） |
| `04` 05-007 / 06-008 / 06-010 / 04-011 / 12-009 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 6/6；004-B 回归 7/7；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 / 008 / 010 整页仍 blocked。

**已完成。** 不得实现 persist / capability digest / two-pass。不得把 007 / 008 / 010 整页标 ready。非法只发 `ADMIN_INPUT_INVALID`。

## 1. 功能与目标

给 ProductFunction prepare freeze 一条同步 Domain 计划编译：closed 六键 → 冻结两束 resources 或稳定错误。不读 Host，不写 Store，不算 bundle digest。

05-007 §3.5 已写死、且指定 ITEM-06 为 same-kind freeze owner：

- Function bundle 必须 exact 一个 `product-function` entry
- Contract bundle 必须含 input/output 两个 **distinct** exact refs
- Contract entries 按 **id UTF-16 code-unit、再 revision** 排序为 exact 2
- same ref 不能同时做 input 与 output → 非法
- `canonicalExactRefBytes` throw 映射为本页码，源码不得出现 `ADMIN_INPUT_INVALID` 以外的透传（本页只发 `ADMIN_INPUT_INVALID`）
- fingerprint 已是 `sha256:` + 64 lowercase hex
- 不把 `capabilityContextDigest` / owner / callback 放进闭集

extra-key / 缺字段 / 非法 ref / 非法 digest / 同 ref / 禁止键 `capabilityContextDigest` / `owner` / `callback` / `execute` / `fingerprint` / `ownerNamespaceDigest` → `ADMIN_INPUT_INVALID`。

成功输出冻结：

```text
{
  functionResources: [{ ref, expectedFingerprint }],
  contractResources: [{ ref, expectedFingerprint }, { ref, expectedFingerprint }]
}
```

### 1.1 非目标

freeze persist / two-pass / lease；capability digest；008 matrix；010 public；05-007 整页。

## 2. 必要背景与系统边界

05-007 整页仍 blocked。§3.5 1+2 组合只依赖已验收 ExactRef 与已写死排序/distinct，是 06-005 之后最近可解的 freeze Port 合同纠偏。

ITEM-06 独占 `packages/sdk/src/kernel/admin/**` 与 `packages/sdk/test/item-06/**`。本刀不改 `freeze-service.ts`。

## 3. 架构位置与调用链

```text
compileProductFunctionPrepareFreezePlanV1({ functionRef, functionFingerprint, inputContractRef, inputContractFingerprint, outputContractRef, outputContractFingerprint })
→ closed decode
→ ExactRef bytes + digest 闸
→ distinct + id/revision 排序
→ frozen 两束 或 ADMIN_INPUT_INVALID
```

无 I/O、无 Promise、无 `Date`。不 import `freeze-service.ts` / application / Host。

### 3.1 只读 accepted source

05-007 §3.5；`canonicalExactRefBytes`；CTR-ITEM-06-005 已命名 `ADMIN_INPUT_INVALID`。禁止发明新码。禁止占用 `FX-ITEM-06-001`～`009`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-06-admin-registry/contract.md
docs/items/ITEM-06-admin-registry/behavior.md
docs/items/ITEM-06-admin-registry/README.md
docs/items/ITEM-06-admin-registry/work-orders/WO-ITEM-06-005.md
docs/items/ITEM-06-admin-registry/work-orders/WO-ITEM-06-005-A.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
packages/sdk/src/kernel/admin/prepare-freeze-plan.ts
packages/sdk/test/fixtures/item-06/prepare-freeze-plan.v1.json
packages/sdk/test/item-06/prepare-freeze-plan.test.ts
```

禁止改 007 / 008 / 010 / 04-011 / 12-009 整页页首；禁止改 `freeze-service.ts`。

root 闭集：`functionRef`、`functionFingerprint`、`inputContractRef`、`inputContractFingerprint`、`outputContractRef`、`outputContractFingerprint`。

## 5. Contract

### CTR-ITEM-06-012

**Surface：** `packages/sdk/src/kernel/admin/prepare-freeze-plan.ts#compileProductFunctionPrepareFreezePlanV1`。无 public export。

**输入 / 输出：** closed 六键 → frozen `{ functionResources, contractResources }` 或 `{ status:"error", code }`。

**稳定错误：** `ADMIN_INPUT_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-06-010`。后继 freeze Port。

**版本：** `1`。persist / capability digest / 007 整页进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock。无 `Date`。不写 bundle row。

## 7. 验收

`prepare-freeze-plan.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-06-010",contractVersion:1,cases:[...]}`。至少：一组合法（含需重排的 contract 顺序）、同 ref 非法、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-06/prepare-freeze-plan.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-06/delete-capability.test.ts
git diff --check -- packages/sdk/src/kernel/admin/prepare-freeze-plan.ts packages/sdk/test/fixtures/item-06/prepare-freeze-plan.v1.json packages/sdk/test/item-06/prepare-freeze-plan.test.ts
```

DoD：仅本切片；persist / Host=0；007 / 008 / 010 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 persist / capability digest，或把 007 / 008 / 010 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 007 / 008 / 010 整页页首。
