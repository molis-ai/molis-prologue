# WO-ITEM-02-032 — Host ITEM-04 Session Native Topology Delegation

> 本页是 docs-only owner registration：冻结 additive optional item04-session topology 字面量，并把一次产品实现委托给 [`WO-ITEM-04-011.md`](../../ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-011.md) **父页 leftover Host**（不得新建 `032-A` / `04-011-A`）。本页不写产品、不写 Session 表、不 wrapping leftover-pin handle / attach 当 native Session ledger、不把 04-011 / 03-019 / 05-012 标 ready。accepted 拓扑在后继产品 accepted 前仍是 **49/16**。不是微 Domain。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-02` / `ACT-ITEM-02-032` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | docs-only registration；产品 allowlist 空；accepted 仍 49/16；`ARCHITECTURE_VALID`；04-011 leftover Host 登记半边可关；04-011 整页仍 blocked |
| 优先级 / Milestone | `P0` / `M2` |
| 唯一目的 | 冻结 `item04-session@1` / 两 command / 两 method / explicit ACL / internal factory，关闭 `BLOCK-04-011-11` 的 ITEM-02 登记半边 |
| 迁移分类 | `N/A / docs-only owner registration`；不复制 vendor 代码。分类对照 `02-027` file-write / `02-031` execute-program |

## 1. 功能与目标

`WO-ITEM-04-011` §5.3 已写死 crate-internal `Item04Storage::get_session` / `commit_session`。`Item04Storage::attach` leftover 已 `ready/done`。accepted Host 现为 **49 commands / 16 capabilities**（含 `execute-program@1` 两 command）。`COMMAND_NAMES` 无 `item04_session_get_v1` / `item04_session_commit_v1`。没有 item04-session capability、command、bridge method、ACL 或 `createTauriItem04SessionPort`。

本任务只登记并冻结：

- additive optional `item04-session@1`；
- 与已写死 §5.3 `get_session` / `commit_session` 1:1 的 typed commands；
- explicit-only ACL，与 default16 / root4 / receipt3 / relation4 / file-read4 / file-write2 / host-sandbox4 / model.network4 / dispatch-fence3 / authorization-grant3 / execute-program2 pairwise disjoint；
- Host composition = internal factory，**不加** `PrologueHost` field；
- 产品 allowlist 为空；一次产品实现委托给 WO-ITEM-04-011 父页 leftover Host 半边。

不交付 Session 表、codec round-trip、多表 txn、`inspect_session_command`、wake、AEAD。不发明第三 command。不改变 accepted 49/16。不把 session 塞进 default16 或 `atomic_commit_v1`。不得把 04-011 / 03-019 / 05-012 整页标 ready。

## 2. 必要背景与系统边界

Current source truth：`COMMAND_NAMES.len()==49`、`CAPABILITY_COMMANDS.len()==16`。`permissions/default.toml` 仍是 `prologue-host:default` 唯一 default ACL 事实源。

`WO-ITEM-04-011` leftover `Item04Storage::attach` 已 `ready/done`。Host `get_session` / `commit_session` 明确 out of scope，因为 ITEM-02 topology 未登记。wrapping leftover-pin handle / attach 当 native Session ledger **过薄**。因此 **不得**把 04-011 整页标 ready。

1:1 源是已写死的 §5.3 native methods，不是 SessionP0ApiV1 `create/get/setArchiveState`，不是 leftover-pin `attach`。本页只钉 Host command/method/ACL/factory 字面量，对标 `02-027` 吃 FilePort mutation 两方法。

明确非目标：Session 表 / codec-only `session.rs` / 多表 txn / `inspect_session_command` / wrapping attach 当 ledger / wrapping SessionP0ApiV1 当 command / 新建 `032-A` / `04-011-A` / 改 `lib.rs` / ACL toml / 产品代码 / 改 49/16 长度字面量。

## 3. 架构位置与调用链

```text
future ITEM-04 Item04Storage.get_session|commit_session（本页不存在）
→ internal createTauriItem04SessionPort().getSession|commitSession
→ ITEM-02 typed bridge / explicit item04-session ACL
→ ITEM-04 Rust item04.rs leftover Host（本页不创建）
→ commit 才 schema-gated attach + native persist（本页不实现）
```

ITEM-02 只拥有 capability / command / bridge / ACL / closed envelope / factory 接线许可。ITEM-04 拥有 session native persist 语义、codec、schema gate。无 public facade，无 generic invoke。

## 4. 技术逻辑

### 4.1 冻结 IDs（字面量，不再是 candidate）

Capability ID 固定为 `item04-session@1`。依据：WO-ITEM-04-011 §5.3 crate-internal Session native surface。禁止 `session@1` / `item04-storage@1` 占用 schema namespace，禁止占用已用 id。

两命令必须与 §5.3 `get_session` / `commit_session` 1:1，禁止合并 get/commit，禁止加入 `inspect_session_command` / `attach` / list，禁止 generic invoke。

| Item04Storage | command（code-unit 字面量） | method（code-unit 字面量） |
|---|---|---|
| `get_session` | `plugin:prologue-host\|item04_session_get_v1` | `item04SessionGet` |
| `commit_session` | `plugin:prologue-host\|item04_session_commit_v1` | `item04SessionCommit` |

命令与 method 一一对应，无 alias、payload discriminant switch 或第三 command。

Type alias 目标（04 产品领取，本页不写 TS）：Port 仅 `getSession` / `commitSession`。Factory 名固定为 `createTauriItem04SessionPort`。返回值只暴露这两方法。不得把 `Item04Storage::attach` / AtomicStore / SessionP0ApiV1 塞进本 factory。

Permission set identifier 固定为 `item04-session`。Consumer 显式授权字符串固定为 `prologue-host:item04-session`。其 set 只含两个 `allow-item04-session-get-v1` / `allow-item04-session-commit-v1`。未授权时 Tauri ACL 在 handler 前拒绝。item04-session 不得自动获得 storage / root / receipt / relation / file / sandbox / network。

command-specific value 仍由 CTR-ITEM-04-011 / §5.3 拥有，本页不冻 exact fixture、hash、payload。

accepted topology 在本页登记时为 **49/16**。04-011 leftover Host 整页 accepted 前，任何文档不得把 51/17 写成 accepted。

### 4.2 Disjoint 不变量（现在就生效）

下列集合 pairwise disjoint，本页不得改其 membership：

- `default16`
- `root4`
- `receipt3`
- `relation4`
- `file-read4`
- `file-write2`
- `host-sandbox4`
- `model.network4`
- `dispatch-fence3`
- `authorization-grant3`
- `execute-program2`

`item04_session_get_v1` / `item04_session_commit_v1` 不与上列任一相等。item04-session permission 不得自动获得 storage / root / receipt / relation / file / sandbox / network / execute-program 权限。

### 4.3 Host composition 与一次性委托

**Composition 已裁决：** 与 027 / 029 / 031 相同，走 internal factory，不给 `PrologueHost` / public `createTauriHost` 加 field。

本页产品 execution allowlist 为 **empty**：不创建或修改任何 `packages/**`、`crates/**`、config、lock 或 test source。不得改 `lib.rs`、ACL toml、Rust / TS 产品代码。不得改 49/16 长度字面量。

后继产品实现一次性委托给 **WO-ITEM-04-011 父页 leftover Host 半边**。长期 shared owner 仍是 ITEM-02。04-011 可在一个串行 diff 内写 shared Host/plugin 接线。禁止改 `permissions/default.toml`、public `host/tauri.ts`、package/API Report。禁止在领取时开放 Session 表 / wrapping attach 当 ledger。

ITEM-04 语义 / fixture / focused 测试由 WO-ITEM-04-011 自行点名。04-011 leftover attach 已 `ready/done`；Host 半边仍 out of scope，直到本页 accepted。本页只关登记半边。

## 5. Contract

### CTR-ITEM-02-002

本页消费 accepted `CTR-ITEM-02-002` 的 capability / command / ACL / closed envelope 规则，不新增 Item 级 CTR 正文。不冻 CTR-ITEM-04-111 attach / §5.3 payload。

**Surface：** optional `item04-session@1` + §4.1 两 typed commands / methods + explicit `prologue-host:item04-session` ACL + internal `createTauriItem04SessionPort`。不新增 public export。

**输入 / 输出：** bridge 继续 schema-1 envelope；command-specific value 由 CTR-ITEM-04-011 / §5.3 拥有。ITEM-02 只验证 envelope、capability/command truth 与 ACL。本页零 command 增量；accepted 仍 49/16。

**稳定错误：** existing Host transport 码保持 owner：`HOST_RESPONSE_INVALID`、`HOST_CAPABILITY_MISSING`、`HOST_COMMAND_MISSING`、`HOST_TRANSPORT_UNAVAILABLE`。本页不发明新 code。ITEM-04 session / schema / codec 码保持 ITEM-04 owner。

**Mock / 消费方：** 直接消费者是未来 04-011 leftover Host typed adapter。Mock 不能证明 Host ACL 或 native persist。无本页 fixture；禁止占用 `FX-ITEM-02-001`～`023`、`FX-ITEM-04-021` / `113`～`121`。

**版本：** capability/command/permission 与 wire schema 均为 v1。Host protocol 仍 `1.0`。改变两命令、ACL 分离、Host field 或 default/root/receipt/relation/file membership 均须 ITEM-02+04 Contract review。

## 6. 行为与边界

- 当前任何产品写入越界。
- Consumer 只有 `prologue-host:default`：两 item04-session commands 必须在 handler 前 deny；existing 49 行为逐项不变。
- Consumer 显式再授予 `prologue-host:item04-session` 且 manifest advertised：两 commands 可达未来 ITEM-04 handlers；不自动获得 root/receipt/relation/sandbox/file/network/execute-program。
- 日志 / error 不得含绝对路径、secret、owner body、SQL、path。
- wrapping leftover-pin attach / handle 当 native Session ledger、Session 表、codec-only `session.rs` 均不在本切片。
- crate-internal `Item04Storage::attach` 已交付。Host get/commit 产品（未来）才 schema-gated persist。本页不实现任一半边。

## 7. 验收

本页是 docs-only registration。下列只证明 registration，不构成 04-011 Host 产品已交付。

```bash
node scripts/check-docs.mjs
node scripts/check-architecture.mjs --verify-only
```

- [x] 本页产品 allowlist 为空；没有修改 `packages/**`、`crates/**`、config / lock。
- [x] accepted 49/16 与 default16 未被本页改写成新 accepted 拓扑。
- [x] capability / 两 command / 两 method / permission set 已是冻结字面量，不再是 candidate。
- [x] Host composition = internal factory；无 `PrologueHost` field；无 AtomicStore / SessionP0ApiV1 混入。
- [x] 已一次委托给 WO-ITEM-04-011；Host 登记半边可关闭。04-011 / 03-019 / 05-012 整页仍 blocked。

## 8. 失败与恢复

本 registration 没有产品副作用。若有人发明未登记 command、把 session 写入 default16 / atomic_commit、用 `#[path]` 冒充 `lib.rs`、给 Host 加 command field、新建 `032-A` / `04-011-A`、wrapping leftover-pin attach 当 ledger、或把未委托 union 当开工许可开放 Session 表，立即停止并回到本页做最小纠偏。

## 9. 开工顺序

1. 本页 `ready / done`，只做 docs-only registration，不写产品。
2. 04-011 leftover Host 登记半边关闭。04-011 leftover attach 保持 `ready/done`；Host persist 仍 out of scope。
3. 只有 04-011 leftover Host 页首同时为 `ready / ready` 时，执行者才领取 §4.3 一次产品 write。
4. 04-011 leftover Host accepted 前，accepted topology 数字仍是 49/16。
