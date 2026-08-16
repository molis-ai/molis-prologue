# WO-ITEM-11-001-B Context classification domain（system|private|untrusted|public，无 builder / fingerprint）

> 本页是 ACT-ITEM-11-001 的 **001-B** 唯一开工入口。实现者只读本页、CTR-ITEM-11-015、以及 `ContextSourceSnapshot.classification` 四字面。不得从 001 整页 builder、001-A reduce、tokenizer 或 fingerprint 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-11` / `ACT-ITEM-11-001` 切片 `11-001-B` / `CTR-ITEM-11-015` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M4` |
| 覆盖 | 纯 Domain `classifyContextClassificationV1`：闭集 `{ classification }`。**不覆盖** reduce、builder、tokenizer、fingerprint |
| 已完成前置 | `WO-ITEM-11-001-A` `done/accepted`。本刀不调用它 |
| 直接后继 | 001 整页仍 blocked。不得把 11-001 / 11-002 / 08-004 / 13-004 标 ready |
| 迁移分类 | `全新实现` classification 分类；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` `classification = system \| private \| untrusted \| public` | **closed**（本页收窄到 `CONTEXT_PACK_INPUT_INVALID`） |
| `02` 001-A reduce / builder / tokenizer | **out of scope** |
| `03` fingerprint / path I/O | **out of scope** |
| `04` 11-001 / 11-002 / 08-004 / 13-004 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 9/9；001-A 回归 12/12；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。001 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 reduce / builder / tokenizer / fingerprint。不得把 001 / 002 / 08-004 / 13-004 整页标 ready。未知字面一律 `CONTEXT_PACK_INPUT_INVALID`，不发明 `CONTEXT_CLASSIFICATION_INVALID`，不发 `CONTEXT_SOURCE_DENIED`。

## 1. 功能与目标

给 ContextSource / ContextPack entry 一条同步 Domain 分类：closed `{ classification }` → 冻结字面或稳定错误。不读 Host，不算 digest，不读 Date。

合同已写死：`system|private|untrusted|public`。

- `classification` 必须是这四字面之一
- extra-key / 缺字段 / 非 string / 空串 / 未知字面 / 禁止键 `fingerprint` / `path` / `callback` / `execute` / `grant` / `rootRef` / `resourceRefs` / `kind` → `CONTEXT_PACK_INPUT_INVALID`

本切片不发 `CONTEXT_SOURCE_DENIED` / `CONTEXT_BUDGET_INVALID`。不发明 `CONTEXT_CLASSIFICATION_INVALID`。

成功 `{ status:"ok", value:{ classification } }`，递归 freeze。

### 1.1 非目标

001-A reduce；builder；tokenizer；fingerprint；path I/O；public facade。

## 2. 必要背景与系统边界

CTR-ITEM-11-001 已写死四字面。CTR-ITEM-11-013 已命名 `CONTEXT_PACK_INPUT_INVALID`。本刀只分类单字面。

ITEM-11 本刀产品代码落在 `packages/sdk/src/agent/domain/classification.ts` 与 `packages/sdk/test/item-11/**`。

## 3. 架构位置与调用链

```text
classifyContextClassificationV1({ classification })
→ decode 闭集
→ system|private|untrusted|public
→ frozen { classification } 或 CONTEXT_PACK_INPUT_INVALID
```

无 I/O、无 Promise、无 `Date`。不 import context-pack / rule-mode。

### 3.1 只读 accepted source

`ContextSourceSnapshot.classification`；CTR-ITEM-11-013。禁止发明 `CONTEXT_CLASSIFICATION_INVALID`。禁止占用 `FX-ITEM-11-001`～`009`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-11-context-instructions-compaction/contract.md
docs/items/ITEM-11-context-instructions-compaction/behavior.md
docs/items/ITEM-11-context-instructions-compaction/README.md
docs/items/ITEM-11-context-instructions-compaction/work-orders/WO-ITEM-11-001.md
docs/items/ITEM-11-context-instructions-compaction/work-orders/WO-ITEM-11-001-B.md
packages/sdk/src/agent/domain/classification.ts
packages/sdk/test/fixtures/item-11/classification.v1.json
packages/sdk/test/item-11/p0/classification.test.ts
```

禁止改 001 / 002 整页页首为 ready；禁止改 08/10/12/13 产品文件；禁止改 001-A / 002-A 产品文件。

root 闭集：`classification`。

## 5. Contract

### CTR-ITEM-11-015

**Surface：** `packages/sdk/src/agent/domain/classification.ts#classifyContextClassificationV1`。无 public export。

**输入 / 输出：** closed `{ classification }` → frozen `{ classification }` 或 `{ status:"error", code }`。

**稳定错误：** `CONTEXT_PACK_INPUT_INVALID`。本切片不发 `CONTEXT_SOURCE_DENIED`。

**Mock / 消费方：** focused `FX-ITEM-11-010`。后继 001 builder。Memory ≠ Host。

**版本：** `1`。把 reduce / fingerprint / 001 整页放进本切片，或把 11-001 / 08-004 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock、path。无 `Date`。

## 7. 验收

`classification.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-11-010",contractVersion:1,cases:[...]}`。至少：`system` 合法、`private` 合法、`untrusted` 合法、`public` 合法、未知字面非法、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-11/p0/classification.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-11/p0/context-pack-reduce.test.ts
git diff --check -- packages/sdk/src/agent/domain/classification.ts packages/sdk/test/fixtures/item-11/classification.v1.json packages/sdk/test/item-11/p0/classification.test.ts
```

DoD：仅本切片；reduce/fingerprint=0；001 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 reduce / tokenizer / fingerprint，或把 11-001 / 08-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 001 页首。
