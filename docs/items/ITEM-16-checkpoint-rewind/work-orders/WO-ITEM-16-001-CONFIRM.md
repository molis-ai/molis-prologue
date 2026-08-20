# WO-ITEM-16-001-CONFIRM Rewind confirm 输入信封 Domain（无 persist / 无 Host / 无 digest）

> 本页是 ACT-ITEM-16-001 的 **001-CONFIRM** 唯一开工入口。实现者只读本页、CTR-ITEM-16-025、公共类型 `RewindClaim` / `confirmRewind` 的四必填键、已验收 [`001-PREVIEW`](./WO-ITEM-16-001-PREVIEW.md) ExactRef+revision+identity leftover。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ proposalRef, expectedRevision, authorizationGrantRef, idempotencyKey }` → leftover 钉两枚 ExactRef + revision + identity。**不是** PREVIEW 再包一层 sessionRef。**不是** 独立 `{ proposalRef }` wrap。**不是** classify 微 WO。**不是** persist。**不是** Host rewind。**不是** ITEM-13 patch。**不得把 16-001 / 20-001 / 22-001-A / 21-001-A / 31-001 / 29-001 / 23-001-A / 28-001 / 17-001 整页标 ready。** 不得改 001-A～K / CREATE / PREVIEW 产品函数体。不得占用 `FX-ITEM-16-001`～`019`。字母名是 **`CONFIRM`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-16` / `ACT-ITEM-16-001` 切片 `16-001-CONFIRM` / `CTR-ITEM-16-025` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + PREVIEW 12/12；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `validateConfirmRewindInputV1`。**不覆盖** persist / Host rewind / grant 复验 / digest / 001 整页 |
| 已完成前置 | `WO-ITEM-16-001-PREVIEW` `done/accepted`。本刀 **禁止** 调用 PREVIEW / CREATE / 001-D / 001-C / persist / 001-K（confirm 无 sessionRef / conflictPolicy） |
| 直接后继 | leftover Checkpoint snapshot 核心信封已由 [`WO-ITEM-16-001-SNAP`](./WO-ITEM-16-001-SNAP.md) 领取。leftover persist / Host / disk capture / list / ITEM-13 per-file 仍开。001 整页仍 blocked。不得把 16-001 / 20-001 / 22-001-A / 21-001-A / 31-001 / 29-001 / 23-001-A / 28-001 / 17-001 标 ready |
| 迁移分类 | `适配复用` PREVIEW ExactRef leftover + revision leftover + identity leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 四键 `{ proposalRef, expectedRevision, authorizationGrantRef, idempotencyKey }` + ExactRef leftover | **closed**（本刀 leftover 钉） |
| `02` persist / Host rewind / grant 复验 | **out of scope** |
| `03` digest / disk capture / list / ITEM-13 patch | **out of scope** |
| `04` 16-001 / 20-001 / 22-001-A / 31-001 / 29-001 / 23-001-A / 17-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **rewind confirm 输入信封 Domain** 半边。不把 001 标 ready。persist / Host 仍开。禁止独立 `{ proposalRef }` wrap。禁止抽出 PREVIEW（键集不是子集）。禁止发明 `REWIND_CONFIRM_INVALID`。禁止调用 PREVIEW。禁止 leftover 钉 `expectedRevision === proposalRef.revision`（ITEM-13 写法，ITEM-16 Domain 未写）。

PREVIEW 已收口五键，把 `proposalRef` / `authorizationGrantRef` 当 extra。公共类型 `RewindClaim` 四必填键已写死。本刀独立可观察：PREVIEW 合法五键对本刀非法。本刀合法四键对 PREVIEW 非法。CREATE 合法六键对本刀非法。

## 1. 功能与目标

给 rewind confirm 一条同步 Domain：closed `{ proposalRef, expectedRevision, authorizationGrantRef, idempotencyKey }` → 冻结四键信封或稳定错误。不 persist，不 Host，不算 digest，不复验 grant。

### 1.1 leftover 钉

根闭集恰好四键：`proposalRef`、`expectedRevision`、`authorizationGrantRef`、`idempotencyKey`。

优先级：根信封 → leftover 钉两枚 ExactRef → leftover 钉 `expectedRevision` 正整数 → leftover 钉 `idempotencyKey` identity。

- **禁止**调用 `validatePreviewRewindInputV1` / `validateCreateCheckpointInputV1` / `classifyCheckpointReasonV1` / `persistCheckpointV1` / `persistRewindV1`
- **禁止**独立闭集 `{ proposalRef }`（ExactRef wrap 过薄）
- `proposalRef` leftover 钉 `ExactRef<"rewind-proposal">` 三键 `{ kind, id, revision }`：`kind==="rewind-proposal"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` 整数 `1..2147483647` 非 `-0`
- `authorizationGrantRef` leftover 钉 `ExactRef<"authorization-grant">` 同形，`kind==="authorization-grant"`
- 嵌套 ExactRef 读取走空 forbidden 集 `Object.freeze([])`，不得把根 FORBIDDEN 套到嵌套 `*.kind`
- `expectedRevision` leftover 钉整数 `1..2147483647` 非 `-0`。字符串 `"1"` 非法。`0` 非法。**不**要求等于 `proposalRef.revision`
- `idempotencyKey` leftover 钉 identity：非空 string，UTF-8 `1..256`，无 NUL，无 unpaired surrogate。**不**发明 ExactRef 正则
- extra-key including `sessionRef` / `targetCheckpointRef` / `conflictPolicy` / `abortSignal` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` / `reason` / `operationRef` → `REWIND_INPUT_INVALID`
- PREVIEW 合法五键出现在根 → 本刀 `REWIND_INPUT_INVALID`
- 本刀合法四键对 PREVIEW 非法
- 不发明 `REWIND_CONFIRM_INVALID` / `REWIND_PREVIEW_INVALID`
- **禁止** leftover 钉 fingerprint digest、Host rewind、grant 复验、`expectedRevision === proposalRef.revision`
- **禁止**调用 `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `skill/domain` / `delivery/domain` / `artifact/domain` / `ui-control/domain` / `subagent/domain`

缺必填 → `REWIND_INPUT_INVALID`。

成功 `{ status:"ok", value:{ proposalRef, expectedRevision, authorizationGrantRef, idempotencyKey } }`，递归 freeze。成功值不得含 `abortSignal` / `sessionRef`。

### 1.2 非目标

persist；Host rewind；grant 复验；digest；PREVIEW wrap；classify 微 WO；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `RewindClaim` 四必填键与 `confirmRewind` 同形输入。架构 `classifyPath` 只认 `checkpoint/domain/`。不 import PREVIEW 产品。

## 3. 架构位置与调用链

```text
validateConfirmRewindInputV1({ proposalRef, expectedRevision, authorizationGrantRef, idempotencyKey })
→ 根四键
→ ExactRef rewind-proposal / authorization-grant
→ integer expectedRevision
→ identity idempotencyKey
→ freeze 或 REWIND_INPUT_INVALID
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`RewindClaim` 四键；001-PREVIEW ExactRef leftover；CTR-ITEM-16-003 `REWIND_INPUT_INVALID`。禁止发明 `REWIND_CONFIRM_INVALID`。禁止占用 `FX-ITEM-16-001`～`019`。禁止调用 PREVIEW / CREATE / 001-D 产品。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-16-checkpoint-rewind/contract.md
docs/items/ITEM-16-checkpoint-rewind/behavior.md
docs/items/ITEM-16-checkpoint-rewind/README.md
docs/items/ITEM-16-checkpoint-rewind/work-orders/WO-ITEM-16-001.md
docs/items/ITEM-16-checkpoint-rewind/work-orders/WO-ITEM-16-001-PREVIEW.md
docs/items/ITEM-16-checkpoint-rewind/work-orders/WO-ITEM-16-001-CONFIRM.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/checkpoint/domain/confirm-input.ts
packages/sdk/test/fixtures/item-16/confirm-input.v1.json
packages/sdk/test/item-16/p0/confirm-input.test.ts
```

禁止改 001-A～K / CREATE / PREVIEW 产品函数体。禁止占用 `FX-ITEM-16-001`～`019`。禁止把 16-001 / 20-001 / 22-001-A / 21-001-A / 31-001 / 29-001 / 23-001-A / 28-001 / 17-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。禁止 import `skill/domain` / `delivery/domain` / `subagent/domain`。禁止改 ITEM-17 文档或 `subagent/domain` 产品。

禁止键：`sessionRef` / `targetCheckpointRef` / `conflictPolicy` / `abortSignal` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` / `reason` / `operationRef`。

## 5. Contract

### CTR-ITEM-16-025

**Surface：** `packages/sdk/src/checkpoint/domain/confirm-input.ts#validateConfirmRewindInputV1`。无 public export。

**输入 / 输出：** closed 四键 → frozen 同四键。

**稳定错误：** `REWIND_INPUT_INVALID`。本切片不发 `REWIND_CONFIRM_INVALID` / `REWIND_PREVIEW_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-16-020`。001-PREVIEW 回归。不要冻 001 整页。

**版本：** `1`。persist / Host / leftover 钉 abortSignal / 独立 `{ proposalRef }` / 调用 PREVIEW / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。不 rewind。

## 7. 验收

`confirm-input.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-16-020",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | `proposalRef.kind="rewind-proposal"` + `authorizationGrantRef.kind="authorization-grant"` + `expectedRevision=1` + `idempotencyKey="rw.confirm.1"` → `ok` |
| `extra-abort` | 根含 `abortSignal` → `REWIND_INPUT_INVALID` |
| `extra-hash` | 根含 `fingerprint` → `REWIND_INPUT_INVALID` |
| `missing-proposal` | 无 `proposalRef` → `REWIND_INPUT_INVALID` |
| `missing-grant` | 无 `authorizationGrantRef` → `REWIND_INPUT_INVALID` |
| `wrong-kind` | `proposalRef.kind="checkpoint"` → `REWIND_INPUT_INVALID` |
| `extra-root` | 根含 `persist` → `REWIND_INPUT_INVALID` |
| `zero-revision` | `expectedRevision=0` → `REWIND_INPUT_INVALID` |

另证：源码不得含 `validatePreviewRewindInputV1` / `validateCreateCheckpointInputV1` / `classifyCheckpointReasonV1` / `persistCheckpointV1` / `persistRewindV1` / `new Date` / `REWIND_CONFIRM_INVALID` / `sha256Digest` / `from "../../host` / `skill/domain` / `delivery/domain` / `subagent/domain`。001-PREVIEW 回归仍绿。PREVIEW 合法五键对本刀非法。本刀合法四键对 PREVIEW 非法。`expectedRevision=-0` 与 `proposalRef.revision=-0` 在 focused TS 另证，不进 JSON。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-16/p0/confirm-input.test.ts packages/sdk/test/item-16/p0/preview-input.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/checkpoint/domain/confirm-input.ts packages/sdk/test/item-16/p0/confirm-input.test.ts
git diff --check -- packages/sdk/src/checkpoint/domain/confirm-input.ts packages/sdk/test/fixtures/item-16/confirm-input.v1.json packages/sdk/test/item-16/p0/confirm-input.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；不调 PREVIEW / CREATE / persist / digest；不发明 `REWIND_CONFIRM_INVALID`；不解 Host rewind
- [x] legal-min 合法；extra abort/hash/root；missing-proposal / missing-grant / wrong-kind / zero-revision 为 `REWIND_INPUT_INVALID`
- [x] 不改 PREVIEW / CREATE / 001-D 产品；16-001 / 20-001 / 22-001-A / 31-001 / 29-001 / 23-001-A / 17-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 persist / Host rewind / 独立 `{ proposalRef }` / 调用 PREVIEW / leftover 钉 expectedRevision 等于 proposalRef.revision / 把 16-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 16-001 / 20-001 / 22-001-A / 21-001-A / 31-001 / 29-001 / 23-001-A / 28-001 / 17-001 页首为 ready。
