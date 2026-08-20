# WO-ITEM-23-001-OWNER Artifact snapshot owner 信封 Domain（无 fields / 无转移 / 无 persist）

> 本页是 ACT-ITEM-23-001 的 **001-OWNER** 唯一开工入口。实现者只读本页、CTR-ITEM-23-016、公共类型 `ArtifactSnapshot` 的 `owner`/`ref`/`typeRef`/`title`/`publication`、已验收 [`001-REF`](./WO-ITEM-23-001-REF.md)、15-001-ID identity leftover。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ typeRef, title, publication, ref, owner }` → **必须抽出** REF 四键。**不是** classify 微 WO。**不是** REF 再包一层 publication。**不是** 独立 `{ owner }` identity wrap。**不是** 可选 `{ contentRef }`。**不是** 转移表。**不是** persist。**不得把 23-001-A / 001-B / 20-001 / 22-001-A / 28-001 / 31-001 整页标 ready。** 不得改 001-C / CORE / REF 产品函数体。不得占用 `FX-ITEM-23-001`～`016`。字母名是 **`OWNER`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-23` / `ACT-ITEM-23-001` 切片 `23-001-OWNER` / `CTR-ITEM-23-016` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 11/11 + 001-REF 11/11；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M7` |
| 覆盖 | Domain `validateArtifactSnapshotOwnerV1`。**不覆盖** 转移表 / fields / persist / contentRef / 独立 `{ owner }` / 001-A 整页 |
| 已完成前置 | `WO-ITEM-23-001-REF` `done/accepted`。本刀必须调用 REF。不得把 `owner` 喂给 REF。不调用 type registry / CORE / 001-C |
| 直接后继 | leftover mutation intent 核心已由 [`WO-ITEM-23-001-INTENT`](./WO-ITEM-23-001-INTENT.md) 领取。leftover snapshot 时间戳信封已由 [`WO-ITEM-23-001-STAMP`](./WO-ITEM-23-001-STAMP.md) 领取。leftover 转移表 / fields schema / persist / contentRef / mutationHash 公式 / previewRef / expiresAt 仍开。001-A / 001-B 整页仍 blocked。不得把 23-001-A / 001-B / 20-001 / 22-001-A / 28-001 / 31-001 标 ready |
| 迁移分类 | `适配复用` 001-REF + identity leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 五键 `{ typeRef, title, publication, ref, owner }` + REF + owner identity | **closed**（本刀 leftover 钉） |
| `02` 转移表 / fields schema / persist | **out of scope** |
| `03` contentRef / createdAt / 独立 `{ owner }` | **out of scope** |
| `04` 23-001-A / 001-B / 20-001 / 22-001-A / 28-001 / 31-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **snapshot owner 信封 Domain** 半边。不把 001-A 标 ready。转移 / fields / persist / contentRef 仍开。禁止独立 `{ owner }`。禁止可选 `{ contentRef }` 缺省退回 REF。

## 1. 功能与目标

给 Artifact snapshot 一条同步 Domain：closed `{ typeRef, title, publication, ref, owner }` → 冻结五键信封或稳定错误。不写 persist，不算 digest。

### 1.1 leftover 钉

根闭集恰好五键：`typeRef`、`title`、`publication`、`ref`、`owner`。

优先级：根信封 → 抽出 REF 四键 → `validateArtifactSnapshotRefV1({ typeRef, title, publication, ref })` → leftover 钉 `owner` 闭集 `{ appId, ownerSubjectId }` identity。

- **必须**调用 `validateArtifactSnapshotRefV1({ typeRef, title, publication, ref })`。只传这四键。REF 错误原样返回（`ARTIFACT_SCHEMA_INVALID`）。**禁止**把 `owner` 喂给 REF（REF extra-key 会拒；合法五键整包喂 REF 也会失败）
- **禁止**把同一根对象整包喂给 REF。这不是薄 concat
- **禁止**独立闭集 `{ owner }`（只复验两条 identity 串、无组合 → 过薄，拒绝该形状）。**禁止**独立可选 `{ contentRef }`（缺省退回 REF）
- `owner` leftover 钉闭集 `{ appId, ownerSubjectId }`：二者 leftover 钉自 15-001-ID / CORE `title` identity：非空 string，UTF-8 `1..256`，无 NUL / unpaired surrogate。**不**发明 ExactRef 正则或 AppIdentity `appId` 文法。OwnerScope 不是 ExactRef
- extra-key（含 `fields` / `contentRef` / `createdAt` / `updatedAt` / `sourceTrace` / `relations` / `fingerprint` / `callback` / `execute` / `grant` / `path`）/ 缺 `owner` → `ARTIFACT_SCHEMA_INVALID`
- REF 合法四键缺 `owner`、或 REF 合法四键加坏 `owner`，本刀独立可观察为 `ARTIFACT_SCHEMA_INVALID`（REF 会接受该四键）
- 不发明 `ARTIFACT_OWNER_INVALID`。不 leftover 钉 fields schema / 转移表 / persist / contentRef / createdAt
- **禁止**调用 `validateArtifactSnapshotCoreV1` / `classifyArtifactPublicationV1` / `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**`

成功 `{ status:"ok", value:{ typeRef, title, publication, ref, owner } }`，递归 freeze。`typeRef`/`title`/`publication`/`ref` 用 REF frozen value。

### 1.2 非目标

转移表；fields schema；relations；persist；contentRef；createdAt；独立 `{ owner }`；可选 `{ contentRef }`；001-A 整页。

## 2. 必要背景与系统边界

公共类型已写死 `owner: OwnerScope`（`{ appId, ownerSubjectId }`）。001-REF 闭集 `{ typeRef, title, publication, ref }`；`owner` 对 REF 是 extra。本刀只加宽 REF 五键并 leftover 钉 owner identity，不改 kind 字面、不发明 owner ExactRef。架构 `classifyPath` 只认 `artifact/domain/`。

## 3. 架构位置与调用链

```text
validateArtifactSnapshotOwnerV1({ typeRef, title, publication, ref, owner })
→ 根五键
→ validateArtifactSnapshotRefV1({ typeRef, title, publication, ref })
→ owner identity leftover
→ freeze 或 ARTIFACT_SCHEMA_INVALID
```

无 public facade。无 Promise。无 Port。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-23-artifact-intake/contract.md
docs/items/ITEM-23-artifact-intake/behavior.md
docs/items/ITEM-23-artifact-intake/README.md
docs/items/ITEM-23-artifact-intake/work-orders/WO-ITEM-23-001-A.md
docs/items/ITEM-23-artifact-intake/work-orders/WO-ITEM-23-001-REF.md
docs/items/ITEM-23-artifact-intake/work-orders/WO-ITEM-23-001-OWNER.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/artifact/domain/snapshot-owner.ts
packages/sdk/test/fixtures/item-23/snapshot-owner.v1.json
packages/sdk/test/item-23/p0/snapshot-owner.test.ts
```

禁止改 001-C / CORE / REF 产品函数体。禁止占用 `FX-ITEM-23-001`～`016`。禁止把 23-001-A / 001-B / 20-001 / 22-001-A / 28-001 / 31-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。

禁止键：`fields` / `relations` / `contentRef` / `createdAt` / `updatedAt` / `sourceTrace` / `fingerprint` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-23-016

**Surface：** `packages/sdk/src/artifact/domain/snapshot-owner.ts#validateArtifactSnapshotOwnerV1`。无 public export。

**输入 / 输出：** closed `{ typeRef, title, publication, ref, owner }` → frozen `{ typeRef, title, publication, ref, owner }`。

**稳定错误：** `ARTIFACT_SCHEMA_INVALID`。本切片不发 `ARTIFACT_OWNER_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-23-017`。001-REF 回归。不要冻 001-A 整页。

**版本：** `1`。转移表 / fields / persist / 独立 `{ owner }` / 整包喂 REF / 标 001-A ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。

## 7. 验收

`snapshot-owner.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-23-017",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | REF 合法四键 + `owner.appId`/`owner.ownerSubjectId` 非空 identity → `ok` |
| `extra-fields` | 根含 `fields` → `ARTIFACT_SCHEMA_INVALID` |
| `extra-content` | 根含 `contentRef` → `ARTIFACT_SCHEMA_INVALID` |
| `missing-owner` | REF 合法四键、无 `owner` → `ARTIFACT_SCHEMA_INVALID` |
| `empty-app` | `owner.appId=""` → `ARTIFACT_SCHEMA_INVALID` |
| `extra-owner` | `owner` 含 extra → `ARTIFACT_SCHEMA_INVALID` |
| `extra-root` | 根含 `fingerprint` → `ARTIFACT_SCHEMA_INVALID` |
| `empty-subject` | `owner.ownerSubjectId=""` → `ARTIFACT_SCHEMA_INVALID` |

另证：源码含 `validateArtifactSnapshotRefV1` 调用；不得含 `ARTIFACT_OWNER_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / persist。001-REF 回归仍绿。NUL `appId` 在 focused TS 另证，不进 JSON。五键根合法 `owner` 但 `title=""` 在 focused TS 另证 REF 错误原样。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-23/p0/snapshot-owner.test.ts packages/sdk/test/item-23/p0/snapshot-ref.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/artifact/domain/snapshot-owner.ts packages/sdk/test/item-23/p0/snapshot-owner.test.ts
git diff --check -- packages/sdk/src/artifact/domain/snapshot-owner.ts packages/sdk/test/fixtures/item-23/snapshot-owner.v1.json packages/sdk/test/item-23/p0/snapshot-owner.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 REF；抽出子集，不整包喂；不调 CORE / 001-C / persist / digest / registry；不发明 `ARTIFACT_OWNER_INVALID`
- [x] legal-min 合法；extra fields/content/root/owner；missing-owner / empty-app / empty-subject 为 `ARTIFACT_SCHEMA_INVALID`
- [x] 不改 001-C / CORE / REF 产品；23-001-A / 001-B / 20-001 / 22-001-A / 28-001 / 31-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要转移表 / fields schema / persist / 独立 `{ owner }` / 整包喂 REF / 把 23-001-A 或 20-001 或 22-001-A 或 28-001 或 31-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 23-001-A / 001-B / 20-001 / 22-001-A / 28-001 / 31-001 页首为 ready。
