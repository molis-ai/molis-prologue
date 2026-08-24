# WO-ITEM-10-003-A-B Host-private fence 表 I/O

> 本页是 ACT-ITEM-10-003-A 的 **A-B** 诚实设计：把 [`WO-ITEM-02-019`](../../ITEM-02-runtime-host-storage/work-orders/WO-ITEM-02-019.md) 已冻 command / ACL 填进 Host 表 I/O，并写清 mint / inspect / revoke / private assert 仍缺什么。**本页不是开工授权。** 页首保持 `incomplete / blocked`。不得把 10-003-A / 10-003 / 10-002 / 12-005 / 03-012 / 07-009 整页标 ready。不关 `BLOCK-12-005-04`。不得发明 digest / origin / path / Host execute / `executorRef` / `grantNonce` / Clock `fencedAt`。不得把 AtomicStore / JS Map 当 fence 权威。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-10` / `ACT-ITEM-10-003` 切片 `10-003-A-B` / candidate `CTR-ITEM-10-026` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Host 表 issue / inspect / revoke wire 与 private `assert_active` I/O 盘点。**不覆盖** Domain 信封（[`003-A-A`](./WO-ITEM-10-003-A-A.md)）、Grant、12-005 lease、012 execute |
| 已完成前置 | `WO-ITEM-02-019` 登记半边 `done`；`WO-ITEM-12-008` Host 表姿势已验收；`WO-ITEM-10-003-A-A` 已写死 issue 信封 + Domain 比较 |
| 直接后继 | 003-A 产品表 / 10-003 / 12-005 / 03-012 / 07-009 仍 blocked |
| 迁移分类 | `全新实现`；对齐 12-008 `policy_receipt.rs` 姿势，不复制 receipt 语义 / Adeptify |

## 0. 当前结论

**Host 表仍不可冻，不可开始产品。** 02-019 已冻 capability / 三 command / 三 method / explicit ACL / factory 名。003-A-A 已写死五键 issue 信封与七键 snapshot 比较。下面仍缺，任一未关都不得把本页或 003-A 标 ready：

1. ITEM-02 **没有**像 02-016 §4.3 / 02-008-B union20 那样写出 fence 产品 exact file union。
2. Host 错误 **retry / recovery 表未冻**。不得把 12-008 的 `re_evaluate` 抄到 fence。
3. fence ref **mint 字面格式未冻**（CSPRNG 姿势已知；prefix / encoding 未写）。
4. 003-A 产品 allowlist 仍空；accepted 拓扑仍是 31/10。

不关 `BLOCK-12-005-04`。

## 1. 功能与目标

给 future Host 一张与 12-008 同构的 process-private fence 表：

1. **mint**：attested owner / runtime / epoch 下签发 `ExactRef<"dispatch-fence">`（`revision=1`），行内只绑 003-A-A 三元组。
2. **inspect**：JS 只拿七键安全投影；投影不是权威。
3. **revoke**：同一 mutex 把 `active` 推成 `revoked`；winner 之后 private assert 恒 0 success。
4. **private assert**：只在 future native command 内查私有行，不经 IPC 回传可重放通行证。

明确非目标：改 003-A-A / 10-001；写 `lib.rs` / ACL / bridge；发明 digest / `fencedAt` / TTL / `executorRef` / `grantNonce`；把 31/10 写成 34/11；关 `BLOCK-12-005-04`；占用 `FX-ITEM-10-001`～`008` 或 `FX-ITEM-10-003`。

## 2. 必要背景与系统边界

| 已验收 / 已写死事实 | 本页怎么用 |
|---|---|
| 02-019 `dispatch-fence@1` + 三 command / method / ACL / `createTauriDispatchFencePort` | 填进 §4.1；**产品半边仍开** |
| 003-A-A 五键 issue + 七键 snapshot + Domain 三元组比较 | Host issue / snapshot / assert **只消费**这两条，不写第二套 |
| 12-008 `policy_receipt.rs` | 只抄 mutex / attested bind / CSPRNG / restart / fail-closed / inspect·revoke 键形；不抄 TTL / Clock / issue fingerprint / `receiptDigest` / `expired` |
| 10-001 `begin-dispatch` | 仍只贴 caller `fenceRef`；本页不改 reducer |
| ExactRef `id` 字符集 | `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`（**无** `/`）。idempotency 可含 `/`，mint 出的 fence id 不能 |

ITEM-10 拥有 fence 行字段与 assert 比较。ITEM-02 拥有 capability / command / ACL / factory。ITEM-12 不签发 fence。无 10→12→10 环。

## 3. 架构位置与调用链

```text
future 10-003 beginDispatch（本页不实现）
→ 003-A-A compileIssueDispatchFenceIntentV1（五键）
→ createTauriDispatchFencePort().issue
→ plugin:prologue-host|dispatch_fence_issue_v1
   + prologue-host:dispatch-fence ACL
→ Host-private 表：CSPRNG mint + 绑三元组
→ 10-001 begin-dispatch 只贴该 ref

inspect / revoke 同构走
  dispatch_fence_inspect_v1 / dispatch_fence_revoke_v1

future 12-005 / 13 native command 内（本页不实现）：
   12-008 assert_active_policy_receipt
   + 本表 assert_active(authority, fenceRefId, expected 三元组)
   + lease / 物理事实
   + touch
```

private `assert_active` **不是** JS command。02-019 已禁止第四条 IPC。

## 4. 技术逻辑

### 4.1 已冻 ITEM-02 字面量（02-019，不再是 candidate）

| Port 方法 | command | method |
|---|---|---|
| `issue` | `plugin:prologue-host\|dispatch_fence_issue_v1` | `dispatchFenceIssue` |
| `inspect` | `plugin:prologue-host\|dispatch_fence_inspect_v1` | `dispatchFenceInspect` |
| `revoke` | `plugin:prologue-host\|dispatch_fence_revoke_v1` | `dispatchFenceRevoke` |

- Capability：`dispatch-fence@1`
- Permission set：`dispatch-fence`
- Consumer 显式授权：`prologue-host:dispatch-fence`
- Set 只含：`allow-dispatch-fence-issue-v1` / `allow-dispatch-fence-inspect-v1` / `allow-dispatch-fence-revoke-v1`
- Factory：`createTauriDispatchFencePort`，只暴露三方法；**不加** `PrologueHost` field
- 与 default16 / root4 / receipt3 / relation4 / file-read4 / host-sandbox4 / model-network4 pairwise disjoint
- 未授权：Tauri ACL 在 handler / mint 前 deny
- accepted 拓扑仍 31/10；003-A **产品** accepted 前不得写 34/11

command-specific value 仍由 candidate `CTR-ITEM-10-026` 拥有。

### 4.2 已写死、Host 必须消费的信封（003-A-A）

Issue 根闭集 5 键，顺序固定：

`schemaVersion, effectRef, effectRevision, inputHash, idempotencyKey`

Snapshot 根闭集 7 键，顺序固定：

`schemaVersion, fenceVersion, ref, effectRef, effectRevision, inputHash, status`

- `schemaVersion=1`；`fenceVersion` exact `dispatch-fence-v1`
- `status` 只 `active|revoked`（**无** `expired`，无 TTL）
- Host issue wire **就是**这五键。Host **不**再加 `fenceVersion` / digest / `issuedAt` / `fencedAt`
- Host 独立闭集 decode，不信 JS 已校验
- extra-key / 禁止键（`permissionSnapshotHash` / `identityFingerprint` / `requestFingerprint` / `execute` / `path` / `origin` / `fetch` / `grant` / `lease` / `executorRef` / `fencedAt`）→ `FENCE_INPUT_INVALID`，mint=0

### 4.3 Host 表 I/O（candidate，未冻到可实现）

**权威行（process memory，单一 mutex）：**

- attested `ownerDigest` / `runtimeInstance` / `hostInstanceEpoch`（handshake 同源，不信 payload 身份）
- minted `ref.id` + `kind=dispatch-fence` + `revision=1`
- 三元组：`effectRef`（`kind=effect` + id + revision）/ `effectRevision` / `inputHash`
- live `status`
- issue / revoke idempotency map（scope = 三 attested 字段 + key）

**刻意不进行：** digest、`issuedAt`、`expiresAt`、`fencedAt`、TTL、`executorRef`、`grantNonce`、origin、path。幂等比较是 **行内三元组逐项相等**，不发明 `prologue-dispatch-fence-issue-v1` fingerprint。

**inspect wire：** exact keys=`schemaVersion,ref`。`ref` = `ExactRef<"dispatch-fence">`，`revision=1`。命中则回七键 snapshot（含当前 live status）。缺行 → `FENCE_NOT_FOUND`。行在、attested 不符 → `FENCE_AUTHORITY_INVALID`。revoked 行 inspect **成功**回 `status=revoked`，不是错误。

**revoke wire：** exact keys=`schemaVersion,ref,idempotencyKey`。`active`→`revoked`；已 revoked 回同一 terminal snapshot。同 key 同 ref replay；同 key 换 ref → `FENCE_IDEMPOTENCY_CONFLICT`。缺行 → `FENCE_NOT_FOUND`。

**issue 幂等：** 同 attested + 同 key + 同三元组 → 同一 ref，不二次 CSPRNG。同 key 换三元组任一 → `FENCE_IDEMPOTENCY_CONFLICT`。

**private assert（不进 JS Port / 不进 IPC）：**

```text
assert_active(authority, fenceRefId, expectedEffectRef, expectedEffectRevision, expectedInputHash)
→ Ok | FENCE_NOT_FOUND | FENCE_AUTHORITY_INVALID | FENCE_REVOKED | FENCE_MISMATCH | FENCE_UNAVAILABLE
```

- 与 issue/inspect/revoke 同一 mutex
- **不读 Clock，不 promote**（表无 TTL）
- 先验 attested + 行存在 + `active`；`revoked` 直接 `FENCE_REVOKED`，比较=0
- `active` 后按 003-A-A 同一三元组相等：命中 `Ok`，任一不等 `FENCE_MISMATCH`
- 比的是 **私有行**，不是 caller snapshot。JS 七键投影不能替代 lookup
- 不读 Grant / lease / PolicyReceipt，不 touch

**12-008 同构、仍只是候选的姿势：** handshake `bind_transport`；每 attested 上限 candidate `16384`（抄 `MAX_ROWS_PER_AUTHORITY`，**未单独冻新数字**）；满则 `FENCE_UNAVAILABLE` 且零 mutation；restart 清空表与 replay，旧 ref 稳定 `FENCE_NOT_FOUND`。Host **不**为 fence 调 `Clock.sample()`；`CLOCK_UNSAFE` 不是 fence 码。

**错误码（集合已写，retry 表未冻）：**

`FENCE_INPUT_INVALID`、`FENCE_NOT_FOUND`、`FENCE_REVOKED`、`FENCE_MISMATCH`、`FENCE_AUTHORITY_INVALID`、`FENCE_IDEMPOTENCY_CONFLICT`、`FENCE_UNAVAILABLE`、`FENCE_PROTOCOL_INVALID`

003-A-A Domain 只发前四个里的 `INPUT_INVALID` / `REVOKED` / `MISMATCH`。后五个是 Host 产品才有。wire error exact keys 候选=`code,retry,recovery`；adapter 加 `operation=issue|inspect|revoke`。assert 的 `operation` 若未来需要只留在进程内。正文不得含 path / argv / origin / owner / raw hash preimage。

### 4.4 剩余 blocker

| Blocker | 当前缺口 | 唯一 owner | 本页状态 |
|---|---|---|---|
| `BLOCK-10-003-A-B-01` | 02-019 只冻 ID，**未**写出 fence 产品 exact union（对比 02-016 §4.3 / 02-008-B union20）。`lib.rs` / ACL toml / bridge / `dispatch_fence.rs` 路径未委托成 exact list | ITEM-02 产品半边；003-A 领取 | **closed**（[`WO-ITEM-02-020`](../../ITEM-02-runtime-host-storage/work-orders/WO-ITEM-02-020.md) 已冻 shared 16 条）。本页仍不得写产品 |
| `BLOCK-10-003-A-B-02` | Host `retry` / `recovery` 表未冻。12-008 `re_evaluate` 是 policy 语义，fence 不能抄 | 003-A Contract | **closed**（[`WO-ITEM-10-003-A-D`](./WO-ITEM-10-003-A-D.md)） |
| `BLOCK-10-003-A-B-03` | fence `ref.id` mint 字面未冻。只知 CSPRNG、须过 ExactRef id 字符集（无 `/`）、collision 有限次后 `FENCE_UNAVAILABLE` | 本表产品 WO | **closed**（[`WO-ITEM-10-003-A-D`](./WO-ITEM-10-003-A-D.md)） |
| `BLOCK-10-003-A-01` 产品半边 | 02-019 登记已关；三 JS command / 34/11 已由 [`003-A-F`](./WO-ITEM-10-003-A-F.md) 关闭 | [`003-A-F`](./WO-ITEM-10-003-A-F.md) | **表半边 A-E；JS command A-F。** 本页不得写产品 |
| `BLOCK-12-005-04` | fence 表 + JS 产品均已验收 | 12-005 consumer | **closed**（A-E 源 + A-F 产品）。12-005 整页仍 blocked |

Grant / `executorRef` / 10-003 整页 / 10-002 snapshot hash 仍 out of scope。

### 4.5 Shared union（已由 02-020 冻结）

ITEM-02 shared 16 条现见 [`WO-ITEM-02-020`](../../ITEM-02-runtime-host-storage/work-orders/WO-ITEM-02-020.md) §4.2。本页不再另列 candidate 路径。领取权见 [`WO-ITEM-02-021`](../../ITEM-02-runtime-host-storage/work-orders/WO-ITEM-02-021.md)：只有 [`003-A-F`](./WO-ITEM-10-003-A-F.md) `ready/ready` 后才能领取。

ITEM-10 语义（须 003-A-F 产品页点名）：`dispatch_fence.rs` handler 接线、`createTauriDispatchFencePort` TS adapter、Port 类型、focused TS test。**禁止**改 003-A-A `dispatch-fence-intent.ts` 另写比较。禁止占用 `FX-ITEM-10-001`～`008` / `FX-ITEM-10-003`。禁止改 `permissions/default.toml`。

本页产品 allowlist = **空**。

## 5. Contract

### CTR-ITEM-10-026（仍 candidate；本页只补 I/O，不去 candidate）

**Surface：** 未来 `DispatchFencePort.issue/inspect/revoke` + Rust private `assert_active` + 02-019 三 command。无 public facade。当前不可编码。

**输入 / 输出：** issue 五键 = 003-A-A 信封；inspect `{schemaVersion,ref}`；revoke `{schemaVersion,ref,idempotencyKey}`；成功七键 snapshot。assert 不进 Port。

**稳定错误：** §4.3 八个码。retry / recovery 与 mint 字面见 [`WO-ITEM-10-003-A-D`](./WO-ITEM-10-003-A-D.md) / CTR-ITEM-10-032。Domain 三码归 003-A-A。

**Mock / 消费方：** 未来 003-A 产品表与 12-005 / 13 same-command assert。Mock / JS snapshot / AtomicStore 不能证明权威。

**版本：** candidate `dispatch-fence-v1`。binding / mint 字面 / restart / assert / retry 表变化均须 security review。本页 blocker 全关且 003-A 页首 `ready/ready` 之前，不得去掉 candidate。

## 6. 行为与边界

- 只有 `prologue-host:default`：三 fence command 在 handler / mint 前 deny；existing 31 不变。
- 显式再授 `prologue-host:dispatch-fence` 且 manifest advertised：三 command 可达未来 handler；不自动获得 receipt / sandbox / network / touch。
- Host 不查 Effect ledger；只绑 decode 后的三元组。
- 禁止 JS 第二套 ledger、AtomicStore 过渡表、先 assert 再另一次 execute、把 snapshot 当通行证。
- N/A：secret。不 persist 到 Store。无 `Date`。无 digest。

## 7. 验收（当前不可跑）

本页通过标准是设计诚实且 **仍然 blocked**：

- [x] 02-019 command / ACL / factory 字面量已写入本页
- [x] issue / inspect / revoke / private assert 的剩余 blocker 已点名
- [x] 已写明不发明 digest / Clock `fencedAt` / AtomicStore 权威
- [x] `BLOCK-10-003-A-B-01` exact union（`WO-ITEM-02-020`）
- [x] `BLOCK-10-003-A-B-02` retry / recovery 表（`WO-ITEM-10-003-A-D`）
- [x] `BLOCK-10-003-A-B-03` mint 字面（`WO-ITEM-10-003-A-D`）
- [ ] 本页与 003-A 仍 `incomplete/blocked`；不得 `ready`
- [ ] 不得把 `BLOCK-12-005-04` 标关闭

## 8. 失败与恢复

需要发明 digest / `fencedAt` / 第四 JS command、把 AtomicStore 当表、写 `lib.rs`、把 003-A / 12-005 / 03-012 / 07-009 整页标 ready、或关 `BLOCK-12-005-04` 时停止 `contract_review`。试验代码不能反向冻结本节。

## 9. 开工顺序

1. 本页保持 `incomplete / blocked`。
2. `BLOCK-10-003-A-B-01/02/03` 已关。本页仍 `incomplete/blocked`：产品半边与 003-A 页首未 `ready/ready`。不得把本页标 ready。
3. 003-A 整页、10-003、12-005、03-012、07-009 保持 blocked。
4. 12-005 只有 003-A **产品** accepted 后才能关 `BLOCK-12-005-04`。

### leftover remaining unique（2026-08-24 M3；KEEP_BLOCKED）

本页产品 allowlist 仍 **空**。01/02/03 与 A-E/A-F 产品均已抽走。wrapping 空 I/O 盘点当 ready / typed Port / 第二事实源 **过薄**。**KEEP_BLOCKED。** 页首保持 `incomplete/blocked`。禁止 `003-A-B-A`。不得把 003-A / 12-005 整页标 ready。
