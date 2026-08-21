# WO-ITEM-19-001-REFS MemorySnapshot artifactRefs 信封 Domain（抽出 SNAP / 无 unique / 无 kind）

> 本页是 ACT-ITEM-19-001 的 **001-REFS** 唯一开工入口。实现者只读本页、CTR-ITEM-19-031、公共类型 `MemorySnapshot` 的 SNAP 五键 + `artifactRefs`、已验收 [`001-SNAP`](./WO-ITEM-19-001-SNAP.md)。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ schemaVersion, ref, state, revision, scope, artifactRefs }` → **必须抽出** SNAP 五键。**不是** SNAP 再包一层 scope。**不是** leftover 钉 `kind` identity。**不是** leftover 钉 unique。**不是** leftover 钉 `inputFingerprint`。**不是** leftover 钉 `createdAt`。**不是** persist。**不是** classify 微 WO。**不是** 001-K。**不得把 19-001 / 19-003 / 10-002 / 08-004 / 18-001 整页标 ready。** 不得改 001-A～J / INPUT / OWNER / DELETE / SNAP / 003-* 产品函数体。不得占用 `FX-ITEM-19-001`～`026`。字母名是 **`REFS`**。路径 `WO-ITEM-19-001-REFS` 与 ITEM-18 BIND 不同。不得冻 `001-K`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-19` / `ACT-ITEM-19-001` 切片 `19-001-REFS` / `CTR-ITEM-19-031` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 13/13 + SNAP 13/13；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | Domain `validateMemorySnapshotRefsV1`。**不覆盖** kind / unique / fingerprint / createdAt / persist / 001-K / 001 整页 |
| 已完成前置 | `WO-ITEM-19-001-SNAP` `done/accepted`。本刀必须调用 SNAP。不得把 `artifactRefs` 喂给 SNAP。**禁止**调用 OWNER / DELETE / INPUT / kernel `validateExactRef` |
| 直接后继 | leftover createdAt 已由 [`WO-ITEM-19-001-TIME`](./WO-ITEM-19-001-TIME.md) `done/accepted` 领取。leftover kind 上界 / retention / updatedAt / inputFingerprint 仍开。001 整页仍 blocked。不得冻 001-K。不得把 19-001 / 19-003 / 10-002 / 08-004 / 18-001 标 ready |
| 迁移分类 | `适配复用` SNAP + dense ExactRef 数组 leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 六键 SNAP 五键 + `artifactRefs` leftover | **closed**（本刀 leftover 钉） |
| `02` kind 上界 / fingerprint digest / createdAt / persist | **out of scope** |
| `03` unique / 001-K / SNAP wrap | **out of scope** |
| `04` 19-001 / 19-003 / 10-002 / 08-004 / 18-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **MemorySnapshot artifactRefs 信封 Domain** 半边。不把 001 标 ready。不得冻 001-K。kind / fingerprint / createdAt / persist 仍开。禁止独立 `{ artifactRefs }` wrap。禁止发明 `MEMORY_SNAPSHOT_INVALID` / `MEMORY_REFS_INVALID`。禁止 `new Date`。禁止 leftover 钉 `kind` identity。禁止发明 unique。禁止缺 `artifactRefs` 退回 SNAP。禁止把 SNAP 整包喂（SNAP FORBIDDEN 含 `artifactRefs`）。禁止调用 kernel `validateExactRef`（会漏 `ADMIN_INPUT_INVALID`）。

SNAP 已收口五键，把 `artifactRefs` 当 extra。公共类型写必填 `artifactRefs`，合同「artifact/source refs 最多128」。本刀 leftover 钉该数组为新信封必填键，dense `0..128` ExactRef `"artifact"`（空数组合法）。合同未写 unique，**不得发明 unique**。本刀独立可观察：SNAP 合法五键对本刀非法。本刀合法六键对 SNAP 非法。缺 `artifactRefs` 不得退回 SNAP。OWNER persist-intent 根对本刀非法。

## 1. 功能与目标

给 Memory snapshot 一条同步 Domain：closed 六键 → 抽出 SNAP 五键，leftover 钉 `artifactRefs` dense `0..128` ExactRef `"artifact"`，冻结 SNAP 成功值 + 数组或稳定错误。不 persist，不算 digest，不解 Date，不 uniqueness，不钉 kind。

### 1.1 leftover 钉

根闭集恰好六键：`schemaVersion`、`ref`、`state`、`revision`、`scope`、`artifactRefs`。

优先级：根信封 → 抽出 SNAP 五键 → leftover 钉 `artifactRefs`。

- **必须**调用 `validateMemorySnapshotCoreV1`。只传 SNAP 五键 `{ schemaVersion, ref, state, revision, scope }`。SNAP / 001-E / 001-J 错误原样返回。**禁止**把 `artifactRefs` 放进喂给 SNAP 的对象
- **禁止**把同一根对象整包喂给 SNAP
- **禁止**独立闭集 `{ artifactRefs }`。**禁止**独立 SNAP 五键 wrap（SNAP 已验收）
- **禁止**调用 `intersectAndPrepareMemoryWriteV1` / `intersectAndPrepareMemoryDeleteV1` / `validateMemoryInputV1` / `validateExactRef` / `sha256Digest`
- `artifactRefs` leftover 钉 dense 数组 `0..128`，每项 ExactRef `"artifact"` 三键 `{ kind, id, revision }`：`kind==="artifact"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` 整数 `1..2147483647` 非 `-0`
- 数组必须 `Array.isArray` 且 `Object.getPrototypeOf === Array.prototype`。own keys 恰好下标 `0..length-1` + `length`。下标必须是 dense 数据描述符且 `enumerable===true`。超长 `129` 非法
- 空数组合法。`128` 合法。重复 `id` **合法**（不发明 unique）
- 嵌套 ExactRef 读取走空 forbidden 集 `Object.freeze([])`，不得把根 FORBIDDEN 套到嵌套 `*.kind`。跟 SNAP / 001-J 同一套 in-domain ExactRef，**不**调用 kernel `validateExactRef`
- extra-key including `owner` / `kind` / `content` / `tags` / `retention` / `createdAt` / `updatedAt` / `inputFingerprint` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` / `queryFingerprint` / `cursor` → `MEMORY_INVALID_INPUT`，子 Domain=0
- SNAP 合法五键缺 `artifactRefs` → 本刀 `MEMORY_INVALID_INPUT`（SNAP 会接受）
- 本刀合法六键对 SNAP 非法（SNAP extra `artifactRefs`）
- 不发明 `MEMORY_SNAPSHOT_INVALID` / `MEMORY_REFS_INVALID` / `ADMIN_INPUT_INVALID`。SNAP 错误原样
- **禁止** leftover 钉 persist / Date / digest / unique / kind 上界 / `createdAt` / 001-K
- **禁止**调用 `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `character/domain` / `hooks/domain` / `subagent/domain` / `skill/domain`

缺必填 → `MEMORY_INVALID_INPUT`。

成功 `{ status:"ok", value:{ schemaVersion, ref, state, revision, scope, artifactRefs } }`，其中前五键为 SNAP frozen 成功值，`artifactRefs` leftover frozen。成功值不得含 `kind` / `inputFingerprint` / `createdAt`。

### 1.2 非目标

kind 上界；unique；fingerprint digest；createdAt；persist；001-K；独立 `{ artifactRefs }` wrap；001 整页。

## 2. 必要背景与系统边界

CTR-001 写死 `MemorySnapshot.artifactRefs`。合同「artifact/source refs 最多128」。`kind` 合同无上界，不得 leftover 钉 identity。SNAP FORBIDDEN 含 `artifactRefs`，故必须抽出。架构 `classifyPath` 只认 `memory/domain/`。不得冻 001-K。禁止 kernel `validateExactRef`。

## 3. 架构位置与调用链

```text
validateMemorySnapshotRefsV1({ schemaVersion, ref, state, revision, scope, artifactRefs })
→ 根六键
→ extract SNAP 五键
→ validateMemorySnapshotCoreV1
→ dense artifactRefs 0..128 ExactRef artifact
→ freeze SNAP value + artifactRefs
   或 MEMORY_INVALID_INPUT / SNAP 原样码
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`MemorySnapshot.artifactRefs`；SNAP；CTR-ITEM-19 `MEMORY_INVALID_INPUT`。禁止发明 `MEMORY_SNAPSHOT_INVALID` / `MEMORY_REFS_INVALID`。禁止占用 `FX-ITEM-19-001`～`026`。禁止调用 OWNER / DELETE / INPUT / kernel `validateExactRef`。禁止冻 001-K。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-19-memory/contract.md
docs/items/ITEM-19-memory/behavior.md
docs/items/ITEM-19-memory/README.md
docs/items/ITEM-19-memory/work-orders/WO-ITEM-19-001.md
docs/items/ITEM-19-memory/work-orders/WO-ITEM-19-001-SNAP.md
docs/items/ITEM-19-memory/work-orders/WO-ITEM-19-001-REFS.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/memory/domain/snapshot-refs.ts
packages/sdk/test/fixtures/item-19/memory-snapshot-refs.v1.json
packages/sdk/test/item-19/p0/memory-snapshot-refs.test.ts
```

禁止改 001-A～J / INPUT / OWNER / DELETE / SNAP / 003-* 产品函数体。禁止占用 `FX-ITEM-19-001`～`026`。禁止把 19-001 / 19-003 / 10-002 / 08-004 / 18-001 整页标 ready。禁止冻 001-K。数字字面不得下划线。roadmap 只许追加本刀 ready 一句。禁止改 ITEM-18 BIND 产品或文档。

禁止键：`owner` / `kind` / `content` / `tags` / `retention` / `createdAt` / `updatedAt` / `inputFingerprint` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` / `queryFingerprint` / `cursor`。

## 5. Contract

### CTR-ITEM-19-031

**Surface：** `packages/sdk/src/memory/domain/snapshot-refs.ts#validateMemorySnapshotRefsV1`。无 public export。

**输入 / 输出：** closed 六键 → frozen `{ schemaVersion, ref, state, revision, scope, artifactRefs }`。前五键为 SNAP frozen 成功值。`artifactRefs` leftover frozen dense ExactRef `"artifact"`。

**稳定错误：** `MEMORY_INVALID_INPUT`。本切片不发 `MEMORY_SNAPSHOT_INVALID` / `MEMORY_REFS_INVALID` / `ADMIN_INPUT_INVALID`。SNAP 错误原样。

**Mock / 消费方：** focused `FX-ITEM-19-027`。SNAP 回归。后继 kind / fingerprint / createdAt。不要冻 001 整页。不得冻 001-K。

**版本：** `1`。kind 上界 / unique / persist / leftover 钉 digest / leftover 钉 `createdAt` / 独立 `{ artifactRefs }` / 整包喂 SNAP / 缺 artifactRefs 退回 SNAP / 冻 001-K / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。不 uniqueness。

## 7. 验收

`memory-snapshot-refs.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-19-027",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | SNAP 五键 + 空 `artifactRefs` → `ok` |
| `extra-hash` | 根含 `inputFingerprint` → `MEMORY_INVALID_INPUT` |
| `extra-kind` | 根含 `kind` → `MEMORY_INVALID_INPUT` |
| `missing-refs` | 无 `artifactRefs` → `MEMORY_INVALID_INPUT` |
| `missing-scope` | 无 `scope` → `MEMORY_INVALID_INPUT` |
| `wrong-kind` | `artifactRefs[0].kind="memory"` → `MEMORY_INVALID_INPUT` |
| `extra-root` | 根含 `persist` → `MEMORY_INVALID_INPUT` |
| `unknown-state` | `state="disabled"` → `MEMORY_INVALID_INPUT` |

另证：源码必须含 `validateMemorySnapshotCoreV1`。源码不得含 `intersectAndPrepareMemoryWriteV1` / `validateExactRef` / `MEMORY_SNAPSHOT_INVALID` / `MEMORY_REFS_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `character/domain` / `agent/domain`。SNAP 回归仍绿。SNAP 合法五键对本刀非法。本刀合法六键对 SNAP 非法。空数组合法。`128` 合法、`129` 非法。重复 `id` 另证合法。`schemaVersion="1"` 另证非法。不得冻 001-K。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-19/p0/memory-snapshot-refs.test.ts packages/sdk/test/item-19/p0/memory-snapshot.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/memory/domain/snapshot-refs.ts packages/sdk/test/item-19/p0/memory-snapshot-refs.test.ts
git diff --check -- packages/sdk/src/memory/domain/snapshot-refs.ts packages/sdk/test/fixtures/item-19/memory-snapshot-refs.v1.json packages/sdk/test/item-19/p0/memory-snapshot-refs.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 SNAP；抽出五键，不整包喂；不 persist / digest / Date / unique；不发明 `MEMORY_SNAPSHOT_INVALID` / `MEMORY_REFS_INVALID`；缺 artifactRefs 不得退回 SNAP；不调用 OWNER / DELETE / kernel `validateExactRef`；不得冻 001-K；空数组合法
- [x] legal-min 合法；extra hash/kind/root；missing-refs / missing-scope / wrong-kind / unknown-state 为 `MEMORY_INVALID_INPUT`
- [x] 不改 SNAP / 001-E / 001-J 产品；19-001 / 19-003 / 10-002 / 08-004 / 18-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 kind 上界 / unique / persist / leftover 钉 digest / leftover 钉 `createdAt` / 缺 artifactRefs 退回 SNAP / 冻 001-K / 把 001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001 整页保持 blocked。不得冻 001-K。
