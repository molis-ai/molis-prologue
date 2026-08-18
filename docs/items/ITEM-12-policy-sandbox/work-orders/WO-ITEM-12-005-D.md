# WO-ITEM-12-005-D lease 产品接线

> 本页是 ACT-ITEM-12-005 的 **005-D** 唯一开工入口。实现者只读本页、CTR-ITEM-12-023、已验收 005-A/B/C、[`WO-ITEM-02-016`](../../ITEM-02-runtime-host-storage/work-orders/WO-ITEM-02-016.md) §4.1/§4.3、[`WO-ITEM-10-003-A-F`](../../ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-003-A-F.md) 接线姿势。这是一份可独立观察的组合切片：`createTauriHostSandboxPort` + 四 typed command + `HostState` 挂 005-C 表。**不得把 12-005 / 03-012 / 13-004 / 10-003 / 27-008 整页标 ready。** 不得再开同构表，不得实现 OS `sandbox-exec` / `crates/prologue-sandbox`，不得发明 digest 预像，不得开放写/命令 Tool touch，不得占用 `FX-ITEM-12-003` / `FX-ITEM-12-017`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-12` / `ACT-ITEM-12-005` 切片 `12-005-D` / `CTR-ITEM-12-023` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | JS Port + 02-016 §4.3 十七路径 + 四 handler + `HostState` 挂表。**不覆盖** OS Seatbelt / same-command touch / digest 预像 / 12-005 整页 / 03-012 execute |
| 已完成前置 | 005-A/B/C `done`；02-016 登记半边 `done`；10-003-A-F `done`；`BLOCK-12-005-01`～`04` 已关 |
| 直接后继 | 12-005 / 03-012 / 13-004 / 10-003 整页仍 `incomplete/blocked` |
| 迁移分类 | `适配复用` 10-003-A-F 接线 + 02-016 字面 + 005-C 表；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 005-A/B/C + 02-016 IDs + A-F 接线姿势 | **closed** |
| `02` OS adapter / same-command touch / digest 预像 / 12-005 整页 | **out of scope** |
| `03` `BLOCK-03-012-02` 整行（HTTP / ledger / per-touch / origin） | **out of scope**。本页只解「lease 产品不可达」半边 |
| `04` 13-004 写 / 命令 Tool touch / 10-003 整页 | **out of scope** |

本页关闭 12-005 的 **lease 产品接线**半边。不把 12-005 标 ready。不解 `BLOCK-03-012-02` 整行。

**最终验收：`ACCEPT`。** focused TS 14/14；005-A/B 回归 18/18；adapter 14/14；Rust lease 10/10；plugin 8/8；protocol 3/3；`ARCHITECTURE_VALID`。独立复核 `ACCEPT-WITH-P2`（无 Blocker/P1）。accepted 拓扑现为 **38/12**。`default.toml` 未改。12-005 / 03-012 / 13-004 / 10-003 / 27-008 整页仍 blocked。

## 1. 功能与目标

JS 能走 internal factory 对已验收 005-C 表发 capabilities / apply / assert / revoke：

1. `createTauriHostSandboxPort({ getBridge })` 只暴露四方法。
2. apply / revoke 先跑 005-A / 005-B Domain compile；非法 **invoke=0**，抛 `SANDBOX_INPUT_INVALID`。
3. typed bridge → `host_sandbox_*_v1` → `HostState.sandbox`（005-C `SandboxLeaseState`）。
4. 成功：apply/revoke 回九键 snapshot；assert 回四键 bounded fact；capabilities 回诚实四键。失败回 005-C 九码 + ITEM-02 `HOST_*`。
5. 实现期间 accepted 拓扑仍是 **34/11**。**本页 accepted 后**才写 **38/12**。default16 不变。

### 1.1 控制顺序

```text
createTauriHostSandboxPort({ getBridge })
→ compileApply | compileRevoke | 本页闭集 assert/capabilities
→ getBridge().hostSandboxApply|Assert|Revoke|Capabilities
→ plugin:prologue-host|host_sandbox_*_v1
→ lib.rs handler → HostClock.now_ms → SandboxLeaseState
→ schema-1 envelope
```

- factory 依赖闭集只有 `getBridge`（A-F 式）。
- `getBridge` 返回 `{ hostSandboxCapabilities, hostSandboxApply, hostSandboxAssert, hostSandboxRevoke }`。
- Host 独立闭集 decode，不信 JS 已校验。
- `now_ms` 只来自 `HostClock.sample().monotonic_ms`。无 JS `Date`。
- handshake 必须 `sandbox.bind_transport`（与 receipt/fence 同 attested 三字段）。
- `lib.rs` `policy()` 必须为九个 `SANDBOX_*` 写 005-C 臂；禁止掉进 `_`。
- 幂等 / TTL promote / restart 清空 / 16384 / mint：复用 005-C，不另发明。

### 1.2 输入输出（写死）

| 方法 | JS 输入 | Host | JS 可见输出 |
|---|---|---|---|
| `apply` | 005-A 六键 | 005-C `apply` | 九键 snapshot |
| `revoke` | 005-B 三键 | 005-C `revoke` | 九键 snapshot |
| `assert` | **不是** 005-B Domain 五键。闭集五键 `schemaVersion, ref, rootRef, mode, expectedCapabilityDigest` → 005-C `assert_active` | 四键 fact `{schemaVersion, leaseVersion, ref, status}`（`status` 仅 `active`） |
| `capabilities` | `{schemaVersion:1}` | 不读行、不谈 OS | `{schemaVersion:1, hostSandboxVersion:"host-sandbox-v1", osAdapter:"none", provenBoundaries:[]}` |

- `ref`=`ExactRef<"sandbox-lease">`；`rootRef`=`ExactRef<"authorized-root">`；digest **原样绑定**，无预像。
- JS 只见 ExactRef / 安全 enum / digest / monotonic 整数 / 空 `provenBoundaries`。**无 path / argv / origin / URL / owner / OS profile。**
- 无 JS `inspect`。005-C Rust `inspect` 仍只给测试与未来 same-command。
- extra-key / `origin` / `path` / `execute` / `executorRef` / 005-B 的 `policyReceiptRef`/`effectRef`/`dispatchFenceRef` 出现在 **JS assert** = `SANDBOX_INPUT_INVALID`，invoke=0。
- JS assert 成功 fact **不能**授权后续独立 touch。same-command 仍开。
- `osAdapter` 必须是字面 `"none"`；`provenBoundaries` 必须是空数组。任一非空或其它字面 = 本页失败（冒充 OS isolation）。

### 1.3 非目标

`PrologueHost` field、第五 IPC、`permissions/default.toml`、public `host/tauri.ts`、API Report、OS profile / `sandbox-exec` / `crates/prologue-sandbox`、`executorRef`、发明 digest 预像、005-B Domain assert 经 JS、查 `AuthorizedRootState` / PolicyReceipt / fence 表、开放写或命令 Tool、标 12-005 / 03-012 / 13-004 / 10-003 / 27-008 ready、占用 `FX-ITEM-12-003` / `017`。

## 2. 必要背景与系统边界

| 已验收 | 本页怎么用 |
|---|---|
| 02-016 §4.1 四 command / ACL / factory | 原样登记 |
| 02-016 §4.3 十七路径 | **本页唯一领取**；12-005 整页不得领 |
| 005-A/B Domain | apply/revoke compile；禁止另写比较 |
| 005-C 表 | 权威；本页只加 `handle` + `HostState` + 四 command |
| 10-003-A-F | factory / handshake bind / `policy()` 臂 / 34→38 姿势 |

ITEM-12 拥有 Port / 行 / handler 语义。ITEM-02 拥有 shared 十七路径。无 12→10→12 环。无网。

## 3. 架构位置与调用链

```text
future 03-012 execute / 13-004 touch（本页不实现）
→ createTauriHostSandboxPort().capabilities|apply|assert|revoke
→ ITEM-02 typed bridge / prologue-host:host-sandbox
→ SandboxLeaseState
```

无 public facade。`@prologue/sdk/host/tauri` 仍 `unavailable`。本页 **不解** `BLOCK-03-012-02` 整行：execute 还要 HTTP / ledger / per-touch / origin。

## 4. 技术逻辑

### 4.1 允许修改

**02-016 §4.3（必须全写；4 command 故 17 路径，不是 fence 的 16）：**

1. `packages/sdk/src/host/contract.ts`（**零** `PrologueHost` field；只许 type re-export）
2. `packages/sdk/src/host/manifest.ts`（加 `host-sandbox@1` 四 command）
3. `packages/sdk/src/host/tauri/bridge.ts`（四 method + invoke + decode）
4. `packages/sdk/src/host/tauri/adapter.ts`（`COMMAND_BY_CAPABILITY` + `COMMANDS`；**不**实例化 factory）
5. `packages/sdk/test/item-02/tauri-host-adapter.contract.test.ts`（34→38，11→12）
6. `crates/prologue-host-contract/src/lib.rs`（`COMMAND_NAMES`/`FULL_COMMAND_IDS` 38；`CAPABILITY_COMMANDS` 12；code-unit 序：`host_sandbox_apply_v1` / `assert` / `capabilities` / `revoke` 插在 `handshake_v1` 与 `journal_append_v1` 之间；capability `host-sandbox@1` 插在 `file-read@1` 与 `permission-snapshot-relation@1` 之间）
7. `crates/prologue-host-contract/tests/fixtures/protocol-v1.bundle.json`
8. `crates/prologue-host-contract/tests/protocol_v1.rs`
9. `crates/prologue-host-tauri/build.rs`
10. `crates/prologue-host-tauri/permissions/host-sandbox.toml`
11. `.../autogenerated/commands/host_sandbox_capabilities_v1.toml`
12. `.../autogenerated/commands/host_sandbox_apply_v1.toml`
13. `.../autogenerated/commands/host_sandbox_assert_v1.toml`
14. `.../autogenerated/commands/host_sandbox_revoke_v1.toml`
15. `.../autogenerated/reference.md`
16. `crates/prologue-host-tauri/src/lib.rs`（`mod sandbox;` + `HostState.sandbox` + handshake `bind_transport` + 四 `#[tauri::command]` + `generate_handler!` 四项 + `policy()` 九臂）
17. `crates/prologue-host-tauri/tests/plugin_contract.rs`

**ITEM-12 语义（本页点名）：**

```text
packages/sdk/src/policy/ports/host-sandbox-port.ts
packages/sdk/src/host/tauri/host-sandbox.ts
packages/sdk/test/item-12/p0/host-sandbox-port.test.ts
packages/sdk/test/fixtures/item-12/host-sandbox-port.v1.json
crates/prologue-host-tauri/src/sandbox.rs
crates/prologue-host-tauri/tests/item_12_sandbox_lease.rs
docs/items/ITEM-12-policy-sandbox/contract.md
docs/items/ITEM-12-policy-sandbox/behavior.md
docs/items/ITEM-12-policy-sandbox/README.md
docs/items/ITEM-12-policy-sandbox/work-orders/WO-ITEM-12-005.md
docs/items/ITEM-12-policy-sandbox/work-orders/WO-ITEM-12-005-D.md
docs/items/ITEM-02-runtime-host-storage/work-orders/WO-ITEM-02-016.md
```

**机械 34→38 断言（只改 len / 四名字出现，不改编排）：**

```text
crates/prologue-host-tauri/tests/item_10_dispatch_fence.rs
crates/prologue-host-tauri/tests/item_12_policy_receipt.rs
crates/prologue-host-tauri/tests/item_12_permission_snapshot_relation.rs
crates/prologue-host-tauri/tests/item_03_model_network.rs
crates/prologue-host-tauri/tests/item_13_file_mutation_queue.rs
crates/prologue-host-tauri/tests/item_16_checkpoint_snapshot.rs
```

禁止改 `permissions/default.toml`、`authorized-root.toml`、`policy-receipt.toml`、`permission-snapshot-relation.toml`、`file-read.toml`、`dispatch-fence.toml`、public `host/tauri.ts`、package/API Report、005-A/B 产品源、`crates/prologue-sandbox`、`FX-ITEM-12-003` / `014` / `015` / `017`。fixture `FX-ITEM-12-019`。

### 4.2 Port 与错误

```ts
interface HostSandboxPort {
  capabilities(input: unknown): Promise<HostSandboxCapabilitiesSnapshotV1>;
  apply(input: unknown): Promise<SandboxLeaseSnapshotV1>;
  assert(input: unknown): Promise<SandboxLeaseAssertFactV1>;
  revoke(input: unknown): Promise<SandboxLeaseSnapshotV1>;
}
```

抛出对象 exact keys=`code,retry,recovery,operation`。`operation∈{capabilities,apply,assert,revoke}`。九码 retry 抄 CTR-ITEM-12-021。`HOST_RESPONSE_INVALID` / `HOST_CAPABILITY_MISSING` / `HOST_COMMAND_MISSING` / `HOST_TRANSPORT_UNAVAILABLE` 保持 ITEM-02 owner。clock 失败用已有 `CLOCK_UNSAFE`。snapshot / fact / capabilities 按键 copy/freeze。

`sandbox.rs` 增加 `handle(state, transport_id, payload, "capabilities"|"apply"|"assert"|"revoke")`：`authority_for` → `now_ms` → 表方法或诚实 capabilities。去掉仅因无 command 而存在的 `#[allow(dead_code)]`。assert 在 Host 再 decode §1.2 五键后调已有 `assert_active`。不查 root/receipt/fence 表。

ACL toml 抄 `dispatch-fence.toml`：set `host-sandbox` = 四个 `allow-host-sandbox-*-v1`（字面见 02-016）。generated command toml 抄 `dispatch_fence_issue_v1.toml`。

`plugin_contract.rs`：`COMMAND_NAMES.len()==38`；`CAPABILITY_COMMANDS.len()==12`；`host-sandbox.toml` 与 default16 / root4 / receipt3 / relation4 / file-read4 / dispatch-fence3 pairwise disjoint；`DEFAULT_COMMAND_NAMES.len()==16` 且 default.toml 字节集不变。

`item_12_sandbox_lease.rs`：删「名字不得含 `host_sandbox`」；改为 `len()==38` 且四名字都在；表回归仍绿；至少一条 handshake bind 后 `handle`/`invoke` apply 得九键且无 path。

`adapter.ts` capability 探针 command = `plugin:prologue-host|host_sandbox_apply_v1`。

## 5. Contract

### CTR-ITEM-12-023

**Surface：** `HostSandboxPort` + `createTauriHostSandboxPort` + 四 Tauri command + `HostState.sandbox`。无 public export。无 `PrologueHost` field。CTR-ITEM-12-005 Port/OS/same-command 仍 candidate。

**输入 / 输出：** apply=005-A 六键 → 九键 snapshot；revoke=005-B 三键 → 九键 snapshot；assert=§1.2 五键 → 四键 fact；capabilities=`{schemaVersion:1}` → 诚实四键。JS 无 path。

**稳定错误：** 005-C 九码 + existing `HOST_*` / `CLOCK_UNSAFE`。本页不发 `SANDBOX_MODE_UNSUPPORTED` / `SANDBOX_CAPABILITY_CHANGED` / `SANDBOX_APPLY_FAILED` / `SANDBOX_CLEANUP_UNCERTAIN`。

**Mock / 消费方：** focused `FX-ITEM-12-019` + plugin 38/12。Mock 不能证明 OS isolation。03-012 / 13-004 不得把本页当 execute/touch 已通。

**版本：** `1`。第五 command / Host field / 改 default16 / 发明 digest / 非空 `provenBoundaries` / 把 005-B Domain 五键写成 JS assert 为 breaking。本页 accepted 后 accepted 拓扑是 38/12。

## 6. 行为与边界

- 只有 `prologue-host:default`：四 command 在 handler / mint 前 deny。
- 显式 `prologue-host:host-sandbox` 且 advertised：四 command 可达；不自动获得 root / receipt / fence / file-read / touch / network。
- restart / 新 `HostState`：旧 ref `SANDBOX_LEASE_NOT_FOUND`（005-C）。同进程 handshake 只 rebind，不把 `apply` 当 renew。
- N/A：secret。不 persist Store。无 `Date`。不发明 digest。
- `danger_full_access` 只是存储的 mode，不是 bypass；capabilities 仍 `osAdapter="none"`。
- 并发：复用 005-C 同一 mutex。revoke winner 后 JS assert=0。

## 7. 验收

`host-sandbox-port.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-12-019",contractVersion:1,cases:[...]}`。不得写成 `FX-ITEM-12-003` 的 16/8 oracle。

至少：Port apply 合法 `workspace_write`；extra-key invoke=0；revoke；assert 成功四键；revoke 后再 assert=`SANDBOX_LEASE_REVOKED` 且 `never/fix_input`；JS assert 送 005-B 五键或 `executorRef` invoke=0；capabilities `osAdapter="none"` 且 `provenBoundaries=[]`；无 `inspect` 方法；`HOST_CAPABILITY_MISSING` 原样；`COMMAND_NAMES.len()==38`；capability 12；default16 不变。组合：005-A/B Domain 回归仍绿；005-C 表回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-12/p0/host-sandbox-port.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-12/p0/apply-sandbox-intent.test.ts packages/sdk/test/item-12/p0/sandbox-lease-intent.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-02/tauri-host-adapter.contract.test.ts
cargo test -p tauri-plugin-prologue-host --test item_12_sandbox_lease -- --nocapture
cargo test -p tauri-plugin-prologue-host --test plugin_contract -- --nocapture
cargo test -p prologue-host-contract --test protocol_v1 -- --nocapture
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 四 command 经 Port 到达 005-C 表；ACL toml explicit-only 且与 default16 等 pairwise disjoint
- [x] capabilities 诚实 `none` + 空 boundaries；无 path；不发明 digest；不建 `prologue-sandbox`
- [x] 上列命令 exit 0；本页产品测试拓扑 38/12；12-005 / 03-012 / 13-004 / 10-003 整页仍 blocked

## 8. 失败与恢复

需要第五 command、Host field、改 `default.toml`、实现 OS/`sandbox-exec`、发明 digest、把 005-B Domain 五键当 JS assert、把 12-005 / 03-012 / 13-004 / 10-003 / 27-008 整页标 ready、或声称解了 `BLOCK-03-012-02` 整行时停止。

apply 在 mint 前失败为零 lease。TTL/revoke/restart 后旧 ref 不复活。本页无外部 touch，无自动重放。

## 9. 开工顺序

1. 确认本页 `ready/ready`、005-C / 02-016 / A-F `done`。12-005 整页保持 `incomplete/blocked`。
2. 先登记十七路径 + `HostState` + `handle`，再写 Port 与 focused 测试。实现期间文档不得把 38/12 写成当前 accepted。
3. 12-005 / 03-012 / 13-004 / 10-003 保持 blocked。
