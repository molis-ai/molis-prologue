# WO-ITEM-02-023 SecureContent token consume

> 本页是 ITEM-02 SecureContent **durable consume** 的唯一开工入口。实现者只读本页、CTR-ITEM-02-016、已验收 02-005/008 与 `secure_content.rs` / `secure_use_tokens`。关闭 012 leftover 的外国 consume 产品半边。**不得把 02-005 / 02-008 / 03-012 / 03-010 / 12-005 / 10-003 整页标 ready。** 不得再切 Host-private 假表。不得给 JS 增加 consume / read / reveal / export。不得改 42/13。不得发明第五 model-network command。不得写 012 ledger、live send 或同事务 claim hook。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-02` / `ACT-ITEM-02-023` / `CTR-ITEM-02-016` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | accepted `consume_use_token`：exact purpose + `requestDigest`；重复 / 过期 / 错 purpose / 错 digest / 不存在同形；重启后仍 consumed。**不覆盖** 012-08 ledger、同事务 claim、live send、JS command |
| 已完成前置 | `WO-ITEM-02-005` / `005-A` / `008` `done/accepted`；`secure_use_tokens.consumed` 列已存在；`authorize` 只 INSERT `consumed=0` |
| 直接后继 | 下一刀 ITEM-02 storage：同一 `BEGIN IMMEDIATE` 内 consume **并且** 写 durable dispatch claim（新号，**不是** `02-022` / `012-U` / `FX-ITEM-03-022`）。012 / 010 / 008 / 04-011 / 12-005 / 10-003 整页仍 `incomplete/blocked` |
| 迁移分类 | `借鉴` 02-005/008 token 绑定 + 008 已有表；`全新实现` `consume_use_token`。Adeptify 无对等 API。vendor copy=`0` |

**最终验收：`ACCEPT`。** focused `secure_use_token_consume` 1/1（`FX-ITEM-02-018` 13 cases）；`storage_conformance` 9/9；`ARCHITECTURE_VALID`；`git diff --check` 0。独立复核 `ACCEPT-WITH-P2`（无 Blocker/P1）。`check-docs.mjs` 因既有仓库问题失败，本页未出现在错误列表。一次成功、二次同形 `KEY_NOT_FOUND`、reopen 仍 `consumed=1`、`consume_use_token_in` rollback 后仍可 standalone consume。JS/host 无 `consumeUse` / `secure_consume` / `secure_consume_use_v1`。42/13 不变。无 schema 加列、无 claim SQL、无 JS/Tauri command。

**已完成。** 不得把 02-005 / 02-008 / 03-012 / 03-010 / 12-005 / 10-003 整页标 ready。不解 08 ledger / 同事务 claim / live send。

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 02-005 issuance + 02-008 `secure_use_tokens` 表 / `consumed` 列 / `authorize` INSERT | **closed** |
| `02` 012-08 ledger / 同事务 claim / live send / 12-005 OS | **out of scope** |
| `03` 改 42/13、第五 model-network command、JS plaintext / consume 方法 | **out of scope** |
| `04` `012-G` / `012-R` / `012-S` / `012-T` / `012-U` / `FX-ITEM-03-022` / `035`～`038` | **out of scope** |

**为什么能冻（与 012-T「可达但不解锁整行」同一裁决）：** 012 leftover 否决 `012-U`，因为 `dispatching_ambiguous` 必须与 single-use consume 同事务，而 consume **产品未验收**。`consumed` 列已在 008 schema；缺的是 `prologue-storage` 函数。本刀在无 012 的 SQLite 测试里证明一次成功、二次同形失败、reopen 后仍 consumed。不依赖 execute / live send。不是内存表。

**为什么不是 08、不是 hook：** 同事务 hook = consume **并且** 写 claim，是下一刀 ITEM-02 storage。本刀只关 consume 本身。提供 `consume_use_token_in` 只为可组合，**禁止**本刀写 claim / reserved kind / 回调。

## 1. 功能与目标

给 Host-owned Provider/resource operation 一条 **crate 内、durable、single-use** consume：

1. `authorize` 已签发的 token，仅当 `purpose` + `requestDigest` exact 匹配、未过期、未 consumed、对应 `secure_content` 仍 active（`destroyed=0` 且 `wrapped_key` 非空）时，在一次 `BEGIN IMMEDIATE` 内把 `consumed` 从 `0` 写成 `1`。
2. 重复 / 过期 / 错 purpose / 错 digest / 不存在 / destroy 后，一律 `KEY_NOT_FOUND`，且 **byte-equivalent**；失败 mutation=0。
3. JS / public Port / Tauri command **零** consume 入口。永不返回 plaintext、DEK、wrapped key、AAD、token body。

用户可观察结果只有：focused Rust 一次 `Ok`、二次同码失败、关库重开后仍失败且 SQL `consumed=1`。

### 1.1 非目标

012 ledger / `dispatching_ambiguous` / P/Q 改态、同事务 claim、live send、第五 command、改 42/13 / default16、JS `consumeUse` / read / reveal / export、MemoryHost consume、改 `secure_use_tokens` 加列（含 clock fingerprint / wall expiry）、`inspect_use_token` 存在性 oracle、标 02-005 / 02-008 / 03-012 / 03-010 / 12-005 / 10-003 整页 ready、占用 `012-G` / `012-R` / `012-S` / `012-T` / `012-U`。

## 2. 必要背景与系统边界

02-005：`authorizeUse` 只签发；duplicate / expired / wrong-purpose / wrong-request 与不存在同形；本页交付该 consume，仍不给 JS 加方法。02-008：token Host-only，按 exact purpose + `requestDigest` consume。表 PK=`token_ref`，列已有 `purpose` / `request_digest` / `expires_at_monotonic_ms` / `consumed`。**无** clock fingerprint / wall expiry 列；本刀不加列。02-005 的 clock-epoch 复验留待 Host 包装层；本刀过期只比 monotonic。`CLOCK_UNSAFE` 不得用于 consume 失败（会泄漏「行在但 clock 漂了」）。

012 leftover：consume 归 ITEM-02；claim 同事务是下一刀。本页不解 08。

```text
future Host execute / 下一刀 ITEM-02 storage
→ consume_use_token / consume_use_token_in
→ 本页只把 consumed=1
→ 下一刀才在同一 tx 写 claim
```

## 3. 架构位置与调用链

```text
Host-internal caller（本页测试或后继 native）
→ prologue_storage::secure_content::consume_use_token(store, input)
   └ store.immediate
      → consume_use_token_in(tx, input)
         SELECT token
         同形闸（consumed / purpose / digest / expiry / content active）
         UPDATE consumed=0→1
← SecureConsumeReceipt {ref_id, purpose, request_digest}
```

无 `App adapter`、无 public facade、无新 Port、无 IPC。Domain 不做 I/O。

### 3.1 只读 accepted source

`crates/prologue-storage/src/secure_content.rs` 的 `authorize` / `create_with` / `destroy` / `canonical_digest` / `safe_identifier`；`sqlite.rs` 的 `secure_use_tokens` 与 `SqliteStore::immediate`。禁止改 012-S/T 产品源。

## 4. 技术逻辑

### 4.1 允许修改

```text
crates/prologue-storage/src/secure_content.rs
crates/prologue-storage/tests/secure_use_token_consume.rs
packages/sdk/test/fixtures/item-02/secure-use-token-consume-v1.json
docs/items/ITEM-02-runtime-host-storage/contract.md
docs/items/ITEM-02-runtime-host-storage/behavior.md
docs/items/ITEM-02-runtime-host-storage/README.md
docs/items/ITEM-02-runtime-host-storage/work-orders/WO-ITEM-02-023.md
```

`lib.rs` / `sqlite.rs` / host-tauri / JS Port / MemoryHost / 012-S/T **禁止**。文档交叉句已由本设计轮写入 02-005 / 03-012，实现者不得改那两页页首。

### 4.2 Exact API

```rust
pub struct SecureConsume<'a> {
    pub token_ref: &'a str,
    pub owner_digest: &'a str,
    pub purpose: &'a str,
    pub request_digest: &'a str,
    pub now_monotonic_ms: u64,
}

pub struct SecureConsumeReceipt {
    pub ref_id: String,
    pub purpose: String,
    pub request_digest: String,
}

pub fn consume_use_token(
    store: &SqliteStore,
    input: SecureConsume<'_>,
) -> Result<SecureConsumeReceipt, StorageError>;

pub fn consume_use_token_in(
    transaction: &rusqlite::Transaction<'_>,
    input: SecureConsume<'_>,
) -> Result<SecureConsumeReceipt, StorageError>;
```

- `consume_use_token` = 一次 `BEGIN IMMEDIATE` + `consume_use_token_in` + commit。
- `consume_use_token_in` 不 commit。本刀测试只用它证明 rollback 后 token 仍可消费。下一刀才在同一 tx 写 claim。本刀 **零** claim SQL。
- 不返回 token_ref、owner、key、ciphertext、AAD、SQL。

### 4.3 输入闸（`RUNTIME_OPTIONS_INVALID` / `OptionsInvalid`）

任一失败则 SQL=0：

| 字段 | Exact |
|---|---|
| `token_ref` | `safe_identifier`（1..256，与 005 token ref 同形） |
| `owner_digest` | `canonical_digest`（`sha256:` + 64 小写 hex） |
| `purpose` | 恰好 `provider_auth` 或 `resource_decrypt` |
| `request_digest` | `canonical_digest` |
| `now_monotonic_ms` | 可转 `i64`；`0` 合法 |

禁止 extra 概念（Rust 结构体）。`purpose="test"` 即使表里有历史行也是 OptionsInvalid，不是 KeyNotFound。

### 4.4 控制顺序（同一 tx）

1. 输入闸。
2. `SELECT owner_digest, ref_id, purpose, request_digest, expires_at_monotonic_ms, consumed FROM secure_use_tokens WHERE token_ref=?1`。
3. 无行 → `KeyNotFound`。
4. 下列任一 → `KeyNotFound`，UPDATE=0：`consumed!=0`；`owner_digest` 不等；`purpose` 不等；`request_digest` 不等；`now_monotonic_ms >= expires_at_monotonic_ms`。
5. `SELECT destroyed, wrapped_key FROM secure_content WHERE owner_digest=? AND ref_id=?`。无行 / `destroyed!=0` / `wrapped_key` 空 → `KeyNotFound`，UPDATE=0。
6. `UPDATE secure_use_tokens SET consumed=1 WHERE token_ref=?1 AND consumed=0`。`changes()!=1` → `KeyNotFound`（并发败者）。
7. 返回 `{ref_id, purpose, request_digest}` 均为行上已匹配字面的 owned copy。

4 的五条失败与 3 / 5 / 6 必须 `== StorageError::KeyNotFound`（含 `Display`/`to_string()`）。禁止 `CLOCK_UNSAFE` / `ResourceExpired` / 专用 consumed 码。

### 4.5 幂等 / 并发 / 崩溃

| 窗口 | 事实 |
|---|---|
| 首次合法 consume | 唯一 winner；`consumed=1` |
| 再次同输入 | `KeyNotFound`；**不是** replay receipt |
| 失败路径 | mutation=0；过期行保持 `consumed=0` |
| 两线程同 token | Mutex + `BEGIN IMMEDIATE`；恰好 1×`Ok` + 1×`KeyNotFound` |
| commit 后关库重开 | 仍 `consumed=1`；再 consume=`KeyNotFound` |
| `consume_use_token_in` 后 rollback | 行仍 `consumed=0`；standalone 可再成功 |

测试可用第二 `rusqlite::Connection::open(path)` 读 `consumed`，**禁止**生产 `inspect` / reveal。

### 4.6 明确拒绝

Host-private / 进程内 HashMap 冒充 consume；改 schema 加列；JS / Tauri command；返回 key / plaintext；Memory-only；本刀写 model-network claim；把 P/Q 写成 `dispatching_ambiguous`；占用 `012-U`。

## 5. Contract

### CTR-ITEM-02-016

**Surface：** `prologue_storage::secure_content::{SecureConsume,SecureConsumeReceipt,consume_use_token,consume_use_token_in}`。无 public JS export。无 `PrologueHost` field。无新 Tauri command。42/13 不变。

**输入 / 输出：** closed `{token_ref,owner_digest,purpose,request_digest,now_monotonic_ms}` → `{ref_id,purpose,request_digest}` 或 `KeyNotFound` / `OptionsInvalid` / `Unavailable`。永无 plaintext / key。`now` 由 caller 传入；本函数不读 Clock / `Date`。

**稳定错误：** 形错=`RUNTIME_OPTIONS_INVALID`（`OptionsInvalid`）。重复 / 过期 / 错 owner / 错 purpose / 错 digest / 缺行 / 已毁 / 并发败者=`KEY_NOT_FOUND` 且同形。SQLite busy/lock=`STORAGE_UNAVAILABLE`。不发 `CLOCK_UNSAFE`。

**Mock / 消费方：** focused `FX-ITEM-02-018` + Rust reopen。直接消费者是后继 ITEM-02 同事务刀与 012 execute。Memory ≠ durable。本页不得被说成 08 已通或可 send。

**版本：** `1`。加 JS consume / 新 command / 改 42/13 / 把失败拆成可区分码 / 加 clock 列 / 把 03-012 标 ready 为 breaking。

## 6. 行为与边界

- N/A secret 出界：receipt/error/log 无 key、plaintext、AAD、绝对路径、token body。
- N/A JS clock：不读 `Date` / Host Clock。
- 并发：无最后写入者获胜。
- 不得自动 replay。
- 源码扫描：`packages/sdk/src/host/{contract,secure-content,tauri}.ts` 与 `crates/prologue-host-tauri/src/lib.rs` 不得出现 `consumeUse` / `secure_consume` / `secure_consume_use_v1`。`generate_handler!` 不得新 command。
- 02-005 `consume-probe` 仍不是本页证据。

## 7. 验收

`packages/sdk/test/fixtures/item-02/secure-use-token-consume-v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-02-018",contractVersion:1,cases:[...]}`。禁止占用 `FX-ITEM-02-001`～`017`。candidate 不得生成 expected。fixture 不得含 plaintext / Authorization / `https://`。

| id | Trigger | expected |
|---|---|---|
| `consume-ok` | 合法 authorize 后 matching consume，`now < expires` | `Ok`；SQL `consumed=1` |
| `consume-duplicate` | 同输入再 consume | `KEY_NOT_FOUND`；`consumed=1` |
| `consume-reopen` | 关 `SqliteStore` 后 `open(path)` 再 consume | `KEY_NOT_FOUND`；`consumed=1` |
| `consume-expired` | `now >= expires` | `KEY_NOT_FOUND`；`consumed=0` |
| `consume-wrong-purpose` | 另一合法 purpose | `KEY_NOT_FOUND`；`consumed=0` |
| `consume-wrong-digest` | 另一合法 digest | `KEY_NOT_FOUND`；`consumed=0` |
| `consume-missing` | 未签发 `token_ref` | `KEY_NOT_FOUND` |
| `consume-wrong-owner` | 合法但不同 `owner_digest` | `KEY_NOT_FOUND`；`consumed=0` |
| `consume-after-destroy` | destroy 后再 consume | `KEY_NOT_FOUND`；`consumed=0` |
| `consume-invalid` | 空 token / 非法 digest / `purpose="test"` | `RUNTIME_OPTIONS_INVALID`；无新行 |
| `consume-race` | 两线程同 token | 恰好 1×`Ok` + 1×`KEY_NOT_FOUND`；`consumed=1` |
| `consume-rollback` | `consume_use_token_in` 后 tx `Err` rollback | 再 standalone=`Ok` |
| `js-no-consume` | 源码扫描 §6 | 无 JS/command consume；42/13 字面不改 |

`consume-ok` / `consume-duplicate` / `consume-wrong-*` / `consume-missing` / `consume-after-destroy` 的 `Err` 必须 `==`。

cwd `/Users/yijunwang/code/prologue`，exit 0：

```text
["cargo","test","--locked","--manifest-path","crates/Cargo.toml","-p","prologue-storage","--test","secure_use_token_consume","--","--test-threads=1"]
["cargo","test","--locked","--manifest-path","crates/Cargo.toml","-p","prologue-storage","--test","storage_conformance","--","--test-threads=1"]
["node","scripts/check-docs.mjs"]
["node","scripts/check-architecture.mjs","--verify-only"]
["git","diff","--check","--","crates/prologue-storage/src/secure_content.rs","crates/prologue-storage/tests/secure_use_token_consume.rs","packages/sdk/test/fixtures/item-02/secure-use-token-consume-v1.json"]
```

Definition of Done：

- [x] 仅 §4.1 产品三文件；无 Host command / JS Port / schema 加列。
- [x] 一次成功、二次同形失败、reopen 仍 consumed；rollback 未烧 token。
- [x] JS 无 consume / plaintext API；42/13 不变。
- [x] 02-005 / 02-008 / 03-012 / 03-010 / 12-005 / 10-003 页首未被本刀改成整页 ready。
- [x] 无 012 ledger / live send / claim hook。实现自检未见 Blocker/P1；independent review 待主 Session。

## 8. 失败与恢复

输入闸失败 = 无 SQL。业务失败 = `KEY_NOT_FOUND` 且不烧 token（已 consumed 除外）。commit 前 rollback = 仍可消费。commit 后 receipt 丢失 = 再 consume 只能 `KEY_NOT_FOUND`，不得当未消费重放。需要 JS command、加 clock 列、写 claim 或标 03-012 ready 时停止 `contract_review_required`。

## 9. 开工顺序

1. 确认本页 `ready/ready`；02-005/008 仍 `done`；03-012 仍 `incomplete/blocked`。
2. 在 `secure_content.rs` 写 `SecureConsume` + 两函数；不加列。
3. 手写 `FX-ITEM-02-018` 与 focused Rust；含 reopen + rollback + 源码扫描。
4. 跑 §7。不得改 012-S/T、`lib.rs` handler、roadmap。
