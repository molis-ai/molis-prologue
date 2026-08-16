# WO-ITEM-15-001-C Hook reentrancy domain（depth 8 / cycle，无 bus）

> 本页是 ACT-ITEM-15-001 的 **001-C** 唯一开工入口。实现者只读本页、CTR-ITEM-15-017、以及合同 L377 的 depth/cycle。不得从 001 整页 bus、001-A outcome 或 001-B order 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-15` / `ACT-ITEM-15-001` 切片 `15-001-C` / `CTR-ITEM-15-017` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | 纯 Domain `checkHookReentrancyV1`：depth≤8 且同 `hookRef+eventRef` 无环。**不覆盖** bus、delivery、fingerprint |
| 已完成前置 | `WO-ITEM-15-001-A` / `001-B` `done/accepted`。本刀不消费它们的函数 |
| 直接后继 | 001 整页 / bus 仍 blocked。不得把 15-001 整页 / 10-002 / 08-004 标 ready |
| 迁移分类 | `全新实现` 重入检查；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 合同 L377 depth=8 / cycle | **closed** |
| `02` 001 整页 HookBus | **out of scope** |
| `03` deliveryKey / fingerprint | **out of scope** |
| `04` 10-002 / 08-004 | **out of scope** |

**最终验收：`ACCEPT`。** focused 8/8；001-B 回归 9/9；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。001 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 bus / fingerprint。不得把 001 / 10-002 / 08-004 整页标 ready。depth 8 再推或同 pair cycle 为 `HOOK_REENTRANCY_LIMIT`。

## 1. 功能与目标

给 Hook 调用栈一条同步 Domain 检查：closed `{ stack, next }` → 下一 stack 或稳定错误。

- `stack` 为已进入的 `{ hookRef, eventRef }[]`；`next` 是即将进入的一对。
- `hookRef` / `eventRef`：非空字符串，UTF-8 1..256，无 NUL（与 001-B `id` 同姿势，不 mint ExactRef）。
- `stack.length === 8` 再推 `next` → `HOOK_REENTRANCY_LIMIT`。
- `stack` 已含相同 `hookRef+eventRef` → `HOOK_REENTRANCY_LIMIT`。
- 否则成功 `{ stack: [...stack, next] }`，长度 ≤8。
- 空 stack + next 成功，结果长度为 1。

### 1.1 非目标

bus 调度；001-A outcome；001-B order；fingerprint；改 08/10/14/29 产品文件；public facade。

## 2. 必要背景与系统边界

合同：「recursion depth 上限 8；检测相同 `hookRef,eventRef` cycle 立即 `HOOK_REENTRANCY_LIMIT`。」BEH-ITEM-15-010：达深度或同 event cycle 即停，不消耗无界预算。本刀不执行 handler。

## 3. 架构位置与调用链

```text
checkHookReentrancyV1({ stack, next })
→ decode closed stack / next
→ depth + cycle
→ frozen { stack }
```

无 I/O、无 Promise、无 `Date`。不 import 001-A/B。

### 3.1 只读 accepted source

合同 L377；CTR-ITEM-15-007 的 `HOOK_REENTRANCY_LIMIT`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-15-hooks/contract.md
docs/items/ITEM-15-hooks/behavior.md
docs/items/ITEM-15-hooks/README.md
docs/items/ITEM-15-hooks/work-orders/WO-ITEM-15-001.md
docs/items/ITEM-15-hooks/work-orders/WO-ITEM-15-001-C.md
packages/sdk/src/hooks/domain/hook-reentrancy.ts
packages/sdk/test/fixtures/item-15/hook-reentrancy.v1.json
packages/sdk/test/item-15/p0/hook-reentrancy.test.ts
```

禁止改 001-A/B 产品文件、001 整页页首。

root 闭集：`stack`、`next`。

frame 闭集：`hookRef`、`eventRef`。

`MAX_HOOK_REENTRANCY_DEPTH=8`。extra-key / 缺字段 / 禁止键 `fingerprint` / `callback` / `execute` / `grant` / `deliveryKey` → `HOOK_OUTPUT_INVALID`。

成功 `{ status:"ok", value:{ stack } }`，递归 freeze。本切片不发 `HOOK_BLOCKED`。

## 5. Contract

### CTR-ITEM-15-017

**Surface：** `packages/sdk/src/hooks/domain/hook-reentrancy.ts#checkHookReentrancyV1`。无 public export。

**输入 / 输出：** closed `{ stack, next }` → frozen `{ stack }` 或 `{ status:"error", code }`。

**稳定错误：** `HOOK_OUTPUT_INVALID`、`HOOK_REENTRANCY_LIMIT`。

**Mock / 消费方：** focused `FX-ITEM-15-013`。后继 001 bus。Memory ≠ Host。

**版本：** `1`。把 bus / fingerprint / 001 整页放进本切片，或把 15-001 / 10-002 / 08-004 整页标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock、handler。无 `Date`。

## 7. 验收

`hook-reentrancy.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-15-013",contractVersion:1,cases:[...]}`。至少：空 stack 推入、depth 7 推入成功、depth 8 再推失败、同 pair cycle、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-15/p0/hook-reentrancy.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-15/p0/hook-order.test.ts
git diff --check -- packages/sdk/src/hooks/domain/hook-reentrancy.ts packages/sdk/test/fixtures/item-15/hook-reentrancy.v1.json packages/sdk/test/item-15/p0/hook-reentrancy.test.ts
```

DoD：仅本切片；bus=0；001 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 bus、fingerprint 或把 15-001 / 10-002 / 08-004 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 001 整页页首。
