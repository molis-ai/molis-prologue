# WO-ITEM-13-007 技术任务书

> 本页是 ACT-ITEM-13-007 **父页**剩余 ScriptExecutionSpec 信封 Domain 编译的唯一开工入口。**不得**新建 `007-A`。实现者只读本页 §0.7、CTR-ITEM-13-056、已验收 13-006 leftover cwd OpaquePathRef 姿势、010 `validateExactRef`。不得把 12-005 / 13-005 / 13-006 Host execute / 03-012 整页标 ready。不得 Host script execute / temp-file / secret injection。不得占用 `FX-ITEM-13-003` / `005` / `008` / `009` / `049`。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-13` / `ACT-ITEM-13-007` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |

## 当前结论

13-006 leftover 已交付 execute-program Domain。本页 leftover 剩余唯一产品已交付 **Domain `compileScriptExecutionSpecV1`**：闭集九键 ScriptExecutionSpec → 冻结 spec，供后继 Host `ScriptPort.execute` 原样消费。Host temp-file / `-e`/`-c` / 14 script builtin **out of scope**。

**不得**新建 `007-A`。不得领取 `FX-ITEM-13-004` command-script 整表。

### 2026-08-23 leftover 核对（03-010 leftover settle 之后；不冻）

Domain `compileScriptExecutionSpecV1` 已交付。本轮再核 Host `ScriptPort.execute`：

- **不能冻。** Host ScriptPort 需要 ITEM-02 script topology。`02-031` 明确不是 `ScriptPort`。wrapping `execute-program@1` / `CommandPort` 当 script **过薄**。本 leftover 不发明 `script@1` command/ACL/factory。
- temp-file / `-e`/`-c` / 14 `script` builtin / tree-kill **诚实 out of scope**。禁止 `007-A`。
- 不得占用 `FX-ITEM-13-003` / `004` / `005` / `049`。不得把 12-005 / 13-006 / 14-006 整页标 ready。

### 2026-08-23 leftover 核对（13-004 leftover writeCount=1 之后；不冻）

13-004 leftover 公共 SWAP `writeCount=1` 已关。本轮再核 Host `ScriptPort.execute`：

- **KEEP_BLOCKED。** Host ScriptPort 需要 ITEM-02 script topology。`02-031` 明确不是 `ScriptPort`。wrapping `execute-program@1` / `CommandPort` 当 script **过薄**。本 leftover 不发明 `script@1` command/ACL/factory。
- temp-file / `-e`/`-c` / 14 `script` builtin **诚实 out of scope**。禁止 `007-A`。
- 不得把 12-005 / 13-004 / 14-004 整页标 ready。

### 2026-08-23 leftover 核对（13-004 leftover HOLD hash 之后；不冻）

13-004 leftover HOLD hash 已关。14-004 leftover 领取后续波（仍不放行 `script`）。本轮再核 Host `ScriptPort.execute`：

- **KEEP_BLOCKED。** Host ScriptPort 需要 ITEM-02 script topology。`02-031` 明确不是 `ScriptPort`。wrapping `execute-program@1` 当 script **过薄**。
- 禁止 `007-A`。不得把 12-005 / 14-004 整页标 ready。

## leftover（007 剩余唯一产品，已交付）

**已关闭：** 无字母切片。本页领取 Domain 编译半边。

**本轮明确不另冻：**

- **Host `ScriptPort.execute` / temp-file / tree-kill**：out of scope。
- **source 正文 / ResultResource 读盘**：只绑 `sourceRef`。
- **14 `script` builtin**：X-03，ITEM-14 owner。
- **`-e`/`-c` / stdin code / eval / shell**：非法。
- **007-A 字母页**：禁止。

### 0.7 剩余产品（本页 `ready/ready` 唯一 allowlist）

```text
compileScriptExecutionSpecV1({
  interpreterRef, sourceRef, sourceMediaType,
  argv, cwdRef, env, declaredOutputRefs,
  timeoutMs, outputLimitBytes
})
→ 冻结九键 spec 或 COMMAND_INTENT_INVALID
```

- `interpreterRef`：`validateExactRef(..., "script-interpreter")`
- `sourceRef`：`validateExactRef(..., "result-resource")`
- `sourceMediaType`：仅 `text/javascript` | `text/x-python`
- `argv` dense `0..64`；每项 identity UTF-8 `1..4096`；合计 ≤ 32768
- `cwdRef` 本地九键 OpaquePathRef，`kind` 仅 `"directory"`。**禁止** import `agent/ports/file-port.ts`。**禁止** import 13-006 产品文件。
- `env` 至多 16 own string 键；键值 identity UTF-8 `1..256`；键不得为 `origin`/`fetch`/`shell`
- `declaredOutputRefs` dense `0..16`；每项本地九键 OpaquePathRef，`kind` 仅 `"file"` | `"absent-leaf"`
- `timeoutMs` 整数 `1..120000` 非 `-0`
- `outputLimitBytes` 整数 `1..4194304` 非 `-0`
- extra `shell` / `eval` / `-e` / `-c` / `origin` / `path` / `execute` → `COMMAND_INTENT_INVALID`
- 必须调用 `validateExactRef`；Admin 错误收成 `COMMAND_INTENT_INVALID`
- 无 I/O、无 Promise、无 `Date`

**CTR-ITEM-13-056。** fixture `FX-ITEM-13-050`。不得占用 `FX-ITEM-13-003` / `004` / `005` / `049`。

允许修改：

```text
packages/sdk/src/agent/domain/script-execution-spec.ts
packages/sdk/test/fixtures/item-13/script-execution-spec.v1.json
packages/sdk/test/item-13/p0/script-execution-spec.test.ts
docs/items/ITEM-13-authorized-root-command/work-orders/WO-ITEM-13-007.md
docs/items/ITEM-13-authorized-root-command/contract.md
docs/items/ITEM-13-authorized-root-command/behavior.md
docs/items/ITEM-13-authorized-root-command/README.md
docs/items/ITEM-13-authorized-root-command/plan.md
```

禁止改 13-006 产品、Host crate、14 builtin。不得新建 `007-A`。

## 1. 功能与目标

Deliver Bounded no-eval Script Host port with exact refs, bounded outputs, stable errors and evidence for the frozen ACT-ITEM-13-007 boundary.

> 候选描述。本 leftover 只冻 ScriptExecutionSpec 信封 Domain。Host execute 仍 out of scope。

## 2. 必要背景与系统边界

CTR-ITEM-13-006 要求 typed spec，禁止 `-e`/`-c`。13-006 leftover 已证明 cwd OpaquePathRef 可本地声明。本页只编译 spec，不跑 interpreter，不写 14 adapter。不得 import 006 产品以免绑死函数体。

## 3. 架构位置与调用链

见 §0.7。后继 Host `execute` 不在本刀。

## 4. 技术逻辑

见 §0.7。cwd `kind="file"` 非法。declared output 不得 `directory`。测试必须调用 shipped `compileScriptExecutionSpecV1`。

## 5. Contract

本 leftover 冻结 CTR-ITEM-13-056。Host execute / 14 script / `007-A` 不得由执行者补猜。

## 6. 行为与边界

覆盖：合法 javascript spec 冻结；`-e` extra 拒绝；python MIME 合法；timeout `-0` 拒绝。N/A：secret。无 `Date`。

## 7. 验收

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-13/p0/script-execution-spec.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --noEmitOnError --target ES2024 --lib ES2024,DOM --module NodeNext --moduleResolution NodeNext --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --forceConsistentCasingInFileNames --resolveJsonModule --skipLibCheck false --types node,vitest/globals packages/sdk/src/agent/domain/script-execution-spec.ts packages/sdk/test/item-13/p0/script-execution-spec.test.ts
node scripts/check-architecture.mjs --verify-only
```

DoD：ScriptExecutionSpec 信封可观察；`-e` extra=0；无 `007-A`；无 `FX-ITEM-13-005`。

## 8. 失败与恢复

- 越出 §0.7 的 Host execute / 14 builtin / `007-A` 属于越界。
- 不得借本页把 12-005 / 13-005 / 13-006 Host 标 ready。

## 9. 开工顺序

1. 只实现 §0.7 allowlist。
2. focused `FX-ITEM-13-050` + isolated tsc 0 + `ARCHITECTURE_VALID`。
3. 不得新建 `007-A`。
