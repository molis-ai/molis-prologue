# WO-ITEM-19-001-TIME MemorySnapshot createdAt 信封 Domain（抽出 REFS / 无 Date / 无 kind）

> 本页是 ACT-ITEM-19-001 的 **001-TIME** 唯一开工入口。实现者只读本页、CTR-ITEM-19-032、公共类型 `MemorySnapshot` 的 REFS 六键 + `createdAt`、已验收 [`001-REFS`](./WO-ITEM-19-001-REFS.md)、16-001-TIME / 18-001-TIME 时间串 leftover 纪律。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ schemaVersion, ref, state, revision, scope, artifactRefs, createdAt }` → **必须抽出** REFS 六键。**不是** REFS 再包一层数组。**不是** leftover 钉 `kind` identity。**不是** leftover 钉 `updatedAt` 双必填。**不是** leftover 钉 `inputFingerprint`。**不是** Date 解析器。**不是** persist。**不是** classify 微 WO。**不是** 001-K。**不得把 19-001 / 19-003 / 10-002 / 08-004 / 18-001 整页标 ready。** 不得改 001-A～J / INPUT / OWNER / DELETE / SNAP / REFS / 003-* 产品函数体。不得占用 `FX-ITEM-19-001`～`027`。字母名是 **`TIME`**。路径 `WO-ITEM-19-001-TIME` 与 ITEM-16 / ITEM-18 TIME 不同。不得冻 `001-K`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-19` / `ACT-ITEM-19-001` 切片 `19-001-TIME` / `CTR-ITEM-19-032` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + REFS 13/13；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | Domain `validateMemorySnapshotTimeV1`。**不覆盖** Date / kind / fingerprint / persist / 001-K / 001 整页 |
| 已完成前置 | `WO-ITEM-19-001-REFS` `done/accepted`。本刀必须调用 REFS。不得把 `createdAt` 喂给 REFS。**禁止**调用 SNAP / OWNER / DELETE / kernel `validateExactRef` |
| 直接后继 | leftover updatedAt 已由 [`WO-ITEM-19-001-STAMP`](./WO-ITEM-19-001-STAMP.md) `done/accepted` 领取。leftover kind 上界 / retention / inputFingerprint 仍开。001 整页仍 blocked。不得冻 001-K。不得把 19-001 / 19-003 / 10-002 / 08-004 / 18-001 标 ready |
| 迁移分类 | `适配复用` REFS + identity leftover（16-TIME / 18-TIME 时间串纪律）；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 七键 REFS 六键 + `createdAt` leftover | **closed**（本刀 leftover 钉） |
| `02` kind 上界 / fingerprint digest / persist | **out of scope** |
| `03` Date 解析 / leftover 钉 `updatedAt` 双必填 / 001-K | **out of scope** |
| `04` 19-001 / 19-003 / 10-002 / 08-004 / 18-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **MemorySnapshot createdAt 信封 Domain** 半边。不把 001 标 ready。不得冻 001-K。kind / fingerprint / updatedAt / persist 仍开。禁止独立 `{ createdAt }` wrap。禁止发明 `MEMORY_TIME_INVALID` / `MEMORY_SNAPSHOT_INVALID`。禁止 `new Date`。禁止 leftover 钉 `kind` identity。禁止把 `createdAt`+`updatedAt` 绑成双必填。禁止缺 `createdAt` 退回 REFS。禁止把 REFS 整包喂（REFS FORBIDDEN 含 `createdAt`）。禁止调用 kernel `validateExactRef`。

REFS 已收口六键，把 `createdAt` 当 extra。公共类型写必填 `createdAt: string`。本刀 leftover 钉 identity，不解 ISO/Date。`updatedAt` extra。本刀独立可观察：REFS 合法六键对本刀非法。本刀合法七键对 REFS 非法。缺 `createdAt` 不得退回 REFS。

## 1. 功能与目标

给 Memory snapshot 一条同步 Domain：closed 七键 → 抽出 REFS 六键，leftover 钉 `createdAt` identity，冻结 REFS 成功值 + `createdAt` 或稳定错误。不 persist，不算 digest，不解 Date，不钉 kind。

### 1.1 leftover 钉

根闭集恰好七键：`schemaVersion`、`ref`、`state`、`revision`、`scope`、`artifactRefs`、`createdAt`。

优先级：根信封 → 抽出 REFS 六键 → leftover 钉 `createdAt` identity。

- **必须**调用 `validateMemorySnapshotRefsV1`。只传 REFS 六键。REFS / SNAP 错误原样返回。**禁止**把 `createdAt` 放进喂给 REFS 的对象
- **禁止**把同一根对象整包喂给 REFS
- **禁止**独立闭集 `{ createdAt }`。**禁止**独立 REFS 六键 wrap（REFS 已验收）
- **禁止**调用 `validateMemorySnapshotCoreV1` / `intersectAndPrepareMemoryWriteV1` / `validateExactRef` / `sha256Digest`
- `createdAt` leftover 钉 identity：非空 string，UTF-8 `1..256`，无 NUL，无 unpaired surrogate。**不**发明 ExactRef 正则。**不**解析 Date / ISO。测试可用 `"created.1"`
- extra-key including `owner` / `kind` / `content` / `tags` / `retention` / `updatedAt` / `inputFingerprint` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` / `queryFingerprint` / `cursor` → `MEMORY_INVALID_INPUT`，子 Domain=0
- REFS 合法六键缺 `createdAt` → 本刀 `MEMORY_INVALID_INPUT`（REFS 会接受）
- 本刀合法七键对 REFS 非法（REFS extra `createdAt`）
- 不发明 `MEMORY_TIME_INVALID` / `MEMORY_SNAPSHOT_INVALID` / `MEMORY_REFS_INVALID` / `ADMIN_INPUT_INVALID`。REFS 错误原样
- **禁止** leftover 钉 persist / Date / digest / unique / kind 上界 / `updatedAt` / 001-K
- **禁止**调用 `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `character/domain` / `hooks/domain` / `subagent/domain` / `skill/domain`

缺必填 → `MEMORY_INVALID_INPUT`。

成功 `{ status:"ok", value:{ schemaVersion, ref, state, revision, scope, artifactRefs, createdAt } }`，其中前六键为 REFS frozen 成功值，`createdAt` leftover identity。成功值不得含 `kind` / `inputFingerprint` / `updatedAt`。

### 1.2 非目标

Date 解析；kind 上界；updatedAt；fingerprint digest；persist；001-K；独立 `{ createdAt }` wrap；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `createdAt: string`。REFS FORBIDDEN 含 `createdAt`。`kind` 合同无上界。架构 `classifyPath` 只认 `memory/domain/`。不得冻 001-K。路径 `WO-ITEM-19-001-TIME` ≠ ITEM-16 / ITEM-18 TIME。

## 3. 架构位置与调用链

```text
validateMemorySnapshotTimeV1({ schemaVersion, ref, state, revision, scope, artifactRefs, createdAt })
→ 根七键
→ extract REFS 六键
→ validateMemorySnapshotRefsV1
→ createdAt identity UTF-8 1..256
→ freeze REFS value + createdAt
   或 MEMORY_INVALID_INPUT / REFS 原样码
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`MemorySnapshot.createdAt`；REFS；16-TIME / 18-TIME identity 纪律；CTR-ITEM-19 `MEMORY_INVALID_INPUT`。禁止发明 `MEMORY_TIME_INVALID`。禁止占用 `FX-ITEM-19-001`～`027`。禁止调用 SNAP / OWNER / kernel `validateExactRef`。禁止冻 001-K。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-19-memory/contract.md
docs/items/ITEM-19-memory/behavior.md
docs/items/ITEM-19-memory/README.md
docs/items/ITEM-19-memory/work-orders/WO-ITEM-19-001.md
docs/items/ITEM-19-memory/work-orders/WO-ITEM-19-001-REFS.md
docs/items/ITEM-19-memory/work-orders/WO-ITEM-19-001-TIME.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/memory/domain/snapshot-time.ts
packages/sdk/test/fixtures/item-19/memory-snapshot-time.v1.json
packages/sdk/test/item-19/p0/memory-snapshot-time.test.ts
```

禁止改 001-A～J / INPUT / OWNER / DELETE / SNAP / REFS / 003-* 产品函数体。禁止占用 `FX-ITEM-19-001`～`027`。禁止把 19-001 / 19-003 / 10-002 / 08-004 / 18-001 整页标 ready。禁止冻 001-K。数字字面不得下划线。roadmap 只许追加本刀 ready 一句。禁止改 ITEM-18 TIME 产品或文档。

禁止键：`owner` / `kind` / `content` / `tags` / `retention` / `updatedAt` / `inputFingerprint` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` / `queryFingerprint` / `cursor`。

## 5. Contract

### CTR-ITEM-19-032

**Surface：** `packages/sdk/src/memory/domain/snapshot-time.ts#validateMemorySnapshotTimeV1`。无 public export。

**输入 / 输出：** closed 七键 → frozen `{ schemaVersion, ref, state, revision, scope, artifactRefs, createdAt }`。前六键为 REFS frozen 成功值。`createdAt` leftover identity。

**稳定错误：** `MEMORY_INVALID_INPUT`。本切片不发 `MEMORY_TIME_INVALID` / `MEMORY_SNAPSHOT_INVALID` / `ADMIN_INPUT_INVALID`。REFS 错误原样。

**Mock / 消费方：** focused `FX-ITEM-19-028`。REFS 回归。后继 kind / fingerprint / updatedAt。不要冻 001 整页。不得冻 001-K。

**版本：** `1`。Date / kind 上界 / persist / leftover 钉 digest / leftover 钉 `updatedAt` 双必填 / 独立 `{ createdAt }` / 整包喂 REFS / 缺 createdAt 退回 REFS / 冻 001-K / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。不解 Date。

## 7. 验收

`memory-snapshot-time.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-19-028",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | REFS 六键 + `createdAt="created.1"` → `ok` |
| `extra-hash` | 根含 `inputFingerprint` → `MEMORY_INVALID_INPUT` |
| `extra-kind` | 根含 `kind` → `MEMORY_INVALID_INPUT` |
| `missing-time` | 无 `createdAt` → `MEMORY_INVALID_INPUT` |
| `missing-refs` | 无 `artifactRefs` → `MEMORY_INVALID_INPUT` |
| `empty-time` | `createdAt=""` → `MEMORY_INVALID_INPUT` |
| `extra-root` | 根含 `persist` → `MEMORY_INVALID_INPUT` |
| `unknown-state` | `state="disabled"` → `MEMORY_INVALID_INPUT` |

另证：源码必须含 `validateMemorySnapshotRefsV1`。源码不得含 `validateMemorySnapshotCoreV1` / `intersectAndPrepareMemoryWriteV1` / `validateExactRef` / `MEMORY_TIME_INVALID` / `MEMORY_SNAPSHOT_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `character/domain` / `agent/domain`。REFS 回归仍绿。REFS 合法六键对本刀非法。本刀合法七键对 REFS 非法。`schemaVersion="1"` 另证非法。不得冻 001-K。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-19/p0/memory-snapshot-time.test.ts packages/sdk/test/item-19/p0/memory-snapshot-refs.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/memory/domain/snapshot-time.ts packages/sdk/test/item-19/p0/memory-snapshot-time.test.ts
git diff --check -- packages/sdk/src/memory/domain/snapshot-time.ts packages/sdk/test/fixtures/item-19/memory-snapshot-time.v1.json packages/sdk/test/item-19/p0/memory-snapshot-time.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 REFS；抽出六键，不整包喂；不 persist / digest / Date；不发明 `MEMORY_TIME_INVALID` / `MEMORY_SNAPSHOT_INVALID`；缺 createdAt 不得退回 REFS；不调用 SNAP / OWNER / kernel `validateExactRef`；不得冻 001-K
- [x] legal-min 合法；extra hash/kind/root；missing-time / missing-refs / empty-time / unknown-state 为 `MEMORY_INVALID_INPUT`
- [x] 不改 REFS / SNAP 产品；19-001 / 19-003 / 10-002 / 08-004 / 18-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 Date 解析 / leftover 钉 kind 上界 / leftover 钉 `updatedAt` 双必填 / leftover 钉 digest / 缺 createdAt 退回 REFS / 冻 001-K / 把 001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001 整页保持 blocked。不得冻 001-K。
