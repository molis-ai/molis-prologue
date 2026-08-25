# WO-ITEM-02-036 ResultResource key authority 与 transaction seam

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-02` / `ACT-ITEM-02-036` / `CTR-ITEM-02-024` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 直接前置 | `WO-ITEM-02-008/013/014`、`WO-ITEM-04-007/008/022` 均 `done/accepted` |
| 风险 / review | `A`；Host key、AEAD、事务与 restart 安全边界 |
| 迁移分类 | `借鉴 + 适配复用`：复用既有 `KeychainVault` / AES-256-GCM / owner KEK 与 013/014 transaction truth；不复用 ≤64KiB SecureContent 产品 Port |

## 1. 功能与目标

本 WO 为后继 `WO-ITEM-04-024` 提供唯一 production 前置：Host 内不可导出的 ResultResource DEK authority，以及 Resource publish 所需的 transaction-scoped published-head / authority seam。它必须独立证明同 owner 的 wrapped DEK 可跨 Host 重建后打开、chunk AEAD/AAD 可验、owner-bound metadata MAC 可跨重启验证、destroy 后不可解密，并让后继在一个 `BEGIN IMMEDIATE` 内完成 manifest/control/head/authority promotion。

本 WO 不实现 ResultResource stage/chunk/index/manifest 表，不增加 JS/public Port，不登记实际 Tauri command/ACL，不激活 Runtime，不修改 `ResultResourceStorePort`。它不能被宣称为 Resource Store 已交付；唯一立即消费者是已冻结的 `WO-ITEM-04-024`。

## 2. 必要背景与系统边界

为后继冻结 optional capability `item04-result-resource@1`、explicit permission `prologue-host:item04-result-resource` 与十条 command：

```text
item04_result_resource_capabilities_v1
item04_result_resource_inspect_write_v1
item04_result_resource_begin_stage_v1
item04_result_resource_append_chunk_v1
item04_result_resource_finalize_index_v1
item04_result_resource_publish_v1
item04_result_resource_get_published_v1
item04_result_resource_get_control_v1
item04_result_resource_list_published_v1
item04_result_resource_read_chunk_v1
```

对应 bridge methods 使用 `item04ResultResource*`，internal factory 为 `createTauriItem04ResultResourceStorePort`。能力不进入 `default`，不复用 `item04-session@1`，不增加 generic dispatcher，不给 public `PrologueHost` 增加 Store field。当前 accepted topology 仍为 `51 commands / 17 capabilities`；一次实际登记与实现全部委托 `WO-ITEM-04-024`，目标为 `61 / 18`。

## 3. 架构位置与调用链

在 `prologue-storage` 定义窄、consumer-owned、crate-public 的 `ResourceCryptoAuthority` trait；storage 只依赖此 Port，不知道 Keychain、HostState 或 Tauri。新增 Host-private `resource_key_authority.rs`，由 `ResourceKeyAuthorityHandle` 实现该 trait。handle 只能从已 attested 的 `HostState` / `KeychainVault` 创建，绑定 owner digest 与当前 Host instance；不能 Serialize、Clone 到另一 owner，Debug 不显示 owner、epoch、envelope、nonce或 key。依赖方向固定为 `host-tauri → prologue-storage`，禁止 `prologue-storage → host-tauri`、callback dispatcher 或泛型 Host service locator。

Rust surface冻结如下；trait必须object-safe，不得加入generic method、`impl Trait` return、`async fn`、Host error或`rusqlite`参数：

```rust
pub const RESOURCE_CRYPTO_CODEC_VERSION_V1: u16 = 1;
pub const RESOURCE_CHUNK_NONCE_BYTES_V1: usize = 12;
pub const RESOURCE_WRAPPED_DEK_BYTES_V1: usize = 48;
pub const RESOURCE_CURSOR_MAC_BYTES_V1: usize = 32;

pub enum ResourceCryptoError {
    OptionsInvalid,
    Unavailable,
    IntegrityFailed,
}

pub struct ResourceAuthorityBinding<'a> {
    pub owner_digest: &'a str,
    pub authority_digest: &'a str,
    pub stage_id: &'a str,
    pub target_resource_id: &'a str,
    pub target_revision: u32,
    pub command_fingerprint: &'a str,
    pub codec_version: u16,
}

pub struct ResourceChunkBinding {
    pub chunk_index: u32,
    pub plaintext_length: u32,
    pub codec_version: u16,
}

pub struct ResourceCursorLast<'a> {
    pub created_at_ms: u64,
    pub resource_id: &'a str,
    pub resource_revision: u32,
}

pub struct ResourceCursorMacInput<'a> {
    pub owner_digest: &'a str,
    pub session_id: &'a str,
    pub session_revision: u32,
    pub query_digest: &'a str,
    pub snapshot_wall_time_ms: u64,
    pub publish_watermark: u64,
    pub last: ResourceCursorLast<'a>,
}

pub struct ResourceAuthorityEnvelopeV1 { /* nonce[12] + wrapped DEK[48] */ }
pub struct ResourceSealedChunkV1 { /* nonce[12] + zeroizing ciphertext/tag */ }
pub struct ResourceOpenedChunkV1(/* zeroizing plaintext */);
pub struct ResourceCursorMacV1(/* tag[32] */);

pub trait ResourceCryptoAuthority: Send + Sync {
    fn create_authority(
        &self,
        binding: &ResourceAuthorityBinding<'_>,
    ) -> Result<ResourceAuthorityEnvelopeV1, ResourceCryptoError>;
    fn seal_chunk(
        &self,
        authority: &ResourceAuthorityBinding<'_>,
        envelope: &ResourceAuthorityEnvelopeV1,
        chunk: ResourceChunkBinding,
        plaintext: &[u8],
    ) -> Result<ResourceSealedChunkV1, ResourceCryptoError>;
    fn open_chunk(
        &self,
        authority: &ResourceAuthorityBinding<'_>,
        envelope: &ResourceAuthorityEnvelopeV1,
        chunk: ResourceChunkBinding,
        sealed: &ResourceSealedChunkV1,
    ) -> Result<ResourceOpenedChunkV1, ResourceCryptoError>;
    fn sign_cursor(
        &self,
        input: &ResourceCursorMacInput<'_>,
    ) -> Result<ResourceCursorMacV1, ResourceCryptoError>;
    fn verify_cursor(
        &self,
        input: &ResourceCursorMacInput<'_>,
        tag: &ResourceCursorMacV1,
    ) -> Result<(), ResourceCryptoError>;
}
```

四个owned type不得`Clone`/`Serialize`或输出内容的`Debug`，Drop时zeroize；只提供实现所需的validated constructor、borrowed accessor与consuming zeroizing accessor。`ResourceOpenedChunkV1`不得提供普通`Vec<u8>` convenience return。storage sibling通过crate-private envelope encode/decode保存物理bytes；Host通过public exact-parts constructor实现trait，不获得storage SQL能力。

Host实现与attach surface固定为：

```rust
pub(crate) struct ResourceKeyAuthorityHandle<'host> {
    vault: &'host KeychainVault,
    owner_digest: String,
    host_instance_id: String,
}
pub(crate) fn attach_resource_key_authority<'host>(
    vault: &'host KeychainVault,
    owner_digest: &str,
    host_instance_id: &str,
) -> Result<ResourceKeyAuthorityHandle<'host>, ResourceCryptoError>;
```

handle不得`Clone`/`Serialize`，其`Debug`只能输出`ResourceKeyAuthorityHandle { .. }`。lifetime绑定当前HostState的vault；owner与Host instance只从attested Host调用栈取得，Host instance不进入durable AAD。`secure_content.rs`只允许增加same-crate sibling窄KEK/random seam，`KeychainVault::kek`不得变成public crate API。

每个 stage 生成随机 256-bit DEK。DEK 只在 Rust 调用栈的 zeroizing buffer 中存在；durable envelope 使用既有 per-owner KEK + AES-256-GCM 包裹。wrap AAD 固定绑定：

```text
ownerDigest + authorityDigest + stageId + targetResourceId + targetRevision
+ commandFingerprint + codecVersion
```

Host instance 只约束活 handle，不进入 durable AAD，保证 process restart 后新 handle 可在同 owner 下打开。chunk AAD 额外绑定 chunk index、plaintext length与 chunk codec；每次 encrypt 使用唯一随机 nonce。decrypt 必须同时验证 envelope、AAD、AEAD tag；失败返回统一安全错误且 plaintext exact 0。所有临时 DEK/KEK/plaintext scratch 在 success/error 后 zeroize。

同一 trait 只额外提供 ResultResource list cursor 所需的 owner-bound metadata MAC：输入为版本、owner/session/filter、snapshot wall time、publish watermark 与 last sort tuple 的 canonical bounded bytes，输出 opaque tag；verify 使用 constant-time comparison。MAC key固定为`HMAC-SHA256(owner KEK, "prologue.resource.cursor-mac-key.v1\0" || length-prefixed ownerDigest)`的32-byte派生值，使用后zeroize；它跨同 owner restart稳定且与AES wrap用途分离，不得导出，不得暴露为通用签名、任意消息 MAC 或 public Host API。

canonical encoding唯一归`resource_crypto.rs`：字符串均为`u32 big-endian byteLength || UTF-8`，整数固定宽度big-endian，禁止JSON、platform integer、`format!`拼接或模糊NUL字段。authority AAD顺序是tag `prologue.resource.authority-wrap.v1\0`、owner、authority、stage、target id、target revision/u32、command fingerprint、codec/u16；chunk AAD为tag `prologue.resource.chunk-aead.v1\0`、完整authority relation、chunk index/u32、plaintext length/u32、chunk codec/u16；cursor MAC为tag `prologue.resource.list-cursor-mac.v1\0`、owner、session id/revision、query digest、snapshot wall/u64、watermark/u64、last created/u64、last resource id/revision。closed validation失败时crypto effect exact 0。

不得使用 014 现有 deterministic occupancy blob 当真实 DEK/wrapped key；不得调用 `SecureContentHostPort` 或把 SecureContent record当 Resource authority。

## 4. 技术逻辑

在不改变既有 013/014 public/crate behavior 的前提下增加 crate-private helper：

- `put_published_head_in_transaction(...)`：013 现有 `put_published_head()` 继续作为 wrapper并保持所有 codec、reserved kind、CAS、idempotency与错误语义；后继只能复用 helper，不能复制 `HeadValue` 或 SQL。
- orphan authority transaction helpers：insert active wrapped envelope、read exact active authority、promote orphan → published authority。promotion 不重新生成 DEK，必须校验 owner/stage/target/authority/manifest relation，并与 manifest/control/head 同事务。
- published/orphan authority load 只返回 Rust-private opaque envelope；raw key、path、SQL、authority handle永不进入 TS、receipt、error或日志。

### 4.1 authority物理编码与migration owner

本WO不新增表/列，不改`sqlite.rs`，也不创建新schema namespace或migration step。物理owner继续是014的`resource_orphan_authority.key_blob`与`resource_content_authority.key_blob`。production envelope exact bytes为：

```text
ASCII "prologue.resource.authority-envelope.v1\0"
|| wrapNonce[12]
|| wrappedDekCiphertextAndTag[48]
```

prefix、总长度或字段不exact即拒绝。014历史32-byte occupancy blob继续只服务旧wrapper conformance；production load/promotion必须以`ReconciliationRequired`拒绝把它当envelope，且不得on-read升级或重建DEK。destroy仍可擦除legacy row。ResultResource stage/manifest/chunk/index namespace归04-024；036的migration策略明确为`N/A`，因为没有既有production wrapped-envelope row需要迁移，format版本由上述self-identifying codec唯一拥有。

### 4.2 transaction与exact helper surface

Host不得接触`rusqlite::Transaction<'_>`。04-024的storage module通过现有`StorageTransactionHandle::write/read` closure取得`StorageWriteSession`/`StorageReadSession`；session内部`transaction()`继续`pub(crate)`且不可逃出closure。本WO不改`transaction.rs`。

013冻结：

```rust
pub(crate) struct PublishedHeadTxnInput<'a> {
    pub resource_id: &'a str,
    pub resource_revision: u32,
    pub session_kind: &'a str,
    pub session_id: &'a str,
    pub session_revision: u32,
    pub manifest_digest: &'a str,
    pub retention: RetentionDto,
    pub expected_revision: u32,
    pub idempotency_key: &'a str,
    pub fingerprint: &'a str,
    pub clock: MutationClock<'a>,
}
pub(crate) struct PublishedHeadTxnReceipt {
    pub revision: u32,
    pub replayed: bool,
}
pub(crate) fn put_published_head_in_write_session(
    session: &StorageWriteSession<'_>,
    input: PublishedHeadTxnInput<'_>,
) -> Result<PublishedHeadTxnReceipt, StorageError>;
```

现有public`put_published_head(store, PublishedHeadInput) -> Result<u32, StorageError>`只投影上述shared private core的`.revision`；不得复制`HeadValue`、codec/op/reserved kind或SQL。

014冻结：

```rust
pub(crate) struct InsertOrphanAuthorityTxnInput<'a> {
    pub stage_id: &'a str,
    pub authority_digest: &'a str,
    pub command_fingerprint: &'a str,
    pub envelope: &'a ResourceAuthorityEnvelopeV1,
}
pub(crate) struct PromoteOrphanAuthorityTxnInput<'a> {
    pub stage_id: &'a str,
    pub authority_digest: &'a str,
    pub resource_id: &'a str,
    pub resource_revision: u32,
    pub manifest_digest: &'a str,
    pub idempotency_key: &'a str,
    pub input_fingerprint: &'a str,
}
pub(crate) struct AuthorityTxnReceipt {
    pub revision: u32,
    pub replayed: bool,
}
pub(crate) fn insert_orphan_authority_in_write_session(
    session: &StorageWriteSession<'_>,
    input: InsertOrphanAuthorityTxnInput<'_>,
) -> Result<AuthorityTxnReceipt, StorageError>;
pub(crate) fn promote_orphan_authority_in_write_session(
    session: &StorageWriteSession<'_>,
    input: PromoteOrphanAuthorityTxnInput<'_>,
) -> Result<AuthorityTxnReceipt, StorageError>;
pub(crate) fn with_active_orphan_authority_in_write_session<T>(
    session: &StorageWriteSession<'_>,
    stage_id: &str,
    authority_digest: &str,
    command_fingerprint: &str,
    action: impl FnOnce(&ResourceAuthorityEnvelopeV1) -> Result<T, StorageError>,
) -> Result<T, StorageError>;
pub(crate) fn with_active_published_authority_in_read_session<T>(
    session: &StorageReadSession<'_>,
    resource_id: &str,
    resource_revision: u32,
    manifest_digest: &str,
    action: impl FnOnce(&ResourceAuthorityEnvelopeV1) -> Result<T, StorageError>,
) -> Result<T, StorageError>;
```

load只在action期间持有owned decoded envelope，返回后立即drop/zeroize；不得返回envelope、raw`Vec<u8>`或borrowed DB blob。

### 4.3 replay、collision与corruption

- head：same key+fingerprint必须重读并验证head/receipt完整relation才replay；same key+different fingerprint=`IdempotencyConflict`；receipt parse失败、receipt/head缺一或relation漂移=`ReconciliationRequired`。现有`parse().unwrap_or(1)`必须改为closed parse，合法bytes/行为不变。
- orphan insert：absent写V1 envelope；active且authority/command/envelope exact才replay；同stage任一输入不同=`IdempotencyConflict`；destroyed=`NotFound`；unknown/legacy occupancy=`ReconciliationRequired`，不重建DEK。
- promotion：active orphan exact且published absent时同事务insert published并删除orphan；orphan absent而published active且manifest/key/fingerprint exact才replay；两者同时存在、malformed或非V1=`ReconciliationRequired`；same published idempotency key+changed fingerprint=`IdempotencyConflict`；target revision被不同command占用=`RevisionConflict`；destroyed永不恢复active。
- crypto：wrong owner/invalid closed binding=`OptionsInvalid`；Keychain/random/crypto substrate down=`Unavailable`；envelope/AAD/nonce/tag/MAC tamper=`IntegrityFailed`。后继按操作显式映射，不增加全局`From<ResourceCryptoError> for StorageError`宽映射。

014 destroy/inspect/cleanup accepted behavior保持不变。现有 `cleanup` 只代表 authority row 状态，尚不能证明未来 chunk/index ciphertext 已物理删除；在 04-024/后继 retention adapter 接回真实删除前，不得扩大其完成声明。

## 5. Contract

### CTR-ITEM-02-024

- **Surface：** storage-owned `ResourceCryptoAuthority` Port、Host-private `ResourceKeyAuthorityHandle`实现与crate-private013/014 transaction helpers；后继optional `item04-result-resource@1`十command topology仅冻结事实，本WO不实际登记。
- **输入 / 输出：** attested owner/stage/target/command relation产生不可导出的wrapped DEK envelope；bounded chunk plaintext经closed AAD产生ciphertext/nonce/tag；decrypt仅在owner/relation/AEAD完整时返回zeroizing plaintext；bounded ResultResource cursor relation产生/验证owner-bound opaque MAC。013/014 wrapper逐字段不变。
- **稳定错误：** invalid/foreign relation=`RUNTIME_OPTIONS_INVALID`；key/unwrap不可用=`RESOURCE_UNAVAILABLE`；tamper=`RESOURCE_INTEGRITY_FAILED`；destroy/half authority沿014既有not-found/`PURGE_UNCERTAIN`映射。任何失败plaintext exact0。
- **Mock / 消费方：** Rust synthetic vault只证明deterministic crypto schedule；真实Keychain行为由production-isolated smoke证明。唯一立即production consumer是`WO-ITEM-04-024`。
- **版本：** cipher/AAD/authority envelope/transaction helper/topology均为`1`；字段、顺序、owner或command闭集变化须重新做A类安全评审。

### 文件范围

允许修改：

```text
crates/prologue-storage/src/resource_reference.rs
crates/prologue-storage/src/resource_content_authority.rs
crates/prologue-storage/src/resource_crypto.rs
crates/prologue-storage/src/lib.rs
crates/prologue-storage/tests/resource_reference.rs
crates/prologue-storage/tests/resource_content_authority.rs
crates/prologue-storage/tests/resource_crypto.rs
crates/prologue-host-tauri/src/resource_key_authority.rs
crates/prologue-host-tauri/src/secure_content.rs
crates/prologue-host-tauri/src/lib.rs
crates/prologue-host-tauri/tests/item_02_resource_key_authority.rs
crates/prologue-host-tauri/tests/item_02_resource_key_authority_macos.rs
docs/items/ITEM-02-runtime-host-storage/{README.md,plan.md,contract.md,behavior.md}
docs/items/ITEM-02-runtime-host-storage/work-orders/WO-ITEM-02-036.md
```

`lib.rs` 只允许 crate-private module registration / test seam，不得新增 command。禁止修改 Cargo/lock、Host contract/build/permissions/manifest/bridge、SDK public/API、ITEM-04 implementation source和 Runtime composition。

`crates/prologue-storage/src/sqlite.rs`与`transaction.rs`也在denylist：现有表/列与transaction session已足够，禁止借机扩schema或暴露raw transaction。

## 6. 行为与边界

same owner与完整relation允许encrypt/decrypt；foreign owner、AAD/nonce/cipher/envelope篡改、destroyed或half authority均返回零plaintext。cursor MAC只接受同owner、同query、同snapshot/watermark/last tuple 的canonical relation，foreign owner或任一字段漂移均拒绝。restart通过同owner的新Host handle打开durable envelope并验证原有MAC；旧process handle不能跨owner/instance复用。transaction helper与013/014同一SQLite owner线性化，promotion、published head和调用方后继写集只能全成或全不成。

## 7. 验收

至少覆盖：same owner encrypt/decrypt、AAD或ciphertext/nonce/envelope篡改零 plaintext、foreign owner拒绝、restart后新 handle可打开、destroy后不可打开、temporary key zeroize；cursor MAC同owner restart可验、owner/query/snapshot/watermark/last tuple任一漂移拒绝；transaction helper replay/conflict、promotion全成或全不成、013 wrapper byte/behavior regression、014 destroy/cleanup regression。

```bash
cargo test --locked --manifest-path crates/Cargo.toml \
  -p prologue-storage --lib -- --test-threads=1

cargo test --locked --manifest-path crates/Cargo.toml \
  -p prologue-storage --test resource_reference --test resource_content_authority \
  --test resource_crypto --test storage_transaction_handle \
  -- --test-threads=1

cargo test --locked --manifest-path crates/Cargo.toml \
  -p tauri-plugin-prologue-host --test item_02_resource_key_authority \
  -- --test-threads=1

env PROLOGUE_RUN_REAL_HOST_SMOKE=1 cargo test --locked --manifest-path crates/Cargo.toml \
  -p tauri-plugin-prologue-host --test item_02_resource_key_authority_macos \
  -- --ignored --test-threads=1

cargo check --locked --manifest-path crates/Cargo.toml \
  -p prologue-storage -p tauri-plugin-prologue-host --all-targets

node scripts/check-architecture.mjs --verify-only
node scripts/generate-api-report.mjs --verify-baseline
node scripts/check-docs.mjs
git diff --check
```

## 8. 失败与恢复

encrypt/decrypt未提交失败没有durable写；wrapped authority或promotion transaction失败保持old state。response loss不由本primitive猜结果，04-024必须读取retained authority/command关系检查。destroy/key outcome不确定时沿014进入`PURGE_UNCERTAIN`，绝不重新生成DEK或把missing当destroyed。

若实现需要新增依赖、改变013/014 accepted Port/codec/SQL relation、把raw transaction/key暴露给TS、使用deterministic occupancy blob加密、无法证明restart unwrap或必须先创建未冻结Resource tables/commands，立即停止并回Contract review。完成后只能声明platform primitive accepted；`WO-ITEM-04-024`仍须独立完成production Store与真实Tauri route。

## 9. 开工顺序

先冻结013/014 regression与Host crypto/restart基线；实现ResourceKeyAuthorityHandle并通过tamper/restart测试；再抽取transaction-scoped helper并证明wrapper零漂移；最后运行Rust全门、architecture/API/docs/diff与fresh A级review。accepted后立即创建聚焦checkpoint，随后才把04-024从blocked改为ready。

## 10. 验收结果（2026-08-25）

`done / accepted`。storage-owned `ResourceCryptoAuthority`、Host-private Keychain authority与013/014 transaction seam均已实现；chunk plaintext closed bound为`1..=262_144` bytes。Resource KEK首次获取按`(service, account)`在同一Host进程内线性化，只有Keychain `NoEntry`允许创建，其他读取错误fail closed；生成值、读取值、decoded key与plaintext均使用zeroizing buffer。

主Session实跑：storage lib `29/29`；resource-reference/content-authority/resource-crypto/transaction集成合计`24/24`；Host synthetic `9/9`；真实macOS Keychain restart/key-loss smoke `1/1`；两个crate `--all-targets` check、architecture、API baseline、docs与diff gate均通过。fresh A级定点复核 Blocker/P1/P2=`0/0/0`。本结果只接受platform primitive；实际十command/ACL与production Store仍唯一归`WO-ITEM-04-024`。
