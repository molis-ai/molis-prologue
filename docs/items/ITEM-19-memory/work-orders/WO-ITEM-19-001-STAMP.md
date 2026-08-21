# WO-ITEM-19-001-STAMP MemorySnapshot updatedAt 信封 Domain（抽出 TIME / 无 Date / 无 kind）

> 本页是 ACT-ITEM-19-001 的 **001-STAMP** 唯一开工入口。实现者只读本页、CTR-ITEM-19-033、公共类型 `MemorySnapshot` 的 TIME 七键 + `updatedAt`、已验收 [`001-TIME`](./WO-ITEM-19-001-TIME.md)、16-001-TIME / 18-001-STAMP 时间串 leftover 纪律。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ schemaVersion, ref, state, revision, scope, artifactRefs, createdAt, updatedAt }` → **必须抽出** TIME 七键。**不是** TIME 再包一层 createdAt。**不是** leftover 钉 `kind` identity。**不是** leftover 钉 `inputFingerprint`。**不是** Date 解析器。**不是** persist。**不是** classify 微 WO。**不是** 001-K。**不得把 19-001 / 19-003 / 10-002 / 08-004 / 18-001 整页标 ready。** 不得改 001-A～J / INPUT / OWNER / DELETE / SNAP / REFS / TIME / 003-* 产品函数体。不得占用 `FX-ITEM-19-001`～`028`。字母名是 **`STAMP`**。路径 `WO-ITEM-19-001-STAMP` 与 ITEM-18 / ITEM-23 STAMP 不同。不得冻 `001-K`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-19` / `ACT-ITEM-19-001` 切片 `19-001-STAMP` / `CTR-ITEM-19-033` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + TIME 12/12；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | Domain `validateMemorySnapshotStampV1`。**不覆盖** Date / kind / fingerprint / persist / 001-K / 001 整页 |
| 已完成前置 | `WO-ITEM-19-001-TIME` `done/accepted`。本刀必须调用 TIME。不得把 `updatedAt` 喂给 TIME。**禁止**调用 REFS / SNAP / OWNER / DELETE / kernel `validateExactRef` |
| 直接后继 | leftover tags 已由 [`WO-ITEM-19-001-TAGS`](./WO-ITEM-19-001-TAGS.md) `done/accepted` 领取。leftover kind 上界 / retention / inputFingerprint 仍开。001 整页仍 blocked。不得冻 001-K。不得把 19-001 / 19-003 / 10-002 / 08-004 / 18-001 标 ready |
| 迁移分类 | `适配复用` TIME + identity leftover（16-TIME / 18-STAMP 时间串纪律）；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 八键 TIME 七键 + `updatedAt` leftover | **closed**（本刀 leftover 钉） |
| `02` kind 上界 / fingerprint digest / persist | **out of scope** |
| `03` Date 解析 / leftover 钉 digest / 001-K | **out of scope** |
| `04` 19-001 / 19-003 / 10-002 / 08-004 / 18-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **MemorySnapshot updatedAt 信封 Domain** 半边。不把 001 标 ready。不得冻 001-K。kind / fingerprint / persist 仍开。禁止独立 `{ updatedAt }` wrap。禁止发明 `MEMORY_STAMP_INVALID` / `MEMORY_SNAPSHOT_INVALID`。禁止 `new Date`。禁止 leftover 钉 `kind` identity。禁止抽出 REFS / SNAP。禁止缺 `updatedAt` 退回 TIME。禁止把 TIME 整包喂（TIME FORBIDDEN 含 `updatedAt`）。禁止调用 kernel `validateExactRef`。

TIME 已收口七键，把 `updatedAt` 当 extra。公共类型写必填 `updatedAt: string`。本刀 leftover 钉 identity，不解 ISO/Date。`kind` extra。本刀独立可观察：TIME 合法七键对本刀非法。本刀合法八键对 TIME 非法。缺 `updatedAt` 不得退回 TIME。REFS 合法六键对本刀非法。

## 1. 功能与目标

给 Memory snapshot 一条同步 Domain：closed 八键 → 抽出 TIME 七键，leftover 钉 `updatedAt` identity，冻结 TIME 成功值 + `updatedAt` 或稳定错误。不 persist，不算 digest，不解 Date，不钉 kind。

### 1.1 leftover 钉

根闭集恰好八键：`schemaVersion`、`ref`、`state`、`revision`、`scope`、`artifactRefs`、`createdAt`、`updatedAt`。

优先级：根信封 → 抽出 TIME 七键 → leftover 钉 `updatedAt` identity。

- **必须**调用 `validateMemorySnapshotTimeV1`。只传 TIME 七键。TIME / REFS 错误原样返回。**禁止**把 `updatedAt` 放进喂给 TIME 的对象
- **禁止**把同一根对象整包喂给 TIME
- **禁止**独立闭集 `{ updatedAt }`。**禁止**独立 TIME 七键 wrap（TIME 已验收）
- **禁止**调用 `validateMemorySnapshotRefsV1` / `validateMemorySnapshotCoreV1` / `intersectAndPrepareMemoryWriteV1` / `validateExactRef` / `sha256Digest`
- `updatedAt` leftover 钉 identity：非空 string，UTF-8 `1..256`，无 NUL，无 unpaired surrogate。**不**发明 ExactRef 正则。**不**解析 Date / ISO。测试可用 `"updated.1"`
- extra-key including `owner` / `kind` / `content` / `tags` / `retention` / `inputFingerprint` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` / `queryFingerprint` / `cursor` → `MEMORY_INVALID_INPUT`，子 Domain=0
- TIME 合法七键缺 `updatedAt` → 本刀 `MEMORY_INVALID_INPUT`（TIME 会接受）
- 本刀合法八键对 TIME 非法（TIME extra `updatedAt`）
- REFS 合法六键出现在根 → 本刀 `MEMORY_INVALID_INPUT`
- 不发明 `MEMORY_STAMP_INVALID` / `MEMORY_TIME_INVALID` / `MEMORY_SNAPSHOT_INVALID` / `ADMIN_INPUT_INVALID`。TIME 错误原样
- **禁止** leftover 钉 persist / Date / digest / unique / kind 上界 / 001-K
- **禁止**调用 `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `character/domain` / `hooks/domain` / `subagent/domain` / `skill/domain`

缺必填 → `MEMORY_INVALID_INPUT`。

成功 `{ status:"ok", value:{ schemaVersion, ref, state, revision, scope, artifactRefs, createdAt, updatedAt } }`，其中前七键为 TIME frozen 成功值，`updatedAt` leftover identity。成功值不得含 `kind` / `inputFingerprint`。

### 1.2 非目标

Date 解析；kind 上界；fingerprint digest；persist；001-K；独立 `{ updatedAt }` wrap；抽出 REFS / SNAP；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `updatedAt: string`。TIME FORBIDDEN 含 `updatedAt`。`kind` 合同无上界。架构 `classifyPath` 只认 `memory/domain/`。不得冻 001-K。路径 `WO-ITEM-19-001-STAMP` ≠ ITEM-18 / ITEM-23 STAMP。

## 3. 架构位置与调用链

```text
validateMemorySnapshotStampV1({ schemaVersion, ref, state, revision, scope, artifactRefs, createdAt, updatedAt })
→ 根八键
→ extract TIME 七键
→ validateMemorySnapshotTimeV1
→ updatedAt identity UTF-8 1..256
→ freeze TIME value + updatedAt
   或 MEMORY_INVALID_INPUT / TIME 原样码
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`MemorySnapshot.updatedAt`；TIME；16-TIME / 18-STAMP identity 纪律；CTR-ITEM-19 `MEMORY_INVALID_INPUT`。禁止发明 `MEMORY_STAMP_INVALID`。禁止占用 `FX-ITEM-19-001`～`028`。禁止调用 REFS / SNAP / OWNER / kernel `validateExactRef`。禁止冻 001-K。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-19-memory/contract.md
docs/items/ITEM-19-memory/behavior.md
docs/items/ITEM-19-memory/README.md
docs/items/ITEM-19-memory/work-orders/WO-ITEM-19-001.md
docs/items/ITEM-19-memory/work-orders/WO-ITEM-19-001-TIME.md
docs/items/ITEM-19-memory/work-orders/WO-ITEM-19-001-STAMP.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/memory/domain/snapshot-stamp.ts
packages/sdk/test/fixtures/item-19/memory-snapshot-stamp.v1.json
packages/sdk/test/item-19/p0/memory-snapshot-stamp.test.ts
```

禁止改 001-A～J / INPUT / OWNER / DELETE / SNAP / REFS / TIME / 003-* 产品函数体。禁止占用 `FX-ITEM-19-001`～`028`。禁止把 19-001 / 19-003 / 10-002 / 08-004 / 18-001 整页标 ready。禁止冻 001-K。数字字面不得下划线。roadmap 只许追加本刀 ready 一句。禁止改 ITEM-18 STAMP 产品或文档。

禁止键：`owner` / `kind` / `content` / `tags` / `retention` / `inputFingerprint` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` / `queryFingerprint` / `cursor`。

## 5. Contract

### CTR-ITEM-19-033

**Surface：** `packages/sdk/src/memory/domain/snapshot-stamp.ts#validateMemorySnapshotStampV1`。无 public export。

**输入 / 输出：** closed 八键 → frozen `{ schemaVersion, ref, state, revision, scope, artifactRefs, createdAt, updatedAt }`。前七键为 TIME frozen 成功值。`updatedAt` leftover identity。

**稳定错误：** `MEMORY_INVALID_INPUT`。本切片不发 `MEMORY_STAMP_INVALID` / `MEMORY_TIME_INVALID` / `MEMORY_SNAPSHOT_INVALID` / `ADMIN_INPUT_INVALID`。TIME 错误原样。

**Mock / 消费方：** focused `FX-ITEM-19-029`。TIME 回归。后继 kind / fingerprint。不要冻 001 整页。不得冻 001-K。

**版本：** `1`。Date / kind 上界 / persist / leftover 钉 digest / 独立 `{ updatedAt }` / 整包喂 TIME / 缺 updatedAt 退回 TIME / 抽出 REFS/SNAP / 冻 001-K / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。不解 Date。

## 7. 验收

`memory-snapshot-stamp.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-19-029",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | TIME 七键 + `updatedAt="updated.1"` → `ok` |
| `extra-hash` | 根含 `inputFingerprint` → `MEMORY_INVALID_INPUT` |
| `extra-kind` | 根含 `kind` → `MEMORY_INVALID_INPUT` |
| `missing-updated` | 无 `updatedAt` → `MEMORY_INVALID_INPUT` |
| `missing-created` | 无 `createdAt` → `MEMORY_INVALID_INPUT` |
| `empty-updated` | `updatedAt=""` → `MEMORY_INVALID_INPUT` |
| `extra-root` | 根含 `persist` → `MEMORY_INVALID_INPUT` |
| `unknown-state` | `state="disabled"` → `MEMORY_INVALID_INPUT` |

另证：源码必须含 `validateMemorySnapshotTimeV1`。源码不得含 `validateMemorySnapshotRefsV1` / `validateMemorySnapshotCoreV1` / `validateExactRef` / `MEMORY_STAMP_INVALID` / `MEMORY_SNAPSHOT_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `character/domain` / `agent/domain`。TIME 回归仍绿。TIME 合法七键对本刀非法。本刀合法八键对 TIME 非法。REFS 合法六键对本刀非法。`schemaVersion="1"` 另证非法。不得冻 001-K。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-19/p0/memory-snapshot-stamp.test.ts packages/sdk/test/item-19/p0/memory-snapshot-time.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/memory/domain/snapshot-stamp.ts packages/sdk/test/item-19/p0/memory-snapshot-stamp.test.ts
git diff --check -- packages/sdk/src/memory/domain/snapshot-stamp.ts packages/sdk/test/fixtures/item-19/memory-snapshot-stamp.v1.json packages/sdk/test/item-19/p0/memory-snapshot-stamp.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 TIME；抽出七键，不整包喂；不 persist / digest / Date；不发明 `MEMORY_STAMP_INVALID` / `MEMORY_SNAPSHOT_INVALID`；缺 updatedAt 不得退回 TIME；不调用 REFS / SNAP / OWNER / kernel `validateExactRef`；不得冻 001-K
- [x] legal-min 合法；extra hash/kind/root；missing-updated / missing-created / empty-updated / unknown-state 为 `MEMORY_INVALID_INPUT`
- [x] 不改 TIME / REFS / SNAP 产品；19-001 / 19-003 / 10-002 / 08-004 / 18-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 Date 解析 / leftover 钉 kind 上界 / leftover 钉 digest / 缺 updatedAt 退回 TIME / 抽出 REFS 或 SNAP / 冻 001-K / 把 001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001 整页保持 blocked。不得冻 001-K。
