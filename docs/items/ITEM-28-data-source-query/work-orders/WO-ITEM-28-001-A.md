# WO-ITEM-28-001-A DataSource state domain（registered|disabled|ready|degraded|unavailable，无转移表）

> 本页是 ACT-ITEM-28-001 的 **001-A** 唯一开工入口。实现者只读本页、CTR-ITEM-28-013、以及 `DataSourceState` 五字面。不得从 001 整页 registry、QueryLimits、转移表或 driver I/O 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-28` / `ACT-ITEM-28-001` 切片 `28-001-A` / `CTR-ITEM-28-013` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P1` / `M6` |
| 覆盖 | 纯 Domain `classifyDataSourceStateV1`：闭集 `{ state }`。**不覆盖** 转移表、QueryLimits、001 整页 |
| 已完成前置 | 无产品代码前置。只读 CTR-ITEM-28-009 / 010 |
| 直接后继 | 001 整页仍 blocked。不得把 28-001 / 10-002 / 08-004 标 ready |
| 迁移分类 | `全新实现` DataSource state 分类；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` `DataSourceState` 五字面 | **closed**（本页收窄到 `DATA_SOURCE_INVALID`） |
| `02` 转移表 / persist / health I/O | **out of scope** |
| `03` QueryLimits / statement kind | **out of scope** |
| `04` 28-001 / 10-002 / 08-004 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 10/10；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。001 整页仍 `incomplete/blocked`。

**已完成。** 不得实现转移表 / QueryLimits / driver I/O。不得把 001 整页或 10-002 / 08-004 标 ready。未知字面与 extra-key 只发 `DATA_SOURCE_INVALID`。`unavailable` 是合法字面。

## 1. 功能与目标

给 DataSource 一条同步 Domain 分类：closed `{ state }` → 冻结字面或稳定错误。不读 driver，不算 digest，不读 Date。

合同已写死：

- `state ∈ registered | disabled | ready | degraded | unavailable`
- 本切片把未知字面钉到已有码 `DATA_SOURCE_INVALID`，不发明 `DATA_SOURCE_STATE_INVALID`
- 本切片不发 `DATA_SOURCE_DRIVER_UNAVAILABLE` / `DATA_SOURCE_HEALTH_UNAVAILABLE` / `DATA_SOURCE_CAPABILITY_MISMATCH`
- `unavailable` 是合法字面，不是错误

extra-key / 缺字段 / 未知字面 / 禁止键 `cursor` / `fingerprint` / `callback` / `execute` / `grant` / `path` / `driver` / `connection` → `DATA_SOURCE_INVALID`。

成功 `{ status:"ok", value:{ state } }`，递归 freeze。

### 1.1 非目标

转移表；QueryLimits；statement kind；public facade。

## 2. 必要背景与系统边界

`DataSourceState` 已写死五字面。CTR-ITEM-28-009 已命名 `DATA_SOURCE_INVALID`。behavior 只有 `registered → ready|disabled|degraded|unavailable` 半边，不是闭合边表，本刀不实现转移。

ITEM-28 独占 `packages/sdk/src/data-source/**` 与 `packages/sdk/test/item-28/**`。本刀产品代码只落在该 allowlist。

## 3. 架构位置与调用链

```text
classifyDataSourceStateV1({ state })
→ decode 闭集
→ registered|disabled|ready|degraded|unavailable
→ frozen { state } 或 DATA_SOURCE_INVALID
```

无 I/O、无 Promise、无 `Date`。

### 3.1 只读 accepted source

`DataSourceState`；CTR-ITEM-28-009 / 010。禁止发明 `DATA_SOURCE_STATE_INVALID`。禁止占用 `FX-ITEM-28-001`～`006`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-28-data-source-query/contract.md
docs/items/ITEM-28-data-source-query/behavior.md
docs/items/ITEM-28-data-source-query/README.md
docs/items/ITEM-28-data-source-query/work-orders/WO-ITEM-28-001.md
docs/items/ITEM-28-data-source-query/work-orders/WO-ITEM-28-001-A.md
packages/sdk/src/data-source/domain/source-state.ts
packages/sdk/test/item-28/fixtures/source-state.v1.json
packages/sdk/test/item-28/p0/source-state.test.ts
```

禁止改 001 整页页首为 ready；禁止改 08/10/12 产品文件。

root 闭集：`state`。

## 5. Contract

### CTR-ITEM-28-013

**Surface：** `packages/sdk/src/data-source/domain/source-state.ts#classifyDataSourceStateV1`。无 public export。

**输入 / 输出：** closed `{ state }` → frozen `{ state }` 或 `{ status:"error", code }`。

**稳定错误：** `DATA_SOURCE_INVALID`。本切片不发 `DATA_SOURCE_DRIVER_UNAVAILABLE`。

**Mock / 消费方：** focused `FX-ITEM-28-007`。后继 001 registry。Memory ≠ Host。

**版本：** `1`。把转移表 / QueryLimits / 001 整页放进本切片，或把 28-001 / 10-002 / 08-004 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock。无 `Date`。不写 persist。不实现 `registered → ready|disabled|degraded|unavailable` 半边。

## 7. 验收

`source-state.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-28-007",contractVersion:1,cases:[...]}`。至少：五字面各合法、未知字面非法、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-28/p0/source-state.test.ts
git diff --check -- packages/sdk/src/data-source/domain/source-state.ts packages/sdk/test/item-28/fixtures/source-state.v1.json packages/sdk/test/item-28/p0/source-state.test.ts
```

DoD：仅本切片；转移表/QueryLimits=0；001 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要转移表 / QueryLimits / driver I/O，或把 28-001 / 10-002 / 08-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 001 页首。
