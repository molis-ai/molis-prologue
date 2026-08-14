# WO-ITEM-13-002 — Execution-time root / path guard

> 本页已交付并验收 Host-internal canonicalize + assert、Policy后第二次no-follow physical revalidation与exact3产品集成；不实现file/process touch。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-13` / `ACT-ITEM-13-002` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | `accepted`；五条direct gate与fresh scoped review全部通过，Blocker/P1/必要P2=`0/0/0` |
| 优先级 / Milestone | `P0` / `M3` |
| 已完成前置 | ITEM-12 ACT-001/002、`WO-ITEM-02-008-A`、`WO-ITEM-13-001`均`done/accepted`；Gate4已真实selected/cancel并exit 0，前序shared Host writer已退出 |
| 迁移分类 | `适配复用`：保留 Adeptify no-follow walk、sensitive prefix、temp-root / symlink-escape / rename-swap 测试方向；重做 ExactRef / OpaquePathRef、grant revision/purpose/capability、PolicyTarget fingerprint、component-wise ancestor、device 拒绝与 JS 零 path authority。不复制源码、不新增 VENDOR 登记 |

## 1. 功能与目标

交付 Host-internal `assert_path`：每次 prepare / 未来 I/O 在触摸文件或进程前，用当前 process-private grant 对 lexical 目标做 canonicalize + assert。成功只产生后续 port 可投影的 `OpaquePathRef` 事实（kind / size class / mtime / identity fingerprint / root-relative safe display）。失败时 file/process dispatch=0，稳定错误不含绝对路径。

用户结果：授权根下的合法相对目标可通过；绝对路径、`..`、NUL、device、sensitive、向外 symlink、Policy 后 rename/symlink-swap、revoked / 错 revision / restart 后旧 grant 一律拒绝。JS 永不获得 path authority。

## 2. 必要背景与系统边界

真实 DAG 不是“002 跟着 001 编号”。WO-001的`authorized_root.rs`、20/7 topology与真实picker Gate4现已`done/accepted`；`canonical_path`当前为`dead_code`且无crate-private getter，本WO只能在exact3内消费既有process-private grant，不得修改WO-001 source。ITEM-12 ACT-001已冻结path target与`prologue-policy-target-v1\0` fingerprint，本WO只绑定该digest；它不lookup PolicyReceipt、lease或fence。WO-005仍是未来same-command executor的authority前置，但不反向阻塞本无I/O guard。

`WO-ITEM-02-008-A`已追加后继委托且WO-001现已退出，本WO获得exact3产品write owner。shared `lib.rs`长期owner仍是ITEM-02；该例外只覆盖一行private `mod root_guard;`注册/必要格式。只用`#[path]`会让代码仅在测试binary中编译，不能证明产品crate集成，因此不能替代product `lib.rs` compilation。不得新建第三topology WO或改union22其余文件。

明确非目标：picker / grant 状态机、file read/write/process/script、Policy evaluator、PolicyReceipt/lease/fence lookup、Tauri command / JS adapter、Mock 声称 OS enforcement、FX-ITEM-13-001 JSON corpus、ITEM-33/34、vendor copy。

## 3. 架构位置与调用链

```text
未来 same-command executor（WO-003+；WO-005 证明 current PolicyReceipt/lease/fence 后）
→ 持 Host lock 取出 process-private grant（path/revision/purpose/capabilities/revoked）
→ root_guard::assert_path(grant, segments, required capability, targetFingerprint, mode)
→ lexical → grant/capability → no-follow walk → ancestor/sensitive/device
→ 复算 fingerprintPolicyTarget → 再读 grant/root identity
→ GuardedPath（Host-private PathBuf 不离开 crate）
→ 后续 port 投影 OpaquePathRef；JS/IPC 无 path
```

本切片无 public facade、无 IPC。Attested owner/runtime 已在 WO-001 grant 内；caller payload 不能自报路径或身份。

## 4. 技术逻辑

`HostPrivateGrant` 由测试或未来 executor 注入（id / revision / purpose / capabilities / canonical_root / revoked）。Guard 无第二 grant store。

控制顺序固定、不可缓存：

1. Closed lexical：dense `1..256` segment；每段 UTF-8 `1..255`、全部 segment UTF-8 bytes 合计 `<=4096`（沿 ITEM-12 accepted path target）、NFC、非 `.`/`..`、无 `/` `\` NUL/control；reserved device 名（`NUL`/`CON`/`PRN`/`AUX`/`COM1-9`/`LPT1-9`，大小写不敏感）→ `PATH_UNSUPPORTED_TYPE`；其它 shape → `ROOT_INPUT_INVALID`。I/O=0。
2. Grant：missing → `ROOT_GRANT_REQUIRED`；revoked → `ROOT_GRANT_REVOKED`；revision ≠ expected → `ROOT_REVISION_CONFLICT`；purpose/capability 不含 required（`read-context` 仅 `read`；`agent-workspace` 须为已授权 tuple 的前缀能力）→ `ROOT_GRANT_REQUIRED`。
3. 对 stored root 做 no-follow 身份：root 现为 symlink / 非目录 / canonicalize 后字节不等于 stored path → `PATH_STALE`。Filesystem root 或 sensitive prefix → `PATH_OUTSIDE_ROOT`。
4. 逐段 `symlink_metadata`：任一段 symlink（含 root 内）→ `PATH_OUTSIDE_ROOT`；char/block/fifo/socket 或 `/dev` 子树 → `PATH_UNSUPPORTED_TYPE`。`existing`：全程存在，leaf 为 file/directory。`create-leaf`：祖先均为 directory，leaf 必须 absent。否则 `PATH_STALE`。
5. Component-wise ancestor（禁止 `Path::starts_with` 字符串前缀）；target 不得等于 root。
6. Sensitive：`/`、`/bin` `/sbin` `/usr` `/etc` `/dev` `/private/etc` `/private/var/root` `/System` `/Library` `/proc` `/sys`，以及 `$HOME` 下 `.ssh` `.aws` `.gnupg` `.kube` `.config/gcloud` `Library/Keychains`。HOME 缺失只跳过 HOME-derived prefix，system set 仍检查；禁止 suffix-match 任意 workspace 内的同名目录。
7. 复算 `sha256(prologue-policy-target-v1\0{"kind":"path","rootRef":{...},"relativeSegments":[...]})`，必须等于 caller digest；否则 `PATH_STALE`。不 lookup receipt、不跑 evaluator。
8. 再次读取 grant revision/revoked 与 root no-follow 身份，然后以同一 mode 第二次 no-follow 重走全部 ancestor + leaf。第二次 walk error，或 kind/dev/ino/size/mtime facts 与第一次不完全一致，均 → `PATH_STALE`；不得返回第一次 walk 的旧 facts。
9. 返回第二次 walk 证明仍 current 的 `GuardedPath`。`identityFingerprint` = `sha256(prologue-opaque-path-identity-v1\0rootId\0revision\0segments\0kind\0dev\0ino\0size\0mtime)`；NUL 分隔，`segments` 是 UTF-8 `relativeSegments.join("/")`，整数为无前导零十进制，absent-leaf 用 parent dev/ino + segments 内 leaf 名、size/mtime=`0`。`sizeClass` 对该次 lstat len 分类为 `empty=0 | bounded=1..1_048_576 | large>1_048_576`，不等于 read allowance或directory entry count；safe display沿相同 join且最多4351 UTF-8 bytes。非内容 hash。

P0 仅 macOS；其它 OS → `PATH_UNSUPPORTED_TYPE`。TOCTOU：本切片不做 open/read/write/exec；后续每次 touch 必须再次 `assert_path`。禁止 follow symlink、JS realpath、cwd 前缀当 root、缓存上次 assert、把 receipt shape 当 authority。

取消 / 崩溃 / 跨进程 lease：N/A（无副作用、无持久化）。并发：guard 无共享可变状态；同 path FIFO 归 ACT-005。幂等：无 retained outcome。

## 5. Contract

### CTR-ITEM-13-002

**Surface：** Host-internal `assert_path`；crate-private。无 public export、无 plugin command。

**输入 / 输出：** 输入为 `HostPrivateGrant` + expected revision + required `RootCapability` + relative segments + `targetFingerprint` + `existing|create-leaf`。输出 `GuardedPath`，供后续投影 `OpaquePathRef`（见 Item `contract.md`）。Host-private `PathBuf` 不得进 error / log / IPC。

**稳定错误：** `ROOT_INPUT_INVALID`（validation / false / none）、`ROOT_GRANT_REQUIRED`（policy / true / reauth）、`ROOT_GRANT_REVOKED`（policy / true / reauth）、`ROOT_REVISION_CONFLICT`（conflict / true / inspect/reauth）、`PATH_OUTSIDE_ROOT`（policy / false / none）、`PATH_STALE`（conflict / true / resume）、`PATH_UNSUPPORTED_TYPE`（validation / false / none）。Context 仅 safe ref 摘要与 expected/actual revision；无 path / inode / cause / stack。不新增 error code。

**Mock / 消费方：** 本切片无 Mock。真实消费者是后续 ITEM-13 file/command/script executor 与 ITEM-12 same-command assert。WO-008 Mock 不得声称 symlink / device / sandbox。测试用真实 macOS temp root 构造 grant，禁止 caseId 分派或 expected 反配 fake。

**版本：** schema=`1`。放宽 symlink follow、把 JS 路径当 authority、跨 restart 恢复 path、改变 sensitive/device 集合或 fingerprint preimage 均须 security review。

## 6. 行为与边界

WO-001 `done/accepted` 后的 exact 产品 allowlist：

1. `crates/prologue-host-tauri/src/lib.rs`（只允许一行 private `mod root_guard;` 注册/必要格式）
2. `crates/prologue-host-tauri/src/root_guard.rs`
3. `crates/prologue-host-tauri/tests/item_13_root_guard.rs`

禁止：commands / capabilities / ACL / HostState / handlers、`Cargo.toml` / `Cargo.lock`、`authorized_root.rs`、`plugin_contract.rs` source、WO-001 union 其余文件、ACT-008 tests glob、ITEM-12 evaluator/receipt、public/barrel/API Report、vendor、其它 Item。

覆盖 BEH-ITEM-13-002 / 008：合法相对文件通过；absolute / `..` / NUL / device / sensitive / outside-or-any symlink / rename-swap / capability 不足 / revoked / restart-missing grant / fingerprint 漂移全部拒绝且后续 I/O=0。

## 7. 验收

真实 macOS 文件系统，不用虚拟 FS。至少：

- 正向：temp-root 内普通文件 `existing`；create-leaf 祖先存在且 leaf absent。
- 负向：absolute 语义、`..`、NUL、`/dev` 或 FIFO/socket、`$HOME/.ssh` 或 `/etc` 前缀、指向 root 外的 symlink、Policy fingerprint 已通过后由 live-grant seam 把 leaf/ancestor rename-replace 或 symlink-swap。
- 边界：reserved `NUL` 段、segments 合计4096/+1 bytes、root 自身当 target、read-context 请求 write、错 revision、size 0/1MiB/1MiB+1；HOME缺失时system-sensitive仍拒绝但普通workspace内同名`.ssh`不被扩成HOME prefix。
- 恢复：missing grant（restart）→ `ROOT_GRANT_REQUIRED`；revoked → `ROOT_GRANT_REVOKED`。
- 并发：N/A（无共享可变状态）；用 swap 证明第二次 assert 拒绝即可。

Runner 按真实目录/lstat 结果断言 code 与 I/O=0；禁止 `caseId` → expected 表、禁止用 production 输出回写 oracle。

`cwd=/Users/yijunwang/code/prologue`，expected exit 0：

1. `["cargo","test","--locked","--manifest-path","crates/Cargo.toml","-p","tauri-plugin-prologue-host","--test","item_13_root_guard","--","--test-threads=1"]`
2. `["cargo","test","--locked","--manifest-path","crates/Cargo.toml","--workspace","--all-targets","--","--test-threads=1"]`
3. `["rustfmt","--edition","2024","--check","--config","skip_children=true","crates/prologue-host-tauri/src/lib.rs","crates/prologue-host-tauri/src/root_guard.rs","crates/prologue-host-tauri/tests/item_13_root_guard.rs"]`
4. `["cargo","test","--locked","--manifest-path","crates/Cargo.toml","-p","tauri-plugin-prologue-host","--test","plugin_contract","--","--test-threads=1"]`
5. `["git","diff","--check","--","crates/prologue-host-tauri/src/lib.rs","crates/prologue-host-tauri/src/root_guard.rs","crates/prologue-host-tauri/tests/item_13_root_guard.rs"]`

第2条编译产品 crate 并跑 workspace `--all-targets`；`#[path]` 不能替代。第3条用`skip_children=true`只格式核对exact3，避免`lib.rs`递归把共享dirty worktree内非本WO owner文件变成本任务门；workspace编译仍由第2条覆盖。第4条是既有 `plugin_contract` focused 20/7/default16 regression，不得改其 source。第5条只允许 exact 3-file。

DoD已关闭：只改exact3；产品`lib.rs`真实注册private `root_guard`；focused 26/26、workspace protocol 3/3、storage 5/5、plugin 6/6与root-guard 26/26、exact3 rustfmt及diff-check均通过。真实macOS temp-root覆盖Policy后窗口内leaf symlink/regular replacement、root swap、device/sensitive、4096/+1、1MiB/+1、restart/revoke/capability与路径泄漏；fresh scoped review为`ACCEPT`，Blocker/P1/必要P2=`0/0/0`。无新command/DTO/evaluator/checksum/mutable source hash/独立spec。

## 8. 失败与恢复

- 任一步失败立即返回；不写文件、不派发进程、不改 grant。
- Response loss：无 IPC。Crash：无持久化。Revoke 只拦未来 assert，不回滚已发生 I/O（本切片无 I/O）。
- 回滚只撤 exact 3-file。不得改 commands/ACL/HostState/handlers、`Cargo.toml`、`authorized_root.rs`、`plugin_contract.rs`，不得把测试塞进 WO-001 runner，或发明 receipt lookup。

## 9. 开工顺序

1. 已完成：`WO-ITEM-02-008-A` 冻结后继 exact 3-file 串行委托；本页设计 `ready`。
2. 已完成：exact3实现、五条direct gate与fresh review均`done/accepted`；shared Host writer已退出。
3. 后继WO-ITEM-12-008现获得union20串行write owner；不得反向改写本WO root guard或WO-001 lifecycle/topology语义。
