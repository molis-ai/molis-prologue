# WO-ITEM-11-001-C Context-provenance-kind domain（五字面，无 reduce / fingerprint）

> 本页是 ACT-ITEM-11-001 的 **001-C** 唯一开工入口。实现者只读本页、CTR-ITEM-11-016、以及 `provenanceKind` 五字面。不得从 001 整页 builder、001-A reduce、tokenizer 或 fingerprint 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-11` / `ACT-ITEM-11-001` 切片 `11-001-C` / `CTR-ITEM-11-016` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M4` |
| 覆盖 | 纯 Domain `classifyContextProvenanceKindV1`：闭集 `{ provenanceKind }`。**不覆盖** reduce、builder、tokenizer、fingerprint |
| 已完成前置 | `WO-ITEM-11-001-A` / `001-B` `done/accepted`。本刀不调用它们，也不改 `context-pack.ts` |
| 直接后继 | [`WO-ITEM-11-001-D`](./WO-ITEM-11-001-D.md) 领取 TokenCountResult。001 整页仍 blocked |
| 迁移分类 | `全新实现` provenance kind 分类；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` `explicit-resource\|authorized-root\|memory\|transcript\|rule` 五字面 | **closed**（本页收窄到 `CONTEXT_PACK_INPUT_INVALID`） |
| `02` 001-A reduce / builder / tokenizer | **out of scope** |
| `03` fingerprint / path I/O | **out of scope** |
| `04` 11-001 / 11-002 / 08-004 / 13-004 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 10/10；001-B 回归 9/9；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。001 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 reduce / builder / tokenizer / fingerprint。不得把 001 整页标 ready。未知字面（含 `explicit_resource` / `explicitResource` / `source`）与 extra-key 只发 `CONTEXT_PACK_INPUT_INVALID`。

## 1. 功能与目标

给 ContextPack entry `provenanceKind` 一条同步 Domain 分类：closed `{ provenanceKind }` → 冻结字面或稳定错误。不读 Host，不算 digest，不读 Date。

合同已写死：

- `provenanceKind ∈ explicit-resource | authorized-root | memory | transcript | rule`
- 本切片把未知字面钉到已有码 `CONTEXT_PACK_INPUT_INVALID`，不发明 `CONTEXT_PROVENANCE_INVALID`
- 本切片不实现 reduce / builder / tokenizer
- `explicit_resource` / `explicitResource` / `source` 非法

extra-key / 缺字段 / 未知字面 / 禁止键 `fingerprint` / `path` / `callback` / `execute` / `grant` / `rootRef` / `resourceRefs` / `tokens` / `classification` → `CONTEXT_PACK_INPUT_INVALID`。

成功 `{ status:"ok", value:{ provenanceKind } }`，递归 freeze。

输入键钉 `{ provenanceKind }`，避免撞 001-B `{ classification }`。

### 1.1 非目标

001-A reduce；001-B classification；001 整页 builder；tokenizer / fingerprint。

## 2. 必要背景与系统边界

`ContextProvenanceKindV1` 已写死五字面。001-A reduce 只把它当 entry 字段。本刀抽出独立 classify，不改 `context-pack.ts`。

ITEM-11 独占 `packages/sdk/src/agent/**` 与 `packages/sdk/test/item-11/**`。本刀产品代码只落在该 allowlist。

## 3. 架构位置与调用链

```text
classifyContextProvenanceKindV1({ provenanceKind })
→ decode 闭集
→ explicit-resource|authorized-root|memory|transcript|rule
→ frozen { provenanceKind } 或 CONTEXT_PACK_INPUT_INVALID
```

无 I/O、无 Promise、无 `Date`。不 import `context-pack.ts` / `classification.ts` / application / Host。

### 3.1 只读 accepted source

`ContextProvenanceKindV1`；`CONTEXT_PACK_INPUT_INVALID`。禁止发明新码。禁止占用 `FX-ITEM-11-001`～`010`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-11-context-instructions-compaction/contract.md
docs/items/ITEM-11-context-instructions-compaction/behavior.md
docs/items/ITEM-11-context-instructions-compaction/README.md
docs/items/ITEM-11-context-instructions-compaction/work-orders/WO-ITEM-11-001.md
docs/items/ITEM-11-context-instructions-compaction/work-orders/WO-ITEM-11-001-C.md
packages/sdk/src/agent/domain/provenance-kind.ts
packages/sdk/test/fixtures/item-11/provenance-kind.v1.json
packages/sdk/test/item-11/p0/provenance-kind.test.ts
```

禁止改 001 / 002 整页页首为 ready；禁止改 `context-pack.ts` / 001-B 产品文件。

root 闭集：`provenanceKind`。

## 5. Contract

### CTR-ITEM-11-016

**Surface：** `packages/sdk/src/agent/domain/provenance-kind.ts#classifyContextProvenanceKindV1`。无 public export。

**输入 / 输出：** closed `{ provenanceKind }` → frozen `{ provenanceKind }` 或 `{ status:"error", code }`。

**稳定错误：** `CONTEXT_PACK_INPUT_INVALID`。本切片不发 Host 码。

**Mock / 消费方：** focused `FX-ITEM-11-011`。后继 001-A reduce。Memory ≠ Host。

**版本：** `1`。把 reduce / fingerprint / 001 整页放进本切片，或把 11-001 / 08-004 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock、path。无 `Date`。不写 persist。不实现 reduce。

## 7. 验收

`provenance-kind.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-11-011",contractVersion:1,cases:[...]}`。至少：五字面各合法、未知字面非法（含 `explicit_resource`）、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-11/p0/provenance-kind.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-11/p0/classification.test.ts
git diff --check -- packages/sdk/src/agent/domain/provenance-kind.ts packages/sdk/test/fixtures/item-11/provenance-kind.v1.json packages/sdk/test/item-11/p0/provenance-kind.test.ts
```

DoD：仅本切片；reduce / fingerprint=0；001 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 reduce / fingerprint / Host，或把 001 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 001 整页页首。
