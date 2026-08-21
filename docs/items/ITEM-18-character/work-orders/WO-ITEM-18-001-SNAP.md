# WO-ITEM-18-001-SNAP CharacterSnapshot 核心信封 Domain（抽出 001-B / 无 fingerprint / 无数组）

> 本页是 ACT-ITEM-18-001 的 **001-SNAP** 唯一开工入口。实现者只读本页、CTR-ITEM-18-035、公共类型 `CharacterSnapshot` 五 leftover 必填键、已验收 [`001-B`](./WO-ITEM-18-001-B.md)。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ schemaVersion, ref, state, revision, metadata }` → **必须抽出** `{ state }` 调用 001-B。**不是** 001-B 再包一层 state。**不是** leftover 钉 `integrityFingerprint` identity。**不是** leftover 钉 binding 数组。**不是** leftover 钉 `revision === ref.revision`。**不是** leftover 钉 `createdAt`/`updatedAt`。**不是** persist。**不是** classify 微 WO。**不得把 18-001 / 18-003 / 18-008 / 10-002 / 08-004 / 10-005 整页标 ready。** 不得改 001-A～E / OWNER / DELETE / BINDING / 003-* / 008-* 产品函数体。不得占用 `FX-ITEM-18-001`～`028`。字母名是 **`SNAP`**。路径 `WO-ITEM-18-001-SNAP` 与 ITEM-15 / ITEM-16 / ITEM-17 SNAP 不同。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-18` / `ACT-ITEM-18-001` 切片 `18-001-SNAP` / `CTR-ITEM-18-035` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 14/14 + 001-B 8/8；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | Domain `validateCharacterSnapshotCoreV1`。**不覆盖** fingerprint / binding 数组 / createdAt / persist / 001 整页 |
| 已完成前置 | `WO-ITEM-18-001-B` `done/accepted`。本刀必须调用 001-B。不得把 SNAP 整包喂给 001-B。**禁止**调用 OWNER / BINDING / 008-A / 008-B |
| 直接后继 | leftover skillRefs/toolRefs/mcpServerRefs 数组已由 [`WO-ITEM-18-001-BIND`](./WO-ITEM-18-001-BIND.md) `done/accepted` 领取。leftover integrityFingerprint digest / createdAt 仍开。001 整页仍 blocked。不得把 18-001 / 18-003 / 18-008 / 10-002 / 08-004 标 ready |
| 迁移分类 | `适配复用` 001-B + ExactRef leftover + schemaVersion leftover + 正整数 leftover + metadata leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 五键 `{ schemaVersion, ref, state, revision, metadata }` leftover | **closed**（本刀 leftover 钉） |
| `02` integrityFingerprint digest / binding 数组 / createdAt / persist | **out of scope** |
| `03` `revision === ref.revision` / 001-B 再包一层 | **out of scope** |
| `04` 18-001 / 18-003 / 18-008 / 10-002 / 08-004 整页 | **out of scope** |

本页关闭 001 leftover 的 **CharacterSnapshot 核心信封 Domain** 半边。不把 001 标 ready。fingerprint / 数组 / persist 仍开。禁止独立 `{ state }` wrap。禁止发明 `CHARACTER_SNAPSHOT_INVALID`。禁止 `new Date`。禁止 leftover 钉 `integrityFingerprint`。禁止 leftover 钉 `skillRefs`。禁止发明 `revision === ref.revision`。禁止缺 `state` 退回 001-B。禁止把 OWNER draft 的 `name 1..256` 套到 metadata。

001-B 已收口 `{ state }`。公共类型必填键含 `integrityFingerprint` / 三数组 / `createdAt` / `updatedAt`；本刀 leftover 钉其中五键，那些 extra。本刀独立可观察：001-B 合法 `{ state }` 对本刀非法。本刀合法五键对 001-B 非法。缺 `metadata` 不得退回四键。OWNER persist-intent 根对本刀非法。

## 1. 功能与目标

给 Character snapshot 一条同步 Domain：closed 五键 → 抽出 `{ state }`，leftover 钉 `schemaVersion`、ExactRef `"character"`、`revision`、nested `metadata.name`，冻结五键或稳定错误。不 persist，不算 digest，不解 Date，不投影 binding。

### 1.1 leftover 钉

根闭集恰好五键：`schemaVersion`、`ref`、`state`、`revision`、`metadata`。

优先级：根信封 → leftover 钉 `schemaVersion` 数字 `1` → 抽出 `{ state }` → leftover 钉 ExactRef `ref` → leftover 钉根 `revision` → leftover 钉 nested `metadata`。

- **必须**调用 `classifyCharacterStateV1`。只传 `{ state }`。001-B 错误原样返回。**禁止**把 `ref` / `revision` / `metadata` / `schemaVersion` 喂给 001-B
- **禁止**把同一根对象整包喂给 001-B
- **禁止**独立闭集 `{ state }`（001-B 已验收）
- **禁止**调用 `intersectAndPrepareCharacterOwnerWriteV1` / `intersectAndPrepareCharacterBindingWriteV1` / `queryCharacterCatalogSourceV1` / `sha256Digest`
- `schemaVersion` leftover 钉数字 `1`。用 `!== 1`（拒绝字符串 `"1"` 与 `-0`）
- `ref` leftover 钉 `ExactRef<"character">` 三键 `{ kind, id, revision }`：`kind==="character"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` 整数 `1..2147483647` 非 `-0`
- 嵌套 ExactRef 读取走空 forbidden 集 `Object.freeze([])`，不得把根 FORBIDDEN 套到嵌套 `*.kind`
- 根 `revision` leftover 钉整数 `1..2147483647` 非 `-0`。字符串 `"1"` 非法。**不**要求等于 `ref.revision`
- nested `metadata` leftover 钉闭集恰好 `{ name }`。`name` leftover 钉 UTF-8 `0..1024` 无 NUL / unpaired surrogate（合同「safe metadata 各字符串 UTF-8 ≤1024」；min 未写，故 `0` 合法）。**禁止**把 OWNER draft `name 1..256` 套过来
- `metadata.role` / `metadata.description` extra
- extra-key including `integrityFingerprint` / `skillRefs` / `toolRefs` / `mcpServerRefs` / `promptRef` / `createdAt` / `updatedAt` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `CHARACTER_INPUT_INVALID`，子 Domain=0
- 001-B 合法 `{ state }` 缺四键 → 本刀 `CHARACTER_INPUT_INVALID`（001-B 会接受）
- 本刀合法五键对 001-B 非法（001-B extra `metadata` / `ref`）
- 不发明 `CHARACTER_SNAPSHOT_INVALID` / `CHARACTER_STATE_INVALID`。001-B 错误原样
- **禁止** leftover 钉 persist / Date / digest / 数组界 / `revision === ref.revision` / `createdAt`
- **禁止**调用 `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `hooks/domain` / `subagent/domain` / `skill/domain` / `delivery/domain`

缺必填 → `CHARACTER_INPUT_INVALID`。

成功 `{ status:"ok", value:{ schemaVersion, ref, state, revision, metadata } }`，其中 `state` 为 001-B frozen 成功值，`metadata` leftover frozen `{ name }`。成功值不得含 `integrityFingerprint` / `skillRefs` / `createdAt`。

### 1.2 非目标

integrityFingerprint digest；binding 数组；createdAt；persist；001-B wrap；001 整页。

## 2. 必要背景与系统边界

CTR-001 写死 `CharacterSnapshot`。`integrityFingerprint` 是 digest，不得 leftover 钉 identity。binding 数组「每类 ≤128」留给后继 BIND。架构 `classifyPath` 只认 `character/domain/`。

## 3. 架构位置与调用链

```text
validateCharacterSnapshotCoreV1({ schemaVersion, ref, state, revision, metadata })
→ 根五键
→ schemaVersion !== 1 拒绝
→ extract { state }
→ classifyCharacterStateV1
→ ExactRef character
→ integer revision 1..2147483647 非 -0
→ nested metadata { name } UTF-8 0..1024
→ freeze 001-B state + leftover 四键
   或 CHARACTER_INPUT_INVALID / 001-B 原样码
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`CharacterSnapshot`；001-B；CTR-ITEM-18 `CHARACTER_INPUT_INVALID`。禁止发明 `CHARACTER_SNAPSHOT_INVALID`。禁止占用 `FX-ITEM-18-001`～`028`。禁止调用 OWNER / BINDING 产品。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-18-character/contract.md
docs/items/ITEM-18-character/behavior.md
docs/items/ITEM-18-character/README.md
docs/items/ITEM-18-character/work-orders/WO-ITEM-18-001.md
docs/items/ITEM-18-character/work-orders/WO-ITEM-18-001-B.md
docs/items/ITEM-18-character/work-orders/WO-ITEM-18-001-SNAP.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/character/domain/snapshot-core.ts
packages/sdk/test/fixtures/item-18/character-snapshot.v1.json
packages/sdk/test/item-18/p0/character-snapshot.test.ts
```

禁止改 001-A～E / OWNER / DELETE / BINDING / 003-* / 008-* 产品函数体。禁止占用 `FX-ITEM-18-001`～`028`。禁止把 18-001 / 18-003 / 18-008 / 10-002 / 08-004 / 10-005 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 ready 一句。禁止改 ITEM-10 / ITEM-15 产品或文档。

禁止键：`integrityFingerprint` / `skillRefs` / `toolRefs` / `mcpServerRefs` / `promptRef` / `createdAt` / `updatedAt` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-18-035

**Surface：** `packages/sdk/src/character/domain/snapshot-core.ts#validateCharacterSnapshotCoreV1`。无 public export。

**输入 / 输出：** closed 五键 → frozen `{ schemaVersion, ref, state, revision, metadata }`。`state` 为 001-B frozen 成功值。`metadata` 为 leftover frozen `{ name }`。

**稳定错误：** `CHARACTER_INPUT_INVALID`。本切片不发 `CHARACTER_SNAPSHOT_INVALID`。001-B 错误原样。

**Mock / 消费方：** focused `FX-ITEM-18-029`。001-B 回归。后继 binding 数组。不要冻 001 整页。

**版本：** `1`。fingerprint / 数组 / persist / leftover 钉 digest / leftover 钉 `revision === ref.revision` / 独立 `{ state }` / 整包喂 001-B / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。

## 7. 验收

`character-snapshot.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-18-029",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | 五键 + `schemaVersion=1` `ref.kind="character"` `id="char.1"` `state="active"` `revision=1` `metadata.name="Ada"` → `ok` |
| `extra-hash` | 根含 `integrityFingerprint` → `CHARACTER_INPUT_INVALID` |
| `extra-skills` | 根含 `skillRefs` → `CHARACTER_INPUT_INVALID` |
| `missing-metadata` | 无 `metadata` → `CHARACTER_INPUT_INVALID` |
| `missing-state` | 无 `state` → `CHARACTER_INPUT_INVALID` |
| `wrong-kind` | `ref.kind="skill"` → `CHARACTER_INPUT_INVALID` |
| `extra-root` | 根含 `persist` → `CHARACTER_INPUT_INVALID` |
| `unknown-state` | `state="archived"` → `CHARACTER_INPUT_INVALID` |

另证：源码必须含 `classifyCharacterStateV1`。源码不得含 `intersectAndPrepareCharacterOwnerWriteV1` / `intersectAndPrepareCharacterBindingWriteV1` / `CHARACTER_SNAPSHOT_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `agent/domain` / `hooks/domain`。001-B 回归仍绿。001-B 合法 `{ state }` 对本刀非法。本刀合法五键对 001-B 非法。`revision=-0` 在 focused TS 另证。`revision=2` 且 `ref.revision=1` 另证合法。`schemaVersion="1"` 另证非法。nested `metadata.role` extra。`name=""` 另证合法（`0..1024`）。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-18/p0/character-snapshot.test.ts packages/sdk/test/item-18/p0/character-state.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/character/domain/snapshot-core.ts packages/sdk/test/item-18/p0/character-snapshot.test.ts
git diff --check -- packages/sdk/src/character/domain/snapshot-core.ts packages/sdk/test/fixtures/item-18/character-snapshot.v1.json packages/sdk/test/item-18/p0/character-snapshot.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 001-B；抽出 `{ state }`，不整包喂；不 persist / digest / Date；不发明 `CHARACTER_SNAPSHOT_INVALID`；缺 state 不得退回 001-B；不调用 OWNER / BINDING；`name=""` 合法
- [x] legal-min 合法；extra hash/skills/root；missing-metadata / missing-state / wrong-kind / unknown-state 为 `CHARACTER_INPUT_INVALID`
- [x] 不改 001-B / OWNER / BINDING 产品；18-001 / 18-003 / 18-008 / 10-002 / 08-004 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 fingerprint / 数组 / persist / leftover 钉 digest / leftover 钉 `revision === ref.revision` / 抽出 OWNER / 把 001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001 整页保持 blocked。
