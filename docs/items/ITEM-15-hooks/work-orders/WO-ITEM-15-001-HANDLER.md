# WO-ITEM-15-001-HANDLER Hook P0 handler Domain（无 bus / 不 persist）

> 本页是 ACT-ITEM-15-001 的 **001-HANDLER** 唯一开工入口。实现者只读本页、CTR-ITEM-15-022、CTR-001 `handler` 联合、CTR-007 `HOOK_HANDLER_UNAVAILABLE`。这是一份可独立观察的 **Domain** 切片：闭集 `{ handler }` → 冻结 P0 callback/command 或稳定错误。**不是** 001-G events。**不是** classify 微 WO。**不是** bus。**不是** persist。**不是** http/prompt 整信封。**不得把 15-001 / 10-002 / 08-004 整页标 ready。** 不得改 001-A～G 产品函数体。不得占用 `FX-ITEM-15-001`～`017`。字母名是 **`HANDLER`**，不要用 `H`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-15` / `ACT-ITEM-15-001` 切片 `15-001-HANDLER` / `CTR-ITEM-15-022` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 8/8 + 001-G 8/8；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `validateHookHandlerV1`。**不覆盖** events / timeout / bus / 001 整页 |
| 已完成前置 | `WO-ITEM-15-001-G` `done/accepted`。本刀不调用 001-A～G |
| 直接后继 | [`WO-ITEM-15-001-FILTER`](./WO-ITEM-15-001-FILTER.md) 领取 filter。001 整页仍 blocked |
| 迁移分类 | `适配复用` CTR-001 P0 handler 两变体 + ExactRef 姿势；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` CTR-001 P0 `callback` / `command` | **closed**（本刀 leftover 钉） |
| `02` bus / registry / persist | **out of scope** |
| `03` http/prompt 字段 / capability 求交 | **out of scope** |
| `04` 15-001 / 10-002 / 08-004 整页 | **out of scope** |

本页关闭 001 leftover 的 **HookDefinition.handler P0 闭集 Domain 半边**。不把 001 标 ready。

## 1. 功能与目标

给 Hook 注册一条同步 Domain 校验：closed `{ handler }` → 冻结 P0 handler 或稳定错误。不跑 bus，不写 persist，不读 `Date`。

### 1.1 leftover 钉

根闭集恰好一键：`handler`。`handler` 必须是 `Object.prototype` 数据描述符对象。

P0 两变体：

- `{ kind:"callback", callbackId }`：`callbackId` UTF-8 `1..256`，无 NUL / unpaired surrogate（合同 filter 字符串 leftover）
- `{ kind:"command", commandTemplateRef }`：`commandTemplateRef` 闭集 `{kind,id,revision}`，`kind="command-template"`，id UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`，revision `1..2147483647` 非 `-0`

P1 `kind` 为 `http` 或 `prompt` → `HOOK_HANDLER_UNAVAILABLE`（P0 不装配）。不验 P1 其余字段。

- extra-key / 缺键 / 未知 kind / 坏 callbackId / 坏 ref → `HOOK_OUTPUT_INVALID`
- 不发明 `HOOK_HANDLER_INVALID`。不发 `HOOK_CAPABILITY_DENIED` / `HOOK_BLOCKED`
- **禁止**调用 `validateHookEventsV1` / `classifyHookOutcomeV1` / `sha256Digest`
- 无 `Date`；不 import `session/**` / `host/` / `agent/**`

成功 `{ status:"ok", value:{ handler } }`，递归 freeze。

优先级：根信封 → handler 闭集 → kind → 变体字段。

### 1.2 非目标

events；timeoutMs；filter；bus；persist；001 整页。

## 2. 必要背景与系统边界

CTR-001：P0 只保证 callback/command；http/prompt 需 capability negotiation。CTR-007 已有 `HOOK_HANDLER_UNAVAILABLE`。架构 `classifyPath` 只认 `hooks/domain/`。

## 3. 架构位置与调用链

```text
validateHookHandlerV1({ handler })
→ 根一键闭集
→ P0 callback/command 或 HOOK_HANDLER_UNAVAILABLE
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
docs/items/ITEM-15-hooks/work-orders/WO-ITEM-15-001-G.md
docs/items/ITEM-15-hooks/work-orders/WO-ITEM-15-001-HANDLER.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/hooks/domain/hook-handler.ts
packages/sdk/test/fixtures/item-15/hook-handler.v1.json
packages/sdk/test/item-15/p0/hook-handler.test.ts
```

禁止改 001-A～G 产品函数体。禁止占用 `FX-ITEM-15-001`～`017`。禁止把 001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。

禁止键：`fingerprint` / `execute` / `grant` / `path` / `events` / `filter` / `timeoutMs` / `retrySafety` / `deliveryKey` / `callback`（根上；handler 内 `callbackId` 合法）。

## 5. Contract

### CTR-ITEM-15-022

**Surface：** `packages/sdk/src/hooks/domain/hook-handler.ts#validateHookHandlerV1`。无 public export。

**输入 / 输出：** closed `{ handler }` → frozen P0 handler。

**稳定错误：** `HOOK_OUTPUT_INVALID`、`HOOK_HANDLER_UNAVAILABLE`。

**Mock / 消费方：** focused `FX-ITEM-15-018`。001-G 回归。后继 HookDefinition。不要冻 001 整页。

**版本：** `1`。bus / persist / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数。不 persist。

## 7. 验收

`hook-handler.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-15-018",contractVersion:1,cases:[...]}`。至少：

| id | expected |
|---|---|
| `legal-callback` | callback + 合法 `callbackId` → `ok` |
| `legal-command` | command + 合法 ref → `ok` |
| `extra-key` | 根 extra → `HOOK_OUTPUT_INVALID` |
| `p1-http` | `kind=http` → `HOOK_HANDLER_UNAVAILABLE` |
| `empty-callback-id` | `callbackId=""` → `HOOK_OUTPUT_INVALID` |

另证：command 错 kind 为 `HOOK_OUTPUT_INVALID`；源码不含 `validateHookEventsV1` / `sha256Digest` / `new Date` / `from "../../session` / `from "../../host`。001-G 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-15/p0/hook-handler.test.ts packages/sdk/test/item-15/p0/hook-events.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/hooks/domain/hook-handler.ts packages/sdk/test/item-15/p0/hook-handler.test.ts
git diff --check -- packages/sdk/src/hooks/domain/hook-handler.ts packages/sdk/test/fixtures/item-15/hook-handler.v1.json packages/sdk/test/item-15/p0/hook-handler.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；不调 001-G；不 persist
- [x] callback/command 合法；extra / 空 id 为 `HOOK_OUTPUT_INVALID`；http 为 `HOOK_HANDLER_UNAVAILABLE`
- [x] 不改 001-A～G 产品；001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 bus / persist / 把 001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认本页 `ready / ready`。001 整页仍 blocked。
2. 新建 `hook-handler.ts` + FX-018 + focused。
3. 跑 §7。不得 commit。
