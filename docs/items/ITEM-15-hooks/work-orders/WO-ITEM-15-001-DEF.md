# WO-ITEM-15-001-DEF HookDefinition P0 信封 Domain（无 timeout / 无 bus）

> 本页是 ACT-ITEM-15-001 的 **001-DEF** 唯一开工入口。实现者只读本页、CTR-ITEM-15-025、已验收 [`001-ID`](./WO-ITEM-15-001-ID.md)、[`001-G`](./WO-ITEM-15-001-G.md)、[`001-HANDLER`](./WO-ITEM-15-001-HANDLER.md)、[`001-E`](./WO-ITEM-15-001-E.md)、[`001-FILTER`](./WO-ITEM-15-001-FILTER.md)。这是一份可独立观察的 **组合 Domain** 切片：闭集 P0 HookDefinition 字段（无 timeout / capabilityIsland）→ 必须调用五份已验收 Domain。**不是** timeoutMs 数值界。**不是** 001-ID 再包一层。**不是** bus。**不是** persist。**不得把 15-001 / 10-002 / 08-004 整页标 ready。** 不得改 001-A～G / HANDLER / FILTER / ID 产品函数体。不得占用 `FX-ITEM-15-001`～`020`。字母名是 **`DEF`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-15` / `ACT-ITEM-15-001` 切片 `15-001-DEF` / `CTR-ITEM-15-025` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 8/8 + ID 10/10；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `validateHookDefinitionP0V1`。**不覆盖** timeout / capabilityIsland / bus / 001 整页 |
| 已完成前置 | `WO-ITEM-15-001-ID` `done/accepted`。本刀必须调用 ID / G / HANDLER / E / FILTER（filter 出现时） |
| 直接后继 | leftover HookSnapshot 核心信封已由 [`WO-ITEM-15-001-SNAP`](./WO-ITEM-15-001-SNAP.md) `done/accepted` 领取。leftover timeout / registry / bus / definitionFingerprint 仍开。001 整页仍 blocked。不得把 15-001 / 10-002 / 08-004 标 ready |
| 迁移分类 | `适配复用` 五份已验收 Domain 组合成 P0 信封；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` CTR-001 P0 字段 + 五份已验收 Domain | **closed**（本刀 leftover 钉） |
| `02` timeoutMs 数值界 / capabilityIsland / bus / persist | **out of scope** |
| `03` 001-B 排序 / 001-A outcome | **out of scope** |
| `04` 15-001 / 10-002 / 08-004 整页 | **out of scope** |

本页关闭 001 leftover 的 **P0 HookDefinition 信封 Domain** 半边。不把 001 标 ready。timeout / registry / bus 仍开。

## 1. 功能与目标

给 Hook 注册一条同步 Domain 校验：closed P0 字段 → 冻结 definition 或稳定错误。不跑 bus，不写 persist，不读 `Date`。

### 1.1 leftover 钉

根允许键：`id`、`version`、`priority`、`events`、`handler`、`retrySafety`、可选 `filter`。

必有六键：`id` / `version` / `priority` / `events` / `handler` / `retrySafety`。`filter` 缺席合法。

优先级：根信封 → identity → events → handler → retrySafety → filter（若出现）。

- **必须**调用 `validateHookIdentityV1({ id, version, priority })`
- **必须**调用 `validateHookEventsV1({ events })`
- **必须**调用 `validateHookHandlerV1({ handler })`
- **必须**调用 `classifyHookRetrySafetyV1({ retrySafety })`
- 若根有 `filter`：**必须**调用 `validateHookFilterV1({ filter })`
- 子 Domain 错误原样返回（`HOOK_OUTPUT_INVALID` / `HOOK_EVENT_UNSUPPORTED` / `HOOK_HANDLER_UNAVAILABLE`）
- 根 extra-key / 缺必填 / 含 `timeoutMs` / `capabilityIsland` → `HOOK_OUTPUT_INVALID`，子 Domain=0
- **禁止**调用 `orderHooksV1` / `classifyHookOutcomeV1` / `sha256Digest`
- 无 `Date`；不 import `session/**` / `host/` / `agent/**`

成功 `{ status:"ok", value:{ id, version, priority, events, handler, retrySafety, filter? } }`，递归 freeze。只回写出现过的 `filter`。

### 1.2 非目标

timeoutMs 数值界；capabilityIsland；001-B 排序；bus；persist；001 整页。

## 2. 必要背景与系统边界

CTR-001 写死 HookDefinition。P0 字段除 `timeoutMs` / `capabilityIsland` 外均已有独立 Domain。本刀只组合，不复制五份校验。架构 `classifyPath` 只认 `hooks/domain/`。

## 3. 架构位置与调用链

```text
validateHookDefinitionP0V1({ id, version, priority, events, handler, retrySafety, filter? })
→ 根闭集
→ validateHookIdentityV1
→ validateHookEventsV1
→ validateHookHandlerV1
→ classifyHookRetrySafetyV1
→ validateHookFilterV1? 
→ freeze 或子 Domain 错误
```

无 public facade。无 Promise。无 Port。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-15-hooks/contract.md
docs/items/ITEM-15-hooks/behavior.md
docs/items/ITEM-15-hooks/README.md
docs/items/ITEM-15-hooks/work-orders/WO-ITEM-15-001.md
docs/items/ITEM-15-hooks/work-orders/WO-ITEM-15-001-ID.md
docs/items/ITEM-15-hooks/work-orders/WO-ITEM-15-001-DEF.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/hooks/domain/hook-definition.ts
packages/sdk/test/fixtures/item-15/hook-definition.v1.json
packages/sdk/test/item-15/p0/hook-definition.test.ts
```

禁止改 001-A～G / HANDLER / FILTER / ID 产品函数体。禁止占用 `FX-ITEM-15-001`～`020`。禁止把 001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。

禁止键：`fingerprint` / `callback` / `execute` / `grant` / `path` / `timeoutMs` / `capabilityIsland` / `deliveryKey` / `registrationSequence`。

## 5. Contract

### CTR-ITEM-15-025

**Surface：** `packages/sdk/src/hooks/domain/hook-definition.ts#validateHookDefinitionP0V1`。无 public export。

**输入 / 输出：** closed P0 六/七键 → frozen definition。

**稳定错误：** `HOOK_OUTPUT_INVALID`、`HOOK_EVENT_UNSUPPORTED`、`HOOK_HANDLER_UNAVAILABLE`。

**Mock / 消费方：** focused `FX-ITEM-15-021`。001-ID 回归。后继 timeout / registry。不要冻 001 整页。

**版本：** `1`。timeout / bus / persist / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数。不 persist。

## 7. 验收

`hook-definition.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-15-021",contractVersion:1,cases:[...]}`。至少：

| id | expected |
|---|---|
| `legal-no-filter` | 六键合法 → `ok`，无 `filter` |
| `legal-filter` | 带空 `filter` → `ok` |
| `extra-timeout` | 根含 `timeoutMs` → `HOOK_OUTPUT_INVALID` |
| `p1-event` | `events` 含 P1 → `HOOK_EVENT_UNSUPPORTED` |
| `http-handler` | `handler.kind=http` → `HOOK_HANDLER_UNAVAILABLE` |
| `empty-id` | `id=""` → `HOOK_OUTPUT_INVALID` |

另证：源码含 `validateHookIdentityV1` / `validateHookEventsV1` / `validateHookHandlerV1` / `classifyHookRetrySafetyV1` / `validateHookFilterV1` 调用；不得含 `orderHooksV1` / `sha256Digest` / `new Date` / `from "../../session` / `from "../../host`。001-ID 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-15/p0/hook-definition.test.ts packages/sdk/test/item-15/p0/hook-identity.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/hooks/domain/hook-definition.ts packages/sdk/src/hooks/domain/hook-identity.ts packages/sdk/test/item-15/p0/hook-definition.test.ts
git diff --check -- packages/sdk/src/hooks/domain/hook-definition.ts packages/sdk/test/fixtures/item-15/hook-definition.v1.json packages/sdk/test/item-15/p0/hook-definition.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用五份已验收 Domain；不 persist
- [x] 无 filter 合法；timeoutMs extra / P1 event / http handler 映射稳定错误
- [x] 不改 ID / G / HANDLER / E / FILTER 产品；001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 timeout 数值界 / bus / persist / 把 001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001 整页保持 blocked。
