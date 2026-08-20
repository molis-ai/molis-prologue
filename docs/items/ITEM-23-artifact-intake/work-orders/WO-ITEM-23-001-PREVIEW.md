# WO-ITEM-23-001-PREVIEW Artifact mutation intent previewRef 信封 Domain（无 mutationHash / 无 persist / 无 Date）

> 本页是 ACT-ITEM-23-001 的 **001-PREVIEW** 唯一开工入口。实现者只读本页、CTR-ITEM-23-022、公共类型 `ArtifactMutationIntent` 的 EXPIRE 五键 + `previewRef`、已验收 [`001-EXPIRE`](./WO-ITEM-23-001-EXPIRE.md)、20-001-INLINE / 23-001-ASSET ExactRef leftover。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ ref, artifactRef, expectedRevision, policyRevision, expiresAt, previewRef }` → **必须抽出** EXPIRE 五键。**不是** EXPIRE 再包一层 expiresAt。**不是** 独立 `{ previewRef }` wrap。**不是** mutationHash digest。**不是** 可选缺省退回 EXPIRE。**不是** persist。**不是** classify 微 WO。**不得把 23-001-A / 001-B / 20-001 / 22-001-A / 28-001 / 31-001 / 29-001 整页标 ready。** 不得改 001-C / CORE / REF / OWNER / INTENT / POLICY / STAMP / EXPIRE / ASSET 产品函数体。不得占用 `FX-ITEM-23-001`～`022`。字母名是 **`PREVIEW`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-23` / `ACT-ITEM-23-001` 切片 `23-001-PREVIEW` / `CTR-ITEM-23-022` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + EXPIRE 12/12；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M7` |
| 覆盖 | Domain `validateArtifactMutationIntentPreviewV1`。**不覆盖** mutationHash 公式 / persist / 转移表 / fields / Date 比较 / 001-A 整页 |
| 已完成前置 | `WO-ITEM-23-001-EXPIRE` `done/accepted`。本刀必须调用 EXPIRE。不得把 `previewRef` 喂给 EXPIRE。**禁止**调用 POLICY / INTENT / OWNER / STAMP / ASSET / REF / CORE |
| 直接后继 | leftover 转移表 / fields schema / persist / mutationHash 公式 / ArtifactRelation 键仍开。001-A / 001-B 整页仍 blocked。不得把 23-001-A / 001-B / 20-001 / 22-001-A / 28-001 / 31-001 / 29-001 标 ready |
| 迁移分类 | `适配复用` 001-EXPIRE + INLINE/ASSET ExactRef leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 六键 EXPIRE 五键 + `previewRef` ExactRef leftover | **closed**（本刀 leftover 钉） |
| `02` mutationHash 公式 / fields schema / persist / 转移表 | **out of scope** |
| `03` ArtifactRelation 键 / Date 先后比较 | **out of scope** |
| `04` 23-001-A / 001-B / 20-001 / 22-001-A / 28-001 / 31-001 / 29-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **mutation intent previewRef 信封 Domain** 半边。不把 001-A 标 ready。mutationHash 仍 extra。禁止独立 `{ previewRef }` wrap。禁止可选缺省退回 EXPIRE（缺 `previewRef` 必须 `ARTIFACT_SCHEMA_INVALID`，不得当 EXPIRE 成功）。禁止发明 `ARTIFACT_PREVIEW_INVALID`。禁止发明 `ARTIFACT_INTENT_EXPIRED`。禁止发明 `ResultResourceRef` 外国 type。禁止 `new Date`。禁止调用 POLICY / INTENT / OWNER / STAMP / ASSET。

EXPIRE 已收口五键，把 `previewRef` 当 extra。公共类型写 `previewRef: ResultResourceRef`。仓库无独立 `ResultResourceRef` 闭集；本刀 leftover 钉与 INLINE / ASSET 同形的 `ExactRef<"result-resource">`。`mutationHash` extra。本刀独立可观察：EXPIRE 合法五键对本刀非法。本刀合法六键对 EXPIRE 非法。

## 1. 功能与目标

给 Artifact mutation intent 一条同步 Domain：closed `{ ref, artifactRef, expectedRevision, policyRevision, expiresAt, previewRef }` → 冻结六键信封或稳定错误。不算 digest，不 persist，不解析 Date。

### 1.1 leftover 钉

根闭集恰好六键：`ref`、`artifactRef`、`expectedRevision`、`policyRevision`、`expiresAt`、`previewRef`。

优先级：根信封 → 抽出 EXPIRE 五键 → `validateArtifactMutationIntentExpiryV1` → leftover 钉 `previewRef` ExactRef `"result-resource"`。

- **必须**调用 `validateArtifactMutationIntentExpiryV1`。只传 EXPIRE 五键。EXPIRE / POLICY 错误原样返回。**禁止**把 `previewRef` 喂给 EXPIRE
- **禁止**把同一根对象整包喂给 EXPIRE。这不是薄 concat
- **禁止**独立闭集 `{ previewRef }`（ExactRef wrap 过薄）。**禁止**独立 EXPIRE 五键 wrap（EXPIRE 已验收）
- `previewRef` leftover 钉 `ExactRef<"result-resource">` 三键 `{ kind, id, revision }`：`kind==="result-resource"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` 整数 `1..2147483647` 非 `-0`
- 嵌套 ExactRef 读取走空 forbidden 集 `Object.freeze([])`，不得把根 FORBIDDEN 套到嵌套 `*.kind`
- 仓库无独立 `ResultResourceRef` 类型；与 20-001-INLINE / 23-001-ASSET leftover 同形，不发明外国 type
- extra-key including `mutationHash` / `fields` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `ARTIFACT_SCHEMA_INVALID`
- EXPIRE 合法五键缺 `previewRef` → 本刀 `ARTIFACT_SCHEMA_INVALID`（EXPIRE 会接受；本刀独立可观察）
- 本刀合法六键对 EXPIRE 非法（EXPIRE extra `previewRef`）
- 不发明 `ARTIFACT_PREVIEW_INVALID` / `ARTIFACT_INTENT_EXPIRED` / `ARTIFACT_ASSET_INVALID`
- **禁止** leftover 钉 mutationHash 公式、Date 文法、persist-intent tag
- **禁止**调用 `validateArtifactMutationIntentPolicyV1` / `validateArtifactMutationIntentCoreV1` / `validateArtifactSnapshotStampV1` / `validateArtifactSnapshotAssetV1` / `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `skill/domain` / `delivery/domain` / `plugin/domain` / `ui-control/domain`

缺必填 → `ARTIFACT_SCHEMA_INVALID`。

成功 `{ status:"ok", value:{ ref, artifactRef, expectedRevision, policyRevision, expiresAt, previewRef } }`，递归 freeze。EXPIRE 五键用 EXPIRE frozen value。`previewRef` 递归 freeze。成功值不得含 `mutationHash`。

### 1.2 非目标

mutationHash 公式；persist；Date 比较；独立 `{ previewRef }`；EXPIRE wrap；001-A 整页。

## 2. 必要背景与系统边界

公共类型已写 `previewRef: ResultResourceRef`。本刀只验收带 previewRef 的 intent 变体；缺省不得退回 EXPIRE。架构 `classifyPath` 只认 `artifact/domain/`。不 import EXPIRE 以外的产品。

## 3. 架构位置与调用链

```text
validateArtifactMutationIntentPreviewV1({ ref, artifactRef, expectedRevision, policyRevision, expiresAt, previewRef })
→ 根六键
→ validateArtifactMutationIntentExpiryV1(EXPIRE 五键)
→ ExactRef result-resource
→ freeze 或 EXPIRE 错误原样
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`ArtifactMutationIntent` EXPIRE 五键 + `previewRef`；001-EXPIRE；20-001-INLINE / 23-001-ASSET ExactRef leftover；CTR-ITEM-23-003 `ARTIFACT_SCHEMA_INVALID`。禁止发明 `ARTIFACT_PREVIEW_INVALID`。禁止占用 `FX-ITEM-23-001`～`022`。禁止调用 POLICY / INTENT / OWNER / STAMP / ASSET 产品。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-23-artifact-intake/contract.md
docs/items/ITEM-23-artifact-intake/behavior.md
docs/items/ITEM-23-artifact-intake/README.md
docs/items/ITEM-23-artifact-intake/work-orders/WO-ITEM-23-001-A.md
docs/items/ITEM-23-artifact-intake/work-orders/WO-ITEM-23-001-EXPIRE.md
docs/items/ITEM-23-artifact-intake/work-orders/WO-ITEM-23-001-PREVIEW.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/artifact/domain/mutation-intent-preview.ts
packages/sdk/test/fixtures/item-23/mutation-intent-preview.v1.json
packages/sdk/test/item-23/p0/mutation-intent-preview.test.ts
```

禁止改 001-C / CORE / REF / OWNER / INTENT / POLICY / STAMP / EXPIRE / ASSET 产品函数体。禁止占用 `FX-ITEM-23-001`～`022`。禁止把 23-001-A / 001-B / 20-001 / 22-001-A / 28-001 / 31-001 / 29-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。禁止 import `skill/domain` / `delivery/domain` / `plugin/domain` / `ui-control/domain`。禁止改 ITEM-29 文档或 `delivery/domain` 产品。

禁止键：`mutationHash` / `fields` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-23-022

**Surface：** `packages/sdk/src/artifact/domain/mutation-intent-preview.ts#validateArtifactMutationIntentPreviewV1`。无 public export。

**输入 / 输出：** closed 六键 → frozen EXPIRE 五键 + `previewRef`。

**稳定错误：** `ARTIFACT_SCHEMA_INVALID` 及 EXPIRE 原样码。本切片不发 `ARTIFACT_PREVIEW_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-23-023`。001-EXPIRE 回归。不要冻 001-A 整页。

**版本：** `1`。mutationHash / persist / Date / 独立 `{ previewRef }` / 整包喂 EXPIRE / 缺 previewRef 缺省退回 EXPIRE / 标 001-A ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。不解 Date。不比较先后。

## 7. 验收

`mutation-intent-preview.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-23-023",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | EXPIRE 合法五键 + `previewRef.kind="result-resource"` + `id="res.1"` → `ok` |
| `extra-hash` | 根含 `mutationHash` → `ARTIFACT_SCHEMA_INVALID` |
| `extra-persist` | 根含 `persist` → `ARTIFACT_SCHEMA_INVALID` |
| `missing-preview` | 无 `previewRef`（EXPIRE 五键）→ `ARTIFACT_SCHEMA_INVALID` |
| `missing-expiry` | 无 `expiresAt` → `ARTIFACT_SCHEMA_INVALID` |
| `wrong-kind` | `previewRef.kind="artifact"` → `ARTIFACT_SCHEMA_INVALID` |
| `extra-root` | 根含 `fingerprint` → `ARTIFACT_SCHEMA_INVALID` |
| `empty-expiry` | `expiresAt=""` → `ARTIFACT_SCHEMA_INVALID` |

另证：源码含 `validateArtifactMutationIntentExpiryV1` 调用；不得含 `validateArtifactMutationIntentPolicyV1` / `validateArtifactMutationIntentCoreV1` / `validateArtifactSnapshotStampV1` / `validateArtifactSnapshotAssetV1` / `new Date` / `ARTIFACT_PREVIEW_INVALID` / `ARTIFACT_INTENT_EXPIRED` / `sha256Digest` / `from "../../host` / `skill/domain` / `delivery/domain` / `plugin/domain` / `ui-control/domain`。001-EXPIRE 回归仍绿。EXPIRE 合法五键对本刀非法。本刀合法六键对 EXPIRE 非法。`previewRef.revision=-0` 在 focused TS 另证，不进 JSON。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-23/p0/mutation-intent-preview.test.ts packages/sdk/test/item-23/p0/mutation-intent-expiry.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/artifact/domain/mutation-intent-preview.ts packages/sdk/test/item-23/p0/mutation-intent-preview.test.ts
git diff --check -- packages/sdk/src/artifact/domain/mutation-intent-preview.ts packages/sdk/test/fixtures/item-23/mutation-intent-preview.v1.json packages/sdk/test/item-23/p0/mutation-intent-preview.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 EXPIRE；抽出子集，不整包喂；不 persist / digest / Date；不发明 `ARTIFACT_PREVIEW_INVALID`；缺 previewRef 不得退回 EXPIRE；不解 mutationHash
- [x] legal-min 合法；extra hash/persist/root；missing-preview / missing-expiry / wrong-kind / empty-expiry 为 `ARTIFACT_SCHEMA_INVALID`
- [x] 不改 EXPIRE / POLICY / INTENT / ASSET 产品；23-001-A / 001-B / 20-001 / 22-001-A / 28-001 / 31-001 / 29-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 mutationHash 公式 / persist / 独立 `{ previewRef }` / 整包喂 EXPIRE / 缺 previewRef 缺省退回 EXPIRE / 把 23-001-A 或 20-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 23-001-A / 001-B / 20-001 / 22-001-A / 28-001 / 31-001 / 29-001 页首为 ready。
