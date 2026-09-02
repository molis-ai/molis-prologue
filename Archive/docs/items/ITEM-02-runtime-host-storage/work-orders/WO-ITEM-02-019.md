# WO-ITEM-02-019 — Host Dispatch Fence Topology Delegation

> 本页是 docs-only owner registration：冻结 additive optional dispatch-fence topology 字面量。一次产品实现最初委托 [`WO-ITEM-10-003-A`](../../ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-003-A.md)；领取权已由 [`WO-ITEM-02-021`](./WO-ITEM-02-021.md) 改委托给 [`WO-ITEM-10-003-A-F`](../../ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-003-A-F.md)。本页不写产品、不 mint fence、不把 10-003-A / 10-003 / 12-005 标 ready。accepted 拓扑现为 34/11（003-A-F 已验收）。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-02` / `ACT-ITEM-02-019` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |
| 唯一目的 | 冻结 `dispatch-fence@1` / 三 command / 三 method / explicit ACL / internal factory，关闭 10-003-A `BLOCK-10-003-A-01` 登记半边 |
| 迁移分类 | `N/A / docs-only owner registration`；不复制 vendor 代码 |

## 1. 功能与目标

[`WO-ITEM-10-003-A`](../../ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-003-A.md) 需要 future Host 在 process-private 表里 mint / inspect / revoke `dispatch-fence`，并给 native executor 一条 private `assert_active`。accepted Host 现为 **31 commands / 10 capabilities**。没有 fence capability、command、bridge method、ACL 或 `dispatch_fence.rs`。

本任务只登记并冻结：

- additive optional `dispatch-fence@1`；
- 与 10-003-A candidate Port 三方法 1:1 的 typed commands（**不含** private assert）；
- explicit-only ACL，与 default16 / root4 / receipt3 / relation4 / file-read4 / host-sandbox4 / model-network4 pairwise disjoint；
- Host composition = internal factory，**不加** `PrologueHost` field；
- 产品 allowlist 为空；一次产品实现委托给 WO-ITEM-10-003-A。

不交付 fence 表、CSPRNG mint、assert+touch，不发明第四 JS command，不改变 accepted 31/10，不把 fence 塞进 default16 / receipt3 / sandbox / network。

## 2. 必要背景与系统边界

Current source truth：Tauri adapter contract 与 `COMMANDS` exact 31。`permissions/default.toml` 仍是 `prologue-host:default` 唯一 ACL 事实源。

`WO-ITEM-10-001` 已验收：`begin-dispatch` 只贴 caller `fenceRef`。`WO-ITEM-10-003-A` 已写出 12-008 同构目标，仍 `incomplete/blocked`。`WO-ITEM-02-016` / `02-018` 已关 sandbox / network **登记**半边。本页只关 `BLOCK-10-003-A-01` **登记半边**。

明确非目标：10-003-A 产品 / Grant / executorRef / 10-002 snapshot hash / 12-005 lease / 03-012 execute / 改 `lib.rs` / ACL toml / 把 10-003-A / 12-005 / 10-002 标 ready。

## 3. 架构位置与调用链

```text
future 10-003 beginDispatch（本页不存在）
→ internal createTauriDispatchFencePort().issue|inspect|revoke
→ ITEM-02 typed bridge / explicit dispatch-fence ACL
→ ITEM-10 Rust Host-private fence 表（本页不创建）
→ private assert_active 只在 future native command 内
```

ITEM-02 只拥有 capability / command / bridge / ACL / closed envelope / factory 接线许可。ITEM-10 拥有 fence 行字段与 assert 比较。无 public facade，无 generic invoke，无 JS `assert` command。

## 4. 技术逻辑

### 4.1 冻结 IDs（字面量，不再是 candidate）

Capability ID 固定为 `dispatch-fence@1`。三命令必须与 10-003-A Port 1:1，禁止合并 issue/inspect，禁止把 private `assert_active` 登记成 JS command。

| Port 方法 | command（code-unit 字面量） | method（code-unit 字面量） |
|---|---|---|
| `issue` | `plugin:prologue-host\|dispatch_fence_issue_v1` | `dispatchFenceIssue` |
| `inspect` | `plugin:prologue-host\|dispatch_fence_inspect_v1` | `dispatchFenceInspect` |
| `revoke` | `plugin:prologue-host\|dispatch_fence_revoke_v1` | `dispatchFenceRevoke` |

命令与 method 一一对应，无 alias。command-specific value 仍由 10-003-A / candidate CTR-ITEM-10-026 拥有，本页不冻。

Permission set identifier 固定为 `dispatch-fence`。Consumer 显式授权字符串固定为 `prologue-host:dispatch-fence`。其 set 只含三个 `allow-dispatch-fence-issue-v1` / `allow-dispatch-fence-inspect-v1` / `allow-dispatch-fence-revoke-v1`。未授权时 Tauri ACL 在 handler / mint 前拒绝。

accepted topology 现为 **34/11**（[`WO-ITEM-10-003-A-F`](../../ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-003-A-F.md) 已验收）。003-A 父页保持 `incomplete/blocked`。

### 4.2 Disjoint 不变量（现在就生效）

下列集合 pairwise disjoint，本页不得改其 membership：

- `default16`
- `root4`
- `receipt3`（`policy_receipt_*_v1`）
- `relation4`
- `file-read4`
- `host-sandbox4`（02-016 已登记，尚未进入 accepted 31/10）
- `model-network4`（02-018 已登记，尚未进入 accepted 31/10）

三条 `dispatch_fence_*_v1` 不与上列任一相等。dispatch-fence permission 不得自动获得 storage / root / receipt / relation / file-read / sandbox / network 权限。

### 4.3 Host composition 与一次性委托

**Composition 已裁决：** 与 008-C/D / 02-016 / 02-018 相同，走 internal factory，不给 `PrologueHost` / public `createTauriHost` 加 field。

- Factory 名固定为 `createTauriDispatchFencePort`。
- 返回值只暴露 `issue` / `inspect` / `revoke`。
- 不得把 fence 表塞进 Host field。
- `@prologue/sdk/host/tauri` 仍 `unavailable`。

本页产品 execution allowlist 为 **empty**：不创建或修改任何 `packages/**`、`crates/**`、config、lock 或 test source。不得改 `lib.rs`、ACL toml、Rust / TS 产品代码。

后继产品实现一次性委托已由 [`WO-ITEM-02-021`](./WO-ITEM-02-021.md) 改给 **WO-ITEM-10-003-A-F**。长期 shared owner 仍是 ITEM-02。003-A-F **只有**页首同时为 `ready/ready` 时，才可领取 Host 接线。003-A 父页保持 `incomplete/blocked`。

## 5. Contract

### CTR-ITEM-02-002

本页消费 accepted `CTR-ITEM-02-002` 的 capability / command / ACL / closed envelope 规则，不新增 Item 级 CTR 正文。

**Surface：** optional `dispatch-fence@1` + §4.1 三 typed commands / methods + explicit `prologue-host:dispatch-fence` ACL + internal `createTauriDispatchFencePort`。不新增 public export。

**输入 / 输出：** bridge 继续 schema-1 envelope；command-specific value 由 10-003-A 拥有。ITEM-02 只验证 envelope、capability/command truth 与 ACL。

**稳定错误：** existing Host transport 码保持 owner：`HOST_RESPONSE_INVALID`、`HOST_CAPABILITY_MISSING`、`HOST_COMMAND_MISSING`、`HOST_TRANSPORT_UNAVAILABLE`。

**Mock / 消费方：** 直接消费者是未来 10-003-A typed adapter 与 12-005 / 13 native assert。Mock 不能证明 Host ACL 或 fence 权威。

**版本：** capability/command/permission 与 wire schema 均为 v1。改变三命令、把 assert 做成 JS command、ACL 分离或 Host field 均须 ITEM-02+10 Contract review。

## 6. 行为与边界

- 当前任何产品写入越界。
- Consumer 只有 `prologue-host:default`：三 fence commands 必须在 handler / mint 前 deny；existing 31 行为逐项不变。
- Consumer 显式再授予 `prologue-host:dispatch-fence` 且 manifest advertised：三 commands 可达未来 ITEM-10 handlers；不自动获得 receipt/sandbox/network/touch。
- 本页关闭 `BLOCK-10-003-A-01` 登记半边，**不**把 10-003-A / 10-003 / 10-002 / 12-005 标 ready。
- 10-001 `begin-dispatch` 仍只贴 ref。

## 7. 验收

本页是 docs-only registration。下列只证明 registration，不构成 10-003-A 产品已交付。

`cwd=/Users/yijunwang/code/prologue`：

```bash
node scripts/check-architecture.mjs --verify-only
```

- [x] 本页产品 allowlist 为空；没有修改 `packages/**`、`crates/**`、config / lock。
- [x] accepted 31/10 与 default16 未被本页改写成新 accepted 拓扑。
- [x] capability / 三 command / 三 method / permission set 已是冻结字面量，不再是 candidate。
- [x] Host composition = internal factory；无 `PrologueHost` field。
- [x] 已一次委托给 WO-ITEM-10-003-A；`BLOCK-10-003-A-01` 登记半边可关闭；10-003-A 页首仍 `incomplete/blocked`。

## 8. 失败与恢复

本 registration 没有产品副作用。若有人发明未登记 command、把 fence 写入 default16 / receipt3、把 `assert_active` 做成 JS command、给 Host 加 fence field、或把 10-003-A / 12-005 标 ready，立即停止并回到本页做最小纠偏。

## 9. 开工顺序

1. 本页已 `ready/done`，只做 docs-only registration，不写产品。
2. 主 Session 更新 10-003-A `BLOCK-10-003-A-01` 登记半边，并保持 10-003-A `incomplete/blocked`。
3. 10-003-A-F 产品与 12-005-04 关闭前，不得把 10-003 / 12-005 / 003-A 整页标 ready。
4. 10-003-A-F accepted 前，accepted topology 数字仍是 31/10。
