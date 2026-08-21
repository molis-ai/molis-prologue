# WO-ITEM-10-005-TIME PendingResponseReceipt respondedAt 信封 Domain（抽出 005-D / 无 Date / 无 fingerprint）

> 本页是 ACT-ITEM-10-005 的 **005-TIME** 唯一开工入口。实现者只读本页、CTR-ITEM-10-060、公共类型 `PendingResponseReceipt` 的 005-D 五键 + `respondedAt`、已验收 [`005-D`](./WO-ITEM-10-005-D.md)、16-001-TIME / 18-001-STAMP / 19-001-STAMP 时间串 leftover 纪律。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ ref, pendingRef, responseRevision, outcome, operationRef, respondedAt }` → **必须抽出** 005-D 五键。**不是** 005-D 再包一层 outcome。**不是** leftover 钉 `fingerprint` identity。**不是** Date 解析器。**不是** Clock。**不是** persist。**不是** classify 微 WO。**不是** public facade。**不得把 10-005 / 10-004 / 10-002 / 15-001 / 08-005 整页标 ready。** 不得改 001 / 004-D / 005-A / 005-C / 005-D 产品函数体。不得占用 `FX-ITEM-10-001`～`036`。字母名是 **`TIME`**。路径 `WO-ITEM-10-005-TIME` 与 ITEM-16 / ITEM-18 / ITEM-19 TIME 不同。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-10` / `ACT-ITEM-10-005` 切片 `10-005-TIME` / `CTR-ITEM-10-060` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + 005-D 13/13；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Domain `validatePendingResponseReceiptTimedV1`。**不覆盖** Date / fingerprint / persist / Clock / facade / 10-005 整页 |
| 已完成前置 | `WO-ITEM-10-005-D` `done/accepted`。本刀必须调用 005-D。不得把 `respondedAt` 喂给 005-D。**禁止**调用 001 decoder / 004-D persist / 005-A projector / 005-C recovery / kernel `validateExactRef` |
| 直接后继 | leftover fingerprint digest / public facade / Clock / persist 仍开。10-005 整页仍 blocked。不得把 10-005 / 10-004 / 10-002 / 15-001 标 ready |
| 迁移分类 | `适配复用` 005-D + identity leftover（16-TIME / 18-STAMP / 19-STAMP 时间串纪律）；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 六键 005-D 五键 + `respondedAt` leftover | **closed**（本刀 leftover 钉） |
| `02` fingerprint digest / Date / facade / Clock / persist | **out of scope** |
| `03` 001 decoder wrap / 004-D persist wrap / 005-A snapshot wrap | **out of scope** |
| `04` 10-005 / 10-004 / 10-002 / 15-001 整页 | **out of scope** |

本页关闭 10-005 leftover 的 **PendingResponseReceipt respondedAt 信封 Domain** 半边。不把 10-005 标 ready。facade / Clock / persist / digest 仍开。禁止独立 `{ respondedAt }` wrap。禁止发明 `PENDING_RECEIPT_INVALID` / `PENDING_TIME_INVALID`。禁止 `new Date`。禁止 leftover 钉 `fingerprint`。禁止抽出 001 / 005-A。禁止缺 `respondedAt` 退回 005-D。禁止把 005-D 整包喂（005-D FORBIDDEN 含 `respondedAt`）。禁止调用 kernel `validateExactRef`。

005-D 已收口五键，把 `respondedAt` 当 extra。公共类型写必填 `respondedAt: string`。本刀 leftover 钉 identity，不解 ISO/Date。`fingerprint` extra。本刀独立可观察：005-D 合法五键对本刀非法。本刀合法六键对 005-D 非法。缺 `respondedAt` 不得退回 005-D。001 合法 Pending record 对本刀非法。

## 1. 功能与目标

给 Pending response receipt 一条同步 Domain：closed 六键 → 抽出 005-D 五键，leftover 钉 `respondedAt` identity，冻结 005-D 成功值 + `respondedAt` 或稳定错误。不 persist，不算 digest，不解 Date，不跑 facade，不读 Clock。

### 1.1 leftover 钉

根闭集恰好六键：`ref`、`pendingRef`、`responseRevision`、`outcome`、`operationRef`、`respondedAt`。

优先级：根信封 → 抽出 005-D 五键 → leftover 钉 `respondedAt` identity。

- **必须**调用 `validatePendingResponseReceiptCoreV1`。只传 005-D 五键。005-D 错误原样返回。**禁止**把 `respondedAt` 放进喂给 005-D 的对象
- **禁止**把同一根对象整包喂给 005-D
- **禁止**独立闭集 `{ respondedAt }`。**禁止**独立 005-D 五键 wrap（005-D 已验收）
- **禁止**调用 `validateExactRef` / `projectPendingSnapshotV1` / `getPendingRecoveryViewV1` / `getPendingSnapshotV1` / persist-pending-respond 产品 / `decodePendingRecordV1` / `sha256Digest`
- `respondedAt` leftover 钉 identity：非空 string，UTF-8 `1..256`，无 NUL，无 unpaired surrogate。**不**发明 ExactRef 正则。**不**解析 Date / ISO。测试可用 `"responded.1"`
- extra-key including `decision` / `effectRef` / `fingerprint` / `grantRef` / `denialRef` / `adjustedEffectRef` / `persist` / `callback` / `execute` / `grant` / `path` → `PENDING_INVALID`，子 Domain=0
- 005-D 合法五键缺 `respondedAt` → 本刀 `PENDING_INVALID`（005-D 会接受）
- 本刀合法六键对 005-D 非法（005-D extra `respondedAt`）
- 001 合法 Pending record 出现在根 → 本刀 `PENDING_INVALID`
- 不发明 `PENDING_RECEIPT_INVALID` / `PENDING_TIME_INVALID` / `PENDING_OUTCOME_INVALID` / `ADMIN_INPUT_INVALID`。005-D 错误原样
- **禁止** leftover 钉 persist / Date / fingerprint digest / Clock / facade
- **禁止**调用 `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `hooks/domain` / `subagent/domain` / `skill/domain` / `delivery/domain` / `checkpoint/domain` / `memory/domain` / `character/domain`

缺必填 → `PENDING_INVALID`。

成功 `{ status:"ok", value:{ ref, pendingRef, responseRevision, outcome, operationRef, respondedAt } }`，其中前五键为 005-D frozen 成功值，`respondedAt` leftover identity。成功值不得含 `fingerprint` / `decision`。

### 1.2 非目标

Date 解析；fingerprint digest；Clock；public facade；persist；独立 `{ respondedAt }` wrap；抽出 001 / 005-A；10-005 整页。

## 2. 必要背景与系统边界

公共类型已写死 `respondedAt: string`。005-D FORBIDDEN 含 `respondedAt`。`fingerprint` 是 digest。架构 `classifyPath` 只认 `agent/domain/`。路径 `WO-ITEM-10-005-TIME` ≠ ITEM-16 / ITEM-18 / ITEM-19 TIME。005-D 自身 leftover 钉 `respondedAt` 仍是 breaking；本刀是后继 widen，不改 005-D 闭集。

## 3. 架构位置与调用链

```text
validatePendingResponseReceiptTimedV1({ ref, pendingRef, responseRevision, outcome, operationRef, respondedAt })
→ 根六键
→ extract 005-D 五键
→ validatePendingResponseReceiptCoreV1
→ respondedAt identity UTF-8 1..256
→ freeze 005-D value + respondedAt
   或 PENDING_INVALID / 005-D 原样码
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`PendingResponseReceipt.respondedAt`；005-D；16-TIME / 18-STAMP / 19-STAMP identity 纪律；CTR-ITEM-10 `PENDING_INVALID`。禁止发明 `PENDING_RECEIPT_INVALID` / `PENDING_TIME_INVALID`。禁止占用 `FX-ITEM-10-001`～`036`。禁止调用 001 / 004-D / 005-A / 005-C / kernel `validateExactRef`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-10-hitl-effect-reconcile/contract.md
docs/items/ITEM-10-hitl-effect-reconcile/behavior.md
docs/items/ITEM-10-hitl-effect-reconcile/README.md
docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-005.md
docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-005-D.md
docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-005-TIME.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/agent/domain/pending-response-receipt-timed.ts
packages/sdk/test/fixtures/item-10/pending-response-receipt-timed.v1.json
packages/sdk/test/item-10/p0/pending-response-receipt-timed.test.ts
```

禁止改 001 / 004-D / 005-A / 005-C / 005-D 产品函数体。禁止占用 `FX-ITEM-10-001`～`036`。禁止把 10-005 / 10-004 / 10-002 / 15-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 ready 一句。禁止改 ITEM-19 STAMP 产品或文档。

禁止键：`decision` / `effectRef` / `fingerprint` / `grantRef` / `denialRef` / `adjustedEffectRef` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-10-060

**Surface：** `packages/sdk/src/agent/domain/pending-response-receipt-timed.ts#validatePendingResponseReceiptTimedV1`。无 public export。

**输入 / 输出：** closed 六键 → frozen `{ ref, pendingRef, responseRevision, outcome, operationRef, respondedAt }`。前五键为 005-D frozen 成功值。`respondedAt` leftover identity。

**稳定错误：** `PENDING_INVALID`。本切片不发 `PENDING_RECEIPT_INVALID` / `PENDING_TIME_INVALID` / `ADMIN_INPUT_INVALID`。005-D 错误原样。

**Mock / 消费方：** focused `FX-ITEM-10-037`。005-D 回归。不要冻 10-005 整页。

**版本：** `1`。Date / facade / Clock / persist / leftover 钉 digest / 独立 `{ respondedAt }` / 整包喂 005-D / 缺 respondedAt 退回 005-D / 抽出 001 / 标 10-005 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。不解 Date。

## 7. 验收

`pending-response-receipt-timed.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-10-037",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | 005-D 五键 + `respondedAt="responded.1"` → `ok` |
| `extra-hash` | 根含 `fingerprint` → `PENDING_INVALID` |
| `extra-decision` | 根含 `decision` → `PENDING_INVALID` |
| `missing-responded` | 无 `respondedAt` → `PENDING_INVALID` |
| `missing-outcome` | 无 `outcome` → `PENDING_INVALID` |
| `empty-responded` | `respondedAt=""` → `PENDING_INVALID` |
| `extra-root` | 根含 `persist` → `PENDING_INVALID` |
| `unknown-outcome` | `outcome="later"` → `PENDING_INVALID` |

另证：源码必须含 `validatePendingResponseReceiptCoreV1`。源码不得含 `validateExactRef` / `projectPendingSnapshotV1` / `getPendingRecoveryViewV1` / `PENDING_RECEIPT_INVALID` / `PENDING_TIME_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `hooks/domain` / `subagent/domain`。005-D 回归仍绿。005-D 合法五键对本刀非法。本刀合法六键对 005-D 非法。`responseRevision=-0` 若出现在六键根则 `PENDING_INVALID`（005-D 原样或本刀根失败皆可，不得漏出 `ADMIN_INPUT_INVALID`）。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-10/p0/pending-response-receipt-timed.test.ts packages/sdk/test/item-10/p0/pending-response-receipt.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/agent/domain/pending-response-receipt-timed.ts packages/sdk/test/item-10/p0/pending-response-receipt-timed.test.ts
git diff --check -- packages/sdk/src/agent/domain/pending-response-receipt-timed.ts packages/sdk/test/fixtures/item-10/pending-response-receipt-timed.v1.json packages/sdk/test/item-10/p0/pending-response-receipt-timed.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 005-D；抽出五键，不整包喂；不 persist / digest / Date / facade / Clock；不发明 `PENDING_RECEIPT_INVALID` / `PENDING_TIME_INVALID`；缺 respondedAt 不得退回 005-D；不调用 001 / 004-D / 005-A / 005-C / kernel `validateExactRef`
- [x] legal-min 合法；extra hash/decision/root；missing-responded / missing-outcome / empty-responded / unknown-outcome 为 `PENDING_INVALID`
- [x] 不改 005-D / 001 / 004-D / 005-A / 005-C 产品；10-005 / 10-004 / 10-002 / 15-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 Date 解析 / leftover 钉 digest / 缺 respondedAt 退回 005-D / 抽出 001 / 把 10-005 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。10-005 整页保持 blocked。
