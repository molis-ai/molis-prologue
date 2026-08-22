# WO-ITEM-02-027 — Host File-Write Topology Delegation

> 本页是 docs-only owner registration：冻结 additive optional file-write topology 字面量，并把一次产品实现委托给 WO-ITEM-13-004。本页不写产品、不实现 touch / atomic replace、不把 13-004 / 12-005 / 03-012 标 ready。accepted 拓扑在本页后继产品 accepted 前仍是 **42/13**。不是 `004-C`。不是微 Domain。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-02` / `ACT-ITEM-02-027` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | docs-only registration；产品 allowlist 空；accepted 仍 42/13；`BLOCK-13-004-07` 登记半边可关；13-004 整页仍 blocked |
| 优先级 / Milestone | `P0` / `M3` |
| 唯一目的 | 冻结 `file-write@1` / 两 command / 两 method / explicit ACL / internal factory，关闭 `BLOCK-13-004-07` 登记半边 |
| 迁移分类 | `N/A / docs-only owner registration`；不复制 vendor 代码。分类对照 `02-008-D` file-read topology |

## 1. 功能与目标

CTR-ITEM-13-004 的 `FilePort` 已写死 `preparePatch` / `commitPatch`。accepted Host 现为 **42 commands / 13 capabilities**（含 `file-read@1` 四只读）。`02-008-D` 明确禁止把 mutation 塞进 file-read。没有 write capability、command、bridge method、ACL 或 `createTauriFileWritePort`。

本任务只登记并冻结：

- additive optional `file-write@1`；
- 与已写死 `FilePort.preparePatch` / `commitPatch` 1:1 的 typed commands；
- explicit-only ACL，与 default16 / root4 / receipt3 / relation4 / file-read4 / host-sandbox4 / model.network4 / dispatch-fence3 pairwise disjoint；
- Host composition = internal factory，**不加** `PrologueHost` field；
- 产品 allowlist 为空；一次产品实现委托给 WO-ITEM-13-004。

不交付 atomic replace、OS touch、lease lookup、checkpoint ready、secret-scan 写闸、queue、hunk apply。不发明第三 command。不改变 accepted 42/13。不把 write 塞进 default16 或 `file-read@1`。不得把 13-004 / 12-005 / 03-012 标 ready。

## 2. 必要背景与系统边界

Current source truth：`COMMAND_NAMES.len()==42`、`CAPABILITY_COMMANDS.len()==13`。`permissions/default.toml` 仍是 `prologue-host:default` 唯一 default ACL 事实源。

`WO-ITEM-13-004-A` / `004-B` 已关不依赖 lease 的 Domain 信封。`BLOCK-13-004-07` 产品半边（`lib.rs` / bridge / ACL toml / handler）与 touch 仍开。12-005 leftover 否决 `005-E`。因此 **不得**把 13-004 标 ready。

1:1 源是已写死的 Port 方法，不是未冻 argv。本页只钉 Host command/method/ACL/factory 字面量，对标 `02-008-D` 吃 FilePort 只读四方法。

明确非目标：touch / atomic replace / 12-005 per-touch / 03-012 send / 16-001 disk capture / 24-009 写闸 / 10-003 Grant / 13-005 queue / 新建 `004-C` / 改 `lib.rs` / ACL toml / 产品代码。

## 3. 架构位置与调用链

```text
future ITEM-13 FileWritePort.preparePatch|commitPatch（本页不存在）
→ internal createTauriFileWritePort().preparePatch|commitPatch
→ ITEM-02 typed bridge / explicit file-write ACL
→ ITEM-13 Rust file_write.rs（本页不创建）
→ prepare write=0；commit 才 same-command assert_active + atomic replace（本页不实现）
```

ITEM-02 只拥有 capability / command / bridge / ACL / closed envelope / factory 接线许可。ITEM-13 拥有 patch 语义、same-command assert+touch、checkpoint/secret-scan 消费。无 public facade，无 generic invoke。

## 4. 技术逻辑

### 4.1 冻结 IDs（字面量，不再是 candidate）

Capability ID 固定为 `file-write@1`。两命令必须与 FilePort mutation 方法 1:1，禁止合并 prepare/commit，禁止加入 list/find/grep/readText，禁止 generic invoke。

| FilePort | command（code-unit 字面量） | method（code-unit 字面量） |
|---|---|---|
| `preparePatch` | `plugin:prologue-host\|file_prepare_patch_v1` | `filePreparePatch` |
| `commitPatch` | `plugin:prologue-host\|file_commit_patch_v1` | `fileCommitPatch` |

命令与 method 一一对应，无 alias、payload discriminant switch 或第五 command。

Type alias 目标（13 产品领取，本页不写 TS）：`FileWritePort = Pick<FilePort, "preparePatch" | "commitPatch">`。Factory 名固定为 `createTauriFileWritePort`。返回值只暴露这两方法。不得把完整 `FilePort` 或 `FileReadPort` 塞进本 factory。

Permission set identifier 固定为 `file-write`。Consumer 显式授权字符串固定为 `prologue-host:file-write`。其 set 只含两个 `allow-file-prepare-patch-v1` / `allow-file-commit-patch-v1`。未授权时 Tauri ACL 在 handler / touch 前拒绝。file-write 不得自动获得 file-read / sandbox / root / network。

command-specific value 仍由 CTR-ITEM-13-004 拥有，本页不冻 exact fixture、hash、argv payload。

accepted topology 在本页登记时为 **42/13**。13-004 整页 accepted 前，任何文档不得把 44/14 写成 accepted。

### 4.2 Disjoint 不变量（现在就生效）

下列集合 pairwise disjoint，本页不得改其 membership：

- `default16`
- `root4`
- `receipt3`
- `relation4`
- `file-read4`：`file_list_v1` / `file_find_v1` / `file_grep_v1` / `file_read_text_v1`
- `host-sandbox4`
- `model.network4`
- `dispatch-fence3`

`file_prepare_patch_v1` / `file_commit_patch_v1` 不与上列任一相等。file-write permission 不得自动获得 storage / root / receipt / relation / file-read / sandbox / process / network 权限。

### 4.3 Host composition 与一次性委托

**Composition 已裁决：** 与 008-D / 018 相同，走 internal factory，不给 `PrologueHost` / public `createTauriHost` 加 field。

本页产品 execution allowlist 为 **empty**：不创建或修改任何 `packages/**`、`crates/**`、config、lock 或 test source。不得改 `lib.rs`、ACL toml、Rust / TS 产品代码。不得改 42/13 长度字面量。

后继产品实现一次性委托给 **WO-ITEM-13-004**。长期 shared owner 仍是 ITEM-02。13-004 可在一个串行 diff 内写 shared Host/plugin 接线（对标 008-D §4.3 十七路径，本页不猜未冻测试文件名）。禁止改 `permissions/default.toml`、`file-read.toml`、public `host/tauri.ts`、package/API Report。禁止在领取时开放 touch。

ITEM-13 语义 / fixture / focused 测试由 WO-ITEM-13-004 自行点名。13-004 页首仍 `incomplete/blocked`，直到 leftover 02～08 关闭。本页只关登记半边。

## 5. Contract

本页消费 accepted `CTR-ITEM-02-002` 的 capability / command / ACL / closed envelope 规则，不新增 Item 级 CTR 正文。

**Surface：** optional `file-write@1` + §4.1 两 typed commands / methods + explicit `prologue-host:file-write` ACL + internal `createTauriFileWritePort`。不新增 public export。

**输入 / 输出：** bridge 继续 schema-1 envelope；command-specific value 由 CTR-ITEM-13-004 拥有。ITEM-02 只验证 envelope、capability/command truth 与 ACL。

**稳定错误：** existing Host transport 码保持 owner。ITEM-13 file / path / policy 码保持 ITEM-13 owner。

**Mock / 消费方：** 直接消费者是 13-004 typed adapter。Mock 不能证明 Host ACL、OS replace 或 sandbox lease。

**版本：** capability/command/permission 与 wire schema 均为 v1。Host protocol 仍 `1.0`。改变两命令、ACL 分离、Host field 或 default/root/receipt/relation/file-read membership 均须 ITEM-02+13 Contract review。

## 6. 行为与边界

- 当前任何产品写入越界。
- Consumer 只有 `prologue-host:default`：两 file-write commands 必须在 handler / touch 前 deny；existing 42 行为逐项不变。
- Consumer 显式再授予 `prologue-host:file-write` 且 manifest advertised：两 commands 可达未来 ITEM-13 handlers；不自动获得 root/receipt/relation/sandbox/file-read/touch。
- 日志 / error 不得含绝对路径、secret、owner body。
- 12-005 per-touch、16-001 disk capture、24-009 写闸、13-005 queue 均不在本切片。
- prepare 产品（未来）write=0。commit 产品（未来）才 same-command `assert_active` + atomic replace。本页不实现任一半边。

## 7. 验收

本页是 docs-only registration。下列只证明 registration，不构成 13-004 产品已交付。

`cwd=/Users/yijunwang/code/prologue`：

```bash
node scripts/check-docs.mjs
```

- [x] 本页产品 allowlist 为空；没有修改 `packages/**`、`crates/**`、config / lock。
- [x] accepted 42/13 与 default16 未被本页改写成新 accepted 拓扑。
- [x] capability / 两 command / 两 method / permission set 已是冻结字面量，不再是 candidate。
- [x] Host composition = internal factory；无 `PrologueHost` field；无完整 FilePort；无 FileReadPort 混入。
- [x] 已一次委托给 WO-ITEM-13-004；`BLOCK-13-004-07` 登记半边可关闭。13-004 整页仍 blocked。

## 8. 失败与恢复

本 registration 没有产品副作用。若有人发明未登记 command、把 write 写入 default16 / root4 / file-read4、用 `#[path]` 冒充 `lib.rs`、给 Host 加 file field、新建 `004-C`、或把未委托 union 当开工许可开放 touch，立即停止并回到本页做最小纠偏。

## 9. 开工顺序

1. 本页 `ready/ready`，只做 docs-only registration，不写产品。
2. `BLOCK-13-004-07` 登记半边关闭。13-004 页首保持 `incomplete/blocked`（touch / checkpoint / secret-scan / Grant / queue 仍开）。
3. 只有 13-004 页首同时为 `ready/ready` 时，执行者才领取 §4.3 一次产品 write。
4. 13-004 accepted 前，accepted topology 数字仍是 42/13。
