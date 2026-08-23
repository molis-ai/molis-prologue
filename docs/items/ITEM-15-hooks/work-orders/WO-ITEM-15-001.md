# WO-ITEM-15-001 技术任务书

> 本页是 ACT-ITEM-15-001 **父页**剩余 timeout 信封 Domain 的唯一开工入口。**不得**新建 `001-TIMEOUT`。实现者只读本页 §0.7、CTR-ITEM-15-038、已验收 DEF。不得把 12-005 / 04-011 / 03-010 整页标 ready。不得 registry / bus。不得占用 `FX-ITEM-15-001`～`010` / `033`。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-15` / `ACT-ITEM-15-001` |
| 设计状态 | `ready` |
| 执行状态 | `ready` |
| 优先级 / Milestone | `P0` / `M5` |

## 当前结论

**本 leftover 可开工。** 完整 ACT-001 仍不含 registry / bus。本页只冻 timeout 信封 Domain。

独立切片 [`WO-ITEM-15-001-A`](./WO-ITEM-15-001-A.md) / [`WO-ITEM-15-001-B`](./WO-ITEM-15-001-B.md) / [`WO-ITEM-15-001-C`](./WO-ITEM-15-001-C.md) / [`WO-ITEM-15-001-D`](./WO-ITEM-15-001-D.md) / [`WO-ITEM-15-001-E`](./WO-ITEM-15-001-E.md) / [`WO-ITEM-15-001-F`](./WO-ITEM-15-001-F.md) 已 `done/accepted`。独立切片 [`WO-ITEM-15-001-G`](./WO-ITEM-15-001-G.md) 已验收 leftover **HookDefinition.events 数组 Domain** 半边。独立切片 [`WO-ITEM-15-001-HANDLER`](./WO-ITEM-15-001-HANDLER.md) 已验收 leftover **HookDefinition.handler P0 闭集 Domain** 半边。独立切片 [`WO-ITEM-15-001-FILTER`](./WO-ITEM-15-001-FILTER.md) 已验收 leftover **HookDefinition.filter 闭集 Domain** 半边。独立切片 [`WO-ITEM-15-001-ID`](./WO-ITEM-15-001-ID.md) 已验收 leftover **HookDefinition identity 三键 Domain** 半边。独立切片 [`WO-ITEM-15-001-DEF`](./WO-ITEM-15-001-DEF.md) 已验收 leftover **P0 HookDefinition 信封 Domain** 半边。独立切片 [`WO-ITEM-15-001-SNAP`](./WO-ITEM-15-001-SNAP.md) 已验收 leftover **HookSnapshot 核心信封 Domain** 半边（闭集恰好 `{ schemaVersion, ref, state, revision, definition, registrationSequence }`；必须抽出 `{ state }` 调用 001-F；必须抽出 nested `definition` 调用 DEF；`schemaVersion` leftover 钉数字 `1`；`ref` leftover 钉 ExactRef `"hook"`；`revision` leftover 钉整数 `1..2147483647` 非 `-0` 且不要求等于 `ref.revision`；`registrationSequence` leftover 钉安全整数禁 `-0`（`0` 合法，不发明 `2147483647` 上界）；`definitionFingerprint` extra；不解 persist / timeout / digest / 001-B / 缺 definition 退回 DEF / 整包喂 DEF / 001 整页）。独立切片 [`WO-ITEM-15-001-RCPT`](./WO-ITEM-15-001-RCPT.md) 已验收 leftover **HookReceipt 核心信封 Domain** 半边（闭集恰好 `{ schemaVersion, ref, hookRef, sourceEventRef, state, replayed }`；`schemaVersion` leftover 钉数字 `1`；三枚 ExactRef leftover；`state` leftover 钉六字面；`replayed` leftover 钉 boolean；`deliveryKey` extra；`effectRef` extra 仍为本刀 extra；wrapping leftover 已由 001-JOIN 验收；extra-effect 仍为本刀 extra；不解 persist / timeout / digest / leftover 钉 deliveryKey identity / 抽出 SNAP / 001 整页）。独立切片 [`WO-ITEM-15-001-ATTEMPT`](./WO-ITEM-15-001-ATTEMPT.md) 已验收 leftover **HookReceipt handlerAttemptRef 信封 Domain** 半边（闭集恰好 RCPT 六键 + `handlerAttemptRef`；必须抽出 RCPT 六键；`handlerAttemptRef` leftover 钉 ExactRef `"attempt"`；`deliveryKey` / `outcome` / `effectRef` extra；不解 persist / timeout / digest / leftover 钉 deliveryKey identity / leftover 钉 outcome / leftover 钉 effectRef / 缺 handlerAttemptRef 退回 RCPT / 整包喂 RCPT / 001 整页）。独立切片 [`WO-ITEM-15-001-EFFECT`](./WO-ITEM-15-001-EFFECT.md) 已验收 leftover **HookReceipt effectRef 信封 Domain** 半边（闭集恰好 ATTEMPT 七键 + `effectRef`；必须抽出 ATTEMPT 七键；`effectRef` leftover 钉 ExactRef `"effect"`；`deliveryKey` / `outcome` extra；不解 persist / timeout / digest / leftover 钉 deliveryKey identity / leftover 钉 outcome / leftover 钉 timeoutMs / 缺 effectRef 退回 ATTEMPT / 整包喂 ATTEMPT / 独立 `{ effectRef }` / ATTEMPT 上双 NEW optional / 001 整页）。独立切片 [`WO-ITEM-15-001-EVENT`](./WO-ITEM-15-001-EVENT.md) 已验收 leftover **HookEventEnvelope 核心信封 Domain** 半边（闭集恰好 `{ schemaVersion, eventRef, type, subjectRef, deadlineAt }`；`schemaVersion` leftover 钉数字 `1`；`eventRef` leftover 钉 ExactRef `"event"`；`type` leftover 钉 P0 七字面，P1 发 `HOOK_EVENT_UNSUPPORTED`；`subjectRef` leftover 钉十字面 ExactRef；`deadlineAt` leftover 钉 identity；`deliveryKey` / `sessionRef` / `resourceRefs` extra，`sessionRef` extra 仍为本刀 extra；不解 persist / timeout / digest / leftover 钉 deliveryKey identity / leftover 钉 resourceRefs 数组 / leftover 钉 timeoutMs / 抽出 EFFECT / wrapping 001-G leftover-pin 单 type / 001 整页）。独立切片 [`WO-ITEM-15-001-SESS`](./WO-ITEM-15-001-SESS.md) 已验收 leftover **HookEventEnvelope sessionRef 信封 Domain** 半边（闭集恰好 EVENT 五键 + `sessionRef`；必须抽出 EVENT 五键；`sessionRef` leftover 钉 ExactRef `"session"`；不解 persist / timeout / digest / leftover 钉 deliveryKey identity / leftover 钉 resourceRefs 数组 / leftover 钉 timeoutMs / leftover 钉 safeSummary 上界 / leftover 钉 runRef / wrapping EFFECT leftover-pin / wrapping 001-G leftover-pin 单 type / 独立 `{ sessionRef }` / 缺 sessionRef 退回 EVENT / 001 整页）。独立切片 [`WO-ITEM-15-001-ARUN`](./WO-ITEM-15-001-ARUN.md) 已验收 leftover **HookEventEnvelope runRef 信封 Domain** 半边（闭集恰好 SESS 六键 + `runRef`；必须抽出 SESS 六键；`runRef` leftover 钉 ExactRef `"agent-run"`；不解 persist / timeout / digest / leftover 钉 deliveryKey identity / leftover 钉 resourceRefs 数组 / leftover 钉 timeoutMs / leftover 钉 safeSummary 上界 / leftover 钉 turnRef / wrapping EFFECT leftover-pin / 调用 EVENT 产品 / 独立 `{ runRef }` / 缺 runRef 退回 SESS / dual-required / 001 整页）。独立切片 [`WO-ITEM-15-001-ATRN`](./WO-ITEM-15-001-ATRN.md) 已验收 leftover **HookEventEnvelope turnRef 信封 Domain** 半边（闭集恰好 ARUN 七键 + `turnRef`；必须抽出 ARUN 七键；`turnRef` leftover 钉 ExactRef `"turn"`；不解 persist / timeout / digest / leftover 钉 deliveryKey identity / leftover 钉 resourceRefs 数组 / leftover 钉 timeoutMs / leftover 钉 safeSummary 上界 / leftover 钉 iterationRef / wrapping EFFECT leftover-pin / 调用 EVENT / SESS 产品 / 独立 `{ turnRef }` / 缺 turnRef 退回 ARUN / dual-required / 001 整页）。独立切片 [`WO-ITEM-15-001-ITER`](./WO-ITEM-15-001-ITER.md) 已验收 leftover **HookEventEnvelope iterationRef 信封 Domain** 半边（闭集恰好 ATRN 八键 + `iterationRef`；必须抽出 ATRN 八键；`iterationRef` leftover 钉 ExactRef `"agent-iteration"`；不解 persist / timeout / digest / leftover 钉 deliveryKey identity / leftover 钉 resourceRefs 数组 / leftover 钉 timeoutMs / leftover 钉 safeSummary 上界 / leftover 钉 modelCallRef / leftover 钉 operationRef / wrapping EFFECT leftover-pin / 调用 ARUN / EVENT / SESS 产品 / 独立 `{ iterationRef }` / 缺 iterationRef 退回 ATRN / dual-required / 001 整页）。独立切片 [`WO-ITEM-15-001-CALL`](./WO-ITEM-15-001-CALL.md) 已验收 leftover **HookEventEnvelope modelCallRef 信封 Domain** 半边（闭集恰好 ITER 九键 + `modelCallRef`；必须抽出 ITER 九键；`modelCallRef` leftover 钉 ExactRef `"model-call"`；不解 persist / timeout / digest / leftover 钉 deliveryKey identity / leftover 钉 resourceRefs 数组 / leftover 钉 timeoutMs / leftover 钉 safeSummary 上界 / leftover 钉 operationRef / wrapping EFFECT leftover-pin / 调用 ATRN / ARUN / EVENT / SESS 产品 / 独立 `{ modelCallRef }` / 缺 modelCallRef 退回 ITER / dual-required / 001 整页）。独立切片 [`WO-ITEM-15-001-OPER`](./WO-ITEM-15-001-OPER.md) 已验收 leftover **HookEventEnvelope operationRef 信封 Domain** 半边（闭集恰好 CALL 十键 + `operationRef`；必须抽出 CALL 十键；`operationRef` leftover 钉 ExactRef `"operation"`；不解 persist / timeout / digest / leftover 钉 deliveryKey identity / leftover 钉 resourceRefs 数组 / leftover 钉 timeoutMs / leftover 钉 safeSummary 上界 / wrapping EFFECT leftover-pin / 调用 ITER / ATRN / ARUN / EVENT / SESS 产品 / 独立 `{ operationRef }` / 缺 operationRef 退回 CALL / dual-required / 001 整页）。独立切片 [`WO-ITEM-15-001-JOIN`](./WO-ITEM-15-001-JOIN.md) 已验收 leftover **HookReceipt RCPT+effectRef 信封 Domain** 半边（闭集恰好 RCPT 六键 + `effectRef`；必须抽出 RCPT 六键调用 `validateHookReceiptCoreV1`；`effectRef` leftover 钉 ExactRef `"effect"`；根上无 `handlerAttemptRef`；不解 persist / timeout / digest / leftover 钉 deliveryKey identity / leftover 钉 outcome / leftover 钉 timeoutMs / leftover 钉 handlerAttemptRef / wrapping RCPT leftover-pin handlerAttemptRef / wrapping ATTEMPT leftover-pin effectRef / wrapping EFFECT leftover-pin deliveryKey/outcome/timeoutMs / wrapping OPER leftover-pin timeout/deliveryKey/resourceRefs/safeSummary / 缺 effectRef 退回 RCPT / 整包喂 RCPT / 独立 `{ effectRef }` / dual-required / 重冻 ATTEMPT / 重冻 EFFECT / 001 整页）。**本页 leftover 现为 `ready / ready`。** 字母切片与 JOIN 已关。registry / bus 归 002 / 004。主路径 03-010 / 13-005 / 05-007 / 12-005 仍 blocked，本页不借它们标 ready。

### 2026-08-23 leftover 核对（本轮）

03-010 Tool freeze / 13-005 durable queue / 05-007 public prepare / 08-007 subscribe 仍 blocked。本页剩余唯一产品是 **Domain `validateHookDefinitionTimedV1`**：抽出 DEF 键调用 shipped `validateHookDefinitionP0V1`，leftover 钉 `timeoutMs`。禁止 `001-TIMEOUT`。registry / bus / digest / `capabilityIsland` **out of scope**。

## leftover（001 剩余唯一产品）

**已关闭：** 001-A～F / G / HANDLER / FILTER / ID / DEF / SNAP / RCPT / ATTEMPT / EFFECT / EVENT / SESS / ARUN / ATRN / ITER / CALL / OPER / JOIN。

**本轮明确不另冻：**

- **registry / bus / persist**：002 / 004 owner。
- **definitionFingerprint / deliveryKey digest**：公式未冻。
- **outcome / resourceRefs 数组界 / safeSummary 上界**：仍 extra。
- **`capabilityIsland`**：DEF extra。
- **001-TIMEOUT 字母页**：禁止。

### 0.7 剩余产品（本页 `ready/ready` 唯一 allowlist）

```text
validateHookDefinitionTimedV1({
  id, version, priority, events, handler, retrySafety,
  filter?, timeoutMs
})
→ 抽出 DEF 键 必须调用 validateHookDefinitionP0V1
→ leftover 钉 timeoutMs：整数 1..120000 非 -0
```

- 根允许键：DEF 六/七键 + `timeoutMs`
- `timeoutMs` 必填。缺席不得退回 DEF。
- DEF 合法六/七键对本刀非法。本刀合法值对 DEF 非法（DEF FORBIDDEN 含 `timeoutMs`）。
- extra `capabilityIsland` / `origin` / `path` / `execute` / `grant` / `deliveryKey` / `Date` → `HOOK_OUTPUT_INVALID`，DEF=0
- 不发明 `HOOK_TIMEOUT_INVALID`
- 无 I/O、无 Promise、无 `Date`

**CTR-ITEM-15-038。** fixture `FX-ITEM-15-034`。不得占用 `FX-ITEM-15-001`～`010` / `033`。

允许修改：

```text
packages/sdk/src/hooks/domain/hook-definition-timed.ts
packages/sdk/test/fixtures/item-15/hook-definition-timed.v1.json
packages/sdk/test/item-15/p0/hook-definition-timed.test.ts
docs/items/ITEM-15-hooks/work-orders/WO-ITEM-15-001.md
docs/items/ITEM-15-hooks/contract.md
docs/items/ITEM-15-hooks/behavior.md
docs/items/ITEM-15-hooks/README.md
docs/items/ITEM-15-hooks/plan.md
```

禁止改 DEF / JOIN 产品、bus、public facade。不得新建 `001-TIMEOUT`。

## 验收

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-15/p0/hook-definition-timed.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-15/p0/hook-definition.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --noEmitOnError --target ES2024 --lib ES2024,DOM --module NodeNext --moduleResolution NodeNext --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --forceConsistentCasingInFileNames --resolveJsonModule --skipLibCheck false --types node,vitest/globals packages/sdk/src/hooks/domain/hook-definition-timed.ts packages/sdk/test/item-15/p0/hook-definition-timed.test.ts
node scripts/check-architecture.mjs --verify-only
```

DoD：必须调用 shipped DEF；timeout `-0` extra=0；无 `001-TIMEOUT`；无 `FX-ITEM-15-001`。

开工前必须补齐：必要背景、架构调用链、模块职责、控制逻辑、精确 Contract/Behavior、文件范围、前置任务、验收案例与测试命令。

## 1. 功能与目标

Deliver Hook event, definition, outcome and reducer types with exact refs, bounded outputs, stable errors and evidence for the frozen ACT-ITEM-15-001 boundary.

> 候选描述。本 leftover 只冻 timeout 信封 Domain。registry / bus 仍 out of scope。

## 2. 必要背景与系统边界

待设计：说明为什么做、处于哪一层、真实消费者、上游/下游 owner，以及明确不做什么。

## 3. 架构位置与调用链

待设计：给出实际组件、输入输出、副作用边界，以及从 public/application/domain/port/adapter 到 receipt/event 的完整调用链。

## 4. 技术逻辑

待设计：写清模块职责、关键算法和顺序、状态转换、幂等/并发/失败/恢复机制，以及禁止的替代实现。

## 5. Contract

待设计：逐项写出本任务消费或产出的 Contract，包括 input、output、stable error、Mock、consumer 和 versioning。

Contract 未完成前不得编码；实现者不能自行补猜公共 API 或 Port 语义。

## 6. 行为与边界

待设计：覆盖正常、校验失败、取消/超时、并发、崩溃恢复、安全与隐私行为，并列出唯一允许修改的文件。

## 7. 验收

待设计：至少提供正向、负向、边界、恢复和并发案例，以及可直接运行的 typecheck/lint/test 命令与 Definition of Done。

## 8. 失败与恢复

- 当前状态下任何产品写入都属于越界。
- 若已有试验代码，只能作为设计输入，不能用它反向替代 Contract 或验收标准。
- 设计完成后将本页更新为 `设计状态=ready`；前置完成后再将执行状态更新为 `ready`。

## 9. 开工顺序

1. 维护者补齐第 1～8 节，并确认前置 Work Order。
2. 评审功能目标、技术逻辑、Contract、边界、文件清单和验收案例。
3. 只有页首同时为 `ready / ready` 时，执行者才开始修改代码。
