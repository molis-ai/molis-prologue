# WO-ITEM-02-034 Atomic commit canonical admission alignment

> 本 WO 只修正 accepted AtomicStore Contract 在 Rust IPC 写入口与 SQLite mutation owner 的防御性投影；不改 public Port、wire shape、command topology、fingerprint frame或 recovery result。它在本地 checkpoint `85e3fa95` 中原编号为 `WO-ITEM-02-032`；合并远端时因对方已独立占用同号登记 item04-session topology，保留两项事实并重编号为 `034`。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-02` / `ACT-ITEM-02-034` |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2 correction` |
| 直接前置 | `WO-ITEM-02-003`、`WO-ITEM-02-008`、`WO-ITEM-02-009-A` 均 `done / accepted` |
| 后继 | 无；主 Session review/accept 后同步 Item 状态 |
| 迁移分类 | `全新实现`：现有 Prologue Contract 的边界纠偏；不复制 Adeptify 或第三方源码，vendor-in=`0` |
| 冻结设计版本 | ITEM-02 plan `1.0.0-rc.35`、contract `1.0.0-rc.39`、behavior `1.0.0-rc.35` |
| 完成等级 | `功能可用`：真实 Rust IPC + SQLite admission、replay/CAS regression；不扩大为真实进程 crash 或 public API 发布证据 |

## 1. 功能与目标

修复 `atomic_commit_v1` 与 `prologue-storage::atomic::commit` 比 recovery inspect 更宽松的问题。完成后，任何由 generic Atomic commit 写入的 record/idempotency row都满足同一 accepted canonical grammar，并能由 `inspect_commit` 正常解释；非法 wire 或 crate-internal input稳定 `RUNTIME_OPTIONS_INVALID` / `StorageError::OptionsInvalid`，在 Clock、lease与 SQL 前拒绝且零写入。

具体收紧：

- `kind` / `codecId`：UTF-8 1..128 bytes、lowercase ASCII stable-id grammar；generic commit拒绝全部已登记 reserved kind。
- `id` / `idempotencyKey` / optional `leaseKey`：UTF-8 1..256 bytes、safe identifier grammar。
- `expectedRevision`接受Contract范围`0..2147483647`；先做CAS。当前revision较低时返回`REVISION_CONFLICT(currentRevision)`；只有CAS命中terminal `2147483647`后，因无法生成下一revision才返回`RUNTIME_OPTIONS_INVALID`。`codecVersion`为`1..2147483647`。
- `value`：delete为wire `null`；live canonical bytes为`0..1_048_576` bytes，不再接受8 MiB。
- `inputFingerprint`：Host要求 canonical lowercase SHA-256 且等于 caller canonical preimage；storage只接受 canonical server fingerprint。
- optional lease仍必须 key/fence成对；合法 replay、CAS、current-fence授权与 receipt shape不变。

## 2. 必要背景与系统边界

current source audit：

1. `handle_atomic_commit` 只拒绝 `permission-snapshot`，对 kind/id/codecId/idempotencyKey/leaseKey未运行 accepted grammar，`codecVersion`允许0，value上限为`8 * 1_024 * 1_024`，并且不重算 caller `inputFingerprint`。
2. handler在完成上述 admission前调用 `parse_clock`；部分应属 input-invalid 的请求会先触达 Clock。
3. `atomic::validate_input` 只检查字符串非空。于是crate-internal caller可写入 `codec_version=0`、非法标识或超限bytes，而 `inspect_commit::validate_raw_record` 随后将其判为`STORAGE_CORRUPT`。
4. existing transaction顺序已经正确：reserved/input validation在`BEGIN IMMEDIATE`前；transaction内 retained lookup在Clock/fence/CAS前。修复不重排合法 replay。

非目标：不改 JS codec/value graph validator、Atomic public types、`atomic_get_v1` / `atomic_list_v1` wire、server/caller fingerprint canonical frame、SQLite schema、reserved-kind集合、Clock/Lease owner、cursor、permission relation或任何其他 Item。

## 3. 架构位置与调用链

```text
App adapter / AtomicStorePort
→ atomic_commit_v1 closed envelope
→ Rust Host boundary
   → exact object + owner shape
   → kind/id/codec/version/value/key/fingerprint canonical admission
   → caller fingerprint recomputation
   → attested-owner gate
   → Clock decoding
→ prologue-storage::atomic::commit
   → reserved-kind + defense-in-depth canonical admission
   → BEGIN IMMEDIATE
      → retained identity replay/conflict
      → Clock + optional current lease fence
      → revision CAS
      → record + retained receipt one commit
→ closed receipt / later inspect_commit on the same durable relation
```

Host boundary拥有untrusted wire admission与attested-owner gate；`prologue-storage`仍是record/idempotency transaction唯一写owner。两层使用同一 Contract grammar，但storage不信任Host已验证，也不读取caller fingerprint字段；它验证传入的server fingerprint。

## 4. 技术逻辑

### 4.1 Invalid admission

Host先验证closed payload与纯字段grammar、value decoded length、lease pair及caller fingerprint；任一失败=`RUNTIME_OPTIONS_INVALID`，Clock/lease/SQL=0。well-formed owner mismatch随后=`RUNTIME_IDENTITY_REJECTED`。只有全部通过才decode Clock并进入storage。

Storage在开启transaction前依次拒绝reserved kind与非法 commit identity/value。它不得依赖Host、TypeScript或未来caller保持正确。所有拒绝都不能创建/更新`atomic_records`或`atomic_idempotency`。

### 4.2 Legal replay / CAS / lease

- same owner+idempotencyKey + same server fingerprint仍在Clock/fence/CAS前replay original receipt；后来record已前进也不回退。
- same key + changed fingerprint仍优先`IDEMPOTENCY_CONFLICT`。
- new mutation仍在同一transaction中复验Clock和optional exact current lease fence，再做expectedRevision CAS。
- revision loser仍为`REVISION_CONFLICT(currentRevision)`；stale fence仍为`LEASE_LOST`；本WO不新增或重映射error code。

### 4.3 Crash / recovery / redaction

mutation仍由一个`BEGIN IMMEDIATE`原子发布record+ledger，失败rollback；本WO不增加自动重放或repair。response loss继续只由source-internal companion按durable relation检查。错误不携带被拒字段、bytes、fingerprint、owner、Clock、lease或raw cause。旧的Contract-valid row保持可读；本WO不迁移、adopt或改写历史row。

并发语义不变：SQLite mutation owner串行化，两个same expected revision writer仍只有一个winner。Mock不参与本WO，不能替代Rust Host/SQLite证据。rollback为代码回退；不得删除既有数据库记录。

### 4.4 Exact allowlist

只允许修改：

```text
docs/items/ITEM-02-runtime-host-storage/work-orders/WO-ITEM-02-034.md
crates/prologue-host-tauri/src/lib.rs
crates/prologue-host-tauri/tests/plugin_contract.rs
crates/prologue-storage/src/atomic.rs
crates/prologue-storage/tests/storage_conformance.rs
```

禁止修改ITEM-02 README、roadmap、ox审计文件、plan/contract/behavior（current Contract已充分冻结）、JS/TS、Cargo/lock、SQLite schema、protocol command、ACL/permission、package/API Report及其他 Item。

## 5. Contract

### CTR-ITEM-02-003

本纠偏消费 accepted `CTR-ITEM-02-003`，不新增 Item 级 Contract；以下只冻结 Rust Host 与 storage 对现有 Contract 的投影。

**Surface：** existing `plugin:prologue-host|atomic_commit_v1` 与 `prologue_storage::atomic::commit`；不新增 command、Port、public SDK export或SQLite schema。storage向同 workspace Host暴露 reserved-kind predicate，reserved集合仍由storage owner单点定义。

**输入 / 输出：** closed schema-1 atomic commit payload按§1 canonical grammar进入；成功仍返回现有 `AtomicReceipt`，replay仍返回original receipt。storage接受Host生成的canonical server fingerprint；Host独立核对caller `inputFingerprint` canonical preimage。

**稳定错误：** wire形状、grammar、caller fingerprint或revision超出Contract max=`RUNTIME_OPTIONS_INVALID`；crate-internal非法=`StorageError::OptionsInvalid`。`expectedRevision=2147483647`进入正常CAS：current较低=`REVISION_CONFLICT(currentRevision)`，CAS命中terminal后checked-add失败=`RUNTIME_OPTIONS_INVALID`。其余`RUNTIME_IDENTITY_REJECTED`、`IDEMPOTENCY_CONFLICT`、`CLOCK_UNSAFE`、`LEASE_LOST`、`STORAGE_CORRUPT`、`STORAGE_UNAVAILABLE`及retry/recovery/redaction不变。

**Mock / 消费方：**真实消费者为`AtomicStorePort` Tauri adapter和ITEM-27等下游；Host mock app只证明closed IPC admission与调用顺序，真实SQLite `storage_conformance`证明零写、durable replay/CAS及inspect relation。Mock不得替代真实storage证据。

**版本：** wire/schema/capability/Contract均保持v1。改变grammar、1 MiB边界、reserved集合、caller/server fingerprint frame、replay优先级、CAS/lease/revision语义或error mapping都需ITEM-02 Contract review。

## 6. 行为与边界

- canonical-invalid Host请求在attested-owner、Clock、lease和storage前以无敏感上下文的`RUNTIME_OPTIONS_INVALID`拒绝；invalid clock不得遮蔽更早的字段错误。
- storage不信任Host；任何可进入transaction的generic commit都必须能被现有raw-row与retained-receipt validator解释。
- same-key/same-server-fingerprint仍先于Clock/fence/CAS replay；same-key drift仍先冲突。不同key并发CAS、current fence与rollback行为不变。
- delete/live、1 MiB边界、revision max+1和全部reserved kind都fail closed；MAX-1→MAX是合法commit且可inspect，MAX当前值不能再推进。不迁移、不adopt、不repair历史非Contract row。
- N/A secret/body logging：错误只返回现有稳定code、retry/recovery和允许的`currentRevision`；不回显owner、key、value、digest、Clock、lease或raw cause。

## 7. 验收

### 7.1 验收矩阵

| Case | 输入 / 事件 | Exact oracle |
|---|---|---|
| `CASE-01-canonical-boundary` | 最大合法kind/codecId/id/idempotencyKey、codecVersion max、1 MiB live value、zero-byte live value；storage精确seed current MAX-1 | 普通commit/replay/delete可inspect；zero-byte不等于tombstone；MAX-1→MAX合法且inspection为committed |
| `CASE-02-kind` | uppercase、separator连写、超128 bytes或任一reserved kind | options invalid；Clock/SQL=0；same key corrected commit可成功 |
| `CASE-03-id` | slash、leading punctuation、超256 bytes | options invalid；零record/ledger |
| `CASE-04-codec` | invalid codecId；codecVersion=0或>2147483647 wire number | options invalid；零record/ledger |
| `CASE-05-value` | decoded value 1_048_577 bytes | options invalid；1_048_576 bytes成功 |
| `CASE-06-idempotency` | unsafe/超界idempotencyKey | options invalid；零record/ledger |
| `CASE-07-fingerprint` | noncanonical或canonical但不等于caller preimage | options invalid；Clock/SQL=0；不回显digest |
| `CASE-08-lease` | leaseKey/fence单边、unsafe或超界key；合法pair沿existing lease test | invalid均options invalid且零写；合法current fence行为不变 |
| `CASE-09-revision` | expectedRevision=MAX对较低current；MAX+1 wire/crate input；current MAX-1与current MAX | MAX对较低current=`REVISION_CONFLICT(currentRevision)`且零写；MAX+1 admission invalid；MAX-1→MAX成功可inspect；current MAX命中CAS后checked-add=`OptionsInvalid`且零写 |
| `CASE-10-storage-defense` | crate-internal绕过Host分别提交上述非法字段 | `StorageError::OptionsInvalid` before SQL；两表row count保持0 |
| `CASE-11-existing-behavior` | A→B→replay A、same-key drift、reserved kind、recovery reopen | existing receipt/idempotency/CAS/error与inspection结果不变 |

### 7.2 验证命令

以仓库根目录执行，expected exit `0`：

1. `cargo test --locked --manifest-path crates/Cargo.toml -p prologue-storage --test storage_conformance atomic_commit_canonical_admission_prevents_poisoned_rows -- --exact --test-threads=1`
2. `cargo test --locked --manifest-path crates/Cargo.toml -p tauri-plugin-prologue-host --test plugin_contract atomic_commit_wire_admission_is_canonical_and_zero_write -- --exact --test-threads=1`
3. `cargo test --locked --manifest-path crates/Cargo.toml -p prologue-storage`
4. `cargo test --locked --manifest-path crates/Cargo.toml -p tauri-plugin-prologue-host --test plugin_contract -- --test-threads=1`
5. `rustfmt --check --edition 2024 --config skip_children=true crates/prologue-host-tauri/src/lib.rs crates/prologue-host-tauri/tests/plugin_contract.rs crates/prologue-storage/src/atomic.rs crates/prologue-storage/tests/storage_conformance.rs`
6. `cargo clippy --locked --manifest-path crates/Cargo.toml -p prologue-storage --all-targets`
7. `cargo clippy --locked --manifest-path crates/Cargo.toml -p tauri-plugin-prologue-host --lib --test plugin_contract`
8. `node scripts/check-docs.mjs`
9. `git diff --check -- docs/items/ITEM-02-runtime-host-storage/work-orders/WO-ITEM-02-034.md crates/prologue-host-tauri/src/lib.rs crates/prologue-host-tauri/tests/plugin_contract.rs crates/prologue-storage/src/atomic.rs crates/prologue-storage/tests/storage_conformance.rs`

### 7.3 Definition of Done

- CASE-01～11均由新focused assertion或已有明确 regression覆盖。
- Host与storage两层都拒绝全部canonical-invalid字段，value边界exact为1 MiB，reserved-kind集合一致。
- 每个invalid case证明零写入；合法row可被`inspect_commit`解释，未产生“commit成功、inspect Corrupt”的新row。
- replay-first、idempotency conflict、Clock/fence、CAS、revision与receipt/redaction语义逐项不变。
- command/capability/ACL/public/API/SQLite schema diff为0；actual diff只含allowlist。
- focused与相关crate tests、fmt/clippy/docs/diff gate通过；未决问题为空后交主 Session fresh scoped review。执行者不提交commit、不改Item README/roadmap。

## 8. 失败与恢复

假设current Contract的canonical grammar、reserved kind、fingerprint frame及error policy就是权威，无需版本升级。若实现需要改变public/wire shape、fingerprint bytes、reserved集合、table schema、replay precedence或error code，立即停止并回到Contract review。若两次定点修复仍出现合法commit无法inspect、测试需要跨allowlist或既有合法replay/CAS漂移，停止继续补丁并报告精确blocker。

Host validation失败无副作用；storage validation在`BEGIN IMMEDIATE`前失败。transaction内任何Clock/fence/CAS/SQL错误仍rollback record+ledger；commit成功但response丢失仍由existing `inspect_commit`检查，不自动重放。rollback方式为回退本WO scoped diff，不删除或改写既有数据库。

## 9. 开工顺序

1. 核对accepted grammar、reserved-kind、caller/server fingerprint、revision与错误优先级，并冻结本WO。
2. 先补storage defense-in-depth与poisoned-row focused test，再补Host wire admission与invalid-before-clock矩阵。
3. 运行focused、crate regression、format/clippy/docs/diff gates；若shared worktree外部失败，保留完整命令和首个非本WO错误。
4. 交主Session fresh scoped review；执行者不改ITEM-02 README/roadmap，不提交commit。
