# WO-ITEM-16-001-B Checkpoint state domain（无 rewind apply / Host）

> 本页是 ACT-ITEM-16-001 的 **001-B** 唯一开工入口。实现者只读本页、CTR-ITEM-16-013、以及 CTR-ITEM-16-005 的 Checkpoint 三态。不得从 rewind apply、Host snapshot、ITEM-13 mutation 或 001 整页补猜 per-file dispatch。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-16` / `ACT-ITEM-16-001` 切片 `16-001-B` / `CTR-ITEM-16-013` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | 纯 Domain `transitionCheckpointV1`：`capturing → ready|failed`。**不覆盖** rewind、Host bytes、file dispatch |
| 已完成前置 | `WO-ITEM-16-001-A` `done/accepted`（classify）。CTR-ITEM-16-005 Checkpoint 三态已写明 |
| 直接后继 | [`WO-ITEM-16-001-E`](./WO-ITEM-16-001-E.md)。001 整页 / rewind / 002 Host 仍 blocked。不得把 001 整页 / 13-004 / 12-005 标 ready |
| 迁移分类 | `全新实现` 状态 reducer；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` CTR-ITEM-16-005 Checkpoint 三态 / 001-A classify | **closed** |
| `02` rewind apply / ITEM-10 grant | **out of scope** |
| `03` Host snapshot / ITEM-13 write | **out of scope** |
| `04` 001 整页 manifest reducer | **out of scope** |

**最终验收：`ACCEPT`。** focused 9/9；001-A 回归 10/10；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。001 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 rewind / Host / ITEM-13 mutation。不得把 001 整页标 ready。`record=null` 只允许 `begin-capture`。

## 1. 功能与目标

给脚本 Checkpoint 一条同步 Domain 转移：closed `{ record, command }` → 下一 record 或稳定错误。

- `begin-capture`：`record=null` → `{ state:"capturing", revision:1 }`
- `finish-capture`：`capturing` → `ready`，revision+1
- `fail-capture`：`capturing` → `failed`，revision+1
- 已 `ready`/`failed` 再 finish/fail → `CHECKPOINT_INVALID_TRANSITION`
- 非 null record 上 begin-capture → `CHECKPOINT_INVALID_TRANSITION`

### 1.1 非目标

rewind 状态机；Host I/O；ITEM-13 mutation；改 001-A 产品文件；public facade。

## 2. 必要背景与系统边界

CTR-ITEM-16-005 规定 Checkpoint=`capturing|ready|failed`。rewind 与 per-file planned/started 归后继。本刀只收 Checkpoint 三态。

## 3. 架构位置与调用链

```text
transitionCheckpointV1({ record, command })
→ decode closed record / command
→ begin-capture | finish-capture | fail-capture
→ frozen { record } 或稳定错误
```

无 I/O、无 Promise、无 `Date`、无 path。

### 3.1 只读 accepted source

CTR-ITEM-16-005；001-A classify 不在本页调用链内。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-16-checkpoint-rewind/contract.md
docs/items/ITEM-16-checkpoint-rewind/behavior.md
docs/items/ITEM-16-checkpoint-rewind/README.md
docs/items/ITEM-16-checkpoint-rewind/work-orders/WO-ITEM-16-001.md
docs/items/ITEM-16-checkpoint-rewind/work-orders/WO-ITEM-16-001-B.md
packages/sdk/src/checkpoint/domain/checkpoint.ts
packages/sdk/test/fixtures/item-16/checkpoint-state.v1.json
packages/sdk/test/item-16/p0/checkpoint-state.test.ts
```

禁止改 001-A 产品文件、001 整页页首、ITEM-13/08/12。

record 闭集（非 null）：`schemaVersion=1`、`state`（`capturing|ready|failed`）、`revision`（≥1 整数，禁 `-0`）。

command 闭集：`{ kind }`，kind ∈ `begin-capture|finish-capture|fail-capture`。

root 闭集：`record`、`command`。`record` 可为 `null`（仅 begin-capture）。

extra-key / 缺字段 / `path` 键 / 非法 kind → `CHECKPOINT_INPUT_INVALID`。非法边 → `CHECKPOINT_INVALID_TRANSITION`。revision 溢出 `Number.MAX_SAFE_INTEGER` → `CHECKPOINT_INPUT_INVALID`。

输出 record 递归 freeze。成功 `{ status:"ok", value:{ record } }`。

## 5. Contract

### CTR-ITEM-16-013

**Surface：** `packages/sdk/src/checkpoint/domain/checkpoint.ts#transitionCheckpointV1`。无 public export。

**输入 / 输出：** closed `{ record, command }` → frozen next record 或 `{ status:"error", code }`。

**稳定错误：** `CHECKPOINT_INPUT_INVALID`、`CHECKPOINT_INVALID_TRANSITION`。不发 `REWIND_*` / `CHECKPOINT_CAPTURE_FAILED`。

**Mock / 消费方：** focused `FX-ITEM-16-008`。后继 rewind domain。Memory ≠ Host。

**版本：** `1`。把 rewind/Host/001 整页放进本切片，或把 001 整页标 ready，均须 review。

## 6. 行为与边界

每命令结果唯一。N/A：Store、Host、rewind、path。无 `Date`。

## 7. 验收

`checkpoint-state.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-16-008",contractVersion:1,cases:[...]}`。至少：null 上 begin-capture、capturing→ready、capturing→failed、ready 上 finish 非法、null 上 finish 非法、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-16/p0/checkpoint-state.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-16/p0/file-support.test.ts
git diff --check -- packages/sdk/src/checkpoint/domain/checkpoint.ts packages/sdk/test/fixtures/item-16/checkpoint-state.v1.json packages/sdk/test/item-16/p0/checkpoint-state.test.ts
```

DoD：仅本切片；rewind/Host/13=0；001 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 rewind、Host 或把 001 整页 / 13-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 001 整页页首。
