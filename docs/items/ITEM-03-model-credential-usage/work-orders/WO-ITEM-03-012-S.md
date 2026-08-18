# WO-ITEM-03-012-S JS command 产品接线

> 本页是 ACT-ITEM-03-012 的 **012-S** 唯一开工入口。实现者只读本页、CTR-ITEM-03-045、已验收 012-P/Q、[`WO-ITEM-02-018`](../../ITEM-02-runtime-host-storage/work-orders/WO-ITEM-02-018.md) §4.1/§4.3、[`WO-ITEM-12-005-D`](../../ITEM-12-policy-sandbox/work-orders/WO-ITEM-12-005-D.md) 接线姿势。这是一份可独立观察的组合切片：`createTauriModelNetworkHostPort` + 四 typed command + 已挂 `HostState.model_network`。**不得把 03-012 / 03-010 / 05-008 / 04-011 / 12-005 整页标 ready。** 不得再切 Host-private 表。不得加 HTTP/TLS/DNS crate。不得把 `execute` 做成可达外呼。不得占用 `012-G` / `012-R` / `010-H` / `004-AO` / `FX-ITEM-03-022` / `035` / `036`。字母是 `S`，不是 `G`，不是 `R`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-03` / `ACT-ITEM-03-012` 切片 `03-012-S` / `CTR-ITEM-03-045` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | JS Port + 02-018 §4.3 十七路径 + 四 handler + `handle`。**不覆盖** HTTP/TLS、ledger/execute CAS、三态、after-dispatch cancel、012 整页、012-H 产品 |
| 已完成前置 | 012-P/Q `done/accepted`；02-018 登记半边 `done`；005-D 已关 lease 产品「不可达」；012-H/I/J 产品语义不变 |
| 直接后继 | 012-04 HTTP/TLS、012-08 ledger/execute CAS、after-dispatch Host cancel、012 / 010 / 008 / 04-011 / 12-005 整页仍 `incomplete/blocked` |
| 迁移分类 | `适配复用` 005-D 接线 + 02-018 字面 + 012-P/Q 表；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 012-P/Q 表 + 02-018 IDs + 005-D 接线姿势 | **closed** |
| `02` HTTP/TLS / ledger / 三态 / after-dispatch cancel / 012 整页 | **out of scope** |
| `03` `012-G` / `012-R` / `010-H` / `004-AO` / `FX-ITEM-03-022` | **out of scope**。012-R leftover 否决的是 ledger 表，不是本刀 |

本页关闭 `BLOCK-03-012-03` 的 **JS command 产品接线**半边。不把 012 标 ready。不解 HTTP / ledger / 三态。012-H 旧 Port `execute` 仍不可达。

**为什么能冻（与 005-D 同一裁决）：** 01～04 登记半边已关；lease 产品半边已由 005-D 关「不可达」；P/Q 表已验收。012 页首不 ready 只因 HTTP / ledger / 三态。独立切片领取 02-018 §4.3，整页保持 `incomplete/blocked`。可独立观察：JS prepare/inspect/cancel 到达已验收表；`execute` command 1:1 登记但任意输入 `MODEL_INPUT_INVALID`、行不变、零 HTTP。

**为什么不是 012-R / 不是再切表：** 012-R 否决的是跨崩溃 ledger CAS。本刀不写 durable 行、不 consume token、不发明 `dispatching_ambiguous`。P/Q 表权威不变。

本页 accepted 后 accepted 拓扑是 **42/13**。default16 不变。

## 1. 功能与目标

JS 能走 internal factory 对已验收 012-P/Q 表发 prepare / inspect / cancel；`execute` 只登记、不可达外呼：

1. `createTauriModelNetworkHostPort({ getBridge })` 只暴露四方法。
2. prepare / inspect / cancel 先跑本页闭集 compile；非法 **invoke=0**，抛 `MODEL_INPUT_INVALID`。
3. typed bridge → `model_network_*_v1` → `handle` → `HostState.model_network`（012-P/Q `ModelNetworkState`）。
4. 成功：prepare/inspect/cancel 回九键 snapshot（`status=prepared|revoked`）。失败回 012-P/Q 码 + ITEM-02 `HOST_*`。
5. `execute`：JS 任意输入 `MODEL_INPUT_INVALID` 且 **invoke=0**。Host handler 任意输入 `MODEL_INPUT_INVALID`，不读表、不加锁写、零 HTTP。

### 1.1 控制顺序

```text
createTauriModelNetworkHostPort({ getBridge })
→ 本页闭集 compile（七键 / 两键 / 三键 / execute 恒拒）
→ getBridge().modelNetworkPrepare|Inspect|Cancel
→ plugin:prologue-host|model_network_*_v1
→ lib.rs handler → model_network::handle
→ ModelNetworkState.prepare|inspect|revoke
→ schema-1 envelope
```

- factory 依赖闭集只有 `getBridge`（005-D / A-F 式）。
- `getBridge` 返回 `{ modelNetworkPrepare, modelNetworkExecute, modelNetworkInspect, modelNetworkCancel }`。
- Host 独立闭集 decode，不信 JS 已校验。
- **无** `HostClock` / JS `Date`。handshake **已** `model_network.bind_transport`；本刀不改 bind 语义。
- `lib.rs` `policy()` 必须为 §4.3 七码写臂；禁止掉进 `_`。
- 幂等 / restart 清空 / 16384 / mint / revoke 回放：复用 012-P/Q，不另发明。

### 1.2 输入输出（写死）

| 方法 | JS 输入 | Host | JS 可见输出 |
|---|---|---|---|
| `prepare` | 012-P 七键 `schemaVersion, attemptRef, routeKey, profileRef, networkRequestDigest, guardDigest, receiptDigest` | `prepare` | 九键 snapshot |
| `inspect` | 012-P 两键 `schemaVersion, ref` | `inspect` | 九键 snapshot |
| `cancel` | 012-Q 三键 `schemaVersion, ref, idempotencyKey` | `revoke` | 九键 snapshot（`status=revoked`） |
| `execute` | **任意** | handler 恒拒 | `MODEL_INPUT_INVALID`；invoke=0 |

- 九键 own key 恰好：`schemaVersion, status, ref, attemptRef, routeKey, routeProfileRef, networkRequestDigest, guardDigest, receiptDigest`。`status` ∈ `{prepared,revoked}`。
- JS 只见 ExactRef / 安全 enum / digest。**无 origin / path / url / authorization。**
- 无 JS `assert`。`assert_prepared` 仍只给测试与未来 execute。
- extra-key / `origin` / `path` / `url` / `authorization` / `fetch` / `Date` / `token` / compatible / 012-I 的 `attemptRef`+`dispatchFingerprint` / 012-J 的 `reason`+`dispatchFingerprint` 出现在 prepare/inspect/cancel = `MODEL_INPUT_INVALID`，invoke=0。
- after-dispatch 不存在，无 dispatched 行。`cancel` 不得接受 012-J 四键。
- 不得改 012-H / 012-I / 012-J 产品文件。旧 Port `execute` 仍任意输入 `MODEL_INPUT_INVALID`。

### 1.3 非目标

`PrologueHost` field、第五 IPC、`permissions/default.toml`、public `host/tauri.ts`、API Report、HTTP/TLS/DNS crate、`reqwest`/`hyper`/`ureq`/`native-tls`/`rustls`/`hickory`、token consume、durable ledger、三态、`dispatching_ambiguous` / `streaming` / `ended`、after-dispatch cancel、改 012-H 产品语义、标 012 / 010 / 008 / 04-011 / 12-005 ready、占用 `012-G` / `012-R` / `FX-ITEM-03-022` / `035` / `036`。

## 2. 必要背景与系统边界

| 已验收 | 本页怎么用 |
|---|---|
| 02-018 §4.1 四 command / ACL / factory | 原样登记 |
| 02-018 §4.3 十七路径 | **本页唯一领取**；03-012 整页不得领 |
| 012-P/Q 表 | 权威；本页只加 `handle` + 四 command |
| 012-H/I/J | **不改**。本页是新 Tauri factory，不是旧脚本化 Port |
| 005-D | factory / `policy()` 臂 / 38→42 姿势 |

ITEM-03 拥有 Port / 行 / handler 语义。ITEM-02 拥有 shared 十七路径。无网。无 03→12→03 环。

## 3. 架构位置与调用链

```text
future 012-04/08 execute（本页不实现）
→ createTauriModelNetworkHostPort().prepare|inspect|cancel
→ ITEM-02 typed bridge / prologue-host:model-network
→ ModelNetworkState
```

无 public facade。`@prologue/sdk/host/tauri` 仍 `unavailable`。本页 **不解** HTTP / ledger / 三态 / 012 整页。

## 4. 技术逻辑

### 4.1 允许修改

**02-018 §4.3（必须全写；4 command 故 17 路径）：**

1. `packages/sdk/src/host/contract.ts`（**零** `PrologueHost` field；只许 type re-export）
2. `packages/sdk/src/host/manifest.ts`（加 `model.network@1` 四 command）
3. `packages/sdk/src/host/tauri/bridge.ts`（四 method + invoke + decode）
4. `packages/sdk/src/host/tauri/adapter.ts`（`COMMAND_BY_CAPABILITY` + `COMMANDS`；**不**实例化 factory）
5. `packages/sdk/test/item-02/tauri-host-adapter.contract.test.ts`（38→42，12→13）
6. `crates/prologue-host-contract/src/lib.rs`（`COMMAND_NAMES`/`FULL_COMMAND_IDS` 42；`CAPABILITY_COMMANDS` 13；code-unit 序：`model_network_cancel_v1` / `execute` / `inspect` / `prepare` 插在 `lease_renew_v1` 与 `permission_rule_set_*` 之间；capability `model.network@1` 插在 `host-sandbox@1` 与 `permission-snapshot-relation@1` 之间）
7. `crates/prologue-host-contract/tests/fixtures/protocol-v1.bundle.json`
8. `crates/prologue-host-contract/tests/protocol_v1.rs`
9. `crates/prologue-host-tauri/build.rs`
10. `crates/prologue-host-tauri/permissions/model-network.toml`
11. `.../autogenerated/commands/model_network_cancel_v1.toml`
12. `.../autogenerated/commands/model_network_execute_v1.toml`
13. `.../autogenerated/commands/model_network_inspect_v1.toml`
14. `.../autogenerated/commands/model_network_prepare_v1.toml`
15. `.../autogenerated/reference.md`
16. `crates/prologue-host-tauri/src/lib.rs`（四 `#[tauri::command]` + `generate_handler!` 四项 + `policy()` 七臂 + `handle_model_network`。**禁止**改 handshake `bind_transport`）
17. `crates/prologue-host-tauri/tests/plugin_contract.rs`

**ITEM-03 语义（本页点名）：**

```text
packages/sdk/src/model/ports/model-network-host-port.ts
packages/sdk/src/host/tauri/model-network.ts
packages/sdk/test/item-03/model-network-host-port.test.ts
packages/sdk/test/fixtures/item-03/model-network-host-port.v1.json
crates/prologue-host-tauri/src/model_network.rs
crates/prologue-host-tauri/tests/item_03_model_network.rs
docs/items/ITEM-03-model-credential-usage/contract.md
docs/items/ITEM-03-model-credential-usage/behavior.md
docs/items/ITEM-03-model-credential-usage/README.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012-S.md
docs/items/ITEM-02-runtime-host-storage/work-orders/WO-ITEM-02-018.md
```

**机械 38→42 断言（只改 len / 四名字出现，不改编排）：**

```text
crates/prologue-host-tauri/tests/item_10_dispatch_fence.rs
crates/prologue-host-tauri/tests/item_12_policy_receipt.rs
crates/prologue-host-tauri/tests/item_12_permission_snapshot_relation.rs
crates/prologue-host-tauri/tests/item_12_sandbox_lease.rs
crates/prologue-host-tauri/tests/item_13_file_mutation_queue.rs
crates/prologue-host-tauri/tests/item_16_checkpoint_snapshot.rs
```

`item_03_model_network.rs` 同时改语义：删「名字不得含 `model_network`」；改为 `len()==42`、capability 13、四名字都在。实现期间文档不得把 42/13 写成当前 accepted。

禁止改 `permissions/default.toml`、`authorized-root.toml`、`policy-receipt.toml`、`permission-snapshot-relation.toml`、`file-read.toml`、`dispatch-fence.toml`、`host-sandbox.toml`、public `host/tauri.ts`、package/API Report、012-H/I/J 产品源、`network-host.ts` / `network-host-inspect.ts` / `network-host-cancel.ts`、roadmap、`scripts/check-docs.mjs`、`docs/wyj-verify/**`。fixture `FX-ITEM-03-037`。禁止占用 `FX-ITEM-03-022` / `035` / `036`。数字字面不得下划线。不得加 HTTP/TLS/DNS crate。

### 4.2 Port 与错误

```ts
interface ModelNetworkHostPort {
  prepare(input: unknown): Promise<ModelNetworkPreparationSnapshotV1>;
  execute(input: unknown): Promise<never>;
  inspect(input: unknown): Promise<ModelNetworkPreparationSnapshotV1>;
  cancel(input: unknown): Promise<ModelNetworkPreparationSnapshotV1>;
}
```

抛出对象 exact keys=`code,retry,recovery,operation`。`operation∈{prepare,execute,inspect,cancel}`。七码 retry 见下表。`HOST_RESPONSE_INVALID` / `HOST_CAPABILITY_MISSING` / `HOST_COMMAND_MISSING` / `HOST_TRANSPORT_UNAVAILABLE` 保持 ITEM-02 owner。snapshot 按键 copy/freeze。

| code | retry | recovery |
|---|---|---|
| `MODEL_INPUT_INVALID` | `never` | `fix_input` |
| `MODEL_NETWORK_IDEMPOTENCY_CONFLICT` | `never` | `fix_input` |
| `MODEL_NETWORK_NOT_FOUND` | `never` | `fix_input` |
| `MODEL_NETWORK_MISMATCH` | `never` | `fix_input` |
| `MODEL_NETWORK_REVOKED` | `never` | `fix_input` |
| `MODEL_NETWORK_AUTHORITY_INVALID` | `never` | `reopen_runtime` |
| `MODEL_NETWORK_UNAVAILABLE` | `after_restart` | `reopen_runtime` |

`model_network.rs` 增加 `handle(state, transport_id, payload, "prepare"|"inspect"|"cancel"|"execute")`：`authority_for` 后调表方法；`"execute"` **在 authority / 表锁之前**返回 `MODEL_INPUT_INVALID`。去掉仅因无 command 而存在的 `#[allow(dead_code)]`（`prepare`/`inspect`/`revoke`/`authority_for`）。**禁止**给 `ModelNetworkState` 加 `execute` / `send` / `connect` / `dns` 方法。`assert_prepared` / `restart` / `mint_count` 仍可 `allow(dead_code)`。

ACL toml 抄 `host-sandbox.toml`：set `model-network` = 四个 `allow-model-network-prepare-v1` / `allow-model-network-execute-v1` / `allow-model-network-inspect-v1` / `allow-model-network-cancel-v1`。generated command toml 抄 `host_sandbox_apply_v1.toml`。

`plugin_contract.rs`：`COMMAND_NAMES.len()==42`；`CAPABILITY_COMMANDS.len()==13`；`model-network.toml` 与 default16 / root4 / receipt3 / relation4 / file-read4 / dispatch-fence3 / host-sandbox4 pairwise disjoint；`DEFAULT_COMMAND_NAMES.len()==16` 且 default.toml 字节集不变。

`adapter.ts` capability 探针 command = `plugin:prologue-host|model_network_prepare_v1`。

### 4.3 `policy()` 臂（写死）

`lib.rs` `policy()` 必须为上表七码写臂，禁止掉进 `_`。`MODEL_NETWORK_MISMATCH` / `MODEL_NETWORK_REVOKED` 本刀 JS 不可达，仍须写臂。

## 5. Contract

### CTR-ITEM-03-045

**Surface：** `ModelNetworkHostPort` + `createTauriModelNetworkHostPort` + 四 Tauri command + `HostState.model_network`。无 public export。无 `PrologueHost` field。012-H/I/J 产品不变。

**输入 / 输出：** prepare=012-P 七键 → 九键 snapshot；inspect=两键 → 九键；cancel=012-Q 三键 → 九键 `status=revoked`；execute=任意 → `MODEL_INPUT_INVALID`。JS 无 origin/path。

**稳定错误：** 012-P/Q 七码 + existing `HOST_*`。本页不发三态 / `RECONCILIATION_REQUIRED` / Provider 码。

**Mock / 消费方：** focused `FX-ITEM-03-037` + plugin 42/13。Mock 不能证明 ACL 或发网。012-04/08 不得把本页当 execute 已通。

**版本：** `1`。第五 command / Host field / 改 default16 / 发网 / execute 可达外呼 / 发明 after-dispatch 状态 / 把 012-I/J 信封写成 JS inspect/cancel / 把 012 整页标 ready 为 breaking。本页 accepted 后 accepted 拓扑是 42/13。

## 6. 行为与边界

- 只有 `prologue-host:default`：四 command 在 handler / mint 前 deny。
- 显式 `prologue-host:model-network` 且 advertised：四 command 可达；不自动获得 root / receipt / fence / file-read / sandbox / touch。`execute` 可达 handler 但仍恒 `MODEL_INPUT_INVALID`。
- restart / 新 `HostState`：旧 ref `MODEL_NETWORK_NOT_FOUND`（012-P/Q）。
- N/A：secret。不 persist Store。无 `Date`。不消费 token。不发明 digest。
- 并发：复用 012-P/Q 同一 mutex。cancel winner 后 `assert_prepared`=`MODEL_NETWORK_REVOKED`。
- Provider effect=0。prepare / inspect / cancel / execute / replay 均不增加 request count。
- 012-H 源码与测试不得改；旧 Port `execute` 仍不可达。

## 7. 验收

`model-network-host-port.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-03-037",contractVersion:1,cases:[...]}`。fixture 全文不得匹配 `authorization|https://|origin|bearer |x-api-key`。不得写成 `FX-ITEM-03-022` 的 61-case oracle。

至少：Port prepare 合法 openai；extra-key invoke=0；`origin` invoke=0；inspect 两键九键；cancel 三键 → inspect `status=revoked`；已 revoked 同 key 回放；execute 任意 invoke=0 且 mint 不变；012-I/J 信封 invoke=0；无 JS `assert`；`HOST_CAPABILITY_MISSING` 原样；snapshot 无 origin/path/url/authorization；`COMMAND_NAMES.len()==42`；capability 13；default16 不变。组合：012-P/Q 表回归仍绿。`ModelNetworkState` 无 `execute`/`send`/`connect`/`dns` 方法。源码无 `fetch`/`connect(`/`send(` 作为 I/O。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03/model-network-host-port.test.ts
cargo test --manifest-path crates/Cargo.toml --locked -p tauri-plugin-prologue-host --test item_03_model_network -- --test-threads=1
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-02/tauri-host-adapter.contract.test.ts
cargo test --manifest-path crates/Cargo.toml --locked -p tauri-plugin-prologue-host --test plugin_contract -- --test-threads=1
cargo test --manifest-path crates/Cargo.toml --locked -p prologue-host-contract --test protocol_v1 -- --test-threads=1
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 四 command 经 Port 到达 012-P/Q 表；`execute` 任意输入 `MODEL_INPUT_INVALID`；零 HTTP
- [x] ACL toml explicit-only 且与 default16 / sandbox4 等 pairwise disjoint
- [x] 上列命令 exit 0；本页产品测试拓扑 42/13；012 / 010 / 008 / 04-011 / 12-005 整页仍 blocked

**最终验收：`ACCEPT`。** focused TS 14/14；Rust `item_03_model_network` 18/18；adapter 14/14；plugin 8/8；protocol 3/3；`ARCHITECTURE_VALID`。独立复核 `ACCEPT-WITH-P2`（无 Blocker/P1）。`COMMAND_NAMES.len()==42`；`CAPABILITY_COMMANDS.len()==13`；`DEFAULT_COMMAND_NAMES.len()==16`。`execute` JS/Host 任意输入 `MODEL_INPUT_INVALID` 且 invoke=0 / 不读表。accepted 拓扑现为 **42/13**。`default.toml` 未改。012 / 010 / 008 / 04-011 / 12-005 整页仍 `incomplete/blocked`。

## 8. 失败与恢复

需要第五 command、Host field、改 `default.toml`、加 HTTP crate、把 execute 做成可达外呼、实现 after-dispatch cancel、再切 Host-private 表、改 012-H 产品、把 012 / 010 / 008 / 04-011 / 12-005 整页标 ready、或占用 `012-G` / `012-R` 时停止。

prepare 在 mint 前失败为零行。revoke/restart 后旧 prepared 不复活。本页无外部 touch，无自动重放。

## 9. 开工顺序

1. 确认本页 `ready/ready`、012-P/Q / 02-018 `done`。03-012 整页保持 `incomplete/blocked`。
2. 先登记十七路径 + `handle`，再写 Port 与 focused 测试。实现期间文档不得把 42/13 写成当前 accepted。
3. 012 / 010 / 008 / 04-011 / 12-005 保持 blocked。
