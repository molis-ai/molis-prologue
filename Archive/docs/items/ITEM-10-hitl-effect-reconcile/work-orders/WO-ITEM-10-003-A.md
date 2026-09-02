# WO-ITEM-10-003-A Host-private dispatch fence readiness

> 本页是 ACT-ITEM-10-003 的 **003-A** 设计入口：按已验收 [`WO-ITEM-12-008`](../../ITEM-12-policy-sandbox/work-orders/WO-ITEM-12-008.md) 的 issue / inspect / revoke + process-private `assert_active` 模型，写出 dispatch fence 的最小 Host 权威表。**本页是 readiness 设计，不是开工授权。** 页首保持 `incomplete / blocked`。不得把 10-003 / 10-002 / 12-005 / 03-012 整页标 ready。不得发明 digest、不得用 AtomicStore / JS Map 当 fence 权威。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-10` / `ACT-ITEM-10-003` 切片 `10-003-A` / candidate `CTR-ITEM-10-026` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Host-private `dispatch-fence` mint / lookup / persist / same-command assert。**不覆盖** Effect application 整页、Grant、expiry deny、unknown reconcile、12-005 lease、012 execute |
| 已完成前置 | `WO-ITEM-10-001` `done/accepted`（reducer 只贴 caller `fenceRef`）；`WO-ITEM-12-008` `done/accepted`（authority 姿势） |
| 直接后继 | 10-003 整页 / 10-002 / 12-005 / 03-012 仍 blocked。ITEM-02 须先做 docs-only 拓扑登记 |
| 迁移分类 | `全新实现`；对齐 12-008 Host-private 表，不复制 Adeptify |

## 0. 当前结论

**不可开始开发整页。** 10-001 已写死：`begin-dispatch` 命令闭集只有 `{kind, effectRef, fenceRef}`，reducer 不认证、不 mint。12-005 `BLOCK-12-005-04` 要的是 Host 在同一 native command 里复验 **current Effect revision + inputHash + fence**。独立切片 [`WO-ITEM-10-003-A-A`](./WO-ITEM-10-003-A-A.md) 已验收 issue 信封 + Domain `assert_active` 比较半边。独立切片 [`WO-ITEM-10-003-A-C`](./WO-ITEM-10-003-A-C.md) 已验收 inspect/revoke 信封 + Domain revoke 转移。独立切片 [`WO-ITEM-10-003-A-B`](./WO-ITEM-10-003-A-B.md) 写 Host 表剩余 I/O blocker；`BLOCK-10-003-A-B-01` 已由 [`WO-ITEM-02-020`](../../ITEM-02-runtime-host-storage/work-orders/WO-ITEM-02-020.md) 关闭。独立切片 [`WO-ITEM-10-003-A-D`](./WO-ITEM-10-003-A-D.md) 已验收 retry 表 + mint 字面。独立切片 [`WO-ITEM-10-003-A-E`](./WO-ITEM-10-003-A-E.md) 已验收 Host-private 表 + private assert。JS Port / 三 command 已由 [`WO-ITEM-10-003-A-F`](./WO-ITEM-10-003-A-F.md) 验收；accepted 拓扑 34/11。本页整页仍开（Grant / `executorRef` / 10-003 service）。不得把本页或 10-003 标 ready。`BLOCK-12-005-04` 源+产品已关；12-005 整页仍 blocked。

### 2026-08-23 leftover 核对（03-010 leftover structuredOutput.finalize 产品之后；不冻）

03-010 leftover `structuredOutput.finalize` 已交付。本轮再核 Grant / `executorRef` / 10-003 service：

- wrapping leftover-pin finalize 当 Grant mint **过薄**。10-003 Grant 半边已关。
- wrapping leftover-pin A-F 三 command 再当产品 **过薄**。
- wrapping leftover-pin 当 `executorRef` **过薄**。不得发明 digest。
- **KEEP_BLOCKED。** 不得把 10-003 / 10-003-A / 12-005 / 03-010 整页标 ready。

### leftover remaining unique（2026-08-24 M3；KEEP_BLOCKED）

本 leftover remaining unique 仍是 Grant/`executorRef` 整页 service。A-A～A-F 已关。10-003 父页 Grant mint 已 `ready/done`：wrapping 父页 Grant 当 003-A 产品 **过薄**。`executorRef` / `effect-executor` 仍不在已验收 Effect record，本页不得发明。wrapping A-F 三 command 再当产品 **过薄**。**KEEP_BLOCKED。** 页首保持 `incomplete/blocked`。禁止 `003-A-G`。不得把 10-003-A / 12-005 整页标 ready。

## 1. 功能与目标

给 future `beginDispatch` 一条 12-008 同构的 Host-private fence：

1. Host 在 attested owner / runtime / epoch 下 **mint** `ExactRef<"dispatch-fence">`（revision=`1`）。
2. 行内只绑定 **已验收 Effect record 已有字段**：`effectRef`、`effectRevision`（= `ExactRef.revision`）、`inputHash`。
3. JS 只能 `inspect` 安全投影；native executor 只能在同一 command 内调 private `assert_active`。
4. `revoke` 与 Host restart 之后旧 ref 不再是权威。

明确非目标：改 10-001 record / edge table；计算 10-002 identity / permission-snapshot hash；签发 PolicyReceipt / Grant / sandbox lease；发明 `executorRef` / `grantNonceConsumed` / Clock `fencedAt` 为第一刀必填；AtomicStore / ITEM-06 当 fence 表；JS Map 当 dispatch truth；012 Host execute。

## 2. 必要背景与系统边界

| 已验收事实 | 本页怎么用 |
|---|---|
| 10-001 `fenceRef?: ExactRef<"dispatch-fence">` | 只接收 Host 已 mint 的 ref；shape-only 对象不是权威 |
| 10-001 `begin-dispatch` 拒绝 extra grant/policy/hash | fence issue 必须先发生；reducer 只贴 ref |
| 10-001 `inputHash` 已在 Effect record | fence 行原样绑定，不在本页发明预像 |
| 10-001 revision=`1..2147483647` | `effectRevision` 必须等于该 record revision |
| 12-008 Host-private receipt 表 | 复用 issue/inspect/revoke/assert/restart/idempotency/capacity 姿势，不复制 receipt 语义 |
| 12-005-A apply 信封 | 只证明 sandbox apply 输入；不替代 fence |

10-002 的 permission-snapshot hash **不是** 本页第一刀绑定项。fence 证明「这张 Effect 行在这次 Host epoch 已被 fenced」，不证明 identity 公式。不得借本页发明 snapshot digest。

## 3. 架构位置与调用链

```text
future 10-003 beginDispatch（本页不实现）
→ Host DispatchFencePort.issue({ effectRef, effectRevision, inputHash, idempotencyKey })
→ ITEM-02 typed bridge + 02-019 已冻 dispatch-fence ACL
→ Host-private 表 mint fence ref + bind effect/revision/inputHash
→ 10-001 begin-dispatch 只贴该 ref
→ future 12-005 / 13 native command 内：
   12-008 assert_active_policy_receipt
   + 本页 assert_active_dispatch_fence(effectRef, revision, inputHash)
   + lease / 物理事实
   + touch
```

ITEM-10 拥有 fence 语义与 private assert 字段。ITEM-02 拥有 capability / command / ACL / factory 登记。ITEM-12 不签发 fence。无 10→12→10 环。

## 4. Blockers

| Blocker | 当前缺口 | 唯一 owner | 本页状态 |
|---|---|---|---|
| `BLOCK-10-003-A-01` | 没有 `dispatch-fence@1` / 三 command / explicit ACL / internal factory 的 ITEM-02 docs-only 登记。比照 `WO-ITEM-02-016` / `02-018` | ITEM-02 Host topology | **登记半边已由 02-019 关闭。产品半边已由 [`003-A-F`](./WO-ITEM-10-003-A-F.md) 关闭（34/11）。** 本页不得标 ready |
| `BLOCK-10-003-A-02` | Grant / `grantNonceConsumed` 无 accepted source | 后继 10-003 Grant 半边 | **out of scope**。第一刀 fence 行不含 grant 字段 |
| `BLOCK-10-003-A-03` | `executorRef` / `effect-executor` 不在已验收 Effect record | 10-003 整页 service | **out of scope**。assert 不比较 executor |
| `BLOCK-10-003-A-04` | 10-003 整页 prepare/adjust/expiry deny/unknown reconcile 未设计 | 10-003 父页 | **out of scope** |
| `BLOCK-10-003-A-05` | 12-005 产品接线锁整页 ready | 12-005 / 02-016 | **consumer**。本页 accepted 之前 12-005-04 保持 open |

`BLOCK-10-002-02` 不阻塞本页设计：fence 不写入 snapshot hash。但 10-002 / 10-003 整页仍不得标 ready。

## 5. Candidate Contract（未冻结，不可实现）

### CTR-ITEM-10-026（candidate）

**Surface：** 未来 internal `DispatchFencePort.issue/inspect/revoke` 与 Rust private `assert_active`。无 public facade。当前不可编码。

**已冻 ITEM-02 字面量（[`WO-ITEM-02-019`](../../ITEM-02-runtime-host-storage/work-orders/WO-ITEM-02-019.md)，不再是 candidate）：**

| Port 方法 | command | method |
|---|---|---|
| `issue` | `plugin:prologue-host\|dispatch_fence_issue_v1` | `dispatchFenceIssue` |
| `inspect` | `plugin:prologue-host\|dispatch_fence_inspect_v1` | `dispatchFenceInspect` |
| `revoke` | `plugin:prologue-host\|dispatch_fence_revoke_v1` | `dispatchFenceRevoke` |

Capability=`dispatch-fence@1`。Permission set=`dispatch-fence`。Consumer 显式授权=`prologue-host:dispatch-fence`。Set 只含 `allow-dispatch-fence-issue-v1` / `allow-dispatch-fence-inspect-v1` / `allow-dispatch-fence-revoke-v1`。Factory=`createTauriDispatchFencePort`，不加 `PrologueHost` field。private assert 不是 JS command。accepted 拓扑仍 31/10。

Host 表 mint / inspect / revoke / private assert 的剩余 I/O（retry 表、mint 字面、exact union）见 [`WO-ITEM-10-003-A-B`](./WO-ITEM-10-003-A-B.md)。本页不把那些缺口标成已冻。

**第一刀只绑定：**

```ts
interface IssueDispatchFenceInputV1 {
  readonly schemaVersion: 1;
  readonly effectRef: ExactRef<"effect">;
  readonly effectRevision: number; // 1..2147483647，等于 current record revision
  readonly inputHash: `sha256:${string}`; // 原样绑定 10-001 已有键
  readonly idempotencyKey: string; // 13/12-008 Host safe-ASCII 1..256
}

type DispatchFenceStatusV1 = "active" | "revoked";

interface DispatchFenceSnapshotV1 {
  readonly schemaVersion: 1;
  readonly fenceVersion: "dispatch-fence-v1";
  readonly ref: ExactRef<"dispatch-fence">;
  readonly effectRef: ExactRef<"effect">;
  readonly effectRevision: number;
  readonly inputHash: `sha256:${string}`;
  readonly status: DispatchFenceStatusV1;
}

interface DispatchFencePort {
  issue(input: unknown): Promise<DispatchFenceSnapshotV1>;
  inspect(ref: unknown): Promise<DispatchFenceSnapshotV1>;
  revoke(input: unknown): Promise<DispatchFenceSnapshotV1>;
}

// Host 私有，不进 JS Port：
// assert_active(authority, fenceRef, expectedEffectRef, expectedEffectRevision, expectedInputHash)
```

**权威：** 唯一 owner 是 `HostState` 内 process-private fence 表。Ref 由 Host CSPRNG mint。AtomicStore、ITEM-06、JS cache、caller 构造的 `ExactRef<"dispatch-fence">` 都不是权威。Host restart 清空表；旧 ref 稳定 `FENCE_NOT_FOUND`。

**assert：** 与 issue/inspect/revoke 同一 mutex。先验 attested authority/epoch 与 row `active`，再逐项比较 `effectRef` / `effectRevision` / `inputHash`。mismatch / revoked / missing → closed error，future executor=0。不读 Grant、lease、PolicyReceipt，不 touch，不把 assert 结果经 IPC 做成可重放通行证。

**候选错误（未冻 retry 表）：** `FENCE_INPUT_INVALID`、`FENCE_NOT_FOUND`、`FENCE_REVOKED`、`FENCE_MISMATCH`、`FENCE_AUTHORITY_INVALID`、`FENCE_IDEMPOTENCY_CONFLICT`、`FENCE_UNAVAILABLE`、`FENCE_PROTOCOL_INVALID`。正文不得含 path / argv / origin / owner / raw hash preimage。

**刻意不进第一刀：** `executorRef`、`grantNonceConsumed`、Clock `fencedAt`、TTL、`canonicalInputHash` 第二公式、permission snapshot hash。这些若未来需要，必须另写 owner 页，不能由实现者补猜。

**版本：** candidate `dispatch-fence-v1`。binding / mint / restart / assert 字段变化均须 security review。ITEM-02 登记 + 本页 blocker 全关之前，不得去掉 candidate，不得改页首为 `ready`。

## 6. 行为与边界

- same authority + same issue key + 同三元组 replay 同一 ref，不二次 mint。
- 同 key 换 `effectRef` / revision / `inputHash` → idempotency conflict。
- revoke winner 之后 `assert_active` 恒 0 success。
- 10-001 `begin-dispatch` 仍只贴 ref；没有 Host 行的 ref 在 native assert 失败。
- 禁止 JS 第二套 ledger、AtomicStore 过渡表、先 assert 再另一次 execute。

**产品 allowlist：** 空。本页不得创建 `packages/**`、`crates/**`、fixture 或测试。未来产品必须先有 ITEM-02 docs-only 登记，再由 10-003 父页或后继切片一次领取。禁止占用 `FX-ITEM-10-003` 整页 crash fixture 号做本切片冒充。

## 7. 验收（当前不可跑）

本页通过标准是设计完整且 **仍然 blocked**：

- [x] 写出与 12-008 同构的 mint/lookup/persist/assert 目标
- [x] 绑定字段只引用 10-001 已有键
- [x] 列出 ITEM-02 登记与 Grant/executor 为精确 blocker
- [x] ITEM-02 docs-only 登记 accepted（02-019）；§5 已填 command / ACL 字面量
- [x] Host 表 I/O：retry / mint / union / 表产品已由 A-B/D/E + 02-020 关闭
- [x] JS Port / 三 command 已由 [`003-A-F`](./WO-ITEM-10-003-A-F.md) 验收
- [x] `BLOCK-12-005-04` 源+产品已关；12-005 整页仍 blocked
- [ ] 本页不得改为 `ready`（Grant / `executorRef` / 10-003 service 仍开）

## 8. 失败与恢复

需要改 10-001 edge、发明 snapshot digest、把 10-003 / 10-002 / 12-005 / 03-012 整页标 ready、或写 Host 产品时停止 `contract_review`。试验代码不能反向冻结本节 candidate。

## 9. 开工顺序

1. 本页保持 `incomplete / blocked`。
2. ITEM-02 登记半边已由 02-019 关闭；§5 已填字面量。
3. [`003-A-B`](./WO-ITEM-10-003-A-B.md) 写清 Host 表剩余 I/O blocker。那些缺口关掉之前，不得把本页标 `ready / blocked`。
4. 10-003 父页仍要补 prepare/adjust/expiry/unknown。fence 表不是完整 ACT-003。
5. 12-005 只有本页产品 accepted 后才能关 `BLOCK-12-005-04`。
