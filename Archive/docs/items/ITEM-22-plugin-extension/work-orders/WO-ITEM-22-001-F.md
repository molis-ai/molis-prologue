# WO-ITEM-22-001-F Plugin lifecycle-state domain（installed-disabled|enabled|disabled|uninstalled|reconciliation-required，无转移表）

> 本页是 ACT-ITEM-22-001 的 **001-F** 唯一开工入口。实现者只读本页、CTR-ITEM-22-015、以及 `PluginLifecycleState` 五字面。不得从 001-A 整页 manifest、001-D/E、转移表或 Host 注入补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-22` / `ACT-ITEM-22-001` 切片 `22-001-F` / `CTR-ITEM-22-015` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | 纯 Domain `classifyPluginLifecycleStateV1`：闭集 `{ state }`。**不覆盖** 转移表、Host 注入、001-A 整页 |
| 已完成前置 | `WO-ITEM-22-001-D` / `001-E` `done/accepted`。本刀不调用它们 |
| 直接后继 | 001-A / 001-B / 001-C 整页仍 blocked。不得把 22-001-A / 10-002 / 08-004 / 13-004 标 ready |
| 迁移分类 | `全新实现` plugin lifecycle state 分类；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` `PluginLifecycleState` 五字面 | **closed**（本页收窄到 `PLUGIN_INVALID_MANIFEST`） |
| `02` 转移表 / persist / activation Effect | **out of scope** |
| `03` 001-D kind / 001-E setup status / Host 注入 | **out of scope** |
| `04` 22-001-A / 10-002 / 08-004 / 13-004 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 10/10；001-E 回归 9/9；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。001-A / 001-B / 001-C 整页仍 `incomplete/blocked`。

**已完成。** 不得实现转移表 / Host 注入 / persist。不得把 001-A / 10-002 / 08-004 / 13-004 整页标 ready。未知字面（含 `installed_disabled` / `inspected`）与 extra-key 只发 `PLUGIN_INVALID_MANIFEST`。

## 1. 功能与目标

给 Plugin lifecycle 一条同步 Domain 分类：closed `{ state }` → 冻结字面或稳定错误。不写 persist，不算 digest，不读 Date。

合同已写死：

- `state ∈ installed-disabled | enabled | disabled | uninstalled | reconciliation-required`
- 本切片把未知字面钉到已有码 `PLUGIN_INVALID_MANIFEST`，不发明 `PLUGIN_LIFECYCLE_INVALID`
- 本切片不发 `PLUGIN_RECONCILIATION_REQUIRED` / `PLUGIN_IN_USE` / `PLUGIN_ACTIVATION_FAILED`
- 本切片不验收 `installed_disabled` / `inspected` / `prepared`（behavior 口述或预持久态，不是合同字面）

extra-key / 缺字段 / 未知字面 / 禁止键 `kind` / `status` / `value` / `path` / `fingerprint` / `callback` / `execute` / `grant` / `handler` / `injectionName` → `PLUGIN_INVALID_MANIFEST`。

成功 `{ status:"ok", value:{ state } }`，递归 freeze。

### 1.1 非目标

转移表；Host 注入；001-D kind；001-E setup status；public facade。

## 2. 必要背景与系统边界

`PluginLifecycleState` 已写死五字面。CTR-ITEM-22-003 已命名 `PLUGIN_INVALID_MANIFEST`。`PLUGIN_RECONCILIATION_REQUIRED` 属于 activation Effect 未知，本刀不得占用。本刀只分类单字面。

ITEM-22 独占 `packages/sdk/src/plugin/**` 与 `packages/sdk/test/item-22/**`。本刀产品代码只落在该 allowlist。

## 3. 架构位置与调用链

```text
classifyPluginLifecycleStateV1({ state })
→ decode 闭集
→ installed-disabled|enabled|disabled|uninstalled|reconciliation-required
→ frozen { state } 或 PLUGIN_INVALID_MANIFEST
```

无 I/O、无 Promise、无 `Date`。不 import secret-kind / secret-setup-status。

### 3.1 只读 accepted source

`PluginLifecycleState`；CTR-ITEM-22-003 / 011。禁止发明 `PLUGIN_LIFECYCLE_INVALID`。禁止占用 `FX-ITEM-22-001`～`010`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-22-plugin-extension/contract.md
docs/items/ITEM-22-plugin-extension/behavior.md
docs/items/ITEM-22-plugin-extension/README.md
docs/items/ITEM-22-plugin-extension/work-orders/WO-ITEM-22-001-A.md
docs/items/ITEM-22-plugin-extension/work-orders/WO-ITEM-22-001-F.md
packages/sdk/src/plugin/domain/lifecycle-state.ts
packages/sdk/test/item-22/fixtures/lifecycle-state.v1.json
packages/sdk/test/item-22/p0/lifecycle-state.test.ts
```

禁止改 001-A / 001-B / 001-C 整页页首为 ready；禁止改 08/10/12/13 产品文件；禁止改 001-D / 001-E 产品文件。

root 闭集：`state`。

## 5. Contract

### CTR-ITEM-22-015

**Surface：** `packages/sdk/src/plugin/domain/lifecycle-state.ts#classifyPluginLifecycleStateV1`。无 public export。

**输入 / 输出：** closed `{ state }` → frozen `{ state }` 或 `{ status:"error", code }`。

**稳定错误：** `PLUGIN_INVALID_MANIFEST`。本切片不发 `PLUGIN_RECONCILIATION_REQUIRED`。

**Mock / 消费方：** focused `FX-ITEM-22-011`。后继 001-A lifecycle reducer。Memory ≠ Host。

**版本：** `1`。把转移表 / Host 注入 / 001-A 整页放进本切片，或把 22-001-A / 10-002 / 08-004 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock。无 `Date`。不写 persist。不实现 `installed-disabled→enabled↔disabled→uninstalled` 边表。

## 7. 验收

`lifecycle-state.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-22-011",contractVersion:1,cases:[...]}`。至少：五字面各合法、未知字面非法（含 `installed_disabled`）、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-22/p0/lifecycle-state.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-22/p0/secret-setup-status.test.ts
git diff --check -- packages/sdk/src/plugin/domain/lifecycle-state.ts packages/sdk/test/item-22/fixtures/lifecycle-state.v1.json packages/sdk/test/item-22/p0/lifecycle-state.test.ts
```

DoD：仅本切片；转移表/Host 注入=0；001-A 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要转移表 / Host 注入 / fingerprint，或把 22-001-A / 10-002 / 08-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 001-A 页首。
