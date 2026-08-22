# 06 · 链路F：Host 边界（TS bridge ↔ Rust 命令契约）

| 字段 | 内容 |
|---|---|
| 复验日期 | 2026-08-22 |
| 对象 | `packages/sdk/src/host/**` ↔ `crates/prologue-host-contract`、`prologue-host-tauri`、`prologue-storage` |
| 结论 | 命令契约两侧完全对齐；secret 边界干净；发现 2 个边界完整性问题（F-03/F-04）、1 个单一事实源风险（F-08） |

## 1. 命令契约对照（核心结论：42 条命令 1:1）

- TS 侧唯一 invoke 出口：[host/tauri/bridge.ts:12-53](../../packages/sdk/src/host/tauri/bridge.ts#L12-L53) 定义 42 个 `plugin:prologue-host|*_v1` 命令常量；invoke 包装在 bridge.ts 后段，默认工厂 `createDefaultTauriBridge`。`host/tauri.ts` 只是 re-export。
- Rust 侧命令 fn 全部在 [crates/prologue-host-tauri/src/lib.rs](../../crates/prologue-host-tauri/src/lib.rs) 的 `generate_handler!`，恰好 42 项。
- 权威封闭清单在契约 crate：`prologue-host-contract/src/lib.rs` 的 `COMMAND_NAMES` / `FULL_COMMAND_IDS` / `CAPABILITY_COMMANDS`；`build.rs` 据此生成 Tauri ACL 权限。**单一清单驱动两侧**，这是本链路最健康的点。
- 回归锚：TS 测试 `item-02/tauri-host-adapter.contract.test.ts` CASE-06 逐一校验 42 个 bridge 方法与命令一一绑定。

## 2. 握手与版本协商

- TS 发起单飞握手（handshake flight + 幂等重放）：先 `handshake_v1` 再 `clock_sample_v1` 合成含 `clockBaseline` 的 receipt，经 `validateHostHandshakeReceipt` 校验后冻结（adapter.ts ≈1441-1484）。
- 版本上限：`createRuntimeHostHandshakeRequest`（manifest.ts）固定 `clientProtocol {min 1.0, max 1.<current minor>}`；Rust 侧拒绝 `client_max_minor != 0` 之外的不兼容请求，`manifest.protocol.minor > client max` → `HOST_PROTOCOL_INCOMPATIBLE`。
- 协商绑定：`canonicalNegotiatedPreimage` 与 Rust `handshake.rs` canonical_negotiation 逐字节同构，`negotiatedDigest` 双侧重算比对；manifest digest 重算防篡改。
- 握手成功后把 webview label 绑定为五类 authority（roots/policy_receipts/dispatch_fences/sandbox/model_network），运行时 authority 独立于 ACL。

## 3. Secret 边界（结论：无泄漏路径）

- 42 条命令无一返回密钥材料。Keychain（`secure_content.rs` KeychainVault，service `com.prologue.host.v1`）的 key 字节只用于 HMAC tag 与 AES-256-GCM wrap。
- `secure_write_v1` 明文 zeroize、上限 65536 字节；`secure_authorize_use_v1` 只下发一次性 `use:*` token（TTL 固定 60000ms）；内容消费在宿主侧 `consume_use_token_in` 完成，明文永不过桥。
- TS `SecretIngress` 只有入方向 plaintext 类型位；Tauri 适配器的 stage 类方法全部 fail-closed（见 §5 F-03）。

## 4. 错误跨边界编码（结论：统一封闭，但存在策略表重复）

- 所有命令返回 `{schemaVersion, status:"ok"|"error", value|error:{code,retry,recovery,...}}` 信封而非 `Result::Err`；机器码必须命中 TS 闭集 `ERROR_CODES`（bridge.ts:55 起），且每码的 `retry×recovery` 组合逐码强校验（TS `matchesErrorPolicy` ↔ Rust `policy()`）。
- `REVISION_CONFLICT ⇔ currentRevision` 双向绑定一致。
- **F-08（P2）**：同一策略表存在于四处——Rust `policy()`、TS `matchesErrorPolicy`、`kernel/runtime-error.ts` `ERROR_POLICY`（34 码）、部分域解码器自有表。目前由测试兜底对齐，缺单一事实源或生成机制。
- **F-04（P3）**：Rust `storage_fault` 可产出 `RESOURCE_IN_USE`/`RESOURCE_EXPIRED`/`RECONCILIATION_REQUIRED`，不在 TS `ERROR_CODES` 内；当前无已注册 handler 可触达（防御性死映射），但未来接通 resource_content_authority 命令时会静默折叠成 `HOST_RESPONSE_INVALID`。

## 5. 边界完整性与可疑点

| ID | 发现 | 证据 |
|---|---|---|
| F-03 | 两阶段 secure content 的 Host 半边未接：`SecureContentHostPort.beginStage/inspectStage/publish/listUnpublished` 在 Tauri 适配器硬编码抛 `HOST_COMMAND_MISSING`；Rust 存储原语 `resource_content_authority.rs` 存在但未挂 command。fail-closed 安全方向正确，真实能力缺口待 WO 承接 | [adapter.ts:1086-1105](../../packages/sdk/src/host/tauri/adapter.ts#L1086-L1105) |
| F-09 | `files.rs:567,650` 生产路径两处 `.expect()`（push 后立即取，逻辑不可失败）；Mutex 中毒统一映射 `HOST_TRANSPORT_UNAVAILABLE`，无 panic 打穿 IPC 的现实路径 | files.rs |
| F-10 | 仓库无应用侧 `tauri.conf.json`/capabilities 文件，最终 ACL 放行范围取决于消费方 App 配置；插件 default 仅 16 条封闭集，其余需显式权限集；另有独立于 ACL 的握手 attestation 门 | `plugin_contract.rs` 断言 default=16 且与 root 不相交 |
| — | `checkpoint.rs`、`file_mutation_queue.rs` 编译进 focused tests 但未注册为命令/挂到 HostState（模块头自述）；属有意保留的测试态原语，非泄漏 | 模块文件头注释 |

## 6. 存储 schema 一览

DDL 单点在 `prologue-storage/src/sqlite.rs`（一次 `execute_batch`，WAL + synchronous=FULL + busy_timeout）；主要表均以 `owner_digest` 为首键：atomic_records/idempotency、journal_*、leases/fences、schema_state/steps/idempotency、mutation_clocks、secure_content/use_tokens、permission_snapshot_*、resource_use_index/resource_content_authority/orphan_authority、model_network_dispatch_claims。生产库路径 Tauri app_data_dir 下 `prologue-host-v1.sqlite3`。

## 7. 测试覆盖

- Rust：`plugin_contract.rs`（ACL 封闭性 + JS 身份契约锚定）、item_02 keychain/clock、item_03 model_network/network_address/route_profile/planted_resolver、item_10 dispatch_fence、item_12 policy_receipt/sandbox_lease/permission_snapshot_relation、item_13 root_guard/file_read/file_mutation_queue、item_16 checkpoint_snapshot；storage crate 6 个 conformance 测试。
- TS：handshake/runtime-host-parity/memory-host/fault-host/secure-content/schema-migration/mutation-recovery-inspection 等 contract 测试 + `testing/item-02-contract-suite.ts` 共享套件。
