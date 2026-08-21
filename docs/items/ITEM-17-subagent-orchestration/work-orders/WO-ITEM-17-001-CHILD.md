# WO-ITEM-17-001-CHILD Worker release terminalChildRevision 信封 Domain（无 persist / 无 RENEW / 无 Date）

> 本页是 ACT-ITEM-17-001 的 **001-CHILD** 唯一开工入口。实现者只读本页、CTR-ITEM-17-043、公共类型 `WorkerReleaseCommand` 的 RELEASE 三键 + `terminalChildRevision`、已验收 [`001-RELEASE`](./WO-ITEM-17-001-RELEASE.md)。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ leaseRef, fence, idempotencyKey, terminalChildRevision }` → **必须抽出** RELEASE 三键。**不是** RELEASE 再包一层 fence。**不是** 独立 `{ terminalChildRevision }` wrap。**不是** 抽出 RENEW。**不是** 抽出 LEASE。**不是** leftover 钉 fingerprint digest。**不是** persist。**不是** classify 微 WO。**不得把 17-001 / 09-001 / 09-002 / 20-001 / 16-001 / 29-001 整页标 ready。** 不得改 LINK / FANOUT / BUDGET / SPAWN / CHAR / RESULT / COMMIT / HANDLE / TONE / SNAP / TIE / QUOTA / HOLD / CURSOR / LEASE / RENEW / RELEASE / A～G 产品函数体。不得占用 `FX-ITEM-17-001`～`036`。字母名是 **`CHILD`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-17` / `ACT-ITEM-17-001` 切片 `17-001-CHILD` / `CTR-ITEM-17-043` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 13/13 + RELEASE 13/13；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `validateWorkerReleaseChildV1`。**不覆盖** persist / tag / RENEW 抽出 / leftover 钉 digest / 001 整页 |
| 已完成前置 | `WO-ITEM-17-001-RELEASE` `done/accepted`。本刀必须调用 RELEASE。不得把 `terminalChildRevision` 喂给 RELEASE。**禁止**调用 RENEW / LEASE / 001-A / HANDLE / CURSOR / SPAWN |
| 直接后继 | leftover Worker claim 信封已由 [`WO-ITEM-17-001-CLAIM`](./WO-ITEM-17-001-CLAIM.md) `done/accepted` 领取。leftover ControlReceipt 数组 / persist / fingerprint digest 仍开。001 整页仍 blocked。不得把 17-001 / 09-001 / 09-002 / 20-001 / 16-001 / 29-001 标 ready |
| 迁移分类 | `适配复用` 001-RELEASE + 整数 leftover（revision `1..`）；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 四键 `{ leaseRef, fence, idempotencyKey, terminalChildRevision }` leftover | **closed**（本刀 leftover 钉） |
| `02` persist / kind / codec / fingerprint tag | **out of scope** |
| `03` WorkerClaim / ControlReceipt 数组 / digest | **out of scope** |
| `04` 17-001 / 09-001 / 09-002 / 20-001 / 16-001 / 29-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **Worker release terminalChildRevision 信封 Domain** 半边。不把 001 标 ready。persist / digest 仍开。禁止独立 `{ terminalChildRevision }` wrap。禁止整包喂 RELEASE。禁止抽出 RENEW。禁止抽出 LEASE。禁止发明 `SUBAGENT_CHILD_INVALID`。禁止 `new Date`。禁止 leftover 钉 fingerprint digest。禁止缺 `terminalChildRevision` 退回 RELEASE。禁止抽出 RENEW 的 `leaseMs`。

RELEASE 已收口三必填键，`terminalChildRevision` extra。公共类型该键可选；本刀 leftover 钉为新信封必填。本刀独立可观察：RELEASE 合法三键对本刀非法。本刀合法四键对 RELEASE 非法。RENEW 合法四键对本刀非法。LEASE 合法七键对本刀非法。001-A 合法 `{ state }` 对本刀非法。缺 `terminalChildRevision` 不得退回 RELEASE。

## 1. 功能与目标

给 Worker release 一条带 terminal child revision 的同步 Domain：closed 四键 → 抽出 RELEASE 三键，leftover 钉 `terminalChildRevision`，冻结四键或稳定错误。不 persist，不算 digest，不解析 Date。

### 1.1 leftover 钉

根闭集恰好四键：`leaseRef`、`fence`、`idempotencyKey`、`terminalChildRevision`。

优先级：根信封 → 抽出 RELEASE 三键 → leftover 钉 `terminalChildRevision`。

- **必须**抽出 `{ leaseRef, fence, idempotencyKey }` 调用 `validateWorkerReleaseCommandV1`。不得把 `terminalChildRevision` 放进该对象。不得整包喂 RELEASE
- **禁止**调用 `validateWorkerRenewCommandV1` / `validateWorkerLeaseReceiptCoreV1` / `classifyWorkerLeaseStateV1` / `validateSubagentHandleCoreV1` / `validateSubagentSnapshotCursorV1` / `prepareSubagentSpawnV1`
- `terminalChildRevision` leftover 钉整数 `1..2147483647` 非 `-0`。`0` 非法。字符串 `"1"` 非法。它是 child revision，不是计数（含 0）
- extra-key including `leaseMs` / `state` / `childRef` / `workerRef` / `expiresAt` / `replayed` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `SUBAGENT_ASSIGNMENT_INVALID`
- RELEASE 合法三键出现在根 → 本刀 `SUBAGENT_ASSIGNMENT_INVALID`
- RENEW 合法四键出现在根 → 本刀 `SUBAGENT_ASSIGNMENT_INVALID`
- LEASE 合法七键出现在根 → 本刀 `SUBAGENT_ASSIGNMENT_INVALID`
- 001-A 合法 `{ state }` 出现在根 → 本刀 `SUBAGENT_ASSIGNMENT_INVALID`
- 不发明 `SUBAGENT_CHILD_INVALID` / `SUBAGENT_RELEASE_INVALID` / `SUBAGENT_RENEW_INVALID`
- **禁止** leftover 钉 persist / Date / fingerprint digest
- **禁止**调用 `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `skill/domain` / `delivery/domain` / `checkpoint/domain`
- RELEASE 原样错误码透传（`SUBAGENT_ASSIGNMENT_INVALID`）

缺必填 → `SUBAGENT_ASSIGNMENT_INVALID`。

成功 `{ status:"ok", value:{ leaseRef, fence, idempotencyKey, terminalChildRevision } }`。前三键为 RELEASE frozen 成功值。成功值不得含 `leaseMs`。

### 1.2 非目标

persist；抽出 RENEW；抽出 LEASE；独立 `{ terminalChildRevision }`；leftover 钉 digest；WorkerClaim；001 整页。

## 2. 必要背景与系统边界

公共类型 `terminalChildRevision?` 可选。本刀 leftover 钉为新信封必填，缺省不得退回 RELEASE。架构 `classifyPath` 只认 `subagent/domain/`。抽出 RENEW 会把 `leaseMs` 绑成必填，对公共类型不诚实。

## 3. 架构位置与调用链

```text
validateWorkerReleaseChildV1({ leaseRef, fence, idempotencyKey, terminalChildRevision })
→ 根四键
→ 抽出 RELEASE 三键（不含 terminalChildRevision）
→ leftover 钉 terminalChildRevision 1..2147483647 非 -0
→ freeze 四键 或 SUBAGENT_ASSIGNMENT_INVALID
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`WorkerReleaseCommand`；001-RELEASE；CTR-ITEM-17 `SUBAGENT_ASSIGNMENT_INVALID`。禁止发明 `SUBAGENT_CHILD_INVALID`。禁止占用 `FX-ITEM-17-001`～`036`。禁止调用 RENEW / LEASE / 001-A 产品。必须调用 RELEASE。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-17-subagent-orchestration/contract.md
docs/items/ITEM-17-subagent-orchestration/behavior.md
docs/items/ITEM-17-subagent-orchestration/README.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001-RELEASE.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001-CHILD.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/subagent/domain/lease-release-child.ts
packages/sdk/test/fixtures/item-17/lease-release-child.v1.json
packages/sdk/test/item-17/p0/lease-release-child.test.ts
```

禁止改 LINK / FANOUT / BUDGET / SPAWN / CHAR / RESULT / COMMIT / HANDLE / TONE / SNAP / TIE / QUOTA / HOLD / CURSOR / LEASE / RENEW / RELEASE / A～G 产品函数体。禁止占用 `FX-ITEM-17-001`～`036`。禁止把 17-001 / 09-001 / 09-002 / 20-001 / 16-001 / 29-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 ready 一句。禁止 import `skill/domain` / `delivery/domain` / `checkpoint/domain`。禁止改 ITEM-29 文档或 `delivery/domain` 产品。

禁止键：`leaseMs` / `state` / `childRef` / `workerRef` / `expiresAt` / `replayed` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-17-043

**Surface：** `packages/sdk/src/subagent/domain/lease-release-child.ts#validateWorkerReleaseChildV1`。无 public export。

**输入 / 输出：** closed 四键 → frozen RELEASE 三键 + `terminalChildRevision`。前三键为 RELEASE frozen 成功值。

**稳定错误：** `SUBAGENT_ASSIGNMENT_INVALID` 及 RELEASE 原样码。本切片不发 `SUBAGENT_CHILD_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-17-037`。001-RELEASE 回归。不要冻 001 整页。

**版本：** `1`。persist / tag / leftover 钉 digest / 独立 `{ terminalChildRevision }` / 整包喂 RELEASE / 缺 terminalChildRevision 退回 RELEASE / 抽出 RENEW/LEASE/001-A / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。不解析 Date。

## 7. 验收

`lease-release-child.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-17-037",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | 四键 + `leaseRef.kind="worker-lease"` `id="lease.1"` `fence=0` `idempotencyKey="key.1"` `terminalChildRevision=1` → `ok` |
| `extra-hash` | 根含 `fingerprint` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `extra-ms` | 根含 `leaseMs` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `missing-term` | 无 `terminalChildRevision` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `missing-fence` | 无 `fence` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `wrong-kind` | `leaseRef.kind="session"` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `extra-root` | 根含 `persist` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `extra-state` | 根含 `state` → `SUBAGENT_ASSIGNMENT_INVALID` |

另证：源码必须含 `validateWorkerReleaseCommandV1`。源码不得含 `validateWorkerRenewCommandV1` / `validateWorkerLeaseReceiptCoreV1` / `classifyWorkerLeaseStateV1` / `validateSubagentHandleCoreV1` / `validateSubagentSnapshotCursorV1` / `SUBAGENT_CHILD_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `skill/domain` / `delivery/domain` / `checkpoint/domain`。001-RELEASE 回归仍绿。RELEASE 合法三键对本刀非法。本刀合法四键对 RELEASE 非法。RENEW 合法四键对本刀非法。`terminalChildRevision=-0` 与 `terminalChildRevision=0` 在 focused TS 另证，不进 JSON。`terminalChildRevision=2` 另证合法。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-17/p0/lease-release-child.test.ts packages/sdk/test/item-17/p0/lease-release.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/subagent/domain/lease-release-child.ts packages/sdk/test/item-17/p0/lease-release-child.test.ts
git diff --check -- packages/sdk/src/subagent/domain/lease-release-child.ts packages/sdk/test/fixtures/item-17/lease-release-child.v1.json packages/sdk/test/item-17/p0/lease-release-child.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 RELEASE；抽出三键，不整包喂；不 persist / digest / Date；不发明 `SUBAGENT_CHILD_INVALID`；缺 terminalChildRevision 不得退回 RELEASE；不调用 RENEW / LEASE / 001-A / HANDLE / CURSOR；`terminalChildRevision=1` 合法
- [x] legal-min 合法；extra hash/ms/root/state；missing-term / missing-fence / wrong-kind 为 `SUBAGENT_ASSIGNMENT_INVALID`
- [x] 不改 RELEASE / RENEW / LEASE / 001-A / HANDLE 产品；17-001 / 09-001 / 20-001 / 16-001 / 29-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 persist / leftover 钉 digest / 独立 `{ terminalChildRevision }` / 整包喂 RELEASE / 缺 terminalChildRevision 退回 RELEASE / 抽出 RENEW 或 LEASE 或 001-A / 把 17-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 17-001 / 09-001 / 09-002 / 20-001 / 16-001 / 29-001 页首为 ready。
