# WO-ITEM-19-001-I Memory export include-content domain（none|authorized，无 Host）

> 本页是 ACT-ITEM-19-001 的 **001-I** 唯一开工入口。实现者只读本页、CTR-ITEM-19-020、以及 `MemoryExportInput.includeContent` 二字面。不得从 001 整页 export Host、digest 或 001-A～H 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-19` / `ACT-ITEM-19-001` 切片 `19-001-I` / `CTR-ITEM-19-020` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | 纯 Domain `classifyMemoryExportIncludeContentV1`：闭集 `{ includeContent }`。**不覆盖** export Host、digest、001 整页 |
| 已完成前置 | `WO-ITEM-19-001-A`～`001-H` `done/accepted`。本刀不调用它们 |
| 直接后继 | [`WO-ITEM-19-001-J`](./WO-ITEM-19-001-J.md) 已验收 `done/accepted`。001 整页仍 blocked。不得把 19-001 / 10-002 / 08-004 标 ready |
| 迁移分类 | `全新实现` includeContent 分类；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` `includeContent = none \| authorized` | **closed**（本页收窄到 `MEMORY_INVALID_INPUT`） |
| `02` export Host / digest / redaction 算法 | **out of scope** |
| `03` 001-A～H / relation state | **out of scope** |
| `04` 10-002 / 08-004 / 19-001 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 7/7；001-H 回归 7/7；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。001 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 export Host / digest / redaction 算法。不得把 001 整页或 10-002 / 08-004 标 ready。未知字面与 extra-key 只发 `MEMORY_INVALID_INPUT`。

## 1. 功能与目标

给 Memory export 一条同步 Domain 分类：closed `{ includeContent }` → 冻结字面量或稳定错误。不写 persist，不算 digest，不读 Date。

合同已写死：

- `includeContent ∈ none | authorized`
- 本切片把未知字面钉到已有码 `MEMORY_INVALID_INPUT`，不发明 `MEMORY_INCLUDE_CONTENT_INVALID`
- 本切片不分类 `redactionProfile`（001-H 已验收）

extra-key / 缺字段 / 未知字面 / 禁止键 `redactionProfile` / `fingerprint` / `callback` / `execute` / `grant` / `path` / `scope` / `deadlineAt` → `MEMORY_INVALID_INPUT`。

成功 `{ status:"ok", value:{ includeContent } }`，递归 freeze。

### 1.1 非目标

export Host；digest；001-H redaction 产品文件；public facade。

## 2. 必要背景与系统边界

`MemoryExportInput.includeContent` 已写死二字面。CTR-ITEM-19-003 已命名 `MEMORY_INVALID_INPUT`。export Host / digest 仍归 001 整页。

ITEM-19 独占 `packages/sdk/src/memory/**` 与 `packages/sdk/test/item-19/**`。本刀产品代码只落在该 allowlist。

## 3. 架构位置与调用链

```text
classifyMemoryExportIncludeContentV1({ includeContent })
→ decode 闭集
→ none | authorized
→ frozen { includeContent } 或 MEMORY_INVALID_INPUT
```

无 I/O、无 Promise、无 `Date`。不 import export-redaction-profile / relation-kind。

### 3.1 只读 accepted source

`MemoryExportInput.includeContent`；CTR-ITEM-19-003 / 010。禁止发明 `MEMORY_INCLUDE_CONTENT_INVALID`。禁止占用 `FX-ITEM-19-001`～`016`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-19-memory/contract.md
docs/items/ITEM-19-memory/behavior.md
docs/items/ITEM-19-memory/README.md
docs/items/ITEM-19-memory/work-orders/WO-ITEM-19-001.md
docs/items/ITEM-19-memory/work-orders/WO-ITEM-19-001-I.md
packages/sdk/src/memory/domain/export-include-content.ts
packages/sdk/test/fixtures/item-19/export-include-content.v1.json
packages/sdk/test/item-19/p0/export-include-content.test.ts
```

禁止改 001 整页页首为 ready；禁止改 08/10/12/13/23 产品文件；禁止改 001-A～H 产品文件。

root 闭集：`includeContent`。

## 5. Contract

### CTR-ITEM-19-020

**Surface：** `packages/sdk/src/memory/domain/export-include-content.ts#classifyMemoryExportIncludeContentV1`。无 public export。

**输入 / 输出：** closed `{ includeContent }` → frozen `{ includeContent }` 或 `{ status:"error", code }`。

**稳定错误：** `MEMORY_INVALID_INPUT`。本切片不发 `MEMORY_SCOPE_DENIED` / `MEMORY_CONTENT_TOO_LARGE`。

**Mock / 消费方：** focused `FX-ITEM-19-017`。后继 001 export。Memory ≠ Host。

**版本：** `1`。把 export Host / digest / 001 整页放进本切片，或把 19-001 / 10-002 / 08-004 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock。无 `Date`。不写 persist。

## 7. 验收

`export-include-content.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-19-017",contractVersion:1,cases:[...]}`。至少：`none` 合法、`authorized` 合法、未知字面非法、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-19/p0/export-include-content.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-19/p0/export-redaction-profile.test.ts
git diff --check -- packages/sdk/src/memory/domain/export-include-content.ts packages/sdk/test/fixtures/item-19/export-include-content.v1.json packages/sdk/test/item-19/p0/export-include-content.test.ts
```

DoD：仅本切片；Host/digest=0；001 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 export Host / digest / redaction 算法，或把 19-001 / 10-002 / 08-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 001 页首。
