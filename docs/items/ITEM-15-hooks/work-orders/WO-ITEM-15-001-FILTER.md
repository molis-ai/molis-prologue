# WO-ITEM-15-001-FILTER HookFilter Domain（无 bus / 不 persist）

> 本页是 ACT-ITEM-15-001 的 **001-FILTER** 唯一开工入口。实现者只读本页、CTR-ITEM-15-023、CTR-001 `filter?`、合同「字符串 filter 各字段 UTF-8 ≤256、数组各≤64」。这是一份可独立观察的 **Domain** 切片：闭集 `{ filter }` → 冻结 HookFilter 或稳定错误。**不是** 001-G events。**不是** HANDLER。**不是** classify 微 WO。**不是** bus。**不是** persist。**不得把 15-001 / 10-002 / 08-004 整页标 ready。** 不得改 001-A～G / HANDLER 产品函数体。不得占用 `FX-ITEM-15-001`～`018`。字母名是 **`FILTER`**，不要用 `H`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-15` / `ACT-ITEM-15-001` 切片 `15-001-FILTER` / `CTR-ITEM-15-023` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 8/8 + HANDLER 8/8；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `validateHookFilterV1`。**不覆盖** timeout / id / bus / 001 整页 |
| 已完成前置 | `WO-ITEM-15-001-HANDLER` `done/accepted`。本刀不调用 001-A～G / HANDLER |
| 直接后继 | [`WO-ITEM-15-001-ID`](./WO-ITEM-15-001-ID.md) 领取 identity。leftover timeout / registry / bus 仍开。001 整页仍 blocked |
| 迁移分类 | `适配复用` 合同 filter 三可选数组 + 001-G 数组姿势；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` CTR-001 `HookFilter` + 字符串/数组 leftover | **closed**（本刀 leftover 钉） |
| `02` bus / registry / persist | **out of scope** |
| `03` timeoutMs / id / version / capabilityIsland | **out of scope** |
| `04` 15-001 / 10-002 / 08-004 整页 | **out of scope** |

本页关闭 001 leftover 的 **HookDefinition.filter 闭集 Domain 半边**。不把 001 标 ready。

## 1. 功能与目标

给 Hook 注册一条同步 Domain 校验：closed `{ filter }` → 冻结 HookFilter 或稳定错误。不跑 bus，不写 persist，不读 `Date`。

### 1.1 leftover 钉

根闭集恰好一键：`filter`。`filter` 必须是 `Object.prototype` 数据描述符对象。

`filter` 可选键最多三枚，闭集：`subjectKinds` / `operationKinds` / `reasonCodes`。缺键合法。空对象 `{}` 合法。

每个出现的键：

- `Array.prototype`、dense、数据描述符、own keys 仅下标+`length`
- 长度 leftover 钉：`0..64`
- 成员 UTF-8 `1..256`，无 NUL / unpaired surrogate
- 成员必须唯一；重复 → `HOOK_OUTPUT_INVALID`

- extra-key / 非对象 / 非 dense / 超长 / 空串 / 坏 UTF-8 → `HOOK_OUTPUT_INVALID`
- 不发明 `HOOK_FILTER_INVALID`。不发 `HOOK_HANDLER_UNAVAILABLE` / `HOOK_EVENT_UNSUPPORTED`
- **禁止**调用 `validateHookEventsV1` / `validateHookHandlerV1` / `sha256Digest`
- 无 `Date`；不 import `session/**` / `host/` / `agent/**`

成功 `{ status:"ok", value:{ filter } }`，递归 freeze，数组保持输入序。只回写出现过的键。

### 1.2 非目标

timeoutMs；id/version；handler；bus；persist；001 整页。

## 2. 必要背景与系统边界

CTR-001 写死可选 `HookFilter` 三数组。合同 leftover：字符串 ≤256、数组 ≤64、未知字段 fail closed。架构 `classifyPath` 只认 `hooks/domain/`。

## 3. 架构位置与调用链

```text
validateHookFilterV1({ filter })
→ 根一键闭集
→ filter 0..3 可选数组
→ freeze 或 HOOK_OUTPUT_INVALID
```

无 public facade。无 Promise。无 Port。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-15-hooks/contract.md
docs/items/ITEM-15-hooks/behavior.md
docs/items/ITEM-15-hooks/README.md
docs/items/ITEM-15-hooks/work-orders/WO-ITEM-15-001.md
docs/items/ITEM-15-hooks/work-orders/WO-ITEM-15-001-HANDLER.md
docs/items/ITEM-15-hooks/work-orders/WO-ITEM-15-001-FILTER.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/hooks/domain/hook-filter.ts
packages/sdk/test/fixtures/item-15/hook-filter.v1.json
packages/sdk/test/item-15/p0/hook-filter.test.ts
```

禁止改 001-A～G / HANDLER 产品函数体。禁止占用 `FX-ITEM-15-001`～`018`。禁止把 001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。

禁止键：`fingerprint` / `callback` / `execute` / `grant` / `path` / `events` / `handler` / `timeoutMs` / `retrySafety` / `deliveryKey`。

## 5. Contract

### CTR-ITEM-15-023

**Surface：** `packages/sdk/src/hooks/domain/hook-filter.ts#validateHookFilterV1`。无 public export。

**输入 / 输出：** closed `{ filter }` → frozen HookFilter。

**稳定错误：** `HOOK_OUTPUT_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-15-019`。001-HANDLER 回归。后继 HookDefinition。不要冻 001 整页。

**版本：** `1`。bus / persist / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数。不 persist。

## 7. 验收

`hook-filter.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-15-019",contractVersion:1,cases:[...]}`。至少：

| id | expected |
|---|---|
| `legal-empty` | `filter={}` → `ok` |
| `legal-one-kind` | 单数组合法 → `ok` |
| `extra-key` | filter extra → `HOOK_OUTPUT_INVALID` |
| `empty-string` | 成员 `""` → `HOOK_OUTPUT_INVALID` |
| `duplicate` | 数组成员重复 → `HOOK_OUTPUT_INVALID` |

另证：根 extra 非法；源码不含 `validateHookEventsV1` / `validateHookHandlerV1` / `sha256Digest` / `new Date` / `from "../../session` / `from "../../host`。001-HANDLER 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-15/p0/hook-filter.test.ts packages/sdk/test/item-15/p0/hook-handler.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/hooks/domain/hook-filter.ts packages/sdk/test/item-15/p0/hook-filter.test.ts
git diff --check -- packages/sdk/src/hooks/domain/hook-filter.ts packages/sdk/test/fixtures/item-15/hook-filter.v1.json packages/sdk/test/item-15/p0/hook-filter.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；不调 HANDLER / 001-G；不 persist
- [x] 空 filter 合法；extra / 空串 / 重复为 `HOOK_OUTPUT_INVALID`
- [x] 不改 001-A～G / HANDLER 产品；001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 bus / persist / 把 001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认本页 `ready / ready`。001 整页仍 blocked。
2. 新建 `hook-filter.ts` + FX-019 + focused。
3. 跑 §7。不得 commit。
