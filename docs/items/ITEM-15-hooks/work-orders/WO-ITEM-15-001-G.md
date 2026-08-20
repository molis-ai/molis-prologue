# WO-ITEM-15-001-G Hook events 数组 Domain（无 bus / 不 persist）

> 本页是 ACT-ITEM-15-001 的 **001-G** 唯一开工入口。实现者只读本页、CTR-ITEM-15-021、CTR-001 `HookDefinition.events`、P0 `HookEventType` 七字面、合同「数组各≤64」。这是一份可独立观察的 **Domain** 切片：闭集 `{ events }` → 冻结 unique P0 event 数组或稳定错误。**不是** 001-A outcome。**不是** classify 微 WO。**不是** bus。**不是** persist。**不得把 15-001 / 10-002 / 08-004 整页标 ready。** 不得改 001-A～F 产品函数体。不得占用 `FX-ITEM-15-001`～`016`。字母是 **`G`**，不要用 `H`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-15` / `ACT-ITEM-15-001` 切片 `15-001-G` / `CTR-ITEM-15-021` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 8/8 + 001-F 8/8；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `validateHookEventsV1`。**不覆盖** handler / timeout / bus / 001 整页 |
| 已完成前置 | `WO-ITEM-15-001-F` `done/accepted`。本刀不调用 001-A～F |
| 直接后继 | [`WO-ITEM-15-001-HANDLER`](./WO-ITEM-15-001-HANDLER.md) 领取 P0 handler。001 整页仍 blocked |
| 迁移分类 | `适配复用` P0 七字面 + 合同数组≤64 + 002-K 数组姿势；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` P0 `HookEventType` 七字面 + 数组≤64 | **closed**（本刀 leftover 钉） |
| `02` bus / registry / persist | **out of scope** |
| `03` 001-A outcome / handler / timeout / filter | **out of scope** |
| `04` 15-001 / 10-002 / 08-004 整页 | **out of scope** |

本页关闭 001 leftover 的 **HookDefinition.events 数组 Domain 半边**。不把 001 标 ready。

## 1. 功能与目标

给 Hook 注册一条同步 Domain 校验：closed `{ events }` → 冻结 unique P0 event 数组或稳定错误。不跑 bus，不写 persist，不读 `Date`。

### 1.1 leftover 钉

- 根闭集恰好一键：`events`
- `events`：`Array.prototype`、dense、数据描述符、own keys 仅下标+`length`
- 长度 leftover 钉：`1..64`（合同「数组各≤64」）。空数组 / `length>64` → `HOOK_OUTPUT_INVALID`
- 成员必须是 P0 七字面：`PreToolUse` / `PostToolUse` / `PostToolUseFailure` / `SessionStart` / `SessionEnd` / `Stop` / `StopFailure`
- 成员必须唯一；重复 → `HOOK_OUTPUT_INVALID`
- P1 名或未知字面 → `HOOK_EVENT_UNSUPPORTED`（001-A leftover）
- extra-key / 非 dense / 非数组 → `HOOK_OUTPUT_INVALID`
- 不发明 `HOOK_EVENTS_INVALID`。不发 `HOOK_BLOCKED`
- **禁止**调用 `classifyHookOutcomeV1` / `orderHooksV1` / `sha256Digest`
- 无 `Date`；不 import `session/**` / `host/` / `agent/**`

成功 `{ status:"ok", value:{ events } }`，递归 freeze，保持输入序。

优先级：根信封 → 数组结构 / 空 / 超长 → 逐项字面 → 唯一性。

### 1.2 非目标

handler；timeoutMs；filter；bus；persist；001 整页。

## 2. 必要背景与系统边界

001 leftover 在 A～F 之后仍开 HookDefinition / registry / bus。`events` 是合同已写死的必填数组。P1 event 必须独立 minor，本刀当 unsupported。架构 `classifyPath` 只认 `hooks/domain/`。

## 3. 架构位置与调用链

```text
validateHookEventsV1({ events })
→ 根一键闭集
→ dense unique P0 event 1..64
→ freeze 或 HOOK_OUTPUT_INVALID / HOOK_EVENT_UNSUPPORTED
```

无 public facade。无 Promise。无 Port。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-15-hooks/contract.md
docs/items/ITEM-15-hooks/behavior.md
docs/items/ITEM-15-hooks/README.md
docs/items/ITEM-15-hooks/work-orders/WO-ITEM-15-001.md
docs/items/ITEM-15-hooks/work-orders/WO-ITEM-15-001-F.md
docs/items/ITEM-15-hooks/work-orders/WO-ITEM-15-001-G.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/hooks/domain/hook-events.ts
packages/sdk/test/fixtures/item-15/hook-events.v1.json
packages/sdk/test/item-15/p0/hook-events.test.ts
```

禁止改 001-A～F 产品函数体。禁止占用 `FX-ITEM-15-001`～`016`。禁止把 001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。

禁止键：`fingerprint` / `callback` / `execute` / `grant` / `path` / `handler` / `filter` / `timeoutMs` / `retrySafety` / `deliveryKey`。

## 5. Contract

### CTR-ITEM-15-021

**Surface：** `packages/sdk/src/hooks/domain/hook-events.ts#validateHookEventsV1`。无 public export。

**输入 / 输出：** closed `{ events }` → frozen unique P0 event 数组。

**稳定错误：** `HOOK_OUTPUT_INVALID`、`HOOK_EVENT_UNSUPPORTED`。

**Mock / 消费方：** focused `FX-ITEM-15-017`。001-F 回归。后继 HookDefinition。不要冻 001 整页。

**版本：** `1`。bus / persist / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数。不 persist。

## 7. 验收

`hook-events.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-15-017",contractVersion:1,cases:[...]}`。至少：

| id | expected |
|---|---|
| `legal-single` | `[PreToolUse]` → `ok` |
| `legal-two` | 两 P0 字面 → `ok` |
| `extra-key` | 根 extra → `HOOK_OUTPUT_INVALID` |
| `empty` | `[]` → `HOOK_OUTPUT_INVALID` |
| `p1-event` | `UserPromptSubmit` → `HOOK_EVENT_UNSUPPORTED` |

另证：重复 P0 为 `HOOK_OUTPUT_INVALID`；源码不含 `classifyHookOutcomeV1` / `sha256Digest` / `new Date` / `from "../../session` / `from "../../host`。001-F 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-15/p0/hook-events.test.ts packages/sdk/test/item-15/p0/registration-state.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/hooks/domain/hook-events.ts packages/sdk/test/item-15/p0/hook-events.test.ts
git diff --check -- packages/sdk/src/hooks/domain/hook-events.ts packages/sdk/test/fixtures/item-15/hook-events.v1.json packages/sdk/test/item-15/p0/hook-events.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；不调 001-A；不 persist
- [x] 单/双 P0 合法；空 / extra / 重复为 `HOOK_OUTPUT_INVALID`；P1 为 `HOOK_EVENT_UNSUPPORTED`
- [x] 不改 001-A～F 产品；001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 bus / persist / 把 001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认本页 `ready / ready`。001 整页仍 blocked。
2. 新建 `hook-events.ts` + FX-017 + focused。
3. 跑 §7。不得 commit。
