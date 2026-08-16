# WO-ITEM-15-001-B Hook order domain（priority / sequence / id，无 bus）

> 本页是 ACT-ITEM-15-001 的 **001-B** 唯一开工入口。实现者只读本页、CTR-ITEM-15-016、以及 CTR-ITEM-15-004 的全序。不得从 001 整页 registry、HookBus 或 001-A outcome 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-15` / `ACT-ITEM-15-001` 切片 `15-001-B` / `CTR-ITEM-15-016` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | 纯 Domain `orderHooksV1`：同一 snapshot 内全序。**不覆盖** registry、bus、filter、fingerprint |
| 已完成前置 | `WO-ITEM-15-001-A` `done/accepted`。本刀不消费其 outcome 函数 |
| 直接后继 | 001 整页 / bus 仍 blocked。不得把 15-001 整页 / 10-002 / 08-004 标 ready |
| 迁移分类 | `全新实现` 排序 reducer；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` CTR-ITEM-15-004 全序 | **closed**（本页收窄） |
| `02` 001 整页 HookDefinition / registry | **out of scope** |
| `03` HookBus / deliveryKey | **out of scope** |
| `04` 10-002 / 08-004 | **out of scope** |

**最终验收：`ACCEPT`。** focused 9/9；001-A 回归 9/9；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。001 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 bus / registry。不得把 001 / 10-002 / 08-004 整页标 ready。重复三元组非法，不靠输入下标冒充全序。

## 1. 功能与目标

给同一 snapshot 的 Hook 列表一条同步 Domain 排序：closed `{ hooks }` → 排序后的 hooks 或稳定错误。不 mint ref，不算 digest。

排序键固定：`priority` 升序 → `registrationSequence` 升序 → `id` 的 JS 字符串序（UTF-16）。

- 三元组 `{priority, registrationSequence, id}` 重复 → `HOOK_ORDER_INPUT_INVALID`（不能靠输入下标冒充全序）。
- 空列表成功，`hooks=[]`。

### 1.1 非目标

registry 赋 sequence；filter match；001-A outcome；bus；fingerprint；改 08/10/14 产品文件；public facade。

## 2. 必要背景与系统边界

CTR-ITEM-15-004：同一 snapshot 内按 priority 升序、registration sequence、Hook exact id 排序并串行执行。本刀只排序，不执行 handler。`registrationSequence` 是脚本已赋值整数，与 11-001-A 收已数好的 tokens 同姿势。

## 3. 架构位置与调用链

```text
orderHooksV1({ hooks })
→ decode closed hooks
→ unique triple check
→ sort
→ frozen { hooks }
```

无 I/O、无 Promise、无 `Date`。不 import 001-A。

### 3.1 只读 accepted source

CTR-ITEM-15-004。禁止占用 `FX-ITEM-15-002` 预留路径。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-15-hooks/contract.md
docs/items/ITEM-15-hooks/behavior.md
docs/items/ITEM-15-hooks/README.md
docs/items/ITEM-15-hooks/work-orders/WO-ITEM-15-001.md
docs/items/ITEM-15-hooks/work-orders/WO-ITEM-15-001-B.md
packages/sdk/src/hooks/domain/hook-order.ts
packages/sdk/test/fixtures/item-15/hook-order.v1.json
packages/sdk/test/item-15/p0/hook-order.test.ts
```

禁止改 001-A 产品文件、001 整页页首、`FX-ITEM-15-002`。

root 闭集：`hooks`（数组）。

每条 hook 闭集：`priority`（安全整数，禁 `-0`）、`registrationSequence`（安全整数，禁 `-0`）、`id`（非空字符串，UTF-8 1..256，无 NUL）。

extra-key / 缺字段 / 禁止键 `fingerprint` / `deliveryKey` / `definitionFingerprint` / `owner` / `callback` / `execute` / `grant` / `latest` → `HOOK_ORDER_INPUT_INVALID`。

输出 hooks 为输入条目的冻结副本，顺序=全序。成功 `{ status:"ok", value:{ hooks } }`。

## 5. Contract

### CTR-ITEM-15-016

**Surface：** `packages/sdk/src/hooks/domain/hook-order.ts#orderHooksV1`。无 public export。

**输入 / 输出：** closed `{ hooks }` → frozen `{ hooks }` 或 `{ status:"error", code }`。

**稳定错误：** `HOOK_ORDER_INPUT_INVALID`。本切片不发 `HOOK_REENTRANCY_LIMIT`。

**Mock / 消费方：** focused `FX-ITEM-15-012`。后继 001 bus。Memory ≠ Host。

**版本：** `1`。把 bus / fingerprint / 001 整页放进本切片，或把 15-001 / 10-002 / 08-004 整页标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock、handler。无 `Date`。

## 7. 验收

`hook-order.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-15-012",contractVersion:1,cases:[...]}`。至少：priority 升序、同 priority 用 sequence、同 priority+sequence 用 id、重复三元组非法、空列表、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-15/p0/hook-order.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-15/p0/hook-outcome.test.ts
git diff --check -- packages/sdk/src/hooks/domain/hook-order.ts packages/sdk/test/fixtures/item-15/hook-order.v1.json packages/sdk/test/item-15/p0/hook-order.test.ts
```

DoD：仅本切片；bus=0；001 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 bus、fingerprint 或把 15-001 / 10-002 / 08-004 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 001 整页页首。
