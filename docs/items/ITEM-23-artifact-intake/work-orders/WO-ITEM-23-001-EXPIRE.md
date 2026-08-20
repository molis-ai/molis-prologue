# WO-ITEM-23-001-EXPIRE Artifact mutation intent expiresAt 信封 Domain（无 Date / 无 mutationHash / 无 persist）

> 本页是 ACT-ITEM-23-001 的 **001-EXPIRE** 唯一开工入口。实现者只读本页、CTR-ITEM-23-020、公共类型 `ArtifactMutationIntent` 的 POLICY 四键 + `expiresAt`、已验收 [`001-POLICY`](./WO-ITEM-23-001-POLICY.md)、31-001-EXPIRE / 29-001-TTL 时间串 leftover 纪律。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ ref, artifactRef, expectedRevision, policyRevision, expiresAt }` → **必须抽出** POLICY 四键。**不是** POLICY 再包一层 policyRevision。**不是** 独立 `{ expiresAt }` wrap。**不是** Date 解析器。**不是** mutationHash digest。**不是** `previewRef`。**不是** persist。**不是** classify 微 WO。**不得把 23-001-A / 001-B / 20-001 / 22-001-A / 28-001 / 31-001 / 29-001 整页标 ready。** 不得改 001-C / CORE / REF / OWNER / INTENT / POLICY / STAMP 产品函数体。不得占用 `FX-ITEM-23-001`～`020`。字母名是 **`EXPIRE`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-23` / `ACT-ITEM-23-001` 切片 `23-001-EXPIRE` / `CTR-ITEM-23-020` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + POLICY 12/12；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M7` |
| 覆盖 | Domain `validateArtifactMutationIntentExpiryV1`。**不覆盖** Date 比较 / mutationHash 公式 / previewRef / persist / 转移表 / fields / 001-A 整页 |
| 已完成前置 | `WO-ITEM-23-001-POLICY` `done/accepted`。本刀必须调用 POLICY。不得把 `expiresAt` 喂给 POLICY。**禁止**调用 INTENT / OWNER / STAMP / REF / CORE |
| 直接后继 | leftover snapshot contentRef 信封已由 [`WO-ITEM-23-001-ASSET`](./WO-ITEM-23-001-ASSET.md) 领取。leftover mutation intent previewRef 信封已由 [`WO-ITEM-23-001-PREVIEW`](./WO-ITEM-23-001-PREVIEW.md) 领取。leftover 转移表 / fields schema / persist / mutationHash 公式 / ArtifactRelation 键仍开。001-A / 001-B 整页仍 blocked。不得把 23-001-A / 001-B / 20-001 / 22-001-A / 28-001 / 31-001 / 29-001 标 ready |
| 迁移分类 | `适配复用` 001-POLICY + identity leftover（EXPIRE / TTL 时间串纪律）；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 五键 POLICY 四键 + `expiresAt` + POLICY + identity leftover | **closed**（本刀 leftover 钉） |
| `02` mutationHash 公式 / previewRef ResultResourceRef / Date 先后比较 | **out of scope** |
| `03` 转移表 / fields / persist | **out of scope** |
| `04` 23-001-A / 001-B / 20-001 / 22-001-A / 28-001 / 31-001 / 29-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **mutation intent expiresAt 信封 Domain** 半边。不把 001-A 标 ready。mutationHash / previewRef 仍 extra。禁止独立 `{ expiresAt }` wrap。禁止发明 `ARTIFACT_INTENT_EXPIRED`（公共码属 TTL ceiling，本刀不解 Date）。禁止发明 `ARTIFACT_EXPIRY_INVALID`。禁止 `new Date`。禁止调用 INTENT / OWNER。

POLICY 已收口四键，把 `expiresAt` 当 extra。公共类型已写死 `expiresAt: string`。本刀 leftover 钉 identity，不解 ISO/Date、不比较先后。`mutationHash` / `previewRef` extra。本刀独立可观察：POLICY 合法四键对本刀非法。

## 1. 功能与目标

给 Artifact mutation intent 一条同步 Domain：closed `{ ref, artifactRef, expectedRevision, policyRevision, expiresAt }` → 冻结五键信封或稳定错误。不算 digest，不解析 Date，不读 previewRef。

### 1.1 leftover 钉

根闭集恰好五键：`ref`、`artifactRef`、`expectedRevision`、`policyRevision`、`expiresAt`。

优先级：根信封 → 抽出 POLICY 四键 → `validateArtifactMutationIntentPolicyV1` → leftover 钉 `expiresAt` identity。

- **必须**调用 `validateArtifactMutationIntentPolicyV1`。只传 POLICY 四键。POLICY / INTENT 错误原样返回。**禁止**把 `expiresAt` 喂给 POLICY
- **禁止**把同一根对象整包喂给 POLICY。这不是薄 concat
- **禁止**独立闭集 `{ expiresAt }`（identity wrap 过薄）。**禁止**独立 POLICY 四键 wrap（POLICY 已验收）
- `expiresAt` leftover 钉 identity：非空 string，UTF-8 `1..256`，无 NUL，无 unpaired surrogate。**不**发明 ExactRef 正则。**不**解析 Date / ISO。**不**要求晚于某个 createdAt。测试可用 `"exp.1"`
- extra-key including `mutationHash` / `previewRef` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` / `fields` / `contentRef` → `ARTIFACT_SCHEMA_INVALID`
- POLICY 合法四键缺 `expiresAt` → 本刀 `ARTIFACT_SCHEMA_INVALID`（POLICY 会接受；本刀独立可观察）
- 本刀合法五键对 POLICY 非法（POLICY extra `expiresAt`）
- 不发明 `ARTIFACT_INTENT_EXPIRED` / `ARTIFACT_EXPIRY_INVALID` / `ARTIFACT_POLICY_INVALID`
- **禁止** leftover 钉 Date 文法、mutationHash digest、previewRef ResultResourceRef 键
- **禁止**调用 `validateArtifactMutationIntentCoreV1` / `validateArtifactSnapshotStampV1` / `validateArtifactSnapshotOwnerV1` / `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `skill/domain` / `delivery/domain` / `plugin/domain`
- 嵌套 ExactRef 读取走 POLICY，本刀不另读 ExactRef

缺必填 → `ARTIFACT_SCHEMA_INVALID`。

成功 `{ status:"ok", value:{ ref, artifactRef, expectedRevision, policyRevision, expiresAt } }`，递归 freeze。POLICY 四键用 POLICY frozen value。

### 1.2 非目标

Date 比较；mutationHash 公式；previewRef；persist；独立 `{ expiresAt }`；001-A 整页。

## 2. 必要背景与系统边界

公共类型已写死 `ArtifactMutationIntent.expiresAt` 为 string。架构 `classifyPath` 只认 `artifact/domain/`。不 import INTENT / OWNER 产品。

## 3. 架构位置与调用链

```text
validateArtifactMutationIntentExpiryV1({ ref, artifactRef, expectedRevision, policyRevision, expiresAt })
→ 根五键
→ validateArtifactMutationIntentPolicyV1(POLICY 四键)
→ identity expiresAt
→ freeze 或 POLICY 错误原样
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`ArtifactMutationIntent` POLICY 四键 + `expiresAt`；001-POLICY；31-001-EXPIRE / 29-001-TTL 时间串 leftover；CTR-ITEM-23-003 `ARTIFACT_SCHEMA_INVALID`。禁止发明 `ARTIFACT_INTENT_EXPIRED`。禁止占用 `FX-ITEM-23-001`～`020`。禁止调用 INTENT / OWNER / STAMP 产品。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-23-artifact-intake/contract.md
docs/items/ITEM-23-artifact-intake/behavior.md
docs/items/ITEM-23-artifact-intake/README.md
docs/items/ITEM-23-artifact-intake/work-orders/WO-ITEM-23-001-A.md
docs/items/ITEM-23-artifact-intake/work-orders/WO-ITEM-23-001-POLICY.md
docs/items/ITEM-23-artifact-intake/work-orders/WO-ITEM-23-001-EXPIRE.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/artifact/domain/mutation-intent-expiry.ts
packages/sdk/test/fixtures/item-23/mutation-intent-expiry.v1.json
packages/sdk/test/item-23/p0/mutation-intent-expiry.test.ts
```

禁止改 001-C / CORE / REF / OWNER / INTENT / POLICY / STAMP 产品函数体。禁止占用 `FX-ITEM-23-001`～`020`。禁止把 23-001-A / 001-B / 20-001 / 22-001-A / 28-001 / 31-001 / 29-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。禁止 import `skill/domain` / `delivery/domain` / `plugin/domain`。禁止改 ITEM-29 文档或 `delivery/domain` 产品。

禁止键：`mutationHash` / `previewRef` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` / `fields` / `contentRef`。

## 5. Contract

### CTR-ITEM-23-020

**Surface：** `packages/sdk/src/artifact/domain/mutation-intent-expiry.ts#validateArtifactMutationIntentExpiryV1`。无 public export。

**输入 / 输出：** closed `{ ref, artifactRef, expectedRevision, policyRevision, expiresAt }` → frozen 同五键。

**稳定错误：** `ARTIFACT_SCHEMA_INVALID` 及 POLICY 原样码。本切片不发 `ARTIFACT_INTENT_EXPIRED`。

**Mock / 消费方：** focused `FX-ITEM-23-021`。001-POLICY 回归。不要冻 001-A 整页。

**版本：** `1`。Date 比较 / mutationHash / persist / 独立 `{ expiresAt }` / 整包喂 POLICY / 调用 INTENT / 标 001-A ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。不读 previewRef。不比较先后。

## 7. 验收

`mutation-intent-expiry.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-23-021",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | POLICY 合法四键 + `expiresAt="exp.1"` → `ok` |
| `extra-hash` | 根含 `mutationHash` → `ARTIFACT_SCHEMA_INVALID` |
| `extra-preview` | 根含 `previewRef` → `ARTIFACT_SCHEMA_INVALID` |
| `missing-expiry` | 无 `expiresAt` → `ARTIFACT_SCHEMA_INVALID` |
| `missing-policy` | 无 `policyRevision` → `ARTIFACT_SCHEMA_INVALID` |
| `wrong-kind` | `ref.kind="artifact"` → `ARTIFACT_SCHEMA_INVALID` |
| `extra-root` | 根含 `persist` → `ARTIFACT_SCHEMA_INVALID` |
| `empty-expiry` | `expiresAt=""` → `ARTIFACT_SCHEMA_INVALID` |

另证：源码含 `validateArtifactMutationIntentPolicyV1` 调用；不得含 `validateArtifactMutationIntentCoreV1` / `validateArtifactSnapshotStampV1` / `validateArtifactSnapshotOwnerV1` / `new Date` / `ARTIFACT_INTENT_EXPIRED` / `ARTIFACT_EXPIRY_INVALID` / `sha256Digest` / `from "../../host` / `skill/domain` / `delivery/domain` / `plugin/domain`。001-POLICY 回归仍绿。POLICY 合法四键对本刀非法。本刀合法五键对 POLICY 非法。`expiresAt` 含 NUL 在 focused TS 另证，不进 JSON。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-23/p0/mutation-intent-expiry.test.ts packages/sdk/test/item-23/p0/mutation-intent-policy.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/artifact/domain/mutation-intent-expiry.ts packages/sdk/test/item-23/p0/mutation-intent-expiry.test.ts
git diff --check -- packages/sdk/src/artifact/domain/mutation-intent-expiry.ts packages/sdk/test/fixtures/item-23/mutation-intent-expiry.v1.json packages/sdk/test/item-23/p0/mutation-intent-expiry.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 POLICY；抽出四键，不整包喂；不 persist / digest / Date；不发明 `ARTIFACT_INTENT_EXPIRED`；不解 mutationHash / previewRef
- [x] legal-min 合法；extra hash/preview/root；missing-expiry / missing-policy / wrong-kind / empty-expiry 为 `ARTIFACT_SCHEMA_INVALID`
- [x] 不改 POLICY / INTENT / STAMP 产品；23-001-A / 001-B / 20-001 / 22-001-A / 28-001 / 31-001 / 29-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 Date 比较 / mutationHash 公式 / previewRef 键 / 独立 `{ expiresAt }` / 整包喂 POLICY / 调用 INTENT / 把 23-001-A 或 29-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 23-001-A / 001-B / 20-001 / 22-001-A / 28-001 / 31-001 / 29-001 页首为 ready。
