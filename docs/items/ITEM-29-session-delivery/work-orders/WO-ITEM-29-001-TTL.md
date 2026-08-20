# WO-ITEM-29-001-TTL Delivery envelope expiresAt 信封 Domain（无 Date / 无 hop / 无 persist）

> 本页是 ACT-ITEM-29-001 的 **001-TTL** 唯一开工入口。实现者只读本页、CTR-ITEM-29-022、公共类型 `DeliveryEnvelopeBase` 的 TIME 七键 + `expiresAt`、已验收 [`001-TIME`](./WO-ITEM-29-001-TIME.md)、31-001-EXPIRE 时间串 leftover 纪律。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ schemaVersion, deliveryRef, owner, source, recipient, correlationId, createdAt, expiresAt }` → **必须抽出** TIME 七键。**不是** TIME 再包一层 createdAt。**不是** 独立 `{ expiresAt }` wrap。**不是** Date 解析器。**不是** hopCount。**不是** ENVELOPE kind/body。**不是** fingerprint。**不是** persist。**不是** classify 微 WO。**不得把 29-001 / 31-001 / 20-001 / 22-001-A / 23-001-A 整页标 ready。** 不得改 001-A / 001-B / ENDPOINT / CORE / ENVELOPE / SNAPSHOT / MUTATION / TIME 产品函数体。不得占用 `FX-ITEM-29-001`～`021`。字母名是 **`TTL`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-29` / `ACT-ITEM-29-001` 切片 `29-001-TTL` / `CTR-ITEM-29-022` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + TIME 12/12；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `validateDeliveryEnvelopeTtlV1`。**不覆盖** Date 比较 / hop 派生 / kind/body / fingerprint / persist / 001 整页 |
| 已完成前置 | `WO-ITEM-29-001-TIME` `done/accepted`。本刀必须调用 TIME。不得把 `expiresAt` 喂给 TIME。**禁止**调用 CORE / ENVELOPE / SNAPSHOT / MUTATION / ENDPOINT |
| 直接后继 | leftover timed shape 信封已由 [`WO-ITEM-29-001-SEAL`](./WO-ITEM-29-001-SEAL.md) 领取。leftover envelope replyTo 信封已由 [`WO-ITEM-29-001-LINK`](./WO-ITEM-29-001-LINK.md) 领取。leftover envelope parentDeliveryRef 信封已由 [`WO-ITEM-29-001-PARENT`](./WO-ITEM-29-001-PARENT.md) 领取。leftover hop 派生 / fingerprint digest / persist / dispatchAttempt 数值界仍开。001 整页仍 blocked。不得把 31-001 / 20-001 / 22-001-A / 23-001-A 标 ready |
| 迁移分类 | `适配复用` 001-TIME + identity leftover（EXPIRE 时间串纪律）；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 八键 TIME 七键 + `expiresAt` + TIME + identity leftover | **closed**（本刀 leftover 钉） |
| `02` hop 派生 / fingerprint digest / Date 先后比较 | **out of scope** |
| `03` ENVELOPE kind/body / persist | **out of scope** |
| `04` 29-001 / 31-001 / 20-001 / 22-001-A / 23-001-A 整页 | **out of scope** |

本页关闭 001 leftover 的 **envelope expiresAt 信封 Domain** 半边。不把 001 标 ready。hop / persist 仍开。禁止独立 `{ expiresAt }` wrap。禁止发明 `DELIVERY_TTL_INVALID`（公共码属 TTL ceiling，本刀不解 Date）。禁止 `new Date`。禁止调用 CORE / ENVELOPE。

TIME 已收口七键，把 `expiresAt` 当 extra。公共类型已写死 `expiresAt: string`。本刀 leftover 钉 identity，不解 ISO/Date、不比较先后。`hopCount` extra。本刀独立可观察：TIME 合法七键对本刀非法。

## 1. 功能与目标

给 Delivery envelope 一条同步 Domain：closed `{ schemaVersion, deliveryRef, owner, source, recipient, correlationId, createdAt, expiresAt }` → 冻结八键信封或稳定错误。不算 digest，不解析 Date，不派生 hop。

### 1.1 leftover 钉

根闭集恰好八键：`schemaVersion`、`deliveryRef`、`owner`、`source`、`recipient`、`correlationId`、`createdAt`、`expiresAt`。

优先级：根信封 → 抽出 TIME 七键 → `validateDeliveryEnvelopeTimeV1` → leftover 钉 `expiresAt` identity。

- **必须**调用 `validateDeliveryEnvelopeTimeV1`。只传 TIME 七键。TIME / CORE 错误原样返回。**禁止**把 `expiresAt` 喂给 TIME
- **禁止**把同一根对象整包喂给 TIME。这不是薄 concat
- **禁止**独立闭集 `{ expiresAt }`（identity wrap 过薄）。**禁止**独立 TIME 七键 wrap（TIME 已验收）
- `expiresAt` leftover 钉 identity：非空 string，UTF-8 `1..256`，无 NUL，无 unpaired surrogate。**不**发明 ExactRef 正则。**不**解析 Date / ISO。**不**要求晚于 `createdAt`。测试可用 `"exp.1"`
- extra-key including `hopCount` / `kind` / `body` / `injectedItems` / `context` / `replyTo` / `parentDeliveryRef` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `DELIVERY_INVALID`
- TIME 合法七键缺 `expiresAt` → 本刀 `DELIVERY_INVALID`（TIME 会接受；本刀独立可观察）
- 本刀合法八键对 TIME 非法（TIME extra `expiresAt`）
- 不发明 `DELIVERY_TTL_INVALID` / `DELIVERY_TIME_INVALID` / `DELIVERY_ENVELOPE_INVALID`
- **禁止** leftover 钉 Date 文法、hop 派生公式、fingerprint digest
- **禁止**调用 `validateDeliveryEnvelopeCoreV1` / `validateDeliveryEnvelopeDraftV1` / `validateDeliverySnapshotCoreV1` / `validateDeliveryEndpointV1` / `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `skill/domain` / `ui-control/domain` / `plugin/domain`
- 嵌套 ExactRef 读取走 TIME，本刀不另读 ExactRef

缺必填 → `DELIVERY_INVALID`。

成功 `{ status:"ok", value:{ schemaVersion, deliveryRef, owner, source, recipient, correlationId, createdAt, expiresAt } }`，递归 freeze。TIME 七键用 TIME frozen value。

### 1.2 非目标

Date 比较；hop 派生；ENVELOPE kind/body；fingerprint；persist；独立 `{ expiresAt }`；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `DeliveryEnvelopeBase.expiresAt` 为 string。架构 `classifyPath` 只认 `delivery/domain/`。不 import CORE / ENVELOPE 产品。caller 不得提交 hopCount。

## 3. 架构位置与调用链

```text
validateDeliveryEnvelopeTtlV1({ schemaVersion, deliveryRef, owner, source, recipient, correlationId, createdAt, expiresAt })
→ 根八键
→ validateDeliveryEnvelopeTimeV1(TIME 七键)
→ identity expiresAt
→ freeze 或 TIME 错误原样
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`DeliveryEnvelopeBase` TIME 七键 + `expiresAt`；001-TIME；31-001-EXPIRE 时间串 leftover；CTR-ITEM-29-001 `DELIVERY_INVALID`。禁止发明 `DELIVERY_TTL_INVALID`。禁止占用 `FX-ITEM-29-001`～`021`。禁止调用 CORE / ENVELOPE / SNAPSHOT / MUTATION / ENDPOINT 产品。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-29-session-delivery/contract.md
docs/items/ITEM-29-session-delivery/behavior.md
docs/items/ITEM-29-session-delivery/README.md
docs/items/ITEM-29-session-delivery/work-orders/WO-ITEM-29-001.md
docs/items/ITEM-29-session-delivery/work-orders/WO-ITEM-29-001-TIME.md
docs/items/ITEM-29-session-delivery/work-orders/WO-ITEM-29-001-TTL.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/delivery/domain/envelope-ttl.ts
packages/sdk/test/fixtures/item-29/envelope-ttl.v1.json
packages/sdk/test/item-29/p0/envelope-ttl.test.ts
```

禁止改 001-A / 001-B / ENDPOINT / CORE / ENVELOPE / SNAPSHOT / MUTATION / TIME 产品函数体。禁止占用 `FX-ITEM-29-001`～`021`。禁止把 29-001 / 31-001 / 20-001 / 22-001-A / 23-001-A 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。禁止 import `skill/domain` / `ui-control/domain` / `plugin/domain`。禁止改 ITEM-22 文档或 `plugin/domain` 产品。

禁止键：`hopCount` / `kind` / `body` / `injectedItems` / `context` / `replyTo` / `parentDeliveryRef` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-29-022

**Surface：** `packages/sdk/src/delivery/domain/envelope-ttl.ts#validateDeliveryEnvelopeTtlV1`。无 public export。

**输入 / 输出：** closed `{ schemaVersion, deliveryRef, owner, source, recipient, correlationId, createdAt, expiresAt }` → frozen 同八键。

**稳定错误：** `DELIVERY_INVALID` 及 TIME 原样码。本切片不发 `DELIVERY_TTL_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-29-022`。001-TIME 回归。不要冻 001 整页。

**版本：** `1`。Date 比较 / hop 派生 / persist / 独立 `{ expiresAt }` / 整包喂 TIME / 调用 CORE/ENVELOPE / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。不派生 hop。不比较先后。

## 7. 验收

`envelope-ttl.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-29-022",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | TIME 合法七键 + `expiresAt="exp.1"` → `ok` |
| `extra-hop` | 根含 `hopCount` → `DELIVERY_INVALID` |
| `extra-kind` | 根含 `kind` → `DELIVERY_INVALID` |
| `missing-expires` | 无 `expiresAt` → `DELIVERY_INVALID` |
| `missing-created` | 无 `createdAt` → `DELIVERY_INVALID` |
| `extra-root` | 根含 `persist` → `DELIVERY_INVALID` |
| `empty-expires` | `expiresAt=""` → `DELIVERY_INVALID` |
| `extra-body` | 根含 `body` → `DELIVERY_INVALID` |

另证：源码含 `validateDeliveryEnvelopeTimeV1` 调用；不得含 `validateDeliveryEnvelopeCoreV1` / `validateDeliveryEnvelopeDraftV1` / `validateDeliveryEndpointV1` / `new Date` / `DELIVERY_TTL_INVALID` / `sha256Digest` / `from "../../host` / `skill/domain` / `ui-control/domain` / `plugin/domain`。001-TIME 回归仍绿。TIME 合法七键对本刀非法。本刀合法八键对 TIME 非法。`expiresAt` 含 NUL 在 focused TS 另证，不进 JSON。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-29/p0/envelope-ttl.test.ts packages/sdk/test/item-29/p0/envelope-time.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/delivery/domain/envelope-ttl.ts packages/sdk/test/item-29/p0/envelope-ttl.test.ts
git diff --check -- packages/sdk/src/delivery/domain/envelope-ttl.ts packages/sdk/test/fixtures/item-29/envelope-ttl.v1.json packages/sdk/test/item-29/p0/envelope-ttl.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 TIME；抽出七键，不整包喂；不 persist / digest / Date；不发明 `DELIVERY_TTL_INVALID`；不解 hop
- [x] legal-min 合法；extra hop/kind/root/body；missing-expires / missing-created / empty-expires 为 `DELIVERY_INVALID`
- [x] 不改 TIME / CORE / ENVELOPE 产品；29-001 / 31-001 / 20-001 / 22-001-A / 23-001-A 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 Date 比较 / hop 派生 / 独立 `{ expiresAt }` / 整包喂 TIME / 调用 CORE/ENVELOPE / 把 29-001 或 22-001-A 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 29-001 / 31-001 / 20-001 / 22-001-A / 23-001-A 页首为 ready。
