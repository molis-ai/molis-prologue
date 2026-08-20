# WO-ITEM-29-001-SEAL Delivery timed shape 信封 Domain（无 hop / 无 persist / 无 Date 比较）

> 本页是 ACT-ITEM-29-001 的 **001-SEAL** 唯一开工入口。实现者只读本页、CTR-ITEM-29-023、公共类型 `DeliveryEnvelope` 的 TTL 八键 + `kind`/`body`/`injectedItems`、已验收 [`001-TTL`](./WO-ITEM-29-001-TTL.md)、[`001-A`](./WO-ITEM-29-001-A.md)。这是一份可独立观察的 **widen/combination 信封** 切片：根允许 TTL 八键 + `kind` + `body` + `injectedItems` → **必须抽出** TTL 八键，抽出 `{ kind, body? injectedItems? }` 调用 001-A。**不是** TTL 再包一层 expiresAt。**不是** ENVELOPE 再包一层 createdAt。**不是** 独立 `{ kind, body }` wrap。**不是** hopCount。**不是** Date 解析器。**不是** fingerprint。**不是** persist。**不是** classify 微 WO。**不得把 29-001 / 31-001 / 20-001 / 22-001-A / 23-001-A 整页标 ready。** 不得改 001-A / 001-B / ENDPOINT / CORE / ENVELOPE / SNAPSHOT / MUTATION / TIME / TTL 产品函数体。不得占用 `FX-ITEM-29-001`～`022`。字母名是 **`SEAL`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-29` / `ACT-ITEM-29-001` 切片 `29-001-SEAL` / `CTR-ITEM-29-023` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 11/11 + TTL 12/12 + 001-A 9/9；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `validateDeliveryEnvelopeSealV1`。**不覆盖** hop 派生 / fingerprint / persist / context / Date 比较 / 001 整页 |
| 已完成前置 | `WO-ITEM-29-001-TTL` / `WO-ITEM-29-001-A` `done/accepted`。本刀必须调用 TTL / 001-A。不得把 `kind`/`body`/`injectedItems` 喂给 TTL。不得把 TTL 八键喂给 001-A。**禁止**调用 ENVELOPE / CORE / TIME / SNAPSHOT / ENDPOINT |
| 直接后继 | leftover timed snapshot 信封已由 [`WO-ITEM-29-001-SPAN`](./WO-ITEM-29-001-SPAN.md) 领取。leftover hop 派生 / fingerprint digest / persist / dispatchAttempt 数值界 / context 仍开。001 整页仍 blocked。不得把 31-001 / 20-001 / 22-001-A / 23-001-A 标 ready |
| 迁移分类 | `适配复用` 001-TTL + 001-A shape；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` TTL 八键 + `kind` + `body`/`injectedItems` XOR + TTL + 001-A | **closed**（本刀 leftover 钉） |
| `02` hop 派生 / fingerprint digest / Date 先后比较 | **out of scope** |
| `03` context / persist / labels | **out of scope** |
| `04` 29-001 / 31-001 / 20-001 / 22-001-A / 23-001-A 整页 | **out of scope** |

本页关闭 001 leftover 的 **timed shape 信封 Domain** 半边。不把 001 标 ready。hop / persist / context 仍开。禁止独立 TTL wrap。禁止独立 `{ kind, body }` wrap。禁止发明 `DELIVERY_ENVELOPE_INVALID`。禁止发明 `DELIVERY_TTL_INVALID`。禁止调用 ENVELOPE（ENVELOPE 把 `createdAt`/`expiresAt` 当 extra）。caller 不得提交 hopCount。

TTL 已收口八键，把 `kind`/`body`/`injectedItems` 当 extra。001-A 已收口 shape。公共类型已写死 TTL 时间串 + kind×body 联合。本刀独立可观察：TTL 合法八键缺 `kind` 对本刀非法。ENVELOPE 合法 draft 缺 `createdAt`/`expiresAt` 对本刀非法。

## 1. 功能与目标

给 Delivery timed shape 一条同步 Domain：根允许 `{ schemaVersion, deliveryRef, owner, source, recipient, correlationId, createdAt, expiresAt, kind, body, injectedItems }` → 冻结 TTL+shape 或稳定错误。不读 hop，不 persist，不比较 Date。

### 1.1 leftover 钉

根允许键恰好这十一个：`schemaVersion`、`deliveryRef`、`owner`、`source`、`recipient`、`correlationId`、`createdAt`、`expiresAt`、`kind`、`body`、`injectedItems`。必填 TTL 八键 + `kind`。`body` 与 `injectedItems` 互斥由 001-A 执行。

优先级：根信封 → 抽出 TTL 八键 → `validateDeliveryEnvelopeTtlV1` → 抽出 `{ kind, body? injectedItems? }`（只含实际出现的 shape 键，**不含** `labels`）→ `validateDeliveryEnvelopeShapeV1`。

- **必须**调用 `validateDeliveryEnvelopeTtlV1`。只传 TTL 八键。TTL / TIME / CORE 错误原样返回。**禁止**把 `kind` / `body` / `injectedItems` 喂给 TTL
- **必须**调用 `validateDeliveryEnvelopeShapeV1`。只传 `{ kind }` 加上实际出现的 `body` 或 `injectedItems`。001-A 错误原样返回。**禁止**把 TTL 八键 / `labels` 喂给 001-A
- **禁止**把同一根对象整包喂给 TTL 或 001-A。这不是薄 concat
- **禁止**独立闭集 TTL 八键（已是 TTL）。**禁止**独立 `{ kind, body }`（已是 001-A）。**禁止**调用 `validateDeliveryEnvelopeDraftV1`
- extra-key including `hopCount` / `context` / `labels` / `replyTo` / `parentDeliveryRef` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `DELIVERY_INVALID`
- TTL 合法八键缺 `kind` → 本刀 `DELIVERY_INVALID`（TTL 会接受；本刀独立可观察）
- ENVELOPE 合法 draft 缺 `createdAt`/`expiresAt` → 本刀 `DELIVERY_INVALID`（ENVELOPE 会接受；本刀独立可观察）
- 本刀合法 timed notify 对 TTL 非法（TTL extra `kind`/`body`）；对 ENVELOPE 非法（ENVELOPE extra `createdAt`/`expiresAt`）
- 不发明 `DELIVERY_ENVELOPE_INVALID` / `DELIVERY_TTL_INVALID` / `DELIVERY_SEAL_INVALID`
- **禁止** leftover 钉 hopCount 数值界、fingerprint digest、context 数组、根 labels、Date 先后比较
- **禁止**调用 `validateDeliveryEnvelopeCoreV1` / `validateDeliveryEnvelopeTimeV1` / `validateDeliveryEnvelopeDraftV1` / `validateDeliverySnapshotCoreV1` / `validateDeliveryEndpointV1` / `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `skill/domain` / `ui-control/domain` / `plugin/domain` / `artifact/domain`
- 嵌套 ExactRef 读取走 TTL，本刀不另读 ExactRef

缺必填 → `DELIVERY_INVALID`。

成功 `{ status:"ok", value:{ ...ttl, ...shape } }`，递归 freeze。TTL 八键用 TTL frozen value。`kind`/`body`/`injectedItems` 用 001-A frozen value。成功值不得含 `labels` / `hopCount`。

### 1.2 非目标

hop 派生；Date 比较；fingerprint；persist；独立 TTL wrap；独立 `{ kind, body }`；调用 ENVELOPE；001 整页。

## 2. 必要背景与系统边界

`createdAt`/`expiresAt` 已由 TIME/TTL leftover 钉 identity。001-A 已收口 kind×body。架构 `classifyPath` 只认 `delivery/domain/`。caller 不得提交 hopCount。

## 3. 架构位置与调用链

```text
validateDeliveryEnvelopeSealV1({ schemaVersion, deliveryRef, owner, source, recipient, correlationId, createdAt, expiresAt, kind, body? injectedItems? })
→ 根允许十一键
→ validateDeliveryEnvelopeTtlV1(TTL 八键)
→ validateDeliveryEnvelopeShapeV1({ kind, body? injectedItems? })
→ freeze 或 TTL/001-A 错误原样
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`DeliveryEnvelope` TTL 八键 + kind×body；001-TTL；001-A；CTR-ITEM-29-001 `DELIVERY_INVALID`。禁止发明 `DELIVERY_ENVELOPE_INVALID` / `DELIVERY_TTL_INVALID`。禁止占用 `FX-ITEM-29-001`～`022`。禁止调用 ENVELOPE / CORE / TIME / SNAPSHOT / ENDPOINT 产品。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-29-session-delivery/contract.md
docs/items/ITEM-29-session-delivery/behavior.md
docs/items/ITEM-29-session-delivery/README.md
docs/items/ITEM-29-session-delivery/work-orders/WO-ITEM-29-001.md
docs/items/ITEM-29-session-delivery/work-orders/WO-ITEM-29-001-A.md
docs/items/ITEM-29-session-delivery/work-orders/WO-ITEM-29-001-ENVELOPE.md
docs/items/ITEM-29-session-delivery/work-orders/WO-ITEM-29-001-TTL.md
docs/items/ITEM-29-session-delivery/work-orders/WO-ITEM-29-001-SEAL.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/delivery/domain/envelope-seal.ts
packages/sdk/test/fixtures/item-29/envelope-seal.v1.json
packages/sdk/test/item-29/p0/envelope-seal.test.ts
```

禁止改 001-A / 001-B / ENDPOINT / CORE / ENVELOPE / SNAPSHOT / MUTATION / TIME / TTL 产品函数体。禁止占用 `FX-ITEM-29-001`～`022`。禁止把 29-001 / 31-001 / 20-001 / 22-001-A / 23-001-A 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。禁止 import `skill/domain` / `ui-control/domain` / `plugin/domain` / `artifact/domain`。禁止改 ITEM-23 文档或 `artifact/domain` 产品。

禁止键：`hopCount` / `context` / `labels` / `replyTo` / `parentDeliveryRef` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-29-023

**Surface：** `packages/sdk/src/delivery/domain/envelope-seal.ts#validateDeliveryEnvelopeSealV1`。无 public export。

**输入 / 输出：** 根允许十一键 → frozen TTL 八键 + 001-A shape（无 `labels`）。

**稳定错误：** `DELIVERY_INVALID` 及 TTL / 001-A 原样码。本切片不发 `DELIVERY_ENVELOPE_INVALID` / `DELIVERY_TTL_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-29-023`。001-TTL / 001-A 回归。不要冻 001 整页。

**版本：** `1`。hop / fingerprint / persist / context / 独立 TTL wrap / 整包喂 TTL/001-A / 调用 ENVELOPE / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。不派生 hop。不比较先后。

## 7. 验收

`envelope-seal.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-29-023",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | TTL 合法八键 + `kind="notify"` + inline body → `ok` |
| `extra-hop` | 根含 `hopCount` → `DELIVERY_INVALID` |
| `missing-kind` | TTL 八键无 `kind` → `DELIVERY_INVALID` |
| `missing-expires` | ENVELOPE draft 无 `expiresAt` → `DELIVERY_INVALID` |
| `extra-root` | 根含 `persist` → `DELIVERY_INVALID` |
| `empty-expires` | `expiresAt=""` → `DELIVERY_INVALID` |
| `extra-context` | 根含 `context` → `DELIVERY_INVALID` |
| `extra-labels` | 根含 `labels` → `DELIVERY_INVALID` |

另证：源码含 `validateDeliveryEnvelopeTtlV1` 与 `validateDeliveryEnvelopeShapeV1` 调用；不得含 `validateDeliveryEnvelopeCoreV1` / `validateDeliveryEnvelopeTimeV1` / `validateDeliveryEnvelopeDraftV1` / `validateDeliveryEndpointV1` / `new Date` / `DELIVERY_TTL_INVALID` / `DELIVERY_ENVELOPE_INVALID` / `sha256Digest` / `from "../../host` / `skill/domain` / `ui-control/domain` / `plugin/domain` / `artifact/domain`。001-TTL 回归仍绿。001-A 回归仍绿。TTL 合法八键对本刀非法。ENVELOPE 合法 draft 对本刀非法。本刀合法 timed notify 对 TTL / ENVELOPE 非法。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-29/p0/envelope-seal.test.ts packages/sdk/test/item-29/p0/envelope-ttl.test.ts packages/sdk/test/item-29/p0/envelope-shape.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/delivery/domain/envelope-seal.ts packages/sdk/test/item-29/p0/envelope-seal.test.ts
git diff --check -- packages/sdk/src/delivery/domain/envelope-seal.ts packages/sdk/test/fixtures/item-29/envelope-seal.v1.json packages/sdk/test/item-29/p0/envelope-seal.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 TTL 与 001-A；抽出子集，不整包喂；不 persist / digest / Date；不发明 `DELIVERY_ENVELOPE_INVALID`；不解 hop
- [x] legal-min 合法；extra hop/root/context/labels；missing-kind / missing-expires / empty-expires 为 `DELIVERY_INVALID`
- [x] 不改 TTL / ENVELOPE / 001-A 产品；29-001 / 31-001 / 20-001 / 22-001-A / 23-001-A 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 hop 派生 / Date 比较 / 独立 TTL wrap / 整包喂 TTL/001-A / 调用 ENVELOPE / 把 29-001 或 23-001-A 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 29-001 / 31-001 / 20-001 / 22-001-A / 23-001-A 页首为 ready。
