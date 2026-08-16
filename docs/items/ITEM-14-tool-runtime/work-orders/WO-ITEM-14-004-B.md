# WO-ITEM-14-004-B Tool sibling-cancel domain（continue|cancel-siblings，无 dispatch / fingerprint）

> 本页是 ACT-ITEM-14-004 的 **004-B** 唯一开工入口。实现者只读本页、CTR-ITEM-14-019、以及 CTR-ITEM-14-005 / BEH-ITEM-14-006 的 sibling policy。不得从 004 整页 dispatch、004-A 波次、fingerprint 复验或 10-002 fence 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-14` / `ACT-ITEM-14-004` 切片 `14-004-B` / `CTR-ITEM-14-019` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | 纯 Domain `classifyToolSiblingCancelV1`：闭集 `{ siblingFailurePolicy, siblings }`。**不覆盖** dispatch、occurredAt、fingerprint 复验、依赖图 |
| 已完成前置 | `WO-ITEM-14-004-A` `done/accepted`。本刀不调用它 |
| 直接后继 | 004 整页仍 blocked。不得把 14-004 / 13-004 / 10-002 / 12-005 / 08-004 标 ready |
| 迁移分类 | `全新实现` sibling cancel 表；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` CTR-ITEM-14-005 / BEH-006 sibling policy | **closed**（本页收窄到 `TOOL_SCHEDULE_INPUT_INVALID`） |
| `02` 004 整页 dispatch / transcript commit | **out of scope** |
| `03` fingerprint 复验 / ITEM-13 checkpoint | **out of scope** |
| `04` 14-004 / 13-004 / 10-002 / 12-005 / 08-004 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 8/8；004-A 回归 11/11；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。004 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 dispatch / fingerprint 复验 / 依赖图。不得把 004 / 13-004 / 10-002 / 12-005 / 08-004 整页标 ready。未知字面一律 `TOOL_SCHEDULE_INPUT_INVALID`，不发明 `TOOL_SIBLING_POLICY_INVALID`。

## 1. 功能与目标

给同 turn sibling 失败一条同步 Domain 分类：closed `{ siblingFailurePolicy, siblings }` → 冻结 `cancelRefs` 或稳定错误。不调 Host，不写 Effect，不算 digest，不读 Date。

合同已写死：

- Operation 显式 policy 只有 `cancel-siblings`
- 默认「不取消其他无依赖 call」；本切片把它钉成已有行为的名字 `continue`，不发明第三态
- `cancel-siblings` 不撤销已 dispatch effect
- 本切片把非法输入钉到已有码 `TOOL_SCHEDULE_INPUT_INVALID`，不发明 `TOOL_SIBLING_POLICY_INVALID`

规则：

- `continue` → `cancelRefs=[]`（即使存在 `dispatched=false`）
- `cancel-siblings` → 按输入顺序只收 `dispatched===false` 的 `ref`
- `dispatched===true` 永不进入 `cancelRefs`

extra-key / 缺字段 / 未知字面 / 非布尔 `dispatched` / 空或含 NUL 的 `ref` / 同批 `ref` 重复 / 禁止键 `path` / `fingerprint` / `callback` / `execute` / `occurredAt` / `grant` → `TOOL_SCHEDULE_INPUT_INVALID`。

成功 `{ status:"ok", value:{ cancelRefs } }`，递归 freeze。

### 1.1 非目标

`tool-scheduler.ts` dispatch；`resource-locks.ts`；occurredAt / Clock；fingerprint 复验；dependsOn DAG；004-A 波次；改 001/002/003/006-A/007-A 产品文件；public facade。

「无依赖 call」是默认 policy 的既有描述，不是本刀输入。调用方提交候选 `siblings`；本刀不收 `failedRef`，不发明依赖边。

## 2. 必要背景与系统边界

CTR-ITEM-14-005：Sibling 失败默认不取消；显式 `cancel-siblings` 除外且不撤销已 dispatch effect。BEH-ITEM-14-006：sibling 按 frozen policy 不隐式 cancel。004-A 已把 sibling policy 标为 out of scope。本刀只分类，不证明真实执行或 fingerprint 复验。

## 3. 架构位置与调用链

```text
classifyToolSiblingCancelV1({ siblingFailurePolicy, siblings })
→ decode 闭集
→ continue | cancel-siblings
→ frozen { cancelRefs } 或 TOOL_SCHEDULE_INPUT_INVALID
```

无 I/O、无 Promise、无 `Date`。不 import `schedule.ts`。

### 3.1 只读 accepted source

CTR-ITEM-14-005 / BEH-ITEM-14-006；004-A 的 `ref` 与 `TOOL_SCHEDULE_INPUT_INVALID`。禁止发明 `TOOL_SIBLING_POLICY_INVALID`。禁止占用 `FX-ITEM-14-001`～`012`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-14-tool-runtime/contract.md
docs/items/ITEM-14-tool-runtime/behavior.md
docs/items/ITEM-14-tool-runtime/README.md
docs/items/ITEM-14-tool-runtime/work-orders/WO-ITEM-14-004.md
docs/items/ITEM-14-tool-runtime/work-orders/WO-ITEM-14-004-B.md
packages/sdk/src/tool/domain/sibling-cancel.ts
packages/sdk/test/fixtures/item-14/tool-sibling-cancel.v1.json
packages/sdk/test/item-14/p0/tool-sibling-cancel.test.ts
```

禁止改 004 整页页首为 ready；禁止改 08/10/12/13 产品文件；禁止改 004-A 产品文件。

root 闭集：`siblingFailurePolicy`、`siblings`（数组）。

每条 sibling 闭集：`ref`（非空字符串，不含 NUL）、`dispatched`（boolean，不是 `0`/`1`）。同批 `ref` 重复 → `TOOL_SCHEDULE_INPUT_INVALID`。允许空数组。

`siblingFailurePolicy ∈ continue | cancel-siblings`。

输出闭集：`cancelRefs`（字符串数组，输入顺序，已 freeze）。

本切片不发 `TOOL_RESOURCE_LOCK_CONFLICT`。

## 5. Contract

### CTR-ITEM-14-019

**Surface：** `packages/sdk/src/tool/domain/sibling-cancel.ts#classifyToolSiblingCancelV1`。无 public export。

**输入 / 输出：** closed `{ siblingFailurePolicy, siblings }` → frozen `{ cancelRefs }` 或 `{ status:"error", code }`。

**稳定错误：** `TOOL_SCHEDULE_INPUT_INVALID`。本切片不发 `TOOL_RESOURCE_LOCK_CONFLICT` / `TOOL_SIBLING_POLICY_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-14-013`。后继 004 scheduler。Memory ≠ Host。

**版本：** `1`。把 dispatch / fingerprint / 004 整页放进本切片，或把 14-004 / 13-004 / 10-002 整页标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Effect、Clock。无 `Date`。不 dispatch。不复验 fingerprint。

## 7. 验收

`tool-sibling-cancel.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-14-013",contractVersion:1,cases:[...]}`。至少：`continue` 合法且 `cancelRefs=[]`、`cancel-siblings` 只收未 dispatch、已 dispatch 被跳过、未知 policy 非法、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-14/p0/tool-sibling-cancel.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-14/p0/tool-schedule.test.ts
git diff --check -- packages/sdk/src/tool/domain/sibling-cancel.ts packages/sdk/test/fixtures/item-14/tool-sibling-cancel.v1.json packages/sdk/test/item-14/p0/tool-sibling-cancel.test.ts
```

DoD：仅本切片；dispatch/fingerprint=0；004 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 dispatch、fingerprint 复验、依赖图，或把 14-004 / 13-004 / 10-002 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 004 页首。
