# WO-ITEM-16-001-PROPOSAL Rewind proposal 核心信封 Domain（无 persist / 无 Host / 无 digest）

> 本页是 ACT-ITEM-16-001 的 **001-PROPOSAL** 唯一开工入口。实现者只读本页、CTR-ITEM-16-029、公共类型 `RewindProposal` 的七 leftover 键、已验收 [`001-PREVIEW`](./WO-ITEM-16-001-PREVIEW.md) / [`001-CONFIRM`](./WO-ITEM-16-001-CONFIRM.md) ExactRef leftover、23-001-STAMP / 31-001-EXPIRE / 16-001-TIME 时间串 leftover 纪律。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ schemaVersion, ref, revision, sessionRef, targetCheckpointRef, expectedSessionRevision, expiresAt }` → leftover 钉数字 `1` + 三枚 ExactRef + 两枚正整数 + identity。**不是** PREVIEW 再包一层 conflictPolicy。**不是** 独立 `{ ref }` wrap。**不是** 抽出 PREVIEW / CONFIRM。**不是** leftover 钉 `entries` 数组。**不是** leftover 钉 `proposalFingerprint` identity。**不是** persist。**不是** Host rewind。**不是** classify 微 WO。**不得把 16-001 / 20-001 / 22-001-A / 21-001-A / 31-001 / 29-001 / 23-001-A / 28-001 / 17-001 整页标 ready。** 不得改 001-A～K / CREATE / PREVIEW / CONFIRM / SNAP / TIME / PARENT 产品函数体。不得占用 `FX-ITEM-16-001`～`023`。字母名是 **`PROPOSAL`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-16` / `ACT-ITEM-16-001` 切片 `16-001-PROPOSAL` / `CTR-ITEM-16-029` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 13/13 + PREVIEW 12/12；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `validateRewindProposalCoreV1`。**不覆盖** persist / Host / entries 数组 / fingerprint digest / 001 整页 |
| 已完成前置 | `WO-ITEM-16-001-CONFIRM` `done/accepted`。本刀 **禁止** 调用 PREVIEW / CONFIRM / CREATE / SNAP / TIME / PARENT |
| 直接后继 | leftover Rewind snapshot 核心信封已由 [`WO-ITEM-16-001-TRACE`](./WO-ITEM-16-001-TRACE.md) 领取。leftover entries 数组界 / proposalFingerprint digest / persist / Host / disk capture / list 仍开。001 整页仍 blocked。不得把 16-001 / 20-001 / 22-001-A / 21-001-A / 31-001 / 29-001 / 23-001-A / 28-001 / 17-001 标 ready |
| 迁移分类 | `适配复用` PREVIEW ExactRef leftover + schemaVersion leftover + 正整数 leftover + identity leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 七键 `{ schemaVersion, ref, revision, sessionRef, targetCheckpointRef, expectedSessionRevision, expiresAt }` leftover | **closed**（本刀 leftover 钉） |
| `02` persist / Host rewind / list | **out of scope** |
| `03` entries 数组界 / proposalFingerprint digest / OpaquePathRef | **out of scope** |
| `04` 16-001 / 20-001 / 22-001-A / 31-001 / 29-001 / 23-001-A / 17-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **Rewind proposal 核心信封 Domain** 半边。不把 001 标 ready。persist / Host / entries 仍开。禁止独立 `{ ref }` wrap。禁止抽出 PREVIEW。禁止发明 `REWIND_PROPOSAL_INVALID`。禁止 leftover 钉 `ref.revision === revision`。禁止 leftover 钉 `expectedSessionRevision === sessionRef.revision`。禁止 leftover 钉 Date。

PREVIEW 已收口五键 `{ sessionRef, targetCheckpointRef, expectedSessionRevision, conflictPolicy, idempotencyKey }`。CONFIRM 已收口四键。公共类型 `RewindProposal` 七 leftover 必填键已写死。`entries` / `proposalFingerprint` extra。本刀独立可观察：PREVIEW 合法五键对本刀非法。本刀合法七键对 PREVIEW 非法。CONFIRM 合法四键对本刀非法。

## 1. 功能与目标

给 Rewind proposal 一条同步 Domain：closed 七键 → leftover 钉数字 `1`、三枚 ExactRef、两枚正整数与 identity，冻结七键或稳定错误。不 persist，不 Host，不算 digest，不读 Date。

### 1.1 leftover 钉

根闭集恰好七键：`schemaVersion`、`ref`、`revision`、`sessionRef`、`targetCheckpointRef`、`expectedSessionRevision`、`expiresAt`。

优先级：根信封 → leftover 钉 `schemaVersion` 数字 `1` → leftover 钉三枚 ExactRef → leftover 钉两枚正整数 → leftover 钉 `expiresAt` identity。

- **禁止**调用 `validatePreviewRewindInputV1` / `validateConfirmRewindInputV1` / `validateCreateCheckpointInputV1` / `classifyCheckpointReasonV1` / `validateCheckpointSnapshotCoreV1` / `validateCheckpointSnapshotTimeV1` / `validateCheckpointSnapshotParentV1` / `transitionRewindV1` / persist
- **禁止**独立闭集 `{ ref }`（ExactRef wrap 过薄）
- `schemaVersion` leftover 钉数字 `1`。用 `!== 1`（拒绝字符串 `"1"` 与 `-0`）
- `ref` leftover 钉 `ExactRef<"rewind-proposal">` 三键 `{ kind, id, revision }`：`kind==="rewind-proposal"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` 整数 `1..2147483647` 非 `-0`
- `sessionRef` leftover 钉 `ExactRef<"session">` 同形
- `targetCheckpointRef` leftover 钉 `ExactRef<"checkpoint">` 同形
- 嵌套 ExactRef 读取走空 forbidden 集 `Object.freeze([])`，不得把根 FORBIDDEN 套到嵌套 `*.kind`
- 根 `revision` leftover 钉整数 `1..2147483647` 非 `-0`。字符串 `"1"` 非法。**不**要求等于 `ref.revision`
- `expectedSessionRevision` leftover 钉整数 `1..2147483647` 非 `-0`。字符串 `"1"` 非法。**不**要求等于 `sessionRef.revision`
- `expiresAt` leftover 钉 identity：非空 string，UTF-8 `1..256`，无 NUL，无 unpaired surrogate。**不**发明 ExactRef 正则。**不**解析 Date / ISO。测试可用 `"exp.1"`
- extra-key including `entries` / `proposalFingerprint` / `conflictPolicy` / `idempotencyKey` / `authorizationGrantRef` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `REWIND_INPUT_INVALID`
- PREVIEW 合法五键出现在根 → 本刀 `REWIND_INPUT_INVALID`
- 本刀合法七键对 PREVIEW 非法
- CONFIRM 合法四键出现在根 → 本刀 `REWIND_INPUT_INVALID`
- 不发明 `REWIND_PROPOSAL_INVALID` / `REWIND_PREVIEW_INVALID` / `CHECKPOINT_PROPOSAL_INVALID`
- **禁止** leftover 钉 entries 数组界、proposalFingerprint digest、Date 文法、OpaquePathRef
- **禁止**调用 `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `skill/domain` / `delivery/domain` / `artifact/domain` / `ui-control/domain` / `subagent/domain`

缺必填 → `REWIND_INPUT_INVALID`。

成功 `{ status:"ok", value:{ schemaVersion, ref, revision, sessionRef, targetCheckpointRef, expectedSessionRevision, expiresAt } }`，其中 `schemaVersion` 为 `1`。成功值不得含 `entries` / `proposalFingerprint`。

### 1.2 非目标

persist；Host rewind；entries 数组；fingerprint digest；抽出 PREVIEW；独立 `{ ref }`；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `RewindProposal` 七 leftover 键。架构 `classifyPath` 只认 `checkpoint/domain/`。不 import PREVIEW / CONFIRM 产品。

## 3. 架构位置与调用链

```text
validateRewindProposalCoreV1({ schemaVersion, ref, revision, sessionRef, targetCheckpointRef, expectedSessionRevision, expiresAt })
→ 根七键
→ schemaVersion === 1
→ ExactRef rewind-proposal / session / checkpoint
→ integer revision / expectedSessionRevision
→ identity expiresAt
→ freeze 或 REWIND_INPUT_INVALID
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`RewindProposal` 七 leftover 键；PREVIEW / CONFIRM ExactRef leftover；CTR-ITEM-16 rewind 错误码 `REWIND_INPUT_INVALID`。禁止发明 `REWIND_PROPOSAL_INVALID`。禁止占用 `FX-ITEM-16-001`～`023`。禁止调用 PREVIEW / CONFIRM / CREATE / SNAP / TIME / PARENT 产品。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-16-checkpoint-rewind/contract.md
docs/items/ITEM-16-checkpoint-rewind/behavior.md
docs/items/ITEM-16-checkpoint-rewind/README.md
docs/items/ITEM-16-checkpoint-rewind/work-orders/WO-ITEM-16-001.md
docs/items/ITEM-16-checkpoint-rewind/work-orders/WO-ITEM-16-001-PREVIEW.md
docs/items/ITEM-16-checkpoint-rewind/work-orders/WO-ITEM-16-001-PROPOSAL.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/checkpoint/domain/proposal-core.ts
packages/sdk/test/fixtures/item-16/proposal-core.v1.json
packages/sdk/test/item-16/p0/proposal-core.test.ts
```

禁止改 001-A～K / CREATE / PREVIEW / CONFIRM / SNAP / TIME / PARENT 产品函数体。禁止占用 `FX-ITEM-16-001`～`023`。禁止把 16-001 / 20-001 / 22-001-A / 21-001-A / 31-001 / 29-001 / 23-001-A / 28-001 / 17-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。禁止 import `skill/domain` / `delivery/domain` / `subagent/domain`。禁止改 ITEM-17 文档或产品。

禁止键：`entries` / `proposalFingerprint` / `conflictPolicy` / `idempotencyKey` / `authorizationGrantRef` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-16-029

**Surface：** `packages/sdk/src/checkpoint/domain/proposal-core.ts#validateRewindProposalCoreV1`。无 public export。

**输入 / 输出：** closed 七键 → frozen `{ schemaVersion, ref, revision, sessionRef, targetCheckpointRef, expectedSessionRevision, expiresAt }`。`schemaVersion` 为 `1`。

**稳定错误：** `REWIND_INPUT_INVALID`。本切片不发 `REWIND_PROPOSAL_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-16-024`。001-PREVIEW 回归。不要冻 001 整页。

**版本：** `1`。persist / Host / leftover 钉 entries / leftover 钉 proposalFingerprint identity / 独立 `{ ref }` / 抽出 PREVIEW / 调用 CONFIRM / Date / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。不解析 Date。

## 7. 验收

`proposal-core.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-16-024",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | `schemaVersion=1` + `ref.kind="rewind-proposal"` `id="prop.1"` + `expiresAt="exp.1"` → `ok` |
| `extra-entries` | 根含 `entries` → `REWIND_INPUT_INVALID` |
| `extra-hash` | 根含 `proposalFingerprint` → `REWIND_INPUT_INVALID` |
| `missing-ref` | 无 `ref` → `REWIND_INPUT_INVALID` |
| `missing-expires` | 无 `expiresAt` → `REWIND_INPUT_INVALID` |
| `wrong-kind` | `ref.kind="checkpoint"` → `REWIND_INPUT_INVALID` |
| `extra-root` | 根含 `persist` → `REWIND_INPUT_INVALID` |
| `string-version` | `schemaVersion="1"` → `REWIND_INPUT_INVALID` |

另证：源码不得含 `validatePreviewRewindInputV1` / `validateConfirmRewindInputV1` / `validateCreateCheckpointInputV1` / `validateCheckpointSnapshotCoreV1` / `validateCheckpointSnapshotTimeV1` / `validateCheckpointSnapshotParentV1` / `REWIND_PROPOSAL_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `skill/domain` / `delivery/domain` / `subagent/domain`。001-PREVIEW 回归仍绿。PREVIEW 合法五键对本刀非法。本刀合法七键对 PREVIEW 非法。CONFIRM 合法四键对本刀非法。`revision=-0` 在 focused TS 另证，不进 JSON。`expiresAt` 含 NUL 在 focused TS 另证。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-16/p0/proposal-core.test.ts packages/sdk/test/item-16/p0/preview-input.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/checkpoint/domain/proposal-core.ts packages/sdk/test/item-16/p0/proposal-core.test.ts
git diff --check -- packages/sdk/src/checkpoint/domain/proposal-core.ts packages/sdk/test/fixtures/item-16/proposal-core.v1.json packages/sdk/test/item-16/p0/proposal-core.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；不调 PREVIEW / CONFIRM / CREATE / SNAP / persist / digest / Date；不发明 `REWIND_PROPOSAL_INVALID`；不解 entries / fingerprint
- [x] legal-min 合法；extra entries/hash/root；missing-ref / missing-expires / wrong-kind / string-version 为 `REWIND_INPUT_INVALID`
- [x] 不改 PREVIEW / CONFIRM / CREATE / SNAP / TIME / PARENT 产品；16-001 / 20-001 / 22-001-A / 31-001 / 29-001 / 23-001-A / 17-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 persist / Host / leftover 钉 entries / leftover 钉 proposalFingerprint identity / 独立 `{ ref }` / 抽出 PREVIEW / Date / 把 16-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 16-001 / 20-001 / 22-001-A / 21-001-A / 31-001 / 29-001 / 23-001-A / 28-001 / 17-001 页首为 ready。
