# WO-ITEM-29-001-CORE Delivery envelope 核心信封 Domain（无 hop / 无 body / 无 persist）

> 本页是 ACT-ITEM-29-001 的 **001-CORE** 唯一开工入口。实现者只读本页、CTR-ITEM-29-017、公共类型 `DeliveryEnvelopeBase` 的 `schemaVersion`/`deliveryRef`/`owner`/`source`/`recipient`/`correlationId`、已验收 [`001-ENDPOINT`](./WO-ITEM-29-001-ENDPOINT.md)、23-001-OWNER OwnerScope leftover、20-001-CAP ExactRef leftover。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ schemaVersion, deliveryRef, owner, source, recipient, correlationId }` → **必须抽出** `{ endpoint: source }` 与 `{ endpoint: recipient }` 调用 ENDPOINT。**不是** ENDPOINT 再包一层。**不是** 独立 `{ owner }` wrap。**不是** hopCount。**不是** 001-A body/inject。**不是** fingerprint。**不是** persist。**不是** classify 微 WO。**不得把 29-001 / 31-001 / 20-001 / 10-002 / 08-004 整页标 ready。** 不得改 001-A / 001-B / ENDPOINT 产品函数体。不得占用 `FX-ITEM-29-001`～`016`。字母名是 **`CORE`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-29` / `ACT-ITEM-29-001` 切片 `29-001-CORE` / `CTR-ITEM-29-017` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + ENDPOINT 11/11；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `validateDeliveryEnvelopeCoreV1`。**不覆盖** hopCount / body / inject / TTL / fingerprint / persist / 001 整页 |
| 已完成前置 | `WO-ITEM-29-001-ENDPOINT` `done/accepted`。本刀必须调用 ENDPOINT。不得把 `owner` / `deliveryRef` 喂给 ENDPOINT。不调用 001-A / 001-B |
| 直接后继 | leftover envelope draft 已由 [`WO-ITEM-29-001-ENVELOPE`](./WO-ITEM-29-001-ENVELOPE.md) 关闭。leftover envelope createdAt 信封已由 [`WO-ITEM-29-001-TIME`](./WO-ITEM-29-001-TIME.md) 领取。leftover hop 派生 / fingerprint / TTL / persist 仍开。001 整页仍 blocked。不得把 31-001 / 20-001 / 10-002 / 08-004 标 ready |
| 迁移分类 | `适配复用` 001-ENDPOINT + ExactRef leftover + OwnerScope leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 六键 `{ schemaVersion, deliveryRef, owner, source, recipient, correlationId }` + ENDPOINT + ExactRef + OwnerScope | **closed**（本刀 leftover 钉） |
| `02` hopCount 派生 / fan-out / lineage service | **out of scope** |
| `03` fingerprint / TTL / Date / persist | **out of scope** |
| `04` 29-001 / 31-001 / 20-001 / 10-002 / 08-004 整页 | **out of scope** |

本页关闭 001 leftover 的 **envelope 核心信封 Domain** 半边。不把 001 标 ready。hop / fingerprint / persist 仍开。禁止独立 `{ owner }`。禁止发明 `DELIVERY_ENVELOPE_INVALID`。caller 不得提交 `hopCount`：本刀当 extra。owner 只验 `OwnerScope` 形状，不做 Runtime 派生/跨 owner service 校验。

ENDPOINT 已把 `DeliveryEndpoint` 收口，并把 `owner` / `hopCount` 当禁止键。公共类型 `DeliveryEnvelopeBase` 已写死六键加 hop/TTL/context。hop 由 Runtime 派生，caller 不得提交，本刀当 extra。`createdAt` / `expiresAt` 时间格式未钉，本刀当 extra。`kind` / `body` 归 001-A，本刀当 extra。

## 1. 功能与目标

给 Delivery envelope 一条同步 Domain：closed `{ schemaVersion, deliveryRef, owner, source, recipient, correlationId }` → 冻结六键信封或稳定错误。不读 hop，不读 body，不 persist。

### 1.1 leftover 钉

根闭集恰好六键：`schemaVersion`、`deliveryRef`、`owner`、`source`、`recipient`、`correlationId`。

优先级：根信封 → 抽出 `{ endpoint: source }` → `validateDeliveryEndpointV1({ endpoint: source })` → 抽出 `{ endpoint: recipient }` → `validateDeliveryEndpointV1({ endpoint: recipient })` → leftover 钉 `schemaVersion` / `deliveryRef` / `owner` / `correlationId`。

- **必须**调用 `validateDeliveryEndpointV1({ endpoint: source })`。只传 `{ endpoint: source }`。ENDPOINT 错误原样返回（`DELIVERY_INVALID` / `DELIVERY_REF_INVALID`）。**禁止**把 `owner` / `deliveryRef` / `hopCount` 喂给 ENDPOINT（ENDPOINT 把 `owner`/`hopCount` 当禁止键）
- **必须**同样抽出 `{ endpoint: recipient }` 再调 ENDPOINT
- **禁止**把同一根对象整包喂给 ENDPOINT。这不是薄 concat
- **禁止**独立闭集 `{ owner }`（OwnerScope wrap 过薄）。**禁止**独立 `{ endpoint }`（已是 ENDPOINT）
- `schemaVersion` leftover 钉恰好数字 `1`。字符串 `"1"` / `1.5` / `-0` 非法
- `deliveryRef` leftover 钉 `ExactRef<"delivery">` 三键 `{ kind, id, revision }`：`kind==="delivery"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` 整数 `1..2147483647` 非 `-0`
- `owner` leftover 钉闭集 `{ appId, ownerSubjectId }` identity UTF-8 `1..256`，无 NUL / unpaired surrogate；不是 ExactRef
- `correlationId` leftover 钉 identity UTF-8 `1..256`，无 NUL / unpaired surrogate
- extra-key including `hopCount` / `createdAt` / `expiresAt` / `context` / `kind` / `body` / `injectedItems` / `replyTo` / `parentDeliveryRef` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `DELIVERY_INVALID`
- ENDPOINT 合法 `{ endpoint }` 出现在根（无 CORE 六键）→ 本刀 `DELIVERY_INVALID`（ENDPOINT 会接受该一键；本刀独立可观察）
- CORE 合法缺 `source` 或缺 `recipient` → 本刀 `DELIVERY_INVALID`
- 不发明 `DELIVERY_ENVELOPE_INVALID` / `DELIVERY_OWNER_INVALID`。不发 `DELIVERY_CROSS_OWNER_DENIED`
- **禁止** leftover 钉 hopCount 数值界、TTL、fingerprint tag、body/inject（001-A）
- **禁止**调用 `validateDeliveryEnvelopeShapeV1` / `classifyDeliveryTransitionV1` / `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `skill/domain` / `mcp/domain`

缺必填 → `DELIVERY_INVALID`。

成功 `{ status:"ok", value:{ schemaVersion, deliveryRef, owner, source, recipient, correlationId } }`，递归 freeze。`source`/`recipient` 用 ENDPOINT frozen value。

### 1.2 非目标

hopCount 派生；TTL；fingerprint；body/inject；persist；独立 `{ owner }`；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `DeliveryEnvelopeBase` 六键加 hop/TTL/context。001-ENDPOINT 闭集 `{ endpoint }`，`owner`/`hopCount` 对 ENDPOINT 是禁止键。hop 由 Runtime 派生，caller 不得提交。owner 跨 scope 校验归 service。架构 `classifyPath` 只认 `delivery/domain/`。不 import 001-A / 001-B 产品。

## 3. 架构位置与调用链

```text
validateDeliveryEnvelopeCoreV1({ schemaVersion, deliveryRef, owner, source, recipient, correlationId })
→ 根六键
→ validateDeliveryEndpointV1({ endpoint: source })
→ validateDeliveryEndpointV1({ endpoint: recipient })
→ ExactRef delivery + OwnerScope + identity
→ freeze 或 ENDPOINT 错误原样
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`DeliveryEnvelopeBase.schemaVersion` / `deliveryRef` / `owner` / `source` / `recipient` / `correlationId`；001-ENDPOINT；23-001-OWNER OwnerScope leftover；20-001-CAP ExactRef leftover；CTR-ITEM-29-003 稳定错误。禁止发明 `DELIVERY_ENVELOPE_INVALID`。禁止占用 `FX-ITEM-29-001`～`016`。禁止调用 001-A / 001-B 产品。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-29-session-delivery/contract.md
docs/items/ITEM-29-session-delivery/behavior.md
docs/items/ITEM-29-session-delivery/README.md
docs/items/ITEM-29-session-delivery/work-orders/WO-ITEM-29-001.md
docs/items/ITEM-29-session-delivery/work-orders/WO-ITEM-29-001-ENDPOINT.md
docs/items/ITEM-29-session-delivery/work-orders/WO-ITEM-29-001-A.md
docs/items/ITEM-29-session-delivery/work-orders/WO-ITEM-29-001-CORE.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/delivery/domain/envelope-core.ts
packages/sdk/test/fixtures/item-29/envelope-core.v1.json
packages/sdk/test/item-29/p0/envelope-core.test.ts
```

禁止改 001-A / 001-B / ENDPOINT 产品函数体。禁止占用 `FX-ITEM-29-001`～`016`。禁止把 29-001 / 31-001 / 20-001 / 10-002 / 08-004 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。禁止 import `skill/domain` / `mcp/domain`。禁止改 ITEM-20 文档或 `skill/domain` 产品。

禁止键：`hopCount` / `createdAt` / `expiresAt` / `context` / `kind` / `body` / `injectedItems` / `replyTo` / `parentDeliveryRef` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-29-017

**Surface：** `packages/sdk/src/delivery/domain/envelope-core.ts#validateDeliveryEnvelopeCoreV1`。无 public export。

**输入 / 输出：** closed `{ schemaVersion, deliveryRef, owner, source, recipient, correlationId }` → frozen 同六键。

**稳定错误：** `DELIVERY_INVALID`、`DELIVERY_REF_INVALID`。本切片不发 `DELIVERY_ENVELOPE_INVALID` / `DELIVERY_CROSS_OWNER_DENIED`。

**Mock / 消费方：** focused `FX-ITEM-29-017`。001-ENDPOINT 回归。不要冻 001 整页。

**版本：** `1`。hop / fingerprint / TTL / body / persist / 独立 `{ owner }` / 整包喂 ENDPOINT / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不读 hop / TTL。不做跨 owner service 校验。

## 7. 验收

`envelope-core.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-29-017",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | `schemaVersion=1` + `deliveryRef.kind="delivery"` + owner 两身份串 + session source/recipient + 非空 `correlationId` → `ok` |
| `extra-hop` | 根含 `hopCount` → `DELIVERY_INVALID` |
| `extra-created` | 根含 `createdAt` → `DELIVERY_INVALID` |
| `missing-source` | 无 `source` → `DELIVERY_INVALID` |
| `missing-owner` | 无 `owner` → `DELIVERY_INVALID` |
| `extra-body` | 根含 `body` → `DELIVERY_INVALID` |
| `extra-root` | 根含 `fingerprint` → `DELIVERY_INVALID` |
| `empty-id` | `correlationId=""` → `DELIVERY_INVALID` |

另证：源码含 `validateDeliveryEndpointV1` 调用；不得含 `validateDeliveryEnvelopeShapeV1` / `classifyDeliveryTransitionV1` / `DELIVERY_ENVELOPE_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `skill/domain` / `mcp/domain`。001-ENDPOINT 回归仍绿。合法六键整包喂 ENDPOINT 在 focused TS 另证 ENDPOINT 拒绝、本刀接受。`schemaVersion="1"`、`deliveryRef.revision=-0`、空 `source.ref.id` 走 `DELIVERY_REF_INVALID` 在 focused TS 另证，不进 JSON。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-29/p0/envelope-core.test.ts packages/sdk/test/item-29/p0/endpoint.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/delivery/domain/envelope-core.ts packages/sdk/test/item-29/p0/envelope-core.test.ts
git diff --check -- packages/sdk/src/delivery/domain/envelope-core.ts packages/sdk/test/fixtures/item-29/envelope-core.v1.json packages/sdk/test/item-29/p0/envelope-core.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 ENDPOINT；抽出 `{ endpoint: source|recipient }`，不整包喂；不调 001-A / 001-B / digest；不发明 `DELIVERY_ENVELOPE_INVALID`
- [x] legal-min 合法；extra hop/created/body/root；missing-source / missing-owner / empty-id 为 `DELIVERY_INVALID`
- [x] 不改 ENDPOINT / 001-A / 001-B 产品；29-001 / 31-001 / 20-001 / 10-002 / 08-004 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 hop 派生 / fingerprint / TTL / body / persist / 独立 `{ owner }` / 整包喂 ENDPOINT / 把 29-001 或 31-001 或 20-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 29-001 / 31-001 / 20-001 / 10-002 / 08-004 页首为 ready。
