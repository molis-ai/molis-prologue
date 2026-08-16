# WO-ITEM-19-001-G Memory artifact-relation kind domain（evidence|source|derived-from|related，无 status 投影）

> 本页是 ACT-ITEM-19-001 的 **001-G** 唯一开工入口。实现者只读本页、CTR-ITEM-19-018、以及 `MemoryArtifactRelationSnapshot.relationKind` 四字面。不得从 001 整页 Artifact status、permission 或 fingerprint 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-19` / `ACT-ITEM-19-001` 切片 `19-001-G` / `CTR-ITEM-19-018` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P1` / `V1.x` |
| 覆盖 | 纯 Domain `classifyMemoryArtifactRelationKindV1`：闭集 `{ relationKind }`。**不覆盖** relation state、Artifact status、permission |
| 已完成前置 | `WO-ITEM-19-001-A`～`001-F` `done/accepted`。本刀不调用它们 |
| 直接后继 | 001 整页仍 blocked。不得把 19-001 / 23-001-A / 10-002 / 08-004 标 ready |
| 迁移分类 | `全新实现` relation kind 分类；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` `relationKind = evidence \| source \| derived-from \| related` | **closed**（本页收窄到 `MEMORY_INVALID_INPUT`） |
| `02` `MemoryArtifactRelationState` / ITEM-23 status | **out of scope** |
| `03` permission snapshot / fingerprint | **out of scope** |
| `04` 19-001 / 23-001-A / 10-002 / 08-004 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 9/9；001-F 回归 8/8；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。001 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 relation state / Artifact status / permission。不得把 001 / 23-001-A / 10-002 / 08-004 整页标 ready。未知字面一律 `MEMORY_INVALID_INPUT`，不发明 `MEMORY_RELATION_KIND_INVALID`。不分类 `active|stale|deleted|revoked|removed`。

## 1. 功能与目标

给 Memory→Artifact relation 一条同步 Domain 分类：closed `{ relationKind }` → 冻结字面量或稳定错误。不读 Artifact，不算 permission，不读 Date。

合同已写死：

- `relationKind ∈ evidence | source | derived-from | related`
- 本切片把未知字面钉到已有码 `MEMORY_INVALID_INPUT`，不发明 `MEMORY_RELATION_KIND_INVALID`
- 本切片不分类 `active|stale|deleted|revoked|removed`（那是 ITEM-23 status + permission 投影）

extra-key / 缺字段 / 未知字面 / 禁止键 `state` / `artifactRef` / `memoryRef` / `fingerprint` / `callback` / `execute` / `grant` / `permissionSnapshotRef` → `MEMORY_INVALID_INPUT`。

成功 `{ status:"ok", value:{ relationKind } }`，递归 freeze。

### 1.1 非目标

relation state；ITEM-23 Artifact status；permission；001-A～F；fingerprint；public facade。

## 2. 必要背景与系统边界

`MemoryArtifactRelationSnapshot.relationKind` 已写死四字面。Artifact entity/status 归 ITEM-23。本刀只分类字面量。

## 3. 架构位置与调用链

```text
classifyMemoryArtifactRelationKindV1({ relationKind })
→ decode 闭集
→ evidence | source | derived-from | related
→ frozen { relationKind } 或 MEMORY_INVALID_INPUT
```

无 I/O、无 Promise、无 `Date`。不 import entry-state / scope-delete-reason / ITEM-23。

### 3.1 只读 accepted source

`MemoryArtifactRelationSnapshot.relationKind`；CTR-ITEM-19-003。禁止发明 `MEMORY_RELATION_KIND_INVALID`。禁止占用 `FX-ITEM-19-001`～`014`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-19-memory/contract.md
docs/items/ITEM-19-memory/behavior.md
docs/items/ITEM-19-memory/README.md
docs/items/ITEM-19-memory/work-orders/WO-ITEM-19-001.md
docs/items/ITEM-19-memory/work-orders/WO-ITEM-19-001-G.md
packages/sdk/src/memory/domain/relation-kind.ts
packages/sdk/test/fixtures/item-19/relation-kind.v1.json
packages/sdk/test/item-19/p0/relation-kind.test.ts
```

禁止改 001 整页页首为 ready；禁止改 08/10/12/13/23 产品文件；禁止改 001-A～F 产品文件。

root 闭集：`relationKind`。

## 5. Contract

### CTR-ITEM-19-018

**Surface：** `packages/sdk/src/memory/domain/relation-kind.ts#classifyMemoryArtifactRelationKindV1`。无 public export。

**输入 / 输出：** closed `{ relationKind }` → frozen `{ relationKind }` 或 `{ status:"error", code }`。

**稳定错误：** `MEMORY_INVALID_INPUT`。本切片不发 `MEMORY_ARTIFACT_RELATION_DENIED`。

**Mock / 消费方：** focused `FX-ITEM-19-015`。后继 001 relation。Memory ≠ Host。

**版本：** `1`。把 relation state / Artifact status / 001 整页放进本切片，或把 19-001 / 23-001-A / 10-002 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock、Artifact。无 `Date`。

## 7. 验收

`relation-kind.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-19-015",contractVersion:1,cases:[...]}`。至少：`evidence` 合法、`source` 合法、`derived-from` 合法、`related` 合法、未知字面非法、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-19/p0/relation-kind.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-19/p0/scope-delete-reason.test.ts
git diff --check -- packages/sdk/src/memory/domain/relation-kind.ts packages/sdk/test/fixtures/item-19/relation-kind.v1.json packages/sdk/test/item-19/p0/relation-kind.test.ts
```

DoD：仅本切片；status/permission=0；001 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 relation state / Artifact status / fingerprint，或把 19-001 / 23-001-A / 10-002 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 001 页首。
