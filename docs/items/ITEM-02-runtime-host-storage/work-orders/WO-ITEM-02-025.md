# WO-ITEM-02-025 consume + `dispatching_ambiguous` 同事务

> 本页是 ITEM-02 storage **从 durable `claimed` 前进一步** 的唯一开工入口。实现者只读本页、CTR-ITEM-02-018、已验收 02-023/024、[`WO-ITEM-03-012`](../../ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012.md) §4.4/§6.2。在 **已经 commit 的 `claimed` 行** 上，同一 `BEGIN IMMEDIATE` 内 `consume_use_token_in` **并且** 把 `status` 写成 `dispatching_ambiguous`。**不得 live send。不得改 P/Q。不得把 02-008 / 03-012 / 03-010 / 12-005 / 10-003 整页标 ready。** 不得改 42/13。不得发明第五 command。字母 **不是** `012-V`（接线后继）。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-02` / `ACT-ITEM-02-025` / `CTR-ITEM-02-018` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | `promote_dispatch_ambiguous` / `inspect` 两态 / `claim_dispatch` 遇已 ambiguous 同 fingerprint 不 Corrupt。**不覆盖** 012-V 接线、live send、streaming、JS command |
| 已完成前置 | 02-023 / 024 / 012-U `done/accepted` |
| 直接后继 | `012-V` execute 八键接线。live write 仍等 12-005 |
| 迁移分类 | `适配复用` 023 `consume_use_token_in` + 024 表；`全新实现` promote。vendor copy=`0` |

**最终验收：`ACCEPT`。** 独立复核 `ACCEPT-WITH-P2`（无 Blocker/P1）。focused `model_network_dispatch_promote` 1/1（`FX-ITEM-02-020` 10 cases）；`model_network_dispatch_claim` 1/1；`secure_use_token_consume` 1/1；`storage_conformance` 10/10；`ARCHITECTURE_VALID`。claimed + matching token → `dispatching_ambiguous` 且 `consumed=1`；同输入 replay 不再 consume；无 claim=`NOT_FOUND` 且 token 未烧；异 fingerprint=`IDEMPOTENCY_CONFLICT` 仍 claimed；错 token / 错 digest=`KEY_NOT_FOUND` 仍 claimed；`open(path)` inspect 仍 ambiguous 且 consumed=1；`promote_dispatch_ambiguous_in` rollback 后仍 claimed 且 consumed=0；空 token / revision=0=`RUNTIME_OPTIONS_INVALID`；`claim_dispatch` 遇已 ambiguous 同 fingerprint 返回该 receipt；未 promote 的 inspect=`claimed`。024 旧断言无需改。JS/host 无 `promoteDispatch` / `promote_dispatch_ambiguous`。42/13 不变。无 HTTP、无 `streaming`、无 `012-V`。

**已完成。** 不得把 02-008 / 03-012 / 03-010 / 12-005 / 10-003 整页标 ready。不解 012-V 接线 / live send。

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 023 consume + 024 claimed 表 + §4.4 `claimed → dispatching_ambiguous` | **closed** |
| `02` live send / 12-005 per-touch / DNS / streaming | **out of scope** |
| `03` 改 42/13、JS command、P/Q 改态、占用 `012-V` | **out of scope** |

**为什么现在能冻（相对 012 leftover 旧否决方案 2）：** 旧否决针对的是 **从 prepared 直接** consume+ambiguous 却仍 0 byte，会让后继无法在同一 prepare 上占席。012-U 已把席占成 durable `claimed`。本刀从 **已 commit 的 `claimed`** 前进：token 烧掉、crash=`unknown` 是 §4.4 对该态的定义，不是缺陷。仍 0 request byte。live send 仍禁止。

## 1. 功能与目标

1. `promote_dispatch_ambiguous`：要求已有同 key 同 fingerprint 的 `claimed` 行；同一 tx 内 consume token，再 `UPDATE status='dispatching_ambiguous'`。
2. 已是 `dispatching_ambiguous` 且同 fingerprint：replay 同一 receipt，**不再 consume**。
3. consume 失败：整 tx rollback，行仍 `claimed`，token 未烧（若 consume 本身没写）。
4. 无 claim 行：`NotFound`。
5. 同 key 异 fingerprint：`IdempotencyConflict`。
6. `inspect_dispatch` 返回 `claimed` **或** `dispatching_ambiguous`。
7. `claim_dispatch` 遇到已 `dispatching_ambiguous` + 同 fingerprint：返回该 receipt，**不是** `Corrupt`。
8. 无 JS / 无新 command / 42/13 不变 / 0 HTTP。

### 1.1 非目标

live send、`streaming`/`ended`、012-V JS 八键、改 P/Q、标 03-012 ready、占用 `012-V` / `FX-ITEM-03-022`。

## 2. 必要背景

024 表已有 `status` 列，本刀不加列。023 `consume_use_token_in` 已验收。purpose 本刀只许 `provider_auth`（model-network）。`request_digest` 由 caller 传入，必须与 token 行 byte-equal。

```text
future 012-V execute
→ claim_dispatch（已 claimed 则 replay）
→ promote_dispatch_ambiguous（本页）
   └ one BEGIN IMMEDIATE
      require claimed
      consume_use_token_in
      UPDATE dispatching_ambiguous
→ 仍 SEND_CLOSED
```

## 3. 架构位置

无 public facade。ITEM-02 拥有表与 consume。ITEM-03 后继接线。

## 4. 技术逻辑

### 4.1 允许修改

```text
crates/prologue-storage/src/model_network_dispatch.rs
crates/prologue-storage/tests/model_network_dispatch_promote.rs
crates/prologue-storage/tests/model_network_dispatch_claim.rs
packages/sdk/test/fixtures/item-02/model-network-dispatch-promote-v1.json
docs/items/ITEM-02-runtime-host-storage/contract.md
docs/items/ITEM-02-runtime-host-storage/behavior.md
docs/items/ITEM-02-runtime-host-storage/README.md
docs/items/ITEM-02-runtime-host-storage/work-orders/WO-ITEM-02-024.md
docs/items/ITEM-02-runtime-host-storage/work-orders/WO-ITEM-02-025.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012.md
```

禁止改 `sqlite.rs` schema（不加列）、`atomic.rs` reserved 列表、host-tauri、JS Port、`consume_use_token` 签名、roadmap、`check-docs.mjs`。fixture `FX-ITEM-02-020`。禁止占用 `001`～`019`。

`model_network_dispatch_claim.rs` **只许**改：`inspect_dispatch` 现可返回 `dispatching_ambiguous` 时，024 旧断言「非 claimed = Corrupt」必须改成「inspect 两态」；`claim_dispatch` 对已 ambiguous 同 fingerprint 不再期望 Corrupt。

### 4.2 Exact API

```rust
pub struct DispatchPromote<'a> {
    pub owner_digest: &'a str,
    pub runtime_instance: &'a str,
    pub attempt_id: &'a str,
    pub attempt_revision: u32,
    pub dispatch_fingerprint: &'a str,
    pub token_ref: &'a str,
    pub request_digest: &'a str,
    pub now_monotonic_ms: u64,
}

pub fn promote_dispatch_ambiguous(
    store: &SqliteStore,
    input: DispatchPromote<'_>,
) -> Result<DispatchClaimReceipt, StorageError>;

pub fn promote_dispatch_ambiguous_in(
    transaction: &rusqlite::Transaction<'_>,
    input: DispatchPromote<'_>,
) -> Result<DispatchClaimReceipt, StorageError>;
```

`DispatchClaimReceipt.status` 现为 `"claimed"` 或 `"dispatching_ambiguous"`。`purpose` 在 promote 内写死 `"provider_auth"`，不进公开字段。

### 4.3 输入闸（`OptionsInvalid`）

claim 五键闸与 024 相同。另：`token_ref` = 023 `safe_identifier`；`request_digest` = canonical digest；`now_monotonic_ms` 可转 `i64`。

### 4.4 `promote_dispatch_ambiguous_in`

1. 输入闸。
2. `load_claim`。无行 → `NotFound`。
3. fingerprint 不同 → `IdempotencyConflict`。
4. `status == dispatching_ambiguous` → 返回 replay，**不**调 consume。
5. `status == claimed` → `consume_use_token_in`（`purpose="provider_auth"`）。失败原样返回，**禁止** UPDATE。成功则 `UPDATE status='dispatching_ambiguous' WHERE … AND status='claimed'`；`changes()!=1` → `Unavailable`。
6. 其它 status → `Corrupt`。

`promote_dispatch_ambiguous` = 一次 `BEGIN IMMEDIATE` + `promote_dispatch_ambiguous_in` + commit。

### 4.5 `inspect_dispatch` / `claim_dispatch` 修订

- `inspect`：`claimed` 或 `dispatching_ambiguous` 都返回 receipt；其它 `Corrupt`。
- `claim_dispatch_in`：同 fingerprint 且 status ∈ {claimed, dispatching_ambiguous} → 返回该 status 的 receipt，不 INSERT。异 fingerprint 仍 `IdempotencyConflict`。

### 4.6 幂等 / 崩溃

| 窗口 | 事实 |
|---|---|
| claimed + 合法 token | winner；status=ambiguous；consumed=1 |
| 再 promote 同输入 | replay；consumed 仍 1 |
| consume 失败 | claimed 不变；token 未烧（未 consumed 的行） |
| 无 claim | `NotFound`；token 未烧 |
| commit 后 reopen | inspect=ambiguous；token consumed=1 |
| in-tx rollback | claimed；consumed=0 |

不得自动 send。不得写 `streaming`。

## 5. Contract

### CTR-ITEM-02-018

**Surface：** `promote_dispatch_ambiguous` / `promote_dispatch_ambiguous_in`。无 JS。无新 command。42/13 不变。

**输入 / 输出：** closed `{owner_digest,runtime_instance,attempt_id,attempt_revision,dispatch_fingerprint,token_ref,request_digest,now_monotonic_ms}` → `{status:"dispatching_ambiguous",…}` 或 replay。

**稳定错误：** 形错=`RUNTIME_OPTIONS_INVALID`。无 claim=`NOT_FOUND`。异 fingerprint=`IDEMPOTENCY_CONFLICT`。consume 失败=`KEY_NOT_FOUND`（023 同形）。busy=`STORAGE_UNAVAILABLE`。损坏 status=`STORAGE_CORRUPT`。

**Mock / 消费方：** `FX-ITEM-02-020`。后继 `012-V`。不得当 live send 已通。

**版本：** `1`。加 JS command / 写 streaming / live I/O / 标 03-012 ready 为 breaking。

## 6. 行为与边界

- token 只在 claimed→ambiguous 的成功 winner 烧掉。replay 不二次 consume。
- crash after commit = §4.4 unknown。这是本刀可观察事实。
- 无 secret 出界。无 `Date`。无 HTTP。

## 7. 验收

`model-network-dispatch-promote-v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-02-020",contractVersion:1,cases:[...]}`。不得含 `https://` / `authorization` / plaintext。

| id | Trigger | expected |
|---|---|---|
| `promote-ok` | claimed + matching token | status=ambiguous；consumed=1 |
| `promote-replay` | 同输入再 promote | 同一 receipt；consumed=1 |
| `promote-missing-claim` | 无 claim 行 | `NOT_FOUND`；consumed=0 |
| `promote-conflict` | 同 key 异 fingerprint | `IDEMPOTENCY_CONFLICT` |
| `promote-bad-token` | 错 token / 错 digest | `KEY_NOT_FOUND`；仍 claimed |
| `promote-reopen` | 关库再 inspect | ambiguous；consumed=1 |
| `promote-rollback` | in-tx 后 Err | claimed；consumed=0 |
| `promote-invalid` | 空 token / revision=0 | `RUNTIME_OPTIONS_INVALID` |
| `claim-after-ambiguous` | claim 同 fingerprint | receipt status=ambiguous |
| `inspect-claimed` | 未 promote | status=claimed |

```bash
cargo test --locked --manifest-path crates/Cargo.toml -p prologue-storage --test model_network_dispatch_promote -- --test-threads=1
cargo test --locked --manifest-path crates/Cargo.toml -p prologue-storage --test model_network_dispatch_claim -- --test-threads=1
cargo test --locked --manifest-path crates/Cargo.toml -p prologue-storage --test secure_use_token_consume -- --test-threads=1
cargo test --locked --manifest-path crates/Cargo.toml -p prologue-storage --test storage_conformance -- --test-threads=1
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] claimed→ambiguous 与 consume 同事务；失败不烧 token、不改 claimed
- [x] replay / reopen / claim-after-ambiguous 成立
- [x] 无 HTTP / 无 JS command；42/13 不变；03-012 仍 blocked

## 8. 失败与恢复

consume 失败保持 claimed。commit 后只能 replay。需要 live send、写 streaming、标 012 ready 时停止。

## 9. 开工顺序

1. 确认本页 `ready/ready`。03-012 仍 blocked。
2. 先改 inspect/claim 两态，再写 promote 与 focused 测试。
3. 跑 §7。不得改 roadmap。
