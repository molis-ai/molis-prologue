# WO-ITEM-29-001-ATTEMPT Delivery timed snapshot dispatchAttempt 信封 Domain（无 hop / 无 persist / 无 Date 比较）

> 本页是 ACT-ITEM-29-001 的 **001-ATTEMPT** 唯一开工入口。实现者只读本页、CTR-ITEM-29-031、公共类型 `DeliverySnapshot` 的 SPAN 三键 + `dispatchAttempt`、已验收 [`001-SPAN`](./WO-ITEM-29-001-SPAN.md)。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ envelope, state, revision, dispatchAttempt }` → **必须抽出** SPAN 三键。**不是** SPAN 再包一层 envelope。**不是** 独立 `{ dispatchAttempt }` wrap。**不是** 抽出 TERM。**不是** 抽出 REPLY。**不是** hopCount。**不是** Date 解析器。**不是** fingerprint digest。**不是** persist。**不是** classify 微 WO。**不得把 29-001 / 31-001 / 20-001 / 22-001-A / 23-001-A / 17-001 整页标 ready。** 不得改 001-A / 001-B / ENDPOINT / CORE / ENVELOPE / SNAPSHOT / MUTATION / TIME / TTL / SEAL / SPAN / APPLY / CAS / TERM / REPLY / LINK / PARENT 产品函数体。不得占用 `FX-ITEM-29-001`～`030`。字母名是 **`ATTEMPT`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-29` / `ACT-ITEM-29-001` 切片 `29-001-ATTEMPT` / `CTR-ITEM-29-031` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 13/13 + SPAN 11/11；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `validateDeliverySnapshotAttemptV1`。**不覆盖** hop 派生 / fingerprint / persist / Date 比较 / TERM / REPLY / 001 整页 |
| 已完成前置 | `WO-ITEM-29-001-SPAN` `done/accepted`。本刀必须调用 SPAN。不得把 `dispatchAttempt` 喂给 SPAN。**禁止**调用 TERM / REPLY / SEAL / SNAPSHOT / ENVELOPE / APPLY / CAS / LINK / PARENT |
| 直接后继 | leftover snapshot ATTEMPT+responseRef 信封已由 [`WO-ITEM-29-001-TIE`](./WO-ITEM-29-001-TIE.md) 领取。extra `responseRef` 仍为本刀 extra。leftover snapshot ATTEMPT+terminalReceiptRef 信封已由 [`WO-ITEM-29-001-CLAIM`](./WO-ITEM-29-001-CLAIM.md) 领取。leftover hop 派生 / fingerprint digest / persist / context / labels 仍开。001 整页仍 blocked。不得把 29-001 / 31-001 / 20-001 / 22-001-A / 23-001-A / 17-001 标 ready |
| 迁移分类 | `适配复用` 001-SPAN + 正整数 leftover（含 0）；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 四键 SPAN 三键 + `dispatchAttempt` leftover | **closed**（本刀 leftover 钉） |
| `02` hop 派生 / persist / fingerprint digest | **out of scope** |
| `03` Date 比较 / TERM / REPLY 抽出 | **out of scope** |
| `04` 29-001 / 31-001 / 20-001 / 22-001-A / 23-001-A / 17-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **timed snapshot dispatchAttempt 信封 Domain** 半边。不把 001 标 ready。hop / persist / digest 仍开。禁止独立 `{ dispatchAttempt }` wrap。禁止发明 `DELIVERY_ATTEMPT_INVALID`。禁止 `new Date`。禁止抽出 TERM（optional `terminalReceiptRef` + required `dispatchAttempt` 会绑成双必填，对公共类型不诚实）。禁止抽出 REPLY（optional `responseRef` + required `dispatchAttempt` 同理）。禁止 leftover 钉 hopCount（caller 不得提交）。禁止缺 `dispatchAttempt` 退回 SPAN。

SPAN 已收口三键，把 `dispatchAttempt` 当 extra（FORBIDDEN 含 `dispatchAttempt`）。公共类型写必填 `dispatchAttempt: number`。本刀 leftover 钉该计数为新信封必填键，界 `0..2147483647` 非 `-0`（`0` 合法，与 revision `1..` 不同）。本刀独立可观察：SPAN 合法三键对本刀非法。本刀合法四键对 SPAN 非法。TERM 合法四键对本刀非法。REPLY 合法五键对本刀非法。

## 1. 功能与目标

给 Delivery timed snapshot 一条同步 Domain：closed 四键 → 抽出 SPAN 三键，leftover 钉 `dispatchAttempt`，冻结 SPAN 成功值 + `dispatchAttempt` 或稳定错误。不算 digest，不解析 Date，不 persist，不派生 hop。

### 1.1 leftover 钉

根闭集恰好四键：`envelope`、`state`、`revision`、`dispatchAttempt`。

优先级：根信封 → 抽出 SPAN 三键 → leftover 钉 `dispatchAttempt` 整数 `0..2147483647` 非 `-0`。

- **必须**调用 `validateDeliverySnapshotTimedV1`。只传 SPAN 三键。SPAN / SEAL 错误原样返回。**禁止**把 `dispatchAttempt` 放进喂给 SPAN 的对象
- **禁止**把同一根对象整包喂给 SPAN
- **禁止**独立闭集 `{ dispatchAttempt }`。**禁止**独立 SPAN 三键 wrap（SPAN 已验收）
- **禁止**调用 `validateDeliverySnapshotTerminalV1` / `validateDeliverySnapshotReplyV1` / `validateDeliveryEnvelopeSealV1` / `validateDeliverySnapshotCoreV1` / `validateDeliveryEnvelopeDraftV1` / `validateDeliveryMutationReceiptTimedV1` / `validateDeliveryMutationReceiptCasV1` / `validateDeliveryEnvelopeLinkV1` / `validateDeliveryEnvelopeParentV1`
- `dispatchAttempt` leftover 钉整数 `0..2147483647` 非 `-0`。`Number.isInteger` 且 `Number.isSafeInteger`。字符串 `"0"` / `"1"` 非法。`0` 合法
- extra-key including `terminalReceiptRef` / `responseRef` / `hopCount` / `createdAt` / `context` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `DELIVERY_INVALID`
- SPAN 合法三键缺 `dispatchAttempt` → 本刀 `DELIVERY_INVALID`（SPAN 会接受；本刀独立可观察）
- 本刀合法四键对 SPAN 非法（SPAN extra `dispatchAttempt`）
- TERM 合法四键出现在根 → 本刀 `DELIVERY_INVALID`
- REPLY 合法五键出现在根 → 本刀 `DELIVERY_INVALID`
- 不发明 `DELIVERY_ATTEMPT_INVALID` / `DELIVERY_SNAPSHOT_INVALID` / `DELIVERY_TERMINAL_INVALID` / `DELIVERY_REPLY_INVALID`。SPAN 错误原样
- **禁止** leftover 钉 hopCount / persist / Date / fingerprint digest
- **禁止**调用 `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `skill/domain` / `ui-control/domain` / `plugin/domain` / `artifact/domain` / `subagent/domain` / `checkpoint/domain`

缺必填 → `DELIVERY_INVALID`。

成功 `{ status:"ok", value:{ envelope, state, revision, dispatchAttempt } }`，其中前三键为 SPAN frozen 成功值。成功值不得含 `terminalReceiptRef` / `responseRef` / `hopCount`。

### 1.2 非目标

persist；hop 派生；抽出 TERM；抽出 REPLY；独立 `{ dispatchAttempt }`；整包喂 SPAN；缺 dispatchAttempt 退回 SPAN；leftover 钉 hopCount；001 整页。

## 2. 必要背景与系统边界

公共类型已写死必填 `dispatchAttempt: number`。SPAN FORBIDDEN 含 `dispatchAttempt`。`terminalReceiptRef?` leftover 已由 CLAIM 领取。`responseRef?` extra 仍为本刀 extra；wrapping leftover 已由 TIE 领取。架构 `classifyPath` 只认 `delivery/domain/`。不 import TERM / REPLY / SEAL 产品当根校验。

## 3. 架构位置与调用链

```text
validateDeliverySnapshotAttemptV1({ envelope, state, revision, dispatchAttempt })
→ 根四键
→ extract SPAN 三键
→ validateDeliverySnapshotTimedV1
→ integer dispatchAttempt 0..2147483647 非 -0
→ freeze SPAN value + dispatchAttempt 或 DELIVERY_INVALID / SPAN 原样码
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`DeliverySnapshot.dispatchAttempt`；001-SPAN；CTR-ITEM-29-001 `DELIVERY_INVALID`。禁止发明 `DELIVERY_ATTEMPT_INVALID`。禁止占用 `FX-ITEM-29-001`～`030`。禁止调用 TERM / REPLY / SEAL / SNAPSHOT / ENVELOPE 产品。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-29-session-delivery/contract.md
docs/items/ITEM-29-session-delivery/behavior.md
docs/items/ITEM-29-session-delivery/README.md
docs/items/ITEM-29-session-delivery/work-orders/WO-ITEM-29-001.md
docs/items/ITEM-29-session-delivery/work-orders/WO-ITEM-29-001-SPAN.md
docs/items/ITEM-29-session-delivery/work-orders/WO-ITEM-29-001-REPLY.md
docs/items/ITEM-29-session-delivery/work-orders/WO-ITEM-29-001-ATTEMPT.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/delivery/domain/snapshot-attempt.ts
packages/sdk/test/fixtures/item-29/snapshot-attempt.v1.json
packages/sdk/test/item-29/p0/snapshot-attempt.test.ts
```

禁止改 001-A / 001-B / ENDPOINT / CORE / ENVELOPE / SNAPSHOT / MUTATION / TIME / TTL / SEAL / SPAN / APPLY / CAS / TERM / REPLY / LINK / PARENT 产品函数体。禁止占用 `FX-ITEM-29-001`～`030`。禁止把 29-001 / 31-001 / 20-001 / 22-001-A / 23-001-A / 17-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。禁止 import `skill/domain` / `ui-control/domain` / `plugin/domain` / `artifact/domain` / `subagent/domain` / `checkpoint/domain`。禁止改 ITEM-17 文档或 `subagent/domain` 产品。

禁止键：`terminalReceiptRef` / `responseRef` / `hopCount` / `createdAt` / `context` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-29-031

**Surface：** `packages/sdk/src/delivery/domain/snapshot-attempt.ts#validateDeliverySnapshotAttemptV1`。无 public export。

**输入 / 输出：** closed 四键 → frozen `{ envelope, state, revision, dispatchAttempt }`。前三键为 SPAN frozen 成功值。

**稳定错误：** `DELIVERY_INVALID` 及 SPAN 原样码。本切片不发 `DELIVERY_ATTEMPT_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-29-031`。001-SPAN 回归。不要冻 001 整页。

**版本：** `1`。hop / fingerprint / persist / Date / leftover 钉 hopCount / 独立 `{ dispatchAttempt }` / 整包喂 SPAN / 缺 dispatchAttempt 退回 SPAN / 抽出 TERM/REPLY / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。不派生 hop。不比较先后。

## 7. 验收

`snapshot-attempt.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-29-031",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | SPAN 三键 + `dispatchAttempt=0` → `ok` |
| `extra-term` | 根含 `terminalReceiptRef` → `DELIVERY_INVALID` |
| `extra-hash` | 根含 `fingerprint` → `DELIVERY_INVALID` |
| `missing-attempt` | 无 `dispatchAttempt` → `DELIVERY_INVALID` |
| `missing-state` | 无 `state` → `DELIVERY_INVALID` |
| `extra-reply` | 根含 `responseRef` → `DELIVERY_INVALID` |
| `extra-root` | 根含 `persist` → `DELIVERY_INVALID` |
| `string-attempt` | `dispatchAttempt="0"` → `DELIVERY_INVALID` |

另证：源码必须含 `validateDeliverySnapshotTimedV1`。源码不得含 `validateDeliverySnapshotTerminalV1` / `validateDeliverySnapshotReplyV1` / `validateDeliveryEnvelopeSealV1` / `validateDeliverySnapshotCoreV1` / `DELIVERY_ATTEMPT_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `skill/domain` / `ui-control/domain` / `subagent/domain` / `checkpoint/domain`。001-SPAN 回归仍绿。SPAN 合法三键对本刀非法。本刀合法四键对 SPAN 非法。TERM 合法四键对本刀非法。`dispatchAttempt=-0` 在 focused TS 另证，不进 JSON。`dispatchAttempt=1` 另证合法。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-29/p0/snapshot-attempt.test.ts packages/sdk/test/item-29/p0/snapshot-timed.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/delivery/domain/snapshot-attempt.ts packages/sdk/test/item-29/p0/snapshot-attempt.test.ts
git diff --check -- packages/sdk/src/delivery/domain/snapshot-attempt.ts packages/sdk/test/fixtures/item-29/snapshot-attempt.v1.json packages/sdk/test/item-29/p0/snapshot-attempt.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 SPAN；抽出三键，不整包喂；不 persist / digest / Date；不发明 `DELIVERY_ATTEMPT_INVALID`；缺 dispatchAttempt 不得退回 SPAN；不调用 TERM / REPLY / SEAL / SNAPSHOT；`0` 合法
- [x] legal-min 合法；extra term/hash/reply/root；missing-attempt / missing-state / string-attempt 为 `DELIVERY_INVALID`
- [x] 不改 SPAN / TERM / REPLY / SEAL / SNAPSHOT 产品；29-001 / 31-001 / 20-001 / 22-001-A / 23-001-A / 17-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 hop 派生 / leftover 钉 hopCount / 独立 `{ dispatchAttempt }` / 整包喂 SPAN / 缺 dispatchAttempt 退回 SPAN / 抽出 TERM 或 REPLY / 把 29-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 29-001 / 31-001 / 20-001 / 22-001-A / 23-001-A / 17-001 页首为 ready。
