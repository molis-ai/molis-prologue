# WO-ITEM-13-006 技术任务书

> 本页是 ACT-ITEM-13-006 **父页**剩余 Host spawn 的唯一开工入口。**不得**新建 `006-A`。Domain 与 fail-closed 两 command（CTR-ITEM-13-058）已交付。本 leftover 领取 asserts 之后的真 `std::process::Command`。OS `sandbox-exec` / secret injection / tree-kill / 14 `run-command` **诚实 out of scope**。不得占用 `FX-ITEM-13-003` / `005` / `008` / `009` / `049` / `052`。不得把 12-005 / 03-010 / 03-012 整页标 ready。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-13` / `ACT-ITEM-13-006` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | leftover spawn `true` spawnCount=1；unknown basename COMMAND_DENIED；JS 8/8；Rust 6/6；isolated tsc 0；ARCHITECTURE_VALID；无 sandbox-exec；无 006-A |
| 优先级 / Milestone | `P0` / `M3` |
| Contract / Behavior | CTR-ITEM-13-005 / CTR-ITEM-13-055 / CTR-ITEM-13-058；BEH-ITEM-13-002 / BEH-ITEM-13-007 / BEH-ITEM-13-012 leftover 窄化 |
| 前置 | Domain leftover `done`；`02-031` topology `done`；12-005 OS / secret injection / 14 builtin **非本页 ready blocker**（fail-closed） |
| 迁移分类 | `适配复用` Adeptify typed execute/cancel；禁止复制 vendor；禁止 shell / `-e` / `-c` |

## 当前结论

fail-closed 两 command **已交付**（CTR-ITEM-13-058）。wrapping `COMMAND_EXECUTION_UNAVAILABLE` 再当产品 **过薄**。剩余唯一可观察产品：same-command asserts + cwd `assert_path`(directory) 之后真 spawn。`basename="true"` → Host-private `/usr/bin/true`，`spawnCount=1`，闭集 leftover receipt。其它 basename=`COMMAND_DENIED` spawn=0。extra shell / `secretInjectionPlan` 仍 spawn=0。cancel 仍无 started 表=`COMMAND_NOT_FOUND`。SOURCE 必须含 `Command::new`；不得含 `sandbox-exec`。禁止 `006-A`。03-010 sink / 12-005 OS isolation **KEEP_BLOCKED**（wrapping freeze/sink 过薄；`sandbox-exec` 是 007-B P1）。

### 0.7 剩余产品（本页 `ready/ready` 唯一 allowlist）

```text
command.rs execute（CTR-ITEM-13-058 顺序之后）
→ cwd safeRelativeDisplay 拆段 + assert_path Existing + Execute
→ kind 必须 Directory，否则 PATH_UNSUPPORTED_TYPE spawn=0
→ leftover 闭集 allowlist：basename "true" → /usr/bin/true
→ 其它 basename → COMMAND_DENIED spawn=0
→ Command::new(absolute).current_dir(guarded).env_clear().args(argv).spawn+wait
→ leftover receipt 六键 {schemaVersion, classification, exitCode, spawnCount, observedBytes, retainedBytes}
cancel: 仍无 started 表 → COMMAND_NOT_FOUND
```

照抄 02-031（禁止发明）：

| 项 | 字面量 |
|---|---|
| capability | `execute-program@1` |
| commands | `plugin:prologue-host\|execute_program_v1` / `plugin:prologue-host\|cancel_program_v1` |
| methods | `executeProgram` / `cancelProgram`（bridge **追加** index 47/48，不重排 0–46） |
| factory | `createTauriCommandPort` |
| ACL | `prologue-host:execute-program` = `allow-execute-program-v1` + `allow-cancel-program-v1` |
| composition | internal factory；**不加** `PrologueHost` field |

本 diff 产品登记后长度为 **49/16**。`permissions/default.toml` 仍 16。execute-program 不得写入 default16 / root4 / file-read4 / file-write2。

**明确不另冻：**

- OS `sandbox-exec` / `prologue-sandbox` / `osAdapter≠none`（12-005 / 007-B）
- Host secret injection / credential-file / tree-kill / started process 表
- 14 `run-command` builtin / `tool/adapters`
- 完整 CTR-ITEM-13-007 receipt（ResultResource / registryFingerprint / 三层 byte 全文）
- `006-A` 字母页
- 占用 `FX-ITEM-13-003` / `005` / `008` / `009` / `049` / `052`

### CTR-ITEM-13-059 leftover Host spawn

**Surface：** 已交付 `command.rs` execute 在 CTR-ITEM-13-058 asserts **之后** spawn。不改 command ID / ACL / 49/16。JS `createTauriCommandPort.execute` 解析 leftover 六键 receipt。

**输入 / 输出：** 同 CTR-ITEM-13-058 信封。basename `"true"` 成功 → `{schemaVersion:1, classification:"succeeded"|"failed"|"unknown", exitCode:number|null, spawnCount:1, observedBytes, retainedBytes}`。其它 basename=`COMMAND_DENIED`，`spawnCount` 语义上为 0。receipt / error 无绝对路径、无 `/usr/bin`、无 argv 明文 secret。

**稳定错误：** 既有 CTR-ITEM-13-058 码 + `COMMAND_DENIED` + `PATH_*` / `ROOT_INPUT_INVALID`。wait 失败可 `classification=unknown` 且 `spawnCount=1`。

**Mock / 消费方：** focused `FX-ITEM-13-053` + Rust `item_13_execute_program` 真跑 `/usr/bin/true`。禁止占用 `FX-ITEM-13-003` / `005` / `008` / `009` / `049` / `052`。

**版本：** `1`。`sandbox-exec`、secret injection、tree-kill、第三 command、`006-A` 均为 breaking。

### CTR-ITEM-13-058

**Surface：** `createTauriCommandPort`（`packages/sdk/src/host/tauri/command.ts`）+ `crates/prologue-host-tauri/src/command.rs` + `packages/sdk/src/agent/ports/command-port.ts`。capability `execute-program@1`。commands / methods / ACL 见上表。`CommandPort` 仅 `execute` / `cancel`。不加 `PrologueHost` field。

**输入 / 输出：** execute 闭集 `schemaVersion:1` + CTR-ITEM-13-005 `AuthorizedExecution<CommandIntent>` 十必填键；`authorizationGrantRef` / `secretInjectionPlan` 仅在出现时计入 own keys。cancel 闭集 `{schemaVersion:1, executionRef, expectedRevision, operationRef, idempotencyKey}`。本切片不返回成功 receipt；稳定错误，spawn=0。

**稳定错误：** `COMMAND_INTENT_INVALID`（retry `never` / recovery `fix_input`）；`SECRET_INJECTION_UNSUPPORTED`（`never` / `none`）；`COMMAND_EXECUTION_UNAVAILABLE`（`after_restart` / `reopen_runtime`）；`COMMAND_NOT_FOUND`（`never` / `fix_input`）；lease/policy/fence/root 既有码。ACL 未授：既有 Host transport，handler=0。error 无绝对路径、argv 明文 secret、credential path。禁止发明 `COMMAND_SECRET_UNAVAILABLE` / `COMMAND_EXEC_UNAVAILABLE`。

**Mock / 消费方：** focused `FX-ITEM-13-052`。禁止占用 `FX-ITEM-13-003` / `005` / `008` / `009` / `049`。不得把 12-005 / 03-010 / 03-012 / 14 builtin 整页标 ready。

**版本：** `1`。第三 command、process 写入 default16、`PrologueHost` field、SOURCE 引入 spawn、把 OS/secret 当本页成功路径、`006-A` 均为 breaking。

## 1. 功能与目标

用户在已授权 workspace 上：`execute` 在 lease/policy/fence/Execute 与 cwd `assert_path` 之后真 spawn leftover allowlist `true`。其它 basename 拒绝且 spawn=0。`cancel` 无 started 表仍 `COMMAND_NOT_FOUND`。

## 2. 必要背景与系统边界

Domain 信封与 02-031 IDs 已冻。12-005 leftover 否决 `005-E`；OS isolation 仍 `osAdapter="none"`。因此 leftover **不得** `assert_path` cwd、不得 `sandbox-exec`。secret injection 生产者仍开：plan 出现即 `SECRET_INJECTION_UNSUPPORTED`，不得造 credential-file。Grant / Policy / fence / sandbox 表已存在，必须真查，不得把未核实当成功。

## 3. 架构位置与调用链

见 §0.7。无 public facade。ITEM-14 后继才消费。无 started process 表，无 tree-kill。

## 4. 技术逻辑

### 4.1 execute（leftover spawn）

1–7 同 CTR-ITEM-13-058（decode / secret plan / Execute grant / lease / Policy `process/execute` / fence）。本 leftover 从第 8 步起：

8. cwd `safeRelativeDisplay` 按 `/` 拆段。`assert_path(..., RootCapability::Execute, PathAssertMode::Existing)`。fingerprint 由 Host 自算 `prologue-policy-target-v1` 预像，不信 JS identity。非 directory → `PATH_UNSUPPORTED_TYPE` spawn=0。
9. leftover allowlist：仅 `basename=="true"` 映射 Host-private `/usr/bin/true`。其它 basename → `COMMAND_DENIED` spawn=0。error 不得含该绝对路径。
10. `Command::new(absolute).current_dir(guarded.host_path()).env_clear().args(argv).stdin(null).stdout/stderr(piped).spawn` 再 `wait_with_output`。成功六键 leftover receipt，`spawnCount=1`。SOURCE 必须含 `Command::new`；禁止 `sandbox-exec` / tree-kill / 继承 parent env。

### 4.2 cancel

闭集五键。无 Host-private execution 表。一律 `COMMAND_NOT_FOUND`。不得发明 pid / tree-kill。

### 4.3 JS

`createTauriCommandPort` 先 `compileExecuteProgramIntentV1(input.intent)`；非法 invoke=0。optional 键仅在定义时写入（exactOptionalPropertyTypes）。不进 public `host/tauri.ts`。`host/contract.ts` 只 type re-export `CommandPort`，不加 Host field。

## 5. Contract

消费 CTR-ITEM-13-059 + CTR-ITEM-13-058。不改 49/16。

## 6. 行为与允许文件

1. `crates/prologue-host-tauri/src/command.rs`
2. `packages/sdk/src/host/tauri/command.ts`
3. `packages/sdk/src/agent/ports/command-port.ts`
4. `packages/sdk/test/item-13/p0/execute-program-host.test.ts`
5. `crates/prologue-host-tauri/tests/item_13_execute_program.rs`
6. `packages/sdk/test/fixtures/item-13/execute-program-host.v1.json`
7. 本页 + `contract.md` / `behavior.md` / `README.md` / `plan.md`

禁止：改 49/16；`default.toml`；`sandbox-exec`；public `host/tauri.ts`；`tool/adapters`；roadmap；12-005 / 03-010 / 03-012 页首；占用 FX-003/005/008/009/049/052；`006-A`。

覆盖：`true` 真 spawn `spawnCount=1`；unknown basename=`COMMAND_DENIED` spawn=0；extra shell spawn=0；secret plan spawn=0；cancel `COMMAND_NOT_FOUND`；error/receipt 无 path。N/A：tree-kill、OS isolation、secret injection。

## 7. 验收

`cwd=/Users/oreal/adeptify-home/repos/prologue`，exit 0：

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-13/p0/execute-program-host.test.ts packages/sdk/test/item-02/tauri-host-adapter.contract.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --noEmitOnError --target ES2024 --lib ES2024,DOM --module NodeNext --moduleResolution NodeNext --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --forceConsistentCasingInFileNames --resolveJsonModule --skipLibCheck false --types node,vitest/globals packages/sdk/src/agent/ports/command-port.ts packages/sdk/src/host/tauri/command.ts packages/sdk/test/item-13/p0/execute-program-host.test.ts
cargo test --locked --manifest-path crates/Cargo.toml -p tauri-plugin-prologue-host --test item_13_execute_program -- --test-threads=1
cargo test --locked --manifest-path crates/Cargo.toml -p tauri-plugin-prologue-host --test plugin_contract -- --test-threads=1
cargo test --locked --manifest-path crates/Cargo.toml -p prologue-host-contract --test protocol_v1 -- --test-threads=1
node scripts/check-architecture.mjs --verify-only
```

DoD：上列门 0；`true` 路径 `spawnCount=1`；SOURCE 含 `Command::new` 且无 `sandbox-exec`；49/16 不变；无 `006-A`；12-005 / 03-010 / 03-012 页首未改。

## 8. 失败与恢复

改 02-031 IDs、把 `sandbox-exec` 当 isolation、发明 secret injection/tree-kill、发明 `006-A`、占用 FX-003/005/052：停止并 `contract_review`。本 WO 不改 roadmap、不 push origin。

## 9. 开工顺序

1. `command.rs` 在 058 asserts 后 spawn `true`。
2. JS leftover receipt 六键。
3. focused `FX-ITEM-13-053` + Rust 真跑 + isolated tsc 0 + `ARCHITECTURE_VALID`。
4. 不得新建 `006-A`。
