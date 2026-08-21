# WO-ITEM-17-001-CLAIM Worker claim 信封 Domain（无 persist / 无 Receipt / 无 RELEASE）

> 本页是 ACT-ITEM-17-001 的 **001-CLAIM** 唯一开工入口。实现者只读本页、CTR-ITEM-17-044、公共类型 `WorkerClaim` 五必填键、已验收 [`001-CHILD`](./WO-ITEM-17-001-CHILD.md) 兄弟信封与合同 `leaseMs` `1000..300000`。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ childRef, expectedRevision, workerRef, leaseMs, idempotencyKey }`。**不是** CHILD 再包一层 terminalChildRevision。**不是** RELEASE 再包一层 fence。**不是** RENEW 再包一层 leaseMs。**不是** 独立 `{ childRef }` wrap。**不是** 抽出 LEASE。**不是** leftover 钉 fingerprint digest。**不是** persist。**不是** classify 微 WO。**不得把 17-001 / 09-001 / 09-002 / 20-001 / 16-001 / 29-001 整页标 ready。** 不得改 LINK / FANOUT / BUDGET / SPAWN / CHAR / RESULT / COMMIT / HANDLE / TONE / SNAP / TIE / QUOTA / HOLD / CURSOR / LEASE / RENEW / RELEASE / CHILD / A～G 产品函数体。不得占用 `FX-ITEM-17-001`～`037`。字母名是 **`CLAIM`**。路径 `WO-ITEM-17-001-CLAIM` 与 ITEM-29 CLAIM 不同。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-17` / `ACT-ITEM-17-001` 切片 `17-001-CLAIM` / `CTR-ITEM-17-044` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 14/14 + CHILD 13/13；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `validateWorkerClaimV1`。**不覆盖** persist / tag / Receipt / CHILD 抽出 / 001 整页 |
| 已完成前置 | `WO-ITEM-17-001-CHILD` `done/accepted`。本刀 **禁止** 调用 CHILD / RELEASE / RENEW / LEASE / 001-A / HANDLE / CURSOR / SPAWN |
| 直接后继 | leftover Subagent mutation 信封已由 [`WO-ITEM-17-001-SHIFT`](./WO-ITEM-17-001-SHIFT.md) 领取。leftover ControlReceipt 数组 / persist / fingerprint digest 仍开。001 整页仍 blocked。不得把 17-001 / 09-001 / 09-002 / 20-001 / 16-001 / 29-001 标 ready |
| 迁移分类 | `适配复用` ExactRef leftover + 整数 leftover + 合同 `leaseMs` 界 + identity leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 五键 `{ childRef, expectedRevision, workerRef, leaseMs, idempotencyKey }` leftover | **closed**（本刀 leftover 钉） |
| `02` persist / kind / codec / fingerprint tag | **out of scope** |
| `03` ControlReceipt 数组 / digest | **out of scope** |
| `04` 17-001 / 09-001 / 09-002 / 20-001 / 16-001 / 29-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **Worker claim 信封 Domain** 半边。不把 001 标 ready。persist / digest 仍开。禁止独立 `{ childRef }` wrap。禁止抽出 CHILD。禁止抽出 RELEASE。禁止抽出 RENEW。禁止抽出 LEASE。禁止发明 `SUBAGENT_CLAIM_INVALID`。禁止 `new Date`。禁止 leftover 钉 fingerprint digest。禁止缺 `leaseMs` 退回其它 Domain。抽出 RENEW 会把 `leaseRef`/`fence` 绑成必填；抽出 CHILD 会把 `terminalChildRevision` 绑成必填。对公共类型不诚实。

CHILD 已收口 RELEASE 三键 + `terminalChildRevision`。RELEASE 已收口三必填键。RENEW 已收口四键含 `leaseMs`。公共类型 `WorkerClaim` 五 leftover 必填键已写死；`leaseRef` / `fence` / `terminalChildRevision` extra。合同已写死 `leaseMs` 为 `1000..300000`。本刀独立可观察：CHILD 合法四键对本刀非法。本刀合法五键对 CHILD 非法。RELEASE 合法三键对本刀非法。RENEW 合法四键对本刀非法。LEASE 合法七键对本刀非法。HANDLE 合法五键对本刀非法。

## 1. 功能与目标

给 Worker claim 一条同步 Domain：closed 五键 → leftover 钉两枚 ExactRef、`expectedRevision`、合同 `leaseMs` 界与 identity，冻结五键或稳定错误。不 persist，不算 digest，不解析 Date。

### 1.1 leftover 钉

根闭集恰好五键：`childRef`、`expectedRevision`、`workerRef`、`leaseMs`、`idempotencyKey`。

优先级：根信封 → leftover 钉 ExactRef → leftover 钉 `expectedRevision` → leftover 钉 `leaseMs` → leftover 钉 `idempotencyKey` identity。

- **禁止**调用 `validateWorkerReleaseChildV1` / `validateWorkerReleaseCommandV1` / `validateWorkerRenewCommandV1` / `validateWorkerLeaseReceiptCoreV1` / `classifyWorkerLeaseStateV1` / `validateSubagentHandleCoreV1` / `validateSubagentSnapshotCursorV1` / `prepareSubagentSpawnV1`
- `childRef` leftover 钉 `ExactRef<"subagent-run">` 三键 `{ kind, id, revision }`：`kind==="subagent-run"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` 整数 `1..2147483647` 非 `-0`
- `workerRef` leftover 钉 `ExactRef<"worker">` 同形；`kind==="worker"`
- 嵌套 ExactRef 读取走空 forbidden 集 `Object.freeze([])`，不得把根 FORBIDDEN 套到嵌套 `*.kind`
- `expectedRevision` leftover 钉整数 `1..2147483647` 非 `-0`。`0` 非法。字符串 `"1"` 非法
- `leaseMs` leftover 钉整数 `1000..300000` 非 `-0`。合同已写死该界。字符串 `"1000"` 非法
- `idempotencyKey` leftover 钉 identity UTF-8 `1..256`，无 NUL / unpaired surrogate
- extra-key including `leaseRef` / `fence` / `terminalChildRevision` / `state` / `expiresAt` / `replayed` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `SUBAGENT_ASSIGNMENT_INVALID`
- CHILD 合法四键出现在根 → 本刀 `SUBAGENT_ASSIGNMENT_INVALID`
- RELEASE 合法三键出现在根 → 本刀 `SUBAGENT_ASSIGNMENT_INVALID`
- RENEW 合法四键出现在根 → 本刀 `SUBAGENT_ASSIGNMENT_INVALID`
- 不发明 `SUBAGENT_CLAIM_INVALID` / `SUBAGENT_CHILD_INVALID` / `SUBAGENT_RELEASE_INVALID`
- **禁止** leftover 钉 persist / Date / fingerprint digest
- **禁止**调用 `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `skill/domain` / `delivery/domain` / `checkpoint/domain`

缺必填 → `SUBAGENT_ASSIGNMENT_INVALID`。

成功 `{ status:"ok", value:{ childRef, expectedRevision, workerRef, leaseMs, idempotencyKey } }`。成功值不得含 `leaseRef` / `fence` / `terminalChildRevision`。

### 1.2 非目标

persist；抽出 CHILD；抽出 RELEASE；抽出 RENEW；抽出 LEASE；独立 `{ childRef }`；leftover 钉 digest；ControlReceipt；001 整页。

## 2. 必要背景与系统边界

公共类型已写死五必填键。合同 `leaseMs` 为 `1000..300000`。架构 `classifyPath` 只认 `subagent/domain/`。不 import CHILD / RELEASE / RENEW / LEASE 产品当根校验。

## 3. 架构位置与调用链

```text
validateWorkerClaimV1({ childRef, expectedRevision, workerRef, leaseMs, idempotencyKey })
→ 根五键
→ ExactRef child
→ integer expectedRevision 1..2147483647 非 -0
→ ExactRef worker
→ integer leaseMs 1000..300000 非 -0
→ identity idempotencyKey
→ freeze 五键 或 SUBAGENT_ASSIGNMENT_INVALID
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`WorkerClaim`；合同 `leaseMs` `1000..300000`；001-CHILD 兄弟纪律；CTR-ITEM-17 `SUBAGENT_ASSIGNMENT_INVALID`。禁止发明 `SUBAGENT_CLAIM_INVALID`。禁止占用 `FX-ITEM-17-001`～`037`。禁止调用 CHILD / RELEASE / RENEW / LEASE 产品。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-17-subagent-orchestration/contract.md
docs/items/ITEM-17-subagent-orchestration/behavior.md
docs/items/ITEM-17-subagent-orchestration/README.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001-CHILD.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001-CLAIM.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/subagent/domain/lease-claim.ts
packages/sdk/test/fixtures/item-17/lease-claim.v1.json
packages/sdk/test/item-17/p0/lease-claim.test.ts
```

禁止改 LINK / FANOUT / BUDGET / SPAWN / CHAR / RESULT / COMMIT / HANDLE / TONE / SNAP / TIE / QUOTA / HOLD / CURSOR / LEASE / RENEW / RELEASE / CHILD / A～G 产品函数体。禁止占用 `FX-ITEM-17-001`～`037`。禁止把 17-001 / 09-001 / 09-002 / 20-001 / 16-001 / 29-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 ready 一句。禁止 import `skill/domain` / `delivery/domain` / `checkpoint/domain`。禁止改 ITEM-29 文档或 `delivery/domain` 产品。

禁止键：`leaseRef` / `fence` / `terminalChildRevision` / `state` / `expiresAt` / `replayed` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-17-044

**Surface：** `packages/sdk/src/subagent/domain/lease-claim.ts#validateWorkerClaimV1`。无 public export。

**输入 / 输出：** closed 五键 → frozen `{ childRef, expectedRevision, workerRef, leaseMs, idempotencyKey }`。

**稳定错误：** `SUBAGENT_ASSIGNMENT_INVALID`。本切片不发 `SUBAGENT_CLAIM_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-17-038`。001-CHILD 回归。不要冻 001 整页。

**版本：** `1`。persist / tag / leftover 钉 digest / 独立 `{ childRef }` / 抽出 CHILD/RELEASE/RENEW/LEASE / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。不解析 Date。

## 7. 验收

`lease-claim.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-17-038",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | 五键 + `childRef.kind="subagent-run"` `id="child.1"` `expectedRevision=1` `workerRef.kind="worker"` `id="w.1"` `leaseMs=1000` `idempotencyKey="key.1"` → `ok` |
| `extra-hash` | 根含 `fingerprint` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `extra-fence` | 根含 `fence` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `missing-ms` | 无 `leaseMs` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `missing-rev` | 无 `expectedRevision` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `wrong-kind` | `childRef.kind="session"` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `extra-root` | 根含 `persist` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `extra-term` | 根含 `terminalChildRevision` → `SUBAGENT_ASSIGNMENT_INVALID` |

另证：源码不得含 `validateWorkerReleaseChildV1` / `validateWorkerReleaseCommandV1` / `validateWorkerRenewCommandV1` / `validateWorkerLeaseReceiptCoreV1` / `classifyWorkerLeaseStateV1` / `validateSubagentHandleCoreV1` / `validateSubagentSnapshotCursorV1` / `SUBAGENT_CLAIM_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `skill/domain` / `delivery/domain` / `checkpoint/domain`。001-CHILD 回归仍绿。CHILD 合法四键对本刀非法。本刀合法五键对 CHILD 非法。RELEASE 合法三键对本刀非法。RENEW 合法四键对本刀非法。`expectedRevision=-0` 与 `leaseMs=-0` 在 focused TS 另证，不进 JSON。`expectedRevision=2` 另证合法。`leaseMs=300000` 另证合法。`workerRef.kind="session"` 非法。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-17/p0/lease-claim.test.ts packages/sdk/test/item-17/p0/lease-release-child.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/subagent/domain/lease-claim.ts packages/sdk/test/item-17/p0/lease-claim.test.ts
git diff --check -- packages/sdk/src/subagent/domain/lease-claim.ts packages/sdk/test/fixtures/item-17/lease-claim.v1.json packages/sdk/test/item-17/p0/lease-claim.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；不 persist / digest / Date；不发明 `SUBAGENT_CLAIM_INVALID`；不调用 CHILD / RELEASE / RENEW / LEASE / 001-A / HANDLE / CURSOR；`expectedRevision=1` 合法；`leaseMs=1000` 合法
- [x] legal-min 合法；extra hash/fence/root/term；missing-ms / missing-rev / wrong-kind 为 `SUBAGENT_ASSIGNMENT_INVALID`
- [x] 不改 CHILD / RELEASE / RENEW / LEASE / 001-A / HANDLE 产品；17-001 / 09-001 / 20-001 / 16-001 / 29-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 persist / leftover 钉 digest / 独立 `{ childRef }` / 抽出 CHILD 或 RELEASE 或 RENEW 或 LEASE / 把 17-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 17-001 / 09-001 / 09-002 / 20-001 / 16-001 / 29-001 页首为 ready。
