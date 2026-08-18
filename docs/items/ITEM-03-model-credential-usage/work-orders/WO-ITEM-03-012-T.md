# WO-ITEM-03-012-T fail-closed HTTP/TLS client

> 本页是 ACT-ITEM-03-012 的 **012-T** 唯一开工入口。实现者只读本页、CTR-ITEM-03-046、已验收 012-S/P/Q、[`WO-ITEM-02-022`](../../ITEM-02-runtime-host-storage/work-orders/WO-ITEM-02-022.md)、012.md §4.4/§4.5/§5.2。这是一份可独立观察的组合切片：HTTP/TLS crate + fail-closed client + fake I/O，证明 execute **0 request byte**。**不得把 03-012 / 03-010 / 05-008 / 04-011 / 12-005 / 10-003 整页标 ready。** 不得再切 Host-private 表。不得把 execute 做成可达外呼。不得占用 `012-G` / `012-R` / `012-S` / `010-H` / `004-AO` / `FX-ITEM-03-022` / `035` / `036` / `037`。字母是 **`T`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-03` / `ACT-ITEM-03-012` 切片 `03-012-T` / `CTR-ITEM-03-046` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Cargo 三文件（经 02-022）+ fail-closed client + execute decode 后拒 send。**不覆盖** 012-08 ledger、token consume、三态、after-dispatch cancel、live DNS/TLS/HTTP write、12-005 OS、012 整页、012-H 产品 |
| 已完成前置 | 012-S `done/accepted`（`bac07a24`）；02-022 docs-only 登记；012-P/Q 表；42/13 |
| 直接后继 | 012-08 ledger/execute CAS、after-dispatch Host cancel、012 / 010 / 008 / 04-011 / 12-005 整页仍 `incomplete/blocked` |
| 迁移分类 | `全新实现` 借鉴 012.md §4.5 + 005-D「可达但不解锁整行」；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 012-S 接线 + P/Q 表 + 02-008 workspace + 02-022 crate 字面 | **closed** |
| `02` 012-08 ledger / token consume / 三态 / after-dispatch cancel / 12-005 OS | **out of scope**。Architecture：无 08 durable `dispatching_ambiguous` 则 execute **不得 send** |
| `03` `012-G` / `012-R` / `012-S` / `010-H` / `004-AO` / `FX-ITEM-03-022` / `035` / `036` / `037` | **out of scope** |

本页关闭 `BLOCK-03-012-04` 的 **HTTP/TLS crate + fail-closed client / 0 request byte** 半边。不解 live DNS/connect/TLS/write。不解 08 ledger。不把 012 标 ready。

**为什么能冻（与 005-D 同一裁决）：** 012-S 已关「不可达 handler」。页首不 ready 只因 HTTP / ledger / 三态。本刀把 HTTP 半边做成诚实 fail-closed：crate 入 lock、fake I/O 可数、execute invoke 达 handler，**仍 0 request byte**。不依赖未验收 08 / token / 12-005。只加 Cargo 而无 client 过薄；本刀有可观察拒 send。

**为什么不是 08、不是再切表：** `dispatching_ambiguous` 必须在任何 request byte 之前 durable commit。无 08 则不得 send。P/Q 行仍只有 `prepared|revoked`。不得写 `dispatching_ambiguous` / `streaming` / `ended`。不得自动 replay。

## 1. 功能与目标

1. 经 02-022 把 `http` / `rustls` 写成 `prologue-host-tauri` **直接**依赖并锁入 `crates/Cargo.lock`。产品源必须引用这两 crate，禁止未使用依赖。
2. `ModelNetworkState` 持有 fail-closed client + fake I/O 计数。只实现 fake 路径。
3. 收窄 012-S execute：合法六键 **invoke=1**，decode + `assert_prepared` 后 `MODEL_NETWORK_SEND_CLOSED`。mint/行不变。resolve/open/tls/write 计数恒 0。
4. 012-H 产品源不改。旧脚本化 `execute` 仍任意输入 `MODEL_INPUT_INVALID`。
5. 42/13 与 default16 不变。

### 1.1 控制顺序

```text
createTauriModelNetworkHostPort().execute(六键)
→ JS compileExecute；非法 invoke=0
→ getBridge().modelNetworkExecute
→ plugin:prologue-host|model_network_execute_v1
→ handle(..., "execute")
→ authority_for
→ refuse_request_bytes
   → decode 六键
   → assert_prepared（只读）
   → refuse_count += 1
   → MODEL_NETWORK_SEND_CLOSED
→ 禁止 resolve_name / open_socket / handshake_tls / write_http
```

- 缺 transport：`MODEL_NETWORK_AUTHORITY_INVALID`（相对 012-S「authority 前恒拒」的收窄）。
- 形错：`MODEL_INPUT_INVALID`，`refuse_count` 不变。
- 缺行 / revoked / mismatch：012-P/Q 码，`refuse_count` 不变。
- 只有 `assert_prepared` 成功才 `SEND_CLOSED` 且 `refuse_count+=1`。
- 无 `HostClock` / JS `Date` / token consume / fence 产品。

### 1.2 输入输出（写死）

本刀 execute **不是** 012.md §4.1 最终 DTO，也不是 012-H 信封。08 若改键必须 Contract review。

| 方法 | JS / Host 输入 | 输出 |
|---|---|---|
| `execute` 合法 | 六键 `schemaVersion, attemptRef, ref, networkRequestDigest, guardDigest, receiptDigest` | `MODEL_NETWORK_SEND_CLOSED`；invoke=1；行/mint 不变 |
| `execute` 非法 | extra-key / `origin` / `path` / `url` / `authorization` / `fetch` / `Date` / `token` / compatible / 012-H `preparation`+`request` / 012-I `dispatchFingerprint` / 012-J `reason` | `MODEL_INPUT_INVALID`；invoke=0 |
| `execute` `{schemaVersion:1}` | 012-S `execute-any` | 仍 `MODEL_INPUT_INVALID`；invoke=0 |

- `schemaVersion=1`。`attemptRef`=`ExactRef<"attempt">`。`ref`=`ExactRef<"model-network-preparation">` 且 id 以 `mnprep:` 开头。三 digest=`sha256:`+64 小写 hex。
- 成功快照不存在。Host 不得回 `ok`。JS `execute` 仍 `Promise<never>`。
- 无 origin / path / url / authorization 进源码 / snapshot / fixture（`https://` 禁止出现在本刀源码与 fixture）。

### 1.3 非目标

`reqwest` / `hyper` / `ureq` / `native-tls` / `hickory` / `tokio` 直接依赖、aws-lc/ring crypto provider、live getaddrinfo / listen / connect / TLS handshake / write、12-005 IP hard-deny 表、token consume、durable ledger、三态、`dispatching_ambiguous` / `streaming` / `ended`、after-dispatch cancel、改 012-H/I/J 产品、改 42/13 / default16、标 012 / 010 / 008 / 04-011 / 12-005 / 10-003 ready、占用 `012-G` / `012-R` / `012-S` / `FX-ITEM-03-022` / `035` / `036` / `037`。

## 2. 必要背景与系统边界

| 已验收 | 本页怎么用 |
|---|---|
| 02-022 | **唯一** Cargo 三文件领取许可 |
| 012-S | 四 command 已登记。本页只收窄 execute；不重领十七路径 |
| 012-P/Q | 表权威。本页只读 `assert_prepared` |
| 012-H/I/J | **不改** |
| 005-D | `osAdapter="none"` 同构：可达但不冒充整行 |

ITEM-02 拥有 Cargo/lock 长期 owner。ITEM-03 拥有 fail-closed client 与 execute 拒 send 语义。无 03→12→03 环。Architecture：无 08 则不得 send。

## 3. 架构位置与调用链

```text
012-T execute（0 request byte）
→ createTauriModelNetworkHostPort().execute
→ ITEM-02 typed bridge / prologue-host:model-network
→ refuse_request_bytes
→ 禁止 live I/O

future 012-08（本页不实现）
→ durable dispatching_ambiguous 之后才允许 write_http
```

无 public facade。不解 08 / 三态 / 012 整页。

## 4. 技术逻辑

### 4.1 允许修改

**02-022 委托的 Cargo（必须全写）：**

1. `crates/Cargo.toml`（只加 §4.2 两条 workspace.dependencies）
2. `crates/Cargo.lock`
3. `crates/prologue-host-tauri/Cargo.toml`（只加上述两条依赖）

**ITEM-03 语义：**

```text
packages/sdk/src/host/tauri/model-network.ts
packages/sdk/test/item-03/model-network-send-closed.test.ts
packages/sdk/test/fixtures/item-03/model-network-send-closed.v1.json
crates/prologue-host-tauri/src/model_network.rs
crates/prologue-host-tauri/src/lib.rs
crates/prologue-host-tauri/tests/item_03_model_network.rs
docs/items/ITEM-03-model-credential-usage/contract.md
docs/items/ITEM-03-model-credential-usage/behavior.md
docs/items/ITEM-03-model-credential-usage/README.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012-T.md
docs/items/ITEM-02-runtime-host-storage/work-orders/WO-ITEM-02-022.md
```

`lib.rs` **只许** `policy()` 为 `MODEL_NETWORK_SEND_CLOSED` 加一臂 `("never","fix_input")`。禁止改 handshake / handler / `generate_handler!` / HostState 字段。

禁止改 012-H/I/J 产品、`network-host.ts`、`permissions/default.toml`、public `host/tauri.ts`、API Report、roadmap、`scripts/check-docs.mjs`、`docs/wyj-verify/**`。fixture `FX-ITEM-03-038`。禁止占用 `FX-ITEM-03-022` / `035` / `036` / `037`。数字字面不得下划线。

### 4.2 Crate 字面（02-022 已冻，本页必须用）

```toml
http = "1.5.0"
rustls = { version = "0.23.43", default-features = false, features = ["std"] }
```

禁止本刀加 `reqwest` / `hyper` / `ureq` / `native-tls` / `hickory*` / `tokio` / `aws-lc-rs` / `ring`。`http` 只引用 `http::Method::POST`。`rustls` 只引用 `rustls::ProtocolVersion::TLSv1_2` 作最低版本常量。禁止 `ClientConfig` handshake、自定义 CA、`dangerous()`、证书/hostname bypass。禁止源码出现 `https://`。

### 4.3 Fail-closed client

放在 `ModelNetworkState` 内，**不是**新表、不是 Host field。

计数（`u64`，与表同一 mutex 或独立 `AtomicU64`，重启随 `restart()` 清零）：

`resolve_count` / `open_socket_count` / `handshake_tls_count` / `write_http_count` / `refuse_count`

方法名写死，避免破坏 012-S `SOURCE.contains("fn execute")` 等断言：

- 禁止 `fn execute` / `fn send` / `fn connect` / `fn dns`
- 允许 `fn refuse_request_bytes`
- fake I/O 若存在，只许 `fn resolve_name` / `fn open_socket` / `fn handshake_tls` / `fn write_http`；本刀 execute **不得调用**它们

`handle(..., "execute")`：`authority_for` 后调 `refuse_request_bytes`。去掉 `assert_prepared` 的 `allow(dead_code)`。

### 4.4 JS

`compileExecute`：六键闭集。非法 throw `MODEL_INPUT_INVALID` 且 invoke=0。合法调 `modelNetworkExecute`，经已有 `decodeModelNetworkTransport`。Host `ok` = 本刀失败（必须当 `MODEL_NETWORK_UNAVAILABLE`）。政策表加 `MODEL_NETWORK_SEND_CLOSED` = `{retry:"never",recovery:"fix_input"}`。

## 5. Contract

### CTR-ITEM-03-046

**Surface：** `ModelNetworkState.refuse_request_bytes` + Tauri factory `execute` 六键 + `http`/`rustls` 直接依赖。无 public export。无 `PrologueHost` field。012-H/I/J 不变。

**输入 / 输出：** 六键 → `MODEL_NETWORK_SEND_CLOSED`。形错 invoke=0。缺行/revoked/mismatch 用 012-P/Q 码。JS 无 origin/path。request byte=0。

**稳定错误：** 012-S 七码 + `MODEL_NETWORK_SEND_CLOSED` + existing `HOST_*`。不发三态 / `RECONCILIATION_REQUIRED` / Provider 码。

**Mock / 消费方：** focused `FX-ITEM-03-038` + 012-S/P/Q 回归。Mock 不能证明 ACL 或外网。012-08 不得把本页当 execute 已通或可 send。

**版本：** `1`。加 live I/O crate / 启用 crypto provider / execute 回 `ok` 或三态 / 写 P/Q 为 `dispatching_ambiguous` / 改 42/13 / 把 012 整页标 ready 为 breaking。

## 6. 行为与边界

- 只有 `prologue-host:default`：四 command 仍在 handler 前 ACL deny。
- 显式 `prologue-host:model-network`：execute 可达 handler；合法六键仍 `SEND_CLOSED`，0 request byte。
- 同六键两次：两次 `SEND_CLOSED`，mint 不变，行仍 `prepared`，`write_http_count=0`。不是成功回放。
- revoked 行：`MODEL_NETWORK_REVOKED`，`refuse_count` 不变。
- restart / 新 `HostState`：计数与行清空。
- N/A：secret。不 persist Store。无 `Date`。不消费 token。
- 并发：同一 mutex 读行。两 execute 都拒 send。无最后写入者获胜。
- Provider effect=0。不得自动 replay。
- 012-H 源码与测试不得改。

## 7. 验收

`model-network-send-closed.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-03-038",contractVersion:1,cases:[...]}`。fixture 全文不得匹配 `authorization|https://|origin|bearer |x-api-key`。

至少：合法六键 + prepared → invoke=1、`SEND_CLOSED`、mint/行不变、四 I/O 计数=0、`refuse_count=1`；再 execute 仍 0 write；extra-key / `origin` / 012-H 信封 / `{schemaVersion:1}` invoke=0；缺行 `NOT_FOUND`；revoked=`REVOKED`；缺 transport=`AUTHORITY_INVALID`；源码含 `http::Method::POST` 与 `rustls::ProtocolVersion::TLSv1_2`；无 `fn execute`/`fn send`/`fn connect`/`fn dns`/`https://`；`cargo metadata` 中 `tauri-plugin-prologue-host` 直接依赖含 `http` 与 `rustls`；012-S/P/Q 回归仍绿；42/13 不变。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03/model-network-send-closed.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03/model-network-host-port.test.ts
cargo test --manifest-path crates/Cargo.toml --locked -p tauri-plugin-prologue-host --test item_03_model_network -- --test-threads=1
cargo metadata --locked --manifest-path crates/Cargo.toml --format-version 1 --no-deps
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] `http`/`rustls` 为直接依赖且产品源引用；lock 已更新
- [x] 合法 execute invoke 达 handler 后 `SEND_CLOSED`；I/O 四计数=0；mint/行不变
- [x] 上列命令 exit 0；012-S `execute-any` 仍 invoke=0；012 / 010 / 008 / 04-011 / 12-005 整页仍 blocked

**最终验收：`ACCEPT`。** focused TS 13/13；012-S host-port 14/14；Rust `item_03_model_network` 22/22；`cargo metadata --locked` 证明 `tauri-plugin-prologue-host` 直接依赖含 `http` 与 `rustls`（`rustls` `default-features=false` + `std`）；`ARCHITECTURE_VALID`。独立复核 `ACCEPT`（无 Blocker/P1）。合法六键 invoke=1 后 `MODEL_NETWORK_SEND_CLOSED`，mint/行仍 `prepared`，`resolve/open/tls/write=0`，`refuse_count` 递增。`{schemaVersion:1}` 仍 invoke=0 / `MODEL_INPUT_INVALID`。缺 transport=`MODEL_NETWORK_AUTHORITY_INVALID`。accepted 拓扑仍为 **42/13**。012 / 010 / 008 / 04-011 / 12-005 整页仍 `incomplete/blocked`。

**012-U leftover：** 合法输入改为七键。`legal-six-key-prepared` 现为 `MODEL_INPUT_INVALID` invoke=0。`execute-any` 仍 invoke=0。本页仍 `ready/done`，不重开。

## 8. 失败与恢复

需要 live send、加禁止 crate、写 `dispatching_ambiguous`、消费 token、改 012-H、把 012 / 010 / 008 / 04-011 / 12-005 标 ready、或占用 `012-G` / `012-R` / `012-S` 时停止。

无 08 ledger 时任何 request byte 都是本刀失败。不自动 replay。

## 9. 开工顺序

1. 确认本页 `ready/ready`、012-S / 02-022 已登记。03-012 整页保持 `incomplete/blocked`。
2. 先按 02-022 写 Cargo 三文件并 `cargo update` 只引入已冻两 crate，再写 `refuse_request_bytes` 与 focused 测试。
3. 012 / 010 / 008 / 04-011 / 12-005 保持 blocked。
