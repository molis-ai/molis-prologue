# WO-ITEM-14-005 技术任务书

> 本页是 ACT-ITEM-14-005 **父页**剩余 inert web-fetch adapter 的唯一开工入口。**不得**新建 `005-A`。实现者只读本页 §0.7、CTR-ITEM-14-025、已验收 006 leftover write-file duck-type 姿势。不得把 12-005 / 03-012 / 13-005 / 04-011 整页标 ready。不得 Host 发网 / DNS / redirect / cookie。不得占用 `FX-ITEM-14-003` / `FX-ITEM-14-004` / `FX-ITEM-14-005`。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-14` / `ACT-ITEM-14-005` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |

## 当前结论

006 leftover 已交付 write-file duck-type Port。007 leftover 已交付 AskUser persist。本页 leftover 剩余唯一产品已交付 **`createWebFetchBuiltin`**：duck-type `web.fetch`，只接受 `https` URL 闭集，extra `origin`/`headers`/`cookies`/`authorization` 非法。write/command/script/ask-user → `TOOL_DISPATCH_UNAVAILABLE` 且 fetch=0。Host 网络 / ITEM-12 per-touch / live DNS **out of scope**。

**不得**新建 `005-A`。不得领取 `FX-ITEM-14-004` 整表。

## leftover（005 剩余唯一产品，已交付）

**已关闭：** 无字母切片。本页领取 adapter 编排半边。

**本轮明确不另冻：**

- **Host 发网 / DNS / TLS / redirect 复验**：out of scope。duck-type 只证明 JS `fetch` 闭集。
- **FX-ITEM-14-004 整表**：URL/DNS/redirect/MIME bomb。仍绑 Host。不得占用。
- **web-search / browser / cookie jar**：out of scope。
- **ResultResource persist / ITEM-04 create**：out of scope。交回 duck-type 结果。
- **005-A 字母页**：禁止。

### 0.7 剩余产品（本页 `ready/ready` 唯一 allowlist）

```text
createWebFetchBuiltin({ web })
  builtinId="web-fetch"
  effectClass="safe_read"
  invoke({ url, kind? })
→ url 必须 https:// 且无 userinfo
→ duck-type web.fetch({ url }) 恰好一次
→ 交回 freezeDeep(fetch 结果)
→ WEB_TARGET_DENIED / WEB_RESPONSE_INVALID / TOOL_POLICY_DENIED 原样上抛
```

factory 闭集键仅 `web`。`web.fetch` 必须是 function。invoke 闭集 `url` + 可选 `kind`。`kind` 缺省或 `web-fetch` 合法。`write-file`/`edit-file`/`run-command`/`script`/`ask-user` → `TOOL_DISPATCH_UNAVAILABLE` 且 fetch=0。extra `origin`/`headers`/`cookies`/`authorization`/`path`/`hunk` 非法。`http://` 或 `https://user:pass@` → `WEB_TARGET_DENIED` 且 fetch=0。不查 DNS，不发明 IP 表。architecture：adapter 禁止 `policy/**` / `host/**` / `agent/application`。

**CTR-ITEM-14-025。** fixture `FX-ITEM-14-019`。不得占用 `FX-ITEM-14-003` / `004` / `005`。

允许修改：

```text
packages/sdk/src/tool/adapters/builtin/web-fetch.ts
packages/sdk/test/fixtures/item-14/builtin-web-fetch.v1.json
packages/sdk/test/item-14/p0/builtin-web-fetch.test.ts
docs/items/ITEM-14-tool-runtime/work-orders/WO-ITEM-14-005.md
docs/items/ITEM-14-tool-runtime/contract.md
docs/items/ITEM-14-tool-runtime/behavior.md
docs/items/ITEM-14-tool-runtime/README.md
docs/items/ITEM-14-tool-runtime/plan.md
```

禁止改 006/007 产品、Host crate、public `@prologue/sdk/tool`。不得新建 `005-A`。

## 1. 功能与目标

Deliver Inert SSRF-safe web-fetch adapter with exact refs, bounded outputs, stable errors and evidence for the frozen ACT-ITEM-14-005 boundary.

> 候选描述。本 leftover 只冻 duck-type fetch adapter 半边。Host SSRF 仍 out of scope。

## 2. 必要背景与系统边界

write-file leftover 已证明 builtin 可 duck-type 已有 Port。web-fetch 尚无 Host Port。本页用同一姿势：factory 注入 `{ web.fetch }`，JS 只做闭集与 https/userinfo 闸，真正网络归后继 Host。不是 web-search，不是 browser。

## 3. 架构位置与调用链

见 §0.7。

## 4. 技术逻辑

见 §0.7。测试必须调用 shipped `createWebFetchBuiltin` 并计数 duck-type `fetch`。006/007 回归不在本 allowlist 产品里改。006-A 只读 builtin 保持绿。

## 5. Contract

本 leftover 冻结 CTR-ITEM-14-025。Host DNS / `005-A` / FX-004 不得由执行者补猜。

## 6. 行为与边界

覆盖：https ok fetch=1；origin/cookies persist=0；http 与 userinfo `WEB_TARGET_DENIED` fetch=0；command kind unavailable。N/A：secret 入 log。无 `Date`。

## 7. 验收

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-14/p0/builtin-web-fetch.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-14/p0/builtin-read.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --noEmitOnError --target ES2024 --lib ES2024,DOM --module NodeNext --moduleResolution NodeNext --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --forceConsistentCasingInFileNames --resolveJsonModule --skipLibCheck false --types node,vitest/globals packages/sdk/src/tool/adapters/builtin/web-fetch.ts packages/sdk/test/item-14/p0/builtin-web-fetch.test.ts
node scripts/check-architecture.mjs --verify-only
```

DoD：duck-type `fetch` 再交回结果；http/userinfo fetch=0；无 `005-A`；无 `FX-ITEM-14-004`。

## 8. 失败与恢复

- 越出 §0.7 的 Host 发网 / DNS / `005-A` 属于越界。
- 不得借本页把 12-005 / 03-012 / 13-005 标 ready。

## 9. 开工顺序

1. 只实现 §0.7 allowlist。
2. focused `FX-ITEM-14-019` + isolated tsc 0 + `ARCHITECTURE_VALID`。
3. 不得新建 `005-A`。
