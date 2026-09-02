# WO-ITEM-29-001-PARENT Delivery envelope parentDeliveryRef 信封 Domain（无 hop / 无 persist / 无 Date）

> 本页是 ACT-ITEM-29-001 的 **001-PARENT** 唯一开工入口。实现者只读本页、CTR-ITEM-29-030、公共类型 `DeliveryEnvelopeBase` 的 TTL 八键 + `parentDeliveryRef`、已验收 [`001-TTL`](./WO-ITEM-29-001-TTL.md)、[`001-LINK`](./WO-ITEM-29-001-LINK.md) 兄弟信封。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ schemaVersion, deliveryRef, owner, source, recipient, correlationId, createdAt, expiresAt, parentDeliveryRef }` → **必须抽出** TTL 八键。**不是** LINK 再包一层 replyTo。**不是** 独立 `{ parentDeliveryRef }` wrap。**不是** hopCount。**不是** Date。**不是** persist。**不是** 可选缺省退回 TTL。**不是** classify 微 WO。**不得把 29-001 / 31-001 / 20-001 / 22-001-A / 23-001-A / 16-001 整页标 ready。** 不得改 001-A / 001-B / ENDPOINT / CORE / ENVELOPE / SNAPSHOT / MUTATION / TIME / TTL / SEAL / SPAN / APPLY / CAS / TERM / REPLY / LINK 产品函数体。不得占用 `FX-ITEM-29-001`～`029`。字母名是 **`PARENT`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-29` / `ACT-ITEM-29-001` 切片 `29-001-PARENT` / `CTR-ITEM-29-030` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 13/13 + TTL 12/12；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `validateDeliveryEnvelopeParentV1`。**不覆盖** hop 派生 / fingerprint / persist / replyTo / Date / 001 整页 |
| 已完成前置 | `WO-ITEM-29-001-TTL` `done/accepted`。本刀必须调用 TTL。不得把 `parentDeliveryRef` 喂给 TTL。**禁止**调用 LINK / TIME / CORE / SEAL / ENVELOPE / SNAPSHOT / REPLY |
| 直接后继 | leftover `replyTo` 仍为本刀 extra。envelope LINK+parentDeliveryRef 信封已由 [`WO-ITEM-29-001-JOIN`](./WO-ITEM-29-001-JOIN.md) 领取（JOIN 抽出 LINK，不是 wrapping PARENT leftover-pin `replyTo`）。leftover hop 派生 / fingerprint digest / persist 仍开。001 整页仍 blocked。不得把 29-001 / 31-001 / 20-001 / 22-001-A / 23-001-A / 16-001 标 ready |
| 迁移分类 | `适配复用` 001-TTL + LINK ExactRef leftover 纪律；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 九键 TTL 八键 + `parentDeliveryRef` ExactRef leftover | **closed**（本刀 leftover 钉） |
| `02` hop 派生 / fingerprint digest / persist | **out of scope** |
| `03` replyTo / context / Date | **out of scope** |
| `04` 29-001 / 31-001 / 20-001 / 22-001-A / 23-001-A / 16-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **envelope parentDeliveryRef 信封 Domain** 半边。不把 001 标 ready。hop / persist 仍开。禁止独立 `{ parentDeliveryRef }` wrap。禁止可选缺省退回 TTL（缺 `parentDeliveryRef` 必须 `DELIVERY_INVALID`，不得当 TTL 成功）。禁止发明 `DELIVERY_PARENT_INVALID`。禁止抽出 LINK（会同时要求 `replyTo`，对公共类型不诚实）。禁止 `new Date`。禁止调用 LINK / TIME / CORE / SEAL / ENVELOPE / REPLY。

TTL 已收口八键，把 `parentDeliveryRef` 当 extra。LINK 是 TTL + `replyTo` 的兄弟信封，把 `parentDeliveryRef` 当 extra。公共类型写 `parentDeliveryRef?: ExactRef<"delivery">`。本刀 leftover 钉与 LINK 同形的 `ExactRef<"delivery">`。`replyTo` extra。JOIN 抽出 LINK leftover 钉 `parentDeliveryRef`，不是 wrapping PARENT leftover-pin `replyTo`。`replyTo` 仍为本刀 extra。本刀独立可观察：TTL 合法八键对本刀非法。本刀合法九键对 TTL 非法。LINK 合法九键对本刀非法。本刀合法九键对 LINK 非法。

## 1. 功能与目标

给 Delivery envelope 一条同步 Domain：closed `{ schemaVersion, deliveryRef, owner, source, recipient, correlationId, createdAt, expiresAt, parentDeliveryRef }` → 冻结九键信封或稳定错误。不算 digest，不解析 Date，不派生 hop。

### 1.1 leftover 钉

根闭集恰好九键：`schemaVersion`、`deliveryRef`、`owner`、`source`、`recipient`、`correlationId`、`createdAt`、`expiresAt`、`parentDeliveryRef`。

优先级：根信封 → 抽出 TTL 八键 → `validateDeliveryEnvelopeTtlV1` → leftover 钉 `parentDeliveryRef` ExactRef `"delivery"`。

- **必须**调用 `validateDeliveryEnvelopeTtlV1`。只传 TTL 八键。TTL / TIME / CORE 错误原样返回。**禁止**把 `parentDeliveryRef` 喂给 TTL
- **禁止**把同一根对象整包喂给 TTL。这不是薄 concat
- **禁止**独立闭集 `{ parentDeliveryRef }`（ExactRef wrap 过薄）。**禁止**独立 TTL 八键 wrap（TTL 已验收）
- **禁止**调用 `validateDeliveryEnvelopeLinkV1`（LINK 与本刀是兄弟，不是前置抽出）
- `parentDeliveryRef` leftover 钉 `ExactRef<"delivery">` 三键 `{ kind, id, revision }`：`kind==="delivery"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` 整数 `1..2147483647` 非 `-0`
- 嵌套 ExactRef 读取走空 forbidden 集 `Object.freeze([])`，不得把根 FORBIDDEN 套到嵌套 `*.kind`
- extra-key including `hopCount` / `kind` / `body` / `injectedItems` / `context` / `replyTo` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `DELIVERY_INVALID`
- TTL 合法八键缺 `parentDeliveryRef` → 本刀 `DELIVERY_INVALID`（TTL 会接受；本刀独立可观察）
- 本刀合法九键对 TTL 非法（TTL extra `parentDeliveryRef`）
- LINK 合法九键对本刀非法（LINK extra `parentDeliveryRef`；本刀 extra `replyTo`）
- 不发明 `DELIVERY_PARENT_INVALID` / `DELIVERY_LINK_INVALID` / `DELIVERY_ENVELOPE_INVALID`
- **禁止** leftover 钉 hop 派生公式、replyTo、fingerprint digest
- **禁止**调用 `validateDeliveryEnvelopeLinkV1` / `validateDeliveryEnvelopeTimeV1` / `validateDeliveryEnvelopeCoreV1` / `validateDeliveryEnvelopeSealV1` / `validateDeliveryEnvelopeDraftV1` / `validateDeliverySnapshotReplyV1` / `validateDeliveryEndpointV1` / `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `skill/domain` / `ui-control/domain` / `plugin/domain` / `artifact/domain` / `checkpoint/domain`

缺必填 → `DELIVERY_INVALID`。

成功 `{ status:"ok", value:{ schemaVersion, deliveryRef, owner, source, recipient, correlationId, createdAt, expiresAt, parentDeliveryRef } }`，递归 freeze。TTL 八键用 TTL frozen value。成功值不得含 `hopCount` / `kind` / `replyTo`。

### 1.2 非目标

hop 派生；replyTo；SEAL kind/body；LINK wrap；fingerprint；persist；独立 `{ parentDeliveryRef }`；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `parentDeliveryRef?: ExactRef<"delivery">`。架构 `classifyPath` 只认 `delivery/domain/`。不 import LINK / SEAL 产品。caller 不得提交 hopCount。

## 3. 架构位置与调用链

```text
validateDeliveryEnvelopeParentV1({ schemaVersion, deliveryRef, owner, source, recipient, correlationId, createdAt, expiresAt, parentDeliveryRef })
→ 根九键
→ validateDeliveryEnvelopeTtlV1(TTL 八键)
→ ExactRef delivery parentDeliveryRef
→ freeze 或 TTL 错误原样
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`DeliveryEnvelopeBase` TTL 八键 + `parentDeliveryRef`；001-TTL；001-LINK 兄弟纪律；CTR-ITEM-29-001 `DELIVERY_INVALID`。禁止发明 `DELIVERY_PARENT_INVALID`。禁止占用 `FX-ITEM-29-001`～`029`。禁止调用 LINK / TIME / CORE / SEAL / ENVELOPE / REPLY / ENDPOINT 产品。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-29-session-delivery/contract.md
docs/items/ITEM-29-session-delivery/behavior.md
docs/items/ITEM-29-session-delivery/README.md
docs/items/ITEM-29-session-delivery/work-orders/WO-ITEM-29-001.md
docs/items/ITEM-29-session-delivery/work-orders/WO-ITEM-29-001-TTL.md
docs/items/ITEM-29-session-delivery/work-orders/WO-ITEM-29-001-LINK.md
docs/items/ITEM-29-session-delivery/work-orders/WO-ITEM-29-001-PARENT.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/delivery/domain/envelope-parent.ts
packages/sdk/test/fixtures/item-29/envelope-parent.v1.json
packages/sdk/test/item-29/p0/envelope-parent.test.ts
```

禁止改 001-A / 001-B / ENDPOINT / CORE / ENVELOPE / SNAPSHOT / MUTATION / TIME / TTL / SEAL / SPAN / APPLY / CAS / TERM / REPLY / LINK 产品函数体。禁止占用 `FX-ITEM-29-001`～`029`。禁止把 29-001 / 31-001 / 20-001 / 22-001-A / 23-001-A / 16-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。禁止 import `skill/domain` / `ui-control/domain` / `plugin/domain` / `artifact/domain` / `checkpoint/domain`。禁止改 ITEM-31 文档或 `ui-control/domain` 产品。

禁止键：`hopCount` / `kind` / `body` / `injectedItems` / `context` / `replyTo` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-29-030

**Surface：** `packages/sdk/src/delivery/domain/envelope-parent.ts#validateDeliveryEnvelopeParentV1`。无 public export。

**输入 / 输出：** closed `{ schemaVersion, deliveryRef, owner, source, recipient, correlationId, createdAt, expiresAt, parentDeliveryRef }` → frozen 同九键。`parentDeliveryRef` 为 frozen ExactRef `"delivery"`。TTL 八键为 TTL frozen value。

**稳定错误：** `DELIVERY_INVALID` 及 TTL 原样码。本切片不发 `DELIVERY_PARENT_INVALID` / `DELIVERY_LINK_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-29-030`。001-TTL 回归。不要冻 001 整页。

**版本：** `1`。hop 派生 / persist / Date / leftover 钉 replyTo / 独立 `{ parentDeliveryRef }` / 整包喂 TTL / 缺 parentDeliveryRef 缺省退回 TTL / 调用 LINK/TIME/SEAL/REPLY / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。不派生 hop。

## 7. 验收

`envelope-parent.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-29-030",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | TTL 合法八键 + `parentDeliveryRef.kind="delivery"` + `id="dlv.0"` → `ok` |
| `extra-hop` | 根含 `hopCount` → `DELIVERY_INVALID` |
| `extra-reply` | 根含 `replyTo` → `DELIVERY_INVALID` |
| `missing-parent` | 无 `parentDeliveryRef` → `DELIVERY_INVALID` |
| `missing-expiry` | 无 `expiresAt` → `DELIVERY_INVALID` |
| `wrong-kind` | `parentDeliveryRef.kind="session"` → `DELIVERY_INVALID` |
| `extra-root` | 根含 `persist` → `DELIVERY_INVALID` |
| `extra-kind` | 根含 `kind` → `DELIVERY_INVALID` |

另证：源码含 `validateDeliveryEnvelopeTtlV1` 调用；不得含 `validateDeliveryEnvelopeLinkV1` / `validateDeliveryEnvelopeTimeV1` / `validateDeliveryEnvelopeCoreV1` / `validateDeliveryEnvelopeDraftV1` / `validateDeliveryEnvelopeSealV1` / `validateDeliverySnapshotReplyV1` / `validateDeliveryEndpointV1` / `new Date` / `DELIVERY_PARENT_INVALID` / `DELIVERY_LINK_INVALID` / `sha256Digest` / `from "../../host` / `skill/domain` / `ui-control/domain`。001-TTL 回归仍绿。TTL 合法八键对本刀非法。本刀合法九键对 TTL 非法。LINK 合法九键对本刀非法。本刀合法九键对 LINK 非法。`parentDeliveryRef.revision=-0` 在 focused TS 另证，不进 JSON。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-29/p0/envelope-parent.test.ts packages/sdk/test/item-29/p0/envelope-ttl.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/delivery/domain/envelope-parent.ts packages/sdk/test/item-29/p0/envelope-parent.test.ts
git diff --check -- packages/sdk/src/delivery/domain/envelope-parent.ts packages/sdk/test/fixtures/item-29/envelope-parent.v1.json packages/sdk/test/item-29/p0/envelope-parent.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 TTL；抽出八键，不整包喂；不 persist / digest / Date；不发明 `DELIVERY_PARENT_INVALID`；缺 parentDeliveryRef 不得退回 TTL；不解 hop / replyTo；不调用 LINK
- [x] legal-min 合法；extra hop/reply/kind/root；missing-parent / missing-expiry / wrong-kind 为 `DELIVERY_INVALID`
- [x] 不改 TTL / LINK / TIME / SEAL / ENVELOPE / REPLY 产品；29-001 / 31-001 / 20-001 / 22-001-A / 23-001-A / 16-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 hop 派生 / persist / 独立 `{ parentDeliveryRef }` / 整包喂 TTL / 缺 parentDeliveryRef 缺省退回 TTL / 调用 LINK 或 TIME 或 SEAL / 把 29-001 或 31-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 29-001 / 31-001 / 20-001 / 22-001-A / 23-001-A / 16-001 页首为 ready。
