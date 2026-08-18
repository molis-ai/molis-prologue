# WO-ITEM-02-022 — Host Model Network HTTP/TLS Crate Delegation

> 本页是 docs-only owner registration：冻结 additive HTTP/TLS crate 字面量，并把一次产品写入委托给 [`WO-ITEM-03-012-T`](../../ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012-T.md)。本页不写产品、不发网、不把 03-012 标 ready。§4.3 十七路径领取权仍是 012-S，不得改。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-02` / `ACT-ITEM-02-022` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 唯一目的 | 关闭 `BLOCK-03-012-04` **crate 登记**半边；一次产品写入已由 012-T 领取并完成 |
| 迁移分类 | `N/A / docs-only owner registration`；不复制 vendor 代码 |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 02-008 workspace + 02-018 拓扑 + 012-S 42/13 | **closed** |
| `02` live DNS/TLS/HTTP write / 012-08 ledger / 012 整页 | **out of scope** |
| `03` `012-G` / `012-R` / `012-S` 领取权 / `FX-ITEM-03-022` | **out of scope** |

**为什么走 ITEM-02 委托、不让 012-T 直接改 Cargo：** `BLOCK-03-012-04` 与 012.md §7.2 把 Cargo/lock 留在 ITEM-02。02-018 §4.3 十七路径不含 Cargo，且 012-S 禁止加 HTTP crate。workspace 已存在（02-008 `done`）；本页只补 HTTP/TLS 两条依赖的登记。

## 1. 功能与目标

冻结 012-T 可写入的 **恰好两条** workspace/plugin 依赖：

```toml
http = "1.5.0"
rustls = { version = "0.23.43", default-features = false, features = ["std"] }
```

- `http` 已在 lock 作传递依赖（1.5.0）；本页把它升为 `tauri-plugin-prologue-host` 直接依赖。
- `rustls` 0.23.43 是当前 0.23 线；`default-features=false` 且仅 `std`，禁止本刀打开 `aws_lc_rs` / `ring`。
- 产品 allowlist 为空。一次产品写入已由 **WO-ITEM-03-012-T** 领取并完成 crate + fail-closed client / 0 request byte。
- 不交付 live client、不改 42/13、不加第五 command、不把 network 写入 default16。

### 1.1 非目标

改 `lib.rs` handler、ACL、012-S 十七路径领取权、加 `reqwest`/`hyper`/`ureq`/`native-tls`/`hickory*`/`tokio`、把 03-012 / 03-010 / 12-005 标 ready。

## 2. 必要背景与系统边界

Current source：`crates/Cargo.toml` 三成员 workspace。登记时 `prologue-host-tauri/Cargo.toml` 无 HTTP/TLS/DNS 直接依赖；012-T 已按本页字面写入 `http` + `rustls`。`hyper` / `reqwest` / `tokio` 仍仅传递存在。02-008 禁止未使用依赖与浮动 major。

012-S 已 `done/accepted`。本页不解 HTTP 产品。ITEM-02 拥有 Cargo 长期 owner。

## 3. 架构位置与调用链

```text
012-T（本页不存在）
→ 直接依赖 http + rustls
→ fail-closed client / 0 request byte
→ 不得 live send
```

## 4. 技术逻辑

### 4.1 冻结 crate 字面

| crate | workspace 字面 | 允许用途（012-T） | 禁止 |
|---|---|---|---|
| `http` | `1.5.0` | `http::Method::POST` | 组装可发送 request 并写出 |
| `rustls` | `0.23.43`，`default-features=false`，`features=["std"]` | `ProtocolVersion::TLSv1_2` | handshake、custom CA、`dangerous()`、打开 crypto provider |

不得登记 `reqwest` / `hyper` / `ureq` / `native-tls` / `hickory-resolver` / `hickory-proto` / `tokio`。live DNS crate 未登记：无 08 时 live lookup 即 request-adjacent；fake resolver 不需要 crate。

### 4.2 一次性委托

012-T **只有**页首 `ready/ready` 时，才可在一个串行 diff 内写：

1. `crates/Cargo.toml`
2. `crates/Cargo.lock`
3. `crates/prologue-host-tauri/Cargo.toml`

只许加入 §4.1 两条。长期 owner 仍是 ITEM-02。012-S **不得**改这三文件。本页产品 allowlist **empty**。

## 5. Contract

### CTR-ITEM-02-002

本页消费 accepted `CTR-ITEM-02-002` 的 workspace/lock 规则，不新增 Item 级 CTR 正文。

**Surface：** workspace `http` + `rustls` 字面；plugin 直接依赖许可。无 public export。无 command。

**输入 / 输出：** 无 IPC。012-T 必须让 focused 测试证明两 crate 为 `tauri-plugin-prologue-host` 直接依赖。

**稳定错误：** 不新增 Host 码。`MODEL_NETWORK_SEND_CLOSED` 归 CTR-ITEM-03-046。

**Mock / 消费方：** 直接消费者是 012-T。Mock 不能证明外网。

**版本：** crate 字面 v1。改版本/features/另加 HTTP 栈须 ITEM-02+03 Contract review。

## 6. 行为与边界

- 当前任何产品写入越界。
- 本页关闭 `BLOCK-03-012-04` 登记半边；012-T 已关闭 fail-closed client / 0 request byte 半边，**不**把 03-012 标 ready。
- 012-S §4.3 领取权不变。
- 日志 / lock 注释不得含 origin、Authorization、API key。

## 7. 验收

本页是 docs-only registration。下列只证明 registration。

`cwd=/Users/yijunwang/code/prologue`：

```bash
node scripts/check-architecture.mjs --verify-only
```

- [x] 本页产品 allowlist 为空；本页不修改 `packages/**`、`crates/**`、config / lock。
- [x] crate 字面已冻；领取权 = 012-T。
- [x] 012-S 十七路径领取权未改。
- [x] 03-012 / 03-010 / 12-005 页首仍 `incomplete/blocked`。

## 8. 失败与恢复

若有人绕过本页加未冻 crate、打开 rustls crypto provider、把 03-012 标 ready，或让 execute 在无 08 时 send，立即停止。

## 9. 开工顺序

1. 本页已 `ready/done`，只做 docs-only registration。
2. 012-T 已领取 Cargo 三文件并实现 fail-closed client。
3. 012-04 live I/O 与 012-08 关闭前，不得把 03-012 标 ready。
