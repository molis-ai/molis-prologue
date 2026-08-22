# WO-ITEM-23-001-POLICY Artifact mutation intent policyRevision 信封 Domain（无 mutationHash / 无 persist / 无 expiresAt）

> 本页是 ACT-ITEM-23-001 的 **001-POLICY** 唯一开工入口。实现者只读本页、CTR-ITEM-23-018、公共类型 `ArtifactMutationIntent` 的 `ref`/`artifactRef`/`expectedRevision`/`policyRevision`、已验收 [`001-INTENT`](./WO-ITEM-23-001-INTENT.md)、15-001-ID identity leftover。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ ref, artifactRef, expectedRevision, policyRevision }` → **必须抽出** INTENT 三键。**不是** classify 微 WO。**不是** INTENT 再包一层 expectedRevision。**不是** 独立 `{ policyRevision }` identity wrap。**不是** mutationHash / digest。**不是** `previewRef`。**不是** `expiresAt`。**不是** persist。**不得把 23-001-A / 001-B / 20-001 / 22-001-A / 28-001 / 31-001 整页标 ready。** 不得改 001-C / CORE / REF / OWNER / INTENT 产品函数体。不得占用 `FX-ITEM-23-001`～`018`。字母名是 **`POLICY`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-23` / `ACT-ITEM-23-001` 切片 `23-001-POLICY` / `CTR-ITEM-23-018` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + INTENT 13/13；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M7` |
| 覆盖 | Domain `validateArtifactMutationIntentPolicyV1`。**不覆盖** mutationHash / previewRef / expiresAt / persist / 转移表 / fields / 001-A 整页 |
| 已完成前置 | `WO-ITEM-23-001-INTENT` `done/accepted`。本刀必须调用 INTENT。不得把 `policyRevision` 喂给 INTENT。不调用 OWNER / REF / CORE / 001-C |
| 直接后继 | leftover mutation intent expiresAt 信封已由 [`WO-ITEM-23-001-EXPIRE`](./WO-ITEM-23-001-EXPIRE.md) 领取。leftover previewRef wrapping 已由 [`WO-ITEM-23-001-JOIN`](./WO-ITEM-23-001-JOIN.md) 验收。extra `previewRef` 仍为本刀 extra。leftover 转移表 / fields schema / persist / contentRef / mutationHash 公式 / ArtifactRelation 键仍开。001-A / 001-B 整页仍 blocked。不得把 23-001-A / 001-B / 20-001 / 22-001-A / 28-001 / 31-001 标 ready |
| 迁移分类 | `适配复用` 001-INTENT + identity leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 四键 `{ ref, artifactRef, expectedRevision, policyRevision }` + INTENT + identity leftover | **closed**（本刀 leftover 钉） |
| `02` mutationHash 公式 / previewRef ResultResourceRef | **out of scope** |
| `03` expiresAt / persist / 转移表 / fields | **out of scope** |
| `04` 23-001-A / 001-B / 20-001 / 22-001-A / 28-001 / 31-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **mutation intent policyRevision 信封 Domain** 半边。不把 001-A 标 ready。`mutationHash` 仍 extra。禁止独立 `{ policyRevision }`。禁止发明 `ARTIFACT_POLICY_INVALID`。禁止调用 OWNER。

INTENT 已收口三键，把 `policyRevision` 当 extra。公共类型第四键 `policyRevision: string` 已写死。本刀独立可观察。

## 1. 功能与目标

给 Artifact mutation intent 一条同步 Domain：closed `{ ref, artifactRef, expectedRevision, policyRevision }` → 冻结四键信封或稳定错误。不算 digest，不 persist。

### 1.1 leftover 钉

根闭集恰好四键：`ref`、`artifactRef`、`expectedRevision`、`policyRevision`。

优先级：根信封 → 抽出 INTENT 三键 → `validateArtifactMutationIntentCoreV1({ ref, artifactRef, expectedRevision })` → leftover 钉 `policyRevision` identity。

- **必须**调用 `validateArtifactMutationIntentCoreV1({ ref, artifactRef, expectedRevision })`。只传这三键。INTENT 错误原样返回（`ARTIFACT_SCHEMA_INVALID`）。**禁止**把 `policyRevision` 喂给 INTENT（INTENT extra-key 会拒；合法四键整包喂 INTENT 也会失败）
- **禁止**把同一根对象整包喂给 INTENT。这不是薄 concat
- **禁止**独立闭集 `{ policyRevision }`（只复验一条 identity 串、无组合 → 过薄，拒绝该形状）
- `policyRevision` leftover 钉 identity：非空 string，UTF-8 `1..256`，无 NUL / unpaired surrogate。**不**发明 ExactRef 正则。**不**按 snapshot `revision` number 界解释。数字 `1` 对本刀非法
- extra-key including `mutationHash` / `previewRef` / `expiresAt` / `fields` / `contentRef` / `owner` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `ARTIFACT_SCHEMA_INVALID`
- INTENT 合法三键缺 `policyRevision`、或 INTENT 合法三键加坏 `policyRevision`，本刀独立可观察为 `ARTIFACT_SCHEMA_INVALID`（INTENT 会接受该三键）
- 本刀合法四键对 INTENT 非法（INTENT extra `policyRevision`；独立可观察）
- 不发明 `ARTIFACT_POLICY_INVALID` / `ARTIFACT_INTENT_INVALID`。不发 `ARTIFACT_PREVIEW_STALE` / `ARTIFACT_INTENT_EXPIRED` / `ARTIFACT_REVISION_CONFLICT`
- **禁止** leftover 钉 mutationHash 公式、previewRef ResultResourceRef 键、expiresAt Date
- **禁止**调用 `validateArtifactSnapshotOwnerV1` / `validateArtifactSnapshotRefV1` / `validateArtifactSnapshotCoreV1` / `classifyArtifactPublicationV1` / `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `mcp/domain` / `ui-control/domain`
- 嵌套 ExactRef 读取必须走 INTENT，本刀不得再内联一套 ExactRef 读取

缺必填 → `ARTIFACT_SCHEMA_INVALID`。

成功 `{ status:"ok", value:{ ref, artifactRef, expectedRevision, policyRevision } }`，递归 freeze。`ref`/`artifactRef`/`expectedRevision` 用 INTENT frozen value。

### 1.2 非目标

mutationHash；previewRef；expiresAt；persist；转移表；fields schema；独立 `{ policyRevision }`；001-A 整页。

## 2. 必要背景与系统边界

公共类型已写死 `policyRevision: string`。INTENT 闭集 `{ ref, artifactRef, expectedRevision }`；`policyRevision` 对 INTENT 是 extra。本刀只加宽四键并 leftover 钉 identity，不改 ExactRef kind、不发明 digest。架构 `classifyPath` 只认 `artifact/domain/`。不 import OWNER 产品。

## 3. 架构位置与调用链

```text
validateArtifactMutationIntentPolicyV1({ ref, artifactRef, expectedRevision, policyRevision })
→ 根四键
→ validateArtifactMutationIntentCoreV1({ ref, artifactRef, expectedRevision })
→ policyRevision identity leftover
→ freeze 或 ARTIFACT_SCHEMA_INVALID
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`ArtifactMutationIntent.ref` / `artifactRef` / `expectedRevision` / `policyRevision`；001-INTENT；15-001-ID identity leftover；CTR-ITEM-23-003 `ARTIFACT_SCHEMA_INVALID`。禁止发明 `ARTIFACT_POLICY_INVALID`。禁止占用 `FX-ITEM-23-001`～`018`。禁止调用 OWNER / REF / CORE / 001-C 产品。禁止占用 plan 预留的 `FX-ITEM-23-002` / `mutation-intent-v1.json` 文件名。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-23-artifact-intake/contract.md
docs/items/ITEM-23-artifact-intake/behavior.md
docs/items/ITEM-23-artifact-intake/README.md
docs/items/ITEM-23-artifact-intake/work-orders/WO-ITEM-23-001-A.md
docs/items/ITEM-23-artifact-intake/work-orders/WO-ITEM-23-001-INTENT.md
docs/items/ITEM-23-artifact-intake/work-orders/WO-ITEM-23-001-POLICY.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/artifact/domain/mutation-intent-policy.ts
packages/sdk/test/fixtures/item-23/mutation-intent-policy.v1.json
packages/sdk/test/item-23/p0/mutation-intent-policy.test.ts
```

禁止改 001-C / CORE / REF / OWNER / INTENT 产品函数体。禁止占用 `FX-ITEM-23-001`～`018`。禁止把 23-001-A / 001-B / 20-001 / 22-001-A / 28-001 / 31-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。禁止 import `mcp/domain` / `ui-control/domain`。禁止改 ITEM-31 文档或 `ui-control/domain` 产品。

禁止键：`mutationHash` / `previewRef` / `expiresAt` / `fields` / `contentRef` / `owner` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-23-018

**Surface：** `packages/sdk/src/artifact/domain/mutation-intent-policy.ts#validateArtifactMutationIntentPolicyV1`。无 public export。

**输入 / 输出：** closed `{ ref, artifactRef, expectedRevision, policyRevision }` → frozen 同四键。

**稳定错误：** `ARTIFACT_SCHEMA_INVALID`。本切片不发 `ARTIFACT_POLICY_INVALID` / `ARTIFACT_INTENT_INVALID` / `ARTIFACT_PREVIEW_STALE` / `ARTIFACT_INTENT_EXPIRED` / `ARTIFACT_REVISION_CONFLICT`。

**Mock / 消费方：** focused `FX-ITEM-23-019`。001-INTENT 回归。不要冻 001-A 整页。

**版本：** `1`。mutationHash / persist / 独立 `{ policyRevision }` / 整包喂 INTENT / 把 `policyRevision` 改成 number / 标 001-A ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。不做 CAS。

## 7. 验收

`mutation-intent-policy.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-23-019",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | INTENT 合法三键 + 非空 `policyRevision` string → `ok` |
| `extra-hash` | 根含 `mutationHash` → `ARTIFACT_SCHEMA_INVALID` |
| `extra-expires` | 根含 `expiresAt` → `ARTIFACT_SCHEMA_INVALID` |
| `missing-policy` | INTENT 合法三键、无 `policyRevision` → `ARTIFACT_SCHEMA_INVALID` |
| `empty-policy` | `policyRevision=""` → `ARTIFACT_SCHEMA_INVALID` |
| `wrong-kind` | `ref.kind="artifact"` → `ARTIFACT_SCHEMA_INVALID`（INTENT 错误原样） |
| `extra-root` | 根含 `persist` → `ARTIFACT_SCHEMA_INVALID` |
| `empty-id` | `expectedRevision=""` → `ARTIFACT_SCHEMA_INVALID`（INTENT 错误原样） |

另证：源码含 `validateArtifactMutationIntentCoreV1` 调用；不得含 `validateArtifactSnapshotOwnerV1` / `ARTIFACT_POLICY_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `mcp/domain` / `ui-control/domain`。001-INTENT 回归仍绿。INTENT 合法三键对本刀非法。本刀合法四键对 INTENT 非法。`policyRevision` 为 number `1` 在 focused TS 另证，不进 JSON。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-23/p0/mutation-intent-policy.test.ts packages/sdk/test/item-23/p0/mutation-intent-core.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/artifact/domain/mutation-intent-policy.ts packages/sdk/test/item-23/p0/mutation-intent-policy.test.ts
git diff --check -- packages/sdk/src/artifact/domain/mutation-intent-policy.ts packages/sdk/test/fixtures/item-23/mutation-intent-policy.v1.json packages/sdk/test/item-23/p0/mutation-intent-policy.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 INTENT；抽出子集，不整包喂；不调 OWNER / digest；不发明 `ARTIFACT_POLICY_INVALID`；`policyRevision` 保持 string
- [x] legal-min 合法；extra hash/expires/root；missing-policy / empty-policy / wrong-kind / empty-id 为 `ARTIFACT_SCHEMA_INVALID`
- [x] 不改 INTENT / OWNER 产品；23-001-A / 001-B / 20-001 / 22-001-A / 28-001 / 31-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 mutationHash / previewRef / persist / 独立 `{ policyRevision }` / 整包喂 INTENT / 把 `policyRevision` 改成 number / 把 23-001-A 或 31-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 23-001-A / 001-B / 20-001 / 22-001-A / 28-001 / 31-001 页首为 ready。
