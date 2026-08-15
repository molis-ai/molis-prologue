# WO-ITEM-13-003 — Bounded file list/find/grep/read

> 本文件是 ACT-003 的唯一任务书。前置 001/002/010 已 `done/accepted`；`WO-ITEM-02-008-D` 已 `ready/ready` 并冻结 file-read IDs。本页实现 FilePort 只读四方法，不得发明第五 Host command，不得实现 patch。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-13` / `ACT-ITEM-13-003` |
| Design anchor / revision | `authorized-root-file-read-v1` / `ready-1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |
| Contract / Behavior | CTR-ITEM-13-003 已冻 exact keys/bounds/cursor/`literal-utf8-v1`；BEH-ITEM-13-002/007/008 的只读切片适用 |
| 前置 | `WO-ITEM-13-001` / `002` / `010` `done/accepted`；`WO-ITEM-02-008-D` `ready/ready`（IDs 冻结，产品 allowlist empty）；`CTR-ITEM-12-002` accepted；`CTR-ITEM-12-003` `assert_active` accepted |
| 迁移分类 | `借鉴`；Adeptify `authorized_root_file_commands.rs` 的 no-follow walk、有界 scan/read、binary 拒转文本、无绝对路径可参考。ExactRef / OpaquePathRef / `root_guard` / PolicyReceipt / 分拆 list·find·grep·cursor 全新。vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 | Owner | 缺口 | 最小解锁 | 禁止绕过 |
|---|---|---|---|---|---|
| `BLOCK-13-003-01` 直接前置 | **closed** | ITEM-13 | 001 lifecycle、002 `assert_path`、010 parser owner 均 accepted | 无剩余动作。不得改 union22、root_guard 三文件或 parser | 反向改 001/002/010 |
| `BLOCK-13-003-02` Host file topology | **closed** | ITEM-02 | [`WO-ITEM-02-008-D`](../../ITEM-02-runtime-host-storage/work-orders/WO-ITEM-02-008-D.md) 已 `ready/ready`：`file-read@1`、四 command/method、`prologue-host:file-read`、internal `createTauriFileReadPort`、disjoint ACL | 本页一次领取 008-D §4.3 shared 接线 + 本页语义文件 | 发明未登记 command；把 file 塞进 default16/root4/receipt3/relation4；`#[path]` 冒充 `lib.rs`；给 `PrologueHost` 加 field |
| `BLOCK-13-003-03` CTR-ITEM-13-003 types | **closed** | ITEM-13 | Item `contract.md` 已冻 List/Find/Grep/ReadText input、page、cursor、`literal-utf8-v1`、bounds 与三枚新错误码 | 本页按该 Contract 实现 | 执行者补猜 API；从 Adeptify search 合并四方法；UNCOMPUTED fixture |
| `BLOCK-13-003-04` ITEM-12-005 sandbox Host | **narrowed / 非本切片 blocker** | ITEM-12 | WO-005 仍 `incomplete/blocked` | `sandboxLeaseRef` 只 own-key + `ExactRef<"sandbox-lease">`。Policy 走 `assert_active` + `fingerprintPolicyTarget`。每次 walk 前 `assert_path` | 把 shape-only receipt 当 authority；跳过 `assert_path`；发明 lease Host |
| `BLOCK-13-003-05` ITEM-04 ResultResource | **N/A 本切片** | ITEM-04 | resource 臂未冻 | 只返回 inline `BoundedText` 或 `FILE_TOO_LARGE` / `PATH_UNSUPPORTED_TYPE` | 本切片 publish ResultResource |
| `BLOCK-13-003-06` ITEM-10 fence / Effect | **N/A 本切片** | ITEM-10 | 只读不创建 Effect/fence | 不 lookup fence | 把只读当 mutating Effect |
| `BLOCK-13-003-07` ITEM-14 builtin | **out of scope** | ITEM-14 | builtin 只消费本 Port | 不写 `tool/adapters/builtin/**` | 在 13 实现 builtin |
| `BLOCK-13-003-08` patch / queue / command | **out of scope** | ITEM-13 004+ | prepare/commit、queue、process 归后继 | 不实现 FilePort 那两个 mutation 方法 | 把 004 范围写进 003 |

无其它真实 blocker。12-005 不必等待（见下）。

### 12-005 裁决

Plan 曾把 CTR-ITEM-12-005 列为 ACT-003 前置。对照 07-006：只读 I/O 用 `assert_path` + PolicyReceipt `assert_active` + lease **own-key**，不读外国 Store，不削弱硬拒绝。完整 OS isolation 仍是 P1 / 12-005，约束未来 write/process，不是本只读切片 source。

### 为何不能做成 002 式 Host-internal-only

`files.rs` 若只给测试 `#[path]` 调、没有 typed command，则 `files.ts` 是死 adapter，ITEM-14 无法消费，且 `mod files` 仍改 shared `lib.rs`。必须走 008-D 已冻的四 typed commands。

## 1. 功能与目标

交付 internal `FileReadPort`（`Pick<FilePort, "list"|"find"|"grep"|"readText">`）。用户在已授权 root 下得到有界、稳定排序的 list/find/grep 页或 inline 文本，或稳定错误。JS 无绝对路径。越界 / symlink / device / Policy 后 drift / binary 默转文本均在 dispatch 前或 walk 中拒绝，后续 I/O=0。

不交付 patch、command、script、builtin、cancel 第五命令、Mock 声称 OS、ResultResource publish 或 public App file API。

## 2. 必要背景与系统边界

| 前置 | 本切片只消费 |
|---|---|
| WO-001 `done/accepted` | process-private grant / revision / purpose / capability。不改 lifecycle 六文件 |
| WO-002 `done/accepted` | 每次触及路径前 `assert_path(..., Read, existing)`。不改 exact3 |
| WO-010 `done/accepted` | 新增 file-port 自己的 throwing-free parser；不改 root parser |
| CTR-ITEM-12-001/002 | path `PolicyTarget` + `fingerprintPolicyTarget`。不二次求值 |
| CTR-ITEM-12-003 | 同一 native command 内 `assert_active`。不 issue/revoke |
| WO-ITEM-02-008-D `ready` | 只消费已冻 command/ACL/bridge/factory。不改 default16/root4/receipt3/relation4 |

明确不做：第五 Host command、sandbox lease 表、Effect/fence、checkpoint、secret scan、write/replace、Git/LSP fallback、ITEM-14 builtin、vendor copy、roadmap、`PrologueHost.file` field。

Adeptify 行为参考（**不得当 Prologue 数字**）：search 上限约 200 hits / 5000 files / 64MiB scan / 2MiB text；`follow_links=false`；NUL/非 UTF-8 跳过。Prologue 必须分拆 list/find/grep，用 OpaquePathRef 而非 relative_path authority，用 identity fingerprint 而非内容 hash。grep **不**匹配路径。

## 3. 架构位置与调用链

```text
ITEM-14 builtin（后继；本 WO 不存在）
→ createTauriFileReadPort().list|find|grep|readText
→ ITEM-13 TS closed parser（file-port-input.ts）
→ ITEM-02 typed bridge / explicit file-read ACL
→ ITEM-13 Rust handler（files.rs）
   ├─ attested owner/session（payload 不能自报）
   ├─ PolicyReceipt assert_active + fingerprintPolicyTarget（start target）
   ├─ sandboxLeaseRef own-key + ExactRef kind
   ├─ 取出 process-private grant
   └─ 每个待碰路径 assert_path → 有界 walk/read
→ OpaquePathPage / GrepResultPage / BoundedText
→ 零 ResultResource publish / 零 Effect / 零 path 进 error
```

无 public facade。ITEM-13 只拥有 Host/application ports。`createTauriFileReadPort` 不挂到 `PrologueHost`。

## 4. 技术逻辑

服从 CTR-ITEM-13-003。控制顺序：

1. Closed validate/copy：plain object、exact own data keys、dense arrays、descriptor-safe（与 010 同类；合法 Array Proxy 的 throwing `get` trap count=0）。invalid → `FILE_INPUT_INVALID`，Host/I/O=0。
2. `rootRef` / `relativeSegments` / `targetFingerprint` / `policyReceiptRef` / `sandboxLeaseRef` / `limit` / `byteBudget` / `cursor` / `query` 语法。lease 缺 own-key 或 kind ≠ `sandbox-lease` → `FILE_INPUT_INVALID`。不 lookup lease 行。空 start 携带 `expectedFingerprint` → `FILE_INPUT_INVALID`。
3. 复算 `fingerprintPolicyTarget`；与 input 不等 → `FILE_INPUT_INVALID`（caller digest 错，尚未 walk）。
4. Host 从 attested session 取 grant；`assert_active(receipt, capability, targetFingerprint)`。失败 → `FILE_POLICY_DENIED`，I/O=0。
5. 空 start：复验 current grant，不调用 `assert_path([])`。非空 start：`assert_path` 该 directory（list/find/grep）或 file（readText）。`expectedFingerprint` 若出现必须等于该 start 的 identity fingerprint，否则 `PATH_STALE`。
6. 对每一被触及 leaf/dir 再调 `assert_path(..., Read, existing)`。任一次失败立即停，已读 bytes 不回传。follow symlink=0。
7. list：单目录。find：`literal-utf8-v1` 子串匹配 `safeRelativeDisplay`。grep：同一 grammar 只匹配 UTF-8 内容。readText：单文件；超 cap → `FILE_TOO_LARGE`；NUL/非 UTF-8 → `PATH_UNSUPPORTED_TYPE`。
8. 稳定排序 = `safeRelativeDisplay` code-unit + opaque id（grep 再 `line`/`column`）。命中 limit/byteBudget/walk-1024 且仍有剩余 → `nextCursor` 且 `exhausted=false`；否则 `nextCursor=null` 且 `exhausted=true`。
9. cursor 绑定 method + query fingerprint + root id/revision + start segments；错绑/跨 process → `FILE_CURSOR_INVALID`，禁止静默从头。cursor 只活在当前 Host process。
10. 输出只含 OpaquePathRef / 有界 excerpt / inline text。无绝对路径、inode、OS cause。

禁止：follow symlink；JS realpath；cwd 当前缀；缓存上次 assert；Adeptify 合并 search；regex/case-fold；Mock 冒充 symlink/device；last-write-wins 页；第五 cancel command。

取消：N/A（无长任务、无 cancel command）。崩溃：无持久化；response loss 用同一 closed input 同 process 再调，结果等价；restart 后 grant 与 cursor 均失效。并发：无 mutation queue；并行只读允许，每次独立 assert。幂等：无独立 idempotencyKey；同一 closed input 在同 process 返回等价页，不增证明义务以外的副作用。

## 5. Contract

消费 Item 级 CTR-ITEM-13-003 / CTR-ITEM-13-009 新增三码，以及 008-D 冻结的：

- capability `file-read@1`
- `plugin:prologue-host|file_list_v1` / `file_find_v1` / `file_grep_v1` / `file_read_text_v1`
- methods `fileList` / `fileFind` / `fileGrep` / `fileReadText`
- ACL `prologue-host:file-read`

**Surface：** `FileReadPort` + `createTauriFileReadPort` + `parseListFilesInput` / `parseFindFilesInput` / `parseGrepFilesInput` / `parseReadTextInput`（throwing-free，`undefined` → `FILE_INPUT_INVALID`）。不进 `@prologue/sdk`。`preparePatch`/`commitPatch` 不实现。

**输入 / 输出：** exact keys/bounds 见 CTR-ITEM-13-003。成功为 detached frozen page/text。

**稳定错误：** `FILE_INPUT_INVALID` / `FILE_CURSOR_INVALID` / `FILE_POLICY_DENIED` / 已有 `ROOT_*` / `PATH_*` / `FILE_TOO_LARGE`。不泄漏 PolicyReceipt raw code。不新增 sandbox-enforcement 码。

**Mock / 消费方：** 本切片不交付 Mock。真实消费者是 focused/native test 与未来 ITEM-14。

**版本：** schema `1`。把 12-005 lookup、ResultResource publish、write、regex grep 放进本 Port 均须 Contract review。

## 6. 行为与边界

产品 allowlist（无 glob；008-D §4.3 shared + 本页语义）：

Shared Host/plugin 17 + generated schema + 两处 ITEM-12 topology 长度字面量，见 008-D §4.3。

ITEM-13 semantic / fixture / focused 7：

1. `packages/sdk/src/agent/ports/file-port.ts`
2. `packages/sdk/src/agent/ports/file-port-input.ts`
3. `packages/sdk/src/host/tauri/files.ts`
4. `crates/prologue-host-tauri/src/files.rs`
5. `packages/sdk/test/fixtures/item-13/file-tree.v1.bundle.json`（`FX-ITEM-13-002`）
6. `packages/sdk/test/item-13/p0/file-read.test.ts`
7. `crates/prologue-host-tauri/tests/item_13_file_read.rs`

禁止：`tool/adapters/builtin/**`、public/barrel/API Report、`host/tauri.ts`、`permissions/default.toml`、001/002/010 owner 源、ITEM-12 evaluator、roadmap、给 `PrologueHost` 加 field。

覆盖 BEH-002/007/008 的只读代表：合法相对文件可读；absolute/`..`/NUL/device/sensitive/symlink/Policy 后 swap 拒绝且 I/O=0；error 无 path/secret。BEH-001 的 lease/Effect/fence/checkpoint 全表、BEH-003 cancel-queue、BEH-004 write 幂等不在本切片。

## 7. 验收

`cwd=/Users/yijunwang/code/prologue`，expected exit 0：

1. `node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-13/p0/file-read.test.ts packages/sdk/test/item-02/tauri-host-adapter.contract.test.ts packages/sdk/test/item-13/p0/authorized-root-lifecycle.test.ts packages/sdk/test/item-13/p0/authorized-root-input.test.ts`
2. `node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --noEmitOnError --forceConsistentCasingInFileNames --skipLibCheck false --target ES2024 --module NodeNext --moduleResolution NodeNext --lib ES2024,DOM,DOM.Iterable --types node,vitest packages/sdk/src/agent/ports/file-port.ts packages/sdk/src/agent/ports/file-port-input.ts packages/sdk/src/host/tauri/files.ts packages/sdk/test/item-13/p0/file-read.test.ts`
3. `cargo test --locked --manifest-path crates/Cargo.toml -p tauri-plugin-prologue-host --test item_13_file_read -- --test-threads=1`
4. `cargo test --locked --manifest-path crates/Cargo.toml -p tauri-plugin-prologue-host --test item_13_root_guard -- --test-threads=1`
5. `cargo test --locked --manifest-path crates/Cargo.toml -p tauri-plugin-prologue-host --test plugin_contract -- --test-threads=1`
6. `node scripts/check-docs.mjs`

正向：list 单目录稳定序；find 只匹配 display 子串；grep 只匹配内容且分拆自 Adeptify search；readText 返回 inline UTF-8。负向：缺 ACL 时 handler/walk=0；malformed/extra key=`FILE_INPUT_INVALID`；symlink/device/sensitive/`..` I/O=0；binary read=`PATH_UNSUPPORTED_TYPE`；过大=`FILE_TOO_LARGE`；`assert_active` 失败=`FILE_POLICY_DENIED` 且 I/O=0；坏 cursor=`FILE_CURSOR_INVALID` 且不从头。边界：空 `relativeSegments` 列出授权根子女；limit=1 出 cursor；walk cap 1024。恢复：同 input 同 process 页等价；restart 后 grant/cursor 失效。并发：两只读并行，各自独立 assert。

DoD：上列门 exit 0；每次 I/O 前 `assert_path`（空 start 除外，见 CTR）；`assert_active` 失败 I/O=0；lease 只 own-key；无新未委托 topology；无 vendor copy；`PrologueHost` field 差分为 0；accepted 文档数字在本 WO accepted 前仍写 27/9；fresh scoped review Blocker/P1=0。

## 8. 失败与恢复

若必须改变 public/Port、ITEM-02 已冻 IDs、root_guard、PolicyReceipt authority、12-005 语义或文件 owner，停止并 `contract_review`。本 WO 不更新 `roadmap.md`，不 stage/commit。

同一问题两次有目的修订仍不能用 Contract 解释时停止。崩溃无持久化；不得自动重放跨 process。

## 9. 开工顺序

1. 008-D shared 接线：manifest/bridge/adapter/protocol/ACL/`mod files`。`default.toml` 不动。
2. `file-port-input.ts` → `file-port.ts` → `files.ts` / `files.rs`。
3. FX-ITEM-13-002 + focused TS/Rust。
4. 跑 §7 门；topology 测试 27→31 / 9→10 只改长度字面量。
5. 只有页首 `ready/ready` 时执行者才改代码。本页现已满足。
