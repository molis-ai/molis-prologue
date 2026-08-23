# WO-ITEM-08-007 技术任务书

> 本页是 ACT-ITEM-08-007 **父页**剩余 Agent 投影订阅的唯一开工入口。**不得**新建 `007-C`。实现者只读本页 §0.7、CTR-ITEM-08-030、已验收 007-A/B、002 codec。不得把 12-005 / 04-011 / 08-006 整页标 ready。不得 public facade。不得 mint cursor / sequence。不得占用 `FX-ITEM-08-002`。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-08` / `ACT-ITEM-08-007` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | leftover review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 9/9 + 007-A 9/9 + 007-B 7/7；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M3` |

## 当前结论

007-A projector 与 007-B window 已 `done/accepted`。ITEM-04 ACT-006 canonical subscribe 已 `ready/done`。再冻「007-B 后再调 007-A」过薄。本页 leftover 剩余唯一产品是 **Application `subscribeProjectedAgentEventsV1`**：读 002 同行 leftover 钉 `runRef.sessionRef` → `event-stream` 身份，duck-type 已验收 subscribe Port，把 CanonicalEvent `kind`/`safePayload` 经 shipped `projectAgentEventV1` 投影。cursor mint / public `EventEnvelope` / pending **out of scope**。

独立切片 [`WO-ITEM-08-007-A`](./WO-ITEM-08-007-A.md) / [`WO-ITEM-08-007-B`](./WO-ITEM-08-007-B.md) 保持 `done/accepted`。禁止 `007-C`。08-004 / 08-006 不得借本页标 ready。

### 2026-08-23 leftover 核对（本轮；冻父页 leftover）

上一轮「不能冻」把 CanonicalEvent 映射与 stream 身份当成整页 ACT。本轮 **Contract/owner 纠偏**：ITEM-04 仍是 cursor/sequence 唯一 owner；本 leftover 只消费 duck-type subscribe，不 mint cursor、不收 `afterCursor`。wrapping 007-A+007-B 无 stream 身份仍过薄，不是本刀。剩余 08-owned unique 现可独立观察。

- **本 leftover 已交付。** 产品见 §0.7。
- **不得新建 `007-C`。**
- **不得占用** `FX-ITEM-08-002` / `011`～`027`。不得把 12-005 / 04-011 / 08-006 整页标 ready。

## leftover（007 剩余唯一产品，已交付）

**已关闭：** 007-A projector；007-B window。

**本轮明确不另冻：**

- **public `runtime.agent.subscribe` / `EventEnvelope` / pending：** out of scope。
- **cursor mint / `afterCursor` / sequence：** ITEM-04 owner，out of scope。
- **再包 007-B 后调 007-A、无 stream 身份：** 过薄，禁止。
- **007-C 字母页：** 禁止。

### 0.7 剩余产品（本页 `ready/done` 唯一 allowlist）

```text
subscribeProjectedAgentEventsV1({
  store, owner, subscribe, runRef, limit, bufferSize
})
→ window = validateAgentSubscribeWindowV1({ limit, bufferSize })
→ get AGENT_RUN_STORE_CODEC
→ streamRef leftover 钉 { kind:"event-stream", id:sessionRef.id, revision:1 }
→ captured subscribe.subscribe({ streamRef, bufferLimit: window.bufferSize })
→ 每个 CanonicalEvent 抽出 kind/safePayload + leftover 钉 runRef
   → projectAgentEventV1；失败则 projectAgentEventV1({ kind:"source-event-unknown", runRef })
```

闭集键恰好 `store, owner, subscribe, runRef, limit, bufferSize`。`subscribe.subscribe` 必须是可枚举 data-descriptor 函数；`Function.prototype.bind` 捕获一次。extra `origin`/`path`/`fetch`/`afterCursor`/`cursor`/`sequence`/`pending`/`Date`/`execute`/`grant`/`host` → `EVENT_INPUT_INVALID` 且 subscribe=0。缺 Run → `EVENT_INPUT_INVALID` 且 subscribe=0。007-B 错误原样且 subscribe=0。必须调用 shipped 007-A / 007-B，不得复制投影或 window 算术。architecture：application 只 import 同域 domain/application/ports/kernel。无 `Date`。不 import `session/**` / `host/`。

成功 `{ status:"ok", value }`，`value` 是 AsyncIterable，产出 007-A frozen 事件，不含 sequence/cursor/raw 正文。

**CTR-ITEM-08-030。** fixture `FX-ITEM-08-028`。不得占用 `FX-ITEM-08-002` / `011`～`027`。

允许修改：

```text
packages/sdk/src/agent/application/project-agent-event.ts
packages/sdk/test/fixtures/item-08/subscribe-agent-events.v1.json
packages/sdk/test/item-08/p0/subscribe-agent-events.test.ts
docs/items/ITEM-08-agent-loop-control/work-orders/WO-ITEM-08-007.md
docs/items/ITEM-08-agent-loop-control/contract.md
docs/items/ITEM-08-agent-loop-control/behavior.md
docs/items/ITEM-08-agent-loop-control/README.md
docs/items/ITEM-08-agent-loop-control/plan.md
```

禁止改 007-A/B 产品文件、001 lifecycle、public facade。不得新建 `007-C`。

## 验收

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-08/p0/subscribe-agent-events.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-08/p0/agent-event.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-08/p0/subscribe-window.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --noEmitOnError --target ES2024 --lib ES2024,DOM --module NodeNext --moduleResolution NodeNext --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --forceConsistentCasingInFileNames --resolveJsonModule --skipLibCheck false --types node,vitest/globals packages/sdk/src/agent/application/project-agent-event.ts packages/sdk/test/item-08/p0/subscribe-agent-events.test.ts
node scripts/check-architecture.mjs --verify-only
```

DoD：必须调用 shipped 007-A/B；缺 Run extra=0；无 `007-C`；无 `FX-ITEM-08-002`。

## 1. 功能与目标

给 Agent 一条 Application 订阅：closed 六键 → leftover 钉 stream 身份，duck-type 已验收 subscribe Port，把 CanonicalEvent 经 007-A 投影。不 mint cursor，不跑 public facade。

## 2. 必要背景与系统边界

007-A 只投影闭集 facts。007-B 只校 window。04-006 已能 subscribe `ExactRef<"event-stream">`。04 生产者把 stream `id` leftover 钉为 `sessionRef.id`、`revision` 钉 `1`。本页把 Run.sessionRef 接到那条身份，并把 journal 事件映射到 007-A。cursor / public envelope 仍归 04 / 后继。

## 3. 架构位置与调用链

见 §0.7。必须放在 `packages/sdk/src/agent/application/project-agent-event.ts`。

## 4. 技术逻辑

见 §0.7。测试：合法 Run 调 captured subscribe 一次且 streamRef 来自 sessionRef；extra origin subscribe=0；缺 Run subscribe=0；window 0 原样 007-B；007-A 合法 kind 投影；未知 kind → `source-event-unknown`。007-A/B 回归绿。

## 5. Contract

本 leftover 冻结 CTR-ITEM-08-030。public subscribe / cursor / `007-C` 不得由执行者补猜。

## 6. 行为与边界

覆盖：合法订阅；extra origin；missing run；window 越界；未知 CanonicalEvent kind。N/A：secret。无 `Date`。

## 7. 验收

见页首命令。focused `FX-ITEM-08-028` 9/9 + 007-A 9/9 + 007-B 7/7；isolated tsc 0；`ARCHITECTURE_VALID`。

## 8. 失败与恢复

- 越出 §0.7 的 public / cursor mint / `007-C` 属于越界。
- 不得借本页把 12-005 / 04-011 / 08-006 标 ready。

## 9. 开工顺序

1. 只实现 §0.7 allowlist。
2. focused `FX-ITEM-08-028` + 007-A/B 回归 + isolated tsc 0 + `ARCHITECTURE_VALID`。
3. 不得新建 `007-C`。
