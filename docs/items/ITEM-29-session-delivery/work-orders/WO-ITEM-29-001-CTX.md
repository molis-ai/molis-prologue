# WO-ITEM-29-001-CTX Delivery envelope JOIN+context nested labels 信封 Domain（抽出 JOIN / labels 16×64/256 / 无 hop）

> 本页是 ACT-ITEM-29-001 的 **001-CTX** 唯一开工入口。实现者只读本页、CTR-ITEM-29-037、公共类型 `DeliveryEnvelopeBase` 的 JOIN 十键 + `context`、已验收 [`001-JOIN`](./WO-ITEM-29-001-JOIN.md)、合同 labels `最多 16 项且 key/value 各不超过 64/256 bytes`。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 JOIN 十键 + `context` → **必须抽出** JOIN 十键。**不是** JOIN 再包一层 parentDeliveryRef。**不是** 独立 `{ context }` wrap。**不是** 独立 `{ labels }` wrap。**不是** wrapping JOIN leftover-pin parentDeliveryRef。**不是** wrapping TIE leftover-pin context/labels。**不是** leftover 钉 hopCount。**不是** leftover 钉 fingerprint digest。**不是** leftover 钉 persist。**不是** leftover 钉 `operationRefs` / `resultResourceRefs` / `taskBoardRefs` 数组。**不是** dual-required 两枚根 NEW 键。**不是** 001 整页。**不得把 29-001 / 31-001 / 20-001 / 22-001-A / 21-001-A / 23-001-A / 28-001 / 17-001 / 16-001 / 15-001 整页标 ready。** 不得改 001-A / 001-B / ENDPOINT / CORE / ENVELOPE / SNAPSHOT / MUTATION / TIME / TTL / SEAL / SPAN / APPLY / CAS / TERM / REPLY / LINK / PARENT / JOIN / ATTEMPT / CLAIM / ACK / TIE 产品函数体。不得占用 `FX-ITEM-29-001`～`035`。字母名是 **`CTX`**。路径 `WO-ITEM-29-001-CTX`。不得用 JOIN。不得用 LINE。不得用 TIE。不得用 LABEL。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-29` / `ACT-ITEM-29-001` 切片 `29-001-CTX` / `CTR-ITEM-29-037` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| Contract review | fresh scoped A 级 r1 `ACCEPT 0/0/0` |
| Implementation review | fresh scoped A 级 `ACCEPT 0/0/0` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 14/14 + JOIN 12/12；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `validateDeliveryEnvelopeContextV1`。**不覆盖** hop 派生 / fingerprint digest / persist / wrapping JOIN leftover-pin parentDeliveryRef / wrapping TIE leftover-pin context / leftover 钉 operationRefs 数组 / 001 整页 |
| 已完成前置 | `WO-ITEM-29-001-JOIN` `done/accepted`。本刀必须调用 JOIN。不得把 `context` 喂给 JOIN。**禁止**调用 LINK / PARENT / TTL / TIME / CORE / SEAL / ENVELOPE / TIE / kernel `validateExactRef` / `sha256Digest` |
| 直接后继 | leftover hop 派生 / fingerprint digest / persist / DeliveryContext extra refs 仍开。001 整页仍 blocked。不得把 29-001 / 31-001 / 20-001 / 22-001-A / 21-001-A / 23-001-A / 28-001 / 17-001 / 16-001 / 15-001 标 ready |
| 迁移分类 | `适配复用` JOIN 抽出纪律 + labels 计数/字节 leftover（合同 16/64/256）；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 十一键 JOIN 十键 + `context` nested `{ labels }` leftover | **closed**（本刀 leftover 钉 labels 最多 16 项；key UTF-8 `1..64`；value UTF-8 `1..256`；无 NUL / unpaired surrogate） |
| `02` hop 派生 / fingerprint digest / persist / extra refs 数组 | **out of scope** |
| `03` wrapping JOIN leftover-pin parentDeliveryRef / wrapping TIE leftover-pin context / 独立 `{ context }` / 缺 context 退回 JOIN | **out of scope** |
| `04` 29-001 / 31-001 / 20-001 / 22-001-A / 21-001-A / 23-001-A / 28-001 / 17-001 / 16-001 / 15-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **envelope JOIN+context nested labels 信封 Domain** 半边。不把 001 标 ready。hop / persist / digest / extra refs 仍开。禁止独立 `{ context }` wrap。禁止独立 `{ labels }` wrap。禁止可选缺省退回 JOIN（缺 `context` 必须 `DELIVERY_INVALID`）。禁止发明 `DELIVERY_CONTEXT_INVALID` / `DELIVERY_LABEL_INVALID` / `DELIVERY_JOIN_INVALID`。禁止 leftover 钉 persist。禁止 leftover 钉 digest tag。禁止 leftover 钉 hopCount。禁止 leftover 钉 `operationRefs` / `resultResourceRefs` / `taskBoardRefs` 数组界。禁止 wrapping JOIN leftover-pin parentDeliveryRef。禁止 wrapping TIE leftover-pin context/labels。禁止 dual-required 两枚根 NEW 键。禁止调用 LINK / PARENT / TTL / TIE / kernel `validateExactRef`。禁止 `new Date`。禁止 `sha256Digest`。

JOIN 已收口十键，把 `context` 当 extra（FORBIDDEN 含 `context` / `labels`）。公共类型写必填 `context: DeliveryContext`；`labels` 可选。合同已写死 labels `最多 16 项且 key/value 各不超过 64/256 bytes`。本刀 leftover 钉 `context` 为信封必填键（sequential **一枚 NEW 根键**），nested 闭集恰好 `{ labels }`，labels leftover 钉该计数/字节界。`operationRefs` / `resultResourceRefs` / `taskBoardRefs` 仍 extra。`hopCount` / `persist` 仍 extra。本刀独立可观察：JOIN 合法十键对本刀非法。本刀合法十一键对 JOIN 非法。缺 `context` 不得退回 JOIN。缺 nested `labels` 必须 `DELIVERY_INVALID`。缺 `parentDeliveryRef` 必须 `DELIVERY_INVALID`，不得 wrapping JOIN leftover-pin context。TIE 合法五键对本刀非法。

## 1. 功能与目标

给 Delivery envelope 一条同步 Domain：closed 十一键 → 抽出 JOIN 十键，leftover 钉 nested `context.labels` 最多 16 项、key UTF-8 `1..64`、value UTF-8 `1..256`，冻结 JOIN 成功值 + `context` 或稳定错误。不算 digest，不派生 hop，不 persist。

### 1.1 leftover 钉

根闭集恰好十一键：JOIN 十键 + `context`。

LEGAL_CTX = LEGAL_JOIN + `context:{labels:{"lab.1":"val.1"}}`。LEGAL_JOIN 取自 `FX-ITEM-29-034` `legal-min`。

- **必须**调用 `validateDeliveryEnvelopeJoinV1`。只传 JOIN 十键。JOIN / LINK 错误原样返回。**禁止**把 `context` 放进喂给 JOIN 的对象
- **禁止**整包喂 JOIN。**禁止**独立 `{ context }`。**禁止**独立 `{ labels }`。**禁止**调用 `validateDeliveryEnvelopeLinkV1` / `validateDeliveryEnvelopeParentV1` / `validateDeliveryEnvelopeTtlV1` / `validateDeliverySnapshotTieV1` / `validateExactRef` / `sha256Digest` / `new Date`
- nested `context` 读取走空 forbidden 集 `Object.freeze([])`，不得把根 FORBIDDEN 套到嵌套 `labels`
- `context` leftover 钉闭集恰好 `{ labels }`。extra nested `operationRefs` / `resultResourceRefs` / `taskBoardRefs` / `fingerprint` / `persist` → `DELIVERY_INVALID`
- `labels` leftover 钉 object（非 Array），own enumerable string keys 最多 `16`。每 key UTF-8 `1..64`，无 NUL / unpaired surrogate。每 value UTF-8 `1..256`，无 NUL / unpaired surrogate。空 `labels:{}` 合法（0 项）。本刀本地检查。不算 digest
- extra including `hopCount` / `kind` / `body` / `injectedItems` / 顶层 `labels` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `DELIVERY_INVALID`
- JOIN 合法十键缺 `context` → 本刀 `DELIVERY_INVALID`
- 本刀合法十一键对 JOIN 非法
- 缺 `parentDeliveryRef` 不得 wrapping JOIN leftover-pin context
- TIE 合法五键对本刀非法
- 空 key / 超 16 项 / 超长 key/value / NUL / unpaired surrogate → `DELIVERY_INVALID`
- 不发明 `DELIVERY_CONTEXT_INVALID` / `DELIVERY_LABEL_INVALID` / `DELIVERY_JOIN_INVALID`
- **禁止** leftover 钉 persist / Date / digest tag / hopCount / extra refs 数组
- **禁止** wrapping JOIN leftover-pin parentDeliveryRef
- **禁止** wrapping TIE leftover-pin context/labels
- **禁止** dual-required。本刀只 NEW `context`

成功 `{ status:"ok", value:{ schemaVersion, deliveryRef, owner, source, recipient, correlationId, createdAt, expiresAt, replyTo, parentDeliveryRef, context } }`，前十键为 JOIN frozen 成功值。`context.labels` 递归 freeze。成功值不得含 `hopCount` / `persist` / `operationRefs`。

调用顺序：根十一键 → 抽出 JOIN 十键 → `validateDeliveryEnvelopeJoinV1` → nested `{ labels }` → labels 计数/字节。JOIN 失败不得再验 context。

### 1.2 非目标

hop 派生；persist；digest tag；抽出 LINK / PARENT / TTL；独立 `{ context }` wrap；缺 context 退回 JOIN；wrapping JOIN leftover-pin parentDeliveryRef；wrapping TIE leftover-pin context/labels；leftover 钉 operationRefs 数组；001 整页。

## 2. 必要背景与系统边界

公共类型已写死必填 `context: DeliveryContext`；`labels` 可选。JOIN FORBIDDEN 含 `context` / `labels`。合同已写 labels `最多 16 项且 key/value 各不超过 64/256 bytes`。架构 `classifyPath` 只认 `delivery/core/domain/`。JOIN 十键信封保持关闭。本刀不解 hop / persist / Date。不发 `DELIVERY_CONTEXT_INVALID`。

## 3. 架构位置与调用链

```text
validateDeliveryEnvelopeContextV1(LEGAL_CTX)
→ 根十一键
→ extract JOIN 十键
→ validateDeliveryEnvelopeJoinV1
→ nested context 闭集 { labels }
→ labels 最多 16；key 1..64；value 1..256
→ freeze JOIN value + context
   或 DELIVERY_INVALID / JOIN 原样码
```

无 public facade。无 Promise。无 Port。Owner：ITEM-29 Domain。上游：JOIN。下游：focused 测试。

### 3.1 只读 accepted source

`DeliveryEnvelopeBase.context`；001-JOIN；合同 labels 16/64/256；CTR-ITEM-29 `DELIVERY_INVALID`。禁止发明 `DELIVERY_CONTEXT_INVALID`。禁止占用 `FX-ITEM-29-001`～`035`。禁止调用 LINK / PARENT / TTL / TIE / kernel `validateExactRef`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-29-session-delivery/contract.md
docs/items/ITEM-29-session-delivery/behavior.md
docs/items/ITEM-29-session-delivery/README.md
docs/items/ITEM-29-session-delivery/work-orders/WO-ITEM-29-001.md
docs/items/ITEM-29-session-delivery/work-orders/WO-ITEM-29-001-JOIN.md
docs/items/ITEM-29-session-delivery/work-orders/WO-ITEM-29-001-TIE.md
docs/items/ITEM-29-session-delivery/work-orders/WO-ITEM-29-001-CTX.md
docs/items/ITEM-01-repository-governance/roadmap.md
GOAL.md
packages/sdk/src/delivery/core/domain/envelope-context.ts
packages/sdk/src/delivery/core/index.ts
packages/sdk/test/fixtures/item-29/envelope-context.v1.json
packages/sdk/test/item-29/p0/envelope-context.test.ts
```

禁止改 001-A / 001-B / ENDPOINT / CORE / ENVELOPE / SNAPSHOT / MUTATION / TIME / TTL / SEAL / SPAN / APPLY / CAS / TERM / REPLY / LINK / PARENT / JOIN / ATTEMPT / CLAIM / ACK / TIE 产品函数体。禁止占用 `FX-ITEM-29-001`～`035`。禁止把 29-001 / 31-001 / 20-001 / 22-001-A / 21-001-A / 23-001-A / 28-001 / 17-001 / 16-001 / 15-001 整页标 ready。数字字面不得下划线。禁止 import `session/domain` / `hooks/domain` / `skill/domain`。

禁止键：`hopCount` / `kind` / `body` / `injectedItems` / 顶层 `labels` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-29-037

**Surface：** `packages/sdk/src/delivery/core/domain/envelope-context.ts#validateDeliveryEnvelopeContextV1`。无 public export。

**输入 / 输出：** closed 十一键 → frozen JOIN 成功值 + `context:{labels}`。`labels` leftover 最多 16 项；key UTF-8 `1..64`；value UTF-8 `1..256`；无 NUL / unpaired surrogate。不算 digest。

**稳定错误：** `DELIVERY_INVALID` 及 JOIN 原样码。本切片不发 `DELIVERY_CONTEXT_INVALID` / `DELIVERY_LABEL_INVALID` / `DELIVERY_JOIN_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-29-036`。JOIN 回归。不要冻 001 整页。

**版本：** `1`。hop / persist / digest / leftover 钉 hopCount / leftover 钉 extra refs 数组 / wrapping JOIN leftover-pin parentDeliveryRef / wrapping TIE leftover-pin context / 独立 `{ context }` / 整包喂 JOIN / 缺 context 退回 JOIN / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。不派生 hop。

### BEH-ITEM-29-018

Given JOIN 合法十键 + `context.labels` identity，When `validateDeliveryEnvelopeContextV1`，Then frozen 十一键。Given 缺 `context` 或 extra `persist` / `hopCount` / nested `operationRefs`，Then `DELIVERY_INVALID`。Host command 增量=0。

## 7. 验收

`envelope-context.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-29-036",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | JOIN 十键 + `context.labels={"lab.1":"val.1"}` → `ok` |
| `extra-hop` | 根含 `hopCount` → `DELIVERY_INVALID` |
| `extra-hash` | 根含 `fingerprint` → `DELIVERY_INVALID` |
| `missing-context` | 无 `context`（JOIN 十键）→ `DELIVERY_INVALID` |
| `missing-parent` | 有 `context`、无 `parentDeliveryRef` → `DELIVERY_INVALID` |
| `extra-refs` | nested `operationRefs` → `DELIVERY_INVALID` |
| `extra-root` | 根含 `persist` → `DELIVERY_INVALID` |
| `extra-labels` | 根含顶层 `labels` → `DELIVERY_INVALID` |

另证：源码必须含 `validateDeliveryEnvelopeJoinV1`。源码不得含 `validateDeliveryEnvelopeLinkV1` / `validateDeliveryEnvelopeParentV1` / `validateDeliveryEnvelopeTtlV1` / `validateDeliverySnapshotTieV1` / `validateExactRef` / `DELIVERY_CONTEXT_INVALID` / `DELIVERY_LABEL_INVALID` / `sha256Digest` / `new Date`。JOIN 回归仍绿。JOIN 合法十键对本刀非法。本刀合法十一键对 JOIN 非法。TIE 合法五键对本刀非法。空 `labels:{}` / 超 16 项 / 空 key / 超长 / NUL / unpaired surrogate 在 focused TS 另证，不进 JSON。

```bash
node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-29/p0/envelope-context.test.ts \
  packages/sdk/test/item-29/p0/envelope-join.test.ts \
  --maxWorkers=1 --fileParallelism=false
node scripts/check-architecture.mjs --verify-only
node scripts/check-docs.mjs
```

## 8. 失败与恢复

需要 leftover 钉 hopCount / leftover 钉 persist / leftover 钉 digest / wrapping JOIN leftover-pin parentDeliveryRef / wrapping TIE leftover-pin context / 调用 LINK / JOIN 产品整包 / 独立 `{ context }` wrap / 缺 context 退回 JOIN / 把 001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

JOIN accepted → 冻结 CTR-ITEM-29-037 → 实现 Domain leftover-pin → 回归 focused 两遍 → implementation Blocker/P1=0 → `ready/done/accepted`。
