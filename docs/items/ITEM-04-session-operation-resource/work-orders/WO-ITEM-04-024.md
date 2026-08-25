# WO-ITEM-04-024 Production ResultResource Store 纵切

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-024` / `CTR-ITEM-04-120` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收状态 | `accepted`；fresh A级review最终 `Blocker/P1/P2 = 0/0/0` |
| 直接前置 | `WO-ITEM-02-036/037/038`、`WO-ITEM-04-007/008/021/022` 均已 `done/accepted` |
| 风险 / review | `A`；native storage、Keychain、AEAD、ACL、crash/restart、public content read |
| 迁移分类 | `全新实现 + 适配复用`：复用 accepted semantic core、013/014 与 02-036 platform seams；不复用 Memory Store或 SecureContent产品 Port |

## 1. 功能与目标

交付第一个真实 production `ResultResourceStorePort`：应用层通过现有 Session module-local core 创建、恢复、查询并读取 ResultResource，数据经 typed Tauri route 进入 Rust，在 SQLite 中只保存 ciphertext/index/manifest/control，DEK由 Host/Keychain authority保护；process restart、response loss与并发后仍能证明完整 staging 或完整 published，不出现半发布。

本 WO 不改变 `ResultResourceStorePort`、manifest/control/chunk/index/digest、ResultResource Application行为或 package public API；不实现 Session/Event native repository，不激活 `runtime.resultResources`，不实现 retention mutation/purge/GC/recovery classifier，也不把 staged orphan按时间自动删除。accepted 后完成等级是“production Store adapter与composition factory可被生产后继消费”，当前production consumer仍为0；ModelCall production composition是下一份直接后继，不得在本WO冒充已接通完整Session/Resource Runtime或`REL-03`。

## 2. 必要背景与系统边界

现有`ResultResourceStorePort`与Application core已accepted，唯一production implementation仍为0；Memory Store只能证明semantic parity。`WO-ITEM-02-036`已交付真实wrapped-DEK/AEAD与transaction-scoped write seam；fresh review又确认所有published read/inspection需要013 canonical head的owner read seam，因此必须先由`WO-ITEM-02-038`补齐，ITEM-04不得复制HEAD codec或SQL。设计复核确认历史`schema_state` module gate只记录compatibility receipt、不能证明物理DDL，且没有production安装路径；本revision删除该第二事实源，改由唯一DDL owner区分全新安装与既有footprint并验证真实SQLite shape。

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

物理schema只由`SqliteStore::open`的forward-only DDL owner安装；不新增`item04-result-resource-storage`或`item04-storage`的`schema_state/schema_steps/schema_idempotency` row。任何durable PRAGMA/DDL/ALTER前先读`sqlite_master`：只有完全没有非`sqlite_%` schema object的全新库可在单一transaction安装完整canonical DDL；任一既有footprint必须先纯只读attest，缺ITEM-04表、部分缺表/列/PK/unique/FK/index/CHECK或destructive drift均`Corrupt`且DDL/business/crypto/plaintext effect=0。完整既有shape与nullable/defaulted additive列允许。fresh安装commit后再验；open返回HostState前与ResultResource attach时都验证全部v1必需结构。物理 owner：

```text
item04_resource_stages
item04_resource_chunks
item04_resource_index_pages
item04_resource_manifests
item04_resource_write_commands
item04_resource_retention
item04_resource_publish_sequence
```

不得新建第二 published-head owner。publish调用02-036的013 transaction helper；所有published inspect/get/control/list/read必须在同一read transaction内调用02-038的013 head relation seam，不复制codec/SQL。02-038比较的是manifest内publish-time initial retention，不得传current control retention。current control为`available`时还必须调用014 active authority seam；`purging/purged`按021隐藏/映射，先完成manifest/control/command/head验证，但不得要求active key、复制014 SQL或发明destroyed authority第二owner。manifest/index/content/control canonical bytes和digest继续由ITEM-04 semantic owner防御性复核；物理scalar必须与canonical JSON逐字段一致。`item04_resource_retention`是initial/current control唯一物理owner，decoder完整验证retention revision/kind/state/updatedAt与manifest relation及canonical bytes；list filter/expiry只消费current control，不回退到immutable manifest initial retention。十command不能安装、修复或推进schema；`capabilities_v1`保持只读effect=0。

### 控制顺序

- `beginStage`：closed input、owner/schema/capacity/head/idempotency验证后生成 stage + wrapped DEK；一个 transaction写不可见 stage、command与 active orphan authority。保留完整 accepted ClockReading与Session/Attempt fence。
- `appendChunk`：固定最大 262144 bytes，严格比较 next index和expected durable bytes；Host unwrap DEK后以唯一nonce和closed AAD加密，只写ciphertext/tag/nonce/length/digest。same index/same bytes replay仍必须验证该chunk之前的durable prefix；different bytes、wrong prefix、gap、overflow冲突。
- `finalizeIndex`：连续验证 chunk count/bytes，512 entries/page，生成page/root/content digest；仍不可见。
- `publish`：一个 `BEGIN IMMEDIATE` 重读stage/finalize/head/fence，验证manifest/content/root关系，写immutable manifest/index visibility、seed retention revision 1 available control、013 canonical head、orphan→published authority、published command与publish ordinal。任一步失败全部保持staging；同command direct replay必须在新的同snapshot read inspection中复用完整published relation，不得使用只查command/manifest的浅helper。
- `inspectWrite`：response loss后只返回完整 absent/staging/published relation；published必须共同验证manifest physical scalar、current control、published command、02-038 exact head与014 active authority，半事实、指纹矛盾或损坏 fail closed。
- `get/list`：同一private published-relation verifier只返回完整published且current control available的manifest；list用current retention过滤/expiry。cursor固定57-byte binary v1（version + snapshot wall time + watermark + anchor ordinal + 32-byte MAC），无paddingcanonical base64url后exact 76 ASCII bytes且始终`<=256`；anchor在同owner/snapshot重建完整last tuple再由02-036 MAC验证owner/session/query/snapshot/watermark/tuple。tamper、foreign owner/session/filter、bad anchor或noncanonical encoding均fail closed，不使用进程cache、第二cursor表或随机secret。
- `readChunk`：同一read transaction先走共同published relation verifier，再验证index page/root与physical chunk；Host解密并验证AEAD/index/root/content关系后，将请求范围重投影并计算Store Port定义的response-relative digest，才返回fresh plaintext。任一失败返回0 plaintext。

## 5. Contract

### CTR-ITEM-04-120

- **Surface：** existing `ResultResourceStorePort`的source-internal Tauri implementation、`item04-result-resource@1`十command、explicit ACL与composition attachment；无public Host field/Runtime facade。
- **输入 / 输出：** accepted Store Port字段、manifest/control/chunk/index/digest语义逐字不变；Host只返回bounded manifest/control/receipt/plaintext chunk，raw authority/cipher/path/SQL不出Rust。
- **稳定错误：** 沿CTR-005的Resource errors与ITEM-02 Host安全错误；invalid/tamper/current-control failure均在public manifest/plaintext前拒绝，不新增raw storage/crypto error。
- **Mock / 消费方：** Memory只证明semantic parity；production证据来自SQLite reopen、Tauri ACL、AEAD/tamper与真实macOS Keychain。本WO交付可被production消费的Store adapter/factory，当前production consumer=0；首个计划直接后继是ModelCall production composition。
- **版本：** physical schema shape/cipher/Host capability/command schema均为`1`；Port、manifest/control/digest、AAD或command闭集变化为breaking。当前只新增空表，无backfill/data transform；未来出现真实数据迁移时必须另立ITEM-02 schema前置，不能恢复伪module gate。

## 6. 行为与边界

### 恢复、安全与 stop line

begin/append/finalize response loss由同command inspection/replay恢复；publish response loss只允许完整staging或完整published。restart复用stage中的原 accepted ClockReading，不重新采样。cancel/producer failure留下不可见、fenced orphan，只有相同command显式resume；本 WO不把24h或无当前caller当GC证据。

foreign owner、bad ACL、extra/Accessor/Proxy、physical schema drift、wrong stage/authority/fence、oversize、AEAD/index/manifest损坏、control非available均在返回plaintext/public manifest前拒绝。Host每command必须在owner attestation、transaction attach、Store attach与Keychain attach之前完成required/optional闭集、字段类型、canonical scalar/ref/base64/cursor等完整decode；不能只预检key集合。SQLite/WAL/SHM扫描中已知plaintext和raw DEK marker必须为0。errors/log/Debug不得包含body、key、nonce、ciphertext、authority、absolute path、SQL或consumer refs。

以下任一出现立即停止：02-036 Contract或实现发生未评审漂移；02-037/038未accepted；既有footprint需要安装/回填/转换ITEM-04 schema；published relation无法在单一read transaction证明；需要暴露raw transaction/HeadValue/authority envelope或复制013/014 SQL/codec；cursor需要进程cache、第二表、随机secret或改变public Port；必须修改ModelCall才声称本WO完成；publish需要TS顺序双写；使用Memory/Atomic/SecureContent冒充Store；raw key/path/SQL进入JS；需要改accepted Port/manifest/control/digest/AAD/MAC/十command闭集；没有真实Keychain/reopen/response-loss证据却声明production安全/恢复完成。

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
crates/prologue-storage/tests/storage_conformance.rs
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
crates/prologue-host-tauri/tests/item_02_schema_namespace.rs
crates/prologue-host-tauri/tests/plugin_contract.rs
packages/sdk/test/item-02/tauri-host-adapter.contract.test.ts
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/plan.md
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-024.md
```

现有count-regression tests必须由同一writer机械更新`51→61`、`17→18`并纳入精确暂存；除此之外不得顺带改变测试行为：

```text
packages/sdk/test/item-03/model-network-host-port.test.ts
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
crates/prologue-storage/tests/model_network_dispatch_claim.rs
crates/prologue-storage/tests/model_network_dispatch_promote.rs
crates/prologue-storage/tests/secure_use_token_consume.rs
```

`item_04_result_resource.rs`是topology/ACL唯一新语义oracle：assert command set exact61、capability exact18、default permission exact16不变、新capability exact十command且与其余capability disjoint、explicit permission只含这十条、全部十个autogenerated command permission存在。上列三份 Storage 集成测试只允许机械同步同一 `51→61` / `17→18` topology count，不得改变其他测试行为。`item_02_schema_namespace.rs`只允许把历史三表partial snapshot改为先由当前`SqliteStore`创建完整数据库shape、再复制同样三类schema rows；namespace fencing与foreign marker断言不得变化。`storage_conformance.rs`只允许把“open自动升级两张legacy journal表”改为断言existing partial footprint返回`Corrupt`且`sqlite_master`与列shape不变；journal reopen/idempotency的其余当前shape证据不得变化。既有 `result-resource-store.ts`、Application core和public API原则上零改动；若必须修改，先回设计。暂存必须使用上述精确路径，不得使用glob。

Accepted 后基线维护（2026-08-26）：`model-network-host-port.test.ts`同样直接读取`BRIDGE_METHOD_NAMES`，原实现遗漏了本节已冻结的机械`51→61`同步，导致ITEM-03全量回归先天失败。现只修正该literal count；这是test-only C级基线纠偏，不改变Host bridge、ModelNetwork、ResultResource、Contract、public/API或运行时行为。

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

focused native证据至少包含 full lifecycle、file reopen、Host重建、每个publish关键边界old-or-new、two-writer head CAS、owner隔离、tamper零plaintext、orphan不可见、explicit ACL deny与physical schema/generation deny。schema矩阵必须证明fresh install、existing complete reopen、additive nullable或non-null constant default column允许，以及existing missing table/column/index/FK、partial/extra unique、unsafe additive column、unexpected trigger和每类critical CHECK（包括语义旁路`OR 1=1`）均在任何DDL/business/crypto effect前拒绝。required index还必须验证partial/order/collation/key语义，不能只按列名匹配。所有published inspect/get/control/list/read要对manifest scalar/current-control scalar+JSON/canonical bytes/published command/02-038 exact head逐项tamper并返回manifest/plaintext exact0；available路径还逐项tamper014 active authority；合法current retention变化继续按initial retention验证Head并按current retention投影/list/expiry。direct publish replay对manifest scalar/control/head/authority drift同样拒绝。

Host closed-wire矩阵把四个optional key注入每个不相关command，全部在attestation/transaction/Keychain前`RUNTIME_OPTIONS_INVALID`；只有begin允许`attemptFenceDigest`，只有list允许`kinds/retentionKinds/cursor`。每条command还要用allowed optional错误类型、required错误类型及适用的noncanonical ref/base64/cursor证明完整decode发生在上述effect前；TS invalid input不得发IPC。pagination发布至少三项、`limit=2`，cursor exact76 bytes且`<=256`，第二页/reopen/首页后新增publish/最大resource id均无重无漏；tamper、foreign owner/session/filter、bad anchor、noncanonical base64拒绝。TS必须通过production Store adapter接入真实ResultResource Application list路径，Clock从`t1`前进到`t2`仍能把第一页cursor原样传回并取得第二页，不用静态fake cursor自证。append same bytes/index但错误durable prefix必须零mutation拒绝。完整业务前后两个旧module namespace schema row仍为0。macOS smoke证明真实Keychain跨Host重建后可读，authority destroy后不可读。Fresh A级review只消费本WO、scoped diff与测试结果，Blocker/P1清零后才可accepted/checkpoint。

## 8. 失败与恢复

任何pre-dispatch validation failure effect=0；stage/chunk/index mutation失败保留可检查old或durable prefix；publish transaction失败保持完整staging，commit后receipt loss由`inspectWrite`证明published。Host transport exception不是commit verdict，不自动append/publish/read源。macOS Keychain或schema不可用时fail closed为Store unavailable，禁止fallback到Memory/plaintext或重新生成authority。

## 9. 开工顺序

02-038 accepted后把本页执行状态改回ready；按`schema existing-footprint fail closed → published relation整合 → command-specific decoder → compact cursor与Store→Application pagination`顺序修正candidate，再跑semantic regression、strict、production Tauri/macOS smoke、architecture/API/docs/diff和fresh A级review。shared topology与roadmap只由主Session串行同步，accepted后精确checkpoint。
