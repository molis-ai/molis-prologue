# WO-ITEM-19-001-H Memory export redaction-profile domain（standard|private，无 Host）

> 本页是 ACT-ITEM-19-001 的 **001-H** 唯一开工入口。实现者只读本页、CTR-ITEM-19-019、以及 `MemoryExportInput.redactionProfile` 二字面。不得从 001 整页 export Host、digest 或 001-A～G 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-19` / `ACT-ITEM-19-001` 切片 `19-001-H` / `CTR-ITEM-19-019` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | 纯 Domain `classifyMemoryExportRedactionProfileV1`：闭集 `{ redactionProfile }`。**不覆盖** export Host、digest、001 整页 |
| 已完成前置 | `WO-ITEM-19-001-A`～`001-G` `done/accepted`。本刀不调用它们 |
| 直接后继 | 001 整页仍 blocked。不得把 19-001 / 10-002 / 08-004 标 ready |
| 迁移分类 | `全新实现` redactionProfile 分类；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` `redactionProfile = standard \| private` | **closed**（本页收窄到 `MEMORY_INVALID_INPUT`） |
| `02` export Host / digest / includeContent | **out of scope** |
| `03` 001-A～G / relation state | **out of scope** |
| `04` 10-002 / 08-004 / 19-001 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 7/7；001-G 回归 9/9；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。001 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 export Host / digest / includeContent。不得把 001 整页或 10-002 / 08-004 标 ready。未知字面与 extra-key 只发 `MEMORY_INVALID_INPUT`。

## 1. 功能与目标

给 Memory export 一条同步 Domain 分类：closed `{ redactionProfile }` → 冻结字面量或稳定错误。不写 persist，不算 digest，不读 Date。

合同已写死：

- `redactionProfile ∈ standard | private`
- 本切片把未知字面钉到已有码 `MEMORY_INVALID_INPUT`，不发明 `MEMORY_REDACTION_INVALID`
- 本切片不分类 `includeContent`（那是下一字段）

extra-key / 缺字段 / 未知字面 / 禁止键 `includeContent` / `fingerprint` / `callback` / `execute` / `grant` / `path` / `scope` / `deadlineAt` → `MEMORY_INVALID_INPUT`。

成功 `{ status:"ok", value:{ redactionProfile } }`，递归 freeze。

### 1.1 非目标

export Host；digest；includeContent；001-A～G；public facade。

## 2. 必要背景与系统边界

`MemoryExportInput.redactionProfile` 已写死二字面。CTR-ITEM-19-003 已命名 `MEMORY_INVALID_INPUT`。export Host / digest 仍归 001 整页。

ITEM-19 独占 `packages/sdk/src/memory/**` 与 `packages/sdk/test/item-19/**`。本刀产品代码只落在该 allowlist。

## 3. 架构位置与调用链

```text
classifyMemoryExportRedactionProfileV1({ redactionProfile })
→ decode 闭集
→ standard | private
→ frozen { redactionProfile } 或 MEMORY_INVALID_INPUT
```

无 I/O、无 Promise、无 `Date`。不 import relation-kind / entry-state / tags。

### 3.1 只读 accepted source

`MemoryExportInput.redactionProfile`；CTR-ITEM-19-003 / 010。禁止发明 `MEMORY_REDACTION_INVALID`。禁止占用 `FX-ITEM-19-001`～`015`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-19-memory/contract.md
docs/items/ITEM-19-memory/behavior.md
docs/items/ITEM-19-memory/README.md
docs/items/ITEM-19-memory/work-orders/WO-ITEM-19-001.md
docs/items/ITEM-19-memory/work-orders/WO-ITEM-19-001-H.md
packages/sdk/src/memory/domain/export-redaction-profile.ts
packages/sdk/test/fixtures/item-19/export-redaction-profile.v1.json
packages/sdk/test/item-19/p0/export-redaction-profile.test.ts
```

禁止改 001 整页页首为 ready；禁止改 08/10/12/13/23 产品文件；禁止改 001-A～G 产品文件。

root 闭集：`redactionProfile`。

## 5. Contract

### CTR-ITEM-19-019

**Surface：** `packages/sdk/src/memory/domain/export-redaction-profile.ts#classifyMemoryExportRedactionProfileV1`。无 public export。

**输入 / 输出：** closed `{ redactionProfile }` → frozen `{ redactionProfile }` 或 `{ status:"error", code }`。

**稳定错误：** `MEMORY_INVALID_INPUT`。本切片不发 `MEMORY_SCOPE_DENIED` / `MEMORY_CONTENT_TOO_LARGE`。

**Mock / 消费方：** focused `FX-ITEM-19-016`。后继 001 export。Memory ≠ Host。

**版本：** `1`。把 export Host / digest / 001 整页放进本切片，或把 19-001 / 10-002 / 08-004 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock。无 `Date`。不写 persist。

## 7. 验收

`export-redaction-profile.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-19-016",contractVersion:1,cases:[...]}`。至少：`standard` 合法、`private` 合法、未知字面非法、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-19/p0/export-redaction-profile.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-19/p0/relation-kind.test.ts
git diff --check -- packages/sdk/src/memory/domain/export-redaction-profile.ts packages/sdk/test/fixtures/item-19/export-redaction-profile.v1.json packages/sdk/test/item-19/p0/export-redaction-profile.test.ts
```

DoD：仅本切片；Host/digest=0；001 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 export Host / digest / includeContent 算法，或把 19-001 / 10-002 / 08-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 001 页首。
