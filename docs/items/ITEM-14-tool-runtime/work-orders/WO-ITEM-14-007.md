# WO-ITEM-14-007 技术任务书

> 本页是 ACT-ITEM-14-007 **父页**剩余 AskUser Pending 编排的唯一开工入口。**不得**新建 `007-B`。实现者只读本页 §0.7、CTR-ITEM-14-024、已验收 007-A、10-004-C `persistOpenPendingV1`。不得把 12-005 / 04-011 / 10-003 整页标 ready。不得 observation persist / ResultResource / waiting-input。不得占用 `FX-ITEM-14-003` / `FX-ITEM-14-005`。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-14` / `ACT-ITEM-14-007` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |

## 当前结论

007-A 已交付 Domain 输出放置。10-004-C `persistOpenPendingV1` 已验收普通 `text|single_choice|confirmation` 开行（`effect_approval` 才查 Effect）。本页 leftover 剩余唯一产品已交付 **`createAskUserBuiltin`**：duck-type `pending.persistOpenPending`，恰好一次开行。broker 不建 waiting state。effect_approval / write/command / observation persist **out of scope**。

## leftover（007 剩余唯一产品，已交付）

**已关闭：** 007-A `classifyToolOutputPlacementV1`。

**本轮明确不另冻：**

- **observation persist / ResultResource / 007-A projector 接线**：out of scope。
- **effect_approval / Grant / adjust**：10-004 pair。本页不得造 Effect。
- **waiting-input / 08 loop**：AskUser 不写 Run waiting。
- **007-B 字母页**：禁止。

### 0.7 剩余产品（本页 `ready/ready` 唯一 allowlist）

```text
createAskUserBuiltin({ pending })
  builtinId="ask-user"
  effectClass="user_visible_effect"
  invoke({ store, runtimeOwner, record, idempotencyKey })
→ record.kind ∈ {text,single_choice,confirmation}
→ duck-type pending.persistOpenPending({ store, runtimeOwner, record, idempotencyKey }) 恰好一次
→ 交回 persist 结果（ok 含 pendingRef；error 原样 PENDING_*）
```

`effect_approval` / extra `kind` write-file|edit-file|run-command|script|web-fetch → `TOOL_DISPATCH_UNAVAILABLE` 且 persist=0。extra `origin`/`path`/`fetch`/`hunk` 非法。factory 闭集键仅 `pending`。adapter 不得 import `agent/application` / `policy/**` / `host/**`。不得硬编码 `Date.now`。

**CTR-ITEM-14-024。** fixture `FX-ITEM-14-018`。不得占用 `FX-ITEM-14-003` / `005`。

允许修改：

```text
packages/sdk/src/tool/adapters/builtin/ask-user.ts
packages/sdk/test/fixtures/item-14/builtin-ask-user.v1.json
packages/sdk/test/item-14/p0/builtin-ask-user.test.ts
docs/items/ITEM-14-tool-runtime/work-orders/WO-ITEM-14-007.md
docs/items/ITEM-14-tool-runtime/contract.md
docs/items/ITEM-14-tool-runtime/behavior.md
docs/items/ITEM-14-tool-runtime/README.md
docs/items/ITEM-14-tool-runtime/plan.md
```

禁止改 007-A 产品、10-004 persist 产品、public `@prologue/sdk/tool`。不得新建 `007-B`。

## 1. 功能与目标

Deliver Single AskUser builtin and large-output projector with exact refs, bounded outputs, stable errors and evidence for the frozen ACT-ITEM-14-007 boundary.

> 候选描述。本 leftover 只冻 AskUser 开行半边。007-A 放置保持 accepted。

## 2. 必要背景与系统边界

AskUser 是 P0 builtin；业务状态归 ITEM-10 Pending。10-004-C 已能 persist 普通开行。本页只做 adapter 编排：校验闭集、拒绝 approval/command、调用一次 shipped persist。

## 3. 架构位置与调用链

```text
createAskUserBuiltin({ pending })
→ invoke 闭集
→ persistOpenPendingV1 duck-type
→ frozen persist result
```

## 4. 技术逻辑

见 §0.7。测试必须把 shipped `persistOpenPendingV1` 接到 duck-type 上，不得只测假 Port。007-A 回归绿。

## 5. Contract

本 leftover 冻结 CTR-ITEM-14-024。observation / Resource / `007-B` 不得由执行者补猜。

## 6. 行为与边界

覆盖：text 开行 persist=1；effect_approval persist=0；extra origin persist=0；缺 Port 方法 invoke=0。

## 7. 验收

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-14/p0/builtin-ask-user.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-14/p0/output-placement.test.ts
node scripts/check-architecture.mjs --verify-only
```

DoD：AskUser 一次 persistOpenPending；effect_approval persist=0；007-A 回归绿；无 `007-B`。

## 8. 失败与恢复

- 越出 §0.7 的 observation persist / Effect pair / `007-B` 属于越界。
- 不得借本页把 12-005 / 04-011 / 10-003 标 ready。

## 9. 开工顺序

1. 只实现 §0.7 allowlist。
2. focused `FX-ITEM-14-018` + 007-A 回归 + `ARCHITECTURE_VALID`。
3. 不得新建 `007-B`。
