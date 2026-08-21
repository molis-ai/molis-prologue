# WO-ITEM-17-001-RELEASE Worker release command 信封 Domain（无 persist / 无 Receipt / 无 RENEW）

> 本页是 ACT-ITEM-17-001 的 **001-RELEASE** 唯一开工入口。实现者只读本页、CTR-ITEM-17-042、公共类型 `WorkerReleaseCommand` 三必填键、已验收 [`001-RENEW`](./WO-ITEM-17-001-RENEW.md) 兄弟信封。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ leaseRef, fence, idempotencyKey }`。**不是** RENEW 再包一层 leaseMs。**不是** LEASE 再包一层 receipt。**不是** 独立 `{ leaseRef }` wrap。**不是** 抽出 001-A。**不是** leftover 钉 `terminalChildRevision`（公共类型可选，属后续 widen）。**不是** leftover 钉 fingerprint digest。**不是** persist。**不是** classify 微 WO。**不得把 17-001 / 09-001 / 09-002 / 20-001 / 16-001 / 29-001 整页标 ready。** 不得改 LINK / FANOUT / BUDGET / SPAWN / CHAR / RESULT / COMMIT / HANDLE / TONE / SNAP / TIE / QUOTA / HOLD / CURSOR / LEASE / RENEW / A～G 产品函数体。不得占用 `FX-ITEM-17-001`～`035`。字母名是 **`RELEASE`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-17` / `ACT-ITEM-17-001` 切片 `17-001-RELEASE` / `CTR-ITEM-17-042` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 13/13 + RENEW 13/13；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `validateWorkerReleaseCommandV1`。**不覆盖** persist / tag / Receipt / RENEW 抽出 / leftover 钉 `terminalChildRevision` / 001 整页 |
| 已完成前置 | `WO-ITEM-17-001-RENEW` `done/accepted`。本刀 **禁止** 调用 RENEW / LEASE / 001-A / HANDLE / CURSOR / SPAWN |
| 直接后继 | leftover `terminalChildRevision` 已由 [`WO-ITEM-17-001-CHILD`](./WO-ITEM-17-001-CHILD.md) `done/accepted` 领取。leftover WorkerClaim / ControlReceipt 数组 / persist / fingerprint digest 仍开。001 整页仍 blocked。不得把 17-001 / 09-001 / 09-002 / 20-001 / 16-001 / 29-001 标 ready |
| 迁移分类 | `适配复用` ExactRef leftover + 整数 leftover（含 0）+ identity leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 三键 `{ leaseRef, fence, idempotencyKey }` leftover | **closed**（本刀 leftover 钉） |
| `02` persist / kind / codec / fingerprint tag | **out of scope** |
| `03` leftover 钉 `terminalChildRevision` / WorkerClaim / ControlReceipt 数组 / digest | **out of scope** |
| `04` 17-001 / 09-001 / 09-002 / 20-001 / 16-001 / 29-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **Worker release command 信封 Domain** 半边。不把 001 标 ready。persist / digest 仍开。禁止独立 `{ leaseRef }` wrap。禁止抽出 RENEW。禁止抽出 LEASE。禁止抽出 001-A。禁止发明 `SUBAGENT_RELEASE_INVALID`。禁止 `new Date`。禁止 leftover 钉 fingerprint digest。禁止 leftover 钉 `terminalChildRevision`。禁止缺 `fence` 退回其它 Domain。禁止抽出 RENEW 的 `leaseMs`。

RENEW 已收口四键 `{ leaseRef, fence, leaseMs, idempotencyKey }`。LEASE 已收口七键 Receipt。公共类型 `WorkerReleaseCommand` 三 leftover 必填键已写死；`terminalChildRevision` extra（公共类型可选，属后续 widen）；`leaseMs` extra（属 RENEW）。本刀独立可观察：RENEW 合法四键对本刀非法。本刀合法三键对 RENEW 非法。LEASE 合法七键对本刀非法。001-A 合法 `{ state }` 对本刀非法。HANDLE 合法五键对本刀非法。

## 1. 功能与目标

给 Worker release 一条同步 Domain：closed 三键 → leftover 钉 ExactRef、`fence` 与 identity，冻结三键或稳定错误。不 persist，不算 digest，不解析 Date。

### 1.1 leftover 钉

根闭集恰好三键：`leaseRef`、`fence`、`idempotencyKey`。

优先级：根信封 → leftover 钉 ExactRef → leftover 钉 `fence` → leftover 钉 `idempotencyKey` identity。

- **禁止**调用 `validateWorkerRenewCommandV1` / `validateWorkerLeaseReceiptCoreV1` / `classifyWorkerLeaseStateV1` / `validateSubagentHandleCoreV1` / `validateSubagentSnapshotCursorV1` / `prepareSubagentSpawnV1`
- `leaseRef` leftover 钉 `ExactRef<"worker-lease">` 三键 `{ kind, id, revision }`：`kind==="worker-lease"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` 整数 `1..2147483647` 非 `-0`
- 嵌套 ExactRef 读取走空 forbidden 集 `Object.freeze([])`，不得把根 FORBIDDEN 套到嵌套 `*.kind`
- `fence` leftover 钉整数 `0..2147483647` 非 `-0`。`0` 合法。字符串 `"0"` 非法
- `idempotencyKey` leftover 钉 identity UTF-8 `1..256`，无 NUL / unpaired surrogate
- extra-key including `terminalChildRevision` / `leaseMs` / `state` / `childRef` / `workerRef` / `expiresAt` / `replayed` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `SUBAGENT_ASSIGNMENT_INVALID`
- RENEW 合法四键出现在根 → 本刀 `SUBAGENT_ASSIGNMENT_INVALID`
- LEASE 合法七键出现在根 → 本刀 `SUBAGENT_ASSIGNMENT_INVALID`
- 001-A 合法 `{ state }` 出现在根 → 本刀 `SUBAGENT_ASSIGNMENT_INVALID`
- 不发明 `SUBAGENT_RELEASE_INVALID` / `SUBAGENT_RENEW_INVALID` / `SUBAGENT_LEASE_INVALID`
- **禁止** leftover 钉 persist / Date / fingerprint digest / `terminalChildRevision`
- **禁止**调用 `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `skill/domain` / `delivery/domain` / `checkpoint/domain`

缺必填 → `SUBAGENT_ASSIGNMENT_INVALID`。

成功 `{ status:"ok", value:{ leaseRef, fence, idempotencyKey } }`。成功值不得含 `leaseMs` / `terminalChildRevision` / `state`。

### 1.2 非目标

persist；抽出 RENEW；抽出 LEASE；抽出 001-A；独立 `{ leaseRef }`；leftover 钉 digest；leftover 钉 `terminalChildRevision`；WorkerClaim；001 整页。

## 2. 必要背景与系统边界

公共类型已写死三必填键。`terminalChildRevision` 是可选字段，本刀当 extra，不得升必填。架构 `classifyPath` 只认 `subagent/domain/`。不 import RENEW / LEASE / 001-A 产品当根校验。抽出 RENEW 会把 `leaseMs` 绑成必填，对公共类型不诚实。

## 3. 架构位置与调用链

```text
validateWorkerReleaseCommandV1({ leaseRef, fence, idempotencyKey })
→ 根三键
→ ExactRef lease
→ integer fence 0..2147483647 非 -0
→ identity idempotencyKey
→ freeze 三键 或 SUBAGENT_ASSIGNMENT_INVALID
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`WorkerReleaseCommand`；001-RENEW 兄弟纪律；CTR-ITEM-17 `SUBAGENT_ASSIGNMENT_INVALID`。禁止发明 `SUBAGENT_RELEASE_INVALID`。禁止占用 `FX-ITEM-17-001`～`035`。禁止调用 RENEW / LEASE / 001-A 产品。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-17-subagent-orchestration/contract.md
docs/items/ITEM-17-subagent-orchestration/behavior.md
docs/items/ITEM-17-subagent-orchestration/README.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001-RENEW.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001-RELEASE.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/subagent/domain/lease-release.ts
packages/sdk/test/fixtures/item-17/lease-release.v1.json
packages/sdk/test/item-17/p0/lease-release.test.ts
```

禁止改 LINK / FANOUT / BUDGET / SPAWN / CHAR / RESULT / COMMIT / HANDLE / TONE / SNAP / TIE / QUOTA / HOLD / CURSOR / LEASE / RENEW / A～G 产品函数体。禁止占用 `FX-ITEM-17-001`～`035`。禁止把 17-001 / 09-001 / 09-002 / 20-001 / 16-001 / 29-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 ready 一句。禁止 import `skill/domain` / `delivery/domain` / `checkpoint/domain`。禁止改 ITEM-29 文档或 `delivery/domain` 产品。

禁止键：`terminalChildRevision` / `leaseMs` / `state` / `childRef` / `workerRef` / `expiresAt` / `replayed` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-17-042

**Surface：** `packages/sdk/src/subagent/domain/lease-release.ts#validateWorkerReleaseCommandV1`。无 public export。

**输入 / 输出：** closed 三键 → frozen `{ leaseRef, fence, idempotencyKey }`。

**稳定错误：** `SUBAGENT_ASSIGNMENT_INVALID`。本切片不发 `SUBAGENT_RELEASE_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-17-036`。001-RENEW 回归。不要冻 001 整页。

**版本：** `1`。persist / tag / leftover 钉 digest / leftover 钉 `terminalChildRevision` / 独立 `{ leaseRef }` / 抽出 RENEW/LEASE/001-A / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。不解析 Date。

## 7. 验收

`lease-release.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-17-036",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | 三键 + `leaseRef.kind="worker-lease"` `id="lease.1"` `fence=0` `idempotencyKey="key.1"` → `ok` |
| `extra-hash` | 根含 `fingerprint` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `extra-ms` | 根含 `leaseMs` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `missing-fence` | 无 `fence` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `missing-key` | 无 `idempotencyKey` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `wrong-kind` | `leaseRef.kind="session"` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `extra-root` | 根含 `persist` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `extra-term` | 根含 `terminalChildRevision` → `SUBAGENT_ASSIGNMENT_INVALID` |

另证：源码不得含 `validateWorkerRenewCommandV1` / `validateWorkerLeaseReceiptCoreV1` / `classifyWorkerLeaseStateV1` / `validateSubagentHandleCoreV1` / `validateSubagentSnapshotCursorV1` / `SUBAGENT_RELEASE_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `skill/domain` / `delivery/domain` / `checkpoint/domain`。001-RENEW 回归仍绿。RENEW 合法四键对本刀非法。本刀合法三键对 RENEW 非法。LEASE 合法七键对本刀非法。`fence=-0` 在 focused TS 另证，不进 JSON。`fence=1` 另证合法。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-17/p0/lease-release.test.ts packages/sdk/test/item-17/p0/lease-renew.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/subagent/domain/lease-release.ts packages/sdk/test/item-17/p0/lease-release.test.ts
git diff --check -- packages/sdk/src/subagent/domain/lease-release.ts packages/sdk/test/fixtures/item-17/lease-release.v1.json packages/sdk/test/item-17/p0/lease-release.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；不 persist / digest / Date；不发明 `SUBAGENT_RELEASE_INVALID`；不调用 RENEW / LEASE / 001-A / HANDLE / CURSOR；`fence=0` 合法；`terminalChildRevision` extra
- [x] legal-min 合法；extra hash/ms/root/term；missing-fence / missing-key / wrong-kind 为 `SUBAGENT_ASSIGNMENT_INVALID`
- [x] 不改 RENEW / LEASE / 001-A / HANDLE 产品；17-001 / 09-001 / 20-001 / 16-001 / 29-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 persist / leftover 钉 digest / leftover 钉 `terminalChildRevision` / 独立 `{ leaseRef }` / 抽出 RENEW 或 LEASE 或 001-A / 把 17-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 17-001 / 09-001 / 09-002 / 20-001 / 16-001 / 29-001 页首为 ready。
