# WO-ITEM-14-004-A Tool schedule domain（wave classify，无 dispatch / Host）

> 本页是 ACT-ITEM-14-004 的 **004-A** 唯一开工入口。实现者只读本页、CTR-ITEM-14-016、以及 CTR-ITEM-14-005 / BEH-006 的 parallel / FIFO 规则。不得从 004 整页 dispatch、13-008 checkpoint 或 10-002 fence 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-14` / `ACT-ITEM-14-004` 切片 `14-004-A` / `CTR-ITEM-14-016` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | 纯 Domain `classifyToolScheduleV1`：logicalIndex 序 + serial/同 lock FIFO 波次。**不覆盖** dispatch、occurredAt、sibling cancel、fingerprint recheck |
| 已完成前置 | `WO-ITEM-14-001` / `002` / `003`（003-A）`done/accepted`。concurrency 已是 001 manifest 字段；lockKeys 本页作脚本 fact |
| 直接后继 | 004 整页仍 blocked。不得把 14-004 整页 / 13-004 / 10-002 / 12-005 / 08-004 标 ready |
| 迁移分类 | `全新实现` 波次分类；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` CTR-ITEM-14-005 / BEH-006 并行规则 | **closed**（本页收窄） |
| `02` 004 整页 dispatch / transcript commit | **out of scope** |
| `03` 13-008 checkpoint / 10-002 fence | **out of scope** |
| `04` sibling cancel-siblings policy | **out of scope** |

**最终验收：`ACCEPT`。** focused 11/11；001 回归 10/10；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。004 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 dispatch / Host lock / sibling cancel。不得把 004 / 13-004 / 10-002 整页标 ready。冲突只分波，不发 `TOOL_RESOURCE_LOCK_CONFLICT`。

## 1. 功能与目标

给同 turn 已 prepared 的 Tool calls 一条同步 Domain 分类：closed `{ calls }` → FIFO `waves` 或稳定错误。不调 Host，不写 Effect。

- 按 `logicalIndex` 升序扫描，只向**当前最后一波**追加；永不回填更早波次。
- 与该波任一成员冲突则新开下一波。冲突 = 任一方 `concurrency.kind=serial`，或 `lockKeys` 交集非空。
- 双方 `parallel` 且 lock 不相交 → 可同波。
- 同 lock 或任一方 serial → 严格 FIFO 分波。
- 波内 `refs` 按 `logicalIndex` 升序。`ordinal` 从 1。

### 1.1 非目标

`tool-scheduler.ts` dispatch；`resource-locks.ts` 运行时租约；occurredAt / Clock；sibling cancel；改 001/002/003/006-A 产品文件；public facade。

## 2. 必要背景与系统边界

CTR-ITEM-14-005：同 turn 有 `logicalIndex`；adapter 解析 internal lock keys；无冲突且 manifest parallel 可并行，serial 或同 lock 严格 FIFO。本刀只分类，不证明真实执行或 fingerprint 复验。

## 3. 架构位置与调用链

```text
classifyToolScheduleV1({ calls })
→ decode closed calls
→ sort by logicalIndex
→ append-only waves
→ frozen { waves }
```

无 I/O、无 Promise、无 `Date`。

### 3.1 只读 accepted source

001 `concurrency.kind` 闭集。禁止改 `tool-manifest.ts`。lockKeys 是脚本 fact，不在本页发明 adapter 派生算法。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-14-tool-runtime/contract.md
docs/items/ITEM-14-tool-runtime/behavior.md
docs/items/ITEM-14-tool-runtime/README.md
docs/items/ITEM-14-tool-runtime/work-orders/WO-ITEM-14-004.md
docs/items/ITEM-14-tool-runtime/work-orders/WO-ITEM-14-004-A.md
packages/sdk/src/tool/domain/schedule.ts
packages/sdk/test/fixtures/item-14/tool-schedule.v1.json
packages/sdk/test/item-14/p0/tool-schedule.test.ts
```

禁止改 001/002/003/006-A 产品文件、004 整页页首、`FX-ITEM-14-003` 预留路径。

root 闭集：`calls`（数组）。

每条 call 闭集：`logicalIndex`（≥1 整数，禁 `-0`）、`concurrency`（闭集 `{ kind }`，`kind ∈ parallel|serial`）、`lockKeys`（字符串数组）、`ref`（非空字符串，不含 NUL）。同批 `logicalIndex` 或 `ref` 重复 → `TOOL_SCHEDULE_INPUT_INVALID`。

`lockKeys` 元素为非空字符串且不含 NUL；同一 call 内重复 key → `TOOL_SCHEDULE_INPUT_INVALID`。允许空数组。

extra-key / 缺字段 / 禁止键 `path` / `callback` / `execute` → `TOOL_SCHEDULE_INPUT_INVALID`。

`waves` 行闭集：`ordinal`、`refs`。空 `calls` → `waves=[]`。

输出递归 freeze。成功 `{ status:"ok", value:{ waves } }`。本切片冲突只分波，不发 `TOOL_RESOURCE_LOCK_CONFLICT`。

## 5. Contract

### CTR-ITEM-14-016

**Surface：** `packages/sdk/src/tool/domain/schedule.ts#classifyToolScheduleV1`。无 public export。

**输入 / 输出：** closed `{ calls }` → frozen `{ waves }` 或 `{ status:"error", code }`。

**稳定错误：** `TOOL_SCHEDULE_INPUT_INVALID`。本切片不发 `TOOL_RESOURCE_LOCK_CONFLICT`。

**Mock / 消费方：** focused `FX-ITEM-14-010`。后继 004 scheduler。Memory ≠ Host。

**版本：** `1`。把 dispatch / Host / 004 整页放进本切片，或把 14-004 / 13-004 / 10-002 整页标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Effect、Clock。无 `Date`。不 dispatch。

## 7. 验收

`tool-schedule.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-14-010",contractVersion:1,cases:[...]}`。至少：两读可并行、同 lock FIFO、serial 隔离、先并行再冲突新波、双方 serial FIFO、空 calls、extra-key、重复 logicalIndex。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-14/p0/tool-schedule.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-14/p0/manifest-attachment.test.ts
git diff --check -- packages/sdk/src/tool/domain/schedule.ts packages/sdk/test/fixtures/item-14/tool-schedule.v1.json packages/sdk/test/item-14/p0/tool-schedule.test.ts
```

DoD：仅本切片；dispatch/Host=0；004 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 dispatch、Host lock 或把 14-004 / 13-004 / 10-002 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 004 整页页首。
