# WO-ITEM-13-006 技术任务书

> 本页是 ACT-ITEM-13-006 **父页**剩余 execute-program 信封 Domain 编译的唯一开工入口。**不得**新建 `006-A`。实现者只读本页 §0.7、CTR-ITEM-13-055、已验收 004-A OpaquePathRef 九键姿势、010 `validateExactRef`。不得把 12-005 / 13-005 / 13-004 / 03-012 整页标 ready。不得 Host execute / tree-kill / secret injection。不得占用 `FX-ITEM-13-003` / `005` / `008` / `009`。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-13` / `ACT-ITEM-13-006` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |

## 当前结论

13-004 leftover 已关 file-write Host。13-005 leftover durable unstarted FIFO 已关。本页 leftover Domain `compileExecuteProgramIntentV1` 已交付。Host process / argv 真跑 / secret injection / 14 run-command builtin **out of scope**。

### 2026-08-23 leftover 核对（本轮；Host 仍不冻）

[`WO-ITEM-02-031`](../../ITEM-02-runtime-host-storage/work-orders/WO-ITEM-02-031.md) 登记 `execute-program@1` 两 command。**这不解本页 Host spawn。** wrapping Domain 信封再调未登记 handler 过薄。OS `sandbox-exec` / secret injection / tree-kill / 14 builtin 仍外国或后继。禁止 `006-A`。不得占用 `FX-ITEM-13-003` / `005` / `008` / `009`。不得把 12-005 / 03-010 / 03-012 整页标 ready。不得改 47/15。

**不得**新建 `006-A`。不得领取 `FX-ITEM-13-005` crash-queue。

## leftover（006 剩余唯一产品，已交付）

**已关闭：** 无字母切片。本页领取 Domain 编译半边。

**本轮明确不另冻：**

- **Host `CommandPort.execute` / cancel / tree-kill**：out of scope。
- **Host secret injection / credential-file**：out of scope。
- **12-005 same-command assert+touch / OS sandbox**：out of scope。
- **14 `run-command` builtin**：X-03，ITEM-14 owner。本页不得写 `tool/adapters`。
- **shell string / pipe / `-e`/`-c` / eval**：非法，不得发明 parser。
- **006-A 字母页**：禁止。

### 0.7 剩余产品（本页 `ready/ready` 唯一 allowlist）

```text
compileExecuteProgramIntentV1({ kind, spec })
→ kind 必须 "execute-program"
→ spec 闭集 { executable, argv, cwdRef, env, timeoutMs, outputLimitBytes }
→ 冻结 { kind, spec } 或 COMMAND_INTENT_INVALID
```

- `executable` 闭集 `{ basename }`。`basename` identity UTF-8 `1..128`，无 NUL / `/` / `\`。
- `argv` dense 数组 `0..64`；每项 identity UTF-8 `1..4096`；合计 UTF-8 ≤ 32768。
- `cwdRef` 本地九键 OpaquePathRef（与 004-A 同形）。**禁止** import `agent/ports/file-port.ts`。`kind` 仅 `file` 非法；cwd 只允许 `"directory"`。
- `env` 闭集对象，至多 16 个 own string 键；键与值 identity UTF-8 `1..256`；禁 NUL。键不得为 `origin` / `fetch` / `shell`。
- `timeoutMs` 整数 `1..600000` 非 `-0`。
- `outputLimitBytes` 整数 `1..16777216` 非 `-0`。
- extra `shell` / `eval` / `-e` / `-c` / `origin` / `command` / `path` → `COMMAND_INTENT_INVALID`。
- 必须调用 `validateExactRef`；Admin 错误收成 `COMMAND_INTENT_INVALID`。
- 无 I/O、无 Promise、无 `Date`。

**CTR-ITEM-13-055。** fixture `FX-ITEM-13-049`。不得占用 `FX-ITEM-13-003` / `005` / `008` / `009`。

允许修改：

```text
packages/sdk/src/agent/domain/execute-program-intent.ts
packages/sdk/test/fixtures/item-13/execute-program-intent.v1.json
packages/sdk/test/item-13/p0/execute-program-intent.test.ts
docs/items/ITEM-13-authorized-root-command/work-orders/WO-ITEM-13-006.md
docs/items/ITEM-13-authorized-root-command/contract.md
docs/items/ITEM-13-authorized-root-command/behavior.md
docs/items/ITEM-13-authorized-root-command/README.md
docs/items/ITEM-13-authorized-root-command/plan.md
```

禁止改 004-A 产品、Host crate、14 builtin。不得新建 `006-A`。

## 1. 功能与目标

Deliver Typed executable and argv CommandPort with exact refs, bounded outputs, stable errors and evidence for the frozen ACT-ITEM-13-006 boundary.

> 候选描述。本 leftover 只冻 execute-program 信封 Domain。Host execute 仍 out of scope。

## 2. 必要背景与系统边界

CTR-ITEM-13-005 要求 typed `CommandIntent`，拒绝 shell。004-A 已证明 OpaquePathRef 可本地声明。本页只编译 intent，不跑进程，不写 14 adapter。

## 3. 架构位置与调用链

见 §0.7。后继 Host `execute` 不在本刀。

## 4. 技术逻辑

见 §0.7。cwd `kind="file"` 非法。`directory` 才合法。测试必须调用 shipped `compileExecuteProgramIntentV1`。010 parser 回归不在 allowlist 里改。

## 5. Contract

本 leftover 冻结 CTR-ITEM-13-055。Host execute / secret / `006-A` 不得由执行者补猜。

## 6. 行为与边界

覆盖：合法 execute-program 冻结；shell extra 拒绝；cwd file 拒绝；timeout `-0` 拒绝。N/A：secret。无 `Date`。

## 7. 验收

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-13/p0/execute-program-intent.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --noEmitOnError --target ES2024 --lib ES2024,DOM --module NodeNext --moduleResolution NodeNext --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --forceConsistentCasingInFileNames --resolveJsonModule --skipLibCheck false --types node,vitest/globals packages/sdk/src/agent/domain/execute-program-intent.ts packages/sdk/test/item-13/p0/execute-program-intent.test.ts
node scripts/check-architecture.mjs --verify-only
```

DoD：execute-program 信封可观察；shell extra=0；无 `006-A`；无 `FX-ITEM-13-005`。

## 8. 失败与恢复

- 越出 §0.7 的 Host execute / 14 builtin / `006-A` 属于越界。
- 不得借本页把 12-005 / 13-005 / 03-012 标 ready。

## 9. 开工顺序

1. 只实现 §0.7 allowlist。
2. focused `FX-ITEM-13-049` + isolated tsc 0 + `ARCHITECTURE_VALID`。
3. 不得新建 `006-A`。
