# WO-ITEM-03-012-Q Host-private revoke prepared 行

> 本页是 ACT-ITEM-03-012 的 **012-Q** 唯一开工入口。实现者只读本页、CTR-ITEM-03-044、已验收 `WO-ITEM-03-012-P` / `10-003-A-E` / `10-003-A-C`、012.md §5.2 cancel-prepared。这是一份可独立观察的组合切片：Host-private `revoke` 把 `prepared` 行推成 `revoked`。**不重做 inspect**（012-P 已交付两键 inspect + 九键 snapshot）。**不得把 012 / 010 / 05-008 / 04-011 / 12-005 整页标 ready。** 不得领取 02-018 §4.3 十六文件，不得登记 JS command，不得改 accepted 34/11，不得发网，不得把 `execute` 做成可达外呼。不得占用 `012-G` / `010-H` / `004-AO`。不得再拆 008 航海词孪生。字母不是 `G`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-03` / `ACT-ITEM-03-012` 切片 `03-012-Q` / `CTR-ITEM-03-044` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Rust `ModelNetworkState.revoke` + `assert_prepared` 对 revoked 拒 + inspect 读 revoked snapshot + focused Rust。**不覆盖** 四 command / ACL / 38/12 / after-dispatch cancel / ledger / execute |
| 已完成前置 | `WO-ITEM-03-012-P` `done/accepted`；`10-003-A-E` / `10-003-A-C` 表姿势 |
| 直接后继 | after-dispatch Host cancel、012-03 JS command、012-04 HTTP/TLS、012-08 ledger/execute CAS 仍开。012 整页仍 blocked |
| 迁移分类 | `适配复用` 012-P 表 + 10-003-A-E `revoke` / A-C 三键；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 012-P prepare/inspect/`assert_prepared` + 10-003-A-E/C revoke 姿势 | **closed** |
| `02` 02-018 §4.3 十六文件 / JS command / 38/12 / after-dispatch cancel | **out of scope** |
| `03` 12-005 lease / HTTP/TLS / execute 三态 / 012-08 CAS | **out of scope** |
| `04` 012 / 010 / 008 / 04-011 / 12-005 整页 | **out of scope** |

**为什么能冻：** 012-P 已有 process-private 表，行状态只有 `prepared`。012.md §5.2 / §6.2「execute invoke 前可安全 cancel」只要求把该行变成不可 `assert_prepared` 的终态，Provider effect=0。`10-003-A-E` 已交付同构 `revoke`：三键、tombstone、`revoke_keys`、已 revoked 回放。不必猜 command、origin、digest tag 或三态。

**为什么不是 inspect 收口：** 012-P 已交付 `inspect` 两键 + 九键 snapshot。本刀只允许 `status` 多一个已写死字面 `revoked`，不新开 inspect 切片，不改 inspect 键集。

**为什么走 `revoke` 不走 `cancel`：** JS Port `cancel` 与 `model_network_cancel_v1` 含 after-dispatch / `dispatchFingerprint` / `reason`，归 012-J 投影与未来 ledger。本刀只做 cancel-prepared 的 Host-private 半边，动词与 10-003-A-E 对齐，避免和 after-dispatch cancel 撞名。

本页关闭 `BLOCK-03-012-01` 的 **Host-private cancel-prepared（revoke prepared 行）半边**。不把 012 标 ready。accepted 拓扑保持 **34/11**；任何文档不得把 38/12 写成 accepted。after-dispatch Host cancel / 真实三态 / ledger 仍开。

**最终验收：`ACCEPT`。** focused Rust 16/16；`COMMAND_NAMES.len()==34`；`CAPABILITY_COMMANDS.len()==11`；`COMMAND_NAMES` 不含 `model_network`；revoke 后 inspect `status=revoked` 且九键无 origin/path/url/authorization；`assert_prepared`=`MODEL_NETWORK_REVOKED`；012-P / FX-035 回归仍绿；源码无 `execute`/`send`/`connect`/`dns`；`ARCHITECTURE_VALID`。独立复核 `ACCEPT-WITH-P2`（无 Blocker/P1）。012 / 010 / 008 / 04-011 / 12-005 整页仍 blocked。

## 1. 功能与目标

在已验收 `ModelNetworkState` 上加 `revoke`，姿势抄 `DispatchFenceState.revoke`：

1. 闭集三键 → 核 `model-network-preparation` ref → 同 mutex 把 `prepared` 推 `revoked`
2. 已 `revoked` 回放同一九键 snapshot，不二次改写
3. `assert_prepared` 遇 `revoked` → `MODEL_NETWORK_REVOKED`
4. `inspect` 仍两键；合法行 `status` ∈ `{prepared,revoked}`

不注册 Tauri command。JS 不能走 Port。测试直接调 `ModelNetworkState`。012-H `execute` 仍不可达。零 HTTP。行状态只有 `prepared | revoked`，禁止 `dispatching_ambiguous` / `streaming` / `ended`。

### 1.1 控制顺序

- 闭集 decode → attested authority → `revoke_keys` 幂等 → 改行 / 回放
- revoke 三键：`schemaVersion, ref, idempotencyKey`
- `schemaVersion=1`
- `ref`：与 012-P inspect 同一形，`kind="model-network-preparation"`，`id` 安全 ASCII 1..256 且以 `mnprep:` 开头，`revision=1`
- `idempotencyKey`：安全 ASCII 1..256（同 10-003-A-C / ITEM-13 Host）
- extra-key / `origin` / `path` / `url` / `authorization` / `execute` / `dispatch` / `fetch` / `Date` / `token` / `reason` / `dispatchFingerprint` / compatible：`MODEL_INPUT_INVALID`，行不变
- 缺行：`MODEL_NETWORK_NOT_FOUND`
- 行存在但 authority 不符：`MODEL_NETWORK_AUTHORITY_INVALID`
- 同 attested + 同 `idempotencyKey` + 同 ref replay 同一 snapshot
- 同 `idempotencyKey` 换 ref → `MODEL_NETWORK_IDEMPOTENCY_CONFLICT`，行不变
- `prepared` → `revoked` 后 `prepare_keys` 保留；同 attempt + 同五元组 `prepare` 回放 **revoked** snapshot，`mint_count` 不增加
- 同 attempt 换五元组仍 `MODEL_NETWORK_IDEMPOTENCY_CONFLICT`
- 新 attempt 仍可另 mint
- revoked 行仍占 012-P / 12-008 `16384`；不删行、不腾容量
- restart 清空表；旧 ref `MODEL_NETWORK_NOT_FOUND`
- 无 TTL / Clock / 新 digest tag / token consume / lease / HTTP / `reason`

幂等 key = `"revoke\0" + owner_digest + runtime_instance + host_instance_epoch + idempotencyKey`。

### 1.2 非目标

`model_network_*_v1` command、ACL toml、`createTauriModelNetworkHostPort`、改 `COMMAND_NAMES`、改 `default.toml`、改 012-H/J/P 产品语义以外的 additive `status=revoked`、origin/path 进本刀源码/snapshot/fixture、after-dispatch cancel、`dispatchFingerprint` 查表、三态、自动重放、声称 Host cancel 整条已闭合。不重做 inspect。

## 2. 必要背景与系统边界

ITEM-03 拥有表字段与 assert。ITEM-02 拥有 `lib.rs` 长期 owner；本切片 **不得** 改 `lib.rs`（012-P 已挂 `HostState.model_network` + handshake bind）。不领 02-018 其余接线。012-H / 012-J JS Port 不改。`model.network@1` 与四 command 字面量保持 02-018 已冻，本刀不登记。

012.md `ModelDispatchCancelReceiptV1` / `reason` 仍只活在 012-J。本刀 snapshot 不投影 `outcome` / `dispatchKnown`。

## 3. 架构位置与调用链

```text
test / future native command
→ ModelNetworkState.revoke(authority, {schemaVersion,ref,idempotencyKey})
→ 九键 snapshot status=revoked
→ assert_prepared(...) = MODEL_NETWORK_REVOKED
```

未来 012-H factory 把 JS cancel-prepared 译成本 `revoke`、after-dispatch `cancel`、`execute`、HTTP 本页不存在。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-03-model-credential-usage/contract.md
docs/items/ITEM-03-model-credential-usage/behavior.md
docs/items/ITEM-03-model-credential-usage/README.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012-P.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012-Q.md
crates/prologue-host-tauri/src/model_network.rs
crates/prologue-host-tauri/tests/item_03_model_network.rs
packages/sdk/test/fixtures/item-03/model-network-prepare-revoke.v1.json
```

禁止改 `lib.rs`、`COMMAND_NAMES`、`default.toml`、ACL generated、`build.rs`、bridge/adapter/manifest、`createTauriModelNetworkHostPort`、roadmap、008 航海词页、`packages/sdk/src/**`、012-H/J/O 产品。fixture `FX-ITEM-03-036`。禁止占用 `FX-ITEM-03-022` / `FX-ITEM-03-035`。数字字面不得下划线。

`model_network.rs` 只许 additive：`LiveStatus { Prepared, Revoked }`、`revoke_keys`、`revoke`、`assert_prepared` 在 mismatch 之前判 `Revoked`、`snapshot` 的 `status` 跟行走。禁止 `#[tauri::command]`、`execute` / `send` / `connect` / `dns` 方法。012-P `allow(dead_code)` 规则不变。

### 4.1 revoke 三键与 snapshot

合法输出九键、own key 恰好：

`schemaVersion, status, ref, attemptRef, routeKey, routeProfileRef, networkRequestDigest, guardDigest, receiptDigest`

`status="revoked"`。其余八个字段与 revoke 前 prepared snapshot 相同。禁止键不得出现。

### 4.2 表姿势

抄 `10-003-A-E`：同一 `Mutex`；`revoke_keys: HashMap<String,String>`；不 persist Store；无 `Date`。`NetworkRow` 增加 `status`，默认 `Prepared`。不 import `FenceAuthority` / `DispatchFenceState`。

## 5. Contract

### CTR-ITEM-03-044

**Surface：** `crates/prologue-host-tauri/src/model_network.rs#ModelNetworkState.revoke`。无 public JS export。无 Tauri command。

**输入 / 输出：** 三键 revoke → 九键 snapshot（`status=revoked`）。inspect 两键可读 revoked。assert 无 IPC。

**稳定错误：** 012-P 六码 + `MODEL_NETWORK_REVOKED`。

**Mock / 消费方：** focused `FX-ITEM-03-036` + 既有 `item_03_model_network` / `FX-ITEM-03-035` 回归。Mock 不能证明 ACL 或发网。后继 JS command / after-dispatch cancel 不得由本页预领。

**版本：** `1`。改 34/11 / 加 JS command / 发网 / execute 可达 / 发明 after-dispatch 状态 / 012 整页进入本切片为 breaking。

## 6. 行为与边界

不 persist。无 `Date`。不消费 token。N/A：secret。Provider effect=0。revoke / inspect / 再 prepare 回放均不增加 request count。restart 后旧 ref `NOT_FOUND`。012-H `execute` 仍任意输入 `MODEL_INPUT_INVALID`。本刀无 command，故 default ACL 下也不可从 JS 到达。

## 7. 验收

`model-network-prepare-revoke.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-03-036",contractVersion:1,cases:[...]}`。fixture 全文不得匹配 `authorization|https://|origin|bearer |x-api-key`。

`cwd=/Users/yijunwang/code/prologue`：

```bash
cargo test --manifest-path crates/Cargo.toml --locked -p tauri-plugin-prologue-host --test item_03_model_network -- --test-threads=1
node scripts/check-architecture.mjs --verify-only
```

至少：合法 revoke → inspect `status=revoked` 且九键无 origin/path/url/authorization；revoke 后再 `assert_prepared` = `MODEL_NETWORK_REVOKED`；已 revoked 同 key 同 ref 回放；同 key 换 ref conflict；缺行 `NOT_FOUND`；authority mismatch；extra-key / `reason` / `dispatchFingerprint` 非法；revoke 后同 attempt 同五元组 prepare 回放 revoked 且 `mint_count` 不变；换五元组仍 conflict；restart `NOT_FOUND`；012-P / FX-035 回归仍绿。`COMMAND_NAMES.len()==34` 且不含 `model_network`。源码无 `execute`/`send`/`connect`/`dns` 方法。`ARCHITECTURE_VALID`。

## 8. 失败与恢复

需要改 34/11、领取十六文件、发网、把 execute 做成可达外呼、实现 after-dispatch cancel、重做 inspect 切片、或把 012 / 010 / 008 / 04-011 / 12-005 整页标 ready 时停止。

## 9. 开工顺序

页首已 `ready / done`。03-012 / 010 / 008 / 04-011 / 12-005 整页保持 blocked。
