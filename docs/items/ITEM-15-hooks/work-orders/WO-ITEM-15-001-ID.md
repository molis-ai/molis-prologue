# WO-ITEM-15-001-ID HookDefinition identity Domain（无 timeout / 无 bus）

> 本页是 ACT-ITEM-15-001 的 **001-ID** 唯一开工入口。实现者只读本页、CTR-ITEM-15-024、CTR-001 `id`/`version`/`priority`、已验收 [`001-B`](./WO-ITEM-15-001-B.md) leftover 与合同「字符串 filter/annotation 各字段 UTF-8 ≤256」。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ id, version, priority }` → 冻结 identity 或稳定错误。**不是** 001-B 再排序。**不是** timeoutMs。**不是** classify 微 WO。**不是** bus。**不是** persist。**不得把 15-001 / 10-002 / 08-004 整页标 ready。** 不得改 001-A～G / HANDLER / FILTER 产品函数体。不得占用 `FX-ITEM-15-001`～`019`。字母名是 **`ID`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-15` / `ACT-ITEM-15-001` 切片 `15-001-ID` / `CTR-ITEM-15-024` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 10/10 + FILTER 8/8；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `validateHookIdentityV1`。**不覆盖** timeout / capabilityIsland / bus / 001 整页 |
| 已完成前置 | `WO-ITEM-15-001-FILTER` `done/accepted`。本刀不调用 001-A～G / HANDLER / FILTER / 001-B |
| 直接后继 | [`WO-ITEM-15-001-DEF`](./WO-ITEM-15-001-DEF.md) 领取 P0 信封。leftover timeout / registry / bus 仍开。001 整页仍 blocked |
| 迁移分类 | `适配复用` 001-B id/priority leftover + Item 字符串 leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` CTR-001 `id`/`version`/`priority` + 001-B leftover | **closed**（本刀 leftover 钉） |
| `02` timeoutMs 数值界 / capabilityIsland / bus / persist | **out of scope** |
| `03` 001-B 排序 / events / handler / filter | **out of scope** |
| `04` 15-001 / 10-002 / 08-004 整页 | **out of scope** |

本页关闭 001 leftover 的 **HookDefinition identity 三键 Domain** 半边。不把 001 标 ready。timeout / registry / bus 仍开。

## 1. 功能与目标

给 Hook 注册一条同步 Domain 校验：closed `{ id, version, priority }` → 冻结 identity 或稳定错误。不跑 bus，不写 persist，不读 `Date`，不算 digest。

### 1.1 leftover 钉

根闭集恰好三键：`id`、`version`、`priority`。必须是 `Object.prototype` 数据描述符对象。

- `id` leftover 钉自 001-B：非空 string，UTF-8 `1..256`，无 NUL / unpaired surrogate
- `version` leftover 钉自同一 Item 字符串 leftover（filter / annotation / `callbackId`）：UTF-8 `1..256`，无 NUL / unpaired surrogate。不发明 semver 解析器
- `priority` leftover 钉自 001-B：`Number.isInteger`、finite、safe integer、禁止 `-0`。不另钉上下界

- extra-key / 缺键 / 非对象 / 空串 / 坏 UTF-8 / 非整数 / `-0` → `HOOK_OUTPUT_INVALID`
- 不发明 `HOOK_IDENTITY_INVALID` / `HOOK_ORDER_INPUT_INVALID`。不发 `HOOK_EVENT_UNSUPPORTED` / `HOOK_HANDLER_UNAVAILABLE` / `HOOK_TIMEOUT`
- **禁止**调用 `orderHooksV1` / `validateHookEventsV1` / `validateHookHandlerV1` / `validateHookFilterV1` / `sha256Digest`
- 无 `Date`；不 import `session/**` / `host/` / `agent/**`

成功 `{ status:"ok", value:{ id, version, priority } }`，递归 freeze。

### 1.2 非目标

timeoutMs；capabilityIsland；events / handler / filter；001-B 排序；bus；persist；001 整页。

## 2. 必要背景与系统边界

CTR-001 写死 HookDefinition 必有 `id` / `version` / `priority`。001-B 已把排序键 `id`/`priority` 钉成 UTF-8 `1..256` 与安全整数。本刀只收定义侧 identity，不排序。架构 `classifyPath` 只认 `hooks/domain/`。

## 3. 架构位置与调用链

```text
validateHookIdentityV1({ id, version, priority })
→ 根三键闭集
→ id/version 字符串 leftover + priority 安全整数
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
docs/items/ITEM-15-hooks/work-orders/WO-ITEM-15-001-FILTER.md
docs/items/ITEM-15-hooks/work-orders/WO-ITEM-15-001-ID.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/hooks/domain/hook-identity.ts
packages/sdk/test/fixtures/item-15/hook-identity.v1.json
packages/sdk/test/item-15/p0/hook-identity.test.ts
```

禁止改 001-A～G / HANDLER / FILTER 产品函数体。禁止占用 `FX-ITEM-15-001`～`019`。禁止把 001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。

禁止键：`fingerprint` / `callback` / `execute` / `grant` / `path` / `events` / `handler` / `filter` / `timeoutMs` / `retrySafety` / `deliveryKey` / `registrationSequence` / `capabilityIsland`。

## 5. Contract

### CTR-ITEM-15-024

**Surface：** `packages/sdk/src/hooks/domain/hook-identity.ts#validateHookIdentityV1`。无 public export。

**输入 / 输出：** closed `{ id, version, priority }` → frozen identity。

**稳定错误：** `HOOK_OUTPUT_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-15-020`。001-FILTER 回归。后继 HookDefinition。不要冻 001 整页。

**版本：** `1`。timeout / bus / persist / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数。不 persist。

## 7. 验收

`hook-identity.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-15-020",contractVersion:1,cases:[...]}`。至少：

| id | expected |
|---|---|
| `legal-identity` | 三键合法 → `ok` |
| `extra-key` | 根 extra → `HOOK_OUTPUT_INVALID` |
| `empty-id` | `id=""` → `HOOK_OUTPUT_INVALID` |
| `empty-version` | `version=""` → `HOOK_OUTPUT_INVALID` |
| `fraction-priority` | `priority=1.5` → `HOOK_OUTPUT_INVALID` |
| `timeout-key` | 根含 `timeoutMs` → `HOOK_OUTPUT_INVALID` |

另证：`priority=0` 合法；`priority=-0` 非法；源码不含 `orderHooksV1` / `validateHookEventsV1` / `validateHookHandlerV1` / `validateHookFilterV1` / `sha256Digest` / `new Date` / `from "../../session` / `from "../../host`。001-FILTER 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-15/p0/hook-identity.test.ts packages/sdk/test/item-15/p0/hook-filter.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/hooks/domain/hook-identity.ts packages/sdk/test/item-15/p0/hook-identity.test.ts
git diff --check -- packages/sdk/src/hooks/domain/hook-identity.ts packages/sdk/test/fixtures/item-15/hook-identity.v1.json packages/sdk/test/item-15/p0/hook-identity.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；不调 001-B / G / HANDLER / FILTER；不 persist
- [x] 合法三键 → ok；empty / extra / `-0` / `timeoutMs` 为 `HOOK_OUTPUT_INVALID`
- [x] 不改 001-A～G / HANDLER / FILTER 产品；001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 timeout 数值界 / bus / persist / 把 001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001 整页保持 blocked。
