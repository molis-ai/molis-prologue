# WO-ITEM-02-029 — Host Authorization-Grant Topology Delegation

> 本页是 docs-only owner registration：冻结 additive optional authorization-grant topology 字面量、durable reserved-kind 表与 Host-internal lookup 缝。一次产品实现委托 [`WO-ITEM-10-003`](../../ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-003.md) **父页**（不得新建 `029-A` / `003-D`）。本页不写产品、不 mint Grant、不发明 `response-channel` ExactRef kind、不把 10-003 / 12-005 / 03-012 / 13-004 标 ready。accepted 拓扑在后继产品 accepted 前仍是 **44/14**。不是微 Domain。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-02` / `ACT-ITEM-02-029` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |
| 唯一目的 | 冻结 `authorization-grant@1` / 三 command / 三 method / explicit ACL / internal factory / reserved kind / crate-internal lookup，关闭 `BLOCK-10-003-02` 的 ITEM-02 登记半边 |
| 迁移分类 | `N/A / docs-only owner registration`；不复制 vendor 代码。分类对照 `02-019` fence 与 `02-027` file-write |

## 1. 功能与目标

Architecture §9 要求 one-shot `AuthorizationGrant`（expiry、single-use nonce、响应通道真实性）跨进程重启仍能验证；`authorized` 未进 fence 时 grant 失效、须重新求值。ITEM-02 拥有 Host capability / command / ACL / factory 与 SQLite reserved-kind。ITEM-10 拥有 Grant 行字段与 mint 语义。[`WO-ITEM-10-003`](../../ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-003.md) **不得**发明第 15 capability。accepted Host 现为 **44 commands / 14 capabilities**。闭集无 `authorization-grant@1`、无 grant command/ACL/`createTauri*Grant*` factory。13-004 `lookup_authorization_grant` 恒 `FILE_POLICY_DENIED` 且禁止造表。

本任务只登记并冻结：

- additive optional `authorization-grant@1`；
- 与 candidate Port 三方法 1:1 的 typed commands（**不含** Host-private lookup / nonce consume）；
- explicit-only ACL，与 default16 / root4 / receipt3 / relation4 / file-read4 / file-write2 / host-sandbox4 / model-network4 / dispatch-fence3 pairwise disjoint；
- Host composition = internal factory，**不加** `PrologueHost` field；
- durable reserved-kind SQLite 表（禁止 process-private HashMap / 003-A-E 空表）；
- crate-internal lookup 缝，供 13-004 消费；
- 产品 allowlist 为空；一次产品实现委托给 WO-ITEM-10-003 父页。

不交付 Grant 行字段、CSPRNG mint、nonce consume 体、response-channel proof type。不发明第四 JS command。不改变 accepted 44/14。不把 grant 塞进 default16 / receipt3 / fence3 / file-write2。

## 2. 必要背景与系统边界

Current source truth：`COMMAND_NAMES.len()==44`、`CAPABILITY_COMMANDS.len()==14`。`permissions/default.toml` 仍是 `prologue-host:default` 唯一 default ACL 事实源。

已验收同类 Host one-shot authority：`policy-receipt@1` 三 command（issue/inspect/revoke）；`dispatch-fence@1` 三 command（issue/inspect/revoke，private `assert_active` 不是 JS）。`file-write@1` 两 command 已在 accepted 44/14。CTR-ITEM-10-003 写死 Grant 绑定 owner、session、operation、Effect ref/revision、effect class、capability、implementation ref、`inputHash`、permission snapshot hash、expiry、single-use nonce、response-channel proof——**行字段仍归 ITEM-10，本页不冻列**。CTR-ITEM-10-004：`beginDispatch` 原子消费 nonce；那是 Host-private，不是 JS command。13-004 已有 crate-internal `lookup_authorization_grant(grant_id, revision)` stub。无已声明 `AuthorizationGrantPort`；candidate 三方法来自上述已验收 triad，不是猜 10-003 行字段。

`BLOCK-10-003-02` 三件外国事实：本页只关 **ITEM-02 grant 拓扑 + 跨重启 nonce 表权威** 登记半边。**response-channel proof owner/type 仍开**——无 `ExactRef<"response-channel">`；005-D/TIME `PendingResponseReceipt` 不是通道证明。本页不发明该 kind。

明确非目标：10-003 产品 / Grant 行 schema / response-channel ExactRef / 10-004 pair persist / 12-005 lease / 03-012 execute / 改 `lib.rs` / ACL toml / 把 10-003 / 003-A / 12-005 / 03-012 / 13-004 标 ready / 占用 `FX-ITEM-02-001`～`021` / `FX-ITEM-10-002` / `FX-ITEM-10-003`。

## 3. 架构位置与调用链

```text
future 10-003 allow → AuthorizationGrantPort.issue
→ internal createTauriAuthorizationGrantPort().issue|inspect|revoke
→ ITEM-02 typed bridge / explicit authorization-grant ACL
→ ITEM-10 语义 + ITEM-02 SQLite reserved-kind 表（本页不创建）
→ crate-internal lookup_authorization_grant 供 13-004 commit 消费（非 JS）
→ crate-internal nonce consume 供 future beginDispatch（非 JS，本页不冻函数名）
```

ITEM-02 只拥有 capability / command / bridge / ACL / closed envelope / factory 接线许可 / reserved-kind 表许可 / lookup 缝许可。ITEM-10 拥有 Grant 行字段、mint 比较与 consume 时机。无 public facade，无 generic invoke，无 JS `assert` / `lookup` / `consume` command。

## 4. 技术逻辑

### 4.1 冻结 IDs（字面量，不再是 candidate）

Capability ID 固定为 `authorization-grant@1`。依据：已验收 ExactRef kind `"authorization-grant"`（10-001 / 13-004-B / 16-001-CONFIRM）；capability 命名与 `dispatch-fence@1` / `policy-receipt@1` / `file-write@1` 同形。禁止 `grant@1` 或占用已用 id。

三命令必须与 candidate Port 1:1。candidate Port 名 `AuthorizationGrantPort`；ITEM-10 产品领取时声明 TS，本页不写接口体、不冻 snapshot 字段。禁止合并 issue/inspect。禁止把 lookup / nonce consume / private assert 登记成 JS command。

| Candidate Port 方法 | command（code-unit 字面量） | method（code-unit 字面量） |
|---|---|---|
| `issue` | `plugin:prologue-host\|authorization_grant_issue_v1` | `authorizationGrantIssue` |
| `inspect` | `plugin:prologue-host\|authorization_grant_inspect_v1` | `authorizationGrantInspect` |
| `revoke` | `plugin:prologue-host\|authorization_grant_revoke_v1` | `authorizationGrantRevoke` |

命令与 method 一一对应，无 alias。command-specific value 仍由 CTR-ITEM-10-003 拥有，本页不冻 payload / Grant 行字段 / mint 字面。

Permission set identifier 固定为 `authorization-grant`。Consumer 显式授权字符串固定为 `prologue-host:authorization-grant`。其 set 只含三个 `allow-authorization-grant-issue-v1` / `allow-authorization-grant-inspect-v1` / `allow-authorization-grant-revoke-v1`。未授权时 Tauri ACL 在 handler / mint 前拒绝。grant permission 不得自动获得 storage / root / receipt / relation / file-read / file-write / sandbox / network / fence 权限。

Factory 名固定为 `createTauriAuthorizationGrantPort`。返回值只暴露 `issue` / `inspect` / `revoke`。

accepted topology 在本页登记时为 **44/14**。10-003 整页 accepted 前，任何文档不得把 47/15 写成 accepted。

### 4.2 Disjoint 不变量（现在就生效）

下列集合 pairwise disjoint，本页不得改其 membership：

- `default16`
- `root4`
- `receipt3`（`policy_receipt_*_v1`）
- `relation4`
- `file-read4`
- `file-write2`（`file_prepare_patch_v1` / `file_commit_patch_v1`）
- `host-sandbox4`
- `model-network4`
- `dispatch-fence3`

三条 `authorization_grant_*_v1` 不与上列任一相等。

### 4.3 Durable 表 + Host-internal lookup（登记，不实现）

Architecture §9 禁止把 process-private HashMap / 003-A-E / 12-008 重启清空表当成可验证 approval transport。也禁止 JS Map / generic AtomicStore / 未验收 10-004 pair persist 冒充 nonce 权威。

本页冻结物理姿势，**不冻 CREATE TABLE 列**（列 = CTR-ITEM-10-003 行字段，ITEM-10 拥有）：

- reserved kind 字面 `authorization-grant`（与 ExactRef kind 同形；对照 `permission-snapshot` / `model-network-dispatch`）。
- 专用 SQLite 表，落在 `prologue-storage`，`open(path)` 后仍在。
- `atomic.rs` `reject_reserved_kind` 增加该 kind；generic `commit` / `list` = `RUNTIME_OPTIONS_INVALID`。generic `get` 可观察 raw 行但无 grant authority。
- Host-internal lookup 缝固定为已存在的 crate-internal `lookup_authorization_grant(grant_id, revision)`。13-004 **只消费**；缺表/未核实 → 保持 `FILE_POLICY_DENIED`。13-004 禁止造表。lookup **不得**消费 nonce。
- single-use nonce consume 是 crate-internal，不是 JS command，不是 13-004 lookup。函数名由 10-003 产品领取；本页不猜。
- `authorized` 无 fence → grant 失效（004-H `re-evaluate`）。表必须能 `revoke`；何时 revoke 归 ITEM-10。

**不得**发明 `ExactRef<"response-channel">`。该 proof owner/type 仍是 10-003 外国事实。

### 4.4 Host composition 与一次性委托

**Composition 已裁决：** 与 008-D / 018 / 019 / 027 相同，走 internal factory，不给 `PrologueHost` / public `createTauriHost` 加 field。不得把 grant 表塞进 Host field。`@prologue/sdk/host/tauri` 仍 `unavailable`。

本页产品 execution allowlist 为 **empty**：不创建或修改任何 `packages/**`、`crates/**`、config、lock 或 test source。不得改 `lib.rs`、ACL toml、Rust / TS 产品代码。不得改 44/14 长度字面量。

后继产品实现一次性委托给 **WO-ITEM-10-003 父页**（不是新字母页）。长期 shared owner 仍是 ITEM-02。10-003 **只有**页首同时为 `ready/ready` 时，才可领取 Host/storage 接线。本页关闭后 10-003 仍 `incomplete/blocked`（response-channel proof 仍开）。不得把 10-003 / 003-A / 12-005 / 03-012 / 13-004 标 ready。

## 5. Contract

### CTR-ITEM-02-002

本页消费 accepted `CTR-ITEM-02-002` 的 capability / command / ACL / closed envelope 规则，并沿用 CTR-ITEM-02-003/013/017 的 reserved-kind fail-closed 姿势。不新增 Item 级 CTR 正文。不冻 CTR-ITEM-10-003 行字段。

**Surface：** optional `authorization-grant@1` + §4.1 三 typed commands / methods + explicit `prologue-host:authorization-grant` ACL + internal `createTauriAuthorizationGrantPort` + reserved kind `authorization-grant` + crate-internal `lookup_authorization_grant`。不新增 public export。无 `PrologueHost` field。

**输入 / 输出：** bridge 继续 schema-1 envelope；command-specific value 由 CTR-ITEM-10-003 拥有。ITEM-02 只验证 envelope、capability/command truth 与 ACL。lookup 缺权威 → 既有 `FILE_POLICY_DENIED`。generic atomic 对该 reserved kind 在普通校验前拒绝。

**稳定错误：** existing Host transport 码保持 owner：`HOST_RESPONSE_INVALID`、`HOST_CAPABILITY_MISSING`、`HOST_COMMAND_MISSING`、`HOST_TRANSPORT_UNAVAILABLE`。ITEM-10 Grant / ITEM-13 file 码保持各自 owner。本页不发明新 code。

**Mock / 消费方：** 直接消费者是未来 10-003 typed adapter 与 13-004 lookup。Mock 不能证明 Host ACL、跨重启 nonce 或 response-channel。无本页 fixture；禁止占用 `FX-ITEM-02-001`～`021`、`FX-ITEM-10-002`、`FX-ITEM-10-003`。

**版本：** capability/command/permission 与 wire schema 均为 v1。Host protocol 仍 `1.0`。改变三命令、把 lookup/consume 做成 JS command、ACL 分离、Host field、process-private 表或 default/root/receipt/relation/file-read/file-write/fence membership 均须 ITEM-02+10 Contract review。

## 6. 行为与边界

- 当前任何产品写入越界。
- Consumer 只有 `prologue-host:default`：三 grant commands 必须在 handler / mint 前 deny；existing 44 行为逐项不变。
- Consumer 显式再授予 `prologue-host:authorization-grant` 且 manifest advertised：三 commands 可达未来 ITEM-10 handlers；不自动获得 receipt/fence/file-write/sandbox/network/touch。
- 日志 / error 不得含绝对路径、secret、owner body、nonce 原文、response-channel 材料。
- N/A secret：本页不 persist 产品行。N/A JS clock：不读 `Date`。
- 本页关闭 `BLOCK-10-003-02` 的 ITEM-02 登记半边，**不**把 10-003 / 003-A / 12-005 / 03-012 / 13-004 标 ready。
- response-channel proof 仍无 owner/type。10-003 消费本页后 **仍不能** 把 ask→authorized 标 ready。

## 7. 验收

本页是 docs-only registration。下列只证明 registration，不构成 10-003 产品已交付。

`cwd` 仓库根：

```bash
node scripts/check-docs.mjs
node scripts/check-architecture.mjs --verify-only
```

- [x] 本页产品 allowlist 为空；没有修改 `packages/**`、`crates/**`、config / lock。
- [x] accepted 44/14 与 default16 未被本页改写成新 accepted 拓扑。
- [x] capability / 三 command / 三 method / permission set / factory / reserved kind / lookup 缝已是冻结字面量。
- [x] Host composition = internal factory；无 `PrologueHost` field；无 JS lookup/consume/assert command。
- [x] 未发明 `ExactRef<"response-channel">`；未冻 Grant 行列。
- [x] 已一次委托给 WO-ITEM-10-003 父页；`BLOCK-10-003-02` 的 ITEM-02 半边可关。10-003 页首仍 `incomplete/blocked`。

## 8. 失败与恢复

本 registration 没有产品副作用。若有人发明未登记 command、把 grant 写入 default16 / receipt3 / fence3 / file-write2、把 lookup/consume 做成 JS command、给 Host 加 grant field、用 HashMap / 003-A-E 空表冒充跨重启 transport、绑 10-004 pair persist、发明 `response-channel` kind、新建 `029-A` / `003-D`、或把 10-003 / 12-005 / 03-012 / 13-004 标 ready，立即停止并回到本页做最小纠偏。

## 9. 开工顺序

1. 本页 `ready/ready`，只做 docs-only registration，不写产品。
2. `BLOCK-10-003-02` 的 ITEM-02 拓扑 + durable 表登记半边关闭。10-003 页首保持 `incomplete/blocked`（response-channel proof 仍开）。
3. 只有 10-003 页首同时为 `ready/ready` 时，执行者才领取一次产品 write。
4. 10-003 accepted 前，accepted topology 数字仍是 44/14。
