# WO-ITEM-16-001-CREATE Checkpoint create 输入信封 Domain（无 persist / 无 Host / 无 digest）

> 本页是 ACT-ITEM-16-001 的 **001-CREATE** 唯一开工入口。实现者只读本页、CTR-ITEM-16-023、公共类型 `CreateCheckpointInput` 的六必填键、已验收 [`001-D`](./WO-ITEM-16-001-D.md)。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ sessionRef, operationRef, rootRef, reason, expectedSessionRevision, idempotencyKey }` → **必须抽出** `{ reason }` 调用 001-D。**不是** 001-D 再包一层 reason。**不是** 独立 `{ reason }` wrap。**不是** targetRefs Opaque 数组。**不是** persist-intent。**不是** Host snapshot。**不是** classify 微 WO。**不得把 16-001 / 20-001 / 22-001-A / 21-001-A / 31-001 / 29-001 / 23-001-A / 28-001 整页标 ready。** 不得改 001-A～K 产品函数体。不得占用 `FX-ITEM-16-001`～`017`。字母名是 **`CREATE`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-16` / `ACT-ITEM-16-001` 切片 `16-001-CREATE` / `CTR-ITEM-16-023` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + 001-D 8/8；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Domain `validateCreateCheckpointInputV1`。**不覆盖** targetRefs / persist / Host snapshot / rewind / digest / 001 整页 |
| 已完成前置 | `WO-ITEM-16-001-D` `done/accepted`。本刀必须调用 001-D。不得把 refs / revision / key 喂给 001-D。**禁止**调用 001-E～K |
| 直接后继 | leftover rewind preview 输入信封已由 [`WO-ITEM-16-001-PREVIEW`](./WO-ITEM-16-001-PREVIEW.md) 领取。leftover Checkpoint snapshot 核心信封已由 [`WO-ITEM-16-001-SNAP`](./WO-ITEM-16-001-SNAP.md) 领取。leftover targetRefs Opaque 数组 / persist-intent / disk capture / list 仍开。001 整页仍 blocked。不得把 16-001 / 20-001 / 22-001-A / 21-001-A / 31-001 / 29-001 / 23-001-A / 28-001 标 ready |
| 迁移分类 | `适配复用` 001-D + ExactRef leftover + revision leftover + identity leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 六键 `{ sessionRef, operationRef, rootRef, reason, expectedSessionRevision, idempotencyKey }` + ExactRef leftover | **closed**（本刀 leftover 钉） |
| `02` targetRefs Opaque 数组 / persist / Host | **out of scope** |
| `03` rewind / digest / disk capture | **out of scope** |
| `04` 16-001 / 20-001 / 22-001-A / 31-001 / 29-001 / 23-001-A 整页 | **out of scope** |

本页关闭 001 leftover 的 **create 输入信封 Domain** 半边。不把 001 标 ready。targetRefs / persist / Host 仍开。禁止独立 `{ reason }` wrap。禁止整包喂 001-D。禁止发明 `CHECKPOINT_CREATE_INVALID`。禁止调用 persist / Host。

001-D 已收口 `{ reason }`，把 sessionRef / operationRef / rootRef / expectedSessionRevision / idempotencyKey / targetRefs 当 extra。公共类型六必填键已写死；`targetRefs` extra。本刀独立可观察：001-D 合法 `{ reason }` 对本刀非法。本刀合法六键对 001-D 非法。

## 1. 功能与目标

给 create checkpoint 一条同步 Domain：closed `{ sessionRef, operationRef, rootRef, reason, expectedSessionRevision, idempotencyKey }` → 冻结六键信封或稳定错误。不 persist，不 Host，不算 digest。

### 1.1 leftover 钉

根闭集恰好六键：`sessionRef`、`operationRef`、`rootRef`、`reason`、`expectedSessionRevision`、`idempotencyKey`。

优先级：根信封 → 抽出 `{ reason }` → `classifyCheckpointReasonV1` → leftover 钉三枚 ExactRef → leftover 钉 `expectedSessionRevision` 正整数 → leftover 钉 `idempotencyKey` identity。

- **必须**调用 `classifyCheckpointReasonV1`。只传 `{ reason }`。001-D 错误原样返回。**禁止**把 refs / revision / key 喂给 001-D
- **禁止**把同一根对象整包喂给 001-D。这不是薄 concat
- **禁止**独立闭集 `{ reason }`（001-D 已验收）
- `sessionRef` leftover 钉 `ExactRef<"session">` 三键 `{ kind, id, revision }`：`kind==="session"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` 整数 `1..2147483647` 非 `-0`
- `operationRef` leftover 钉 `ExactRef<"operation">` 同形，`kind==="operation"`
- `rootRef` leftover 钉 `ExactRef<"authorized-root">` 同形，`kind==="authorized-root"`
- 嵌套 ExactRef 读取走空 forbidden 集 `Object.freeze([])`，不得把根 FORBIDDEN 套到嵌套 `*.kind`
- `expectedSessionRevision` leftover 钉整数 `1..2147483647` 非 `-0`。字符串 `"1"` 非法。`0` 非法
- `idempotencyKey` leftover 钉 identity：非空 string，UTF-8 `1..256`，无 NUL，无 unpaired surrogate。**不**发明 ExactRef 正则
- extra-key including `targetRefs` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `CHECKPOINT_INPUT_INVALID`
- 001-D 合法 `{ reason }` 缺五键 → 本刀 `CHECKPOINT_INPUT_INVALID`（001-D 会接受；本刀独立可观察）
- 本刀合法六键对 001-D 非法（001-D extra sessionRef 等）
- 不发明 `CHECKPOINT_CREATE_INVALID` / `CHECKPOINT_REF_INVALID`
- **禁止** leftover 钉 targetRefs 数组长度 / Opaque path / fingerprint digest
- **禁止**调用 `persistCheckpointV1` / 001-E～K 产品 / `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `skill/domain` / `delivery/domain` / `artifact/domain` / `ui-control/domain`

缺必填 → `CHECKPOINT_INPUT_INVALID`。

成功 `{ status:"ok", value:{ sessionRef, operationRef, rootRef, reason, expectedSessionRevision, idempotencyKey } }`，递归 freeze。`reason` 用 001-D frozen value。成功值不得含 `targetRefs`。

### 1.2 非目标

targetRefs；persist；Host snapshot；rewind；digest；独立 `{ reason }`；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `CreateCheckpointInput` 六必填键。`targetRefs` extra。架构 `classifyPath` 只认 `checkpoint/domain/`。不 import persist / Host 产品。不发明 persist tag。

## 3. 架构位置与调用链

```text
validateCreateCheckpointInputV1({ sessionRef, operationRef, rootRef, reason, expectedSessionRevision, idempotencyKey })
→ 根六键
→ classifyCheckpointReasonV1({ reason })
→ ExactRef session / operation / authorized-root
→ integer expectedSessionRevision
→ identity idempotencyKey
→ freeze 或 CHECKPOINT_INPUT_INVALID
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`CreateCheckpointInput` 六键；001-D reason leftover；20-001-INLINE / 31-001-COMMIT ExactRef leftover；CTR-ITEM-16-001 `CHECKPOINT_INPUT_INVALID`。禁止发明 `CHECKPOINT_CREATE_INVALID`。禁止占用 `FX-ITEM-16-001`～`017`。禁止调用 001-E～K 产品。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-16-checkpoint-rewind/contract.md
docs/items/ITEM-16-checkpoint-rewind/behavior.md
docs/items/ITEM-16-checkpoint-rewind/README.md
docs/items/ITEM-16-checkpoint-rewind/work-orders/WO-ITEM-16-001.md
docs/items/ITEM-16-checkpoint-rewind/work-orders/WO-ITEM-16-001-D.md
docs/items/ITEM-16-checkpoint-rewind/work-orders/WO-ITEM-16-001-CREATE.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/checkpoint/domain/create-input.ts
packages/sdk/test/fixtures/item-16/create-input.v1.json
packages/sdk/test/item-16/p0/create-input.test.ts
```

禁止改 001-A～K 产品函数体。禁止占用 `FX-ITEM-16-001`～`017`。禁止把 16-001 / 20-001 / 22-001-A / 21-001-A / 31-001 / 29-001 / 23-001-A / 28-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。禁止 import `skill/domain` / `delivery/domain` / `artifact/domain` / `ui-control/domain`。禁止改 ITEM-29 文档或 `delivery/domain` 产品。

禁止键：`targetRefs` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-16-023

**Surface：** `packages/sdk/src/checkpoint/domain/create-input.ts#validateCreateCheckpointInputV1`。无 public export。

**输入 / 输出：** closed 六键 → frozen 同六键。`reason` 为 001-D frozen value。

**稳定错误：** `CHECKPOINT_INPUT_INVALID` 及 001-D 原样码。本切片不发 `CHECKPOINT_CREATE_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-16-018`。001-D 回归。不要冻 001 整页。

**版本：** `1`。persist / Host / leftover 钉 targetRefs / 独立 `{ reason }` / 整包喂 001-D / 调用 001-E / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。不 snapshot。

## 7. 验收

`create-input.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-16-018",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | `sessionRef.kind="session"` + `operationRef.kind="operation"` + `rootRef.kind="authorized-root"` + `reason="manual"` + `expectedSessionRevision=1` + `idempotencyKey="ckpt.1"` → `ok` |
| `extra-targets` | 根含 `targetRefs` → `CHECKPOINT_INPUT_INVALID` |
| `extra-hash` | 根含 `fingerprint` → `CHECKPOINT_INPUT_INVALID` |
| `missing-reason` | 无 `reason` → `CHECKPOINT_INPUT_INVALID` |
| `missing-session` | 无 `sessionRef` → `CHECKPOINT_INPUT_INVALID` |
| `wrong-kind` | `sessionRef.kind="delivery"` → `CHECKPOINT_INPUT_INVALID` |
| `extra-root` | 根含 `persist` → `CHECKPOINT_INPUT_INVALID` |
| `zero-revision` | `expectedSessionRevision=0` → `CHECKPOINT_INPUT_INVALID` |

另证：源码含 `classifyCheckpointReasonV1` 调用；不得含 `persistCheckpointV1` / `validateCreateCheckpointInputV1` 以外的 001-E～K 产品函数名 / `new Date` / `CHECKPOINT_CREATE_INVALID` / `sha256Digest` / `from "../../host` / `skill/domain` / `delivery/domain`。001-D 回归仍绿。001-D 合法 `{ reason }` 对本刀非法。本刀合法六键对 001-D 非法。`expectedSessionRevision=-0` 在 focused TS 另证，不进 JSON。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-16/p0/create-input.test.ts packages/sdk/test/item-16/p0/reason.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/checkpoint/domain/create-input.ts packages/sdk/test/item-16/p0/create-input.test.ts
git diff --check -- packages/sdk/src/checkpoint/domain/create-input.ts packages/sdk/test/fixtures/item-16/create-input.v1.json packages/sdk/test/item-16/p0/create-input.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 001-D；抽出 `{ reason }`，不整包喂；不 persist / Host / digest；不发明 `CHECKPOINT_CREATE_INVALID`；不解 targetRefs
- [x] legal-min 合法；extra targets/hash/root；missing-reason / missing-session / wrong-kind / zero-revision 为 `CHECKPOINT_INPUT_INVALID`
- [x] 不改 001-D / 001-E～K 产品；16-001 / 20-001 / 22-001-A / 31-001 / 29-001 / 23-001-A 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 persist / Host snapshot / leftover 钉 targetRefs / 独立 `{ reason }` / 整包喂 001-D / 把 16-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 16-001 / 20-001 / 22-001-A / 21-001-A / 31-001 / 29-001 / 23-001-A / 28-001 页首为 ready。
