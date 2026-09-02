# WO-ITEM-16-001-D Checkpoint create-reason domain（before_mutation|after_batch|manual，无 Host）

> 本页是 ACT-ITEM-16-001 的 **001-D** 唯一开工入口。实现者只读本页、CTR-ITEM-16-015、以及 CTR-ITEM-16-001 的 `reason` 三字面。不得从 001 整页 Host snapshot、001-A/B/C 或 ITEM-13 mutation 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-16` / `ACT-ITEM-16-001` 切片 `16-001-D` / `CTR-ITEM-16-015` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | 纯 Domain `classifyCheckpointReasonV1`：闭集 `{ reason }`。**不覆盖** Host snapshot、rewind、ITEM-13 |
| 已完成前置 | `WO-ITEM-16-001-A`～`001-C` `done/accepted`。本刀不调用它们 |
| 直接后继 | leftover create 输入信封已由 [`WO-ITEM-16-001-CREATE`](./WO-ITEM-16-001-CREATE.md) 领取。leftover targetRefs / persist / Host / disk capture / list 仍开。001 整页仍 blocked。不得把 16-001 / 13-004 / 10-002 / 12-005 标 ready |
| 迁移分类 | `全新实现` reason 分类；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` `reason = before_mutation \| after_batch \| manual` | **closed**（本页收窄到 `CHECKPOINT_INPUT_INVALID`） |
| `02` Host snapshot / ITEM-13 write | **out of scope** |
| `03` 001-A/B/C / fingerprint | **out of scope** |
| `04` 16-001 / 13-004 / 10-002 / 12-005 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 8/8；001-C 回归 10/10；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。001 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 Host / rewind / ITEM-13。不得把 001 整页或 13-004 / 10-002 / 12-005 标 ready。未知字面与 extra-key 只发 `CHECKPOINT_INPUT_INVALID`。

## 1. 功能与目标

给 Checkpoint create 一条同步 Domain 分类：closed `{ reason }` → 冻结字面或稳定错误。不读 Host，不算 digest，不读 Date。

合同已写死：`before_mutation|after_batch|manual`。

- `reason` 必须是这三字面之一
- extra-key / 缺字段 / 非 string / 空串 / 未知字面 / 禁止键 `sessionRef` / `operationRef` / `rootRef` / `targetRefs` / `expectedSessionRevision` / `idempotencyKey` / `fingerprint` / `callback` / `execute` / `grant` / `path` → `CHECKPOINT_INPUT_INVALID`

本切片不发 `CHECKPOINT_CAPTURE_FAILED` / `CHECKPOINT_NOT_FOUND`。不发明 `CHECKPOINT_REASON_INVALID`。

成功 `{ status:"ok", value:{ reason } }`，递归 freeze。

### 1.1 非目标

Host snapshot；001-A/B/C；ITEM-13 mutation；public facade。

## 2. 必要背景与系统边界

CTR-ITEM-16-001 已写死三字面。CTR-ITEM-16-012 已命名 `CHECKPOINT_INPUT_INVALID`。Host / rewind 仍归 001 整页。

ITEM-16 独占 `packages/sdk/src/checkpoint/**` 与 `packages/sdk/test/item-16/**`。本刀产品代码只落在该 allowlist。

## 3. 架构位置与调用链

```text
classifyCheckpointReasonV1({ reason })
→ decode 闭集
→ before_mutation|after_batch|manual
→ frozen { reason } 或 CHECKPOINT_INPUT_INVALID
```

无 I/O、无 Promise、无 `Date`。不 import file-support / checkpoint / rewind。

### 3.1 只读 accepted source

CTR-ITEM-16-001 / 012。禁止发明 `CHECKPOINT_REASON_INVALID`。禁止占用 `FX-ITEM-16-001`～`009`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-16-checkpoint-rewind/contract.md
docs/items/ITEM-16-checkpoint-rewind/behavior.md
docs/items/ITEM-16-checkpoint-rewind/README.md
docs/items/ITEM-16-checkpoint-rewind/work-orders/WO-ITEM-16-001.md
docs/items/ITEM-16-checkpoint-rewind/work-orders/WO-ITEM-16-001-D.md
packages/sdk/src/checkpoint/domain/reason.ts
packages/sdk/test/fixtures/item-16/reason.v1.json
packages/sdk/test/item-16/p0/reason.test.ts
```

禁止改 001 整页页首为 ready；禁止改 08/10/12/13 产品文件；禁止改 001-A～C 产品文件。

root 闭集：`reason`。

## 5. Contract

### CTR-ITEM-16-015

**Surface：** `packages/sdk/src/checkpoint/domain/reason.ts#classifyCheckpointReasonV1`。无 public export。

**输入 / 输出：** closed `{ reason }` → frozen `{ reason }` 或 `{ status:"error", code }`。

**稳定错误：** `CHECKPOINT_INPUT_INVALID`。本切片不发 `CHECKPOINT_CAPTURE_FAILED`。

**Mock / 消费方：** focused `FX-ITEM-16-010`。后继 001 create。Memory ≠ Host。

**版本：** `1`。把 Host / rewind / 001 整页放进本切片，或把 16-001 / 13-004 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock。无 `Date`。

## 7. 验收

`reason.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-16-010",contractVersion:1,cases:[...]}`。至少：`before_mutation` 合法、`after_batch` 合法、`manual` 合法、未知字面非法、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-16/p0/reason.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-16/p0/rewind-state.test.ts
git diff --check -- packages/sdk/src/checkpoint/domain/reason.ts packages/sdk/test/fixtures/item-16/reason.v1.json packages/sdk/test/item-16/p0/reason.test.ts
```

DoD：仅本切片；Host/rewind=0；001 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 Host / rewind / ITEM-13，或把 16-001 / 13-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 001 页首。
