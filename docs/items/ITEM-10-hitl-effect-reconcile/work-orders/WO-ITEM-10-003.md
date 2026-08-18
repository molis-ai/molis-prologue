# WO-ITEM-10-003 Effect application service

> 本文件是 ACT-ITEM-10-003 的唯一父页。当前逐任务设计已把 prepare / adjust / expiry / unknown 的控制顺序和 blocker 写清，但 10-002 hash、Grant、fence 产品与 durable ledger 仍开，**不能开发整页。** 页首保持 `incomplete / blocked`。不得把 10-003 / 10-002 / 12-005 / 03-012 整页标 ready。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-10` / `ACT-ITEM-10-003` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M3` |

## 当前结论

**不可开始开发整页。** 完整 ACT-003 是 Effect application service：`prepare` → policy/approval → `authorize` → `beginDispatch` → receipt / reconcile。本页只收敛 **prepare / adjust / expiry** 三条应用控制顺序，以及 unknown 固定 reconcile。

独立切片 [`WO-ITEM-10-003-A`](./WO-ITEM-10-003-A.md) 已写出 Host-private fence 目标，页首仍 `incomplete/blocked`。`WO-ITEM-02-019` 已关 fence **登记**半边。独立切片 [`WO-ITEM-10-003-B`](./WO-ITEM-10-003-B.md) 已验收 prepare 信封 + 002-A `inputHash` 消费半边。独立切片 [`WO-ITEM-10-003-C`](./WO-ITEM-10-003-C.md) 已验收 prepared record 组装半边。fence **产品**已由 [`003-A-F`](./WO-ITEM-10-003-A-F.md) 验收。Grant mint、10-002 snapshot hash、10-004 整页仍开。12-008 PolicyReceipt **source** 已闭合，但 ITEM-10 **消费**不可冻：`authorize-by-policy` persist 会把重启清空的 receipt 写成 durable 权威，Architecture §9 要求 `authorized` 未进 fence 时重启后重新求值；只 inspect 映射不是可观察产品。**本页仍 `incomplete/blocked`，不得标 ready。**

## 0. Blockers

| Blocker | 当前缺口 | 唯一 owner | 本页状态 |
|---|---|---|---|
| `BLOCK-10-003-01` | 10-002 `inputHash` / identity / request fingerprint 无 accepted 实现 | 10-002 / `BLOCK-10-002-02` | **inputHash 公式已由 002-A 关**。[`003-B`](./WO-ITEM-10-003-B.md) 已关 prepare 信封消费半边。identity/request 仍开。整页 prepare 不得自签 hash |
| `BLOCK-10-003-02` | Grant mint / single-use nonce 无 accepted source | 本页后继 Grant 半边；不在 003-A | **open**。ask→authorized 不能产品化 |
| `BLOCK-10-003-03` | fence 产品未交付 | [`003-A`](./WO-ITEM-10-003-A.md) + 02-019 产品委托 | **登记 + JS 产品已由 003-A-F 关闭（34/11）**。003-A 整页仍 blocked |
| `BLOCK-10-003-04` | durable ledger / startup classifier | 10-004 | **out of scope** |
| `BLOCK-10-003-05` | Host execute / 12-005 lease / 03-012 | 12-005 / 03-012 | **out of scope** |

## 1. 功能与目标

application 把 10-001 已验收的 pair proposal **提交成 durable Effect/Pending**，并按已写死语义处理三条时间/修订边：

1. **prepare**：`PrepareEffectInput` → 调 10-002 算 `inputHash`（blocker）→ 10-001 create prepared → 一次 atomic commit。
2. **adjust**：消费 10-001 non-committable adjustment intent → 10-002 对 detached canonical input 重算 hash → `commit-adjusted-prepared` + 旧 Pending resolved **一次** atomic commit。旧 grant / request fingerprint 全部失效。不得对旧 Effect 原地改 hash。
3. **expiry**：awaiting-approval 上 Clock expiry → Pending=`expired`、Effect=`denied(reason=approval-expired)`。**不得自动 reprepare。** 普通 Pending expiry 只改 Pending。

**unknown**：dispatching 后无法证明 dispatched/not-dispatched 时，Effect 保持 `reconciliation-required`，executor replay=0，不得自动重放。

明确非目标：改 10-001 reducer；实现 10-002 hash；mint Grant/Fence；12-005 lease；012 execute；public facade（10-005）；10-004 repository。

## 2. 必要背景与系统边界

10-001 已交付 decoder / projection / exhaustive pair reducer。10-001 明文：adjust 单独不可 commit；ACT-003 必须经 ACT-002 算 hash 后与 adjustment intent 一次 atomic compose。

CTR-ITEM-10-003 / 10-004 / 10-005 已写死 allow/adjust/deny/later/expiry 与 pipeline 方法形。本页不发明新 state，不把 expiry 改成重 prepare。

ITEM-10 独占 `agent/application` 的 Effect/Pending service。不 import `policy/domain`、`function/**`、`adapters/`。Policy 只消费 12-008 Host-private receipt。Fence 只消费 003-A Host 表。

## 3. 架构位置与调用链

```text
PrepareEffectInput
→ 10-002 compute inputHash / identity（当前 blocked）
→ 10-001 create prepared proposal
→ 10-004 repository 一次 CAS（当前 blocked）
→ PreparedEffect { effect, policyRequestFingerprint }

respondPending(adjust)
→ 10-001 adjustment intent（不产出 Effect/hash）
→ 10-002 重算 inputHash + next-revision request fingerprint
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

候选输入即 CTR-ITEM-10-004 `PrepareEffectInput`。Application 不得自己 SHA。`expiresAt` 若出现必须是 10-001 canonical UTC string。`idempotencyKey` 复用 Host safe-ASCII `1..256`。同 key 同 fingerprint replay；同 key 异 fingerprint `IDEMPOTENCY_CONFLICT`。

policy 求值不在本页：prepare 只产生 prepared + `policyRequestFingerprint`（fingerprint 公式归 10-002）。

### 4.2 adjust

只接受 10-001 已验收的 adjustment intent。必须：

1. 旧 Pending → resolved（10-001 已写）。
2. 新 `inputHash` 只来自 10-002 对 detached canonical input 的复算。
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
- [x] 页首保持 `incomplete/blocked`
- [ ] `BLOCK-10-003-01/02/03` 关闭后才能考虑 `ready/blocked`
- [ ] 10-004 accepted 前不得 `ready/ready`

## 8. 失败与恢复

需要改 10-001 edge、发明 snapshot digest、自动 replay、把 10-003 / 10-002 / 12-005 / 03-012 整页标 ready、或写 Host 产品时停止 `contract_review`。试验代码不能反向冻结本节。

## 9. 开工顺序

1. 本页保持 `incomplete / blocked`。
2. 先关 10-002（`BLOCK-10-002-02`）才能产品化 prepare/adjust hash。
3. 003-A 产品关 fence mint；Grant 半边关 ask→authorized。
4. 10-004 关 durable CAS 后，本页才可能 `ready/ready`。
5. 不得占用 `010-H` / `004-AO` / `012-G`。
