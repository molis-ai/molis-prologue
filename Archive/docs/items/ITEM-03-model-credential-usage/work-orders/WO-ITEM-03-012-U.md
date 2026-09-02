# WO-ITEM-03-012-U execute 接到 durable `claimed`

> 本页是 ACT-ITEM-03-012 的 **012-U** 唯一开工入口。实现者只读本页、CTR-ITEM-03-047、已验收 012-T / 02-024、012.md §4.4 方案 1。这是 execute 接线切片：七键 decode + `assert_prepared` + `claim_dispatch` 后仍 `MODEL_NETWORK_SEND_CLOSED`。**不得把 03-012 / 03-010 / 05-008 / 04-011 / 12-005 / 10-003 整页标 ready。** 不得 consume。不得 live send。不得写 `dispatching_ambiguous`。不得改 42/13。不得占用 `012-G` / `012-R` / `012-S` / `012-T`。字母是 **`U`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-03` / `ACT-ITEM-03-012` 切片 `03-012-U` / `CTR-ITEM-03-047` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | execute 七键 + Host `claim_dispatch` + 仍拒 send。**不覆盖** consume、ambiguous、live write、012 整页 |
| 已完成前置 | 012-T / 02-024 `done/accepted`（`8dc78668`） |
| 直接后继 | consume+ambiguous 同事务、live write、after-dispatch cancel。012 整页仍 blocked |
| 迁移分类 | `适配复用` 012-T handle + 02-024 claim；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 012-T execute 可达 + 02-024 `claim_dispatch` + §4.4 方案 1 | **closed** |
| `02` consume / ambiguous / live send / 12-005 | **out of scope** |
| `03` `012-G` / `012-R` / `012-S` / `012-T` / `FX-022` / `035`～`038` | **out of scope** |

本页关闭 `BLOCK-03-012-08` 的 **execute → durable `claimed`** 半边。不解 consume+ambiguous。不把 012 标 ready。

**为什么能冻：** 父页已选定方案 1。02-024 已验收专用表。012-T 已关 0 request byte。本刀只把 executor 席落到 durable claim，token 仍活。

## 1. 功能与目标

1. execute 合法输入改为 **七键**：012-T 六键 + `dispatchFingerprint`。
2. 非法七键 / 旧六键 **invoke=0**，`MODEL_INPUT_INVALID`。`{schemaVersion:1}` 仍 invoke=0。
3. 合法七键 + prepared：invoke=1 → `authority_for` → decode → `assert_prepared` → `claim_dispatch(&state.store, …)` → `MODEL_NETWORK_SEND_CLOSED`。
4. 同七键再 execute：claim replay + 仍 `SEND_CLOSED`。mint/P/Q 行不变。四 I/O 计数=0。token 不 consume。
5. 同 attempt 异 `dispatchFingerprint`：`MODEL_NETWORK_IDEMPOTENCY_CONFLICT`；已 claimed 行不变。
6. 关库 / 新 `HostState` 打开同一 sqlite 后 inspect_dispatch 仍 `claimed`。
7. 42/13 与 default16 不变。012-H 不改。

### 1.1 控制顺序

```text
createTauriModelNetworkHostPort().execute(七键)
→ compileExecute；非法 invoke=0
→ model_network_execute_v1
→ handle(..., "execute")
   → authority_for
   → refuse_request_bytes（七键 + assert_prepared）
   → claim_dispatch(store, owner_digest, runtime_instance, attempt, fingerprint)
   → SEND_CLOSED
→ 禁止 consume / resolve_name / open_socket / handshake_tls / write_http
```

### 1.2 输入输出

| 输入 | 输出 |
|---|---|
| 七键合法 + prepared | `SEND_CLOSED`；invoke=1；claim=`claimed` |
| 六键（012-T legal） | `MODEL_INPUT_INVALID`；invoke=0 |
| extra-key / origin / 012-H 信封 / `{schemaVersion:1}` | `MODEL_INPUT_INVALID`；invoke=0 |
| 缺行 / revoked / mismatch | 012-P/Q 码；claim 不写 |
| 同 key 异 fingerprint | `MODEL_NETWORK_IDEMPOTENCY_CONFLICT` |

七键恰好：`schemaVersion, attemptRef, ref, networkRequestDigest, guardDigest, receiptDigest, dispatchFingerprint`。`dispatchFingerprint`=`sha256:`+64 小写 hex。

claim 字段：`owner_digest` / `runtime_instance` 来自 `NetworkAuthority`；`attempt_id` / `attempt_revision` 来自 `attemptRef`；`dispatch_fingerprint` 来自输入。

### 1.3 非目标

consume、`dispatching_ambiguous`、live send、新 command、改 42/13、改 012-H、标 012 ready。

## 2. 必要背景

012-T：六键 decode 后拒 send。本刀 **取代** 六键为七键。02-024：`claim_dispatch`。P/Q 仍 `prepared|revoked`。

## 3. 架构位置

```text
JS execute 七键
→ Host handle
→ 02-024 claim_dispatch
→ SEND_CLOSED
→ future consume+ambiguous
```

## 4. 技术逻辑

### 4.1 允许修改

```text
packages/sdk/src/host/tauri/model-network.ts
packages/sdk/test/item-03/model-network-send-closed.test.ts
packages/sdk/test/fixtures/item-03/model-network-send-closed.v1.json
packages/sdk/test/item-03/model-network-claimed.test.ts
packages/sdk/test/fixtures/item-03/model-network-claimed.v1.json
crates/prologue-host-tauri/src/model_network.rs
crates/prologue-host-tauri/src/lib.rs
crates/prologue-host-tauri/tests/item_03_model_network.rs
docs/items/ITEM-03-model-credential-usage/contract.md
docs/items/ITEM-03-model-credential-usage/behavior.md
docs/items/ITEM-03-model-credential-usage/README.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012-T.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012-U.md
```

`lib.rs` **只许** `handle_model_network` 把 `&state.store` 传给 `handle`。禁止改 handshake / `generate_handler!` / `policy()` 臂集合（`MODEL_NETWORK_IDEMPOTENCY_CONFLICT` 已有）。禁止改 02-024 产品源、`default.toml`、roadmap、`check-docs.mjs`。fixture `FX-ITEM-03-039`。禁止占用 `022` / `035`～`038`。

### 4.2 handle

```text
handle(network, store, transport_id, payload, operation)
execute:
  authority = authority_for
  refuse_request_bytes（七键 + assert_prepared）
  claim_dispatch(store, DispatchClaim{ owner_digest, runtime_instance, attempt_id, attempt_revision, dispatch_fingerprint })
  → IdempotencyConflict = MODEL_NETWORK_IDEMPOTENCY_CONFLICT
  → OptionsInvalid = MODEL_INPUT_INVALID
  → Unavailable/Corrupt = MODEL_NETWORK_UNAVAILABLE
  → Ok → MODEL_NETWORK_SEND_CLOSED
```

禁止 `fn execute` / `fn send` / `fn connect` / `fn dns`。禁止调 `consume_use_token*`。

### 4.3 JS

`EXECUTE_KEYS` 改为七键。六键 compile 失败 invoke=0。合法走已有 bridge。Host `ok` 仍当 `MODEL_NETWORK_UNAVAILABLE`。

012-T fixture：`legal-six-key-prepared` 改为 `MODEL_INPUT_INVALID` invoke=0。`execute-any` 仍 invoke=0。

## 5. Contract

### CTR-ITEM-03-047

**Surface：** 七键 execute + `claim_dispatch` + `SEND_CLOSED`。无 public export。无新 command。

**输入 / 输出：** 七键 + prepared → `SEND_CLOSED` 且 durable `claimed`。六键 / 形错 invoke=0。

**稳定错误：** 012-T 码 + `MODEL_NETWORK_IDEMPOTENCY_CONFLICT`。不发三态。

**Mock / 消费方：** `FX-ITEM-03-039` + 012-T 回归。不得当 consume / send 已通。

**版本：** `1`。consume / 写 ambiguous / live send / 标 012 ready 为 breaking。

## 6. 行为与边界

- 只有 `prologue-host:model-network` 可达 execute handler。
- claim 权威在 sqlite，不在 P/Q。新 `HostState` 打开同一 path 仍 claimed。
- 不 consume。四 I/O 计数=0。不得自动 replay send。
- 012-H 不改。

## 7. 验收

`model-network-claimed.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-03-039",contractVersion:1,cases:[...]}`。不得匹配 `authorization|https://|origin|bearer |x-api-key`。

至少：七键 + prepared → invoke=1、`SEND_CLOSED`、store inspect=`claimed`、mint/行不变、I/O=0；再 execute replay claim；六键 invoke=0；异 fingerprint=`IDEMPOTENCY_CONFLICT`；缺行/revoked 不写 claim；reopen store 仍 claimed；012-T `execute-any` 仍 invoke=0；无 consume / 无 `fn execute` / 无 `https://`；42/13 不变。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03/model-network-claimed.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03/model-network-send-closed.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03/model-network-host-port.test.ts
cargo test --manifest-path crates/Cargo.toml --locked -p tauri-plugin-prologue-host --test item_03_model_network -- --test-threads=1
cargo test --manifest-path crates/Cargo.toml --locked -p prologue-storage --test model_network_dispatch_claim -- --test-threads=1
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 七键 execute 写下 durable `claimed` 后 `SEND_CLOSED`；0 request byte；token 未 consume
- [x] 六键 invoke=0；012-T execute-any 仍 invoke=0
- [x] 上列命令 exit 0；012 整页仍 blocked

**最终验收：`ACCEPT`。** focused TS claimed 11/11；012-T send-closed 13/13；012-S host-port 14/14；Rust `item_03_model_network` 25/25（含 claim / replay / reopen / conflict）；02-024 `model_network_dispatch_claim` 1/1；`ARCHITECTURE_VALID`。独立复核 `ACCEPT-WITH-P2`（无 Blocker/P1）。七键 + prepared → invoke=1、`MODEL_NETWORK_SEND_CLOSED`、`inspect_dispatch=claimed`；同七键 replay claim；六键 / `{schemaVersion:1}` invoke=0 / `MODEL_INPUT_INVALID`；异 fingerprint = `MODEL_NETWORK_IDEMPOTENCY_CONFLICT` 且原行不变；缺行 / revoked 不写 claim；关库后再开同一 sqlite 仍 `claimed`。token 未 consume。四 I/O 计数=0。P/Q 仍 `prepared|revoked`。accepted 拓扑仍为 **42/13**。012 整页仍 `incomplete/blocked`。

**012-V leftover：** 合法输入改为八键。`legal-seven-key-prepared` 现为 `MODEL_INPUT_INVALID` invoke=0。`execute-any` 仍 invoke=0。本页仍 `ready/done`，不重开。

## 8. 失败与恢复

claim 失败不写 ambiguous、不 consume。需要 live send、consume、写 ambiguous、标 012 ready 时停止。

## 9. 开工顺序

1. 确认本页 `ready/ready`、02-024 / 012-T `done`。03-012 仍 blocked。
2. 先改 handle 传 `store` 与七键，再改 JS / 012-T fixture。
3. 跑 §7。不得改 roadmap。
