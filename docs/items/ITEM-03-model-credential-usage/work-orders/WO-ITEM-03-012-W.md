# WO-ITEM-03-012-W Host IP hard-deny 分类

> 本页是 ACT-ITEM-03-012 的 **012-W** 唯一开工入口。实现者只读本页、CTR-ITEM-03-049、012.md §4.5.3、已验收 012-F/T/V。这是 live write 的 **分类半边**：把已写死的地址类判定成 allow / deny，**不** `getaddrinfo`、**不** connect、**不** write_http、**不**改 execute 八键。**不得把 03-012 / 03-010 / 05-008 / 04-011 / 12-005 整页标 ready。** 不得占用 `012-G` / `012-R` / `012-S`～`V`。字母是 **`W`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-03` / `ACT-ITEM-03-012` 切片 `03-012-W` / `CTR-ITEM-03-049` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | `classify_network_address` + focused fixture。**不覆盖** live DNS、fake resolver 接线、per-touch lease、execute send、012 整页 |
| 已完成前置 | 012-F origin 表；012-T fail-closed；012-V consume+ambiguous；012.md §4.5.3 已写死拒绝类 |
| 直接后继 | fake resolver + 分类接线（仍 0 write）；12-005 per-touch；live write。012 整页仍 blocked |
| 迁移分类 | `全新实现` 借鉴 012.md §4.5.3 字面；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` §4.5.3 拒绝类字面 + 006 把 DNS/IP 事实归 ITEM-03/Host | **closed** |
| `02` live DNS / connect / send / 12-005 per-touch / OS | **out of scope** |
| `03` `012-G` / `R` / `S`～`V` / `FX-022` / `035`～`040` | **out of scope** |

本页关闭 `BLOCK-03-012-02` 的 **IP 分类闭集**半边。不解 live resolver。不把 012 标 ready。012-V execute 仍 `SEND_CLOSED`。

**为什么能冻：** 分类只吃 octet 数组，不需要 DNS crate、lease ref 或 origin 进 JS。empty/mixed 结果集是后继 resolver 切片。本刀只判 **单地址**。

## 1. 功能与目标

`classify_network_address(octets) -> Result<Classification, NetworkFault>`：

| 输入 | 输出 |
|---|---|
| 4-byte IPv4 | `Public` 或 `Denied { class }` |
| 16-byte IPv6 | 同上；IPv4-mapped 先抽出 v4 再按 v4 规则 |
| 其它长度 / 空 | `MODEL_INPUT_INVALID` |

`class` 闭集恰好：

`unspecified | loopback | private | link_local | carrier_nat | multicast | documentation | benchmark | reserved | metadata`

判定顺序写死（先匹配先赢）：

1. metadata：`169.254.169.254/32`（IPv4）；IPv6 无单独 metadata 字面，mapped 走 v4
2. unspecified：`0.0.0.0/8`；`::/128`
3. loopback：`127.0.0.0/8`；`::1/128`
4. private：`10.0.0.0/8`、`172.16.0.0/12`、`192.168.0.0/16`；`fc00::/7`
5. link_local：`169.254.0.0/16`；`fe80::/10`
6. carrier_nat：`100.64.0.0/10`
7. multicast：`224.0.0.0/4`；`ff00::/8`
8. documentation：`192.0.2.0/24`、`198.51.100.0/24`、`203.0.113.0/24`；`2001:db8::/32`
9. benchmark：`198.18.0.0/15`
10. reserved：`240.0.0.0/4`（含 255.255.255.255）
11. 其余 IPv4/IPv6 = `Public`

数字字面不得下划线。源码/fixture 不得出现 `https://`、hostname、origin。

### 1.1 非目标

`getaddrinfo` / 监听端口 / connect / TLS / write_http、改 execute 八键、改 012-V 产品语义、12-005 OS、JS Domain 孪生（006 把 IP 表归 Host）、标 012 / 010 / 008 / 12-005 ready。

## 2. 必要背景

012-F：origin 只活在 Host。006 corpus：分类算法与 IP 表不在 catalog 页。Architecture：ordinary tests 用 fake I/O，不查 DNS。本刀是 fake I/O 的判定函数。

## 3. 架构位置

```text
future fake resolver / live write
→ classify_network_address(octets)
→ Denied = 0 connect
→ Public = 后继才允许 connect（本页不 connect）
```

无 public facade。无 JS export。

## 4. 技术逻辑

### 4.1 允许修改

```text
crates/prologue-host-tauri/src/network_address.rs
crates/prologue-host-tauri/src/lib.rs
crates/prologue-host-tauri/tests/item_03_network_address.rs
packages/sdk/test/fixtures/item-03/network-address-classify.v1.json
docs/items/ITEM-03-model-credential-usage/contract.md
docs/items/ITEM-03-model-credential-usage/behavior.md
docs/items/ITEM-03-model-credential-usage/README.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012-W.md
```

`lib.rs` **只许** `mod network_address;`。禁止 `#[tauri::command]`、改 `generate_handler!`、改 42/13、改 execute handle、改 012-V 产品。fixture `FX-ITEM-03-041`。禁止占用 `022` / `035`～`040`。

测试必须 `#[path = "../src/network_address.rs"]`。

### 4.2 API

```rust
pub enum AddressVerdict {
    Public,
    Denied(&'static str),
}

pub fn classify_network_address(octets: &[u8]) -> Result<AddressVerdict, NetworkFault>;
```

`Denied` 的 `&str` 必须是 §1 十个 class 之一。`NetworkFault` 可为本模块私有 `AddressFault { code }`，code 仅 `MODEL_INPUT_INVALID`。

禁止 `fn send` / `fn connect` / `fn dns` / `getaddrinfo` / `ToSocketAddrs`。`resolve_name` 不得在本刀被 execute 调用。

## 5. Contract

### CTR-ITEM-03-049

**Surface：** Host-private `classify_network_address`。无 JS。无新 command。42/13 不变。

**输入 / 输出：** 4 或 16 字节 → `Public` | `Denied(class)`。其它长度 → `MODEL_INPUT_INVALID`。

**稳定错误：** 仅 `MODEL_INPUT_INVALID`。本页不发 `SEND_CLOSED` / 三态。

**Mock / 消费方：** `FX-ITEM-03-041`。后继 fake resolver / 012 execute。不得当 live DNS 已通。

**版本：** `1`。改 range / class 名 / 把 execute 发网 / 标 012 ready 为 breaking。

## 6. 行为与边界

- N/A secret。无 `Date`。无 HTTP。
- 并发：纯函数，无状态。
- 不得自动 replay send。

## 7. 验收

`network-address-classify.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-03-041",contractVersion:1,cases:[...]}`。case 输入用十进制 octet 数组，不用 hostname。不得匹配 `authorization|https://|origin|bearer |x-api-key`。

至少覆盖 §1 每个 deny class 各 1 个 IPv4；`::1` / `fe80::1` / `fc00::1` / `2001:db8::1`；`::ffff:127.0.0.1` deny loopback；`::ffff:8.8.8.8` Public；`8.8.8.8` Public；`[]` / 3 字节 / 5 字节 invalid。

```bash
cargo test --manifest-path crates/Cargo.toml --locked -p tauri-plugin-prologue-host --test item_03_network_address -- --test-threads=1
cargo test --manifest-path crates/Cargo.toml --locked -p tauri-plugin-prologue-host --test item_03_model_network -- --test-threads=1
node scripts/check-architecture.mjs --verify-only
```

012-V execute 回归仍 `SEND_CLOSED`。源码无 `https://` / `getaddrinfo` / `ToSocketAddrs`。

### Definition of Done

- [x] 十个 deny class + mapped + Public + 非法长度均有 focused 证明
- [x] execute 仍不发网；42/13 不变；012 整页仍 blocked

**最终验收：`ACCEPT`。** 独立复核 `ACCEPT`（无 Blocker/P1）。focused `item_03_network_address` 3/3；`item_03_model_network` 29/29；`ARCHITECTURE_VALID`。`classify_network_address` 对 4/16 字节给出 `Public` 或十个 deny class；其它长度 `MODEL_INPUT_INVALID`。`::ffff:` 抽出 v4 后再分类。`FX-ITEM-03-041` 覆盖十个 IPv4 deny、`::1` / `fe80::1` / `fc00::1` / `2001:db8::1`、mapped loopback/Public、`8.8.8.8` Public、空/3/5 字节 invalid。源码无 `https://` / `getaddrinfo` / `ToSocketAddrs`。`lib.rs` 只加 `mod network_address;`。execute 仍 `SEND_CLOSED`。accepted 拓扑仍为 **42/13**。012 整页仍 `incomplete/blocked`。

## 8. 失败与恢复

需要 live DNS、改 execute 去 send、发明 origin 进 JS、标 012 ready 时停止。

## 9. 开工顺序

1. 确认本页 `ready/ready`。03-012 仍 blocked。
2. 先写 `network_address.rs` 与 fixture，再 `mod` 一行。
3. 跑 §7。不得改 roadmap。
