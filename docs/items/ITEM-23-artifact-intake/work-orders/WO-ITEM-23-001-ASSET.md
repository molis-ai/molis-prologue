# WO-ITEM-23-001-ASSET Artifact snapshot contentRef 信封 Domain（无 fields / 无 persist / 无 Date）

> 本页是 ACT-ITEM-23-001 的 **001-ASSET** 唯一开工入口。实现者只读本页、CTR-ITEM-23-021、公共类型 `ArtifactSnapshot` 的 STAMP 七键 + `contentRef`、已验收 [`001-STAMP`](./WO-ITEM-23-001-STAMP.md)、20-001-INLINE ExactRef leftover。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ typeRef, title, publication, ref, owner, createdAt, updatedAt, contentRef }` → **必须抽出** STAMP 七键。**不是** STAMP 再包一层时间戳。**不是** 独立 `{ contentRef }` wrap。**不是** fields schema。**不是** 可选缺省退回 STAMP。**不是** persist。**不是** classify 微 WO。**不得把 23-001-A / 001-B / 20-001 / 22-001-A / 28-001 / 31-001 / 29-001 整页标 ready。** 不得改 001-C / CORE / REF / OWNER / INTENT / POLICY / STAMP / EXPIRE 产品函数体。不得占用 `FX-ITEM-23-001`～`021`。字母名是 **`ASSET`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-23` / `ACT-ITEM-23-001` 切片 `23-001-ASSET` / `CTR-ITEM-23-021` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + STAMP 12/12；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M7` |
| 覆盖 | Domain `validateArtifactSnapshotAssetV1`。**不覆盖** fields schema / persist / 转移表 / Date 比较 / 001-A 整页 |
| 已完成前置 | `WO-ITEM-23-001-STAMP` `done/accepted`。本刀必须调用 STAMP。不得把 `contentRef` 喂给 STAMP。**禁止**调用 OWNER / REF / CORE / EXPIRE / INTENT / POLICY |
| 直接后继 | leftover 转移表 / fields schema / persist / mutationHash 公式 / previewRef ResultResourceRef / ArtifactRelation 键仍开。001-A / 001-B 整页仍 blocked。不得把 23-001-A / 001-B / 20-001 / 22-001-A / 28-001 / 31-001 / 29-001 标 ready |
| 迁移分类 | `适配复用` 001-STAMP + INLINE ExactRef leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 八键 STAMP 七键 + `contentRef` ExactRef leftover | **closed**（本刀 leftover 钉） |
| `02` fields schema / persist / 转移表 | **out of scope** |
| `03` previewRef ResultResourceRef 键 / mutationHash 公式 | **out of scope** |
| `04` 23-001-A / 001-B / 20-001 / 22-001-A / 28-001 / 31-001 / 29-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **snapshot contentRef 信封 Domain** 半边。不把 001-A 标 ready。fields 仍 extra。禁止独立 `{ contentRef }` wrap。禁止可选缺省退回 STAMP（缺 `contentRef` 必须 `ARTIFACT_SCHEMA_INVALID`，不得当 STAMP 成功）。禁止发明 `ARTIFACT_ASSET_INVALID`。禁止发明 `ResultResourceRef` 外国 type。禁止 `new Date`。禁止调用 OWNER / REF / CORE / EXPIRE。

STAMP 已收口七键，把 `contentRef` 当 extra。公共类型写 `contentRef?: ResultResourceRef`。仓库无独立 `ResultResourceRef` 闭集；本刀 leftover 钉与 INLINE 同形的 `ExactRef<"result-resource">`。本刀独立可观察：STAMP 合法七键对本刀非法。本刀合法八键对 STAMP 非法。

## 1. 功能与目标

给 Artifact snapshot 一条同步 Domain：closed `{ typeRef, title, publication, ref, owner, createdAt, updatedAt, contentRef }` → 冻结八键信封或稳定错误。不解 fields，不 persist，不解析 Date。

### 1.1 leftover 钉

根闭集恰好八键：`typeRef`、`title`、`publication`、`ref`、`owner`、`createdAt`、`updatedAt`、`contentRef`。

优先级：根信封 → 抽出 STAMP 七键 → `validateArtifactSnapshotStampV1` → leftover 钉 `contentRef` ExactRef `"result-resource"`。

- **必须**调用 `validateArtifactSnapshotStampV1`。只传 STAMP 七键。STAMP / OWNER 错误原样返回。**禁止**把 `contentRef` 喂给 STAMP
- **禁止**把同一根对象整包喂给 STAMP。这不是薄 concat
- **禁止**独立闭集 `{ contentRef }`（ExactRef wrap 过薄）。**禁止**独立 STAMP 七键 wrap（STAMP 已验收）
- `contentRef` leftover 钉 `ExactRef<"result-resource">` 三键 `{ kind, id, revision }`：`kind==="result-resource"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` 整数 `1..2147483647` 非 `-0`
- 嵌套 ExactRef 读取走空 forbidden 集 `Object.freeze([])`，不得把根 FORBIDDEN 套到嵌套 `*.kind`
- 仓库无独立 `ResultResourceRef` 类型；与 20-001-INLINE leftover 同形，不发明外国 type
- extra-key including `fields` / `relations` / `sourceTrace` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` / `mutationHash` / `previewRef` → `ARTIFACT_SCHEMA_INVALID`
- STAMP 合法七键缺 `contentRef` → 本刀 `ARTIFACT_SCHEMA_INVALID`（STAMP 会接受；本刀独立可观察）
- 本刀合法八键对 STAMP 非法（STAMP extra `contentRef`）
- 不发明 `ARTIFACT_ASSET_INVALID` / `ARTIFACT_CONTENT_INVALID` / `ARTIFACT_STAMP_INVALID`
- **禁止** leftover 钉 fields schema、Date 文法、persist-intent tag
- **禁止**调用 `validateArtifactSnapshotOwnerV1` / `validateArtifactSnapshotRefV1` / `validateArtifactSnapshotCoreV1` / `validateArtifactMutationIntentExpiryV1` / `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `skill/domain` / `delivery/domain` / `plugin/domain`

缺必填 → `ARTIFACT_SCHEMA_INVALID`。

成功 `{ status:"ok", value:{ typeRef, title, publication, ref, owner, createdAt, updatedAt, contentRef } }`，递归 freeze。STAMP 七键用 STAMP frozen value。`contentRef` 递归 freeze。成功值不得含 `fields`。

### 1.2 非目标

fields schema；persist；Date 比较；独立 `{ contentRef }`；STAMP wrap；001-A 整页。

## 2. 必要背景与系统边界

公共类型已写 `contentRef?: ResultResourceRef`。本刀只验收带 contentRef 的 snapshot 变体；缺省不得退回 STAMP。架构 `classifyPath` 只认 `artifact/domain/`。不 import OWNER / EXPIRE 产品。

## 3. 架构位置与调用链

```text
validateArtifactSnapshotAssetV1({ typeRef, title, publication, ref, owner, createdAt, updatedAt, contentRef })
→ 根八键
→ validateArtifactSnapshotStampV1(STAMP 七键)
→ ExactRef result-resource
→ freeze 或 STAMP 错误原样
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`ArtifactSnapshot` STAMP 七键 + `contentRef`；001-STAMP；20-001-INLINE ExactRef leftover；CTR-ITEM-23-003 `ARTIFACT_SCHEMA_INVALID`。禁止发明 `ARTIFACT_ASSET_INVALID`。禁止占用 `FX-ITEM-23-001`～`021`。禁止调用 OWNER / REF / CORE / EXPIRE 产品。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-23-artifact-intake/contract.md
docs/items/ITEM-23-artifact-intake/behavior.md
docs/items/ITEM-23-artifact-intake/README.md
docs/items/ITEM-23-artifact-intake/work-orders/WO-ITEM-23-001-A.md
docs/items/ITEM-23-artifact-intake/work-orders/WO-ITEM-23-001-STAMP.md
docs/items/ITEM-23-artifact-intake/work-orders/WO-ITEM-23-001-EXPIRE.md
docs/items/ITEM-23-artifact-intake/work-orders/WO-ITEM-23-001-ASSET.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/artifact/domain/snapshot-asset.ts
packages/sdk/test/fixtures/item-23/snapshot-asset.v1.json
packages/sdk/test/item-23/p0/snapshot-asset.test.ts
```

禁止改 001-C / CORE / REF / OWNER / INTENT / POLICY / STAMP / EXPIRE 产品函数体。禁止占用 `FX-ITEM-23-001`～`021`。禁止把 23-001-A / 001-B / 20-001 / 22-001-A / 28-001 / 31-001 / 29-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。禁止 import `skill/domain` / `delivery/domain` / `plugin/domain`。禁止改 ITEM-20 文档或 `skill/domain` 产品。

禁止键：`fields` / `relations` / `sourceTrace` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` / `mutationHash` / `previewRef`。

## 5. Contract

### CTR-ITEM-23-021

**Surface：** `packages/sdk/src/artifact/domain/snapshot-asset.ts#validateArtifactSnapshotAssetV1`。无 public export。

**输入 / 输出：** closed 八键 → frozen STAMP 七键 + `contentRef`。

**稳定错误：** `ARTIFACT_SCHEMA_INVALID` 及 STAMP 原样码。本切片不发 `ARTIFACT_ASSET_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-23-022`。001-STAMP 回归。不要冻 001-A 整页。

**版本：** `1`。fields / persist / Date / 独立 `{ contentRef }` / 整包喂 STAMP / 可选缺省退回 STAMP / 标 001-A ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。不解 fields。不比较先后。

## 7. 验收

`snapshot-asset.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-23-022",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | STAMP 合法七键 + `contentRef.kind="result-resource"` + `id="res.1"` → `ok` |
| `extra-fields` | 根含 `fields` → `ARTIFACT_SCHEMA_INVALID` |
| `extra-persist` | 根含 `persist` → `ARTIFACT_SCHEMA_INVALID` |
| `missing-content` | 无 `contentRef`（STAMP 七键）→ `ARTIFACT_SCHEMA_INVALID` |
| `missing-created` | 无 `createdAt` → `ARTIFACT_SCHEMA_INVALID` |
| `wrong-kind` | `contentRef.kind="artifact"` → `ARTIFACT_SCHEMA_INVALID` |
| `extra-root` | 根含 `fingerprint` → `ARTIFACT_SCHEMA_INVALID` |
| `empty-created` | `createdAt=""` → `ARTIFACT_SCHEMA_INVALID` |

另证：源码含 `validateArtifactSnapshotStampV1` 调用；不得含 `validateArtifactSnapshotOwnerV1` / `validateArtifactSnapshotRefV1` / `validateArtifactSnapshotCoreV1` / `validateArtifactMutationIntentExpiryV1` / `new Date` / `ARTIFACT_ASSET_INVALID` / `sha256Digest` / `from "../../host` / `skill/domain` / `delivery/domain` / `plugin/domain`。001-STAMP 回归仍绿。STAMP 合法七键对本刀非法。本刀合法八键对 STAMP 非法。`contentRef.revision=-0` 在 focused TS 另证，不进 JSON。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-23/p0/snapshot-asset.test.ts packages/sdk/test/item-23/p0/snapshot-stamp.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/artifact/domain/snapshot-asset.ts packages/sdk/test/item-23/p0/snapshot-asset.test.ts
git diff --check -- packages/sdk/src/artifact/domain/snapshot-asset.ts packages/sdk/test/fixtures/item-23/snapshot-asset.v1.json packages/sdk/test/item-23/p0/snapshot-asset.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 STAMP；抽出子集，不整包喂；不 persist / digest / Date；不发明 `ARTIFACT_ASSET_INVALID`；缺 contentRef 不得退回 STAMP
- [x] legal-min 合法；extra fields/persist/root；missing-content / missing-created / wrong-kind / empty-created 为 `ARTIFACT_SCHEMA_INVALID`
- [x] 不改 STAMP / EXPIRE / OWNER 产品；23-001-A / 001-B / 20-001 / 22-001-A / 28-001 / 31-001 / 29-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 fields schema / persist / 独立 `{ contentRef }` / 整包喂 STAMP / 可选缺省退回 STAMP / 把 23-001-A 或 20-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 23-001-A / 001-B / 20-001 / 22-001-A / 28-001 / 31-001 / 29-001 页首为 ready。
