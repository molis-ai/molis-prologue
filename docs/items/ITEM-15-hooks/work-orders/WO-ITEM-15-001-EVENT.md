# WO-ITEM-15-001-EVENT HookEventEnvelope 核心信封 Domain（无 deliveryKey hash / 无 EFFECT wrap / 无 bus）

> 本页是 ACT-ITEM-15-001 的 **001-EVENT** 唯一开工入口。实现者只读本页、CTR-ITEM-15-030、公共类型 `HookEventEnvelope` 五 leftover 必填键、已验收 [`001-EFFECT`](./WO-ITEM-15-001-EFFECT.md) / [`001-G`](./WO-ITEM-15-001-G.md) / [`001-RCPT`](./WO-ITEM-15-001-RCPT.md) ExactRef leftover 纪律。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ schemaVersion, eventRef, type, subjectRef, deadlineAt }` → leftover 钉数字 `1` + ExactRef `"event"` + P0 七字面 + `HookSubjectRef` 十字面 ExactRef + identity。**不是** wrapping EFFECT leftover-pin（HookReceipt 无下一枚 leftover-pinnable ExactRef / identity）。**不是** wrapping 001-G leftover-pin 单 `type`（001-G 是 `events` 数组）。**不是** 独立 `{ eventRef }` wrap。**不是** leftover 钉 `deliveryKey` identity（合同写 hash 公式）。**不是** leftover 钉 `resourceRefs` 数组（长度未钉）。**不是** leftover 钉 `sessionRef`（下一枚 sequential optional ExactRef）。**不是** leftover 钉 `timeoutMs`。**不是** leftover 钉 `safeSummary` 上界（P0 无字节界）。**不是** persist。**不是** bus。**不是** classify 微 WO。**不得把 15-001 / 10-002 / 08-004 / 18-001 / 20-001 / 17-001 / 16-001 / 19-001 / 31-001 / 22-001-A / 21-001-A / 29-001 / 09-003 / 23-001-A / 28-001 / 10-005 整页标 ready。** 不得改 001-A～G / HANDLER / FILTER / ID / DEF / SNAP / RCPT / ATTEMPT / EFFECT 产品函数体。不得占用 `FX-ITEM-15-001`～`025`。字母名是 **`EVENT`**。路径 `WO-ITEM-15-001-EVENT` 与 001-G `events` 不同。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-15` / `ACT-ITEM-15-001` 切片 `15-001-EVENT` / `CTR-ITEM-15-030` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 15/15 + EFFECT 12/12；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `validateHookEventEnvelopeCoreV1`。**不覆盖** deliveryKey hash / sessionRef / resourceRefs 数组界 / timeout / bus / persist / 001 整页 |
| 已完成前置 | `WO-ITEM-15-001-EFFECT` `done/accepted`。本刀 **禁止** 调用 EFFECT / ATTEMPT / RCPT / SNAP / DEF / 001-G / 001-A / HANDLER / ID / FILTER / kernel `validateExactRef` |
| 直接后继 | leftover `sessionRef` 已由 [`WO-ITEM-15-001-SESS`](./WO-ITEM-15-001-SESS.md) 领取。extra-session 仍为本刀 extra。leftover `runRef` / `turnRef` / `iterationRef` / `modelCallRef` / `operationRef` / `safeSummary` identity / `resourceRefs` 数组界 / deliveryKey digest / timeout / bus / persist 仍开。001 整页仍 blocked。不得把 15-001 / 10-002 / 08-004 / 18-001 / 20-001 标 ready |
| 迁移分类 | `适配复用` ExactRef leftover + schemaVersion leftover + P0 字面 leftover + identity leftover（RCPT / 001-G / 18-STAMP 纪律）；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 五键 `{ schemaVersion, eventRef, type, subjectRef, deadlineAt }` leftover | **closed**（本刀 leftover 钉） |
| `02` deliveryKey hash / resourceRefs 数组界 / timeout 数值界 / bus / persist | **out of scope** |
| `03` 独立 `{ eventRef }` wrap / leftover 钉 digest / wrapping EFFECT leftover-pin sessionRef / wrapping 001-G leftover-pin 单 type | **out of scope** |
| `04` 15-001 / 10-002 / 08-004 / 18-001 / 20-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **HookEventEnvelope 核心信封 Domain** 半边。不把 001 标 ready。timeout / bus / persist 仍开。禁止独立 `{ eventRef }` wrap。禁止抽出 EFFECT。禁止抽出 001-G。禁止发明 `HOOK_EVENT_INVALID` / `HOOK_ENVELOPE_INVALID` / `HOOK_EFFECT_INVALID`。禁止 leftover 钉 `deliveryKey` identity。禁止 leftover 钉 `resourceRefs` 数组。禁止 leftover 钉 `sessionRef`。禁止 leftover 钉 `timeoutMs`。禁止 leftover 钉 `safeSummary` 上界。禁止另建 `classifyHookEventTypeV1`。禁止 `new Date`。

EFFECT 已收口 HookReceipt 八键。HookReceipt 下一枚 leftover 键是 `deliveryKey` hash / `outcome` 无字面闭集 / `errorCode` 无 identity 上界 / `timeoutMs` 无数值界，**不得** wrapping EFFECT leftover-pin。公共类型 `HookEventEnvelope` 五 leftover 必填键已写死；`deliveryKey` 是 hash 公式 extra；`resourceRefs` 数组长度未钉 extra；六枚可选 ExactRef extra。本刀独立可观察：EFFECT 合法八键对本刀非法。本刀合法五键对 EFFECT 非法。001-G 合法 `{ events }` 对本刀非法。RCPT 合法六键对本刀非法。SNAP 合法六键对本刀非法。001-F 合法 `{ state }` 对本刀非法。

## 1. 功能与目标

给 Hook event envelope 一条同步 Domain：closed 五键 → leftover 钉数字 `1`、ExactRef `"event"`、P0 七字面、`HookSubjectRef` 十字面 ExactRef 与 identity，冻结五键或稳定错误。不 persist，不算 digest，不解 timeout，不跑 bus，不钉 sessionRef。

### 1.1 leftover 钉

根闭集恰好五键：`schemaVersion`、`eventRef`、`type`、`subjectRef`、`deadlineAt`。

LEGAL closed set = `{ schemaVersion, eventRef, type, subjectRef, deadlineAt }`。

优先级：根信封 → leftover 钉 `schemaVersion` 数字 `1` → leftover 钉 `eventRef` ExactRef `"event"` → leftover 钉 `type` P0 七字面 → leftover 钉 `subjectRef` 十字面 ExactRef → leftover 钉 `deadlineAt` identity。

- **禁止**调用 `validateHookReceiptEffectV1` / `validateHookReceiptAttemptV1` / `validateHookReceiptCoreV1` / `validateHookSnapshotCoreV1` / `validateHookDefinitionP0V1` / `validateHookEventsV1` / `classifyHookOutcomeV1` / `classifyHookRegistrationStateV1` / `validateExactRef` / `sha256Digest`
- **禁止**独立闭集 `{ eventRef }`（ExactRef wrap 过薄）。**禁止**把 `type` 包成 `{ events: [type] }` 喂给 001-G
- **禁止**把同一根对象整包喂给 EFFECT
- `schemaVersion` leftover 钉数字 `1`。用 `!== 1`（拒绝字符串 `"1"` 与 `-0`）
- `eventRef` leftover 钉 ExactRef `"event"` 三键 `{ kind, id, revision }`：`kind==="event"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` 整数 `1..2147483647` 非 `-0`
- `type` leftover 钉 P0 七字面 `PreToolUse|PostToolUse|PostToolUseFailure|SessionStart|SessionEnd|Stop|StopFailure`。P1 八字面或其它字符串 → `HOOK_EVENT_UNSUPPORTED`。非 string → `HOOK_OUTPUT_INVALID`。**不**另建 classify。**不**调 001-G / 001-A
- `subjectRef` leftover 钉 ExactRef 三键 `{ kind, id, revision }`：`kind` 十字面 `tool|tool-receipt|session|agent-run|turn|agent-iteration|model-call|operation|task-assignment|subagent-run`；`id` 同 `eventRef.id`；`revision` 同 `eventRef.revision`。未知 `kind`（含 `"hook"` / `"event"` / `"hook-receipt"`）→ `HOOK_OUTPUT_INVALID`
- 嵌套 ExactRef 读取走空 forbidden 集 `Object.freeze([])`，不得把根 FORBIDDEN 套到嵌套 `*.kind`。跟 RCPT 同一套 in-domain ExactRef，**不**调用 kernel `validateExactRef`
- `deadlineAt` leftover 钉 identity：非空 string，UTF-8 `1..256`，无 NUL，无 unpaired surrogate。不解 Date / ISO。测试可用 `"dl.1"`
- extra-key including `deliveryKey` / `sessionRef` / `runRef` / `turnRef` / `iterationRef` / `modelCallRef` / `operationRef` / `safeSummary` / `resourceRefs` / `outcome` / `errorCode` / `timeoutMs` / `handlerAttemptRef` / `effectRef` / `events` / `definitionFingerprint` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `HOOK_OUTPUT_INVALID`，子 Domain=0
- EFFECT 合法八键出现在根 → 本刀 `HOOK_OUTPUT_INVALID`
- 本刀合法五键对 EFFECT 非法
- 001-G 合法 `{ events }` 出现在根 → 本刀 `HOOK_OUTPUT_INVALID`
- RCPT 合法六键出现在根 → 本刀 `HOOK_OUTPUT_INVALID`
- SNAP 合法六键出现在根 → 本刀 `HOOK_OUTPUT_INVALID`
- 001-F 合法 `{ state }` 出现在根 → 本刀 `HOOK_OUTPUT_INVALID`
- 不发明 `HOOK_EVENT_INVALID` / `HOOK_ENVELOPE_INVALID` / `HOOK_EFFECT_INVALID` / `HOOK_ATTEMPT_INVALID` / `HOOK_RECEIPT_INVALID` / `HOOK_SNAPSHOT_INVALID` / `ADMIN_INPUT_INVALID`
- **禁止** leftover 钉 persist / Date / digest / timeoutMs / deliveryKey identity / resourceRefs 数组 / sessionRef / safeSummary 上界
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `character/domain` / `memory/domain` / `subagent/domain` / `skill/domain`

缺必填 → `HOOK_OUTPUT_INVALID`。

成功 `{ status:"ok", value:{ schemaVersion, eventRef, type, subjectRef, deadlineAt } }`。成功值不得含 `deliveryKey` / `sessionRef` / `resourceRefs` / `timeoutMs`。

### 1.2 非目标

deliveryKey hash；sessionRef；resourceRefs 数组界；safeSummary 上界；timeout 数值界；bus；persist；独立 `{ eventRef }` wrap；抽出 EFFECT / 001-G；wrapping EFFECT leftover-pin；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `HookEventEnvelope` 五 leftover 必填键。`deliveryKey = hash(...)` 不得 leftover 钉 identity。P0 `HookEventType` 七字面已写死；P1 八字面必须独立 minor，本刀当 unsupported。`HookSubjectRef` 十字面已写死。P0 `resourceRefs` 无数组界，不得发明 `16`。P0 `safeSummary` 无字节界，不得发明 `512`。架构 `classifyPath` 只认 `hooks/domain/`。路径 `WO-ITEM-15-001-EVENT`。与 001-G `events` 数组不同。本刀不解 HookBus I/O。

## 3. 架构位置与调用链

```text
validateHookEventEnvelopeCoreV1({ schemaVersion, eventRef, type, subjectRef, deadlineAt })
→ 根五键
→ schemaVersion 数字 1
→ ExactRef event
→ type P0 七字面
→ subjectRef 十字面 ExactRef
→ deadlineAt identity
→ freeze 或 HOOK_OUTPUT_INVALID / HOOK_EVENT_UNSUPPORTED
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`HookEventEnvelope` 五 leftover 键；RCPT ExactRef leftover；001-G P0 七字面 leftover；18-STAMP identity leftover；CTR-ITEM-15 `HOOK_OUTPUT_INVALID` / `HOOK_EVENT_UNSUPPORTED`。禁止发明 `HOOK_EVENT_INVALID`。禁止占用 `FX-ITEM-15-001`～`025`。禁止调用 EFFECT / ATTEMPT / RCPT / SNAP / DEF / 001-G / 001-A / kernel `validateExactRef`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-15-hooks/contract.md
docs/items/ITEM-15-hooks/behavior.md
docs/items/ITEM-15-hooks/README.md
docs/items/ITEM-15-hooks/work-orders/WO-ITEM-15-001.md
docs/items/ITEM-15-hooks/work-orders/WO-ITEM-15-001-EFFECT.md
docs/items/ITEM-15-hooks/work-orders/WO-ITEM-15-001-EVENT.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/hooks/domain/event-envelope.ts
packages/sdk/test/fixtures/item-15/hook-event-envelope.v1.json
packages/sdk/test/item-15/p0/hook-event-envelope.test.ts
```

禁止改 001-A～G / HANDLER / FILTER / ID / DEF / SNAP / RCPT / ATTEMPT / EFFECT 产品函数体。禁止占用 `FX-ITEM-15-001`～`025`。禁止把 15-001 / 10-002 / 08-004 / 18-001 / 20-001 / 17-001 / 16-001 / 19-001 / 31-001 / 22-001-A / 21-001-A / 29-001 / 09-003 / 23-001-A / 28-001 / 10-005 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 ready 一句。禁止改 ITEM-20 产品或文档。禁止改 `docs/wyj-verify/README.md`。禁止改 `packages/sdk/src/skill/**`。

禁止键：`deliveryKey` / `sessionRef` / `runRef` / `turnRef` / `iterationRef` / `modelCallRef` / `operationRef` / `safeSummary` / `resourceRefs` / `outcome` / `errorCode` / `timeoutMs` / `handlerAttemptRef` / `effectRef` / `events` / `definitionFingerprint` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-15-030

**Surface：** `packages/sdk/src/hooks/domain/event-envelope.ts#validateHookEventEnvelopeCoreV1`。无 public export。

**输入 / 输出：** closed 五键 → frozen `{ schemaVersion, eventRef, type, subjectRef, deadlineAt }`。`schemaVersion` leftover 数字 `1`。`eventRef` leftover ExactRef `"event"`。`type` leftover P0 七字面。`subjectRef` leftover 十字面 ExactRef。`deadlineAt` leftover identity UTF-8 `1..256`。

**稳定错误：** `HOOK_OUTPUT_INVALID`、`HOOK_EVENT_UNSUPPORTED`。本切片不发 `HOOK_EVENT_INVALID` / `HOOK_ENVELOPE_INVALID` / `HOOK_EFFECT_INVALID` / `HOOK_ATTEMPT_INVALID` / `HOOK_RECEIPT_INVALID` / `HOOK_SNAPSHOT_INVALID` / `ADMIN_INPUT_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-15-026`。EFFECT 回归。不要冻 001 整页。

**版本：** `1`。deliveryKey hash / timeout / bus / persist / leftover 钉 digest / leftover 钉 timeoutMs / leftover 钉 sessionRef / leftover 钉 resourceRefs 数组 / leftover 钉 safeSummary 上界 / 独立 `{ eventRef }` / 抽出 EFFECT / wrapping 001-G leftover-pin 单 type / 另建 classify / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。不解 timeout。不跑 bus。

## 7. 验收

`hook-event-envelope.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-15-026",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | 五键 + `type="PreToolUse"` + `subjectRef={kind:"session",id:"sess.1",revision:1}` + `deadlineAt="dl.1"` → `ok` |
| `extra-hash` | 根含 `deliveryKey` → `HOOK_OUTPUT_INVALID` |
| `extra-session` | 根含 `sessionRef` → `HOOK_OUTPUT_INVALID` |
| `missing-type` | 无 `type` → `HOOK_OUTPUT_INVALID` |
| `missing-subject` | 无 `subjectRef` → `HOOK_OUTPUT_INVALID` |
| `wrong-kind` | `eventRef.kind="hook"` → `HOOK_OUTPUT_INVALID` |
| `extra-root` | 根含 `persist` → `HOOK_OUTPUT_INVALID` |
| `p1-type` | `type="UserPromptSubmit"` → `HOOK_EVENT_UNSUPPORTED` |

另证：源码不得含 `validateHookReceiptEffectV1` / `validateHookReceiptAttemptV1` / `validateHookReceiptCoreV1` / `validateHookSnapshotCoreV1` / `validateHookDefinitionP0V1` / `validateHookEventsV1` / `classifyHookOutcomeV1` / `classifyHookRegistrationStateV1` / `validateExactRef` / `HOOK_EVENT_INVALID` / `HOOK_ENVELOPE_INVALID` / `HOOK_EFFECT_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `character/domain` / `session/domain` / `skill/domain`。EFFECT 回归仍绿。EFFECT 合法八键对本刀非法。本刀合法五键对 EFFECT 非法。001-G 合法 `{ events }` 对本刀非法。RCPT 合法六键对本刀非法。SNAP 合法六键对本刀非法。001-F 合法 `{ state }` 对本刀非法。`schemaVersion="1"` 另证非法。`subjectRef.revision=-0` 在 focused TS 另证，不进 JSON。`type="PostToolUse"` 合法。`subjectRef.kind="tool"` 合法。`subjectRef.kind="hook"` 非法。不得 leftover 钉 deliveryKey / sessionRef / resourceRefs / timeoutMs。不得冻 001 整页。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-15/p0/hook-event-envelope.test.ts packages/sdk/test/item-15/p0/hook-receipt-effect.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/hooks/domain/event-envelope.ts packages/sdk/test/item-15/p0/hook-event-envelope.test.ts
git diff --check -- packages/sdk/src/hooks/domain/event-envelope.ts packages/sdk/test/fixtures/item-15/hook-event-envelope.v1.json packages/sdk/test/item-15/p0/hook-event-envelope.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；不调用 EFFECT / ATTEMPT / RCPT / SNAP / DEF / 001-G / 001-A；不 persist / digest / Date；不发明 `HOOK_EVENT_INVALID` / `HOOK_ENVELOPE_INVALID` / `HOOK_EFFECT_INVALID`；不 leftover 钉 deliveryKey / resourceRefs 数组 / timeoutMs / sessionRef；不另建 classify；不调用 kernel `validateExactRef`
- [x] legal-min 合法；extra hash/session/root；missing-type / missing-subject / wrong-kind 为 `HOOK_OUTPUT_INVALID`；p1-type 为 `HOOK_EVENT_UNSUPPORTED`
- [x] 不改 EFFECT / ATTEMPT / RCPT / SNAP / DEF / 001-G 产品；15-001 / 10-002 / 08-004 / 18-001 / 20-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 leftover 钉 deliveryKey identity / leftover 钉 timeoutMs / leftover 钉 digest / leftover 钉 sessionRef / leftover 钉 resourceRefs 数组 / leftover 钉 safeSummary 上界 / 抽出 EFFECT / wrapping 001-G leftover-pin 单 type / 独立 `{ eventRef }` wrap / 另建 classify / 把 001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001 整页保持 blocked。
