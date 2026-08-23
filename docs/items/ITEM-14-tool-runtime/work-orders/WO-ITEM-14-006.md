# WO-ITEM-14-006 技术任务书

> 本页是 ACT-ITEM-14-006 **父页**剩余 `run-command` Port 编排的唯一开工入口。**不得**新建 `006-B`。实现者只读本页 §0.7、CTR-ITEM-14-028、已验收 006-A、write-file leftover、13-006 `CommandPort`。不得把 12-005 / 03-010 / 13-007 / 14-004 / 14-009 整页标 ready。不得开放 edit-file hunk / script / 第一波 write。不得占用 `FX-ITEM-14-001` / `003` / `004` / `005`。不得改 49/16 或 `default.toml`。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-14` / `ACT-ITEM-14-006` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | leftover `createRunCommandBuiltin` duck-type `CommandPort.execute`；focused 17/17；write 16/16；read 16/16；isolated tsc 0；ARCHITECTURE_VALID；无 `006-B`；未改 14-004 / 14-009 |
| 优先级 / Milestone | `P0` / `M3` |

## 当前结论

006-A 已交付只读 `read-file` / `search-files`。write-file leftover 已交付 `createWriteFileBuiltin`。13-006 leftover spawn 已交付 `CommandPort.execute`（allowlist `true`）。wrapping 再当 write-file 产品 **过薄**。剩余唯一可观察产品已交付：**`createRunCommandBuiltin`** duck-type 已验收 `CommandPort.execute`。edit hunk / script Host / 14-004 第一波 / 14-009 五 factory bind **诚实 out of scope**。禁止 `006-B`。03-010 sink / 12-005 OS / 13-007 ScriptPort **KEEP_BLOCKED**。

## leftover（006 剩余唯一产品）

**已关闭：** 006-A 只读 builtin。本页 leftover `createWriteFileBuiltin`。

**本轮领取：** `createRunCommandBuiltin({ commands })`。

**本轮明确不另冻：**

- **edit-file hunk grammar**：13-004 P0 只 `replace-text-v1`。hunk 后继。
- **script**：无 Host ScriptPort / ITEM-02 script topology。本页不得发明。
- **14-004 第一波**：CTR-ITEM-14-022 仍只读。不得无 Contract 改动把 `run-command` 放进 wave 0。
- **14-009 bind**：仍五个 factory。加 run-command 是后继 leftover，不是本切片。
- **12-005 OS isolation / tree-kill / started 表**：007-B P1；Host leftover cancel 仍 `COMMAND_NOT_FOUND`。
- **Host 49/16 / `default.toml` / spawn allowlist**：13-006 已冻。本页不得改 crate。
- **006-B 字母页**：禁止。

### 0.7 剩余产品（本页 `ready/ready` 唯一 allowlist）

```text
createRunCommandBuiltin({ commands })
  builtinId="run-command"
  effectClass="unknown"
  invoke({ execute, kind? })
→ duck-type commands.execute(execute)
→ freezeDeep leftover 六键 HostExecuteReceiptV1
→ 原样抛 COMMAND_* / ROOT_* / PATH_* / SANDBOX_LEASE_* / CLOCK_UNSAFE
```

factory 闭集键仅 `commands`。`commands.execute` 与 `commands.cancel` 必须是 function（Port duck-type 完整）。invoke 闭集 `execute` 必填 + 可选 `kind`。leftover **不从 invoke 调 cancel**（Host leftover cancel 仍无 started 表）。`kind` 缺省或 `run-command` 合法。`write-file` / `edit-file` / `script` / `web-fetch` / `ask-user` → `TOOL_DISPATCH_UNAVAILABLE` 且 execute=0。extra `origin` / `path` / `fetch` / `shell` / `cancel` / `hunk` 非法。architecture：adapter 只 import `agent/ports`；禁止 `policy/**` / `host/**` / `agent/domain` / `agent/application`。禁止 `compileExecuteProgramIntentV1`。禁止 `Date.now`。

**CTR-ITEM-14-028。** fixture `FX-ITEM-14-022`。不得占用 `FX-ITEM-14-001` / `003` / `004` / `005`。

允许修改：

```text
packages/sdk/src/tool/adapters/builtin/run-command.ts
packages/sdk/test/fixtures/item-14/builtin-run-command.v1.json
packages/sdk/test/item-14/p0/builtin-run-command.test.ts
docs/items/ITEM-14-tool-runtime/work-orders/WO-ITEM-14-006.md
docs/items/ITEM-14-tool-runtime/contract.md
docs/items/ITEM-14-tool-runtime/behavior.md
docs/items/ITEM-14-tool-runtime/README.md
docs/items/ITEM-14-tool-runtime/plan.md
```

禁止改 write-file / 006-A 产品、`tool-wave.ts`、`mock-tool-runtime.ts`、Host crate、`default.toml`、public `@prologue/sdk/tool`。不得新建 `006-B`。

## 1. 功能与目标

用户经 builtin `run-command` 把已编译 `AuthorizedExecution<CommandIntent>` 交给已验收 `CommandPort.execute`，拿回 leftover 六键 receipt。缺 Port / extra shell 使 execute=0。Host `COMMAND_DENIED` 原样上抛。这不是 script、不是第一波 dispatch、不是 mock bind 第六 factory。

## 2. 必要背景与系统边界

write-file leftover 已证明 builtin 可 duck-type 已有 Port。13-006 leftover spawn 已交付 `CommandPort`。本页用同一姿势：factory 注入 `{ commands }`，JS 只做闭集与 blocked kind 闸，真正 spawn 归已验收 Host。adapter 不得编译 intent、不得拼 shell/`-e`/`-c`。scripted Port ≠ Host 安全。

## 3. 架构位置与调用链

见 §0.7。无 public facade。ITEM-14 后继 004 第二波 / 009 bind 才消费。无 started process 表，无 tree-kill。

## 4. 技术逻辑

1. factory 读闭集 `{ commands }`。缺 `execute` 或 `cancel` 方法 → `TOOL_INPUT_INVALID`，Port=0。
2. invoke 读闭集。extra `origin`/`path`/`fetch`/`shell`/`cancel`/`hunk` → `TOOL_INPUT_INVALID`，execute=0。
3. blocked kind → `TOOL_DISPATCH_UNAVAILABLE`，execute=0。
4. 恰好一次 `commands.execute(execute)`。receipt `freezeDeep`。Host/Port 稳定码不洗成 `TOOL_*`。
5. leftover 不调 `cancel`。测试必须调用 shipped `createRunCommandBuiltin` 并计数 duck-type `execute`。

## 5. Contract

本 leftover 冻结 CTR-ITEM-14-028。edit hunk / script / 14-004 wave / 14-009 bind / `006-B` 不得由执行者补猜。

## 6. 行为与边界

覆盖：execute-ok execute=1 六键 receipt；origin/shell execute=0；write/edit/script kind unavailable；`COMMAND_DENIED` 原样；factory 缺方法 Port=0。N/A：tree-kill、OS isolation、secret injection、第一波 dispatch。无 `Date`。error/receipt 无绝对路径、callback、argv 明文 secret。

## 7. 验收

`cwd=/Users/oreal/adeptify-home/repos/prologue`，exit 0：

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-14/p0/builtin-run-command.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-14/p0/builtin-write.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-14/p0/builtin-read.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --noEmitOnError --target ES2024 --lib ES2024,DOM --module NodeNext --moduleResolution NodeNext --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --forceConsistentCasingInFileNames --resolveJsonModule --skipLibCheck false --types node,vitest/globals packages/sdk/src/tool/adapters/builtin/run-command.ts packages/sdk/test/item-14/p0/builtin-run-command.test.ts
node scripts/check-architecture.mjs --verify-only
```

DoD：duck-type `execute` 再交回六键 receipt；缺 Port / extra shell execute=0；`COMMAND_DENIED` 原样；无 `006-B`；无 `FX-ITEM-14-003` / `005`；14-004 / 14-009 产品未改；12-005 / 03-010 / 13-007 页首未改。

## 8. 失败与恢复

- 越出 §0.7 的 edit hunk / script / 第一波 write / `006-B` / 改 49/16 属于越界。
- 不得借本页把 12-005 / 03-010 / 13-007 / 14-004 / 14-009 标 ready。
- 本 WO 不改 roadmap、不 push origin。

## 9. 开工顺序

1. 只实现 §0.7 allowlist。
2. focused `FX-ITEM-14-022` + write/read 回归 + isolated tsc 0 + `ARCHITECTURE_VALID`。
3. 不得新建 `006-B`。
