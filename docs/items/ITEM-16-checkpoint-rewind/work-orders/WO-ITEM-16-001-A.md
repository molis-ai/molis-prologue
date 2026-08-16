# WO-ITEM-16-001-A File-support domain（classify only，无 Host / rewind）

> 本页是 ACT-ITEM-16-001 的 **001-A** 唯一开工入口。实现者只读本页、CTR-ITEM-16-012、以及已验收 CTR-ITEM-16-011 P0 支持矩阵。不得从 001 整页 reducer、Host snapshot、ITEM-13 mutation 或 rewind apply 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-16` / `ACT-ITEM-16-001` 切片 `16-001-A` / `CTR-ITEM-16-012` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | 纯 Domain `classifyCheckpointFileSupportV1`：P0 regular ≤16 MiB vs closed exclusions。**不覆盖** checkpoint state、Host bytes、rewind |
| 已完成前置 | CTR-ITEM-16-011 已写明 P0 支持矩阵。ITEM-13 只读 FileRead 已验收，本页不消费 Port |
| 直接后继 | 001 整页 / 002 Host 仍 blocked。不得把 13-004 / 12-005 / 10-002 / 08-004 标 ready |
| 迁移分类 | `全新实现` 分类器；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` CTR-ITEM-16-011 支持矩阵 | **closed** |
| `02` ITEM-13 mutation / 13-004 secret-scan | **out of scope** |
| `03` Host snapshot / rewind apply | **out of scope** |
| `04` 001 整页 state machine | **out of scope** |

**最终验收：`ACCEPT`。** focused 10/10；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。001 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 Host / rewind / ITEM-13 mutation。不得把 001 整页或 13-004 标 ready。16 MiB = `16777216`；`path` 键拒绝。

## 1. 功能与目标

给脚本文件事实一条同步 Domain 分类：closed `{ kind, op, logicalSize, sameRoot? }` → `{ verdict, reasonCode }` 或稳定错误。

- `regular` + `create|update|delete` + `logicalSize ≤ 16777216` → `supported` / `regular_within_limit`（含空文件 0）。
- `regular` + `rename` + `sameRoot=true` + 同上 size → `supported` / `regular_within_limit`。
- `regular` + size `> 16777216` → `excluded` / `oversized`。
- `regular` + `rename` + `sameRoot=false` → `excluded` / `cross_root_rename`。
- `directory|symlink|hardlink|socket|fifo|device` → `excluded` / `not_regular`。

### 1.1 非目标

checkpoint/rewind reducer；Host I/O；ITEM-13 write/queue；改 13/08/12 产品文件；public facade。

## 2. 必要背景与系统边界

CTR-ITEM-16-011 已冻结 P0：authorized root 内 regular ≤16 MiB + create/update/delete/same-root rename。本刀只分类，不证明真实 FS。

## 3. 架构位置与调用链

```text
classifyCheckpointFileSupportV1({ kind, op, logicalSize, sameRoot? })
→ decode closed input
→ frozen { verdict, reasonCode }
```

无 I/O、无 Promise、无 `Date`、无 path 字段。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-16-checkpoint-rewind/contract.md
docs/items/ITEM-16-checkpoint-rewind/behavior.md
docs/items/ITEM-16-checkpoint-rewind/README.md
docs/items/ITEM-16-checkpoint-rewind/work-orders/WO-ITEM-16-001.md
docs/items/ITEM-16-checkpoint-rewind/work-orders/WO-ITEM-16-001-A.md
packages/sdk/src/checkpoint/domain/file-support.ts
packages/sdk/test/fixtures/item-16/file-support.v1.json
packages/sdk/test/item-16/p0/file-support.test.ts
```

禁止改 ITEM-13/08/12 产品文件、001 整页页首。

输入闭集：`kind`、`op`、`logicalSize`；`sameRoot` 仅当 `op=rename` 必填，其它 op 不得带。

- `kind` ∈ `regular|directory|symlink|hardlink|socket|fifo|device`
- `op` ∈ `create|update|delete|rename`
- `logicalSize` 非负整数，禁 `-0`，`≤ Number.MAX_SAFE_INTEGER`
- `sameRoot` boolean

16 MiB = `16777216`。extra-key / 缺字段 / rename 无 `sameRoot` / 非 rename 带 `sameRoot` / 禁止键 `path` → `CHECKPOINT_INPUT_INVALID`。

输出闭集：`verdict` ∈ `supported|excluded`；`reasonCode` ∈ `regular_within_limit|not_regular|oversized|cross_root_rename`。

## 5. Contract

### CTR-ITEM-16-012

**Surface：** `packages/sdk/src/checkpoint/domain/file-support.ts#classifyCheckpointFileSupportV1`。无 public export。

**输入 / 输出：** closed facts → frozen classification 或 `{ status:"error", code:"CHECKPOINT_INPUT_INVALID" }`。成功 `{ status:"ok", value }`。

**稳定错误：** `CHECKPOINT_INPUT_INVALID`。本切片不发 `REWIND_UNSUPPORTED_FILE`（那是 mutation dispatch）。

**Mock / 消费方：** focused `FX-ITEM-16-007`。后继 001 reducer。Memory ≠ Host。

**版本：** `1`。把 Host/rewind/13-004 放进本切片，或把 001 整页标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、path、rewind。无 `Date`。

## 7. 验收

`file-support.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-16-007",contractVersion:1,cases:[...]}`。至少：空 regular create 支持、16 MiB 边界支持、16 MiB+1 excluded、directory excluded、same-root rename 支持、cross-root rename excluded、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-16/p0/file-support.test.ts
git diff --check -- packages/sdk/src/checkpoint/domain/file-support.ts packages/sdk/test/fixtures/item-16/file-support.v1.json packages/sdk/test/item-16/p0/file-support.test.ts
```

DoD：仅本切片；Host/rewind/13=0；001 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 Host、rewind 或把 001 整页 / 13-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 001 整页页首。
