# WO-ITEM-02-015-B M2 Tauri SecureContent stage / publish / recovery

> ITEM-27 M2 secure record 的唯一 foreign Host 前置。本刀把已验收的 JS/Memory unpublished stage 接到真实 Tauri/SQLite/Keychain，并提供 response-loss inspection；不实现 AppData header、CRUD、migration 或 public Runtime。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-02` / `ACT-ITEM-02-044` / `CTR-ITEM-02-030` |
| 设计修订 | `5` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| Contract review | revision 5 changed-TS strict gate与test-only hidden feature typing correction fresh scoped A级`ACCEPT`，Blocker/P1/P2=`0/0/0`；不代表实现已验收 |
| Implementation review | fresh A级最终`ACCEPT`，Blocker/P1/P2=`0/0/0`；首轮`0/3/1`的recovery helper exact name、Tauri direct AAD pre-Keychain/SQLite validation、publish single-winner并发证据与真实Keychain cleanup post-check均已闭合 |
| Milestone / 风险 / 完成等级 | `M2-A foreign producer` / `A` / `功能可用：真实Host primitive` |
| 直接前置 | `WO-ITEM-02-008`、`009-A`、`015`均`done/accepted` |
| 后继 | `WO-ITEM-27-013`、`WO-ITEM-03-029`；accepted且writer退出后同时只关闭27-013的SecureContent Host blocker并只释放03-029的shared `sqlite.rs/lib.rs/plugin_contract.rs` baseline；两后继各自其他blocker独立保留；不生产Model prepared-binding/四态/digest |
| 迁移分类 | `全新实现`；复用accepted SecureContent/Keychain/SQLite/recovery-inspection owner，vendor copy=`0` |

**Revision 3 correction（2026-08-28）：** revision 2已明确把Host contract total command从61升到65、capability从18升到19。实现后的full workspace首个失败落在allowlist外`item04_storage_attach.rs`旧计数；closed全仓扫描进一步确认共有35个Rust owner test仍逐字冻结61和/或18。revision 3只把这35个existing topology oracle纳入exact allowlist，并只允许`COMMAND_NAMES.len()`期望`61→65`、`CAPABILITY_COMMANDS.len()`期望`18→19`；不得改fixture、semantic membership/order/capability binding/default16断言、production code或其他测试逻辑。这样由本次全局Host topology变更的owner一次性收口所有直接受影响oracle，避免逐个失败后机会式扩张。fresh scoped correction review核对35文件、49条断言与扩展扫描后最终`ACCEPT`，Blocker/P1/P2=`0/0/0`。

**Revision 4 correction（2026-08-28）：** revision 2验收命令误写不存在的`packages/sdk/tsconfig.json`，且要求`cargo fmt --all`扫描整个历史workspace，当前会命中约9700行allowlist外既有格式差异；两者都不能作为本WO可执行门。revision 4只把TS门纠正为仓库canonical根`tsconfig.typecheck.json`，把Rust格式门收窄为本WO实际修改的11个Rust实现/直属测试文件的exact `rustfmt --edition 2024 --config skip_children=true --check`。Revision 3的35个foreign test仅改49处数字字面，继续由exact diff oracle、零旧字面扫描与full workspace Cargo行为门约束；不得借本修订格式化或修改其余内容。`cargo test --workspace --all-targets`、architecture/write-owner/API/docs与真实Keychain smoke仍保持，不降低验证深度。

**Revision 5 correction（2026-08-28）：** fresh review证明根`tsconfig.typecheck.json`虽exit 0，却只从ITEM-03两个typecheck入口触达92个文件，对本WO Host/Testing/ITEM-02 changed TS覆盖为0，不能作为A门。revision 5改为显式17-path direct strict tsc，覆盖WO全部允许的6个production TS、1个testing suite与10个ITEM-02 tests及其依赖。该门当前暴露的16个diagnostics只来自`fault-host.contract.test.ts`与`tauri-host-adapter.contract.test.ts`仍把private runtime attachment `authorizedRoot/policyReceipt`当`PrologueHost`公开字段。两test已在allowlist内，只允许增加test-local feature-host intersection/type-only import与explicit cast来验证现有hidden runtime pass-through；必须继续证明`FaultHost.host`/generated declaration只公开`PrologueHost`且不泄漏feature attachment，不得把字段加回`PrologueHost`、package/API、生产adapter return type或删除pass-through/denial/redaction assertions。修正后17-path strict门必须exit 0。

Revision 5 fresh scoped correction review已核对17-path与完整TS allowlist一致、test-only授权无public leak、其他A门未降低，最终`ACCEPT`，Blocker/P1/P2=`0/0/0`。

## 1. 功能与目标

给 `secure_content|mixed` AppData 一条真实Host链：先把body加密写成不可授权的unpublished content，再原子发布为active；response loss或restart后可以按原mutation identity只读检查，绝不靠list/latest猜结果。旧`SecureContentHostPort.write()`仍直接产生active内容，既有Credential/Session行为不变。

非目标：不读回plaintext，不给JS暴露key/ciphertext/SQL/path，不修改AppData header或其AtomicStore owner，不自动清理orphan，不把stage命令放进default permission，不新增`PrologueHost`字段，不实现batch/migration/export/import/purge。

## 2. 必要背景与系统边界

`WO-ITEM-02-015`已交付`beginStage/inspectStage/publish/listUnpublished`的JS Port、Memory语义与Tauri诚实`HOST_COMMAND_MISSING`。当前真实manifest只有`secure-content@1`四条旧命令，SQLite `secure_content`没有publication truth，recovery companion只支持destroy。M2不能用Memory成功替代真实加密、进程重启和结果对账。

本刀新增独立optional capability `secure-content-stage@1`，避免静默改变accepted `secure-content@1`与default16。四条命令为：

```text
plugin:prologue-host|secure_begin_stage_v1
plugin:prologue-host|secure_inspect_stage_v1
plugin:prologue-host|secure_list_unpublished_v1
plugin:prologue-host|secure_publish_v1
```

计数分两层且不得混写：Host contract的**全部 command**（含不绑定 capability 的 bootstrap `handshake_v1`）由`61 → 65`；capability-bound command由`60 → 64`；capability由`18 → 19`；default permission继续exact `16`。只有显式启用`prologue-host:secure-content-stage`的App可取得新能力；`secure-content@1`仍只绑定原四command。

## 3. 架构位置与调用链

```text
AppData owner（本WO不写）
→ SecureContentHostPort.beginStage
→ Tauri bridge / secure_begin_stage_v1
→ KeychainVault + prologue-storage secure stage transaction
→ unpublished exact ref/receipt
→ AppData Atomic header commit（本WO不写）
→ SecureContentHostPort.publish
→ secure_publish_v1 / same-revision active publication
→ authorizeUse only after active

response loss / restart
→ non-public MutationRecoveryInspection companion
→ same begin/publish command with mode=inspect
→ retained idempotency + publication relation
→ absent|committed|conflict|unknown
```

Storage是ciphertext/publication/idempotency唯一durable writer；Host Tauri是Keychain和command执行边界；JS adapter只做closed encode/decode。AppData只消费Port/receipt，不deep import Host/Storage实现。

## 4. 技术逻辑

1. `SqliteStore::from_connection`执行**既有数据库 additive upgrade**：先对新库/既有库统一启用并读取确认`PRAGMA foreign_keys=ON`，再在现有shape验证后，用一个独立`BEGIN IMMEDIATE`调用唯一private DDL literal执行`CREATE TABLE IF NOT EXISTS secure_content_publications`，然后逐列、PK、FK与CHECK复核；新库baseline也复用该private literal，不复制第二份DDL。表的exact列为`owner_digest TEXT NOT NULL, ref_id TEXT NOT NULL, ref_revision INTEGER NOT NULL CHECK(ref_revision BETWEEN 1 AND 2147483647), state TEXT NOT NULL CHECK(state IN ('unpublished','active')), stage_input_fingerprint TEXT NOT NULL, stage_receipt_digest TEXT NOT NULL, publish_input_fingerprint TEXT, publish_receipt_digest TEXT`；`PRIMARY KEY(owner_digest,ref_id)`，且`FOREIGN KEY(owner_digest,ref_id) REFERENCES secure_content(owner_digest,ref_id) ON DELETE RESTRICT`。relation CHECK要求`unpublished`时两个publish列均NULL、`active`时均NOT NULL。不ALTER/drop/backfill旧`secure_content`，不迁移ciphertext；已存在但shape漂移=`STORAGE_CORRUPT`。upgrade crash在COMMIT前不得留下半表；reopen重试同一DDL。旧row及旧`write()`产生且**无publication row**的content一律解释为active。
2. `stage_with`复用现有AEAD/KEK material factory，在一个`BEGIN IMMEDIATE`内写`secure_content`、publication=`unpublished`与`secure_idempotency(operation="secure-stage")`。stage canonical fingerprint为`sha256(UTF8("prologue-secure-stage-input-v1\0") || UTF8(ownerDigest) || 0x00 || UTF8(aadDigest) || 0x00 || UTF8(contentDigest) || 0x00 || UTF8(idempotencyKey))`；`aadDigest/contentDigest`均为`sha256:`+64小写hex，content digest必须由Host对边界复制后的plaintext重算，caller `inputFingerprint`必须等于Host重算值。stage receipt digest tag固定`prologue-secure-stage-receipt-v1\0`并绑定ownerDigest/ref kind+id+revision/contentDigest/idempotencyKey。same-input replay返回原ref/digest且Keychain/material effect=0；different-input=`IDEMPOTENCY_CONFLICT`。
3. `publish` canonical fingerprint为`sha256(UTF8("prologue-secure-publish-input-v1\0") || UTF8(ownerDigest) || 0x00 || UTF8("secure-content") || 0x00 || UTF8(ref.id) || 0x00 || UTF8(canonical-u32(ref.revision)) || 0x00 || UTF8(canonical-u32(expectedRevision)) || 0x00 || UTF8(idempotencyKey))`；receipt digest tag固定`prologue-secure-publish-receipt-v1\0`并绑定同一owner/ref/revision/idempotencyKey。一个transaction内验证same owner、`content_kind="content"`、exact revision、not-destroyed、publication=`unpublished`，保留同一ref/revision并写publication=`active`与`secure_idempotency(operation="secure-publish")` receipt。already-active只允许same-key/same-fingerprint retained replay；same key fingerprint drift=`IDEMPOTENCY_CONFLICT`；active而无该ledger或different key沿accepted CTR-005保持`KEY_NOT_FOUND`。missing/foreign/destroyed=`KEY_NOT_FOUND`；revision drift=`REVISION_CONFLICT`。并发same key只有一个写入者，其余replay；different key只有一个winner，其余`KEY_NOT_FOUND`。
4. `authorizeUse`在mint token前读取content/publication同一snapshot：unpublished=`KEY_NOT_FOUND`；active或legacy/no-row保持accepted；half/corrupt relation=`PURGE_UNCERTAIN`。destroy继续key-first并可销毁unpublished，relation不伪造active；destroyed永不authorize/publish/list。`listUnpublished`只返回same-owner、not-destroyed、exact publication relation的refs，code-unit排序且limit`1..200`；half/corrupt relation不是静默过滤而是`PURGE_UNCERTAIN`。
5. execute wire沿用accepted payload own-key：`secure_begin_stage_v1={owner,aad,plaintext,idempotencyKey}`、`secure_publish_v1={owner,ref,expectedRevision,idempotencyKey}`，均**不得出现mode**。同一command的recovery inspect branch必须含`mode:"inspect"`且own-key exact：stage=`{mode,owner,aadDigest,contentDigest,idempotencyKey,inputFingerprint}`，publish=`{mode,owner,ref,expectedRevision,idempotencyKey,inputFingerprint}`；extra/symbol/inherited/accessor/missing均`RUNTIME_OPTIONS_INVALID`且IPC/storage/keychain effect=0。`secure_inspect_stage_v1`与`secure_list_unpublished_v1`仍只实现accepted业务Port，不冒充mutation recovery。
6. `packages/sdk/src/host/recovery-inspection.ts`是下列四个source-internal exported type与两个canonical fingerprint helper的唯一owner；ITEM-27逐字消费type/helper，不复制别名、shape、byte算法或Host command literal。`MutationRecoveryInspectionPort` append两个方法，descriptor/freeze/closed-method gate从4方法升exact 6；MemoryHost与FaultHost必须逐字实现/转发，既有四方法与public declarations不变。

```ts
export type SecureContentStageRecoveryInputV1 = Readonly<{
  schemaVersion: 1;
  owner: OwnerScope;
  aadDigest: `sha256:${string}`;
  contentDigest: `sha256:${string}`;
  idempotencyKey: string;
  inputFingerprint: `sha256:${string}`;
}>;

export type SecureContentStageRecoveryInspectionV1 =
  | Readonly<{ kind: "absent" }>
  | Readonly<{
      kind: "committed";
      receipt: Readonly<{
        ref: ExactRef<"secure-content">;
        digest: `sha256:${string}`;
      }>;
      state: "unpublished" | "active" | "destroyed";
    }>
  | Readonly<{ kind: "conflict" }>
  | Readonly<{ kind: "unknown" }>;

export type SecureContentPublishRecoveryInputV1 = Readonly<{
  schemaVersion: 1;
  owner: OwnerScope;
  ref: ExactRef<"secure-content">;
  expectedRevision: number;
  idempotencyKey: string;
  inputFingerprint: `sha256:${string}`;
}>;

export type SecureContentPublishRecoveryInspectionV1 =
  | Readonly<{ kind: "absent" }>
  | Readonly<{
      kind: "committed";
      receipt: Readonly<{
        ref: ExactRef<"secure-content">;
        digest: `sha256:${string}`;
      }>;
    }>
  | Readonly<{ kind: "conflict" }>
  | Readonly<{ kind: "unknown" }>;

export function computeSecureContentStageRecoveryInputFingerprintV1(
  input: Readonly<{
    schemaVersion: 1;
    owner: OwnerScope;
    aadDigest: `sha256:${string}`;
    contentDigest: `sha256:${string}`;
    idempotencyKey: string;
  }>,
): `sha256:${string}`;

export function computeSecureContentPublishRecoveryInputFingerprintV1(
  input: Readonly<{
    schemaVersion: 1;
    owner: OwnerScope;
    ref: ExactRef<"secure-content">;
    expectedRevision: number;
    idempotencyKey: string;
  }>,
): `sha256:${string}`;
```

同一owner文件还唯一export上述两个pure helper；它们只接受各自exact五键，返回canonical `sha256:` digest并复用Kernel owner validation/digest。ITEM-27必须调用helper填入owner type，不得复制§4 canonical byte算法。

7. recovery inspection只读一个SQLite snapshot，Clock/Keychain/token/mutation=0。stage：owner ledger missing（含foreign/missing）=`absent`；same key fingerprint drift=`conflict`；exact stage ledger + exact content/publication relation=`committed`并按当前not-destroyed publication返回`unpublished|active`，exact destroyed content返回`destroyed`；ledger/row/relation/receipt任一半事实、malformed或digest drift=`unknown`。publish：owner ledger missing且content missing/foreign或exact unpublished=`absent`；same key fingerprint drift、active/legacy row但无本publish ledger=`conflict`；exact ledger + exact active/not-destroyed relation=`committed`；destroyed或任一半事实/corrupt=`unknown`。inspection不得创建、发布、销毁或修复。

## 5. Contract

### CTR-ITEM-02-030

**Surface：** existing `SecureContentHostPort`四个stage方法获得真实Tauri producer；non-public `MutationRecoveryInspectionPort` append `inspectSecureStage(input: SecureContentStageRecoveryInputV1): Promise<SecureContentStageRecoveryInspectionV1>` / `inspectSecurePublish(input: SecureContentPublishRecoveryInputV1): Promise<SecureContentPublishRecoveryInspectionV1>`。四type只由ITEM-02 source-internal export拥有。新增optional Host capability `secure-content-stage@1`与上述四command；不改`secure-content@1`、default16、package export或`PrologueHost`字段。

**输入 / 输出：** Port输入输出保持CTR-ITEM-02-005 amendment：`beginStage`产unpublished`{ref,digest}`，`inspectStage`产`unpublished|active|destroyed|unknown`，`publish`同ref/revision变active，`listUnpublished`产bounded sorted refs。Recovery逐字使用§4四type；stage/publish均为fresh frozen `absent|committed|conflict|unknown`，stage committed额外携带current state。canonical tags/preimage、execute/inspect own-key与owner-safe结果逐字以§4为准。所有wire schemaVersion=`1`；永无plaintext/key/ciphertext。

**稳定错误：** closed input=`RUNTIME_OPTIONS_INVALID`；缺capability/ACL=`HOST_CAPABILITY_MISSING|HOST_COMMAND_MISSING`；transport/malformed=`HOST_TRANSPORT_UNAVAILABLE|HOST_RESPONSE_INVALID`；storage/keychain unavailable=`SECURE_CONTENT_UNAVAILABLE`；unpublished authorize及publish missing/foreign/active-without-own-ledger/destroyed=`KEY_NOT_FOUND`；revision drift=`REVISION_CONFLICT`；same-key/different-input=`IDEMPOTENCY_CONFLICT`；corrupt/half relation=`PURGE_UNCERTAIN`并由recovery投影`unknown`。不新增code，`message===code`，safe context无owner原值、AAD/body、path、SQL或raw cause。

**Mock / 消费方：** Memory与Tauri跑同一stage/replay/recovery conformance，但Memory `securityEvidence="none"`。真实消费者为`WO-ITEM-27-013`；它还必须自己拥有AppData durable intent/header关系。真实macOS Keychain smoke只证明本Host primitive，不证明AppData完整CRUD。

**版本：** `secure-content-stage@1`、wire/storage/publication/recovery schema均`1`。改变same-revision publish、legacy no-row=active、unpublished authorize deny、fingerprint字段、inspection闭集、capability/command set或permission隔离均为breaking/security review。

## 6. 行为与边界

允许修改：

```text
docs/items/ITEM-02-runtime-host-storage/{README.md,plan.md,contract.md,behavior.md}
docs/items/ITEM-02-runtime-host-storage/work-orders/WO-ITEM-02-015-B.md
packages/sdk/src/host/{manifest.ts,recovery-inspection.ts}
packages/sdk/src/host/tauri/{adapter.ts,bridge.ts}
packages/sdk/src/testing/{memory-host.ts,fault-host.ts,item-02-contract-suite.ts}
packages/sdk/test/fixtures/item-02/{host-handshake-v1.json,secure-unpublished-stage-v1.json,mutation-recovery-inspection-v1.json,crash-fences-v1.json}
packages/sdk/test/item-02/{secure-unpublished-stage.contract.test.ts,secure-unpublished-stage-tauri.contract.test.ts,mutation-recovery-inspection.contract.test.ts,tauri-host-adapter.contract.test.ts,memory-host.contract.test.ts,memory-host.honesty.test.ts,runtime-host-parity.test.ts,fault-host.contract.test.ts,handshake.test.ts,runtime-handshake-request.test.ts}
crates/prologue-host-contract/src/lib.rs
crates/prologue-host-contract/tests/protocol_v1.rs
crates/prologue-host-contract/tests/fixtures/protocol-v1.bundle.json
crates/prologue-storage/src/{sqlite.rs,secure_content.rs}
crates/prologue-storage/tests/secure_stage.rs
crates/prologue-host-tauri/{build.rs,src/lib.rs,src/secure_content.rs,permissions/secure-content-stage.toml,permissions/schemas/schema.json,permissions/autogenerated/reference.md}
crates/prologue-host-tauri/permissions/autogenerated/commands/{secure_begin_stage_v1.toml,secure_inspect_stage_v1.toml,secure_list_unpublished_v1.toml,secure_publish_v1.toml}
crates/prologue-host-tauri/tests/{item_02_secure_stage.rs,item_02_macos_keychain.rs,plugin_contract.rs}
```

Revision 3额外允许以下foreign test-only topology oracle；每个文件只允许上述数字字面替换：

```text
crates/prologue-host-tauri/tests/item_03_model_network.rs
crates/prologue-host-tauri/tests/item_03_network_address.rs
crates/prologue-host-tauri/tests/item_03_planted_resolver.rs
crates/prologue-host-tauri/tests/item_03_route_profile.rs
crates/prologue-host-tauri/tests/item_04_result_resource.rs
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
crates/prologue-storage/tests/item04_storage_attach.rs
crates/prologue-storage/tests/model_network_dispatch_claim.rs
crates/prologue-storage/tests/model_network_dispatch_promote.rs
crates/prologue-storage/tests/secure_use_token_consume.rs
```

禁止修改default permission、Host contract的既有stage签名、AppData/Session/Model、package/API、global composition或其他ACL。若需要改旧`write()`、旧active row、revision、key scope/AAD、public API或自动purge，停止并先修Contract。

Revision 5 test typing窄授权：`fault-host.contract.test.ts`可定义test-local `FeatureHost = PrologueHost & {authorizedRoot: AuthorizedRootPort; policyReceipt: PolicyReceiptPort}`，仅用于synthetic delegate、malformed/missing companion host与pass-through调用处的explicit cast；`tauri-host-adapter.contract.test.ts`可定义只含`authorizedRoot: AuthorizedRootPort`的test-local attachment intersection并在4个runtime assertion调用处explicit cast。禁止生产import/导出、`any`/`@ts-ignore`/`@ts-expect-error`、扩`PrologueHost`声明、删除现有行为断言或用unknown double-cast绕过closed shape。

## 7. 验收

```bash
node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-02/secure-unpublished-stage.contract.test.ts \
  packages/sdk/test/item-02/secure-unpublished-stage-tauri.contract.test.ts \
  packages/sdk/test/item-02/mutation-recovery-inspection.contract.test.ts \
  packages/sdk/test/item-02/tauri-host-adapter.contract.test.ts \
  packages/sdk/test/item-02/fault-host.contract.test.ts \
  packages/sdk/test/item-02/memory-host.contract.test.ts \
  packages/sdk/test/item-02/memory-host.honesty.test.ts \
  packages/sdk/test/item-02/runtime-host-parity.test.ts \
  --maxWorkers=1 --fileParallelism=false
cargo test --locked --manifest-path crates/Cargo.toml -p prologue-host-contract --test protocol_v1 -- --test-threads=1
cargo test --locked --manifest-path crates/Cargo.toml -p prologue-storage --test secure_stage -- --test-threads=1
cargo test --locked --manifest-path crates/Cargo.toml -p tauri-plugin-prologue-host --test item_02_secure_stage -- --test-threads=1
cargo test --locked --manifest-path crates/Cargo.toml -p tauri-plugin-prologue-host --test plugin_contract secure_content_stage_capability_is_optional_and_closed -- --exact --test-threads=1
cargo test --locked --manifest-path crates/Cargo.toml -p tauri-plugin-prologue-host --test item_02_secure_stage legacy_secure_content_rows_without_publication_remain_active -- --exact --test-threads=1
PROLOGUE_RUN_REAL_HOST_SMOKE=1 cargo test --locked --manifest-path crates/Cargo.toml -p tauri-plugin-prologue-host --test item_02_macos_keychain secure_stage_publish_real_keychain -- --ignored --exact --test-threads=1
rustfmt --edition 2024 --config skip_children=true --check \
  crates/prologue-host-contract/src/lib.rs \
  crates/prologue-host-contract/tests/protocol_v1.rs \
  crates/prologue-storage/src/sqlite.rs \
  crates/prologue-storage/src/secure_content.rs \
  crates/prologue-storage/tests/secure_stage.rs \
  crates/prologue-host-tauri/build.rs \
  crates/prologue-host-tauri/src/lib.rs \
  crates/prologue-host-tauri/src/secure_content.rs \
  crates/prologue-host-tauri/tests/item_02_secure_stage.rs \
  crates/prologue-host-tauri/tests/item_02_macos_keychain.rs \
  crates/prologue-host-tauri/tests/plugin_contract.rs
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-02 --maxWorkers=1 --fileParallelism=false
cargo test --locked --manifest-path crates/Cargo.toml --workspace --all-targets -- --test-threads=1
test -z "$(rg -l 'COMMAND_NAMES\.len\(\), 61|CAPABILITY_COMMANDS\.len\(\), 18' crates --glob '!target/**')"
node node_modules/typescript/bin/tsc \
  --noEmit --pretty false --strict --noUncheckedIndexedAccess \
  --exactOptionalPropertyTypes --useUnknownInCatchVariables \
  --verbatimModuleSyntax --isolatedModules --noEmitOnError \
  --forceConsistentCasingInFileNames --skipLibCheck false \
  --target ES2024 --module NodeNext --moduleResolution NodeNext \
  --lib ES2024,DOM,DOM.Iterable --types node,vitest \
  packages/sdk/src/host/manifest.ts \
  packages/sdk/src/host/recovery-inspection.ts \
  packages/sdk/src/host/tauri/adapter.ts \
  packages/sdk/src/host/tauri/bridge.ts \
  packages/sdk/src/testing/memory-host.ts \
  packages/sdk/src/testing/fault-host.ts \
  packages/sdk/src/testing/item-02-contract-suite.ts \
  packages/sdk/test/item-02/secure-unpublished-stage.contract.test.ts \
  packages/sdk/test/item-02/secure-unpublished-stage-tauri.contract.test.ts \
  packages/sdk/test/item-02/mutation-recovery-inspection.contract.test.ts \
  packages/sdk/test/item-02/tauri-host-adapter.contract.test.ts \
  packages/sdk/test/item-02/memory-host.contract.test.ts \
  packages/sdk/test/item-02/memory-host.honesty.test.ts \
  packages/sdk/test/item-02/runtime-host-parity.test.ts \
  packages/sdk/test/item-02/fault-host.contract.test.ts \
  packages/sdk/test/item-02/handshake.test.ts \
  packages/sdk/test/item-02/runtime-handshake-request.test.ts
node scripts/check-architecture.mjs --verify-only
node scripts/check-write-owners.mjs
node scripts/generate-api-report.mjs --verify-baseline
node scripts/check-docs.mjs --verify-only
git diff --check -- docs/items/ITEM-02-runtime-host-storage/README.md docs/items/ITEM-02-runtime-host-storage/plan.md docs/items/ITEM-02-runtime-host-storage/contract.md docs/items/ITEM-02-runtime-host-storage/behavior.md docs/items/ITEM-02-runtime-host-storage/work-orders/WO-ITEM-02-015-B.md packages/sdk/src/host/manifest.ts packages/sdk/src/host/recovery-inspection.ts packages/sdk/src/host/tauri/adapter.ts packages/sdk/src/host/tauri/bridge.ts packages/sdk/src/testing/memory-host.ts packages/sdk/src/testing/fault-host.ts packages/sdk/src/testing/item-02-contract-suite.ts packages/sdk/test/fixtures/item-02/host-handshake-v1.json packages/sdk/test/fixtures/item-02/secure-unpublished-stage-v1.json packages/sdk/test/fixtures/item-02/mutation-recovery-inspection-v1.json packages/sdk/test/fixtures/item-02/crash-fences-v1.json packages/sdk/test/item-02/secure-unpublished-stage.contract.test.ts packages/sdk/test/item-02/secure-unpublished-stage-tauri.contract.test.ts packages/sdk/test/item-02/mutation-recovery-inspection.contract.test.ts packages/sdk/test/item-02/tauri-host-adapter.contract.test.ts packages/sdk/test/item-02/memory-host.contract.test.ts packages/sdk/test/item-02/memory-host.honesty.test.ts packages/sdk/test/item-02/runtime-host-parity.test.ts packages/sdk/test/item-02/fault-host.contract.test.ts packages/sdk/test/item-02/handshake.test.ts packages/sdk/test/item-02/runtime-handshake-request.test.ts crates/prologue-host-contract/src/lib.rs crates/prologue-host-contract/tests/protocol_v1.rs crates/prologue-host-contract/tests/fixtures/protocol-v1.bundle.json crates/prologue-storage/src/sqlite.rs crates/prologue-storage/src/secure_content.rs crates/prologue-storage/tests/secure_stage.rs crates/prologue-host-tauri/build.rs crates/prologue-host-tauri/src/lib.rs crates/prologue-host-tauri/src/secure_content.rs crates/prologue-host-tauri/permissions/secure-content-stage.toml crates/prologue-host-tauri/permissions/schemas/schema.json crates/prologue-host-tauri/permissions/autogenerated/reference.md crates/prologue-host-tauri/permissions/autogenerated/commands/secure_begin_stage_v1.toml crates/prologue-host-tauri/permissions/autogenerated/commands/secure_inspect_stage_v1.toml crates/prologue-host-tauri/permissions/autogenerated/commands/secure_list_unpublished_v1.toml crates/prologue-host-tauri/permissions/autogenerated/commands/secure_publish_v1.toml crates/prologue-host-tauri/tests/item_02_secure_stage.rs crates/prologue-host-tauri/tests/item_02_macos_keychain.rs crates/prologue-host-tauri/tests/plugin_contract.rs
```

所有命令`cwd=/Users/yijunwang/code/prologue`、expected exit`0`；focused/tsc/static timeout 240s，workspace Cargo 900s。macOS真实Keychain smoke另以`PROLOGUE_RUN_REAL_HOST_SMOKE=1`运行新test的ignored exact case，必须使用隔离service并在finally查无遗留；未运行时明确记为未完成，不能由synthetic替代。

DoD：total command `65`、capability-bound command `64`、capability `19`、default `16` exact；Tauri四方法真实可达；stage/publish execute与inspect response-loss/reopen/concurrency通过；existing DB upgrade与legacy no-row active通过；FaultHost before/after-receipt通过；旧write/authorize/destroy零漂移；JS/IPC/log/error无plaintext/key/ciphertext/path；真实Keychain exact case通过；fresh A级implementation review Blocker/P1=`0/0`。

## 8. 失败与恢复

begin response loss用原safe preimage inspect；committed返回原ref，absent不代表可在restart自动重放plaintext。publish response loss按原ref/preimage inspect；unknown不自动publish/destroy。half relation或corruption不修复、不删除，返回unknown/reconciliation给owner。rollback只回退本刀代码，不删除已写内容或改写历史schema。

## 9. 开工顺序

1. fresh Contract review已以Blocker/P1/P2=`0/0/0`通过，协调者已改为`ready/ready`。
2. 先写Storage publication/recovery与Rust tests，再command/ACL/registration，再TS manifest/adapter/companion。
3. 跑focused、strict/static与Rust gates；稳定后一次full workspace和真实Keychain smoke。
4. A级review通过并accepted checkpoint、02 writer退出后，同时关闭`WO-ITEM-27-013`的foreign SecureContent Host blocker并释放`WO-ITEM-03-029`的shared `sqlite.rs/lib.rs/plugin_contract.rs` baseline；两后继的其他前置、fresh review与owner blocker各自独立，不因此自动`ready/ready`。
