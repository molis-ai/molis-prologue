# WO-ITEM-17-001-LEASE Worker lease receipt 核心信封 Domain（无 persist / 无 tag / 无 Renew）

> 本页是 ACT-ITEM-17-001 的 **001-LEASE** 唯一开工入口。实现者只读本页、CTR-ITEM-17-040、公共类型 `WorkerLeaseReceipt` 七必填键、已验收 [`001-A`](./WO-ITEM-17-001-A.md)。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ leaseRef, childRef, workerRef, fence, expiresAt, state, replayed }` → **必须抽出** `{ state }` 调用 001-A。**不是** 001-A 再包一层 state。**不是** 独立 `{ state }` wrap。**不是** 抽出 HANDLE。**不是** 抽出 CURSOR。**不是** leftover 钉 fingerprint digest。**不是** leftover 钉 `leaseMs`（属 Renew）。**不是** persist。**不是** classify 微 WO。**不得把 17-001 / 09-001 / 09-002 / 20-001 / 16-001 / 29-001 整页标 ready。** 不得改 LINK / FANOUT / BUDGET / SPAWN / CHAR / RESULT / COMMIT / HANDLE / TONE / SNAP / TIE / QUOTA / HOLD / CURSOR / A～G 产品函数体。不得占用 `FX-ITEM-17-001`～`033`。字母名是 **`LEASE`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-17` / `ACT-ITEM-17-001` 切片 `17-001-LEASE` / `CTR-ITEM-17-040` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 14/14 + 001-A 8/8；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `validateWorkerLeaseReceiptCoreV1`。**不覆盖** persist / tag / Renew / fingerprint digest / 001 整页 |
| 已完成前置 | `WO-ITEM-17-001-A` `done/accepted`。本刀必须调用 001-A。不得把 refs / fence / expiresAt / replayed 喂给 001-A。**禁止**调用 HANDLE / CURSOR / SPAWN / HOLD / QUOTA / TIE / SNAP / LINK / BUDGET |
| 直接后继 | leftover Worker renew command 信封已由 [`WO-ITEM-17-001-RENEW`](./WO-ITEM-17-001-RENEW.md) `done/accepted` 领取。leftover ControlReceipt 数组 / persist / fingerprint digest 仍开。001 整页仍 blocked。不得把 17-001 / 09-001 / 09-002 / 20-001 / 16-001 / 29-001 标 ready |
| 迁移分类 | `适配复用` 001-A + ExactRef leftover + identity leftover + 整数 leftover（含 0）+ boolean leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 七键 `{ leaseRef, childRef, workerRef, fence, expiresAt, state, replayed }` leftover | **closed**（本刀 leftover 钉） |
| `02` persist / kind / codec / fingerprint tag | **out of scope** |
| `03` Renew `leaseMs` / ControlReceipt 数组 / digest | **out of scope** |
| `04` 17-001 / 09-001 / 09-002 / 20-001 / 16-001 / 29-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **Worker lease receipt 核心信封 Domain** 半边。不把 001 标 ready。persist / digest 仍开。禁止独立 `{ state }` wrap。禁止整包喂 001-A。禁止发明 `SUBAGENT_LEASE_INVALID`。禁止 `new Date`。禁止抽出 HANDLE。禁止抽出 CURSOR。禁止 leftover 钉 fingerprint digest。禁止 leftover 钉 `leaseMs`。禁止缺 `fence` / `expiresAt` / `replayed` / 任一 ref 退回 001-A。

001-A 已收口 `{ state }`，FORBIDDEN 含 `fence` / `childRef` / `leaseMs`。公共类型七 leftover 必填键已写死；`leaseMs` extra（属 Renew）。本刀独立可观察：001-A 合法 `{ state }` 对本刀非法。本刀合法七键对 001-A 非法。HANDLE 合法五键对本刀非法。CURSOR 合法十键对本刀非法。

## 1. 功能与目标

给 Worker lease receipt 一条同步 Domain：closed 七键 → 抽出 `{ state }`，leftover 钉三枚 ExactRef、`fence`、`expiresAt`、`replayed`，冻结七键或稳定错误。不 persist，不算 digest，不解析 Date。

### 1.1 leftover 钉

根闭集恰好七键：`leaseRef`、`childRef`、`workerRef`、`fence`、`expiresAt`、`state`、`replayed`。

优先级：根信封 → 抽出 `{ state }` → leftover 钉三枚 ExactRef → leftover 钉 `fence` → leftover 钉 `expiresAt` identity → leftover 钉 `replayed` boolean。

- **必须**调用 `classifyWorkerLeaseStateV1`。只传 `{ state }`。001-A 错误原样返回。**禁止**把 refs / fence / expiresAt / replayed 喂给 001-A
- **禁止**把同一根对象整包喂给 001-A
- **禁止**独立闭集 `{ state }`（001-A 已验收）。**禁止**独立 HANDLE 五键 wrap（HANDLE 已验收）
- **禁止**调用 `validateSubagentHandleCoreV1` / `validateSubagentSnapshotCursorV1` / `validateSubagentSnapshotHoldV1` / `validateSubagentSnapshotQuotaV1` / `validateSubagentSnapshotTieV1` / `validateSubagentSnapshotCoreV1` / `prepareSubagentSpawnV1` / `validateParentLinkV1` / `validateSubagentBudgetV1`
- `leaseRef` leftover 钉 `ExactRef<"worker-lease">` 三键 `{ kind, id, revision }`：`kind==="worker-lease"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` 整数 `1..2147483647` 非 `-0`
- `childRef` leftover 钉 `ExactRef<"subagent-run">` 同形，`kind==="subagent-run"`
- `workerRef` leftover 钉 `ExactRef<"worker">` 同形，`kind==="worker"`
- 嵌套 ExactRef 读取走空 forbidden 集 `Object.freeze([])`，不得把根 FORBIDDEN 套到嵌套 `*.kind`
- `fence` leftover 钉整数 `0..2147483647` 非 `-0`。`Number.isInteger` 且 `Number.isSafeInteger`。字符串 `"0"` / `"1"` 非法。`0` 合法
- `expiresAt` leftover 钉 identity UTF-8 `1..256`，无 NUL / unpaired surrogate。不解 Date / ISO
- `replayed` leftover 钉 `typeof boolean`。`true` 与 `false` 均合法。`0` / `1` / `"true"` 非法
- extra-key including `leaseMs` / `reservedUsage` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` / `assignmentRef` / `eventCursor` → `SUBAGENT_ASSIGNMENT_INVALID`
- 001-A 合法 `{ state }` 缺六键 → 本刀 `SUBAGENT_ASSIGNMENT_INVALID`（001-A 会接受；本刀独立可观察）
- 本刀合法七键对 001-A 非法（001-A extra `fence` / `childRef`）
- HANDLE 合法五键出现在根 → 本刀 `SUBAGENT_ASSIGNMENT_INVALID`
- CURSOR 合法十键出现在根 → 本刀 `SUBAGENT_ASSIGNMENT_INVALID`
- 不发明 `SUBAGENT_LEASE_INVALID` / `SUBAGENT_HANDLE_INVALID` / `SUBAGENT_CURSOR_INVALID`。001-A 错误原样
- **禁止** leftover 钉 persist / Date / fingerprint digest / `leaseMs` / 数组界
- **禁止**调用 `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `skill/domain` / `delivery/domain` / `checkpoint/domain`

缺必填 → `SUBAGENT_ASSIGNMENT_INVALID`。

成功 `{ status:"ok", value:{ leaseRef, childRef, workerRef, fence, expiresAt, state, replayed } }`，其中 `state` 为 001-A frozen 成功值，其余 leftover frozen。成功值不得含 `leaseMs` / `fingerprint`。

### 1.2 非目标

persist；Renew；抽出 HANDLE；抽出 CURSOR；独立 `{ state }`；整包喂 001-A；缺 fence 退回 001-A；leftover 钉 digest；leftover 钉 `leaseMs`；001 整页。

## 2. 必要背景与系统边界

公共类型已写死七必填键。001-A FORBIDDEN 含 `fence` / `childRef`。架构 `classifyPath` 只认 `subagent/domain/`。不 import HANDLE / CURSOR 产品当根校验。

## 3. 架构位置与调用链

```text
validateWorkerLeaseReceiptCoreV1({ leaseRef, childRef, workerRef, fence, expiresAt, state, replayed })
→ 根七键
→ extract { state }
→ classifyWorkerLeaseStateV1
→ ExactRef lease/child/worker
→ integer fence 0..2147483647 非 -0
→ identity expiresAt
→ boolean replayed
→ freeze 001-A state + leftover 六键 或 SUBAGENT_ASSIGNMENT_INVALID / 001-A 原样码
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`WorkerLeaseReceipt`；001-A；CTR-ITEM-17 `SUBAGENT_ASSIGNMENT_INVALID`。禁止发明 `SUBAGENT_LEASE_INVALID`。禁止占用 `FX-ITEM-17-001`～`033`。禁止调用 HANDLE / CURSOR / SPAWN 产品。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-17-subagent-orchestration/contract.md
docs/items/ITEM-17-subagent-orchestration/behavior.md
docs/items/ITEM-17-subagent-orchestration/README.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001-A.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001-LEASE.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/subagent/domain/lease-receipt.ts
packages/sdk/test/fixtures/item-17/lease-receipt.v1.json
packages/sdk/test/item-17/p0/lease-receipt.test.ts
```

禁止改 LINK / FANOUT / BUDGET / SPAWN / CHAR / RESULT / COMMIT / HANDLE / TONE / SNAP / TIE / QUOTA / HOLD / CURSOR / A～G 产品函数体。禁止占用 `FX-ITEM-17-001`～`033`。禁止把 17-001 / 09-001 / 09-002 / 20-001 / 16-001 / 29-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 ready 一句。禁止 import `skill/domain` / `delivery/domain` / `checkpoint/domain`。禁止改 ITEM-29 文档或 `delivery/domain` 产品。

禁止键：`leaseMs` / `reservedUsage` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` / `assignmentRef` / `eventCursor`。

## 5. Contract

### CTR-ITEM-17-040

**Surface：** `packages/sdk/src/subagent/domain/lease-receipt.ts#validateWorkerLeaseReceiptCoreV1`。无 public export。

**输入 / 输出：** closed 七键 → frozen `{ leaseRef, childRef, workerRef, fence, expiresAt, state, replayed }`。`state` 为 001-A frozen 成功值。

**稳定错误：** `SUBAGENT_ASSIGNMENT_INVALID` 及 001-A 原样码。本切片不发 `SUBAGENT_LEASE_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-17-034`。001-A 回归。不要冻 001 整页。

**版本：** `1`。persist / tag / leftover 钉 digest / leftover 钉 `leaseMs` / 独立 `{ state }` / 整包喂 001-A / 缺 fence 退回 001-A / 抽出 HANDLE/CURSOR / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。不解析 Date。

## 7. 验收

`lease-receipt.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-17-034",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | 七键 + `leaseRef.kind="worker-lease"` `id="lease.1"` `fence=0` `state="active"` `replayed=false` → `ok` |
| `extra-hash` | 根含 `fingerprint` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `extra-ms` | 根含 `leaseMs` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `missing-fence` | 无 `fence` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `missing-state` | 无 `state` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `wrong-kind` | `leaseRef.kind="session"` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `extra-root` | 根含 `persist` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `extra-usage` | 根含 `reservedUsage` → `SUBAGENT_ASSIGNMENT_INVALID` |

另证：源码必须含 `classifyWorkerLeaseStateV1`。源码不得含 `validateSubagentHandleCoreV1` / `validateSubagentSnapshotCursorV1` / `validateSubagentSnapshotHoldV1` / `validateSubagentSnapshotQuotaV1` / `validateSubagentSnapshotCoreV1` / `SUBAGENT_LEASE_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `skill/domain` / `delivery/domain` / `checkpoint/domain`。001-A 回归仍绿。001-A 合法 `{ state }` 对本刀非法。本刀合法七键对 001-A 非法。HANDLE 合法五键对本刀非法。`fence=-0` 在 focused TS 另证，不进 JSON。`fence=1` 另证合法。`replayed=true` 另证合法。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-17/p0/lease-receipt.test.ts packages/sdk/test/item-17/p0/lease-state.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/subagent/domain/lease-receipt.ts packages/sdk/test/item-17/p0/lease-receipt.test.ts
git diff --check -- packages/sdk/src/subagent/domain/lease-receipt.ts packages/sdk/test/fixtures/item-17/lease-receipt.v1.json packages/sdk/test/item-17/p0/lease-receipt.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 001-A；抽出 `{ state }`，不整包喂；不 persist / digest / Date；不发明 `SUBAGENT_LEASE_INVALID`；缺 fence 不得退回 001-A；不调用 HANDLE / CURSOR / SPAWN；`0` 合法
- [x] legal-min 合法；extra hash/ms/root/usage；missing-fence / missing-state / wrong-kind 为 `SUBAGENT_ASSIGNMENT_INVALID`
- [x] 不改 001-A / HANDLE / CURSOR 产品；17-001 / 09-001 / 20-001 / 16-001 / 29-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 persist / leftover 钉 digest / leftover 钉 `leaseMs` / 独立 `{ state }` / 整包喂 001-A / 缺 fence 退回 001-A / 抽出 HANDLE 或 CURSOR / 把 17-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 17-001 / 09-001 / 09-002 / 20-001 / 16-001 / 29-001 页首为 ready。
