# WO-ITEM-13-006 技术任务书

> 本页是 ACT-ITEM-13-006 **父页**剩余 Host `CommandPort.execute` / `cancel` 的唯一开工入口。**不得**新建 `006-A`。Domain `compileExecuteProgramIntentV1` 与 [`WO-ITEM-02-031`](../../ITEM-02-runtime-host-storage/work-orders/WO-ITEM-02-031.md) 拓扑登记已交付。本 leftover 只领 fail-closed Host 两 command。OS `sandbox-exec` / secret injection / tree-kill / 14 `run-command` **诚实 out of scope**。不得占用 `FX-ITEM-13-003` / `005` / `008` / `009` / `049`。不得把 12-005 / 03-010 / 03-012 整页标 ready。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-13` / `ACT-ITEM-13-006` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | leftover Host fail-closed execute/cancel；49/16；JS 7/7；adapter 14/14；Rust execute 5/5；plugin_contract 8/8；protocol_v1 3/3；isolated tsc 0；`ARCHITECTURE_VALID`；无 `006-A`；spawn=0 |
| 优先级 / Milestone | `P0` / `M3` |
| Contract / Behavior | CTR-ITEM-13-005 / CTR-ITEM-13-055 / CTR-ITEM-13-058；BEH-ITEM-13-002 / BEH-ITEM-13-007 / BEH-ITEM-13-012 leftover 窄化 |
| 前置 | Domain leftover `done`；`02-031` topology `done`；12-005 OS / secret injection / 14 builtin **非本页 ready blocker**（fail-closed） |
| 迁移分类 | `适配复用` Adeptify typed execute/cancel；禁止复制 vendor；禁止 shell / `-e` / `-c` |

## 当前结论

wrapping Domain 信封再调未登记 handler **过薄**。wrapping 02-031 docs-only 拓扑 **过薄**。剩余唯一可观察产品：两 typed Host command 可达、extra shell spawn=0、`secretInjectionPlan` spawn=0、same-command lease/policy/fence/`RootCapability::Execute` 之后 `COMMAND_EXECUTION_UNAVAILABLE` spawn=0、无 started process 时 cancel=`COMMAND_NOT_FOUND`。SOURCE 不得含 `std::process` / `Command::new` / `sandbox-exec`。禁止 `006-A`。

### 0.7 剩余产品（本页 `ready/ready` 唯一 allowlist）

```text
createTauriCommandPort({ getBridge }).execute|cancel
→ compileExecuteProgramIntentV1(intent)（非法 invoke=0）
→ typed bridge executeProgram|cancelProgram
→ plugin:prologue-host|execute_program_v1|cancel_program_v1
→ ACL prologue-host:execute-program（未授则 handler/spawn=0）
→ command.rs
   execute: 独立闭集 decode AuthorizedExecution + 再校验 intent
            extra shell/eval/-e/-c → COMMAND_INTENT_INVALID spawn=0
            secretInjectionPlan 出现 → SECRET_INJECTION_UNSUPPORTED spawn=0
            attested + Execute grant → lease inspect 后一次 assert_active
            → Policy kind=process/operation=execute assert_active
            → fence assert_active
            → COMMAND_EXECUTION_UNAVAILABLE spawn=0
   cancel: 无 started process 表 → COMMAND_NOT_FOUND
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

- OS spawn / `sandbox-exec` / cwd `assert_path` / tree-kill
- Host secret injection / credential-file
- 14 `run-command` builtin / `tool/adapters`
- 成功 `HostExecutionReceipt` / started process 表
- `006-A` 字母页
- 占用 `FX-ITEM-13-003` / `005` / `008` / `009` / `049`

### CTR-ITEM-13-058

**Surface：** `createTauriCommandPort`（`packages/sdk/src/host/tauri/command.ts`）+ `crates/prologue-host-tauri/src/command.rs` + `packages/sdk/src/agent/ports/command-port.ts`。capability `execute-program@1`。commands / methods / ACL 见上表。`CommandPort` 仅 `execute` / `cancel`。不加 `PrologueHost` field。

**输入 / 输出：** execute 闭集 `schemaVersion:1` + CTR-ITEM-13-005 `AuthorizedExecution<CommandIntent>` 十必填键；`authorizationGrantRef` / `secretInjectionPlan` 仅在出现时计入 own keys。cancel 闭集 `{schemaVersion:1, executionRef, expectedRevision, operationRef, idempotencyKey}`。本切片不返回成功 receipt；稳定错误，spawn=0。

**稳定错误：** `COMMAND_INTENT_INVALID`（retry `never` / recovery `fix_input`）；`SECRET_INJECTION_UNSUPPORTED`（`never` / `none`）；`COMMAND_EXECUTION_UNAVAILABLE`（`after_restart` / `reopen_runtime`）；`COMMAND_NOT_FOUND`（`never` / `fix_input`）；lease/policy/fence/root 既有码。ACL 未授：既有 Host transport，handler=0。error 无绝对路径、argv 明文 secret、credential path。禁止发明 `COMMAND_SECRET_UNAVAILABLE` / `COMMAND_EXEC_UNAVAILABLE`。

**Mock / 消费方：** focused `FX-ITEM-13-052`。禁止占用 `FX-ITEM-13-003` / `005` / `008` / `009` / `049`。不得把 12-005 / 03-010 / 03-012 / 14 builtin 整页标 ready。

**版本：** `1`。第三 command、process 写入 default16、`PrologueHost` field、SOURCE 引入 spawn、把 OS/secret 当本页成功路径、`006-A` 均为 breaking。

## 1. 功能与目标

用户在已授权 workspace 上：`execute` 把 typed `execute-program` 信封送到 Host；本切片在 spawn 前 fail-closed。`cancel` 在没有 started process 时返回 `COMMAND_NOT_FOUND`。命令可达、ACL 分离、spawn=0 可观察。

## 2. 必要背景与系统边界

Domain 信封与 02-031 IDs 已冻。12-005 leftover 否决 `005-E`；OS isolation 仍 `osAdapter="none"`。因此 leftover **不得** `assert_path` cwd、不得 `sandbox-exec`。secret injection 生产者仍开：plan 出现即 `SECRET_INJECTION_UNSUPPORTED`，不得造 credential-file。Grant / Policy / fence / sandbox 表已存在，必须真查，不得把未核实当成功。

## 3. 架构位置与调用链

见 §0.7。无 public facade。ITEM-14 后继才消费。无 started process 表，无 tree-kill。

## 4. 技术逻辑

### 4.1 execute（spawn=0）

Host 独立闭集 decode，不信 JS。控制顺序：

1. attested session。extra / forbidden `shell` / `eval` / `-e` / `-c` / `origin` / `command` / `path` / `fetch` → `COMMAND_INTENT_INVALID`。
2. 再校验 `intent`：`kind` 必须 `"execute-program"`；`spec` 六键闭集；`cwdRef.kind` 仅 `"directory"`。非法=`COMMAND_INTENT_INVALID`。
3. `secretInjectionPlan` own key 出现 → `SECRET_INJECTION_UNSUPPORTED`。不得读 binding / 写临时文件。
4. current root grant 含 `RootCapability::Execute`；只读 grant=`ROOT_GRANT_REQUIRED`。
5. `sandbox.inspect` 再一次 `assert_active`（mode/digest **只**来自 Host 行）。缺/过期/撤销 → `SANDBOX_LEASE_*`。lease.root ≠ `rootRef` → `SANDBOX_ASSERT_MISMATCH`。禁止二次 `assert_active`。禁止 cwd `assert_path`。
6. `PolicyReceiptState.assert_active(..., {kind:"process", operation:"execute"}, cwd.identityFingerprint)`。失败投影 `COMMAND_DENIED`。消费已冻 Policy 元组，不发明 `command/execute`。
7. `DispatchFenceState.assert_active`。`fenceInputHash` 预像冻结为 UTF-8 `prologue-execute-program-v1\0{canonicalInputHash}\0{effectRef.id}\0{decimal revision}` 的 `sha256:`+64 hex。失败投影 `COMMAND_DENIED`。
8. 以上皆过 → `COMMAND_EXECUTION_UNAVAILABLE`。SOURCE 不得出现 `std::process` / `Command::new(` / `sandbox-exec`。

### 4.2 cancel

闭集五键。无 Host-private execution 表。一律 `COMMAND_NOT_FOUND`。不得发明 pid / tree-kill。

### 4.3 JS

`createTauriCommandPort` 先 `compileExecuteProgramIntentV1(input.intent)`；非法 invoke=0。optional 键仅在定义时写入（exactOptionalPropertyTypes）。不进 public `host/tauri.ts`。`host/contract.ts` 只 type re-export `CommandPort`，不加 Host field。

## 5. Contract

消费 CTR-ITEM-13-058 + 02-031 IDs + CTR-ITEM-13-055。见页首 CTR 五字段。

## 6. 行为与允许文件

Shared Host/plugin（对标 13-004 leftover Host；零 `PrologueHost` field）：

1. `packages/sdk/src/host/contract.ts`（type re-export only）
2. `packages/sdk/src/host/manifest.ts`
3. `packages/sdk/src/host/tauri/bridge.ts`
4. `packages/sdk/src/host/tauri/adapter.ts`
5. `packages/sdk/test/item-02/tauri-host-adapter.contract.test.ts`
6. `crates/prologue-host-contract/src/lib.rs`
7. `crates/prologue-host-contract/tests/fixtures/protocol-v1.bundle.json`
8. `crates/prologue-host-contract/tests/protocol_v1.rs`
9. `crates/prologue-host-tauri/build.rs`
10. `crates/prologue-host-tauri/permissions/execute-program.toml`
11. `crates/prologue-host-tauri/permissions/autogenerated/commands/execute_program_v1.toml`
12. `crates/prologue-host-tauri/permissions/autogenerated/commands/cancel_program_v1.toml`
13. `crates/prologue-host-tauri/permissions/autogenerated/reference.md`
14. `crates/prologue-host-tauri/permissions/schemas/schema.json`（生成）
15. `crates/prologue-host-tauri/src/lib.rs`（additive `mod command` / handlers / `policy()` 臂）
16. `crates/prologue-host-tauri/tests/plugin_contract.rs`
17. 既有 `COMMAND_NAMES.len()==47` / `CAPABILITY_COMMANDS.len()==15` **仅长度字面量** 47→49 / 15→16

ITEM-13 语义：

18. `packages/sdk/src/agent/ports/command-port.ts`
19. `packages/sdk/src/host/tauri/command.ts`
20. `crates/prologue-host-tauri/src/command.rs`
21. `packages/sdk/test/item-13/p0/execute-program-host.test.ts`
22. `crates/prologue-host-tauri/tests/item_13_execute_program.rs`
23. `packages/sdk/test/fixtures/item-13/execute-program-host.v1.json`（`FX-ITEM-13-052`）
24. 本页 + `contract.md` / `behavior.md` / `README.md` / `plan.md`

禁止：`permissions/default.toml`；public `host/tauri.ts` 工厂；API Report；`tool/adapters/builtin/**`；roadmap；12-005 / 03-010 / 03-012 页首；占用 `FX-ITEM-13-003` / `005` / `008` / `009` / `049`；`std::process` / `Command::new` / `sandbox-exec`；`006-A`。

覆盖：commands 登记 49/16；default ACL deny；JS extra-key invoke=0；JS shell extra invoke=0；Host extra shell spawn=0；`secretInjectionPlan` spawn=0；lease 缺；legal asserts 后 `COMMAND_EXECUTION_UNAVAILABLE`；cancel `COMMAND_NOT_FOUND`；error 无 path。N/A：tree-kill、成功 receipt、OS isolation。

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

DoD：上列门 0；本 diff `COMMAND_NAMES.len()==49` 且含两 execute-program command；`CAPABILITY_COMMANDS` 含 `execute-program@1`；`default.toml` 仍 16；无 `PrologueHost` field；`command.rs` 无 process spawn；无 `006-A`；12-005 / 03-010 / 03-012 页首未改。accepted 拓扑 **49/16**。

## 8. 失败与恢复

改 02-031 IDs、把 process 写入 default16、用 `assert_path` 冒充 OS isolation、实现 spawn / secret injection、发明 `006-A`、占用 FX-003/005：停止并 `contract_review`。本 WO 不改 roadmap、不 push origin。

## 9. 开工顺序

1. shared 接线（manifest/bridge/adapter/protocol/ACL/`mod command`）。`default.toml` 不动。
2. `command.rs` fail-closed execute/cancel + JS factory。
3. focused `FX-ITEM-13-052` + Rust Host + isolated tsc 0 + `ARCHITECTURE_VALID`。
4. 不得新建 `006-A`。
