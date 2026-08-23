# WO-ITEM-14-009-A 技术任务书

> 本页是 ACT-ITEM-14-009 **P0 mock 半边**剩余 testing kit 的唯一开工入口。**不得**新建 `009-C`。实现者只读本页 §0.7、CTR-ITEM-14-026、已验收 006-A / 006 leftover / 007 leftover / 005 leftover factory 姿势。不得把 12-005 / 04-011 / 13-005 / 14-008 / 14-009-B 整页标 ready。不得 public TestKit / contract 整表 / custom-tool example。不得占用 `FX-ITEM-14-001` / `003` / `004` / `005`。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-14` / `ACT-ITEM-14-009` 切片 `14-009-A` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |

## 当前结论

006-A 已交付只读 builtin。006 leftover 已交付 write-file。007 leftover 已交付 AskUser。005 leftover 已交付 web-fetch。本页 leftover 剩余唯一产品已交付 **testing `bindMockToolRuntimeV1`**：一次 bind 必须调用 shipped 五个 create factory，不重写 invoke。edit-file / run-command / script / Host 发网 / public TestKit / contract 整表 **out of scope**。

**不得**新建 `009-C`。不得领取 `FX-ITEM-14-001`～`005` 整表。不得把 009-B 标 ready。

主路径 03-010 / 13-005 / 05-007 / 12-005 仍 blocked，本页不借它们标 ready。

## leftover（009-A 剩余唯一产品，已交付）

**已关闭：** 006-A read/search；006 leftover write-file；007 leftover AskUser；005 leftover web-fetch。

**本轮明确不另冻：**

- **public `@prologue/sdk/testing` export**：out of scope。
- **contract suite / `tool-contract.test.ts` / `mock-parity.test.ts` / `examples/finite-ai-workflow/custom-tool.ts`**：out of scope。
- **edit-file / run-command / script builtin**：仍 `TOOL_DISPATCH_UNAVAILABLE` 外国；不得发明 adapter。
- **009-B P1 experimental / 008 web-search**：out of scope。
- **009-C 字母页**：禁止。

### 0.7 剩余产品（本页 `ready/ready` 唯一 allowlist）

```text
bindMockToolRuntimeV1({ schemaVersion:1, files, pending, web })
→ readFile    = createReadFileBuiltin({ files })
→ searchFiles = createSearchFilesBuiltin({ files })
→ writeFile   = createWriteFileBuiltin({ files })
→ askUser     = createAskUserBuiltin({ pending })
→ webFetch    = createWebFetchBuiltin({ web })
```

闭集键恰好 `schemaVersion, files, pending, web`。`schemaVersion` 恰好 `1`。`files` / `pending` / `web` 必须是 `Object.prototype` 可枚举 data-descriptor 对象；factory 失败（缺 Port 方法）→ `RUNTIME_OPTIONS_INVALID`。extra `origin` / `list` / `title` / `Date` / `Grant` / `host` → `RUNTIME_OPTIONS_INVALID`。合法输出冻结 `{ readFile, searchFiles, writeFile, askUser, webFetch }`（每项是 shipped builtin 冻结对象）。SOURCE 必须含字面静态 import 五个 `create*Builtin`。不得重写 `invoke`。不得 import `host/` / `policy/**`。无 `Date`。

**CTR-ITEM-14-026。** fixture `FX-ITEM-14-020`。不得占用 `FX-ITEM-14-001` / `003` / `004` / `005`。

允许修改：

```text
packages/sdk/src/testing/mock-tool-runtime.ts
packages/sdk/test/fixtures/item-14/mock-tool-runtime.v1.json
packages/sdk/test/item-14/p0/mock-tool-runtime.test.ts
docs/items/ITEM-14-tool-runtime/work-orders/WO-ITEM-14-009-A.md
docs/items/ITEM-14-tool-runtime/contract.md
docs/items/ITEM-14-tool-runtime/behavior.md
docs/items/ITEM-14-tool-runtime/README.md
docs/items/ITEM-14-tool-runtime/plan.md
```

禁止改 006/007/005 产品、004 dispatch、public facade。不得新建 `009-C`。

## 1. 功能与目标

P0 Tool Mock parity and clean custom Tool consumer

> 候选描述。本 leftover 只冻 testing bind 组合半边。contract 整表 / custom-tool example 仍 out of scope。

## 2. 必要背景与系统边界

五个 shipped factory 已能 duck-type Port。本页不发明第六 builtin。测试必须接到 shipped create*，bind-ok 后 invoke 与单独 factory 相等。edit/command/script 不得出现在输出键。

## 3. 架构位置与调用链

见 §0.7。必须放在 `packages/sdk/src/testing/mock-tool-runtime.ts`。

## 4. 技术逻辑

见 §0.7。测试：bind-ok 后 `readFile.invoke` 与单独 `createReadFileBuiltin` 相等；extra `origin` bind 失败；缺 `web.fetch` bind 失败。006-A 回归绿。

## 5. Contract

本 leftover 冻结 CTR-ITEM-14-026。public TestKit / contract 整表 / `009-C` 不得由执行者补猜。

## 6. 行为与边界

覆盖：合法 bind；read/write/ask/fetch 调 shipped；extra bind 键失败。N/A：secret。无 `Date`。

## 7. 验收

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-14/p0/mock-tool-runtime.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-14/p0/builtin-read.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --noEmitOnError --target ES2024 --lib ES2024,DOM --module NodeNext --moduleResolution NodeNext --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --forceConsistentCasingInFileNames --resolveJsonModule --skipLibCheck false --types node,vitest/globals packages/sdk/src/testing/mock-tool-runtime.ts packages/sdk/test/item-14/p0/mock-tool-runtime.test.ts
node scripts/check-architecture.mjs --verify-only
```

DoD：必须调用 shipped 五个 factory；无 `009-C`；无 `FX-ITEM-14-001`。

## 8. 失败与恢复

- 越出 §0.7 的 contract 整表 / public TestKit / `009-C` 属于越界。
- 不得借本页把 12-005 / 13-005 / 14-008 / 14-009-B 标 ready。

## 9. 开工顺序

1. 只实现 §0.7 allowlist。
2. focused `FX-ITEM-14-020` + 006-A 回归 + isolated tsc 0 + `ARCHITECTURE_VALID`。
3. 不得新建 `009-C`。
