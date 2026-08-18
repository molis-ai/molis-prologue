# WO-ITEM-16-001-C Rewind state domain（无 Host / per-file dispatch）

> 本页是 ACT-ITEM-16-001 的 **001-C** 唯一开工入口。实现者只读本页、CTR-ITEM-16-014、以及 CTR-ITEM-16-005 的 Rewind 六态。不得从 Host snapshot、ITEM-13 mutation、ITEM-10 grant 或 001 整页补猜 per-file planned/started。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-16` / `ACT-ITEM-16-001` 切片 `16-001-C` / `CTR-ITEM-16-014` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | 纯 Domain `transitionRewindV1`：Rewind 六态。**不覆盖** Host bytes、per-file dispatch、ITEM-10 grant |
| 已完成前置 | `WO-ITEM-16-001-A` / `001-B` `done/accepted`。CTR-ITEM-16-005 Rewind 六态已写明 |
| 直接后继 | [`WO-ITEM-16-001-F`](./WO-ITEM-16-001-F.md)。001 整页 / 002 Host 仍 blocked。不得把 001 整页 / 13-004 / 10-002 / 12-005 标 ready |
| 迁移分类 | `全新实现` 状态 reducer；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` CTR-ITEM-16-005 Rewind 六态 / 001-B | **closed** |
| `02` Host snapshot / ITEM-13 write | **out of scope** |
| `03` ITEM-10 grant / approval ledger | **out of scope** |
| `04` per-file planned/started matrix | **out of scope** |

**最终验收：`ACCEPT`。** focused 10/10；001-B 回归 9/9；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。001 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 Host / per-file / ITEM-10 grant。不得把 001 整页或 10-002 标 ready。`record=null` 只允许 `prepare-rewind`。

## 1. 功能与目标

给脚本 Rewind 一条同步 Domain 转移：closed `{ record, command }` → 下一 record 或稳定错误。

- `prepare-rewind`：`record=null` → `{ state:"prepared", revision:1 }`
- `request-approval`：`prepared` → `awaiting_approval`，revision+1
- `begin-dispatch`：`awaiting_approval` → `dispatching`，revision+1
- `settle-rewind` + `outcome=completed|failed`：`dispatching` → 对应终态，revision+1
- `mark-unknown`：`dispatching` → `reconciliation_required`，revision+1
- 终态（`completed|failed|reconciliation_required`）再转移 → `REWIND_INVALID_TRANSITION`
- 非 null 上 `prepare-rewind`，或 null 上非 prepare → `REWIND_INVALID_TRANSITION`

本切片把 `begin-dispatch` 理解为「approval 已在状态上发生」；不读 ITEM-10 grant。

### 1.1 非目标

Host I/O；per-file planned/started；ITEM-10；改 001-A/001-B 产品文件；public facade。

## 2. 必要背景与系统边界

CTR-ITEM-16-005 规定 Rewind=`prepared|awaiting_approval|dispatching|completed|failed|reconciliation_required`。per-file 与 Host 归后继。

## 3. 架构位置与调用链

```text
transitionRewindV1({ record, command })
→ decode closed record / command
→ prepare | request-approval | begin-dispatch | settle | mark-unknown
→ frozen { record } 或稳定错误
```

无 I/O、无 Promise、无 `Date`、无 path。

### 3.1 只读 accepted source

CTR-ITEM-16-005。001-B Checkpoint reducer 不在本页调用链内。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-16-checkpoint-rewind/contract.md
docs/items/ITEM-16-checkpoint-rewind/behavior.md
docs/items/ITEM-16-checkpoint-rewind/README.md
docs/items/ITEM-16-checkpoint-rewind/work-orders/WO-ITEM-16-001.md
docs/items/ITEM-16-checkpoint-rewind/work-orders/WO-ITEM-16-001-C.md
packages/sdk/src/checkpoint/domain/rewind.ts
packages/sdk/test/fixtures/item-16/rewind-state.v1.json
packages/sdk/test/item-16/p0/rewind-state.test.ts
```

禁止改 001-A/001-B 产品文件、001 整页页首、ITEM-13/10/08/12。

record 闭集（非 null）：`schemaVersion=1`、`state`（六态）、`revision`（≥1 整数，禁 `-0`）。

command：

- `{ kind:"prepare-rewind"|"request-approval"|"begin-dispatch"|"mark-unknown" }`
- `{ kind:"settle-rewind", outcome:"completed"|"failed" }`

root 闭集：`record`、`command`。`record` 可为 `null`（仅 prepare-rewind）。

extra-key / 缺字段 / `path` 键 / 非法 kind/outcome → `REWIND_INPUT_INVALID`。非法边 → `REWIND_INVALID_TRANSITION`。revision 溢出 `Number.MAX_SAFE_INTEGER` → `REWIND_INPUT_INVALID`。

输出 record 递归 freeze。成功 `{ status:"ok", value:{ record } }`。

## 5. Contract

### CTR-ITEM-16-014

**Surface：** `packages/sdk/src/checkpoint/domain/rewind.ts#transitionRewindV1`。无 public export。

**输入 / 输出：** closed `{ record, command }` → frozen next record 或 `{ status:"error", code }`。

**稳定错误：** `REWIND_INPUT_INVALID`、`REWIND_INVALID_TRANSITION`。不发 `REWIND_APPROVAL_REQUIRED` / Host 码。

**Mock / 消费方：** focused `FX-ITEM-16-009`。后继 Host apply。Memory ≠ Host。

**版本：** `1`。把 Host/per-file/10-002/001 整页放进本切片，或把 001 整页标 ready，均须 review。

## 6. 行为与边界

每命令结果唯一。N/A：Store、Host、path、per-file、ITEM-10。无 `Date`。

## 7. 验收

`rewind-state.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-16-009",contractVersion:1,cases:[...]}`。至少：null 上 prepare、prepared→awaiting_approval、awaiting→dispatching、dispatching→completed、dispatching→reconciliation_required、终态再 settle 非法、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-16/p0/rewind-state.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-16/p0/checkpoint-state.test.ts
git diff --check -- packages/sdk/src/checkpoint/domain/rewind.ts packages/sdk/test/fixtures/item-16/rewind-state.v1.json packages/sdk/test/item-16/p0/rewind-state.test.ts
```

DoD：仅本切片；Host/per-file/10=0；001 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 Host、per-file 或把 001 整页 / 10-002 / 13-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 001 整页页首。
