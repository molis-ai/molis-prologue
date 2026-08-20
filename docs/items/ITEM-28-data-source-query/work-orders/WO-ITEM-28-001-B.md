# WO-ITEM-28-001-B Query statement-kind domain（read|mutation|unknown，unknown 合法）

> 本页是 ACT-ITEM-28-001 的 **001-B** 唯一开工入口。实现者只读本页、CTR-ITEM-28-014、以及 `QueryStatementKind` 三字面。不得从 001 整页 QueryLimits、001-A 转移表或 driver I/O 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-28` / `ACT-ITEM-28-001` 切片 `28-001-B` / `CTR-ITEM-28-014` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P1` / `M6` |
| 覆盖 | 纯 Domain `classifyQueryStatementKindV1`：闭集 `{ kind }`。**不覆盖** QueryLimits、driver classify、001 整页 |
| 已完成前置 | `WO-ITEM-28-001-A` `done/accepted`。本刀不调用它 |
| 直接后继 | [`WO-ITEM-28-001-CORE`](./WO-ITEM-28-001-CORE.md) 领取 leftover definition 核心信封。001 整页仍 blocked。不得把 28-001 / 10-002 / 08-004 标 ready |
| 迁移分类 | `全新实现` statement kind 分类；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` `QueryStatementKind` 三字面 | **closed**（第四字面收窄到 `DATA_QUERY_INVALID`） |
| `02` QueryLimits / driver classify / I/O | **out of scope** |
| `03` 001-A state / 转移表 | **out of scope** |
| `04` 28-001 / 10-002 / 08-004 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 8/8；001-A 回归 10/10；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。001 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 QueryLimits / driver classify。不得把 001 整页或 10-002 / 08-004 标 ready。`unknown` 合法。第四字面与 extra-key 只发 `DATA_QUERY_INVALID`。

## 1. 功能与目标

给 Query statement 一条同步 Domain 分类：closed `{ kind }` → 冻结字面或稳定错误。不读 driver，不算 digest，不读 Date。

合同已写死：

- `kind ∈ read | mutation | unknown`
- `unknown` **合法**，不是错误
- 本切片把第四字面钉到已有码 `DATA_QUERY_INVALID`，不发明 `DATA_QUERY_KIND_INVALID`
- 本切片不发 `DATA_QUERY_READ_ONLY_UNPROVEN`（那是 expectedKind=read 但 effective 非 read 的 runtime 码）
- 本切片不验 `expectedKind`（合同里它只允许 `"read"`，不是本 type）

extra-key / 缺字段 / 未知字面 / 禁止键 `statement` / `parameters` / `cursor` / `fingerprint` / `callback` / `execute` / `grant` / `path` / `state` / `expectedKind` → `DATA_QUERY_INVALID`。

成功 `{ status:"ok", value:{ kind } }`，递归 freeze。

### 1.1 非目标

QueryLimits；001-A state；driver classify；public facade。

## 2. 必要背景与系统边界

`QueryStatementKind` 已写死三字面。CTR-ITEM-28-009 已命名 `DATA_QUERY_INVALID`。driver 无法证明 read 时写 `unknown`，不能在本刀拒绝。

ITEM-28 独占 `packages/sdk/src/data-source/**` 与 `packages/sdk/test/item-28/**`。本刀产品代码只落在该 allowlist。

## 3. 架构位置与调用链

```text
classifyQueryStatementKindV1({ kind })
→ decode 闭集
→ read|mutation|unknown
→ frozen { kind } 或 DATA_QUERY_INVALID
```

无 I/O、无 Promise、无 `Date`。不 import source-state。

### 3.1 只读 accepted source

`QueryStatementKind`；CTR-ITEM-28-004 / 009。禁止发明 `DATA_QUERY_KIND_INVALID`。禁止占用 `FX-ITEM-28-001`～`007`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-28-data-source-query/contract.md
docs/items/ITEM-28-data-source-query/behavior.md
docs/items/ITEM-28-data-source-query/README.md
docs/items/ITEM-28-data-source-query/work-orders/WO-ITEM-28-001.md
docs/items/ITEM-28-data-source-query/work-orders/WO-ITEM-28-001-B.md
packages/sdk/src/data-source/domain/statement-kind.ts
packages/sdk/test/item-28/fixtures/statement-kind.v1.json
packages/sdk/test/item-28/p0/statement-kind.test.ts
```

禁止改 001 整页页首为 ready；禁止改 08/10/12 产品文件；禁止改 001-A 产品文件。

root 闭集：`kind`。

## 5. Contract

### CTR-ITEM-28-014

**Surface：** `packages/sdk/src/data-source/domain/statement-kind.ts#classifyQueryStatementKindV1`。无 public export。

**输入 / 输出：** closed `{ kind }` → frozen `{ kind }` 或 `{ status:"error", code }`。

**稳定错误：** `DATA_QUERY_INVALID`。本切片不发 `DATA_QUERY_READ_ONLY_UNPROVEN`。

**Mock / 消费方：** focused `FX-ITEM-28-008`。后继 001 query。Memory ≠ Host。

**版本：** `1`。把 QueryLimits / driver I/O / 001 整页放进本切片，或把 28-001 / 10-002 / 08-004 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock。无 `Date`。`unknown` 合法。

## 7. 验收

`statement-kind.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-28-008",contractVersion:1,cases:[...]}`。至少：`read` 合法、`mutation` 合法、`unknown` 合法、第四字面非法、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-28/p0/statement-kind.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-28/p0/source-state.test.ts
git diff --check -- packages/sdk/src/data-source/domain/statement-kind.ts packages/sdk/test/item-28/fixtures/statement-kind.v1.json packages/sdk/test/item-28/p0/statement-kind.test.ts
```

DoD：仅本切片；QueryLimits/driver I/O=0；`unknown` 合法；001 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 QueryLimits / driver I/O，或把 28-001 / 10-002 / 08-004 标 ready 时停止 `contract_review`。若把 `unknown` 当错误，停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 001 页首。
