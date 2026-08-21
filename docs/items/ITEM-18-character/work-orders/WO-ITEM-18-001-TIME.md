# WO-ITEM-18-001-TIME CharacterSnapshot createdAt 信封 Domain（抽出 BIND / 无 Date / 无 fingerprint）

> 本页是 ACT-ITEM-18-001 的 **001-TIME** 唯一开工入口。实现者只读本页、CTR-ITEM-18-037、公共类型 `CharacterSnapshot` 的 BIND 八键 + `createdAt`、已验收 [`001-BIND`](./WO-ITEM-18-001-BIND.md)、16-001-TIME / 23-001-STAMP 时间串 leftover 纪律。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ schemaVersion, ref, state, revision, metadata, skillRefs, toolRefs, mcpServerRefs, createdAt }` → **必须抽出** BIND 八键。**不是** BIND 再包一层数组。**不是** leftover 钉 `updatedAt`（与 `createdAt` 绑成双必填留给后继 STAMP）。**不是** leftover 钉 `integrityFingerprint` identity。**不是** Date 解析器。**不是** persist。**不是** classify 微 WO。**不得把 18-001 / 18-003 / 18-008 / 10-002 / 08-004 / 19-001 整页标 ready。** 不得改 001-A～E / OWNER / DELETE / BINDING / SNAP / BIND / 003-* / 008-* 产品函数体。不得占用 `FX-ITEM-18-001`～`030`。字母名是 **`TIME`**。路径 `WO-ITEM-18-001-TIME` 与 ITEM-16 TIME 不同。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-18` / `ACT-ITEM-18-001` 切片 `18-001-TIME` / `CTR-ITEM-18-037` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + BIND 14/14；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | Domain `validateCharacterSnapshotTimeV1`。**不覆盖** Date / updatedAt / fingerprint / persist / 001 整页 |
| 已完成前置 | `WO-ITEM-18-001-BIND` `done/accepted`。本刀必须调用 BIND。不得把 `createdAt` 喂给 BIND。**禁止**调用 SNAP / OWNER / BINDING / 001-C |
| 直接后继 | leftover updatedAt 已由 [`WO-ITEM-18-001-STAMP`](./WO-ITEM-18-001-STAMP.md) `done/accepted` 领取。leftover integrityFingerprint digest 仍开。001 整页仍 blocked。不得把 18-001 / 18-003 / 18-008 / 10-002 / 08-004 / 19-001 标 ready |
| 迁移分类 | `适配复用` BIND + identity leftover（16-TIME / 23-STAMP 时间串纪律）；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 九键 BIND 八键 + `createdAt` leftover | **closed**（本刀 leftover 钉） |
| `02` integrityFingerprint digest / persist | **out of scope** |
| `03` Date 解析 / leftover 钉 `updatedAt` 双必填 | **out of scope** |
| `04` 18-001 / 18-003 / 18-008 / 10-002 / 08-004 / 19-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **CharacterSnapshot createdAt 信封 Domain** 半边。不把 001 标 ready。fingerprint / updatedAt / persist 仍开。禁止独立 `{ createdAt }` wrap。禁止发明 `CHARACTER_TIME_INVALID` / `CHARACTER_SNAPSHOT_INVALID`。禁止 `new Date`。禁止 leftover 钉 `integrityFingerprint`。禁止把 `createdAt`+`updatedAt` 绑成双必填（16-TIME 只钉 createdAt；updatedAt 留给后继）。禁止缺 `createdAt` 退回 BIND。禁止把 BIND 整包喂（BIND FORBIDDEN 含 `createdAt`）。

BIND 已收口八键，把 `createdAt` 当 extra。公共类型写必填 `createdAt: string`。本刀 leftover 钉 identity，不解 ISO/Date。`updatedAt` extra。本刀独立可观察：BIND 合法八键对本刀非法。本刀合法九键对 BIND 非法。缺 `createdAt` 不得退回 BIND。

## 1. 功能与目标

给 Character snapshot 一条同步 Domain：closed 九键 → 抽出 BIND 八键，leftover 钉 `createdAt` identity，冻结 BIND 成功值 + `createdAt` 或稳定错误。不 persist，不算 digest，不解 Date。

### 1.1 leftover 钉

根闭集恰好九键：`schemaVersion`、`ref`、`state`、`revision`、`metadata`、`skillRefs`、`toolRefs`、`mcpServerRefs`、`createdAt`。

优先级：根信封 → 抽出 BIND 八键 → leftover 钉 `createdAt` identity。

- **必须**调用 `validateCharacterSnapshotBindV1`。只传 BIND 八键。BIND / SNAP 错误原样返回。**禁止**把 `createdAt` 放进喂给 BIND 的对象
- **禁止**把同一根对象整包喂给 BIND
- **禁止**独立闭集 `{ createdAt }`。**禁止**独立 BIND 八键 wrap（BIND 已验收）
- **禁止**调用 `validateCharacterSnapshotCoreV1` / `intersectAndPrepareCharacterOwnerWriteV1` / `intersectAndPrepareCharacterBindingWriteV1` / `sha256Digest`
- `createdAt` leftover 钉 identity：非空 string，UTF-8 `1..256`，无 NUL，无 unpaired surrogate。**不**发明 ExactRef 正则。**不**解析 Date / ISO。测试可用 `"created.1"`
- extra-key including `integrityFingerprint` / `updatedAt` / `promptRef` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `CHARACTER_INPUT_INVALID`，子 Domain=0
- BIND 合法八键缺 `createdAt` → 本刀 `CHARACTER_INPUT_INVALID`（BIND 会接受）
- 本刀合法九键对 BIND 非法（BIND extra `createdAt`）
- 不发明 `CHARACTER_TIME_INVALID` / `CHARACTER_SNAPSHOT_INVALID` / `CHARACTER_BIND_INVALID`。BIND 错误原样
- **禁止** leftover 钉 persist / Date / digest / unique / `updatedAt`
- **禁止**调用 `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `hooks/domain` / `subagent/domain` / `skill/domain` / `delivery/domain` / `memory/domain`

缺必填 → `CHARACTER_INPUT_INVALID`。

成功 `{ status:"ok", value:{ schemaVersion, ref, state, revision, metadata, skillRefs, toolRefs, mcpServerRefs, createdAt } }`，其中前八键为 BIND frozen 成功值，`createdAt` leftover identity。成功值不得含 `integrityFingerprint` / `updatedAt`。

### 1.2 非目标

Date 解析；updatedAt；integrityFingerprint digest；persist；独立 `{ createdAt }` wrap；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `createdAt: string`。BIND FORBIDDEN 含 `createdAt`。`updatedAt` 仍 extra。`integrityFingerprint` 是 digest。架构 `classifyPath` 只认 `character/domain/`。路径 `WO-ITEM-18-001-TIME` ≠ ITEM-16 TIME。

## 3. 架构位置与调用链

```text
validateCharacterSnapshotTimeV1({ schemaVersion, ref, state, revision, metadata, skillRefs, toolRefs, mcpServerRefs, createdAt })
→ 根九键
→ extract BIND 八键
→ validateCharacterSnapshotBindV1
→ createdAt identity UTF-8 1..256
→ freeze BIND value + createdAt
   或 CHARACTER_INPUT_INVALID / BIND 原样码
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`CharacterSnapshot.createdAt`；BIND；16-TIME identity 纪律；CTR-ITEM-18 `CHARACTER_INPUT_INVALID`。禁止发明 `CHARACTER_TIME_INVALID`。禁止占用 `FX-ITEM-18-001`～`030`。禁止调用 SNAP / OWNER / BINDING 产品。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-18-character/contract.md
docs/items/ITEM-18-character/behavior.md
docs/items/ITEM-18-character/README.md
docs/items/ITEM-18-character/work-orders/WO-ITEM-18-001.md
docs/items/ITEM-18-character/work-orders/WO-ITEM-18-001-BIND.md
docs/items/ITEM-18-character/work-orders/WO-ITEM-18-001-TIME.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/character/domain/snapshot-time.ts
packages/sdk/test/fixtures/item-18/character-snapshot-time.v1.json
packages/sdk/test/item-18/p0/character-snapshot-time.test.ts
```

禁止改 001-A～E / OWNER / DELETE / BINDING / SNAP / BIND / 003-* / 008-* 产品函数体。禁止占用 `FX-ITEM-18-001`～`030`。禁止把 18-001 / 18-003 / 18-008 / 10-002 / 08-004 / 19-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 ready 一句。禁止改 ITEM-16 / ITEM-19 产品或文档。

禁止键：`integrityFingerprint` / `updatedAt` / `promptRef` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-18-037

**Surface：** `packages/sdk/src/character/domain/snapshot-time.ts#validateCharacterSnapshotTimeV1`。无 public export。

**输入 / 输出：** closed 九键 → frozen `{ schemaVersion, ref, state, revision, metadata, skillRefs, toolRefs, mcpServerRefs, createdAt }`。前八键为 BIND frozen 成功值。`createdAt` leftover identity。

**稳定错误：** `CHARACTER_INPUT_INVALID`。本切片不发 `CHARACTER_TIME_INVALID` / `CHARACTER_SNAPSHOT_INVALID`。BIND 错误原样。

**Mock / 消费方：** focused `FX-ITEM-18-031`。BIND 回归。后继 updatedAt / fingerprint。不要冻 001 整页。

**版本：** `1`。Date / fingerprint / persist / leftover 钉 digest / leftover 钉 `updatedAt` 双必填 / 独立 `{ createdAt }` / 整包喂 BIND / 缺 createdAt 退回 BIND / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。不解 Date。

## 7. 验收

`character-snapshot-time.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-18-031",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | BIND 八键 + `createdAt="created.1"` → `ok` |
| `extra-hash` | 根含 `integrityFingerprint` → `CHARACTER_INPUT_INVALID` |
| `extra-updated` | 根含 `updatedAt` → `CHARACTER_INPUT_INVALID` |
| `missing-time` | 无 `createdAt` → `CHARACTER_INPUT_INVALID` |
| `missing-skills` | 无 `skillRefs` → `CHARACTER_INPUT_INVALID` |
| `empty-time` | `createdAt=""` → `CHARACTER_INPUT_INVALID` |
| `extra-root` | 根含 `persist` → `CHARACTER_INPUT_INVALID` |
| `unknown-state` | `state="archived"` → `CHARACTER_INPUT_INVALID` |

另证：源码必须含 `validateCharacterSnapshotBindV1`。源码不得含 `validateCharacterSnapshotCoreV1` / `intersectAndPrepareCharacterBindingWriteV1` / `CHARACTER_TIME_INVALID` / `CHARACTER_SNAPSHOT_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `memory/domain` / `agent/domain`。BIND 回归仍绿。BIND 合法八键对本刀非法。本刀合法九键对 BIND 非法。`schemaVersion="1"` 另证非法。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-18/p0/character-snapshot-time.test.ts packages/sdk/test/item-18/p0/character-snapshot-bind.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/character/domain/snapshot-time.ts packages/sdk/test/item-18/p0/character-snapshot-time.test.ts
git diff --check -- packages/sdk/src/character/domain/snapshot-time.ts packages/sdk/test/fixtures/item-18/character-snapshot-time.v1.json packages/sdk/test/item-18/p0/character-snapshot-time.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 BIND；抽出八键，不整包喂；不 persist / digest / Date；不发明 `CHARACTER_TIME_INVALID` / `CHARACTER_SNAPSHOT_INVALID`；缺 createdAt 不得退回 BIND；不调用 SNAP / OWNER / BINDING
- [x] legal-min 合法；extra hash/updated/root；missing-time / missing-skills / empty-time / unknown-state 为 `CHARACTER_INPUT_INVALID`
- [x] 不改 BIND / SNAP / OWNER / BINDING 产品；18-001 / 18-003 / 18-008 / 10-002 / 08-004 / 19-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 Date 解析 / leftover 钉 `updatedAt` 双必填 / leftover 钉 digest / 缺 createdAt 退回 BIND / 抽出 SNAP / 把 001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001 整页保持 blocked。
