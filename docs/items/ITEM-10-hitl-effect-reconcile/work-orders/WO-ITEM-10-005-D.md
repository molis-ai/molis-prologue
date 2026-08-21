# WO-ITEM-10-005-D PendingResponseReceipt 核心信封 Domain（无 Clock / 无 fingerprint / 无 facade）

> 本页是 ACT-ITEM-10-005 的 **005-D** 唯一开工入口。实现者只读本页、CTR-ITEM-10-059、公共类型 `PendingResponseReceipt` 五 leftover 必填键、已验收 [`001`](./WO-ITEM-10-001.md) / [`004-D`](./WO-ITEM-10-004-D.md) / [`005-A`](./WO-ITEM-10-005-A.md) / [`005-C`](./WO-ITEM-10-005-C.md) 兄弟。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ ref, pendingRef, responseRevision, outcome, operationRef }`。**不是** 001 decoder 再包一层。**不是** 005-A snapshot wrap。**不是** 004-D persist wrap。**不是** leftover 钉 `fingerprint` identity。**不是** leftover 钉 `respondedAt`（ISO+Date 规则属于 `expiresAt`）。**不是** leftover 钉 `responseRevision === ref.revision`。**不是** classify 微 WO。**不是** public facade。**不是** Clock。**不是** persist。**不得把 10-005 / 10-004 / 10-002 / 15-001 / 08-005 整页标 ready。** 不得改 001 / 004-D / 005-A / 005-C 产品函数体。不得占用 `FX-ITEM-10-001`～`035`。字母名是 **`D`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-10` / `ACT-ITEM-10-005` 切片 `10-005-D` / `CTR-ITEM-10-059` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 13/13 + 005-C 5/5；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Domain `validatePendingResponseReceiptCoreV1`。**不覆盖** facade / Clock / persist / fingerprint / 10-005 整页 |
| 已完成前置 | `WO-ITEM-10-005-C` `done/accepted`。本刀 **禁止** 调用 001 decoder / 004-D persist / 005-A projector / 005-C recovery。**必须**调用 ITEM-06 `validateExactRef` |
| 直接后继 | leftover respondedAt 已由 [`WO-ITEM-10-005-TIME`](./WO-ITEM-10-005-TIME.md) `done/accepted` 领取。leftover public facade / Clock / persist / fingerprint digest 仍开。001 整页已验收。10-005 整页仍 blocked。不得把 10-005 / 10-004 / 10-002 / 15-001 标 ready |
| 迁移分类 | `适配复用` ExactRef leftover 走已验收 `validateExactRef` + revision leftover + 三字面 leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 五键 `{ ref, pendingRef, responseRevision, outcome, operationRef }` leftover | **closed**（本刀 leftover 钉） |
| `02` fingerprint digest / respondedAt Date / facade / Clock / persist | **out of scope** |
| `03` 001 decoder wrap / 004-D persist wrap / 005-A snapshot wrap | **out of scope** |
| `04` 10-005 / 10-004 / 10-002 / 15-001 整页 | **out of scope** |

本页关闭 10-005 leftover 的 **PendingResponseReceipt 核心信封 Domain** 半边。不把 10-005 标 ready。facade / Clock / persist / digest 仍开。禁止独立 `{ outcome }` wrap。禁止发明 `PENDING_RECEIPT_INVALID`。禁止 `new Date`。禁止 leftover 钉 `fingerprint`。禁止 leftover 钉 `respondedAt`。禁止发明 `responseRevision === ref.revision`。禁止另建 classify。禁止缺 `operationRef` 退回 001。

001 已收口 Pending record decoder。004-D 明文不写 `PendingResponseReceipt`。005-A 明文 public `respondPending` / receipt / Clock out of scope。公共类型必填键含 `fingerprint` / `respondedAt`；本刀 leftover 钉其中五键，那两键 extra。本刀独立可观察：001 合法 Pending record 对本刀非法。004-D 合法 persist 命令对本刀非法。005-A 合法 snapshot 对本刀非法。本刀合法五键对那三份非法。

## 1. 功能与目标

给 Pending response receipt 一条同步 Domain：closed 五键 → leftover 钉三枚 ExactRef、`responseRevision`、三字面 `outcome`，冻结五键或稳定错误。不 persist，不算 digest，不解析 Date，不跑 facade。

### 1.1 leftover 钉

根闭集恰好五键：`ref`、`pendingRef`、`responseRevision`、`outcome`、`operationRef`。

优先级：根信封 → leftover 钉三枚 ExactRef → leftover 钉 `responseRevision` → leftover 钉 `outcome` 三字面。

- **必须**调用 `validateExactRef`。`ref` 期望 `"pending-response-receipt"`；`pendingRef` 期望 `"pending"`；`operationRef` 期望 `"operation"`。`validateExactRef` 抛 `ADMIN_INPUT_INVALID` 时映射 `PENDING_INVALID`，**不得**把 `ADMIN_INPUT_INVALID` 漏出本刀
- 嵌套 ExactRef 不得把根 FORBIDDEN 套到嵌套 `*.kind`
- **禁止**调用 `projectPendingSnapshotV1` / `getPendingRecoveryViewV1` / `getPendingSnapshotV1` / persist-pending-respond 产品 / `decodePendingRecordV1`
- **禁止**独立闭集 `{ outcome }`（classify 微 WO）
- `responseRevision` leftover 钉整数 `1..2147483647` 非 `-0`。`Number.isInteger` 且 `Number.isSafeInteger`。字符串 `"1"` 非法。**不**要求等于 `ref.revision`
- `outcome` leftover 钉三字面 `accepted|rejected|deferred`。未知字面（含 `later`）→ `PENDING_INVALID`。**不**另建 classify
- extra-key including `decision` / `effectRef` / `respondedAt` / `fingerprint` / `grantRef` / `denialRef` / `adjustedEffectRef` / `persist` / `callback` / `execute` / `grant` / `path` → `PENDING_INVALID`，子 Domain=0
- 001 合法 Pending record 作为根 → 本刀 `PENDING_INVALID`
- 005-A / 005-C 合法 snapshot 作为根 → 本刀 `PENDING_INVALID`
- 本刀合法五键对 001 decoder 非法
- 不发明 `PENDING_RECEIPT_INVALID` / `PENDING_OUTCOME_INVALID` / `HOOK_SNAPSHOT_INVALID`
- **禁止** leftover 钉 persist / Date / fingerprint digest / `respondedAt` / `responseRevision === ref.revision` / `decision` 四字面
- **禁止**调用 `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `hooks/domain` / `subagent/domain` / `skill/domain` / `delivery/domain` / `checkpoint/domain`

缺必填 → `PENDING_INVALID`。

成功 `{ status:"ok", value:{ ref, pendingRef, responseRevision, outcome, operationRef } }`。成功值不得含 `fingerprint` / `respondedAt` / `decision`。

### 1.2 非目标

public facade；Clock；persist；fingerprint digest；respondedAt Date；001 decoder wrap；004-D persist wrap；005-A snapshot wrap；10-005 整页。

## 2. 必要背景与系统边界

CTR-ITEM-10-002 写死 `respondPending` 返回 `PendingResponseReceipt`。合同「所有 revision integer `1..2147483647` 且拒绝 `-0`」。`ExactRef` value 校验只调用 `validateExactRef`。架构 `classifyPath` 只认 `agent/domain/`。

## 3. 架构位置与调用链

```text
validatePendingResponseReceiptCoreV1({ ref, pendingRef, responseRevision, outcome, operationRef })
→ 根五键
→ validateExactRef pending-response-receipt / pending / operation
→ integer responseRevision 1..2147483647 非 -0
→ outcome 三字面
→ freeze 或 PENDING_INVALID
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`PendingResponseReceipt`；ITEM-06 `validateExactRef`；CTR-ITEM-10 `PENDING_INVALID`。禁止发明 `PENDING_RECEIPT_INVALID`。禁止占用 `FX-ITEM-10-001`～`035`。禁止调用 001 / 004-D / 005-A / 005-C 产品。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-10-hitl-effect-reconcile/contract.md
docs/items/ITEM-10-hitl-effect-reconcile/behavior.md
docs/items/ITEM-10-hitl-effect-reconcile/README.md
docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-005.md
docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-005-C.md
docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-005-D.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/agent/domain/pending-response-receipt.ts
packages/sdk/test/fixtures/item-10/pending-response-receipt.v1.json
packages/sdk/test/item-10/p0/pending-response-receipt.test.ts
```

禁止改 001 / 004-D / 005-A / 005-C 产品函数体。禁止占用 `FX-ITEM-10-001`～`035`。禁止把 10-005 / 10-004 / 10-002 / 15-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 ready 一句。禁止改 ITEM-15 SNAP 产品或文档。

禁止键：`decision` / `effectRef` / `respondedAt` / `fingerprint` / `grantRef` / `denialRef` / `adjustedEffectRef` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-10-059

**Surface：** `packages/sdk/src/agent/domain/pending-response-receipt.ts#validatePendingResponseReceiptCoreV1`。无 public export。

**输入 / 输出：** closed 五键 → frozen `{ ref, pendingRef, responseRevision, outcome, operationRef }`。

**稳定错误：** `PENDING_INVALID`。本切片不发 `PENDING_RECEIPT_INVALID` / `ADMIN_INPUT_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-10-036`。005-C 回归。不要冻 10-005 整页。

**版本：** `1`。facade / Clock / persist / leftover 钉 digest / leftover 钉 `respondedAt` / leftover 钉 `responseRevision === ref.revision` / 独立 `{ outcome }` / 标 10-005 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。

## 7. 验收

`pending-response-receipt.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-10-036",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | 五键 + `ref.kind="pending-response-receipt"` `id="pending-response-receipt-1"` `outcome="accepted"` `responseRevision=1` → `ok` |
| `extra-hash` | 根含 `fingerprint` → `PENDING_INVALID` |
| `extra-time` | 根含 `respondedAt` → `PENDING_INVALID` |
| `missing-outcome` | 无 `outcome` → `PENDING_INVALID` |
| `missing-operation` | 无 `operationRef` → `PENDING_INVALID` |
| `wrong-kind` | `ref.kind="pending"` → `PENDING_INVALID` |
| `extra-root` | 根含 `persist` → `PENDING_INVALID` |
| `unknown-outcome` | `outcome="later"` → `PENDING_INVALID` |

另证：源码必须含 `validateExactRef`。源码不得含 `projectPendingSnapshotV1` / `getPendingRecoveryViewV1` / `PENDING_RECEIPT_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `hooks/domain` / `subagent/domain`。005-C 回归仍绿。001 合法 Pending record 对本刀非法。本刀合法五键对 001 非法。`responseRevision=-0` 在 focused TS 另证。`responseRevision=2` 且 `ref.revision=1` 另证合法。`ADMIN_INPUT_INVALID` 不得出现在本刀错误码。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-10/p0/pending-response-receipt.test.ts packages/sdk/test/item-10/p0/get-pending-recovery-view.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/agent/domain/pending-response-receipt.ts packages/sdk/test/item-10/p0/pending-response-receipt.test.ts
git diff --check -- packages/sdk/src/agent/domain/pending-response-receipt.ts packages/sdk/test/fixtures/item-10/pending-response-receipt.v1.json packages/sdk/test/item-10/p0/pending-response-receipt.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 `validateExactRef`；不 persist / digest / Date / facade；不发明 `PENDING_RECEIPT_INVALID`；不泄漏 `ADMIN_INPUT_INVALID`；不调用 001 / 004-D / 005-A / 005-C 产品；`responseRevision=1` 合法
- [x] legal-min 合法；extra hash/time/root；missing-outcome / missing-operation / wrong-kind / unknown-outcome 为 `PENDING_INVALID`
- [x] 不改 001 / 004-D / 005-A / 005-C 产品；10-005 / 10-004 / 10-002 / 15-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 facade / Clock / persist / leftover 钉 digest / leftover 钉 `respondedAt` / leftover 钉 `responseRevision === ref.revision` / 抽出 001 / 把 10-005 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。10-005 整页保持 blocked。
