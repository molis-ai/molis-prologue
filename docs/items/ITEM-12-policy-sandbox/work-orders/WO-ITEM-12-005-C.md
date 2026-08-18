# WO-ITEM-12-005-C Host-private sandbox lease 表

> 本页是 ACT-ITEM-12-005 的 **005-C** 唯一开工入口。实现者只读本页、CTR-ITEM-12-021、已验收 005-A/B 信封、12-008 表姿势、10-003-A-E `#[path]` 测法。这是一份可独立观察的组合切片：process-private lease 表 apply/inspect/revoke + private `assert_active`。**不得把 12-005 / 007 / 008 / 03-012 / 07-009 整页标 ready。** 不得领 02-016 §4.3，不得改 accepted 34/11，不得登记 JS command，不得发明 digest / origin / path / execute / `executorRef`，不得占用 `FX-ITEM-12-003` / `012-G`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-12` / `ACT-ITEM-12-005` 切片 `12-005-C` / `CTR-ITEM-12-021` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Rust `SandboxLeaseState` apply/inspect/revoke + private `assert_active` + focused Rust 测试。**不覆盖** 02-016 §4.3 / JS Port / 38/12 / OS Seatbelt / same-command touch |
| 已完成前置 | 005-A/B `done`；12-008 / 10-003-A-E / 13-001 / 02-016 登记半边 `done`；`BLOCK-12-005-04` 已关 |
| 直接后继 | 12-005 整页仍 `incomplete/blocked`。本页 **产品** accepted 后仍不得标 12-005 ready，也不得领 §4.3 |
| 迁移分类 | `适配复用` 12-008 mutex/CSPRNG/TTL/restart + 10-003-A-E `#[path]` 表/assert + 005-A/B 键；Adeptify 只借鉴 macOS fail-closed；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 005-A/B 信封 + 12-008/003-A-E 表姿势 + ExactRef kinds | **closed** |
| `02` 02-016 §4.3 / `lib.rs` / 四 JS command / 38/12 / ACL toml | **out of scope** |
| `03` digest 预像 / OS Seatbelt / same-command touch / 005-B Domain assert | **out of scope** |
| `04` 12-005 / 007 / 008 / 03-012 / 07-009 整页 | **out of scope** |

本页关闭 12-005 的 **Host-private 表 + private assert 半边**。不把 12-005 标 ready。不关 lease 产品接线。

**最终验收：`ACCEPT`。** focused Rust 8/8；`COMMAND_NAMES.len()==34`；`ARCHITECTURE_VALID`。12-005 整页仍 blocked。

## 1. 功能与目标

在 crate 内放一张与 12-008 / 003-A-E 同构的 process-private 表。测试用 `#[path]` 直接编译，**不**把模块挂进 `lib.rs` / `HostState`。

1. `apply(authority, payload, now_ms)`：005-A 六键 → mint `lease:`+URL_SAFE_NO_PAD(32) → 绑 attested identity + `rootRef` + `mode` + `expectedCapabilityDigest`（原样）+ TTL
2. `inspect(authority, payload, now_ms)`：两键 ref → 九键 snapshot
3. `revoke(authority, payload, now_ms)`：005-B 三键 → `active` 推 `revoked`；已 revoked 回放
4. `assert_active(authority, lease_id, root_id, root_revision, mode, digest, now_ms)`：同一 mutex；过期/revoked/mismatch 失败；成功只返回 bounded fact

不注册 Tauri command，accepted 34/11 不变。JS 不能走 Port。测试直接调 `SandboxLeaseState`。

### 1.1 控制顺序

- 闭集 decode（005-A 六键 / 005-B 三键 / inspect 两键）→ attested authority → 幂等/容量 → mint/inspect/revoke/assert
- 同 attested + 同 key + 同绑定（root exact + mode + digest 原样 + ttlMs）replay 同一 ref，不二次 CSPRNG
- 同 key 换任一绑定字段 → `SANDBOX_IDEMPOTENCY_CONFLICT`
- revoke 同 key 同 ref replay；换 ref conflict
- 同锁内 `now_ms >= expiresAt` 把 `active` 推 `expired`；terminal 不复活
- restart 清空表；旧 ref `SANDBOX_LEASE_NOT_FOUND`
- 每 attested 上限复用 12-008 `16384`，满则 `SANDBOX_UNAVAILABLE`
- extra-key / `origin` / `path` / `execute` / `executorRef` / `capabilities` → `SANDBOX_INPUT_INVALID`
- `danger_full_access` 是合法 mode 存储，不是 bypass，本刀不发 `SANDBOX_MODE_UNSUPPORTED`
- 不查 `AuthorizedRootState` / `PolicyReceiptState` / `DispatchFenceState`；不发明 digest 预像

状态机（本刀收窄，无 OS 故无 applying/quarantined）：

```text
absent → active
active → expired | revoked
expired/revoked → 该 exact ref terminal
restart → 空表；旧 ref NOT_FOUND
```

### 1.2 非目标

`host_sandbox_*_v1` command、ACL toml、`createTauriHostSandboxPort`、改 `COMMAND_NAMES` / 34/11、改 `lib.rs` / handshake bind、改 default.toml、OS Seatbelt、`crates/prologue-sandbox`、same-command touch、005-B Policy/Effect/fence assert、发明 digest 公式、`FX-ITEM-12-003`、占用 `012-G`。

## 2. 必要背景与系统边界

| 已验收 | 本页怎么用 |
|---|---|
| 005-A 六键 apply | Host 独立再校验并存储；不改 005-A 产品 |
| 005-B revoke 三键 | Host 独立再校验；不消费 005-B Domain assert 五键 |
| 12-008 表 | mutex / CSPRNG / TTL promote / 16384 / restart |
| 10-003-A-E | `#[path]` 测法 + private assert；本页更窄：不改 `lib.rs` |
| 02-016 §4.1 | 四 command 字面已冻；本页不登记、不领 §4.3 |
| Adeptify | 只借鉴 capability 不可用时 fail-closed；禁止复制 path / shell / alwaysAllow |

ITEM-12 拥有表字段与 assert。ITEM-02 拥有 `lib.rs` 长期 owner；本切片 **不得** additive `mod sandbox`。无 JS。无 12→10→12 环。无网。

## 3. 架构位置与调用链

```text
test（及未来 native command，本页不接线）
→ #[path] SandboxLeaseState.apply|inspect|revoke|assert_active
→ 九键 snapshot / 四键 bounded fact / SANDBOX_*

未来 handshake（本页不改 lib.rs）
→ 不得在本刀 bind_transport 进 HostState
```

`bind_transport` / `restart` 留在表上供测试与未来接线；本刀测试直接构造 authority，不经 handshake。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-12-policy-sandbox/contract.md
docs/items/ITEM-12-policy-sandbox/behavior.md
docs/items/ITEM-12-policy-sandbox/README.md
docs/items/ITEM-12-policy-sandbox/work-orders/WO-ITEM-12-005.md
docs/items/ITEM-12-policy-sandbox/work-orders/WO-ITEM-12-005-C.md
crates/prologue-host-tauri/src/sandbox.rs
crates/prologue-host-tauri/tests/item_12_sandbox_lease.rs
packages/sdk/test/fixtures/item-12/sandbox-lease-table.v1.json
```

禁止改 005-A/B 产品、12-001-A、`lib.rs`、`COMMAND_NAMES`、bridge / adapter / manifest / `host-sandbox.toml` / generated ACL、default.toml、`createTauriHostSandboxPort`、`crates/prologue-sandbox`、`FX-ITEM-12-003`、roadmap。fixture `FX-ITEM-12-017`。

Rust 测试必须：

```rust
#[path = "../src/sandbox.rs"]
mod sandbox;
```

不得 `mod sandbox;` 进 `lib.rs`。不得 `use` `dispatch_fence` / `policy_receipt` / `authorized_root`。

mint：`id = "lease:" || URL_SAFE_NO_PAD(CSPRNG(32))`；`kind=sandbox-lease`；`revision=1`；最多 8 次；失败 `SANDBOX_UNAVAILABLE`。禁止 caller id / AtomicStore / `sha256:` 当 id。

`now_ms` 由调用方注入，表内无 `Date` / `SystemTime`。幂等比较用绑定 struct `PartialEq`，不另发明 apply fingerprint tag。

apply / inspect snapshot 键序：

`schemaVersion, leaseVersion, ref, rootRef, mode, expectedCapabilityDigest, issuedAtMonotonicMs, expiresAtMonotonicMs, status`

`leaseVersion` 字面 `sandbox-lease-v1`。`status`=`active|expired|revoked`。无 owner / path / provenBoundaries / capabilities。

`assert_active` 成功四键：`schemaVersion, leaseVersion, ref, status`（`status` 仅 `active`）。该 fact 不能授权后续独立调用。

源码不得出现 `https://`、`fetch(`、`new Date`、`sandbox-exec`、`alwaysAllow`。fixture / Rust 数字字面不得下划线。

## 5. Contract

### CTR-ITEM-12-021

**Surface：** `crates/prologue-host-tauri/src/sandbox.rs` 的 `SandboxLeaseState`。无 public JS export。无 Tauri command。无 `HostState` 字段。

**输入 / 输出：** apply=005-A 六键 + injected `now_ms` → 九键 snapshot；inspect 两键；revoke=005-B 三键；`assert_active` 无 IPC，成功四键 bounded fact。authority 三字段 `owner_digest, runtime_instance, host_instance_epoch` 只从调用方 attested 值来，不从 payload 读。

**稳定错误：**

| code | retry | recovery |
|---|---|---|
| `SANDBOX_INPUT_INVALID` | `never` | `fix_input` |
| `SANDBOX_LEASE_NOT_FOUND` | `never` | `fix_input` |
| `SANDBOX_LEASE_EXPIRED` | `never` | `fix_input` |
| `SANDBOX_LEASE_REVOKED` | `never` | `fix_input` |
| `SANDBOX_ASSERT_MISMATCH` | `never` | `fix_input` |
| `SANDBOX_AUTHORITY_INVALID` | `never` | `reopen_runtime` |
| `SANDBOX_IDEMPOTENCY_CONFLICT` | `never` | `fix_input` |
| `SANDBOX_UNAVAILABLE` | `after_restart` | `reopen_runtime` |
| `SANDBOX_PROTOCOL_INVALID` | `after_restart` | `reopen_runtime` |

本刀不发 `SANDBOX_MODE_UNSUPPORTED` / `SANDBOX_CAPABILITY_CHANGED` / `SANDBOX_APPLY_FAILED` / `SANDBOX_CLEANUP_UNCERTAIN`。error 不得含 path / argv / origin / owner / digest 预像。focused 测试只断言 `code`。

**Mock / 消费方：** focused `FX-ITEM-12-017` + Rust `item_12_sandbox_lease`。不要冻 12-005 整页。CTR-ITEM-12-005 Port/OS/same-command 仍 candidate。

**版本：** `1`。改 34/11 / 加 JS command / 改 `lib.rs` / 发明 digest / 把 005-B Domain assert 五键写进本表 assert 为 breaking。

## 6. 行为与边界

- 不 persist Store。AtomicStore / JS Map 不是权威。
- N/A：secret（本表无 secret）。
- N/A：OS / 网络（本刀 executor=0，不发网）。
- 无 `Date`。TTL 只认 injected monotonic `now_ms`。
- 并发：apply/inspect/revoke/assert 同一 mutex；changed-input same key conflict；revoke-vs-assert 唯一线性化；revoke winner 后 active assert=0。
- 崩溃/重启：`restart()` 清空；旧 ref 不恢复。本刀不挂 handshake，测试显式 `restart`。
- 回滚：不能复活 terminal lease；续期另立 Contract，`apply` 不得当 renew。
- `danger_full_access` 只是存储的 mode；本刀不声称 isolation，也不当 bypass。

## 7. 验收

`sandbox-lease-table.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-12-017",contractVersion:1,...}`。只放 digest / root id 字面，不得写成 `FX-ITEM-12-003` 的 16/8 oracle。

至少：apply 合法 `workspace_write`；replay 同 ref；同 key 换 digest=`SANDBOX_IDEMPOTENCY_CONFLICT`；inspect；revoke 后 assert=`SANDBOX_LEASE_REVOKED`；`now_ms >= expiresAt` 后 assert=`SANDBOX_LEASE_EXPIRED`；restart=`SANDBOX_LEASE_NOT_FOUND`；authority mismatch；extra-key / `origin`=`SANDBOX_INPUT_INVALID`；`danger_full_access` apply 合法。`COMMAND_NAMES.len()==34`。

```bash
cargo test -p tauri-plugin-prologue-host --test item_12_sandbox_lease -- --nocapture
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] `SandboxLeaseState` 可经 `#[path]` 独立观察；`lib.rs` / `COMMAND_NAMES` / ACL / 34/11 未被本刀改写
- [x] apply/inspect/revoke/assert 满足 §1.1 与九码；成功 assert 只有四键 fact
- [x] 不发明 digest、不写 origin/path/execute/`executorRef`、不发网、不占用 `FX-ITEM-12-003`
- [x] 上列两条命令 exit 0；12-005 / 007 / 008 / 03-012 整页仍 blocked

## 8. 失败与恢复

需要改 `lib.rs`、领 02-016 §4.3、发明 digest、加 JS command、做 OS/touch、把 12-005 / 007 / 008 / 03-012 整页标 ready 时停止 `contract_review`。

apply 在 mint 前失败为零 lease。TTL/revoke/restart 后旧 ref 不复活。本刀无外部 effect，无自动重放。

## 9. 开工顺序

页首已 `ready / done`。12-005 整页保持 `incomplete/blocked`。
