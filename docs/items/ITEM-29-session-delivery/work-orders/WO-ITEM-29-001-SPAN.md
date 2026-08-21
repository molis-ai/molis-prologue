# WO-ITEM-29-001-SPAN Delivery timed snapshot 信封 Domain（无 hop / 无 persist / 无 Date 比较）

> 本页是 ACT-ITEM-29-001 的 **001-SPAN** 唯一开工入口。实现者只读本页、CTR-ITEM-29-024、公共类型 `DeliverySnapshot` 的 `envelope`/`state`/`revision`、已验收 [`001-SEAL`](./WO-ITEM-29-001-SEAL.md)、[`001-SNAPSHOT`](./WO-ITEM-29-001-SNAPSHOT.md)。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ envelope, state, revision }` → **必须抽出** `envelope` 调用 SEAL，抽出 SNAPSHOT 三键时 `envelope` 只含 ENVELOPE 子集（CORE 六键 + `kind` + `body`/`injectedItems`，**不含** `createdAt`/`expiresAt`）。**不是** SNAPSHOT 再包一层。**不是** 独立 `{ envelope }` wrap。**不是** hopCount。**不是** Date 解析器。**不是** fingerprint。**不是** persist。**不是** 可选 `terminalReceiptRef` 缺省退回。**不是** classify 微 WO。**不得把 29-001 / 31-001 / 20-001 / 22-001-A / 23-001-A 整页标 ready。** 不得改 001-A / 001-B / ENDPOINT / CORE / ENVELOPE / SNAPSHOT / MUTATION / TIME / TTL / SEAL 产品函数体。不得占用 `FX-ITEM-29-001`～`023`。字母名是 **`SPAN`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-29` / `ACT-ITEM-29-001` 切片 `29-001-SPAN` / `CTR-ITEM-29-024` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 11/11 + SEAL 11/11 + SNAPSHOT 13/13；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `validateDeliverySnapshotTimedV1`。**不覆盖** hop 派生 / fingerprint / persist / dispatchAttempt 数值界 / Date 比较 / 001 整页 |
| 已完成前置 | `WO-ITEM-29-001-SEAL` / `WO-ITEM-29-001-SNAPSHOT` `done/accepted`。本刀必须调用 SEAL 与 SNAPSHOT。不得把 `createdAt`/`expiresAt` 喂给 SNAPSHOT。**禁止**调用 ENVELOPE / CORE / TIME / TTL / MUTATION / ENDPOINT |
| 直接后继 | leftover timed mutation receipt 信封已由 [`WO-ITEM-29-001-APPLY`](./WO-ITEM-29-001-APPLY.md) 领取。leftover timed snapshot terminalReceiptRef 信封已由 [`WO-ITEM-29-001-TERM`](./WO-ITEM-29-001-TERM.md) 领取。leftover timed snapshot dispatchAttempt 信封已由 [`WO-ITEM-29-001-ATTEMPT`](./WO-ITEM-29-001-ATTEMPT.md) 领取。leftover hop 派生 / fingerprint digest / persist / context 仍开。001 整页仍 blocked。不得把 31-001 / 20-001 / 22-001-A / 23-001-A 标 ready |
| 迁移分类 | `适配复用` 001-SEAL + 001-SNAPSHOT；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 三键 `{ envelope, state, revision }` + SEAL envelope + SNAPSHOT 三键（ENVELOPE 子集） | **closed**（本刀 leftover 钉） |
| `02` hop 派生 / fingerprint digest / Date 先后比较 | **out of scope** |
| `03` dispatchAttempt 数值界 / persist / 可选 receipt 缺省退回 | **out of scope** |
| `04` 29-001 / 31-001 / 20-001 / 22-001-A / 23-001-A 整页 | **out of scope** |

本页关闭 001 leftover 的 **timed snapshot 信封 Domain** 半边。不把 001 标 ready。hop / persist / dispatchAttempt 仍开。禁止独立 `{ envelope }` wrap。禁止发明 `DELIVERY_SNAPSHOT_INVALID`。禁止调用 ENVELOPE。禁止 `new Date`。caller 不得提交 hopCount。禁止可选 `terminalReceiptRef` 缺省退回 SNAPSHOT。

SNAPSHOT 已收口三键，把 `envelope` 当 ENVELOPE draft（`createdAt`/`expiresAt` extra）。SEAL 已收口 timed shape。公共 `DeliveryEnvelope` 已含时间串。本刀独立可观察：SNAPSHOT 合法三键（ENVELOPE envelope 无时间串）对本刀非法。SEAL 合法 envelope 作为根对本刀非法。

## 1. 功能与目标

给 Delivery timed snapshot 一条同步 Domain：closed `{ envelope, state, revision }` → 冻结 SNAPSHOT 三键且 `envelope` 为 SEAL timed shape，或稳定错误。不读 hop，不 persist，不比较 Date。

### 1.1 leftover 钉

根闭集恰好三键：`envelope`、`state`、`revision`。

优先级：根信封 → `validateDeliveryEnvelopeSealV1(envelope)` → 从 envelope 抽出 ENVELOPE 子集（CORE 六键 + `kind` + 实际出现的 `body`/`injectedItems`，**不含** `createdAt`/`expiresAt`）→ `validateDeliverySnapshotCoreV1({ envelope: 子集, state, revision })`。

- **必须**调用 `validateDeliveryEnvelopeSealV1`。只传根 `envelope`。SEAL 错误原样返回。**禁止**把 `state`/`revision` 喂给 SEAL
- **必须**调用 `validateDeliverySnapshotCoreV1`。`envelope` 只含 ENVELOPE 子集。SNAPSHOT 错误原样返回。**禁止**把 `createdAt`/`expiresAt` 喂给 SNAPSHOT
- **禁止**把同一根对象整包喂给 SEAL 或 SNAPSHOT。这不是薄 concat
- **禁止**独立闭集 SNAPSHOT 三键（已是 SNAPSHOT）。**禁止**独立 `{ envelope }` wrap（已是 SEAL）
- extra-key including `dispatchAttempt` / `terminalReceiptRef` / `responseRef` / `hopCount` / `createdAt` / `context` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `DELIVERY_INVALID`
- SNAPSHOT 合法三键（ENVELOPE envelope 无时间串）→ 本刀 `DELIVERY_INVALID`（SNAPSHOT 会接受；本刀独立可观察）
- SEAL 合法 envelope 作为根 → 本刀 `DELIVERY_INVALID`（SEAL 会接受；本刀独立可观察）
- 本刀合法 timed snapshot 对 SNAPSHOT 非法（SNAPSHOT 的 envelope 走 ENVELOPE，extra `createdAt`/`expiresAt`）；对 SEAL 非法（缺 `state`/`revision`）
- 不发明 `DELIVERY_SNAPSHOT_INVALID` / `DELIVERY_TTL_INVALID` / `DELIVERY_ENVELOPE_INVALID`
- **禁止** leftover 钉 hopCount 数值界、dispatchAttempt 数值界、fingerprint digest、Date 先后比较
- **禁止**调用 `validateDeliveryEnvelopeDraftV1` / `validateDeliveryEnvelopeTtlV1` / `validateDeliveryEnvelopeTimeV1` / `validateDeliveryEnvelopeCoreV1` / `validateDeliveryEndpointV1` / `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `skill/domain` / `ui-control/domain` / `plugin/domain` / `artifact/domain`
- 嵌套 ExactRef 读取走 SEAL/SNAPSHOT，本刀不另读 ExactRef

缺必填 → `DELIVERY_INVALID`。

成功 `{ status:"ok", value:{ envelope, state, revision } }`，递归 freeze。`envelope` 用 SEAL frozen value。`state`/`revision` 用 SNAPSHOT frozen value。成功值不得含 `dispatchAttempt` / `hopCount`。

### 1.2 非目标

hop 派生；Date 比较；fingerprint；persist；dispatchAttempt 数值界；独立 SNAPSHOT wrap；调用 ENVELOPE；001 整页。

## 2. 必要背景与系统边界

`DeliveryEnvelope` 已含 leftover 钉的 `createdAt`/`expiresAt`。SNAPSHOT 把时间串当 extra。架构 `classifyPath` 只认 `delivery/domain/`。caller 不得提交 hopCount。

## 3. 架构位置与调用链

```text
validateDeliverySnapshotTimedV1({ envelope, state, revision })
→ 根三键
→ validateDeliveryEnvelopeSealV1(envelope)
→ validateDeliverySnapshotCoreV1({ envelope: ENVELOPE 子集, state, revision })
→ freeze 或 SEAL/SNAPSHOT 错误原样
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`DeliverySnapshot` 三键；001-SEAL；001-SNAPSHOT；CTR-ITEM-29-001 `DELIVERY_INVALID`。禁止发明 `DELIVERY_SNAPSHOT_INVALID`。禁止占用 `FX-ITEM-29-001`～`023`。禁止调用 ENVELOPE / CORE / TIME / TTL / MUTATION / ENDPOINT 产品。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-29-session-delivery/contract.md
docs/items/ITEM-29-session-delivery/behavior.md
docs/items/ITEM-29-session-delivery/README.md
docs/items/ITEM-29-session-delivery/work-orders/WO-ITEM-29-001.md
docs/items/ITEM-29-session-delivery/work-orders/WO-ITEM-29-001-SNAPSHOT.md
docs/items/ITEM-29-session-delivery/work-orders/WO-ITEM-29-001-SEAL.md
docs/items/ITEM-29-session-delivery/work-orders/WO-ITEM-29-001-SPAN.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/delivery/domain/snapshot-timed.ts
packages/sdk/test/fixtures/item-29/snapshot-timed.v1.json
packages/sdk/test/item-29/p0/snapshot-timed.test.ts
```

禁止改 001-A / 001-B / ENDPOINT / CORE / ENVELOPE / SNAPSHOT / MUTATION / TIME / TTL / SEAL 产品函数体。禁止占用 `FX-ITEM-29-001`～`023`。禁止把 29-001 / 31-001 / 20-001 / 22-001-A / 23-001-A 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。禁止 import `skill/domain` / `ui-control/domain` / `plugin/domain` / `artifact/domain`。禁止改 ITEM-20 文档或 `skill/domain` 产品。

禁止键：`dispatchAttempt` / `terminalReceiptRef` / `responseRef` / `hopCount` / `createdAt` / `context` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-29-024

**Surface：** `packages/sdk/src/delivery/domain/snapshot-timed.ts#validateDeliverySnapshotTimedV1`。无 public export。

**输入 / 输出：** closed 三键 → frozen `{ envelope: SEAL, state, revision }`。

**稳定错误：** `DELIVERY_INVALID` 及 SEAL / SNAPSHOT 原样码。本切片不发 `DELIVERY_SNAPSHOT_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-29-024`。001-SEAL / 001-SNAPSHOT 回归。不要冻 001 整页。

**版本：** `1`。hop / fingerprint / persist / dispatchAttempt / 独立 `{ envelope }` / 整包喂 SEAL/SNAPSHOT / 调用 ENVELOPE / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。不派生 hop。不比较先后。

## 7. 验收

`snapshot-timed.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-29-024",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | SEAL 合法 envelope + `state="queued"` + `revision=1` → `ok` |
| `extra-hop` | 根含 `hopCount` → `DELIVERY_INVALID` |
| `extra-dispatch` | 根含 `dispatchAttempt` → `DELIVERY_INVALID` |
| `missing-expires` | envelope 为 ENVELOPE draft（无时间串）→ `DELIVERY_INVALID` |
| `missing-state` | 无 `state` → `DELIVERY_INVALID` |
| `extra-root` | 根含 `persist` → `DELIVERY_INVALID` |
| `empty-created` | `envelope.createdAt=""` → `DELIVERY_INVALID` |
| `extra-context` | 根含 `context` → `DELIVERY_INVALID` |

另证：源码含 `validateDeliveryEnvelopeSealV1` 与 `validateDeliverySnapshotCoreV1` 调用；不得含 `validateDeliveryEnvelopeDraftV1` / `validateDeliveryEnvelopeTtlV1` / `validateDeliveryEnvelopeTimeV1` / `validateDeliveryEnvelopeCoreV1` / `validateDeliveryEndpointV1` / `new Date` / `DELIVERY_TTL_INVALID` / `DELIVERY_SNAPSHOT_INVALID` / `sha256Digest` / `from "../../host` / `skill/domain` / `ui-control/domain` / `plugin/domain` / `artifact/domain`。001-SEAL 回归仍绿。001-SNAPSHOT 回归仍绿。SNAPSHOT 合法三键对本刀非法。SEAL 合法 envelope 作为根对本刀非法。本刀合法 timed snapshot 对 SNAPSHOT 非法。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-29/p0/snapshot-timed.test.ts packages/sdk/test/item-29/p0/envelope-seal.test.ts packages/sdk/test/item-29/p0/snapshot-core.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/delivery/domain/snapshot-timed.ts packages/sdk/test/item-29/p0/snapshot-timed.test.ts
git diff --check -- packages/sdk/src/delivery/domain/snapshot-timed.ts packages/sdk/test/fixtures/item-29/snapshot-timed.v1.json packages/sdk/test/item-29/p0/snapshot-timed.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 SEAL 与 SNAPSHOT；抽出子集，不整包喂；不 persist / digest / Date；不发明 `DELIVERY_SNAPSHOT_INVALID`；不解 hop
- [x] legal-min 合法；extra hop/dispatch/root/context；missing-expires / missing-state / empty-created 为 `DELIVERY_INVALID`
- [x] 不改 SEAL / SNAPSHOT / ENVELOPE 产品；29-001 / 31-001 / 20-001 / 22-001-A / 23-001-A 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 hop 派生 / Date 比较 / 独立 `{ envelope }` / 整包喂 SEAL/SNAPSHOT / 调用 ENVELOPE / 把 29-001 或 20-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 29-001 / 31-001 / 20-001 / 22-001-A / 23-001-A 页首为 ready。
