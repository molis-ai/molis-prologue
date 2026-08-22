# WO-ITEM-10-003 Effect application service

> 本文件是 ACT-ITEM-10-003 的唯一父页。prepare / adjust / expiry / unknown 控制顺序已写；10-002 verified identity 现可消费。Grant mint（nonce / response-channel / Host 表或跨重启权威）仍缺外国事实，**不能开发整页。** 页首保持 `incomplete / blocked`。不得把 10-003 / 12-005 / 03-012 / 10-004 整页标 ready。不得新建 Grant 字母页（`003-D` 及后续否决）。不得改已验收 10-002 产品。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-10` / `ACT-ITEM-10-003` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M3` |

## 当前结论

**不可开始开发整页。** 完整 ACT-003 是 Effect application service：`prepare` → policy/approval → `authorize` → `beginDispatch` → receipt / reconcile。本页收敛 **prepare / adjust / expiry**、unknown 固定 reconcile，以及剩余 **Grant mint**（禁止再拆字母页）。Grant 不能从已验收源收成父页产品，故整页不得 `ready/ready`。

独立切片 [`WO-ITEM-10-003-A`](./WO-ITEM-10-003-A.md) 已写出 Host-private fence 目标，页首仍 `incomplete/blocked`。`WO-ITEM-02-019` 已关 fence **登记**半边。独立切片 [`WO-ITEM-10-003-B`](./WO-ITEM-10-003-B.md) 已验收 prepare 信封 + 002-A `inputHash` 消费半边。独立切片 [`WO-ITEM-10-003-C`](./WO-ITEM-10-003-C.md) 已验收 prepared record 组装半边。fence **产品**已由 [`003-A-F`](./WO-ITEM-10-003-A-F.md) 验收。[`WO-ITEM-10-002`](./WO-ITEM-10-002.md) 已 `done/accepted`（`6a0f6f4e`）：`bindVerifiedEffectIdentityV1` 捕获 12-009 `revalidate`，HAND `hash` 喂 002-B。10-004 整页 ledger / pair persist 仍开。12-008 PolicyReceipt **source** 已闭合，但 ITEM-10 **不得**把重启清空的 receipt 写成 durable 权威：Architecture §9 要求 `authorized` 未进 fence 时重启后重新求值（[`004-H`](./WO-ITEM-10-004-H.md) `authorized` 一律 `re-evaluate`）；只 inspect 映射不是可观察产品。

**2026-08-23 leftover：仍 `incomplete/blocked`，不得标 ready，不得新建 Grant 字母页。** `BLOCK-10-003-01` **closed**。`BLOCK-10-002-02` **closed**。ITEM-10 必须消费 CTR-061 `compute`，不得用 caller `sha256:` / `publication` / `permissionSnapshotRef` / PolicyReceipt digest / Grant 行自证 snapshot hash。hash 半边现可消费，**仍不够** mint 合同 Grant。CTR-ITEM-10-003 写死 Grant 必须绑 Runtime-derived owner、session、operation、Effect ref/revision、effect class、capability、implementation ref、`inputHash`、**permission snapshot hash**、expiry、single-use nonce 与 response-channel proof。Architecture §9/§10 要求 approval transport **跨进程重启仍能验证**，同时 `authorized` 未进 fence 时 grant 只失效、须重新求值。本轮核过、**不能**写进父页产品的路径：Domain 闭集编译 / 只验 `authorization-grant` kind / 005-D·TIME receipt 当 channel proof（过薄）；003-A-E / 12-008 Host-private 表（重启清空，不满足 transport 验证）；JS Map / AtomicStore / 未验收 10-004 pair persist（禁止冒充跨重启 nonce 权威）；13-004 `lookup_authorization_grant` 恒 `FILE_POLICY_DENIED` 且禁止造表（fail-close ≠ mint）；新 `authorization-grant@1` command/ACL/factory（accepted 拓扑 **44/14**，14 个 capability 无 grant，本页不得发明第 15）。`BLOCK-10-003-02` 剩下三件外国事实，owner 未 accepted 前 ask→authorized 不能产品化。

## 0. Blockers

| Blocker | 当前缺口 | 唯一 owner | 本页状态 |
|---|---|---|---|
| `BLOCK-10-003-01` | 10-002 `inputHash` / identity / request fingerprint 无 accepted 实现 | 10-002 | **closed**（`WO-ITEM-10-002` `done/accepted`；CTR-061 `bindVerifiedEffectIdentityV1`；`BLOCK-10-002-02` 已关）。prepare/adjust 只许调 `compute`，不得自签 hash |
| `BLOCK-10-003-02` | Grant mint / single-use nonce 无 accepted source | 本页 Grant 半边；不在 003-A；外国 producer 如下 | **open，不得另冻字母页**。hash 不再缺。ITEM-02 拓扑 + durable reserved-kind 表登记已由 [`WO-ITEM-02-029`](../../ITEM-02-runtime-host-storage/work-orders/WO-ITEM-02-029.md) `done`（`authorization-grant@1` / 三 command / ACL / factory / kind / crate-internal lookup；accepted 仍 44/14；产品仍委托本页）。**仍缺** response-channel proof owner/type。ask→authorized 不能产品化 |
| `BLOCK-10-003-03` | fence 产品未交付 | [`003-A`](./WO-ITEM-10-003-A.md) + 02-019 产品委托 | **JS 产品已由 003-A-F 关闭**（当时 34/11；现 accepted 拓扑 44/14 仍无 grant capability）。003-A 整页仍 blocked（`executorRef` / `grantNonceConsumed`）。不得把 003-A 标 ready |
| `BLOCK-10-003-04` | durable ledger / startup classifier / pair persist | 10-004 | **out of scope**。Grant nonce **不得**占用未验收 pair persist |
| `BLOCK-10-003-05` | Host execute / 12-005 lease / 03-012 | 12-005 / 03-012 | **out of scope**。不得把那些整页标 ready |

### 0.1 Grant leftover inventory（`BLOCK-10-003-02` 仅此三件）

| 缺口 | 已验收事实 | 本页不得做 |
|---|---|---|
| ITEM-02 grant 拓扑 | [`WO-ITEM-02-029`](../../ITEM-02-runtime-host-storage/work-orders/WO-ITEM-02-029.md) `ready/done`：docs-only 冻结 `authorization-grant@1`、三 command/method、`prologue-host:authorization-grant`、`createTauriAuthorizationGrantPort`、reserved kind、crate-internal `lookup_authorization_grant`。accepted 仍 44/14。产品委托本父页 | 本页在页首仍 blocked 时领取产品 write；发明第四 JS command / Host field |
| response-channel proof owner/type | Architecture §9 点名「响应通道真实性」。无 `ExactRef<"response-channel">`。005-D/TIME 是 PendingResponseReceipt outcome 信封，不是 Grant 通道证明。**仍开，且是 `BLOCK-10-003-02` 仅余外国事实** | 把 005 receipt / Pending event / App callback 猜成 channel proof；发明 `response-channel` kind |
| 跨重启 nonce 权威 | 02-029 已登记 durable reserved-kind SQLite 表（禁止 HashMap / 003-A-E 空表）。列与 mint 仍归本页产品。004-H `authorized` 一律 `re-evaluate` | 绑 10-004 pair persist；用 JS Map / AtomicStore / process-private 表冒充 transport |

关闭 `BLOCK-10-003-02` 的前置是上表三行各自 owner **accepted**，不是再写 Domain 编译或字母页。

## 1. 功能与目标

application 把 10-001 已验收的 pair proposal **提交成 durable Effect/Pending**，并按已写死语义处理三条时间/修订边：

1. **prepare**：`PrepareEffectInput` → CTR-061 `compute`（`inputHash` / identity / request）→ 10-001 create prepared → 一次 atomic commit（CAS 归 10-004，out of scope）。
2. **adjust**：消费 10-001 non-committable adjustment intent → CTR-061 对 detached canonical input 重算 → `commit-adjusted-prepared` + 旧 Pending resolved **一次** atomic commit。旧 grant / request fingerprint 全部失效。不得对旧 Effect 原地改 hash。
3. **expiry**：awaiting-approval 上 Clock expiry → Pending=`expired`、Effect=`denied(reason=approval-expired)`。**不得自动 reprepare。** 普通 Pending expiry 只改 Pending。

**unknown**：dispatching 后无法证明 dispatched/not-dispatched 时，Effect 保持 `reconciliation-required`，executor replay=0，不得自动重放。

明确非目标：改 10-001 reducer；重写 10-002 公式/绑定；发明 ITEM-02 grant 拓扑；12-005 lease；012 execute；public facade（10-005）；10-004 repository；新建 Grant 字母页。

## 2. 必要背景与系统边界

10-001 已交付 decoder / projection / exhaustive pair reducer。10-001 明文：adjust 单独不可 commit；ACT-003 必须经 ACT-002 算 hash 后与 adjustment intent 一次 atomic compose。

CTR-ITEM-10-003 / 10-004 / 10-005 已写死 allow/adjust/deny/later/expiry 与 pipeline 方法形。本页不发明新 state，不把 expiry 改成重 prepare。

ITEM-10 独占 `agent/application` 的 Effect/Pending service。不 import `policy/domain`、`function/**`、`adapters/`。Policy 只消费 12-008 Host-private receipt。Fence 只消费 003-A Host 表。

## 3. 架构位置与调用链

```text
PrepareEffectInput
→ 10-002 CTR-061 `compute`（identity/request；路径内调 002-A。不得 caller `sha256:`）
→ 10-001 create prepared proposal
→ 10-004 repository 一次 CAS（仍 blocked / out of scope）
→ PreparedEffect { effect, policyRequestFingerprint }

respondPending(adjust)
→ 10-001 adjustment intent（不产出 Effect/hash）
→ CTR-061 重算 inputHash / identity + next-revision request fingerprint
→ commit-adjusted-prepared + resolve Pending 一次 atomic
→ 旧 grant 失效

Clock expiry（awaiting）
→ 10-001 expiry pair（Pending expired + Effect denied）
→ 一次 CAS；reprepare=0

unknown
→ requireReconciliation；executor=0；不自动 replay
```

`beginDispatch` 仍归 003-A + Grant；本页只规定：fence 成功前 executor=0；authorized 无 fence 可 cancel 并作废 grant。

## 4. 技术逻辑

### 4.1 prepare

候选输入即 CTR-ITEM-10-004 `PrepareEffectInput`。Application 不得自己 SHA。`inputHash` / identity / request 只来自 CTR-061 `compute`（内部 002-A/B；hash 只来自 12 `revalidate` HAND）。`expiresAt` 若出现必须是 10-001 canonical UTC string。`idempotencyKey` 复用 Host safe-ASCII `1..256`。同 key 同 fingerprint replay；同 key 异 fingerprint `IDEMPOTENCY_CONFLICT`。

policy 求值不在本页：prepare 只产生 prepared + `policyRequestFingerprint`（= 061 `request` fingerprint）。003-B/C 不吐该 fingerprint，整页 service 仍不可编码。

### 4.2 adjust

只接受 10-001 已验收的 adjustment intent。必须：

1. 旧 Pending → resolved（10-001 已写）。
2. 新 `inputHash` / identity / request 只来自 CTR-061 对 detached canonical input 的复算（禁止 caller `sha256:`）。
3. 下一 Effect revision 进入 request fingerprint；即使 canonical input 不变，revision 变也使旧 grant 不可用。
4. `commit-adjusted-prepared` 与 Pending resolve 同一 CAS。中途失败零写入。

禁止：对旧 revision 原地改 hash；复活旧 grant；把 adjust 当成 allow。

### 4.3 expiry

| 对象 | 已写死结果 | 禁止 |
|---|---|---|
| awaiting-approval + approval expiry | Pending=`expired`，Effect=`denied(reason=approval-expired)` | 自动 reprepare、延 expiry、当 cancel |
| 普通 Pending expiry | 只改 Pending；Effect 零写 | 顺手 deny Effect |
| authorized 无 fence | 可 cancel；grant 失效 | 当 dispatched |
| dispatching | 不允许 expiry/cancel/retry | 把 timeout 当 `dispatchKnown=false` |

Clock 只读 ITEM-02 monotonic / 10-001 UTC 比较。本页不实现 Clock adapter。

### 4.4 unknown

`EFFECT_DISPATCH_UNKNOWN` 只把 Effect 留在 `reconciliation-required`。已知 durable executor receipt 才能 terminalize（10-004）。禁止自动重放 beginDispatch / Host execute。

### 4.5 禁止替代

JS Map 当 ledger；跳过 10-002 自签 hash；先 fence 再 prepare；expiry=reprepare；public 构造 Grant/Fence；把 003-A 标 ready 来绕过本页。

## 5. Contract

本页消费已写死 CTR-ITEM-10-000 / 003 / 004 / 005 / 006，不新增 Item 级 CTR。candidate service surface 即 `EffectPipeline.prepare` + `respondPending` 的 adjust/expiry 边。`beginDispatch` / `commitReceipt` 仍分别归 003-A 与 10-004。

**稳定错误（已写死，本页不发明）：** `PENDING_*`、`EFFECT_*`、`IDEMPOTENCY_CONFLICT`。expiry 成功不是错误。unknown 用 `EFFECT_DISPATCH_UNKNOWN`。

**Mock / 消费方：** 未来 10-006 Mock 必须跑同一 service。ITEM-14 只消费 pipeline。当前不可编码。

**版本：** service schema `1`。把 expiry 改成 reprepare、允许 unknown 自动 replay、或把 10-002 hash 放进本页，均 breaking。

## 6. 行为与边界

产品 allowlist 当前为空。未来实现只许：

```text
packages/sdk/src/agent/application/effect-service.ts
packages/sdk/src/agent/application/pending-service.ts
```

禁止改 10-001 产品、10-003-A candidate、Host / ACL、`policy/domain`、012 execute。

N/A：secret。不 persist 本页自己的第二 ledger。无 `Date` 构造。

## 7. 验收（当前不可跑）

本页通过标准是设计完整且 **仍然 blocked**：

- [x] prepare / adjust / expiry / unknown 控制顺序已写
- [x] 与 10-001 pair / 10-002 hash / 003-A fence 的边界已切开
- [x] `BLOCK-10-003-01` 关闭（10-002 verified identity 可消费）
- [x] 页首保持 `incomplete/blocked`
- [ ] `BLOCK-10-003-02` Grant mint / nonce / response-channel / ITEM-02 grant 拓扑仍开 → 不得 `ready/ready`
- [ ] 不得把 003-A / 12-005 / 03-012 整页标 ready
- [ ] 不得占用 `FX-ITEM-10-002` / `FX-ITEM-10-003`

## 8. 失败与恢复

需要改 10-001 edge、发明 snapshot digest、自动 replay、把 10-003 / 12-005 / 03-012 整页标 ready、改已验收 10-002 产品、或写 Host 产品时停止 `contract_review`。试验代码不能反向冻结本节。

## 9. 开工顺序

1. 本页保持 `incomplete / blocked`。不得 `ready/ready`。不得新建 `003-D`。
2. `BLOCK-10-003-01` / 10-002 / `BLOCK-10-002-02` 已关。prepare/adjust 的 identity/request 只许调 CTR-061 `compute`。
3. Grant mint 停在 `BLOCK-10-003-02`：ITEM-02 须先有 accepted grant command/ACL/factory（当前 44/14 无）；response-channel proof 须有 accepted owner/type；跨重启 nonce 权威须有 accepted 表且不得绑 10-004 pair persist。
4. 10-004 pair persist 仍开且 out of scope。Grant 不得占用该 ledger，也不得用 JS Map / AtomicStore / Host-private 空表冒充跨重启 transport。
5. 不得占用 `010-H` / `004-AO` / `012-G`。不得占用 `FX-ITEM-10-002`、`FX-ITEM-10-003`、已验收 003-A～C / 004-A～P / 005-A～C / `FX-ITEM-10-038` fixture。
