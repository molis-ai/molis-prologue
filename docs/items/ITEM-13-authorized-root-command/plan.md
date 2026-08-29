# ITEM-13 Authorized Root、File、Command 与 Script Host Plan

## 1. Outcome 与边界

在Native Host内交付authorized root、opaque path、bounded read/search、patch/atomic replace、file mutation queue、executable+argv与T-16 bounded Script Host port。X-03冻结：`packages/sdk/src/tool/adapters/builtin/**`唯一owner是ITEM-14；ITEM-13只拥有Host/application ports。X-08冻结：每个P0 file commit必须绑定同owner/session/root/proposal的before-mutation checkpoint，失败即零写。

覆盖 `H-01～H-06/H-09/H-11`、`T-04b/T-05/T-05b/T-11/T-16`、`M-07` native source boundary、`REL-04/REL-06`。不含shell string/eval、Git write/PR、public App file/process backdoor、browser/computer-use或builtin Tool wrapper。

Nexus capability disposition：`NXC-008 authorized-root-file-command-host = vendor/reshape boundary`；只保留 Host protocol、opaque ref、typed Command intent 与执行事实，排除 file browser/diff/command presentation、产品 Shell 和 DTO。WO-001对Adeptify的迁移分类是`适配复用`：行为方向可参考，ExactRef/grant authority/revoke/restart/closed codec全新设计，不复制源码。任何源码复制仍须先登记 `docs/items/ITEM-30-adeptify-compat-migration/migration/VENDOR.md`。

双基线必须分开：Nexus capability mine 继续固定 `409f9ff2efb1b8748aeff363757e4fcfd7c71271`，不因产品继续演进而漂移；Flyleaf 正在消费的 command Host 行为证据固定 Adeptify current source `02401953a1a0bcf0962a35b8ad7382fb6529e621`，只读取 `client-core/ts/sdk/host/tauri/index.ts`、`authorized_root_command_execution_commands.rs` 及其 `journal/process_runtime/registry_policy` 子模块、`authorized_root_command_supervisor.rs`。后者只补齐协议真相与 fixture，不授权复制实现。

## 2. Frozen prerequisites / decisions

| 前置 | Version/state | 使用 |
|---|---|---|
| CTR-ITEM-02-001/005 | 1 | Host protocol/capability/error/runtime identity |
| WO-ITEM-02-008-A | `ready / done / accepted`，docs-only，产品allowlist empty | 冻结four-command bridge/manifest/plugin registration、explicit-only root ACL，并把shared16（含`permissions/default.toml`）+semantic6 exact union22一次性委托给WO-001；WO-001 accepted后追加exact 3-file（`lib.rs`仅一行`mod root_guard;` + `root_guard.rs` + `item_13_root_guard.rs`）串行委托给WO-002；无第三topology WO、无source前置环 |
| CTR-ITEM-10-004/005 | 1 | Effect/fence/grant/unknown semantics |
| CTR-ITEM-12-002/005 | 002 accepted；005 candidate / WO-005 `incomplete/blocked` | ACT-002 只消费 accepted `fingerprintPolicyTarget` 与 path `PolicyTarget`，不lookup PolicyReceipt/lease/fence。ACT-003 只读 list/find/grep/read 同样不把 CTR-005 当 source/执行前置：Policy 走 accepted 12-008 `assert_active` + target fingerprint；`sandboxLeaseRef` 只要求 own-key + `ExactRef<"sandbox-lease">` kind；path 仍每次 `assert_path`。CTR-005 继续约束未来 write/process same-command executor，不是本只读切片 blocker |
| ITEM-02 file-read topology | `WO-ITEM-02-008-D` `ready/ready`（docs-only） | IDs 已冻：`file-read@1` + `file_list_v1`/`file_find_v1`/`file_grep_v1`/`file_read_text_v1` + `fileList`/`fileFind`/`fileGrep`/`fileReadText` + `prologue-host:file-read`，internal `createTauriFileReadPort`，与 accepted 27/9 pairwise disjoint。产品接线一次委托给 WO-ITEM-13-003。禁止发明第五 command，禁止把 file 写入 default16/root4/receipt3/relation4 |
| WO-ITEM-13-001 / CTR-ITEM-13-001 | `ready/done/accepted`；五门含真实selected/cancel Gate4均exit 0 | ACT-002消费process-private grant/path/revision/purpose/capability；不得反向改union22 |
| WO-ITEM-13-010 / CTR-ITEM-13-001 | `ready/done/accepted`；ACT-001 owner + descriptor-safe grammar correction；focused `15/15`、strict/docs/diff/status与fresh review全绿 | neutral Port-input parser是唯一owner，从`../../kernel/admin/exact-ref.js`复用accepted `validateExactRef`并把其Admin error收敛为`undefined`；移除旧Tauri `input.length` property get，合法Array Proxy的throwing `get` trap不被调用且input accepted；Tauri与后续MemoryHost/Mock只消费；public schema/error/authority/wire/output/state、bridge、Rust均不变 |
| CTR-ITEM-16-001/002/005/006 | 1 | before-mutation checkpoint binding、supported boundary |
| CTR-ITEM-24-010 | 1 | pre-write SecretScanDecisionReceipt；missing/stale/blocked => zero write |
| D-02/D-08/D-09 | SSOT | macOS P0、executable+argv、real enforcement；未confirmed不dispatchproduction Host |
| X-03/X-08 | resolved_design | builtin归14；checkpoint required |

## 3. 原子 Actions

| Action | 精确输入 | 唯一输出 / 完成条件 | 前置 CTR | BEH |
|---|---|---|---|---|
| ACT-ITEM-13-001 | accepted ExactRef/Host identity + WO-ITEM-02-008-A delegation | process-local root request/inspect/reauthorize/revoke TS+Rust lifecycle；native picker为authority；restart必须reauth；JS无absolute path | CTR-ITEM-02-001；CTR-ITEM-13-001 | BEH-ITEM-13-013～BEH-ITEM-13-018 |
| ACT-ITEM-13-002 | Host-private grant + path `PolicyTarget` + `fingerprintPolicyTarget` | execution-time canonicalize/symlink/sensitive/root guard；产品`lib.rs`一行`mod root_guard`；JS 无 path；无I/O/receipt/lease/fence lookup | CTR-ITEM-13-001/002；CTR-ITEM-12-001 | BEH-ITEM-13-002、BEH-ITEM-13-008 |
| ACT-ITEM-13-003 | guard + list/find/grep/read limits | bounded file read/search port；`WO-ITEM-13-003` `ready/ready`；stable cursor/`literal-utf8-v1`/bounded-text output，ResultResource 臂留后继 | CTR-ITEM-12-002；CTR-ITEM-12-003（`assert_active`）；WO-ITEM-02-008-D（IDs 已冻）。CTR-ITEM-12-005 已窄化，非本切片前置 | BEH-ITEM-13-002、BEH-ITEM-13-007、BEH-ITEM-13-008 |
| ACT-ITEM-13-004 | PatchProposal、Effect/fence、Policy/lease、required checkpoint、SecretScanDecisionReceipt | prepare/commit patch application port + atomic replace | CTR-ITEM-10-004；CTR-ITEM-10-005；CTR-ITEM-16-001；CTR-ITEM-16-002；CTR-ITEM-24-010 | BEH-ITEM-13-001～BEH-ITEM-13-006、BEH-ITEM-13-008 |
| ACT-ITEM-13-005 | canonical root/path、lease clock/journal | mutation queue；FIFO per path、cross-process lease/recovery | CTR-ITEM-02-005；CTR-ITEM-10-005 | BEH-ITEM-13-003～BEH-ITEM-13-006、BEH-ITEM-13-009 |
| ACT-ITEM-13-006 | `CommandSpec`、Effect/fence、Policy/lease、Host command registry fingerprint、frozen `HostSecretInjectionPlan` | process port；executable+argv/public env allowlist/timeout/tree kill/output bound；Host-only environment/credential-file injection；receipt 保留 binding fingerprint/status 与 observed/retained/returned byte truth、lossy UTF-8、journal/protocol状态 | CTR-ITEM-10-004；CTR-ITEM-12-005 | BEH-ITEM-13-001～BEH-ITEM-13-005、BEH-ITEM-13-007、BEH-ITEM-13-012 |
| ACT-ITEM-13-007 | `ScriptExecutionSpec`、allowlisted interpreter、source resource、declared outputs、frozen `HostSecretInjectionPlan` | bounded Script Host port；temp-file execution, no `-e`/eval/stdin code；secret 只进单 attempt Host environment/private credential file | CTR-ITEM-10-004；CTR-ITEM-12-005；CTR-ITEM-16-001 | BEH-ITEM-13-002～BEH-ITEM-13-005、BEH-ITEM-13-007、BEH-ITEM-13-012 |
| ACT-ITEM-13-008 | FX-ITEM-13-001～FX-ITEM-13-005、production ports | P0 写 `packages/sdk/src/testing/mock-authorized-root.ts`、`mock-command-host.ts`、`packages/sdk/test/item-13/p0/authorized-root.test.ts`、`command-script.test.ts`、`mock-tauri-parity.test.ts`、`crates/prologue-host-tauri/tests/item_13_authorized_root_command.rs`；P1 写 `packages/sdk/src/agent/ports/git-read-port.ts`、`symbol-index-port.ts`、`packages/sdk/test/item-13/p1/git-read-unavailable.test.ts`、`symbol-index-unavailable.test.ts`；禁止目录 glob | CTR-ITEM-13-001～CTR-ITEM-13-012 | BEH-ITEM-13-001～BEH-ITEM-13-010 |
| ACT-ITEM-13-009 | P0；Host identity/root/file guard + ITEM-04 opaque staging sink capability + FX-ITEM-13-006；`MIG-06` consumer link | OpaqueFileRef issuance/inspect/native direct-to-staging stream Port + Rust/TS protocol/conformance；ITEM-13不publish resource；提供 Pocket Museum MIG-06 native-source consumer evidence | CTR-ITEM-02-001、CTR-ITEM-02-002；CTR-ITEM-12-002、CTR-ITEM-12-005；CTR-ITEM-13-001、CTR-ITEM-13-002、CTR-ITEM-13-013 | BEH-ITEM-13-002、BEH-ITEM-13-005、BEH-ITEM-13-007、BEH-ITEM-13-008、BEH-ITEM-13-011 |

F-22 correction（`WO-ITEM-13-011` / CTR-ITEM-13-064）把已登记的 `file_commit_patch_v1` 安全收成 fail-closed gate。macOS 没有同时比较 destination identity、source identity 与 exact HOLD bytes 的 conditional replace，也没有 identity-conditional cleanup；因此既有 lookup 全过后固定返回 `PATCH_UNAVAILABLE`，且不进入 SWAP，不创建 temp、不写 target、不 rename/unlink/fsync，也不产生 success/unknown receipt。公共 command、payload、ACL 与错误表不变；后续若要恢复写能力，必须先有独立 accepted Contract 提供可证明的 CAS/owned-cleanup primitive。

## 4. 唯一 future file owner

| Action | write allowlist |
|---|---|
| 001 | WO-ITEM-02-008-A委托的exact union22：其第4.2节shared Host/plugin contract16（含`permissions/default.toml`） + `authorized-root-port.ts`、`tauri/authorized-root.ts`、`authorized_root.rs`、lifecycle fixture、TS focused test、既有`item_13_authorized_root_lifecycle.rs`（`[[test]] harness=false` main-thread custom runner）6；单一WO串行implementation，长期owner边界不外溢 |
| 002 | `done/accepted`；exact 3-file交付private `root_guard`、Policy后第二次no-follow physical revalidation与真实macOS guard tests；focused 26/26、workspace/20-7/scoped fmt/diff与fresh review全绿。长期`lib.rs` owner仍ITEM-02；writer已退出并把shared Host串行owner交给ITEM-12 WO-008 |
| 003 | WO-ITEM-13-003 + 008-D §4.3：`file-port.ts`、`file-port-input.ts`、`host/tauri/files.ts`、`files.rs`、`FX-ITEM-13-002`、focused TS/Rust，外加 008-D 点名的 shared Host 接线。禁止 `default.toml`、`PrologueHost` field、builtin、patch |
| 004 | `packages/sdk/src/agent/application/file-mutation-service.ts`、`crates/prologue-host-tauri/src/file_mutation.rs` |
| 005 | `crates/prologue-storage/src/file_mutation_queue.rs` |
| 006 | `packages/sdk/src/agent/ports/command-port.ts`、`packages/sdk/src/host/tauri/command.ts`、`crates/prologue-host-tauri/src/command.rs` |
| 007 | `packages/sdk/src/agent/ports/script-port.ts`、`packages/sdk/src/host/tauri/script.ts`、`crates/prologue-host-tauri/src/script.rs` |
| 008 | `packages/sdk/src/agent/ports/git-read-port.ts`、`symbol-index-port.ts`、`packages/sdk/src/testing/mock-authorized-root.ts`、`mock-command-host.ts`、`packages/sdk/test/item-13/**`、`crates/prologue-host-tauri/tests/**`（排除 WO-001 `item_13_authorized_root_lifecycle.rs` 与 WO-002 `item_13_root_guard.rs`） |
| 009 | `packages/sdk/src/host/ports/opaque-file-source.ts`、`packages/sdk/src/host/tauri/opaque-file-source.ts`、`crates/prologue-host-tauri/src/opaque_file_source.rs`、`packages/sdk/test/item-13/opaque-file-source.test.ts`、`crates/prologue-host-tauri/tests/item_13_opaque_file_source.rs` |

Hard deny write：`packages/sdk/src/tool/adapters/builtin/**`、public Tool facade、ITEM-10 ledger、ITEM-12 evaluator、ITEM-16 checkpoint实现、ITEM-24 secret scanner/decision owner、shared composition/barrels、共享文档、未登记vendor。ITEM-14只能消费ports，不得改本Item owner files。

ACT-001 canonical input parser的长期唯一source owner由WO-ITEM-13-010冻结为`packages/sdk/src/agent/ports/authorized-root-input.ts`。该owner必须用`import { validateExactRef } from "../../kernel/admin/exact-ref.js"`消费accepted Kernel validator，并在parser边界catch其Admin error后返回`undefined`。该correction有意把array grammar改为descriptor-only读取：own prototype/keys/data descriptors/canonical values均合法的Array Proxy即使`get` trap会throw也必须accepted且trap count=`0`；throwing `getPrototypeOf`/`ownKeys`/`getOwnPropertyDescriptor`与revoked Proxy仍返回`undefined`。这是input parser安全语义修正，不是“全部Tauri input behavior不变”的机械搬迁；public schema、稳定错误、authority、wire、output与state machine保持不变。

该correction的产品/test exact allowlist仅为该新文件、`packages/sdk/src/host/tauri/authorized-root.ts`与`packages/sdk/test/item-13/p0/authorized-root-input.test.ts`；`authorized-root-port.ts`继续只定义type/Port。Tauri source-owner oracle只禁止旧input-local `copyRequestInput`、`copyInspectInput`、`copyRevokeInput`入口及request/reauthorize/inspect/revoke四条旧调用，并要求四个neutral parser调用存在；不得用泛化字符串规则删除仍由authority、output或wire decoder消费的`readExact`、`readExactArray`、`copyRootRef`、`copyCapabilities`、`copyPurpose`、`copyGrant`、`copySelection`、`copySnapshot`、`copyRevocation`或wire/error helpers。任何MemoryHost或Mock若需要判断四个Port input是否合法，只能导入这四个neutral parser seam，不得复制Tauri或source-local grammar。

## 5. Fixtures

| ID | Path | 验收测试 |
|---|---|---|
| FX-ITEM-13-001 | `packages/sdk/test/fixtures/item-13/root-path-corpus.v1.json` | traversal/NUL/device/case/unicode/symlink-swap exact error；Host call count0 |
| FX-ITEM-13-002 | `packages/sdk/test/fixtures/item-13/file-tree.v1.bundle.json` | generated virtual-file bundle/CC0；list/find/grep/read stable order/fingerprint/limit/binary decisions；bundle member path exact |
| FX-ITEM-13-003 | `packages/sdk/test/fixtures/item-13/patch-checkpoint.v1.json` | valid/stale/overlap/checkpoint missing/mismatch/expired、secret scan missing/stale/blocked/fingerprint drift 与 file write count |
| FX-ITEM-13-004 | `packages/sdk/test/fixtures/item-13/command-script.v1.json` | typed Command intent/未知product DTO、argv/public env/tree kill/truncate；environment/credential-file requirement/binding/owner/revision/fence matrix 与 secret/path canary；Adeptify `02401953…` command receipt/error matrix reshaped；script MIME/size/interpreter/output/checkpoint矩阵；observed≥retained≥returned、truncate iff observed>retained、lossy UTF-8、input/registry fingerprint、replay/output-availability、journal locked/corrupt、protocol invalid 与 platform unsupported 全部 exact；无 raw path/secret/output 正文进入 event/error |
| FX-ITEM-13-005 | `packages/sdk/test/fixtures/item-13/crash-queue.v1.json` | replace/fence/receipt/queue lease kill windows；no duplicate write/process |
| FX-ITEM-13-006 | `packages/sdk/test/fixtures/item-13/opaque-file-source-stream.v1.json` | 128/512MiB、cap、replacement/revoke/device/sensitive/cancel/chunk-crash；JS/IPC zero-byte oracle |
| FX-ITEM-13-007 | `packages/sdk/test/fixtures/item-13/authorized-root-lifecycle.v1.json` | WO-001 closed 14 cases + 6 named mutants；request/cancel/replay/reauth/revoke/restart/Proxy-redaction逐字段消费 |
| FX-ITEM-13-049 | `packages/sdk/test/fixtures/item-13/execute-program-intent.v1.json` | 006 leftover Domain 已 done：execute-program 信封；shell extra 拒绝；不得占用 FX-003/005 |
| FX-ITEM-13-052 | `packages/sdk/test/fixtures/item-13/execute-program-host.v1.json` | 006 leftover Host fail-closed 已 done |
| FX-ITEM-13-053 | `packages/sdk/test/fixtures/item-13/execute-program-spawn.v1.json` | 006 leftover spawn：`true` spawnCount=1；unknown basename spawn=0 |
| FX-ITEM-13-050 | `packages/sdk/test/fixtures/item-13/script-execution-spec.v1.json` | 007 leftover 已 done：ScriptExecutionSpec 信封 Domain；`-e` extra 拒绝；不得占用 FX-003/004/005/049 |
| FX-ITEM-13-051 | `packages/sdk/test/fixtures/item-13/durable-file-mutation-queue.v1.json` | 005 leftover 已 done：durable unstarted FIFO reopen；不得占用 FX-003/005/008/009/010 |

No real path/secret; OS path由test temp root动态创建且evidence只存opaque ref/hash。Schema `item-13-fixture/1`。

## 6. Exact validation

`cwd=/Users/yijunwang/code/prologue`，expected exit `[0]`。

| ID | argv | Timeout | Proves | Evidence |
|---|---|---:|---|---|
| VAL-ITEM-13-001 | `pnpm --filter @prologue/sdk test -- item-13` | 180s | CTR-ITEM-13-001～CTR-ITEM-13-012；BEH-ITEM-13-001～BEH-ITEM-13-010、BEH-ITEM-13-012 | Git/CI test result |
| VAL-ITEM-13-002 | `cargo test -p prologue-host-tauri` | 300s | root/file/process/script/queue native behavior | Git/CI test result |
| VAL-ITEM-13-003 | `pnpm --filter @prologue/sdk test:integration -- tauri-authorized-root` | 300s | real macOS/symlink/checkpoint/kill boundaries | Git/CI test result |
| VAL-ITEM-13-004 | `pnpm --filter @prologue/sdk test:contract -- authorized-root-command` | 180s | TS/Rust/Mock port parity | Git/CI test result |
| VAL-ITEM-13-005 | `cargo test --locked -p prologue-host-tauri --test item_13_opaque_file_source -- --test-threads=1` | 1200s | CTR-ITEM-13-013；BEH-ITEM-13-011；native bounded stream/identity/cancel/crash/zero-JS-bytes | Git/CI test result |
| VAL-ITEM-13-006 | `node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-02/tauri-host-adapter.contract.test.ts packages/sdk/test/item-13/p0/authorized-root-lifecycle.test.ts` | 180s | WO-001 TS topology + lifecycle closed codec/state/fixture/mutants | Git/CI test result |
| VAL-ITEM-13-007 | `cargo test --locked --manifest-path crates/Cargo.toml --workspace --all-targets -- --test-threads=1` | 900s | WO-001 Rust protocol/plugin/ACL/lifecycle + accepted workspace regression；既有`item_13_authorized_root_lifecycle` `harness=false` runner只执行14 literal+6 mutation，native picker=0 | Git/CI test result |
| VAL-ITEM-13-008 | `cargo test --locked --manifest-path crates/Cargo.toml -p tauri-plugin-prologue-host --test item_13_root_guard -- --test-threads=1` | 180s | CTR-ITEM-13-002；BEH-ITEM-13-002/008；真实 macOS temp-root / symlink / rename-swap / device / sensitive；无 caseId fake | Git/CI test result |

WO-001 Gate4已按既有argv（`PROLOGUE_RUN_REAL_ROOT_PICKER_SMOKE=1` + `--test item_13_authorized_root_lifecycle real_macos_root_picker_smoke -- --ignored --nocapture --test-threads=1`）在同一`[[test]] harness=false` main-thread runner真实完成selected/cancel并exit 0。VAL-007仍不得弹UI；不得为picker新增测试文件或以mock替代真实picker。VAL-008的`item_13_root_guard.rs`是ACT-002独立owner。WO-002产品回归必须跑VAL-007、`cargo fmt --check`、VAL-ITEM-02-024（既有`plugin_contract` 20/7/default16）与exact3 diff-check；`#[path]`不能替代产品`lib.rs` compilation。

## 7. Failure / rollback / handoff

- Protocol/domain Action失败不发布capability；同Action TS/Rust golden/tests必须同提交，失败`revert_patch`。
- File commit：checkpoint/SecretScanDecisionReceipt/Policy/fence/target复验任一失败write=0；secret scan 必须绑定 exact proposal/content fingerprint、owner、policy version 且为仍有效的 allow decision。Atomic replace前crash保持旧；replace后receipt未知由original fingerprint+journal reconcile，禁止重写。
- Multi-file不宣称原子；每个path独立checkpoint/mutation receipt。Command/script dispatch不可code rollback；unknown→ITEM-10 reconcile。
- Script source 与 credential temp 文件是Host-private、per-attempt、read-only ephemeral；crash cleanup best effort，不把临时路径暴露。Declared output file按普通mutation逐个checkpoint；未声明output或network attempt由sandbox/hard deny阻止。
- 需要shell/eval、把checkpoint改为可选、public direct file/process、builtin adapter、new supported file kind、不同atomicity时必须`contract_review`。
- Handoff：Action diff、5 validation receipts、6 fixture digests、TS/Rust protocol golden、native negative/call counters、checkpoint linkage、Host-only secret injection canary scan、opaque-file direct staging/zero-JS-bytes proof、ITEM-14/04/20 port symbol list；未决项为空。

## 8. 退出门

JS无absolute path或secret value；每次I/O Host canonicalize+assert；P0只接受 typed `CommandIntent` 且无shell；Script no eval且source/outputs有界；secret 只由 Host 对 exact attempt 注入且不可读回/继承父环境；所有file commit checkpoint + secret-scan allow decision required；opaque local file可direct-to-staging流式读取且无JS/IPC bytes、无resource publish权；queue同path有序；builtin adapters仅ITEM-14；Mock不关闭真实Tauri gate。

## ACT-ITEM-13-012 — M3 Authorized Root command source

| Action | 输出 | 前置 / 后继 |
|---|---|---|
| `ACT-ITEM-13-012` | `CTR-ITEM-13-066` M3 command prepare source | 12-013 + 10-010 + 16-013 accepted → `ready/done/accepted`（Contract `ACCEPT 0/0/3`，implementation `ACCEPT 0/0/1`）→ 14-013 / 01-027 |

ITEM-13保留 M3 command prepare handle 的唯一owner。本页只包装 `compileExecuteProgramIntentV1`；不 spawn、不 file commit。共享Host注册仍归ITEM-01-027。builtin 仍归 14-013。
