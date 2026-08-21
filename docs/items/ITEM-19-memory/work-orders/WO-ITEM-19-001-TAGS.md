# WO-ITEM-19-001-TAGS MemorySnapshot tags 信封 Domain（抽出 STAMP + 001-A / 无 unique / 无 kind）

> 本页是 ACT-ITEM-19-001 的 **001-TAGS** 唯一开工入口。实现者只读本页、CTR-ITEM-19-034、公共类型 `MemorySnapshot` 的 STAMP 八键 + `tags`、已验收 [`001-STAMP`](./WO-ITEM-19-001-STAMP.md)、已验收 [`001-A`](./WO-ITEM-19-001-A.md)。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ schemaVersion, ref, state, revision, scope, artifactRefs, createdAt, updatedAt, tags }` → **必须抽出** STAMP 八键，**必须抽出** nested `{ tags }` 调 001-A。**不是** STAMP 再包一层 updatedAt。**不是** 独立 `{ tags }` wrap（001-A 已验收）。**不是** leftover 钉 `kind` identity。**不是** leftover 钉 `inputFingerprint`。**不是** leftover 钉 unique。**不是** persist。**不是** classify 微 WO。**不是** 001-K。**不得把 19-001 / 19-003 / 10-002 / 08-004 / 18-001 整页标 ready。** 不得改 001-A～J / INPUT / OWNER / DELETE / SNAP / REFS / TIME / STAMP / 003-* 产品函数体。不得占用 `FX-ITEM-19-001`～`029`。字母名是 **`TAGS`**。不得冻 `001-K`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-19` / `ACT-ITEM-19-001` 切片 `19-001-TAGS` / `CTR-ITEM-19-034` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + STAMP 12/12 + 001-A 8/8；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | Domain `validateMemorySnapshotTagsV1`。**不覆盖** kind / unique / fingerprint / content / retention / persist / 001-K / 001 整页 |
| 已完成前置 | `WO-ITEM-19-001-STAMP` `done/accepted`。`WO-ITEM-19-001-A` `done/accepted`。本刀必须调用 STAMP 与 001-A。不得把 `tags` 喂给 STAMP。不得把九键整包喂给 001-A。**禁止**调用 TIME / REFS / SNAP / OWNER / DELETE / kernel `validateExactRef` |
| 直接后继 | leftover content 已由 [`WO-ITEM-19-001-BODY`](./WO-ITEM-19-001-BODY.md) `done/accepted` 领取。leftover kind 上界 / retention / inputFingerprint 仍开。001 整页仍 blocked。不得冻 001-K。不得把 19-001 / 19-003 / 10-002 / 08-004 / 18-001 标 ready |
| 迁移分类 | `适配复用` STAMP + 001-A tags leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 九键 STAMP 八键 + `tags` leftover | **closed**（本刀 leftover 钉，走 001-A） |
| `02` kind 上界 / fingerprint digest / content / retention / persist | **out of scope** |
| `03` unique / 独立 `{ tags }` wrap / 001-K | **out of scope** |
| `04` 19-001 / 19-003 / 10-002 / 08-004 / 18-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **MemorySnapshot tags 信封 Domain** 半边。不把 001 标 ready。不得冻 001-K。kind / fingerprint / content / retention / persist 仍开。禁止独立 `{ tags }` wrap。禁止发明 `MEMORY_TAGS_INVALID` / `MEMORY_SNAPSHOT_INVALID`。禁止 `new Date`。禁止 leftover 钉 `kind` identity。禁止发明 unique。禁止内联再写 64×128。禁止缺 `tags` 退回 STAMP。禁止把 STAMP 整包喂（STAMP FORBIDDEN 含 `tags`）。禁止把九键整包喂给 001-A。禁止调用 kernel `validateExactRef`。

STAMP 已收口八键，把 `tags` 当 extra。公共类型写必填 `tags: readonly string[]`。合同「tags 各≤128 bytes/最多64」。本刀 leftover 钉该数组为新信封必填键，**必须抽出** nested `{ tags }` 调用已验收 `validateMemoryTagsV1`（dense `0..64`，每项 UTF-8 `0..128` 无 NUL；空数组合法）。合同未写 unique，**不得发明 unique**。本刀独立可观察：STAMP 合法八键对本刀非法。本刀合法九键对 STAMP 非法。001-A 合法 `{ tags }` 对本刀非法。缺 `tags` 不得退回 STAMP。TIME 合法七键对本刀非法。

## 1. 功能与目标

给 Memory snapshot 一条同步 Domain：closed 九键 → 抽出 STAMP 八键，抽出 nested `{ tags }` 调 001-A，冻结 STAMP 成功值 + 001-A `tags` 或稳定错误。不 persist，不算 digest，不解 Date，不 uniqueness，不钉 kind。

### 1.1 leftover 钉

根闭集恰好九键：`schemaVersion`、`ref`、`state`、`revision`、`scope`、`artifactRefs`、`createdAt`、`updatedAt`、`tags`。

优先级：根信封 → 抽出 STAMP 八键 → 抽出 nested `{ tags }` 调 001-A。

- **必须**调用 `validateMemorySnapshotStampV1`。只传 STAMP 八键。STAMP / TIME 错误原样返回。**禁止**把 `tags` 放进喂给 STAMP 的对象
- **必须**调用 `validateMemoryTagsV1`。只传 `Object.freeze({ tags: root.get("tags") })`。001-A 错误原样返回。**禁止**把九键整包喂给 001-A。**禁止**把裸数组当 001-A 根
- **禁止**把同一根对象整包喂给 STAMP
- **禁止**独立闭集 `{ tags }`。**禁止**独立 STAMP 八键 wrap（STAMP 已验收）
- **禁止**调用 `validateMemorySnapshotTimeV1` / `validateMemorySnapshotRefsV1` / `validateMemorySnapshotCoreV1` / `intersectAndPrepareMemoryWriteV1` / `validateExactRef` / `sha256Digest`
- **禁止**内联再写 64×128 / dense / NUL。tags 界以 001-A 为准
- extra-key including `owner` / `kind` / `content` / `retention` / `inputFingerprint` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` / `queryFingerprint` / `cursor` → `MEMORY_INVALID_INPUT`，子 Domain=0
- STAMP 合法八键缺 `tags` → 本刀 `MEMORY_INVALID_INPUT`（STAMP 会接受）
- 本刀合法九键对 STAMP 非法（STAMP extra `tags`）
- 001-A 合法 `{ tags }` 出现在根 → 本刀 `MEMORY_INVALID_INPUT`
- TIME 合法七键出现在根 → 本刀 `MEMORY_INVALID_INPUT`
- 不发明 `MEMORY_TAGS_INVALID` / `MEMORY_STAMP_INVALID` / `MEMORY_SNAPSHOT_INVALID` / `ADMIN_INPUT_INVALID`。STAMP / 001-A 错误原样
- **禁止** leftover 钉 persist / Date / digest / unique / kind 上界 / content / retention / 001-K
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `character/domain` / `hooks/domain` / `subagent/domain` / `skill/domain`

缺必填 → `MEMORY_INVALID_INPUT`。

成功 `{ status:"ok", value:{ schemaVersion, ref, state, revision, scope, artifactRefs, createdAt, updatedAt, tags } }`，其中前八键为 STAMP frozen 成功值，`tags` 为 001-A frozen 成功值。成功值不得含 `kind` / `inputFingerprint`。

### 1.2 非目标

kind 上界；fingerprint digest；content；retention；persist；001-K；独立 `{ tags }` wrap；抽出 TIME / REFS / SNAP；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `tags: readonly string[]`。STAMP FORBIDDEN 含 `tags`。001-A 闭集 `{ tags }`。合同 tags `各≤128 bytes/最多64`。架构 `classifyPath` 只认 `memory/domain/`。不得冻 001-K。路径 `WO-ITEM-19-001-TAGS`。

## 3. 架构位置与调用链

```text
validateMemorySnapshotTagsV1({ schemaVersion, ref, state, revision, scope, artifactRefs, createdAt, updatedAt, tags })
→ 根九键
→ extract STAMP 八键
→ validateMemorySnapshotStampV1
→ extract nested { tags }
→ validateMemoryTagsV1
→ freeze STAMP value + 001-A tags
   或 MEMORY_INVALID_INPUT / STAMP 原样码 / 001-A 原样码
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`MemorySnapshot.tags`；STAMP；001-A；CTR-ITEM-19 `MEMORY_INVALID_INPUT`。禁止发明 `MEMORY_TAGS_INVALID`。禁止占用 `FX-ITEM-19-001`～`029`。禁止调用 TIME / REFS / SNAP / OWNER / kernel `validateExactRef`。禁止冻 001-K。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-19-memory/contract.md
docs/items/ITEM-19-memory/behavior.md
docs/items/ITEM-19-memory/README.md
docs/items/ITEM-19-memory/work-orders/WO-ITEM-19-001.md
docs/items/ITEM-19-memory/work-orders/WO-ITEM-19-001-STAMP.md
docs/items/ITEM-19-memory/work-orders/WO-ITEM-19-001-A.md
docs/items/ITEM-19-memory/work-orders/WO-ITEM-19-001-TAGS.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/memory/domain/snapshot-tags.ts
packages/sdk/test/fixtures/item-19/memory-snapshot-tags.v1.json
packages/sdk/test/item-19/p0/memory-snapshot-tags.test.ts
```

禁止改 001-A～J / INPUT / OWNER / DELETE / SNAP / REFS / TIME / STAMP / 003-* 产品函数体。禁止占用 `FX-ITEM-19-001`～`029`。禁止把 19-001 / 19-003 / 10-002 / 08-004 / 18-001 整页标 ready。禁止冻 001-K。数字字面不得下划线。roadmap 只许追加本刀 ready 一句。禁止改 ITEM-10 TIME 产品或文档。

禁止键：`owner` / `kind` / `content` / `retention` / `inputFingerprint` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` / `queryFingerprint` / `cursor`。

## 5. Contract

### CTR-ITEM-19-034

**Surface：** `packages/sdk/src/memory/domain/snapshot-tags.ts#validateMemorySnapshotTagsV1`。无 public export。

**输入 / 输出：** closed 九键 → frozen `{ schemaVersion, ref, state, revision, scope, artifactRefs, createdAt, updatedAt, tags }`。前八键为 STAMP frozen 成功值。`tags` 为 001-A frozen 成功值。

**稳定错误：** `MEMORY_INVALID_INPUT`。本切片不发 `MEMORY_TAGS_INVALID` / `MEMORY_STAMP_INVALID` / `MEMORY_SNAPSHOT_INVALID` / `ADMIN_INPUT_INVALID`。STAMP / 001-A 错误原样。

**Mock / 消费方：** focused `FX-ITEM-19-030`。STAMP 回归。001-A 回归。不要冻 001 整页。不得冻 001-K。

**版本：** `1`。kind 上界 / unique / persist / leftover 钉 digest / 独立 `{ tags }` / 整包喂 STAMP / 整包喂 001-A / 缺 tags 退回 STAMP / 抽出 TIME/REFS/SNAP / 内联 64×128 / 冻 001-K / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。不解 Date。

## 7. 验收

`memory-snapshot-tags.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-19-030",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | STAMP 八键 + `tags=[]` → `ok` |
| `extra-hash` | 根含 `inputFingerprint` → `MEMORY_INVALID_INPUT` |
| `extra-kind` | 根含 `kind` → `MEMORY_INVALID_INPUT` |
| `missing-tags` | 无 `tags` → `MEMORY_INVALID_INPUT` |
| `missing-updated` | 无 `updatedAt` → `MEMORY_INVALID_INPUT` |
| `too-many` | `tags` 长度 65 → `MEMORY_INVALID_INPUT` |
| `extra-root` | 根含 `persist` → `MEMORY_INVALID_INPUT` |
| `unknown-state` | `state="disabled"` → `MEMORY_INVALID_INPUT` |

另证：源码必须含 `validateMemorySnapshotStampV1`。源码必须含 `validateMemoryTagsV1`。源码不得含 `validateMemorySnapshotTimeV1` / `validateMemorySnapshotRefsV1` / `validateMemorySnapshotCoreV1` / `validateExactRef` / `MEMORY_TAGS_INVALID` / `MEMORY_SNAPSHOT_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `character/domain` / `agent/domain`。STAMP 回归仍绿。001-A 回归仍绿。STAMP 合法八键对本刀非法。本刀合法九键对 STAMP 非法。001-A 合法 `{ tags }` 对本刀非法。`schemaVersion="1"` 另证非法。不得冻 001-K。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-19/p0/memory-snapshot-tags.test.ts packages/sdk/test/item-19/p0/memory-snapshot-stamp.test.ts packages/sdk/test/item-19/p0/tags.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/memory/domain/snapshot-tags.ts packages/sdk/test/item-19/p0/memory-snapshot-tags.test.ts
git diff --check -- packages/sdk/src/memory/domain/snapshot-tags.ts packages/sdk/test/fixtures/item-19/memory-snapshot-tags.v1.json packages/sdk/test/item-19/p0/memory-snapshot-tags.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 STAMP 与 001-A；抽出八键，抽出 nested `{ tags }`，不整包喂；不 persist / digest / Date；不发明 `MEMORY_TAGS_INVALID` / `MEMORY_SNAPSHOT_INVALID`；缺 tags 不得退回 STAMP；不调用 TIME / REFS / SNAP / OWNER / kernel `validateExactRef`；不内联 64×128；不得冻 001-K
- [x] legal-min 合法；extra hash/kind/root；missing-tags / missing-updated / too-many / unknown-state 为 `MEMORY_INVALID_INPUT`
- [x] 不改 STAMP / TIME / REFS / SNAP / 001-A 产品；19-001 / 19-003 / 10-002 / 08-004 / 18-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 leftover 钉 kind 上界 / leftover 钉 digest / 缺 tags 退回 STAMP / 抽出 TIME/REFS/SNAP / 独立 `{ tags }` wrap / 内联 64×128 / 冻 001-K / 把 001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001 整页保持 blocked。不得冻 001-K。
