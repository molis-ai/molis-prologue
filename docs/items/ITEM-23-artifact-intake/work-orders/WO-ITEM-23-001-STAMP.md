# WO-ITEM-23-001-STAMP Artifact snapshot 时间戳信封 Domain（无 Date / 无 fields / 无 persist）

> 本页是 ACT-ITEM-23-001 的 **001-STAMP** 唯一开工入口。实现者只读本页、CTR-ITEM-23-019、公共类型 `ArtifactSnapshot` 的 `typeRef`/`title`/`publication`/`ref`/`owner`/`createdAt`/`updatedAt`、已验收 [`001-OWNER`](./WO-ITEM-23-001-OWNER.md)、15-001-ID identity leftover。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ typeRef, title, publication, ref, owner, createdAt, updatedAt }` → **必须抽出** OWNER 五键。**不是** OWNER 再包一层 owner。**不是** 独立 `{ createdAt }` wrap。**不是** Date 解析器。**不是** fields schema。**不是** `contentRef` 可选 fallback。**不是** persist。**不是** classify 微 WO。**不得把 23-001-A / 001-B / 20-001 / 22-001-A / 28-001 / 31-001 整页标 ready。** 不得改 001-C / CORE / REF / OWNER / INTENT / POLICY 产品函数体。不得占用 `FX-ITEM-23-001`～`019`。字母名是 **`STAMP`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-23` / `ACT-ITEM-23-001` 切片 `23-001-STAMP` / `CTR-ITEM-23-019` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + OWNER 11/11；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M7` |
| 覆盖 | Domain `validateArtifactSnapshotStampV1`。**不覆盖** Date / fields / persist / contentRef / 转移表 / 001-A 整页 |
| 已完成前置 | `WO-ITEM-23-001-OWNER` `done/accepted`。本刀必须调用 OWNER。不得把 `createdAt` / `updatedAt` 喂给 OWNER。**禁止**调用 REF / CORE / INTENT / POLICY 产品 |
| 直接后继 | leftover snapshot contentRef 信封已由 [`WO-ITEM-23-001-ASSET`](./WO-ITEM-23-001-ASSET.md) 领取。leftover 转移表 / fields schema / persist / mutationHash 公式 / previewRef ResultResourceRef / ArtifactRelation 键仍开。001-A / 001-B 整页仍 blocked。不得把 23-001-A / 001-B / 20-001 / 22-001-A / 28-001 / 31-001 标 ready |
| 迁移分类 | `适配复用` 001-OWNER + identity leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 七键 `{ typeRef, title, publication, ref, owner, createdAt, updatedAt }` + OWNER + identity leftover | **closed**（本刀 leftover 钉） |
| `02` 转移表 / fields schema / persist | **out of scope** |
| `03` contentRef 可选 fallback / Date 解析 / mutationHash 公式 | **out of scope** |
| `04` 23-001-A / 001-B / 20-001 / 22-001-A / 28-001 / 31-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **snapshot 时间戳信封 Domain** 半边。不把 001-A 标 ready。转移 / fields / persist 仍开。禁止独立 `{ createdAt }` wrap。禁止发明 `ARTIFACT_STAMP_INVALID`。禁止 `new Date`。禁止可选 `{ contentRef }` 缺省退回。

OWNER 已收口五键，把 `createdAt` / `updatedAt` 当 extra。公共类型已写死两串。本刀 leftover 钉 identity，不解 ISO/Date。`fields` / `contentRef` / `relations` extra。本刀独立可观察：OWNER 合法五键对本刀非法。

## 1. 功能与目标

给 Artifact snapshot 一条同步 Domain：closed `{ typeRef, title, publication, ref, owner, createdAt, updatedAt }` → 冻结七键信封或稳定错误。不 persist，不解析 Date。

### 1.1 leftover 钉

根闭集恰好七键：`typeRef`、`title`、`publication`、`ref`、`owner`、`createdAt`、`updatedAt`。

优先级：根信封 → 抽出 OWNER 五键 → `validateArtifactSnapshotOwnerV1({ typeRef, title, publication, ref, owner })` → leftover 钉 `createdAt` identity → leftover 钉 `updatedAt` identity。

- **必须**调用 `validateArtifactSnapshotOwnerV1({ typeRef, title, publication, ref, owner })`。只传这五键。OWNER 错误原样返回（`ARTIFACT_SCHEMA_INVALID`）。**禁止**把 `createdAt` / `updatedAt` 喂给 OWNER
- **禁止**把同一根对象整包喂给 OWNER。这不是薄 concat
- **禁止**独立闭集 `{ createdAt }` 或 `{ updatedAt }`（identity wrap 过薄）。**禁止**独立 OWNER 五键 wrap（OWNER 已验收）
- `createdAt` leftover 钉 identity：非空 string，UTF-8 `1..256`，无 NUL，无 unpaired surrogate。**不**发明 ExactRef 正则。**不**解析 Date / ISO
- `updatedAt` leftover 钉同一 identity。不比较先后、不要求 `updatedAt >= createdAt`
- extra-key including `fields` / `contentRef` / `relations` / `sourceTrace` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `ARTIFACT_SCHEMA_INVALID`
- OWNER 合法五键缺 `createdAt`/`updatedAt` → 本刀 `ARTIFACT_SCHEMA_INVALID`（OWNER 会接受；本刀独立可观察）
- 本刀合法七键对 OWNER 非法（OWNER extra `createdAt`）
- **禁止**可选 `{ contentRef }` 缺省退回 STAMP。`contentRef` extra
- 不发明 `ARTIFACT_STAMP_INVALID` / `ARTIFACT_TIME_INVALID`
- **禁止** leftover 钉 Date 文法、fields schema、ArtifactRelation 键
- **禁止**调用 `validateArtifactSnapshotRefV1` / `validateArtifactSnapshotCoreV1` / `classifyArtifactPublicationV1` / `validateArtifactMutationIntentCoreV1` / `sha256Digest` / `new Date` / persist（REF/CORE 只经 OWNER）
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `skill/domain` / `mcp/domain`

缺必填 → `ARTIFACT_SCHEMA_INVALID`。

成功 `{ status:"ok", value:{ typeRef, title, publication, ref, owner, createdAt, updatedAt } }`，递归 freeze。五键用 OWNER frozen value。两串用 leftover 钉 identity。

### 1.2 非目标

Date 解析；fields；contentRef；persist；转移表；独立 `{ createdAt }`；001-A 整页。

## 2. 必要背景与系统边界

公共类型已写死 `ArtifactSnapshot.createdAt` / `updatedAt` 为 string。OWNER 把二者当 extra。本刀只组合 OWNER 与两串 identity，不 persist，不发明 ISO。架构 `classifyPath` 只认 `artifact/domain/`。不 import OWNER 以外的 snapshot 产品。

## 3. 架构位置与调用链

```text
validateArtifactSnapshotStampV1({ typeRef, title, publication, ref, owner, createdAt, updatedAt })
→ 根七键
→ validateArtifactSnapshotOwnerV1({ typeRef, title, publication, ref, owner })
→ createdAt / updatedAt identity
→ freeze 或 OWNER 错误原样
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`ArtifactSnapshot` 七键；001-OWNER；15-001-ID identity leftover；CTR-ITEM-23-003 `ARTIFACT_SCHEMA_INVALID`。禁止发明 `ARTIFACT_STAMP_INVALID`。禁止占用 `FX-ITEM-23-001`～`019`。禁止调用 REF / CORE / persist。禁止 `new Date`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-23-artifact-intake/contract.md
docs/items/ITEM-23-artifact-intake/behavior.md
docs/items/ITEM-23-artifact-intake/README.md
docs/items/ITEM-23-artifact-intake/work-orders/WO-ITEM-23-001-A.md
docs/items/ITEM-23-artifact-intake/work-orders/WO-ITEM-23-001-OWNER.md
docs/items/ITEM-23-artifact-intake/work-orders/WO-ITEM-23-001-STAMP.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/artifact/domain/snapshot-stamp.ts
packages/sdk/test/fixtures/item-23/snapshot-stamp.v1.json
packages/sdk/test/item-23/p0/snapshot-stamp.test.ts
```

禁止改 001-C / CORE / REF / OWNER / INTENT / POLICY 产品函数体。禁止占用 `FX-ITEM-23-001`～`019`。禁止把 23-001-A / 001-B / 20-001 / 22-001-A / 28-001 / 31-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。禁止 import `skill/domain` / `mcp/domain`。禁止改 ITEM-29 文档或 `delivery/domain` 产品。

禁止键：`fields` / `contentRef` / `relations` / `sourceTrace` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-23-019

**Surface：** `packages/sdk/src/artifact/domain/snapshot-stamp.ts#validateArtifactSnapshotStampV1`。无 public export。

**输入 / 输出：** closed `{ typeRef, title, publication, ref, owner, createdAt, updatedAt }` → frozen 同七键。

**稳定错误：** `ARTIFACT_SCHEMA_INVALID`。本切片不发 `ARTIFACT_STAMP_INVALID` / `ARTIFACT_OWNER_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-23-020`。001-OWNER 回归。不要冻 001-A 整页。

**版本：** `1`。Date 解析 / fields / persist / 独立 `{ createdAt }` / 整包喂 OWNER / 标 001-A ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。不比较先后。

## 7. 验收

`snapshot-stamp.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-23-020",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | OWNER 合法五键 + 非空 `createdAt`/`updatedAt` → `ok` |
| `extra-fields` | 根含 `fields` → `ARTIFACT_SCHEMA_INVALID` |
| `extra-content` | 根含 `contentRef` → `ARTIFACT_SCHEMA_INVALID` |
| `missing-created` | 无 `createdAt` → `ARTIFACT_SCHEMA_INVALID` |
| `missing-updated` | 无 `updatedAt` → `ARTIFACT_SCHEMA_INVALID` |
| `extra-root` | 根含 `persist` → `ARTIFACT_SCHEMA_INVALID` |
| `empty-created` | `createdAt=""` → `ARTIFACT_SCHEMA_INVALID` |
| `empty-updated` | `updatedAt=""` → `ARTIFACT_SCHEMA_INVALID` |

另证：源码含 `validateArtifactSnapshotOwnerV1` 调用；不得含 `validateArtifactSnapshotRefV1` / `new Date` / `ARTIFACT_STAMP_INVALID` / `sha256Digest` / `from "../../host` / `skill/domain` / `mcp/domain`。001-OWNER 回归仍绿。OWNER 合法五键对本刀非法。本刀合法七键对 OWNER 非法。`createdAt` 含 NUL 在 focused TS 另证，不进 JSON。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-23/p0/snapshot-stamp.test.ts packages/sdk/test/item-23/p0/snapshot-owner.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/artifact/domain/snapshot-stamp.ts packages/sdk/test/item-23/p0/snapshot-stamp.test.ts
git diff --check -- packages/sdk/src/artifact/domain/snapshot-stamp.ts packages/sdk/test/fixtures/item-23/snapshot-stamp.v1.json packages/sdk/test/item-23/p0/snapshot-stamp.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 OWNER；抽出子集，不整包喂；不 persist / digest / Date；不发明 `ARTIFACT_STAMP_INVALID`；不调 REF / CORE
- [x] legal-min 合法；extra fields/content/root；missing-created / missing-updated / empty-created / empty-updated 为 `ARTIFACT_SCHEMA_INVALID`
- [x] 不改 OWNER / REF 产品；23-001-A / 001-B / 20-001 / 22-001-A / 28-001 / 31-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 persist / Date 解析 / fields schema / 独立 `{ createdAt }` / 整包喂 OWNER / 把 23-001-A 或 29-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 23-001-A / 001-B / 20-001 / 22-001-A / 28-001 / 31-001 页首为 ready。
