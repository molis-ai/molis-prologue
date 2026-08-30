# WO-ITEM-23-001-HASH Artifact mutation intent JOIN+mutationHash 信封 Domain（抽出 JOIN / identity 1..256 / 无 digest）

> 本页是 ACT-ITEM-23-001 的 **001-HASH** 唯一开工入口。实现者只读本页、CTR-ITEM-23-025、公共类型 `ArtifactMutationIntent` 的 JOIN 五键 + `mutationHash`、已验收 [`001-JOIN`](./WO-ITEM-23-001-JOIN.md)、已验收 [`001-POLICY`](./WO-ITEM-23-001-POLICY.md) identity 界。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ ref, artifactRef, expectedRevision, policyRevision, previewRef, mutationHash }` → **必须抽出** JOIN 五键。**不是** JOIN 再包一层 previewRef。**不是** 独立 `{ mutationHash }` wrap。**不是** wrapping JOIN leftover-pin previewRef。**不是** wrapping PREVIEW leftover-pin mutationHash。**不是** leftover 钉 mutationHash digest tag/FRAME。**不是** leftover 钉 persist。**不是** leftover 钉 fields schema。**不是** 001-A 整页。**不得把 23-001-A / 001-B / 20-001 / 01-012 整页标 ready。** 不得改 001-C / CORE / REF / OWNER / INTENT / POLICY / STAMP / EXPIRE / ASSET / PREVIEW / JOIN 产品函数体。不得占用 `FX-ITEM-23-001`～`024`。字母名是 **`HASH`**。路径 `WO-ITEM-23-001-HASH`。不得用 JOIN。不得用 DIGEST。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-23` / `ACT-ITEM-23-001` 切片 `23-001-HASH` / `CTR-ITEM-23-025` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| Contract review | fresh scoped A 级 r1 `ACCEPT 0/0/0` |
| Implementation review | fresh scoped A 级 `ACCEPT 0/0/0` |
| 优先级 / Milestone | `P0` / `M7` |
| 覆盖 | Domain `validateArtifactMutationIntentHashV1`。**不覆盖** mutationHash digest tag / persist / fields / wrapping JOIN leftover-pin previewRef / wrapping PREVIEW leftover-pin mutationHash / 001-A 整页 |
| 已完成前置 | `WO-ITEM-23-001-JOIN` `done/accepted`。本刀必须调用 JOIN。不得把 `mutationHash` 喂给 JOIN。**禁止**调用 PREVIEW / EXPIRE / POLICY / INTENT / kernel `validateExactRef` / `sha256Digest` |
| 直接后继 | leftover digest tag / fields schema / persist / ArtifactRelation / 转移表仍开。001-A / 001-B 整页仍 blocked。不得把 23-001-A / 001-B / 20-001 / 01-012 标 ready |
| 迁移分类 | `适配复用` JOIN 抽出纪律 + identity leftover（UTF-8 `1..256`，无 NUL / unpaired surrogate）；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 六键 JOIN 五键 + `mutationHash` identity leftover | **closed**（本刀 leftover 钉 UTF-8 `1..256`，无 NUL / unpaired surrogate；不算 digest） |
| `02` digest tag / fields schema / persist / 转移表 | **out of scope** |
| `03` wrapping JOIN leftover-pin previewRef / wrapping PREVIEW leftover-pin mutationHash / 独立 `{ mutationHash }` / 缺 mutationHash 退回 JOIN | **out of scope** |
| `04` 23-001-A / 001-B / 20-001 / 01-012 整页 | **out of scope** |

本页关闭 001 leftover 的 **mutation intent JOIN+mutationHash 信封 Domain** 半边。不把 001-A 标 ready。digest tag / fields / persist / 转移表仍开。禁止独立 `{ mutationHash }` wrap。禁止可选缺省退回 JOIN（缺 `mutationHash` 必须 `ARTIFACT_SCHEMA_INVALID`）。禁止发明 `ARTIFACT_HASH_INVALID` / `ARTIFACT_DIGEST_INVALID` / `ARTIFACT_JOIN_INVALID`。禁止 leftover 钉 persist。禁止 leftover 钉 digest tag。禁止 wrapping JOIN leftover-pin previewRef。禁止 wrapping PREVIEW leftover-pin mutationHash。禁止 dual-required。禁止调用 PREVIEW / EXPIRE / POLICY / INTENT / kernel `validateExactRef`。禁止 `new Date`。禁止 `sha256Digest`。

JOIN 已收口五键，把 `mutationHash` 当 extra（FORBIDDEN 含 `mutationHash`）。公共类型 `ArtifactMutationIntent.mutationHash` 已写 `string`；公式未钉，禁止发明 digest。本刀 leftover 钉该 identity 为 intent 信封必填键（sequential **一枚 NEW 键**）。`persist` / `expiresAt` 仍 extra。本刀独立可观察：JOIN 合法五键对本刀非法。本刀合法六键对 JOIN 非法。缺 `mutationHash` 不得退回 JOIN。缺 `previewRef` 必须 `ARTIFACT_SCHEMA_INVALID`，不得 wrapping JOIN leftover-pin mutationHash。PREVIEW 合法六键对本刀非法。

## 1. 功能与目标

给 Artifact mutation intent 一条同步 Domain：closed 六键 → 抽出 JOIN 五键，leftover 钉 `mutationHash` identity UTF-8 `1..256`，冻结 JOIN 成功值 + `mutationHash` 或稳定错误。不算 digest，不 persist。

### 1.1 leftover 钉

根闭集恰好六键：`{ ref, artifactRef, expectedRevision, policyRevision, previewRef, mutationHash }`。

LEGAL_HASH = LEGAL_JOIN + `mutationHash:"hash.1"`。LEGAL_JOIN 取自 `FX-ITEM-23-024` `legal-min`。

- **必须**调用 `validateArtifactMutationIntentJoinV1`。只传 JOIN 五键。JOIN 错误原样返回。**禁止**把 `mutationHash` 放进喂给 JOIN 的对象
- **禁止**整包喂 JOIN。**禁止**独立 `{ mutationHash }`。**禁止**调用 `validateArtifactMutationIntentPreviewV1` / `validateArtifactMutationIntentExpiryV1` / `validateArtifactMutationIntentPolicyV1` / `validateExactRef` / `sha256Digest` / `new Date`
- `mutationHash` leftover 钉 identity：非空 string，UTF-8 `1..256`，无 NUL，无 unpaired surrogate。本刀本地检查。不算 digest
- extra including `expiresAt` / `persist` / `fields` / `fingerprint` / `callback` / `execute` / `grant` / `path` → `ARTIFACT_SCHEMA_INVALID`
- JOIN 合法五键缺 `mutationHash` → 本刀 `ARTIFACT_SCHEMA_INVALID`
- 本刀合法六键对 JOIN 非法
- 缺 `previewRef` 不得 wrapping JOIN leftover-pin mutationHash
- PREVIEW 合法六键对本刀非法
- 空串 / 超长 / NUL / unpaired surrogate → `ARTIFACT_SCHEMA_INVALID`
- 不发明 `ARTIFACT_HASH_INVALID` / `ARTIFACT_DIGEST_INVALID` / `ARTIFACT_JOIN_INVALID`
- **禁止** leftover 钉 persist / Date / digest tag / fields
- **禁止** wrapping JOIN leftover-pin previewRef
- **禁止** wrapping PREVIEW leftover-pin mutationHash
- **禁止** dual-required。本刀只 NEW `mutationHash`

成功 `{ status:"ok", value:{ ref, artifactRef, expectedRevision, policyRevision, previewRef, mutationHash } }`，前五键为 JOIN frozen 成功值。成功值不得含 `persist` / `expiresAt`。

调用顺序：根六键 → 抽出 JOIN 五键 → `validateArtifactMutationIntentJoinV1` → identity 检查 `mutationHash`。JOIN 失败不得再验 hash。

### 1.2 非目标

digest tag；persist；fields schema；抽出 PREVIEW；独立 `{ mutationHash }` wrap；缺 mutationHash 退回 JOIN；wrapping JOIN leftover-pin previewRef；wrapping PREVIEW leftover-pin mutationHash；001-A 整页。

## 2. 必要背景与系统边界

公共类型已写死 `mutationHash: string`；公式未钉。JOIN FORBIDDEN 含 `mutationHash`。架构 `classifyPath` 只认 `artifact/core/domain/`。JOIN 五键信封保持关闭。本刀不解 persist / digest / Date。不发 `ARTIFACT_HASH_INVALID`。

## 3. 架构位置与调用链

```text
validateArtifactMutationIntentHashV1(LEGAL_HASH)
→ 根六键
→ extract JOIN 五键
→ validateArtifactMutationIntentJoinV1
→ mutationHash identity UTF-8 1..256
→ freeze JOIN value + mutationHash
   或 ARTIFACT_SCHEMA_INVALID / JOIN 原样码
```

无 public facade。无 Promise。无 Port。Owner：ITEM-23 Domain。上游：JOIN。下游：focused 测试。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-23-artifact-intake/contract.md
docs/items/ITEM-23-artifact-intake/behavior.md
docs/items/ITEM-23-artifact-intake/README.md
docs/items/ITEM-23-artifact-intake/work-orders/WO-ITEM-23-001-A.md
docs/items/ITEM-23-artifact-intake/work-orders/WO-ITEM-23-001-JOIN.md
docs/items/ITEM-23-artifact-intake/work-orders/WO-ITEM-23-001-HASH.md
docs/items/ITEM-01-repository-governance/roadmap.md
GOAL.md
packages/sdk/src/artifact/core/domain/mutation-intent-hash.ts
packages/sdk/src/artifact/core/index.ts
packages/sdk/test/fixtures/item-23/mutation-intent-hash.v1.json
packages/sdk/test/item-23/p0/mutation-intent-hash.test.ts
```

禁止改 001-C / CORE / REF / OWNER / INTENT / POLICY / STAMP / EXPIRE / ASSET / PREVIEW / JOIN 产品函数体。禁止占用 `FX-ITEM-23-001`～`024`。禁止把 23-001-A / 001-B / 20-001 / 01-012 整页标 ready。数字字面不得下划线。禁止 import `session/domain` / `hooks/domain` / `skill/domain`。

禁止键：`expiresAt` / `fields` / `contentRef` / `owner` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-23-025

**Surface：** `packages/sdk/src/artifact/core/domain/mutation-intent-hash.ts#validateArtifactMutationIntentHashV1`。无 public export。

**输入 / 输出：** closed 六键 → frozen JOIN 成功值 + `mutationHash`。`mutationHash` leftover identity UTF-8 `1..256`，无 NUL / unpaired surrogate。不算 digest。

**稳定错误：** `ARTIFACT_SCHEMA_INVALID` 及 JOIN 原样码。本切片不发 `ARTIFACT_HASH_INVALID` / `ARTIFACT_DIGEST_INVALID` / `ARTIFACT_JOIN_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-23-025`。JOIN 回归。不要冻 001-A 整页。

**版本：** `1`。digest tag / persist / wrapping JOIN leftover-pin previewRef / wrapping PREVIEW leftover-pin mutationHash / 独立 `{ mutationHash }` / 整包喂 JOIN / 缺 mutationHash 退回 JOIN / 标 001-A ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。

### BEH-ITEM-23-011

Given JOIN 合法五键 + `mutationHash` identity，When `validateArtifactMutationIntentHashV1`，Then frozen 六键。Given 缺 `mutationHash` 或 extra `persist` / `expiresAt`，Then `ARTIFACT_SCHEMA_INVALID`。Host command 增量=0。

## 7. 验收

`mutation-intent-hash.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-23-025",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | JOIN 五键 + `mutationHash="hash.1"` → `ok` |
| `extra-persist` | 根含 `persist` → `ARTIFACT_SCHEMA_INVALID` |
| `missing-hash` | 无 `mutationHash`（JOIN 五键）→ `ARTIFACT_SCHEMA_INVALID` |
| `missing-preview` | 有 `mutationHash`、无 `previewRef` → `ARTIFACT_SCHEMA_INVALID` |
| `empty-hash` | `mutationHash=""` → `ARTIFACT_SCHEMA_INVALID` |
| `extra-expire` | 根含 `expiresAt` → `ARTIFACT_SCHEMA_INVALID` |
| `extra-execute` | 根含 `execute` → `ARTIFACT_SCHEMA_INVALID` |

另证：源码必须含 `validateArtifactMutationIntentJoinV1`。源码不得含 `validateArtifactMutationIntentPreviewV1` / `validateArtifactMutationIntentExpiryV1` / `validateArtifactMutationIntentPolicyV1` / `validateExactRef` / `ARTIFACT_HASH_INVALID` / `ARTIFACT_DIGEST_INVALID` / `sha256Digest` / `new Date`。JOIN 回归仍绿。JOIN 合法五键对本刀非法。本刀合法六键对 JOIN 非法。PREVIEW 合法六键对本刀非法。UTF-8 257 / NUL / unpaired surrogate 在 focused TS 另证 `ARTIFACT_SCHEMA_INVALID`，不进 JSON。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-23/p0/mutation-intent-hash.test.ts packages/sdk/test/item-23/p0/mutation-intent-join.test.ts --maxWorkers=1 --fileParallelism=false
node scripts/check-architecture.mjs --verify-only
node scripts/check-docs.mjs
```

## 8. 失败与恢复

需要 leftover 钉 digest tag / leftover 钉 persist / wrapping JOIN leftover-pin previewRef / wrapping PREVIEW leftover-pin mutationHash / 调用 PREVIEW / JOIN 产品整包 / 独立 `{ mutationHash }` wrap / 缺 mutationHash 退回 JOIN / 把 001-A 标 ready 时停止 `contract_review`。

## 9. 开工顺序

JOIN accepted → 冻结 CTR-ITEM-23-025 → 实现 Domain leftover-pin → 回归 focused 两遍 → implementation Blocker/P1=0 → `ready/done/accepted`。
