# WO-ITEM-12-005 Host Sandbox Lease Readiness Audit

> 本文件是本 Work Order 的唯一技术需求书。Current-byte audit 已把已知边界、候选最小切片和真实前置写清，但四个 authority/source seam 尚未全部由各自 owner 接受，因此仍不可开发整页。独立切片 [`WO-ITEM-12-005-A`](./WO-ITEM-12-005-A.md) 已验收：只编译 §4.1 apply 五键信封。独立切片 [`WO-ITEM-12-005-B`](./WO-ITEM-12-005-B.md) 已验收：只编译 revoke 三键 + 收窄 assert 五键。独立切片 [`WO-ITEM-12-005-C`](./WO-ITEM-12-005-C.md) 已验收 Host-private lease 表 + private `assert_active` 半边；不挂 `lib.rs`，不改 34/11。**表半边已抽完，不得再切同构表。** lease **产品接线**已由独立切片 [`WO-ITEM-12-005-D`](./WO-ITEM-12-005-D.md) 领取并落地 02-016 §4.3。**2026-08-19 leftover 否决新建 `WO-ITEM-12-005-E`**（字母 E 空闲；不要用 G）：per-touch / same-command assert 不是可独立观察的零 touch 半边。独立切片 [`WO-ITEM-12-005-LIVE`](./WO-ITEM-12-005-LIVE.md) 领取 leftover **`assert_active` 成功四键 Domain** 半边（不是 005-C wrap，不是 inspect 九键，不是 `005-E`）。本页页首仍 `incomplete/blocked`，**不得把本页标 ready。**

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-12` / `ACT-ITEM-12-005` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M3` |
| Contract / fixture | candidate `host-sandbox-v1` / `FX-ITEM-12-003`；均未冻结 |
| 迁移分类 | `全新实现`；Adeptify 有 raw permission checker 与 macOS script-specific `sandbox-exec`，没有 Runtime-bound lease、Host-verifiable Policy/fence binding 或通用 assert protocol；只作行为参考，不复制源码 |

## 1. 功能与目标

候选最小结果是一个 internal `HostSandboxPort`：真实 Host 诚实报告当前可证明的sandbox boundary，按 Runtime identity、authorized root、mode和capability digest签发最多5分钟的ephemeral lease，并在每个native path/process/network touch中把lease、Policy、Effect、dispatch fence、canonical target与实际物理事实作为同一Host线性化检查。任一事实缺失、过期、revoked、改变或不可证明时，physical executor count必须为0。

本次只完成readiness设计审计，不实现整页产品。apply 信封 Domain 半边已由 [`WO-ITEM-12-005-A`](./WO-ITEM-12-005-A.md) 关闭。revoke / 收窄 assert Domain 半边已由 [`WO-ITEM-12-005-B`](./WO-ITEM-12-005-B.md) 关闭。Host-private 表半边已由 [`WO-ITEM-12-005-C`](./WO-ITEM-12-005-C.md) 抽完并验收（不挂 `lib.rs`，34/11 不变）。**不得再切同构 Host-private 表。** lease 产品接线已由 [`WO-ITEM-12-005-D`](./WO-ITEM-12-005-D.md) 领取 02-016 §4.3。**不得再领 §4.3，不得新建 005-E。** 本页页首仍不是 ready。当前输入仍不足以让整页 Host 产品安全签发 OS/same-command lease，所以本页不把候选 Port 冒充 frozen Contract，也不把`ExactRef` shape冒充执行权。

### 1.1 Adeptify窄调研结论

定点读取了Adeptify current `adeptify-next/client-core/ts/tool/permission.ts`与macOS `nexus_local_script_sandbox.rs`。前者是raw checker chain/path字符串检查；后者是特定JavaScript child的Seatbelt/profile wrapper。两者均没有Prologue所需的owner/runtime/Host epoch、lease TTL/revoke、PolicyReceipt/Effect/fence绑定、通用authorized-root capability或same-command assert+touch。

因此classification=`全新实现`。可以借鉴macOS capability unavailable时fail closed、partial setup不报告success的方向；不得复制raw path、shell/command string、exception正文、alwaysAllow bypass、script harness或源码。若未来复制任何Adeptify实现，必须先走ITEM-30 `VENDOR.md`登记，本WO当前不授权。

## 2. 必要背景与系统边界

WO-001～004已`done/accepted`，只提供pure policy domain/evaluator/profile projection和internal rule-set Admin；它们没有产生`PolicyReceipt`、Effect/dispatch fence、authorized-root grant或Host sandbox transport。Current accepted ITEM-02 Host是exact 16个Tauri command、6类capability与一个`PrologueHost` method set；没有sandbox capability、command、bridge、ACL、Port或Rust workspace member。`crates/prologue-sandbox`也不存在。

更重要的是，current candidate `ApplySandboxInput`只有runtime/mode/capability digest，无法为`workspace_write`绑定Host-owned authorized root；candidate `AssertCapabilityInput`只有几个ExactRef和caller target fingerprint，Host既不能证明PolicyReceipt/fence真实且current，也不能阻止JS构造形状合法的ref。单独先调`assert()`、再由另一个JS/Host call执行还存在revoke/target change TOCTOU，不能算physical enforcement。

明确非目标：public `runtime.permissions`、profile current/default/precedence、rule-set dereference、再次求值policy、approval UI/grant/ledger、Effect reducer、authorized-root picker/file/process/network executor、hard-deny corpus、完整container/VM/namespace隔离、Windows/Linux adapter、Mock冒充真实Host、API Report、ITEM-33/34及任何产品代码。

## 3. 架构位置与调用链

目标调用链必须是：

```text
Runtime startup
→ accepted ITEM-02 verified Host identity + honest capability negotiation
→ accepted ITEM-13 ACT-001 authorized-root grant (opaque ref; Host retains path)
→ HostSandboxPort.apply(mode, rootRef, expected capability digest, ttl, key)
  → trusted Tauri sandbox transport
  → Rust lease owner + macOS adapter
→ candidate lease bound to owner/runtime/host epoch/root/mode/capabilities

Effect prepare → accepted ITEM-12 logical decision → frozen PolicyReceipt owner
→ accepted ITEM-10 beginDispatch → durable current dispatch fence
→ ITEM-13 native file/process or network-owner native executor command
  → inside the same native command and before first touch:
     authoritative PolicyReceipt/Effect/fence lookup
     + lease/root/capability/target/physical-fact assert
     + actual touch
  → bounded Host enforcement/execution receipt
→ ITEM-10 receipt/reconciliation
```

`HostSandboxPort.assert`若最终保留，只能返回“本次Host内检查已经发生”的bounded fact；该receipt不能授权后续独立调用。Production consumer必须调用与native touch同一command/critical section内的Rust assertion primitive。ITEM-13 ACT-001是WO-005的root prerequisite；ITEM-13 file/process WOs仍是WO-005的后置consumer，不形成循环。

### 3.1 Current real blockers

| Blocker | Current evidence | 最短owner解锁 |
|---|---|---|
| `BLOCK-12-005-01` Policy authority source已解除 | WO-ITEM-12-008现`ready/done/accepted`；exact20 source、Host进程私有authority、TTL/restart/idempotency/capacity与private active-assert均current | 无剩余动作；本WO只消费accepted Host-private assert seam，shape-only ref或caller object仍无authority |
| `BLOCK-12-005-02` authorized root authority已解除 | WO-ITEM-13-001现`ready/done/accepted`；union22自动门、fresh review及真实selected/cancel Gate4均通过，20/7 root authority source current | 无剩余动作；本WO只消费accepted opaque root grant/inspect/revoke seam，file/process后续仍消费本WO |
| `BLOCK-12-005-03` Host transport/topology登记半边 | **registration half closed**（WO-ITEM-02-016 `ready/ready`）：已冻 `host-sandbox@1`、四 command/method、`prologue-host:host-sandbox`、internal `createTauriHostSandboxPort`、与 default16/root4/receipt3/relation4/file-read4 disjoint。产品半边领取权 = [`005-D`](./WO-ITEM-12-005-D.md) | 04 已关。**§4.3 唯一领取切片是 005-D**，不是本页。本页页首保持 `incomplete/blocked`，**不得领 §4.3**；不得用 Mock/JS sandbox 代替 Host lease |
| `BLOCK-12-005-04` dispatch authority没有accepted source | [`003-A-E`](../../ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-003-A-E.md) 表 + private assert；[`003-A-F`](../../ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-003-A-F.md) 三 JS command / 34/11。003-A 整页仍开。same-command 可调 `DispatchFenceState.assert_active` | **closed**（源 + 产品）。接线半边已由 005-D 关。12-005 整页仍 blocked：OS / same-command+touch / digest 预像仍开，且不得用 03-012 倒逼 ready |

`BLOCK-12-005-03` 登记半边已由 WO-ITEM-02-016 关闭。**apply 信封 Domain 半边已由 [`WO-ITEM-12-005-A`](./WO-ITEM-12-005-A.md) 关闭**。**revoke / 收窄 assert Domain 半边已由 [`WO-ITEM-12-005-B`](./WO-ITEM-12-005-B.md) 关闭**：不发明 digest，不写 `executorRef`。**Host-private 表 + private assert 半边已由 [`WO-ITEM-12-005-C`](./WO-ITEM-12-005-C.md) 抽完**。**不得再切同构表。** lease **产品接线**已由 [`005-D`](./WO-ITEM-12-005-D.md) 领取 02-016 §4.3。`BLOCK-12-005-04` 已关。本WO保持`incomplete/blocked`。不得把本页标 ready。

### 3.2 2026-08-19 leftover：否决 005-E（per-touch / same-command assert）

字母 **`E` 空闲**。本轮只核对 leftover 的 per-touch / same-command assert：**不建 `WO-ITEM-12-005-E`。不要用 `G`。** 不得把 12-005 / 03-012 / 03-010 / 05-008 / 13-004 整页标 ready。不得再切同构 Host-private 表。不得再领 02-016 §4.3。不得发明 `expectedCapabilityDigest` 预像、origin/path 进 JS、OS `sandbox-exec`。不得开放写 / 命令 / 网络 Tool touch。不得改 012-S～V 产品。不得抢 [`WO-ITEM-03-012-W`](../../ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012-W.md) 的 Host IP 表。

**已关半边（不是本轮新切片）：** 005-A apply Domain；005-B revoke + 收窄 Domain assert；005-C 表 + `pub(crate) assert_active`；005-D 四 command 接线。`BLOCK-12-005-01`～`04` 均已关。

**为何不能冻 005-E：**

1. **过薄。** `SandboxLeaseState.assert_active` 已在 crate 内可被同一 native command 连调；005-D `handle(..., "assert")` 已把 JS 五键解到该函数。再冻「同一 command 内复验 lease N 次、仍 0 touch」只是复包 005-C/D，没有新的独立可观察产品行为。CommandGuard / touch-slot / 把两份已冻信封拉链到一起，同样过薄。
2. **真 leftover 不能在零 touch 下独立关闭。** §4.2 第 5～6 步要求：同一 native command 内权威读取 current PolicyReceipt、Effect revision、executor 与 dispatch fence，再读 lease/root/capability/revoke/expiry/epoch，**立刻**复验该 executor 拥有的物理事实（symlink / DNS / redirect / executable+argv）并 touch；assert 与 touch 之间不得回到 JS。这必须 `executorRef`、`targetFingerprint` 预像或 OS / live DNS / 写触点。本轮禁止发明这三项，也禁止发网。005-C 明确不得 `use` `dispatch_fence` / `policy_receipt` / `authorized_root`；lease+Policy+fence 组合归 13-004 / 03-012 的 consumer command，不是 12 侧再包一层 assert。
3. **主链路写闸仍开。** 下一刀是 live write。005-D 只关「lease 产品不可达」。`BLOCK-13-004-02` 剩余是 13-004 未来 write command 在 same-command 内调用**已有** `assert_active` 再 atomic replace。12+13 写闸未关前不得开放 send。`BLOCK-03-012-02` 的 per-touch + 实际 executor 组合仍开；012-W 只冻单地址分类、不查 DNS，本页不抢该表。

| 外国 owner | 当前缺口 | 与本页关系 | 本页动作 |
|---|---|---|---|
| ITEM-10 fence **产品**（003-A） | A-E/A-F 已验收。003-A 整页仍开（Grant / `executorRef`） | 04 已关 | 不得把本页标 ready |
| ITEM-02 sandbox 接线（02-016 §4.3） | 005-D 已领取十七路径 | 接线半边已关 | **不得再领 §4.3** |
| ITEM-13 write（13-004） | same-command assert+touch 仍开；004-B `sandboxLeaseRef` 只是 kind | **后继 consumer。** 写闸未关 | 不得冻 touch；不得把 13-004 / 本页标 ready |
| ITEM-03 execute（03-012） | 012-W 冻 IP 分类（不查 DNS）；per-touch + live send 仍开 | **后继。** 写闸未关前不得开放 send | 不得冻 execute / origin / path；不得占用 `012-G`；不得抢 012-W |
| digest 预像 | `expectedCapabilityDigest` 无公式 | 本页继续原样绑定 | **不得发明预像** |
| OS adapter | 005-D 诚实 `osAdapter="none"`；`prologue-sandbox` 不存在 | P1 / 整页 | 不得实现 `sandbox-exec` |

依赖方向固定：`005-D lease 接线 → 13-004 same-command assert+write → 之后才谈 03-012 send`。禁止倒过来用 send 或 07-009 逼本页 ready。整页 `ready/ready` 仍禁止。

### 3.3 2026-08-19 leftover 核对（本轮；不冻）

本轮对照 005-D accepted、012-Y planted resolver、13-004-A/B Domain 信封后再次核对：**仍否决 `005-E`。字母 E 仍空。不要用 G。** 不解 blocker，不把页首改为 ready。不得再切同构 Host-private 表，不得再领 §4.3，不得接线 execute → planted resolver。

| 候选半边 | 裁决 | 理由 |
|---|---|---|
| 零 touch same-command 再 assert N 次 | **过薄** | 005-C `assert_active` + 005-D JS `assert` 已可达。CommandGuard / 拉链两份信封不解 leftover |
| per-touch + 物理复验 | **不能冻** | 必须 `executorRef` / `targetFingerprint` 预像或 OS / live DNS / 写触点。本轮禁止发明这三项，也禁止发网 |
| OS `sandbox-exec` / `prologue-sandbox` | **不能冻** | 005-D 诚实 `osAdapter="none"`。007-B 是 P1，不是本 leftover 半边 |
| `expectedCapabilityDigest` 预像 | **不能冻** | 无公式。继续原样绑定 |
| 13-004 write command 内 assert+touch | **后继，不在本页冻** | 004-A/B 已抽完不依赖 lease 的 Domain 信封。真 leftover 是 13 的 Host write command 调已有 `assert_active` 再 atomic replace。本页不得代写 13 Host，不得把 13-004 标 ready |
| execute → 012-Y planted resolver | **禁止** | §5.2.4 要求 per-touch 在 DNS 之前。012 leftover 已否决先接线 |

过期事实（关不了本 leftover，只纠正下游引用）：`BLOCK-12-005-01`～`04` 均已关。27-008 原文仍写「03 topology / 04 fence 仍开」已过期；真缺口是 OS / same-command+touch / digest 预像，外加 27 自己的未登记 `app-data@1`。13-004 `BLOCK-13-004-02` 原文「lease 产品未领 02-016」已过期：005-D 已领取；剩余只是 same-command assert+touch。

本 leftover 没有产品 allowlist、没有新 CTR/FX。页首保持 `incomplete/blocked`。

### 3.4 2026-08-23 leftover 核对（本轮；不冻）

对照 13-004 父页 `ready/done`、03-012 planted live send `ready/done`、005-A/B/C/D/LIVE 均 `ready/done`：**仍否决 `005-E`。字母 E 仍空。不要用 G。** 不解 blocker，不把页首改为 ready。不得再切同构 Host-private 表，不得再领 §4.3，不得实现 OS `sandbox-exec`，不得发明 digest 预像。

过期事实（关不了本 leftover，只纠正下游引用）：13-004 same-command `assert_active`+SWAP 已关；03-012 same-command `assert_active`+planted send 已关。08-004 leftover 原文「12-005 挡住 loop activate」过期半边：Turn lease activate 不消费 sandbox lease。真 12 剩余仍是 OS isolation（007-B P1）/ digest 预像 / FX-ITEM-12-003 物理 ASSERT-*。三者都不能在本 leftover 诚实冻成独立 12 产品。

| 候选半边 | 裁决 | 理由 |
|---|---|---|
| 零 touch same-command 再 assert | **过薄；005-E 仍否决** | 005-C/D 已可达。13-004/03-012 已是 consumer |
| 父页标 ready（P0 lease 已接线） | **不能冻** | FX-ITEM-12-003 / OS isolation / digest 预像仍开。不得把 `osAdapter="none"` 写成 isolation |
| OS `sandbox-exec` / `prologue-sandbox` | **不能冻** | 007-B P1。本 leftover 禁止发明 |
| `expectedCapabilityDigest` 预像 | **不能冻** | 无公式。005-A 原样绑定 |

本 leftover 没有产品 allowlist、没有新 CTR/FX。页首保持 `incomplete/blocked`。不得把 12-005 / 007-B / 08-004 整页因本核对标 ready。

### 3.5 2026-08-23 leftover 核对（03-010 leftover settle 之后；不冻）

03-010 leftover settle 已关。本轮再核 OS isolation：

- **仍否决 `005-E`。字母 E 仍空。** OS `sandbox-exec` / `prologue-sandbox` 是 007-B P1。005-D 诚实 `osAdapter="none"`。不得把 `osAdapter="none"` 写成 isolation。
- wrapping `assert_active` 过薄。digest 预像仍无公式。FX-ITEM-12-003 物理 ASSERT-* 仍开。
- 不解 blocker，不把页首改为 ready。不得把 12-005 / 007-B / 03-010 / 13-004 整页标 ready。

### 3.6 2026-08-23 leftover 核对（13-004 leftover writeCount=1 之后；不冻）

13-004 leftover 公共 SWAP `writeCount=1` 已关。本轮再核 OS isolation：

- **仍否决 `005-E`。字母 E 仍空。** OS `sandbox-exec` / `prologue-sandbox` 是 007-B P1。005-D 诚实 `osAdapter="none"`。不得把 `osAdapter="none"` 写成 isolation。
- wrapping `assert_active` 过薄。digest 预像仍无公式。FX-ITEM-12-003 物理 ASSERT-* 仍开。
- 不解 blocker，不把页首改为 ready。不得把 12-005 / 007-B / 13-004 / 24-009 整页标 ready。

### 3.7 2026-08-23 leftover 核对（03-010 leftover structuredOutput.finalize 之后；不冻）

03-010 leftover `structuredOutput.finalize` 已交付。13-004 leftover HOLD hash / `writeCount=1` 已消费 same-command `assert_active`。本轮再核 OS isolation / digest 预像：

- wrapping leftover-pin `structuredOutput.finalize` 当 OS isolation **过薄**。
- wrapping leftover-pin 当 `expectedCapabilityDigest` 预像 **过薄**。无公式。005-A 原样绑定。
- wrapping leftover-pin 当 `prologue-sandbox` / OS `sandbox-exec` **过薄**。007-B P1。005-D 诚实 `osAdapter="none"`。不得把 `osAdapter="none"` 写成 isolation。
- wrapping `assert_active` 当 `005-E` **过薄**（已否决）。**仍否决 `005-E`。字母 E 仍空。不要用 G。**
- FX-ITEM-12-003 物理 ASSERT-* 仍开；必须 `executorRef` / `targetFingerprint` 预像或 OS / live DNS / 写触点。本轮禁止发明这三项。
- **KEEP_BLOCKED。** 本 leftover 没有产品 allowlist、没有新 CTR/FX。页首保持 `incomplete/blocked`。不解 blocker，不把页首改为 ready。不得把 12-005 / 007-B / 13-004 / 03-010 整页标 ready。

### 3.8 2026-08-24 M3 leftover-check（13-008-A / 14-008 leftover unique 冻结之后；不冻）

13-008-A leftover unique 只冻 Memory Mock AuthorizedRoot；14-008 leftover unique 只冻 catalog-only tool-search。二者都不关本页 OS / digest 预像 / FX-ITEM-12-003 物理 ASSERT-*。

- **仍否决 `005-E`。字母 E 仍空。不要用 G。** wrapping `assert_active` 过薄。
- OS `sandbox-exec` / `prologue-sandbox` 是 007-B P1。005-D 诚实 `osAdapter="none"`。不得把 `osAdapter="none"` 写成 isolation。
- `expectedCapabilityDigest` 预像仍无公式。FX-ITEM-12-003 物理 ASSERT-* 仍须 `executorRef` / live DNS / 写触点。本轮禁止发明。
- **KEEP_BLOCKED。** 页首保持 `incomplete/blocked`。不得把 12-005 / 007-B 整页标 ready。

## 4. 技术逻辑

### 4.1 解锁后必须冻结的最小数据

**已冻 Domain 信封（不可由实现者改键）：**

- apply：[`005-A`](./WO-ITEM-12-005-A.md) `schemaVersion, rootRef, mode, expectedCapabilityDigest, ttlMs, idempotencyKey`（digest **原样绑定**，无预像）
- revoke：[`005-B`](./WO-ITEM-12-005-B.md) `schemaVersion, ref, idempotencyKey`（`ref.kind=sandbox-lease`）
- assert 第一刀：[`005-B`](./WO-ITEM-12-005-B.md) `schemaVersion, policyReceiptRef, effectRef, effectRevision, dispatchFenceRef`。**不含** `executorRef` / `expectedCapabilityDigest` / `canonicalInputHash` / `targetFingerprint` / `capability`

**已冻 Host-private 表切片（[`005-C`](./WO-ITEM-12-005-C.md) / CTR-ITEM-12-021；不是整页 Port）：**

- apply/inspect snapshot：`schemaVersion, leaseVersion, ref, rootRef, mode, expectedCapabilityDigest, issuedAtMonotonicMs, expiresAtMonotonicMs, status`
- private `assert_active` 成功四键：`schemaVersion, leaseVersion, ref, status`
- 九码表见 005-C。005-C 不改 34/11。接线见 [`005-D`](./WO-ITEM-12-005-D.md)。**不得再切同构表。**

下面仍是 candidate，不是当前可实现 Contract：

```ts
type ProvenSandboxBoundary =
  | "authorized-root-read"
  | "authorized-root-write"
  | "process-executable-argv"
  | "network-default-deny"
  | "network-egress-policy";

interface ApplySandboxInputV1 {
  readonly schemaVersion: 1;
  readonly rootRef: ExactRef<"authorized-root">;
  readonly mode: SandboxMode;
  readonly expectedCapabilityDigest: `sha256:${string}`;
  readonly ttlMs: number; // safe integer 1..300_000
  readonly idempotencyKey: string;
}

interface HostAssertionBindingV1 {
  readonly schemaVersion: 1;
  readonly policyReceiptRef: ExactRef<"policy-receipt">;
  readonly effectRef: ExactRef<"effect">;
  readonly effectRevision: number;
  readonly dispatchFenceRef: ExactRef<"dispatch-fence">;
  readonly executorRef: ExactRef<"effect-executor">;
  readonly canonicalInputHash: `sha256:${string}`;
  readonly capability: CapabilityDescriptor;
  readonly targetFingerprint: `sha256:${string}`;
}
```

最终owner还必须冻结`HostSandboxCapabilitiesV1`、`SandboxLeaseV1`、`AssertSandboxInputV1`、`HostEnforcementReceiptV1`和`RevokeSandboxInputV1`的exact own keys、Rust wire casing、bounds、canonical bytes与decoder。Lease至少绑定Host-attested owner/runtime/host instance-or-epoch、authorized-root exact revision、mode、capability digest、proven boundaries、issued/expiry monotonic time、revocation epoch和revision。任何字段若只来自JS caller而Host不复验，设计不得签ready。

### 4.2 Fixed control order

解锁后的control order必须固定为：

1. TS adapter对outer/own-data/exact-key/dense-array/ref/digest/ttl/key做bounded安全校验；Proxy/accessor/symbol/inherited/extra/missing均在invoke前拒绝。
2. 检查adapter lifecycle ready、same verified owner/runtime、accepted sandbox capability和exact command；无fallback。
3. Rust从Host-attested session派生owner/runtime/host epoch，不信任payload里的身份字段。
4. `apply`在一个lease state owner内检查current root grant、mode support、capability digest与TTL；idempotency same-key/same-input replay原lease，changed input conflict；partial OS setup清理失败把该boundary置unavailable且不返回lease。
5. Native executor在同一command内重算actual target/canonical input，authoritatively读取current PolicyReceipt、Effect revision、executor与dispatch fence，再读取lease/root/capability/revoke/expiry/epoch。
6. 所有逻辑事实通过后，立即复验symlink/DNS/redirect/executable+argv等该executor拥有的物理事实并执行touch；assert与touch之间不得回到JS或释放authorization linearization。
7. 返回只含refs、digests、enum、monotonic duration/status和实际proven-boundary集合的bounded receipt；不含path、argv、URL query/header、rule body、owner、OS profile正文或raw cause。
8. `revoke`和assert/touch由同一Host state owner线性化；revoke winner后executor=0，touch winner只证明已经发生的本次touch，不能成为可重放authority。

禁止的替代实现：JS-only sandbox、把cwd/path prefix当root confinement、先assert后另一次execute、shape-only ExactRef验证、Host相信caller capability digest/target fingerprint、lease跨restart恢复、TTL>5分钟、last-write-wins revoke、shell/eval、`danger_full_access`等于bypass、Mock/Seatbelt availability冒充full OS isolation。

### 4.3 Candidate state machine

```text
absent → applying → active
applying → absent(clean failure) | quarantined(cleanup uncertain)
active → expired | revoked | invalidated(root/capability/host epoch drift)
expired/revoked/invalidated → terminal for that exact lease ref
Host restart → all prior lease refs invalid; new handshake + root inspect + apply required
```

同idempotency key只在同一Host epoch重放同一apply/revoke result；新Host不把旧unknown operation猜成success。Lease terminal state不复活，续期若未来需要必须另立Contract，不得把`apply`静默当renew。

## 5. Contract

### CTR-ITEM-12-005

**Surface：** candidate internal `host-sandbox-v1` / `HostSandboxPort`的`capabilities/apply/assert/revoke`与Rust lease/assert primitive；当前未冻结、不可实现或消费。Public facade、ITEM-13 executor、ITEM-10 ledger不归本WO。Host-private 表切片见 [`005-C`](./WO-ITEM-12-005-C.md) / CTR-ITEM-12-021；该切片不使本节去掉 candidate。

**输入 / 输出：** 已确认的最小输入必须包含第4.1节root/mode/capability/TTL/idempotency及Policy/Effect/fence/executor/input/target binding；输出必须是Host-minted ephemeral lease或bounded enforcement/revocation receipt。Exact key set、Host authority token/lookup方式、wire protocol和receipt schema等待第3.1节四个owner seam accepted，不能由执行者补猜。

**稳定错误：** 候选closed集合为`SANDBOX_INPUT_INVALID`、`SANDBOX_UNAVAILABLE`、`SANDBOX_MODE_UNSUPPORTED`、`SANDBOX_CAPABILITY_CHANGED`、`SANDBOX_APPLY_FAILED`、`SANDBOX_CLEANUP_UNCERTAIN`、`SANDBOX_LEASE_EXPIRED`、`SANDBOX_LEASE_REVOKED`、`SANDBOX_ASSERT_MISMATCH`、`SANDBOX_AUTHORITY_INVALID`、`SANDBOX_PROTOCOL_INVALID`；category/retry/recovery及与accepted Host transport error的映射尚待owner correction冻结。任何error均不得包含raw input/cause/path/argv/URL/profile/owner。

**Mock / 消费方：** future Mock只能用production parser/state machine和virtual monotonic clock模拟logical lease，capability truth必须标`test-logical-only`；不能关闭Tauri/Rust/native boundary gate。真实消费者是ITEM-13 file/process与network owner的native executor、ITEM-10 receipt/reconcile；JS/public不能把assert receipt当authority。

**版本：** candidate schema/protocol=`host-sandbox-v1`。root/identity/authority binding、TTL/epoch/revoke/linearization、capability truth、wire command、error或receipt字段改变均为security Contract review。剩余ITEM-02 sandbox topology与ITEM-10 Effect/fence owner correction accepted后，本节才能去掉candidate并将设计状态改为`ready`。

## 6. 行为与边界

安全边界固定：Host身份、root真实路径、OS profile、process/network state与authoritative receipt/fence lookup只在Host；JS只持opaque refs/digests/safe enums。Sandbox与Approval独立求交，hard deny始终有效；`danger_full_access`只是一种mode request，Host不支持或policy/fence无效时仍deny。P0只列实际经过native conformance证明的boundary，完整namespace/container/VM/OS isolation属于P1。

并发边界固定：apply/revoke/lease lookup共用单一Host state owner；两次changed-input same key conflict；two revoke同exact input replay；revoke-vs-assert/touch只有一个线性化顺序。单独assert成功不能保证未来touch，production必须same-command。取消/timeout发生在touch前则executor=0；touch后transport unknown由ITEM-10 reconcile，禁止自动重放。

### 6.1 解锁后的candidate exact write allowlist

只有在第3.1节owner corrections显式接受shared topology与source dependencies后，才可把以下清单冻结为implementation allowlist：

1. `packages/sdk/src/policy/ports/host-sandbox-port.ts`
2. `packages/sdk/src/host/tauri/policy.ts`
3. `packages/sdk/test/fixtures/item-12/lease-lifecycle.v1.json`
4. `packages/sdk/test/item-12/p0/host-sandbox-port.test.ts`
5. `crates/prologue-sandbox/Cargo.toml`
6. `crates/prologue-sandbox/src/lib.rs`
7. `crates/prologue-sandbox/src/lease.rs`
8. `crates/prologue-sandbox/tests/lease_contract.rs`

当前这不是开工授权：`crates/Cargo.toml` registration、ITEM-02 Host contract/manifest/bridge/plugin/build/ACL/tests与ITEM-10/13 source均归外部owner correction，不能由WO-005越权修改；correction未给出最终command/transport symbol前，上述8文件也不得创建。始终deny public/barrel/API Report、profile/Admin/evaluator accepted source、approval UI/ledger reducer、file/process/network executor、hard-deny、Mock、package/lock、ITEM-33/34、其他Item docs/source与vendor copy。005-C 已关其本页 allowlist。[`005-D`](./WO-ITEM-12-005-D.md) 领取 02-016 §4.3 十七路径 + 12 侧 Port/adapter；**不得**领取本节 `crates/prologue-sandbox/**` 四文件。整页不是 `ready/ready` 前，不得把本节 8 文件或 OS crate 写成已实现，也不得再开同构表切片。

## 7. 验收

### 7.1 Closed fixture plan

`FX-ITEM-12-003`最终必须是hand-authored closed JSON，root exact keys固定为`schemaVersion,fixtureId,protocolVersion,caseCount,mutantCount,cases,mutants`，literal candidate为`1,"FX-ITEM-12-003","host-sandbox-v1",16,8`。Parser从`unknown`验证own-data exact keys、dense arrays、IDs/order、全部input/expected/error/counter；不得用`as Fixture`、production output生成expected或只检查case count。

16个case ID/order candidate固定为：

| 类别 | Case IDs | 必须消费的oracle |
|---|---|---|
| capability/apply 5 | `CAP-HONEST-PARTIAL`、`APPLY-WORKSPACE`、`APPLY-TTL-ONE`、`APPLY-TTL-MAX`、`APPLY-REPLAY` | exact capability truth、lease binding、1/300000边界、same-key replay及Host/OS call count |
| assert/touch 4 | `ASSERT-READ`、`ASSERT-WRITE`、`ASSERT-PROCESS`、`ASSERT-NETWORK-DENY` | same-command authority/root/target/physical fact检查、exact receipt或deny、executor count |
| invalid/security 3 | `INVALID-CLOSED-SHAPE`、`INVALID-AUTHORITY`、`INVALID-TARGET-DRIFT` | exact stable code、IPC/OS/executor=0、raw canary absent |
| recovery/concurrency 4 | `EXPIRED`、`REVOKED`、`HOST-RESTART`、`REVOKE-VS-TOUCH` | terminal state、new handshake requirement、one linearized winner、no replayed effect |

8个mutant ID/order candidate固定：`M01-trust-caller-capability-digest`、`M02-ttl-over-five-minutes`、`M03-lease-survives-host-restart`、`M04-revoked-lease-asserts`、`M05-shape-only-authority`、`M06-assert-then-separate-touch`、`M07-overclaim-full-isolation`、`M08-raw-cause-or-invalid-executes`。每行必须有`expectedKilled:true`并由独立test-only behavioral mutant真实kill；不能复制production实现再加flag。

Fixture IDs/types只是为了封闭未来验收面；外部owner尚未冻结的field/value不得现在写入JSON。不得占用本 ID 写半成品 fixture。005-C 使用 `FX-ITEM-12-017`，不得占用本 ID。

### 7.2 Direct gate plan

`cwd=/Users/yijunwang/code/prologue`，环境至少`CI=1,NO_COLOR=1`，expected exit均`0`。以下是owner correction后必须定稿的direct argv；当前缺失source/commands，所以不得运行并声称通过：

| ID | direct argv | timeout | proves / current blocker |
|---|---|---:|---|
| `VAL-ITEM-12-017` | `["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-12/p0/host-sandbox-port.test.ts"]` | 240000ms | 16 cases/8 mutants、closed decoder、TS lifecycle；source未创建 |
| `VAL-ITEM-12-018` | `["node","node_modules/typescript/bin/tsc","--noEmit","--pretty","false","--noEmitOnError","--target","ES2024","--lib","ES2024,DOM,DOM.Iterable","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/policy/ports/host-sandbox-port.ts","packages/sdk/src/host/tauri/policy.ts","packages/sdk/test/item-12/p0/host-sandbox-port.test.ts"]` | 180000ms | exact TS surface；external symbols未冻结 |
| `VAL-ITEM-12-019` | `["cargo","test","--manifest-path","crates/Cargo.toml","-p","prologue-sandbox","--test","lease_contract"]` | 360000ms | Rust lease/epoch/revoke/macOS boundary；workspace member未登记 |
| `VAL-ITEM-12-020` | owner correction须给出exact ITEM-02 Tauri plugin/ACL/bridge focused argv | 360000ms | real registered commands/ACL/attested identity/authority lookup；当前不存在，不能猜path |
| `VAL-ITEM-12-021` | `["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-12/p0/policy-domain.test.ts","packages/sdk/test/item-12/p0/policy-evaluator.test.ts","packages/sdk/test/item-12/p0/permission-profile.test.ts","packages/sdk/test/item-12/p0/permission-rule-set-admin.test.ts"]` | 420000ms | accepted WO-001～004 regression |
| `VAL-ITEM-12-022` | `["git","diff","--check","--","<final exact allowlist from owner corrections>"]` | 30000ms | final scoped diff；placeholder必须先被exact paths替换 |

### 7.3 Definition of Done

- [ ] `BLOCK-12-005-01～04`各自有collision-free owner Work Order、frozen Contract、accepted source与direct gate；无聊天约定或plain object替代。
- [ ] 本页candidate types/error/wire/allowlist已按accepted owner symbols修订为exact，设计与执行状态均可合法改为`ready`。
- [ ] Host attested identity、authorized root、PolicyReceipt/Effect/fence authority在same native command中验证；shape-only refs、JS cache和assert-then-execute均被测试杀死。
- [ ] `FX-ITEM-12-003` closed 16/16 cases、8/8 behavioral mutants全部真实消费/kill；expected/error/counters/canary无闲置字段。
- [ ] TTL 1/300000、expiry/revoke/restart/capability/root drift、partial cleanup、response loss与revoke-vs-touch边界通过；invalid时IPC/OS/executor exact 0。
- [ ] Capability/receipt只声称native gate实际证明的P0 boundary，Mock与macOS availability不冒充P1 isolation。
- [ ] Final exact allowlist与全部direct gates通过；无public/Admin/profile/evaluator/approval UI/ledger reducer/ITEM-13 executor/network/hard-deny/ITEM-33/34/vendor越界。

## 8. 失败与恢复

当前失败恢复是“不开始整页产品实现”：任何实验source都不能反向冻结本页 Contract，应留在本页 allowlist 之外并由其 owner 处置。005-C 表半边已抽完；不得再按其姿势切第二张表。§4.3 只许 [`005-D`](./WO-ITEM-12-005-D.md) 领取，且已领取。**不得新建 005-E。** 本页页首 `ready/ready` 前，本页不得再领 §4.3、创建 `crates/prologue-sandbox`、占用 `FX-ITEM-12-003` 或使用 Mock 证明 OS isolation。

未来运行时：apply在OS setup前失败为zero lease；partial setup可证明清理完成才返回`SANDBOX_APPLY_FAILED`，不能证明则quarantine该boundary并返回`SANDBOX_CLEANUP_UNCERTAIN`。Host restart、root revision/capability digest/revocation epoch变化立即invalidates旧lease。Touch前失败不产生effect；touch后transport/crash未知不自动重放，交ITEM-10 reconcile。Rollback不能撤销已发生external effect，只能revoke未来使用并以new Effect重新evaluate/approve/fence。

## 9. 开工顺序

1. ITEM-13 authorized-root/root guard与ITEM-12 PolicyReceipt authority均已accepted；ITEM-02 已用 WO-ITEM-02-016 冻结 sandbox IDs（登记半边），WO-ITEM-02-019 冻结 dispatch-fence IDs（登记半边）。`BLOCK-12-005-04` 已关。独立切片 [`005-C`](./WO-ITEM-12-005-C.md) 已关 Host-private 表半边。**不得再切同构表。** [`005-D`](./WO-ITEM-12-005-D.md) 是 §4.3 唯一领取切片且已领取。**leftover 否决 005-E。** 本页保持 `incomplete/blocked`。
2. 本页页首仍须 `ready/ready` 后，设计owner才回到本页，以真实 OS/same-command+touch symbols 替换剩余 candidate。**不得用 03-012 execute 缺口倒逼本步。** 005-D accepted 不解本步。12+13 写闸未关前不得开放 send。
3. 合格Runtime只能按最终本页实现一个最小lease/apply/assert/revoke vertical slice；不得顺手实现profile/public/Admin、approval UI/ledger reducer、ITEM-13 executor、network policy、hard-deny 或 03-012 Host execute。
4. 任一owner seam仍缺失、final implementation必须修改未授权shared file、或same-command authority无法证明时保持blocked并回owner correction，不能以fixture/Mock/JS签名绕过。
5. Handoff只报告changed paths、16/16 cases、8/8 mutants、direct gates、capability truth、migration=`全新实现`、无vendor copy及未决项；不生成artifact/evidence/checksum/manifest或模型绑定。
