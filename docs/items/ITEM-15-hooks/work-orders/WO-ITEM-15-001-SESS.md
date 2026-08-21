# WO-ITEM-15-001-SESS HookEventEnvelope sessionRef 信封 Domain（抽出 EVENT / ExactRef session / 无 deliveryKey hash）

> 本页是 ACT-ITEM-15-001 的 **001-SESS** 唯一开工入口。实现者只读本页、CTR-ITEM-15-031、公共类型 `HookEventEnvelope.sessionRef?: ExactRef<"session">`、已验收 [`001-EVENT`](./WO-ITEM-15-001-EVENT.md)、RCPT / CHILD ExactRef leftover 纪律。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 EVENT 五键 + `sessionRef` → **必须抽出** EVENT 五键。**不是** EVENT 再包一层 eventRef。**不是** wrapping EFFECT leftover-pin。**不是** wrapping 001-G leftover-pin 单 type。**不是** leftover 钉 `deliveryKey` identity（合同写 hash 公式）。**不是** leftover 钉 `resourceRefs` 数组（长度未钉）。**不是** leftover 钉 `timeoutMs`。**不是** leftover 钉 `safeSummary` 上界（P0 无字节界）。**不是** leftover 钉 `runRef`（已由 ARUN 领取；extra-run 仍为本刀 extra）。**不是** leftover 钉 `turnRef` / `iterationRef` / `modelCallRef` / `operationRef`（后继 sequential optional）。**不是** persist。**不是** bus。**不是** Date。**不是** 独立 `{ sessionRef }` wrap。**不是** 可选缺省退回 EVENT。**不是** classify 微 WO。**不是** ITEM-17 session fork。**不得把 15-001 / 20-001 / 17-001 / 18-001 / 19-001 / 16-001 / 31-001 / 22-001-A / 21-001-A / 29-001 / 09-003 / 23-001-A / 28-001 / 10-005 整页标 ready。** 不得改 001-A～G / HANDLER / FILTER / ID / DEF / SNAP / RCPT / ATTEMPT / EFFECT / EVENT 产品函数体。不得占用 `FX-ITEM-15-001`～`026`。字母名是 **`SESS`**。路径 `WO-ITEM-15-001-SESS` 与 ITEM-17 session fork 不同。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-15` / `ACT-ITEM-15-001` 切片 `15-001-SESS` / `CTR-ITEM-15-031` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + EVENT 15/15；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `validateHookEventEnvelopeSessionV1`。**不覆盖** deliveryKey hash / resourceRefs 数组界 / timeout / bus / persist / runRef / 001 整页 |
| 已完成前置 | `WO-ITEM-15-001-EVENT` `done/accepted`。本刀必须调用 EVENT。不得把 `sessionRef` 喂给 EVENT。**禁止**调用 EFFECT / ATTEMPT / RCPT / SNAP / DEF / 001-G / 001-A / HANDLER / ID / FILTER / kernel `validateExactRef` |
| 直接后继 | leftover `runRef` 已由 [`WO-ITEM-15-001-ARUN`](./WO-ITEM-15-001-ARUN.md) 领取。extra-run 仍为本刀 extra。leftover `turnRef` / `iterationRef` / `modelCallRef` / `operationRef` / `safeSummary` identity / `resourceRefs` 数组界 / deliveryKey digest / timeout / bus / persist 仍开。001 整页仍 blocked。不得把 15-001 / 20-001 / 17-001 / 18-001 / 19-001 / 16-001 / 31-001 / 22-001-A / 21-001-A / 29-001 / 09-003 / 23-001-A / 28-001 / 10-005 标 ready |
| 迁移分类 | `适配复用` EVENT + ExactRef leftover（EVENT / RCPT / CHILD 纪律）；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 六键 EVENT 五键 + `sessionRef` ExactRef leftover | **closed**（本刀 leftover 钉 ExactRef `"session"`） |
| `02` deliveryKey hash / resourceRefs 数组界 / timeout 数值界 / bus / persist | **out of scope** |
| `03` 独立 `{ sessionRef }` wrap / leftover 钉 digest / wrapping EFFECT leftover-pin / wrapping 001-G leftover-pin 单 type | **out of scope** |
| `04` 15-001 / 20-001 / 17-001 / 18-001 / 19-001 / 16-001 / 31-001 / 22-001-A / 21-001-A / 29-001 / 09-003 / 23-001-A / 28-001 / 10-005 整页 | **out of scope** |

本页关闭 001 leftover 的 **HookEventEnvelope sessionRef 信封 Domain** 半边。不把 001 标 ready。timeout / bus / persist 仍开。禁止独立 `{ sessionRef }` wrap。禁止发明 `HOOK_EVENT_INVALID` / `HOOK_ENVELOPE_INVALID` / `HOOK_SESS_INVALID` / `HOOK_SESSION_INVALID`。禁止 leftover 钉 `deliveryKey` identity。禁止 leftover 钉 `resourceRefs` 数组。禁止 leftover 钉 `timeoutMs`。禁止 leftover 钉 `safeSummary` 上界。禁止 leftover 钉 `runRef` / `turnRef` / `iterationRef` / `modelCallRef` / `operationRef`。禁止 wrapping EFFECT leftover-pin。禁止 wrapping 001-G leftover-pin 单 type。禁止抽出 EFFECT。禁止抽出 001-G。禁止缺 `sessionRef` 退回 EVENT。禁止把 EVENT 整包喂。禁止调用 kernel `validateExactRef`。禁止另建 `classifyHookEventTypeV1`。禁止 `new Date`。禁止 dual-required。禁止 ITEM-17 session fork。

EVENT 已收口五键，把 `sessionRef` 当 extra。公共类型写 `sessionRef?: ExactRef<"session">`。本刀 leftover 钉该 ExactRef 为新信封必填键（sequential optional-as-required **一枚 NEW 键**）。`runRef` extra。本刀独立可观察：EVENT 合法五键对本刀非法。本刀合法六键对 EVENT 非法。缺 `sessionRef` 不得退回 EVENT。EFFECT 合法八键对本刀非法。001-G 合法 `{ events }` 对本刀非法。RCPT 合法六键对本刀非法。SNAP 合法六键对本刀非法。001-F 合法 `{ state }` 对本刀非法。

## 1. 功能与目标

给 Hook event envelope 一条同步 Domain：closed 六键 → 抽出 EVENT 五键，leftover 钉 `sessionRef` ExactRef `"session"`，冻结 EVENT 成功值 + `sessionRef` 或稳定错误。不 persist，不算 digest，不解 timeout，不跑 bus，不钉 runRef。

用户结果：合法六键得到 frozen envelope；缺 `sessionRef`、extra-key、错误 kind、或 EVENT 失败则稳定 `HOOK_OUTPUT_INVALID`（EVENT 原样 `HOOK_EVENT_UNSUPPORTED`）。

### 1.1 leftover 钉

根闭集恰好六键：EVENT 五键 + `sessionRef`。

LEGAL_SESS = `{ schemaVersion:1, eventRef:{kind:"event",id:"ev.1",revision:1}, type:"PreToolUse", subjectRef:{kind:"session",id:"sess.1",revision:1}, deadlineAt:"dl.1", sessionRef:{kind:"session",id:"sess.1",revision:1} }`。

优先级：根信封 → 抽出 EVENT 五键 → leftover 钉 `sessionRef` ExactRef `"session"`。

- **必须**调用 `validateHookEventEnvelopeCoreV1`。只传 EVENT 五键。EVENT 错误原样返回（`HOOK_OUTPUT_INVALID` / `HOOK_EVENT_UNSUPPORTED`）。**禁止**把 `sessionRef` 放进喂给 EVENT 的对象
- **禁止**把同一根对象整包喂给 EVENT
- **禁止**独立闭集 `{ sessionRef }`。**禁止**独立 EVENT 五键 wrap（EVENT 已验收）
- **禁止**调用 `validateHookReceiptEffectV1` / `validateHookReceiptAttemptV1` / `validateHookReceiptCoreV1` / `validateHookSnapshotCoreV1` / `validateHookDefinitionP0V1` / `validateHookEventsV1` / `classifyHookOutcomeV1` / `classifyHookRegistrationStateV1` / `validateExactRef` / `sha256Digest` / `new Date`
- `sessionRef` leftover 钉 ExactRef `"session"` 三键 `{kind,id,revision}`：`kind==="session"`；id UTF-8 1..256 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；revision 整数 1..2147483647 非 `-0`
- 嵌套 ExactRef 读取走空 forbidden 集 `Object.freeze([])`，不得把根 FORBIDDEN 套到嵌套 `*.kind`。跟 EVENT / RCPT / CHILD 同一套 in-domain ExactRef leftover，**不**调用 kernel `validateExactRef`
- extra including `deliveryKey` / `runRef` / `turnRef` / `iterationRef` / `modelCallRef` / `operationRef` / `safeSummary` / `resourceRefs` / `outcome` / `errorCode` / `timeoutMs` / `handlerAttemptRef` / `effectRef` / `events` / `definitionFingerprint` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `HOOK_OUTPUT_INVALID`，子 Domain=0
- EVENT 合法五键缺 `sessionRef` → 本刀 `HOOK_OUTPUT_INVALID`（EVENT 会接受；本刀独立可观察）。**禁止**缺省退回 EVENT
- 本刀合法六键对 EVENT 非法（EVENT extra `sessionRef`）
- EFFECT 合法八键出现在根 → 本刀 `HOOK_OUTPUT_INVALID`
- 001-G 合法 `{ events }` 出现在根 → 本刀 `HOOK_OUTPUT_INVALID`
- RCPT 合法六键出现在根 → 本刀 `HOOK_OUTPUT_INVALID`
- SNAP 合法六键出现在根 → 本刀 `HOOK_OUTPUT_INVALID`
- 001-F 合法 `{ state }` 出现在根 → 本刀 `HOOK_OUTPUT_INVALID`
- P1 type `UserPromptSubmit`（带 `sessionRef`）经抽出 EVENT → `HOOK_EVENT_UNSUPPORTED` 原样
- 不发明 `HOOK_EVENT_INVALID` / `HOOK_ENVELOPE_INVALID` / `HOOK_SESS_INVALID` / `HOOK_SESSION_INVALID`。EVENT 错误原样
- **禁止** leftover 钉 persist / Date / digest / timeoutMs / deliveryKey identity / resourceRefs 数组 / safeSummary 上界 / runRef
- **禁止** dual-required。`runRef` extra
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `character/domain` / `memory/domain` / `subagent/domain` / `skill/domain`

缺必填 → `HOOK_OUTPUT_INVALID`。

成功 `{ status:"ok", value:{ schemaVersion, eventRef, type, subjectRef, deadlineAt, sessionRef } }`，其中前五键为 EVENT frozen 成功值，`sessionRef` leftover frozen。成功值不得含 `deliveryKey` / `runRef` / `resourceRefs` / `timeoutMs`。

### 1.2 非目标

deliveryKey hash；resourceRefs 数组界；safeSummary 上界；timeout 数值界；bus；persist；runRef / turnRef / iterationRef / modelCallRef / operationRef；独立 `{ sessionRef }` wrap；抽出 EFFECT / 001-G；wrapping EFFECT leftover-pin；缺 sessionRef 退回 EVENT；ITEM-17 session fork；另建 `classifyHookEventTypeV1`；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `sessionRef?: ExactRef<"session">`。EVENT FORBIDDEN 含 `sessionRef`。`deliveryKey = hash(...)` 不得 leftover 钉 identity。P0 `resourceRefs` 无数组界，不得发明 `16`。P0 `safeSummary` 无字节界，不得发明 `512`。架构 `classifyPath` 只认 `hooks/domain/`。路径 `WO-ITEM-15-001-SESS`。不 import EFFECT / 001-G / ITEM-17 `session/domain`。EVENT 五键信封保持关闭；本刀是新的六键包装信封，不改 EVENT 产品。本刀不解 HookBus I/O。

## 3. 架构位置与调用链

```text
validateHookEventEnvelopeSessionV1(LEGAL_SESS)
→ 根六键
→ extract EVENT 五键
→ validateHookEventEnvelopeCoreV1
→ sessionRef ExactRef "session"
→ freeze EVENT value + sessionRef
   或 HOOK_OUTPUT_INVALID / EVENT 原样 HOOK_EVENT_UNSUPPORTED
```

无 public facade。无 Promise。无 Port。Owner：ITEM-15 Domain。上游：EVENT。下游：focused 测试。不跨 ITEM-17 / ITEM-20。

### 3.1 只读 accepted source

`HookEventEnvelope.sessionRef`；001-EVENT；RCPT / CHILD ExactRef leftover；CTR-ITEM-15 `HOOK_OUTPUT_INVALID` / `HOOK_EVENT_UNSUPPORTED`。禁止发明 `HOOK_EVENT_INVALID` / `HOOK_ENVELOPE_INVALID` / `HOOK_SESS_INVALID` / `HOOK_SESSION_INVALID`。禁止占用 `FX-ITEM-15-001`～`026`。禁止调用 EFFECT / ATTEMPT / RCPT / SNAP / DEF / 001-G / 001-A / kernel `validateExactRef`。禁止另建 `classifyHookEventTypeV1`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-15-hooks/contract.md
docs/items/ITEM-15-hooks/behavior.md
docs/items/ITEM-15-hooks/README.md
docs/items/ITEM-15-hooks/work-orders/WO-ITEM-15-001.md
docs/items/ITEM-15-hooks/work-orders/WO-ITEM-15-001-EVENT.md
docs/items/ITEM-15-hooks/work-orders/WO-ITEM-15-001-SESS.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/hooks/domain/event-envelope-session.ts
packages/sdk/test/fixtures/item-15/hook-event-envelope-session.v1.json
packages/sdk/test/item-15/p0/hook-event-envelope-session.test.ts
```

禁止改 001-A～G / HANDLER / FILTER / ID / DEF / SNAP / RCPT / ATTEMPT / EFFECT / EVENT 产品函数体。禁止占用 `FX-ITEM-15-001`～`026`。禁止把 15-001 / 20-001 / 17-001 / 18-001 / 19-001 / 16-001 / 31-001 / 22-001-A / 21-001-A / 29-001 / 09-003 / 23-001-A / 28-001 / 10-005 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 ready 一句。禁止改 ITEM-20 产品或文档。禁止改 ITEM-17 产品或文档。禁止改 `docs/wyj-verify/README.md`。禁止改 `packages/sdk/src/skill/**`。禁止 import `session/domain` / `skill/domain` / `character/domain`。

禁止键：`deliveryKey` / `runRef` / `turnRef` / `iterationRef` / `modelCallRef` / `operationRef` / `safeSummary` / `resourceRefs` / `outcome` / `errorCode` / `timeoutMs` / `handlerAttemptRef` / `effectRef` / `events` / `definitionFingerprint` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

模块职责：根闭集校验；抽出 EVENT 五键；in-domain ExactRef leftover；冻结成功值。不复制 EVENT 五键校验。不调用 EFFECT。不调用 001-G。

## 5. Contract

### CTR-ITEM-15-031

**Surface：** `packages/sdk/src/hooks/domain/event-envelope-session.ts#validateHookEventEnvelopeSessionV1`。无 public export。

**输入 / 输出：** closed 六键 → frozen `{ schemaVersion, eventRef, type, subjectRef, deadlineAt, sessionRef }`。前五键为 EVENT frozen 成功值。`sessionRef` leftover ExactRef `"session"`。

**稳定错误：** `HOOK_OUTPUT_INVALID` 及 EVENT 原样 `HOOK_EVENT_UNSUPPORTED`。本切片不发 `HOOK_EVENT_INVALID` / `HOOK_ENVELOPE_INVALID` / `HOOK_SESS_INVALID` / `HOOK_SESSION_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-15-027`。EVENT 回归。不要冻 001 整页。

**版本：** `1`。deliveryKey hash / timeout / bus / persist / leftover 钉 digest / leftover 钉 timeoutMs / leftover 钉 resourceRefs 数组 / leftover 钉 safeSummary 上界 / leftover 钉 runRef / leftover 钉 turnRef / leftover 钉 iterationRef / leftover 钉 modelCallRef / leftover 钉 operationRef / 独立 `{ sessionRef }` / 整包喂 EVENT / 缺 sessionRef 退回 EVENT / wrapping EFFECT leftover-pin / 抽出 001-G / 另建 classify / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数，无共享可变状态。幂等：无副作用。失败：稳定码，不抛。崩溃 / 恢复 / 回滚：N/A，无 I/O。不 persist。不算 digest。不解 timeout。不跑 bus。不钉 runRef / resourceRefs / safeSummary 上界。

## 7. 验收

`hook-event-envelope-session.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-15-027",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | EVENT 五键 + `sessionRef={kind:"session",id:"sess.1",revision:1}` → `ok` |
| `extra-hash` | 根含 `deliveryKey` → `HOOK_OUTPUT_INVALID` |
| `extra-run` | 根含 `runRef` → `HOOK_OUTPUT_INVALID` |
| `missing-session` | 无 `sessionRef` → `HOOK_OUTPUT_INVALID` |
| `missing-type` | 无 `type` → `HOOK_OUTPUT_INVALID` |
| `wrong-kind` | `sessionRef.kind="event"` → `HOOK_OUTPUT_INVALID` |
| `extra-root` | 根含 `persist` → `HOOK_OUTPUT_INVALID` |
| `p1-type` | `type="UserPromptSubmit"`（带 `sessionRef`）→ `HOOK_EVENT_UNSUPPORTED` |

另证：源码必须含 `validateHookEventEnvelopeCoreV1`。源码不得含 `validateHookReceiptEffectV1` / `validateHookReceiptAttemptV1` / `validateHookReceiptCoreV1` / `validateHookSnapshotCoreV1` / `validateHookDefinitionP0V1` / `validateHookEventsV1` / `classifyHookOutcomeV1` / `classifyHookRegistrationStateV1` / `validateExactRef` / `HOOK_EVENT_INVALID` / `HOOK_ENVELOPE_INVALID` / `HOOK_SESS_INVALID` / `HOOK_SESSION_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `character/domain` / `session/domain` / `skill/domain`。EVENT 回归仍绿。EVENT 合法五键对本刀非法。本刀合法六键对 EVENT 非法。EFFECT 合法八键作为根对本刀非法。001-G 合法 `{ events }` 作为根对本刀非法。RCPT 合法六键作为根对本刀非法。SNAP 合法六键作为根对本刀非法。001-F 合法 `{ state }` 作为根对本刀非法。`sessionRef.revision=-0` 在 focused TS 另证，不进 JSON。不得 leftover 钉 deliveryKey / resourceRefs / timeoutMs / runRef。不得 dual-required。不得冻 001 整页。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-15/p0/hook-event-envelope-session.test.ts packages/sdk/test/item-15/p0/hook-event-envelope.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/hooks/domain/event-envelope-session.ts packages/sdk/test/item-15/p0/hook-event-envelope-session.test.ts
git diff --check -- packages/sdk/src/hooks/domain/event-envelope-session.ts packages/sdk/test/fixtures/item-15/hook-event-envelope-session.v1.json packages/sdk/test/item-15/p0/hook-event-envelope-session.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 EVENT；抽出五键，不整包喂；不 persist / digest / Date；不发明 `HOOK_EVENT_INVALID` / `HOOK_ENVELOPE_INVALID` / `HOOK_SESS_INVALID` / `HOOK_SESSION_INVALID`；缺 sessionRef 不得退回 EVENT；不调用 EFFECT / ATTEMPT / RCPT / SNAP / DEF / 001-G / 001-A / kernel `validateExactRef`；不钉 deliveryKey / resourceRefs 数组 / timeoutMs / runRef；不 dual-required；不另建 classify
- [x] legal-min 合法；extra hash/run/root；missing-session / missing-type / wrong-kind 为 `HOOK_OUTPUT_INVALID`；p1-type 为 `HOOK_EVENT_UNSUPPORTED`
- [x] 不改 EVENT / EFFECT / ATTEMPT / RCPT / SNAP / DEF / 001-G 产品；15-001 / 20-001 / 17-001 / 18-001 / 19-001 / 16-001 / 31-001 / 22-001-A / 21-001-A / 29-001 / 09-003 / 23-001-A / 28-001 / 10-005 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 leftover 钉 deliveryKey identity / leftover 钉 timeoutMs / leftover 钉 digest / leftover 钉 resourceRefs 数组 / leftover 钉 safeSummary 上界 / leftover 钉 runRef / wrapping EFFECT leftover-pin / wrapping 001-G leftover-pin 单 type / 抽出 EFFECT / 抽出 001-G / 独立 `{ sessionRef }` wrap / 缺 sessionRef 退回 EVENT / 另建 classify / 把 001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001 整页保持 blocked。
