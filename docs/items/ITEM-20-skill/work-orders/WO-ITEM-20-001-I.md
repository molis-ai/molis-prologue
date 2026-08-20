# WO-ITEM-20-001-I Skill source-entry kind domain（regular-file|directory|symlink|device，无 source I/O）

> 本页是 ACT-ITEM-20-001 的 **001-I** 唯一开工入口。实现者只读本页、CTR-ITEM-20-022、以及 `SkillSourceEntry.kind` 四字面。不得从 001 整页 source walk、fingerprint 或 001-F budget 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-20` / `ACT-ITEM-20-001` 切片 `20-001-I` / `CTR-ITEM-20-022` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | 纯 Domain `classifySkillSourceEntryKindV1`：闭集 `{ kind }`。**不覆盖** source walk、ignore、fingerprint |
| 已完成前置 | `WO-ITEM-20-001-A`～`001-H` `done/accepted`。本刀不调用它们 |
| 直接后继 | leftover SkillSourceEntry 信封已由 [`WO-ITEM-20-001-ENTRY`](./WO-ITEM-20-001-ENTRY.md) 关闭。001 整页仍 blocked。不得把 20-001 / 10-002 / 08-004 / 22-001-A / 28-001 / 31-001 / 23-001-A 标 ready |
| 迁移分类 | `全新实现` source-entry kind 分类；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` `SkillSourceEntry.kind = regular-file \| directory \| symlink \| device` | **closed**（本页收窄到 `SKILL_INVALID_MANIFEST`） |
| `02` 001 整页 source I/O / ignore 树 | **out of scope** |
| `03` 001-F budget / fingerprint | **out of scope** |
| `04` 10-002 / 08-004 / 20-001 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 9/9；001-H 回归 9/9；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。001 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 source I/O / fingerprint / ignore。不得把 001 / 10-002 / 08-004 整页标 ready。未知字面一律 `SKILL_INVALID_MANIFEST`，不发明 `SKILL_SOURCE_KIND_INVALID`。

## 1. 功能与目标

给 Skill source entry 一条同步 Domain 分类：closed `{ kind }` → 冻结字面量或稳定错误。不读 source，不算 digest，不读 Date。

合同已写死：

- `kind ∈ regular-file | directory | symlink | device`
- 本切片把未知字面钉到已有码 `SKILL_INVALID_MANIFEST`，不发明 `SKILL_SOURCE_KIND_INVALID`

extra-key / 缺字段 / 未知字面 / 禁止键 `sourceRef` / `contentHash` / `fingerprint` / `path` / `callback` / `execute` / `grant` / `byteLength` → `SKILL_INVALID_MANIFEST`。

成功 `{ status:"ok", value:{ kind } }`，递归 freeze。

### 1.1 非目标

source walk；ignore；symlink 跟随；fingerprint；001-F budget；改 001-A～H 产品文件；public facade。

## 2. 必要背景与系统边界

`SkillSourceEntry.kind` 已写死四字面。source I/O 与 fingerprint 仍归 001 整页。本刀只分类字面量。

## 3. 架构位置与调用链

```text
classifySkillSourceEntryKindV1({ kind })
→ decode 闭集
→ regular-file | directory | symlink | device
→ frozen { kind } 或 SKILL_INVALID_MANIFEST
```

无 I/O、无 Promise、无 `Date`。不 import discovery-budget / intent-state。

### 3.1 只读 accepted source

`SkillSourceEntry.kind`；CTR-ITEM-20-003。禁止发明 `SKILL_SOURCE_KIND_INVALID`。禁止占用 `FX-ITEM-20-001`～`019`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-20-skill/contract.md
docs/items/ITEM-20-skill/behavior.md
docs/items/ITEM-20-skill/README.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-I.md
packages/sdk/src/skill/domain/source-entry-kind.ts
packages/sdk/test/fixtures/item-20/source-entry-kind.v1.json
packages/sdk/test/item-20/p0/source-entry-kind.test.ts
```

禁止改 001 整页页首为 ready；禁止改 08/10/12/13 产品文件；禁止改 001-A～H 产品文件。

root 闭集：`kind`。

## 5. Contract

### CTR-ITEM-20-022

**Surface：** `packages/sdk/src/skill/domain/source-entry-kind.ts#classifySkillSourceEntryKindV1`。无 public export。

**输入 / 输出：** closed `{ kind }` → frozen `{ kind }` 或 `{ status:"error", code }`。

**稳定错误：** `SKILL_INVALID_MANIFEST`。本切片不发 `SKILL_SOURCE_DENIED`。

**Mock / 消费方：** focused `FX-ITEM-20-020`。后继 001 source walk。Memory ≠ Host。

**版本：** `1`。把 source I/O / fingerprint / 001 整页放进本切片，或把 20-001 / 10-002 / 08-004 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock、source。无 `Date`。不读文件。

## 7. 验收

`source-entry-kind.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-20-020",contractVersion:1,cases:[...]}`。至少：四字面各合法一案、未知字面非法、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-20/p0/source-entry-kind.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-20/p0/intent-state.test.ts
git diff --check -- packages/sdk/src/skill/domain/source-entry-kind.ts packages/sdk/test/fixtures/item-20/source-entry-kind.v1.json packages/sdk/test/item-20/p0/source-entry-kind.test.ts
```

DoD：仅本切片；source I/O=0；001 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 source I/O / fingerprint / ignore，或把 20-001 / 10-002 / 08-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 001 页首。
