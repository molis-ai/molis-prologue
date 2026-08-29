# ITEM-13 Authorized Root、File、Command 与 Script Host Behavior

| Behavior ID | 场景 | 验收测试 |
|---|---|---|
| BEH-ITEM-13-001 | valid root/Policy/lease/Effect/fence/checkpoint/secret-scan decision读改测 | 每touch Host reassert；patch atomic；command receipt 固定 input/registry fingerprint 与 observed≥retained≥returned byte truth；refs opaque且关联完整 |
| BEH-ITEM-13-002 | absolute/`..`/NUL/device/outside symlink/hard-deny executable/free-form或产品 Command DTO/`-e` script | file/process/script dispatch=0；stable policy/validation error；invalid patch不创建Effect |
| BEH-ITEM-13-003 | queued mutation cancel、command/script timeout/cancel；captured stream 超 cap 或含 invalid UTF-8 | queued item移除write=0；process tree终止；truncate/lossy 与三层 byte count 精确；known no-effect→failed，unknown→reconcile |
| BEH-ITEM-13-004 | repeated patch/execution key + same input；same key changed input | terminal原receipt/fingerprint不变；异input conflict；write/process count不增 |
| BEH-ITEM-13-005 | replace/fence/process/receipt kill windows；journal locked/corrupt 或 TS/Rust terminal frame 不合法 | replace前旧file；replace后按journal+fingerprint对账；locked 可重试但不 dispatch，corrupt/protocol invalid fail closed并对账；unknown不重写/重跑；checkpoint 或 secret-scan decision failure write=0 |
| BEH-ITEM-13-006 | same canonical path mutations并发、different path并发 | same path FIFO且后项复验fingerprint；different可并行；不宣称cross-file atomic |
| BEH-ITEM-13-007 | path/env/argv/output含secret | event/error/audit只opaque ref/basename/class/size/resource；absolute path/env/raw sensitive argv泄漏0 |
| BEH-ITEM-13-008 | Policy后target rename/symlink swap | execution canonicalization/assert拒绝；old PolicyReceipt不可绕过；actual I/O count=0 |
| BEH-ITEM-13-009 | queue holder crash/lease expiry | unstarted可reclaim；started无receipt→reconcile；后续queue可进展且无duplicate write |
| BEH-ITEM-13-010 | Git/LSP adapter未装配 | `CAPABILITY_UNAVAILABLE`；不fallback command/full-disk scan；process/read count=0 |
| BEH-ITEM-13-011 | Opaque native file source stream | 128MiB file、512MiB/Host cap越界、grant revoke、identity replacement、device/sensitive source、cancel与每chunk/receipt crash | Host只把bounded chunks直送opaque staging sink；JS/IPC bytes/path=0；越界/漂移在publish前拒绝；cancel/partial/unknown有receipt且不自动重读；ITEM-13从不publish resource |
| BEH-ITEM-13-012 | Skill/Plugin Host-only secret injection | matching frozen requirement + current Host binding + current Effect/Policy/grant/lease/fence；以及 missing/stale/wrong owner/kind/name/revision、env/argv literal secret、credential-file cleanup/crash | valid 时只由 Host 向单个 child attempt 注入，receipt 仅 fingerprint/status；SDK/Skill/Plugin/Tool/model value/path=0。invalid 时 process=0 且 stable setup/policy error；optional missing 不继承环境/空串；dispatch 后 unknown 只对账不自动再注入 |
| BEH-ITEM-13-020 | M3 command prepare source | leftover-pin authorized + capturing before_mutation checkpoint 后编译 execute-program；shell extra=`COMMAND_INTENT_INVALID`；handle 无 path/argv/env；不 spawn |

`prepare` leftover-pin 10-010 authorized handle 与 16-013 capturing `before_mutation` checkpoint 后编译 execute-program。shell extra → `COMMAND_INTENT_INVALID`。authorized/checkpoint leftover-pin 失败 → `ROOT_INPUT_INVALID`。same closed input digest 相等。handle 无 path/argv/env own-key。不 spawn、不写文件。handleDigest 不含 env，不是 Host spawn 证明。
| BEH-ITEM-13-013 | valid request / native select | explicit root ACL后打开一次native folder picker；Host保存process-private canonical path；JS只得ExactRef/safe display/purpose/canonical capability tuple/revision1 |
| BEH-ITEM-13-014 | native picker cancel / unavailable / denied | cancel是retained known no-op且row=0；unavailable/denied在publish前stable error；path/native cause/stack泄漏0。真实selected/cancel只走既有lifecycle `harness=false` main-thread runner的exact smoke过滤+opt-in；普通Cargo门不打开dialog |
| BEH-ITEM-13-015 | same key same/changed input | same fingerprint返回original outcome且picker/state call不增；changed fingerprint=`ROOT_IDEMPOTENCY_CONFLICT`、mutation=0 |
| BEH-ITEM-13-016 | inspect / same-process reauthorize / revoke | inspect只读；selected reauth same id revision+1、cancel保留old；revoke tombstone，old revision future use fail，same-key replay不增revision |
| BEH-ITEM-13-017 | Host process restart | old path/grant/idempotency不恢复；inspect=`host-restarted-or-unknown`；reauth必须native picker且成功后new random id revision1；无automatic reopen/replay |
| BEH-ITEM-13-018 | malformed closed input/wire、throwing structural Proxy trap、revoked Proxy、accessor/raw Rust error；以及 descriptor-safe canonical Array Proxy的throwing `get` trap | malformed/structural trap/revoked/accessor均fail closed，chooser/state=0；合法Array Proxy accepted且`get` trap count=0；不暴露absolute path/native handle/raw cause，返回bounded stable code |

### BEH-ITEM-13-019 leftover unique Memory Mock AuthorizedRoot

Given 合法 `chooser` 返回 `selected`，When `requestGrant` 闭集合法，Then 四 parser 被调用、mint `root:`+seq revision=1、grant 无绝对路径、chooser=1。

Given same idempotencyKey 且 purpose/capabilities 不变，When 第二次 `requestGrant`，Then 原 outcome replay 且 chooser=0。

Given same key 换 capabilities，When `requestGrant`，Then `ROOT_IDEMPOTENCY_CONFLICT` 且 chooser=0。

Given `revoke` 成功后 `inspect`，Then `reason="revoked"`。

Given `restart()` 后 `inspect` 旧 ref，Then `reason="host-restarted-or-unknown"`。

Given parser extra-key 或 chooser extra `path`，When 方法调用，Then 稳定 `ROOT_*` 且 mint=0。禁止 native picker。禁止声称 symlink/OS。

`WO-ITEM-13-006` leftover spawn 已交付：asserts + cwd `assert_path` 之后 `true` 真 spawn（`spawnCount=1`）。OS `sandbox-exec` / secret injection / tree-kill 仍 out of scope。

`WO-ITEM-13-007` leftover 已交付：Domain `compileScriptExecutionSpecV1` 只编译 script spec。Host temp-file / 14 script 仍 out of scope。

`WO-ITEM-13-005` leftover 已交付：durable unstarted FIFO 必须跨 `SqliteStore::open` 再开仍 queued。started / OS / wrapping 005-A 仍 out of scope。BEH-009 started reclaim 仍归后继。

WO-001 topology delegation behavior：同一implementation diff必须同时闭合semantic6与shared16（含`permissions/default.toml`，它是`prologue-host:default` exact16的唯一事实源，不得留在union外）；manifest/bridge/Rust protocol/plugin/ACL exact为20 commands / 7 capabilities，accepted existing16/6逐项不变，`prologue-host:default`仍exact16且新`prologue-host:authorized-root`必须consumer显式授予、只含root4。未显式授权时ACL在handler/chooser前拒绝且chooser/state=0；不得通过generic invoke、public export或第二registration owner补接。普通VAL-ITEM-13-007 / WO-001 Gate2只跑既有lifecycle文件的14 literal+6 mutation且native picker=0。rfd 0.17.2 macOS sync picker不得走Cargo `#[test]` worker；真实selected/cancel只由同一`item_13_authorized_root_lifecycle.rs`的`[[test]] harness=false` main-thread runner在exact smoke过滤参数与既有`PROLOGUE_RUN_REAL_ROOT_PICKER_SMOKE=1`同时满足时执行，可人工操作，不以mock替代、不新增文件、不跳过真实UI。

ACT-002 execution-time guard：每次 prepare/I/O 在同一 native command 内按 ITEM-12 canonical lexical（含 segments 总 UTF-8 `<=4096`）→ current grant/revision/purpose/capability → no-follow walk → component-wise root ancestor → sensitive/device → PolicyTarget fingerprint → pre-I/O 再读 grant/root identity并第二次 no-follow重走全部ancestor/leaf、比较exact physical facts。任一第二次 walk error 或 kind/dev/ino/size/mtime漂移固定`PATH_STALE`，file/process count=0。JS 无 path authority。Mock 不得声称真实 symlink/device/sandbox。产品 `lib.rs` 必须注册一行 private `mod root_guard`；`#[path]` 不能替代。该一行由 008-A 后继 3-file 委托、仅在 WO-001 `done/accepted` 后可写；不得改 commands/ACL/Cargo/`authorized_root.rs`/`plugin_contract.rs`，也不得宣称 Gate4 已完成。

ACT-003 bounded read/search：只读四方法走 008-D 已冻的 `file-read@1` 四 command。12-005 收成 lease own-key + PolicyReceipt `assert_active`（start target；list→`path/list`，find/grep→`path/search`，readText→`path/read`）+ 每次触及路径 `assert_path`（空 `relativeSegments` 表示授权根，不调用 `assert_path([])`）。list 单目录；find 只匹配 `safeRelativeDisplay` 的 `literal-utf8-v1` 子串；grep 同一 grammar 只匹配 UTF-8 内容，禁止 Adeptify 合并 search / regex。readText 只返回 inline bounded text；过大=`FILE_TOO_LARGE`，NUL/非 UTF-8=`PATH_UNSUPPORTED_TYPE`。cursor 绑定 query+root revision，错绑不得从头。error 无绝对路径。不实现 patch / cancel 第五命令 / ResultResource。

ACT-004-A prepare 信封 Domain：`compilePreparePatchIntentV1` 只编译闭集七键 + `replace-text-v1` + shape-only `OpaquePathRef`。合法冻结信封；非法一律 `PATCH_INVALID`。不调 Host、不 touch、不 persist proposal、不 lookup lease/checkpoint/secret-scan、不开放 `FilePort.preparePatch` / command Tool。`kind=directory`、非 `replace-text-v1`、NUL/越 1_048_576、`targetRef.rootRef` 与根 `rootRef` 不等、`grantRevision` 不等于 `rootRef.revision` 均 fail closed。shape-only `targetRef` 不是 path authority。不得把 13-004 / 12-005 / 10-003 整页标 ready。

ACT-004-B commit 信封 Domain：`compileCommitPatchIntentV1` 只编译闭集十一键 + shape-only 八枚 ExactRef。合法冻结信封；非法一律 `PATCH_INVALID`。`expectedProposalRevision` 必须等于 `proposalRef.revision`；`expectedTargetFingerprint` 只做 `sha256:` 原样绑定，不和其他字段比较。八枚 ref 只校验 kind，不 lookup lease 表 / checkpoint 行 / secret-scan receipt 体，不互比 owner。不调 Host、不 touch、不 persist proposal、不开放 `FilePort.commitPatch` / command Tool。`path` / `lease` / `prepare` extra-key 均 fail closed。shape-only ref 不是执行权。不得把 13-004 / 12-005 / 10-003 整页标 ready。

ACT-004-HOLD Host-private PatchProposal 表：`PatchProposalState` 只 persist 004-A 七键，inspect 不含 text，零写、无 touch。不是 `004-C`，不登记 command。restart 清空。不得把 13-004 / 12-005 / 10-003 整页标 ready。

ACT-004-NOTE Host HOLD inspect 九键 Domain：`validatePatchProposalSnapshotV1` 只编译 HOLD inspect 闭集，无 text。`status=held|revoked`。`textLength` 为 `0..1048576`。两枚 fingerprint 不得互比。004-A 七键对本刀非法。不是 `004-C`，不是 GRIP wrap。不得把 13-004 / 12-005 整页标 ready。

ACT-004-GRIP Host `assert_held` 四键 Domain：`validatePatchProposalHeldFactV1` 只编译 `{schemaVersion, snapshotVersion, ref, status}`，`status` 仅 `held`。NOTE 九键对本刀非法。不是 `004-C`。不得把 13-004 / 12-005 整页标 ready。

ACT-004-WALK Host PATH 五键 fact Domain：`validateWritePathFactV1` 只编译 `{schemaVersion, snapshotVersion, rootRef, kind, status}`，`snapshotVersion="write-path-v1"`，`kind` 仅 `file|absent-leaf`，`status` 仅 `asserted`。PATH 九键对本刀非法。不是 NOTE wrap，不是 `004-C`。不得把 13-004 / 12-005 整页标 ready。

ACT-004-SWAP Host-internal 内容写：`apply_held_text_atomically` 先 LOCK（capture+CAS），立刻 `stored_text`，立刻 Write `assert_path`，立刻同目录 tempfile+fsync+rename。成功磁盘 bytes 全等 proposal text。不是 `FilePort.commitPatch`，不是新 command，不是 `005-E`。不得把 13-004 / 12-005 / 16-001 整页标 ready。不是 `checkpointRef` ready。

F-22 correction（WO-ITEM-13-011）：已登记的 `file_commit_patch_v1` 保留 HOLD/lease/path/Policy/fence/Grant/secret-scan/checkpoint 的既有拒绝顺序；全部 lookup 合法时也固定 `PATCH_UNAVAILABLE`，不进入 `apply_held_text_atomically`。macOS `renameat`/`renameatx_np`、advisory lock 与 `fstatat→renameat/unlinkat` 都不能同时证明 exact HOLD bytes、条件式 destination replacement 与 owned cleanup，故不得以重复检查缩短窗口后宣称安全。该 gate 前后 target/temp 实际 file/process I/O count 均为 0：不 create/write/fsync/rename/unlink，不产生 `succeeded` 或 `unknown`；same-inode content tamper、final-check replacement 与 cleanup-check replacement 均保持 external bytes/entry 不变。BEH-ITEM-13-008 原语义不变，不把 private temp 改称非 I/O。

ACT-004-INK Host SWAP 五键 fact Domain：`validateHeldTextWriteFactV1` 只编译 `{schemaVersion, snapshotVersion, proposalRef, snapshotRef, status}`，`snapshotVersion="held-text-write-v1"`，`status` 仅 `written`。WALK 五键 / STAGE 八键对本刀非法。不是 SWAP wrap，不是 `004-C`。不得把 13-004 / 12-005 整页标 ready。

ACT-004-TIE Host STAGE 八键 fact Domain：`validateStagedPatchFactV1` 只编译 STAGE 成功八键，`snapshotVersion="staged-patch-v1"`，`status` 仅 `staged`。两枚 fingerprint 不得互比。INK 五键对本刀非法。不是 STAGE wrap，不是 `004-C`。不得把 13-004 / 12-005 整页标 ready。

ACT-004-LACE Host STAGE 输入四键 Domain：`validateStagedPatchInputV1` 只编译 `{schemaVersion, proposalRef, snapshotRef, idempotencyKey}`。TIE 八键 / MARK 四键对本刀非法。不是 STAGE wrap，不是 `004-C`。不得把 13-004 / 12-005 整页标 ready。

ACT-004-TREAD Host PATH 输入九键 Domain：`validateWritePathInputV1` 只编译 `{schemaVersion, rootRef, relativeSegments, targetFingerprint, leaseRef, mode, expectedCapabilityDigest, kind, idempotencyKey}`。`kind` 仅 `file|absent-leaf`。WALK 五键 / GATE 十键 / LACE 四键对本刀非法。不是 PATH wrap，不是 `004-C`。不得把 13-004 / 12-005 整页标 ready。

ACT-004-HATCH Host GATE 输入十键 Domain：`validateLeaseCaptureInputV1` 只编译 `{schemaVersion, checkpointId, rootRef, pathRef, relativeSegments, targetFingerprint, idempotencyKey, leaseRef, mode, expectedCapabilityDigest}`。TREAD 九键 / CAPTURE 七键对本刀非法。不是 GATE wrap，不是 `004-C`。不得把 13-004 / 12-005 / 16-001 整页标 ready。不是 `checkpointRef` ready。

ACT-004-BOLT Host SWAP 输入十二键 Domain：`validateHeldTextWriteInputV1` 只编译 SCAN 十一键 + `writeIdempotencyKey`。`writeIdempotencyKey` 为 Host safe-ASCII 且 ≠ SCAN `idempotencyKey`。INK 五键 / HATCH 十键 / BIND 十二键 / extra `queueRef` 对本刀非法。不是 SWAP wrap，不是 `004-C`。不得把 13-004 / 12-005 / 16-001 整页标 ready。不是 `checkpointRef` ready。

ACT-004-CLEAT Host SCAN 输入十一键 Domain：`validateHeldCaptureInputV1` 只编译 GATE 十键 + `proposalRef`。HATCH 十键 / BOLT 十二键 / BIND 十二键对本刀非法。不是 SCAN wrap，不是 LOCK wrap，不是 `004-C`。不得把 13-004 / 12-005 / 16-001 整页标 ready。

ACT-004-YAW Host NEXT 输入十二键 Domain：`validateHeldResultInputV1` 只编译 SCAN 十一键 + `resultIdempotencyKey`。`resultIdempotencyKey` 为 Host safe-ASCII。两把 key 允许相等。CLEAT 十一键 / BOLT 十二键 / BIND 十二键对本刀非法。不是 NEXT wrap，不是 `004-C`。不得把 13-004 / 12-005 / 16-001 整页标 ready。不是 `checkpointRef` ready。

ACT-004-SPAR Host HELD 输入十键 Domain：`validateHeldWritePathInputV1` 只编译 PATH 九键 + `proposalRef`。`kind` 仅 `file|absent-leaf`。TREAD 九键 / HATCH 十键 / CLEAT 十一键对本刀非法。不是 HELD wrap，不是 `004-C`。不得把 13-004 / 12-005 整页标 ready。

ACT-004-HOST file-write commands：`createTauriFileWritePort` 只暴露 `preparePatch`/`commitPatch`。未授 `prologue-host:file-write` → handler/touch=0。prepare：004-A 七键 → HOLD persist，目标 bytes 不变；只读 grant=`ROOT_GRANT_REQUIRED`；不 `assert_active`、不 SWAP。commit：同一 `file_commit_patch_v1` 内、第一次内容写之前按 CTR-ITEM-13-054 顺序 lookup。lease 缺/过期/撤销 → `SANDBOX_LEASE_*` 且 write=0。path stale/symlink/敏感前缀 → `PATH_*` 且 write=0。Policy/fence 失败 → `FILE_POLICY_DENIED`。Grant 无 Host 表 → `FILE_POLICY_DENIED`。secret-scan 调 shipped `lookup_allow_bound`（HOLD `stored_text` hash）；失败 → `SECRET_SCAN_REQUIRED`。`checkpointRef` 经 shipped `lookup_ready_by_checkpoint_id` 失败 → `CHECKPOINT_REQUIRED`。禁止把 `checkpointRef.id` 当 `snapshot_id` 调 `assert_ready(`。禁止二次 `assert_active`。F-22 correction 后 lookup 全过进入 CTR-ITEM-13-064 availability gate，固定 `PATCH_UNAVAILABLE`；不得调用 `apply_held_text_atomically`，target/temp file/process I/O count=0，且无 `writeCount`/success/unknown receipt。restart 清空 HOLD；旧 `proposalRef`=`PATCH_PROPOSAL_NOT_FOUND`。error/log 无绝对路径、text、secret。不得把 12-005 / 13-005 / 03-012 整页标 ready。不得开放 command Tool / live send。

ACT-004-GATE same-command lease 读触点：`capture_with_lease` 先 `assert_active` 再 `capture_from_path`。lease 失败则读盘=0。不是 `005-E`（有真实读）。零写。不得 atomic replace。不得把 13-004 / 12-005 整页标 ready。

ACT-004-STAGE next-content identity bind：`stage_proposal` 先 inspect HOLD 再 inspect 001-K。`baseFingerprint != bytesHash` 或 root 不等则 `PATCH_ASSERT_MISMATCH` 且 001-K 不加行。成功八键 `nextFingerprint=textHash`、`nextLogicalSize=textLength`、`status=staged`。零 apply、零写。不是 `004-C`。不得把 13-004 / 12-005 / 16-001 整页标 ready。

ACT-004-RESULT replace-text-v1 内存注入：crate-internal `stored_text` 后 001-K `apply` 下一份 snapshot。新 `bytesHash` 等于 proposal `textHash`。原 base snapshot 与磁盘 bytes 不变。CAS 失败不得读 text、不得 apply。不是 atomic replace，不是 `checkpointRef` ready。不得把 13-004 / 12-005 / 16-001 整页标 ready。

ACT-005-LOOK Host queue inspect 九键 Domain：`validateFileMutationQueueSnapshotV1` 只编译 005-A inspect 闭集。queued 的 `queuePosition` 为 `1..16384`；cancelled 为 `null`。两枚 fingerprint 不得互比。不是 MATCH wrap，不是 durable，不是 leftover 钉 `started`。不得占用 `FX-ITEM-13-005`。不得把 13-005 / 13-004 整页标 ready。

ACT-005-PEAK Host `assert_head` 四键 Domain：`validateFileMutationQueueHeadFactV1` 只编译 `{schemaVersion, queueVersion, ref, status}`，`status` 仅 `queued`。LOOK 九键对本刀非法。不是 MATCH wrap，不是 durable。不得占用 `FX-ITEM-13-005`。不得把 13-005 / 13-004 整页标 ready。

ACT-005-MARK Host MATCH 输入四键 Domain：`validateFileMutationQueueMatchInputV1` 只编译 `{schemaVersion, queueRef, proposalRef, idempotencyKey}`。PEAK 四键 / LOOK 九键 / MATCH 六键输出对本刀非法。不是 MATCH Host wrap，不是 durable。不得占用 `FX-ITEM-13-005`。不得把 13-005 / 13-004 整页标 ready。

ACT-005-DOCK Host MATCH 六键 fact Domain：`validateQueueProposalMatchFactV1` 只编译 `{schemaVersion, snapshotVersion, queueRef, proposalRef, baseFingerprint, status}`，`snapshotVersion="queue-proposal-match-v1"`，`status` 仅 `matched`。MARK 四键 / PEAK 四键对本刀非法。不是 MATCH wrap，不是 durable。不得占用 `FX-ITEM-13-005`。不得把 13-005 / 13-004 整页标 ready。

ACT-005-ENQ Host queue apply 六键 Domain：`validateFileMutationQueueApplyInputV1` 只编译 `{schemaVersion, rootRef, pathIdentityFingerprint, operationRef, expectedTargetFingerprint, idempotencyKey}`。两枚 fingerprint 不得互比。LOOK 九键 / PEAK 四键 / MARK 四键 / DOCK 六键对本刀非法。不是 005-A wrap，不是 durable。不得占用 `FX-ITEM-13-005`。不得把 13-005 / 13-004 整页标 ready。

ACT-005-FURL Host queue revoke 三键 Domain：`validateFileMutationQueueRevokeInputV1` 只编译 `{schemaVersion, ref, idempotencyKey}`。`ref.kind` 仅 `file-mutation-queue-item`，id 以 `qitem:` 开头，`revision` 仅 `1`。PEAK 四键 / LOOK 九键 / ENQ 六键 / MARK 四键对本刀非法。不是 005-A wrap，不是 durable。不得占用 `FX-ITEM-13-005`。不得把 13-005 / 13-004 整页标 ready。

ACT-005-SEEK Host queue inspect 输入两键 Domain：`validateFileMutationQueueInspectInputV1` 只编译 `{schemaVersion, ref}`。`ref.kind` 仅 `file-mutation-queue-item`，id 以 `qitem:` 开头，`revision` 仅 `1`。FURL 三键 / PEAK 四键 / LOOK 九键对本刀非法。不是 005-A wrap，不是 LOOK wrap，不是 durable。不得占用 `FX-ITEM-13-005`。不得把 13-005 / 13-004 整页标 ready。


ACT-004-PATH same-command Write 路径权威：`assert_write_path_with_lease` 先 `assert_active` 再 `assert_path(Write)`。`kind=file` 走 Existing；`kind=absent-leaf` 走 CreateLeaf 且不创建叶。lease 失败则 walk=0。只读 grant 失败。目标 bytes 不变。不是 `005-E`。不是 atomic replace。不是 GATE 读盘。不得把 13-004 / 12-005 整页标 ready。

ACT-004-PAIR Write 路径后再 CAPTURE：一次 `assert_active`，立刻 Write Existing `assert_path`，立刻 `capture_from_path`。只读 grant 在 capture 前失败且 001-K 不加行。零内容写。不得二次 `assert_active`。不得把 13-004 / 12-005 整页标 ready。

ACT-004-HELD held proposal 再 PATH：inspect HOLD 且 `held`，立刻调用 PATH。revoked → `PATCH_PROPOSAL_REVOKED` 且不 walk。零内容写。不是 STAGE。不得把 13-004 / 12-005 整页标 ready。

ACT-004-SCAN held 后再 PAIR：inspect HOLD 且 `held`，立刻调用 PAIR。revoked 不加 snapshot。零内容写。本文件不得二次 `assert_active`。不得把 13-004 / 12-005 整页标 ready。

ACT-004-LOCK capture 后再 STAGE：先 SCAN，立刻 `stage_proposal`。`baseFingerprint != bytesHash` 则 `PATCH_ASSERT_MISMATCH`，内容写=0。零内容写。不得二次 `assert_active`。不得把 13-004 / 12-005 整页标 ready。

ACT-004-NEXT capture 后再 RESULT：先 SCAN，立刻注入下一份 001-K snapshot。磁盘 bytes 不变。base 与 next 两行。不是 `checkpointRef` ready。不得把 13-004 / 12-005 / 16-001 整页标 ready。

ACT-005-MATCH queue head × held proposal：inspect queue 与 HOLD，`expectedTargetFingerprint == baseFingerprint`，调用 `assert_head`。零写。不是 durable。不是 `005-B`。不得把 13-005 / 13-004 整页标 ready。

ACT-005-BIND MATCH 然后再 LOCK：先 `assert_head_held_proposal`，立刻 `preflight_held_capture_then_stage`。非 head 不 capture。零内容写。不是 durable。不是 `005-B`。不得把 13-005 / 13-004 整页标 ready。

ACT-005-HEAVE MATCH 然后再 SWAP：先 `assert_head_held_proposal`，立刻 `apply_held_text_atomically`。非 head 不写盘。成功磁盘 bytes 全等 proposal text。不是 BIND wrap。不是 SEAL wrap。不是 `FilePort.commitPatch`。不是 durable。不是 `005-B`。不是 `005-E`。不得把 13-005 / 13-004 / 12-005 / 16-001 整页标 ready。不是 `checkpointRef` ready。

ACT-005-TOW Host HEAVE 输入十三键 Domain：`validateHeadHeldTextWriteInputV1` 只编译 SWAP 十二键 + `queueRef`。BOLT 十二键 / BIND 十二键 / SEAL 十三键对本刀非法。不是 HEAVE wrap，不是 durable。不得占用 `FX-ITEM-13-005`。不得把 13-005 / 13-004 整页标 ready。

ACT-005-BEND Host BIND 输入十二键 Domain：`validateHeadLockInputV1` 只编译 SCAN 十一键 + `queueRef`。CLEAT 十一键 / TOW 十三键 / BOLT 十二键对本刀非法。不是 BIND wrap，不是 durable。不得占用 `FX-ITEM-13-005`。不得把 13-005 / 13-004 整页标 ready。

ACT-005-MOOR Host SEAL 输入十三键 Domain：`validateHeadResultInputV1` 只编译 NEXT 十二键 + `queueRef`。`resultIdempotencyKey` 为 Host safe-ASCII。两把 key 允许相等。YAW 十二键 / TOW 十三键 / BEND 十二键对本刀非法。不是 SEAL wrap，不是 durable。不得占用 `FX-ITEM-13-005`。不得把 13-005 / 13-004 / 16-001 整页标 ready。不是 `checkpointRef` ready。

ACT-005-SEAL MATCH 然后再 NEXT：先 `assert_head_held_proposal`，立刻 `preflight_held_capture_then_result`。非 head 不 inject。零盘写。base 与 next 两行。不是 durable。不是 `checkpointRef` ready。不得把 13-005 / 13-004 / 16-001 整页标 ready。

ACT-005-A Host-private queue 表：`FileMutationQueueState` 只做 process-private apply/inspect/revoke + `assert_head`。同 `pathIdentityFingerprint` FIFO；不同 identity 可同时为 head。cancel 把 `queued` 推 `cancelled` 并退出 live FIFO，write=0。`restart()` 清空，旧 ref `QUEUE_ITEM_NOT_FOUND`，不得冒充 BEH-009 reclaim。不调 12 lease、不 lookup 004 Host、不 touch、不登记 command。shape-only identity 不是 path authority。不得把 13-005 / 13-004 / 12-005 / 10-003 整页标 ready。

ACT-001 neutral input owner correction：request/reauthorize/inspect/revoke均先调用ITEM-13四个pure parser；invalid无论发生在plain shape、own descriptor、array密度、ExactRef、surrogate、canonical tuple、idempotency或revision binding，均返回`undefined`且authority/bridge/Clock/storage/picker/secret/IPC/state调用数为0。Tauri四个operation还必须逐一证明该`undefined`映射为对应operation的stackless `ROOT_INPUT_INVALID`，每例`getAuthority/getBridge/transport=0`。新owner从`../../kernel/admin/exact-ref.js`导入accepted `validateExactRef`，catch其Admin error并同样返回`undefined`。MemoryHost/Mock只能在同一parse结果上应用自身error与lifecycle/capability precedence。

Array grammar有意移除旧Tauri的`input.length` property get，只从own `length`与index data descriptors读取。own prototype/keys/data descriptors/canonical values均合法的Array Proxy即使`get` trap会throw也必须accepted且trap count=`0`；throwing `getPrototypeOf`/`ownKeys`/`getOwnPropertyDescriptor`与revoked Proxy仍fail closed。Parser输出与caller aliases分离并deep-freeze，accessor不执行。该修正不声称全部Tauri input behavior不变；public schema/error/authority/wire/output/state保持不变。Tauri source oracle只移除三个旧input-local copy入口与四个operation旧调用，不得误删authority、output、wire decoder或其共享descriptor helpers。

## ScriptTool behavior (T-16)

- Valid：source resource fingerprint/MIME/size验证→private temp file→allowlisted interpreter exact fingerprint→`tempFile + argv`；stdout/stderr resource-bound，temp path不公开。
- Invalid source、unsupported interpreter、`-e/-c`、stdin code、dynamic path、timeout/output overflow在dispatch前或受控execution内产生精确error；不得切到shell。
- Script默认Effect=`unknown`、network denied。任何declared output少一个matching checkpoint，整次script dispatch=0；执行后发现undeclared mutation时receipt failed/reconcile并触发security audit，不能把改动当成功。
- Temp cleanup失败仅记录Host-private diagnostic ref；不能在public error泄漏path，也不能把workspace file删除作为cleanup补偿。

## Checkpoint and non-rollbackable rules

Checkpoint create/ready/scope/fingerprint验证是file mutation与declared-path command spawn前硬门；missing/stale/mismatch均无写/无spawn。本切片Host若尚无`ExactRef<"checkpoint">` ready生产者，mutation必须`CHECKPOINT_REQUIRED`且write/process=0，不得把001-K snapshot或SWAP内部capture id写成该键已核实。Checkpoint只保存声明写集合的pre-image，不回滚process/network等外部事实；因此Host还必须在运行时把process write boundary强制限制为同一集合。Command/script unknown属于不可回滚fact，由ITEM-10 reconcile。rename后file-commit回执丢失同属unknown：不重放写。

Command inspect/replay 只读 journal terminal fact：同一 operation 若 input 或 registry fingerprint 不同必须 conflict；`running|interrupted|unknown` 不能推导成功，也不能触发第二个 process。任何 Host/TS decoder 对 byte count、truncate、UTF-8 loss、timestamp、exit-code/status 或 operation identity 校验失败都返回 `COMMAND_PROTOCOL_INVALID`，不得把 malformed frame 投影成普通 command failure。

Secret scan 是另一个独立硬门：ITEM-13 只消费 ITEM-24 owner 的 exact decision receipt，不自行实现或缓存扫描器。Receipt 必须绑定当前 proposal/content fingerprint、Runtime-derived owner 与 policy version；missing、blocked、expired、stale 或 fingerprint drift 均在 dispatch fence 前拒绝且 write count=0。Warning 是否可继续由 ITEM-24 policy 归一为明确 allow/block decision，Host 不解释自由文本。

Secret injection 与 file secret scan 是两个不同边界：前者只在受权 child process attempt 内把 Host-held credential 映射为 allowlisted env 或 Host-private credential file；后者判断待写 workspace 内容是否可提交。任一能力不得复用另一方 receipt、缓存 secret value、暴露真实 path 或绕过 Effect/Policy/lease/fence。测试必须使用 canary 并扫描 stdout/stderr/event/error/audit/resource/Mock state 均无值或 path。

任何实现引入public filesystem/process API、builtin adapter、shell/eval、把checkpoint改为可选、JS path authority、automatic unknown replay或隐藏partial multi-file success，必须停止并进入`contract_review`。
