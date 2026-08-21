# WO-ITEM-19-001-SNAP MemorySnapshot 核心信封 Domain（抽出 001-E + 001-J / 无 fingerprint / 无数组）

> 本页是 ACT-ITEM-19-001 的 **001-SNAP** 唯一开工入口。实现者只读本页、CTR-ITEM-19-030、公共类型 `MemorySnapshot` 五 leftover 必填键、已验收 [`001-E`](./WO-ITEM-19-001-E.md) 与 [`001-J`](./WO-ITEM-19-001-J.md)。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ schemaVersion, ref, state, revision, scope }` → **必须抽出** `{ state }` 调用 001-E，**必须抽出** nested `scope` 调用 001-J。**不是** 001-E 再包一层 state。**不是** leftover 钉 `kind` identity。**不是** leftover 钉 `artifactRefs`。**不是** leftover 钉 `inputFingerprint`。**不是** leftover 钉 `revision === ref.revision`。**不是** leftover 钉 `createdAt`。**不是** persist。**不是** classify 微 WO。**不是** 001-K。**不得把 19-001 / 19-003 / 10-002 / 08-004 / 18-001 整页标 ready。** 不得改 001-A～J / INPUT / OWNER / DELETE / 003-* 产品函数体。不得占用 `FX-ITEM-19-001`～`025`。字母名是 **`SNAP`**。路径 `WO-ITEM-19-001-SNAP` 与 ITEM-15 / ITEM-16 / ITEM-17 / ITEM-18 SNAP 不同。不得冻 `001-K`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-19` / `ACT-ITEM-19-001` 切片 `19-001-SNAP` / `CTR-ITEM-19-030` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 13/13 + 001-J 13/13；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | Domain `validateMemorySnapshotCoreV1`。**不覆盖** kind / artifactRefs / fingerprint / createdAt / persist / 001-K / 001 整页 |
| 已完成前置 | `WO-ITEM-19-001-E` `done/accepted`、`WO-ITEM-19-001-J` `done/accepted`。本刀必须调用 001-E 与 001-J。不得把 SNAP 整包喂给 001-E / 001-J。**禁止**调用 OWNER / DELETE / INPUT 作为根校验 |
| 直接后继 | leftover artifactRefs 已由 [`WO-ITEM-19-001-REFS`](./WO-ITEM-19-001-REFS.md) `done/accepted` 领取。leftover kind / retention / createdAt / inputFingerprint 仍开。001 整页仍 blocked。不得冻 001-K。不得把 19-001 / 19-003 / 10-002 / 08-004 / 18-001 标 ready |
| 迁移分类 | `适配复用` 001-E + 001-J + ExactRef leftover + schemaVersion leftover + 正整数 leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 五键 `{ schemaVersion, ref, state, revision, scope }` leftover | **closed**（本刀 leftover 钉） |
| `02` kind 上界 / artifactRefs / fingerprint digest / createdAt / persist | **out of scope** |
| `03` `revision === ref.revision` / 001-E wrap / 001-K | **out of scope** |
| `04` 19-001 / 19-003 / 10-002 / 08-004 / 18-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **MemorySnapshot 核心信封 Domain** 半边。不把 001 标 ready。不得冻 001-K。kind / 数组 / persist 仍开。禁止独立 `{ state }` wrap。禁止发明 `MEMORY_SNAPSHOT_INVALID`。禁止 `new Date`。禁止 leftover 钉 `kind` identity。禁止 leftover 钉 `artifactRefs`。禁止发明 `revision === ref.revision`。禁止缺 `scope` 退回 001-E。禁止调用 kernel `validateExactRef`（会漏 `ADMIN_INPUT_INVALID`）。

001-E 已收口 `{ state }`。001-J 已收口 `MemoryScope`。001-J FORBIDDEN 含 `owner` / `content`。公共类型必填键含 `owner` / `kind` / `content` / `tags` / `artifactRefs` / `retention` / `createdAt` / `updatedAt`；本刀 leftover 钉其中五键，那些 extra。本刀独立可观察：001-E 合法 `{ state }` 对本刀非法。001-J 合法 `{ kind:"owner" }` 作为根对本刀非法。本刀合法五键对 001-E / 001-J 非法。缺 `scope` 不得退回 001-E。OWNER persist-intent 根对本刀非法。

## 1. 功能与目标

给 Memory snapshot 一条同步 Domain：closed 五键 → 抽出 `{ state }` 与 nested `scope`，leftover 钉 `schemaVersion`、ExactRef `"memory"`、`revision`，冻结五键或稳定错误。不 persist，不算 digest，不解 Date，不钉 kind。

### 1.1 leftover 钉

根闭集恰好五键：`schemaVersion`、`ref`、`state`、`revision`、`scope`。

优先级：根信封 → leftover 钉 `schemaVersion` 数字 `1` → 抽出 `{ state }` → leftover 钉 ExactRef `ref` → leftover 钉根 `revision` → 抽出 nested `scope`。

- **必须**调用 `classifyMemoryEntryStateV1`。只传 `{ state }`。001-E 错误原样返回。**禁止**把 `ref` / `revision` / `scope` / `schemaVersion` 喂给 001-E
- **必须**调用 `validateMemoryScopeV1`。只传 nested `scope` 对象（001-J 读根字段 `kind` / `characterRef?` / `sessionRef?`）。001-J 错误原样返回。**禁止**再包 `{ scope }`
- **禁止**把同一根对象整包喂给 001-E 或 001-J
- **禁止**独立闭集 `{ state }`（001-E 已验收）。**禁止**独立 `{ kind:"owner" }` wrap（001-J 已验收）
- **禁止**调用 `intersectAndPrepareMemoryWriteV1` / `intersectAndPrepareMemoryDeleteV1` / `validateMemoryInputV1` / `validateExactRef` / `sha256Digest`
- `schemaVersion` leftover 钉数字 `1`。用 `!== 1`（拒绝字符串 `"1"` 与 `-0`）
- `ref` leftover 钉 `ExactRef<"memory">` 三键 `{ kind, id, revision }`：`kind==="memory"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` 整数 `1..2147483647` 非 `-0`。跟 001-J 同一套 in-domain ExactRef，**不**调用 kernel `validateExactRef`
- 嵌套 ExactRef 读取走空 forbidden 集 `Object.freeze([])`，不得把根 FORBIDDEN 套到嵌套 `*.kind`
- 根 `revision` leftover 钉整数 `1..2147483647` 非 `-0`。字符串 `"1"` 非法。**不**要求等于 `ref.revision`
- extra-key including `owner` / `kind` / `content` / `tags` / `artifactRefs` / `retention` / `createdAt` / `updatedAt` / `inputFingerprint` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` / `queryFingerprint` / `cursor` → `MEMORY_INVALID_INPUT`，子 Domain=0
- 001-E 合法 `{ state }` 缺四键 → 本刀 `MEMORY_INVALID_INPUT`（001-E 会接受）
- 001-J 合法 `{ kind:"owner" }` 作为根 → 本刀 `MEMORY_INVALID_INPUT`（001-J 会接受）
- 本刀合法五键对 001-E 非法（001-E extra `scope` / `ref`）
- 本刀合法五键对 001-J 非法（001-J extra `schemaVersion` / `state`）
- 不发明 `MEMORY_SNAPSHOT_INVALID` / `MEMORY_SCOPE_INVALID`。001-E / 001-J 错误原样
- **禁止** leftover 钉 persist / Date / digest / kind 上界 / artifactRefs / `revision === ref.revision` / `createdAt` / 001-K
- **禁止**调用 `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `character/domain` / `hooks/domain` / `subagent/domain` / `skill/domain`

缺必填 → `MEMORY_INVALID_INPUT`。

成功 `{ status:"ok", value:{ schemaVersion, ref, state, revision, scope } }`，其中 `state` 为 001-E frozen 成功值，`scope` 为 001-J frozen 成功值。成功值不得含 `kind` / `artifactRefs` / `inputFingerprint` / `createdAt`。

### 1.2 非目标

kind 上界；artifactRefs；fingerprint digest；createdAt；persist；001-E wrap；001-K；001 整页。

## 2. 必要背景与系统边界

CTR-001 写死 `MemorySnapshot`。`kind` 合同无上界。`artifactRefs` 界留给后继。`inputFingerprint` 是 digest。架构 `classifyPath` 只认 `memory/domain/`。不得冻 001-K。

## 3. 架构位置与调用链

```text
validateMemorySnapshotCoreV1({ schemaVersion, ref, state, revision, scope })
→ 根五键
→ schemaVersion !== 1 拒绝
→ extract { state }
→ classifyMemoryEntryStateV1
→ ExactRef memory
→ integer revision 1..2147483647 非 -0
→ extract nested scope
→ validateMemoryScopeV1
→ freeze 001-E state + 001-J scope + leftover 三键
   或 MEMORY_INVALID_INPUT / 子 Domain 原样码
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`MemorySnapshot`；001-E；001-J；CTR-ITEM-19 `MEMORY_INVALID_INPUT`。禁止发明 `MEMORY_SNAPSHOT_INVALID`。禁止占用 `FX-ITEM-19-001`～`025`。禁止调用 OWNER / DELETE / INPUT 产品。禁止冻 001-K。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-19-memory/contract.md
docs/items/ITEM-19-memory/behavior.md
docs/items/ITEM-19-memory/README.md
docs/items/ITEM-19-memory/work-orders/WO-ITEM-19-001.md
docs/items/ITEM-19-memory/work-orders/WO-ITEM-19-001-J.md
docs/items/ITEM-19-memory/work-orders/WO-ITEM-19-001-SNAP.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/memory/domain/snapshot-core.ts
packages/sdk/test/fixtures/item-19/memory-snapshot.v1.json
packages/sdk/test/item-19/p0/memory-snapshot.test.ts
```

禁止改 001-A～J / INPUT / OWNER / DELETE / 003-* 产品函数体。禁止占用 `FX-ITEM-19-001`～`025`。禁止把 19-001 / 19-003 / 10-002 / 08-004 / 18-001 整页标 ready。禁止冻 001-K。数字字面不得下划线。roadmap 只许追加本刀 ready 一句。禁止改 ITEM-18 SNAP 产品或文档。

禁止键：`owner` / `kind` / `content` / `tags` / `artifactRefs` / `retention` / `createdAt` / `updatedAt` / `inputFingerprint` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` / `queryFingerprint` / `cursor`。

## 5. Contract

### CTR-ITEM-19-030

**Surface：** `packages/sdk/src/memory/domain/snapshot-core.ts#validateMemorySnapshotCoreV1`。无 public export。

**输入 / 输出：** closed 五键 → frozen `{ schemaVersion, ref, state, revision, scope }`。`state` 为 001-E frozen 成功值。`scope` 为 001-J frozen 成功值。

**稳定错误：** `MEMORY_INVALID_INPUT`。本切片不发 `MEMORY_SNAPSHOT_INVALID` / `ADMIN_INPUT_INVALID`。001-E / 001-J 错误原样。

**Mock / 消费方：** focused `FX-ITEM-19-026`。001-J 回归。后继 artifactRefs。不要冻 001 整页。不得冻 001-K。

**版本：** `1`。kind 上界 / 数组 / persist / leftover 钉 digest / leftover 钉 `revision === ref.revision` / 独立 `{ state }` / 整包喂 001-J / 冻 001-K / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。

## 7. 验收

`memory-snapshot.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-19-026",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | 五键 + `schemaVersion=1` `ref.kind="memory"` `id="mem.1"` `state="active"` `revision=1` `scope.kind="owner"` → `ok` |
| `extra-hash` | 根含 `inputFingerprint` → `MEMORY_INVALID_INPUT` |
| `extra-kind` | 根含 `kind` → `MEMORY_INVALID_INPUT` |
| `missing-scope` | 无 `scope` → `MEMORY_INVALID_INPUT` |
| `missing-state` | 无 `state` → `MEMORY_INVALID_INPUT` |
| `wrong-kind` | `ref.kind="session"` → `MEMORY_INVALID_INPUT` |
| `extra-root` | 根含 `persist` → `MEMORY_INVALID_INPUT` |
| `unknown-state` | `state="disabled"` → `MEMORY_INVALID_INPUT` |

另证：源码必须含 `classifyMemoryEntryStateV1` / `validateMemoryScopeV1`。源码不得含 `intersectAndPrepareMemoryWriteV1` / `validateExactRef` / `MEMORY_SNAPSHOT_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `character/domain` / `agent/domain`。001-J 回归仍绿。001-E 合法 `{ state }` 对本刀非法。001-J 合法 `{ kind:"owner" }` 对本刀非法。本刀合法五键对 001-E / 001-J 非法。`revision=-0` 在 focused TS 另证。`revision=2` 且 `ref.revision=1` 另证合法。`schemaVersion="1"` 另证非法。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-19/p0/memory-snapshot.test.ts packages/sdk/test/item-19/p0/scope.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/memory/domain/snapshot-core.ts packages/sdk/test/item-19/p0/memory-snapshot.test.ts
git diff --check -- packages/sdk/src/memory/domain/snapshot-core.ts packages/sdk/test/fixtures/item-19/memory-snapshot.v1.json packages/sdk/test/item-19/p0/memory-snapshot.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 001-E 与 001-J；抽出 `{ state }` 与 nested `scope`，不整包喂；不 persist / digest / Date；不发明 `MEMORY_SNAPSHOT_INVALID`；缺 scope 不得退回 001-E；不调用 OWNER / DELETE / kernel `validateExactRef`；不得冻 001-K
- [x] legal-min 合法；extra hash/kind/root；missing-scope / missing-state / wrong-kind / unknown-state 为 `MEMORY_INVALID_INPUT`
- [x] 不改 001-E / 001-J 产品；19-001 / 19-003 / 10-002 / 08-004 / 18-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 kind 上界 / 数组 / persist / leftover 钉 digest / leftover 钉 `revision === ref.revision` / 抽出 OWNER / 冻 001-K / 把 001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001 整页保持 blocked。不得冻 001-K。
