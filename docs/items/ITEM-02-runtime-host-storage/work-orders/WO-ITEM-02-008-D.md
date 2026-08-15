# WO-ITEM-02-008-D — File-read Host Topology Delegation

> 本页是 docs-only owner registration：它冻结 additive optional file-read topology 字面量，并与 FilePort 只读四方法 1:1 对齐 + explicit-only ACL。本页不写产品，不改变 accepted 27/9 或 default16。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-02` / `ACT-ITEM-02-008-D` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | `accepted`；docs-only registration，产品 allowlist 为空；产品实现委托给 WO-ITEM-13-003 |
| 优先级 / Milestone | `P0` / `M3` |
| 唯一目的 | 冻结 file-read capability / 四 command / 四 method / explicit ACL / internal factory，并把一次产品实现委托给 WO-ITEM-13-003 |
| 迁移分类 | `N/A / docs-only owner registration`；不复制 vendor 代码 |

## 0. 为何可以 ready

008-A/B/C 能 `ready` 是因为 exact command IDs、permission 与一次性委托已冻。本页现已满足同等条件。IDs 是 ITEM-02 owner，与 ITEM-13 grep grammar / cursor / page types **独立**；不得再用未冻的 13 types 把本页 IDs 留在 candidate。

| 缺口 | Owner | 现状 |
|---|---|---|
| Exact IDs | ITEM-02 | §4.1 已升为冻结字面量。accepted source 仍 27/9，直到后继产品 WO accepted |
| Host composition | ITEM-02 | 已裁决：008-C 同类 internal factory；**不加** `PrologueHost` field；**不是**含 `preparePatch/commitPatch` 的完整 `FilePort` |
| Semantic types | ITEM-13 | 不再阻塞本页。`BLOCK-13-003-02` 在本页 `ready` 且 IDs 冻结后 **可以关闭** |
| Implementation union | ITEM-02 + 13 | 本页产品 allowlist 仍 empty；一次委托给 WO-ITEM-13-003（§4.3） |

`BLOCK-13-003-02`：本页 `ready` + 下列 IDs 冻结后，ITEM-13 必须关闭该 blocker。本页不冻 13 types，也不代替 ITEM-13 决定 13-003 是否 `ready`。

## 1. 功能与目标

WO-ITEM-13-003 需要只读 `list/find/grep/readText` 走 `Port → Host → receipt`。accepted Host 仍是 **27 commands / 9 capabilities**（default16 + root4 + receipt3 + relation4）。没有 file-read capability、command、bridge method、ACL、`files.ts` / `files.rs`。连 `lib.rs` 增 `mod files;` 也是 shared topology。

本任务只登记并冻结：

- additive optional file-read capability；
- 与 FilePort 只读四方法一一对齐的 typed commands；
- explicit-only ACL，与 default16 / root4 / receipt3 / relation4 pairwise disjoint；
- Host composition = internal factory；
- 产品 allowlist 为空；后继产品实现一次性委托给 WO-ITEM-13-003。

不交付 file I/O、不发明第五 command、不改变 accepted 16-command default 集，不把 file 塞进 root4 / receipt3 / relation4。

## 2. 必要背景与系统边界

Current source truth：`COMMAND_NAMES` / `FULL_COMMAND_IDS` exact 27，`CAPABILITY_COMMANDS` exact 9，`DEFAULT_COMMAND_NAMES` exact 16。`permissions/default.toml` 仍是 `prologue-host:default` 唯一 ACL 事实源。

WO-ITEM-13-001/002/010、WO-ITEM-12-008、WO-ITEM-12-009-A 均 `done/accepted`。12-005 已由 13-003 窄化为 `sandboxLeaseRef` own-key，不是本页 blocker。

明确非目标：file walk / grep grammar / cursor / OpaquePathRef 语义、patch / write / process / script、sandbox lease 表、Effect / fence、ResultResource publish、ITEM-14 builtin、public App file API、Mock 声称 OS、改 `lib.rs` / ACL toml / 产品代码、roadmap。

## 3. 架构位置与调用链

```text
future ITEM-14 builtin（本页不存在）
→ internal createTauriFileReadPort().list|find|grep|readText
→ ITEM-13 TS closed input
→ ITEM-02 typed bridge / explicit file-read ACL
→ ITEM-13 Rust handler（files.rs）
→ OpaquePathPage / GrepResultPage / bounded text
```

ITEM-02 只拥有 capability / command / bridge / ACL / closed envelope / factory 接线许可。ITEM-13 拥有 grant / `assert_path` / PolicyReceipt `assert_active` / walk / page / grep grammar。无 public facade，无 generic invoke。

## 4. 技术逻辑

### 4.1 冻结 IDs（字面量，不再是 candidate）

Capability ID 固定为 `file-read@1`。四命令必须与 FilePort 只读方法 1:1，禁止合并 search，禁止加入 `preparePatch` / `commitPatch`。

| FilePort | command（code-unit 字面量） | method（code-unit 字面量） |
|---|---|---|
| `list` | `plugin:prologue-host\|file_list_v1` | `fileList` |
| `find` | `plugin:prologue-host\|file_find_v1` | `fileFind` |
| `grep` | `plugin:prologue-host\|file_grep_v1` | `fileGrep` |
| `readText` | `plugin:prologue-host\|file_read_text_v1` | `fileReadText` |

命令与 method 一一对应，无 alias、generic invoke 或 payload discriminant switch。

Permission set identifier 固定为 `file-read`。Consumer 显式授权字符串固定为 `prologue-host:file-read`。其 set 只含四个 `allow-file-list-v1` / `allow-file-find-v1` / `allow-file-grep-v1` / `allow-file-read-text-v1`。未授权时 Tauri ACL 在 handler / walk 前拒绝。

accepted topology 仍 27/9。未来 13-003 产品 accepted 后目标才是 31/10；在本页后继产品 WO accepted 前，任何文档不得把 31/10 写成 accepted。

### 4.2 Disjoint 不变量（现在就生效）

下列集合 pairwise disjoint，本页不得改其 membership：

- `default16`：accepted `handshake_v1` + 15 business；`permissions/default.toml` exact 16
- `root4`：`root_inspect_v1` / `root_reauthorize_v1` / `root_request_v1` / `root_revoke_v1`
- `receipt3`：`policy_receipt_inspect_v1` / `policy_receipt_issue_v1` / `policy_receipt_revoke_v1`
- `relation4`：`permission_rule_set_reference_inspect_v1` / `permission_rule_set_tombstone_v1` / `permission_snapshot_get_v1` / `permission_snapshot_publish_v1`

`file_list_v1` / `file_find_v1` / `file_grep_v1` / `file_read_text_v1` 不与上列任一相等。file-read permission 不得自动获得 storage / root / receipt / relation / sandbox / process / network 权限。

### 4.3 Host composition 与一次性委托

**Composition 已裁决：** 与 008-C 相同，走 internal factory，不给 `PrologueHost` / public `createTauriHost` 加 field。

- Factory 名固定为 `createTauriFileReadPort`。
- 返回值只暴露 `list` / `find` / `grep` / `readText`。
- 不得把含 `preparePatch` / `commitPatch` 的完整 `FilePort` 塞进 Host 或 factory。
- `@prologue/sdk/host/tauri` 仍 `unavailable`；本接线不等于 release activation。

本页产品 execution allowlist 为 **empty**：不创建或修改任何 `packages/**`、`crates/**`、config、lock 或 test source。不得改 `lib.rs`、ACL toml、Rust / TS 产品代码。

后继产品实现一次性委托给 **WO-ITEM-13-003**。长期 shared owner 仍是 ITEM-02。13-003 可在一个串行 diff 内写：

Shared Host/plugin（本页授权，13-003 领取）：

1. `packages/sdk/src/host/contract.ts`（**零** `PrologueHost` field）
2. `packages/sdk/src/host/manifest.ts`
3. `packages/sdk/src/host/tauri/bridge.ts`
4. `packages/sdk/src/host/tauri/adapter.ts`
5. `packages/sdk/test/item-02/tauri-host-adapter.contract.test.ts`
6. `crates/prologue-host-contract/src/lib.rs`
7. `crates/prologue-host-contract/tests/fixtures/protocol-v1.bundle.json`
8. `crates/prologue-host-contract/tests/protocol_v1.rs`
9. `crates/prologue-host-tauri/build.rs`
10. `crates/prologue-host-tauri/permissions/file-read.toml`
11. `crates/prologue-host-tauri/permissions/autogenerated/commands/file_list_v1.toml`
12. `crates/prologue-host-tauri/permissions/autogenerated/commands/file_find_v1.toml`
13. `crates/prologue-host-tauri/permissions/autogenerated/commands/file_grep_v1.toml`
14. `crates/prologue-host-tauri/permissions/autogenerated/commands/file_read_text_v1.toml`
15. `crates/prologue-host-tauri/permissions/autogenerated/reference.md`
16. `crates/prologue-host-tauri/src/lib.rs`（只允许 additive `mod files;` + 四 handler / registration）
17. `crates/prologue-host-tauri/tests/plugin_contract.rs`

另允许 13-003 把既有 topology 测试里的 **27→31 / 9→10 长度字面量** 收成同一 diff（`item_12_policy_receipt.rs`、`item_12_permission_snapshot_relation.rs`，以及 `build.rs` 生成的 `permissions/schemas/schema.json`）。禁止改 `permissions/default.toml`、`authorized-root.toml`、`policy-receipt.toml`、`permission-snapshot-relation.toml`、public `host/tauri.ts`、package/API Report。

ITEM-13 语义 / fixture / focused 测试文件由 WO-ITEM-13-003 自行点名，本页不猜测试文件名。

## 5. Contract

本页消费 accepted `CTR-ITEM-02-002` 的 capability / command / ACL / closed envelope 规则，不新增 Item 级 CTR 正文。

**Surface：** optional `file-read@1` + §4.1 四 typed commands / methods + explicit `prologue-host:file-read` ACL + internal `createTauriFileReadPort`。不新增 public export。

**输入 / 输出：** bridge 继续 schema-1 envelope；command-specific value 由 CTR-ITEM-13-003 拥有。ITEM-02 只验证 envelope、capability/command truth 与 ACL。

**稳定错误：** existing Host transport 码保持 owner。ITEM-13 file / path / policy 码保持 ITEM-13 owner。

**Mock / 消费方：** 直接消费者是 13-003 typed adapter 与未来 ITEM-14。Mock 不能证明 Host ACL 或 OS walk。

**版本：** capability/command/permission 与 wire schema 均为 v1。Host protocol 仍 `1.0`。改变四命令、ACL 分离、Host field 或 default/root/receipt/relation membership 均须 ITEM-02+13 Contract review。

## 6. 行为与边界

- 当前任何产品写入越界。
- Consumer 只有 `prologue-host:default`：四 file-read commands 必须在 handler / walk 前 deny；existing 27 行为逐项不变。
- Consumer 显式再授予 `prologue-host:file-read` 且 manifest advertised：四 commands 可达 ITEM-13 handlers；不自动获得 root/receipt/relation/sandbox/touch。
- 日志 / error 不得含绝对路径、secret、owner body。
- 12-005、ITEM-10 fence、ResultResource 臂、patch 均不在本切片。

## 7. 验收

本页是 docs-only registration。下列只证明 registration，不构成 13-003 产品已交付。

`cwd=/Users/yijunwang/code/prologue`：

```json
["node","scripts/check-docs.mjs"]
```

- [x] 本页产品 allowlist 为空；没有修改 `packages/**`、`crates/**`、config / lock。
- [x] accepted 27/9 与 default16 未被本页改写成新 accepted 拓扑。
- [x] capability / 四 command / 四 method / permission set 已是冻结字面量，不再是 candidate。
- [x] Host composition = internal factory；无 `PrologueHost` field；无完整 FilePort。
- [x] 已一次委托给 WO-ITEM-13-003；`BLOCK-13-003-02` 现可关闭。

## 8. 失败与恢复

本 registration 没有产品副作用。若有人发明未登记 command、把 file 写入 default16 / root4 / receipt3 / relation4、用 `#[path]` 冒充 `lib.rs`、给 Host 加 file field，或把未委托 union 当开工许可，立即停止并回到本页做最小纠偏。

## 9. 开工顺序

1. 本页 `ready/ready`，只做 docs-only registration，不写产品。
2. WO-ITEM-13-003 关闭 `BLOCK-13-003-02`，冻 CTR-ITEM-13-003 types，再标 `ready/ready`。
3. 只有 13-003 页首同时为 `ready/ready` 时，执行者才领取 §4.3 一次产品 write。
4. 13-003 accepted 前，accepted topology 数字仍是 27/9。
