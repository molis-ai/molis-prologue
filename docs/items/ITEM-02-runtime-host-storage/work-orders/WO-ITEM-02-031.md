# WO-ITEM-02-031 — Host Execute-Program Topology Delegation

> 本页是 docs-only owner registration：冻结 additive optional execute-program topology 字面量，并把一次产品实现委托给 [`WO-ITEM-13-006`](../../ITEM-13-authorized-root-command/work-orders/WO-ITEM-13-006.md) **父页**（不得新建 `031-A` / `006-A`）。本页不写产品、不 spawn process、不 secret injection、不把 13-006 / 12-005 / 03-010 / 03-012 标 ready。accepted 拓扑在后继产品 accepted 前仍是 **47/15**。不是微 Domain。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-02` / `ACT-ITEM-02-031` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | docs-only registration；产品 allowlist 空；accepted 仍 47/15；`ARCHITECTURE_VALID`；13-006 leftover Host 登记半边可关；13-006 Host / 12-005 / 03-010 整页仍 blocked |
| 优先级 / Milestone | `P0` / `M3` |
| 唯一目的 | 冻结 `execute-program@1` / 两 command / 两 method / explicit ACL / internal factory，关闭 13-006 leftover Host `CommandPort` 的 ITEM-02 登记半边 |
| 迁移分类 | `N/A / docs-only owner registration`；不复制 vendor 代码。分类对照 `02-027` file-write |

## 1. 功能与目标

CTR-ITEM-13-005 的 `CommandPort` 已写死 `execute` / `cancel`。`compileExecuteProgramIntentV1` 已由 13-006 leftover Domain 交付。accepted Host 现为 **47 commands / 15 capabilities**（含 `file-write@1` 两 mutation）。`COMMAND_NAMES` 无 `execute_program_v1` / `cancel_program_v1`。没有 execute-program capability、command、bridge method、ACL 或 `createTauriCommandPort`。

本任务只登记并冻结：

- additive optional `execute-program@1`；
- 与已写死 `CommandPort.execute` / `cancel` 1:1 的 typed commands；
- explicit-only ACL，与 default16 / root4 / receipt3 / relation4 / file-read4 / file-write2 / host-sandbox4 / model.network4 / dispatch-fence3 / authorization-grant3 pairwise disjoint；
- Host composition = internal factory，**不加** `PrologueHost` field；
- 产品 allowlist 为空；一次产品实现委托给 WO-ITEM-13-006 父页 leftover Host 半边。

不交付 process spawn、tree-kill、secret injection、OS `sandbox-exec`、argv 真跑、14 `run-command` builtin。不发明第三 command。不改变 accepted 47/15。不把 process 塞进 default16 或 `file-write@1`。不得把 13-006 / 12-005 / 03-010 / 03-012 标 ready。

## 2. 必要背景与系统边界

Current source truth：`COMMAND_NAMES.len()==47`、`CAPABILITY_COMMANDS.len()==15`。`permissions/default.toml` 仍是 `prologue-host:default` 唯一 default ACL 事实源。

`WO-ITEM-13-006` leftover Domain `compileExecuteProgramIntentV1` 已 `ready/done`。Host `CommandPort.execute` 明确 out of scope，因为 ITEM-02 topology 未登记。12-005 leftover 否决 `005-E`；OS isolation 仍 `osAdapter="none"`。因此 **不得**把 13-006 整页标 ready。

1:1 源是已写死的 Port 方法，不是未冻 argv。本页只钉 Host command/method/ACL/factory 字面量，对标 `02-027` 吃 FilePort mutation 两方法。

明确非目标：spawn / tree-kill / 12-005 per-touch / 03-012 send / 03-010 sink / secret injection / 14 run-command / 新建 `006-A` / `031-A` / 改 `lib.rs` / ACL toml / 产品代码 / 改 47/15 长度字面量。

## 3. 架构位置与调用链

```text
future ITEM-13 CommandPort.execute|cancel（本页不存在）
→ internal createTauriCommandPort().execute|cancel
→ ITEM-02 typed bridge / explicit execute-program ACL
→ ITEM-13 Rust command handler（本页不创建）
→ execute 才 same-command assert_active + spawn（本页不实现）
```

ITEM-02 只拥有 capability / command / bridge / ACL / closed envelope / factory 接线许可。ITEM-13 拥有 execute-program 语义、same-command assert+touch、secret injection、tree-kill。无 public facade，无 generic invoke。

## 4. 技术逻辑

### 4.1 冻结 IDs（字面量，不再是 candidate）

Capability ID 固定为 `execute-program@1`。依据：CTR-ITEM-13-005 `CommandIntent.kind` 必须 `"execute-program"`。禁止 `process@1` / `command@1` 或占用已用 id。

两命令必须与 CommandPort 方法 1:1，禁止合并 execute/cancel，禁止加入 shell / eval / `-e` / `-c`，禁止 generic invoke。

| CommandPort | command（code-unit 字面量） | method（code-unit 字面量） |
|---|---|---|
| `execute` | `plugin:prologue-host\|execute_program_v1` | `executeProgram` |
| `cancel` | `plugin:prologue-host\|cancel_program_v1` | `cancelProgram` |

命令与 method 一一对应，无 alias、payload discriminant switch 或第三 command。

Type alias 目标（13 产品领取，本页不写 TS）：`CommandPort` 仅 `execute` / `cancel`。Factory 名固定为 `createTauriCommandPort`。返回值只暴露这两方法。不得把 `FilePort` / `FileWritePort` / `ScriptPort` 塞进本 factory。

Permission set identifier 固定为 `execute-program`。Consumer 显式授权字符串固定为 `prologue-host:execute-program`。其 set 只含两个 `allow-execute-program-v1` / `allow-cancel-program-v1`。未授权时 Tauri ACL 在 handler / spawn 前拒绝。execute-program 不得自动获得 file-read / file-write / sandbox / root / network。

command-specific value 仍由 CTR-ITEM-13-005 / CTR-ITEM-13-055 拥有，本页不冻 exact fixture、hash、argv payload。

accepted topology 在本页登记时为 **47/15**。13-006 leftover Host 整页 accepted 前，任何文档不得把 49/16 写成 accepted。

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

`execute_program_v1` / `cancel_program_v1` 不与上列任一相等。execute-program permission 不得自动获得 storage / root / receipt / relation / file / sandbox / network 权限。

### 4.3 Host composition 与一次性委托

**Composition 已裁决：** 与 027 / 029 / 018 相同，走 internal factory，不给 `PrologueHost` / public `createTauriHost` 加 field。

本页产品 execution allowlist 为 **empty**：不创建或修改任何 `packages/**`、`crates/**`、config、lock 或 test source。不得改 `lib.rs`、ACL toml、Rust / TS 产品代码。不得改 47/15 长度字面量。

后继产品实现一次性委托给 **WO-ITEM-13-006 父页 leftover Host 半边**。长期 shared owner 仍是 ITEM-02。13-006 可在一个串行 diff 内写 shared Host/plugin 接线。禁止改 `permissions/default.toml`、public `host/tauri.ts`、package/API Report。禁止在领取时开放 spawn / `sandbox-exec`。

ITEM-13 语义 / fixture / focused 测试由 WO-ITEM-13-006 自行点名。13-006 页首 leftover Domain 已 `ready/done`；Host 半边仍 out of scope，直到本页 accepted 且 leftover remaining unique 能诚实标 OS/secret out of scope。本页只关登记半边。

## 5. Contract

### CTR-ITEM-02-002

本页消费 accepted `CTR-ITEM-02-002` 的 capability / command / ACL / closed envelope 规则，不新增 Item 级 CTR 正文。不冻 CTR-ITEM-13-005 argv / secret injection。

**Surface：** optional `execute-program@1` + §4.1 两 typed commands / methods + explicit `prologue-host:execute-program` ACL + internal `createTauriCommandPort`。不新增 public export。

**输入 / 输出：** bridge 继续 schema-1 envelope；command-specific value 由 CTR-ITEM-13-005 拥有。ITEM-02 只验证 envelope、capability/command truth 与 ACL。本页零 command 增量；accepted 仍 47/15。

**稳定错误：** existing Host transport 码保持 owner：`HOST_RESPONSE_INVALID`、`HOST_CAPABILITY_MISSING`、`HOST_COMMAND_MISSING`、`HOST_TRANSPORT_UNAVAILABLE`。本页不发明新 code。ITEM-13 command / path / policy 码保持 ITEM-13 owner。

**Mock / 消费方：** 直接消费者是未来 13-006 leftover Host typed adapter。Mock 不能证明 Host ACL、OS spawn 或 sandbox lease。无本页 fixture；禁止占用 `FX-ITEM-02-001`～`021`、`FX-ITEM-13-003` / `005` / `008` / `009`。

**版本：** capability/command/permission 与 wire schema 均为 v1。Host protocol 仍 `1.0`。改变两命令、ACL 分离、Host field 或 default/root/receipt/relation/file membership 均须 ITEM-02+13 Contract review。

## 6. 行为与边界

- 当前任何产品写入越界。
- Consumer 只有 `prologue-host:default`：两 execute-program commands 必须在 handler / spawn 前 deny；existing 47 行为逐项不变。
- Consumer 显式再授予 `prologue-host:execute-program` 且 manifest advertised：两 commands 可达未来 ITEM-13 handlers；不自动获得 root/receipt/relation/sandbox/file/touch。
- 日志 / error 不得含绝对路径、secret、owner body、argv 明文 secret。
- 12-005 per-touch、secret injection、tree-kill、14 run-command 均不在本切片。
- Domain `compileExecuteProgramIntentV1` 已交付。Host execute 产品（未来）才 same-command `assert_active` + spawn。本页不实现任一半边。

## 7. 验收

本页是 docs-only registration。下列只证明 registration，不构成 13-006 Host 产品已交付。

```bash
node scripts/check-docs.mjs
node scripts/check-architecture.mjs --verify-only
```

- [x] 本页产品 allowlist 为空；没有修改 `packages/**`、`crates/**`、config / lock。
- [x] accepted 47/15 与 default16 未被本页改写成新 accepted 拓扑。
- [x] capability / 两 command / 两 method / permission set 已是冻结字面量，不再是 candidate。
- [x] Host composition = internal factory；无 `PrologueHost` field；无 FilePort 混入。
- [x] 已一次委托给 WO-ITEM-13-006；Host 登记半边可关闭。13-006 Host / 12-005 / 03-010 整页仍 blocked。

## 8. 失败与恢复

本 registration 没有产品副作用。若有人发明未登记 command、把 process 写入 default16 / root4 / file-write2、用 `#[path]` 冒充 `lib.rs`、给 Host 加 command field、新建 `006-A` / `031-A`、或把未委托 union 当开工许可开放 spawn，立即停止并回到本页做最小纠偏。

## 9. 开工顺序

1. 本页 `ready / ready`，只做 docs-only registration，不写产品。
2. 13-006 leftover Host 登记半边关闭。13-006 页首 Domain leftover 保持 `ready/done`；Host spawn 仍 out of scope。
3. 只有 13-006 leftover Host 页首同时为 `ready / ready` 时，执行者才领取 §4.3 一次产品 write。
4. 13-006 leftover Host accepted 前，accepted topology 数字仍是 47/15。
