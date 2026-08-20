# WO-ITEM-16-001-PREVIEW Rewind preview 输入信封 Domain（无 persist / 无 Host / 无 digest）

> 本页是 ACT-ITEM-16-001 的 **001-PREVIEW** 唯一开工入口。实现者只读本页、CTR-ITEM-16-024、公共类型 `PreviewRewindInput` 的五必填键、已验收 [`001-CREATE`](./WO-ITEM-16-001-CREATE.md) ExactRef+revision+identity leftover。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ sessionRef, targetCheckpointRef, expectedSessionRevision, conflictPolicy, idempotencyKey }` → leftover 钉两枚 ExactRef + revision + 字面 `"fail"` + identity。**不是** CREATE 再包一层 reason。**不是** 独立 `{ sessionRef }` wrap。**不是** classify 微 WO。**不是** persist。**不是** Host rewind。**不得把 16-001 / 20-001 / 22-001-A / 21-001-A / 31-001 / 29-001 / 23-001-A / 28-001 整页标 ready。** 不得改 001-A～K / CREATE 产品函数体。不得占用 `FX-ITEM-16-001`～`018`。字母名是 **`PREVIEW`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-16` / `ACT-ITEM-16-001` 切片 `16-001-PREVIEW` / `CTR-ITEM-16-024` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + CREATE 12/12；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `validatePreviewRewindInputV1`。**不覆盖** persist / Host rewind / confirm grant / digest / 001 整页 |
| 已完成前置 | `WO-ITEM-16-001-CREATE` `done/accepted`。本刀 **禁止** 调用 CREATE / 001-D / 001-E～K（preview 无 reason / operationRef） |
| 直接后继 | leftover rewind confirm 输入信封已由 [`WO-ITEM-16-001-CONFIRM`](./WO-ITEM-16-001-CONFIRM.md) 领取。leftover Rewind proposal 核心信封已由 [`WO-ITEM-16-001-PROPOSAL`](./WO-ITEM-16-001-PROPOSAL.md) 领取。leftover persist / Host / disk capture / list 仍开。001 整页仍 blocked。不得把 16-001 / 20-001 / 22-001-A / 21-001-A / 31-001 / 29-001 / 23-001-A / 28-001 标 ready |
| 迁移分类 | `适配复用` CREATE ExactRef leftover + revision leftover + identity leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 五键 `{ sessionRef, targetCheckpointRef, expectedSessionRevision, conflictPolicy, idempotencyKey }` + ExactRef leftover | **closed**（本刀 leftover 钉） |
| `02` persist / Host rewind / confirm grant | **out of scope** |
| `03` digest / disk capture / list | **out of scope** |
| `04` 16-001 / 20-001 / 22-001-A / 31-001 / 29-001 / 23-001-A 整页 | **out of scope** |

本页关闭 001 leftover 的 **rewind preview 输入信封 Domain** 半边。不把 001 标 ready。persist / Host 仍开。禁止独立 `{ sessionRef }` wrap。禁止另建 `classifyConflictPolicyV1`。禁止发明 `REWIND_PREVIEW_INVALID`。禁止调用 CREATE。

CREATE 已收口六键，把 `targetCheckpointRef` / `conflictPolicy` 当 extra。公共类型 `PreviewRewindInput` 五必填键已写死。本刀独立可观察：CREATE 合法六键对本刀非法。本刀合法五键对 CREATE 非法。001-D 合法 `{ reason }` 对本刀非法。

## 1. 功能与目标

给 rewind preview 一条同步 Domain：closed `{ sessionRef, targetCheckpointRef, expectedSessionRevision, conflictPolicy, idempotencyKey }` → 冻结五键信封或稳定错误。不 persist，不 Host，不算 digest。

### 1.1 leftover 钉

根闭集恰好五键：`sessionRef`、`targetCheckpointRef`、`expectedSessionRevision`、`conflictPolicy`、`idempotencyKey`。

优先级：根信封 → leftover 钉两枚 ExactRef → leftover 钉 `expectedSessionRevision` 正整数 → leftover 钉 `conflictPolicy` 字面 `"fail"` → leftover 钉 `idempotencyKey` identity。

- **禁止**调用 `validateCreateCheckpointInputV1` / `classifyCheckpointReasonV1` / `persistCheckpointV1` / `persistRewindV1`
- **禁止**独立闭集 `{ sessionRef }`（ExactRef wrap 过薄）
- **禁止**另建 `classifyConflictPolicyV1`（信封内钉单字面即可）
- `sessionRef` leftover 钉 `ExactRef<"session">` 三键 `{ kind, id, revision }`：`kind==="session"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` 整数 `1..2147483647` 非 `-0`
- `targetCheckpointRef` leftover 钉 `ExactRef<"checkpoint">` 同形，`kind==="checkpoint"`
- 嵌套 ExactRef 读取走空 forbidden 集 `Object.freeze([])`，不得把根 FORBIDDEN 套到嵌套 `*.kind`
- `expectedSessionRevision` leftover 钉整数 `1..2147483647` 非 `-0`。字符串 `"1"` 非法。`0` 非法
- `conflictPolicy` leftover 钉字面 `"fail"`。`force` / 未知字面非法
- `idempotencyKey` leftover 钉 identity：非空 string，UTF-8 `1..256`，无 NUL，无 unpaired surrogate。**不**发明 ExactRef 正则
- extra-key including `operationRef` / `rootRef` / `reason` / `targetRefs` / `abortSignal` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `REWIND_INPUT_INVALID`
- CREATE 合法六键出现在根 → 本刀 `REWIND_INPUT_INVALID`
- 本刀合法五键对 CREATE 非法（CREATE extra `targetCheckpointRef`）
- 不发明 `REWIND_PREVIEW_INVALID` / `CHECKPOINT_PREVIEW_INVALID`
- **禁止** leftover 钉 fingerprint digest、Host rewind、confirm grant
- **禁止**调用 `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `skill/domain` / `delivery/domain` / `artifact/domain` / `ui-control/domain`

缺必填 → `REWIND_INPUT_INVALID`。

成功 `{ status:"ok", value:{ sessionRef, targetCheckpointRef, expectedSessionRevision, conflictPolicy, idempotencyKey } }`，递归 freeze。成功值不得含 `operationRef` / `reason`。

### 1.2 非目标

persist；Host rewind；confirm grant；digest；CREATE wrap；classify 微 WO；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `PreviewRewindInput` 五必填键。P0 `conflictPolicy` 固定 `"fail"`。架构 `classifyPath` 只认 `checkpoint/domain/`。不 import CREATE 产品。

## 3. 架构位置与调用链

```text
validatePreviewRewindInputV1({ sessionRef, targetCheckpointRef, expectedSessionRevision, conflictPolicy, idempotencyKey })
→ 根五键
→ ExactRef session / checkpoint
→ integer expectedSessionRevision
→ conflictPolicy === "fail"
→ identity idempotencyKey
→ freeze 或 REWIND_INPUT_INVALID
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`PreviewRewindInput` 五键；001-CREATE ExactRef leftover；CTR-ITEM-16-003 `REWIND_INPUT_INVALID`。禁止发明 `REWIND_PREVIEW_INVALID`。禁止占用 `FX-ITEM-16-001`～`018`。禁止调用 CREATE / 001-D / 001-E～K 产品。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-16-checkpoint-rewind/contract.md
docs/items/ITEM-16-checkpoint-rewind/behavior.md
docs/items/ITEM-16-checkpoint-rewind/README.md
docs/items/ITEM-16-checkpoint-rewind/work-orders/WO-ITEM-16-001.md
docs/items/ITEM-16-checkpoint-rewind/work-orders/WO-ITEM-16-001-CREATE.md
docs/items/ITEM-16-checkpoint-rewind/work-orders/WO-ITEM-16-001-PREVIEW.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/checkpoint/domain/preview-input.ts
packages/sdk/test/fixtures/item-16/preview-input.v1.json
packages/sdk/test/item-16/p0/preview-input.test.ts
```

禁止改 001-A～K / CREATE 产品函数体。禁止占用 `FX-ITEM-16-001`～`018`。禁止把 16-001 / 20-001 / 22-001-A / 21-001-A / 31-001 / 29-001 / 23-001-A / 28-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。禁止 import `skill/domain` / `delivery/domain` / `artifact/domain` / `ui-control/domain`。禁止改 ITEM-29 文档或 `delivery/domain` 产品。

禁止键：`operationRef` / `rootRef` / `reason` / `targetRefs` / `abortSignal` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-16-024

**Surface：** `packages/sdk/src/checkpoint/domain/preview-input.ts#validatePreviewRewindInputV1`。无 public export。

**输入 / 输出：** closed 五键 → frozen 同五键。

**稳定错误：** `REWIND_INPUT_INVALID`。本切片不发 `REWIND_PREVIEW_INVALID` / `CHECKPOINT_PREVIEW_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-16-019`。001-CREATE 回归。不要冻 001 整页。

**版本：** `1`。persist / Host / leftover 钉 force / 独立 `{ sessionRef }` / 调用 CREATE / 另建 classify / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。不 rewind。

## 7. 验收

`preview-input.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-16-019",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | `sessionRef.kind="session"` + `targetCheckpointRef.kind="checkpoint"` + `conflictPolicy="fail"` + `expectedSessionRevision=1` + `idempotencyKey="rw.1"` → `ok` |
| `extra-reason` | 根含 `reason` → `REWIND_INPUT_INVALID` |
| `extra-hash` | 根含 `fingerprint` → `REWIND_INPUT_INVALID` |
| `missing-target` | 无 `targetCheckpointRef` → `REWIND_INPUT_INVALID` |
| `force-policy` | `conflictPolicy="force"` → `REWIND_INPUT_INVALID` |
| `wrong-kind` | `sessionRef.kind="delivery"` → `REWIND_INPUT_INVALID` |
| `extra-root` | 根含 `persist` → `REWIND_INPUT_INVALID` |
| `zero-revision` | `expectedSessionRevision=0` → `REWIND_INPUT_INVALID` |

另证：源码不得含 `validateCreateCheckpointInputV1` / `classifyCheckpointReasonV1` / `persistCheckpointV1` / `persistRewindV1` / `new Date` / `REWIND_PREVIEW_INVALID` / `sha256Digest` / `from "../../host` / `skill/domain` / `delivery/domain`。001-CREATE 回归仍绿。CREATE 合法六键对本刀非法。本刀合法五键对 CREATE 非法。`expectedSessionRevision=-0` 在 focused TS 另证，不进 JSON。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-16/p0/preview-input.test.ts packages/sdk/test/item-16/p0/create-input.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/checkpoint/domain/preview-input.ts packages/sdk/test/item-16/p0/preview-input.test.ts
git diff --check -- packages/sdk/src/checkpoint/domain/preview-input.ts packages/sdk/test/fixtures/item-16/preview-input.v1.json packages/sdk/test/item-16/p0/preview-input.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；不调 CREATE / 001-D / persist / digest；不发明 `REWIND_PREVIEW_INVALID`；不解 Host rewind
- [x] legal-min 合法；extra reason/hash/root；missing-target / force-policy / wrong-kind / zero-revision 为 `REWIND_INPUT_INVALID`
- [x] 不改 CREATE / 001-D / 001-E～K 产品；16-001 / 20-001 / 22-001-A / 31-001 / 29-001 / 23-001-A 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 persist / Host rewind / leftover 钉 force / 独立 `{ sessionRef }` / 调用 CREATE / 另建 classify / 把 16-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 16-001 / 20-001 / 22-001-A / 21-001-A / 31-001 / 29-001 / 23-001-A / 28-001 页首为 ready。
