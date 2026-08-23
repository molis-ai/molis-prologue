# WO-ITEM-13-011 — registered file commit F-22 fail-close correction

> 本页是 ox-check F-22 的唯一技术需求书。它只修正已登记的 `file_commit_patch_v1` 生产接线；不改 Item README、roadmap、requirements、architecture 或 ox 文件。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-13` / `ACT-ITEM-13-004` correction / `CTR-ITEM-13-064` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收状态 | `accepted`：fresh scoped review Blocker/P1/P2=`0/0/0` |
| 优先级 / 平台 | `P0` / macOS |
| 前置 | `WO-ITEM-13-002`、`WO-ITEM-13-004-SWAP`、`WO-ITEM-13-004` 已 `done` |
| 迁移分类 | `借鉴`：核对现有 SWAP 与 macOS 原语后采用安全降级；不复制外部源码，vendor copy=`0` |

## 1. 功能与目标

已登记的 `file_commit_patch_v1` 在全部授权检查后会进入 path-based SWAP。`assert_path` 返回后，temp create、rename 与 cleanup 重新解析字符串 namespace；检查与操作之间可被非协作 writer 替换。仅记录 FD `(dev,ino)` 也不能证明同一 inode 的 bytes 仍是 exact HOLD，`fstatat→renameat` 与 `fstatat→unlinkat` 仍不是 conditional CAS。

本 correction 的用户结果是安全拒绝：保留 public command 与已有前置错误优先级；fully-authorized commit 固定返回安全有界的 `PATCH_UNAVAILABLE`，并在任何 target/temp 文件副作用前停止。它不再把有竞态的 atomic replace 暴露为可用能力。

## 2. 必要背景与系统边界

macOS 可用原语不能满足当前 accepted Contract 的组合条件：

- `renameat` 会无条件替换 existing destination；`renameatx_np(RENAME_EXCL)`不能替换 existing target。
- `RENAME_SWAP` 先产生两个可见 entry effect，事后验证与回滚本身仍有竞态。
- `flock`/`fcntl` 是 advisory，不能约束外部 writer。
- `fstatat→renameat` 不能把 source inode、source exact bytes、destination inode 作为单个原子前提；`fstatat→unlinkat` 也不能只删除指定 inode。

因此 stable parent handle、no-follow 与重复检查只能限制解析位置，不能消除 reviewer 指出的 source tamper、destination replacement 和 cleanup replacement 窗口。若继续执行就会弱化 exact-HOLD、CAS、owned-cleanup 与 BEH-ITEM-13-008；本 WO 不接受这种 residual。

非目标：新增 error/command/Port/ref；修改 payload/receipt schema、ACL 或 command topology；恢复成功写；新增 replay/journal；修改 legacy internal SWAP/HEAVE；Linux/Windows 实现；metadata copy、parent fsync 或 writer mutex（生产 mutation 已禁用，均为 N/A）。

## 3. 架构位置与调用链

```text
App adapter → FileWritePort → registered file_commit_patch_v1
→ decode + HOLD revision/fingerprint
→ current grant + lease
→ no-follow assert_path
→ Policy receipt → fence → consumed Grant
→ bound secret-scan allow → ready checkpoint
→ F-22 availability gate
→ PATCH_UNAVAILABLE; target/temp mutation dispatch=0
```

`file_write.rs` 是唯一改动的生产 owner。它不再 import/call `patch_swap::apply_held_text_atomically`。`patch_swap.rs` 与 `patch_heave.rs` 留作未登记的 legacy internal code，不能作为 public commit 可用性证据，也不得重新接入本 command。public Tauri registration、HostState、SDK facade、Policy/lease/fence owners 不变。

## 4. 技术逻辑

1. Decode、HOLD status/revision/fingerprint、current root grant、lease、`assert_path`、Policy、fence、Grant、secret-scan 与 checkpoint 保持当前顺序和稳定错误。
2. 最后一个 lookup 成功后只调用 `fail_closed_registered_commit`。该函数不接收 path/text/FD，不做 I/O，固定构造 `PATCH_UNAVAILABLE`。
3. 生产 module 对 `apply_held_text_atomically` 的引用计数为 0；因此不存在 temp create/write/fsync、target rename、parent fsync、cleanup 或 post-check。
4. 不返回 `FileCommitReceiptV1` 成功值，也不以 `classification=unknown` 接受错误 effect。error envelope 不含 absolute path、text、inode、FD 或 OS cause。
5. 同 key 重试先重新执行当前 lookup，再得到相同 gate error；由于 write=0，不创建 terminal replay row，不需要 reconcile/rollback。

错误优先级：decode/authorization/HOLD/lease/PATH/Policy/fence/Grant/secret-scan/checkpoint 的既有错误 → fully-authorized `PATCH_UNAVAILABLE`。availability error 永不覆盖更早的拒绝。

## 5. Contract

### CTR-ITEM-13-064

- **Surface：** existing `plugin:prologue-host|file_commit_patch_v1`，无新 public symbol、command、capability、ACL、key 或 ref。
- **输入 / 输出：** accepted CTR-ITEM-13-054 input 与全部 lookup 成功 → error envelope `PATCH_UNAVAILABLE`；无 `classification`、`snapshotRef`、`writeCount`，target/temp file/process mutation count=`0`。
- **稳定错误：** 前置错误原样优先；availability gate 只返回 `PATCH_UNAVAILABLE`。不返回 raw `io::Error`，不泄漏 path/text/fd/inode。
- **Mock / 消费方：** Rust `item_13_file_write` 走真实 registered Tauri command。source oracle 证明生产 module 没有 SWAP call；adversarial filesystem tests 证明同 inode bytes tamper、destination replacement、regular/symlink temp-name replacement 都不被覆盖/rename/unlink/follow。
- **版本：** wire version仍为 `1`。把 public command 重新接到任何缺少 source+destination conditional commit 与 identity-conditional cleanup 证明的实现，属于 security regression。

## 6. 行为与边界

允许修改：

```text
docs/items/ITEM-13-authorized-root-command/plan.md
docs/items/ITEM-13-authorized-root-command/contract.md
docs/items/ITEM-13-authorized-root-command/behavior.md
docs/items/ITEM-13-authorized-root-command/work-orders/WO-ITEM-13-011.md
crates/prologue-host-tauri/src/file_write.rs
crates/prologue-host-tauri/tests/item_13_file_write.rs
```

禁止修改：ITEM-13 README、roadmap、requirements/architecture、ox audit/disposition、其他 Item、public TS/API、command/ACL registration、`lib.rs`/HostState、Cargo/lock、root guard、legacy SWAP/HEAVE、Git history。

BEH-ITEM-13-008 不改写：Policy 后 ancestor/target drift 仍由 execution assert 拒绝，old receipt 不可绕过，actual file/process I/O count=`0`。fully-authorized case 也保持 target/temp mutation I/O=`0`。没有 private temp，不把 temp write 重新解释成“非 target I/O”。

并发与 metadata：因为 public mutation dispatch 恒为 0，不存在 same-target writer linearization、last-writer-wins、mode/ACL/xattr replacement 或 late parent-fsync effect。external owner 可在 gate 前后改动自己的 inode/entry，Host 既不覆盖也不清理它。

## 7. 验收

- public registered command 在合法 Grant/lease/Policy/fence/secret/checkpoint 下返回 `PATCH_UNAVAILABLE`；目标 bytes、`(dev,ino)` 与父目录 entries 不变，无 temp。
- same-inode content tamper 后拒绝：inode与 tampered bytes 保持，exact HOLD 不落盘。
- former final-check→rename attack：external replacement inode/bytes 保持，moved original 保持，无 rename/post-check。
- former cleanup-check→unlink attack：external regular与symlink temp-name decoy、symlink canary 全部保持；无 unlink/follow。
- missing/stale/denied inputs仍返回原来更早的稳定错误，writeCount缺席，路径/正文不泄漏。
- source oracle 确认 registered module SWAP call=`0`，availability gate无 create/open/write/fsync/rename/unlink token。

在仓库根目录运行：

```bash
cargo test --locked --manifest-path crates/Cargo.toml -p tauri-plugin-prologue-host --test item_13_file_write -- --test-threads=1
cargo test --locked --manifest-path crates/Cargo.toml -p tauri-plugin-prologue-host --test item_13_root_guard --test item_13_patch_swap --test item_13_patch_heave -- --test-threads=1
cargo test --locked --manifest-path crates/Cargo.toml -p tauri-plugin-prologue-host --lib -- --test-threads=1
cargo check --locked --manifest-path crates/Cargo.toml -p tauri-plugin-prologue-host --all-targets
rustfmt --check --edition 2021 --config skip_children=true crates/prologue-host-tauri/src/file_write.rs crates/prologue-host-tauri/tests/item_13_file_write.rs
git diff --check
node scripts/check-docs.mjs
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

- Crash/restart：availability gate 无文件副作用；没有 orphan temp、partial metadata、rename durability 或 unknown receipt。restart 后 proposal lookup可先返回既有 `PATCH_PROPOSAL_NOT_FOUND`；若所有 lookup重新满足则仍 `PATCH_UNAVAILABLE`。
- Idempotency：同 input 重试不增加 target/temp write/process count；changed input仍由既有 validation/CAS precedence拒绝。没有把 error伪装成 terminal success。
- Cleanup：生产链不创建 owned temp，故不调用 cleanup；external entry 无论 regular、symlink 或同 inode改写都不被删除。
- Rollback/reconcile：N/A，无 effect 可撤销或对账。不得在 error 后自动调用 legacy SWAP。
- 恢复写能力：需要新的 implementation-ready WO 与 accepted Contract，证明单个原子边界同时绑定 exact source bytes、expected destination identity 和 cleanup ownership；没有该证明就继续 fail closed。

## 9. 开工顺序

先冻结 CTR-ITEM-13-064/BEH-008 fail-close语义，再断开 registered command→SWAP，随后补 public command与三类 adversarial oracle，最后运行 focused、crate/static、docs/architecture 与 scoped diff gates。任何恢复成功写或扩大 public surface 的需求必须停止并另立 Contract。

### Definition of Done

- [x] Registered commit no longer reaches path-based SWAP or any target/temp mutation primitive.
- [x] Fully-authorized public call returns bounded `PATCH_UNAVAILABLE` with target/temp bytes, inode and entries unchanged.
- [x] Same-inode tamper、final-check replacement、cleanup-check regular/symlink replacement tests are deterministic and leave external state untouched.
- [x] BEH-ITEM-13-008 retains actual file/process I/O=`0`; no temp-I/O redefinition, success, unknown or post-check acceptance remains.
- [x] Public command/payload/ACL/error topology and earlier rejection precedence remain unchanged.
- [ ] All listed commands pass and independent scoped review reports Blocker/P1=`0`.
