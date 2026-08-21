# WO-ITEM-29-001-CLAIM Delivery timed snapshot ATTEMPT+terminalReceiptRef 信封 Domain（无 hop / 无 persist / 无 Date 比较）

> 本页是 ACT-ITEM-29-001 的 **001-CLAIM** 唯一开工入口。实现者只读本页、CTR-ITEM-29-032、公共类型 `DeliverySnapshot` 的 ATTEMPT 四键 + `terminalReceiptRef`、已验收 [`001-ATTEMPT`](./WO-ITEM-29-001-ATTEMPT.md)、[`001-TERM`](./WO-ITEM-29-001-TERM.md) 兄弟信封。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ envelope, state, revision, dispatchAttempt, terminalReceiptRef }` → **必须抽出** ATTEMPT 四键。**不是** ATTEMPT 再包一层 dispatchAttempt。**不是** 独立 `{ terminalReceiptRef }` wrap。**不是** 抽出 TERM。**不是** 抽出 REPLY。**不是** 抽出 SPAN。**不是** leftover 钉 hopCount。**不是** leftover 钉 responseRef。**不是** Date 解析器。**不是** fingerprint digest。**不是** persist。**不是** classify 微 WO。**不得把 29-001 / 31-001 / 20-001 / 22-001-A / 23-001-A / 17-001 / 16-001 整页标 ready。** 不得改 001-A / 001-B / ENDPOINT / CORE / ENVELOPE / SNAPSHOT / MUTATION / TIME / TTL / SEAL / SPAN / APPLY / CAS / TERM / REPLY / LINK / PARENT / ATTEMPT 产品函数体。不得占用 `FX-ITEM-29-001`～`031`。字母名是 **`CLAIM`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-29` / `ACT-ITEM-29-001` 切片 `29-001-CLAIM` / `CTR-ITEM-29-032` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + ATTEMPT 13/13；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `validateDeliverySnapshotClaimV1`。**不覆盖** hop 派生 / fingerprint / persist / Date 比较 / TERM 抽出 / REPLY / 001 整页 |
| 已完成前置 | `WO-ITEM-29-001-ATTEMPT` `done/accepted`。本刀必须调用 ATTEMPT。不得把 `terminalReceiptRef` 喂给 ATTEMPT。**禁止**调用 TERM / REPLY / SPAN / SEAL / SNAPSHOT / ENVELOPE / APPLY / CAS / LINK / PARENT |
| 直接后继 | leftover snapshot CLAIM+responseRef 信封已由 [`WO-ITEM-29-001-ACK`](./WO-ITEM-29-001-ACK.md) 领取。leftover hop 派生 / fingerprint digest / persist / context 仍开。001 整页仍 blocked。不得把 29-001 / 31-001 / 20-001 / 22-001-A / 23-001-A / 17-001 / 16-001 标 ready |
| 迁移分类 | `适配复用` 001-ATTEMPT + ExactRef leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 五键 ATTEMPT 四键 + `terminalReceiptRef` ExactRef leftover | **closed**（本刀 leftover 钉） |
| `02` hop 派生 / persist / fingerprint digest | **out of scope** |
| `03` Date 比较 / TERM / REPLY 抽出 | **out of scope** |
| `04` 29-001 / 31-001 / 20-001 / 22-001-A / 23-001-A / 17-001 / 16-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **timed snapshot ATTEMPT+terminalReceiptRef 信封 Domain** 半边。不把 001 标 ready。hop / persist / digest 仍开。禁止独立 `{ terminalReceiptRef }` wrap。禁止发明 `DELIVERY_CLAIM_INVALID`。禁止 `new Date`。禁止抽出 TERM（TERM wrapping 会把 optional `terminalReceiptRef` + required `dispatchAttempt` 绑成双必填，对公共类型不诚实：`dispatchAttempt` 必填、`terminalReceiptRef?` 可选；本刀抽出 ATTEMPT，leftover 钉 terminal，与 HOLD 抽出 QUOTA leftover 钉 pendingRef 同形，与 LINE 抽出 SKIP leftover 钉 parent 同形）。禁止抽出 REPLY。禁止抽出 SPAN。禁止 leftover 钉 hopCount（caller 不得提交）。禁止 leftover 钉 responseRef（optional terminal + optional response 双必填）。禁止缺 `terminalReceiptRef` 退回 ATTEMPT。

ATTEMPT 已收口四键，把 `terminalReceiptRef` 当 extra（FORBIDDEN 含 `terminalReceiptRef`）。公共类型写 `terminalReceiptRef?: ExactRef<"delivery-receipt">`。本刀 leftover 钉该 ExactRef 为新信封必填键。本刀独立可观察：ATTEMPT 合法四键对本刀非法。本刀合法五键对 ATTEMPT 非法。TERM 合法四键对本刀非法。REPLY 合法五键对本刀非法。SPAN 合法三键对本刀非法。

## 1. 功能与目标

给 Delivery timed snapshot 一条同步 Domain：closed 五键 → 抽出 ATTEMPT 四键，leftover 钉 `terminalReceiptRef`，冻结 ATTEMPT 成功值 + `terminalReceiptRef` 或稳定错误。不算 digest，不解析 Date，不 persist，不派生 hop。

### 1.1 leftover 钉

根闭集恰好五键：`envelope`、`state`、`revision`、`dispatchAttempt`、`terminalReceiptRef`。

优先级：根信封 → 抽出 ATTEMPT 四键 → leftover 钉 `terminalReceiptRef` ExactRef `"delivery-receipt"`。

- **必须**调用 `validateDeliverySnapshotAttemptV1`。只传 ATTEMPT 四键。ATTEMPT / SPAN 错误原样返回。**禁止**把 `terminalReceiptRef` 放进喂给 ATTEMPT 的对象
- **禁止**把同一根对象整包喂给 ATTEMPT
- **禁止**独立闭集 `{ terminalReceiptRef }`（ExactRef wrap 过薄）。**禁止**独立 ATTEMPT 四键 wrap（ATTEMPT 已验收）
- **禁止**调用 `validateDeliverySnapshotTerminalV1` / `validateDeliverySnapshotReplyV1` / `validateDeliverySnapshotTimedV1` / `validateDeliveryEnvelopeSealV1` / `validateDeliverySnapshotCoreV1` / `validateDeliveryEnvelopeDraftV1` / `validateDeliveryMutationReceiptTimedV1` / `validateDeliveryMutationReceiptCasV1` / `validateDeliveryEnvelopeLinkV1` / `validateDeliveryEnvelopeParentV1`
- `terminalReceiptRef` leftover 钉 `ExactRef<"delivery-receipt">` 三键 `{ kind, id, revision }`：`kind==="delivery-receipt"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` 整数 `1..2147483647` 非 `-0`
- 嵌套 ExactRef 读取走空 forbidden 集 `Object.freeze([])`，不得把根 FORBIDDEN 套到嵌套 `*.kind`
- extra-key including `responseRef` / `hopCount` / `createdAt` / `context` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `DELIVERY_INVALID`
- ATTEMPT 合法四键缺 `terminalReceiptRef` → 本刀 `DELIVERY_INVALID`（ATTEMPT 会接受；本刀独立可观察）
- 本刀合法五键对 ATTEMPT 非法（ATTEMPT extra `terminalReceiptRef`）
- TERM 合法四键出现在根 → 本刀 `DELIVERY_INVALID`
- REPLY 合法五键出现在根 → 本刀 `DELIVERY_INVALID`
- SPAN 合法三键出现在根 → 本刀 `DELIVERY_INVALID`
- 不发明 `DELIVERY_CLAIM_INVALID` / `DELIVERY_ATTEMPT_INVALID` / `DELIVERY_TERMINAL_INVALID` / `DELIVERY_REPLY_INVALID`。ATTEMPT 错误原样
- **禁止** leftover 钉 hopCount / persist / Date / fingerprint digest / responseRef
- **禁止**调用 `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `skill/domain` / `ui-control/domain` / `plugin/domain` / `artifact/domain` / `subagent/domain` / `checkpoint/domain`

缺必填 → `DELIVERY_INVALID`。

成功 `{ status:"ok", value:{ envelope, state, revision, dispatchAttempt, terminalReceiptRef } }`，其中前四键为 ATTEMPT frozen 成功值，`terminalReceiptRef` leftover frozen。成功值不得含 `responseRef` / `hopCount`。

### 1.2 非目标

persist；hop 派生；抽出 TERM；抽出 REPLY；抽出 SPAN；独立 `{ terminalReceiptRef }`；整包喂 ATTEMPT；缺 terminalReceiptRef 退回 ATTEMPT；leftover 钉 hopCount；leftover 钉 responseRef；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `terminalReceiptRef?: ExactRef<"delivery-receipt">`。ATTEMPT FORBIDDEN 含 `terminalReceiptRef`。`responseRef?` 仍 extra。架构 `classifyPath` 只认 `delivery/domain/`。不 import TERM / REPLY / SPAN 产品当根校验。

## 3. 架构位置与调用链

```text
validateDeliverySnapshotClaimV1({ envelope, state, revision, dispatchAttempt, terminalReceiptRef })
→ 根五键
→ extract ATTEMPT 四键
→ validateDeliverySnapshotAttemptV1
→ ExactRef terminalReceipt
→ freeze ATTEMPT value + terminalReceiptRef 或 DELIVERY_INVALID / ATTEMPT 原样码
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`DeliverySnapshot.terminalReceiptRef`；001-ATTEMPT；001-TERM 兄弟纪律；CTR-ITEM-29 `DELIVERY_INVALID`。禁止发明 `DELIVERY_CLAIM_INVALID`。禁止占用 `FX-ITEM-29-001`～`031`。禁止调用 TERM / REPLY / SPAN / SEAL / SNAPSHOT 产品。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-29-session-delivery/contract.md
docs/items/ITEM-29-session-delivery/behavior.md
docs/items/ITEM-29-session-delivery/README.md
docs/items/ITEM-29-session-delivery/work-orders/WO-ITEM-29-001.md
docs/items/ITEM-29-session-delivery/work-orders/WO-ITEM-29-001-ATTEMPT.md
docs/items/ITEM-29-session-delivery/work-orders/WO-ITEM-29-001-CLAIM.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/delivery/domain/snapshot-claim.ts
packages/sdk/test/fixtures/item-29/snapshot-claim.v1.json
packages/sdk/test/item-29/p0/snapshot-claim.test.ts
```

禁止改 001-A / 001-B / ENDPOINT / CORE / ENVELOPE / SNAPSHOT / MUTATION / TIME / TTL / SEAL / SPAN / APPLY / CAS / TERM / REPLY / LINK / PARENT / ATTEMPT 产品函数体。禁止占用 `FX-ITEM-29-001`～`031`。禁止把 29-001 / 31-001 / 20-001 / 22-001-A / 23-001-A / 17-001 / 16-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 ready 一句。禁止 import `skill/domain` / `ui-control/domain` / `plugin/domain` / `artifact/domain` / `subagent/domain` / `checkpoint/domain`。禁止改 ITEM-16 文档或 `checkpoint/domain` 产品。

禁止键：`responseRef` / `hopCount` / `createdAt` / `context` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-29-032

**Surface：** `packages/sdk/src/delivery/domain/snapshot-claim.ts#validateDeliverySnapshotClaimV1`。无 public export。

**输入 / 输出：** closed 五键 → frozen `{ envelope, state, revision, dispatchAttempt, terminalReceiptRef }`。前四键为 ATTEMPT frozen 成功值。

**稳定错误：** `DELIVERY_INVALID` 及 ATTEMPT 原样码。本切片不发 `DELIVERY_CLAIM_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-29-032`。001-ATTEMPT 回归。不要冻 001 整页。

**版本：** `1`。hop / fingerprint / persist / Date / leftover 钉 hopCount / leftover 钉 responseRef / 独立 `{ terminalReceiptRef }` / 整包喂 ATTEMPT / 缺 terminalReceiptRef 退回 ATTEMPT / 抽出 TERM/REPLY/SPAN / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。不派生 hop。不比较先后。

## 7. 验收

`snapshot-claim.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-29-032",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | ATTEMPT 四键 + `terminalReceiptRef.kind="delivery-receipt"` `id="dlv.rcpt.1"` → `ok` |
| `extra-reply` | 根含 `responseRef` → `DELIVERY_INVALID` |
| `extra-hash` | 根含 `fingerprint` → `DELIVERY_INVALID` |
| `missing-term` | 无 `terminalReceiptRef` → `DELIVERY_INVALID` |
| `missing-attempt` | 无 `dispatchAttempt` → `DELIVERY_INVALID` |
| `wrong-kind` | `terminalReceiptRef.kind="delivery"` → `DELIVERY_INVALID` |
| `extra-root` | 根含 `persist` → `DELIVERY_INVALID` |
| `extra-hop` | 根含 `hopCount` → `DELIVERY_INVALID` |

另证：源码必须含 `validateDeliverySnapshotAttemptV1`。源码不得含 `validateDeliverySnapshotTerminalV1` / `validateDeliverySnapshotReplyV1` / `validateDeliverySnapshotTimedV1` / `validateDeliveryEnvelopeSealV1` / `validateDeliverySnapshotCoreV1` / `DELIVERY_CLAIM_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `skill/domain` / `ui-control/domain` / `subagent/domain` / `checkpoint/domain`。001-ATTEMPT 回归仍绿。ATTEMPT 合法四键对本刀非法。本刀合法五键对 ATTEMPT 非法。TERM 合法四键对本刀非法。`terminalReceiptRef.revision=-0` 在 focused TS 另证，不进 JSON。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-29/p0/snapshot-claim.test.ts packages/sdk/test/item-29/p0/snapshot-attempt.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/delivery/domain/snapshot-claim.ts packages/sdk/test/item-29/p0/snapshot-claim.test.ts
git diff --check -- packages/sdk/src/delivery/domain/snapshot-claim.ts packages/sdk/test/fixtures/item-29/snapshot-claim.v1.json packages/sdk/test/item-29/p0/snapshot-claim.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 ATTEMPT；抽出四键，不整包喂；不 persist / digest / Date；不发明 `DELIVERY_CLAIM_INVALID`；缺 terminalReceiptRef 不得退回 ATTEMPT；不调用 TERM / REPLY / SPAN / SEAL / SNAPSHOT
- [x] legal-min 合法；extra reply/hash/root/hop；missing-term / missing-attempt / wrong-kind 为 `DELIVERY_INVALID`
- [x] 不改 ATTEMPT / TERM / REPLY / SPAN / SEAL / SNAPSHOT 产品；29-001 / 31-001 / 20-001 / 22-001-A / 23-001-A / 17-001 / 16-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 hop 派生 / leftover 钉 hopCount / leftover 钉 responseRef / 独立 `{ terminalReceiptRef }` / 整包喂 ATTEMPT / 缺 terminalReceiptRef 退回 ATTEMPT / 抽出 TERM 或 REPLY 或 SPAN / 把 29-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 29-001 / 31-001 / 20-001 / 22-001-A / 23-001-A / 17-001 / 16-001 页首为 ready。
