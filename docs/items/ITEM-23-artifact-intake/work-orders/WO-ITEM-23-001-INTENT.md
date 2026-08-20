# WO-ITEM-23-001-INTENT Artifact mutation intent 核心信封 Domain（无 mutationHash / 无 persist / 无 expiresAt）

> 本页是 ACT-ITEM-23-001 的 **001-INTENT** 唯一开工入口。实现者只读本页、CTR-ITEM-23-017、公共类型 `ArtifactMutationIntent` 的 `ref`/`artifactRef`/`expectedRevision`、已验收 [`001-OWNER`](./WO-ITEM-23-001-OWNER.md) ExactRef leftover、15-001-ID identity leftover。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ ref, artifactRef, expectedRevision }` → leftover 钉两枚 ExactRef + 身份串。**不是** snapshot OWNER/REF/CORE 再包一层。**不是** mutationHash / digest。**不是** `previewRef` ResultResourceRef。**不是** `expiresAt`。**不是** 独立 `{ ref }` wrap。**不是** 转移表。**不是** persist。**不是** classify 微 WO。**不得把 23-001-A / 001-B / 20-001 / 22-001-A / 28-001 / 31-001 整页标 ready。** 不得改 001-C / CORE / REF / OWNER 产品函数体。不得占用 `FX-ITEM-23-001`～`017`。字母名是 **`INTENT`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-23` / `ACT-ITEM-23-001` 切片 `23-001-INTENT` / `CTR-ITEM-23-017` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 13/13 + OWNER 11/11；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M7` |
| 覆盖 | Domain `validateArtifactMutationIntentCoreV1`。**不覆盖** mutationHash / previewRef / policyRevision / expiresAt / persist / 转移表 / fields / 001-A 整页 |
| 已完成前置 | `WO-ITEM-23-001-OWNER` `done/accepted`。本刀 **禁止** 调用 OWNER / REF / CORE / 001-C（mutation intent 不是 snapshot）。不调用 type registry |
| 直接后继 | leftover policyRevision 信封已由 [`WO-ITEM-23-001-POLICY`](./WO-ITEM-23-001-POLICY.md) 领取。leftover 转移表 / fields schema / persist / contentRef / mutationHash 公式 / previewRef ResultResourceRef / expiresAt 仍开。001-A / 001-B 整页仍 blocked。不得把 23-001-A / 001-B / 20-001 / 22-001-A / 28-001 / 31-001 标 ready |
| 迁移分类 | `适配复用` ExactRef leftover + identity leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 三键 `{ ref, artifactRef, expectedRevision }` + ExactRef `artifact-mutation-intent`/`artifact` + identity leftover | **closed**（本刀 leftover 钉） |
| `02` mutationHash 公式 / previewRef ResultResourceRef | **out of scope** |
| `03` expiresAt / policyRevision / persist / 转移表 / fields | **out of scope** |
| `04` 23-001-A / 001-B / 20-001 / 22-001-A / 28-001 / 31-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **mutation intent 核心信封 Domain** 半边。不把 001-A 标 ready。`mutationHash` 仍 extra（无公式，禁止发明 digest）。`expectedRevision` 合同是 **string**，禁止改成 number。禁止独立 `{ ref }`。禁止发明 `ARTIFACT_INTENT_INVALID`。禁止调用 OWNER。

OWNER 已收口 snapshot 五键。公共类型 `ArtifactMutationIntent` 另有 `mutationHash` / `previewRef` / `policyRevision` / `expiresAt`，fingerprint / ResultResourceRef / Date leftover 禁止，本刀当 extra。

## 1. 功能与目标

给 Artifact mutation intent 一条同步 Domain：closed `{ ref, artifactRef, expectedRevision }` → 冻结三键信封或稳定错误。不算 digest，不 persist，不读 preview。

### 1.1 leftover 钉

根闭集恰好三键：`ref`、`artifactRef`、`expectedRevision`。

优先级：根信封 → leftover 钉 `ref` ExactRef `"artifact-mutation-intent"` → leftover 钉 `artifactRef` ExactRef `"artifact"` → leftover 钉 `expectedRevision` identity。

- **禁止**调用 `validateArtifactSnapshotOwnerV1` / `validateArtifactSnapshotRefV1` / `validateArtifactSnapshotCoreV1` / `classifyArtifactPublicationV1`
- **禁止**独立闭集 `{ ref }` 或 `{ artifactRef }`（ExactRef wrap 过薄）
- `ref` leftover 钉 `ExactRef<"artifact-mutation-intent">` 三键 `{ kind, id, revision }`：`kind==="artifact-mutation-intent"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` 整数 `1..2147483647` 非 `-0`
- `artifactRef` leftover 钉 `ExactRef<"artifact">`，同一 id/revision leftover。**不**把 snapshot OWNER 五键当作 `artifactRef`
- `expectedRevision` leftover 钉 identity：非空 string，UTF-8 `1..256`，无 NUL，无 unpaired surrogate。**不**发明 ExactRef 正则。**不**按 snapshot `revision` number 界解释。数字 `1` 对本刀非法
- extra-key including `mutationHash` / `previewRef` / `policyRevision` / `expiresAt` / `fields` / `contentRef` / `owner` / `typeRef` / `title` / `publication` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `ARTIFACT_SCHEMA_INVALID`
- OWNER 合法五键出现在根 → 本刀 `ARTIFACT_SCHEMA_INVALID`（OWNER 会接受；本刀独立可观察）
- 本刀合法三键对 OWNER 非法（OWNER 会拒；独立可观察）
- 合法两枚 ExactRef 缺 `expectedRevision` → 本刀 `ARTIFACT_SCHEMA_INVALID`
- 不发明 `ARTIFACT_INTENT_INVALID` / `ARTIFACT_MUTATION_INVALID`。不发 `ARTIFACT_PREVIEW_STALE` / `ARTIFACT_INTENT_EXPIRED` / `ARTIFACT_REVISION_CONFLICT`（那些属 confirm/persist）
- **禁止** leftover 钉 mutationHash 公式、previewRef ResultResourceRef 键、policyRevision 文法、expiresAt Date
- **禁止**调用 `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `mcp/domain` / `skill/domain` / `delivery/domain`
- 嵌套 ExactRef 读取必须用空 forbidden 集

缺必填 → `ARTIFACT_SCHEMA_INVALID`。

成功 `{ status:"ok", value:{ ref, artifactRef, expectedRevision } }`，递归 freeze。

### 1.2 非目标

mutationHash；previewRef；policyRevision；expiresAt；persist；转移表；fields schema；contentRef；独立 `{ ref }`；001-A 整页。

## 2. 必要背景与系统边界

公共类型已写死 `ArtifactMutationIntent.ref` / `artifactRef` / `expectedRevision`。`expectedRevision` 是 string，不是 snapshot numeric revision。`mutationHash` 无公式，禁止发明 digest。架构 `classifyPath` 只认 `artifact/domain/`。不 import OWNER 产品。仓库无 `type ResultResourceRef` 闭集，本刀不得发明。

## 3. 架构位置与调用链

```text
validateArtifactMutationIntentCoreV1({ ref, artifactRef, expectedRevision })
→ 根三键
→ ExactRef artifact-mutation-intent
→ ExactRef artifact
→ identity expectedRevision
→ freeze 或 ARTIFACT_SCHEMA_INVALID
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`ArtifactMutationIntent.ref` / `artifactRef` / `expectedRevision`；20-001-CAP / 23-001-REF ExactRef leftover；15-001-ID identity leftover；CTR-ITEM-23-003 `ARTIFACT_SCHEMA_INVALID`。禁止发明 `ARTIFACT_INTENT_INVALID`。禁止占用 `FX-ITEM-23-001`～`017`。禁止调用 OWNER / REF / CORE / 001-C 产品。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-23-artifact-intake/contract.md
docs/items/ITEM-23-artifact-intake/behavior.md
docs/items/ITEM-23-artifact-intake/README.md
docs/items/ITEM-23-artifact-intake/work-orders/WO-ITEM-23-001-A.md
docs/items/ITEM-23-artifact-intake/work-orders/WO-ITEM-23-001-OWNER.md
docs/items/ITEM-23-artifact-intake/work-orders/WO-ITEM-23-001-INTENT.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/artifact/domain/mutation-intent-core.ts
packages/sdk/test/fixtures/item-23/mutation-intent-core.v1.json
packages/sdk/test/item-23/p0/mutation-intent-core.test.ts
```

禁止改 001-C / CORE / REF / OWNER 产品函数体。禁止占用 `FX-ITEM-23-001`～`017`。禁止把 23-001-A / 001-B / 20-001 / 22-001-A / 28-001 / 31-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。禁止 import `mcp/domain` / `skill/domain` / `delivery/domain`。禁止改 ITEM-21 文档或 `mcp/domain` 产品。禁止占用 plan 预留的 `FX-ITEM-23-002` / `mutation-intent-v1.json` 文件名。

禁止键：`mutationHash` / `previewRef` / `policyRevision` / `expiresAt` / `fields` / `contentRef` / `owner` / `typeRef` / `title` / `publication` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-23-017

**Surface：** `packages/sdk/src/artifact/domain/mutation-intent-core.ts#validateArtifactMutationIntentCoreV1`。无 public export。

**输入 / 输出：** closed `{ ref, artifactRef, expectedRevision }` → frozen 同三键。

**稳定错误：** `ARTIFACT_SCHEMA_INVALID`。本切片不发 `ARTIFACT_INTENT_INVALID` / `ARTIFACT_PREVIEW_STALE` / `ARTIFACT_INTENT_EXPIRED` / `ARTIFACT_REVISION_CONFLICT`。

**Mock / 消费方：** focused `FX-ITEM-23-018`。001-OWNER 回归。不要冻 001-A 整页。

**版本：** `1`。mutationHash / previewRef / persist / 独立 `{ ref }` / 调用 OWNER / 把 `expectedRevision` 改成 number / 标 001-A ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。不做 CAS。

## 7. 验收

`mutation-intent-core.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-23-018",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | `ref.kind="artifact-mutation-intent"` + `artifactRef.kind="artifact"` + 非空 `expectedRevision` string → `ok` |
| `extra-hash` | 根含 `mutationHash` → `ARTIFACT_SCHEMA_INVALID` |
| `extra-expires` | 根含 `expiresAt` → `ARTIFACT_SCHEMA_INVALID` |
| `missing-ref` | 无 `ref` → `ARTIFACT_SCHEMA_INVALID` |
| `missing-revision` | 无 `expectedRevision` → `ARTIFACT_SCHEMA_INVALID` |
| `wrong-kind` | `ref.kind="artifact"` → `ARTIFACT_SCHEMA_INVALID` |
| `extra-root` | 根含 `persist` → `ARTIFACT_SCHEMA_INVALID` |
| `empty-id` | `expectedRevision=""` → `ARTIFACT_SCHEMA_INVALID` |

另证：源码不得含 `validateArtifactSnapshotOwnerV1` / `validateArtifactSnapshotRefV1` / `validateArtifactSnapshotCoreV1` / `ARTIFACT_INTENT_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `mcp/domain` / `skill/domain` / `delivery/domain`。001-OWNER 回归仍绿。OWNER 合法五键对本刀非法。本刀合法三键对 OWNER 非法。`ref.revision=-0`、`expectedRevision` 为 number `1` 在 focused TS 另证，不进 JSON。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-23/p0/mutation-intent-core.test.ts packages/sdk/test/item-23/p0/snapshot-owner.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/artifact/domain/mutation-intent-core.ts packages/sdk/test/item-23/p0/mutation-intent-core.test.ts
git diff --check -- packages/sdk/src/artifact/domain/mutation-intent-core.ts packages/sdk/test/fixtures/item-23/mutation-intent-core.v1.json packages/sdk/test/item-23/p0/mutation-intent-core.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；不调 OWNER / REF / CORE / 001-C / digest；不发明 `ARTIFACT_INTENT_INVALID`；不解 mutationHash；`expectedRevision` 保持 string
- [x] legal-min 合法；extra hash/expires/root；missing-ref / missing-revision / wrong-kind / empty-id 为 `ARTIFACT_SCHEMA_INVALID`
- [x] 不改 OWNER / REF / CORE / 001-C 产品；23-001-A / 001-B / 20-001 / 22-001-A / 28-001 / 31-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 mutationHash / previewRef / persist / 独立 `{ ref }` / 调用 OWNER / 把 `expectedRevision` 改成 number / 把 23-001-A 或 20-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 23-001-A / 001-B / 20-001 / 22-001-A / 28-001 / 31-001 页首为 ready。
