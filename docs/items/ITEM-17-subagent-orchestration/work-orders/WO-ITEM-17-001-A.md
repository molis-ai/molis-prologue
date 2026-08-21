# WO-ITEM-17-001-A Worker lease-state domain（active|released|lost，无 persist）

> 本页是 ACT-ITEM-17-001 的 **001-A** 唯一开工入口。实现者只读本页、CTR-ITEM-17-019、以及 `WorkerLeaseReceipt.state` 三字面。不得从 001 整页 spawn、ParentLink、fence 或 persist 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-17` / `ACT-ITEM-17-001` 切片 `17-001-A` / `CTR-ITEM-17-019` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | 纯 Domain `classifyWorkerLeaseStateV1`：闭集 `{ state }`。**不覆盖** lease persist、fence、001 整页 |
| 已完成前置 | 无产品代码前置。只读 CTR-ITEM-17-007 错误表 |
| 直接后继 | leftover Worker lease receipt 核心信封已由 [`WO-ITEM-17-001-LEASE`](./WO-ITEM-17-001-LEASE.md) 领取。001 整页仍 blocked。不得把 17-001 / 10-002 / 08-004 标 ready |
| 迁移分类 | `全新实现` lease state 分类；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` `WorkerLeaseReceipt.state = active \| released \| lost` | **closed**（本页收窄到 `SUBAGENT_ASSIGNMENT_INVALID`） |
| `02` lease persist / fence / reclaim | **out of scope** |
| `03` 001 整页 spawn / ParentLink / budget | **out of scope** |
| `04` 10-002 / 08-004 / 17-001 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 8/8；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。001 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 lease persist / fence / reclaim。不得把 001 整页或 10-002 / 08-004 标 ready。未知字面与 extra-key 只发 `SUBAGENT_ASSIGNMENT_INVALID`。

## 1. 功能与目标

给 Worker lease 一条同步 Domain 分类：closed `{ state }` → 冻结字面量或稳定错误。不写 persist，不算 digest，不读 Date。

合同已写死：

- `state ∈ active | released | lost`
- 本切片把未知字面钉到已有码 `SUBAGENT_ASSIGNMENT_INVALID`，不发明 `SUBAGENT_LEASE_STATE_INVALID`
- 本切片不发 `SUBAGENT_STATE_CONFLICT`（那是 CAS / 生命周期冲突码）

extra-key / 缺字段 / 未知字面 / 禁止键 `fence` / `leaseMs` / `fingerprint` / `callback` / `execute` / `grant` / `path` / `childRef` → `SUBAGENT_ASSIGNMENT_INVALID`。

成功 `{ status:"ok", value:{ state } }`，递归 freeze。

### 1.1 非目标

lease persist；fence；reclaim；001 整页 spawn；public facade。

## 2. 必要背景与系统边界

`WorkerLeaseReceipt.state` 已写死三字面。CTR-ITEM-17-007 已命名 `SUBAGENT_ASSIGNMENT_INVALID`。lease persist / fence 仍归 001 整页 / 006。

ITEM-17 独占 `packages/sdk/src/subagent/**` 与 `packages/sdk/test/item-17/**`。本刀产品代码只落在该 allowlist。

## 3. 架构位置与调用链

```text
classifyWorkerLeaseStateV1({ state })
→ decode 闭集
→ active | released | lost
→ frozen { state } 或 SUBAGENT_ASSIGNMENT_INVALID
```

无 I/O、无 Promise、无 `Date`。不 import ITEM-08 / ITEM-09 / ITEM-10。

### 3.1 只读 accepted source

`WorkerLeaseReceipt.state`；CTR-ITEM-17-007。禁止发明 `SUBAGENT_LEASE_STATE_INVALID`。禁止占用 `FX-ITEM-17-001`～`012`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-17-subagent-orchestration/contract.md
docs/items/ITEM-17-subagent-orchestration/behavior.md
docs/items/ITEM-17-subagent-orchestration/README.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001-A.md
packages/sdk/src/subagent/domain/lease-state.ts
packages/sdk/test/fixtures/item-17/lease-state.v1.json
packages/sdk/test/item-17/p0/lease-state.test.ts
```

禁止改 001 整页页首为 ready；禁止改 08/09/10/12 产品文件。

root 闭集：`state`。

## 5. Contract

### CTR-ITEM-17-019

**Surface：** `packages/sdk/src/subagent/domain/lease-state.ts#classifyWorkerLeaseStateV1`。无 public export。

**输入 / 输出：** closed `{ state }` → frozen `{ state }` 或 `{ status:"error", code }`。

**稳定错误：** `SUBAGENT_ASSIGNMENT_INVALID`。本切片不发 `SUBAGENT_STATE_CONFLICT` / `SUBAGENT_NOT_FOUND`。

**Mock / 消费方：** focused `FX-ITEM-17-013`。后继 006 worker lease。Memory ≠ Host。

**版本：** `1`。把 persist / fence / 001 整页放进本切片，或把 17-001 / 10-002 / 08-004 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock。无 `Date`。不写 persist。

## 7. 验收

`lease-state.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-17-013",contractVersion:1,cases:[...]}`。至少：`active` 合法、`released` 合法、`lost` 合法、未知字面非法、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-17/p0/lease-state.test.ts
git diff --check -- packages/sdk/src/subagent/domain/lease-state.ts packages/sdk/test/fixtures/item-17/lease-state.v1.json packages/sdk/test/item-17/p0/lease-state.test.ts
```

DoD：仅本切片；persist/fence=0；001 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 persist / fence / reclaim，或把 17-001 / 10-002 / 08-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 001 页首。
