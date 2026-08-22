# WO-ITEM-15-001-RCPT HookReceipt 核心信封 Domain（无 deliveryKey hash / 无 SNAP wrap / 无 timeout）

> 本页是 ACT-ITEM-15-001 的 **001-RCPT** 唯一开工入口。实现者只读本页、CTR-ITEM-15-027、公共类型 `HookReceipt` 六 leftover 必填键、已验收 [`001-SNAP`](./WO-ITEM-15-001-SNAP.md) ExactRef leftover、17-001-HANDLE boolean leftover 纪律。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ schemaVersion, ref, hookRef, sourceEventRef, state, replayed }` → leftover 钉数字 `1` + 三枚 ExactRef + 六字面 + boolean。**不是** SNAP 再包一层 registrationSequence。**不是** 独立 `{ ref }` wrap。**不是** leftover 钉 `deliveryKey` identity（合同写 hash 公式）。**不是** leftover 钉 `timeoutMs`。**不是** leftover 钉 `outcome`（001-A 是 event×kind 判定，不是 receipt 字面）。**不是** persist。**不是** bus。**不是** classify 微 WO。**不得把 15-001 / 10-002 / 08-004 / 18-001 整页标 ready。** 不得改 001-A～G / HANDLER / FILTER / ID / DEF / SNAP 产品函数体。不得占用 `FX-ITEM-15-001`～`022`。字母名是 **`RCPT`**。路径 `WO-ITEM-15-001-RCPT` 与 ITEM-17 / ITEM-31 RECEIPT 不同。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-15` / `ACT-ITEM-15-001` 切片 `15-001-RCPT` / `CTR-ITEM-15-027` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 13/13 + SNAP 14/14；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `validateHookReceiptCoreV1`。**不覆盖** deliveryKey hash / timeout / bus / persist / 001 整页 |
| 已完成前置 | `WO-ITEM-15-001-SNAP` `done/accepted`。本刀 **禁止** 调用 SNAP / DEF / 001-F / 001-A / HANDLER / ID / G / FILTER |
| 直接后继 | leftover handlerAttemptRef 已由 [`WO-ITEM-15-001-ATTEMPT`](./WO-ITEM-15-001-ATTEMPT.md) 验收。leftover effectRef wrapping 已由 [`WO-ITEM-15-001-JOIN`](./WO-ITEM-15-001-JOIN.md) 领取。extra `effectRef` 仍为本刀 extra。leftover deliveryKey digest / outcome / timeout / bus / persist 仍开。001 整页仍 blocked。不得把 15-001 / 10-002 / 08-004 / 18-001 / 20-001 标 ready |
| 迁移分类 | `适配复用` ExactRef leftover + schemaVersion leftover + 字面 leftover + boolean leftover（HANDLE / SNAP 纪律）；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 六键 `{ schemaVersion, ref, hookRef, sourceEventRef, state, replayed }` leftover | **closed**（本刀 leftover 钉） |
| `02` deliveryKey hash / timeout 数值界 / bus / persist | **out of scope** |
| `03` 独立 `{ ref }` wrap / leftover 钉 digest / wrapping SNAP leftover-pin timeout | **out of scope** |
| `04` 15-001 / 10-002 / 08-004 / 18-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **HookReceipt 核心信封 Domain** 半边。不把 001 标 ready。timeout / bus / persist 仍开。禁止独立 `{ ref }` wrap。禁止抽出 SNAP。禁止发明 `HOOK_RECEIPT_INVALID` / `HOOK_RCPT_INVALID` / `HOOK_SNAPSHOT_INVALID`。禁止 leftover 钉 `deliveryKey` identity。禁止 leftover 钉 `timeoutMs`。禁止另建 `classifyHookInvocationStateV1`。禁止 `new Date`。

SNAP 已收口六键 `HookSnapshot`。公共类型 `HookReceipt` 六 leftover 必填键已写死；`deliveryKey` 是 hash 公式 extra，禁止 leftover 钉 identity；`outcome` / `errorCode` / `handlerAttemptRef` extra。`effectRef` extra 仍为本刀 extra；wrapping leftover 已由 JOIN 领取。extra-effect 仍为本刀 extra。本刀独立可观察：SNAP 合法六键对本刀非法。本刀合法六键对 SNAP 非法。001-F 合法 `{ state }` 对本刀非法。

## 1. 功能与目标

给 Hook receipt 一条同步 Domain：closed 六键 → leftover 钉数字 `1`、三枚 ExactRef、六字面与 boolean，冻结六键或稳定错误。不 persist，不算 digest，不解 timeout，不跑 bus。

### 1.1 leftover 钉

根闭集恰好六键：`schemaVersion`、`ref`、`hookRef`、`sourceEventRef`、`state`、`replayed`。

优先级：根信封 → leftover 钉 `schemaVersion` 数字 `1` → leftover 钉三枚 ExactRef → leftover 钉 `state` 六字面 → leftover 钉 `replayed` boolean。

- **禁止**调用 `validateHookSnapshotCoreV1` / `validateHookDefinitionP0V1` / `classifyHookRegistrationStateV1` / `classifyHookOutcomeV1` / `validateHookIdentityV1` / `validateExactRef` / `sha256Digest`
- **禁止**独立闭集 `{ ref }`（ExactRef wrap 过薄）
- `schemaVersion` leftover 钉数字 `1`。用 `!== 1`（拒绝字符串 `"1"` 与 `-0`）
- `ref` leftover 钉 ExactRef `"hook-receipt"` 三键 `{ kind, id, revision }`：`kind==="hook-receipt"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` 整数 `1..2147483647` 非 `-0`
- `hookRef` leftover 钉 ExactRef `"hook"` 同形
- `sourceEventRef` leftover 钉 ExactRef `"event"` 同形
- 嵌套 ExactRef 读取走空 forbidden 集 `Object.freeze([])`，不得把根 FORBIDDEN 套到嵌套 `*.kind`
- `state` leftover 钉六字面 `prepared|running|continued|blocked|failed|reconciliation_required`。未知字面 `HOOK_OUTPUT_INVALID`。**不**另建 classify。**不**跑转移表
- `replayed` leftover 钉 `typeof === "boolean"`（`true` 与 `false` 均合法；拒绝 `1` / `"true"`）
- extra-key including `deliveryKey` / `outcome` / `errorCode` / `handlerAttemptRef` / `effectRef` / `timeoutMs` / `definitionFingerprint` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `HOOK_OUTPUT_INVALID`，子 Domain=0
- SNAP 合法六键作为根 → 本刀 `HOOK_OUTPUT_INVALID`
- 本刀合法六键对 SNAP 非法
- 001-F 合法 `{ state }` 作为根 → 本刀 `HOOK_OUTPUT_INVALID`
- 不发明 `HOOK_RECEIPT_INVALID` / `HOOK_RCPT_INVALID` / `HOOK_SNAPSHOT_INVALID` / `HOOK_STATE_INVALID` / `ADMIN_INPUT_INVALID`
- **禁止** leftover 钉 persist / Date / digest / timeoutMs / deliveryKey identity
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `character/domain` / `memory/domain` / `subagent/domain`

缺必填 → `HOOK_OUTPUT_INVALID`。

成功 `{ status:"ok", value:{ schemaVersion, ref, hookRef, sourceEventRef, state, replayed } }`。成功值不得含 `deliveryKey` / `outcome` / `timeoutMs`。

### 1.2 非目标

deliveryKey hash；timeout 数值界；outcome；bus；persist；独立 `{ ref }` wrap；抽出 SNAP；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `HookReceipt` 六 leftover 必填键。`deliveryKey = hash(...)` 不得 leftover 钉 identity。架构 `classifyPath` 只认 `hooks/domain/`。路径 `WO-ITEM-15-001-RCPT`。与 ITEM-17 / ITEM-31 RECEIPT 不同路径。

## 3. 架构位置与调用链

```text
validateHookReceiptCoreV1({ schemaVersion, ref, hookRef, sourceEventRef, state, replayed })
→ 根六键
→ schemaVersion 数字 1
→ ExactRef hook-receipt / hook / event
→ state 六字面
→ replayed boolean
→ freeze 或 HOOK_OUTPUT_INVALID
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`HookReceipt` 六 leftover 键；SNAP ExactRef leftover；HANDLE boolean leftover；CTR-ITEM-15 `HOOK_OUTPUT_INVALID`。禁止发明 `HOOK_RECEIPT_INVALID`。禁止占用 `FX-ITEM-15-001`～`022`。禁止调用 SNAP / DEF / 001-F / 001-A / kernel `validateExactRef`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-15-hooks/contract.md
docs/items/ITEM-15-hooks/behavior.md
docs/items/ITEM-15-hooks/README.md
docs/items/ITEM-15-hooks/work-orders/WO-ITEM-15-001.md
docs/items/ITEM-15-hooks/work-orders/WO-ITEM-15-001-SNAP.md
docs/items/ITEM-15-hooks/work-orders/WO-ITEM-15-001-RCPT.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/hooks/domain/receipt-core.ts
packages/sdk/test/fixtures/item-15/hook-receipt-core.v1.json
packages/sdk/test/item-15/p0/hook-receipt-core.test.ts
```

禁止改 001-A～G / HANDLER / FILTER / ID / DEF / SNAP 产品函数体。禁止占用 `FX-ITEM-15-001`～`022`。禁止把 15-001 / 10-002 / 08-004 / 18-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 ready 一句。禁止改 ITEM-18 PERM 产品或文档。

禁止键：`deliveryKey` / `outcome` / `errorCode` / `handlerAttemptRef` / `effectRef` / `timeoutMs` / `definitionFingerprint` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-15-027

**Surface：** `packages/sdk/src/hooks/domain/receipt-core.ts#validateHookReceiptCoreV1`。无 public export。

**输入 / 输出：** closed 六键 → frozen `{ schemaVersion, ref, hookRef, sourceEventRef, state, replayed }`。

**稳定错误：** `HOOK_OUTPUT_INVALID`。本切片不发 `HOOK_RECEIPT_INVALID` / `HOOK_RCPT_INVALID` / `HOOK_SNAPSHOT_INVALID` / `ADMIN_INPUT_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-15-023`。SNAP 回归。不要冻 001 整页。

**版本：** `1`。deliveryKey hash / timeout / bus / persist / leftover 钉 digest / leftover 钉 timeoutMs / 独立 `{ ref }` / 抽出 SNAP / 另建 classify / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。不解 timeout。

## 7. 验收

`hook-receipt-core.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-15-023",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | 六键 + `state="prepared"` + `replayed=false` → `ok` |
| `extra-hash` | 根含 `deliveryKey` → `HOOK_OUTPUT_INVALID` |
| `extra-outcome` | 根含 `outcome` → `HOOK_OUTPUT_INVALID` |
| `missing-replayed` | 无 `replayed` → `HOOK_OUTPUT_INVALID` |
| `missing-ref` | 无 `ref` → `HOOK_OUTPUT_INVALID` |
| `wrong-kind` | `ref.kind="hook"` → `HOOK_OUTPUT_INVALID` |
| `extra-root` | 根含 `persist` → `HOOK_OUTPUT_INVALID` |
| `unknown-state` | `state="completed"` → `HOOK_OUTPUT_INVALID` |

另证：源码不得含 `validateHookSnapshotCoreV1` / `validateHookDefinitionP0V1` / `classifyHookRegistrationStateV1` / `classifyHookOutcomeV1` / `validateExactRef` / `HOOK_RECEIPT_INVALID` / `HOOK_SNAPSHOT_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `character/domain`。SNAP 回归仍绿。SNAP 合法六键对本刀非法。本刀合法六键对 SNAP 非法。001-F 合法 `{ state }` 对本刀非法。`schemaVersion="1"` 另证非法。`replayed=true` 合法。`replayed=1` 非法。不得 leftover 钉 deliveryKey。不得冻 001 整页。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-15/p0/hook-receipt-core.test.ts packages/sdk/test/item-15/p0/hook-snapshot.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/hooks/domain/receipt-core.ts packages/sdk/test/item-15/p0/hook-receipt-core.test.ts
git diff --check -- packages/sdk/src/hooks/domain/receipt-core.ts packages/sdk/test/fixtures/item-15/hook-receipt-core.v1.json packages/sdk/test/item-15/p0/hook-receipt-core.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；不调用 SNAP / DEF / 001-F；不 persist / digest / Date；不发明 `HOOK_RECEIPT_INVALID` / `HOOK_SNAPSHOT_INVALID`；不 leftover 钉 deliveryKey / timeoutMs；不另建 classify
- [x] legal-min 合法；extra hash/outcome/root；missing-replayed / missing-ref / wrong-kind / unknown-state 为 `HOOK_OUTPUT_INVALID`
- [x] 不改 SNAP / DEF / 001-F 产品；15-001 / 10-002 / 08-004 / 18-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 leftover 钉 deliveryKey identity / leftover 钉 timeoutMs / leftover 钉 digest / 抽出 SNAP / 独立 `{ ref }` wrap / 另建 classify / 把 001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001 整页保持 blocked。
