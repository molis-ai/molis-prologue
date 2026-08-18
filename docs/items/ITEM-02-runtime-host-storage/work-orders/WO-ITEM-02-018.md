# WO-ITEM-02-018 — Host Model Network Topology Delegation

> 本页是 docs-only owner registration：冻结 additive optional model-network topology 字面量，并把一次产品实现委托给 WO-ITEM-03-012。本页不写产品、不实现发网、不把 03-012 标 ready。accepted 拓扑在本页后继产品 accepted 前仍是 31/10。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-02` / `ACT-ITEM-02-018` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 唯一目的 | 冻结 `model.network@1` / 四 command / 四 method / explicit ACL / internal factory，关闭 `BLOCK-03-012-03` 登记半边 |
| 迁移分类 | `N/A / docs-only owner registration`；不复制 vendor 代码 |

## 1. 功能与目标

WO-ITEM-03-012 需要 future native executor 在发网前使用 Host-owned typed commands。accepted Host 现为 **31 commands / 10 capabilities**（default16 + root4 + receipt3 + relation4 + file-read4，含 handshake）。没有 network capability、command、bridge method、ACL 或 `model_network.rs`。

本任务只登记并冻结：

- additive optional `model.network@1`；
- 与 012.md §4.4 四意图 1:1 的 typed commands；
- explicit-only ACL，与 default16 / root4 / receipt3 / relation4 / file-read4 / host-sandbox4 pairwise disjoint；
- Host composition = internal factory，**不加** `PrologueHost` field；
- 产品 allowlist 为空；一次产品实现委托给 WO-ITEM-03-012。

不交付 HTTP/TLS/DNS、native ledger、三态、credential consume，不发明第五 command，不改变 accepted 31/10，不把 network 塞进 default16。

## 2. 必要背景与系统边界

Current source truth：Tauri adapter contract 与 `COMMANDS` exact 31。`permissions/default.toml` 仍是 `prologue-host:default` 唯一 ACL 事实源。

`WO-ITEM-03-012-H` 已关 `BLOCK-03-012-01` Contract prepare 半边：JS Port 有 `prepare` + 不可达 `execute`。`BLOCK-03-012-03` 产品半边（`lib.rs` / bridge / ACL toml / `model_network.rs`）与 `012-04` HTTP/TLS 仍开。因此 **不得**把 03-012 标 ready。

明确非目标：Host execute / 三态 / origin 进 JS / digest / `004-AO` / 改 `lib.rs` / ACL toml / 产品代码 / 把 03-012 / 02-011 / 12-005 标 ready。

## 3. 架构位置与调用链

```text
future ITEM-03 ModelCallDispatchPort.execute（本页不存在）
→ internal createTauriModelNetworkHostPort().prepare|execute|inspect|cancel
→ ITEM-02 typed bridge / explicit model-network ACL
→ ITEM-03 Rust model_network.rs（本页不创建）
→ Host-owned profile lookup / ledger / HTTP（本页不实现）
```

ITEM-02 只拥有 capability / command / bridge / ACL / closed envelope / factory 接线许可。ITEM-03 拥有 route profile、prepare/execute 语义与 native ledger。无 public facade，无 generic invoke。

## 4. 技术逻辑

### 4.1 冻结 IDs（字面量，不再是 candidate）

Capability ID 固定为 `model.network@1`。四命令必须与 012.md §4.4 1:1，禁止合并 prepare/execute，禁止加入 generic invoke。

| Port 方法 | command（code-unit 字面量） | method（code-unit 字面量） |
|---|---|---|
| `prepare` | `plugin:prologue-host\|model_network_prepare_v1` | `modelNetworkPrepare` |
| `execute` | `plugin:prologue-host\|model_network_execute_v1` | `modelNetworkExecute` |
| `inspect` | `plugin:prologue-host\|model_network_inspect_v1` | `modelNetworkInspect` |
| `cancel` | `plugin:prologue-host\|model_network_cancel_v1` | `modelNetworkCancel` |

命令与 method 一一对应，无 alias。command-specific value 仍由 CTR-ITEM-03-012 拥有，本页不冻。

Permission set identifier 固定为 `model-network`。Consumer 显式授权字符串固定为 `prologue-host:model-network`。其 set 只含四个 `allow-model-network-prepare-v1` / `allow-model-network-execute-v1` / `allow-model-network-inspect-v1` / `allow-model-network-cancel-v1`。未授权时 Tauri ACL 在 handler / 发网前拒绝。

accepted topology 在本页登记时为 34/11（003-A-F）。005-D 已把 accepted 写成 38/12。**012-S accepted 后 accepted 拓扑是 42/13。** 03-012 整页 accepted 前，任何文档不得把整页 HTTP/ledger/三态写成已闭合。

### 4.2 Disjoint 不变量（现在就生效）

下列集合 pairwise disjoint，本页不得改其 membership：

- `default16`：accepted `handshake_v1` + 15 business
- `root4`
- `receipt3`
- `relation4`
- `file-read4`
- `host-sandbox4`（已由 02-016 登记，尚未进入 accepted 31/10）

四条 `model_network_*_v1` 不与上列任一相等。model-network permission 不得自动获得 storage / root / receipt / relation / file-read / sandbox 权限。

### 4.3 Host composition 与一次性委托

**Composition 已裁决：** 与 008-C/D / 02-016 相同，走 internal factory，不给 `PrologueHost` / public `createTauriHost` 加 field。

- Factory 名固定为 `createTauriModelNetworkHostPort`。
- 返回值只暴露 `prepare` / `execute` / `inspect` / `cancel`。
- 不得把 HTTP client 或 ledger 塞进 Host field。
- `@prologue/sdk/host/tauri` 仍 `unavailable`。

本页产品 execution allowlist 为 **empty**：不创建或修改任何 `packages/**`、`crates/**`、config、lock 或 test source。不得改 `lib.rs`、ACL toml、Rust / TS 产品代码。不得创建 `model_network.rs`。

后继产品实现一次性委托给 **WO-ITEM-03-012**。长期 shared owner 仍是 ITEM-02。03-012 整页页首保持 `incomplete/blocked`，**不得**领取本节。**[`WO-ITEM-03-012-S`](../../ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012-S.md) 是 §4.3 的唯一领取切片**；012-S **只有**页首同时为 `ready/ready` 时，才可在一个串行 diff 内写十七路径。

### 4.4 2026-08-19 leftover：§4.3 唯一领取切片 = 012-S

01～04 登记半边已关；lease 产品半边已由 005-D 关「不可达」。03-012 整页因 HTTP / ledger / 三态仍开，页首保持 `incomplete/blocked`。**012-S 是 §4.3 十七路径的唯一领取切片**（4 command 故 17 路径，不是 fence 的 16）；012-S 已 `done/accepted`，整页 ready 仍禁止。accepted 拓扑现为 **42/13**。012-S **不解** HTTP / ledger / 三态 / 012 整页。`execute` command 必须 1:1 登记，handler 任意输入 `MODEL_INPUT_INVALID`。

Shared Host/plugin（本页授权，**012-S** 领取）：

1. `packages/sdk/src/host/contract.ts`（**零** `PrologueHost` field）
2. `packages/sdk/src/host/manifest.ts`
3. `packages/sdk/src/host/tauri/bridge.ts`
4. `packages/sdk/src/host/tauri/adapter.ts`
5. `packages/sdk/test/item-02/tauri-host-adapter.contract.test.ts`
6. `crates/prologue-host-contract/src/lib.rs`
7. `crates/prologue-host-contract/tests/fixtures/protocol-v1.bundle.json`
8. `crates/prologue-host-contract/tests/protocol_v1.rs`
9. `crates/prologue-host-tauri/build.rs`
10. `crates/prologue-host-tauri/permissions/model-network.toml`
11. `crates/prologue-host-tauri/permissions/autogenerated/commands/model_network_cancel_v1.toml`
12. `crates/prologue-host-tauri/permissions/autogenerated/commands/model_network_execute_v1.toml`
13. `crates/prologue-host-tauri/permissions/autogenerated/commands/model_network_inspect_v1.toml`
14. `crates/prologue-host-tauri/permissions/autogenerated/commands/model_network_prepare_v1.toml`
15. `crates/prologue-host-tauri/permissions/autogenerated/reference.md`
16. `crates/prologue-host-tauri/src/lib.rs`（只允许四 handler / `policy()` 七臂 + `handle_model_network`；handshake bind **已存在**，不得改 bind 语义）
17. `crates/prologue-host-tauri/tests/plugin_contract.rs`

禁止改 `permissions/default.toml`、`authorized-root.toml`、`policy-receipt.toml`、`permission-snapshot-relation.toml`、`file-read.toml`、`dispatch-fence.toml`、`host-sandbox.toml`、public `host/tauri.ts`、package/API Report。ITEM-03 语义 / fixture 由 012-S 自行点名。**012-S 禁止**加 HTTP/TLS/DNS crate。HTTP/TLS crate 登记改由 [`WO-ITEM-02-022`](./WO-ITEM-02-022.md) 委托，产品只由 [`012-T`](../../ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012-T.md) 领取；§4.3 十七路径领取权仍是 012-S，不得改。

## 5. Contract

### CTR-ITEM-02-002

本页消费 accepted `CTR-ITEM-02-002` 的 capability / command / ACL / closed envelope 规则，不新增 Item 级 CTR 正文。

**Surface：** optional `model.network@1` + §4.1 四 typed commands / methods + explicit `prologue-host:model-network` ACL + internal `createTauriModelNetworkHostPort`。不新增 public export。

**输入 / 输出：** bridge 继续 schema-1 envelope；command-specific value 由 CTR-ITEM-03-012 拥有。ITEM-02 只验证 envelope、capability/command truth 与 ACL。

**稳定错误：** existing Host transport 码保持 owner：`HOST_RESPONSE_INVALID`、`HOST_CAPABILITY_MISSING`、`HOST_COMMAND_MISSING`、`HOST_TRANSPORT_UNAVAILABLE`。

**Mock / 消费方：** 直接消费者是未来 03-012 typed adapter。Mock 不能证明 Host ACL 或发网。

**版本：** capability/command/permission 与 wire schema 均为 v1。改变四命令、ACL 分离或 Host field 均须 ITEM-02+03 Contract review。

## 6. 行为与边界

- 当前任何产品写入越界。
- Consumer 只有 `prologue-host:default`：四 network commands 必须在 handler / 发网前 deny；existing 31 行为逐项不变。
- Consumer 显式再授予 `prologue-host:model-network` 且 manifest advertised：四 commands 可达未来 ITEM-03 handlers；不自动获得 root/receipt/relation/file-read/sandbox。
- 日志 / error 不得含 origin、path、Authorization、API key。
- 本页关闭 `BLOCK-03-012-03` 登记半边，**不**把 03-012 / 02-011 / 12-005 标 ready。§4.3 领取权在 012-S，不在 03-012 整页。
- 012-H 产品仍保持 `execute` 不可达。012-S 的 `execute` command 可登记，handler 任意输入 `MODEL_INPUT_INVALID`。

## 7. 验收

本页是 docs-only registration。下列只证明 registration，不构成 03-012 产品已交付。

`cwd=/Users/yijunwang/code/prologue`：

```bash
node scripts/check-architecture.mjs --verify-only
```

- [x] 本页产品 allowlist 为空；没有修改 `packages/**`、`crates/**`、config / lock。
- [x] accepted 31/10 与 default16 未被本页改写成新 accepted 拓扑。
- [x] capability / 四 command / 四 method / permission set 已是冻结字面量，不再是 candidate。
- [x] Host composition = internal factory；无 `PrologueHost` field。
- [x] 已一次委托给 WO-ITEM-03-012；`BLOCK-03-012-03` 登记半边可关闭；**§4.3 唯一领取切片是 012-S**；03-012 页首仍 `incomplete/blocked`。

## 8. 失败与恢复

本 registration 没有产品副作用。若有人发明未登记 command、把 network 写入 default16、给 Host 加 network field、把 03-012 标 ready，或把 `execute` 做成可达三态，立即停止并回到本页做最小纠偏。

## 9. 开工顺序

1. 本页已 `ready/done`，只做 docs-only registration，不写产品。
2. 主 Session 更新 03-012 `BLOCK-03-012-03` 登记半边，并保持 03-012 `incomplete/blocked`。[`WO-ITEM-03-010-F`](../../ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-010-F.md) 与 [`WO-ITEM-05-008-SPLICE`](../../ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-SPLICE.md) 已 `done/accepted`。
3. 012-04 HTTP/TLS、012-08 ledger、三态关闭前，不得把 03-012 标 ready。
4. 012-S 已 `done/accepted`；accepted 拓扑现为 **42/13**。03-012 整页 accepted 前不得把整页拓扑冒充已闭合。
