# WO-ITEM-03-012-P Host-private model-network prepare 表

> 本页是 ACT-ITEM-03-012 的 **012-P** 唯一开工入口。实现者只读本页、CTR-ITEM-03-043、已验收 `WO-ITEM-02-018` / `012-F` / `012-H` / `012-O`、`10-003-A-E` 表姿势。这是一份可独立观察的组合切片：Host-private prepare 表 + private `assert_prepared`。**不得把 012 / 010 / 05-008 / 04-011 / 12-005 整页标 ready。** 不得领取 02-018 §4.3 十六文件，不得登记 JS command，不得改 accepted 34/11，不得发网，不得把 `execute` 做成可达外呼。不得占用 `012-G` / `010-H` / `004-AO`。不得再拆 008 航海词孪生。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-03` / `ACT-ITEM-03-012` 切片 `03-012-P` / `CTR-ITEM-03-043` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Rust `ModelNetworkState` + `HostState` 挂载 + handshake bind + focused Rust 测试。**不覆盖** `createTauriModelNetworkHostPort` / 四 command / ACL / 38/12 |
| 已完成前置 | `WO-ITEM-02-018` / `012-F` / `012-H` / `012-O` / `10-003-A-E` `done` |
| 直接后继 | [`WO-ITEM-03-012-Q`](./WO-ITEM-03-012-Q.md) 已交付 Host-private revoke prepared 行。after-dispatch Host cancel、012-03 JS command 登记、012-04 HTTP/TLS、012-08 ledger/execute CAS 仍开。012 整页仍 blocked |
| 迁移分类 | `适配复用` 02-018 已冻 IDs + 012-H 两阶段 Port + 012-F profile 成员 + 10-003-A-E mutex/CSPRNG/restart；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 02-018 IDs + 012-F/H/O + 10-003-A-E 表姿势 | **closed** |
| `02` 02-018 §4.3 十六文件 / JS command / 38/12 | **out of scope** |
| `03` 12-005 lease / HTTP/TLS / execute 三态 / 012-08 CAS | **out of scope** |
| `04` 012 / 010 / 008 / 04-011 / 12-005 整页 | **out of scope** |

**为什么走方案 A：** `WO-ITEM-02-018` §4.3 写明 03-012 **只有**页首同时 `ready/ready` 才能领取 Host 接线。本任务不得把 012 整页标 ready，因此不得领取十六文件，只做 private 表。方案 B（JS factory + 四 command）本刀禁止。

本页关闭 `BLOCK-03-012-03` 的 **Host-private prepare 表 + private assert 半边**。不把 012 标 ready。accepted 拓扑保持 **34/11**；任何文档不得把 38/12 写成 accepted。

**最终验收：`ACCEPT`。** focused Rust 9/9；`COMMAND_NAMES.len()==34`；`CAPABILITY_COMMANDS.len()==11`；`COMMAND_NAMES` 不含 `model_network`；snapshot 九键且无 origin/path/url/authorization；源码无 `execute`/`send`/`connect`/`dns`；`ARCHITECTURE_VALID`。012 / 010 / 008 / 04-011 / 12-005 整页仍 blocked。

## 1. 功能与目标

在 `HostState` 内放一张与 `10-003-A-E` 同构的 process-private 表：

1. `prepare`：闭集七键 → 核 012-F `routeKey`/`profileRef` 成员 → mint `mnprep:`+URL_SAFE_NO_PAD(32) → 绑五元组
2. `inspect`：两键 ref → 八键 snapshot
3. `assert_prepared(authority, preparation_id, attempt_id, network_request_digest, guard_digest, receipt_digest)`：同一 mutex，不读 Clock

不注册 Tauri command。JS 不能走 Port。测试直接调 `ModelNetworkState`。012-H `execute` 仍不可达。零 HTTP。行状态只有 `prepared`。

### 1.1 控制顺序

- 闭集 decode → attested authority → 012-F 成员核验 → 幂等/容量 → prepare/inspect/assert
- 同 attested + 同 `attemptRef` + 同五元组 replay 同一 ref，不二次 CSPRNG
- 同 `attemptRef` 换五元组 → `MODEL_NETWORK_IDEMPOTENCY_CONFLICT`
- restart 清空表；旧 ref `MODEL_NETWORK_NOT_FOUND`
- 每 attested 上限复用 12-008 / 003-A-E `16384`，满则 `MODEL_NETWORK_UNAVAILABLE`
- extra-key / 禁止键 → `MODEL_INPUT_INVALID`
- 无 TTL / Clock / 新 digest tag / token consume / lease / HTTP

幂等 key = `owner_digest + runtime_instance + host_instance_epoch + attemptRef.id`。五元组 = `routeKey + profileRef.id + networkRequestDigest + guardDigest + receiptDigest`。

### 1.2 非目标

`model_network_*_v1` command、ACL toml、`createTauriModelNetworkHostPort` 产品接线、改 `COMMAND_NAMES`、改 `default.toml`、改 012-H/O 产品、origin/path 进本刀源码/snapshot/fixture、credential consume、自动重放、声称三态已闭合。

## 2. 必要背景与系统边界

ITEM-03 拥有表字段与 assert。ITEM-02 拥有 `lib.rs` 长期 owner；本切片只许 additive `mod model_network` + `HostState` 字段 + handshake `bind_transport`。不领 02-018 其余接线。012-H JS Port 不改。`model.network@1` 与四 command/method/ACL/factory 字面量保持 02-018 已冻，本刀不登记、不实现 factory。

## 3. 架构位置与调用链

```text
handshake
→ bind_transport(label, attested owner/runtime/epoch)

test / future native command
→ ModelNetworkState.prepare|inspect|assert_prepared
→ 八键 snapshot 或 MODEL_* / MODEL_NETWORK_*
```

未来 012-H factory 接线、`execute`、HTTP 本页不存在。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-03-model-credential-usage/contract.md
docs/items/ITEM-03-model-credential-usage/behavior.md
docs/items/ITEM-03-model-credential-usage/README.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012-P.md
crates/prologue-host-tauri/src/model_network.rs
crates/prologue-host-tauri/src/lib.rs
crates/prologue-host-tauri/tests/item_03_model_network.rs
packages/sdk/test/fixtures/item-03/model-network-prepare-table.v1.json
```

禁止改 012-H/O 产品、`COMMAND_NAMES`、`default.toml`、ACL generated、`build.rs`、bridge/adapter/manifest、`createTauriModelNetworkHostPort`、roadmap、008 航海词页、`packages/sdk/src/**`。fixture `FX-ITEM-03-035`。禁止占用 `FX-ITEM-03-022`。数字字面不得下划线。

`lib.rs` 只许：`mod model_network`；`HostState.model_network: ModelNetworkState`；production / in_memory 构造；handshake 在 `dispatch_fences.bind_transport` 之后 additive `model_network.bind_transport`。禁止 `#[tauri::command]`、`generate_handler!`、`policy()` 新臂。

### 4.1 prepare 七键

`schemaVersion, attemptRef, routeKey, profileRef, networkRequestDigest, guardDigest, receiptDigest`

- `schemaVersion=1`
- `attemptRef`：`kind="attempt"`，id 安全 ASCII 1..256，`revision` 整数 `1..2147483647`
- `routeKey` 闭集：`openai.chat-completions.v1` 或 `anthropic.messages.v1`
- `profileRef` 必须是 012-F 已冻三元组：`kind="model-network-route-profile"`，`id="mnrp:"+routeKey`，`revision=1`
- 三 digest：`sha256:`+64 小写 hex
- extra-key / `origin` / `path` / `url` / `authorization` / `execute` / `dispatch` / `fetch` / `Date` / `token` / compatible：`MODEL_INPUT_INVALID`，mint=0
- `routeKey` 与 `profileRef.id` 不匹配：`MODEL_INPUT_INVALID`

本刀只核 012-F 已冻成员。origin / path / auth 装配仍只写在 012-F / 012.md §4.2，不进本刀源码、snapshot、fixture。不在 Host 重算 012-K/L/N FRAME。

### 4.2 inspect 两键与 snapshot

inspect：`schemaVersion, ref`。`ref={kind:"model-network-preparation",id:"mnprep:"+URL_SAFE_NO_PAD(32),revision:1}`。

snapshot 八键、own key 恰好：

`schemaVersion, status, ref, attemptRef, routeKey, routeProfileRef, networkRequestDigest, guardDigest, receiptDigest`

`status` 恒 `"prepared"`。`routeProfileRef` 等于输入 `profileRef`。禁止键不得出现。

### 4.3 表姿势

抄 `10-003-A-E`：`Mutex` + `HashMap` + `mint_count` + `restart` 清空 + `bind_transport`。Authority 三字段与 fence 同构，但类型独立，不 import `FenceAuthority`。不 persist Store。无 `Date`。`ModelNetworkState` 不得有 `execute` / `send` / `connect` / `dns`。测试用 `#[path = "../src/model_network.rs"]`，与 `item_10_dispatch_fence.rs` 相同。仅因无 command 而需要的 `allow(dead_code)` 允许。

## 5. Contract

### CTR-ITEM-03-043

**Surface：** `crates/prologue-host-tauri/src/model_network.rs#ModelNetworkState` 与 `HostState.model_network`。无 public JS export。无 Tauri command。

**输入 / 输出：** 七键 prepare / 两键 inspect / 八键 snapshot。assert 无 IPC。

**稳定错误：** `MODEL_INPUT_INVALID`、`MODEL_NETWORK_IDEMPOTENCY_CONFLICT`、`MODEL_NETWORK_NOT_FOUND`、`MODEL_NETWORK_AUTHORITY_INVALID`、`MODEL_NETWORK_UNAVAILABLE`、`MODEL_NETWORK_MISMATCH`。

**Mock / 消费方：** focused `FX-ITEM-03-035` + Rust 表测试。Mock 不能证明 ACL 或发网。后继 JS command 登记不得由本页预领。

**版本：** `1`。改 34/11 / 加 JS command / 发网 / execute 可达 / 012 整页进入本切片为 breaking。

## 6. 行为与边界

不 persist。无 `Date`。不消费 token。N/A：secret。Provider effect=0。restart 后旧 ref `NOT_FOUND`。012-H `execute` 仍任意输入 `MODEL_INPUT_INVALID`。本刀无 command，故 default ACL 下也不可从 JS 到达。

## 7. 验收

`model-network-prepare-table.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-03-035",contractVersion:1,cases:[...]}`。fixture 全文不得匹配 `authorization|https://|origin|bearer |x-api-key`。

`cwd=/Users/yijunwang/code/prologue`：

```bash
cargo test --manifest-path crates/Cargo.toml --locked -p tauri-plugin-prologue-host --test item_03_model_network -- --test-threads=1
node scripts/check-architecture.mjs --verify-only
```

至少：合法 openai / anthropic prepare；replay 同 ref 且 `mint_count=1`；conflict；inspect；assert 成功；assert mismatch；restart `NOT_FOUND`；authority mismatch；extra-key；`origin` 非法；compatible 非法；profile 不匹配。`COMMAND_NAMES.len()==34` 且不含 `model_network`。snapshot 无 origin/path/url/authorization。无 `execute` 方法。

## 8. 失败与恢复

需要改 34/11、领取十六文件、发网、把 execute 做成可达外呼、或把 012 / 010 / 008 / 04-011 / 12-005 整页标 ready 时停止。

## 9. 开工顺序

页首已 `ready / done`。03-012 / 010 / 008 / 04-011 / 12-005 整页保持 blocked。
