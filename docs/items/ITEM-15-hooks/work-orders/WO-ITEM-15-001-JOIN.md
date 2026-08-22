# WO-ITEM-15-001-JOIN HookReceipt RCPT+effectRef 信封 Domain（抽出 RCPT / ExactRef effect / 无 handlerAttemptRef）

> 本页是 ACT-ITEM-15-001 的 **001-JOIN** 唯一开工入口。实现者只读本页、CTR-ITEM-15-037、公共类型 `HookReceipt` 的 RCPT 六键 + `effectRef`、已验收 [`001-RCPT`](./WO-ITEM-15-001-RCPT.md)、[`001-ATTEMPT`](./WO-ITEM-15-001-ATTEMPT.md) 兄弟信封、[`001-EFFECT`](./WO-ITEM-15-001-EFFECT.md) 另一闭集、20-JOIN wrapping INVOKE leftover-pin resultRef 纪律。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ schemaVersion, ref, hookRef, sourceEventRef, state, replayed, effectRef }` → **必须抽出** RCPT 六键。**不是** RCPT 再包一层 replayed。**不是** 独立 `{ effectRef }` wrap。**不是** 抽出 ATTEMPT。**不是** wrapping RCPT leftover-pin handlerAttemptRef（重冻 ATTEMPT）。**不是** wrapping ATTEMPT leftover-pin effectRef（重冻 EFFECT）。**不是** wrapping EFFECT leftover-pin deliveryKey / outcome / timeoutMs。**不是** wrapping OPER leftover-pin timeout / deliveryKey / resourceRefs / safeSummary。**不是** leftover 钉 `deliveryKey` identity（合同写 hash 公式）。**不是** leftover 钉 `outcome`（001-A 是 event×kind 判定，不是 receipt 字面）。**不是** leftover 钉 `errorCode`（合同无 identity 上界）。**不是** leftover 钉 `timeoutMs`。**不是** leftover 钉 `handlerAttemptRef`。**不是** dual-required `handlerAttemptRef`+`effectRef`（那是 EFFECT）。**不是** persist。**不是** bus。**不是** Date。**不是** 可选缺省退回 RCPT。**不是** classify 微 WO。**不得把 15-001 / 20-001 / 17-001 / 18-001 / 19-001 / 16-001 / 31-001 / 22-001-A / 21-001-A / 29-001 / 09-003 / 23-001-A / 28-001 / 10-005 整页标 ready。** 不得改 001-A～G / HANDLER / FILTER / ID / DEF / SNAP / RCPT / ATTEMPT / EFFECT / EVENT / SESS / ARUN / ATRN / ITER / CALL / OPER 产品函数体。不得占用 `FX-ITEM-15-001`～`032`。字母名是 **`JOIN`**。不得使用 EFFECT（`WO-ITEM-15-001-EFFECT` 已存在 wrapping ATTEMPT leftover-pin effectRef）。不得使用 ATTEMPT / RCPT / OPER / CALL。路径 `WO-ITEM-15-001-JOIN` 与 `WO-ITEM-16-001-JOIN` / `WO-ITEM-17-001-JOIN` / `WO-ITEM-20-001-JOIN` / `WO-ITEM-29-001-JOIN` / ITEM-31 JOIN 不同。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-15` / `ACT-ITEM-15-001` 切片 `15-001-JOIN` / `CTR-ITEM-15-037` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + RCPT 13/13；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `validateHookReceiptJoinV1`。**不覆盖** deliveryKey hash / outcome / timeout / bus / persist / wrapping RCPT leftover-pin handlerAttemptRef / wrapping ATTEMPT leftover-pin effectRef / wrapping EFFECT leftover-pin / wrapping OPER leftover-pin / leftover 钉 handlerAttemptRef / 001 整页 |
| 已完成前置 | `WO-ITEM-15-001-RCPT` `done/accepted`。本刀必须调用 RCPT。不得把 `effectRef` 喂给 RCPT。**禁止**调用 ATTEMPT / EFFECT / SNAP / DEF / EVENT / 001-G / 001-A / HANDLER / ID / FILTER / kernel `validateExactRef` |
| 直接后继 | leftover deliveryKey digest / outcome / timeout / bus / persist 仍开。无下一枚 sequential ExactRef optional。001 整页仍 blocked。不得把 15-001 / 20-001 / 17-001 / 18-001 / 19-001 / 16-001 / 31-001 / 22-001-A / 21-001-A / 29-001 / 09-003 / 23-001-A / 28-001 / 10-005 标 ready |
| 迁移分类 | `适配复用` RCPT + ExactRef leftover（20-JOIN wrapping INVOKE leftover-pin resultRef / ATTEMPT wrapping RCPT leftover-pin handlerAttemptRef 纪律）；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 七键 RCPT 六键 + `effectRef` ExactRef leftover | **closed**（本刀 leftover 钉 ExactRef `"effect"`） |
| `02` deliveryKey hash / outcome 字面 / timeout 数值界 / bus / persist | **out of scope** |
| `03` wrapping RCPT leftover-pin handlerAttemptRef / wrapping ATTEMPT leftover-pin effectRef / wrapping EFFECT leftover-pin / wrapping OPER leftover-pin / leftover 钉 handlerAttemptRef / dual-required | **out of scope** |
| `04` 15-001 / 20-001 / 17-001 / 18-001 / 19-001 / 16-001 / 31-001 / 22-001-A / 21-001-A / 29-001 / 09-003 / 23-001-A / 28-001 / 10-005 整页 | **out of scope** |

本页关闭 001 leftover 的 **HookReceipt RCPT+effectRef 信封 Domain** 半边。不把 001 标 ready。timeout / bus / persist 仍开。禁止独立 `{ effectRef }` wrap。禁止可选缺省退回 RCPT（缺 `effectRef` 必须 `HOOK_OUTPUT_INVALID`，不得当 RCPT 成功）。禁止发明 `HOOK_JOIN_INVALID` / `HOOK_EFFECT_INVALID` / `HOOK_ATTEMPT_INVALID` / `HOOK_RECEIPT_INVALID` / `HOOK_RCPT_INVALID` / `HOOK_SNAPSHOT_INVALID`。禁止 leftover 钉 `deliveryKey` identity。禁止 leftover 钉 `outcome`。禁止 leftover 钉 `errorCode`。禁止 leftover 钉 `timeoutMs`。禁止 leftover 钉 `handlerAttemptRef`。禁止 dual-required `handlerAttemptRef`+`effectRef`。禁止缺 `effectRef` 退回 RCPT。禁止把 RCPT 整包喂（RCPT FORBIDDEN 含 `effectRef` 与 `handlerAttemptRef`）。禁止调用 ATTEMPT 产品。禁止调用 EFFECT 产品。禁止调用 SNAP / DEF / EVENT / 001-G。禁止调用 OPER / CALL 产品。禁止调用 kernel `validateExactRef`。禁止另建 classify。禁止 `new Date`。禁止重冻 ATTEMPT。禁止重冻 EFFECT。禁止 wrapping OPER leftover-pin timeout / deliveryKey / resourceRefs / safeSummary。

RCPT 已收口六键，把 `effectRef` 当 extra（FORBIDDEN 含 `effectRef` 与 `handlerAttemptRef`）。RCPT extra-effect 仍为 RCPT extra。公共类型写 `effectRef?: ExactRef<"effect">`，与 `handlerAttemptRef` 独立。ATTEMPT 已 leftover 钉 RCPT 六键 + `handlerAttemptRef` 兄弟信封（PARENT 形）。EFFECT wrapping ATTEMPT leftover-pin `effectRef` 是另一闭集（ATTEMPT 七键再加 `effectRef`，LINE 形八键含 `handlerAttemptRef`）；不得重冻 EFFECT。本刀 leftover 钉该 ExactRef 为新信封必填键（sequential optional-as-required **一枚 NEW 键**）。`handlerAttemptRef` 已由 ATTEMPT 领取，本刀 **只** NEW 一枚 `effectRef`，根上 **无** `handlerAttemptRef`。这与 20-JOIN 抽出 INVOKE leftover 钉 `resultRef`（该字段已由兄弟 YIELD leftover 钉在 CHILD wrap 上）同形。wrapping RCPT leftover-pin `handlerAttemptRef` 会重冻 ATTEMPT。wrapping ATTEMPT leftover-pin `effectRef` 会重冻 EFFECT。wrapping EFFECT leftover-pin deliveryKey / outcome / timeoutMs 禁止。wrapping OPER leftover-pin timeout / deliveryKey / resourceRefs / safeSummary 禁止。dual-required `handlerAttemptRef`+`effectRef` 是 EFFECT。本刀独立可观察：RCPT 合法六键对本刀非法。本刀合法七键对 RCPT 非法。缺 `effectRef` 不得退回 RCPT。ATTEMPT 合法七键对本刀非法。EFFECT 合法八键对本刀非法。SNAP 合法六键对本刀非法。001-F 合法 `{ state }` 对本刀非法。

## 1. 功能与目标

给 Hook receipt 一条同步 Domain：closed 七键 → 抽出 RCPT 六键，leftover 钉 `effectRef` ExactRef `"effect"`，冻结 RCPT 成功值 + `effectRef` 或稳定错误。不 persist，不算 digest，不解 timeout，不跑 bus，不钉 deliveryKey identity / outcome / timeoutMs / handlerAttemptRef。

用户结果：合法七键得到 frozen receipt；缺 `effectRef`、extra-key、错误 kind、或 RCPT 失败则稳定 `HOOK_OUTPUT_INVALID`（RCPT 原样码）。

### 1.1 leftover 钉

根闭集恰好七键：RCPT 六键 + `effectRef`。

Root closed set = `{ schemaVersion, ref, hookRef, sourceEventRef, state, replayed, effectRef }`。

LEGAL_JOIN = LEGAL_RCPT + `effectRef:{kind:"effect",id:"eff.1",revision:1}` = `{ schemaVersion:1, ref:{kind:"hook-receipt",id:"hr.1",revision:1}, hookRef:{kind:"hook",id:"hook.1",revision:1}, sourceEventRef:{kind:"event",id:"ev.1",revision:1}, state:"prepared", replayed:false, effectRef:{kind:"effect",id:"eff.1",revision:1} }`。LEGAL_RCPT = `{ schemaVersion:1, ref:{kind:"hook-receipt",id:"hr.1",revision:1}, hookRef:{kind:"hook",id:"hook.1",revision:1}, sourceEventRef:{kind:"event",id:"ev.1",revision:1}, state:"prepared", replayed:false }`。LEGAL_JOIN 即 RCPT extra-effect 输入。

优先级：根信封 → 抽出 RCPT 六键 → leftover 钉 `effectRef` ExactRef `"effect"`。

- **必须**调用 `validateHookReceiptCoreV1`。只传 RCPT 六键。RCPT 错误原样返回。**禁止**把 `effectRef` 放进喂给 RCPT 的对象
- **禁止**把同一根对象整包喂给 RCPT。这不是薄 concat
- **禁止**独立闭集 `{ effectRef }`（ExactRef wrap 过薄）。**禁止**独立 RCPT 六键 wrap（RCPT 已验收）
- **禁止**调用 `validateHookReceiptAttemptV1`。ATTEMPT 与本刀是兄弟，不是前置抽出
- **禁止**调用 `validateHookReceiptEffectV1`。抽出 EFFECT / wrapping ATTEMPT leftover-pin `effectRef` 会重冻 EFFECT
- **禁止**调用 `validateHookSnapshotCoreV1` / `validateHookDefinitionP0V1` / `validateHookEventEnvelopeCoreV1` / `validateHookEventsV1` / `classifyHookRegistrationStateV1` / `classifyHookOutcomeV1` / `validateHookIdentityV1` / `validateExactRef` / `sha256Digest` / `new Date`
- `effectRef` leftover 钉 ExactRef `"effect"` 三键 `{kind,id,revision}`：`kind==="effect"`；id UTF-8 1..256 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；revision 整数 1..2147483647 非 `-0`
- 嵌套 ExactRef 读取走空 forbidden 集 `Object.freeze([])`，不得把根 FORBIDDEN 套到嵌套 `*.kind`。跟 RCPT / ATTEMPT / EFFECT 同一套 in-domain ExactRef leftover，**不**调用 kernel `validateExactRef`
- extra including `deliveryKey` / `outcome` / `errorCode` / `handlerAttemptRef` / `timeoutMs` / `definitionFingerprint` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `HOOK_OUTPUT_INVALID`，子 Domain=0
- RCPT 合法六键缺 `effectRef` → 本刀 `HOOK_OUTPUT_INVALID`（RCPT 会接受；本刀独立可观察）。**禁止**缺省退回 RCPT
- 本刀合法七键对 RCPT 非法（RCPT extra `effectRef`；RCPT extra-effect 仍为 RCPT extra）
- ATTEMPT 合法七键出现在根 → 本刀 `HOOK_OUTPUT_INVALID`（含 `handlerAttemptRef`、缺 `effectRef`；不得抽出 ATTEMPT）
- EFFECT 合法八键出现在根 → 本刀 `HOOK_OUTPUT_INVALID`（含 `handlerAttemptRef`；不得抽出 EFFECT）
- SNAP 合法六键出现在根 → 本刀 `HOOK_OUTPUT_INVALID`
- 001-F 合法 `{ state }` 出现在根 → 本刀 `HOOK_OUTPUT_INVALID`
- 不发明 `HOOK_JOIN_INVALID` / `HOOK_EFFECT_INVALID` / `HOOK_ATTEMPT_INVALID` / `HOOK_RECEIPT_INVALID` / `HOOK_RCPT_INVALID` / `HOOK_SNAPSHOT_INVALID` / `HOOK_STATE_INVALID` / `ADMIN_INPUT_INVALID`。RCPT 错误原样
- **禁止** leftover 钉 persist / Date / digest / timeoutMs / deliveryKey identity / outcome / errorCode / handlerAttemptRef
- **禁止** wrapping RCPT leftover-pin handlerAttemptRef（callee 必须是 RCPT；那是 ATTEMPT）
- **禁止** wrapping ATTEMPT leftover-pin effectRef（那是 EFFECT）
- **禁止** wrapping EFFECT leftover-pin deliveryKey / outcome / timeoutMs
- **禁止** wrapping OPER leftover-pin timeout / deliveryKey / resourceRefs / safeSummary
- **禁止** dual-required。`handlerAttemptRef` 已由 ATTEMPT 领取。本刀只 NEW `effectRef`
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `character/domain` / `memory/domain` / `subagent/domain` / `skill/domain`

缺必填 → `HOOK_OUTPUT_INVALID`。

成功 `{ status:"ok", value:{ schemaVersion, ref, hookRef, sourceEventRef, state, replayed, effectRef } }`，其中前六键为 RCPT frozen 成功值，`effectRef` leftover frozen。成功值不得含 `handlerAttemptRef` / `deliveryKey` / `outcome` / `timeoutMs` / `persist`。

### 1.2 非目标

deliveryKey hash；outcome；errorCode；timeout 数值界；bus；persist；抽出 ATTEMPT；抽出 EFFECT；抽出 SNAP / DEF / EVENT / 001-G / OPER / CALL；独立 `{ effectRef }` wrap；缺 effectRef 退回 RCPT；wrapping RCPT leftover-pin handlerAttemptRef；wrapping ATTEMPT leftover-pin effectRef；wrapping EFFECT leftover-pin deliveryKey/outcome/timeoutMs；wrapping OPER leftover-pin timeout/deliveryKey/resourceRefs/safeSummary；dual-required；leftover 钉 handlerAttemptRef；重冻 ATTEMPT；重冻 EFFECT；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `effectRef?: ExactRef<"effect">`，与 `handlerAttemptRef?: ExactRef<"attempt">` 独立。RCPT FORBIDDEN 含 `effectRef` 与 `handlerAttemptRef`。extra-effect 仍为 RCPT extra。`handlerAttemptRef` 已由 ATTEMPT leftover 钉，本刀只 NEW 一枚键。ATTEMPT 已 leftover 钉 RCPT+handlerAttemptRef 兄弟信封；JOIN 是 RCPT 六键 + effectRef。EFFECT wrapping ATTEMPT leftover-pin effectRef 是另一闭集，不得重冻。`deliveryKey = hash(...)` 不得 leftover 钉 identity。`outcome` 不是 leftover-pinnable 字面。架构 `classifyPath` 只认 `hooks/domain/`。路径 `WO-ITEM-15-001-JOIN`。不 import ATTEMPT / EFFECT / SNAP / DEF / EVENT / 001-G / OPER / CALL / ITEM-20 / ITEM-16 / ITEM-29 / ITEM-31 产品。RCPT 六键信封保持关闭；本刀是新的七键包装信封，不改 RCPT 产品。本刀不解 persist / digest / Date。16-JOIN / 17-JOIN / 20-JOIN / 29-JOIN / ITEM-31 JOIN 是其他 Item 路径，不得混用。

## 3. 架构位置与调用链

```text
validateHookReceiptJoinV1(LEGAL_JOIN)
→ 根七键
→ extract RCPT 六键
→ validateHookReceiptCoreV1
→ effectRef ExactRef "effect"
→ freeze RCPT value + effectRef
   或 HOOK_OUTPUT_INVALID / RCPT 原样码
```

无 public facade。无 Promise。无 Port。Owner：ITEM-15 Domain。上游：RCPT。下游：focused 测试。不跨 ITEM-16 / ITEM-20 / ITEM-29 / ITEM-31。

### 3.1 只读 accepted source

`HookReceipt.effectRef`；001-RCPT；001-ATTEMPT 兄弟纪律；001-EFFECT 另一闭集不得重冻；20-JOIN wrapping INVOKE leftover-pin resultRef；CTR-ITEM-15 `HOOK_OUTPUT_INVALID`。禁止发明 `HOOK_JOIN_INVALID` / `HOOK_EFFECT_INVALID` / `HOOK_ATTEMPT_INVALID` / `HOOK_RECEIPT_INVALID` / `HOOK_RCPT_INVALID`。禁止占用 `FX-ITEM-15-001`～`032`。禁止调用 ATTEMPT / EFFECT / SNAP / DEF / EVENT / 001-G / 001-A / OPER / CALL / kernel `validateExactRef`。禁止重冻 EFFECT。禁止重冻 ATTEMPT。禁止另建 classify。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-15-hooks/contract.md
docs/items/ITEM-15-hooks/behavior.md
docs/items/ITEM-15-hooks/README.md
docs/items/ITEM-15-hooks/work-orders/WO-ITEM-15-001.md
docs/items/ITEM-15-hooks/work-orders/WO-ITEM-15-001-RCPT.md
docs/items/ITEM-15-hooks/work-orders/WO-ITEM-15-001-JOIN.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/hooks/domain/receipt-join.ts
packages/sdk/test/fixtures/item-15/hook-receipt-join.v1.json
packages/sdk/test/item-15/p0/hook-receipt-join.test.ts
```

禁止改 001-A～G / HANDLER / FILTER / ID / DEF / SNAP / RCPT / ATTEMPT / EFFECT / EVENT / SESS / ARUN / ATRN / ITER / CALL / OPER 产品函数体。禁止占用 `FX-ITEM-15-001`～`032`。禁止把 15-001 / 20-001 / 17-001 / 18-001 / 19-001 / 16-001 / 31-001 / 22-001-A / 21-001-A / 29-001 / 09-003 / 23-001-A / 28-001 / 10-005 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 ready 一句；主 Session 串行；**本刀设计关闭不写 roadmap**。禁止改 ITEM-20 产品或文档。禁止改 ITEM-16 产品或文档。禁止改 ITEM-29 产品或文档。禁止改 ITEM-31 产品或文档。禁止改 `docs/wyj-verify/`。禁止改 `docs/ox-check/`。禁止改 `packages/sdk/src/skill/**`。禁止 import `session/domain` / `skill/domain` / `character/domain`。

禁止键：`deliveryKey` / `outcome` / `errorCode` / `handlerAttemptRef` / `timeoutMs` / `definitionFingerprint` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

模块职责：根闭集校验；抽出 RCPT 六键；in-domain ExactRef leftover；冻结成功值。不复制 RCPT 六键校验。不调用 ATTEMPT。不调用 EFFECT。不调用 SNAP / DEF / EVENT / 001-G。不调用 OPER / CALL。

## 5. Contract

### CTR-ITEM-15-037

**Surface：** `packages/sdk/src/hooks/domain/receipt-join.ts#validateHookReceiptJoinV1`。无 public export。

**输入 / 输出：** closed 七键 → frozen RCPT 成功值 + `effectRef`。前六键为 RCPT frozen 成功值。`effectRef` leftover ExactRef `"effect"`。

**稳定错误：** `HOOK_OUTPUT_INVALID` 及 RCPT 原样码。本切片不发 `HOOK_JOIN_INVALID` / `HOOK_EFFECT_INVALID` / `HOOK_ATTEMPT_INVALID` / `HOOK_RECEIPT_INVALID` / `HOOK_RCPT_INVALID` / `HOOK_SNAPSHOT_INVALID` / `ADMIN_INPUT_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-15-033`。RCPT 回归。不要冻 001 整页。

**版本：** `1`。deliveryKey hash / timeout / bus / persist / leftover 钉 digest / leftover 钉 timeoutMs / leftover 钉 outcome / leftover 钉 handlerAttemptRef / wrapping RCPT leftover-pin handlerAttemptRef / wrapping ATTEMPT leftover-pin effectRef / wrapping EFFECT leftover-pin deliveryKey/outcome/timeoutMs / wrapping OPER leftover-pin timeout/deliveryKey/resourceRefs/safeSummary / 独立 `{ effectRef }` / 整包喂 RCPT / 缺 effectRef 退回 RCPT / 抽出 ATTEMPT/EFFECT / dual-required / 重冻 ATTEMPT / 重冻 EFFECT / 另建 classify / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数，无共享可变状态。幂等：无副作用。失败：稳定码，不抛。崩溃 / 恢复 / 回滚：N/A，无 I/O。不 persist。不算 digest。不解 timeout。不跑 bus。不钉 deliveryKey identity / timeoutMs / outcome / handlerAttemptRef。

## 7. 验收

`hook-receipt-join.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-15-033",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | RCPT 六键 + `effectRef={kind:"effect",id:"eff.1",revision:1}` → `ok` |
| `extra-attempt` | 根含 `handlerAttemptRef`（EFFECT/ATTEMPT 形）→ `HOOK_OUTPUT_INVALID` |
| `extra-hash` | 根含 `deliveryKey` → `HOOK_OUTPUT_INVALID` |
| `missing-effect` | 无 `effectRef`（RCPT 六键）→ `HOOK_OUTPUT_INVALID` |
| `missing-replayed` | 无 `replayed`（仍有 `effectRef`）→ `HOOK_OUTPUT_INVALID` |
| `wrong-kind` | `effectRef.kind="attempt"` → `HOOK_OUTPUT_INVALID` |
| `extra-root` | 根含 `persist` → `HOOK_OUTPUT_INVALID` |
| `extra-outcome` | 根含 `outcome` → `HOOK_OUTPUT_INVALID` |

另证：源码必须含 `validateHookReceiptCoreV1`。源码不得含 `validateHookReceiptAttemptV1` / `validateHookReceiptEffectV1` / `validateHookSnapshotCoreV1` / `validateHookDefinitionP0V1` / `validateExactRef` / `HOOK_JOIN_INVALID` / `HOOK_EFFECT_INVALID` / `HOOK_ATTEMPT_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `character/domain` / `session/domain` / `skill/domain`。RCPT 回归仍绿。RCPT 合法六键对本刀非法。本刀合法七键对 RCPT 非法。ATTEMPT 合法七键作为根对本刀非法。EFFECT 合法八键作为根对本刀非法。SNAP 合法六键作为根对本刀非法。001-F 合法 `{ state }` 作为根对本刀非法。`schemaVersion="1"` 另证非法。`effectRef.revision=-0` 在 focused TS 另证，不进 JSON。不得 leftover 钉 deliveryKey identity / timeoutMs / outcome / handlerAttemptRef。不得 wrapping RCPT leftover-pin handlerAttemptRef。不得 wrapping ATTEMPT leftover-pin effectRef。不得 wrapping EFFECT leftover-pin deliveryKey/outcome/timeoutMs。不得 wrapping OPER leftover-pin timeout/deliveryKey/resourceRefs/safeSummary。不得 dual-required。不得重冻 ATTEMPT。不得重冻 EFFECT。不得冻 001 整页。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-15/p0/hook-receipt-join.test.ts packages/sdk/test/item-15/p0/hook-receipt-core.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/hooks/domain/receipt-join.ts packages/sdk/test/item-15/p0/hook-receipt-join.test.ts
git diff --check -- packages/sdk/src/hooks/domain/receipt-join.ts packages/sdk/test/fixtures/item-15/hook-receipt-join.v1.json packages/sdk/test/item-15/p0/hook-receipt-join.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 RCPT；抽出六键，不整包喂；不 persist / digest / Date；不发明 `HOOK_JOIN_INVALID` / `HOOK_EFFECT_INVALID` / `HOOK_ATTEMPT_INVALID` / `HOOK_RECEIPT_INVALID` / `HOOK_RCPT_INVALID` / `HOOK_SNAPSHOT_INVALID`；缺 effectRef 不得退回 RCPT；不调用 ATTEMPT / EFFECT / SNAP / DEF / EVENT / 001-G / 001-A / kernel `validateExactRef`；不钉 deliveryKey identity / timeoutMs / outcome / handlerAttemptRef；不 wrapping RCPT leftover-pin handlerAttemptRef；不 wrapping ATTEMPT leftover-pin effectRef；不 wrapping EFFECT leftover-pin deliveryKey/outcome/timeoutMs；不 wrapping OPER leftover-pin timeout/deliveryKey/resourceRefs/safeSummary；不 dual-required；不重冻 ATTEMPT；不重冻 EFFECT
- [x] legal-min 合法；extra attempt/hash/root/outcome；missing-effect / missing-replayed / wrong-kind 为 `HOOK_OUTPUT_INVALID`
- [x] 不改 RCPT / ATTEMPT / EFFECT / SNAP / DEF / EVENT / OPER / CALL 产品；15-001 / 20-001 / 17-001 / 18-001 / 19-001 / 16-001 / 31-001 / 22-001-A / 21-001-A / 29-001 / 09-003 / 23-001-A / 28-001 / 10-005 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 leftover 钉 deliveryKey identity / leftover 钉 timeoutMs / leftover 钉 digest / leftover 钉 outcome / leftover 钉 handlerAttemptRef / wrapping RCPT leftover-pin handlerAttemptRef / wrapping ATTEMPT leftover-pin effectRef / wrapping EFFECT leftover-pin deliveryKey/outcome/timeoutMs / wrapping OPER leftover-pin timeout/deliveryKey/resourceRefs/safeSummary / 调用 ATTEMPT 产品 / 调用 EFFECT 产品 / 独立 `{ effectRef }` wrap / 缺 effectRef 退回 RCPT / dual-required / 重冻 ATTEMPT / 重冻 EFFECT / 另建 classify / 把 001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001 整页保持 blocked。

1. 确认页首 `ready/ready`。
2. 本刀设计关闭不写产品、不 commit、不改 roadmap。
3. 实现阶段写 Domain + fixture + focused test，跑 §7。
4. 不得改 15-001 / 20-001 / 17-001 / 18-001 / 19-001 / 16-001 / 31-001 / 22-001-A / 21-001-A / 29-001 / 09-003 / 23-001-A / 28-001 / 10-005 页首为 ready。
