# WO-ITEM-02-016 — Host Sandbox Topology Delegation

> 本页是 docs-only owner registration：冻结 additive optional sandbox topology 字面量，并把一次产品实现委托给 WO-ITEM-12-005。本页不写产品、不实现 lease、不把 12-005 标 ready。accepted 拓扑在本页后继产品 accepted 前仍是 31/10。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-02` / `ACT-ITEM-02-016` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |
| 唯一目的 | 冻结 `host-sandbox@1` / 四 command / 四 method / explicit ACL / internal factory，关闭 12-005 `BLOCK-12-005-03` 登记半边 |
| 迁移分类 | `N/A / docs-only owner registration`；不复制 vendor 代码 |

## 1. 功能与目标

WO-ITEM-12-005 需要 future native executor 在 touch 前验证 Host-minted sandbox lease。accepted Host 现为 **31 commands / 10 capabilities**（default16 + root4 + receipt3 + relation4 + file-read4，含 handshake）。没有 sandbox capability、command、bridge method、ACL 或 `sandbox.rs`。

本任务只登记并冻结：

- additive optional `host-sandbox@1`；
- 与 `HostSandboxPort` 四方法 1:1 的 typed commands；
- explicit-only ACL，与 default16 / root4 / receipt3 / relation4 / file-read4 pairwise disjoint；
- Host composition = internal factory，**不加** `PrologueHost` field；
- 产品 allowlist 为空；一次产品实现委托给 WO-ITEM-12-005。

不交付 lease 表、TTL、OS profile、same-command assert+touch，不发明第五 command，不改变 accepted 31/10，不把 sandbox 塞进 default16 / root4 / receipt3 / relation4 / file-read4。

## 2. 必要背景与系统边界

Current source truth：Tauri adapter contract 与 `COMMANDS` exact 31，capability 闭集含 accepted `file-read@1`。`permissions/default.toml` 仍是 `prologue-host:default` 唯一 ACL 事实源。

WO-ITEM-02-008-A/B/C/D、WO-ITEM-13-001/002/003、WO-ITEM-12-008、WO-ITEM-12-009-A 均 `done/accepted`。12-005 仍 `incomplete/blocked`：本页只关 `BLOCK-12-005-03` **登记半边**。`BLOCK-12-005-04` 已关。§4.3 领取权在 005-D。**不得**把 12-005 整页标 ready。

明确非目标：lease schema / `ApplySandboxInputV1` / `HostAssertionBindingV1`、macOS Seatbelt、`crates/prologue-sandbox`、ITEM-10 fence、ITEM-13 executor、JS/Memory sandbox、Mock 冒充 OS isolation、改 `lib.rs` / ACL toml / 产品代码、roadmap 由执行者改写、把 10-002 / 12-005 / 13-004 / 27-008 标 ready。

## 3. 架构位置与调用链

```text
future ITEM-10 beginDispatch / ITEM-13 native executor（本页不存在）
→ internal createTauriHostSandboxPort().capabilities|apply|assert|revoke
→ ITEM-12 TS closed input（本页不冻）
→ ITEM-02 typed bridge / explicit host-sandbox ACL
→ ITEM-12 Rust lease/assert（sandbox.rs 或 prologue-sandbox；本页不创建）
→ Host-minted ephemeral lease / bounded enforcement receipt
```

ITEM-02 只拥有 capability / command / bridge / ACL / closed envelope / factory 接线许可。ITEM-12 拥有 lease TTL/epoch/revoke、Policy/Effect/fence binding 与 OS adapter。无 public facade，无 generic invoke。

## 4. 技术逻辑

### 4.1 冻结 IDs（字面量，不再是 candidate）

Capability ID 固定为 `host-sandbox@1`。四命令必须与 `HostSandboxPort` 方法 1:1，禁止合并 apply/assert，禁止加入 touch/execute。

| Port 方法 | command（code-unit 字面量） | method（code-unit 字面量） |
|---|---|---|
| `capabilities` | `plugin:prologue-host\|host_sandbox_capabilities_v1` | `hostSandboxCapabilities` |
| `apply` | `plugin:prologue-host\|host_sandbox_apply_v1` | `hostSandboxApply` |
| `assert` | `plugin:prologue-host\|host_sandbox_assert_v1` | `hostSandboxAssert` |
| `revoke` | `plugin:prologue-host\|host_sandbox_revoke_v1` | `hostSandboxRevoke` |

命令与 method 一一对应，无 alias、generic invoke 或 payload discriminant switch。command-specific value 仍由 CTR-ITEM-12-005 拥有，本页不冻。

Permission set identifier 固定为 `host-sandbox`。Consumer 显式授权字符串固定为 `prologue-host:host-sandbox`。其 set 只含四个 `allow-host-sandbox-capabilities-v1` / `allow-host-sandbox-apply-v1` / `allow-host-sandbox-assert-v1` / `allow-host-sandbox-revoke-v1`。未授权时 Tauri ACL 在 handler / lease 前拒绝。

005-D 已领取并落地 §4.3。产品测试拓扑是 38/12；正式 accepted 投影待主 Session。12-005 整页 accepted 仍禁止。

### 4.2 Disjoint 不变量（现在就生效）

下列集合 pairwise disjoint，本页不得改其 membership：

- `default16`：accepted `handshake_v1` + 15 business；`permissions/default.toml` exact 16
- `root4`：`root_inspect_v1` / `root_reauthorize_v1` / `root_request_v1` / `root_revoke_v1`
- `receipt3`：`policy_receipt_inspect_v1` / `policy_receipt_issue_v1` / `policy_receipt_revoke_v1`
- `relation4`：`permission_rule_set_reference_inspect_v1` / `permission_rule_set_tombstone_v1` / `permission_snapshot_get_v1` / `permission_snapshot_publish_v1`
- `file-read4`：`file_list_v1` / `file_find_v1` / `file_grep_v1` / `file_read_text_v1`

四条 `host_sandbox_*_v1` 不与上列任一相等。host-sandbox permission 不得自动获得 storage / root / receipt / relation / file-read / process / network 权限。

### 4.3 Host composition 与一次性委托

**Composition 已裁决：** 与 008-C/D 相同，走 internal factory，不给 `PrologueHost` / public `createTauriHost` 加 field。

- Factory 名固定为 `createTauriHostSandboxPort`。
- 返回值只暴露 `capabilities` / `apply` / `assert` / `revoke`。
- 不得把 lease 表或 OS adapter 塞进 JS `PrologueHost` field。005-D 必须把 005-C 表挂进 Rust `HostState`（不是 JS field）。
- `@prologue/sdk/host/tauri` 仍 `unavailable`；本接线不等于 release activation。

本页产品 execution allowlist 为 **empty**：不创建或修改任何 `packages/**`、`crates/**`、config、lock 或 test source。不得改 `lib.rs`、ACL toml、Rust / TS 产品代码。不得创建 `crates/prologue-sandbox`。

后继产品实现一次性委托给 **[`WO-ITEM-12-005-D`](../../ITEM-12-policy-sandbox/work-orders/WO-ITEM-12-005-D.md)**。长期 shared owner 仍是 ITEM-02。12-005 整页页首保持 `incomplete/blocked`，**不得**领取本节。005-D **只有**页首同时为 `ready/ready` 时，才可在一个串行 diff 内写：

Shared Host/plugin（本页授权，**005-D** 领取）：

1. `packages/sdk/src/host/contract.ts`（**零** `PrologueHost` field）
2. `packages/sdk/src/host/manifest.ts`
3. `packages/sdk/src/host/tauri/bridge.ts`
4. `packages/sdk/src/host/tauri/adapter.ts`
5. `packages/sdk/test/item-02/tauri-host-adapter.contract.test.ts`
6. `crates/prologue-host-contract/src/lib.rs`
7. `crates/prologue-host-contract/tests/fixtures/protocol-v1.bundle.json`
8. `crates/prologue-host-contract/tests/protocol_v1.rs`
9. `crates/prologue-host-tauri/build.rs`
10. `crates/prologue-host-tauri/permissions/host-sandbox.toml`
11. `crates/prologue-host-tauri/permissions/autogenerated/commands/host_sandbox_capabilities_v1.toml`
12. `crates/prologue-host-tauri/permissions/autogenerated/commands/host_sandbox_apply_v1.toml`
13. `crates/prologue-host-tauri/permissions/autogenerated/commands/host_sandbox_assert_v1.toml`
14. `crates/prologue-host-tauri/permissions/autogenerated/commands/host_sandbox_revoke_v1.toml`
15. `crates/prologue-host-tauri/permissions/autogenerated/reference.md`
16. `crates/prologue-host-tauri/src/lib.rs`（只允许 additive `mod sandbox;` + `HostState.sandbox` + handshake bind + 四 handler / `policy()` 九臂）
17. `crates/prologue-host-tauri/tests/plugin_contract.rs`

禁止改 `permissions/default.toml`、`authorized-root.toml`、`policy-receipt.toml`、`permission-snapshot-relation.toml`、`file-read.toml`、public `host/tauri.ts`、package/API Report。ITEM-12 语义 / fixture 由 005-D 自行点名。**禁止**创建 `crates/prologue-sandbox`。

### 4.4 2026-08-19 leftover：§4.3 唯一领取切片 = 005-D

01～04 已关，但 12-005 整页因 OS adapter / same-command touch / digest 预像仍开，页首保持 `incomplete/blocked`。**005-D 是 §4.3 十七路径的唯一领取切片**；整页 ready 仍禁止。005-D accepted 后才写 38/12。005-D **不解** `BLOCK-03-012-02` 整行。

## 5. Contract

### CTR-ITEM-02-002

本页消费 accepted `CTR-ITEM-02-002` 的 capability / command / ACL / closed envelope 规则，不新增 Item 级 CTR 正文。

**Surface：** optional `host-sandbox@1` + §4.1 四 typed commands / methods + explicit `prologue-host:host-sandbox` ACL + internal `createTauriHostSandboxPort`。不新增 public export。

**输入 / 输出：** bridge 继续 schema-1 envelope；command-specific value 由 CTR-ITEM-12-005 拥有。ITEM-02 只验证 envelope、capability/command truth 与 ACL。

**稳定错误：** existing Host transport 码保持 owner：`HOST_RESPONSE_INVALID`、`HOST_CAPABILITY_MISSING`、`HOST_COMMAND_MISSING`、`HOST_TRANSPORT_UNAVAILABLE`。ITEM-12 lease / assert 码保持 ITEM-12 owner。

**Mock / 消费方：** 直接消费者是未来 12-005 typed adapter 与 ITEM-13 native executor。Mock 不能证明 Host ACL、lease 或 OS isolation。

**版本：** capability/command/permission 与 wire schema 均为 v1。Host protocol 仍 `1.0`。改变四命令、ACL 分离、Host field 或 default/root/receipt/relation/file-read membership 均须 ITEM-02+12 Contract review。

## 6. 行为与边界

- 当前任何产品写入越界。
- Consumer 只有 `prologue-host:default`：四 sandbox commands 必须在 handler / lease 前 deny；existing 31 行为逐项不变。
- Consumer 显式再授予 `prologue-host:host-sandbox` 且 manifest advertised：四 commands 可达 ITEM-12 handlers；不自动获得 root/receipt/relation/file-read/touch。
- 日志 / error 不得含绝对路径、secret、owner body、OS profile 正文。
- 12-005 lease、ITEM-10 fence、ResultResource、JS sandbox 均不在本切片。
- 本页关闭 `BLOCK-12-005-03` 登记半边，**不**把 12-005 / 10-002 / 13-004 / 27-008 / 03-012 / 10-003 标 ready。§4.3 领取权在 005-D，不在 12-005 整页。

## 7. 验收

本页是 docs-only registration。下列只证明 registration，不构成 12-005 产品已交付。

`cwd=/Users/yijunwang/code/prologue`：

```json
["node","scripts/check-docs.mjs"]
```

- [x] 本页产品 allowlist 为空；没有修改 `packages/**`、`crates/**`、config / lock。
- [x] accepted 31/10 与 default16 未被本页改写成新 accepted 拓扑。
- [x] capability / 四 command / 四 method / permission set 已是冻结字面量，不再是 candidate。
- [x] Host composition = internal factory；无 `PrologueHost` field。
- [x] 已一次委托给 WO-ITEM-12-005 登记半边，并改委托 §4.3 领取权给 **005-D**；`BLOCK-12-005-03` 登记半边可关闭；12-005 页首仍 `incomplete/blocked`。

## 8. 失败与恢复

本 registration 没有产品副作用。若有人发明未登记 command、把 sandbox 写入 default16 / root4 / receipt3 / relation4 / file-read4、用 `#[path]` 冒充 `lib.rs`、给 JS `PrologueHost` 加 sandbox field、把 12-005 整页标 ready、或让非整页/非 005-D 领取 §4.3，立即停止并回到本页做最小纠偏。

## 9. 开工顺序

1. 本页 `ready/ready`，只做 docs-only registration，不写产品。
2. 主 Session 更新 12-005 `BLOCK-12-005-03` 登记半边，并保持 12-005 `incomplete/blocked`。
3. `BLOCK-12-005-04` 已关。12-005 整页仍因 OS / same-command / digest 保持 `incomplete/blocked`，不得标 `ready/ready`。
4. 只有 **005-D** 页首同时为 `ready/ready` 时，执行者才领取 §4.3 一次产品 write。12-005 整页不得领。
5. 005-D accepted 前，accepted topology 数字仍是 34/11；accepted 之后才是 38/12。
