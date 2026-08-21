# WO-ITEM-18-001-STAMP CharacterSnapshot updatedAt 信封 Domain（抽出 TIME / 无 Date / 无 fingerprint）

> 本页是 ACT-ITEM-18-001 的 **001-STAMP** 唯一开工入口。实现者只读本页、CTR-ITEM-18-038、公共类型 `CharacterSnapshot` 的 TIME 九键 + `updatedAt`、已验收 [`001-TIME`](./WO-ITEM-18-001-TIME.md)、16-001-TIME / 23-001-STAMP 时间串 leftover 纪律。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ schemaVersion, ref, state, revision, metadata, skillRefs, toolRefs, mcpServerRefs, createdAt, updatedAt }` → **必须抽出** TIME 九键。**不是** TIME 再包一层 createdAt。**不是** leftover 钉 `createdAt`+`updatedAt` 双必填从 BIND 起算。**不是** leftover 钉 `integrityFingerprint` identity。**不是** Date 解析器。**不是** persist。**不是** classify 微 WO。**不得把 18-001 / 18-003 / 18-008 / 10-002 / 08-004 / 19-001 整页标 ready。** 不得改 001-A～E / OWNER / DELETE / BINDING / SNAP / BIND / TIME / 003-* / 008-* 产品函数体。不得占用 `FX-ITEM-18-001`～`031`。字母名是 **`STAMP`**。路径 `WO-ITEM-18-001-STAMP` 与 ITEM-23 STAMP 不同。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-18` / `ACT-ITEM-18-001` 切片 `18-001-STAMP` / `CTR-ITEM-18-038` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + TIME 12/12；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | Domain `validateCharacterSnapshotStampV1`。**不覆盖** Date / fingerprint / persist / 001 整页 |
| 已完成前置 | `WO-ITEM-18-001-TIME` `done/accepted`。本刀必须调用 TIME。不得把 `updatedAt` 喂给 TIME。**禁止**调用 BIND / SNAP / OWNER / BINDING / 001-C |
| 直接后继 | leftover promptRef 已由 [`WO-ITEM-18-001-PROMPT`](./WO-ITEM-18-001-PROMPT.md) `done/accepted` 领取。leftover integrityFingerprint digest 仍开。001 整页仍 blocked。不得把 18-001 / 18-003 / 18-008 / 10-002 / 08-004 / 19-001 标 ready |
| 迁移分类 | `适配复用` TIME + identity leftover（16-TIME / 23-STAMP 时间串纪律）；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 十键 TIME 九键 + `updatedAt` leftover | **closed**（本刀 leftover 钉） |
| `02` integrityFingerprint digest / persist | **out of scope** |
| `03` Date 解析 / leftover 钉 digest | **out of scope** |
| `04` 18-001 / 18-003 / 18-008 / 10-002 / 08-004 / 19-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **CharacterSnapshot updatedAt 信封 Domain** 半边。不把 001 标 ready。fingerprint / persist 仍开。禁止独立 `{ updatedAt }` wrap。禁止发明 `CHARACTER_STAMP_INVALID` / `CHARACTER_SNAPSHOT_INVALID`。禁止 `new Date`。禁止 leftover 钉 `integrityFingerprint`。禁止抽出 BIND / SNAP。禁止缺 `updatedAt` 退回 TIME。禁止把 TIME 整包喂（TIME FORBIDDEN 含 `updatedAt`）。

TIME 已收口九键，把 `updatedAt` 当 extra。公共类型写必填 `updatedAt: string`。本刀 leftover 钉 identity，不解 ISO/Date。`integrityFingerprint` extra。本刀独立可观察：TIME 合法九键对本刀非法。本刀合法十键对 TIME 非法。缺 `updatedAt` 不得退回 TIME。BIND 合法八键对本刀非法。

## 1. 功能与目标

给 Character snapshot 一条同步 Domain：closed 十键 → 抽出 TIME 九键，leftover 钉 `updatedAt` identity，冻结 TIME 成功值 + `updatedAt` 或稳定错误。不 persist，不算 digest，不解 Date。

### 1.1 leftover 钉

根闭集恰好十键：`schemaVersion`、`ref`、`state`、`revision`、`metadata`、`skillRefs`、`toolRefs`、`mcpServerRefs`、`createdAt`、`updatedAt`。

优先级：根信封 → 抽出 TIME 九键 → leftover 钉 `updatedAt` identity。

- **必须**调用 `validateCharacterSnapshotTimeV1`。只传 TIME 九键。TIME / BIND 错误原样返回。**禁止**把 `updatedAt` 放进喂给 TIME 的对象
- **禁止**把同一根对象整包喂给 TIME
- **禁止**独立闭集 `{ updatedAt }`。**禁止**独立 TIME 九键 wrap（TIME 已验收）
- **禁止**调用 `validateCharacterSnapshotBindV1` / `validateCharacterSnapshotCoreV1` / `intersectAndPrepareCharacterOwnerWriteV1` / `intersectAndPrepareCharacterBindingWriteV1` / `sha256Digest`
- `updatedAt` leftover 钉 identity：非空 string，UTF-8 `1..256`，无 NUL，无 unpaired surrogate。**不**发明 ExactRef 正则。**不**解析 Date / ISO。测试可用 `"updated.1"`
- extra-key including `integrityFingerprint` / `promptRef` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `CHARACTER_INPUT_INVALID`，子 Domain=0
- TIME 合法九键缺 `updatedAt` → 本刀 `CHARACTER_INPUT_INVALID`（TIME 会接受）
- 本刀合法十键对 TIME 非法（TIME extra `updatedAt`）
- BIND 合法八键出现在根 → 本刀 `CHARACTER_INPUT_INVALID`
- 不发明 `CHARACTER_STAMP_INVALID` / `CHARACTER_TIME_INVALID` / `CHARACTER_SNAPSHOT_INVALID`。TIME 错误原样
- **禁止** leftover 钉 persist / Date / digest
- **禁止**调用 `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `hooks/domain` / `subagent/domain` / `skill/domain` / `delivery/domain` / `memory/domain`

缺必填 → `CHARACTER_INPUT_INVALID`。

成功 `{ status:"ok", value:{ schemaVersion, ref, state, revision, metadata, skillRefs, toolRefs, mcpServerRefs, createdAt, updatedAt } }`，其中前九键为 TIME frozen 成功值，`updatedAt` leftover identity。成功值不得含 `integrityFingerprint`。

### 1.2 非目标

Date 解析；integrityFingerprint digest；persist；独立 `{ updatedAt }` wrap；抽出 BIND / SNAP；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `updatedAt: string`。TIME FORBIDDEN 含 `updatedAt`。`integrityFingerprint` 是 digest。架构 `classifyPath` 只认 `character/domain/`。路径 `WO-ITEM-18-001-STAMP` ≠ ITEM-23 STAMP。

## 3. 架构位置与调用链

```text
validateCharacterSnapshotStampV1({ schemaVersion, ref, state, revision, metadata, skillRefs, toolRefs, mcpServerRefs, createdAt, updatedAt })
→ 根十键
→ extract TIME 九键
→ validateCharacterSnapshotTimeV1
→ updatedAt identity UTF-8 1..256
→ freeze TIME value + updatedAt
   或 CHARACTER_INPUT_INVALID / TIME 原样码
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`CharacterSnapshot.updatedAt`；TIME；16-TIME / 23-STAMP identity 纪律；CTR-ITEM-18 `CHARACTER_INPUT_INVALID`。禁止发明 `CHARACTER_STAMP_INVALID`。禁止占用 `FX-ITEM-18-001`～`031`。禁止调用 BIND / SNAP / OWNER / BINDING 产品。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-18-character/contract.md
docs/items/ITEM-18-character/behavior.md
docs/items/ITEM-18-character/README.md
docs/items/ITEM-18-character/work-orders/WO-ITEM-18-001.md
docs/items/ITEM-18-character/work-orders/WO-ITEM-18-001-TIME.md
docs/items/ITEM-18-character/work-orders/WO-ITEM-18-001-STAMP.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/character/domain/snapshot-stamp.ts
packages/sdk/test/fixtures/item-18/character-snapshot-stamp.v1.json
packages/sdk/test/item-18/p0/character-snapshot-stamp.test.ts
```

禁止改 001-A～E / OWNER / DELETE / BINDING / SNAP / BIND / TIME 产品函数体。禁止占用 `FX-ITEM-18-001`～`031`。禁止把 18-001 / 18-003 / 18-008 / 10-002 / 08-004 / 19-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 ready 一句。禁止改 ITEM-19 / ITEM-23 产品或文档。

禁止键：`integrityFingerprint` / `promptRef` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-18-038

**Surface：** `packages/sdk/src/character/domain/snapshot-stamp.ts#validateCharacterSnapshotStampV1`。无 public export。

**输入 / 输出：** closed 十键 → frozen `{ schemaVersion, ref, state, revision, metadata, skillRefs, toolRefs, mcpServerRefs, createdAt, updatedAt }`。前九键为 TIME frozen 成功值。`updatedAt` leftover identity。

**稳定错误：** `CHARACTER_INPUT_INVALID`。本切片不发 `CHARACTER_STAMP_INVALID` / `CHARACTER_TIME_INVALID` / `CHARACTER_SNAPSHOT_INVALID`。TIME 错误原样。

**Mock / 消费方：** focused `FX-ITEM-18-032`。TIME 回归。后继 fingerprint。不要冻 001 整页。

**版本：** `1`。Date / fingerprint / persist / leftover 钉 digest / 独立 `{ updatedAt }` / 整包喂 TIME / 缺 updatedAt 退回 TIME / 抽出 BIND/SNAP / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。不解 Date。

## 7. 验收

`character-snapshot-stamp.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-18-032",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | TIME 九键 + `updatedAt="updated.1"` → `ok` |
| `extra-hash` | 根含 `integrityFingerprint` → `CHARACTER_INPUT_INVALID` |
| `missing-updated` | 无 `updatedAt` → `CHARACTER_INPUT_INVALID` |
| `missing-created` | 无 `createdAt` → `CHARACTER_INPUT_INVALID` |
| `empty-updated` | `updatedAt=""` → `CHARACTER_INPUT_INVALID` |
| `missing-skills` | 无 `skillRefs` → `CHARACTER_INPUT_INVALID` |
| `extra-root` | 根含 `persist` → `CHARACTER_INPUT_INVALID` |
| `unknown-state` | `state="archived"` → `CHARACTER_INPUT_INVALID` |

另证：源码必须含 `validateCharacterSnapshotTimeV1`。源码不得含 `validateCharacterSnapshotBindV1` / `validateCharacterSnapshotCoreV1` / `CHARACTER_STAMP_INVALID` / `CHARACTER_SNAPSHOT_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `memory/domain` / `agent/domain`。TIME 回归仍绿。TIME 合法九键对本刀非法。本刀合法十键对 TIME 非法。BIND 合法八键对本刀非法。`schemaVersion="1"` 另证非法。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-18/p0/character-snapshot-stamp.test.ts packages/sdk/test/item-18/p0/character-snapshot-time.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/character/domain/snapshot-stamp.ts packages/sdk/test/item-18/p0/character-snapshot-stamp.test.ts
git diff --check -- packages/sdk/src/character/domain/snapshot-stamp.ts packages/sdk/test/fixtures/item-18/character-snapshot-stamp.v1.json packages/sdk/test/item-18/p0/character-snapshot-stamp.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 TIME；抽出九键，不整包喂；不 persist / digest / Date；不发明 `CHARACTER_STAMP_INVALID` / `CHARACTER_SNAPSHOT_INVALID`；缺 updatedAt 不得退回 TIME；不调用 BIND / SNAP / OWNER / BINDING
- [x] legal-min 合法；extra hash/root；missing-updated / missing-created / empty-updated / missing-skills / unknown-state 为 `CHARACTER_INPUT_INVALID`
- [x] 不改 TIME / BIND / SNAP / OWNER / BINDING 产品；18-001 / 18-003 / 18-008 / 10-002 / 08-004 / 19-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 Date 解析 / leftover 钉 digest / 缺 updatedAt 退回 TIME / 抽出 BIND 或 SNAP / 把 001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001 整页保持 blocked。
