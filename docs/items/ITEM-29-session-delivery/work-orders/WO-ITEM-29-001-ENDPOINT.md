# WO-ITEM-29-001-ENDPOINT DeliveryEndpoint 信封 Domain（无 hop / 无 fingerprint / 无 persist）

> 本页是 ACT-ITEM-29-001 的 **001-ENDPOINT** 唯一开工入口。实现者只读本页、CTR-ITEM-29-016、公共类型 `DeliveryEndpoint`、20-001-INLINE ExactRef leftover。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ endpoint }` → `session|agent-run` 标签联合 + ExactRef。**不是** classify 微 WO。**不是** 001-A 再包一层 shape。**不是** hop。**不是** fingerprint。**不是** persist。**不得把 29-001 / 31-001 / 20-001 / 10-002 / 08-004 整页标 ready。** 不得改 001-A / 001-B 产品函数体。不得占用 `FX-ITEM-29-001`～`015`。字母名是 **`ENDPOINT`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-29` / `ACT-ITEM-29-001` 切片 `29-001-ENDPOINT` / `CTR-ITEM-29-016` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 11/11 + 001-A 9/9；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `validateDeliveryEndpointV1`。**不覆盖** hop / fingerprint / persist / 001 整页 |
| 已完成前置 | `WO-ITEM-29-001-B` `done/accepted`。本刀不调用 001-A / 001-B |
| 直接后继 | leftover envelope 核心已由 [`WO-ITEM-29-001-CORE`](./WO-ITEM-29-001-CORE.md) 关闭。leftover fingerprint / hop 派生仍开。001 整页仍 blocked |
| 迁移分类 | `适配复用` INLINE ExactRef leftover + 22-REQ 标签联合姿势；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 公共类型 `DeliveryEndpoint` 两形 + ExactRef leftover | **closed**（本刀 leftover 钉） |
| `02` hop / TTL / Date | **out of scope** |
| `03` fingerprint / journal / persist | **out of scope** |
| `04` 29-001 / 31-001 / 20-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **DeliveryEndpoint 信封 Domain** 半边。不把 001 标 ready。fingerprint / hop 仍开。

## 1. 功能与目标

给 Delivery source/recipient 一条同步 Domain：closed `{ endpoint }` → 冻结标签联合或稳定错误。不 persist，不派生 hop。

### 1.1 leftover 钉

根闭集恰好一键：`endpoint`。

- `session` 闭集恰好两键 `{ kind, ref }`。`kind==="session"`。`ref` leftover 钉 ExactRef `"session"`：三键 `{ kind, id, revision }`；`kind==="session"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；revision `1..2147483647` 非 `-0`
- `agent-run` 闭集恰好三键 `{ kind, ref, sessionRef }`。`kind==="agent-run"`。`ref` leftover 钉 ExactRef `"agent-run"`。`sessionRef` leftover 钉 ExactRef `"session"`
- 未知 kind / extra-key / 缺必填 / `session` 带 `sessionRef` → `DELIVERY_INVALID`
- 坏 ExactRef（空 id / 错 kind / `-0` revision / extra ref key）→ `DELIVERY_REF_INVALID`
- 不发明 `DELIVERY_ENDPOINT_INVALID`
- **禁止**调用 `validateDeliveryEnvelopeShapeV1` / `classifyDeliveryTransitionV1` / `sha256Digest` / `new Date`
- 无 `Date`；不 import `host/` / `session/**` / `agent/**`

成功 `{ status:"ok", value: DeliveryEndpoint }`，递归 freeze。

### 1.2 非目标

hop / TTL；fingerprint；journal；29-001 整页；wait / bounds / persist-intent。

## 2. 必要背景与系统边界

公共类型已写死两形。CTR-001 已有 `DELIVERY_REF_INVALID`。001-A 不解 ExactRef。架构 `classifyPath` 只认 `delivery/domain/`。

## 3. 架构位置与调用链

```text
validateDeliveryEndpointV1({ endpoint })
→ 根一键
→ session | agent-run 闭集
→ ExactRef
→ freeze 或稳定错误
```

无 public facade。无 Promise。无 Port。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-29-session-delivery/contract.md
docs/items/ITEM-29-session-delivery/behavior.md
docs/items/ITEM-29-session-delivery/README.md
docs/items/ITEM-29-session-delivery/work-orders/WO-ITEM-29-001.md
docs/items/ITEM-29-session-delivery/work-orders/WO-ITEM-29-001-ENDPOINT.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/delivery/domain/endpoint.ts
packages/sdk/test/fixtures/item-29/endpoint.v1.json
packages/sdk/test/item-29/p0/endpoint.test.ts
```

禁止改 001-A / 001-B 产品函数体。禁止占用 `FX-ITEM-29-001`～`015`。禁止把 29-001 / 31-001 / 20-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。

禁止键：`owner` / `appId` / `hopCount` / `fingerprint` / `callback` / `execute` / `grant` / `path` / `createdAt`。

## 5. Contract

### CTR-ITEM-29-016

**Surface：** `packages/sdk/src/delivery/domain/endpoint.ts#validateDeliveryEndpointV1`。无 public export。

**输入 / 输出：** closed `{ endpoint }` → frozen DeliveryEndpoint。

**稳定错误：** `DELIVERY_INVALID`、`DELIVERY_REF_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-29-016`。001-A 回归。后继 fingerprint。不要冻 001 整页。

**版本：** `1`。hop / fingerprint / persist / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。

## 7. 验收

`endpoint.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-29-016",contractVersion:1,cases:[...]}`。至少：

| id | expected |
|---|---|
| `legal-session` | `{ kind:"session", ref }` → `ok` |
| `legal-run` | `{ kind:"agent-run", ref, sessionRef }` → `ok` |
| `unknown-kind` | `kind="topic"` → `DELIVERY_INVALID` |
| `extra-key` | session 含 `sessionRef` → `DELIVERY_INVALID` |
| `empty-id` | `ref.id=""` → `DELIVERY_REF_INVALID` |
| `wrong-ref-kind` | session.ref.kind=`"delivery"` → `DELIVERY_REF_INVALID` |
| `extra-root` | 根含 `hopCount` → `DELIVERY_INVALID` |
| `missing-sessionRef` | agent-run 缺 `sessionRef` → `DELIVERY_INVALID` |

另证：源码不得含 `validateDeliveryEnvelopeShapeV1` / `classifyDeliveryTransitionV1` / `sha256Digest` / `new Date` / `from "../../host`。001-A 回归仍绿。revision `-0` 在 focused TS 另证。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-29/p0/endpoint.test.ts packages/sdk/test/item-29/p0/envelope-shape.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/delivery/domain/endpoint.ts packages/sdk/test/item-29/p0/endpoint.test.ts
git diff --check -- packages/sdk/src/delivery/domain/endpoint.ts packages/sdk/test/fixtures/item-29/endpoint.v1.json packages/sdk/test/item-29/p0/endpoint.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；不解 hop / fingerprint；不调 001-A / 001-B
- [x] legal-session / legal-run 合法；未知 kind extra 为 `DELIVERY_INVALID`；坏 ref 为 `DELIVERY_REF_INVALID`
- [x] 不改 001-A / 001-B 产品；29-001 / 31-001 / 20-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 hop / fingerprint / persist / 把 29-001 或 31-001 或 20-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 29-001 / 31-001 / 20-001 页首为 ready。
