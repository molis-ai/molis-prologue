# WO-ITEM-16-001-TRACE Rewind snapshot 核心信封 Domain（无 persist / 无 Host / 无转移表）

> 本页是 ACT-ITEM-16-001 的 **001-TRACE** 唯一开工入口。实现者只读本页、CTR-ITEM-16-030、公共类型 `RewindSnapshot` 的五 leftover 键、已验收 [`001-PROPOSAL`](./WO-ITEM-16-001-PROPOSAL.md) ExactRef leftover。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ schemaVersion, ref, revision, proposalRef, effectRef }` → leftover 钉数字 `1` + 三枚 ExactRef + 正整数。**不是** PROPOSAL 再包一层 expiresAt。**不是** 独立 `{ ref }` wrap。**不是** 抽出 PROPOSAL / PREVIEW / CONFIRM。**不是** leftover 钉 `state`（rewind.ts 是转移表）。**不是** leftover 钉 `fileReceipts` 数组。**不是** persist。**不是** Host rewind。**不是** classify 微 WO。**不得把 16-001 / 20-001 / 22-001-A / 21-001-A / 31-001 / 29-001 / 23-001-A / 28-001 / 17-001 整页标 ready。** 不得改 001-A～K / CREATE / PREVIEW / CONFIRM / SNAP / TIME / PARENT / PROPOSAL / `rewind.ts` 产品函数体。不得占用 `FX-ITEM-16-001`～`024`。字母名是 **`TRACE`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-16` / `ACT-ITEM-16-001` 切片 `16-001-TRACE` / `CTR-ITEM-16-030` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + PROPOSAL 13/13；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `validateRewindSnapshotCoreV1`。**不覆盖** persist / Host / state 转移 / fileReceipts / 001 整页 |
| 已完成前置 | `WO-ITEM-16-001-PROPOSAL` `done/accepted`。本刀 **禁止** 调用 PROPOSAL / PREVIEW / CONFIRM / CREATE / SNAP / TIME / PARENT / rewind 转移 |
| 直接后继 | leftover state classify / fileReceipts 数组 / exclusionCodes / persist / Host / disk capture / list 仍开。001 整页仍 blocked。不得把 16-001 / 20-001 / 22-001-A / 21-001-A / 31-001 / 29-001 / 23-001-A / 28-001 / 17-001 标 ready |
| 迁移分类 | `适配复用` PROPOSAL ExactRef leftover + schemaVersion leftover + 正整数 leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 五键 `{ schemaVersion, ref, revision, proposalRef, effectRef }` leftover | **closed**（本刀 leftover 钉） |
| `02` persist / Host rewind / list | **out of scope** |
| `03` RewindState 转移表 / fileReceipts 数组 / OpaquePathRef | **out of scope** |
| `04` 16-001 / 20-001 / 22-001-A / 31-001 / 29-001 / 23-001-A / 17-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **Rewind snapshot 核心信封 Domain** 半边。不把 001 标 ready。persist / Host / state 仍开。禁止独立 `{ ref }` wrap。禁止抽出 PROPOSAL。禁止发明 `REWIND_SNAPSHOT_INVALID`。禁止 leftover 钉 `ref.revision === revision`。禁止 leftover 钉 `state`（`rewind.ts` 是转移表，不是 `{ state }` classify）。禁止改 `rewind.ts`。

PROPOSAL 已收口七键。公共类型 `RewindSnapshot` 五 leftover 必填键已写死。`state` / `fileReceipts` / `exclusionCodes` extra。本刀独立可观察：PROPOSAL 合法七键对本刀非法。本刀合法五键对 PROPOSAL 非法。CONFIRM 合法四键对本刀非法。PREVIEW 合法五键对本刀非法。

## 1. 功能与目标

给 Rewind snapshot 一条同步 Domain：closed 五键 → leftover 钉数字 `1`、三枚 ExactRef 与正整数，冻结五键或稳定错误。不 persist，不 Host，不算 digest，不跑转移表。

### 1.1 leftover 钉

根闭集恰好五键：`schemaVersion`、`ref`、`revision`、`proposalRef`、`effectRef`。

优先级：根信封 → leftover 钉 `schemaVersion` 数字 `1` → leftover 钉三枚 ExactRef → leftover 钉 `revision` 正整数。

- **禁止**调用 `validateRewindProposalCoreV1` / `validatePreviewRewindInputV1` / `validateConfirmRewindInputV1` / `validateCreateCheckpointInputV1` / `validateCheckpointSnapshotCoreV1` / `validateCheckpointSnapshotTimeV1` / `validateCheckpointSnapshotParentV1` / `transitionRewindV1` / persist
- **禁止**独立闭集 `{ ref }`（ExactRef wrap 过薄）
- `schemaVersion` leftover 钉数字 `1`。用 `!== 1`（拒绝字符串 `"1"` 与 `-0`）
- `ref` leftover 钉 `ExactRef<"rewind">` 三键 `{ kind, id, revision }`：`kind==="rewind"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` 整数 `1..2147483647` 非 `-0`
- `proposalRef` leftover 钉 `ExactRef<"rewind-proposal">` 同形
- `effectRef` leftover 钉 `ExactRef<"effect">` 同形
- 嵌套 ExactRef 读取走空 forbidden 集 `Object.freeze([])`，不得把根 FORBIDDEN 套到嵌套 `*.kind`
- 根 `revision` leftover 钉整数 `1..2147483647` 非 `-0`。字符串 `"1"` 非法。**不**要求等于 `ref.revision`
- extra-key including `state` / `fileReceipts` / `exclusionCodes` / `entries` / `expiresAt` / `idempotencyKey` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `REWIND_INPUT_INVALID`
- PROPOSAL 合法七键出现在根 → 本刀 `REWIND_INPUT_INVALID`
- 本刀合法五键对 PROPOSAL 非法
- CONFIRM 合法四键出现在根 → 本刀 `REWIND_INPUT_INVALID`
- 不发明 `REWIND_SNAPSHOT_INVALID` / `REWIND_TRACE_INVALID` / `REWIND_PROPOSAL_INVALID`
- **禁止** leftover 钉 state 字面、fileReceipts 数组界、exclusionCodes、Date、digest
- **禁止**调用 `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `skill/domain` / `delivery/domain` / `artifact/domain` / `ui-control/domain` / `subagent/domain`

缺必填 → `REWIND_INPUT_INVALID`。

成功 `{ status:"ok", value:{ schemaVersion, ref, revision, proposalRef, effectRef } }`，其中 `schemaVersion` 为 `1`。成功值不得含 `state` / `fileReceipts`。

### 1.2 非目标

persist；Host rewind；state 转移；fileReceipts 数组；抽出 PROPOSAL；独立 `{ ref }`；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `RewindSnapshot` 五 leftover 键。架构 `classifyPath` 只认 `checkpoint/domain/`。不 import PROPOSAL 产品。不改 `rewind.ts`。

## 3. 架构位置与调用链

```text
validateRewindSnapshotCoreV1({ schemaVersion, ref, revision, proposalRef, effectRef })
→ 根五键
→ schemaVersion === 1
→ ExactRef rewind / rewind-proposal / effect
→ integer revision
→ freeze 或 REWIND_INPUT_INVALID
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`RewindSnapshot` 五 leftover 键；PROPOSAL ExactRef leftover；CTR-ITEM-16 rewind 错误码 `REWIND_INPUT_INVALID`。禁止发明 `REWIND_SNAPSHOT_INVALID`。禁止占用 `FX-ITEM-16-001`～`024`。禁止调用 PROPOSAL / PREVIEW / CONFIRM / CREATE 产品。禁止改 `rewind.ts`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-16-checkpoint-rewind/contract.md
docs/items/ITEM-16-checkpoint-rewind/behavior.md
docs/items/ITEM-16-checkpoint-rewind/README.md
docs/items/ITEM-16-checkpoint-rewind/work-orders/WO-ITEM-16-001.md
docs/items/ITEM-16-checkpoint-rewind/work-orders/WO-ITEM-16-001-PROPOSAL.md
docs/items/ITEM-16-checkpoint-rewind/work-orders/WO-ITEM-16-001-TRACE.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/checkpoint/domain/rewind-snapshot.ts
packages/sdk/test/fixtures/item-16/rewind-snapshot.v1.json
packages/sdk/test/item-16/p0/rewind-snapshot.test.ts
```

禁止改 001-A～K / CREATE / PREVIEW / CONFIRM / SNAP / TIME / PARENT / PROPOSAL / `rewind.ts` 产品函数体。禁止占用 `FX-ITEM-16-001`～`024`。禁止把 16-001 / 20-001 / 22-001-A / 21-001-A / 31-001 / 29-001 / 23-001-A / 28-001 / 17-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。禁止 import `skill/domain` / `delivery/domain` / `subagent/domain`。禁止改 ITEM-17 文档或产品。

禁止键：`state` / `fileReceipts` / `exclusionCodes` / `entries` / `expiresAt` / `idempotencyKey` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-16-030

**Surface：** `packages/sdk/src/checkpoint/domain/rewind-snapshot.ts#validateRewindSnapshotCoreV1`。无 public export。

**输入 / 输出：** closed 五键 → frozen `{ schemaVersion, ref, revision, proposalRef, effectRef }`。`schemaVersion` 为 `1`。

**稳定错误：** `REWIND_INPUT_INVALID`。本切片不发 `REWIND_SNAPSHOT_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-16-025`。001-PROPOSAL 回归。不要冻 001 整页。

**版本：** `1`。persist / Host / leftover 钉 state / leftover 钉 fileReceipts / 独立 `{ ref }` / 抽出 PROPOSAL / 改 rewind.ts / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。不跑转移表。

## 7. 验收

`rewind-snapshot.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-16-025",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | `schemaVersion=1` + `ref.kind="rewind"` `id="rw.1"` + `effectRef.kind="effect"` → `ok` |
| `extra-state` | 根含 `state` → `REWIND_INPUT_INVALID` |
| `extra-files` | 根含 `fileReceipts` → `REWIND_INPUT_INVALID` |
| `missing-ref` | 无 `ref` → `REWIND_INPUT_INVALID` |
| `missing-effect` | 无 `effectRef` → `REWIND_INPUT_INVALID` |
| `wrong-kind` | `ref.kind="checkpoint"` → `REWIND_INPUT_INVALID` |
| `extra-root` | 根含 `persist` → `REWIND_INPUT_INVALID` |
| `string-version` | `schemaVersion="1"` → `REWIND_INPUT_INVALID` |

另证：源码不得含 `validateRewindProposalCoreV1` / `validatePreviewRewindInputV1` / `validateConfirmRewindInputV1` / `validateCreateCheckpointInputV1` / `validateCheckpointSnapshotCoreV1` / `transitionRewindV1` / `REWIND_SNAPSHOT_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `skill/domain` / `delivery/domain` / `subagent/domain`。001-PROPOSAL 回归仍绿。PROPOSAL 合法七键对本刀非法。本刀合法五键对 PROPOSAL 非法。CONFIRM 合法四键对本刀非法。`revision=-0` 在 focused TS 另证，不进 JSON。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-16/p0/rewind-snapshot.test.ts packages/sdk/test/item-16/p0/proposal-core.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/checkpoint/domain/rewind-snapshot.ts packages/sdk/test/item-16/p0/rewind-snapshot.test.ts
git diff --check -- packages/sdk/src/checkpoint/domain/rewind-snapshot.ts packages/sdk/test/fixtures/item-16/rewind-snapshot.v1.json packages/sdk/test/item-16/p0/rewind-snapshot.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；不调 PROPOSAL / PREVIEW / CONFIRM / persist / digest / Date；不发明 `REWIND_SNAPSHOT_INVALID`；不解 state 转移；不改 rewind.ts
- [x] legal-min 合法；extra state/files/root；missing-ref / missing-effect / wrong-kind / string-version 为 `REWIND_INPUT_INVALID`
- [x] 不改 PROPOSAL / PREVIEW / CONFIRM / CREATE / SNAP / TIME / PARENT / rewind.ts 产品；16-001 / 20-001 / 22-001-A / 31-001 / 29-001 / 23-001-A / 17-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 persist / Host / leftover 钉 state / leftover 钉 fileReceipts / 独立 `{ ref }` / 抽出 PROPOSAL / 改 rewind.ts / 把 16-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 16-001 / 20-001 / 22-001-A / 21-001-A / 31-001 / 29-001 / 23-001-A / 28-001 / 17-001 页首为 ready。
