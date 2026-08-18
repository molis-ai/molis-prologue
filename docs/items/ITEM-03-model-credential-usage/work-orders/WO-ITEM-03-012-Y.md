# WO-ITEM-03-012-Y Host-private planted resolver

> 本页是 ACT-ITEM-03-012 的 **012-Y** 唯一开工入口。实现者只读本页、CTR-ITEM-03-051、已验收 [`012-X`](./WO-ITEM-03-012-X.md)、[`012-W`](./WO-ITEM-03-012-W.md)。这是 live write 的 **fake resolver 半边**：按 012-X origin host 读 process-private 已种植地址，再用 012-W 逐地址分类。**不** `getaddrinfo`、**不** connect、**不** write_http、**不** 接线 execute、**不** 12-005 OS touch。**不得把 03-012 / 03-010 / 05-008 / 04-011 / 12-005 整页标 ready。** 不得占用 `012-G` / `012-R` / `012-S`～`X`。字母是 **`Y`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-03` / `ACT-ITEM-03-012` 切片 `03-012-Y` / `CTR-ITEM-03-051` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | `PlantedResolver` + `origin_host` + focused Host 测试。**不覆盖** live DNS、execute 接线、12-005 per-touch、012 整页 |
| 已完成前置 | 012-X Host 查表；012-W 单地址分类；012-V execute 仍 `SEND_CLOSED` |
| 直接后继 | execute 接线 resolver（仍 0 write）或 12-005 per-touch；live write。012 整页仍 blocked |
| 迁移分类 | `适配复用` 012-X host + 012-W classify；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 012-X origin host + 012-W 分类 | **closed** |
| `02` live getaddrinfo / connect / send / 12-005 OS | **out of scope** |
| `03` `012-G` / `R` / `S`～`X` / `FX-022` / `035`～`042` | **out of scope** |

本页关闭 `BLOCK-03-012-02` 的 **in-memory fake resolver** 半边。012.md §4.5.3 empty/mixed fail-closed 与 §4.5.8 ordinary-test fake I/O 由本刀落地。不解 live DNS。不把 012 标 ready。

## 1. 功能与目标

`origin_host(route_key) -> Result<&'static str, ResolveFault>`：

| routeKey | host |
|---|---|
| `openai.chat-completions.v1` | `api.openai.com` |
| `anthropic.messages.v1` | `api.anthropic.com` |

实现必须先 `lookup_route_profile`，再从 `origin` 抽出 host。禁止把两行 host 写成第二份表。

host 抽取规则（012-X origin 已满足）：

- 必须 `https://` 前缀
- 其后整段即 host：禁止 `@` / `:` / `/` / `?` / `#` / 空
- 其它 origin 形 → `MODEL_INPUT_INVALID`

`PlantedResolver`：

- process-private，`new()` / `clear()` 后为空
- `plant(host, addresses: Vec<Vec<u8>>)` 覆盖该 host 的种植
- `resolve_route(route_key)`：
  1. `origin_host(route_key)`（失败则原码返回）
  2. 读该 host 的种植；缺条目视为空
  3. 空结果集 → `MODEL_NETWORK_TARGET_DENIED`
  4. 每个地址 `classify_network_address`；非法长度 → `MODEL_INPUT_INVALID`
  5. 任一 `Denied` 或 Public+Denied 混合 → `MODEL_NETWORK_TARGET_DENIED`
  6. 全部 `Public` → `Ok` 按种植顺序返回 octet 向量

种植 IP 用合成 Public 地址（如 `8.8.8.8`）。禁止种植或夹带真实 openai/anthropic A/AAAA。禁止 `getaddrinfo` / `ToSocketAddrs`。

`openai-compatible.chat-completions.v1` / `""` / 其它 routeKey = `MODEL_INPUT_INVALID`（012-X 已拒）。

不接线 execute。不增加 command。42/13 不变。JS / `packages/sdk/src/model/**` 仍不得出现两条 origin。

### 1.1 非目标

live DNS、监听端口、connect、TLS、write_http、改 012-V 八键、改 `ModelNetworkState` resolve/open/tls/write 计数、12-005 OS、标 012 ready。

## 2. 必要背景

012-X：origin 只活在 Host。012-W：只判单地址。012.md §4.5.3：empty/mixed-public-private fail closed。§4.5.8：ordinary tests 用 in-memory fake，不查 DNS。

## 3. 架构位置

```text
future execute
→ resolve_route(routeKey)
→ lookup_route_profile → origin host
→ planted addresses
→ classify_network_address 逐地址
→ 全 Public 才交给后继 connect（本页不 connect）
```

无 public facade。无新 command。

## 4. 技术逻辑

### 4.1 允许修改

```text
crates/prologue-host-tauri/src/planted_resolver.rs
crates/prologue-host-tauri/src/lib.rs
crates/prologue-host-tauri/tests/item_03_planted_resolver.rs
crates/prologue-host-tauri/tests/fixtures/item-03/planted-resolver.v1.json
docs/items/ITEM-03-model-credential-usage/contract.md
docs/items/ITEM-03-model-credential-usage/behavior.md
docs/items/ITEM-03-model-credential-usage/README.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012-Y.md
```

`lib.rs` **只许** `mod planted_resolver;`。禁止 `#[tauri::command]`、改 execute handle、改 012-V/W/X 产品。fixture `FX-ITEM-03-043` 只放 crate tests/fixtures。

`planted_resolver.rs` 必须调用 012-X / 012-W 已交付函数，禁止复制两行 origin 或分类算法。为让 focused `#[path]` 测试编过，允许本文件用同目录 `#[path = "route_profile.rs"]` / `#[path = "network_address.rs"]` 引入 sibling（crate 内重复编译可接受，不得改 sibling 字面）。

### 4.2 API

```rust
pub struct ResolveFault {
    pub code: &'static str,
}

pub struct PlantedResolver { /* process-private */ }

impl PlantedResolver {
    pub fn new() -> Self;
    pub fn clear(&self);
    pub fn plant(&self, host: &str, addresses: Vec<Vec<u8>>);
    pub fn resolve_route(&self, route_key: &str) -> Result<Vec<Vec<u8>>, ResolveFault>;
}

pub fn origin_host(route_key: &str) -> Result<&'static str, ResolveFault>;
```

稳定错误仅 `MODEL_INPUT_INVALID` | `MODEL_NETWORK_TARGET_DENIED`。

禁止 `fn send` / `fn connect` / `fn dns` / `getaddrinfo` / `ToSocketAddrs`。

## 5. Contract

### CTR-ITEM-03-051

**Surface：** Host-private `origin_host` + `PlantedResolver`。无 JS export。无新 command。

**输入 / 输出：** 两 P0 routeKey 的 host 如上表。种植全 Public → 原序 octet。空 / 任一 Denied / 混合 → `MODEL_NETWORK_TARGET_DENIED`。非法 routeKey / 非法 origin 形 / 非法 octet 长度 → `MODEL_INPUT_INVALID`。

**稳定错误：** `MODEL_INPUT_INVALID` | `MODEL_NETWORK_TARGET_DENIED`。

**Mock / 消费方：** crate fixture `FX-ITEM-03-043`。后继 execute 接线。不得当 live DNS/send 已通。

**版本：** `1`。改 host 抽取 / 改 empty-mixed 语义 / 调用 getaddrinfo / execute 发网 / 标 012 ready 为 breaking。

## 6. 行为与边界

N/A secret。无 Date。无 HTTP I/O。进程重启后种植为空。扫描：`packages/sdk/src/model/**` 仍不得匹配两条 origin。本刀 Host 源可含 `api.openai.com` / `api.anthropic.com`（从 012-X origin 抽出）。禁止真实 A/AAAA。

## 7. 验收

crate fixture root `{schemaVersion:1,fixtureId:"FX-ITEM-03-043",contractVersion:1,cases:[...]}`。

至少：

- `openai-host` / `anthropic-host`：`origin_host` 逐字
- `openai-public`：种植 `[8,8,8,8]` → Ok 同序
- `empty`：合法 route、未种植 → `MODEL_NETWORK_TARGET_DENIED`
- `loopback`：种植 `[127,0,0,1]` → `MODEL_NETWORK_TARGET_DENIED`
- `mixed`：种植 `8.8.8.8` + `10.0.0.1` → `MODEL_NETWORK_TARGET_DENIED`
- `bad-length`：种植 3 字节 → `MODEL_INPUT_INVALID`
- `compatible` / `empty-key` / `unknown` → `MODEL_INPUT_INVALID`
- 源码无 `getaddrinfo` / `ToSocketAddrs` / `fn send` / `fn connect` / `fn dns`
- JS model 无两条 origin；execute 仍 `SEND_CLOSED`；42/13 不变

```bash
cargo test --manifest-path crates/Cargo.toml --locked -p tauri-plugin-prologue-host --test item_03_planted_resolver -- --test-threads=1
cargo test --manifest-path crates/Cargo.toml --locked -p tauri-plugin-prologue-host --test item_03_route_profile -- --test-threads=1
cargo test --manifest-path crates/Cargo.toml --locked -p tauri-plugin-prologue-host --test item_03_network_address -- --test-threads=1
cargo test --manifest-path crates/Cargo.toml --locked -p tauri-plugin-prologue-host --test item_03_model_network -- --test-threads=1
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 两 P0 host 可从 012-X origin 抽出；种植 Public 可 resolve；empty/denied/mixed fail-closed
- [x] 无 getaddrinfo；execute 仍不发网；012 整页仍 blocked

**最终验收：`ACCEPT`。** 独立复核 fresh explore：Blocker/P1=`0`。主 Session 复跑 focused `item_03_planted_resolver` 3/3；`item_03_route_profile` 3/3；`item_03_network_address` 3/3；`item_03_model_network` 29/29；`ARCHITECTURE_VALID`。execute 仍 `SEND_CLOSED`。accepted 拓扑仍为 **42/13**。012 整页仍 `incomplete/blocked`。

## 8. 失败与恢复

需要 live DNS、改 execute 去 send、origin 进 JS、12-005 OS touch 时停止。

## 9. 开工顺序

1. 确认本页 `ready/ready`。03-012 仍 blocked。
2. 写 `planted_resolver.rs` + crate fixture + `mod` 一行。
3. 跑 §7。不得改 roadmap。
