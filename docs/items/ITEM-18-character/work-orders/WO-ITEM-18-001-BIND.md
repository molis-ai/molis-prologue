# WO-ITEM-18-001-BIND CharacterSnapshot binding 数组信封 Domain（抽出 SNAP / 无 fingerprint / 无 unique）

> 本页是 ACT-ITEM-18-001 的 **001-BIND** 唯一开工入口。实现者只读本页、CTR-ITEM-18-036、公共类型 `CharacterSnapshot` 的 SNAP 五键 + 三数组、已验收 [`001-SNAP`](./WO-ITEM-18-001-SNAP.md)。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ schemaVersion, ref, state, revision, metadata, skillRefs, toolRefs, mcpServerRefs }` → **必须抽出** SNAP 五键。**不是** SNAP 再包一层 metadata。**不是** leftover 钉 `integrityFingerprint` identity。**不是** leftover 钉 unique。**不是** leftover 钉 `createdAt`。**不是** persist-intent BINDING。**不是** classify 微 WO。**不得把 18-001 / 18-003 / 18-008 / 10-002 / 08-004 / 19-001 整页标 ready。** 不得改 001-A～E / OWNER / DELETE / BINDING / SNAP / 003-* / 008-* 产品函数体。不得占用 `FX-ITEM-18-001`～`029`。字母名是 **`BIND`**。路径 `WO-ITEM-18-001-BIND` 与 persist-intent `WO-ITEM-18-001-BINDING` 不同。路径与 ITEM-20 BIND 不同。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-18` / `ACT-ITEM-18-001` 切片 `18-001-BIND` / `CTR-ITEM-18-036` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 14/14 + SNAP 14/14；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | Domain `validateCharacterSnapshotBindV1`。**不覆盖** fingerprint / unique / createdAt / persist / BINDING / 001 整页 |
| 已完成前置 | `WO-ITEM-18-001-SNAP` `done/accepted`。本刀必须调用 SNAP。不得把三数组喂给 SNAP。**禁止**调用 OWNER / BINDING / 008-A / 008-B / 001-C |
| 直接后继 | leftover createdAt 已由 [`WO-ITEM-18-001-TIME`](./WO-ITEM-18-001-TIME.md) `done/accepted` 领取。leftover integrityFingerprint digest / updatedAt 仍开。001 整页仍 blocked。不得把 18-001 / 18-003 / 18-008 / 10-002 / 08-004 / 19-001 标 ready |
| 迁移分类 | `适配复用` SNAP + dense ExactRef 数组 leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 八键 SNAP 五键 + 三数组 leftover | **closed**（本刀 leftover 钉） |
| `02` integrityFingerprint digest / createdAt / persist | **out of scope** |
| `03` unique / BINDING persist-intent / 001-C availability | **out of scope** |
| `04` 18-001 / 18-003 / 18-008 / 10-002 / 08-004 / 19-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **CharacterSnapshot binding 数组信封 Domain** 半边。不把 001 标 ready。fingerprint / createdAt / persist 仍开。禁止独立 `{ skillRefs }` wrap。禁止发明 `CHARACTER_SNAPSHOT_INVALID` / `CHARACTER_BIND_INVALID`。禁止 `new Date`。禁止 leftover 钉 `integrityFingerprint`。禁止发明 unique。禁止抽出 BINDING。禁止缺三数组退回 SNAP。禁止把 SNAP 整包喂（SNAP FORBIDDEN 含 `skillRefs` / `toolRefs` / `mcpServerRefs`）。

SNAP 已收口五键，把三数组当 extra。公共类型写必填 `skillRefs` / `toolRefs` / `mcpServerRefs`，合同「每类 binding ≤128」。本刀 leftover 钉三数组为新信封必填键，dense `0..128` ExactRef（空数组合法）。合同未写 unique，**不得发明 unique**。本刀独立可观察：SNAP 合法五键对本刀非法。本刀合法八键对 SNAP 非法。缺任一数组不得退回 SNAP。BINDING persist-intent 根对本刀非法。

## 1. 功能与目标

给 Character snapshot 一条同步 Domain：closed 八键 → 抽出 SNAP 五键，leftover 钉三数组 dense `0..128` ExactRef，冻结 SNAP 成功值 + 三数组或稳定错误。不 persist，不算 digest，不解 Date，不 uniqueness，不调 BINDING。

### 1.1 leftover 钉

根闭集恰好八键：`schemaVersion`、`ref`、`state`、`revision`、`metadata`、`skillRefs`、`toolRefs`、`mcpServerRefs`。

优先级：根信封 → 抽出 SNAP 五键 → leftover 钉三数组。

- **必须**调用 `validateCharacterSnapshotCoreV1`。只传 SNAP 五键 `{ schemaVersion, ref, state, revision, metadata }`。SNAP / 001-B 错误原样返回。**禁止**把三数组放进喂给 SNAP 的对象
- **禁止**把同一根对象整包喂给 SNAP
- **禁止**独立闭集 `{ skillRefs }` / `{ toolRefs }` / `{ mcpServerRefs }`。**禁止**独立 SNAP 五键 wrap（SNAP 已验收）
- **禁止**调用 `intersectAndPrepareCharacterOwnerWriteV1` / `intersectAndPrepareCharacterBindingWriteV1` / `classifyCharacterBindingAvailabilityV1` / `queryCharacterCatalogSourceV1` / `sha256Digest`
- `skillRefs` leftover 钉 dense 数组 `0..128`，每项 ExactRef `"skill"` 三键 `{ kind, id, revision }`：`kind==="skill"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` 整数 `1..2147483647` 非 `-0`
- `toolRefs` leftover 钉 dense 数组 `0..128`，每项 ExactRef `"tool"`，同上 id/revision
- `mcpServerRefs` leftover 钉 dense 数组 `0..128`，每项 ExactRef `"mcp-server"`，同上 id/revision
- 数组必须 `Array.isArray` 且 `Object.getPrototypeOf === Array.prototype`。own keys 恰好下标 `0..length-1` + `length`。下标必须是 dense 数据描述符且 `enumerable===true`。超长 `129` 非法
- 空数组合法。`128` 合法。重复 `id` **合法**（不发明 unique）
- 嵌套 ExactRef 读取走空 forbidden 集 `Object.freeze([])`，不得把根 FORBIDDEN 套到嵌套 `*.kind`
- extra-key including `integrityFingerprint` / `promptRef` / `developerInstructionsRef` / `modelBinding` / `createdAt` / `updatedAt` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `CHARACTER_INPUT_INVALID`，子 Domain=0
- SNAP 合法五键缺三数组 → 本刀 `CHARACTER_INPUT_INVALID`（SNAP 会接受）
- 本刀合法八键对 SNAP 非法（SNAP extra `skillRefs`）
- 不发明 `CHARACTER_SNAPSHOT_INVALID` / `CHARACTER_BIND_INVALID` / `CHARACTER_STATE_INVALID`。SNAP 错误原样
- **禁止** leftover 钉 persist / Date / digest / unique / `createdAt` / `promptRef`
- **禁止**调用 `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `hooks/domain` / `subagent/domain` / `skill/domain` / `delivery/domain` / `memory/domain`

缺必填 → `CHARACTER_INPUT_INVALID`。

成功 `{ status:"ok", value:{ schemaVersion, ref, state, revision, metadata, skillRefs, toolRefs, mcpServerRefs } }`，其中前五键为 SNAP frozen 成功值，三数组 leftover frozen。成功值不得含 `integrityFingerprint` / `createdAt` / `promptRef`。

### 1.2 非目标

integrityFingerprint digest；unique；createdAt；persist；BINDING persist-intent；001-C；独立 `{ skillRefs }` wrap；001 整页。

## 2. 必要背景与系统边界

CTR-001 写死 `CharacterSnapshot` 三数组必填，合同「每类 binding ≤128」。`integrityFingerprint` 是 digest，不得 leftover 钉 identity。合同未写 unique，不得发明。SNAP FORBIDDEN 含三数组，故必须抽出。架构 `classifyPath` 只认 `character/domain/`。路径 `BIND` ≠ persist-intent `BINDING`。

## 3. 架构位置与调用链

```text
validateCharacterSnapshotBindV1({ schemaVersion, ref, state, revision, metadata, skillRefs, toolRefs, mcpServerRefs })
→ 根八键
→ extract SNAP 五键
→ validateCharacterSnapshotCoreV1
→ dense skillRefs 0..128 ExactRef skill
→ dense toolRefs 0..128 ExactRef tool
→ dense mcpServerRefs 0..128 ExactRef mcp-server
→ freeze SNAP value + 三数组
   或 CHARACTER_INPUT_INVALID / SNAP 原样码
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`CharacterSnapshot` 三数组；SNAP；CTR-ITEM-18 `CHARACTER_INPUT_INVALID`。禁止发明 `CHARACTER_SNAPSHOT_INVALID` / `CHARACTER_BIND_INVALID`。禁止占用 `FX-ITEM-18-001`～`029`。禁止调用 OWNER / BINDING / 001-C 产品。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-18-character/contract.md
docs/items/ITEM-18-character/behavior.md
docs/items/ITEM-18-character/README.md
docs/items/ITEM-18-character/work-orders/WO-ITEM-18-001.md
docs/items/ITEM-18-character/work-orders/WO-ITEM-18-001-SNAP.md
docs/items/ITEM-18-character/work-orders/WO-ITEM-18-001-BIND.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/character/domain/snapshot-bind.ts
packages/sdk/test/fixtures/item-18/character-snapshot-bind.v1.json
packages/sdk/test/item-18/p0/character-snapshot-bind.test.ts
```

禁止改 001-A～E / OWNER / DELETE / BINDING / SNAP / 003-* / 008-* 产品函数体。禁止占用 `FX-ITEM-18-001`～`029`。禁止把 18-001 / 18-003 / 18-008 / 10-002 / 08-004 / 19-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 ready 一句。禁止改 ITEM-19 / ITEM-20 SNAP 产品或文档。

禁止键：`integrityFingerprint` / `promptRef` / `developerInstructionsRef` / `modelBinding` / `createdAt` / `updatedAt` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-18-036

**Surface：** `packages/sdk/src/character/domain/snapshot-bind.ts#validateCharacterSnapshotBindV1`。无 public export。

**输入 / 输出：** closed 八键 → frozen `{ schemaVersion, ref, state, revision, metadata, skillRefs, toolRefs, mcpServerRefs }`。前五键为 SNAP frozen 成功值。三数组 leftover frozen dense ExactRef。

**稳定错误：** `CHARACTER_INPUT_INVALID`。本切片不发 `CHARACTER_SNAPSHOT_INVALID` / `CHARACTER_BIND_INVALID`。SNAP 错误原样。

**Mock / 消费方：** focused `FX-ITEM-18-030`。SNAP 回归。后继 fingerprint / createdAt。不要冻 001 整页。

**版本：** `1`。fingerprint / unique / persist / leftover 钉 digest / leftover 钉 `createdAt` / 独立 `{ skillRefs }` / 整包喂 SNAP / 缺三数组退回 SNAP / 抽出 BINDING / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。不 uniqueness。

## 7. 验收

`character-snapshot-bind.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-18-030",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | SNAP 五键 + 三空数组 → `ok` |
| `extra-hash` | 根含 `integrityFingerprint` → `CHARACTER_INPUT_INVALID` |
| `extra-time` | 根含 `createdAt` → `CHARACTER_INPUT_INVALID` |
| `missing-skills` | 无 `skillRefs` → `CHARACTER_INPUT_INVALID` |
| `missing-tools` | 无 `toolRefs` → `CHARACTER_INPUT_INVALID` |
| `wrong-kind` | `skillRefs[0].kind="tool"` → `CHARACTER_INPUT_INVALID` |
| `extra-root` | 根含 `persist` → `CHARACTER_INPUT_INVALID` |
| `unknown-state` | `state="archived"` → `CHARACTER_INPUT_INVALID` |

另证：源码必须含 `validateCharacterSnapshotCoreV1`。源码不得含 `intersectAndPrepareCharacterBindingWriteV1` / `classifyCharacterBindingAvailabilityV1` / `CHARACTER_SNAPSHOT_INVALID` / `CHARACTER_BIND_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `memory/domain` / `agent/domain`。SNAP 回归仍绿。SNAP 合法五键对本刀非法。本刀合法八键对 SNAP 非法。缺 `mcpServerRefs` 不得退回 SNAP。空数组合法。`128` 合法、`129` 非法。重复 `id` 另证合法。`schemaVersion="1"` 另证非法。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-18/p0/character-snapshot-bind.test.ts packages/sdk/test/item-18/p0/character-snapshot.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/character/domain/snapshot-bind.ts packages/sdk/test/item-18/p0/character-snapshot-bind.test.ts
git diff --check -- packages/sdk/src/character/domain/snapshot-bind.ts packages/sdk/test/fixtures/item-18/character-snapshot-bind.v1.json packages/sdk/test/item-18/p0/character-snapshot-bind.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 SNAP；抽出五键，不整包喂；不 persist / digest / Date / unique；不发明 `CHARACTER_SNAPSHOT_INVALID` / `CHARACTER_BIND_INVALID`；缺三数组不得退回 SNAP；不调用 OWNER / BINDING / 001-C；空数组合法
- [x] legal-min 合法；extra hash/time/root；missing-skills / missing-tools / wrong-kind / unknown-state 为 `CHARACTER_INPUT_INVALID`
- [x] 不改 SNAP / OWNER / BINDING 产品；18-001 / 18-003 / 18-008 / 10-002 / 08-004 / 19-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 fingerprint / unique / persist / leftover 钉 digest / leftover 钉 `createdAt` / 抽出 BINDING / 缺三数组退回 SNAP / 把 001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001 整页保持 blocked。
