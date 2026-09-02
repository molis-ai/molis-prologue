# WO-ITEM-29-001-LINK Delivery envelope replyTo 信封 Domain（无 hop / 无 persist / 无 Date）

> 本页是 ACT-ITEM-29-001 的 **001-LINK** 唯一开工入口。实现者只读本页、CTR-ITEM-29-029、公共类型 `DeliveryEnvelopeBase` 的 TTL 八键 + `replyTo`、已验收 [`001-TTL`](./WO-ITEM-29-001-TTL.md)、20-001-INLINE / 29-001-REPLY ExactRef leftover。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ schemaVersion, deliveryRef, owner, source, recipient, correlationId, createdAt, expiresAt, replyTo }` → **必须抽出** TTL 八键。**不是** TTL 再包一层 expiresAt。**不是** 独立 `{ replyTo }` wrap。**不是** 001-REPLY snapshot `responseRef`。**不是** hopCount。**不是** Date。**不是** persist。**不是** 可选缺省退回 TTL。**不是** classify 微 WO。**不得把 29-001 / 31-001 / 20-001 / 22-001-A / 23-001-A 整页标 ready。** 不得改 001-A / 001-B / ENDPOINT / CORE / ENVELOPE / SNAPSHOT / MUTATION / TIME / TTL / SEAL / SPAN / APPLY / CAS / TERM / REPLY 产品函数体。不得占用 `FX-ITEM-29-001`～`028`。字母名是 **`LINK`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-29` / `ACT-ITEM-29-001` 切片 `29-001-LINK` / `CTR-ITEM-29-029` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + TTL 12/12；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `validateDeliveryEnvelopeLinkV1`。**不覆盖** hop 派生 / fingerprint / persist / parentDeliveryRef / Date / 001 整页 |
| 已完成前置 | `WO-ITEM-29-001-TTL` `done/accepted`。本刀必须调用 TTL。不得把 `replyTo` 喂给 TTL。**禁止**调用 TIME / CORE / SEAL / ENVELOPE / SNAPSHOT / REPLY |
| 直接后继 | leftover envelope LINK+parentDeliveryRef 信封已由 [`WO-ITEM-29-001-JOIN`](./WO-ITEM-29-001-JOIN.md) 领取。extra `parentDeliveryRef` 仍为本刀 extra。TTL+parentDeliveryRef 兄弟信封已由 [`WO-ITEM-29-001-PARENT`](./WO-ITEM-29-001-PARENT.md) 领取。leftover hop 派生 / fingerprint digest / persist 仍开。001 整页仍 blocked。不得把 29-001 / 31-001 / 20-001 / 22-001-A / 23-001-A 标 ready |
| 迁移分类 | `适配复用` 001-TTL + INLINE/REPLY ExactRef leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 九键 TTL 八键 + `replyTo` ExactRef leftover | **closed**（本刀 leftover 钉） |
| `02` hop 派生 / fingerprint digest / persist | **out of scope** |
| `03` parentDeliveryRef / context / Date | **out of scope** |
| `04` 29-001 / 31-001 / 20-001 / 22-001-A / 23-001-A 整页 | **out of scope** |

本页关闭 001 leftover 的 **envelope replyTo 信封 Domain** 半边。不把 001 标 ready。hop / persist 仍开。禁止独立 `{ replyTo }` wrap。禁止可选缺省退回 TTL（缺 `replyTo` 必须 `DELIVERY_INVALID`，不得当 TTL 成功）。禁止发明 `DELIVERY_LINK_INVALID`。禁止发明 `DELIVERY_REPLY_INVALID`。禁止与 001-REPLY snapshot `responseRef` 混名。禁止 `new Date`。禁止调用 TIME / CORE / SEAL / ENVELOPE / REPLY。

TTL 已收口八键，把 `replyTo` 当 extra。公共类型写 `replyTo?: ExactRef<"delivery">`。本刀 leftover 钉与 INLINE / REPLY 同形的 `ExactRef<"delivery">`。`parentDeliveryRef` extra 仍为本刀 extra；wrapping leftover 已由 JOIN 领取。本刀独立可观察：TTL 合法八键对本刀非法。本刀合法九键对 TTL 非法。SEAL 合法 timed shape 对本刀非法。001-REPLY 合法五键对本刀非法。

## 1. 功能与目标

给 Delivery envelope 一条同步 Domain：closed `{ schemaVersion, deliveryRef, owner, source, recipient, correlationId, createdAt, expiresAt, replyTo }` → 冻结九键信封或稳定错误。不算 digest，不解析 Date，不派生 hop。

### 1.1 leftover 钉

根闭集恰好九键：`schemaVersion`、`deliveryRef`、`owner`、`source`、`recipient`、`correlationId`、`createdAt`、`expiresAt`、`replyTo`。

优先级：根信封 → 抽出 TTL 八键 → `validateDeliveryEnvelopeTtlV1` → leftover 钉 `replyTo` ExactRef `"delivery"`。

- **必须**调用 `validateDeliveryEnvelopeTtlV1`。只传 TTL 八键。TTL / TIME / CORE 错误原样返回。**禁止**把 `replyTo` 喂给 TTL
- **禁止**把同一根对象整包喂给 TTL。这不是薄 concat
- **禁止**独立闭集 `{ replyTo }`（ExactRef wrap 过薄）。**禁止**独立 TTL 八键 wrap（TTL 已验收）
- `replyTo` leftover 钉 `ExactRef<"delivery">` 三键 `{ kind, id, revision }`：`kind==="delivery"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` 整数 `1..2147483647` 非 `-0`
- 嵌套 ExactRef 读取走空 forbidden 集 `Object.freeze([])`，不得把根 FORBIDDEN 套到嵌套 `*.kind`
- extra-key including `hopCount` / `kind` / `body` / `injectedItems` / `context` / `parentDeliveryRef` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `DELIVERY_INVALID`
- TTL 合法八键缺 `replyTo` → 本刀 `DELIVERY_INVALID`（TTL 会接受；本刀独立可观察）
- 本刀合法九键对 TTL 非法（TTL extra `replyTo`）
- SEAL 合法 timed shape 对本刀非法（SEAL extra `replyTo`；本刀 extra `kind`/`body`）
- 001-REPLY 合法五键对本刀非法
- 不发明 `DELIVERY_LINK_INVALID` / `DELIVERY_REPLY_INVALID` / `DELIVERY_ENVELOPE_INVALID` / `DELIVERY_TTL_INVALID`
- **禁止** leftover 钉 hop 派生公式、parentDeliveryRef、fingerprint digest
- **禁止**调用 `validateDeliveryEnvelopeTimeV1` / `validateDeliveryEnvelopeCoreV1` / `validateDeliveryEnvelopeSealV1` / `validateDeliveryEnvelopeDraftV1` / `validateDeliverySnapshotReplyV1` / `validateDeliveryEndpointV1` / `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `skill/domain` / `ui-control/domain` / `plugin/domain` / `artifact/domain`

缺必填 → `DELIVERY_INVALID`。

成功 `{ status:"ok", value:{ schemaVersion, deliveryRef, owner, source, recipient, correlationId, createdAt, expiresAt, replyTo } }`，递归 freeze。TTL 八键用 TTL frozen value。成功值不得含 `hopCount` / `kind` / `parentDeliveryRef`。

### 1.2 非目标

hop 派生；parentDeliveryRef；SEAL kind/body；001-REPLY snapshot；fingerprint；persist；独立 `{ replyTo }`；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `replyTo?: ExactRef<"delivery">`。架构 `classifyPath` 只认 `delivery/domain/`。不 import SEAL / REPLY 产品。caller 不得提交 hopCount。

## 3. 架构位置与调用链

```text
validateDeliveryEnvelopeLinkV1({ schemaVersion, deliveryRef, owner, source, recipient, correlationId, createdAt, expiresAt, replyTo })
→ 根九键
→ validateDeliveryEnvelopeTtlV1(TTL 八键)
→ ExactRef delivery replyTo
→ freeze 或 TTL 错误原样
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`DeliveryEnvelopeBase` TTL 八键 + `replyTo`；001-TTL；20-001-INLINE / 29-001-REPLY ExactRef leftover；CTR-ITEM-29-001 `DELIVERY_INVALID`。禁止发明 `DELIVERY_LINK_INVALID`。禁止占用 `FX-ITEM-29-001`～`028`。禁止调用 TIME / CORE / SEAL / ENVELOPE / REPLY / ENDPOINT 产品。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-29-session-delivery/contract.md
docs/items/ITEM-29-session-delivery/behavior.md
docs/items/ITEM-29-session-delivery/README.md
docs/items/ITEM-29-session-delivery/work-orders/WO-ITEM-29-001.md
docs/items/ITEM-29-session-delivery/work-orders/WO-ITEM-29-001-TTL.md
docs/items/ITEM-29-session-delivery/work-orders/WO-ITEM-29-001-REPLY.md
docs/items/ITEM-29-session-delivery/work-orders/WO-ITEM-29-001-LINK.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/delivery/domain/envelope-link.ts
packages/sdk/test/fixtures/item-29/envelope-link.v1.json
packages/sdk/test/item-29/p0/envelope-link.test.ts
```

禁止改 001-A / 001-B / ENDPOINT / CORE / ENVELOPE / SNAPSHOT / MUTATION / TIME / TTL / SEAL / SPAN / APPLY / CAS / TERM / REPLY 产品函数体。禁止占用 `FX-ITEM-29-001`～`028`。禁止把 29-001 / 31-001 / 20-001 / 22-001-A / 23-001-A 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。禁止 import `skill/domain` / `ui-control/domain` / `plugin/domain` / `artifact/domain`。禁止改 ITEM-20 文档或 `skill/domain` 产品。

禁止键：`hopCount` / `kind` / `body` / `injectedItems` / `context` / `parentDeliveryRef` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-29-029

**Surface：** `packages/sdk/src/delivery/domain/envelope-link.ts#validateDeliveryEnvelopeLinkV1`。无 public export。

**输入 / 输出：** closed `{ schemaVersion, deliveryRef, owner, source, recipient, correlationId, createdAt, expiresAt, replyTo }` → frozen 同九键。`replyTo` 为 frozen ExactRef `"delivery"`。TTL 八键为 TTL frozen value。

**稳定错误：** `DELIVERY_INVALID` 及 TTL 原样码。本切片不发 `DELIVERY_LINK_INVALID` / `DELIVERY_REPLY_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-29-029`。001-TTL 回归。不要冻 001 整页。

**版本：** `1`。hop 派生 / persist / Date / leftover 钉 parentDeliveryRef / 独立 `{ replyTo }` / 整包喂 TTL / 缺 replyTo 缺省退回 TTL / 调用 TIME/SEAL/REPLY / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。不派生 hop。

## 7. 验收

`envelope-link.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-29-029",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | TTL 合法八键 + `replyTo.kind="delivery"` + `id="dlv.2"` → `ok` |
| `extra-hop` | 根含 `hopCount` → `DELIVERY_INVALID` |
| `extra-parent` | 根含 `parentDeliveryRef` → `DELIVERY_INVALID` |
| `missing-reply` | 无 `replyTo` → `DELIVERY_INVALID` |
| `missing-expiry` | 无 `expiresAt` → `DELIVERY_INVALID` |
| `wrong-kind` | `replyTo.kind="session"` → `DELIVERY_INVALID` |
| `extra-root` | 根含 `persist` → `DELIVERY_INVALID` |
| `extra-kind` | 根含 `kind` → `DELIVERY_INVALID` |

另证：源码含 `validateDeliveryEnvelopeTtlV1` 调用；不得含 `validateDeliveryEnvelopeTimeV1` / `validateDeliveryEnvelopeCoreV1` / `validateDeliveryEnvelopeDraftV1` / `validateDeliveryEnvelopeSealV1` / `validateDeliverySnapshotReplyV1` / `validateDeliveryEndpointV1` / `new Date` / `DELIVERY_LINK_INVALID` / `DELIVERY_REPLY_INVALID` / `sha256Digest` / `from "../../host` / `skill/domain` / `ui-control/domain`。001-TTL 回归仍绿。TTL 合法八键对本刀非法。本刀合法九键对 TTL 非法。`replyTo.revision=-0` 在 focused TS 另证，不进 JSON。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-29/p0/envelope-link.test.ts packages/sdk/test/item-29/p0/envelope-ttl.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/delivery/domain/envelope-link.ts packages/sdk/test/item-29/p0/envelope-link.test.ts
git diff --check -- packages/sdk/src/delivery/domain/envelope-link.ts packages/sdk/test/fixtures/item-29/envelope-link.v1.json packages/sdk/test/item-29/p0/envelope-link.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 TTL；抽出八键，不整包喂；不 persist / digest / Date；不发明 `DELIVERY_LINK_INVALID`；缺 replyTo 不得退回 TTL；不解 hop / parentDeliveryRef
- [x] legal-min 合法；extra hop/parent/kind/root；missing-reply / missing-expiry / wrong-kind 为 `DELIVERY_INVALID`
- [x] 不改 TTL / TIME / SEAL / ENVELOPE / REPLY 产品；29-001 / 31-001 / 20-001 / 22-001-A / 23-001-A 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 hop 派生 / persist / 独立 `{ replyTo }` / 整包喂 TTL / 缺 replyTo 缺省退回 TTL / 调用 TIME 或 SEAL 或 001-REPLY / 把 29-001 或 20-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 29-001 / 31-001 / 20-001 / 22-001-A / 23-001-A 页首为 ready。
