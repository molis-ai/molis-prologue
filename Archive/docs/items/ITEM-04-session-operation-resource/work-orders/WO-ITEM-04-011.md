# WO-ITEM-04-011 技术任务书

> 本页是 ACT-ITEM-04-011 **父页**；父页设计状态仍为 `incomplete`、执行状态仍为 `blocked`，不得新建 `04-011-A`。已验收 leftover 是 `Item04Storage::attach` + `item04-storage-v1` schema gate，以及 **Host fail-closed get/commit**（`CTR-ITEM-04-112` / `FX-ITEM-04-122` / accepted 51/17）。fail-closed 子切片已 `ready/done/accepted`，不再是可执行 leftover。本 leftover remaining unique 是 native Session ledger；**KEEP_BLOCKED**。不得把 attach/handle/fail-closed 包装成 native Session ledger，不得写 Session/Operation/Event 表，不得 `commitMany`，不得向 JS 暴露 connection/SQL/path，不得把 04-011、014-A、03-019 或 05-012 整页标 ready。

> **2026-08-25 current scope correction：** 为执行 module-local core 与主链优先 Goal，本父页原 ResultResource staged encryption / publish / read 子闭包由 [`WO-ITEM-04-024`](./WO-ITEM-04-024.md) 接管；其唯一平台前置为 [`WO-ITEM-02-036`](../../ITEM-02-runtime-host-storage/work-orders/WO-ITEM-02-036.md)。历史“禁止 `04-011-A`”继续有效，但不再解释为禁止新的、完整纵向 WO。下文所有 ResultResource Store target，以及与它混合的 `resourceLifecycleCases`、Resource mutants/matrix/DoD、historical 10-file allowlist、1099/240/16 counts、argv和执行顺序，均为**完全 superseded、不可执行的历史设计背景**；不得从中领取文件或拼装current acceptance。当前唯一Store事实源是024/`CTR-ITEM-04-120`/`BEH-ITEM-04-041`。011剩余只拥有Session/Operation native ledger、Event/wake、复用024唯一retention/control owner的purge/GC真实ciphertext cleanup和consistent recovery window；依赖稳定后必须用新的JIT设计整页替换§7～§9 current acceptance，方可从`incomplete/blocked`进入ready。该拆分不得削弱key-first、atomic publish、restart或recovery语义。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-04` / `ACT-ITEM-04-011` 父页 |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 边界 | 下列 Host fail-closed leftover 子切片已 `ready/done/accepted`；父页 native ledger 不解锁 |

## leftover remaining unique（011 Host fail-closed get/commit）

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-04` / `ACT-ITEM-04-011` leftover Host fail-closed get/commit |
| 子切片设计状态 | `ready` |
| 子切片执行状态 | `done` |
| 父页状态 | `incomplete / blocked`；本子切片不得改父页状态 |
| 前置 | `WO-ITEM-02-032` `ready/done`；leftover attach `ready/done` |
| Contract / Behavior / fixture | `CTR-ITEM-04-112` / `BEH-ITEM-04-033` / `FX-ITEM-04-122` |
| 迁移分类 | `适配复用`：复用 `WO-ITEM-13-006` / `CTR-ITEM-13-058` 的 Host fail-closed typed command、explicit ACL、internal factory 与稳定错误模式；不复制 vendor 代码 |
| accepted 拓扑 | **51 commands / 17 capabilities**；`default16` 仍为 16 |

### 目标与复杂度必要性审查

**用户结果：** Host 能准确声明并显式授权 `item04-session@1`；内部 ITEM-04 调用方能通过两条 typed command 到达 Rust handler。由于 Session native ledger 尚不存在，合法请求必须稳定失败，不能假成功、fallback 到 AtomicStore、attach 或 Memory。

- **当前必须：** 按 `WO-ITEM-02-032` 已冻字面登记两 command、explicit ACL、bridge、internal factory 与 fail-closed handler；用闭集请求和 `FX-ITEM-04-122` 证明非法输入 effect=0、合法输入 handler 可达但 persist=0。
- **可以延后：** §5.3 `CanonicalRecord` codec、Session 表、真实 get/commit、`inspect_session_command`、多表 transaction 与 receipt。只有 native Session 唯一写路径和 schema/codec 被 Contract 接受后才重新评估。
- **应当删除于本切片：** `PrologueHost` field、public factory export、SessionP0ApiV1/attach/handle wrapping、generic invoke、第三 command、Host-private `item04_*` 假 ledger、Session/Operation/Event 表、`commitMany`、新字母 WO。

### 冻结 topology 与完整调用链

| 项 | 冻结字面 |
|---|---|
| capability | `item04-session@1` |
| get command / method | `plugin:prologue-host\|item04_session_get_v1` / `item04SessionGet` |
| commit command / method | `plugin:prologue-host\|item04_session_commit_v1` / `item04SessionCommit` |
| factory | `createTauriItem04SessionPort`，只从 source-internal `packages/sdk/src/host/tauri/item04-session.ts` 导出 |
| ACL | `prologue-host:item04-session` = `allow-item04-session-get-v1` + `allow-item04-session-commit-v1` |
| composition | internal factory；不加 `PrologueHost` field；不从 `packages/sdk/src/host/tauri.ts` export |

`COMMAND_NAMES` / `FULL_COMMAND_IDS` 按 code-unit 排序，把两 command 放在 `host_sandbox_revoke_v1` 与 `journal_append_v1` 之间。`CAPABILITY_COMMANDS` 按 capability id 排序，把 `item04-session@1` 放在 `host-sandbox@1` 与 `model.network@1` 之间。bridge methods 只追加为 index 49 / 50，不重排既有 0～48。

```text
future ITEM-04 internal consumer（本切片不创建）
→ createTauriItem04SessionPort.getSession|commitSession
→ JS exact-own-data closed request validation
   ├─ invalid / origin / path / fetch / extra key → RUNTIME_OPTIONS_INVALID，getBridge/invoke=0
   └─ valid → TauriBridge.item04SessionGet|item04SessionCommit
→ adapter/manifest advertise item04-session@1 exact command membership
→ default Tauri bridge typed invoke
→ Tauri explicit prologue-host:item04-session ACL
   ├─ 未授权 → existing Host transport deny，Rust handler=0
   └─ 已授权 → item04_session_get_v1|item04_session_commit_v1
→ item04_session::handle exact decode
→ STORAGE_UNAVAILABLE（after_restart / reopen_runtime）
→ Session table / Item04Storage persist / SQL / codec calls = 0
```

无 public facade、无 generic invoke、无 `PrologueHost` field。factory 的 direct consumer 在本切片只有 focused test；真实 Runtime/Session composition 仍等 native ledger Contract，不能把 source-internal factory 存在写成 Session 持久化已通。

## 5. Contract

### CTR-ITEM-04-112 Host fail-closed get/commit

**Surface：** optional `item04-session@1`、上表两 typed commands/methods、explicit `prologue-host:item04-session` ACL、source-internal `createTauriItem04SessionPort`。不新增 package export、API Report、public `@prologue/sdk/session` value 或 `PrologueHost` field。

**输入 / 输出：** factory 两方法都只接收 closed own enumerable data `{schemaVersion:1,sessionId}`。`sessionId` 长度 `1..256`，仅 safe ASCII，必须匹配 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`。JS bridge 外层固定 `{schemaVersion:1,payload:<request>}`。本切片没有成功输出；合法 get/commit 均返回稳定错误，Session read/write/SQL/codec=0。

**稳定错误：** 非 plain object、accessor/inherited/Proxy failure、缺键、多键、unknown schema、非法 `sessionId`、caller supplied `origin` / `path` / `fetch` / generic invoke 均为 `RUNTIME_OPTIONS_INVALID`（`never` / `fix_input`），并在 bridge/handler 前 effect=0。合法请求到达 handler 后为 `STORAGE_UNAVAILABLE`（`after_restart` / `reopen_runtime`），persist=0。ACL 未授与 transport failure 继续使用既有 Host transport code；畸形 Host envelope 继续 `HOST_RESPONSE_INVALID`。不发明 `SESSION_UNAVAILABLE`。

**Mock / 消费方：** `FX-ITEM-04-122` 驱动 JS focused fake bridge；Rust `item_04_session` 测试真实 Tauri ACL/handler 路径。Mock 只证明闭集输入、call count 与错误投影，不能证明 ACL、native durability 或 Session persist。当前无 Runtime/public consumer；后继只能在 native ledger Contract accepted 后消费。

**版本：** request/capability/command/permission 均为 `1`，Host protocol 仍 `1.0`。改 command/method/sessionId grammar/ACL membership、写入 default16、加入第三 command、公开 factory/Host field或启用真实成功输出，均须 ITEM-02 + ITEM-04 Contract review；不得由实现者静默扩张。

## 6. 控制顺序、风险与失败边界

1. Factory 先 exact-own-data 校验并 fresh-copy/freeze `{schemaVersion,sessionId}`；校验失败不得调用 `getBridge`。
2. Bridge 只用固定 command 常量构造 wire envelope；caller 不能提供 command、origin、path、fetch 或 invoke function。
3. Tauri ACL 与 default16 独立；只有显式 `prologue-host:item04-session` 才能到 handler。item04-session 不自动获得 default/root/receipt/relation/file/sandbox/network/execute-program。
4. Rust 再验证 schema 与 closed payload；合法值也只返回 `STORAGE_UNAVAILABLE`。不得调用 `Item04Storage::attach`、`StorageTransactionHandle`、SQLite、`SessionP0ApiV1` 或任何 persist API。
5. 并发与幂等：N/A；本切片无成功效果、无 state、无 command ledger。任意并发合法调用各自稳定失败，persist=0。
6. crash/restart/recovery：N/A；无 effect 可恢复、无 unknown outcome、无自动 replay。`after_restart/reopen_runtime` 只描述稳定错误策略，不声称重启后成功。
7. 日志/error/Debug 不得含 session body、secret、绝对路径、SQL、owner 或 caller 未授权字段；`sessionId` 不进入 error context。
8. 回滚是移除本切片新增 command registration/ACL/factory/handler；不得回滚或改写既有 49/16、default16 或用户改动。

## 7. 精确实现 allowlist

产品与生成文件：

```text
crates/prologue-host-contract/src/lib.rs
crates/prologue-host-tauri/build.rs
crates/prologue-host-tauri/src/lib.rs
crates/prologue-host-tauri/src/item04_session.rs
crates/prologue-host-tauri/permissions/item04-session.toml
crates/prologue-host-tauri/permissions/autogenerated/commands/item04_session_get_v1.toml
crates/prologue-host-tauri/permissions/autogenerated/commands/item04_session_commit_v1.toml
crates/prologue-host-tauri/permissions/autogenerated/reference.md
crates/prologue-host-tauri/permissions/schemas/schema.json
packages/sdk/src/host/tauri/item04-session.ts
packages/sdk/src/host/tauri/bridge.ts
packages/sdk/src/host/tauri/adapter.ts
packages/sdk/src/host/manifest.ts
```

新测试、fixture 与 protocol fixture：

```text
packages/sdk/test/item-04/item04-session-host.test.ts
packages/sdk/test/fixtures/item-04/item04-session-host-v1.json
packages/sdk/test/item-02/tauri-host-adapter.contract.test.ts
packages/sdk/test/item-03/model-network-host-port.test.ts
crates/prologue-host-tauri/tests/item_04_session.rs
crates/prologue-host-contract/tests/fixtures/protocol-v1.bundle.json
crates/prologue-host-contract/tests/protocol_v1.rs
```

只允许把既有 topology 断言的 `49` / `16` 机械改为 `51` / `17`（不得改其它行为）的回归文件：

```text
crates/prologue-host-tauri/tests/item_03_model_network.rs
crates/prologue-host-tauri/tests/item_03_network_address.rs
crates/prologue-host-tauri/tests/item_03_planted_resolver.rs
crates/prologue-host-tauri/tests/item_03_route_profile.rs
crates/prologue-host-tauri/tests/item_10_authorization_grant.rs
crates/prologue-host-tauri/tests/item_10_dispatch_fence.rs
crates/prologue-host-tauri/tests/item_12_permission_snapshot_relation.rs
crates/prologue-host-tauri/tests/item_12_policy_receipt.rs
crates/prologue-host-tauri/tests/item_12_sandbox_lease.rs
crates/prologue-host-tauri/tests/item_13_execute_program.rs
crates/prologue-host-tauri/tests/item_13_file_mutation_queue.rs
crates/prologue-host-tauri/tests/item_13_file_write.rs
crates/prologue-host-tauri/tests/item_13_patch_bind.rs
crates/prologue-host-tauri/tests/item_13_patch_heave.rs
crates/prologue-host-tauri/tests/item_13_patch_held_path.rs
crates/prologue-host-tauri/tests/item_13_patch_lease_capture.rs
crates/prologue-host-tauri/tests/item_13_patch_lock.rs
crates/prologue-host-tauri/tests/item_13_patch_next.rs
crates/prologue-host-tauri/tests/item_13_patch_preflight.rs
crates/prologue-host-tauri/tests/item_13_patch_proposal.rs
crates/prologue-host-tauri/tests/item_13_patch_queue_match.rs
crates/prologue-host-tauri/tests/item_13_patch_result_snapshot.rs
crates/prologue-host-tauri/tests/item_13_patch_scan.rs
crates/prologue-host-tauri/tests/item_13_patch_seal.rs
crates/prologue-host-tauri/tests/item_13_patch_swap.rs
crates/prologue-host-tauri/tests/item_13_patch_write_path.rs
crates/prologue-host-tauri/tests/item_13_staged_patch.rs
crates/prologue-host-tauri/tests/item_16_checkpoint_capture.rs
crates/prologue-host-tauri/tests/item_16_checkpoint_lookup.rs
crates/prologue-host-tauri/tests/item_16_checkpoint_snapshot.rs
crates/prologue-host-tauri/tests/item_24_secret_scan.rs
crates/prologue-host-tauri/tests/plugin_contract.rs
crates/prologue-storage/tests/item04_storage_attach.rs
crates/prologue-storage/tests/model_network_dispatch_claim.rs
crates/prologue-storage/tests/model_network_dispatch_promote.rs
crates/prologue-storage/tests/secure_use_token_consume.rs
```

设计文档：

```text
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-011.md
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
```

## 8. Denylist

- 除上列精确路径外全部禁止；尤其禁止 `crates/prologue-storage/src/sqlite.rs`、`crates/prologue-storage/src/item04.rs`、Cargo manifests/lock、`packages/sdk/src/host/contract.ts`、`packages/sdk/src/host/tauri.ts`、package/API Report、`docs/product/{requirements,architecture}.md`、roadmap、Plan 与其它 WO。
- `permissions/default.toml` 必须 byte-identical；`DEFAULT_COMMAND_NAMES.len()==16` 与 default16 membership 不改。
- generated `permissions/autogenerated/reference.md` 与 `permissions/schemas/schema.json` 必须同时登记两 command 和 `item04-session` permission set；不得只更新一边，也不得改其它 command/set membership。
- 不新增 Session/Operation/Event 表、codec、ledger、generic invoke、public factory/Host field、第三 command、`04-011-A` / `032-A` / `007-PUBLIC` / `014-C`。
- 不运行整 crate `cargo fmt`，不使用带下划线的数字字面，不修改无关断言或 rustfmt。

## 9. FX-ITEM-04-122 与直接验收

fixture root 固定为 `{schemaVersion:1,fixtureId:"FX-ITEM-04-122",contractVersion:1,cases:[...]}`，case id 与顺序固定为：`get-legal-unavailable`、`commit-legal-unavailable`、`get-extra-key`、`get-origin`、`commit-path`、`commit-fetch`、`get-session-id-empty`、`get-session-id-non-ascii`、`get-session-id-too-long`、`factory-generic-invoke`。后八项 bridge/invoke count=0；前两项 bridge count=1、code=`STORAGE_UNAVAILABLE`。Rust 另证未授 ACL 时 handler=0，显式 ACL 时合法 get/commit 各 handler 可达，且 persist/SQL/Item04Storage count=0。malformed Host success/error envelope 由 focused test 另断言 `HOST_RESPONSE_INVALID`，不增加 fixture row。

在仓库根目录直接运行；除最后一个 repository-wide docs gate 外均应 exit 0：

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/item04-session-host.test.ts packages/sdk/test/item-02/tauri-host-adapter.contract.test.ts packages/sdk/test/item-03/model-network-host-port.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --noEmitOnError --target ES2024 --lib ES2024,DOM --module NodeNext --moduleResolution NodeNext --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --forceConsistentCasingInFileNames --resolveJsonModule --skipLibCheck false --types node,vitest/globals packages/sdk/src/host/tauri/item04-session.ts packages/sdk/src/host/tauri/bridge.ts packages/sdk/src/host/tauri/adapter.ts packages/sdk/src/host/manifest.ts packages/sdk/test/item-04/item04-session-host.test.ts
cargo test --locked --manifest-path crates/Cargo.toml -p tauri-plugin-prologue-host --test item_04_session -- --test-threads=1
cargo test --locked --manifest-path crates/Cargo.toml -p tauri-plugin-prologue-host --test plugin_contract -- --test-threads=1
cargo test --locked --manifest-path crates/Cargo.toml -p prologue-host-contract --test protocol_v1 -- --test-threads=1
cargo test --locked --manifest-path crates/Cargo.toml -p prologue-storage --test item04_storage_attach -- --test-threads=1
node scripts/check-architecture.mjs --verify-only
node scripts/check-docs.mjs
```

`check-docs.mjs` 必须运行；若仅命中本切片开工前已存在、且不属于四份允许文档的历史失败，逐项报告但不得扩修。任何新增 04-011 / CTR-112 / BEH-033 / README 投影错误都必须在本 allowlist 内修正后才能交付。

### leftover Host DoD

- [x] `COMMAND_NAMES` / `FULL_COMMAND_IDS` / build list含两 command，49/16 → 51/17；排序不变量保持。
- [x] `item04-session@1` 只含 get/commit；explicit ACL 两 permission；generated reference + schema 同时闭合 command/set 枚举；default16 byte-identical。
- [x] `createTauriItem04SessionPort` 只含 get/commit，闭集验证在 bridge 前；不从 `host/tauri.ts` 导出、不加 `PrologueHost` field。
- [x] 未授 ACL handler=0；显式授 ACL 时合法请求 handler=1、`STORAGE_UNAVAILABLE`、persist/SQL/Item04Storage=0。
- [x] extra key / `origin` / `path` / `fetch` / caller generic invoke / 非法 `sessionId` = `RUNTIME_OPTIONS_INVALID`，bridge/invoke=0 或 handler 前拒绝。
- [x] `FX-ITEM-04-122`、JS/Rust focused、plugin contract、protocol v1、attach 回归与 architecture 通过；docs gate 无本切片新增错误，仓库历史失败如实报告。
- [x] actual diff 只含 allowlist；无 Session 表/codec/ledger/attach wrapping/第三 command/字母 WO/rustfmt；父页仍 `incomplete / blocked`。

**验收结论（2026-08-24）：** Host fail-closed 子切片 `ready/done/accepted`。JS 3 files / 48 tests、isolated strict TypeScript、Rust item04 4 tests、plugin contract 8 tests、protocol 3 tests、attach 1 test与 architecture 全绿；fresh scoped review Blocker/P1=`0/0`。真实 Session native ledger、成功读写、真实消费者体验与用户验收仍未交付，父页保持 `incomplete / blocked`。

## leftover（011 剩余 unique：Item04Storage::attach）

**2026-08-24 attach leftover 核对（已 `ready/done`）：** wrapping leftover-pin handle 当 native Session ledger **过薄**。wrapping AtomicStore reopen **过薄**。codec-only `session.rs` **微 WO**。dedicated 多表 txn / 真实 Host persist **仍不能冻**；仅上方 fail-closed Host 子切片现为 `ready/ready`。Host-private `item04_*` Session 表 **禁止**。本 attach 已交付 crate-internal `Item04Storage::attach`：必须先对 namespace `item04-storage` 应用 step `item04-storage-v1`，再消费 handle。禁止 `04-011-A`。不得 Session 行。

```text
SqliteStore + StorageTransactionHandle
→ schema::inspect(owner, "item04-storage")
→ current_version==1 且 integrity==sha256("item04-storage-v1") 才 attach
→ Item04Storage（opaque；不 Clone；不 Serialize；Debug 无 path/SQL）
→ 无 schema / 错 step / 他 owner = RUNTIME_OPTIONS_INVALID
→ JS/command=0；sqlite.rs 无 item04_sessions / item04_operations / session.core 表
```

- attach 消费 leftover-pin handle 的 owner digest，**不是** Session ledger，**不是** 多表 txn，**不是** Host command。
- schema gate 走已验收 `schema::apply`；本 leftover 不改 `schema.rs` 既有 migration bytes，不新增 item04 Session 表。
- 禁止 JS Port / Tauri command / `PrologueHost` field / package / API Report。
- 禁止 `04-011-A`。不得占用 `FX-ITEM-04-021` / `113`～`120`。

**CTR-ITEM-04-111。** fixture `FX-ITEM-04-121`。不得占用 `FX-ITEM-04-021` / `113`～`120`。

允许修改：

```text
crates/prologue-storage/src/lib.rs
crates/prologue-storage/src/item04.rs
crates/prologue-storage/tests/item04_storage_attach.rs
packages/sdk/test/fixtures/item-04/item04-storage-attach-v1.json
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-011.md
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/product/architecture.md
```

禁止改 host-tauri、JS Port、package.json、API Report、Runtime、handle 产品、`immediate` 签名、`schema.rs` 既有 bytes。不得新建 `04-011-A` / `014-C`。数字字面不得下划线。

### leftover 验收

`item04-storage-attach-v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-04-121",contractVersion:1,cases:[...]}`。至少：

1. `attach-ok`：apply `item04-storage-v1` 后 attach 成功；namespace/step/schemaVersion exact
2. `attach-without-schema`：未 apply → `RUNTIME_OPTIONS_INVALID`
3. `attach-wrong-step`：apply 其它 step → `RUNTIME_OPTIONS_INVALID`
4. `reopen`：`open(path)` 后 attach 仍成功
5. `cross-owner`：owner A schema 对 owner B attach=`RUNTIME_OPTIONS_INVALID`；A 仍成功
6. `js-no-command`：JS/host 无 `Item04Storage` / `item04-storage` / `attach_item04` command；`COMMAND_NAMES.len()==49`
7. `no-session-table`：`sqlite.rs` / `item04.rs` 无 `item04_sessions` / `item04_operations` / `session.core` 表

```bash
cargo test --locked --manifest-path crates/Cargo.toml -p prologue-storage --test item04_storage_attach -- --test-threads=1
cargo test --locked --manifest-path crates/Cargo.toml -p prologue-storage --test storage_transaction_handle -- --test-threads=1
node scripts/check-architecture.mjs --verify-only
git diff --check -- crates/prologue-storage/src/lib.rs crates/prologue-storage/src/item04.rs crates/prologue-storage/tests/item04_storage_attach.rs packages/sdk/test/fixtures/item-04/item04-storage-attach-v1.json docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-011.md docs/items/ITEM-04-session-operation-resource/contract.md docs/items/ITEM-04-session-operation-resource/behavior.md docs/items/ITEM-04-session-operation-resource/README.md docs/product/architecture.md
```

### leftover DoD

- [x] crate-internal `Item04Storage::attach`；不 wrapping handle 当 Session ledger / Host command / 多表 txn
- [x] 无 schema / 错 step / 他 owner fail-closed；reopen 仍 attached
- [x] JS/command=0；无 item04 Session 表
- [x] `FX-ITEM-04-121` / `CTR-ITEM-04-111`；未占用 `FX-ITEM-04-021` / `113`～`120`
- [x] 04-011 整页仍 `incomplete / blocked`；无 `04-011-A`

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-04` / `ACT-ITEM-04-011` leftover `Item04Storage::attach` |
| 设计修订 | leftover remaining unique |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | leftover attach：apply `item04-storage-v1` 后 attach 成功；无 schema / 错 step / 他 owner fail-closed；reopen 仍 attached；JS/command=0；无 item04 Session 表；focused 1/1；handle 1/1；ARCHITECTURE_VALID；无 `04-011-A`；未占用 `FX-ITEM-04-021` / `113`～`120` |
| 优先级 / Milestone | `P0` / `M2` + native attach schema gate |
| 覆盖 | crate-internal `Item04Storage::attach` + `item04-storage-v1` schema gate。**不覆盖** Session ledger、Host ITEM-04 command、多表 txn、codec-only `session.rs` |
| 当前唯一 owner | ITEM-04 leftover native attach；不拥有 Host command / JS / package |
| canonical split | 011 leftover 只新增 attach gate；禁止 `04-011-A`；父页仍 blocked |

---

> 本页已完成逐任务 source 审计。**过期事实已纠正：** `crates/` 三成员 workspace 与 `WO-ITEM-02-008` 已 `ready/done`；WO-003～010 均 `done/accepted`。**仍缺** ITEM-04 semantic Host command/bridge、cross-process wake，以及 dedicated native Session/Operation 多表原子。`Item04Storage::attach` leftover 见上。第 4～7 节仍是闭环目标，不是本 leftover 授权。页首保持 `incomplete / blocked`。不得把本页标 ready。不得新建 `WO-ITEM-04-011-A`。**2026-08-23 leftover-check（03-010 leftover `structuredOutput.finalize` 之后）：KEEP_BLOCKED wrapping leftover-pin 当 native Session ledger。**

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-04` / `ACT-ITEM-04-011` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M2` |
| 当前唯一 owner | ITEM-04 native storage codec / transaction adapter；领域状态仍分别归 ACT-002～009，Host/Keychain/IPC 仍归 ITEM-02 |

## 0. 当前裁决与 exact blockers

### 0.1 裁决

ACT-011 的真实职责是：在 accepted `prologue-storage` transaction owner 内实现 ITEM-04 的 owner-bound native codecs、SQLite transaction mapping、encrypted ResultResource body、key-first purge、event durable wake hook和 consistent recovery read window，并用与 TypeScript/Memory adapter相同的 literal corpus证明 byte/behavior parity。

ACT-011 **不拥有** Session、Operation/Attempt、Event、ResultResource、retention或recovery的领域状态机；不拥有 public facade；不新增第二个 Host、Keychain、command ledger、event ledger、manifest、cursor、Clock、lease或recovery classifier。Rust只验证accepted canonical bytes/relations并执行持久副作用；所有postimage、event payload、manifest、安全摘要和classification都来自各自唯一source。

**2026-08-19 leftover：不能冻 `WO-ITEM-04-011-A`。字母 A 仍空。** `crates/` 现已存在只关闭 workspace 半边，不关闭 native Session ledger。对照 `03-012-S` / `012-T` / `02-023`：只有独立可观察半边 + 外国 blocker 可诚实标 out of scope 才能冻。对照 `05-007` leftover：把已验收产品再包一层不算半边。本 leftover 不是那种半边。因此本 WO 必须保持 `incomplete / blocked`。

### 0.2 exact blockers

| ID | exact gap | 唯一 owner | 最小修订与解锁条件 |
|---|---|---|---|
| `BLOCK-04-011-01` | 原文过期：`crates/Cargo.toml`、`Cargo.lock`、`prologue-storage` 已存在；`WO-ITEM-02-008` 为 `ready/done`。剩余不是「没有 crate」，而是 ITEM-04 attach / transaction / command 未冻结 | ITEM-02 `WO-ITEM-02-008` | **workspace 半边已关**。ACT-011 仍不得创建/改 Cargo manifest 或 lock |
| `BLOCK-04-011-02` | 原文过期：WO-003～010 均 `done/accepted`。剩余是 native mapping / Plan 10-file / Host seam，不是 TS source 不存在 | 对应WO-003～010 / ITEM-04 CTR与BEH owner | **TS source 半边已关**。ACT-011 只消费 accepted exports/canonical bytes；不得把 Memory 010 结果写成 native durability |
| `BLOCK-04-011-03` | Plan漏列ACT-003/004，但`operation.rs`必须消费single Operation aggregate、Attempt backlinks、proposal preimage与atomic commit semantics | ITEM-04 Plan / ACT-011 dependency owner | 增加ACT-003/004及CTR-ITEM-04-002为direct predecessors |
| `BLOCK-04-011-04` | Plan漏列ACT-006，但native event subscription需要ACT-006的cursor-aware compare-and-arm wake语义 | ITEM-04 Plan / ACT-011 dependency owner | 增加ACT-006/CTR-ITEM-04-004；冻结native wake producer与Host cancellation handoff |
| `BLOCK-04-011-05` | 原文过期：ACT-009 已 accepted 并生产 `FX-ITEM-04-007` / `FX-ITEM-04-011`。Plan 仍漏列 ACT-009 为 ACT-011 predecessor | ITEM-04 Plan / ACT-009 fixture owner | **fixture 半边已关**。将 ACT-009 列为 direct predecessor；ACT-011 不得成为第二 fixture producer。本 leftover 不改 Plan |
| `BLOCK-04-011-06` | 原文过期：ACT-010 已 `done/accepted` 并生产 `FX-ITEM-04-018`。剩余是 native 不得引用 Memory digest 声称 durability/encryption | ACT-010 / ACT-011 consumer mapping owner | **Memory suite 半边已关**。只消费其 schema/source pins；Memory capability不得当作native durability或encryption结论 |
| `BLOCK-04-011-07` | generic Atomic/Journal/Lease/Schema/SecureContent 与 `02-013` resource-ref typed txn 已 accepted。ITEM-02 leftover 已交付 opaque `StorageTransactionHandle`（`CTR-ITEM-02-022`）。ITEM-04 leftover 已交付 `Item04Storage::attach` + `item04-storage-v1` schema gate（`CTR-ITEM-04-111`）。**仍缺** Session/Operation native 多表 mapping / Host ITEM-04 command：attach 不是 Session ledger | ITEM-02 handle producer **已关**；ITEM-04 attach producer **已关**；native mapping / Host command 仍开 | 不得把 attach / handle 冒充 011 Session ledger。不得向 JS 暴露 connection/SQL/path |
| `BLOCK-04-011-08` | current AtomicStore只能一次提交一个logical record。`004-B`+`013` 只闭合 Operation+use 这一子集；Session dedicated txn、Event command+head、Resource publish 多表、purge+command 仍无法用多个generic calls原子完成 | ITEM-02 transaction owner + ITEM-04 semantic Port owner | 冻结第5节native transaction methods与TS semantic Port→Host mapping；禁止顺序双写或第二补偿ledger |
| `BLOCK-04-011-09` | current Journal没有full-lifetime event idempotency、logical sequence/prevDigest/head/command fact同事务 | ACT-005 + ITEM-02/ACT-011 event transaction owner | accepted event store Contract；在一个native transaction比较command、tail、append frame、更新head并保留command fact |
| `BLOCK-04-011-10` | current Journal没有跨Runtime/process wake；process-local notify会漏另一个进程append，read-end→arm存在lost wake | ACT-006 + ITEM-02 Host/plugin owner | 接受compare-head-and-arm协议、commit wake hook、spurious wake与reconnect/cancel semantics；durable page reader仍是真相 |
| `BLOCK-04-011-11` | **ITEM-02 登记半边已由 `WO-ITEM-02-032` 关闭**。本页 leftover Host fail-closed 产品由 `CTR-ITEM-04-112` 冻结为 `ready/ready`：两 command + explicit ACL + internal factory + handler stable error；当前 accepted 仍 **49/16**，本子切片 accepted 后目标 **51/17**。Session 表 / codec / real persist 仍缺 | ITEM-02 登记 **已关**；04-011 fail-closed 产品 ready；native ledger 仍开 | 只实现本页精确 allowlist。不得把 target 51/17 在产品 accepted 前写成 accepted；不得把 fail-closed 写成 Session ledger 已通 |
| `BLOCK-04-011-12` | fail-closed Port→wire→plugin→handler mapping 已由 `CTR-ITEM-04-112` 冻结；完整 semantic Port→native Session methods、成功输出与 composition consumer 仍没有 accepted mapping | ITEM-02 Host bridge + ITEM-04 composition owner | 本 leftover 只接通 stable `STORAGE_UNAVAILABLE`。真实 persist 前另做 Contract review；不得用 attach/AtomicStore/SessionP0ApiV1 填成功路径 |
| `BLOCK-04-011-13` | event wait cancellation/timeout如何跨IPC解除listener、transport loss如何reconnect均未冻结 | ACT-006 + ITEM-02 bridge/plugin owner | 接受request identity、cancel command或connection-owned cancellation、close/restart cleanup；native store不能自己发明AbortSignal |
| `BLOCK-04-011-14` | SecureContent仍只支持≤64KiB opaque write且无read，不能作为chunked ResultResource的key/AEAD/range store。该缺口已精确委托`WO-ITEM-02-036` | ITEM-02 key/crypto owner；02-036 | 02-036交付opaque wrapped-DEK authority与chunk AEAD；JS永不得收到key、nonce、path或未显式read的plaintext |
| `BLOCK-04-011-15` | destroy/inspect/cleanup半边已由`WO-ITEM-02-014`关闭；stage create/AEAD与atomic authority promotion由02-036→04-024 DAG接管 | ITEM-02 authority + ITEM-04 Store owner | 02-036 accepted后由04-024在publish transaction内promotion；response loss只能inspect，不得把014写成Resource Store |
| `BLOCK-04-011-16` | Plan五文件不含`lib.rs`，四个新module无法注册/供crate内consumer使用 | ITEM-04 Plan / ACT-011 file owner | 把`crates/prologue-storage/src/lib.rs`加入唯一allowlist，只做crate-private module registration |
| `BLOCK-04-011-17` | Plan五文件不含`schema.rs`，无法注册forward-only ITEM-04表/migration | ITEM-02 schema registry + ITEM-04 Plan | 接受`item04-storage-v1` migration step并允许最小修改`schema.rs`；不改既有migration bytes |
| `BLOCK-04-011-18` | retention/purge/GC硬塞`result_resource.rs`会混合immutable content与mutable control owner | ITEM-04 Plan / ACT-008 module owner | 增加`resource_retention.rs`，只实现accepted retention/reference/purge/GC native mapping |
| `BLOCK-04-011-19` | consistent recovery window硬塞`operation.rs`会把read-only cross-store projection变成Operation第二owner | ITEM-04 Plan / ACT-009 source Port owner | 增加`recovery_window.rs`，只在一个SQLite read transaction返回accepted bounded canonical rows |
| `BLOCK-04-011-20` | Plan没有native closed fixture output；测试若只从candidate生成expected会假绿 | ITEM-04 Plan / ACT-011 fixture owner | 接受`FX-ITEM-04-019`及第7.1节literal schema；ACT-011唯一生产local 240 rows，不复制upstream fixtures |
| `BLOCK-04-011-21` | `prologue-storage/Cargo.toml`未来dependency是否足够未知；本WO禁止改manifest | ITEM-02 WO-008 dependency owner | WO-008在accepted lock中预先提供SQLite/crypto/zeroize/serde/test所需依赖；缺失时回ITEM-02，不由ACT-011加包 |
| `BLOCK-04-011-22` | **attach constructor 半边已由本页 leftover `Item04Storage::attach` 关闭**（schema gate `item04-storage-v1`）。仍缺 resource key authority handle 与 Host generation/quarantine 校验 | ITEM-02 key handle + ACT-011 | leftover 只消费 transaction handle + schema inspect。key authority / Host generation 仍后继。不得接收raw DB path/connection/key provider callback |
| `BLOCK-04-011-23` | **TS 三 codec 半边已由 ACT-002 关闭**。ACT-011 仍无 native codec registry / bounds / byte parity。单独冻 native decode→encode 是微 WO，本 leftover 否决 | ACT-002 accepted source + ACT-011 codec owner | pin `session.core`/`session.command`/`session.create-claim` schema1 literal bytes与1MiB bound，Rust只验证/round-trip不重写state transition。不得单独开 codec 字母页 |
| `BLOCK-04-011-24` | **TS aggregate/proposal 半边已由 ACT-003/004 关闭**。native 一次 transaction 落 aggregate+command+references 仍缺 handle（见 07/08） | ACT-003/004 + ITEM-02 transaction | freeze exact codec/preimage/write-set；native commit只验证proposal preimage并一次transaction落aggregate+command+references。不得再切 004 单 CAS 包一层 |
| `BLOCK-04-011-25` | **TS event codec/journal 半边已由 ACT-005 关闭**。native command+head 同事务与 wake 仍开 | ACT-005 + ITEM-02/ACT-011 event transaction | freeze exact canonical frame bytes、stream key、head rules、inspect result；cursor仍由TS source owner mint/verify |
| `BLOCK-04-011-26` | TS Resource semantic半边已由ACT-007关闭；native chunk/index/AAD/AEAD/range已转为04-024唯一执行owner | ACT-007 + ITEM-02-036 + ITEM-04-024 | 04-024消费accepted schema/AEAD/atomic publish/range-integrity rules；011不再实现第二Resource Store |
| `BLOCK-04-011-27` | **TS use/purge gate 半边已由 004-B/008 + 013 关闭**。native reference 与 Operation commit 同事务仍缺 handle（见 07/08） | ACT-004/008 + ITEM-02 transaction | accepted operation-use open/close facts与resource purge gate；reference count不能从read后在第二transaction写 |
| `BLOCK-04-011-28` | key-first purge的DB state与Keychain effect无法在一个transaction；unknown outcome/cleanup resume未冻结 | ACT-008 + ITEM-02 key owner | 接受`active→purging→key-destroyed-cleanup-pending→purged`协议、inspect proof和no-auto-replay |
| `BLOCK-04-011-29` | GC candidate order/cursor/lease fencing、orphan authority和cleanup eligibility未accepted | ACT-008 | accepted semantic lease token→raw fence mapping、candidate key/order/eligibility digest与bounded batch |
| `BLOCK-04-011-30` | Recovery source要求Operation/Event/Resource old-or-new同一window，但current APIs只能顺序读 | ACT-009 + ITEM-02 transaction owner | 接受single read transaction API与第5.8节bounded opaque rows；classifier/application仍在TS |
| `BLOCK-04-011-31` | native stable error enum、SQLite/Keychain/crypto→public error conversion与safe context未冻结 | ITEM-02 central error owner + ITEM-04 CTR owner | 接受第4.10/5.9节closed internal classes和唯一mapping；禁止raw SQL/OS/path/key/cipher错误上浮 |
| `BLOCK-04-011-32` | cancel/timeout在sync Rust transaction开始前、进行中、commit后的语义未冻结 | ITEM-02 IPC lifecycle + each ITEM-04 Application | 接受pre-dispatch zero-call；dispatch后transaction old/new完成，caller只inspect/reconcile；native不假装回滚 |
| `BLOCK-04-011-33` | crash/receipt-loss检查API与real process restart harness未定义 | ACT-004～009 inspection owners + ACT-011 tests | accepted每个mutation的inspect key/receipt；第7节child process只在public transaction boundary crash，不在production放failpoint |
| `BLOCK-04-011-34` | multi-handle/multi-process concurrency、busy timeout、WAL checkpoint与lease clock source未形成ITEM-04 acceptance | ITEM-02 SQLite/Clock owner + ACT-011 | 复用WO-008 accepted WAL/FULL/BEGIN IMMEDIATE/Host Clock；fixture用barrier而非sleep猜winner |
| `BLOCK-04-011-35` | current source没有native descriptor/wire limits、unknown field/version、canonical integer/digest rules | ITEM-02 wire owner + ITEM-04 CTR | 接受closed DTO schema；Rust拒绝missing/extra/unknown discriminant、noncanonical integer/digest、oversize before effect |
| `BLOCK-04-011-36` | native fixture exact source pins、case counts、mutation kills和security scanning尚未登记 | ACT-011 test owner | 接受第7.1～7.4节：859 upstream rows + 240 local rows、16/16 mutants、known plaintext DB/WAL scan |
| `BLOCK-04-011-37` | current Plan validation cwd `.` 却省略`--manifest-path crates/Cargo.toml`，在真实repo必然找不到Cargo manifest | ITEM-04 Plan / validation owner | 将VAL-04-005替换为第7.7节exact argv，所有cargo命令用locked manifest path |
| `BLOCK-04-011-38` | ACT-016 batch producer、ACT-012/014 public composition与ITEM-30 migration consumer尚未冻结native capability handoff | 各downstream owner | downstream只消费accepted semantic Ports/capability receipt；不deep-importRust module、SQL/table/key/path或复制native owner |

**解锁顺序（2026-08-19 纠正）：** `WO-008` 与 `WO-003～010` 的 source 半边已关。下一真实门槛是 `ITEM-02 Host/transaction/key/wake/ITEM-04 command amendments accepted → ITEM-04 CTR/BEH 关闭 native mapping gap → Plan 接受 dependency/10-file/FX-019/argv → pin 全部完整 SHA → design review`。剩余外国 blocker 关闭前不得把设计状态改为 `ready`；execution 仍须等待 README 列出的真实前置全部 accepted。不得因 workspace 已存在而冻字母页。

### 0.3 2026-08-19 leftover 裁决（本轮结论）

对照 `03-012-S` / `012-T` / `02-023`：只有「独立可观察半边 + 外国 blocker 可诚实标 out of scope」才能冻字母页。对照 `05-007` leftover：把已有 PIPE 再包一层 public **过薄，不新建**。本 leftover 不是那种半边。本页页首保持 `incomplete/blocked`。**不建** `WO-ITEM-04-011-A.md`。字母 **A 仍空**。不得占用 `G`。不得把 `04-011` / `05-007` / `05-008` / `03-012` / `03-010` / `12-005` 整页标 ready。不得自动 replay。不得再切 Host-private 表冒充 durable Session ledger。

| 候选半边 | 裁决 | 理由 |
|---|---|---|
| Session open/reopen 经已验收 AtomicStore | **过薄，不新建** | `WO-ITEM-04-002` 已用 `session.core` / `session.command` / `session.create-claim` 走 generic `AtomicStore`（含 claim `0→1` / `1→2` 两次独立 CAS）。`WO-ITEM-04-010` 已 Memory `crashAndReopen`，且诚实 `processRestart=false`。把 002 repository 接到 008 `atomic::commit` 再 reopen SQLite，只是再包一层 002+008；`storage_conformance` 已证 generic Atomic persist。无新 ITEM-04 native surface。本页 §4.2 / §5.3：若继续 generic AtomicStore，`session.rs` 只留 codec/recovery helper |
| Operation aggregate 一次 CAS | **已关，不再切** | `WO-ITEM-04-004` 已单 `operation.aggregate` CAS。`004-B` + `WO-ITEM-02-013` 已在一次 `BEGIN IMMEDIATE` 内写 use + aggregate。再写 `operation.rs` 包一层 `atomic::commit` 无新可观察行为 |
| Native codec-only `session.rs` / `operation.rs` | **微 WO，不新建** | 禁止单函数 / 航海词孪生。decode→encode byte parity 不关本页 leftover。TS codec 已在 002/004 accepted |
| Dedicated Session / Operation native 多表事务 | **不能冻** | ITEM-02 opaque `StorageTransactionHandle` 与 ITEM-04 `Item04Storage::attach` 已交付；上方 Host fail-closed 两 command 也只返回稳定错误。仓库仍无 item04 Session 表 / codec / real persist。`atomic::commit` 仍一次一个 logical record。`02-013` 只是 resource-ref typed txn。§4.2：专用 single transaction 必须先改 CTR/Port/Host mapping，不能由执行者选择 |
| Host-private `item04_*` 表冒充 Session ledger | **禁止** | 同 `012-R`。generic Atomic 可被 JS `atomic_commit_v1` 写入；再切假表不是 durable Session owner |
| Event wake / Resource chunk AEAD / recovery window | **不能冻** | item04-session fail-closed commands 不提供 compare-and-arm、chunk 流式 AEAD或single read snapshot；这些外国 producer 仍缺。当前 accepted 49/16，本子切片只把 target 推到 51/17 |

外国事实仍缺（关不了本 leftover）：

| 缺口 | 唯一 owner | 当前事实 |
|---|---|---|
| opaque `StorageTransactionHandle` + 多表一次 commit | ITEM-02 handle producer 已关（008 leftover / `CTR-ITEM-02-022`）；ITEM-04 attach 已关；多表 mapping 仍开 | handle + BEGIN IMMEDIATE / read-snapshot + attach 已存在。无 item04 Session 表/codec/多表 commit；`commitMany` 明确未做 |
| ITEM-04 semantic Host command / bridge / ACL | ITEM-02 Host protocol + ITEM-04 semantic owner | `02-032` topology registration 已关；上方 fail-closed child `ready/ready`。default16 不变。真实 success / native mapping 仍开 |
| cross-process compare-and-arm wake | ACT-006 + ITEM-02 plugin | Journal 有 retained identity / `inspectAppend`（`02-004-A`），无 process wake hook |
| chunked ResultResource AEAD / range | ITEM-02 crypto + ACT-007/011 | `02-014` 只关 key-first destroy/inspect/cleanup。SecureContent 仍 ≤64KiB 且无 read。无 stage/chunk/publish native |
| Plan 10-file / `FX-ITEM-04-019` / Cargo argv | ITEM-04 Plan | Plan ACT-011 仍五文件、漏 003/004/006/009 predecessor、无 `FX-019`。本 leftover 不改 Plan |
| one-window recovery read | ACT-009 + ITEM-02 transaction | 009 classifier 已 TS accepted；native 不能顺序读多个 public repository 拼窗口 |
| 真实多进程 lease/crash harness | ITEM-02 `WO-ITEM-02-011` | 仍 `ready/blocked`（P1）。不得用 Memory reopen 冒充 process restart |

与 `03-012-S` 的差别：`012-S` 能领已登记的四 command 接到已验收 P/Q 表，并把 HTTP/ledger/三态标 out of scope。Session native persist 不能把 transaction handle、多表原子、Host ITEM-04 command 诚实标 out of scope，还声称交出可重启 Session ledger。

在上表闭合前 **不建** `WO-ITEM-04-011-A.md`，不把 A 标 ready。不得 live Host execute。不得自动 replay。不得占用 `G`。**本页仍 `incomplete/blocked`，不得标 ready。**

### 0.4 2026-08-23 leftover 核对（03-010 leftover structuredOutput.finalize 之后；KEEP_BLOCKED）

03-010 leftover remaining unique 已关：dispatched `resources.create` 后 duck-type `structuredOutput.finalize` leftover-pin `{schemaVersion, resultRef}`。本轮再核 04-owned native Session ledger：

- wrapping leftover-pin `structuredOutput.finalize` 当 native Session ledger **过薄**。finalize 是 ITEM-03 ModelCall factory 缝，不是 04 native persist / Host command。
- wrapping AtomicStore reopen 当 native Session ledger **过薄**（2026-08-19 已否决）。`WO-ITEM-04-002` 已走 generic AtomicStore；`WO-ITEM-04-010` Memory `crashAndReopen` 诚实 `processRestart=false`。`storage_conformance` 已证 generic Atomic persist。
- wrapping 002 repository 接到 008 `atomic::commit` **过薄**。`atomic::commit` 仍一次一个 logical record。无新 ITEM-04 native surface。
- native codec-only `session.rs` / `operation.rs` **微 WO，不新建**。decode→encode byte parity 不关本页 leftover。仓库仍无 `session.rs`。
- Dedicated Session / Operation native 多表事务 **不能冻**。ITEM-02 leftover 已交付 `StorageTransactionHandle`。仓库仍无 `Item04Storage::attach` / item04 表 / Host ITEM-04 command。`02-013` 只是 resource-ref typed txn。无 `commitMany`。
- Host-private `item04_*` 表冒充 Session ledger **禁止**。
- Event wake / Resource chunk AEAD / recovery window **不能冻**。default 16 仍是 Atomic/Journal/Lease/Schema/Secure。plugin additive 不含 Session/Operation/Event/Resource/recovery command。无 `item04-storage-v1`。
- **KEEP_BLOCKED。** 禁止 `04-011-A`。字母 **A 仍空**。不得占用 `G`。不得把本页标 ready。本 leftover 不改 Plan / CTR / BEH。

012-A / 012-B / 013 / 015 / 016：deps 仍不够独立观察 unique。native read window / HMAC / Port.list / outer purge 仍开；012 leftover 已否决再拆 hasMore / snapshotDigest / queryDigest / `012-K`；012-B 前置 012-A 仍 blocked；013 一致观察 / production read 仍绑 011；015 绑 011 + ITEM-26 staging；016 绑 011 + ITEM-13 ACT-009。03-010 leftover 不关这些。本轮 **不 leftover-check** 这些页、**不冻** unique。

### 0.5 2026-08-24 leftover 核对（ITEM-02 StorageTransactionHandle leftover 之后；KEEP_BLOCKED）

ITEM-02 leftover 已关 `BLOCK-04-011-07` producer：opaque `StorageTransactionHandle` + BEGIN IMMEDIATE / read-snapshot。本轮再核 04-owned native Session ledger：

- wrapping leftover-pin handle 当 native Session ledger **过薄**。handle 是 ITEM-02 attach 缝，不是 Session/Operation 表或 Host ITEM-04 command。
- wrapping AtomicStore reopen / 002→008 `atomic::commit` **过薄**（2026-08-19 已否决）。
- Dedicated Session / Operation native 多表事务 **不能冻**。当时仍无 `Item04Storage::attach` / item04 表 / Host ITEM-04 command。
- **当时 KEEP_BLOCKED。** 禁止 `04-011-A`。字母 **A 仍空**。不得把本页标 ready。

### 0.6 2026-08-24 leftover 核对（014-A leftover SessionRecoverP0PartialV1 之后；冻 attach）

014-A leftover type-only persist+recover Partial 已关。本轮再核 04-owned native attach：

- wrapping leftover-pin handle 当 native Session ledger **过薄**。
- wrapping leftover-pin type-only Partial 当 attach **过薄**。
- codec-only `session.rs` **微 WO**。
- Dedicated 多表 txn / 真实 Host persist **仍不能冻**；fail-closed typed command 由后继 0.7 单独冻结。
- **剩余 unique 现可独立观察：** handle 已在；schema apply 已在；无 `Item04Storage`；无 `item04-storage-v1` gate。本 leftover 领取 attach。禁止 `04-011-A`。
- 本 leftover **不**关闭 native Session ledger。页首保持 `incomplete / blocked`。

### 0.7 2026-08-24 leftover 核对（02-032 item04-session topology 之后；fail-closed Host 产品 ready）

ITEM-02 leftover remaining unique `WO-ITEM-02-032` 已关 `BLOCK-04-011-11` 登记半边。本轮把 04-owned Host 能力收缩成可独立观察的 fail-closed 产品：

- wrapping leftover-pin attach 当 native Session ledger **过薄**。
- wrapping leftover-pin SessionP0ApiV1 当 Host command **过薄**。
- 只把 02-032 登记重写成文档仍然 **过薄**；但复用 Item 13 的 typed bridge + explicit ACL + fail-closed handler，可直接观察未授权 handler=0、授权 handler=1、稳定错误和 persist=0，因此是独立产品切片。
- Session 表 / codec-only `session.rs` / 多表 txn / 真实成功输出 **仍不能冻**，且不阻塞 fail-closed 子切片。
- **leftover Host fail-closed 子切片 `ready/ready`；父页仍 `incomplete/blocked`。** 禁止 `04-011-A`。

### 0.8 leftover remaining unique（2026-08-24；fail-closed get/commit 已 `ready/done/accepted`；KEEP_BLOCKED）

attach leftover 与 Host fail-closed leftover 均已关。本 leftover remaining unique **不是**再包 factory / 第三 command。

| 候选半边 | 裁决 | 理由 |
|---|---|---|
| wrapping leftover-pin attach / handle / fail-closed 当 native Session ledger | **过薄** | persist=0。`STORAGE_UNAVAILABLE` 不是 Session get 成功路径 |
| wrapping `SessionP0ApiV1` 当 Host command / `createTauriItem04SessionPort` | **过薄** | 014-A leftover type-only 已关。fail-closed factory 已存在 |
| wrapping Session application `get` 走 fail-closed Port | **过薄** | 会把稳定失败写成 Session persist 已通 |
| native codec-only `session.rs` / `operation.rs` | **微 WO，不新建** | decode→encode 不关本 leftover。TS codec 已在 002/004 accepted |
| Dedicated Session / Operation native 多表事务 / 真实成功输出 | **不能冻** | 无 item04 Session 表 / codec / `commitMany`。ITEM-02 多表 mapping 仍开 |
| Host-private `item04_*` 表冒充 Session ledger | **禁止** | 同 `012-R`。不得切假表 |
| 第三 command `inspect_session` | **禁止** | fail-closed 闭集只有 get/commit |

**leftover remaining unique exact：** item04 Session/Operation native 表 + codec + 多表一次 commit；semantic Port→native 成功映射与 composition consumer；resource key authority / Host generation；cross-process compare-and-arm wake；chunked ResultResource AEAD；one-window recovery read；Plan 10-file / `FX-ITEM-04-019` / Cargo argv。这些外国事实关不了本 leftover。

**KEEP_BLOCKED。** 禁止 `04-011-A`。字母 **A 仍空**。不得占用 `G`。不得把本页标 ready。本 leftover 没有新产品 allowlist、没有新 CTR/FX。不得把 014-A / 012-A / 03-019 / 05-012 整页标 ready。迁移分类=fail-closed leftover 已 `适配复用`；本 remaining unique 不冻（native Session ledger=`全新实现`，须 ITEM-02 transaction/key/wake amendment）。

## 1. 功能与目标

### 1.1 最终用户结果

桌面App使用Prologue Runtime时，Session/Operation/Event/ResultResource在进程退出、response loss和重新启动后仍保持一个可证明的old-or-new持久结果：同command不会重复产生Attempt/Event/Resource；并发writer由CAS/lease/transaction裁决；大正文分块加密且range read逐块验证；purge先销毁key authority再清理ciphertext；recovery status从一个consistent window分类，而不是拼接撕裂快照。

Runtime JS只看accepted semantic Port、safe receipt/ref/event/status。它看不到数据库路径、SQL、raw lease fence、Keychain account、key、nonce、ciphertext、native handle或Tauri command ID。

### 1.2 本任务唯一交付

- `prologue-storage`内ITEM-04固定codec/table/transaction实现；
- encrypted staged ResultResource与verified range reader已转由`WO-ITEM-04-024`，不再属于011 execution allowlist；
- event durable append/head/command与native wake hook；
- retention/reference/key-first purge/GC transaction mapping；
- one-transaction recovery read window；
- 一个closed native parity fixture和一个Rust integration test；
- 零public SDK surface、零领域state machine、零第二Host owner。

### 1.3 明确非目标

- 不实现/修改Session、Operation/Attempt、Event、Resource、Retention或Recovery reducer、public snapshot、cursor、classifier或error policy。
- 不修改Tauri plugin/bridge/ACL/manifest、TypeScript Port/application、package export/API report；它们必须作为accepted前置存在。
- 不创建Rust workspace、不新增dependency、不改Cargo manifest/lock/rust-toolchain。
- 不实现Provider、Tool、Model、Goal、Agent、UI、product table、telemetry、audit、filesystem、shell、network或generic blob API。
- 不接受raw path/SQL/connection/key/callback/arbitrary JSON/`Vec<serde_json::Value>`/unbounded bytes。
- 不用多个顺序commit、process-local mutex、last-write-wins、timer轮询、auto retry或cleanup补偿伪装事务闭环。
- 不把compile、Memory mock、synthetic key或fixture结果描述成真实Keychain、Tauri sandbox或跨进程安全保证。

## 2. 必要背景与系统边界

### 2.1 requirement / architecture anchors

| Anchor | 本任务必须守住的事实 |
|---|---|
| `R-07`、`KIT-03`、`AC-6`、`AC-24` | native与Memory执行同Contract/oracle；deterministic failure injection；Mock不冒充真实Host |
| `S-01`～`S-08` | Host是secret/文件/命令/加密存储最终边界；owner隔离；deny fail closed；日志/错误无secret/正文/path |
| `M-07` | SQLite/Keychain/系统I/O只在Host/native adapter；Domain/Application不做I/O |
| `REL-02`、`REL-03` | crash-safe、可恢复、未知副作用不自动重放；跨版本schema只能forward migration |
| architecture §4/§7 | `App adapter → facade → application/domain → Port → Host/native → receipt/event`，Rust不能成为public shortcut |
| architecture §16 | 每个resource一个写owner；并发用CAS/lease/queue；large body只走ResultResource；事件/错误仅bounded safe summary |

### 2.2 唯一 owner矩阵

| Fact / surface | 唯一 owner | ACT-011角色 |
|---|---|---|
| RuntimeIdentity/owner namespace/Clock/SQLite core/Keychain/Host protocol | ITEM-02 | consume opaque verified handles；不复制validator或command map |
| Session records/commands/claim codec与transition | ACT-001/002 | native codec parity + owner-bound atomic durability |
| Operation/Attempt aggregate/proposal/command/use refs | ACT-003/004 | proposal preimage validation + one native commit；不构造postimage |
| canonical event intent/frame/sequence/cursor | ACT-005 | durable event transaction；cursor/payload仍由source encode/decode |
| subscription buffer/reconnect/cancel | ACT-006 | compare-and-arm wake hook；不保存consumer offset/ack |
| ResultResource manifest/chunk/index/head/read semantics | ACT-007 | ciphertext/tables/publish/range integrity；不改manifest meaning |
| retention/reference/purge/GC eligibility | ACT-008 | native control/reference/authority transaction mapping |
| recovery observation/classification/status | ACT-009 | one consistent raw-safe window；不分类或写回 |
| Memory parity/fault schedule | ACT-010 | consume accepted suite pins only；不继承Memory capability claims |
| native codecs/tables/transactions/local fixture | ACT-011 | 本任务唯一production owner |
| public/testing facade与batch/migration | ACT-012/014/016、ITEM-30 | downstream semantic consumers；不能deep-importnative |

### 2.3 producer / consumer

| Producer | accepted后提供 | ACT-011消费方式 |
|---|---|---|
| ITEM-02 WO-008及最小amendments | locked workspace、SQLite core、schema registry、opaque transaction/key handles、Host protocol/bridge/wake | attach existing owner；不创建第二pool/key service |
| ACT-002 | 3 Session codecs、command/claim facts、59-row fixture | byte-exact Rust decode/encode/relations；同fixture rerun |
| ACT-003/004 | Operation aggregate/proposal/repository/lease/use refs、104-row application fixture | one fenced native commit；no reducer copy |
| ACT-005/006 | event codec/store/reader/subscriber/wake、208 rows | append/read/inspect/head + compare-and-arm hook |
| ACT-007 | Resource stage/index/manifest/read Port、136 rows | encrypted stage/publish/range implementation |
| ACT-008 | retention/reference/purge/GC Ports、128 rows | control/reference/key-first transactions |
| ACT-009 | recovery source/classifier/status、224 rows | readWindow storage side；classifier remains TS |
| ACT-010 | parity manifest and testing capability truth | source pin/schema only；native local240 rows另由ACT-011生产 |

真实downstream是ITEM-02 Host plugin/bridge composition、ACT-012/014/016与ITEM-30。它们只消费accepted TypeScript Port或versioned Host capability，不消费Rust struct、table名、connection、path或key authority。

## 3. 架构位置与调用链

### 3.1 current source pins

| Source | SHA-256 | 审计结论 |
|---|---|---|
| root `AGENTS.md` | `9ec4f5490330206013503e6967609897809a74f2d4892765831411cf4d5399f5` | Host/single-owner/WO/write边界 |
| `requirements.md` | `01c4215e5a4de6f058185e98ad2c03b7108ee2201b4482e0234cfb8b152c70fc` | R-07/KIT-03/security/reliability anchors |
| `architecture.md` | `7a334b5adb192bc016cc999b157a1a85386071e72ecf255780ac2a394d31e35d` | call chain、ResultResource、CAS、unknown outcome |
| ITEM-04 Plan | `a023c68912f97416ef29540b8096b68b7c2c007fd90620a88f04096c753106c2` | ACT-011 intent正确；deps/files/fixture/argv不闭合 |
| ITEM-04 Contract | `2c696f27ba54368fcc9d7d94d87e056e7714560fbde6236cdb03f818bbbe91dd` | CTR-001～007为上层target；native Contract缺失 |
| ITEM-04 Behavior | `baf57d1350b3d008c969533f2d7fcea477647e8d22e81447eeac05c8876af65e` | native transaction/crash/wake/key semantics未闭合 |
| WO-003～010 | `cbb922ee42f32599822eba13d8bfc6cd33ed95675b95568e8ee031ee012c94a9` / `43cbcecad9ea25b94d00a1991c43ad21de785043f7c718743e1a89be6ce33928` / `3b3ae8a0160fb2a3ea45c2cd43129295b8d4decd770b15e7970efa76c1ad01d1` / `b8898d18d7950a89a90f94edd40b172c34dbaed3bf6881854ef2974db6ed4acb` / `4a6d4d5ade89fd1deeddc91c6fca61b44a0a9ddd9ef65958a9e07d88a2fe51d6` / `93d6873791fea1a7508f863f3a33bc25c3c4850223b87530131b6b464d62c92b` / `c42b3b6012931d55f64e582951ed709b2fd4b3263d42e24153333fa9caf0265a` / `a025b7907a3737cb2558db896c779e4bb70e2aa9716b1d843c8fc0703bd60cf2` | 003～010均尚未accepted execution source |
| ITEM-02 Plan/Contract/Behavior | `dbd58b1f73e1918381f72c5ed9825425c90593f0ccd5346c81c395f7cfceb871` / `58ef4bce754b45abaaa67a51ab142513ca62f77ee02254df7484813e584c601b` / `05ae1a6fff8201ad03e949addf7bf13106bf21941f353e9a692d05518c821e71` | generic stores/Host truth；无ITEM-04 native seam |
| ITEM-02 WO-008 | `13f052dbbf29d304b12a7fcc01d953b9a596b9ca9c7dbb0373ab4fbe6267d103` | Rust workspace唯一producer；design-ready、execution blocked |

以上是本次设计审计preimage，不是execution acceptance。解锁review必须对真实accepted source、fixture和tests逐项重算完整SHA；任一漂移先重审API/codec/case counts，不按“latest”选择。

### 3.2 target module职责

| 文件 | 唯一职责 | 禁止生产 |
|---|---|---|
| `src/lib.rs` | crate-private注册8个ITEM-04 modules；只暴露给Host plugin所需narrow surface | public SDK、raw connection、generic invoke |
| `src/schema.rs` | forward-only `item04-storage-v1`表/index/constraint注册 | 改旧migration、领域default、destructive downgrade |
| `src/session.rs` | Session三codec/record relation parity与owner-bound transaction wrapper | Session reducer、Clock/Keychain、第二command truth |
| `src/operation.rs` | Operation aggregate/command/resource-use fenced commit与read/inspect | Operation/Attempt transition、event/terminal body |
| `src/event_journal.rs` | event command/tail/frame/head append、read、inspect和wake commit hook | cursor codec、subscription queue、consumer offset |
| `src/result_resource.rs` | **已被当前scope correction supersede，不再创建**；production实现归04-024的`item04_result_resource.rs` | 011第二Resource Store owner |
| `src/resource_retention.rs` | retention control/reference/purge ledger、key-first/cleanup/GC transaction | manifest rewrite、Session purge policy、Operation reducer |
| `src/recovery_window.rs` | one read transaction内返回bounded accepted canonical rows/counts/generation | classifier、resume/retry/reconcile/cleanup |
| `tests/fixtures/item-04-storage-v1.json` | source pins + literal 240 native schedules/expected safe facts | secret/body/path、candidate-generated expected |
| `tests/item_04_storage.rs` | loader、independent codec/preimage/SQL/crash/concurrency/security oracle | production hook、第二codec/reducer、unbounded snapshot |

### 3.3 唯一调用链

```text
App adapter / public facade
→ accepted Session / Operation / Event / Resource / Retention / Recovery application
→ accepted semantic Port (owner already bound; no path/key/SQL)
→ accepted typed Host bridge command + capability/ACL admission
→ plugin validates runtime/owner/request/cancel identity
→ Item04Storage attached to existing ITEM-02 StorageTransactionHandle + ResourceKeyAuthorityHandle
→ fixed native codec/relation validation
→ SQLite read snapshot or BEGIN IMMEDIATE transaction
→ compare idempotency / revision / sequence / fence / state / reference preimages
→ one commit or zero commit
→ key authority effect only at accepted purge boundary
→ closed native receipt / event wake hint / safe canonical read rows
→ bridge validates and maps stable error
→ application validates accepted postimage and returns public receipt/event/ref/status
```

禁止shortcut：JS不能调用table/SQL；Rust不能构造Domain postimage；plugin不能解析Provider/Tool/Model payload；Resource read不能经SecureContent generic API；Recovery不能依次调用多个public repositories；test不能用raw SQL作为候选success path。

## 4. 技术逻辑

### 4.1 attach / startup / migration控制顺序

1. Host plugin先完成accepted handshake、verified owner namespace、capability/ACL与schema compatibility；ACT-011不接收caller owner string。
2. 取得source-owned opaque storage transaction handle和resource key authority handle；任一不存在即Host capability failure，不能fallback到Memory或JS file store。
3. schema registry检查`item04-storage-v1`；newer schema fail closed，older schema只能由ITEM-02 migration owner在current lease/fence下升级。
4. `Item04Storage::attach`验证两个handle属于同owner/Host generation且未quarantined；不打开path、不创建pool、不采样JS Clock。
5. 预备prepared statements/codec registry；不扫描、不修复、不执行Domain transition、不清理orphan。
6. 返回crate-private cloneable handle；clone共享同一process-owned core/owner/key authority，不能换namespace。
7. Runtime startup若需recovery，只显式调用`read_recovery_window`；read-only后交ACT-009分类，Provider/Tool/dispatch/purge calls exact0。

### 4.2 Session native mapping

- Rust消费accepted `session.core`、`session.command`、`session.create-claim` schema1 canonical bytes；先验证owner/envelope/kind/id/revision/codec/valueDigest，再做decode→encode byte parity。
- Session transition、Clock采样、Host provision/destroy stage仍由accepted ACT-002 Application/Repository拥有。Rust不根据state决定下一state。
- create claim 0→1→2、core、command facts仍按accepted ACT-002 transaction choreography。若上游决定继续使用generic AtomicStore，`session.rs`只提供codec/recovery window adapter；若决定专用single transaction，必须先改CTR/Port/Host mapping，不能由执行者选择。
- same command/fingerprint返回原committed receipt；same command ID different fingerprint=`IDEMPOTENCY_CONFLICT`；foreign/missing同形；corrupt先于not-found。
- bytes最大1,048,576；command/claim较小exact bounds由ACT-002 source pin。任何oversize在transaction前拒绝。

### 4.3 Operation / Attempt / resource-use mapping

1. bridge交付accepted closed `OperationCommitRequest`，包含opaque canonical aggregate before/after bytes、before/after digests、expected revision、command identity/fingerprint/stage/receipt、current semantic lease proof和closed resource-use delta。
2. native先验证owner、codec、Operation/Attempt refs/backlinks、before digest、after revision exactly `+1`或accepted no-op replay；不计算transition。
3. `BEGIN IMMEDIATE`后重读aggregate/command/lease/reference facts；任何preimage变化按accepted error退出，writes0。
4. 验证resource-use refs是accepted proposal write-set的一部分、max32、unique/order exact；open/close reference与aggregate+command fact在同一transaction。
5. 写aggregate、command/stage/receipt及reference rows；commit一次。事件intent若source选择outbox式projection，只能写Operation aggregate内accepted immutable intent，不直接append第二store。
6. response lost后按command ID+fingerprint inspect；proved committed返回original receipt，absent可由caller明确重试，conflict/corrupt/unknown不得auto replay。

### 4.4 canonical Event transaction与wake

- stream physical key exact为`prologue:event:v1:<ownerNamespaceDigest>:<streamId>:<generation>`；owner digest永远来自attached handle。
- `append_event`在一个transaction内：检查full-retained `(owner,stream,generation,eventId)` command fact → compare tail generation/sequence/prevDigest →验证accepted event frame canonical bytes/digest → insert entry → update head → insert command receipt → commit。
- sequence范围`1..9223372036854775807`；first prevDigest null；其后sequence=`tail+1`且prevDigest=tail digest。不得从row count/MAX推断，也不得由consumer传physical offset。
- same eventId/same intent fingerprint/frame digest返回原event receipt；changed fingerprint/frame=`IDEMPOTENCY_CONFLICT`；gap/overflow/head relation损坏fail closed。
- read page只在one read snapshot按sequence asc返回`1..200` entries，验证每帧digest/chain；cursor由ACT-005 application基于accepted generation/sequence mint，不由Rust返回raw physical offset。
- commit后更新process wake epoch并通知已armed waiter；`compare_and_arm`必须先在同一accepted protocol比较durable head再注册，消除read-end→arm gap。跨进程append如何触发/轮询由ITEM-02 Host owner冻结；wake可spurious、无event truth、无ack/consumer offset。

### 4.5 ResultResource staged encryption / publish / read（历史target；current归04-024）

1. `begin_stage`在transaction内检查command/head revision/capacity，向accepted key authority创建owner/resource/stage-bound authority；只持opaque authority handle/digest，不持exportable key。
2. plaintext chunk只在Host native call stack存在；固定最大chunk `262144` bytes，总resource上限由accepted capability且不得超过`1073741824` bytes，open stages fixed bounded。
3. 每chunk使用unique nonce/sequence与accepted AEAD，AAD绑定owner digest、stage/resource ID、chunk index、command fingerprint和codec version；DB只保存ciphertext、nonce/tag、plaintext length和accepted chunk digest。
4. same stage/index/expectedDurableBytes/same digest replay同receipt；changed bytes、gap、future index、overflow或wrong stage authority fail closed。append transaction不让stage可见为published。
5. `finalize_stage`建立fixed 512-entry index pages/root和content digest；manifest仍不可见。
6. `publish`是唯一visibility linearization：重检stage complete、command、head CAS、session/attempt fences、expected bytes/content/index/manifest digests，在一个transaction写immutable manifest/index/head/command并标stage published。不得分步写head后补command。
7. range read先读取manifest/index snapshot，再逐chunk用authority解密、验证AEAD/chunk digest/index root/content relation，仅copy所需range；单次range最大`4194304` bytes。任何失败不返回partial plaintext。
8. body、ciphertext、nonce、tag、authority、chunk list、stage、path均不进入public receipt/event/error/log。

### 4.6 accepted canonical preimages：Rust只复核，不另发明

| Fact | exact source domain separator / rule |
|---|---|
| Session command | `prologue-session-command-v1\0`；command ID `prologue-session-command-id-v1\0`；changed fields `prologue-session-changed-fields-v1\0` |
| Operation command | `prologue-operation-command-v1\0`；command ID `prologue-operation-command-id-v1\0`；mutation lease `prologue-operation-mutation-lease-v1\0` |
| Event payload/intent/frame | `prologue.event-payload.v1\0` / `prologue.event-intent.v1\0` / `prologue.canonical-event.v1\0` |
| Resource command | `prologue.result-resource.command.v1\0` |
| Resource chunk/index/manifest | `prologue.resource.chunk.v1\0` / `prologue.resource.index-page.v1\0` / `prologue.resource.index-root.v1\0` / `prologue.resource.manifest.v1\0` |
| Retention mutation/purge/GC key | `prologue-result-resource-retention-value-v1` / `prologue-result-resource-set-retention-input-v1` / `prologue-result-resource-purge-input-v1` / `prologue-result-resource-gc-candidate-key-v1` |
| Recovery observation/classification/state | `prologue-recovery-observation-v1` / `prologue-recovery-classification-v1` / `prologue-recovery-status-state-v1` |

Rust不得用`serde_json::to_vec`默认object order、locale、Debug string、SQL row order或native struct memory layout产生这些digest。每个preimage必须消费accepted literal canonical bytes；native-only row/index无public digest，不创建第二domain separator。任何source separator/field/order变化先由原owner version review。

### 4.7 retention、reference、key-first purge与GC

- retention control独立revision；immutable content manifest不改写。`set_retention` transaction比较expected control revision+command fact，写新control/receipt。
- Operation resource-use open/close与Operation aggregate同transaction写reference rows；Resource purge只做atomic reference gate，永不通过先count再delete猜空闲。
- `prepare_published_purge`一次transaction完成reference close gate、control CAS到`purging`、purge command fact/guard。`RESOURCE_IN_USE`不返回consumer refs/count。
- transaction commit后调用key authority destroy。success proof必须绑定owner/ref/manifest/purge guard/authority revision且`keyDestroyed=true`；response loss先inspect，绝不再create/destroy猜结果。
- proof committed后DB记录`key-destroyed-cleanup-pending`；此刻Resource永不可读。ciphertext cleanup可重复，最终记录`purged`；重启不重建authority。
- orphan stage也使用authority+eligibility digest+semantic GC lease；published与orphan namespaces不可互换。
- GC scan固定stable candidate key升序、limit `1..100`、cursor绑定owner/scope/snapshot generation/last key。lease只授权scanner，不替代每个candidate的control/reference CAS。
- old lease holder takeover后下一native call在writes前`LEASE_LOST`；no boolean/process mutex substitute。

### 4.8 consistent recovery read window

- `read_recovery_window`开启一个SQLite read transaction，固定schema generation/owner/scope；同window读取bounded Operation aggregate bytes、Event head/safe frame summaries、Resource manifest/control/authority state和full counts。
- Rust只返回accepted canonical bytes、exact refs、revision、digests、closed state tags和bounded counts；不返回正文、event payload、chunks、consumer refs、key/authority/path或raw manifest。
- observations稳定按accepted updatedAt desc + ref asc，最多64；每Operation attempts最多32；full counts来自同snapshot，不因limit截断。
- read transaction结束后返回fresh owned copies；ACT-009 TS source decoder验证relations并分类。Rust不产生`resume/retry/reconcile`decision、不写status ledger。
- concurrent mutation只能让整个window看到old或new；不得Operation new/Event old/Resource half-published。read-only response loss可由caller显式重读，无idempotency ledger。

### 4.9 幂等、CAS、并发与queue

- owner是所有primary/unique/index key首列；所有mutations在同owner内按SQLite transaction serialization，different owner仍物理隔离。
- business idempotency facts full-retained，不随Resource purge、Event compaction或Session archive删除；same key/fingerprint返回原safe receipt，different fingerprint冲突。
- revision范围`1..2147483647`，create expected0；sequence u64上界为i64正数上界。no wrap/saturate/coerce。
- raw lease holder/fence只在Host/native；JS semantic token必须由bridge验证映射。lease expiry只用accepted Host monotonic/wall restart verdict。
- multi-thread/multi-handle/multi-process races用SQLite/lease/fence裁决；process mutex仅可减少local contention，不能作为correctness source。
- no automatic retry afterbusy/transport/commit uncertainty。只允许safe read retry或caller根据inspect明确重发同command。

### 4.10 validation / error precedence

每个native call的固定顺序：

1. wire/version/closed descriptor/size/integer/digest canonicality（plugin完成，Rust再防御）；
2. attached handle lifecycle与owner/namespace/Host generation；
3. schema version/table/row checksum/codec relation；
4. idempotency command lookup：same→replay，different→conflict；
5. exact ref/backlink/preimage/digest；
6. lease/fence current；
7. expected revision/sequence/head/durable bytes；
8. semantic state/reference/retention eligibility；
9. resource authority/capability；
10. transaction/crypto/Keychain/SQLite effect。

closed internal error class target：

```rust
pub(crate) enum Item04StorageError {
    InvalidInput,
    NotFound,
    RevisionConflict { current_revision: Option<i32> },
    SequenceConflict { current_sequence: Option<u64> },
    IdempotencyConflict,
    LeaseHeld,
    LeaseLost,
    StorageCorrupt,
    StorageUnavailable,
    ResourceTooLarge,
    ResourceIntegrityFailed,
    ResourceExpired,
    ResourceInUse,
    KeyNotFound,
    PurgeUncertain,
    ReconciliationRequired,
}
```

此enum是ACT-011内部target，不是public SDK error。ITEM-02 bridge必须按accepted method/context映射到各CTR stable code；不得把SQLite extended code、SQL、Keychain status、crypto error、owner digest、ref existence、path、bytes、key、backtrace或raw cause写进message/context。取消/timeout不是native storage error：pre-dispatch由bridge返回accepted cancel/timeout；dispatch后按unknown-outcome流程inspect。

### 4.11 crash / response loss / restart

| 边界 | durable truth | restart动作 |
|---|---|---|
| transaction前进程退出 | old | 同command可明确重调 |
| transaction commit后、receipt前退出 | new | inspect command/fingerprint；same返回原receipt，禁止第二effect |
| resource chunks之间退出 | staging prefix | same next index继续；published不可见 |
| publish transaction前/后退出 | old stage或完整published new | inspect write；无partial manifest/head/command |
| purge prepared后、key destroy前退出 | purging/key active | same worker或recovery按accepted protocol调用destroy |
| key destroy后、DB proof前失联 | authority active/destroyed/unknown | inspect authority；unknown=`PURGE_UNCERTAIN`，不重建/盲重放 |
| key proof后、cipher cleanup前退出 | permanently unreadable + cleanup pending | 只继续cleanup |
| event commit后、wake前退出 | event durable | subscriber reconnect/read head；wake不是truth |
| recovery read response loss | no write | 显式重读，允许newer whole window |

测试只在公开native method前或返回后让child process退出；production source无test failpoint。SQLite transaction内部atomic/durability复用ITEM-02真实backend测试；本WO验证ITEM-04多表边界old/new及receipt-loss inspection。

### 4.12 safety / privacy / bounds

- 每表primary/unique key以32-byte owner namespace digest开头；foreign owner和missing同形，禁止global scan。
- digest固定32-byte binary；JS `sha256:<64 lower hex>`只在bridge解码/编码。DB不保存unvalidated arbitrary string digest。
- IDs为accepted ASCII grammar/bounds；canonical bytes、safe receipt、event frame、manifest、index page、recovery rows分别有source fixed max。任何capacity增长需Contract review。
- Resource body at rest只有ciphertext；known plaintext不得出现在DB/WAL/temp、error/log/panic。plaintext/key buffers在最后use后zeroize；panic不能格式化内容。
- SQL statement固定在module内；无caller column/table/order/filter。cursor是signed/hashed canonical token的上层owner，不拼SQL。
- tests使用isolated OS temp directory和synthetic authority；finally删除。不得接触production DB或Keychain service。

## 5. Contract target（source接受后才生效）

### 5.1 source-owned dependency handles与attach

以下两个opaque handle必须由ITEM-02唯一owner先接受并实现；ACT-011只消费，不能在本crate自行伪造trait：

```rust
pub(crate) struct StorageTransactionHandle { /* ITEM-02 owned, opaque */ }
pub(crate) struct ResourceKeyAuthorityHandle { /* ITEM-02 owned, opaque */ }

pub(crate) struct Item04Storage;

impl Item04Storage {
    pub(crate) fn attach(
        storage: StorageTransactionHandle,
        resource_keys: ResourceKeyAuthorityHandle,
    ) -> Result<Self, Item04StorageError>;
}
```

`StorageTransactionHandle`必须只能从accepted ready Host state取得，封装owner namespace、pool、schema generation、Host Clock/lease verification与read/write transaction capability；`ResourceKeyAuthorityHandle`必须绑定同owner/Host generation并只允许resource authority create/inspect/destroy/AEAD/cleanup。二者不可Clone到另一owner、不可serialize、不可Debug出敏感字段、不可从path/key/callback构造。

若ITEM-02选择不同exact names/signatures，必须先修订其source和本页再design review；执行者不得用local alias/unsafe cast/second trait绕过。

### 5.2 closed shared native types

```rust
#[derive(Clone, Copy, Eq, PartialEq)]
pub(crate) struct Digest32(pub(crate) [u8; 32]);

pub(crate) enum Item04CodecId {
    SessionCoreV1,
    SessionCommandV1,
    SessionCreateClaimV1,
    OperationAggregateV1,
    OperationCommandV1,
    CanonicalEventV1,
    ResultResourceManifestV1,
    ResultResourceRetentionV1,
    RecoveryObservationV1,
}

pub(crate) struct CanonicalRecord {
    pub(crate) codec: Item04CodecId,
    pub(crate) revision: i32,
    pub(crate) bytes: Vec<u8>,
    pub(crate) value_digest: Digest32,
}

pub(crate) struct NativeCommandIdentity {
    pub(crate) command_id: Digest32,
    pub(crate) fingerprint: Digest32,
}

pub(crate) enum NativeInspection<T> {
    Absent,
    Committed(T),
    Conflict,
    ReconciliationRequired,
}
```

这些types仅crate-private。`Vec<u8>`在constructor/method validation后必须受accepted max约束并copy；不允许open map、arbitrary enum string、optional owner/path/SQL/key。所有outputs fresh owned；Debug实现要么省略，要么只显示kind/count。

### 5.3 Session exact native surface

```rust
pub(crate) struct SessionReadRequest {
    pub(crate) session_id: String,
}

pub(crate) struct SessionCommitRequest {
    pub(crate) session_id: String,
    pub(crate) expected_core_revision: i32,
    pub(crate) command: NativeCommandIdentity,
    pub(crate) before: Option<CanonicalRecord>,
    pub(crate) after: CanonicalRecord,
    pub(crate) command_record: CanonicalRecord,
    pub(crate) claim_record: Option<CanonicalRecord>,
}

pub(crate) struct NativeCommitReceipt {
    pub(crate) previous_revision: i32,
    pub(crate) revision: i32,
    pub(crate) value_digest: Digest32,
    pub(crate) receipt_digest: Digest32,
    pub(crate) replayed: bool,
}

impl Item04Storage {
    pub(crate) fn get_session(
        &self,
        request: SessionReadRequest,
    ) -> Result<Option<CanonicalRecord>, Item04StorageError>;

    pub(crate) fn commit_session(
        &self,
        request: SessionCommitRequest,
    ) -> Result<NativeCommitReceipt, Item04StorageError>;

    pub(crate) fn inspect_session_command(
        &self,
        command: NativeCommandIdentity,
    ) -> Result<NativeInspection<NativeCommitReceipt>, Item04StorageError>;
}
```

此surface只有在ACT-002决定专用native transaction时生效；若accepted source保持generic AtomicStore，Host bridge不得同时暴露这套第二write path，本module只保留codec/recovery helper。唯一write path必须在Plan/CTR中二选一并冻结。

### 5.4 Operation / Attempt exact native surface

```rust
pub(crate) enum ResourceUseMutation {
    Open {
        resource_ref_digest: Digest32,
        consumer_ref_digest: Digest32,
        use_guard_digest: Digest32,
    },
    Close {
        resource_ref_digest: Digest32,
        consumer_ref_digest: Digest32,
        use_guard_digest: Digest32,
    },
}

pub(crate) struct OperationCommitRequest {
    pub(crate) operation_id: String,
    pub(crate) expected_revision: i32,
    pub(crate) lease_fence: u64,
    pub(crate) command: NativeCommandIdentity,
    pub(crate) before: Option<CanonicalRecord>,
    pub(crate) after: CanonicalRecord,
    pub(crate) command_record: CanonicalRecord,
    pub(crate) resource_uses: Vec<ResourceUseMutation>,
}

impl Item04Storage {
    pub(crate) fn get_operation(
        &self,
        operation_id: &str,
    ) -> Result<Option<CanonicalRecord>, Item04StorageError>;

    pub(crate) fn commit_operation(
        &self,
        request: OperationCommitRequest,
    ) -> Result<NativeCommitReceipt, Item04StorageError>;

    pub(crate) fn inspect_operation_command(
        &self,
        command: NativeCommandIdentity,
    ) -> Result<NativeInspection<NativeCommitReceipt>, Item04StorageError>;
}
```

`resource_uses` exact max32、accepted order/duplicates rule；Rust验证它与`after` accepted proposal binding digest一致但不解析业务payload。`lease_fence`只能由opaque semantic lease token在plugin内转换，不能出现在JS/public Port。

### 5.5 Event exact native surface

```rust
pub(crate) struct EventAppendRequest {
    pub(crate) stream_id: String,
    pub(crate) generation: u32,
    pub(crate) event_id: String,
    pub(crate) intent_fingerprint: Digest32,
    pub(crate) expected_sequence: u64,
    pub(crate) expected_prev_digest: Option<Digest32>,
    pub(crate) encoded_event: Vec<u8>,
    pub(crate) event_digest: Digest32,
    pub(crate) lease_fence: u64,
}

pub(crate) struct EventReceipt {
    pub(crate) sequence: u64,
    pub(crate) event_digest: Digest32,
    pub(crate) encoded_event_digest: Digest32,
    pub(crate) replayed: bool,
}

pub(crate) struct EventEntry {
    pub(crate) sequence: u64,
    pub(crate) bytes: Vec<u8>,
    pub(crate) event_digest: Digest32,
    pub(crate) encoded_event_digest: Digest32,
}

pub(crate) struct EventPage {
    pub(crate) entries: Vec<EventEntry>,
    pub(crate) end: bool,
    pub(crate) durable_head_sequence: u64,
}

impl Item04Storage {
    pub(crate) fn append_event(
        &self,
        request: EventAppendRequest,
    ) -> Result<EventReceipt, Item04StorageError>;

    pub(crate) fn inspect_event(
        &self,
        stream_id: &str,
        generation: u32,
        event_id: &str,
        intent_fingerprint: Digest32,
    ) -> Result<NativeInspection<EventReceipt>, Item04StorageError>;

    pub(crate) fn read_event_page(
        &self,
        stream_id: &str,
        generation: u32,
        after_sequence: u64,
        limit: u16,
    ) -> Result<EventPage, Item04StorageError>;

    pub(crate) fn event_head(
        &self,
        stream_id: &str,
        generation: u32,
    ) -> Result<u64, Item04StorageError>;
}
```

`waitForAdvance`的cross-process async handle/IPC API必须由ITEM-02 source另行冻结，不能在此以callback/channel名猜Contract。本module唯一承诺：append transaction commit后触发accepted wake hook；head query是durable comparison truth。

### 5.6 ResultResource exact native surface（历史target；current归04-024）

```rust
#[derive(Clone, Copy, Eq, PartialEq)]
pub(crate) struct ResourceStageToken(pub(crate) [u8; 32]);

pub(crate) struct BeginResourceStageRequest {
    pub(crate) command: NativeCommandIdentity,
    pub(crate) resource_id: String,
    pub(crate) session_ref_digest: Digest32,
    pub(crate) attempt_fence_digest: Option<Digest32>,
    pub(crate) expected_head_revision: i32,
    pub(crate) max_bytes: u64,
    pub(crate) clock_reading_digest: Digest32,
}

pub(crate) struct ResourceChunkReceipt {
    pub(crate) chunk_index: u32,
    pub(crate) chunk_digest: Digest32,
    pub(crate) durable_bytes: u64,
    pub(crate) replayed: bool,
}

pub(crate) struct ResourceFinalizeReceipt {
    pub(crate) chunk_index_root_digest: Digest32,
    pub(crate) content_digest: Digest32,
    pub(crate) index_page_count: u32,
    pub(crate) replayed: bool,
}

pub(crate) struct ResourcePublishRequest {
    pub(crate) stage: ResourceStageToken,
    pub(crate) command: NativeCommandIdentity,
    pub(crate) expected_head_revision: i32,
    pub(crate) expected_byte_length: u64,
    pub(crate) expected_content_digest: Digest32,
    pub(crate) canonical_manifest: Vec<u8>,
    pub(crate) manifest_digest: Digest32,
}

pub(crate) struct ResourceManifestRecord {
    pub(crate) revision: i32,
    pub(crate) canonical_manifest: Vec<u8>,
    pub(crate) manifest_digest: Digest32,
    pub(crate) content_digest: Digest32,
    pub(crate) byte_length: u64,
}

impl Item04Storage {
    pub(crate) fn begin_resource_stage(
        &self,
        request: BeginResourceStageRequest,
    ) -> Result<ResourceStageToken, Item04StorageError>;

    pub(crate) fn append_resource_chunk(
        &self,
        stage: ResourceStageToken,
        command_fingerprint: Digest32,
        chunk_index: u32,
        expected_durable_bytes: u64,
        plaintext: &[u8],
    ) -> Result<ResourceChunkReceipt, Item04StorageError>;

    pub(crate) fn finalize_resource_stage(
        &self,
        stage: ResourceStageToken,
        command_fingerprint: Digest32,
        chunk_count: u32,
        byte_length: u64,
    ) -> Result<ResourceFinalizeReceipt, Item04StorageError>;

    pub(crate) fn publish_resource(
        &self,
        request: ResourcePublishRequest,
    ) -> Result<ResourceManifestRecord, Item04StorageError>;

    pub(crate) fn inspect_resource_write(
        &self,
        command: NativeCommandIdentity,
    ) -> Result<NativeInspection<ResourceManifestRecord>, Item04StorageError>;

    pub(crate) fn read_resource_range(
        &self,
        resource_ref_digest: Digest32,
        expected_manifest_digest: Digest32,
        offset: u64,
        length: u32,
    ) -> Result<Vec<u8>, Item04StorageError>;
}
```

get/list page和streaming transport的exact wire API仍须ACT-007/ITEM-02冻结；native core应提供同一read snapshot上的manifest list与bounded chunk iterator，不把whole resource强制载入内存。上面`read_resource_range`只覆盖单次≤4MiB direct range；larger public stream由Application分段且每段重验manifest binding。

### 5.7 Retention / purge / GC exact native surface

```rust
pub(crate) enum ResourceAuthorityInspection {
    Active,
    Destroyed {
        destruction_receipt_digest: Digest32,
        cleanup_pending: bool,
    },
    Unknown,
}

pub(crate) struct RetentionMutationRequest {
    pub(crate) resource_ref_digest: Digest32,
    pub(crate) expected_retention_revision: i32,
    pub(crate) command: NativeCommandIdentity,
    pub(crate) canonical_control: Vec<u8>,
    pub(crate) control_digest: Digest32,
}

pub(crate) struct PurgePreparation {
    pub(crate) purge_guard_digest: Digest32,
    pub(crate) manifest_digest: Digest32,
    pub(crate) retention_revision: i32,
    pub(crate) replayed: bool,
}

pub(crate) struct GcPage {
    pub(crate) canonical_candidates: Vec<Vec<u8>>,
    pub(crate) next_cursor_body: Option<Vec<u8>>,
    pub(crate) snapshot_generation: u64,
}

impl Item04Storage {
    pub(crate) fn commit_retention(
        &self,
        request: RetentionMutationRequest,
    ) -> Result<NativeCommitReceipt, Item04StorageError>;

    pub(crate) fn prepare_resource_purge(
        &self,
        resource_ref_digest: Digest32,
        expected_retention_revision: i32,
        command: NativeCommandIdentity,
        reason_binding_digest: Digest32,
        lease_fence: Option<u64>,
    ) -> Result<PurgePreparation, Item04StorageError>;

    pub(crate) fn inspect_resource_authority(
        &self,
        resource_ref_digest: Digest32,
        purge_guard_digest: Digest32,
    ) -> Result<ResourceAuthorityInspection, Item04StorageError>;

    pub(crate) fn destroy_resource_authority(
        &self,
        resource_ref_digest: Digest32,
        purge_guard_digest: Digest32,
        command_fingerprint: Digest32,
    ) -> Result<ResourceAuthorityInspection, Item04StorageError>;

    pub(crate) fn cleanup_resource_ciphertext(
        &self,
        resource_ref_digest: Digest32,
        purge_guard_digest: Digest32,
        destruction_receipt_digest: Digest32,
    ) -> Result<NativeCommitReceipt, Item04StorageError>;

    pub(crate) fn scan_resource_gc(
        &self,
        canonical_scope: &[u8],
        scan_at_ms: u64,
        limit: u8,
        cursor_body: Option<&[u8]>,
        lease_fence: u64,
    ) -> Result<GcPage, Item04StorageError>;
}
```

`destroy_resource_authority`跨SQLite/Keychain不是一个原子transaction，因此只在已durable purging guard后调用；same guard/command幂等。DB receipt只能在key authority提供closed destroyed proof后写。`Unknown`永不转active或自动重放；App进入reconciliation。

### 5.8 Recovery window exact native surface

```rust
pub(crate) enum RecoveryScope {
    Runtime,
    Session { session_ref_digest: Digest32 },
}

pub(crate) struct RecoveryWindowRequest {
    pub(crate) scope: RecoveryScope,
    pub(crate) item_limit: u8,
}

pub(crate) struct RecoveryWindowCounts {
    pub(crate) relevant_operations: u32,
    pub(crate) resumable: u32,
    pub(crate) reconciliation_required: u32,
    pub(crate) manual_only: u32,
    pub(crate) missing_resource: u32,
    pub(crate) event_gap: u32,
}

pub(crate) struct RecoveryWindow {
    pub(crate) schema_version: u16,
    pub(crate) snapshot_generation: u64,
    pub(crate) counts: RecoveryWindowCounts,
    pub(crate) canonical_observations: Vec<Vec<u8>>,
    pub(crate) source_digest: Digest32,
}

impl Item04Storage {
    pub(crate) fn read_recovery_window(
        &self,
        request: RecoveryWindowRequest,
    ) -> Result<RecoveryWindow, Item04StorageError>;
}
```

`item_limit` exact `0..64`。Rust counts字段名必须与accepted ACT-009 source一致；本页只是target，ACT-009 accepted后若字段不同必须同步本页再ready。Rust不计算`resumable/reconciliation/manual`决策；若ACT-009把这些定义为classification counts，则native只返回raw owner counts，以上target需改名。不得在实现时猜。

### 5.9 closed SQLite schema target

`item04-storage-v1`只在accepted ITEM-02 schema registry中前向安装；table/columns可为crate-private，但下面relation是Contract：

| table family | exact logical tables | required constraints |
|---|---|---|
| Session/Operation | reuse accepted `atomic_records`/command/lease where sufficient；不得复制 | owner first、kind/id/revision/codec/value digest relation；resource-use若同transaction不足则专用accepted extension |
| Event | `item04_event_streams`、`item04_event_entries`、`item04_event_commands` | PK owner+stream+generation；unique sequence/eventId；head/prev/frame/command同transaction |
| Resource immutable | `item04_resource_stages`、`item04_resource_chunks`、`item04_resource_indexes`、`item04_resource_manifests`、`item04_resource_heads`、`item04_resource_commands` | owner first；stage/published closed state；ciphertext only；head CAS；command full-retained |
| Resource mutable | `item04_resource_retention`、`item04_resource_purge_commands`、`item04_resource_references` | control revision separate；reference unique owner+resource+consumer+use guard；key-first state CHECK closed |

所有foreign keys在同owner namespace内；digest BLOB exact32，canonical bytes/manifest/receipt有CHECK length，revision integer `1..2147483647`，sequence integer `1..9223372036854775807`，states/versions closed CHECK。索引必须支持owner-bound stable read，禁止无owner-leading global index。

`schema.rs` migration exact step ID target=`item04-storage-v1`。升级在一个accepted migration transaction内；任一失败old schema仍完整，不能partial tables。downgrade/delete/rename old columns不在本WO。

### 5.10 Contract六要素

| Surface | Input | Output | Error | Mock / consumer | Version |
|---|---|---|---|---|---|
| native attach | two source-owned opaque handles | owner-bound `Item04Storage` | capability/schema/storage closed errors | plugin composition | Rust internal v1；handle/lifecycle change review |
| Session/Operation commit | accepted canonical proposal/preimage/command/fence | exact native receipt/replay | revision/idempotency/lease/corrupt | ACT-002/004 Host adapter | codec/transaction v1 breaking |
| Event append/read/inspect/head | accepted frame/stream/generation/preimage | exact receipt/page/head | sequence/idempotency/corrupt | ACT-005/006 | frame/store/wake v1 breaking |
| Resource stage/publish/range | accepted chunks/manifest/preimage | encrypted durable stage/published manifest/verified bytes | size/integrity/revision/reconcile | ACT-007 | chunk/index/manifest/AEAD v1 security review |
| retention/purge/GC | accepted control/reference/guard/lease | control/purge/cleanup/candidate safe receipts | in-use/key/uncertain/lease | ACT-008/012/016 | control/purge/cursor v1 breaking |
| recovery window | accepted scope/limit | one-window canonical rows/counts/digest | corrupt/unavailable | ACT-009/startup | observation/window v1 breaking |
| native fixture | source pins + literal schedules | expected safe DB/API facts | test-only failure | ACT-011/CI | FX-ITEM-04-019 schema1 |

## 6. 行为与边界

### 6.1 normal behavior

- attach成功不创建业务record、不读body、不清理orphan、不通知subscriber。
- accepted Session/Operation command一次commit；same command replay得到相同receipt/revision/digest，`replayed=true`。
- Event append顺序连续、frame/prevDigest/head一致；read page稳定且wake只提示head可能前进。
- Resource stage append可恢复，publish前get/list/read不可见；publish后manifest immutable、range bytes完整验证且fresh copy。
- retention变化只改control revision；purge guard先durable、key destroy后永不可读、cleanup可继续。
- recovery window单snapshot old/new，classification/write effect exact0。

### 6.2 negative / security

- malformed wire、owner drift、unknown schema/version/state、invalid ref/digest/size在下一effect前fail closed。
- foreign owner和missing同形；corrupt local row优先`StorageCorrupt`，但safe error不泄漏row/owner/path。
- staged/expired/purging/purged/authority destroyed Resource不能返回plaintext；read failure不返回partial prefix。
- unknown event/resource/recovery version不得best-effort decode、drop field或silent skip。
- no raw SQL/connection/path/key/nonce/tag/ciphertext/plaintext/lease fence/Host command in output、Debug、panic或log。

### 6.3 cancellation / timeout

| 边界 | calls / durable result | caller outcome |
|---|---|---|
| signal已abort或deadline已过、IPC未dispatch | native calls0 | accepted cancel/timeout |
| bridge validation后、native transaction前cancel | transaction0 | cancel/timeout |
| transaction已开始 | old或new；不强制中断SQLite critical section | inspect；不能同时声称cancelled且隐藏new commit |
| response流式range read中cancel | no write；当前未交付buffer丢弃/zeroize | cancel；已交付chunks不回滚 |
| event waiter cancel | unregister exact waiter；durable event不变 | iterator closes once |
| key destroy进行中timeout/transport loss | active/destroyed/unknown | inspect authority；unknown reconcile |

本WO sync Rust core不拥有timer/AbortSignal。timeout由caller+Clock转成IPC cancellation；Host bridge拥有dispatch boundary，ACT-011仅提供old/new/inspect truth。

### 6.4 idempotency / response loss / restart matrix

| Mutation | idempotency fact | inspect truth | restart rule |
|---|---|---|---|
| Session commit | owner+command ID/fingerprint/stage | absent/committed/conflict/reconcile | same only；no second Host effect |
| Operation commit | owner+operation+command/stage | aggregate+command+references all old/new | same proposal only |
| Event append | owner+stream+generation+eventId+intent | event/head/command all old/new | read/inspect before any append retry |
| Resource stage chunk | stage+command+index+digest | durable next index/bytes | resume exact next index |
| Resource publish | owner+resource+command/head | staging or complete manifest/head/command | never republish unknown different input |
| retention | resource+command/control fingerprint | old/new control+receipt | same only |
| purge prepare | resource+purge command/guard | active/purging | no key effect before prepare |
| key destroy | authority+guard+command | active/destroyed/unknown | unknown reconcile, never recreate |
| cleanup | target+guard+destroy receipt | pending/complete | retry cleanup safe |
| recovery read | none | no write | explicit rerun may see newer whole window |

### 6.5 every-race assertions

1. two Session/Operation commits same expected revision：one winner；loser exact conflict/replay，no last-writer-wins。
2. two Operation commands same aggregate：lease/CAS winner；resource references与aggregate不撕裂。
3. two Event append same tail：sequence only once；same event joins，different event loser sequence conflict后caller重新计划。
4. append vs read-end/arm：event durable且wait立即/最终advance；no permanent lost wake。
5. event commit vs process exit before wake：reconnect page read sees the event。
6. two chunks same index same bytes：one physical row/all same receipt；different bytes conflict。
7. two publishes same head：one full manifest；loser no head/index/command partial。
8. publish vs purge/reference close：accepted transaction winner；不能published-readable与key-destroyed同时无guard。
9. bind/use vs purge：one winner；purge success不留下active reference。
10. read vs key destroy：verified read completes under accepted guard或fails closed；destroy后无new plaintext。
11. GC lease takeover：old worker next call `LeaseLost`；new worker still逐candidate CAS。
12. cleanup vs repeated purge：same destroyed proof/receipt；key create calls0。
13. recovery window vs any commit：all-old或all-new；counts/items/source digest一致。
14. owner A/B same IDs：B seesmissing/can create own，A after B仍byte-exact unchanged。
15. process 1 commit vs process 2 response loss/reopen：inspect only one durable fact。
16. caller mutates input/output buffers：stored bytes/other reader不变。

## 7. 验收设计

### 7.1 `FX-ITEM-04-019` closed fixture（历史target；current完全superseded）

> 本节至§7.7的混合fixture、case count、mutant、matrix、allowlist与argv均不可执行。它们同时覆盖已移交024的ResultResource Store，不能通过删几行Resource断言继续使用。未来011只有在024及其余foreign producer稳定后，重新冻结不含第二Store owner的fixture、精确文件和direct argv，才可开工。

Plan接受producer后唯一path：

```text
crates/prologue-storage/tests/fixtures/item-04-storage-v1.json
```

root exact schema：

```rust
#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Item04StorageFixtureV1 {
    schema_version: u16,
    source_contract_version: String,
    constants: FixtureConstantsV1,
    predecessor_suites: Vec<PredecessorSuitePinV1>,
    literals: FixtureLiteralsV1,
    session_atomic_cases: Vec<NativeCaseV1>,
    operation_atomic_cases: Vec<NativeCaseV1>,
    event_journal_wake_cases: Vec<NativeCaseV1>,
    resource_lifecycle_cases: Vec<NativeCaseV1>,
    retention_purge_gc_cases: Vec<NativeCaseV1>,
    recovery_window_cases: Vec<NativeCaseV1>,
    descriptor_security_cases: Vec<NativeCaseV1>,
    crash_restart_cases: Vec<NativeCaseV1>,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct FixtureConstantsV1 {
    fixture_id: String,
    expected_predecessor_case_count: u32,
    expected_local_case_count: u32,
    expected_total_case_count: u32,
    mutation_count: u16,
    chunk_bytes: u32,
    max_range_bytes: u32,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct PredecessorSuitePinV1 {
    suite_id: String,
    fixture_id: String,
    schema_version: u16,
    source_contract_version: String,
    case_count: u32,
    sha256: String,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct FixtureLiteralsV1 {
    owners: Vec<FixtureOwnerV1>,
    records: Vec<FixtureRecordV1>,
    byte_patterns: Vec<FixtureBytePatternV1>,
    clock_readings: Vec<FixtureClockReadingV1>,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct FixtureOwnerV1 {
    alias: String,
    namespace_digest: String,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct FixtureRecordV1 {
    alias: String,
    codec: FixtureCodecV1,
    revision: i32,
    canonical_utf8_hex: String,
    value_digest: String,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct FixtureBytePatternV1 {
    alias: String,
    kind: FixtureBytePatternKindV1,
    seed_hex: String,
    length: u32,
    expected_digest: String,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct FixtureClockReadingV1 {
    alias: String,
    wall_time_ms: u64,
    monotonic_ms: u64,
    epoch: String,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct NativeCaseV1 {
    case_id: String,
    kind: NativeCaseKindV1,
    owner_alias: String,
    actors: Vec<FixtureActorV1>,
    schedule: Vec<NativeStepV1>,
    input_aliases: Vec<String>,
    expected: ExpectedNativeFactsV1,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct NativeStepV1 {
    actor: FixtureActorV1,
    action: NativeActionV1,
    barrier: Option<FixtureBarrierV1>,
    lose_response: bool,
    restart: bool,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ExpectedNativeFactsV1 {
    outcome: NativeOutcomeV1,
    error_code: Option<FixtureErrorCodeV1>,
    commit_count: u16,
    key_create_count: u16,
    key_destroy_count: u16,
    wake_count: u16,
    state_digest: String,
    row_counts: Vec<ExpectedRowCountV1>,
    security: ExpectedSecurityV1,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ExpectedRowCountV1 {
    family: ExpectedRowFamilyV1,
    count: u32,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ExpectedSecurityV1 {
    plaintext_occurrences: u16,
    key_marker_occurrences: u16,
    output_is_fresh: bool,
    error_is_safe: bool,
    debug_is_safe: bool,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "kebab-case")]
enum NativeCaseKindV1 {
    SessionAtomic,
    OperationAtomic,
    EventJournalWake,
    ResourceLifecycle,
    RetentionPurgeGc,
    RecoveryWindow,
    DescriptorSecurity,
    CrashRestart,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "kebab-case")]
enum FixtureActorV1 {
    Main,
    Parent,
    Child,
    WriterA,
    WriterB,
    Reader,
    Subscriber,
    GcWorkerA,
    GcWorkerB,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "kebab-case")]
enum FixtureBarrierV1 {
    Prepared,
    Compared,
    Armed,
    Committed,
    Destroyed,
    Reopened,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "kebab-case")]
enum NativeActionV1 {
    Attach,
    Read,
    Commit,
    Inspect,
    AppendEvent,
    ReadEventPage,
    ReadEventHead,
    ArmEventWake,
    BeginStage,
    AppendChunk,
    FinalizeStage,
    PublishResource,
    ReadRange,
    CommitRetention,
    PreparePurge,
    InspectAuthority,
    DestroyAuthority,
    CleanupCiphertext,
    AcquireGcLease,
    ScanGc,
    ReadRecoveryWindow,
    MutateInput,
    MutateOutput,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "kebab-case")]
enum NativeOutcomeV1 {
    Old,
    New,
    Committed,
    Replayed,
    Conflict,
    NotFound,
    FailedClosed,
    Cancelled,
    TimedOut,
    ReconciliationRequired,
    CleanupPending,
    CleanupComplete,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
enum FixtureErrorCodeV1 {
    InvalidInput,
    NotFound,
    RevisionConflict,
    SequenceConflict,
    IdempotencyConflict,
    LeaseHeld,
    LeaseLost,
    StorageCorrupt,
    StorageUnavailable,
    ResourceTooLarge,
    ResourceIntegrityFailed,
    ResourceExpired,
    ResourceInUse,
    KeyNotFound,
    PurgeUncertain,
    ReconciliationRequired,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "kebab-case")]
enum FixtureCodecV1 {
    SessionCoreV1,
    SessionCommandV1,
    SessionCreateClaimV1,
    OperationAggregateV1,
    OperationCommandV1,
    CanonicalEventV1,
    ResultResourceManifestV1,
    ResultResourceRetentionV1,
    RecoveryObservationV1,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "kebab-case")]
enum FixtureBytePatternKindV1 {
    Fill,
    Counter,
    Repeat,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "kebab-case")]
enum ExpectedRowFamilyV1 {
    Session,
    Operation,
    EventStream,
    EventEntry,
    EventCommand,
    ResourceStage,
    ResourceChunk,
    ResourceIndex,
    ResourceManifest,
    ResourceHead,
    ResourceCommand,
    ResourceRetention,
    ResourcePurgeCommand,
    ResourceReference,
}
```

JSON root key order exact与struct字段一致；所有struct使用`deny_unknown_fields`，enum只接受上述literal。unknown/missing/duplicate key、wrong order/version/count/digest grammar拒绝。alias为ASCII `1..64`且全局unique；`ownerAlias`与`inputAliases`必须解析到`literals`，不得隐式创建candidate default。正文只用closed byte pattern生成并核对literal digest，不把plaintext写进expected output。

constants exact：`fixtureId=FX-ITEM-04-019`、`schemaVersion=1`、`sourceContractVersion=ACT-ITEM-04-011-target-1`、`expectedPredecessorCaseCount=859`、`expectedLocalCaseCount=240`、`expectedTotalCaseCount=1099`、`mutationCount=16`、`chunkBytes=262144`、`maxRangeBytes=4194304`。

### 7.2 predecessor suite registry与exact counts

| suiteId | unique fixture producer | exact rows |
|---|---|---:|
| `session-service` | ACT-002 | 59 |
| `operation-service` | ACT-004 | 104 |
| `event-journal` | ACT-005 | 100 |
| `event-subscription` | ACT-006 | 108 |
| `result-resource` | ACT-007 | 136 |
| `resource-retention` | ACT-008 | 128 |
| `recovery-classifier` | ACT-009 | 128 |
| `recovery-status` | ACT-009 | 96 |
| **total** | | **859** |

每项accepted后pin exact fixture ID/schema/source version/SHA。Rust test不复制859个expected；它解析source fixture并把同canonical vectors/schedules投影到native surface。不能把Operation pure191 rows算进native storage total，也不能把ACT-010的96 cross-domain Memory rows重复算成本WOlocal cases；若source registry决定加入，先改Plan/fixture version/counts。

### 7.3 local exact240 cases

- `sessionAtomicCases`: exact24；三codec、owner/ref/revision/claim/command、same/conflict、corrupt、response loss。
- `operationAtomicCases`: exact32；aggregate+command+Attempt backlinks+resource reference、lease/CAS、old/new、多process。
- `eventJournalWakeCases`: exact32；sequence/head/prev/frame/idempotency/read/wake/lost-arm/restart。
- `resourceLifecycleCases`: exact40；stage/chunk/index/publish/range/AEAD/integrity/capacity/crash。
- `retentionPurgeGcCases`: exact32；control revision/reference gate/key-first/unknown/cleanup/lease/cursor。
- `recoveryWindowCases`: exact24；old/new snapshot/count/order/limit/response loss/corruption。
- `descriptorSecurityCases`: exact24；wire/owner/version/bounds/alias/Debug/log/plaintext/path/key/foreign isolation。
- `crashRestartCases`: exact32；每个mutation boundary child pre/post call、receipt loss、reopen/inspect、multi-stage restart。
- total exact240；case ID全局unique、ASCII、bytewise升序。859+240=`1099` focused assertions，无skip/ignore/should_panic-to-pass。

### 7.4 independent oracle与16 mutation kills

- loader/oracle不得importcandidate codec/preimage/constants/schema names来生成expected；expected来自accepted fixture literal和test-local SHA-256/FRAME/AEAD reference helper。
- Rust codec oracle对每个upstream literal执行candidate decode→encode byte equal、independent digest equal、relation mutation fail closed。
- DB oracle只用read-only test inspection在transaction完成后比较closed row counts/digests/states；不能用raw SQL修复或参与candidate mutation。
- crash oracle的parent创建isolated temp DB，spawn当前test executable的exact child case；child在method前退出或method成功后、写stdout receipt前退出。parent reopen只能通过typed inspection/read API判断old/new。
- Resource security oracle在close/flush后扫描isolated DB/WAL/SHM bytes，known plaintext/key marker occurrences exact0；synthetic authority仅证明ciphertext/key-first logic，不声称真实Keychain。
- exact16 mutants必须全部被focused suite杀死：
  1. compare与write拆成两个transaction；
  2. owner digest从primary key省略；
  3. idempotency fact在commit外写；
  4. stale lease仍可commit；
  5. event sequence由count/MAX推断；
  6. event wait先arm后不比较head导致lost wake；
  7. Resource plaintext写DB；
  8. staged Resource对get/list可见；
  9. manifest/head/command分步publish；
  10. range read跳过AEAD/chunk/index/manifest验证之一；
  11. key authority前先删ciphertext；
  12. destroyed authority被重建；
  13. GC忽略reference或lease fence；
  14. recovery依次读多个snapshot造成torn window；
  15. response loss后自动重放mutation；
  16. error/Debug/log泄漏owner/path/body/key/ciphertext。

mutation alternate implementations只在`item_04_storage.rs`test module内，以closed constructor/strategy运行同literal rows；不修改production source、不生成额外目录。16/16 detected才pass。

### 7.5 positive / negative / recovery / concurrency matrix

| 类别 | 必须覆盖 |
|---|---|
| positive | attach/schema；Session/Operation commit；event append/read/wake；Resource stage/publish/range；retention/purge/cleanup/GC；recovery window |
| negative | closed DTO、unknown version/state、bad owner/ref/revision/sequence/digest/bytes/authority、foreign/missing、capacity、corruption/error precedence |
| idempotency | every command same/same与same/different；full-retained after purge/restart；no duplicate Host/key effect |
| cancellation/timeout | pre-dispatch0、transaction-start old/new、wait unregister、range discard、key unknown inspect |
| response loss | every mutation after-commit receipt loss；typed inspect；no auto replay |
| crash/restart | child pre/post boundaries；stage prefix、event before wake、publish old/new、key-first pending cleanup、whole recovery window |
| concurrency | threads+two handles+two processes；CAS/lease/FIFO/head/reference/publish/GC/recovery races，barrier-only no sleep oracle |
| security | owner A/B/A、DB/WAL plaintext scan、fresh copies/alias、safe errors/Debug/log、no raw path/key/SQL/command |

### 7.6 unique write allowlist / denylist

Plan关闭`BLOCK-04-011-16`～`21`后，本任务current execution allowlist target（原`result_resource.rs`已移交04-024，因此为9-file而非历史10-file）：

```text
crates/prologue-storage/src/lib.rs
crates/prologue-storage/src/schema.rs
crates/prologue-storage/src/session.rs
crates/prologue-storage/src/operation.rs
crates/prologue-storage/src/event_journal.rs
crates/prologue-storage/src/resource_retention.rs
crates/prologue-storage/src/recovery_window.rs
crates/prologue-storage/tests/fixtures/item-04-storage-v1.json
crates/prologue-storage/tests/item_04_storage.rs
```

current Plan尚未接受011剩余Session/Event/Retention/Recovery完整allowlist，因此上述allowlist**尚不生效**。解锁前execution产品写入exact0；ResultResource无论011是否解锁都只归04-024，不得回填本列表。

exact denylist：

```text
crates/Cargo.toml
crates/Cargo.lock
crates/prologue-storage/Cargo.toml
crates/prologue-storage/src/atomic.rs
crates/prologue-storage/src/journal.rs
crates/prologue-storage/src/lease.rs
crates/prologue-storage/src/secure_content.rs
crates/prologue-storage/src/sqlite.rs
crates/prologue-host-contract/**
crates/prologue-host-tauri/**
packages/**
apps/**
docs/product/**
docs/items/ITEM-02-*/**
docs/items/ITEM-04-session-operation-resource/plan.md
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
package.json
pnpm-lock.yaml
rust-toolchain.toml
```

若Host command/bridge/plugin、generic storage transaction/key APIs或Cargo deps仍缺失，停止并由其唯一owner单独修订；不得把它们偷偷加入ACT-011 allowlist。禁止新增barrel/public export、第二fixture、snapshot/golden generator、migration rollback或test-only production failpoint。

### 7.7 direct validation argv

所有命令cwd exact `/Users/yijunwang/code/prologue`；命令先决条件是38项blocker已关闭、真实paths存在。argv使用JSON表达，执行者不得换成wrapper、workspace-wide近似命令或省略`--locked`。

#### 7.7.1 focused native suite

```json
["cargo","test","--locked","--manifest-path","crates/Cargo.toml","-p","prologue-storage","--test","item_04_storage","--","--test-threads=1"]
```

timeout `900000 ms`；exit `0`；1099 assertions、16/16 mutants、32/32 crash rows，无ignored/filtered。

#### 7.7.2 Rust all-target compile

```json
["cargo","check","--locked","--manifest-path","crates/Cargo.toml","-p","prologue-storage","--all-targets"]
```

timeout `600000 ms`；exit `0`；warnings按workspace accepted policy为0。

#### 7.7.3 Rust format

```json
["cargo","fmt","--manifest-path","crates/Cargo.toml","--all","--","--check"]
```

timeout `120000 ms`；exit `0`。

#### 7.7.4 predecessor Vitest corpus

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-04/session-service.test.ts","packages/sdk/test/item-04/operation-service.test.ts","packages/sdk/test/item-04/event-journal.test.ts","packages/sdk/test/item-04/event-subscription.test.ts","packages/sdk/test/item-04/result-resource.test.ts","packages/sdk/test/item-04/resource-gc-purge.test.ts","packages/sdk/test/item-04/recovery-classifier.test.ts","packages/sdk/test/item-04/recovery-status.test.ts"]
```

timeout `600000 ms`；exit `0`；exact859 predecessor rows，无skip/todo/only。

#### 7.7.5 direct ES2024 strict TypeScript zero-drift

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--noEmitOnError","--target","ES2024","--lib","ES2024,DOM,DOM.Iterable","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/session/application/session-service.ts","packages/sdk/src/session/ports/session-repository.ts","packages/sdk/src/session/application/operation-service.ts","packages/sdk/src/session/ports/operation-repository.ts","packages/sdk/src/session/application/event-journal.ts","packages/sdk/src/session/ports/event-journal-store.ts","packages/sdk/src/session/application/event-subscription.ts","packages/sdk/src/session/ports/event-subscription-wake.ts","packages/sdk/src/session/application/result-resource.ts","packages/sdk/src/session/ports/result-resource-store.ts","packages/sdk/src/session/application/resource-retention.ts","packages/sdk/src/session/ports/resource-retention.ts","packages/sdk/src/session/application/recovery-status.ts","packages/sdk/src/session/ports/recovery-status-source.ts"]
```

timeout `300000 ms`；exit `0`；no emit。若accepted source exact paths不同，先修订本页/Plan，不在执行命令中glob或猜文件。

#### 7.7.6 fixture JSON parse / exact counts

```json
["node","--input-type=module","--eval","import fs from 'node:fs';const p='crates/prologue-storage/tests/fixtures/item-04-storage-v1.json';const x=JSON.parse(fs.readFileSync(p,'utf8'));const keys=['schemaVersion','sourceContractVersion','constants','predecessorSuites','literals','sessionAtomicCases','operationAtomicCases','eventJournalWakeCases','resourceLifecycleCases','retentionPurgeGcCases','recoveryWindowCases','descriptorSecurityCases','crashRestartCases'];if(JSON.stringify(Object.keys(x))!==JSON.stringify(keys))throw new Error('root');if(x.schemaVersion!==1||x.sourceContractVersion!=='ACT-ITEM-04-011-target-1')throw new Error('version');if(!x.literals||JSON.stringify(Object.keys(x.literals))!==JSON.stringify(['owners','records','bytePatterns','clockReadings']))throw new Error('literals');const e={sessionAtomicCases:24,operationAtomicCases:32,eventJournalWakeCases:32,resourceLifecycleCases:40,retentionPurgeGcCases:32,recoveryWindowCases:24,descriptorSecurityCases:24,crashRestartCases:32};for(const [k,n] of Object.entries(e))if(!Array.isArray(x[k])||x[k].length!==n)throw new Error(k);const suites=['session-service','operation-service','event-journal','event-subscription','result-resource','resource-retention','recovery-classifier','recovery-status'];const counts=[59,104,100,108,136,128,128,96];if(!Array.isArray(x.predecessorSuites)||x.predecessorSuites.length!==8||JSON.stringify(x.predecessorSuites.map(v=>v.suiteId))!==JSON.stringify(suites)||x.predecessorSuites.some((v,i)=>v.caseCount!==counts[i]))throw new Error('suites');const ids=Object.keys(e).flatMap(k=>x[k].map(v=>v.caseId));if(ids.length!==240||new Set(ids).size!==240||JSON.stringify(ids)!==JSON.stringify([...ids].sort()))throw new Error('ids');const c=x.constants;if(c.fixtureId!=='FX-ITEM-04-019'||c.expectedPredecessorCaseCount!==859||c.expectedLocalCaseCount!==240||c.expectedTotalCaseCount!==1099||c.mutationCount!==16||c.chunkBytes!==262144||c.maxRangeBytes!==4194304)throw new Error('constants');"]
```

timeout `30000 ms`；exit `0`。

#### 7.7.7 source/preimage/security conformance

```json
["node","--input-type=module","--eval","import fs from 'node:fs';const base='crates/prologue-storage/src/';const names=['lib.rs','schema.rs','session.rs','operation.rs','event_journal.rs','result_resource.rs','resource_retention.rs','recovery_window.rs'];const s=names.map(n=>fs.readFileSync(base+n,'utf8')).join('\n');for(const q of ['item04-storage-v1','prologue-session-command-v1','prologue-operation-command-v1','prologue.canonical-event.v1','prologue.result-resource.command.v1','prologue.resource.chunk.v1','prologue.resource.manifest.v1','prologue-result-resource-purge-input-v1','prologue-recovery-observation-v1'])if(!s.includes(q))throw new Error('missing '+q);for(const q of ['std::env','std::process::Command','std::fs::read_to_string','println!','eprintln!','dbg!','todo!','unimplemented!','panic!','SELECT *','last_insert_rowid','MAX(sequence)','COUNT(*) + 1'])if(s.includes(q))throw new Error('forbidden '+q);"]
```

timeout `30000 ms`；exit `0`。本static gate不替代Rust tests；SQL aggregate string若accepted implementation需合法COUNT，必须用明确query并先修订此deny，不可静默删gate。

#### 7.7.8 Cargo metadata / exact package

```json
["cargo","metadata","--locked","--manifest-path","crates/Cargo.toml","--no-deps","--format-version","1"]
```

timeout `120000 ms`；exit `0`；`prologue-storage`为existing workspace member，ACT-011没有新增package/dependency。

#### 7.7.9 scoped whitespace

```json
["git","diff","--check","--","crates/prologue-storage/src/lib.rs","crates/prologue-storage/src/schema.rs","crates/prologue-storage/src/session.rs","crates/prologue-storage/src/operation.rs","crates/prologue-storage/src/event_journal.rs","crates/prologue-storage/src/result_resource.rs","crates/prologue-storage/src/resource_retention.rs","crates/prologue-storage/src/recovery_window.rs","crates/prologue-storage/tests/fixtures/item-04-storage-v1.json","crates/prologue-storage/tests/item_04_storage.rs"]
```

timeout `30000 ms`；exit `0`；diff paths exact equal allowlist，无额外文件。

## 8. 失败与恢复

### 8.1 stop conditions

出现任一情况立即停止execution并报告唯一owner：

- 页首不是`ready / ready`，或任一predecessor未accepted/SHApin漂移；
- Rust workspace/locked deps/opaque transaction/key/wake/Host bridge surface缺失；
- 必须改public/Port/Domain/Host protocol/Cargo/schema旧migration或allowlist外文件；
- generic Atomic/Journal无法完成所需多表transaction；
- key authority无法inspect unknown/destroyed或会重建destroyed key；
- wake只能process-local EventEmitter/timer busy loop；
- recovery只能顺序读repositories；
- candidate需要raw path/SQL/key/lease fence或第二state/ledger；
- fixture expected只能由candidate生成，case count/16 mutants无法闭合；
- crash/concurrency/security test需要nondeterministic sleep或production failpoint。

不得用local trait/type copy、unsafe cast、多个commit、generic JSON、reduced case count、ignored test或扩大allowlist绕过。

### 8.2 design-unlock DoD

- [ ] `DOD-D01` 38个blocker全部由唯一source owner关闭，source accepted SHA完整回填。
- [ ] `DOD-D02` ITEM-02 accepted workspace、transaction/key/wake/Host command/bridge seam，ACT-011不改其owner文件。
- [ ] `DOD-D03` WO-003～009 accepted exact codec/Port/preimage/errors/fixtures；ACT-010 parity handoff accepted。
- [ ] `DOD-D04` ITEM-04 Plan接受ACT-003/004/006/009、`FX-ITEM-04-019`、exact10-file allowlist和direct argv。
- [ ] `DOD-D05` CTR/BEH接受第4～6节native mapping、old/new、key-first、wake、recovery window和error precedence。
- [ ] `DOD-D06` reviewer确认没有第二Domain/Host/storage/key/event/resource/recovery owner后，才把design改`ready`。

### 8.3 execution DoD（历史target；current完全superseded）

> 下列DoD不是current 011 acceptance。新的current DoD必须排除ResultResource stage/chunk/index/manifest/head/AEAD/range owner，只允许复用024的retention control与ciphertext cleanup seam，并为Session/Operation/Event/recovery重新给出独立证据。

- [ ] `DOD-E01` 只改exact10 files，Cargo/package/lock/Host/TS/docs/source owner零漂移。
- [ ] `DOD-E02` all codecs byte-exact parity；unknown/corrupt/owner/ref/revision/digest fail closed。
- [ ] `DOD-E03` Session/Operation/Event/Resource/Retention每个mutation的CAS/idempotency/transaction/receipt关系通过。
- [ ] `DOD-E04` Resource at-rest ciphertext、verified range、atomic publish与key-first purge通过，known plaintext/key scan0。
- [ ] `DOD-E05` event compare-and-arm无lost wake；reconnect以durable page为truth；cancel清理waiter。
- [ ] `DOD-E06` recovery单snapshot old/new、bounded rows/counts/digest与zero write通过。
- [ ] `DOD-E07` exact859 predecessor + 240 local =1099 assertions、16/16 mutants、32 crash cases全部通过，无ignore/skip。
- [ ] `DOD-E08` 第7.7节九条argv exact exit0，scoped diff/owner/security review通过。

### 8.4 handoff

- 给ITEM-02 Host/plugin：只交付accepted crate-private `Item04Storage` surface、versioned typed command requirements与safe error mapping，不交付generic invoke、SQL/path/key。
- 给ACT-012/014/016：只交付accepted semantic capability behavior；public facade不暴露stage token/native receipt/raw fence/table/Host command。
- 给ACT-010：共享source fixture pins和semantic expected；Memory仍声明无encryption/disk/process security。
- 给ITEM-30：只交付`item04-storage-v1` forward migration ID/version/compatibility rules；不复制migration owner或vendor product tables。
- 后续owner新增field/state/error/preimage/table/capability时，先版本化原Contract并重pinFX-019；ACT-011不能宽松兼容unknown。

## 9. 开工顺序（历史target；current完全superseded）

011 当前不得按下列顺序开工。主Session必须在024 accepted且其余Session/Event/wake/recovery foreign Contract稳定后，删除或整体替换旧§7～§9，而不是局部修补这些历史counts/argv。

1. 保持本页`incomplete / blocked`，先由第0节唯一owners依固定顺序关闭source gaps。
2. 重新读取accepted ITEM-02与WO-003～010，回填exact exports/handles/wire paths/fixture IDs/完整SHA和真实case counts。
3. reviewer确认第5节API/schema/preimages、第4/6节error/concurrency/crash/security、第7节oracle/allowlist/argv；才设`设计状态=ready`。
4. README确认所有真实predecessors accepted且execution environment有locked workspace后，才设`执行状态=ready`。
5. executor只改10-file allowlist，从schema/codec→Session/Operation→Event/wake→Resource→Retention→Recovery→test顺序实现。
6. 运行第7.7节九条direct argv；失败按第8.1节停止，不改source Contract、fixture expected或scope制造通过。
7. code review确认single owner、无secret/path/raw Host seam、unknown outcome无auto replay后，才进入下游composition。
