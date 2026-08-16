# WO-ITEM-29-001-B Delivery state transition domain（边表 × kind，无 journal）

> 本页是 ACT-ITEM-29-001 的 **001-B** 唯一开工入口。实现者只读本页、CTR-ITEM-29-015、以及合同「状态与种类约束」边表。不得从 001 整页 fingerprint/hop、001-A envelope body、004 journal/transport 或 013 Session inject persist 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-29` / `ACT-ITEM-29-001` 切片 `29-001-B` / `CTR-ITEM-29-015` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | 纯 Domain `classifyDeliveryTransitionV1`：闭集边表 × kind occupancy。**不覆盖** hop、TTL、fingerprint、journal、inject receipt |
| 已完成前置 | 无产品代码前置。只读合同边表与 CTR-ITEM-29-004 的 `DELIVERY_TRANSITION_INVALID`。不调用 001-A |
| 直接后继 | 001 整页 / hop / journal 仍 blocked。不得把 29-001 / 10-002 / 08-004 / 21-001-A 标 ready |
| 迁移分类 | `全新实现` 边分类；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 合同「状态与种类约束」边表 | **closed** |
| `02` 001 整页 fingerprint / ExactRef / hop / TTL | **out of scope** |
| `03` inject_items Session injection receipt | **out of scope**（服务层事实，不进本刀） |
| `04` 10-002 / 08-004 / 29-001 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 9/9；001-A 回归 9/9；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。001 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 hop / journal / inject receipt / fingerprint。不得把 001 / 10-002 / 08-004 整页标 ready。`inject_items` 的 `dispatching → delivered` 不接收 receipt 字段。

## 1. 功能与目标

给 Delivery 一条同步 Domain 分类：closed `{ from, to, kind }` → 冻结边或稳定错误。不读 journal，不算 digest，不读 Date。

`from` / `to` ∈ `queued|dispatching|delivered|accepted|rejected|responded|expired|cancelled|reconciliation_required`。

`kind` ∈ `notify|request|response|handoff|status|cancel_request|inject_items`。

骨架边仅这 15 条：

1. `queued → dispatching`
2. `queued → cancelled`
3. `queued → expired`
4. `dispatching → delivered`
5. `dispatching → rejected`
6. `dispatching → cancelled`
7. `dispatching → reconciliation_required`
8. `delivered → accepted`
9. `delivered → rejected`
10. `delivered → cancelled`
11. `delivered → expired`
12. `accepted → responded`
13. `accepted → rejected`
14. `accepted → cancelled`
15. `accepted → expired`

kind occupancy（合同原文）：

- `accepted` / `responded` 只允许 `request|handoff`。`from` 或 `to` 落在这两态时，`kind` 必须是二者之一。
- 因此 `delivered → accepted` 与 `accepted → responded` 只对 `request|handoff` 成功。
- `notify|status|response|cancel_request|inject_items` 在 `delivered` 为业务终态：不能 accept/respond；`delivered → rejected|cancelled|expired` 仍合法。

终态 `rejected|responded|expired|cancelled|reconciliation_required` 无出边。同态、表外边一律非法。

`inject_items` 的 `dispatching → delivered` 在本刀是合法 Domain 边。exact Session injection receipt 是否 durable 归 001/013 服务层，本刀不接收 receipt 字段、不发明 `injectionReceiptDurable`。

### 1.1 非目标

ExactRef / OwnerScope；hop / lineage / TTL / Clock；canonical fingerprint；journal / CAS / lease；SessionInjectionPort；001-A body/inject 形状；public facade。

## 2. 必要背景与系统边界

合同「状态与种类约束」已写死 4 行骨架、request/handoff 才能 accept/respond、以及四终态。CTR-ITEM-29-004 已命名 `DELIVERY_TRANSITION_INVALID`。001-A 的 `DELIVERY_INVALID` 只用于本刀的 decode（缺字段 / extra-key / 未知态 / 未知 kind），不把 envelope body 再 decode 一遍。

## 3. 架构位置与调用链

```text
classifyDeliveryTransitionV1({ from, to, kind })
→ decode 闭集
→ occupancy
→ 15 边表
→ frozen { from, to, kind } 或稳定错误
```

无 I/O、无 Promise、无 `Date`。不 import `envelope-shape`。

### 3.1 只读 accepted source

合同「状态与种类约束」；CTR-ITEM-29-004 的 `DELIVERY_TRANSITION_INVALID`；001-A 已用的 `DELIVERY_INVALID` 作 decode。禁止发明 `DELIVERY_KIND_STATE_MISMATCH`。禁止占用 `FX-ITEM-29-001`～`008` / `013` / `014`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-29-session-delivery/contract.md
docs/items/ITEM-29-session-delivery/behavior.md
docs/items/ITEM-29-session-delivery/README.md
docs/items/ITEM-29-session-delivery/work-orders/WO-ITEM-29-001.md
docs/items/ITEM-29-session-delivery/work-orders/WO-ITEM-29-001-A.md
docs/items/ITEM-29-session-delivery/work-orders/WO-ITEM-29-001-B.md
packages/sdk/src/delivery/domain/state-transition.ts
packages/sdk/test/fixtures/item-29/state-transition.v1.json
packages/sdk/test/item-29/p0/state-transition.test.ts
```

禁止改 001 / 004 / 013 页首为 ready；禁止改 08/10/12/13 产品文件。

root 闭集：`from`、`to`、`kind`。

decode 失败（extra-key / 缺字段 / 未知态 / 未知 kind / 禁止键 `fingerprint` / `hopCount` / `createdAt` / `expiresAt` / `owner` / `callback` / `execute` / `grant`）→ `DELIVERY_INVALID`。

decode 成功但 occupancy 失败或表外边（含同态、终态出边、`notify` 族 `delivered → accepted`）→ `DELIVERY_TRANSITION_INVALID`。

成功 `{ status:"ok", value:{ from, to, kind } }`，递归 freeze。

## 5. Contract

### CTR-ITEM-29-015

**Surface：** `packages/sdk/src/delivery/domain/state-transition.ts#classifyDeliveryTransitionV1`。无 public export。

**输入 / 输出：** closed `{ from, to, kind }` → frozen `{ from, to, kind }` 或 `{ status:"error", code }`。

**稳定错误：** `DELIVERY_INVALID`（decode）、`DELIVERY_TRANSITION_INVALID`（边 / occupancy）。本切片不发 `DELIVERY_HOP_LIMIT_EXCEEDED` / `DELIVERY_TTL_INVALID` / `DELIVERY_NOT_RESPONDABLE`。

**Mock / 消费方：** focused `FX-ITEM-29-015`。后继 004 accept/reject。Memory ≠ Host。

**版本：** `1`。把 hop / Date / fingerprint / journal / inject receipt / 001 整页放进本切片，或把 10-002 / 08-004 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock、transport、SessionInjectionPort。无 `Date`。

## 7. 验收

`state-transition.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-29-015",contractVersion:1,cases:[...]}`。至少：notify queued→dispatching 合法、request delivered→accepted 合法、notify delivered→accepted 非法、终态出边非法、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-29/p0/state-transition.test.ts
git diff --check -- packages/sdk/src/delivery/domain/state-transition.ts packages/sdk/test/fixtures/item-29/state-transition.v1.json packages/sdk/test/item-29/p0/state-transition.test.ts
```

DoD：仅本切片；journal/hop/Date=0；001 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 hop / fingerprint / journal / inject receipt，或把 29-001 / 10-002 / 08-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 001 页首。
