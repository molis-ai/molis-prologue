# WO-ITEM-15-001-E Hook retrySafety domain（pure|idempotent_by_delivery_key|non_idempotent，无 bus）

> 本页是 ACT-ITEM-15-001 的 **001-E** 唯一开工入口。实现者只读本页、CTR-ITEM-15-019、以及 CTR-ITEM-15-001 的 `retrySafety` 三字面。不得从 001 整页 bus、001-A～D 或 deliveryKey hash 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-15` / `ACT-ITEM-15-001` 切片 `15-001-E` / `CTR-ITEM-15-019` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | 纯 Domain `classifyHookRetrySafetyV1`：闭集 `{ retrySafety }`。**不覆盖** bus、deliveryKey hash、001 整页 |
| 已完成前置 | `WO-ITEM-15-001-A`～`001-D` `done/accepted`。本刀不调用它们 |
| 直接后继 | 001 整页仍 blocked。不得把 15-001 / 10-002 / 08-004 标 ready |
| 迁移分类 | `全新实现` retrySafety 分类；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` `retrySafety = pure \| idempotent_by_delivery_key \| non_idempotent` | **closed**（本页收窄到 `HOOK_OUTPUT_INVALID`） |
| `02` deliveryKey hash / fingerprint | **out of scope** |
| `03` 001-A～D / bus / registry | **out of scope** |
| `04` 10-002 / 08-004 / 15-001 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 8/8；001-D 回归 8/8；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。001 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 bus / deliveryKey hash。不得把 001 整页或 10-002 / 08-004 标 ready。未知字面与 extra-key 只发 `HOOK_OUTPUT_INVALID`。

## 1. 功能与目标

给 Hook 注册一条同步 Domain 分类：closed `{ retrySafety }` → 冻结字面量或稳定错误。不写 persist，不算 digest，不读 Date。

合同已写死：

- `retrySafety ∈ pure | idempotent_by_delivery_key | non_idempotent`
- 本切片把未知字面钉到已有码 `HOOK_OUTPUT_INVALID`，不发明 `HOOK_RETRY_SAFETY_INVALID`
- 本切片不发 `HOOK_CALLBACK_RETRY_UNSAFE`（那是 runtime reconciliation 码）

extra-key / 缺字段 / 未知字面 / 禁止键 `deliveryKey` / `fingerprint` / `callback` / `execute` / `grant` / `path` / `handler` / `filter` → `HOOK_OUTPUT_INVALID`。

成功 `{ status:"ok", value:{ retrySafety } }`，递归 freeze。

### 1.1 非目标

bus；deliveryKey hash；001-A～D；public facade。

## 2. 必要背景与系统边界

CTR-ITEM-15-001 已写死三字面。CTR-ITEM-15-007 / 015 已命名 `HOOK_OUTPUT_INVALID`。bus / deliveryKey 仍归 001 整页。

ITEM-15 独占 `packages/sdk/src/hooks/**` 与 `packages/sdk/test/item-15/**`。本刀产品代码只落在该 allowlist。

## 3. 架构位置与调用链

```text
classifyHookRetrySafetyV1({ retrySafety })
→ decode 闭集
→ pure | idempotent_by_delivery_key | non_idempotent
→ frozen { retrySafety } 或 HOOK_OUTPUT_INVALID
```

无 I/O、无 Promise、无 `Date`。不 import hook-outcome / hook-order / hook-reentrancy / hook-failure-policy。

### 3.1 只读 accepted source

CTR-ITEM-15-001 / 007。禁止发明 `HOOK_RETRY_SAFETY_INVALID`。禁止占用 `FX-ITEM-15-001`～`014`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-15-hooks/contract.md
docs/items/ITEM-15-hooks/behavior.md
docs/items/ITEM-15-hooks/README.md
docs/items/ITEM-15-hooks/work-orders/WO-ITEM-15-001.md
docs/items/ITEM-15-hooks/work-orders/WO-ITEM-15-001-E.md
packages/sdk/src/hooks/domain/retry-safety.ts
packages/sdk/test/fixtures/item-15/retry-safety.v1.json
packages/sdk/test/item-15/p0/retry-safety.test.ts
```

禁止改 001 整页页首为 ready；禁止改 08/10/12/13 产品文件；禁止改 001-A～D 产品文件。

root 闭集：`retrySafety`。

## 5. Contract

### CTR-ITEM-15-019

**Surface：** `packages/sdk/src/hooks/domain/retry-safety.ts#classifyHookRetrySafetyV1`。无 public export。

**输入 / 输出：** closed `{ retrySafety }` → frozen `{ retrySafety }` 或 `{ status:"error", code }`。

**稳定错误：** `HOOK_OUTPUT_INVALID`。本切片不发 `HOOK_CALLBACK_RETRY_UNSAFE` / `HOOK_BLOCKED`。

**Mock / 消费方：** focused `FX-ITEM-15-015`。后继 001 bus。Memory ≠ Host。

**版本：** `1`。把 bus / deliveryKey / 001 整页放进本切片，或把 15-001 / 10-002 / 08-004 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock、bus。无 `Date`。不写 receipt。

## 7. 验收

`retry-safety.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-15-015",contractVersion:1,cases:[...]}`。至少：`pure` 合法、`idempotent_by_delivery_key` 合法、`non_idempotent` 合法、未知字面非法、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-15/p0/retry-safety.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-15/p0/hook-failure-policy.test.ts
git diff --check -- packages/sdk/src/hooks/domain/retry-safety.ts packages/sdk/test/fixtures/item-15/retry-safety.v1.json packages/sdk/test/item-15/p0/retry-safety.test.ts
```

DoD：仅本切片；bus/deliveryKey=0；001 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 bus / deliveryKey hash / fingerprint，或把 15-001 / 10-002 / 08-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 001 页首。
