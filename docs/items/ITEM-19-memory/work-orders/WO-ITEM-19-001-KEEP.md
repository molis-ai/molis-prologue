# WO-ITEM-19-001-KEEP MemorySnapshot retention 信封 Domain（抽出 BODY / RetentionPolicy 三变体 / 无 days max）

> 本页是 ACT-ITEM-19-001 的 **001-KEEP** 唯一开工入口。实现者只读本页、CTR-ITEM-19-036、公共类型 `MemorySnapshot` 的 BODY 十键 + `retention`、已验收 [`001-BODY`](./WO-ITEM-19-001-BODY.md)、合同 `RetentionPolicy` 三变体、15-001-SNAP `registrationSequence` 安全整数 leftover 纪律、16/18/19 TIME 时间串 leftover 纪律。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ schemaVersion, ref, state, revision, scope, artifactRefs, createdAt, updatedAt, tags, content, retention }` → **必须抽出** BODY 十键。**必须抽出** nested `retention` 走合同三变体，**不得**再包 `{ retention }`。**不是** BODY 再包一层 content。**不是** leftover 钉 `kind` identity。**不是** leftover 钉 `retention.days` max。**不是** leftover 钉 `inputFingerprint` digest。**不是** persist。**不是** classify 微 WO。**不是** 001-K。**不得把 19-001 / 19-003 / 10-002 / 08-004 / 18-001 / 20-001 整页标 ready。** 不得改 001-A～J / INPUT / OWNER / DELETE / SNAP / REFS / TIME / STAMP / TAGS / BODY / 003-* 产品函数体。不得占用 `FX-ITEM-19-001`～`031`。字母名是 **`KEEP`**。不得冻 `001-K`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-19` / `ACT-ITEM-19-001` 切片 `19-001-KEEP` / `CTR-ITEM-19-036` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 13/13 + BODY 13/13；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | Domain `validateMemorySnapshotKeepV1`。**不覆盖** kind 上界 / fingerprint digest / retention.days max / persist / 001-K / 001 整页 |
| 已完成前置 | `WO-ITEM-19-001-BODY` `done/accepted`。本刀必须调用 BODY。不得把 `retention` 喂给 BODY。**禁止**调用 TAGS / STAMP / TIME / REFS / SNAP / OWNER / INPUT `validateMemoryContentV1` / `computeMemoryInputFingerprintV1` / kernel `validateExactRef` |
| 直接后继 | leftover kind 上界 / inputFingerprint digest / persist / owner persist-intent mix 仍开。001 整页仍 blocked。不得冻 001-K。不得把 19-001 / 19-003 / 10-002 / 08-004 / 18-001 / 20-001 标 ready |
| 迁移分类 | `适配复用` BODY + RetentionPolicy 三变体 leftover（TIME identity / SNAP 安全整数纪律）；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 十一键 BODY 十键 + `retention` leftover | **closed**（本刀 leftover 钉 RetentionPolicy 三变体） |
| `02` kind 上界 / fingerprint digest / retention.days max / persist | **out of scope** |
| `03` 独立 `{ retention }` wrap / leftover 钉 days max / 001-K | **out of scope** |
| `04` 19-001 / 19-003 / 10-002 / 08-004 / 18-001 / 20-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **MemorySnapshot retention 信封 Domain** 半边。不把 001 标 ready。不得冻 001-K。kind / fingerprint / persist 仍开。禁止独立 `{ retention }` wrap。禁止发明 `MEMORY_KEEP_INVALID` / `MEMORY_RETENTION_INVALID` / `MEMORY_BODY_INVALID` / `MEMORY_SNAPSHOT_INVALID`。禁止 leftover 钉 `kind` identity。禁止 leftover 钉 digest。禁止 leftover 钉 `retention.days` max。禁止缺 `retention` 退回 BODY。禁止把 BODY 整包喂（BODY FORBIDDEN 含 `retention`）。禁止把 nested `retention` 再包成 `{ retention }`。禁止调用 `computeMemoryInputFingerprintV1`。禁止调用 kernel `validateExactRef`。禁止抽出 TAGS / STAMP / INPUT。禁止 `new Date`。

BODY 已收口十键，把 `retention` 当 extra。公共类型写必填 `retention: RetentionPolicy`。合同三变体已写死：`{ kind:"keep" }` / `{ kind:"expires-at", expiresAt }` / `{ kind:"max-age-days", days }`。`days` 无 max，**不得**发明 `1..2147483647`。本刀 leftover 钉该对象为新信封必填键，**必须抽出** nested `retention` 走三变体。本刀独立可观察：BODY 合法十键对本刀非法。本刀合法十一键对 BODY 非法。缺 `retention` 不得退回 BODY。TAGS 合法九键对本刀非法。

## 1. 功能与目标

给 Memory snapshot 一条同步 Domain：closed 十一键 → 抽出 BODY 十键，leftover 钉 nested `retention` 三变体，冻结 BODY 成功值 + `retention` 或稳定错误。不 persist，不算 digest，不解 Date，不钉 kind，不钉 days max。

### 1.1 leftover 钉

根闭集恰好十一键：`schemaVersion`、`ref`、`state`、`revision`、`scope`、`artifactRefs`、`createdAt`、`updatedAt`、`tags`、`content`、`retention`。

优先级：根信封 → 抽出 BODY 十键 → leftover 钉 nested `retention`。

- **必须**调用 `validateMemorySnapshotContentV1`。只传 BODY 十键。BODY / TAGS / INPUT 错误原样返回（含 `MEMORY_CONTENT_TOO_LARGE`）。**禁止**把 `retention` 放进喂给 BODY 的对象
- **禁止**把同一根对象整包喂给 BODY
- **禁止**独立闭集 `{ retention }`。**禁止**独立 BODY 十键 wrap（BODY 已验收）
- **禁止**调用 `validateMemorySnapshotTagsV1` / `validateMemorySnapshotStampV1` / `validateMemorySnapshotTimeV1` / `validateMemorySnapshotRefsV1` / `validateMemorySnapshotCoreV1` / `validateMemoryContentV1` / `computeMemoryInputFingerprintV1` / `intersectAndPrepareMemoryWriteV1` / `validateExactRef` / `sha256Digest`
- nested `retention` 读取必须走空 forbidden 集 `Object.freeze([])`，不得把根 FORBIDDEN 套到嵌套 `kind`（根 FORBIDDEN 含 `kind`）
- `retention` leftover 钉合同三变体：
  - `{ kind:"keep" }`：闭集恰好一键。extra `days` / `expiresAt` 非法
  - `{ kind:"expires-at", expiresAt }`：闭集恰好两键。`expiresAt` leftover 钉 identity UTF-8 `1..256`，无 NUL / unpaired surrogate。不解 Date / ISO。测试可用 `"exp.1"`
  - `{ kind:"max-age-days", days }`：闭集恰好两键。`days` leftover 钉安全整数：`Number.isInteger` 且 `Number.isSafeInteger` 且非 `-0`。`0` 合法。负数合法。**不**发明 min。**不**发明 `2147483647` 上界
- 未知 `retention.kind`（含 `"forever"`）→ `MEMORY_INVALID_INPUT`
- extra-key including `owner` / `kind` / `inputFingerprint` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` / `queryFingerprint` / `cursor` → `MEMORY_INVALID_INPUT`，子 Domain=0
- BODY 合法十键缺 `retention` → 本刀 `MEMORY_INVALID_INPUT`（BODY 会接受）
- 本刀合法十一键对 BODY 非法（BODY extra `retention`）
- TAGS 合法九键出现在根 → 本刀 `MEMORY_INVALID_INPUT`
- 不发明 `MEMORY_KEEP_INVALID` / `MEMORY_RETENTION_INVALID` / `MEMORY_BODY_INVALID` / `MEMORY_TAGS_INVALID` / `MEMORY_SNAPSHOT_INVALID` / `ADMIN_INPUT_INVALID`。BODY 错误原样
- **禁止** leftover 钉 persist / Date / digest / kind 上界 / retention.days max / 001-K
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `character/domain` / `hooks/domain` / `subagent/domain` / `skill/domain`

缺必填 → `MEMORY_INVALID_INPUT`。

成功 `{ status:"ok", value:{ schemaVersion, ref, state, revision, scope, artifactRefs, createdAt, updatedAt, tags, content, retention } }`，其中前十键为 BODY frozen 成功值，`retention` leftover frozen。成功值不得含 `kind` / `owner` / `inputFingerprint`。

### 1.2 非目标

kind 上界；fingerprint digest；retention.days max；persist；001-K；独立 `{ retention }` wrap；抽出 TAGS / STAMP / TIME / INPUT；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `retention: RetentionPolicy`。BODY FORBIDDEN 含 `retention`。架构 `classifyPath` 只认 `memory/domain/`。不得冻 001-K。路径 `WO-ITEM-19-001-KEEP`。

## 3. 架构位置与调用链

```text
validateMemorySnapshotKeepV1({ schemaVersion, ref, state, revision, scope, artifactRefs, createdAt, updatedAt, tags, content, retention })
→ 根十一键
→ extract BODY 十键
→ validateMemorySnapshotContentV1
→ nested retention 三变体（空 forbidden）
→ freeze BODY value + retention
   或 MEMORY_INVALID_INPUT / BODY 原样码
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`MemorySnapshot.retention`；`RetentionPolicy` 三变体；BODY；15-SNAP 安全整数 leftover；TIME identity leftover；CTR-ITEM-19 `MEMORY_INVALID_INPUT`。禁止发明 `MEMORY_KEEP_INVALID`。禁止占用 `FX-ITEM-19-001`～`031`。禁止调用 TAGS / STAMP / TIME / REFS / SNAP / OWNER / INPUT / `computeMemoryInputFingerprintV1` / kernel `validateExactRef`。禁止冻 001-K。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-19-memory/contract.md
docs/items/ITEM-19-memory/behavior.md
docs/items/ITEM-19-memory/README.md
docs/items/ITEM-19-memory/work-orders/WO-ITEM-19-001.md
docs/items/ITEM-19-memory/work-orders/WO-ITEM-19-001-BODY.md
docs/items/ITEM-19-memory/work-orders/WO-ITEM-19-001-KEEP.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/memory/domain/snapshot-keep.ts
packages/sdk/test/fixtures/item-19/memory-snapshot-keep.v1.json
packages/sdk/test/item-19/p0/memory-snapshot-keep.test.ts
```

禁止改 001-A～J / INPUT / OWNER / DELETE / SNAP / REFS / TIME / STAMP / TAGS / BODY / 003-* 产品函数体。禁止占用 `FX-ITEM-19-001`～`031`。禁止把 19-001 / 19-003 / 10-002 / 08-004 / 18-001 / 20-001 整页标 ready。禁止冻 001-K。数字字面不得下划线。roadmap 只许追加本刀 ready 一句。禁止改 ITEM-18 INSTR 产品或文档。

禁止键：`owner` / `kind` / `inputFingerprint` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` / `queryFingerprint` / `cursor`。

## 5. Contract

### CTR-ITEM-19-036

**Surface：** `packages/sdk/src/memory/domain/snapshot-keep.ts#validateMemorySnapshotKeepV1`。无 public export。

**输入 / 输出：** closed 十一键 → frozen `{ schemaVersion, ref, state, revision, scope, artifactRefs, createdAt, updatedAt, tags, content, retention }`。前十键为 BODY frozen 成功值。`retention` leftover RetentionPolicy 三变体。

**稳定错误：** `MEMORY_INVALID_INPUT`。本切片不发 `MEMORY_KEEP_INVALID` / `MEMORY_RETENTION_INVALID` / `MEMORY_BODY_INVALID` / `MEMORY_SNAPSHOT_INVALID` / `ADMIN_INPUT_INVALID`。BODY 错误原样（含 `MEMORY_CONTENT_TOO_LARGE`）。

**Mock / 消费方：** focused `FX-ITEM-19-032`。BODY 回归。不要冻 001 整页。不得冻 001-K。

**版本：** `1`。kind 上界 / persist / leftover 钉 digest / leftover 钉 retention.days max / 独立 `{ retention }` / 整包喂 BODY / 把 nested retention 再包成 `{ retention }` / 缺 retention 退回 BODY / 抽出 TAGS/STAMP/TIME/INPUT / 调用 `computeMemoryInputFingerprintV1` / 冻 001-K / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。不解 Date。

## 7. 验收

`memory-snapshot-keep.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-19-032",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | BODY 十键 + `retention={kind:"keep"}` → `ok` |
| `extra-hash` | 根含 `inputFingerprint` → `MEMORY_INVALID_INPUT` |
| `extra-kind` | 根含 `kind` → `MEMORY_INVALID_INPUT` |
| `missing-retention` | 无 `retention` → `MEMORY_INVALID_INPUT` |
| `missing-content` | 无 `content` → `MEMORY_INVALID_INPUT` |
| `extra-owner` | 根含 `owner` → `MEMORY_INVALID_INPUT` |
| `extra-root` | 根含 `persist` → `MEMORY_INVALID_INPUT` |
| `unknown-state` | `state="disabled"` → `MEMORY_INVALID_INPUT` |

另证：源码必须含 `validateMemorySnapshotContentV1`。源码不得含 `validateMemorySnapshotTagsV1` / `validateMemorySnapshotStampV1` / `validateMemorySnapshotTimeV1` / `validateMemorySnapshotRefsV1` / `validateMemorySnapshotCoreV1` / `validateMemoryContentV1` / `computeMemoryInputFingerprintV1` / `validateExactRef` / `MEMORY_KEEP_INVALID` / `MEMORY_BODY_INVALID` / `MEMORY_SNAPSHOT_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `character/domain` / `agent/domain`。BODY 回归仍绿。BODY 合法十键对本刀非法。本刀合法十一键对 BODY 非法。TAGS 合法九键对本刀非法。`schemaVersion="1"` 另证非法。`expires-at` + `"exp.1"` 合法（不解 Date）。`max-age-days` + `days=0` 合法。`keep` 带 `days` extra 非法。未知 `retention.kind` 非法。不得 leftover 钉 days max。不得冻 001-K。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-19/p0/memory-snapshot-keep.test.ts packages/sdk/test/item-19/p0/memory-snapshot-content.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/memory/domain/snapshot-keep.ts packages/sdk/test/item-19/p0/memory-snapshot-keep.test.ts
git diff --check -- packages/sdk/src/memory/domain/snapshot-keep.ts packages/sdk/test/fixtures/item-19/memory-snapshot-keep.v1.json packages/sdk/test/item-19/p0/memory-snapshot-keep.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 BODY；抽出十键，抽出 nested `retention`，不整包喂；不 persist / digest / Date；不发明 `MEMORY_KEEP_INVALID` / `MEMORY_SNAPSHOT_INVALID`；缺 retention 不得退回 BODY；不调用 TAGS / STAMP / TIME / INPUT / `computeMemoryInputFingerprintV1` / kernel `validateExactRef`；不得 leftover 钉 days max；不得冻 001-K
- [x] legal-min 合法；extra hash/kind/owner/root；missing-retention / missing-content / unknown-state 为 `MEMORY_INVALID_INPUT`
- [x] 不改 BODY / TAGS / STAMP / INPUT 产品；19-001 / 19-003 / 10-002 / 08-004 / 18-001 / 20-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 leftover 钉 kind 上界 / leftover 钉 digest / leftover 钉 retention.days max / 缺 retention 退回 BODY / 抽出 TAGS/STAMP/TIME/INPUT / 独立 `{ retention }` wrap / 调用 `computeMemoryInputFingerprintV1` / 冻 001-K / 把 001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001 整页保持 blocked。不得冻 001-K。
