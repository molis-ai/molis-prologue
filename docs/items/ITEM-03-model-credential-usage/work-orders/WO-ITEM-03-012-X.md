# WO-ITEM-03-012-X Host-private P0 route profile 表

> 本页是 ACT-ITEM-03-012 的 **012-X** 唯一开工入口。实现者只读本页、CTR-ITEM-03-050、已验收 [`012-F`](./WO-ITEM-03-012-F.md) 字面、012-W。这是 live write 的 **Host 查表半边**：把 012-F 已冻的 origin/path/auth 写进 Host-private lookup。**不** fake resolver、**不** getaddrinfo、**不** execute send、**不** 12-005 OS touch。**不得把 03-012 / 03-010 / 05-008 / 04-011 / 12-005 整页标 ready。** 不得占用 `012-G` / `012-R` / `012-S`～`W`。字母是 **`X`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-03` / `ACT-ITEM-03-012` 切片 `03-012-X` / `CTR-ITEM-03-050` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | `lookup_route_profile` + focused Host 测试。**不覆盖** fake resolver、live DNS、execute 接线、012 整页 |
| 已完成前置 | 012-F Contract 字面；012-W IP 分类；012-V execute 仍 `SEND_CLOSED` |
| 直接后继 | fake resolver（用本表 origin host）；live write。012 整页仍 blocked |
| 迁移分类 | `适配复用` 012-F 两行字面；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 012-F 两行 P0 表 + 012-W 分类 | **closed** |
| `02` fake resolver / live DNS / send / 12-005 per-touch | **out of scope** |
| `03` `012-G` / `R` / `S`～`W` / `FX-022` / `035`～`041` | **out of scope** |

本页关闭 `BLOCK-03-012-05` 的 **Host 查表**半边。012-F 只冻了 JS Contract；本刀把同一字面放进 Host。不解 resolver。不把 012 标 ready。

## 1. 功能与目标

`lookup_route_profile(route_key) -> Result<RouteProfile, Fault>`：

| routeKey | origin | path | method | authScheme | extra host header |
|---|---|---|---|---|---|
| `openai.chat-completions.v1` | `https://api.openai.com` | `/v1/chat/completions` | `POST` | `bearer` | 无 |
| `anthropic.messages.v1` | `https://api.anthropic.com` | `/v1/messages` | `POST` | `x-api-key` | `anthropic-version=2023-06-01` |

- `redirectPolicy` 恒 `deny`
- `profile_id` 恒 `mnrp:<routeKey>`
- `openai-compatible.chat-completions.v1` 与其它字符串 = `MODEL_INPUT_INVALID`
- JS / `packages/sdk/src/**` 不得出现上述 origin / path / `https://`
- 本刀 **允许** Host rust 与 **crate 内** fixture 含这两条 origin（这是表权威）
- 不装配 Authorization / token。不查 DNS。不改 execute

### 1.1 非目标

fake resolver、getaddrinfo、connect、write_http、改 012-V 八键、12-005 OS、把 origin 放进 JS 返回值、标 012 ready。

## 2. 必要背景

012-F：origin 只活在 Host。012-W：分类只吃 octet。后继 fake resolver 用本表 origin 的 host 去 plant IP，本刀不 plant。

## 3. 架构位置

```text
future fake resolver / execute
→ lookup_route_profile(routeKey)
→ Host-only origin/path/auth
→ JS 仍只见 profileRef
```

无 public facade。无新 command。42/13 不变。

## 4. 技术逻辑

### 4.1 允许修改

```text
crates/prologue-host-tauri/src/route_profile.rs
crates/prologue-host-tauri/src/lib.rs
crates/prologue-host-tauri/tests/item_03_route_profile.rs
crates/prologue-host-tauri/tests/fixtures/item-03/route-profile.v1.json
docs/items/ITEM-03-model-credential-usage/contract.md
docs/items/ITEM-03-model-credential-usage/behavior.md
docs/items/ITEM-03-model-credential-usage/README.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012-X.md
```

`lib.rs` **只许** `mod route_profile;`。禁止 `#[tauri::command]`、改 execute handle、改 012-V/W 产品。fixture `FX-ITEM-03-042` 只放在 **crate tests/fixtures**，禁止写入 `packages/sdk/**`。测试 `#[path = "../src/route_profile.rs"]`。

### 4.2 API

```rust
pub struct RouteProfile {
    pub route_key: &'static str,
    pub profile_id: &'static str,
    pub origin: &'static str,
    pub path: &'static str,
    pub method: &'static str,
    pub auth_scheme: &'static str,
    pub extra_header_name: Option<&'static str>,
    pub extra_header_value: Option<&'static str>,
    pub redirect_policy: &'static str,
}

pub fn lookup_route_profile(route_key: &str) -> Result<RouteProfile, RouteProfileFault>;
```

`redirect_policy` 恒 `"deny"`。`method` 恒 `"POST"`。openai 的 extra header 均为 `None`。anthropic extra = `Some("anthropic-version")` / `Some("2023-06-01")`。

禁止 `fn send` / `fn connect` / `fn dns` / `getaddrinfo`。

## 5. Contract

### CTR-ITEM-03-050

**Surface：** Host-private `lookup_route_profile`。无 JS export。无新 command。

**输入 / 输出：** 两 P0 routeKey → 上表字面。其它 → `MODEL_INPUT_INVALID`。

**稳定错误：** 仅 `MODEL_INPUT_INVALID`。

**Mock / 消费方：** crate fixture `FX-ITEM-03-042`。后继 fake resolver。不得当 DNS/send 已通。

**版本：** `1`。origin 进 JS / 改两行字面 / execute 发网 / 标 012 ready 为 breaking。

## 6. 行为与边界

N/A secret（表内无 token）。无 Date。无 HTTP I/O。扫描：`packages/sdk/src/model/**` 仍不得匹配 `https://api.openai.com` / `https://api.anthropic.com`。

## 7. 验收

crate fixture root `{schemaVersion:1,fixtureId:"FX-ITEM-03-042",contractVersion:1,cases:[...]}`。cases 含两条 legal 与 compatible/empty/unknown。

至少：openai / anthropic 字段逐字相等；compatible / `""` / `other` = `MODEL_INPUT_INVALID`；`profile_id=mnrp:<routeKey>`；JS model 源码无两条 origin；execute 回归仍 `SEND_CLOSED`；42/13 不变。

```bash
cargo test --manifest-path crates/Cargo.toml --locked -p tauri-plugin-prologue-host --test item_03_route_profile -- --test-threads=1
cargo test --manifest-path crates/Cargo.toml --locked -p tauri-plugin-prologue-host --test item_03_model_network -- --test-threads=1
cargo test --manifest-path crates/Cargo.toml --locked -p tauri-plugin-prologue-host --test item_03_network_address -- --test-threads=1
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 两行 P0 表可 Host lookup；compatible 拒绝
- [x] JS model 源码无 origin；execute 仍不发网；012 整页仍 blocked

**最终验收：`ACCEPT`。** 独立复核 fresh explore：Blocker/P1=`0`。主 Session 复跑 focused `item_03_route_profile` 3/3；`item_03_model_network` 29/29；`item_03_network_address` 3/3；`ARCHITECTURE_VALID`。`lookup_route_profile` 对两行 P0 给出 origin/path/method/auth/extra/redirect 字面；`profile_id=mnrp:<routeKey>`；`openai-compatible.chat-completions.v1` / `""` / `other` = `MODEL_INPUT_INVALID`。`FX-ITEM-03-042` crate-only。源码无 `getaddrinfo` / `fn send` / `fn connect` / `fn dns`。`packages/sdk/src/model` 无两条 origin。`lib.rs` 只加 `mod route_profile;`。execute 仍 `SEND_CLOSED`。accepted 拓扑仍为 **42/13**。012 整页仍 `incomplete/blocked`。

## 8. 失败与恢复

需要 live DNS、改 execute 去 send、origin 进 JS、12-005 OS touch 时停止。

## 9. 开工顺序

1. 确认本页 `ready/ready`。03-012 仍 blocked。
2. 写 `route_profile.rs` + crate fixture + `mod` 一行。
3. 跑 §7。不得改 roadmap。
