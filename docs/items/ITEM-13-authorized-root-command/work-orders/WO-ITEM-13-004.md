# WO-ITEM-13-004 — Host file-write prepare/commit

> 本文件是 ACT-ITEM-13-004 的唯一父页与本切片开工入口。交付 02-027 已冻的两 typed Host command：prepare 零写 persist，commit 在同一 native command 内 fail-closed lookup 后走已验收 SWAP。**不得**再拆 `004-*` 字母微 WO。历史 Domain / crate-internal 半边保持 accepted。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-13` / `ACT-ITEM-13-004` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | leftover commit `lookup_allow_bound` + HOLD hash；matching writeCount=1；mismatch=`SECRET_SCAN_REQUIRED`；focused 12/12；ARCHITECTURE_VALID；无 `004-*`；未改 49/16 / SWAP 函数体 |
| 优先级 / Milestone | `P0` / `M3` |
| Contract / Behavior | CTR-ITEM-13-004 / CTR-ITEM-13-054；BEH-ITEM-13-001～008 的写切片 + 本页 ACT-004-HOST |
| 前置 | `13-001`/`002`/`003`/`010` `done`；`02-027` 登记 `done`（IDs 冻，产品 empty）；`12-005-D` lease 表+接线 `done`；`004-HOLD`/`GATE`/`PATH`/`PAIR`/`SCAN`/`LOCK`/`SWAP` accepted |
| 迁移分类 | `适配复用` Adeptify `write_text`（同一 command 内 assert 后 replace）+ 已验收 SWAP。禁止复制 Adeptify 源码。禁止把 prepare/commit 合成一 command |

## 0. Leftover / blocker

字母 Domain 与 crate-internal 半边（A/B/HOLD/GATE/PATH/PAIR/SCAN/LOCK/SWAP 及 NOTE…SPAR）均为 **accepted**。本页领取 **Host command 产品**。外国 Grant mint / 24-009 写闸体 / 16-001 `checkpointRef` ready / 13-005 durable queue **不必** `done` 才能本页 `ready/ready`：commit 对 004-B 键做 Host-known lookup，生产者不存在或不核实则 write=0。

| Blocker | 本切片 | 状态 |
|---|---|---|
| `BLOCK-13-004-01` prepare Domain | 004-A | **closed** |
| `BLOCK-13-004-02` same-command assert+touch | 消费已有 `SandboxLeaseState.assert_active` + `assert_path` + SWAP。禁止 `005-E`。禁止把 12-005 整页标 ready | **closed（本页产品）** |
| `BLOCK-13-004-03` 16-001 `checkpointRef` ready | 键保留。本 leftover 调用 shipped `lookup_ready_by_checkpoint_id`；失败投影 `CHECKPOINT_REQUIRED`。禁止 `assert_ready(` | **closed（本 leftover）** |
| `BLOCK-13-004-04` 24-009 写闸 | 表半边 closed。unbound lookup + writeCount=1 closed。本 leftover 调 `lookup_allow_bound` + HOLD hash | **closed（本 leftover）** |
| `BLOCK-13-004-05` Grant / Effect 产品 | Grant lookup 已真查。本 leftover 种 consumed grant 后公共 commit writeCount=1 | **closed（本 leftover）** |
| `BLOCK-13-004-06` durable queue | 13-005 后继。禁止 `FileMutationQueueState` / HEAVE / 冻 queue 表 | **open / 非本页** |
| `BLOCK-13-004-07` file-write topology | 02-027 字面量。本页登记两 command 后本 diff 内 42→**44** / 13→**14**。accepted 数字在本页 accepted 前仍写 42/13 | **本页产品半边** |
| `BLOCK-13-004-08` public commit / 内容写 | commit handler 必须调用 `apply_held_text_atomically`。禁止重写 tempfile/rename。禁止第三 command | **本页产品** |
| `BLOCK-13-004-09` persist / hunk | HOLD persist closed。P0 grammar 仍只 `replace-text-v1`。hunk 后继 | **persist closed；hunk 后继** |

历史：`004-C` / `005-E` / leftover-pin 微 WO **禁止再开**。SWAP 不是 `FilePort.commitPatch`；本页才是。12-005 leftover：下一产品即本页 same-command `assert_active` 后 atomic replace。不得开放 live network send。不得改 default16 / root4 / file-read4。

### 2026-08-23 leftover 核对（14-006 leftover run-command 之后；不冻）

`createRunCommandBuiltin` 与 Host spawn 已交付。本轮再核 public commit：

- **不能冻本页再开 leftover ready。** wrapping `commitPatch` 再当产品过薄。secret-scan / checkpoint 仍 fail-closed（外国 24-009 / 16-001）。`writeCount` 仍不得靠本页发明 mint。
- hunk grammar 仍后继。禁止 `004-*` 字母页。
- 不得把 12-005 / 16-001 / 24-009 / 03-010 整页标 ready。

### 2026-08-23 leftover 核对（03-010 leftover settle 之后；不冻）

16-001 leftover Host `inspect`/`assert_ready` 已 `ready/done`。Grant lookup 已真调 `lookup_for_file_write`。本轮再核 checkpoint leftover remaining unique：

- **不能冻。** `assert_ready` 按 `snapshot_id`（`kind=checkpoint-snapshot`）查表；004-B 闭集只有 `checkpointRef`（`kind=checkpoint`）。CTR-ITEM-16-042 禁止按 Domain checkpoint ref 扫表 / list。把 `checkpointRef.id` 当 `snapshot_id` 仍禁止（本页「禁止 001-K `assert_ready` 冒充」）。lookup-by-checkpointId 是 16-001/16-002 leftover，不是本页 unique。
- 公共 commit 顺序 Grant → secret-scan → checkpoint。secret-scan 仍恒 `SECRET_SCAN_REQUIRED`（外国 24-009 Host-known 表），checkpoint lookup 在公共路径不可达。unique 不能独立观察。
- wrapping `commitPatch` / wrapping `assert_ready` 过薄。禁止 `004-*` 字母页。不得发明 ITEM-02 secret-scan command。不得把 12-005 / 16-001 / 16-002 / 24-009 整页标 ready。

### 2026-08-23 leftover 核对（16-001 leftover checkpointId lookup 设计冻结之后；等 producer）

16-001 leftover remaining unique 已冻 `lookup_ready_by_checkpoint_id`（CTR-ITEM-16-043）。本页剩余 unique 是 **commit 调该 shipped 函数**，secret-scan 仍 fail-closed 诚实 out of scope。**等 16-001 leftover 产品 accepted 后再冻本页 leftover ready。** 禁止 `004-*`。不得把 16-001 / 24-009 / 12-005 整页标 ready。

### 2026-08-23 leftover 核对（公共 SWAP writeCount=1 之后；不冻）

公共 `file_commit_patch_v1` `writeCount=1` 已交付。本轮再核 fingerprint-vs-HOLD：

- **不能冻。** wrapping writeCount=1 当 fingerprint leftover **过薄**。Host 表 apply/lookup_allow 无 fingerprint；mismatch 不可观察。unique 在 24-009 leftover remaining unique（存/匹配指纹），不是本页再调一次 unbound `lookup_allow`。
- warn override / 生产 plant command / hunk grammar **诚实 out of scope**。禁止 `004-*`。
- 不得把 12-005 / 24-009 / 03-010 整页标 ready。

### leftover（004 剩余 unique：commit `lookup_allow_bound` + HOLD hash）

24-009 leftover `lookup_allow_bound` 已 `ready/done`。wrapping writeCount=1 / wrapping unbound `lookup_allow` **过薄**。剩余 13-owned unique 是 **commit 读 HOLD `stored_text` 并调用 shipped `lookup_allow_bound`**。warn override / 生产 plant / hunk **诚实 out of scope**。禁止 `004-*`。不得占用 `FX-ITEM-13-003` / `005` / `008` / `009` / `049` / `052` / `054` / `055` / `056`。不得把 24-009 / 12-005 整页标 ready。

**本轮领取：**

```text
lookup_secret_scan_allow(state, authority, decisionId, revision, nowMs,
  contentFingerprint, targetFingerprint, rulesetFingerprint)
contentFingerprint = sha256_digest(HOLD stored_text UTF-8)
targetFingerprint = expectedTargetFingerprint
rulesetFingerprint = sha256_digest("secret-scan-ruleset.v1")
→ secret_scans.lookup_allow_bound(...)
→ Ok(_) → 继续 checkpoint lookup
→ Err(_) → SECRET_SCAN_REQUIRED，writeCount=0，SWAP=0
```

- SOURCE 必须含 `lookup_allow_bound` 与 `stored_text`。禁止发明 secret-scan command。
- 禁止改 lookup 顺序、49/16、`default.toml`、SWAP 函数体、`lookup_allow` 函数体。
- 六键无指纹 allow 行对 bound lookup fail-closed。
- 禁止 `Date`。error 无绝对路径、无 content 原文。

**CTR-ITEM-13-063。** fixture `FX-ITEM-13-057`。FX-048 / 054 / 055 / 056 必须仍绿。

允许修改：

```text
crates/prologue-host-tauri/src/file_write.rs
crates/prologue-host-tauri/src/lib.rs
crates/prologue-host-tauri/tests/item_13_file_write.rs
packages/sdk/test/fixtures/item-13/file-write-secret-scan-bound.v1.json
docs/items/ITEM-13-authorized-root-command/work-orders/WO-ITEM-13-004.md
docs/items/ITEM-13-authorized-root-command/contract.md
docs/items/ITEM-13-authorized-root-command/behavior.md
docs/items/ITEM-13-authorized-root-command/README.md
```

`lib.rs` 只许 `test_lookup_secret_scan_allow` 增 fingerprint 参数。禁止改 `COMMAND_NAMES`、`default.toml`、SWAP 函数体。禁止 `004-*`。数字字面不得下划线。

### leftover 验收

`file-write-secret-scan-bound.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-13-057",contractVersion:1,cases:[...]}`。至少：

| id | expected |
|---|---|
| `legal-commit-bound` | 九键 matching HOLD 后公共 commit `writeCount=1` |
| `mismatch-commit` | 九键错 contentFingerprint → `SECRET_SCAN_REQUIRED`，writeCount 不得为 1 |

另证：SOURCE 含 `lookup_allow_bound`；`lookup_secret_scan_allow(` 仍在 Grant 之后、checkpoint 之前；不含 `sandbox-exec` / `Date`；`COMMAND_NAMES.len()==49`。FX-055 / 056 仍绿。

```bash
cargo test --locked --manifest-path crates/Cargo.toml -p tauri-plugin-prologue-host --test item_13_file_write -- --test-threads=1
node scripts/check-architecture.mjs --verify-only
```

DoD：上列门 0；无新 command；不改 SWAP 函数体；12-005 / 24-009 页首未改成整页 ready；无 `004-*`。

### 2026-08-23 leftover 核对（HOLD hash bind 产品之后；不冻）

leftover `lookup_allow_bound` + HOLD hash 已交付。本轮再核 warn / plant / hunk：

- wrapping HOLD hash 当 warn override **过薄**。009-A/B 不产出 `warn`。Grant mint 仍开。
- wrapping 九键 plant 当生产 plant command **过薄**。ITEM-02 无 secret-scan command。
- hunk grammar 仍后继。P0 仍只 `replace-text-v1`。
- **不能冻本页再开 leftover ready。** 禁止 `004-*`。不得把 12-005 / 24-009 整页标 ready。

### 2026-08-23 leftover 核对（03-010 leftover structuredOutput.finalize 产品之后；不冻）

03-010 leftover `structuredOutput.finalize` 已交付。本轮再核 warn / plant / hunk：

- wrapping leftover-pin finalize 当 warn override **过薄**。009-A/B 不产出 `warn`。
- wrapping leftover-pin HOLD hash 当生产 plant command **过薄**。ITEM-02 无 secret-scan command。
- wrapping leftover-pin SWAP 当 hunk grammar **过薄**。P0 仍只 `replace-text-v1`。
- **KEEP_BLOCKED。** 禁止 `004-*`。不得把 12-005 / 24-009 / 03-010 整页标 ready。

### leftover（004 已关闭 unique：公共 commit writeCount=1 SWAP）

Grant / secret-scan / checkpoint lookup 均已接线 shipped 表。wrapping 再调一次 lookup **过薄**。剩余 13-owned unique 是 **公共 `file_commit_patch_v1` 在种下 consumed Grant + allow 行 + ready checkpoint 后走已验收 SWAP，`writeCount=1`**。fingerprint-vs-HOLD / warn override / 生产 plant command **诚实 out of scope**。禁止 `004-*`。不得占用 `FX-ITEM-13-003` / `005` / `008` / `009` / `049` / `052` / `054` / `055`。

**本轮领取：**

```text
preparePatch → HOLD
plant: consumed authorization grant + secret_scans.apply(allow) + checkpoints.apply(ready)
mint: lease + policy receipt + fence
file_commit_patch_v1
→ Grant lookup Ok → lookup_allow Ok → lookup_ready_by_checkpoint_id Ok
→ apply_held_text_atomically
→ FileCommitReceiptV1 classification=succeeded writeCount=1
→ 目标 bytes 全等 HOLD stored_text
```

- 测试必须 invoke 已登记 `file_commit_patch_v1`。禁止跳过 handler 直接调 SWAP。
- 缺任一种植 → writeCount 不得为 1。
- 不得改 lookup 顺序、49/16、`default.toml`、SWAP 函数体。
- 禁止 `Date`。error 无绝对路径。

**CTR-ITEM-13-062。** fixture `FX-ITEM-13-056`。FX-048 / 054 / 055 必须仍绿。

**本轮领取：**

```text
lookup_secret_scan_allow(state, secret_scan_authority, decisionId, revision, nowMs)
→ secret_scans.lookup_allow(authority, decisionId, revision, nowMs)
→ Ok(_) → 继续 checkpoint lookup
→ Err(_) → SECRET_SCAN_REQUIRED，writeCount=0，SWAP=0
```

- SOURCE 必须含 `lookup_allow`；不得发明 secret-scan command。
- `nowMs` leftover 钉 Host `wall_ms`。禁止 `Date`。
- 不得改 lookup 顺序（Grant → secret-scan → checkpoint）。
- 不得改 49/16、`default.toml`、SWAP 函数体。

**CTR-ITEM-13-061。** fixture `FX-ITEM-13-055`。FX-048 / FX-054 必须仍绿。

### leftover（004 剩余 unique：消费 16-001 checkpointId 点查）

16-001 leftover `lookup_ready_by_checkpoint_id` 已 `ready/done`。上一轮把 wrapping `assert_ready` 当本页 leftover **过薄**是对的：004-B 没有 `snapshot_id`。本轮 **Contract/owner 纠偏**：producer 已关；剩余 13-owned unique 是 **`lookup_checkpoint_ready` 调用 shipped `lookup_ready_by_checkpoint_id`**。secret-scan / Grant mint / writeCount=1 **诚实 out of scope**。禁止 `004-*`。不得占用 `FX-ITEM-13-003` / `005` / `008` / `009` / `049` / `052`。

**本轮领取：**

```text
lookup_checkpoint_ready(state, checkpoint_authority, checkpointRef.id)
→ checkpoints.lookup_ready_by_checkpoint_id(authority, checkpointId)
→ Ok(_) → 继续（secret-scan 仍可 SECRET_SCAN_REQUIRED）
→ Err(_) → CHECKPOINT_REQUIRED，writeCount=0，SWAP=0
```

- 不得把 `checkpointRef.id` 当 `snapshot_id` 调 `assert_ready(`。
- SOURCE 必须含 `lookup_ready_by_checkpoint_id`；不得含 `assert_ready(`。
- `checkpointRef.revision` leftover 钉忽略（Host 表无 Domain revision）。
- 不得改 lookup 顺序（Grant → secret-scan → checkpoint）。
- 不得改 49/16、`default.toml`、SWAP 函数体。

**CTR-ITEM-13-060。** fixture `FX-ITEM-13-054`。已验收 `FX-ITEM-13-048` 必须仍绿。

允许修改：

```text
crates/prologue-host-tauri/src/file_write.rs
crates/prologue-host-tauri/src/lib.rs
crates/prologue-host-tauri/tests/item_13_file_write.rs
packages/sdk/test/fixtures/item-13/file-write-checkpoint-lookup.v1.json
docs/items/ITEM-13-authorized-root-command/work-orders/WO-ITEM-13-004.md
docs/items/ITEM-13-authorized-root-command/contract.md
docs/items/ITEM-13-authorized-root-command/behavior.md
docs/items/ITEM-13-authorized-root-command/README.md
```

`lib.rs` 只许 `#[cfg(test)]` helper。禁止改 SWAP/CAPTURE/001-K 四函数体。禁止 `004-*`。

验收：

```bash
cargo test --locked --manifest-path crates/Cargo.toml -p tauri-plugin-prologue-host --test item_13_file_write --test item_16_checkpoint_lookup -- --test-threads=1
node scripts/check-architecture.mjs --verify-only
```

正向：CAPTURE 后 crate-internal lookup Ok。负向：缺行 → `CHECKPOINT_REQUIRED`。回归：公共 commit 在 secret-scan 仍 `SECRET_SCAN_REQUIRED`；SOURCE `apply_held_text_atomically(` 恰好 1 次且在三 lookup 之后。

## 1. 功能与目标

用户在已授权 workspace root 上：`preparePatch` 把 `replace-text-v1` 提案打入 process-private HOLD（目标 bytes **不变**）；`commitPatch` 在同一 native command、第一次内容写之前完成 fail-closed lookup，再走 SWAP（LOCK-then-atomic-replace）。缺 ACL、lease 过期/撤销、path stale、外国 ref 无法核实 → write=0、稳定机器码、无路径泄漏。

明确非目标：command Tool；OS `sandbox-exec` / `prologue-sandbox`；live send；Grant mint 表；durable 13-005 queue；public `@prologue/sdk` / `host/tauri.ts` / Tool export；`PrologueHost` field；第五/第六 Host command；hunk grammar；把 prepare/commit 合成一 command。

## 2. 必要背景与系统边界

02-027 已冻（照抄，禁止发明）：

| 项 | 字面量 |
|---|---|
| capability | `file-write@1` |
| commands | `plugin:prologue-host\|file_prepare_patch_v1` / `plugin:prologue-host\|file_commit_patch_v1` |
| methods | `filePreparePatch` / `fileCommitPatch` |
| factory | `createTauriFileWritePort` |
| ACL | `prologue-host:file-write` = `allow-file-prepare-patch-v1` + `allow-file-commit-patch-v1` |
| composition | internal factory；**不加** `PrologueHost` field；`FileWritePort = Pick<FilePort, "preparePatch" \| "commitPatch">` |

消费、禁止改函数体：`sandbox.rs` `assert_active`；`root_guard.rs` no-follow `assert_path`；`patch_swap.rs` `apply_held_text_atomically`；HOLD `apply`/`inspect`/`revoke`/`assert_held`。SWAP 已是 Existing 叶；`absent-leaf` commit 本切片允许 PATH 失败，不改 SWAP。

Adeptify `write_text` 只借鉴「同一 command 内 assert 后立刻 replace」。Prologue 数字、ExactRef、prepare/commit 分相、fail-closed 外国键是本 Contract。vendor copy=`0`。

## 3. 架构位置与调用链

```text
createTauriFileWritePort({ getBridge }).preparePatch|commitPatch
→ compilePreparePatchIntentV1 | compileCommitPatchIntentV1（非法 invoke=0）
→ typed bridge filePreparePatch|fileCommitPatch
→ plugin:prologue-host|file_prepare_patch_v1|file_commit_patch_v1
→ ACL prologue-host:file-write（未授则 handler/touch=0）
→ file_write.rs
   prepare: attested session + Write grant + HOLD.apply → 九键 snapshot；I/O=0
   commit: 见 §4.2 → apply_held_text_atomically → FileCommitReceiptV1
```

无 public facade。ITEM-14 后继才消费。durable queue 不在链上。

## 4. 技术逻辑

### 4.1 prepare（write=0）

1. Host 独立闭集 decode 004-A 七键；非法 `PATCH_INVALID`。
2. attested transport；current grant 含 Write；只读 grant=`ROOT_GRANT_REQUIRED`。
3. `PatchProposalState.apply`。不 `assert_active`、不 `assert_path`、不 SWAP。
4. 返回 HOLD 九键（无 text）。同 key 同绑定 replay 原 snapshot；换绑定=`PATCH_IDEMPOTENCY_CONFLICT`。
5. extra `lease`/`fence`/`checkpoint`/`path`/`touch`=`PATCH_INVALID`。

### 4.2 commit（same-command；SWAP 前 lookup）

Host 独立闭集 decode 004-B 十一键。**不得删键。不得把未核实当成功。** 控制顺序：

1. attested session + Write grant。
2. HOLD inspect；非 `held` → `PATCH_PROPOSAL_REVOKED`；`expectedProposalRevision` 冲突 → `PATCH_CONFLICT`。
3. `expectedTargetFingerprint` 必须等于 HOLD 私有 `identityFingerprint`；否则 `PATCH_CONFLICT`。相对段由 `safeRelativeDisplay` 按 `/` 拆（段文法禁 `/`）。
4. `sandbox.inspect(sandboxLeaseRef)` 再让 SWAP 内 `assert_active`（mode/digest **只**来自 Host 行，不信 JS）。缺/过期/撤销 → `SANDBOX_LEASE_*`。lease.root ≠ HOLD.root → `SANDBOX_ASSERT_MISMATCH`。禁止二次 `assert_active`。
5. `PolicyReceiptState.assert_active(..., {kind:"path", operation:"write"}, identityFingerprint)`。失败投影 `FILE_POLICY_DENIED`（不漏 `POLICY_RECEIPT_*`）。
6. `DispatchFenceState.assert_active(fence, effectRef.id, effectRef.revision, fenceInputHash)`。失败投影 `FILE_POLICY_DENIED`。`fenceInputHash` 预像冻结为 UTF-8 `prologue-file-commit-v1\0{proposalRef.id}\0{decimal revision}\0{expectedTargetFingerprint}` 的 `sha256:`+64 hex。
7. `lookup_authorization_grant`：HostState **无** Grant 表 → `FILE_POLICY_DENIED`。禁止造表。
8. `lookup_secret_scan_allow`：HostState **无** decision 表 → `SECRET_SCAN_REQUIRED`。禁止 JS 扫描器。
9. `lookup_checkpoint_ready`：调用 shipped `lookup_ready_by_checkpoint_id(authority, checkpointRef.id)`。失败投影 `CHECKPOINT_REQUIRED`。禁止把 `checkpointRef.id` 当 `snapshot_id` 调 `assert_ready(`。SWAP 内部 001-K `checkpointId` 由 Host 另 mint，≠ `checkpointRef.id`。secret-scan 仍可在本步之前 fail-closed。
10. 以上皆过才 `apply_held_text_atomically`。成功目标 bytes 全等 `stored_text`。返回 `FileCommitReceiptV1`。`file_write.rs` 必须出现且仅一次 `apply_held_text_atomically(`，且在 7–9 之后。

7–9 本切片恒失败时，**不要求**公共 commit 成功写盘。DoD 用 fail-closed + 源码 oracle + 已验收 SWAP 回归证明写原语。后续外国页只改 lookup 体，不改 command ID。

### 4.3 HostState / mods

`lib.rs` additive：`mod file_write` + 两 handler；为 SWAP 链 additive `mod` 已有 crate 文件（`checkpoint`、`checkpoint_capture`、`patch_proposal`、`patch_write_path`、`patch_lease_capture`、`patch_preflight`、`patch_scan`、`staged_patch`、`patch_lock`、`patch_swap`）。`HostState` 增 `proposals: PatchProposalState`，并复用 ITEM-16 已冻结的唯一表 `checkpoints: CheckpointSnapshotState`（**禁止**第二字段 `snapshots`）。authority 三元组从已 bind 的 sandbox/roots 拷贝，不给 HOLD/001-K 新 JS command。

允许 `PatchProposalState` **新增**一个 `pub(crate)` binding reader（root/pathRef/display/kind/identity/base）。**禁止**改 HOLD 四函数体、SWAP 函数体、`default.toml`、`file-read.toml`。

重启清空 HOLD/001-K/lease。rename 前 crash → 旧文件；rename 后回执丢失 → `unknown`，禁止自动再写。并发同 path 不宣称 queue FIFO（13-005）。error/log 无绝对路径、text、secret、inode。

## 5. Contract

消费 CTR-ITEM-13-054 + 02-027 IDs + 004-A/B 键 + CTR-ITEM-13-009/017 码。

**Surface：** `FileWritePort` + `createTauriFileWritePort`。不进 public barrel。

**输入：** prepare=004-A 七键；commit=004-B 十一键 + `schemaVersion:1`。

**输出：** prepare=HOLD 九键；commit=`FileCommitReceiptV1` `{schemaVersion:1, classification:"succeeded"|"failed"|"unknown", proposalRef, snapshotRef, writeCount:0|1}`。成功 `classification=succeeded` 且 `writeCount=1`。本切片公共 commit 在 7–9 fail-closed 时不得 `writeCount=1`。

**稳定错误：** `PATCH_INVALID` / `PATCH_CONFLICT` / CTR-017 `PATCH_*` / `ROOT_*` / `PATH_*` / `SANDBOX_LEASE_*` / `SANDBOX_ASSERT_MISMATCH` / `FILE_POLICY_DENIED` / `CHECKPOINT_REQUIRED` / `SECRET_SCAN_REQUIRED`。ACL 拒绝为既有 Host transport，handler=0。

**Mock：** 不能证明 ACL、symlink、OS replace。

## 6. 行为与允许文件

Shared Host/plugin（对标 008-D §4.3；零 `PrologueHost` field）：

1. `packages/sdk/src/host/contract.ts`
2. `packages/sdk/src/host/manifest.ts`
3. `packages/sdk/src/host/tauri/bridge.ts`
4. `packages/sdk/src/host/tauri/adapter.ts`
5. `packages/sdk/test/item-02/tauri-host-adapter.contract.test.ts`
6. `crates/prologue-host-contract/src/lib.rs`
7. `crates/prologue-host-contract/tests/fixtures/protocol-v1.bundle.json`
8. `crates/prologue-host-contract/tests/protocol_v1.rs`
9. `crates/prologue-host-tauri/build.rs`
10. `crates/prologue-host-tauri/permissions/file-write.toml`
11. `crates/prologue-host-tauri/permissions/autogenerated/commands/file_prepare_patch_v1.toml`
12. `crates/prologue-host-tauri/permissions/autogenerated/commands/file_commit_patch_v1.toml`
13. `crates/prologue-host-tauri/permissions/autogenerated/reference.md`
14. `crates/prologue-host-tauri/src/lib.rs`（additive mods/handlers/HostState/handshake 拷贝 authority/`policy()` 臂）
15. `crates/prologue-host-tauri/tests/plugin_contract.rs`
16. `crates/prologue-host-tauri/permissions/schemas/schema.json`（生成）
17. 既有 `COMMAND_NAMES.len()==42` / `CAPABILITY_COMMANDS.len()==13` **仅长度字面量** 42→44 / 13→14

ITEM-13 语义：

18. `packages/sdk/src/agent/ports/file-port.ts`（`FileWritePort` + prepare/commit 类型）
19. `packages/sdk/src/host/tauri/file-write.ts`
20. `crates/prologue-host-tauri/src/file_write.rs`
21. `crates/prologue-host-tauri/src/patch_proposal.rs`（仅 additive reader）
22. `packages/sdk/test/item-13/p0/file-write.test.ts`
23. `crates/prologue-host-tauri/tests/item_13_file_write.rs`
24. `packages/sdk/test/fixtures/item-13/file-write.v1.json`（`FX-ITEM-13-048`）

禁止：`files.rs`/`files.ts` 塞 mutation；`permissions/default.toml`；`file-read.toml`；public `host/tauri.ts`；API Report；`tool/adapters/builtin/**`；roadmap；12-005/13-005/03-012/16-001 页首；占用 `FX-ITEM-13-003`/`005`/`008`/`009`；改 SWAP/PATH/GATE 函数体。

覆盖：合法 prepare persist；default ACL deny；malformed 十一键；lease 缺/过期；path stale/symlink；policy/fence 失败；Grant/secret-scan/checkpoint lookup 恒 fail-closed；error 无 path。BEH-003 queue cancel、BEH-009 durable reclaim 不在本页。

## 7. 验收

`cwd=/Users/oreal/adeptify-home/repos/prologue`，exit 0：

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-13/p0/file-write.test.ts packages/sdk/test/item-02/tauri-host-adapter.contract.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --noEmitOnError --forceConsistentCasingInFileNames --skipLibCheck false --target ES2024 --module NodeNext --moduleResolution NodeNext --lib ES2024,DOM,DOM.Iterable --types node,vitest packages/sdk/src/agent/ports/file-port.ts packages/sdk/src/host/tauri/file-write.ts packages/sdk/test/item-13/p0/file-write.test.ts
cargo test --locked --manifest-path crates/Cargo.toml -p tauri-plugin-prologue-host --test item_13_file_write -- --test-threads=1
cargo test --locked --manifest-path crates/Cargo.toml -p tauri-plugin-prologue-host --test item_13_patch_swap -- --test-threads=1
cargo test --locked --manifest-path crates/Cargo.toml -p tauri-plugin-prologue-host --test plugin_contract -- --test-threads=1
cargo test --locked --manifest-path crates/Cargo.toml -p prologue-host-contract --test protocol_v1 -- --test-threads=1
node scripts/check-docs.mjs
```

正向：prepare 九键、目标 bytes 不变、同 key replay。负向：无 `prologue-host:file-write` 则 handler=0；extra-key=`PATCH_INVALID`；lease 过期 write=0；`PATH_STALE` write=0；policy/fence mismatch=`FILE_POLICY_DENIED`；`authorizationGrantRef`→`FILE_POLICY_DENIED`；`secretScanDecisionRef`→`SECRET_SCAN_REQUIRED`；`checkpointRef`→`CHECKPOINT_REQUIRED`；源码 `apply_held_text_atomically(` 恰好 1 次且在三 lookup 之后。边界：`kind=directory` prepare 拒。恢复：restart 后旧 proposal `PATCH_PROPOSAL_NOT_FOUND`。并发：两 prepare 不同 path 皆可 held。

DoD：上列门 0；本 diff `COMMAND_NAMES.len()==44` 且含两 file-write command；`CAPABILITY_COMMANDS` 含 `file-write@1`；`default.toml` 仍 16；无 `PrologueHost` field；无 vendor copy；无第五 command；12-005/13-005/03-012 页首未改；fresh review Blocker/P1=0。本页 accepted 前文档仍写 accepted 42/13；accepted 后才写 44/14。

## 8. 失败与恢复

改 02-027 IDs、把 write 写入 default16/file-read4、用 001-K 冒充 `checkpointRef`、跳过 7–9 lookup、发明 Grant/secret-scan Host 表、把 queue 塞进本 command、开放 Tool/send：停止并 `contract_review`。本 WO 不改 roadmap、不 stage/commit。

## 9. 开工顺序

1. 02-027 shared 接线（manifest/bridge/adapter/protocol/ACL/`mod file_write`）。`default.toml` 不动。
2. `file-write.ts` 消费 004-A/B Domain → `file_write.rs` HOLD + lookups + SWAP。
3. `FX-ITEM-13-048` + focused TS/Rust；SWAP 回归仍绿。
4. 长度字面量 42→44 / 13→14 同一 diff。
5. 页首已 `ready/ready`，执行者可编码。
