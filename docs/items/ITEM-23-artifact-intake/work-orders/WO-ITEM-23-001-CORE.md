# WO-ITEM-23-001-CORE Artifact snapshot 核心信封 Domain（无转移 / 无 persist / 无 fields）

> 本页是 ACT-ITEM-23-001 的 **001-CORE** 唯一开工入口。实现者只读本页、CTR-ITEM-23-014、公共类型 `ArtifactSnapshot` 的 `typeRef`/`title`/`publication`、已验收 [`001-C`](./WO-ITEM-23-001-C.md)、20-001-CAP ExactRef leftover、15-001-ID identity leftover。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ typeRef, title, publication }` → **必须调用** 001-C。**不是** classify 微 WO。**不是** 001-C 再包一层 publication。**不是** 转移表。**不是** persist。**不得把 23-001-A / 001-B / 20-001 / 31-001 整页标 ready。** 不得改 001-C 产品函数体。不得占用 `FX-ITEM-23-001`～`014`。字母名是 **`CORE`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-23` / `ACT-ITEM-23-001` 切片 `23-001-CORE` / `CTR-ITEM-23-014` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 11/11 + 001-C 8/8；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M7` |
| 覆盖 | Domain `validateArtifactSnapshotCoreV1`。**不覆盖** 转移表 / fields / persist / 001-A 整页 |
| 已完成前置 | `WO-ITEM-23-001-C` `done/accepted`。本刀必须调用 001-C。不调用 type registry |
| 直接后继 | [`WO-ITEM-23-001-REF`](./WO-ITEM-23-001-REF.md) 领取 leftover snapshot ref 信封。leftover 转移表 / fields schema / persist 仍开。001-A / 001-B 整页仍 blocked |
| 迁移分类 | `适配复用` 001-C publication + ExactRef leftover + identity leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` `typeRef`/`title`/`publication` + 001-C | **closed**（本刀 leftover 钉） |
| `02` `draft→published→archived` 转移表 / persist | **out of scope** |
| `03` fields / relations / type registry | **out of scope** |
| `04` 23-001-A / 001-B / 20-001 / 31-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **snapshot 核心信封 Domain** 半边。不把 001-A 标 ready。转移 / fields / persist 仍开。

## 1. 功能与目标

给 Artifact snapshot 一条同步 Domain：closed `{ typeRef, title, publication }` → 冻结核心或稳定错误。不写 persist，不算 digest。

### 1.1 leftover 钉

根闭集恰好三键：`typeRef`、`title`、`publication`。

优先级：根信封 → 001-C → typeRef → title。

- **必须**调用 `classifyArtifactPublicationV1({ publication })`。只传 `{ publication }`。001-C 错误原样返回
- `typeRef` leftover 钉 `ExactRef<"artifact-type">` 三键 `{ kind, id, revision }`：`kind==="artifact-type"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` `1..2147483647` 非 `-0`
- `title` leftover 钉 identity：非空 string，UTF-8 `1..256`，无 NUL / unpaired surrogate。**不**发明 ExactRef 正则或标题文法
- extra-key（含 `fields` / `relations` / `contentRef` / `createdAt` / `owner` / `fingerprint`）/ 缺必填 → `ARTIFACT_SCHEMA_INVALID`
- 不发明 `ARTIFACT_TITLE_INVALID` / `ARTIFACT_PUBLICATION_INVALID`。不发 `ARTIFACT_TYPE_UNKNOWN`
- **禁止**调用 `sha256Digest` / `new Date`
- 无 `Date`；不 import `host/` / `session/**` / `agent/**`

成功 `{ status:"ok", value:{ typeRef, title, publication } }`，递归 freeze。

### 1.2 非目标

转移表；fields schema；relations；persist；type registry；001-A 整页。

## 2. 必要背景与系统边界

公共类型已写死三键。001-C 已钉 publication。title 不是 ExactRef。架构 `classifyPath` 只认 `artifact/domain/`。

## 3. 架构位置与调用链

```text
validateArtifactSnapshotCoreV1({ typeRef, title, publication })
→ 根三键
→ classifyArtifactPublicationV1
→ ExactRef artifact-type
→ title identity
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
docs/items/ITEM-23-artifact-intake/work-orders/WO-ITEM-23-001-C.md
docs/items/ITEM-23-artifact-intake/work-orders/WO-ITEM-23-001-CORE.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/artifact/domain/snapshot-core.ts
packages/sdk/test/fixtures/item-23/snapshot-core.v1.json
packages/sdk/test/item-23/p0/snapshot-core.test.ts
```

禁止改 001-C 产品函数体。禁止占用 `FX-ITEM-23-001`～`014`。禁止把 23-001-A / 001-B / 20-001 / 31-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。

禁止键：`fields` / `relations` / `contentRef` / `createdAt` / `owner` / `fingerprint` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-23-014

**Surface：** `packages/sdk/src/artifact/domain/snapshot-core.ts#validateArtifactSnapshotCoreV1`。无 public export。

**输入 / 输出：** closed `{ typeRef, title, publication }` → frozen core。

**稳定错误：** `ARTIFACT_SCHEMA_INVALID`。本切片不发 `ARTIFACT_TYPE_UNKNOWN`。

**Mock / 消费方：** focused `FX-ITEM-23-015`。001-C 回归。不要冻 001-A 整页。

**版本：** `1`。转移表 / fields / persist / 标 001-A ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。

## 7. 验收

`snapshot-core.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-23-015",contractVersion:1,cases:[...]}`。至少：

| id | expected |
|---|---|
| `legal-draft` | typeRef + 非空 title + draft → `ok` |
| `legal-archived` | publication archived → `ok` |
| `unknown-publication` | `publication=live` → `ARTIFACT_SCHEMA_INVALID` |
| `extra-fields` | 根含 `fields` → `ARTIFACT_SCHEMA_INVALID` |
| `empty-title` | `title=""` → `ARTIFACT_SCHEMA_INVALID` |
| `wrong-kind` | `typeRef.kind="artifact"` → `ARTIFACT_SCHEMA_INVALID` |
| `empty-id` | `typeRef.id=""` → `ARTIFACT_SCHEMA_INVALID` |
| `extra-root` | 根含 `fingerprint` → `ARTIFACT_SCHEMA_INVALID` |

另证：源码含 `classifyArtifactPublicationV1` 调用；不得含 `ARTIFACT_TYPE_UNKNOWN` / `ARTIFACT_TITLE_INVALID` / `sha256Digest` / `new Date` / `from "../../host`。001-C 回归仍绿。NUL title 在 focused TS 另证。`-0` revision 在 focused TS 另证。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-23/p0/snapshot-core.test.ts packages/sdk/test/item-23/p0/publication.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/artifact/domain/snapshot-core.ts packages/sdk/test/item-23/p0/snapshot-core.test.ts
git diff --check -- packages/sdk/src/artifact/domain/snapshot-core.ts packages/sdk/test/fixtures/item-23/snapshot-core.v1.json packages/sdk/test/item-23/p0/snapshot-core.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 001-C；不调 digest / registry
- [x] legal-draft 合法；extra fields / 空 title / 错 kind / 未知 publication 为 `ARTIFACT_SCHEMA_INVALID`
- [x] 不改 001-C 产品；23-001-A / 001-B / 20-001 / 31-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要转移表 / fields schema / persist / 把 23-001-A 或 20-001 或 31-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 23-001-A / 001-B / 20-001 / 31-001 页首为 ready。
