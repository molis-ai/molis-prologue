# WO-ITEM-14-009-A 技术任务书

> 本页是 ACT-ITEM-14-009 **P0 mock 半边**剩余 testing kit 的唯一开工入口。**不得**新建 `009-C`。实现者只读本页 §0.7、CTR-ITEM-14-029、已验收 009 leftover 五 factory、006 leftover `createRunCommandBuiltin`。不得把 12-005 / 04-011 / 13-005 / 14-004 / 14-008 / 14-009-B 整页标 ready。不得 public TestKit / contract 整表 / custom-tool example / edit-file / script。不得占用 `FX-ITEM-14-001` / `003` / `004` / `005`。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-14` / `ACT-ITEM-14-009` 切片 `14-009-A` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | leftover bind 第六 factory `createRunCommandBuiltin`；focused 14/14；run-command 17/17；isolated tsc 0；ARCHITECTURE_VALID；无 `009-C`；未改 14-004 / 14-006 产品 |
| 优先级 / Milestone | `P0` / `M3` |

## 当前结论

009 leftover 已交付五个 shipped factory bind。006 leftover remaining unique 已交付 `createRunCommandBuiltin`。wrapping 五 factory 再当产品 **过薄**。剩余唯一可观察产品已交付：**`bindMockToolRuntimeV1` 必须再调 shipped `createRunCommandBuiltin`**。edit-file / script / 14-004 第一波 / public TestKit **诚实 out of scope**。禁止 `009-C`。03-010 / 12-005 / 13-007 **KEEP_BLOCKED**。

## leftover（009-A 剩余唯一产品）

**已关闭：** 五 factory bind（CTR-ITEM-14-026 / FX-ITEM-14-020）。

**本轮领取：** 第六 factory `runCommand = createRunCommandBuiltin({ commands })`。

**本轮明确不另冻：**

- **public `@prologue/sdk/testing` export**：out of scope。
- **contract 整表 / `tool-contract.test.ts` / `mock-parity.test.ts` / custom-tool example**：out of scope。
- **edit-file / script builtin**：仍无 adapter / Host ScriptPort。不得发明。
- **14-004 第一波 write/command**：CTR-022 仍只读。本页不改 `tool-wave.ts`。
- **009-B P1 experimental / 008 web-search**：out of scope。
- **009-C 字母页**：禁止。

### 0.7 剩余产品（本页 `ready/ready` 唯一 allowlist）

```text
bindMockToolRuntimeV1({ schemaVersion:1, files, pending, web, commands })
→ readFile    = createReadFileBuiltin({ files })
→ searchFiles = createSearchFilesBuiltin({ files })
→ writeFile   = createWriteFileBuiltin({ files })
→ askUser     = createAskUserBuiltin({ pending })
→ webFetch    = createWebFetchBuiltin({ web })
→ runCommand  = createRunCommandBuiltin({ commands })
```

闭集键恰好 `schemaVersion, files, pending, web, commands`。`schemaVersion` 恰好 `1`。五个对象必须是 `Object.prototype` 可枚举 data-descriptor；factory 失败（缺 Port 方法）→ `RUNTIME_OPTIONS_INVALID`。extra `origin` / `list` / `title` / `Date` / `Grant` / `host` / `shell` → `RUNTIME_OPTIONS_INVALID`。合法输出冻结 `{ readFile, searchFiles, writeFile, askUser, webFetch, runCommand }`。SOURCE 必须含字面静态 import 六个 `create*Builtin`（含 `createRunCommandBuiltin`）。不得重写 `invoke`。不得 import `host/` / `policy/**`。无 `Date`。缺 `commands` 或 `execute`/`cancel` → `RUNTIME_OPTIONS_INVALID`。

**CTR-ITEM-14-029。** fixture `FX-ITEM-14-023`。已验收 `FX-ITEM-14-020` 必须随闭集增键一起绿。不得占用 `FX-ITEM-14-001` / `003` / `004` / `005`。

允许修改：

```text
packages/sdk/src/testing/mock-tool-runtime.ts
packages/sdk/test/fixtures/item-14/mock-tool-runtime.v1.json
packages/sdk/test/fixtures/item-14/mock-tool-runtime-run-command.v1.json
packages/sdk/test/item-14/p0/mock-tool-runtime.test.ts
docs/items/ITEM-14-tool-runtime/work-orders/WO-ITEM-14-009-A.md
docs/items/ITEM-14-tool-runtime/contract.md
docs/items/ITEM-14-tool-runtime/behavior.md
docs/items/ITEM-14-tool-runtime/README.md
docs/items/ITEM-14-tool-runtime/plan.md
```

禁止改 006/007/005 产品、004 dispatch、public facade、Host crate。不得新建 `009-C`。

## 1. 功能与目标

P0 mock bind 一次装配已验收六个 shipped builtin，含 `run-command`。缺 `commands` Port 失败且不发明第六 invoke。这不是 public TestKit，不是第一波 dispatch。

## 2. 必要背景与系统边界

五 factory bind 已交付。`createRunCommandBuiltin` 现已验收。本页只把 `{ commands }` 交给 shipped factory。scripted Port ≠ Host 安全。不得拼 shell。

## 3. 架构位置与调用链

见 §0.7。必须放在 `packages/sdk/src/testing/mock-tool-runtime.ts`。

## 4. 技术逻辑

见 §0.7。测试必须接线 shipped `createRunCommandBuiltin`。bind-ok 后 `runCommand.invoke` 与单独 factory 相等。extra `origin`/`shell` bind 失败。缺 `commands.execute` bind 失败。006 leftover run-command 回归绿。

## 5. Contract

本 leftover 冻结 CTR-ITEM-14-029。public TestKit / contract 整表 / `009-C` / 14-004 wave 不得由执行者补猜。

## 6. 行为与边界

覆盖：合法六 factory bind；缺 commands / extra shell bind 失败；SOURCE 含 `createRunCommandBuiltin`。N/A：secret、tree-kill。无 `Date`。

## 7. 验收

`cwd=/Users/oreal/adeptify-home/repos/prologue`，exit 0：

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-14/p0/mock-tool-runtime.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-14/p0/builtin-run-command.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --noEmitOnError --target ES2024 --lib ES2024,DOM --module NodeNext --moduleResolution NodeNext --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --forceConsistentCasingInFileNames --resolveJsonModule --skipLibCheck false --types node,vitest/globals packages/sdk/src/testing/mock-tool-runtime.ts packages/sdk/test/item-14/p0/mock-tool-runtime.test.ts
node scripts/check-architecture.mjs --verify-only
```

DoD：必须调用 shipped 六个 factory（含 `createRunCommandBuiltin`）；无 `009-C`；无 `FX-ITEM-14-001` / `003` / `004` / `005`；未改 14-004 / 14-006 产品。

## 8. 失败与恢复

- 越出 §0.7 的 contract 整表 / public TestKit / `009-C` / 第一波 write 属于越界。
- 不得借本页把 12-005 / 13-007 / 14-004 / 14-008 / 14-009-B 标 ready。
- 本 WO 不改 roadmap、不 push origin。

## 9. 开工顺序

1. 只实现 §0.7 allowlist。
2. focused `FX-ITEM-14-023` + FX-020 回归 + run-command 回归 + isolated tsc 0 + `ARCHITECTURE_VALID`。
3. 不得新建 `009-C`。
