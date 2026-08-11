# ITEM-13 Authorized Root、File、Command 与 Script Host Plan

## 1. Outcome 与边界

在Native Host内交付authorized root、opaque path、bounded read/search、patch/atomic replace、file mutation queue、executable+argv与T-16 bounded Script Host port。X-03冻结：`packages/sdk/src/tool/adapters/builtin/**`唯一owner是ITEM-14；ITEM-13只拥有Host/application ports。X-08冻结：每个P0 file commit必须绑定同owner/session/root/proposal的before-mutation checkpoint，失败即零写。

覆盖 `H-01～H-06/H-09/H-11`、`T-04b/T-05/T-05b/T-11/T-16`、`M-07` native source boundary、`REL-04/REL-06`。不含shell string/eval、Git write/PR、public App file/process backdoor、browser/computer-use或builtin Tool wrapper。

Nexus capability disposition：`NXC-008 authorized-root-file-command-host = vendor/reshape boundary`；只保留 Host protocol、opaque ref、typed Command intent 与执行事实，排除 file browser/diff/command presentation、产品 Shell 和 DTO。任何源码复制仍须先登记 `docs/items/ITEM-30-adeptify-compat-migration/migration/VENDOR.md`。

双基线必须分开：Nexus capability mine 继续固定 `409f9ff2efb1b8748aeff363757e4fcfd7c71271`，不因产品继续演进而漂移；Flyleaf 正在消费的 command Host 行为证据固定 Adeptify current source `02401953a1a0bcf0962a35b8ad7382fb6529e621`，只读取 `client-core/ts/sdk/host/tauri/index.ts`、`authorized_root_command_execution_commands.rs` 及其 `journal/process_runtime/registry_policy` 子模块、`authorized_root_command_supervisor.rs`。后者只补齐协议真相与 fixture，不授权复制实现。

## 2. Frozen prerequisites / decisions

| 前置 | Version/state | 使用 |
|---|---|---|
| CTR-ITEM-02-001/005 | 1 | Host protocol/capability/error/runtime identity |
| CTR-ITEM-10-004/005 | 1 | Effect/fence/grant/unknown semantics |
| CTR-ITEM-12-002/005 | 1 | PolicyReceipt + Host lease/assert binding |
| CTR-ITEM-16-001/002/005/006 | 1 | before-mutation checkpoint binding、supported boundary |
| CTR-ITEM-24-010 | 1 | pre-write SecretScanDecisionReceipt；missing/stale/blocked => zero write |
| D-02/D-08/D-09 | SSOT | macOS P0、executable+argv、real enforcement；未confirmed不dispatchproduction Host |
| X-03/X-08 | resolved_design | builtin归14；checkpoint required |

## 3. 原子 Actions

| Action | 精确输入 | 唯一输出 / 完成条件 | 前置 CTR | BEH |
|---|---|---|---|---|
| ACT-ITEM-13-001 | Host protocol、Runtime identity、root purposes/capabilities | root request/reauthorize/revoke/inspect TS+Rust protocol；JS无absolute path | CTR-ITEM-02-001 | BEH-ITEM-13-001、BEH-ITEM-13-002、BEH-ITEM-13-005、BEH-ITEM-13-007 |
| ACT-ITEM-13-002 | root grant、opaque target、Policy target rules | execution-time canonicalize/symlink/sensitive/root guard | CTR-ITEM-12-005 | BEH-ITEM-13-002、BEH-ITEM-13-008 |
| ACT-ITEM-13-003 | guard + list/find/grep/read limits | bounded file read/search port；stable cursor/fingerprint/resource output | CTR-ITEM-12-002；CTR-ITEM-12-005 | BEH-ITEM-13-001～BEH-ITEM-13-003、BEH-ITEM-13-007、BEH-ITEM-13-008、BEH-ITEM-13-010 |
| ACT-ITEM-13-004 | PatchProposal、Effect/fence、Policy/lease、required checkpoint、SecretScanDecisionReceipt | prepare/commit patch application port + atomic replace | CTR-ITEM-10-004；CTR-ITEM-10-005；CTR-ITEM-16-001；CTR-ITEM-16-002；CTR-ITEM-24-010 | BEH-ITEM-13-001～BEH-ITEM-13-006、BEH-ITEM-13-008 |
| ACT-ITEM-13-005 | canonical root/path、lease clock/journal | mutation queue；FIFO per path、cross-process lease/recovery | CTR-ITEM-02-005；CTR-ITEM-10-005 | BEH-ITEM-13-003～BEH-ITEM-13-006、BEH-ITEM-13-009 |
| ACT-ITEM-13-006 | `CommandSpec`、Effect/fence、Policy/lease、Host command registry fingerprint、frozen `HostSecretInjectionPlan` | process port；executable+argv/public env allowlist/timeout/tree kill/output bound；Host-only environment/credential-file injection；receipt 保留 binding fingerprint/status 与 observed/retained/returned byte truth、lossy UTF-8、journal/protocol状态 | CTR-ITEM-10-004；CTR-ITEM-12-005 | BEH-ITEM-13-001～BEH-ITEM-13-005、BEH-ITEM-13-007、BEH-ITEM-13-012 |
| ACT-ITEM-13-007 | `ScriptExecutionSpec`、allowlisted interpreter、source resource、declared outputs、frozen `HostSecretInjectionPlan` | bounded Script Host port；temp-file execution, no `-e`/eval/stdin code；secret 只进单 attempt Host environment/private credential file | CTR-ITEM-10-004；CTR-ITEM-12-005；CTR-ITEM-16-001 | BEH-ITEM-13-002～BEH-ITEM-13-005、BEH-ITEM-13-007、BEH-ITEM-13-012 |
| ACT-ITEM-13-008 | FX-ITEM-13-001～FX-ITEM-13-005、production ports | P0 写 `packages/sdk/src/testing/mock-authorized-root.ts`、`mock-command-host.ts`、`packages/sdk/test/item-13/p0/authorized-root.test.ts`、`command-script.test.ts`、`mock-tauri-parity.test.ts`、`crates/prologue-host-tauri/tests/item_13_authorized_root_command.rs`；P1 写 `packages/sdk/src/agent/ports/git-read-port.ts`、`symbol-index-port.ts`、`packages/sdk/test/item-13/p1/git-read-unavailable.test.ts`、`symbol-index-unavailable.test.ts`；禁止目录 glob | CTR-ITEM-13-001～CTR-ITEM-13-012 | BEH-ITEM-13-001～BEH-ITEM-13-010 |
| ACT-ITEM-13-009 | P0；Host identity/root/file guard + ITEM-04 opaque staging sink capability + FX-ITEM-13-006；`MIG-06` consumer link | OpaqueFileRef issuance/inspect/native direct-to-staging stream Port + Rust/TS protocol/conformance；ITEM-13不publish resource；提供 Pocket Museum MIG-06 native-source consumer evidence | CTR-ITEM-02-001、CTR-ITEM-02-002；CTR-ITEM-12-002、CTR-ITEM-12-005；CTR-ITEM-13-001、CTR-ITEM-13-002、CTR-ITEM-13-013 | BEH-ITEM-13-002、BEH-ITEM-13-005、BEH-ITEM-13-007、BEH-ITEM-13-008、BEH-ITEM-13-011 |

## 4. 唯一 future file owner

| Action | write allowlist |
|---|---|
| 001 | `packages/sdk/src/agent/ports/authorized-root-port.ts`、`packages/sdk/src/host/tauri/authorized-root.ts`、`crates/prologue-host-tauri/src/authorized_root.rs` |
| 002 | `crates/prologue-host-tauri/src/root_guard.rs` |
| 003 | `packages/sdk/src/agent/ports/file-port.ts`、`packages/sdk/src/host/tauri/files.ts`、`crates/prologue-host-tauri/src/files.rs` |
| 004 | `packages/sdk/src/agent/application/file-mutation-service.ts`、`crates/prologue-host-tauri/src/file_mutation.rs` |
| 005 | `crates/prologue-storage/src/file_mutation_queue.rs` |
| 006 | `packages/sdk/src/agent/ports/command-port.ts`、`packages/sdk/src/host/tauri/command.ts`、`crates/prologue-host-tauri/src/command.rs` |
| 007 | `packages/sdk/src/agent/ports/script-port.ts`、`packages/sdk/src/host/tauri/script.ts`、`crates/prologue-host-tauri/src/script.rs` |
| 008 | `packages/sdk/src/agent/ports/git-read-port.ts`、`symbol-index-port.ts`、`packages/sdk/src/testing/mock-authorized-root.ts`、`mock-command-host.ts`、`packages/sdk/test/item-13/**`、`crates/prologue-host-tauri/tests/**` |
| 009 | `packages/sdk/src/host/ports/opaque-file-source.ts`、`packages/sdk/src/host/tauri/opaque-file-source.ts`、`crates/prologue-host-tauri/src/opaque_file_source.rs`、`packages/sdk/test/item-13/opaque-file-source.test.ts`、`crates/prologue-host-tauri/tests/item_13_opaque_file_source.rs` |

Hard deny write：`packages/sdk/src/tool/adapters/builtin/**`、public Tool facade、ITEM-10 ledger、ITEM-12 evaluator、ITEM-16 checkpoint实现、ITEM-24 secret scanner/decision owner、shared composition/barrels、共享文档、未登记vendor。ITEM-14只能消费ports，不得改本Item owner files。

## 5. Fixtures

| ID | Path | 验收测试 |
|---|---|---|
| FX-ITEM-13-001 | `packages/sdk/test/fixtures/item-13/root-path-corpus.v1.json` | traversal/NUL/device/case/unicode/symlink-swap exact error；Host call count0 |
| FX-ITEM-13-002 | `packages/sdk/test/fixtures/item-13/file-tree.v1.bundle.json` | generated virtual-file bundle/CC0；list/find/grep/read stable order/fingerprint/limit/binary decisions；bundle member path exact |
| FX-ITEM-13-003 | `packages/sdk/test/fixtures/item-13/patch-checkpoint.v1.json` | valid/stale/overlap/checkpoint missing/mismatch/expired、secret scan missing/stale/blocked/fingerprint drift 与 file write count |
| FX-ITEM-13-004 | `packages/sdk/test/fixtures/item-13/command-script.v1.json` | typed Command intent/未知product DTO、argv/public env/tree kill/truncate；environment/credential-file requirement/binding/owner/revision/fence matrix 与 secret/path canary；Adeptify `02401953…` command receipt/error matrix reshaped；script MIME/size/interpreter/output/checkpoint矩阵；observed≥retained≥returned、truncate iff observed>retained、lossy UTF-8、input/registry fingerprint、replay/output-availability、journal locked/corrupt、protocol invalid 与 platform unsupported 全部 exact；无 raw path/secret/output 正文进入 event/error |
| FX-ITEM-13-005 | `packages/sdk/test/fixtures/item-13/crash-queue.v1.json` | replace/fence/receipt/queue lease kill windows；no duplicate write/process |
| FX-ITEM-13-006 | `packages/sdk/test/fixtures/item-13/opaque-file-source-stream.v1.json` | 128/512MiB、cap、replacement/revoke/device/sensitive/cancel/chunk-crash；JS/IPC zero-byte oracle |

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

## 7. Failure / rollback / handoff

- Protocol/domain Action失败不发布capability；同Action TS/Rust golden/tests必须同提交，失败`revert_patch`。
- File commit：checkpoint/SecretScanDecisionReceipt/Policy/fence/target复验任一失败write=0；secret scan 必须绑定 exact proposal/content fingerprint、owner、policy version 且为仍有效的 allow decision。Atomic replace前crash保持旧；replace后receipt未知由original fingerprint+journal reconcile，禁止重写。
- Multi-file不宣称原子；每个path独立checkpoint/mutation receipt。Command/script dispatch不可code rollback；unknown→ITEM-10 reconcile。
- Script source 与 credential temp 文件是Host-private、per-attempt、read-only ephemeral；crash cleanup best effort，不把临时路径暴露。Declared output file按普通mutation逐个checkpoint；未声明output或network attempt由sandbox/hard deny阻止。
- 需要shell/eval、把checkpoint改为可选、public direct file/process、builtin adapter、new supported file kind、不同atomicity时必须`contract_review`。
- Handoff：Action diff、5 validation receipts、6 fixture digests、TS/Rust protocol golden、native negative/call counters、checkpoint linkage、Host-only secret injection canary scan、opaque-file direct staging/zero-JS-bytes proof、ITEM-14/04/20 port symbol list；未决项为空。

## 8. 退出门

JS无absolute path或secret value；每次I/O Host canonicalize+assert；P0只接受 typed `CommandIntent` 且无shell；Script no eval且source/outputs有界；secret 只由 Host 对 exact attempt 注入且不可读回/继承父环境；所有file commit checkpoint + secret-scan allow decision required；opaque local file可direct-to-staging流式读取且无JS/IPC bytes、无resource publish权；queue同path有序；builtin adapters仅ITEM-14；Mock不关闭真实Tauri gate。
