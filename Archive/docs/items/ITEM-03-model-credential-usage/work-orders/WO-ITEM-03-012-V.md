# WO-ITEM-03-012-V execute 接到 consume + `dispatching_ambiguous`

> 本页是 ACT-ITEM-03-012 的 **012-V** 唯一开工入口。实现者只读本页、CTR-ITEM-03-048、已验收 012-U / 02-025。execute 在 durable `claimed` 之后调用 `promote_dispatch_ambiguous`，仍 `MODEL_NETWORK_SEND_CLOSED`。**不得 live send。不得把 03-012 / 03-010 / 05-008 / 04-011 / 12-005 / 10-003 整页标 ready。** 不得改 42/13。不得占用 `012-G` / `012-R` / `012-S` / `012-T` / `012-U`。字母是 **`V`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-03` / `ACT-ITEM-03-012` 切片 `03-012-V` / `CTR-ITEM-03-048` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | 八键 execute + claim + promote 同路径仍拒 send。**不覆盖** live write、streaming、012 整页 |
| 已完成前置 | 012-U / 02-025 `done/accepted`（`cb1a4b76`） |
| 直接后继 | live write（12-005 per-touch / DNS）、after-dispatch cancel。012 整页仍 blocked |
| 迁移分类 | `适配复用` 012-U handle + 02-025 promote；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 012-U claimed 接线 + 02-025 promote | **closed** |
| `02` live send / 12-005 / streaming | **out of scope** |
| `03` `012-G` / `R` / `S` / `T` / `U` / `FX-022` / `035`～`039` | **out of scope** |

本页关闭 `BLOCK-03-012-08` 的 **execute → consume+ambiguous** 半边。不解 live send。不把 012 标 ready。

**token 烧掉且 crash=`unknown` 是本刀可观察事实**（§4.4 对 `dispatching_ambiguous` 的定义），不是缺陷。席已由 012-U durable `claimed` 占住。

## 1. 功能与目标

1. execute 合法输入改为 **八键**：012-U 七键 + `useTokenRef`（023 `safe_identifier` 字符串，不是 ExactRef）。
2. 七键 / 六键 / `{schemaVersion:1}` **invoke=0**，`MODEL_INPUT_INVALID`。
3. 合法八键 + prepared + matching token：invoke=1 → authority → decode+assert_prepared → `claim_dispatch` → `promote_dispatch_ambiguous`（`request_digest=networkRequestDigest`，`now` 来自 HostClock）→ `SEND_CLOSED`。
4. inspect_dispatch=`dispatching_ambiguous`。token `consumed=1`。P/Q 仍 `prepared`。四 I/O=0。
5. 同八键再 execute：claim replay + promote replay + `SEND_CLOSED`；不再二次 consume。
6. 错 token / 过期：`MODEL_INPUT_INVALID`（映射 `KEY_NOT_FOUND`）；行仍 `claimed`（若 claim 已成功）；token 未烧。
7. 关库重开同一 sqlite：inspect 仍 `dispatching_ambiguous`。
8. 42/13 不变。012-H 不改。

### 1.1 控制顺序

```text
execute(八键)
→ compileExecute；非法 invoke=0
→ handle(..., now_ms)
   → authority_for
   → refuse_request_bytes（八键 + assert_prepared）
   → claim_dispatch
   → promote_dispatch_ambiguous(store, token + networkRequestDigest + now_ms)
   → SEND_CLOSED
→ 禁止 write_http / consume 二次 / 改 P/Q
```

`lib.rs` `handle_model_network` 采样 `state.clock.sample().monotonic_ms`；clock 失败 = `CLOCK_UNSAFE`（已有 Host 码），不进 promote。

### 1.2 输入输出

八键恰好：`schemaVersion, attemptRef, ref, networkRequestDigest, guardDigest, receiptDigest, dispatchFingerprint, useTokenRef`。

| 输入 | 输出 |
|---|---|
| 八键 + prepared + matching token | `SEND_CLOSED`；ambiguous；consumed=1 |
| 七键（012-U legal） | `MODEL_INPUT_INVALID`；invoke=0 |
| 错 token | `MODEL_INPUT_INVALID`；claimed 保持（若已 claim） |
| 异 fingerprint | `MODEL_NETWORK_IDEMPOTENCY_CONFLICT` |

### 1.3 非目标

live send、streaming、新 command、改 42/13、标 012 ready。

## 2. 必要背景

012-U 七键只 claim。02-025 promote 从 claimed 前进。本刀把 token 从 JS 以 opaque `useTokenRef` 交给 Host。purpose 在 storage 内写死 `provider_auth`。

## 3. 架构位置

```text
JS execute 八键
→ Host handle
→ 024 claim + 025 promote
→ SEND_CLOSED
→ future live write
```

## 4. 技术逻辑

### 4.1 允许修改

```text
packages/sdk/src/host/tauri/model-network.ts
packages/sdk/test/item-03/model-network-claimed.test.ts
packages/sdk/test/fixtures/item-03/model-network-claimed.v1.json
packages/sdk/test/item-03/model-network-ambiguous.test.ts
packages/sdk/test/fixtures/item-03/model-network-ambiguous.v1.json
crates/prologue-host-tauri/src/model_network.rs
crates/prologue-host-tauri/src/lib.rs
crates/prologue-host-tauri/tests/item_03_model_network.rs
docs/items/ITEM-03-model-credential-usage/contract.md
docs/items/ITEM-03-model-credential-usage/behavior.md
docs/items/ITEM-03-model-credential-usage/README.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012-U.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012-V.md
```

`lib.rs` **只许** `handle_model_network` 传入 `now_ms`。禁止改 handshake / `generate_handler!` / `policy()` 臂集。禁止改 02-025 产品源、roadmap、`check-docs.mjs`。fixture `FX-ITEM-03-040`。禁止占用 `022` / `035`～`039`。

### 4.2 handle

```text
handle(network, store, transport_id, payload, operation, now_ms)
execute:
  request = refuse_request_bytes（八键）
  claim_or_fault
  promote_or_fault(store, authority, request, now_ms)
  record_refuse
  SEND_CLOSED
```

`KEY_NOT_FOUND` / `NotFound` → `MODEL_INPUT_INVALID`。`IdempotencyConflict` → `MODEL_NETWORK_IDEMPOTENCY_CONFLICT`。`OptionsInvalid` → `MODEL_INPUT_INVALID`。其它 → `MODEL_NETWORK_UNAVAILABLE`。

禁止 `fn execute` / `fn send` / `fn connect` / `fn dns`。禁止直接调 `consume_use_token`（只经 promote）。

### 4.3 JS

`EXECUTE_KEYS` 八键。七键 compile 失败 invoke=0。`useTokenRef` 必须是非空 safe-ASCII 字符串（与 023 identifier 同形，无 `/`）。

012-U fixture：原 legal 七键改为 `MODEL_INPUT_INVALID` invoke=0。

### 4.4 测试种植

Rust item_03 测试用 `create_with` + `authorize` 种 token，`request_digest` = execute 的 `networkRequestDigest`，`expires > now_ms`。`handle` 测试传入字面 `now_ms`。

## 5. Contract

### CTR-ITEM-03-048

**Surface：** 八键 execute + claim + promote + `SEND_CLOSED`。无 public export。无新 command。

**输入 / 输出：** 八键 + matching token → `SEND_CLOSED` 且 durable `dispatching_ambiguous`。七键 invoke=0。

**稳定错误：** 012-U 码。consume 失败=`MODEL_INPUT_INVALID`。不发三态 JS 值。

**Mock / 消费方：** `FX-ITEM-03-040` + 012-U/T 回归。不得当 live send 已通。

**版本：** `1`。live send / 标 012 ready 为 breaking。

## 6. 行为与边界

- 显式 `prologue-host:model-network` 才可达 execute。
- promote 后 crash = unknown。token 不可再 consume。
- 不自动 replay send。P/Q 不改态。

## 7. 验收

`model-network-ambiguous.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-03-040",contractVersion:1,cases:[...]}`。不得匹配 `authorization|https://|origin|bearer |x-api-key`。

至少：八键 + token → invoke=1、`SEND_CLOSED`、inspect=ambiguous、consumed=1、I/O=0；再 execute replay；七键 invoke=0；错 token 仍 claimed；reopen 仍 ambiguous；012-T execute-any 仍 invoke=0；无 `fn execute`/`https://`；42/13 不变。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03/model-network-ambiguous.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03/model-network-claimed.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03/model-network-send-closed.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03/model-network-host-port.test.ts
cargo test --manifest-path crates/Cargo.toml --locked -p tauri-plugin-prologue-host --test item_03_model_network -- --test-threads=1
cargo test --manifest-path crates/Cargo.toml --locked -p prologue-storage --test model_network_dispatch_promote -- --test-threads=1
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 八键 execute consume+ambiguous 同路径后仍 `SEND_CLOSED`；0 request byte
- [x] 七键 invoke=0；错 token 不烧 / 不 promote
- [x] 上列命令 exit 0；012 整页仍 blocked

**最终验收：`ACCEPT`。** 独立复核 `ACCEPT-WITH-P2`（无 Blocker/P1）。focused TS ambiguous 11/11；012-U claimed 11/11；012-T send-closed 13/13；012-S host-port 14/14；Rust `item_03_model_network` 29/29（含 promote / replay / reopen / 错 token 仍 claimed / 七键不 claim）；02-025 `model_network_dispatch_promote` 1/1；`ARCHITECTURE_VALID`。八键 + prepared + matching token → invoke=1、`MODEL_NETWORK_SEND_CLOSED`、`inspect_dispatch=dispatching_ambiguous`、同 token 再 execute 第二 attempt = `MODEL_INPUT_INVALID`（token 已 consume）；同八键 replay 不再二次 consume；七键 / `{schemaVersion:1}` invoke=0 / `MODEL_INPUT_INVALID`；错 token = `MODEL_INPUT_INVALID` 且行仍 `claimed`，随后 matching token 仍可 promote；关库后再开同一 sqlite 仍 `dispatching_ambiguous`。四 I/O 计数=0。P/Q 仍 `prepared|revoked`。accepted 拓扑仍为 **42/13**。012 整页仍 `incomplete/blocked`。

## 8. 失败与恢复

promote 失败保持 claimed（claim 已 commit 的窗口除外：claim 与 promote 是两个 tx）。需要 live send 或标 012 ready 时停止。

## 9. 开工顺序

1. 确认本页 `ready/ready`、02-025 / 012-U `done`。03-012 仍 blocked。
2. 先改 handle 传 `now_ms` 与八键，再改 JS / 012-U fixture。
3. 跑 §7。不得改 roadmap。
