# WO-ITEM-29-001-ACK Delivery timed snapshot CLAIM+responseRef 信封 Domain（无 hop / 无 persist / 无 Date 比较）

> 本页是 ACT-ITEM-29-001 的 **001-ACK** 唯一开工入口。实现者只读本页、CTR-ITEM-29-033、公共类型 `DeliverySnapshot` 的 CLAIM 五键 + `responseRef`、已验收 [`001-CLAIM`](./WO-ITEM-29-001-CLAIM.md)、[`001-REPLY`](./WO-ITEM-29-001-REPLY.md) 兄弟信封。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ envelope, state, revision, dispatchAttempt, terminalReceiptRef, responseRef }` → **必须抽出** CLAIM 五键。**不是** CLAIM 再包一层 terminalReceiptRef。**不是** 独立 `{ responseRef }` wrap。**不是** 抽出 REPLY。**不是** 抽出 TERM。**不是** 抽出 ATTEMPT。**不是** leftover 钉 hopCount。**不是** Date 解析器。**不是** fingerprint digest。**不是** persist。**不是** classify 微 WO。**不得把 29-001 / 31-001 / 20-001 / 22-001-A / 23-001-A / 17-001 / 16-001 整页标 ready。** 不得改 001-A / 001-B / ENDPOINT / CORE / ENVELOPE / SNAPSHOT / MUTATION / TIME / TTL / SEAL / SPAN / APPLY / CAS / TERM / REPLY / LINK / PARENT / ATTEMPT / CLAIM 产品函数体。不得占用 `FX-ITEM-29-001`～`032`。字母名是 **`ACK`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-29` / `ACT-ITEM-29-001` 切片 `29-001-ACK` / `CTR-ITEM-29-033` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + CLAIM 12/12；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `validateDeliverySnapshotAckV1`。**不覆盖** hop 派生 / fingerprint / persist / Date 比较 / REPLY 抽出 / 001 整页 |
| 已完成前置 | `WO-ITEM-29-001-CLAIM` `done/accepted`。本刀必须调用 CLAIM。不得把 `responseRef` 喂给 CLAIM。**禁止**调用 REPLY / TERM / ATTEMPT / SPAN / SEAL / SNAPSHOT / ENVELOPE / APPLY / CAS / LINK / PARENT |
| 直接后继 | leftover hop 派生 / fingerprint digest / persist / context 仍开。001 整页仍 blocked。不得把 29-001 / 31-001 / 20-001 / 22-001-A / 23-001-A / 17-001 / 16-001 标 ready |
| 迁移分类 | `适配复用` 001-CLAIM + ExactRef leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 六键 CLAIM 五键 + `responseRef` ExactRef leftover | **closed**（本刀 leftover 钉） |
| `02` hop 派生 / persist / fingerprint digest | **out of scope** |
| `03` Date 比较 / REPLY / TERM 抽出 | **out of scope** |
| `04` 29-001 / 31-001 / 20-001 / 22-001-A / 23-001-A / 17-001 / 16-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **timed snapshot CLAIM+responseRef 信封 Domain** 半边。不把 001 标 ready。hop / persist / digest 仍开。禁止独立 `{ responseRef }` wrap。禁止发明 `DELIVERY_ACK_INVALID`。禁止 `new Date`。禁止抽出 REPLY（REPLY wrapping 会把 optional `terminalReceiptRef` + optional `responseRef` + required `dispatchAttempt` 绑成三必填，对公共类型不诚实）。禁止抽出 TERM。禁止抽出 ATTEMPT。禁止 leftover 钉 hopCount（caller 不得提交）。禁止缺 `responseRef` 退回 CLAIM。

CLAIM 已收口五键，把 `responseRef` 当 extra（FORBIDDEN 含 `responseRef`）。公共类型写 `responseRef?: ExactRef<"delivery">`。本刀 leftover 钉该 ExactRef 为新信封必填键。本刀独立可观察：CLAIM 合法五键对本刀非法。本刀合法六键对 CLAIM 非法。REPLY 合法五键对本刀非法。TERM 合法四键对本刀非法。ATTEMPT 合法四键对本刀非法。

这与 CURSOR 抽出 HOLD leftover 钉 `eventCursor` 同形：CLAIM 已把 optional `terminalReceiptRef` 升为必填，本刀再 leftover 钉另一个 optional `responseRef`。

## 1. 功能与目标

给 Delivery timed snapshot 一条同步 Domain：closed 六键 → 抽出 CLAIM 五键，leftover 钉 `responseRef`，冻结 CLAIM 成功值 + `responseRef` 或稳定错误。不算 digest，不解析 Date，不 persist，不派生 hop。

### 1.1 leftover 钉

根闭集恰好六键：`envelope`、`state`、`revision`、`dispatchAttempt`、`terminalReceiptRef`、`responseRef`。

优先级：根信封 → 抽出 CLAIM 五键 → leftover 钉 `responseRef` ExactRef `"delivery"`。

- **必须**调用 `validateDeliverySnapshotClaimV1`。只传 CLAIM 五键。CLAIM / ATTEMPT 错误原样返回。**禁止**把 `responseRef` 放进喂给 CLAIM 的对象
- **禁止**把同一根对象整包喂给 CLAIM
- **禁止**独立闭集 `{ responseRef }`（ExactRef wrap 过薄）。**禁止**独立 CLAIM 五键 wrap（CLAIM 已验收）
- **禁止**调用 `validateDeliverySnapshotReplyV1` / `validateDeliverySnapshotTerminalV1` / `validateDeliverySnapshotAttemptV1` / `validateDeliverySnapshotTimedV1` / `validateDeliveryEnvelopeSealV1` / `validateDeliverySnapshotCoreV1`
- `responseRef` leftover 钉 `ExactRef<"delivery">` 三键 `{ kind, id, revision }`：`kind==="delivery"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` 整数 `1..2147483647` 非 `-0`
- 嵌套 ExactRef 读取走空 forbidden 集 `Object.freeze([])`，不得把根 FORBIDDEN 套到嵌套 `*.kind`
- extra-key including `hopCount` / `createdAt` / `context` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `DELIVERY_INVALID`
- CLAIM 合法五键缺 `responseRef` → 本刀 `DELIVERY_INVALID`（CLAIM 会接受；本刀独立可观察）
- 本刀合法六键对 CLAIM 非法（CLAIM extra `responseRef`）
- REPLY 合法五键出现在根 → 本刀 `DELIVERY_INVALID`
- TERM 合法四键出现在根 → 本刀 `DELIVERY_INVALID`
- 不发明 `DELIVERY_ACK_INVALID` / `DELIVERY_CLAIM_INVALID` / `DELIVERY_REPLY_INVALID` / `DELIVERY_TERMINAL_INVALID`。CLAIM 错误原样
- **禁止** leftover 钉 hopCount / persist / Date / fingerprint digest
- **禁止**调用 `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `skill/domain` / `ui-control/domain` / `plugin/domain` / `artifact/domain` / `subagent/domain` / `checkpoint/domain`

缺必填 → `DELIVERY_INVALID`。

成功 `{ status:"ok", value:{ envelope, state, revision, dispatchAttempt, terminalReceiptRef, responseRef } }`，其中前五键为 CLAIM frozen 成功值，`responseRef` leftover frozen。成功值不得含 `hopCount`。

### 1.2 非目标

persist；hop 派生；抽出 REPLY；抽出 TERM；抽出 ATTEMPT；独立 `{ responseRef }`；整包喂 CLAIM；缺 responseRef 退回 CLAIM；leftover 钉 hopCount；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `responseRef?: ExactRef<"delivery">`。CLAIM FORBIDDEN 含 `responseRef`。架构 `classifyPath` 只认 `delivery/domain/`。不 import REPLY / TERM / ATTEMPT 产品当根校验。

## 3. 架构位置与调用链

```text
validateDeliverySnapshotAckV1({ envelope, state, revision, dispatchAttempt, terminalReceiptRef, responseRef })
→ 根六键
→ extract CLAIM 五键
→ validateDeliverySnapshotClaimV1
→ ExactRef response
→ freeze CLAIM value + responseRef 或 DELIVERY_INVALID / CLAIM 原样码
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`DeliverySnapshot.responseRef`；001-CLAIM；001-REPLY 兄弟纪律；CTR-ITEM-29 `DELIVERY_INVALID`。禁止发明 `DELIVERY_ACK_INVALID`。禁止占用 `FX-ITEM-29-001`～`032`。禁止调用 REPLY / TERM / ATTEMPT / SPAN 产品。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-29-session-delivery/contract.md
docs/items/ITEM-29-session-delivery/behavior.md
docs/items/ITEM-29-session-delivery/README.md
docs/items/ITEM-29-session-delivery/work-orders/WO-ITEM-29-001.md
docs/items/ITEM-29-session-delivery/work-orders/WO-ITEM-29-001-CLAIM.md
docs/items/ITEM-29-session-delivery/work-orders/WO-ITEM-29-001-ACK.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/delivery/domain/snapshot-ack.ts
packages/sdk/test/fixtures/item-29/snapshot-ack.v1.json
packages/sdk/test/item-29/p0/snapshot-ack.test.ts
```

禁止改 001-A / 001-B / ENDPOINT / CORE / ENVELOPE / SNAPSHOT / MUTATION / TIME / TTL / SEAL / SPAN / APPLY / CAS / TERM / REPLY / LINK / PARENT / ATTEMPT / CLAIM 产品函数体。禁止占用 `FX-ITEM-29-001`～`032`。禁止把 29-001 / 31-001 / 20-001 / 22-001-A / 23-001-A / 17-001 / 16-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 ready 一句。禁止 import `skill/domain` / `ui-control/domain` / `plugin/domain` / `artifact/domain` / `subagent/domain` / `checkpoint/domain`。禁止改 ITEM-17 文档或 `subagent/domain` 产品。

禁止键：`hopCount` / `createdAt` / `context` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-29-033

**Surface：** `packages/sdk/src/delivery/domain/snapshot-ack.ts#validateDeliverySnapshotAckV1`。无 public export。

**输入 / 输出：** closed 六键 → frozen `{ envelope, state, revision, dispatchAttempt, terminalReceiptRef, responseRef }`。前五键为 CLAIM frozen 成功值。

**稳定错误：** `DELIVERY_INVALID` 及 CLAIM 原样码。本切片不发 `DELIVERY_ACK_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-29-033`。001-CLAIM 回归。不要冻 001 整页。

**版本：** `1`。hop / fingerprint / persist / Date / leftover 钉 hopCount / 独立 `{ responseRef }` / 整包喂 CLAIM / 缺 responseRef 退回 CLAIM / 抽出 REPLY/TERM/ATTEMPT / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。不派生 hop。不比较先后。

## 7. 验收

`snapshot-ack.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-29-033",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | CLAIM 五键 + `responseRef.kind="delivery"` `id="dlv.2"` → `ok` |
| `extra-hash` | 根含 `fingerprint` → `DELIVERY_INVALID` |
| `extra-hop` | 根含 `hopCount` → `DELIVERY_INVALID` |
| `missing-reply` | 无 `responseRef` → `DELIVERY_INVALID` |
| `missing-term` | 无 `terminalReceiptRef` → `DELIVERY_INVALID` |
| `wrong-kind` | `responseRef.kind="delivery-receipt"` → `DELIVERY_INVALID` |
| `extra-root` | 根含 `persist` → `DELIVERY_INVALID` |
| `extra-context` | 根含 `context` → `DELIVERY_INVALID` |

另证：源码必须含 `validateDeliverySnapshotClaimV1`。源码不得含 `validateDeliverySnapshotReplyV1` / `validateDeliverySnapshotTerminalV1` / `validateDeliverySnapshotAttemptV1` / `validateDeliverySnapshotTimedV1` / `DELIVERY_ACK_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `skill/domain` / `ui-control/domain` / `subagent/domain` / `checkpoint/domain`。001-CLAIM 回归仍绿。CLAIM 合法五键对本刀非法。本刀合法六键对 CLAIM 非法。REPLY 合法五键对本刀非法。`responseRef.revision=-0` 在 focused TS 另证，不进 JSON。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-29/p0/snapshot-ack.test.ts packages/sdk/test/item-29/p0/snapshot-claim.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/delivery/domain/snapshot-ack.ts packages/sdk/test/item-29/p0/snapshot-ack.test.ts
git diff --check -- packages/sdk/src/delivery/domain/snapshot-ack.ts packages/sdk/test/fixtures/item-29/snapshot-ack.v1.json packages/sdk/test/item-29/p0/snapshot-ack.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 CLAIM；抽出五键，不整包喂；不 persist / digest / Date；不发明 `DELIVERY_ACK_INVALID`；缺 responseRef 不得退回 CLAIM；不调用 REPLY / TERM / ATTEMPT / SPAN
- [x] legal-min 合法；extra hash/hop/root/context；missing-reply / missing-term / wrong-kind 为 `DELIVERY_INVALID`
- [x] 不改 CLAIM / REPLY / TERM / ATTEMPT / SPAN 产品；29-001 / 31-001 / 20-001 / 22-001-A / 23-001-A / 17-001 / 16-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 hop 派生 / leftover 钉 hopCount / 独立 `{ responseRef }` / 整包喂 CLAIM / 缺 responseRef 退回 CLAIM / 抽出 REPLY 或 TERM 或 ATTEMPT / 把 29-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 29-001 / 31-001 / 20-001 / 22-001-A / 23-001-A / 17-001 / 16-001 页首为 ready。
