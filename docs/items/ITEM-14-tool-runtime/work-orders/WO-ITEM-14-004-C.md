# WO-ITEM-14-004-C Tool completion-order domain（logicalIndex commit，无 ClockPort / dispatch）

> 本页是 ACT-ITEM-14-004 的 **004-C** 唯一开工入口。实现者只读本页、CTR-ITEM-14-021、以及 CTR-ITEM-14-005 的「Completion event 有 occurredAt 与 logicalIndex；transcript 按 logicalIndex commit」。不得从 004 整页 dispatch、004-A 波次、004-B sibling、ITEM-04 journal persist、10-002 fence 或 ClockPort 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-14` / `ACT-ITEM-14-004` 切片 `14-004-C` / `CTR-ITEM-14-021` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | 纯 Domain `classifyToolCompletionOrderV1`：闭集 `{ completions }` → `commitRefs` 只按 `logicalIndex` 升序。**不覆盖** dispatch、Host lock、sibling cancel、fingerprint 复验、journal persist |
| 已完成前置 | `WO-ITEM-14-004-A` / `004-B` `done/accepted`。ITEM-02 `WO-002-C` Clock validator accepted。本刀不调用 A/B，不 import `kernel/clock.ts` |
| 直接后继 | 004 整页仍 blocked。不得把 14-004 / 13-004 / 10-002 / 12-005 / 08-004 标 ready |
| 迁移分类 | `全新实现` completion 提交序；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` CTR-ITEM-14-005 commit-by-logicalIndex | **closed**（本页收窄） |
| `02` ITEM-02 ClockPort / `validateClockReading` | **closed 为边界**：只消费已复制的 `occurredAtMs` 整数事实；不调 Port、不验 `ClockReading` |
| `03` 004 整页 dispatch / Host lock / journal persist | **out of scope** |
| `04` fingerprint 复验 / `BLOCK-10-002-02` | **out of scope** |
| `05` 14-004 / 13-004 / 10-002 / 12-005 / 08-004 整页 | **out of scope** |

**已完成。** 不得实现 dispatch / journal persist / fingerprint。不得把 004 / 13-004 / 10-002 / 12-005 / 08-004 整页标 ready。`occurredAtMs` 倒序不得改变 `commitRefs`。

## 1. 功能与目标

给同 turn 已完成的 Tool calls 一条同步 Domain 分类：closed `{ completions }` → 冻结 `commitRefs` 或稳定错误。不调 Host，不写 Effect，不读 `Date`，不采 Clock。

白话：完成时刻可以乱序，transcript 仍按模型调用序号提交。本刀只证明这件事。

合同已写死：

- Completion event 带 occurredAt 与 `logicalIndex`
- transcript observations 按 `logicalIndex` commit，不按墙钟先后
- ITEM-04 `CanonicalEvent.occurredAtMs` 抄 accepted Clock 的 `wallTimeMs`
- ITEM-02 拥有 `ClockReading` / `validateClockReading` / `CLOCK_UNSAFE`；本刀不夺取

规则：

- 每条 completion 必须带 `ref`、`logicalIndex`、`occurredAtMs`
- `commitRefs` = 按 `logicalIndex` 升序后的 `ref` 列表
- `occurredAtMs` 只做形状校验，**永不参与排序**
- 两行 `occurredAtMs` 相等，或后到的 `logicalIndex` 更早完成，结果仍按 `logicalIndex`
- 空 `completions` → `commitRefs=[]`

extra-key / 缺字段 / 非整数或 `-0` 的 `logicalIndex`/`occurredAtMs` / 空或含 NUL 的 `ref` / 同批 `logicalIndex` 或 `ref` 重复 / 禁止键 `path` / `fingerprint` / `callback` / `execute` / `grant` / `clock` / `dispatch` / `waves` / `siblingFailurePolicy` → `TOOL_SCHEDULE_INPUT_INVALID`。

成功 `{ status:"ok", value:{ commitRefs } }`，递归 freeze。

### 1.1 非目标

`tool-scheduler.ts` dispatch；`resource-locks.ts`；004-A 波次；004-B sibling；ITEM-04 event append；ClockPort / `validateClockReading` / `assertClockContinuity`；fingerprint 复验；改 001/002/003/004-A/004-B/006-A/007-A/008-A 产品文件；public facade。

本刀不发明 ISO `occurredAt` 字符串，不发明第三时区，不发 `HOST_RESPONSE_INVALID` / `CLOCK_UNSAFE` / `TOOL_RESOURCE_LOCK_CONFLICT`。

## 2. 必要背景与系统边界

CTR-ITEM-14-005：完成事件有 occurredAt 与 `logicalIndex`；transcript 按 `logicalIndex` commit。BEH-ITEM-14-006：observations 走 logical order。004-A 已把 occurredAt 标为 out of scope。004-B 把 `occurredAt` 列为禁止键。

Clock 边界（本刀唯一要钉死的半边）：

- 采样权在后继 Application scheduler：它注入 ITEM-02 `ClockPort`，把 `wallTimeMs` 抄成事实交给 Domain
- Domain 只看见整数 `occurredAtMs`，形状与 ITEM-02 `isClockTime` 相同：`0..Number.MAX_SAFE_INTEGER` 整数，禁 `-0`
- Domain 不 import `kernel/clock.ts`，不接收 `monotonicMs` / `clockFingerprint`，不断言 continuity
- 因此墙钟回拨、fingerprint drift、Host 读钟失败仍归 ITEM-02 / 后继 scheduler；本刀只拒绝非法整数

本刀只分类，不证明真实执行、不写 journal、不复验 fingerprint。

006-A 的 target fingerprint、007-A 的 placement、008-A 的 freshness 与本刀无输入输出相交。

## 3. 架构位置与调用链

```text
classifyToolCompletionOrderV1({ completions })
→ decode 闭集
→ 校验 logicalIndex / occurredAtMs / ref
→ 仅按 logicalIndex 升序
→ frozen { commitRefs } 或 TOOL_SCHEDULE_INPUT_INVALID
```

无 I/O、无 Promise、无 `Date`。不 import `schedule.ts` / `sibling-cancel.ts` / `kernel/clock.ts`。

### 3.1 只读 accepted source

CTR-ITEM-14-005 / BEH-ITEM-14-006；004-A 的 `ref` / `logicalIndex` / `TOOL_SCHEDULE_INPUT_INVALID`；ITEM-04 `occurredAtMs` 整数惯例；ITEM-02 Clock 只作边界对照。禁止发明 `TOOL_COMPLETION_INVALID`。禁止占用 `FX-ITEM-14-001`～`014`。禁止占用预留 `FX-ITEM-14-002`～`007`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-14-tool-runtime/contract.md
docs/items/ITEM-14-tool-runtime/behavior.md
docs/items/ITEM-14-tool-runtime/README.md
docs/items/ITEM-14-tool-runtime/work-orders/WO-ITEM-14-004.md
docs/items/ITEM-14-tool-runtime/work-orders/WO-ITEM-14-004-C.md
packages/sdk/src/tool/domain/completion-order.ts
packages/sdk/test/fixtures/item-14/tool-completion-order.v1.json
packages/sdk/test/item-14/p0/tool-completion-order.test.ts
```

禁止改 004 整页页首为 ready；禁止改 08/10/12/13 产品文件；禁止改 004-A/004-B 产品文件。

root 闭集：`completions`（数组）。

每条 completion 闭集：`ref`（非空字符串，不含 NUL）、`logicalIndex`（≥1 整数，禁 `-0`）、`occurredAtMs`（`0..Number.MAX_SAFE_INTEGER` 整数，禁 `-0`）。同批 `logicalIndex` 或 `ref` 重复 → `TOOL_SCHEDULE_INPUT_INVALID`。允许空数组。

输出闭集：`commitRefs`（字符串数组，`logicalIndex` 升序，已 freeze）。排序稳定且不得读取 `occurredAtMs` 作为比较键。

本切片不发 `TOOL_RESOURCE_LOCK_CONFLICT`。

## 5. Contract

### CTR-ITEM-14-021

**Surface：** `packages/sdk/src/tool/domain/completion-order.ts#classifyToolCompletionOrderV1`。无 public export。

**输入 / 输出：** closed `{ completions }` → frozen `{ commitRefs }` 或 `{ status:"error", code }`。

**稳定错误：** `TOOL_SCHEDULE_INPUT_INVALID`。本切片不发 `HOST_RESPONSE_INVALID` / `CLOCK_UNSAFE` / `TOOL_RESOURCE_LOCK_CONFLICT`。

**Mock / 消费方：** focused `FX-ITEM-14-015`。后继 004 scheduler。Memory ≠ Host。ClockPort 调用次数必须为 0。

**版本：** `1`。把 dispatch / journal persist / ClockPort / fingerprint / 004 整页放进本切片，或把 14-004 / 13-004 / 10-002 整页标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Effect、Pending。无 `Date`。不 dispatch。不复验 fingerprint。不写 ITEM-04 event。

并发：纯函数，无共享可变状态。崩溃恢复：无持久化。安全：禁止键挡住 path/callback/execute/grant/clock。

## 7. 验收

`tool-completion-order.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-14-015",contractVersion:1,cases:[...]}`。至少：logicalIndex 升序且 occurredAt 递增、occurredAt 倒序仍按 logicalIndex、相同 occurredAtMs 仍按 logicalIndex、空 completions、extra-key、`-0` occurredAtMs、重复 logicalIndex。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-14/p0/tool-completion-order.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-14/p0/tool-sibling-cancel.test.ts
git diff --check -- packages/sdk/src/tool/domain/completion-order.ts packages/sdk/test/fixtures/item-14/tool-completion-order.v1.json packages/sdk/test/item-14/p0/tool-completion-order.test.ts
```

DoD：仅本切片；ClockPort/dispatch/journal/fingerprint=0；004 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 dispatch、journal persist、ClockPort、fingerprint 复验，或把 14-004 / 13-004 / 10-002 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 004 页首。
