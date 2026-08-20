# WO-ITEM-23-001-REF Artifact snapshot ref 信封 Domain（无 fields / 无转移 / 无 persist）

> 本页是 ACT-ITEM-23-001 的 **001-REF** 唯一开工入口。实现者只读本页、CTR-ITEM-23-015、公共类型 `ArtifactSnapshot` 的 `ref`/`typeRef`/`title`/`publication`、已验收 [`001-CORE`](./WO-ITEM-23-001-CORE.md)、20-001-INLINE / 20-001-CAP ExactRef leftover。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ typeRef, title, publication, ref }` → **必须调用** CORE。**不是** classify 微 WO。**不是** CORE 再包一层 publication。**不是** 独立 `{ ref }` ExactRef wrap。**不是** 可选 `{ contentRef }`。**不是** 转移表。**不是** persist。**不得把 23-001-A / 001-B / 20-001 / 22-001-A / 28-001 / 31-001 整页标 ready。** 不得改 001-C / CORE 产品函数体。不得占用 `FX-ITEM-23-001`～`015`。字母名是 **`REF`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-23` / `ACT-ITEM-23-001` 切片 `23-001-REF` / `CTR-ITEM-23-015` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 11/11 + 001-CORE 11/11；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M7` |
| 覆盖 | Domain `validateArtifactSnapshotRefV1`。**不覆盖** 转移表 / fields / persist / owner / contentRef / 独立 `{ ref }` / 001-A 整页 |
| 已完成前置 | `WO-ITEM-23-001-CORE` `done/accepted`。本刀必须调用 CORE。不得把 `ref` 喂给 CORE。不调用 type registry |
| 直接后继 | [`WO-ITEM-23-001-OWNER`](./WO-ITEM-23-001-OWNER.md) 领取 leftover snapshot owner 信封。leftover 转移表 / fields schema / persist / contentRef 仍开。001-A / 001-B 整页仍 blocked。不得把 23-001-A / 001-B / 20-001 / 22-001-A / 28-001 / 31-001 标 ready |
| 迁移分类 | `适配复用` 001-CORE + ExactRef leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 四键 `{ typeRef, title, publication, ref }` + CORE + ExactRef artifact | **closed**（本刀 leftover 钉） |
| `02` 转移表 / fields schema / persist | **out of scope** |
| `03` owner / contentRef / createdAt / 独立 `{ ref }` | **out of scope** |
| `04` 23-001-A / 001-B / 20-001 / 22-001-A / 28-001 / 31-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **snapshot ref 信封 Domain** 半边。不把 001-A 标 ready。转移 / fields / persist / owner / contentRef 仍开。禁止独立 `{ ref }`。禁止可选 `{ contentRef }` 缺省退回 CORE。

## 1. 功能与目标

给 Artifact snapshot 一条同步 Domain：closed `{ typeRef, title, publication, ref }` → 冻结四键信封或稳定错误。不写 persist，不算 digest。

### 1.1 leftover 钉

根闭集恰好四键：`typeRef`、`title`、`publication`、`ref`。

优先级：根信封 → 抽出 CORE 三键 → `validateArtifactSnapshotCoreV1({ typeRef, title, publication })` → leftover 钉 `ref` ExactRef `"artifact"`。

- **必须**调用 `validateArtifactSnapshotCoreV1({ typeRef, title, publication })`。只传三键。CORE 错误原样返回（`ARTIFACT_SCHEMA_INVALID`）。**禁止**把 `ref` 喂给 CORE（CORE extra-key 会拒）
- **禁止**独立闭集 `{ ref }`（ExactRef wrap 过薄）。**禁止**独立可选 `{ contentRef }`（缺省退回 CORE）
- `ref` leftover 钉 `ExactRef<"artifact">` 三键 `{ kind, id, revision }`：`kind==="artifact"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` 整数 `1..2147483647` 非 `-0`
- extra-key（含 `fields` / `relations` / `contentRef` / `owner` / `createdAt` / `updatedAt` / `sourceTrace` / `fingerprint` / `callback` / `execute` / `grant` / `path`）/ 缺 `ref` → `ARTIFACT_SCHEMA_INVALID`
- CORE 合法三键缺 `ref`、或 CORE 合法三键加坏 `ref`，本刀独立可观察为 `ARTIFACT_SCHEMA_INVALID`（CORE 会接受该三键）
- 不发明 `ARTIFACT_REF_INVALID`。不 leftover 钉 fields schema / 转移表 / persist / owner / contentRef / createdAt
- **禁止**调用 `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**`

成功 `{ status:"ok", value:{ typeRef, title, publication, ref } }`，递归 freeze。`typeRef`/`title`/`publication` 用 CORE frozen value。

### 1.2 非目标

转移表；fields schema；relations；persist；owner；contentRef；createdAt；独立 `{ ref }`；可选 `{ contentRef }`；001-A 整页。

## 2. 必要背景与系统边界

公共类型已写死 `ref: ExactRef<"artifact">`。001-CORE 闭集 `{ typeRef, title, publication }`；`ref` 对 CORE 是 extra。本刀只改 kind 字面为 `"artifact"`，复用已钉 ExactRef leftover。架构 `classifyPath` 只认 `artifact/domain/`。

## 3. 架构位置与调用链

```text
validateArtifactSnapshotRefV1({ typeRef, title, publication, ref })
→ 根四键
→ validateArtifactSnapshotCoreV1({ typeRef, title, publication })
→ ExactRef artifact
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
docs/items/ITEM-23-artifact-intake/work-orders/WO-ITEM-23-001-CORE.md
docs/items/ITEM-23-artifact-intake/work-orders/WO-ITEM-23-001-REF.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/artifact/domain/snapshot-ref.ts
packages/sdk/test/fixtures/item-23/snapshot-ref.v1.json
packages/sdk/test/item-23/p0/snapshot-ref.test.ts
```

禁止改 001-C / CORE 产品函数体。禁止占用 `FX-ITEM-23-001`～`015`。禁止把 23-001-A / 001-B / 20-001 / 22-001-A / 28-001 / 31-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。

禁止键：`fields` / `relations` / `contentRef` / `owner` / `createdAt` / `updatedAt` / `sourceTrace` / `fingerprint` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-23-015

**Surface：** `packages/sdk/src/artifact/domain/snapshot-ref.ts#validateArtifactSnapshotRefV1`。无 public export。

**输入 / 输出：** closed `{ typeRef, title, publication, ref }` → frozen `{ typeRef, title, publication, ref }`。

**稳定错误：** `ARTIFACT_SCHEMA_INVALID`。本切片不发 `ARTIFACT_REF_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-23-016`。001-CORE 回归。不要冻 001-A 整页。

**版本：** `1`。转移表 / fields / persist / 独立 `{ ref }` / 标 001-A ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。

## 7. 验收

`snapshot-ref.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-23-016",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | CORE 合法三键 + `ref.kind="artifact"` + 非空 id + revision 1 → `ok` |
| `extra-fields` | 根含 `fields` → `ARTIFACT_SCHEMA_INVALID` |
| `extra-content` | 根含 `contentRef` → `ARTIFACT_SCHEMA_INVALID` |
| `missing-ref` | CORE 合法三键、无 `ref` → `ARTIFACT_SCHEMA_INVALID` |
| `wrong-kind` | `ref.kind="artifact-type"` → `ARTIFACT_SCHEMA_INVALID` |
| `extra-ref` | `ref` 含 extra → `ARTIFACT_SCHEMA_INVALID` |
| `extra-root` | 根含 `fingerprint` → `ARTIFACT_SCHEMA_INVALID` |
| `empty-id` | `ref.id=""` → `ARTIFACT_SCHEMA_INVALID` |

另证：源码含 `validateArtifactSnapshotCoreV1` 调用；不得含 `ARTIFACT_REF_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / persist。001-CORE 回归仍绿。`-0` revision 在 focused TS 另证，不进 JSON。四键根合法 `ref` 但 `title=""` 在 focused TS 另证 CORE 错误原样。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-23/p0/snapshot-ref.test.ts packages/sdk/test/item-23/p0/snapshot-core.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/artifact/domain/snapshot-ref.ts packages/sdk/test/item-23/p0/snapshot-ref.test.ts
git diff --check -- packages/sdk/src/artifact/domain/snapshot-ref.ts packages/sdk/test/fixtures/item-23/snapshot-ref.v1.json packages/sdk/test/item-23/p0/snapshot-ref.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 CORE；不调 persist / digest / registry；不发明 `ARTIFACT_REF_INVALID`
- [x] legal-min 合法；extra fields/content/root；missing-ref / wrong-kind / extra-ref / empty-id 为 `ARTIFACT_SCHEMA_INVALID`
- [x] 不改 001-C / CORE 产品；23-001-A / 001-B / 20-001 / 22-001-A / 28-001 / 31-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要转移表 / fields schema / persist / 独立 `{ ref }` / 把 23-001-A 或 20-001 或 22-001-A 或 28-001 或 31-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 23-001-A / 001-B / 20-001 / 22-001-A / 28-001 / 31-001 页首为 ready。
