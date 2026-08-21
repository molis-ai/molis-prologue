# WO-ITEM-19-001-BODY MemorySnapshot content 信封 Domain（抽出 TAGS + INPUT / 无 kind / 无 fingerprint）

> 本页是 ACT-ITEM-19-001 的 **001-BODY** 唯一开工入口。实现者只读本页、CTR-ITEM-19-035、公共类型 `MemorySnapshot` 的 TAGS 九键 + `content`、已验收 [`001-TAGS`](./WO-ITEM-19-001-TAGS.md)、已验收 [`001-INPUT`](./WO-ITEM-19-001-INPUT.md) 的 `validateMemoryContentV1`。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ schemaVersion, ref, state, revision, scope, artifactRefs, createdAt, updatedAt, tags, content }` → **必须抽出** TAGS 九键，**必须抽出** nested `content` 调 `validateMemoryContentV1`。**不是** TAGS 再包一层 tags。**不是** 独立 `{ content }` wrap（INPUT 已验收 content 闭集）。**不是** leftover 钉 `kind` identity。**不是** leftover 钉 `inputFingerprint` digest。**不是** leftover 钉 `retention.days` max。**不是** persist。**不是** classify 微 WO。**不是** 001-K。**不得把 19-001 / 19-003 / 10-002 / 08-004 / 18-001 / 20-001 整页标 ready。** 不得改 001-A～J / INPUT / OWNER / DELETE / SNAP / REFS / TIME / STAMP / TAGS / 003-* 产品函数体。不得占用 `FX-ITEM-19-001`～`030`。字母名是 **`BODY`**。路径 `WO-ITEM-19-001-BODY` 与 ITEM-20 BODY 不同。不得冻 `001-K`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-19` / `ACT-ITEM-19-001` 切片 `19-001-BODY` / `CTR-ITEM-19-035` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 13/13 + TAGS 12/12 + INPUT 14/14；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | Domain `validateMemorySnapshotContentV1`。**不覆盖** kind / fingerprint digest / retention / persist / 001-K / 001 整页 |
| 已完成前置 | `WO-ITEM-19-001-TAGS` `done/accepted`。`WO-ITEM-19-001-INPUT` `done/accepted`。本刀必须调用 TAGS 与 `validateMemoryContentV1`。不得把 `content` 喂给 TAGS。不得把十键整包喂给 INPUT。**禁止**调用 STAMP / TIME / REFS / SNAP / OWNER / DELETE / `computeMemoryInputFingerprintV1` / kernel `validateExactRef` |
| 直接后继 | leftover retention 已由 [`WO-ITEM-19-001-KEEP`](./WO-ITEM-19-001-KEEP.md) 领取。leftover kind 上界 / inputFingerprint digest / persist 仍开。001 整页仍 blocked。不得冻 001-K。不得把 19-001 / 19-003 / 10-002 / 08-004 / 18-001 / 20-001 标 ready |
| 迁移分类 | `适配复用` TAGS + INPUT content leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 十键 TAGS 九键 + `content` leftover | **closed**（本刀 leftover 钉，走 INPUT `validateMemoryContentV1`） |
| `02` kind 上界 / fingerprint digest / retention.days max / persist | **out of scope** |
| `03` 独立 `{ content }` wrap / wrapping STAMP leftover-pin content / 001-K | **out of scope** |
| `04` 19-001 / 19-003 / 10-002 / 08-004 / 18-001 / 20-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **MemorySnapshot content 信封 Domain** 半边。不把 001 标 ready。不得冻 001-K。kind / fingerprint / retention / persist 仍开。禁止独立 `{ content }` wrap。禁止发明 `MEMORY_BODY_INVALID` / `MEMORY_SNAPSHOT_INVALID` / `MEMORY_TAGS_INVALID`。禁止 `new Date`。禁止 leftover 钉 `kind` identity。禁止 leftover 钉 digest。禁止 leftover 钉 `retention.days` max。禁止缺 `content` 退回 TAGS。禁止把 TAGS 整包喂（TAGS FORBIDDEN 含 `content`）。禁止把十键整包喂给 INPUT。禁止把 nested `content` 再包成 `{ content: ... }`。禁止调用 `computeMemoryInputFingerprintV1`。禁止调用 kernel `validateExactRef`。

TAGS 已收口九键，把 `content` 当 extra。公共类型写必填 `content: MemoryContent`。INPUT 已验收 inline UTF-8 `0..16384` / resource ExactRef `"result-resource"`。wrapping STAMP leftover-pin content 曾因 fingerprint 把缺席 tags 编成 `[]` 而否决；TAGS 已收 tags，本刀 wrapping TAGS leftover-pin content 诚实。本刀 leftover 钉该对象为新信封必填键，**必须抽出** nested `content` 调用已验收 `validateMemoryContentV1`。本刀独立可观察：TAGS 合法九键对本刀非法。本刀合法十键对 TAGS 非法。INPUT 合法 `{ kind, text }` / `{ kind, ref }` 对本刀非法。缺 `content` 不得退回 TAGS。STAMP 合法八键对本刀非法。

## 1. 功能与目标

给 Memory snapshot 一条同步 Domain：closed 十键 → 抽出 TAGS 九键，抽出 nested `content` 调 INPUT，冻结 TAGS 成功值 + INPUT `content` 或稳定错误。不 persist，不算 digest，不解 Date，不钉 kind，不钉 retention。

### 1.1 leftover 钉

根闭集恰好十键：`schemaVersion`、`ref`、`state`、`revision`、`scope`、`artifactRefs`、`createdAt`、`updatedAt`、`tags`、`content`。

优先级：根信封 → 抽出 TAGS 九键 → 抽出 nested `content` 调 INPUT。

- **必须**调用 `validateMemorySnapshotTagsV1`。只传 TAGS 九键。TAGS / STAMP / 001-A 错误原样返回。**禁止**把 `content` 放进喂给 TAGS 的对象
- **必须**调用 `validateMemoryContentV1`。只传 `root.get("content")` 这个 nested 对象。INPUT 错误原样返回（含 `MEMORY_CONTENT_TOO_LARGE`）。**禁止**把十键整包喂给 INPUT。**禁止**把 nested content 再包成 `{ content: root.get("content") }`（INPUT 根闭集是 `{ kind, text }` 或 `{ kind, ref }`）
- **禁止**把同一根对象整包喂给 TAGS
- **禁止**独立闭集 `{ content }`。**禁止**独立 TAGS 九键 wrap（TAGS 已验收）
- **禁止**调用 `validateMemorySnapshotStampV1` / `validateMemorySnapshotTimeV1` / `validateMemorySnapshotRefsV1` / `validateMemorySnapshotCoreV1` / `computeMemoryInputFingerprintV1` / `intersectAndPrepareMemoryWriteV1` / `validateExactRef` / `sha256Digest`
- extra-key including `owner` / `kind` / `retention` / `inputFingerprint` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` / `queryFingerprint` / `cursor` → `MEMORY_INVALID_INPUT`，子 Domain=0
- TAGS 合法九键缺 `content` → 本刀 `MEMORY_INVALID_INPUT`（TAGS 会接受）
- 本刀合法十键对 TAGS 非法（TAGS extra `content`）
- INPUT 合法 `{ kind, text }` / `{ kind, ref }` 出现在根 → 本刀 `MEMORY_INVALID_INPUT`
- STAMP 合法八键出现在根 → 本刀 `MEMORY_INVALID_INPUT`
- 不发明 `MEMORY_BODY_INVALID` / `MEMORY_TAGS_INVALID` / `MEMORY_STAMP_INVALID` / `MEMORY_SNAPSHOT_INVALID` / `ADMIN_INPUT_INVALID`。TAGS / INPUT 错误原样
- **禁止** leftover 钉 persist / Date / digest / kind 上界 / retention.days max / 001-K
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `character/domain` / `hooks/domain` / `subagent/domain` / `skill/domain`

缺必填 → `MEMORY_INVALID_INPUT`。

成功 `{ status:"ok", value:{ schemaVersion, ref, state, revision, scope, artifactRefs, createdAt, updatedAt, tags, content } }`，其中前九键为 TAGS frozen 成功值，`content` 为 INPUT frozen 成功值。成功值不得含 `kind` / `owner` / `retention` / `inputFingerprint`。

### 1.2 非目标

kind 上界；fingerprint digest；retention；persist；001-K；独立 `{ content }` wrap；抽出 STAMP / TIME / REFS / SNAP；001 整页；ITEM-20 BODY。

## 2. 必要背景与系统边界

公共类型已写死 `content: MemoryContent`。TAGS FORBIDDEN 含 `content`。INPUT 闭集 inline `{ kind, text }` / resource `{ kind, ref }`。架构 `classifyPath` 只认 `memory/domain/`。不得冻 001-K。路径 `WO-ITEM-19-001-BODY`。与 ITEM-20 BODY 不同路径。

## 3. 架构位置与调用链

```text
validateMemorySnapshotContentV1({ schemaVersion, ref, state, revision, scope, artifactRefs, createdAt, updatedAt, tags, content })
→ 根十键
→ extract TAGS 九键
→ validateMemorySnapshotTagsV1
→ extract nested content
→ validateMemoryContentV1
→ freeze TAGS value + INPUT content
   或 MEMORY_INVALID_INPUT / TAGS 原样码 / INPUT 原样码
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`MemorySnapshot.content`；TAGS；INPUT `validateMemoryContentV1`；CTR-ITEM-19 `MEMORY_INVALID_INPUT` / `MEMORY_CONTENT_TOO_LARGE`。禁止发明 `MEMORY_BODY_INVALID`。禁止占用 `FX-ITEM-19-001`～`030`。禁止调用 STAMP / TIME / REFS / SNAP / OWNER / `computeMemoryInputFingerprintV1` / kernel `validateExactRef`。禁止冻 001-K。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-19-memory/contract.md
docs/items/ITEM-19-memory/behavior.md
docs/items/ITEM-19-memory/README.md
docs/items/ITEM-19-memory/work-orders/WO-ITEM-19-001.md
docs/items/ITEM-19-memory/work-orders/WO-ITEM-19-001-TAGS.md
docs/items/ITEM-19-memory/work-orders/WO-ITEM-19-001-INPUT.md
docs/items/ITEM-19-memory/work-orders/WO-ITEM-19-001-BODY.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/memory/domain/snapshot-content.ts
packages/sdk/test/fixtures/item-19/memory-snapshot-content.v1.json
packages/sdk/test/item-19/p0/memory-snapshot-content.test.ts
```

禁止改 001-A～J / INPUT / OWNER / DELETE / SNAP / REFS / TIME / STAMP / TAGS / 003-* 产品函数体。禁止占用 `FX-ITEM-19-001`～`030`。禁止把 19-001 / 19-003 / 10-002 / 08-004 / 18-001 / 20-001 整页标 ready。禁止冻 001-K。数字字面不得下划线。roadmap 只许追加本刀 ready 一句。禁止改 ITEM-17 RESOURCES 产品或文档。禁止改 ITEM-20 BODY。

禁止键：`owner` / `kind` / `retention` / `inputFingerprint` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` / `queryFingerprint` / `cursor`。

## 5. Contract

### CTR-ITEM-19-035

**Surface：** `packages/sdk/src/memory/domain/snapshot-content.ts#validateMemorySnapshotContentV1`。无 public export。

**输入 / 输出：** closed 十键 → frozen `{ schemaVersion, ref, state, revision, scope, artifactRefs, createdAt, updatedAt, tags, content }`。前九键为 TAGS frozen 成功值。`content` 为 INPUT frozen 成功值。

**稳定错误：** `MEMORY_INVALID_INPUT`。本切片不发 `MEMORY_BODY_INVALID` / `MEMORY_TAGS_INVALID` / `MEMORY_STAMP_INVALID` / `MEMORY_SNAPSHOT_INVALID` / `ADMIN_INPUT_INVALID`。TAGS / INPUT 错误原样（含 `MEMORY_CONTENT_TOO_LARGE`）。

**Mock / 消费方：** focused `FX-ITEM-19-031`。TAGS 回归。INPUT content 回归。不要冻 001 整页。不得冻 001-K。

**版本：** `1`。kind 上界 / persist / leftover 钉 digest / leftover 钉 retention.days max / 独立 `{ content }` / 整包喂 TAGS / 整包喂 INPUT / 把 nested content 再包成 `{ content }` / 缺 content 退回 TAGS / 抽出 STAMP/TIME/REFS/SNAP / 调用 `computeMemoryInputFingerprintV1` / 冻 001-K / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。不解 Date。

## 7. 验收

`memory-snapshot-content.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-19-031",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | TAGS 九键 + `content={kind:"inline",text:""}` → `ok` |
| `extra-hash` | 根含 `inputFingerprint` → `MEMORY_INVALID_INPUT` |
| `extra-kind` | 根含 `kind` → `MEMORY_INVALID_INPUT` |
| `missing-content` | 无 `content` → `MEMORY_INVALID_INPUT` |
| `missing-tags` | 无 `tags` → `MEMORY_INVALID_INPUT` |
| `extra-owner` | 根含 `owner` → `MEMORY_INVALID_INPUT` |
| `extra-root` | 根含 `persist` → `MEMORY_INVALID_INPUT` |
| `unknown-state` | `state="disabled"` → `MEMORY_INVALID_INPUT` |

另证：源码必须含 `validateMemorySnapshotTagsV1`。源码必须含 `validateMemoryContentV1`。源码不得含 `validateMemorySnapshotStampV1` / `validateMemorySnapshotTimeV1` / `validateMemorySnapshotRefsV1` / `validateMemorySnapshotCoreV1` / `computeMemoryInputFingerprintV1` / `validateExactRef` / `MEMORY_BODY_INVALID` / `MEMORY_SNAPSHOT_INVALID` / `MEMORY_TAGS_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `character/domain` / `agent/domain`。TAGS 回归仍绿。INPUT content 回归仍绿。TAGS 合法九键对本刀非法。本刀合法十键对 TAGS 非法。INPUT 合法 `{ kind, text }` 对本刀非法。`schemaVersion="1"` 另证非法。inline 空串合法。resource 变体合法。超大 inline 另证 `MEMORY_CONTENT_TOO_LARGE` 原样。不得冻 001-K。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-19/p0/memory-snapshot-content.test.ts packages/sdk/test/item-19/p0/memory-snapshot-tags.test.ts packages/sdk/test/item-19/p0/input.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/memory/domain/snapshot-content.ts packages/sdk/test/item-19/p0/memory-snapshot-content.test.ts
git diff --check -- packages/sdk/src/memory/domain/snapshot-content.ts packages/sdk/test/fixtures/item-19/memory-snapshot-content.v1.json packages/sdk/test/item-19/p0/memory-snapshot-content.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 TAGS 与 INPUT `validateMemoryContentV1`；抽出九键，抽出 nested `content`，不整包喂；不 persist / digest / Date；不发明 `MEMORY_BODY_INVALID` / `MEMORY_SNAPSHOT_INVALID`；缺 content 不得退回 TAGS；不调用 STAMP / TIME / REFS / SNAP / OWNER / `computeMemoryInputFingerprintV1` / kernel `validateExactRef`；不得冻 001-K
- [x] legal-min 合法；extra hash/kind/owner/root；missing-content / missing-tags / unknown-state 为 `MEMORY_INVALID_INPUT`
- [x] 不改 TAGS / STAMP / INPUT 产品；19-001 / 19-003 / 10-002 / 08-004 / 18-001 / 20-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 leftover 钉 kind 上界 / leftover 钉 digest / leftover 钉 retention.days max / 缺 content 退回 TAGS / 抽出 STAMP/TIME/REFS/SNAP / 独立 `{ content }` wrap / 调用 `computeMemoryInputFingerprintV1` / 冻 001-K / 把 001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001 整页保持 blocked。不得冻 001-K。
