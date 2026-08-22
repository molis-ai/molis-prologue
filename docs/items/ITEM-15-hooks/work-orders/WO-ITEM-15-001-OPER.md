# WO-ITEM-15-001-OPER HookEventEnvelope operationRef 信封 Domain（抽出 CALL / ExactRef operation / 无 deliveryKey hash）

> 本页是 ACT-ITEM-15-001 的 **001-OPER** 唯一开工入口。实现者只读本页、CTR-ITEM-15-036、公共类型 `HookEventEnvelope.operationRef?: ExactRef<"operation">`、已验收 [`001-CALL`](./WO-ITEM-15-001-CALL.md)、CALL / ITER / ATRN / ARUN / SESS / EVENT / CHILD ExactRef leftover 纪律。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 CALL 十键 + `operationRef` → **必须抽出** CALL 十键。**不是** CALL 再包一层 modelCallRef。**不是** wrapping EFFECT leftover-pin。**不是** wrapping ITER 产品。**不是** wrapping ATRN 产品。**不是** wrapping ARUN 产品。**不是** wrapping EVENT 产品。**不是** wrapping SESS 产品。**不是** wrapping 001-G leftover-pin 单 type。**不是** leftover 钉 `deliveryKey` identity（合同写 hash 公式）。**不是** leftover 钉 `resourceRefs` 数组（长度未钉）。**不是** leftover 钉 `timeoutMs`。**不是** leftover 钉 `safeSummary` 上界（P0 无字节界）。**不是** persist。**不是** bus。**不是** Date。**不是** 独立 `{ operationRef }` wrap。**不是** 可选缺省退回 CALL。**不是** dual-required `modelCallRef`+`operationRef`（`modelCallRef` 已由 CALL 收口）。**不是** classify 微 WO。**不是** ITEM-20 TURN。**不是** ITEM-04 Operation 产品。**不得把 15-001 / 20-001 / 17-001 / 18-001 / 19-001 / 16-001 / 31-001 / 22-001-A / 21-001-A / 29-001 / 09-003 / 23-001-A / 28-001 / 10-005 整页标 ready。** 不得改 001-A～G / HANDLER / FILTER / ID / DEF / SNAP / RCPT / ATTEMPT / EFFECT / EVENT / SESS / ARUN / ATRN / ITER / CALL 产品函数体。不得占用 `FX-ITEM-15-001`～`031`。字母名是 **`OPER`**。不得使用 CALL / ITER / ATRN / ARUN / SESS / TURN 作为本刀字母名。路径 `WO-ITEM-15-001-OPER` 与 ITEM-20 TURN 不同。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-15` / `ACT-ITEM-15-001` 切片 `15-001-OPER` / `CTR-ITEM-15-036` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + CALL 12/12；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `validateHookEventEnvelopeOperationV1`。**不覆盖** deliveryKey hash / resourceRefs 数组界 / timeout / bus / persist / 001 整页 |
| 已完成前置 | `WO-ITEM-15-001-CALL` `done/accepted`。本刀必须调用 CALL。不得把 `operationRef` 喂给 CALL。**禁止**调用 ITER / ATRN / ARUN / EVENT / SESS / EFFECT / ATTEMPT / RCPT / SNAP / DEF / 001-G / 001-A / HANDLER / ID / FILTER / kernel `validateExactRef` |
| 直接后继 | leftover `safeSummary` identity / `resourceRefs` 数组界 / deliveryKey digest / timeout / bus / persist 仍开。无下一枚 sequential ExactRef optional。001 整页仍 blocked。不得把 15-001 / 20-001 / 17-001 / 18-001 / 19-001 / 16-001 / 31-001 / 22-001-A / 21-001-A / 29-001 / 09-003 / 23-001-A / 28-001 / 10-005 标 ready |
| 迁移分类 | `适配复用` CALL + ExactRef leftover（CALL / ITER / ATRN / ARUN / SESS / EVENT / CHILD 纪律）；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 十一键 CALL 十键 + `operationRef` ExactRef leftover | **closed**（本刀 leftover 钉 ExactRef `"operation"`） |
| `02` deliveryKey hash / resourceRefs 数组界 / timeout 数值界 / bus / persist | **out of scope** |
| `03` 独立 `{ operationRef }` wrap / leftover 钉 digest / wrapping EFFECT leftover-pin / 调用 ITER / ATRN / ARUN / EVENT / SESS 产品 / dual-required | **out of scope** |
| `04` 15-001 / 20-001 / 17-001 / 18-001 / 19-001 / 16-001 / 31-001 / 22-001-A / 21-001-A / 29-001 / 09-003 / 23-001-A / 28-001 / 10-005 整页 | **out of scope** |

本页关闭 001 leftover 的 **HookEventEnvelope operationRef 信封 Domain** 半边。不把 001 标 ready。timeout / bus / persist 仍开。禁止独立 `{ operationRef }` wrap。禁止发明 `HOOK_OPER_INVALID` / `HOOK_OPERATION_INVALID` / `HOOK_CALL_INVALID` / `HOOK_MODEL_INVALID` / `HOOK_ITER_INVALID` / `HOOK_ITERATION_INVALID` / `HOOK_ATRN_INVALID` / `HOOK_TURN_INVALID` / `HOOK_EVENT_INVALID` / `HOOK_ENVELOPE_INVALID`。禁止 leftover 钉 `deliveryKey` identity。禁止 leftover 钉 `resourceRefs` 数组。禁止 leftover 钉 `timeoutMs`。禁止 leftover 钉 `safeSummary` 上界。禁止 wrapping EFFECT leftover-pin。禁止调用 ITER 产品。禁止调用 ATRN 产品。禁止调用 ARUN 产品。禁止调用 EVENT 产品。禁止调用 SESS 产品。禁止抽出 EFFECT。禁止抽出 001-G。禁止缺 `operationRef` 退回 CALL。禁止把 CALL 整包喂。禁止 dual-required。禁止调用 kernel `validateExactRef`。禁止另建 `classifyHookEventTypeV1`。禁止 `new Date`。禁止 ITEM-20 TURN。禁止 ITEM-04 Operation 产品。

CALL 已收口十键，把 `operationRef` 当 extra。公共类型写 `operationRef?: ExactRef<"operation">`。本刀 leftover 钉该 ExactRef 为新信封必填键（sequential optional-as-required **一枚 NEW 键**）。`modelCallRef` 已由 CALL 收口，本刀 **只** NEW 一枚 `operationRef`。无下一枚 sequential ExactRef optional。本刀独立可观察：CALL 合法十键对本刀非法。本刀合法十一键对 CALL 非法。缺 `operationRef` 不得退回 CALL。ITER 合法九键对本刀非法。ATRN 合法八键对本刀非法。ARUN 合法七键对本刀非法。SESS 合法六键对本刀非法。EVENT 合法五键对本刀非法。EFFECT 合法八键对本刀非法。001-G 合法 `{ events }` 对本刀非法。RCPT 合法六键对本刀非法。SNAP 合法六键对本刀非法。001-F 合法 `{ state }` 对本刀非法。

## 1. 功能与目标

给 Hook event envelope 一条同步 Domain：closed 十一键 → 抽出 CALL 十键，leftover 钉 `operationRef` ExactRef `"operation"`，冻结 CALL 成功值 + `operationRef` 或稳定错误。不 persist，不算 digest，不解 timeout，不跑 bus，不钉 deliveryKey / resourceRefs 数组 / timeoutMs / safeSummary 上界。

用户结果：合法十一键得到 frozen envelope；缺 `operationRef`、extra-key、错误 kind、或 CALL/ITER/ATRN/ARUN/SESS/EVENT 失败则稳定 `HOOK_OUTPUT_INVALID`（CALL-ITER-ATRN-ARUN-SESS-EVENT 原样 `HOOK_EVENT_UNSUPPORTED`）。

### 1.1 leftover 钉

根闭集恰好十一键：CALL 十键 + `operationRef`。

LEGAL_OPER = LEGAL_CALL + `operationRef:{kind:"operation",id:"op.1",revision:1}` = `{ schemaVersion:1, eventRef:{kind:"event",id:"ev.1",revision:1}, type:"PreToolUse", subjectRef:{kind:"session",id:"sess.1",revision:1}, deadlineAt:"dl.1", sessionRef:{kind:"session",id:"sess.1",revision:1}, runRef:{kind:"agent-run",id:"run.1",revision:1}, turnRef:{kind:"turn",id:"turn.1",revision:1}, iterationRef:{kind:"agent-iteration",id:"iter.1",revision:1}, modelCallRef:{kind:"model-call",id:"mc.1",revision:1}, operationRef:{kind:"operation",id:"op.1",revision:1} }`。

优先级：根信封 → 抽出 CALL 十键 → leftover 钉 `operationRef` ExactRef `"operation"`。

- **必须**调用 `validateHookEventEnvelopeCallV1`。只传 CALL 十键。CALL 错误原样返回（`HOOK_OUTPUT_INVALID` / `HOOK_EVENT_UNSUPPORTED`）。**禁止**把 `operationRef` 放进喂给 CALL 的对象
- **禁止**把同一根对象整包喂给 CALL
- **禁止**调用 `validateHookEventEnvelopeIterationV1`。不得把 ITER 当本刀上游产品
- **禁止**调用 `validateHookEventEnvelopeTurnV1`。不得把 ATRN 当本刀上游产品
- **禁止**调用 `validateHookEventEnvelopeRunV1`。不得把 ARUN 当本刀上游产品
- **禁止**调用 `validateHookEventEnvelopeSessionV1`。不得把 SESS 当本刀上游产品
- **禁止**调用 `validateHookEventEnvelopeCoreV1`。不得把 EVENT 当本刀上游产品
- **禁止**独立闭集 `{ operationRef }`。**禁止**独立 CALL 十键 wrap（CALL 已验收）
- **禁止**调用 `validateHookReceiptEffectV1` / `validateHookReceiptAttemptV1` / `validateHookReceiptCoreV1` / `validateHookSnapshotCoreV1` / `validateHookDefinitionP0V1` / `validateHookEventsV1` / `classifyHookOutcomeV1` / `classifyHookRegistrationStateV1` / `validateExactRef` / `sha256Digest` / `new Date`
- `operationRef` leftover 钉 ExactRef `"operation"` 三键 `{kind,id,revision}`：`kind==="operation"`；id UTF-8 1..256 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；revision 整数 1..2147483647 非 `-0`
- 嵌套 ExactRef 读取走空 forbidden 集 `Object.freeze([])`，不得把根 FORBIDDEN 套到嵌套 `*.kind`。跟 CALL / ITER / ATRN / ARUN / SESS / EVENT / CHILD 同一套 in-domain ExactRef leftover，**不**调用 kernel `validateExactRef`
- extra including `deliveryKey` / `safeSummary` / `resourceRefs` / `outcome` / `errorCode` / `timeoutMs` / `handlerAttemptRef` / `effectRef` / `events` / `definitionFingerprint` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `HOOK_OUTPUT_INVALID`，子 Domain=0
- CALL 合法十键缺 `operationRef` → 本刀 `HOOK_OUTPUT_INVALID`（CALL 会接受；本刀独立可观察）。**禁止**缺省退回 CALL
- 本刀合法十一键对 CALL 非法（CALL extra `operationRef`）
- ITER 合法九键出现在根 → 本刀 `HOOK_OUTPUT_INVALID`
- ATRN 合法八键出现在根 → 本刀 `HOOK_OUTPUT_INVALID`
- ARUN 合法七键出现在根 → 本刀 `HOOK_OUTPUT_INVALID`
- SESS 合法六键出现在根 → 本刀 `HOOK_OUTPUT_INVALID`
- EVENT 合法五键出现在根 → 本刀 `HOOK_OUTPUT_INVALID`
- EFFECT 合法八键出现在根 → 本刀 `HOOK_OUTPUT_INVALID`
- 001-G 合法 `{ events }` 出现在根 → 本刀 `HOOK_OUTPUT_INVALID`
- RCPT 合法六键出现在根 → 本刀 `HOOK_OUTPUT_INVALID`
- SNAP 合法六键出现在根 → 本刀 `HOOK_OUTPUT_INVALID`
- 001-F 合法 `{ state }` 出现在根 → 本刀 `HOOK_OUTPUT_INVALID`
- P1 type `UserPromptSubmit`（带 `sessionRef`+`runRef`+`turnRef`+`iterationRef`+`modelCallRef`+`operationRef`）经抽出 CALL → `HOOK_EVENT_UNSUPPORTED` 原样
- 不发明 `HOOK_OPER_INVALID` / `HOOK_OPERATION_INVALID` / `HOOK_CALL_INVALID` / `HOOK_MODEL_INVALID` / `HOOK_ITER_INVALID` / `HOOK_ITERATION_INVALID` / `HOOK_ATRN_INVALID` / `HOOK_TURN_INVALID` / `HOOK_EVENT_INVALID` / `HOOK_ENVELOPE_INVALID`。CALL/ITER/ATRN/ARUN/SESS/EVENT 错误原样
- **禁止** leftover 钉 persist / Date / digest / timeoutMs / deliveryKey identity / resourceRefs 数组 / safeSummary 上界
- **禁止** dual-required。`modelCallRef` 已由 CALL 收口。无下一枚 sequential ExactRef optional
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `character/domain` / `memory/domain` / `subagent/domain` / `skill/domain`

缺必填 → `HOOK_OUTPUT_INVALID`。

成功 `{ status:"ok", value:{ schemaVersion, eventRef, type, subjectRef, deadlineAt, sessionRef, runRef, turnRef, iterationRef, modelCallRef, operationRef } }`，其中前十键为 CALL frozen 成功值，`operationRef` leftover frozen。成功值不得含 `deliveryKey` / `resourceRefs` / `timeoutMs` / `safeSummary`。

### 1.2 非目标

deliveryKey hash；resourceRefs 数组界；safeSummary 上界；timeout 数值界；bus；persist；独立 `{ operationRef }` wrap；抽出 ITER / ATRN / ARUN / EVENT / SESS / EFFECT / 001-G；wrapping EFFECT leftover-pin；缺 operationRef 退回 CALL；dual-required；ITEM-20 TURN；ITEM-04 Operation 产品；另建 `classifyHookEventTypeV1`；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `operationRef?: ExactRef<"operation">`。CALL FORBIDDEN 含 `operationRef`。`modelCallRef` 已由 CALL leftover 钉，本刀只 NEW 一枚键。`deliveryKey = hash(...)` 不得 leftover 钉 identity。P0 `resourceRefs` 无数组界，不得发明 `16`。P0 `safeSummary` 无字节界，不得发明 `512`。架构 `classifyPath` 只认 `hooks/domain/`。路径 `WO-ITEM-15-001-OPER`。不 import EFFECT / ITER 产品 / ATRN 产品 / ARUN 产品 / EVENT 产品 / SESS 产品 / 001-G / ITEM-20 / ITEM-17 `session/domain`。CALL 十键信封保持关闭；本刀是新的十一键包装信封，不改 CALL 产品。本刀不解 HookBus I/O。

## 3. 架构位置与调用链

```text
validateHookEventEnvelopeOperationV1(LEGAL_OPER)
→ 根十一键
→ extract CALL 十键
→ validateHookEventEnvelopeCallV1
→ operationRef ExactRef "operation"
→ freeze CALL value + operationRef
   或 HOOK_OUTPUT_INVALID / CALL-ITER-ATRN-ARUN-SESS-EVENT 原样 HOOK_EVENT_UNSUPPORTED
```

无 public facade。无 Promise。无 Port。Owner：ITEM-15 Domain。上游：CALL。下游：focused 测试。不跨 ITEM-17 / ITEM-20 / ITEM-04 Operation 产品。

### 3.1 只读 accepted source

`HookEventEnvelope.operationRef`；001-CALL；CALL / ITER / ATRN / ARUN / SESS / EVENT / CHILD ExactRef leftover；CTR-ITEM-15 `HOOK_OUTPUT_INVALID` / `HOOK_EVENT_UNSUPPORTED`。禁止发明 `HOOK_OPER_INVALID` / `HOOK_OPERATION_INVALID` / `HOOK_CALL_INVALID` / `HOOK_MODEL_INVALID` / `HOOK_ITER_INVALID` / `HOOK_ITERATION_INVALID` / `HOOK_ATRN_INVALID` / `HOOK_TURN_INVALID` / `HOOK_EVENT_INVALID` / `HOOK_ENVELOPE_INVALID`。禁止占用 `FX-ITEM-15-001`～`031`。禁止调用 ITER / ATRN / ARUN / EVENT / SESS / EFFECT / ATTEMPT / RCPT / SNAP / DEF / 001-G / 001-A / kernel `validateExactRef`。禁止另建 `classifyHookEventTypeV1`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-15-hooks/contract.md
docs/items/ITEM-15-hooks/behavior.md
docs/items/ITEM-15-hooks/README.md
docs/items/ITEM-15-hooks/work-orders/WO-ITEM-15-001.md
docs/items/ITEM-15-hooks/work-orders/WO-ITEM-15-001-CALL.md
docs/items/ITEM-15-hooks/work-orders/WO-ITEM-15-001-OPER.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/hooks/domain/event-envelope-operation.ts
packages/sdk/test/fixtures/item-15/hook-event-envelope-operation.v1.json
packages/sdk/test/item-15/p0/hook-event-envelope-operation.test.ts
```

禁止改 001-A～G / HANDLER / FILTER / ID / DEF / SNAP / RCPT / ATTEMPT / EFFECT / EVENT / SESS / ARUN / ATRN / ITER / CALL 产品函数体。禁止占用 `FX-ITEM-15-001`～`031`。禁止把 15-001 / 20-001 / 17-001 / 18-001 / 19-001 / 16-001 / 31-001 / 22-001-A / 21-001-A / 29-001 / 09-003 / 23-001-A / 28-001 / 10-005 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 ready 一句；主 Session 串行；**本刀设计关闭不写 roadmap**。禁止改 ITEM-20 产品或文档。禁止改 ITEM-17 产品或文档。禁止改 ITEM-29 产品或文档。禁止改 `docs/wyj-verify/`。禁止改 `docs/ox-check/`。禁止改 `packages/sdk/src/skill/**`。禁止 import `session/domain` / `skill/domain` / `character/domain`。

禁止键：`deliveryKey` / `safeSummary` / `resourceRefs` / `outcome` / `errorCode` / `timeoutMs` / `handlerAttemptRef` / `effectRef` / `events` / `definitionFingerprint` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

模块职责：根闭集校验；抽出 CALL 十键；in-domain ExactRef leftover；冻结成功值。不复制 CALL 十键校验。不调用 ITER。不调用 ATRN。不调用 ARUN。不调用 EVENT。不调用 SESS。不调用 EFFECT。不调用 001-G。

## 5. Contract

### CTR-ITEM-15-036

**Surface：** `packages/sdk/src/hooks/domain/event-envelope-operation.ts#validateHookEventEnvelopeOperationV1`。无 public export。

**输入 / 输出：** closed 十一键 → frozen CALL 成功值 + `operationRef`。`operationRef` leftover ExactRef `"operation"`。

**稳定错误：** `HOOK_OUTPUT_INVALID` 及 CALL-ITER-ATRN-ARUN-SESS-EVENT 原样 `HOOK_EVENT_UNSUPPORTED`。本切片不发 `HOOK_OPER_INVALID` / `HOOK_OPERATION_INVALID` / `HOOK_CALL_INVALID` / `HOOK_MODEL_INVALID` / `HOOK_ITER_INVALID` / `HOOK_ITERATION_INVALID` / `HOOK_ATRN_INVALID` / `HOOK_TURN_INVALID` / `HOOK_EVENT_INVALID` / `HOOK_ENVELOPE_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-15-032`。CALL 回归。不要冻 001 整页。

**版本：** `1`。deliveryKey hash / timeout / bus / persist / leftover 钉 digest / leftover 钉 timeoutMs / leftover 钉 resourceRefs 数组 / leftover 钉 safeSummary 上界 / 独立 `{ operationRef }` / 整包喂 CALL / 缺 operationRef 退回 CALL / wrapping EFFECT leftover-pin / 调用 ITER 产品 / 调用 ATRN 产品 / 调用 ARUN 产品 / 调用 EVENT 产品 / 调用 SESS 产品 / 抽出 001-G / dual-required / 另建 classify / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数，无共享可变状态。幂等：无副作用。失败：稳定码，不抛。崩溃 / 恢复 / 回滚：N/A，无 I/O。不 persist。不算 digest。不解 timeout。不跑 bus。不钉 deliveryKey identity / resourceRefs 数组 / timeoutMs / safeSummary 上界。

## 7. 验收

`hook-event-envelope-operation.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-15-032",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | CALL 十键 + `operationRef={kind:"operation",id:"op.1",revision:1}` → `ok` |
| `extra-hash` | 根含 `deliveryKey` → `HOOK_OUTPUT_INVALID` |
| `extra-summary` | 根含 `safeSummary` → `HOOK_OUTPUT_INVALID` |
| `missing-op` | 无 `operationRef`（CALL 十键）→ `HOOK_OUTPUT_INVALID` |
| `missing-call` | 无 `modelCallRef`（OPER 十一键减 `modelCallRef`，仍含 `operationRef`）→ `HOOK_OUTPUT_INVALID` |
| `wrong-kind` | `operationRef.kind="session"` → `HOOK_OUTPUT_INVALID` |
| `extra-root` | 根含 `persist` → `HOOK_OUTPUT_INVALID` |
| `p1-type` | `type="UserPromptSubmit"`（带 `sessionRef`+`runRef`+`turnRef`+`iterationRef`+`modelCallRef`+`operationRef`）→ `HOOK_EVENT_UNSUPPORTED` |

另证：源码必须含 `validateHookEventEnvelopeCallV1`。源码不得含 `validateHookEventEnvelopeIterationV1` / `validateHookEventEnvelopeTurnV1` / `validateHookEventEnvelopeRunV1` / `validateHookEventEnvelopeSessionV1` / `validateHookEventEnvelopeCoreV1` / `validateHookReceiptEffectV1` / `validateHookReceiptAttemptV1` / `validateHookReceiptCoreV1` / `validateHookSnapshotCoreV1` / `validateHookDefinitionP0V1` / `validateHookEventsV1` / `classifyHookOutcomeV1` / `classifyHookRegistrationStateV1` / `validateExactRef` / `HOOK_OPER_INVALID` / `HOOK_OPERATION_INVALID` / `HOOK_CALL_INVALID` / `HOOK_MODEL_INVALID` / `HOOK_ITER_INVALID` / `HOOK_ITERATION_INVALID` / `HOOK_ATRN_INVALID` / `HOOK_TURN_INVALID` / `HOOK_EVENT_INVALID` / `HOOK_ENVELOPE_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `character/domain` / `session/domain` / `skill/domain`。CALL 回归仍绿。CALL 合法十键对本刀非法。本刀合法十一键对 CALL 非法。ITER 合法九键作为根对本刀非法。ATRN 合法八键作为根对本刀非法。ARUN 合法七键作为根对本刀非法。SESS 合法六键作为根对本刀非法。EVENT 合法五键作为根对本刀非法。EFFECT 合法八键作为根对本刀非法。001-G 合法 `{ events }` 作为根对本刀非法。RCPT 合法六键作为根对本刀非法。SNAP 合法六键作为根对本刀非法。001-F 合法 `{ state }` 作为根对本刀非法。`operationRef.revision=-0` 在 focused TS 另证，不进 JSON。不得 leftover 钉 deliveryKey / resourceRefs / timeoutMs / safeSummary 上界。不得 dual-required。不得冻 001 整页。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-15/p0/hook-event-envelope-operation.test.ts packages/sdk/test/item-15/p0/hook-event-envelope-call.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/hooks/domain/event-envelope-operation.ts packages/sdk/test/item-15/p0/hook-event-envelope-operation.test.ts
git diff --check -- packages/sdk/src/hooks/domain/event-envelope-operation.ts packages/sdk/test/fixtures/item-15/hook-event-envelope-operation.v1.json packages/sdk/test/item-15/p0/hook-event-envelope-operation.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 CALL；抽出十键，不整包喂；不 persist / digest / Date；不发明 `HOOK_OPER_INVALID` / `HOOK_OPERATION_INVALID` / `HOOK_CALL_INVALID` / `HOOK_MODEL_INVALID` / `HOOK_ITER_INVALID` / `HOOK_ITERATION_INVALID` / `HOOK_ATRN_INVALID` / `HOOK_TURN_INVALID` / `HOOK_EVENT_INVALID` / `HOOK_ENVELOPE_INVALID`；缺 operationRef 不得退回 CALL；不调用 ITER / ATRN / ARUN / EVENT / SESS / EFFECT / ATTEMPT / RCPT / SNAP / DEF / 001-G / 001-A / kernel `validateExactRef`；不钉 deliveryKey / resourceRefs 数组 / timeoutMs / safeSummary 上界；不 dual-required；不另建 classify
- [x] legal-min 合法；extra hash/summary/root；missing-op / missing-call / wrong-kind 为 `HOOK_OUTPUT_INVALID`；p1-type 为 `HOOK_EVENT_UNSUPPORTED`
- [x] 不改 CALL / ITER / ATRN / ARUN / SESS / EVENT / EFFECT / ATTEMPT / RCPT / SNAP / DEF / 001-G 产品；15-001 / 20-001 / 17-001 / 18-001 / 19-001 / 16-001 / 31-001 / 22-001-A / 21-001-A / 29-001 / 09-003 / 23-001-A / 28-001 / 10-005 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 leftover 钉 deliveryKey identity / leftover 钉 timeoutMs / leftover 钉 digest / leftover 钉 resourceRefs 数组 / leftover 钉 safeSummary 上界 / wrapping EFFECT leftover-pin / 调用 ITER 产品 / 调用 ATRN 产品 / 调用 ARUN 产品 / 调用 EVENT 产品 / 调用 SESS 产品 / wrapping 001-G leftover-pin 单 type / 抽出 EFFECT / 抽出 001-G / 独立 `{ operationRef }` wrap / 缺 operationRef 退回 CALL / dual-required / 另建 classify / 把 001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001 整页保持 blocked。

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 15-001 / 20-001 / 17-001 / 18-001 / 19-001 / 16-001 / 31-001 / 22-001-A / 21-001-A / 29-001 / 09-003 / 23-001-A / 28-001 / 10-005 页首为 ready。
