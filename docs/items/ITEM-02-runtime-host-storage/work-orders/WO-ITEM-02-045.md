# WO-ITEM-02-045 production handshake canonical digest

> 让真实 `handshake_v1` 的 `manifestDigest` / `negotiatedDigest` 等于 CTR-ITEM-02-002 已冻结的 JS canonical UTF-8。不是新 protocol、不是新 command、不是 01-109 实现。MockRuntime / Memory Host 不能关闭本切片。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior / Fixture | `ITEM-02` / `ACT-ITEM-02-046` / `CTR-ITEM-02-002` production parity / `BEH-ITEM-02-031` / `FX-ITEM-02-025` |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 设计复核 | 本页冻结 CTR-ITEM-02-002 已写死的 canonical bytes；生产 Rust 曾用 `serde_json::Map`（BTreeMap 键序）算 digest，与 JS `validateHostManifest` 不一致。这是生产符合性纠偏，不是新 public Contract |
| 实现复核 | fresh scoped A 级 `ACCEPT 0/0/2`；focused JS `24/24`、protocol `4/4`、plugin handshake digest 断言绿；授权 WebView 两独立进程 `createRuntime` `state=ready`。P2 为注释史述与当时 01-109 leftover 措辞。不把 M2 标 complete |
| 风险 / 完成等级 | `A` / `功能可用：真实 WebView createTauriHost handshake 通过 JS closed decode` |
| 直接前置 | `WO-ITEM-02-002`、`WO-ITEM-02-008`、`WO-ITEM-02-044` 均 `done/accepted`；`WO-ITEM-01-109` 观察 `HOST_MANIFEST_INVALID` |
| 后继 | `WO-ITEM-01-109` 可在授权 worktree 上重跑两次独立 OS 进程；本页不把 01-109 / M2 标 complete |
| 迁移分类 | `适配复用`：复用已冻结 JS canonical 与 `CAPABILITY_COMMANDS`；vendor copy=`0` |

## 1. 功能与目标

授权 Elsewhere 工作副本在真实 Wry WebView 安装 `prologue_host_tauri::init()` 后，`plugin:prologue-host|handshake_v1` 已经返回 identity/manifest。shipped JS `validateHostManifest` 两次独立进程都拒绝为 `HOST_MANIFEST_INVALID`（5690ms / 5409ms）。完成后，同一生产 plugin 的 handshake receipt 必须被 JS closed decode 接受；`createTauriHost().handshake` 不得再因 digest/键序失败。

非目标：新 command / ACL / public export / `createTauriHost` 签名；改 JS canonical 算法；Memory Host 当 WebView 证据；Mock transport；在 01-109 里改 SDK；把 M2 标 complete；Host command 增量。

## 2. 必要背景与系统边界

CTR-ITEM-02-002 已经冻结 manifest preimage：capability 按 `id` UTF-16/ASCII code-unit 升序，每个 `commandIds` 同样升序，对象键顺序固定为 `id,major,minor,commandIds`，外层键顺序固定为 `schemaVersion,protocol,hostInstanceId,platform,capabilities,attestationRef`。`negotiatedDigest` 的 `identityProof` 键顺序固定为 `clientHandshakeNonce,ownerSubjectId,runtimeInstanceId,proofRef`。

当前 `handshake.rs` `manifest_value` 对 `json!` 对象做 `serde_json::to_string`。workspace `serde_json` 无 `preserve_order`，`Map` 是 BTreeMap，能力行会变成 `commandIds,id,major,minor`。JS 按 CTR 键序重算 SHA-256，digest 不相等 → `HOST_MANIFEST_INVALID`。`canonical_negotiation` 对 identity proof 同样 `serde_json::to_string`，键序会变成 `clientHandshakeNonce,ownerSubjectId,proofRef,runtimeInstanceId`，JS 要 `...runtimeInstanceId...,proofRef...`。manifest 先失败，所以 01-109 还没看到 `RUNTIME_IDENTITY_REJECTED`。

plugin_contract / MockRuntime 只断言 envelope `status=ok`，不跑 JS `validateHostManifest`，所以历史 Rust 门绿不能证明生产 WebView。

依赖方向：`prologue-host-contract` 拥有 canonical UTF-8 与 digest；Tauri handshake 只调用它并继续 closed decode/dispatch；JS `manifest.ts` 不改算法。禁止 JS 为迁就 BTreeMap 放松 closed decode。

## 3. 架构位置与调用链

```text
createTauriHost().handshake(request)
→ bridge invoke plugin:prologue-host|handshake_v1
→ handshake.rs 构造 identity/manifest
→ prologue-host-contract canonical UTF-8 + sha256_digest
→ JS validateHostManifest / validateHostHandshakeReceipt
```

所属层：Host adapter + protocol crate。不是 public facade、不是 ITEM-01。

## 4. 技术逻辑

`prologue-host-contract` 新增两个纯函数（名字可按现有 crate 风格微调）：

1. `canonical_host_manifest_preimage({hostInstanceId,platform,attestationRef,protocolMinor})`  
   从 `CAPABILITY_COMMANDS` 复制 20 行，按 `id` 字节升序、每行 `commandIds` 字节升序，再按 CTR 固定键顺序连接单行 JSON，前缀 `prologue-host-manifest-v1\0`。
2. `canonical_identity_proof_json({clientHandshakeNonce,ownerSubjectId,runtimeInstanceId,proofRef})`  
   固定四键顺序，全部 `serde_json::to_string` 标量，不用 `Map`。

`handshake.rs`：`manifestDigest = sha256_digest(canonical preimage)`。回执 `capabilities` 数组仍可按任意 JSON 键序传输（JS closed decode 不要求键序），但 digest 字节必须是 canonical preimage。`canonical_negotiation` 嵌入 canonical identity-proof JSON，不再 `serde_json::to_string(identity_proof Value)`。

平台字面仍是 `"macos"`（本机生产路径）。不改 command 集、ACL、Keychain、public Host。

## 5. Contract

### CTR-ITEM-02-002

- **Surface：** 无新 public export。生产 `handshake_v1` 的 `manifestDigest` / `negotiatedDigest` 必须等于同一 receipt 上 JS `deriveHostManifestDigest` / `deriveHostNegotiatedDigest`。
- **输入 / 输出：** 成功 handshake 的 `value.manifest` 仍是 closed 7 键对象；`validateHostManifest(manifest)` 成功。identity proof 四键闭集不变。
- **稳定错误：** 非法 closed shape 仍 `HOST_MANIFEST_INVALID` / `RUNTIME_IDENTITY_REJECTED`。禁止为 BTreeMap 键序发明新码，禁止 JS 静默接受非 canonical digest。
- **Mock / 消费方：** focused JS+Rust 共享 fixture 证明算法；plugin handshake 成功值必须等于 crate canonical digest。Memory Host / MockRuntime 不能单独关闭本切片。真实消费者是 `createTauriHost` + 01-109 WebView。
- **版本：** CTR-ITEM-02-002 仍为 protocol 1。改变 canonical 键顺序或改 JS 算法为 breaking。本页只让 Rust 服从已冻结 bytes。

## 6. 行为与边界

| 场景 | 输入 | 期望 |
|---|---|---|
| 正向 | 固定 `hostInstanceId`/`attestationRef`/`platform=macos` | JS `deriveHostManifestDigest` = Rust `sha256_digest(canonical preimage)` = fixture digest |
| 正向 | plugin `handshake_v1` 成功 value | `validateHostManifest` 在测试里对复制后的 plain object 成功；`manifestDigest` 等于 crate canonical |
| 正向 | identity proof 四字段 | negotiation preimage 含 CTR 键序 JSON；与 JS `deriveHostNegotiatedDigest` 同 digest |
| 负向 | 用 `serde_json::to_string(json!(capability row))` 当 preimage | 不得等于 fixture digest |
| 边界 | 20 capability、`commandIds` 已排序或未排序源切片 | canonical 输出始终按 code-unit 排序 |
| 恢复 | 同一 adapter 同 request 重放 | 仍返回同一 receipt；digest 规则不变 |
| 并发 | 两个 OS 进程 / 两个 webview | 各 mint 不同 `runtimeInstanceId`；各自 manifest digest 绑定自己的 `hostInstanceId` |

允许修改：

```text
crates/prologue-host-contract/src/lib.rs
crates/prologue-host-contract/tests/protocol_v1.rs
crates/prologue-host-tauri/src/handshake.rs
crates/prologue-host-tauri/tests/plugin_contract.rs
packages/sdk/test/fixtures/item-02/production-host-manifest-digest-v1.json
packages/sdk/test/item-02/production-host-manifest-digest.contract.test.ts
docs/items/ITEM-02-runtime-host-storage/work-orders/WO-ITEM-02-045.md
docs/items/ITEM-02-runtime-host-storage/contract.md
docs/items/ITEM-02-runtime-host-storage/behavior.md
docs/items/ITEM-02-runtime-host-storage/plan.md
docs/items/ITEM-02-runtime-host-storage/README.md
docs/items/ITEM-01-repository-governance/roadmap.md
```

禁止：`packages/sdk/src/host/tauri.ts`、`adapter.ts` 产品字节、`permissions/default.toml`、public/API、Memory Host 升格、01-109 改 SDK、push。

## 7. 验收

```bash
node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-02/production-host-manifest-digest.contract.test.ts \
  packages/sdk/test/item-02/handshake.test.ts \
  --maxWorkers=1 --fileParallelism=false

cargo test --locked --manifest-path crates/Cargo.toml \
  -p prologue-host-contract --test protocol_v1 -- --test-threads=1

cargo test --locked --manifest-path crates/Cargo.toml \
  -p tauri-plugin-prologue-host --test plugin_contract \
  -- --test-threads=1 handshake
```

DoD：

- [x] Rust canonical preimage 与 JS `canonicalManifestPreimage` 字节一致（共享 fixture digest `sha256:4a87d771117d022ebbff20acee8a9831bb200bf2b03b848ffe695fb19a9e2b76`）
- [x] 生产 `handshake_v1` 成功 `manifestDigest` 等于 crate canonical；JS `validateHostManifest` 接受该 manifest
- [x] identity-proof negotiation JSON 为 CTR 四键顺序
- [x] 既有 handshake.test.ts 仍绿；plugin handshake 回归绿
- [x] 不改 public/API/default ACL/`createTauriHost` 签名
- [x] `node scripts/check-docs.mjs` 退出 0
- [x] 授权 worktree 上两次独立 OS 进程 `createRuntime({app,host:createTauriHost(),startup})` 不再因 `HOST_MANIFEST_INVALID` fail-closed（后续缺口另记，不把 M2 标 complete）

## 8. 失败与恢复

digest 仍错则 `validateHostManifest` 继续 `HOST_MANIFEST_INVALID`，不静默接受 BTreeMap preimage。实现失败回滚本刀文件，不加 scanner exemption，不改 JS canonical。同一 adapter 同 request 重放仍返回同一 receipt。

## 9. 开工顺序

1. 在 `prologue-host-contract` 写 canonical UTF-8 / digest，并加 BTreeMap 负向对照。
2. `handshake.rs` 改用 canonical digest 与 identity-proof JSON。
3. 共享 fixture + JS `deriveHostManifestDigest` / `validateHostManifest` + plugin handshake 成功值对照。
4. `check-docs`；授权 worktree 上两次独立 OS 进程重跑 01-109 `createRuntime`。

现在的问题：真实 Host 已经握手成功，但 Rust 用 JSON Map 字母序算 digest，JS 按合同固定键序重算，所以 `validateHostManifest` 拒绝。完成后调用方能用 shipped `createTauriHost()` 在真实 WebView 里通过 handshake 的 JS closed decode。保留 CTR-ITEM-02-002 的 JS 算法、command 集和 public 签名。改变的是 Rust 生产 digest 的字节来源。不做 Memory Host、不做 Mock IPC、不在 01-109 里改 Host。证明：共享 fixture digest、plugin handshake 值、以及两次 WebView `createRuntime` 不再报 `HOST_MANIFEST_INVALID`。
