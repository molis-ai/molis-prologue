# WO-ITEM-15-001-ATTEMPT HookReceipt handlerAttemptRef 信封 Domain（抽出 RCPT / ExactRef attempt / 无 deliveryKey）

> 本页是 ACT-ITEM-15-001 的 **001-ATTEMPT** 唯一开工入口。实现者只读本页、CTR-ITEM-15-028、公共类型 `HookReceipt` 的 RCPT 六键 + `handlerAttemptRef`、已验收 [`001-RCPT`](./WO-ITEM-15-001-RCPT.md)、18-001-PROMPT / 17-001-ANCHOR ExactRef leftover 纪律。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ schemaVersion, ref, hookRef, sourceEventRef, state, replayed, handlerAttemptRef }` → **必须抽出** RCPT 六键。**不是** RCPT 再包一层 replayed。**不是** leftover 钉 `deliveryKey` identity（合同写 hash 公式）。**不是** leftover 钉 `outcome`（001-A 是 event×kind 判定，不是 receipt 字面）。**不是** leftover 钉 `errorCode`（合同无 identity 上界）。**不是** leftover 钉 `effectRef`（不得与 handlerAttemptRef 绑成双 NEW optional）。**不是** leftover 钉 `timeoutMs`。**不是** persist。**不是** bus。**不是** classify 微 WO。**不是** 独立 `{ handlerAttemptRef }` wrap。**不得把 15-001 / 10-002 / 08-004 / 18-001 / 20-001 / 17-001 / 16-001 / 19-001 / 31-001 / 22-001-A / 21-001-A / 29-001 整页标 ready。** 不得改 001-A～G / HANDLER / FILTER / ID / DEF / SNAP / RCPT 产品函数体。不得占用 `FX-ITEM-15-001`～`023`。字母名是 **`ATTEMPT`**。路径 `WO-ITEM-15-001-ATTEMPT` 与 ITEM-29 ATTEMPT 不同。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-15` / `ACT-ITEM-15-001` 切片 `15-001-ATTEMPT` / `CTR-ITEM-15-028` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + RCPT 13/13；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `validateHookReceiptAttemptV1`。**不覆盖** deliveryKey hash / outcome / timeout / bus / persist / 001 整页 |
| 已完成前置 | `WO-ITEM-15-001-RCPT` `done/accepted`。本刀必须调用 RCPT。不得把 `handlerAttemptRef` 喂给 RCPT。**禁止**调用 SNAP / DEF / 001-F / 001-A / HANDLER / ID / G / FILTER / kernel `validateExactRef` |
| 直接后继 | leftover effectRef 已由 [`WO-ITEM-15-001-EFFECT`](./WO-ITEM-15-001-EFFECT.md) 领取。leftover deliveryKey digest / outcome / timeout / bus / persist 仍开。001 整页仍 blocked。不得把 15-001 / 10-002 / 08-004 / 18-001 / 20-001 标 ready |
| 迁移分类 | `适配复用` RCPT + ExactRef leftover（18-PROMPT / 17-ANCHOR 纪律）；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 七键 RCPT 六键 + `handlerAttemptRef` leftover | **closed**（本刀 leftover 钉 ExactRef `"attempt"`） |
| `02` deliveryKey hash / outcome 字面 / timeout 数值界 / bus / persist | **out of scope** |
| `03` 独立 `{ handlerAttemptRef }` wrap / leftover 钉 digest / leftover 钉 effectRef 双必填 | **out of scope** |
| `04` 15-001 / 10-002 / 08-004 / 18-001 / 20-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **HookReceipt handlerAttemptRef 信封 Domain** 半边。不把 001 标 ready。timeout / bus / persist 仍开。禁止独立 `{ handlerAttemptRef }` wrap。禁止发明 `HOOK_ATTEMPT_INVALID` / `HOOK_RECEIPT_INVALID` / `HOOK_RCPT_INVALID` / `HOOK_SNAPSHOT_INVALID`。禁止 leftover 钉 `deliveryKey` identity。禁止 leftover 钉 `outcome`。禁止 leftover 钉 `errorCode`。禁止 leftover 钉 `timeoutMs`。禁止 leftover 钉 `effectRef`（optional 对 optional 绑成双必填不诚实）。禁止缺 `handlerAttemptRef` 退回 RCPT。禁止把 RCPT 整包喂（RCPT FORBIDDEN 含 `handlerAttemptRef`）。禁止调用 kernel `validateExactRef`。禁止抽出 SNAP / DEF / 001-A。禁止 `new Date`。禁止另建 classify。

RCPT 已收口六键 `{ schemaVersion, ref, hookRef, sourceEventRef, state, replayed }`，把 `handlerAttemptRef` 当 extra。公共类型写可选 `handlerAttemptRef?: ExactRef<"attempt">`。本刀 leftover 钉该 ExactRef 为新信封必填键（optional-as-required），顺序与 INSTR wrapping PROMPT leftover-pin `developerInstructionsRef` 相同。`outcome` 无 leftover-pinnable 字面闭集，本刀 **不** leftover 钉。`errorCode` 无合同 identity 上界，本刀 **不** leftover 钉。本刀独立可观察：RCPT 合法六键对本刀非法。本刀合法七键对 RCPT 非法。缺 `handlerAttemptRef` 不得退回 RCPT。SNAP 合法六键对本刀非法。001-F 合法 `{ state }` 对本刀非法。

## 1. 功能与目标

给 Hook receipt 一条同步 Domain：closed 七键 → 抽出 RCPT 六键，leftover 钉 `handlerAttemptRef` ExactRef `"attempt"`，冻结 RCPT 成功值 + `handlerAttemptRef` 或稳定错误。不 persist，不算 digest，不解 timeout，不跑 bus，不钉 outcome。

### 1.1 leftover 钉

根闭集恰好七键：`schemaVersion`、`ref`、`hookRef`、`sourceEventRef`、`state`、`replayed`、`handlerAttemptRef`。

优先级：根信封 → 抽出 RCPT 六键 → leftover 钉 `handlerAttemptRef`。

- **必须**调用 `validateHookReceiptCoreV1`。只传 RCPT 六键。RCPT 错误原样返回。**禁止**把 `handlerAttemptRef` 放进喂给 RCPT 的对象
- **禁止**把同一根对象整包喂给 RCPT
- **禁止**独立闭集 `{ handlerAttemptRef }`。**禁止**独立 RCPT 六键 wrap（RCPT 已验收）
- **禁止**调用 `validateHookSnapshotCoreV1` / `validateHookDefinitionP0V1` / `classifyHookRegistrationStateV1` / `classifyHookOutcomeV1` / `validateHookIdentityV1` / `validateExactRef` / `sha256Digest`
- `handlerAttemptRef` leftover 钉 ExactRef `"attempt"` 三键 `{ kind, id, revision }`：`kind==="attempt"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` 整数 `1..2147483647` 非 `-0`
- 嵌套 ExactRef 读取走空 forbidden 集 `Object.freeze([])`，不得把根 FORBIDDEN 套到嵌套 `*.kind`。跟 RCPT 同一套 in-domain ExactRef，**不**调用 kernel `validateExactRef`
- extra-key including `deliveryKey` / `outcome` / `errorCode` / `effectRef` / `timeoutMs` / `definitionFingerprint` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `HOOK_OUTPUT_INVALID`，子 Domain=0
- RCPT 合法六键缺 `handlerAttemptRef` → 本刀 `HOOK_OUTPUT_INVALID`（RCPT 会接受）
- 本刀合法七键对 RCPT 非法（RCPT extra `handlerAttemptRef`）
- SNAP 合法六键出现在根 → 本刀 `HOOK_OUTPUT_INVALID`
- 001-F 合法 `{ state }` 出现在根 → 本刀 `HOOK_OUTPUT_INVALID`
- 不发明 `HOOK_ATTEMPT_INVALID` / `HOOK_RECEIPT_INVALID` / `HOOK_RCPT_INVALID` / `HOOK_SNAPSHOT_INVALID` / `HOOK_STATE_INVALID` / `ADMIN_INPUT_INVALID`。RCPT 错误原样
- **禁止** leftover 钉 persist / Date / digest / timeoutMs / deliveryKey identity / outcome / errorCode / effectRef
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `character/domain` / `memory/domain` / `subagent/domain` / `skill/domain`

缺必填 → `HOOK_OUTPUT_INVALID`。

成功 `{ status:"ok", value:{ schemaVersion, ref, hookRef, sourceEventRef, state, replayed, handlerAttemptRef } }`，其中前六键为 RCPT frozen 成功值，`handlerAttemptRef` leftover frozen。成功值不得含 `deliveryKey` / `outcome` / `effectRef` / `timeoutMs`。

### 1.2 非目标

deliveryKey hash；outcome；errorCode；timeout 数值界；effectRef；bus；persist；独立 `{ handlerAttemptRef }` wrap；抽出 SNAP / DEF / 001-A；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `handlerAttemptRef?: ExactRef<"attempt">`。RCPT FORBIDDEN 含 `handlerAttemptRef`。`deliveryKey = hash(...)` 不得 leftover 钉 identity。`outcome` 不是 leftover-pinnable 字面。架构 `classifyPath` 只认 `hooks/domain/`。路径 `WO-ITEM-15-001-ATTEMPT`。与 ITEM-29 ATTEMPT 不同路径。本刀不解 ITEM-04 Attempt service。

## 3. 架构位置与调用链

```text
validateHookReceiptAttemptV1({ schemaVersion, ref, hookRef, sourceEventRef, state, replayed, handlerAttemptRef })
→ 根七键
→ extract RCPT 六键
→ validateHookReceiptCoreV1
→ handlerAttemptRef ExactRef "attempt"
→ freeze RCPT value + handlerAttemptRef
   或 HOOK_OUTPUT_INVALID / RCPT 原样码
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`HookReceipt.handlerAttemptRef`；RCPT；18-PROMPT / 17-ANCHOR ExactRef leftover 纪律；CTR-ITEM-15 `HOOK_OUTPUT_INVALID`。禁止发明 `HOOK_ATTEMPT_INVALID`。禁止占用 `FX-ITEM-15-001`～`023`。禁止调用 SNAP / DEF / 001-F / 001-A / kernel `validateExactRef`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-15-hooks/contract.md
docs/items/ITEM-15-hooks/behavior.md
docs/items/ITEM-15-hooks/README.md
docs/items/ITEM-15-hooks/work-orders/WO-ITEM-15-001.md
docs/items/ITEM-15-hooks/work-orders/WO-ITEM-15-001-RCPT.md
docs/items/ITEM-15-hooks/work-orders/WO-ITEM-15-001-ATTEMPT.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/hooks/domain/receipt-attempt.ts
packages/sdk/test/fixtures/item-15/hook-receipt-attempt.v1.json
packages/sdk/test/item-15/p0/hook-receipt-attempt.test.ts
```

禁止改 001-A～G / HANDLER / FILTER / ID / DEF / SNAP / RCPT 产品函数体。禁止占用 `FX-ITEM-15-001`～`023`。禁止把 15-001 / 10-002 / 08-004 / 18-001 / 20-001 / 17-001 / 16-001 / 19-001 / 31-001 / 22-001-A / 21-001-A / 29-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 ready 一句。禁止改 ITEM-20 产品或文档。禁止改 `docs/wyj-verify/README.md`。

禁止键：`deliveryKey` / `outcome` / `errorCode` / `effectRef` / `timeoutMs` / `definitionFingerprint` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-15-028

**Surface：** `packages/sdk/src/hooks/domain/receipt-attempt.ts#validateHookReceiptAttemptV1`。无 public export。

**输入 / 输出：** closed 七键 → frozen `{ schemaVersion, ref, hookRef, sourceEventRef, state, replayed, handlerAttemptRef }`。前六键为 RCPT frozen 成功值。`handlerAttemptRef` leftover ExactRef `"attempt"`。

**稳定错误：** `HOOK_OUTPUT_INVALID`。本切片不发 `HOOK_ATTEMPT_INVALID` / `HOOK_RECEIPT_INVALID` / `HOOK_RCPT_INVALID` / `HOOK_SNAPSHOT_INVALID` / `ADMIN_INPUT_INVALID`。RCPT 错误原样。

**Mock / 消费方：** focused `FX-ITEM-15-024`。RCPT 回归。不要冻 001 整页。

**版本：** `1`。deliveryKey hash / timeout / bus / persist / leftover 钉 digest / leftover 钉 timeoutMs / leftover 钉 outcome / leftover 钉 effectRef / 独立 `{ handlerAttemptRef }` / 整包喂 RCPT / 缺 handlerAttemptRef 退回 RCPT / 抽出 SNAP / 另建 classify / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。不解 timeout。

## 7. 验收

`hook-receipt-attempt.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-15-024",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | RCPT 六键 + `handlerAttemptRef={kind:"attempt",id:"att.1",revision:1}` → `ok` |
| `extra-hash` | 根含 `deliveryKey` → `HOOK_OUTPUT_INVALID` |
| `extra-outcome` | 根含 `outcome` → `HOOK_OUTPUT_INVALID` |
| `missing-attempt` | 无 `handlerAttemptRef` → `HOOK_OUTPUT_INVALID` |
| `missing-replayed` | 无 `replayed` → `HOOK_OUTPUT_INVALID` |
| `wrong-kind` | `handlerAttemptRef.kind="hook"` → `HOOK_OUTPUT_INVALID` |
| `extra-root` | 根含 `persist` → `HOOK_OUTPUT_INVALID` |
| `extra-effect` | 根含 `effectRef` → `HOOK_OUTPUT_INVALID` |

另证：源码必须含 `validateHookReceiptCoreV1`。源码不得含 `validateHookSnapshotCoreV1` / `validateHookDefinitionP0V1` / `classifyHookRegistrationStateV1` / `classifyHookOutcomeV1` / `validateExactRef` / `HOOK_ATTEMPT_INVALID` / `HOOK_RECEIPT_INVALID` / `HOOK_SNAPSHOT_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `character/domain` / `session/domain`。RCPT 回归仍绿。RCPT 合法六键对本刀非法。本刀合法七键对 RCPT 非法。SNAP 合法六键对本刀非法。001-F 合法 `{ state }` 对本刀非法。`schemaVersion="1"` 另证非法。`handlerAttemptRef.revision=-0` 在 focused TS 另证，不进 JSON。不得 leftover 钉 deliveryKey / outcome / effectRef。不得冻 001 整页。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-15/p0/hook-receipt-attempt.test.ts packages/sdk/test/item-15/p0/hook-receipt-core.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/hooks/domain/receipt-attempt.ts packages/sdk/test/item-15/p0/hook-receipt-attempt.test.ts
git diff --check -- packages/sdk/src/hooks/domain/receipt-attempt.ts packages/sdk/test/fixtures/item-15/hook-receipt-attempt.v1.json packages/sdk/test/item-15/p0/hook-receipt-attempt.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 RCPT；抽出六键，不整包喂；不 persist / digest / Date；不发明 `HOOK_ATTEMPT_INVALID` / `HOOK_RECEIPT_INVALID` / `HOOK_SNAPSHOT_INVALID`；缺 handlerAttemptRef 不得退回 RCPT；不调用 SNAP / DEF / 001-F / 001-A / kernel `validateExactRef`；不钉 deliveryKey / outcome / timeoutMs / effectRef
- [x] legal-min 合法；extra hash/outcome/root/effect；missing-attempt / missing-replayed / wrong-kind 为 `HOOK_OUTPUT_INVALID`
- [x] 不改 RCPT / SNAP / DEF / 001-F 产品；15-001 / 10-002 / 08-004 / 18-001 / 20-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 leftover 钉 deliveryKey identity / leftover 钉 timeoutMs / leftover 钉 digest / leftover 钉 outcome / leftover 钉 effectRef / 缺 handlerAttemptRef 退回 RCPT / 抽出 SNAP / 独立 `{ handlerAttemptRef }` wrap / 另建 classify / 把 001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001 整页保持 blocked。
