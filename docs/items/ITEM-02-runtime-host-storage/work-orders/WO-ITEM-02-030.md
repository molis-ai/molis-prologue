# WO-ITEM-02-030 — Host Model Network Execute Channel Delegation

> 本页是 docs-only owner registration：冻结 `model.network@1` **command-specific** open/channel 字面量（挂在已有 `model_network_execute_v1` 上，**无第五 command**）。一次产品实现委托 [`WO-ITEM-03-012`](../../ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012.md) **父页**（不得新建 `030-A` / `012-Z`）。本页不写产品、不 live send、不发明 plugin event、不把 03-012 / 12-005 / 10-003 / 13-004 标 ready。accepted 拓扑在后继产品 accepted 前仍是 **44/14**。不是微 Domain。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-02` / `ACT-ITEM-02-030` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 唯一目的 | 冻结 execute 开 channel 的 Host 运输字面，关闭 `BLOCK-03-012-09` 的 ITEM-02 open/channel 登记半边 |
| 迁移分类 | `N/A / docs-only owner registration`；不复制 vendor 代码。分类对照 `02-018` 四 command 与 `02-029` 无第五 command |

## 1. 功能与目标

012-H Port 的 `execute` 在 `dispatched` 时交出 `frames: AsyncIterable`。02-018 只冻四 command；当前 invoke 是一次 `{schemaVersion,payload}` → 一次 envelope。把 HTTP 缓冲进 execute success 会破坏 idle-vs-frame 与 backpressure。第五 model-network command **forbidden**。AbortSignal 已规定不进 wire。

本任务只登记并冻结：

- 运输 primitive = 已 pin 的 Tauri **2.11** `Channel`（crate `tauri = "=2.11.5"`；JS peer `@tauri-apps/api` `2.11.1` `Channel`）；
- 挂点 = 已冻 `plugin:prologue-host|model_network_execute_v1` 的 **invoke sibling** 键 `frames`；
- Channel 消息外层仍是 schema-1 success envelope；`value` 归 CTR-ITEM-03-012；
- 关闭 = Host drop Channel（Tauri `{end:true}`，不进 `onmessage`）；
- cancel 仍走已冻 `model_network_cancel_v1`；
- 无新 ACL、无新 capability、无 plugin event 名；
- 产品 allowlist 为空；一次产品实现委托 03-012 父页。

不交付 live DNS/TLS/HTTP、frame DTO、64KiB、ITEM-03 sequence、after-dispatch winner。不改变 accepted 44/14。不把 Channel 写进 payload / digest。

## 2. 必要背景与系统边界

Current source truth：`COMMAND_NAMES.len()==44`、`CAPABILITY_COMMANDS.len()==14`。四 network command 已由 012-S 登记。`model_network_execute_v1` 现为 `schema_version` + `payload` → `SEND_CLOSED`。bridge `invoke` 只传 `{schemaVersion,payload}`。仓库 **零** `tauri::ipc::Channel`、**零** `listen`/`emit`、**零** `addPluginListener`。

已有、本页消费、**不发明**的 primitive：

- Tauri 2.11 `Channel`：JS `new Channel()` 序列化为 `` `__CHANNEL__:${id}` ``；Rust `CommandArg` 解为 `Channel<T>`；`send` 是 Host→JS；drop 发 `{end:true,index}`。
- 大 payload 走 Tauri 内建 `plugin:__TAURI_CHANNEL__|fetch`。**禁止**把它登记进 prologue-host `COMMAND_NAMES` / ACL。
- Tauri `index` 只保运输顺序；**不是** ITEM-03 `sequence`。
- `Channel::send` **无 credit**。本页不发明 ACK command / 第二 Channel / event。

`BLOCK-03-012-09` 三件事实：AbortSignal-over-Tauri **非外国缺口**（012-J）。本页只关 **ITEM-02 开 channel 运输**。inner frame / 64KiB / late-frame 分类 / live send 仍归 03-012。

明确非目标：03-012 产品 / 第五 command / plugin event 名 / `ExactRef<"channel">` / `host.channel@1` / 改 `lib.rs` / 把 Channel 塞进 payload / 占用 `FX-ITEM-02-001`～`021` / `FX-ITEM-03-022` / 把 03-012 / 12-005 / 10-003 / 13-004 标 ready / 占用 `012-G` / `012-R` / `012-S` / `012-Z`。

## 3. 架构位置与调用链

```text
future 03-012 parent execute（本页不存在）
→ internal createTauriModelNetworkHostPort().execute
→ ITEM-02 typed bridge：invoke(execute, {schemaVersion, payload, frames: Channel})
→ 已冻 model_network_execute_v1（无第五 command）
→ Host 开结果走 execute Promise；帧走 Channel.send；关 = drop Channel
→ mid-stream abort：JS 只译一次 model_network_cancel_v1（signal 不序列化）
```

ITEM-02 只拥有 execute 开 channel 的 invoke 键、外层 envelope、关闭姿势、禁止 event。ITEM-03 拥有 `value`、sequence、64KiB、late-frame、live send。无 public facade，无 generic invoke，无 JS `open`/`subscribe` command。inspect **不是** pull stream。

## 4. 技术逻辑

### 4.1 冻结 IDs（字面量，不再是 candidate）

Capability / 四 command / 四 method / `prologue-host:model-network` / `createTauriModelNetworkHostPort` 仍是 [`WO-ITEM-02-018`](./WO-ITEM-02-018.md) 字面，本页不改。

| 运输点 | 字面 |
|---|---|
| 开 channel 的 command | `plugin:prologue-host\|model_network_execute_v1` |
| 开 channel 的 method | `modelNetworkExecute`（名不变） |
| execute invoke **own keys** | 恰好 `schemaVersion`、`payload`、`frames` |
| `frames` JS 类型 | `@tauri-apps/api/core` `Channel` |
| `frames` wire | `` `__CHANNEL__:<callbackId>` ``（Tauri 2.11；禁止手写/进 payload） |
| `frames` Rust | `tauri::ipc::Channel` 顶层 command 参数，camelCase `frames` |
| Channel 用户消息 | `{schemaVersion:1, status:"ok", value}`；`value` 归 CTR-ITEM-03-012 |
| Channel 关闭 | Host drop `Channel` → Tauri `{end:true}`；**不**作为 `onmessage` payload |
| 取消 | 已冻 `plugin:prologue-host\|model_network_cancel_v1` |
| ACL | 仍只 `allow-model-network-execute-v1`；无 event ACL、无新 set |

prepare / inspect / cancel invoke 仍恰好 `{schemaVersion, payload}`。把 `frames` 放进这三者或放进 `payload` / digest preimage = Contract violation。

accepted topology 在本页登记时为 **44/14**。本页零 command 增量。03-012 整页 accepted 后仍是 44/14（无第五 command）。不得把 45/15 或 `host.channel@1` 写成 accepted。

### 4.2 帧 / backpressure / late-frame / cancel-vs-terminal（无第五 command）

| 问题 | 本页冻结的运输 | 非本页 |
|---|---|---|
| 帧怎么走 | Host 在 execute **开结果之后** `Channel.send` 一条 schema-1 success；execute success `value` **禁止**含 body bytes / frames 数组 | `value` 内 `dispatchReceiptRef` / `sequence` / `frame` / 1..65536 |
| 不得一次 invoke 缓冲 | execute Promise 只交 open 三态；HTTP 不得拼进该 envelope | live HTTP crate 用法 |
| backpressure | Host 把 HTTP read 与下一次 `Channel.send` **串行**；未送出帧至多 1。Tauri Channel 无 credit；**不**发明 ACK / 第二 Channel / event | ITEM-04 canonical event credit；JS `onmessage` 不是 Host credit |
| idle-vs-frame | Host monotonic clock 在相邻 `send` 之间计量；超时只请求 `model_network_cancel_v1` | timeout 数值闭集（012 §4.5.6） |
| late-frame | Channel 在 Host terminal/drop **之后**不得再 `send`。迟到消息不是 durable 真相；inspect 赢 | ITEM-03 对 `response_end` 后 sequence 的 unknown/reconcile |
| cancel-vs-terminal | abort 不进 wire；只译一次 cancel command。Channel **不是** cancel 通道。drop 与 cancel 竞态以 native ledger / inspect 为准 | after-dispatch winner 的 ITEM-03 产品观察 |
| Channel 半截 / execute 失联 | JS 不得把 exception 猜成 `known_not_dispatched`；`{end:true}` 且无 ITEM-03 终帧 → stream lost / unknown | 03-012 error 投影 |
| 同 fingerprint replay | 一次 execute invoke 一条 Channel；Host 不得因第二 Channel 对象开第二 socket | claimed replay 语义（024/012-U） |

`known_not_dispatched`：零 `send`，仍 drop Channel。`unknown`：Channel 半截不修复。

### 4.3 明确否决

- 第五 command（`model_network_open_v1` / `subscribe` / `read_frame` / `ack`）。
- `listen` / `emit` / `addPluginListener` 及任何 `plugin:prologue-host://…` event 名。
- 把 `__CHANNEL__:` 写入 `payload` 或任何 digest。
- 把 AbortSignal / deadline 放进 envelope。
- 把 `plugin:__TAURI_CHANNEL__|fetch` 算进 44/14。
- 把 Tauri `index` 当 ITEM-03 `sequence`。
- 把 Channel 做成 `PrologueHost` field 或 public export。
- 占用 `012-S` 十七路径重开；Channel 产品只由 **03-012 父页**领取。

### 4.4 Host composition 与一次性委托

**Composition 已裁决：** 仍是 018 的 `createTauriModelNetworkHostPort`，不加 Host field。`@prologue/sdk/host/tauri` 仍 `unavailable`。

本页产品 execution allowlist 为 **empty**：不创建或修改任何 `packages/**`、`crates/**`、config、lock 或 test source。不得改 `lib.rs`、ACL toml、44/14 长度字面量。当前 execute 八键 + `SEND_CLOSED`、无 Channel，**保持**直到 03-012 父页 `ready/ready`。

后继产品一次性委托 **WO-ITEM-03-012 父页**（不是字母页）。长期 shared owner 仍是 ITEM-02。03-012 **只有**页首同时 `ready/ready` 才可改 execute handler / bridge 传入 `frames`。本页关闭后 03-012 仍 `incomplete/blocked`（live send 仍开）。不得把 03-012 / 12-005 / 10-003 / 13-004 标 ready。

## 5. Contract

### CTR-ITEM-02-002

本页消费 accepted `CTR-ITEM-02-002` 的 capability / command / ACL / closed envelope 规则，不新增 Item 级 CTR 正文。不冻 CTR-ITEM-03-012 frame 字段。

**Surface：** execute-only invoke sibling `frames`（Tauri 2.11 `Channel`）挂在已冻 `model_network_execute_v1`。无新 command / capability / ACL / public export / Host field。

**输入 / 输出：** 其余 43 command 仍 `{schemaVersion,payload}`。execute 开 channel 后 own keys 恰好 `schemaVersion` + `payload` + `frames`。Channel 用户消息 = schema-1 `{status:"ok", value}`；ITEM-02 只验外层。关闭 = drop。cancel 仍是独立 command。缺 `frames`（产品领取后）在 send 前 fail-closed。

**稳定错误：** existing Host transport 码保持 owner：`HOST_RESPONSE_INVALID`、`HOST_CAPABILITY_MISSING`、`HOST_COMMAND_MISSING`、`HOST_TRANSPORT_UNAVAILABLE`。本页不发明新 code。ITEM-03 frame/late-frame/send 码保持 ITEM-03 owner。

**Mock / 消费方：** 直接消费者是未来 03-012 typed adapter。Mock 不能证明 ACL、Channel 或发网。无本页 fixture；禁止占用 `FX-ITEM-02-001`～`021`、`FX-ITEM-03-022`。

**版本：** capability/command/permission 与 wire schema 均为 v1。Host protocol 仍 `1.0`。加第五 command、把 Channel 塞进 payload/digest、改用 plugin event、给 Host 加 field、把 fetch-channel 写入 default16 均须 ITEM-02+03 Contract review。

## 6. 行为与边界

- 当前任何产品写入越界。
- Consumer 只有 `prologue-host:default`：四 network commands 仍在 handler 前 deny；existing 44 行为逐项不变。
- Consumer 显式 `prologue-host:model-network`：execute 在 03-012 产品领取后才可带 `frames` 开 channel；不自动获得 root/receipt/sandbox/file-write。
- 日志 / error 不得含 origin、Authorization、API key、`__CHANNEL__` 原文、body bytes。
- N/A secret：本页不 persist。N/A JS clock：不读 `Date`。Host idle 用已有 monotonic clock。
- 本页关闭 `BLOCK-03-012-09` 的 ITEM-02 开 channel 登记半边，**不**把 03-012 / 12-005 / 10-003 / 13-004 标 ready。
- live send / after-dispatch cancel 仍开。03-012 消费本页后 **仍不能** 把父页标 ready，直到它自己冻 send 产品。

## 7. 验收

本页是 docs-only registration。下列只证明 registration，不构成 03-012 产品已交付。

`cwd` 仓库根：

```bash
node scripts/check-docs.mjs
node scripts/check-architecture.mjs --verify-only
```

- [x] 本页产品 allowlist 为空；没有修改 `packages/**`、`crates/**`、config / lock。
- [x] accepted 44/14 与 default16 未被本页改写成新 accepted 拓扑。
- [x] execute Channel 挂点 / invoke 三键 / `__CHANNEL__:` / schema-1 外层 / drop 关闭 / 禁止 event 已是冻结字面。
- [x] 无第五 command；无新 ACL；无 `PrologueHost` field；无 JS open/subscribe/ack command。
- [x] 未发明 plugin event 名；未冻 ITEM-03 frame 字段 / 64KiB / sequence。
- [x] 已一次委托给 WO-ITEM-03-012 父页；`BLOCK-03-012-09` 的 ITEM-02 半边可关。03-012 页首仍 `incomplete/blocked`。

## 8. 失败与恢复

本 registration 没有产品副作用。若有人发明第五 command、plugin event、把 Channel 写入 payload/digest、把 fetch-channel 算进 44/14、给 Host 加 channel field、一次 invoke 缓冲 HTTP、用 inspect 当 pull stream、新建 `030-A` / `012-Z`、或把 03-012 / 12-005 / 10-003 / 13-004 标 ready，立即停止并回到本页做最小纠偏。

## 9. 开工顺序

1. 本页 `ready/done`，只做 docs-only registration，不写产品。
2. `BLOCK-03-012-09` 的 ITEM-02 开 channel 登记半边关闭。03-012 页首保持 `incomplete/blocked`（live send 仍开）。
3. 只有 03-012 页首同时为 `ready/ready` 时，执行者才领取一次 execute Channel + send 产品 write。
4. 03-012 accepted 前，accepted topology 数字仍是 44/14。
