# WO-ITEM-04-024 Production ResultResource Store 纵切

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-024` / `CTR-ITEM-04-120` |
| 设计状态 | `ready` |
| 执行状态 | `blocked` |
| 直接前置 | `WO-ITEM-02-036`、`WO-ITEM-04-007/008/021/022` 已 `done/accepted`；`WO-ITEM-02-037` 必须先 `done/accepted` |
| 风险 / review | `A`；native storage、Keychain、AEAD、ACL、crash/restart、public content read |
| 迁移分类 | `全新实现 + 适配复用`：复用 accepted semantic core、013/014 与 02-036 platform seams；不复用 Memory Store或 SecureContent产品 Port |

## 1. 功能与目标

交付第一个真实 production `ResultResourceStorePort`：应用层通过现有 Session module-local core 创建、恢复、查询并读取 ResultResource，数据经 typed Tauri route 进入 Rust，在 SQLite 中只保存 ciphertext/index/manifest/control，DEK由 Host/Keychain authority保护；process restart、response loss与并发后仍能证明完整 staging 或完整 published，不出现半发布。

本 WO 不改变 `ResultResourceStorePort`、manifest/control/chunk/index/digest、ResultResource Application行为或 package public API；不实现 Session/Event native repository，不激活 `runtime.resultResources`，不实现 retention mutation/purge/GC/recovery classifier，也不把 staged orphan按时间自动删除。accepted 后完成等级是“production Store composed”，不是完整 Session/Resource Runtime或完整 `REL-03`。

## 2. 必要背景与系统边界

现有`ResultResourceStorePort`与Application core已accepted，唯一production implementation仍为0；Memory Store只能证明semantic parity。`WO-ITEM-02-036`现已accepted并交付真实wrapped-DEK/AEAD与transaction-scoped seam，本WO直接消费该唯一platform owner。设计复核确认历史`schema_state` module gate只记录compatibility receipt、不能证明物理DDL，且没有production安装路径；本revision删除该第二事实源，改由唯一DDL owner在open-time安装并验证真实SQLite shape。

Host topology冻结为optional、explicit ACL、非default；Session/Attempt只提供readonly fence digest，Store不得复制其aggregate或状态机owner。Retention/GC/Recovery不属于本切片，但publish必须seed可供后继消费的initial available control，读取必须尊重021 current-control行为。

## 3. 架构位置与调用链

```text
ResultResource Application core
→ ResultResourceStorePort
→ createTauriItem04ResultResourceStorePort
→ explicit item04-result-resource typed command
→ attested owner + ACL + schema/closed-wire validation
→ Item04ResultResourceStorage + storage-owned ResourceCryptoAuthority Port
→ Host-private ResourceKeyAuthorityHandle implementation
→ SQLite transaction / Keychain-wrapped DEK / AES-256-GCM
→ bounded manifest/control/chunk receipt
```

实现 `WO-ITEM-02-036` 冻结的 `item04-result-resource@1`、`prologue-host:item04-result-resource` 与十条 command；accepted topology从 `51/17` 变为 `61/18`。permission不进入 default。factory/source attachment只供 composition内部使用；不增加 public `PrologueHost` field、第二 handshake/bridge/WeakMap状态 owner或 generic invoke。

`read_chunk_v1` 每次最多返回 256 KiB。native storage先按physical chunk/index/root/AEAD完整验证，再把合法范围投影为现有 Store Port要求的response-relative `chunkIndex`、`absoluteOffset`与`chunkDigest`；不得把physical full-chunk digest冒充partial response digest。`openVerifiedRead().next()` 才请求下一段；`return()`、尚未 next 的 abort均为 Host effect 0。body可以作为显式 `read()` 结果进入 caller JS，但不能进入 event、error、log、receipt或未授权路径。

## 4. 技术逻辑

### storage schema 与 owner

物理schema只由`SqliteStore::open`的forward-only DDL owner安装；不新增`item04-result-resource-storage`或`item04-storage`的`schema_state/schema_steps/schema_idempotency` row。open返回HostState前、以及ResultResource attach时，都必须只读验证v1必需表、列、PK/unique/FK/index与关键约束；missing/destructive drift fail closed，兼容的额外表或nullable/defaulted additive列允许。物理 owner：

```text
item04_resource_stages
item04_resource_chunks
item04_resource_index_pages
item04_resource_manifests
item04_resource_write_commands
item04_resource_retention
item04_resource_publish_sequence
```

不得新建第二 published-head owner。publish必须调用 02-036 提供的 013 transaction helper；authority必须通过 storage-owned `ResourceCryptoAuthority` Port 调用 02-036 的 orphan insert/read/promotion seam，storage crate不得依赖Host/Tauri。manifest/index/content/control的 canonical bytes和 digest继续由 ITEM-04 semantic owner定义，Rust只防御性复核。`item04_resource_retention`是initial/current control唯一物理owner；后继04-011 retention/purge/GC只能复用同表与同native adapter扩展mutation，禁止创建第二control表或镜像状态。十条command全部消费已验证schema，不能安装、修复或推进schema；`capabilities_v1`保持只读effect=0。

### 控制顺序

- `beginStage`：closed input、owner/schema/capacity/head/idempotency验证后生成 stage + wrapped DEK；一个 transaction写不可见 stage、command与 active orphan authority。保留完整 accepted ClockReading与Session/Attempt fence。
- `appendChunk`：固定最大 262144 bytes，严格比较 next index和expected durable bytes；Host unwrap DEK后以唯一nonce和closed AAD加密，只写ciphertext/tag/nonce/length/digest。same index/same bytes replay；different bytes、gap、overflow冲突。
- `finalizeIndex`：连续验证 chunk count/bytes，512 entries/page，生成page/root/content digest；仍不可见。
- `publish`：一个 `BEGIN IMMEDIATE` 重读stage/finalize/head/fence，验证manifest/content/root关系，写immutable manifest/index visibility、seed retention revision 1 available control、013 canonical head、orphan→published authority、published command与publish ordinal。任一步失败全部保持staging。
- `inspectWrite`：response loss后只返回完整 absent/staging/published relation；半事实、指纹矛盾或损坏 fail closed。
- `get/list`：只返回完整published且current control available的manifest；list cursor的canonical payload绑定owner/session/filter/snapshot wall time/publish watermark/last sort tuple，并通过02-036提供的owner-bound metadata MAC鉴权；tamper、foreign owner、query或snapshot漂移均fail closed，不使用进程内随机secret或未鉴权摘要。
- `readChunk`：同一read transaction验证published manifest、available control、active authority、index page/root与physical chunk relation；Host解密并验证AEAD/index/root/content关系后，将请求范围重投影并计算Store Port定义的response-relative digest，才返回fresh plaintext。任一失败返回0 plaintext。

## 5. Contract

### CTR-ITEM-04-120

- **Surface：** existing `ResultResourceStorePort`的source-internal Tauri implementation、`item04-result-resource@1`十command、explicit ACL与composition attachment；无public Host field/Runtime facade。
- **输入 / 输出：** accepted Store Port字段、manifest/control/chunk/index/digest语义逐字不变；Host只返回bounded manifest/control/receipt/plaintext chunk，raw authority/cipher/path/SQL不出Rust。
- **稳定错误：** 沿CTR-005的Resource errors与ITEM-02 Host安全错误；invalid/tamper/current-control failure均在public manifest/plaintext前拒绝，不新增raw storage/crypto error。
- **Mock / 消费方：** Memory只证明semantic parity；production证据来自SQLite reopen、Tauri ACL、AEAD/tamper与真实macOS Keychain。直接消费者是ModelCall production composition。
- **版本：** physical schema shape/cipher/Host capability/command schema均为`1`；Port、manifest/control/digest、AAD或command闭集变化为breaking。当前只新增空表，无backfill/data transform；未来出现真实数据迁移时必须另立ITEM-02 schema前置，不能恢复伪module gate。

## 6. 行为与边界

### 恢复、安全与 stop line

begin/append/finalize response loss由同command inspection/replay恢复；publish response loss只允许完整staging或完整published。restart复用stage中的原 accepted ClockReading，不重新采样。cancel/producer failure留下不可见、fenced orphan，只有相同command显式resume；本 WO不把24h或无当前caller当GC证据。

foreign owner、bad ACL、extra/Accessor/Proxy、physical schema drift、wrong stage/authority/fence、oversize、AEAD/index/manifest损坏、control非available均在返回plaintext/public manifest前拒绝。SQLite/WAL/SHM扫描中已知plaintext和raw DEK marker必须为0。errors/log/Debug不得包含body、key、nonce、ciphertext、authority、absolute path、SQL或consumer refs。

以下任一出现立即停止：02-036 Contract或实现发生未评审漂移；02-037未accepted；出现需要backfill/data transform的既有production schema；publish需要TS顺序双写；使用Memory/Atomic/SecureContent冒充Store；raw key/path/SQL进入JS；需要改accepted Port/manifest/control/digest；cleanup只翻状态却宣称chunks已删除；没有真实Keychain/reopen/response-loss证据却声明production安全/恢复完成。

### 文件范围

核心实现与测试：

```text
packages/sdk/src/host/tauri/item04-result-resource.ts
packages/sdk/src/host/tauri/bridge.ts
packages/sdk/src/host/tauri/adapter.ts
packages/sdk/src/host/manifest.ts
packages/sdk/src/composition/item04-result-resource-store.ts
packages/sdk/test/item-04/item04-result-resource-store.test.ts
packages/sdk/test/fixtures/item-04/item04-result-resource-store-v1.json
crates/prologue-storage/src/item04_result_resource.rs
crates/prologue-storage/src/lib.rs
crates/prologue-storage/src/sqlite.rs
crates/prologue-storage/tests/item04_result_resource.rs
crates/prologue-storage/tests/item04_storage_attach.rs
crates/prologue-host-contract/src/lib.rs
crates/prologue-host-contract/tests/fixtures/protocol-v1.bundle.json
crates/prologue-host-contract/tests/protocol_v1.rs
crates/prologue-host-tauri/src/item04_result_resource.rs
crates/prologue-host-tauri/src/lib.rs
crates/prologue-host-tauri/build.rs
crates/prologue-host-tauri/permissions/item04-result-resource.toml
crates/prologue-host-tauri/permissions/autogenerated/commands/item04_result_resource_capabilities_v1.toml
crates/prologue-host-tauri/permissions/autogenerated/commands/item04_result_resource_inspect_write_v1.toml
crates/prologue-host-tauri/permissions/autogenerated/commands/item04_result_resource_begin_stage_v1.toml
crates/prologue-host-tauri/permissions/autogenerated/commands/item04_result_resource_append_chunk_v1.toml
crates/prologue-host-tauri/permissions/autogenerated/commands/item04_result_resource_finalize_index_v1.toml
crates/prologue-host-tauri/permissions/autogenerated/commands/item04_result_resource_publish_v1.toml
crates/prologue-host-tauri/permissions/autogenerated/commands/item04_result_resource_get_published_v1.toml
crates/prologue-host-tauri/permissions/autogenerated/commands/item04_result_resource_get_control_v1.toml
crates/prologue-host-tauri/permissions/autogenerated/commands/item04_result_resource_list_published_v1.toml
crates/prologue-host-tauri/permissions/autogenerated/commands/item04_result_resource_read_chunk_v1.toml
crates/prologue-host-tauri/permissions/autogenerated/reference.md
crates/prologue-host-tauri/permissions/schemas/schema.json
crates/prologue-host-tauri/tests/item_04_result_resource.rs
crates/prologue-host-tauri/tests/item_04_result_resource_macos.rs
crates/prologue-host-tauri/tests/plugin_contract.rs
packages/sdk/test/item-02/tauri-host-adapter.contract.test.ts
```

现有count-regression tests必须由同一writer机械更新`51→61`、`17→18`并纳入精确暂存；除此之外不得顺带改变测试行为：

```text
crates/prologue-host-tauri/tests/item_03_model_network.rs
crates/prologue-host-tauri/tests/item_03_network_address.rs
crates/prologue-host-tauri/tests/item_03_planted_resolver.rs
crates/prologue-host-tauri/tests/item_03_route_profile.rs
crates/prologue-host-tauri/tests/item_04_session.rs
crates/prologue-host-tauri/tests/item_10_authorization_grant.rs
crates/prologue-host-tauri/tests/item_10_dispatch_fence.rs
crates/prologue-host-tauri/tests/item_12_sandbox_lease.rs
crates/prologue-host-tauri/tests/item_13_execute_program.rs
crates/prologue-host-tauri/tests/item_13_file_mutation_queue.rs
crates/prologue-host-tauri/tests/item_13_file_write.rs
crates/prologue-host-tauri/tests/item_13_patch_bind.rs
crates/prologue-host-tauri/tests/item_13_patch_heave.rs
crates/prologue-host-tauri/tests/item_13_patch_held_path.rs
crates/prologue-host-tauri/tests/item_13_patch_lease_capture.rs
crates/prologue-host-tauri/tests/item_13_patch_lock.rs
crates/prologue-host-tauri/tests/item_13_patch_next.rs
crates/prologue-host-tauri/tests/item_13_patch_preflight.rs
crates/prologue-host-tauri/tests/item_13_patch_proposal.rs
crates/prologue-host-tauri/tests/item_13_patch_queue_match.rs
crates/prologue-host-tauri/tests/item_13_patch_result_snapshot.rs
crates/prologue-host-tauri/tests/item_13_patch_scan.rs
crates/prologue-host-tauri/tests/item_13_patch_seal.rs
crates/prologue-host-tauri/tests/item_13_patch_swap.rs
crates/prologue-host-tauri/tests/item_13_patch_write_path.rs
crates/prologue-host-tauri/tests/item_13_staged_patch.rs
crates/prologue-host-tauri/tests/item_16_checkpoint_capture.rs
crates/prologue-host-tauri/tests/item_16_checkpoint_lookup.rs
crates/prologue-host-tauri/tests/item_16_checkpoint_snapshot.rs
crates/prologue-host-tauri/tests/item_24_secret_scan.rs
```

`item_04_result_resource.rs`是topology/ACL唯一新语义oracle：assert command set exact61、capability exact18、default permission exact16不变、新capability exact十command且与其余capability disjoint、explicit permission只含这十条、全部十个autogenerated command permission存在。既有 `result-resource-store.ts`、Application core和public API原则上零改动；若必须修改，先回设计。暂存必须使用上述精确路径，不得使用glob。

## 7. 验收

```bash
node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-02/tauri-host-adapter.contract.test.ts \
  packages/sdk/test/item-04/item04-result-resource-store.test.ts \
  packages/sdk/test/item-04/result-resource.test.ts \
  packages/sdk/test/item-04/result-resource-retention-projection.test.ts \
  --maxWorkers=1 --fileParallelism=false

node node_modules/typescript/bin/tsc --noEmit --noEmitOnError --pretty false \
  --target ES2024 --lib ES2024,DOM,DOM.Iterable \
  --module NodeNext --moduleResolution NodeNext --strict \
  --noUncheckedIndexedAccess --exactOptionalPropertyTypes \
  --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules \
  --forceConsistentCasingInFileNames --resolveJsonModule \
  --types node,vitest/globals \
  packages/sdk/src/host/tauri/item04-result-resource.ts \
  packages/sdk/src/host/tauri/bridge.ts \
  packages/sdk/src/host/tauri/adapter.ts \
  packages/sdk/src/host/manifest.ts \
  packages/sdk/src/composition/item04-result-resource-store.ts \
  packages/sdk/test/item-02/tauri-host-adapter.contract.test.ts \
  packages/sdk/test/item-04/item04-result-resource-store.test.ts

cargo test --locked --manifest-path crates/Cargo.toml \
  -p prologue-storage --test item04_result_resource --test resource_reference \
  --test resource_content_authority -- --test-threads=1

cargo test --locked --manifest-path crates/Cargo.toml \
  -p tauri-plugin-prologue-host --test item_04_result_resource \
  --test plugin_contract \
  -- --test-threads=1

cargo test --locked --manifest-path crates/Cargo.toml \
  -p prologue-host-contract --test protocol_v1 -- --test-threads=1

cargo test --locked --manifest-path crates/Cargo.toml \
  -p tauri-plugin-prologue-host --tests -- --test-threads=1

env PROLOGUE_RUN_REAL_HOST_SMOKE=1 cargo test --locked --manifest-path crates/Cargo.toml \
  -p tauri-plugin-prologue-host --test item_04_result_resource_macos \
  -- --ignored --test-threads=1

node scripts/check-architecture.mjs --verify-only
node scripts/generate-api-report.mjs --verify-baseline
node scripts/check-docs.mjs
git diff --check
```

focused native证据至少包含 full lifecycle、file reopen、Host重建、每个publish关键边界old-or-new、two-writer head CAS、owner隔离、tamper零plaintext、orphan不可见、explicit ACL deny、physical schema/generation deny；fresh store与完整业务前后两个旧module namespace的schema row均为0；missing/destructive physical drift fail closed且业务/crypto/plaintext effect=0；兼容additive shape仍attach。macOS smoke必须证明真实Keychain跨Host重建后可读，authority destroy后不可读。Fresh A级 reviewer只消费本WO、scoped diff与测试结果，Blocker/P1清零后才可 accepted/checkpoint。

## 8. 失败与恢复

任何pre-dispatch validation failure effect=0；stage/chunk/index mutation失败保留可检查old或durable prefix；publish transaction失败保持完整staging，commit后receipt loss由`inspectWrite`证明published。Host transport exception不是commit verdict，不自动append/publish/read源。macOS Keychain或schema不可用时fail closed为Store unavailable，禁止fallback到Memory/plaintext或重新生成authority。

## 9. 开工顺序

02-037 accepted后先把本页执行状态改回ready；实现open-time physical schema verifier与native Store/Rust fault oracle，再接Host command/ACL和TS adapter/composition；最后跑semantic regression、strict、production Tauri/macOS smoke、architecture/API/docs/diff和fresh A级review。shared topology与roadmap只由主Session串行同步，accepted后精确checkpoint。
