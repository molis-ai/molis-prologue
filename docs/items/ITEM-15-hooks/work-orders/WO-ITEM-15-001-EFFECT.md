# WO-ITEM-15-001-EFFECT HookReceipt effectRef 信封 Domain（抽出 ATTEMPT / ExactRef effect / 无 deliveryKey）

> 本页是 ACT-ITEM-15-001 的 **001-EFFECT** 唯一开工入口。实现者只读本页、CTR-ITEM-15-029、公共类型 `HookReceipt` 的 ATTEMPT 七键 + `effectRef`、已验收 [`001-ATTEMPT`](./WO-ITEM-15-001-ATTEMPT.md)、18-001-PROMPT / 17-001-ANCHOR ExactRef leftover 纪律。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ schemaVersion, ref, hookRef, sourceEventRef, state, replayed, handlerAttemptRef, effectRef }` → **必须抽出** ATTEMPT 七键。**不是** ATTEMPT 再包一层 handlerAttemptRef。**不是** ATTEMPT 上双 NEW optional。**不是** leftover 钉 `deliveryKey` identity（合同写 hash 公式）。**不是** leftover 钉 `outcome`（001-A 是 event×kind 判定，不是 receipt 字面）。**不是** leftover 钉 `errorCode`（合同无 identity 上界）。**不是** leftover 钉 `timeoutMs`。**不是** ITEM-10 TIME leftover-pin `effectRef`。**不是** persist。**不是** bus。**不是** classify 微 WO。**不是** 独立 `{ effectRef }` wrap。**不得把 15-001 / 10-002 / 08-004 / 18-001 / 20-001 / 17-001 / 16-001 / 19-001 / 31-001 / 22-001-A / 21-001-A / 29-001 / 09-003 / 23-001-A / 28-001 / 10-005 整页标 ready。** 不得改 001-A～G / HANDLER / FILTER / ID / DEF / SNAP / RCPT / ATTEMPT 产品函数体。不得占用 `FX-ITEM-15-001`～`024`。字母名是 **`EFFECT`**。路径 `WO-ITEM-15-001-EFFECT` 与 ITEM-10 TIME / ITEM-31 EFFECT 不同。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-15` / `ACT-ITEM-15-001` 切片 `15-001-EFFECT` / `CTR-ITEM-15-029` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + ATTEMPT 12/12；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `validateHookReceiptEffectV1`。**不覆盖** deliveryKey hash / outcome / timeout / bus / persist / 001 整页 |
| 已完成前置 | `WO-ITEM-15-001-ATTEMPT` `done/accepted`。本刀必须调用 ATTEMPT。不得把 `effectRef` 喂给 ATTEMPT。**禁止**调用 RCPT / SNAP / DEF / 001-F / 001-A / HANDLER / ID / G / FILTER / kernel `validateExactRef` |
| 直接后继 | leftover HookEventEnvelope 核心信封已由 [`WO-ITEM-15-001-EVENT`](./WO-ITEM-15-001-EVENT.md) 验收。leftover deliveryKey digest / outcome / timeout / bus / persist / sessionRef 仍开。001 整页仍 blocked。不得把 15-001 / 10-002 / 08-004 / 18-001 / 20-001 标 ready |
| 迁移分类 | `适配复用` ATTEMPT + ExactRef leftover（ATTEMPT / 18-PROMPT / 17-ANCHOR 纪律）；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 八键 ATTEMPT 七键 + `effectRef` leftover | **closed**（本刀 leftover 钉 ExactRef `"effect"`） |
| `02` deliveryKey hash / outcome 字面 / timeout 数值界 / bus / persist | **out of scope** |
| `03` 独立 `{ effectRef }` wrap / leftover 钉 digest / ATTEMPT 上双 NEW optional | **out of scope** |
| `04` 15-001 / 10-002 / 08-004 / 18-001 / 20-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **HookReceipt effectRef 信封 Domain** 半边。不把 001 标 ready。timeout / bus / persist 仍开。禁止独立 `{ effectRef }` wrap。禁止发明 `HOOK_EFFECT_INVALID` / `HOOK_ATTEMPT_INVALID` / `HOOK_RECEIPT_INVALID` / `HOOK_RCPT_INVALID` / `HOOK_SNAPSHOT_INVALID`。禁止 leftover 钉 `deliveryKey` identity。禁止 leftover 钉 `outcome`。禁止 leftover 钉 `errorCode`。禁止 leftover 钉 `timeoutMs`。禁止 ATTEMPT 上再绑一枚 NEW optional。禁止缺 `effectRef` 退回 ATTEMPT。禁止把 ATTEMPT 整包喂（ATTEMPT FORBIDDEN 含 `effectRef`）。禁止调用 kernel `validateExactRef`。禁止抽出 RCPT / SNAP / DEF / 001-A。禁止 `new Date`。禁止另建 classify。禁止 leftover 钉 ITEM-10 TIME `effectRef`。

ATTEMPT 已收口七键 `{ schemaVersion, ref, hookRef, sourceEventRef, state, replayed, handlerAttemptRef }`，把 `effectRef` 当 extra。公共类型写可选 `effectRef?: ExactRef<"effect">`。本刀 leftover 钉该 ExactRef 为新信封必填键（optional-as-required），顺序与 ATTEMPT wrapping RCPT leftover-pin `handlerAttemptRef` 相同。`handlerAttemptRef` 已由 ATTEMPT 收口，本刀 **只** NEW 一枚 `effectRef`。`outcome` 无 leftover-pinnable 字面闭集，本刀 **不** leftover 钉。`errorCode` 无合同 identity 上界，本刀 **不** leftover 钉。`timeoutMs` 无数值界，本刀 **不** leftover 钉。本刀独立可观察：ATTEMPT 合法七键对本刀非法。本刀合法八键对 ATTEMPT 非法。缺 `effectRef` 不得退回 ATTEMPT。RCPT 合法六键对本刀非法。SNAP 合法六键对本刀非法。001-F 合法 `{ state }` 对本刀非法。

## 1. 功能与目标

给 Hook receipt 一条同步 Domain：closed 八键 → 抽出 ATTEMPT 七键，leftover 钉 `effectRef` ExactRef `"effect"`，冻结 ATTEMPT 成功值 + `effectRef` 或稳定错误。不 persist，不算 digest，不解 timeout，不跑 bus，不钉 outcome。

### 1.1 leftover 钉

根闭集恰好八键：`schemaVersion`、`ref`、`hookRef`、`sourceEventRef`、`state`、`replayed`、`handlerAttemptRef`、`effectRef`。

LEGAL closed set = `{ schemaVersion, ref, hookRef, sourceEventRef, state, replayed, handlerAttemptRef, effectRef }`。

优先级：根信封 → 抽出 ATTEMPT 七键 → leftover 钉 `effectRef`。

- **必须**调用 `validateHookReceiptAttemptV1`。只传 ATTEMPT 七键。ATTEMPT 错误原样返回。**禁止**把 `effectRef` 放进喂给 ATTEMPT 的对象
- **禁止**把同一根对象整包喂给 ATTEMPT
- **禁止**独立闭集 `{ effectRef }`。**禁止**独立 ATTEMPT 七键 wrap（ATTEMPT 已验收）
- **禁止**调用 `validateHookReceiptCoreV1` / `validateHookSnapshotCoreV1` / `validateHookDefinitionP0V1` / `classifyHookRegistrationStateV1` / `classifyHookOutcomeV1` / `validateHookIdentityV1` / `validateExactRef` / `sha256Digest`
- `effectRef` leftover 钉 ExactRef `"effect"` 三键 `{ kind, id, revision }`：`kind==="effect"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` 整数 `1..2147483647` 非 `-0`
- 嵌套 ExactRef 读取走空 forbidden 集 `Object.freeze([])`，不得把根 FORBIDDEN 套到嵌套 `*.kind`。跟 ATTEMPT / RCPT 同一套 in-domain ExactRef，**不**调用 kernel `validateExactRef`
- extra-key including `deliveryKey` / `outcome` / `errorCode` / `timeoutMs` / `definitionFingerprint` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `HOOK_OUTPUT_INVALID`，子 Domain=0
- ATTEMPT 合法七键缺 `effectRef` → 本刀 `HOOK_OUTPUT_INVALID`（ATTEMPT 会接受）
- 本刀合法八键对 ATTEMPT 非法（ATTEMPT extra `effectRef`）
- RCPT 合法六键出现在根 → 本刀 `HOOK_OUTPUT_INVALID`
- SNAP 合法六键出现在根 → 本刀 `HOOK_OUTPUT_INVALID`
- 001-F 合法 `{ state }` 出现在根 → 本刀 `HOOK_OUTPUT_INVALID`
- 不发明 `HOOK_EFFECT_INVALID` / `HOOK_ATTEMPT_INVALID` / `HOOK_RECEIPT_INVALID` / `HOOK_RCPT_INVALID` / `HOOK_SNAPSHOT_INVALID` / `HOOK_STATE_INVALID` / `ADMIN_INPUT_INVALID`。ATTEMPT 错误原样
- **禁止** leftover 钉 persist / Date / digest / timeoutMs / deliveryKey identity / outcome / errorCode
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `character/domain` / `memory/domain` / `subagent/domain` / `skill/domain`

缺必填 → `HOOK_OUTPUT_INVALID`。

成功 `{ status:"ok", value:{ schemaVersion, ref, hookRef, sourceEventRef, state, replayed, handlerAttemptRef, effectRef } }`，其中前七键为 ATTEMPT frozen 成功值，`effectRef` leftover frozen。成功值不得含 `deliveryKey` / `outcome` / `timeoutMs`。

### 1.2 非目标

deliveryKey hash；outcome；errorCode；timeout 数值界；bus；persist；独立 `{ effectRef }` wrap；抽出 RCPT / SNAP / DEF / 001-A；ITEM-10 TIME `effectRef`；ATTEMPT 上双 NEW optional；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `effectRef?: ExactRef<"effect">`。ATTEMPT FORBIDDEN 含 `effectRef`。`handlerAttemptRef` 已由 ATTEMPT leftover 钉，本刀只 NEW 一枚键。`deliveryKey = hash(...)` 不得 leftover 钉 identity。`outcome` 不是 leftover-pinnable 字面。架构 `classifyPath` 只认 `hooks/domain/`。路径 `WO-ITEM-15-001-EFFECT`。与 ITEM-10 TIME leftover-pin `effectRef` / ITEM-31 EFFECT 不同路径。本刀不解 ITEM-10 Effect 状态机。

## 3. 架构位置与调用链

```text
validateHookReceiptEffectV1({ schemaVersion, ref, hookRef, sourceEventRef, state, replayed, handlerAttemptRef, effectRef })
→ 根八键
→ extract ATTEMPT 七键
→ validateHookReceiptAttemptV1
→ effectRef ExactRef "effect"
→ freeze ATTEMPT value + effectRef
   或 HOOK_OUTPUT_INVALID / ATTEMPT 原样码
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`HookReceipt.effectRef`；ATTEMPT；18-PROMPT / 17-ANCHOR ExactRef leftover 纪律；CTR-ITEM-15 `HOOK_OUTPUT_INVALID`。禁止发明 `HOOK_EFFECT_INVALID`。禁止占用 `FX-ITEM-15-001`～`024`。禁止调用 RCPT / SNAP / DEF / 001-F / 001-A / kernel `validateExactRef`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-15-hooks/contract.md
docs/items/ITEM-15-hooks/behavior.md
docs/items/ITEM-15-hooks/README.md
docs/items/ITEM-15-hooks/work-orders/WO-ITEM-15-001.md
docs/items/ITEM-15-hooks/work-orders/WO-ITEM-15-001-ATTEMPT.md
docs/items/ITEM-15-hooks/work-orders/WO-ITEM-15-001-EFFECT.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/hooks/domain/receipt-effect.ts
packages/sdk/test/fixtures/item-15/hook-receipt-effect.v1.json
packages/sdk/test/item-15/p0/hook-receipt-effect.test.ts
```

禁止改 001-A～G / HANDLER / FILTER / ID / DEF / SNAP / RCPT / ATTEMPT 产品函数体。禁止占用 `FX-ITEM-15-001`～`024`。禁止把 15-001 / 10-002 / 08-004 / 18-001 / 20-001 / 17-001 / 16-001 / 19-001 / 31-001 / 22-001-A / 21-001-A / 29-001 / 09-003 / 23-001-A / 28-001 / 10-005 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 ready 一句。禁止改 ITEM-20 产品或文档。禁止改 `docs/wyj-verify/README.md`。

禁止键：`deliveryKey` / `outcome` / `errorCode` / `timeoutMs` / `definitionFingerprint` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-15-029

**Surface：** `packages/sdk/src/hooks/domain/receipt-effect.ts#validateHookReceiptEffectV1`。无 public export。

**输入 / 输出：** closed 八键 → frozen `{ schemaVersion, ref, hookRef, sourceEventRef, state, replayed, handlerAttemptRef, effectRef }`。前七键为 ATTEMPT frozen 成功值。`effectRef` leftover ExactRef `"effect"`。

**稳定错误：** `HOOK_OUTPUT_INVALID`。本切片不发 `HOOK_EFFECT_INVALID` / `HOOK_ATTEMPT_INVALID` / `HOOK_RECEIPT_INVALID` / `HOOK_RCPT_INVALID` / `HOOK_SNAPSHOT_INVALID` / `ADMIN_INPUT_INVALID`。ATTEMPT 错误原样。

**Mock / 消费方：** focused `FX-ITEM-15-025`。ATTEMPT 回归。不要冻 001 整页。

**版本：** `1`。deliveryKey hash / timeout / bus / persist / leftover 钉 digest / leftover 钉 timeoutMs / leftover 钉 outcome / leftover 钉 errorCode / 独立 `{ effectRef }` / 整包喂 ATTEMPT / 缺 effectRef 退回 ATTEMPT / 抽出 RCPT / ATTEMPT 上双 NEW optional / 另建 classify / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。不解 timeout。

## 7. 验收

`hook-receipt-effect.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-15-025",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | ATTEMPT 七键 + `effectRef={kind:"effect",id:"eff.1",revision:1}` → `ok` |
| `extra-hash` | 根含 `deliveryKey` → `HOOK_OUTPUT_INVALID` |
| `extra-outcome` | 根含 `outcome` → `HOOK_OUTPUT_INVALID` |
| `missing-effect` | 无 `effectRef` → `HOOK_OUTPUT_INVALID` |
| `missing-attempt` | 无 `handlerAttemptRef` → `HOOK_OUTPUT_INVALID` |
| `wrong-kind` | `effectRef.kind="attempt"` → `HOOK_OUTPUT_INVALID` |
| `extra-root` | 根含 `persist` → `HOOK_OUTPUT_INVALID` |
| `extra-timeout` | 根含 `timeoutMs` → `HOOK_OUTPUT_INVALID` |

另证：源码必须含 `validateHookReceiptAttemptV1`。源码不得含 `validateHookReceiptCoreV1` / `validateHookSnapshotCoreV1` / `validateHookDefinitionP0V1` / `classifyHookRegistrationStateV1` / `classifyHookOutcomeV1` / `validateExactRef` / `HOOK_EFFECT_INVALID` / `HOOK_ATTEMPT_INVALID` / `HOOK_RECEIPT_INVALID` / `HOOK_SNAPSHOT_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `character/domain` / `session/domain` / `skill/domain`。ATTEMPT 回归仍绿。ATTEMPT 合法七键对本刀非法。本刀合法八键对 ATTEMPT 非法。RCPT 合法六键对本刀非法。SNAP 合法六键对本刀非法。001-F 合法 `{ state }` 对本刀非法。`schemaVersion="1"` 另证非法。`effectRef.revision=-0` 在 focused TS 另证，不进 JSON。不得 leftover 钉 deliveryKey / outcome / timeoutMs。不得冻 001 整页。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-15/p0/hook-receipt-effect.test.ts packages/sdk/test/item-15/p0/hook-receipt-attempt.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/hooks/domain/receipt-effect.ts packages/sdk/test/item-15/p0/hook-receipt-effect.test.ts
git diff --check -- packages/sdk/src/hooks/domain/receipt-effect.ts packages/sdk/test/fixtures/item-15/hook-receipt-effect.v1.json packages/sdk/test/item-15/p0/hook-receipt-effect.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 ATTEMPT；抽出七键，不整包喂；不 persist / digest / Date；不发明 `HOOK_EFFECT_INVALID` / `HOOK_ATTEMPT_INVALID` / `HOOK_RECEIPT_INVALID` / `HOOK_SNAPSHOT_INVALID`；缺 effectRef 不得退回 ATTEMPT；不调用 RCPT / SNAP / DEF / 001-F / 001-A / kernel `validateExactRef`；不钉 deliveryKey / outcome / timeoutMs
- [x] legal-min 合法；extra hash/outcome/root/timeout；missing-effect / missing-attempt / wrong-kind 为 `HOOK_OUTPUT_INVALID`
- [x] 不改 ATTEMPT / RCPT / SNAP / DEF / 001-F 产品；15-001 / 10-002 / 08-004 / 18-001 / 20-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 leftover 钉 deliveryKey identity / leftover 钉 timeoutMs / leftover 钉 digest / leftover 钉 outcome / 缺 effectRef 退回 ATTEMPT / 抽出 RCPT / 独立 `{ effectRef }` wrap / ATTEMPT 上双 NEW optional / 另建 classify / 把 001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001 整页保持 blocked。
