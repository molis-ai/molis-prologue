# WO-ITEM-10-005 技术任务书

> 本页是 ACT-ITEM-10-005 **父页**剩余 PendingResponseReceipt persist 的唯一开工入口。**不得**新建 `005-E`。实现者只读本页 §0.7、CTR-ITEM-10-067、已验收 005-D / 005-TIME、004-C persist 姿势。不得把 12-005 / 04-011 / 10-003-A / 15-001 整页标 ready。不得 public facade。不得 `Date`。不得占用 `FX-ITEM-10-002` / `FX-ITEM-10-003` / `FX-ITEM-10-039`。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-10` / `ACT-ITEM-10-005` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |

## 当前结论

005-A/B/C 已交付 snapshot / recovery view。005-D / TIME 已交付 receipt 六键 Domain。004-D 明文不写 `PendingResponseReceipt`。本页 leftover 剩余唯一产品已交付 **Application `persistPendingResponseReceiptV1` + `getPendingResponseReceiptV1`**：必须调用 shipped `validatePendingResponseReceiptTimedV1`，再 CAS 独立 Atomic kind。Clock / public facade / fingerprint digest **out of scope**。

独立切片保持 `done/accepted`。禁止 `005-E`。不得借本页标完整 respond public ready。

## leftover（005 剩余唯一产品，已交付）

**已关闭：** 005-A snapshot get；005-B/C recovery view；005-D 五键 Domain；005-TIME `respondedAt` 信封。

**本轮明确不另冻：**

- **public `respondPending` / facade**：out of scope。
- **Clock / `new Date` / ISO parser**：`respondedAt` 已是 identity 字面。
- **fingerprint digest**：005-D/TIME extra。本页不得发明。
- **004-D persist wrap**：004-D 不写 receipt。本页新 kind，不改 004-D 产品。
- **005-E 字母页**：禁止。

### 0.7 剩余产品（本页 `ready/ready` 唯一 allowlist）

```text
persistPendingResponseReceiptV1({ store, owner, receipt, idempotencyKey })
→ validatePendingResponseReceiptTimedV1(receipt)  必须调用 shipped
→ CAS kind="pending-response-receipt" id=receipt.ref.id
   codecId="pending-response-receipt-v1"
   envelope { schemaVersion:1, owner, receipt, lastCommand:{ idempotencyKey } }
→ 同 key 同 receipt replay 写 0
→ 同 key 异 receipt → IDEMPOTENCY_CONFLICT
→ 异 key 已有行 → PENDING_ALREADY_EXISTS

getPendingResponseReceiptV1({ store, owner, receiptRef })
→ exact ref get；无行 / revision 对不上 → PENDING_NOT_FOUND
```

extra `origin`/`path`/`fetch`/`fingerprint`/`Date`/`execute` 非法 → `PENDING_INVALID` persist=0。TIME Domain 错误原样 `PENDING_INVALID`。architecture：application 只 import 同域 domain/application/ports/kernel。无 `Date`。CAS fingerprint 只走 `computeAtomicCommitFingerprint`。

**CTR-ITEM-10-067。** fixture `FX-ITEM-10-042`。不得占用 `FX-ITEM-10-002` / `003` / `039`。

允许修改：

```text
packages/sdk/src/agent/application/persist-pending-response-receipt.ts
packages/sdk/test/fixtures/item-10/pending-response-receipt-ledger.v1.json
packages/sdk/test/item-10/p0/persist-pending-response-receipt.test.ts
docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-005.md
docs/items/ITEM-10-hitl-effect-reconcile/contract.md
docs/items/ITEM-10-hitl-effect-reconcile/behavior.md
docs/items/ITEM-10-hitl-effect-reconcile/README.md
docs/items/ITEM-10-hitl-effect-reconcile/plan.md
```

禁止改 005-D/TIME 产品、004-C/D 产品、public facade。不得新建 `005-E`。

## 1. 功能与目标

respond/get/reconcile public facade + safe projections

> 候选描述。本 leftover 只冻 receipt persist + exact-ref get 半边。public facade 仍 out of scope。

## 2. 必要背景与系统边界

005-TIME 已能校验六键 receipt。004-D 只 persist ordinary respond，不写 receipt 行。本页补 durable receipt，供后继 facade 只凭 exact ref 读回。不读 Clock。不发明 digest。

## 3. 架构位置与调用链

见 §0.7。

## 4. 技术逻辑

见 §0.7。测试必须调用 shipped `validatePendingResponseReceiptTimedV1`。005-D / TIME 回归绿。SOURCE 含该函数名。

## 5. Contract

本 leftover 冻结 CTR-ITEM-10-067。public facade / Clock / fingerprint 不得由执行者补猜。

## 6. 行为与边界

覆盖：合法六键 persist；extra fingerprint persist=0；缺 respondedAt persist=0；同 key replay 写 0。N/A：secret。无 `Date`。

## 7. 验收

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-10/p0/persist-pending-response-receipt.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-10/p0/pending-response-receipt.test.ts packages/sdk/test/item-10/p0/pending-response-receipt-timed.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --noEmitOnError --target ES2024 --lib ES2024,DOM --module NodeNext --moduleResolution NodeNext --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --forceConsistentCasingInFileNames --resolveJsonModule --skipLibCheck false --types node,vitest/globals packages/sdk/src/agent/application/persist-pending-response-receipt.ts packages/sdk/test/item-10/p0/persist-pending-response-receipt.test.ts
node scripts/check-architecture.mjs --verify-only
```

DoD：TIME 校验后再 CAS；fingerprint persist=0；无 `005-E`；无 `FX-ITEM-10-002`。

## 8. 失败与恢复

- 越出 §0.7 的 public facade / Clock / `005-E` 属于越界。
- 不得借本页把 12-005 / 04-011 / 10-003-A 标 ready。

## 9. 开工顺序

1. 只实现 §0.7 allowlist。
2. focused `FX-ITEM-10-042` + 005-D/TIME 回归 + isolated tsc 0 + `ARCHITECTURE_VALID`。
3. 不得新建 `005-E`。
