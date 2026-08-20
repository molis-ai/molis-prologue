# WO-ITEM-29-001-ENVELOPE Delivery envelope draft 信封 Domain（无 hop / 无 TTL / 无 persist）

> 本页是 ACT-ITEM-29-001 的 **001-ENVELOPE** 唯一开工入口。实现者只读本页、CTR-ITEM-29-018、公共类型 `DeliveryEnvelope` 的 CORE 六键 + `kind`/`body`/`injectedItems`、已验收 [`001-CORE`](./WO-ITEM-29-001-CORE.md)、[`001-A`](./WO-ITEM-29-001-A.md)。这是一份可独立观察的 **widen/combination 信封** 切片：根允许 CORE 六键 + `kind` + `body` + `injectedItems` → **必须抽出** CORE 六键调用 CORE，抽出 `{ kind, body? injectedItems? }` 调用 001-A。**不是** CORE 再包一层 kind。**不是** 001-A 再包一层 owner。**不是** 把同一对象整包喂给 CORE/001-A。**不是** hopCount。**不是** TTL。**不是** fingerprint。**不是** persist。**不是** 根 `labels`（公共类型 labels 在 `context`）。**不是** classify 微 WO。**不得把 29-001 / 31-001 / 20-001 / 10-002 / 08-004 整页标 ready。** 不得改 001-A / 001-B / ENDPOINT / CORE 产品函数体。不得占用 `FX-ITEM-29-001`～`017`。字母名是 **`ENVELOPE`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-29` / `ACT-ITEM-29-001` 切片 `29-001-ENVELOPE` / `CTR-ITEM-29-018` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 13/13 + CORE 12/12 + 001-A 9/9；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `validateDeliveryEnvelopeDraftV1`。**不覆盖** hopCount / TTL / fingerprint / persist / context / labels / 001 整页 |
| 已完成前置 | `WO-ITEM-29-001-CORE` / `WO-ITEM-29-001-A` `done/accepted`。本刀必须调用 CORE / 001-A。不得把 `kind` / `body` / `injectedItems` 喂给 CORE。不得把 `owner` / CORE 六键喂给 001-A。不调用 001-B / ENDPOINT 产品 |
| 直接后继 | leftover snapshot 核心已由 [`WO-ITEM-29-001-SNAPSHOT`](./WO-ITEM-29-001-SNAPSHOT.md) 关闭。leftover timed shape 信封已由 [`WO-ITEM-29-001-SEAL`](./WO-ITEM-29-001-SEAL.md) 领取。leftover hop 派生 / fingerprint / persist 仍开。001 整页仍 blocked。不得把 31-001 / 20-001 / 10-002 / 08-004 标 ready |
| 迁移分类 | `适配复用` 001-CORE + 001-A shape；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` CORE 六键 + `kind` + `body`/`injectedItems` XOR + CORE + 001-A | **closed**（本刀 leftover 钉） |
| `02` hopCount 派生 / fan-out / lineage service | **out of scope** |
| `03` fingerprint / TTL / Date / persist / context / 根 labels | **out of scope** |
| `04` 29-001 / 31-001 / 20-001 / 10-002 / 08-004 整页 | **out of scope** |

本页关闭 001 leftover 的 **envelope draft 信封 Domain** 半边。不把 001 标 ready。hop / fingerprint / persist / TTL / context 仍开。禁止独立 CORE wrap。禁止独立 001-A wrap。禁止发明 `DELIVERY_ENVELOPE_INVALID`。caller 不得提交 `hopCount`：本刀当 extra。`labels` 已由 001-A 在其自身信封证明；公共 `DeliveryEnvelope` 把 labels 放在 `context`，本刀根上 `labels` extra，不得发明根 labels。

CORE 把 `kind`/`body`/`injectedItems` 当禁止键。001-A 把 `owner`/`hopCount`/`createdAt` 当禁止键。公共类型已写死 CORE 六键加 kind×body 联合。hop 由 Runtime 派生。`createdAt`/`expiresAt` 时间格式未钉。`context`/`replyTo` leftover 未钉，本刀当 extra。

## 1. 功能与目标

给 Delivery envelope draft 一条同步 Domain：根允许 `{ schemaVersion, deliveryRef, owner, source, recipient, correlationId, kind, body, injectedItems }` → 冻结 CORE+shape 或稳定错误。不读 hop，不读 TTL，不 persist。

### 1.1 leftover 钉

根允许键恰好这九个：`schemaVersion`、`deliveryRef`、`owner`、`source`、`recipient`、`correlationId`、`kind`、`body`、`injectedItems`。必填 CORE 六键 + `kind`。`body` 与 `injectedItems` 互斥由 001-A 执行。

优先级：根信封 → 抽出 CORE 六键 → `validateDeliveryEnvelopeCoreV1(...)` → 抽出 `{ kind, body? injectedItems? }`（只含实际出现的 shape 键，**不含** `labels`）→ `validateDeliveryEnvelopeShapeV1(...)`。

- **必须**调用 `validateDeliveryEnvelopeCoreV1`。只传 CORE 六键。CORE 错误原样返回（`DELIVERY_INVALID` / `DELIVERY_REF_INVALID`）。**禁止**把 `kind` / `body` / `injectedItems` 喂给 CORE（CORE 把它们当禁止键）
- **必须**调用 `validateDeliveryEnvelopeShapeV1`。只传 `{ kind }` 加上实际出现的 `body` 或 `injectedItems`。001-A 错误原样返回（含 `DELIVERY_PAYLOAD_TOO_LARGE` / `DELIVERY_INJECTION_INVALID` / `DELIVERY_INJECTION_TOO_LARGE`）。**禁止**把 `owner` / CORE 六键 / `labels` 喂给 001-A
- **禁止**把同一根对象整包喂给 CORE 或 001-A。这不是薄 concat
- **禁止**独立闭集 CORE 六键（已是 CORE）。**禁止**独立 `{ kind, body }`（已是 001-A）
- extra-key including `hopCount` / `createdAt` / `expiresAt` / `context` / `labels` / `replyTo` / `parentDeliveryRef` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `DELIVERY_INVALID`
- CORE 合法六键缺 `kind` → 本刀 `DELIVERY_INVALID`（CORE 会接受该六键；本刀独立可观察）
- 001-A 合法 `{ kind, body }` 缺 CORE 六键 → 本刀 `DELIVERY_INVALID`（001-A 会接受该 shape；本刀独立可观察）
- 不发明 `DELIVERY_ENVELOPE_INVALID`。不发 `DELIVERY_HOP_LIMIT_EXCEEDED` / `DELIVERY_TTL_INVALID`
- **禁止** leftover 钉 hopCount 数值界、TTL、fingerprint tag、context 数组、根 labels、`replyTo`、body.resource ExactRef
- **禁止**调用 `classifyDeliveryTransitionV1` / `validateDeliveryEndpointV1` / `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `skill/domain` / `mcp/domain`

缺必填 → `DELIVERY_INVALID`。

成功 `{ status:"ok", value:{ ...core, ...shape } }`，递归 freeze。CORE 六键用 CORE frozen value。`kind`/`body`/`injectedItems` 用 001-A frozen value。成功值不得含 `labels`。

### 1.2 非目标

hopCount 派生；TTL；fingerprint；persist；context；根 labels；独立 CORE wrap；独立 001-A wrap；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `DeliveryEnvelope = DeliveryEnvelopeBase & kind×body`。001-CORE 闭集六键，`kind`/`body` 对 CORE 是禁止键。001-A 闭集 `{ kind, body?, injectedItems?, labels? }`，`owner` 对 001-A 是禁止键。hop 由 Runtime 派生，caller 不得提交。`labels` 在公共类型里属于 `context`，本刀不在根钉。架构 `classifyPath` 只认 `delivery/domain/`。不 import 001-B / ENDPOINT 产品。

## 3. 架构位置与调用链

```text
validateDeliveryEnvelopeDraftV1({ schemaVersion, deliveryRef, owner, source, recipient, correlationId, kind, body? injectedItems? })
→ 根允许九键
→ validateDeliveryEnvelopeCoreV1(CORE 六键)
→ validateDeliveryEnvelopeShapeV1({ kind, body? injectedItems? })
→ freeze 或 CORE/001-A 错误原样
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`DeliveryEnvelope` CORE 六键 + `kind`/`body`/`injectedItems`；001-CORE；001-A；CTR-ITEM-29-003 / 014 稳定错误。禁止发明 `DELIVERY_ENVELOPE_INVALID`。禁止占用 `FX-ITEM-29-001`～`017`。禁止调用 001-B / ENDPOINT 产品。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-29-session-delivery/contract.md
docs/items/ITEM-29-session-delivery/behavior.md
docs/items/ITEM-29-session-delivery/README.md
docs/items/ITEM-29-session-delivery/work-orders/WO-ITEM-29-001.md
docs/items/ITEM-29-session-delivery/work-orders/WO-ITEM-29-001-A.md
docs/items/ITEM-29-session-delivery/work-orders/WO-ITEM-29-001-CORE.md
docs/items/ITEM-29-session-delivery/work-orders/WO-ITEM-29-001-ENVELOPE.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/delivery/domain/envelope-draft.ts
packages/sdk/test/fixtures/item-29/envelope-draft.v1.json
packages/sdk/test/item-29/p0/envelope-draft.test.ts
```

禁止改 001-A / 001-B / ENDPOINT / CORE 产品函数体。禁止占用 `FX-ITEM-29-001`～`017`。禁止把 29-001 / 31-001 / 20-001 / 10-002 / 08-004 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。禁止 import `skill/domain` / `mcp/domain`。禁止改 ITEM-20 文档或 `skill/domain` 产品。

禁止键：`hopCount` / `createdAt` / `expiresAt` / `context` / `labels` / `replyTo` / `parentDeliveryRef` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-29-018

**Surface：** `packages/sdk/src/delivery/domain/envelope-draft.ts#validateDeliveryEnvelopeDraftV1`。无 public export。

**输入 / 输出：** 根允许九键 → frozen CORE 六键 + 001-A shape（无 `labels`）。

**稳定错误：** `DELIVERY_INVALID`、`DELIVERY_REF_INVALID`、`DELIVERY_PAYLOAD_TOO_LARGE`、`DELIVERY_INJECTION_INVALID`、`DELIVERY_INJECTION_TOO_LARGE`。本切片不发 `DELIVERY_ENVELOPE_INVALID` / `DELIVERY_HOP_LIMIT_EXCEEDED`。

**Mock / 消费方：** focused `FX-ITEM-29-018`。001-CORE / 001-A 回归。不要冻 001 整页。

**版本：** `1`。hop / fingerprint / TTL / persist / context / 根 labels / 独立 CORE wrap / 整包喂 CORE/001-A / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不读 hop / TTL。不做跨 owner service 校验。

## 7. 验收

`envelope-draft.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-29-018",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | CORE 合法六键 + `kind="notify"` + inline `body` → `ok` |
| `extra-hop` | 根含 `hopCount` → `DELIVERY_INVALID` |
| `extra-created` | 根含 `createdAt` → `DELIVERY_INVALID` |
| `missing-kind` | CORE 合法六键、无 `kind` → `DELIVERY_INVALID` |
| `missing-core` | 001-A 合法 `{ kind, body }`、无 CORE 六键 → `DELIVERY_INVALID` |
| `extra-inject` | notify 根含 `injectedItems` → `DELIVERY_INVALID` |
| `extra-root` | 根含 `fingerprint` → `DELIVERY_INVALID` |
| `empty-id` | `correlationId=""` → `DELIVERY_INVALID` |

另证：源码含 `validateDeliveryEnvelopeCoreV1` 与 `validateDeliveryEnvelopeShapeV1` 调用；不得含 `classifyDeliveryTransitionV1` / `validateDeliveryEndpointV1` / `DELIVERY_ENVELOPE_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `skill/domain` / `mcp/domain`。001-CORE / 001-A 回归仍绿。合法 notify 八键整包喂 CORE 与整包喂 001-A 在 focused TS 另证二者拒绝、本刀接受。CORE 合法六键对本刀非法、001-A 合法 shape 对本刀非法。inline `16385` 走 `DELIVERY_PAYLOAD_TOO_LARGE` 原样。`deliveryRef.revision=-0` 走 CORE 原样 `DELIVERY_INVALID`。空 `source.ref.id` 走 `DELIVERY_REF_INVALID`。不进 JSON。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-29/p0/envelope-draft.test.ts packages/sdk/test/item-29/p0/envelope-core.test.ts packages/sdk/test/item-29/p0/envelope-shape.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/delivery/domain/envelope-draft.ts packages/sdk/test/item-29/p0/envelope-draft.test.ts
git diff --check -- packages/sdk/src/delivery/domain/envelope-draft.ts packages/sdk/test/fixtures/item-29/envelope-draft.v1.json packages/sdk/test/item-29/p0/envelope-draft.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 CORE / 001-A；抽出子集，不整包喂；不调 001-B / ENDPOINT 产品 / digest；不发明 `DELIVERY_ENVELOPE_INVALID`
- [x] legal-min 合法；extra hop/created/inject/root；missing-kind / missing-core / empty-id 为 `DELIVERY_INVALID`
- [x] 不改 CORE / 001-A / 001-B / ENDPOINT 产品；29-001 / 31-001 / 20-001 / 10-002 / 08-004 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 hop 派生 / fingerprint / TTL / persist / context / 根 labels / 独立 CORE wrap / 整包喂 CORE / 把 29-001 或 31-001 或 20-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 29-001 / 31-001 / 20-001 / 10-002 / 08-004 页首为 ready。
