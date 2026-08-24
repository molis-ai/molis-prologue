# WO-ITEM-14-008 leftover unique：catalog-only tool-search builtin

> 本页是 ACT-ITEM-14-008 **父页 leftover unique** 的唯一开工入口。**不得**新建 `008-B`（P1 git 在 ITEM-13；本 Item 字母 `009-B` 仍空给 experimental surface）。实现者只读本页 leftover remaining unique、CTR-ITEM-14-031、已验收 14-002 `createToolCatalog` / `ToolCatalog.list`、006-A duck-type 姿势、008-A freshness（只对照，不调用）。不得把 12-005 / 03-012 / 14-010 / 14-009-B 整页标 ready。不得 Host 发网 / Provider / hostname / multimodal Port / parent-summary。不得占用 `FX-ITEM-14-001` / `003` / `004` / `005` / `006` / `014`。禁止 `008-C`。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-14` / `ACT-ITEM-14-008` leftover unique tool-search |
| 设计状态 | `ready` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P1` 切片挂 M3 只读 catalog；**不是** 写/命令/网络 Tool 开门 |
| 主 Session 裁决 | **KEEP_BLOCKED 执行**：父 Action 为 P1/V1.x experimental；Core T-14 是并行 Tool 调度器，不是 catalog search |
| Contract / Behavior | CTR-ITEM-14-031；BEH-ITEM-14-007 leftover 窄化 |
| 前置 | 14-001/002 catalog `done`；008-A freshness `done`（本刀不调用）；006-A duck-type `done` |
| 迁移分类 | `适配复用` 006-A factory duck-type + 14-002 `catalog.list`；vendor copy=`0` |

## 当前结论

008-A 已验收 `freshness` 四字面。wrapping freshness 当 catalog search **过薄**。wrapping `catalog.list` 原样交 `ToolSnapshot`（含 `attachmentState` / schema）**过薄且违** BEH-007。剩余唯一可观察产品：`createToolSearchBuiltin` duck-type `catalog.list`，投影 **metadata-only** 页，不给 execute handle / attachment。web-search HTTP/Provider、multimodal Port、parent-summary **诚实 out of scope**。禁止 `008-C`。12-005 OS / 03-012 send / 14-010 Provider **KEEP_BLOCKED**（本 leftover 不得倒逼）。

## leftover remaining unique（本页 `ready/ready` 唯一 allowlist）

**已关闭：** 008-A `classifyWebSearchFreshnessV1`。

**本轮领取：** `createToolSearchBuiltin({ catalog })`。

**本轮明确不另冻：**

- **web-search hostname / HTTP / Provider / `web-search-port.ts`**：14-010 / CTR-013。本刀零发网。
- **multimodal-output-port / parent-summary-projector**：007 leftover 已判 placement；正文/Resource 仍开。wrapping 007-A 当 projector **过薄**。
- **009-B P1 experimental surface / public TestKit**：out of scope。
- **14-004 第一波 / broker execute / Effect**：catalog search 本身不 execute returned Tool。
- **008-C 字母页**：禁止。

### 0.7 剩余产品

```text
createToolSearchBuiltin({ catalog })
  builtinId="tool-search"
  effectClass="safe_read"
  invoke({ schemaVersion:1, limit, effectClasses?, requiredCapabilityKinds?, afterCursor? })
→ duck-type catalog.list(query)
→ freezeDeep metadata page
```

factory 闭集键仅 `catalog`。`catalog.list` 必须是可枚举 data-descriptor 函数。缺 `list` → `TOOL_INPUT_INVALID`，Port=0。

invoke 必填 `schemaVersion` 恰好 `1` + `limit` 整数 `1..500` 非 `-0`。可选 `effectClasses` / `requiredCapabilityKinds` / `afterCursor` 原样交给 `catalog.list`（字面与 14-002 catalog query 同形）。extra `origin` / `path` / `fetch` / `execute` / `callback` / `attachment` / `grant` / `host` / `freshness` → `TOOL_INPUT_INVALID` 且 **list=0**。

`list` 恰好一次。成功投影页闭集：

```ts
{
  schemaVersion: 1,
  snapshotRevision: number, // 从 catalog 页原样拷贝
  items: readonly {
    schemaVersion: 1,
    ref: ExactRef<"tool">,   // 拷贝 kind/id/revision；禁止 attachment
    title: string,           // 只从 manifest.title 拷贝
    effectClass: EffectClass
  }[],
  nextCursor?: string        // 仅当 catalog 页 own data-descriptor 存在且为 string
}
```

禁止把 `attachmentState` / `inputSchema` / `outputSchema` / `implementationKey` / `implementationFingerprint` / `callback` / execute handle 写入 items。`catalog.list` 抛 `TOOL_*` 原样上抛。architecture：adapter 只 import `tool/ports/tool-admin.ts` 的 **type** + 本文件 duck-type；禁止 `policy/**` / `host/**` / `tool/application/tool-catalog.ts` 运行时 import（测试注入 scripted `{ list }`）。禁止 `Date.now`。禁止调用 008-A freshness。

**CTR-ITEM-14-031。** fixture `FX-ITEM-14-025`。不得占用 `FX-ITEM-14-001` / `003` / `004` / `005` / `006` / `014`。

允许修改：

```text
packages/sdk/src/tool/adapters/builtin/tool-search.ts
packages/sdk/test/fixtures/item-14/builtin-tool-search.v1.json
packages/sdk/test/item-14/p0/builtin-tool-search.test.ts
docs/items/ITEM-14-tool-runtime/work-orders/WO-ITEM-14-008.md
docs/items/ITEM-14-tool-runtime/contract.md
docs/items/ITEM-14-tool-runtime/behavior.md
docs/items/ITEM-14-tool-runtime/README.md
```

禁止改 008-A 产品、002 catalog 产品、005 web-fetch、009 mock runtime、public `@prologue/sdk/tool`。不得新建 `008-C`。不得改 14-009-B 页首。

## 1. 功能与目标

用户经 builtin `tool-search` 查询已验收 catalog，只拿到 bounded metadata。调用 search **不**执行 returned Tool。缺 Port / extra execute 使 list=0。这不是 web-search，不是 Host 发网，不是 009-B experimental surface。

## 2. 必要背景与系统边界

X-03：ITEM-14 拥有 `tool/adapters/builtin/**`。14-002 已交付 `ToolCatalog.list`。CTR-007：ToolSearch 只返回 catalog metadata，不给 execute handle/attachment。BEH-007：catalog 无 attachment/callback。Plan ACT-008「P0无依赖」：本 leftover 不依赖 12-005 / 03-012 / 13-004 write。Hard M3：不得开放 write-file / command / network Tool；本 builtin 只读 catalog。

scripted `{ list }` ≠ 生产 Admin 安全。不得把 snapshot 当 execute handle。

## 3. 架构位置与调用链

见 §0.7。无 public facade。后继 009-B / 14-010 才谈 experimental / Provider。无网。

## 4. 技术逻辑

1. factory 读闭集 `{ catalog }`。缺 `list` 方法 → `TOOL_INPUT_INVALID`，list=0。
2. invoke 读闭集。extra execute/callback/attachment/origin → `TOOL_INPUT_INVALID`，list=0。
3. 调 `catalog.list` 一次；投影 §0.7 四键 item；freezeDeep。
4. 测试：合法 list=1 且 items 无 attachment；extra execute list=0；缺 catalog.list factory 失败；scripted `TOOL_NOT_FOUND` 原样；008-A freshness 测试仍绿且本 SOURCE 不含 `classifyWebSearchFreshnessV1`。

## 5. Contract

本 leftover 冻结 CTR-ITEM-14-031。web-search HTTP / multimodal / `008-C` 不得由执行者补猜。

## 6. 行为与边界

覆盖：合法 metadata 页；extra execute 拒绝；缺 Port 拒绝。N/A：secret（title 已是 catalog 安全字段；测试 canary 不得出现在 extra 键回显）。无 `Date`。无 Host。并发：单次 invoke 恰好一次 list。

## 7. 验收

`builtin-tool-search.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-14-025",contractVersion:1,cases:[...]}`。至少：合法一页、limit=1、extra execute list=0、缺 list 方法、scripted `TOOL_NOT_FOUND`、item 无 attachmentState。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-14/p0/builtin-tool-search.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-14/p0/web-search-freshness.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --noEmitOnError --target ES2024 --lib ES2024,DOM --module NodeNext --moduleResolution NodeNext --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --forceConsistentCasingInFileNames --resolveJsonModule --skipLibCheck false --types node,vitest/globals packages/sdk/src/tool/adapters/builtin/tool-search.ts packages/sdk/test/item-14/p0/builtin-tool-search.test.ts
node scripts/check-architecture.mjs --verify-only
git diff --check -- packages/sdk/src/tool/adapters/builtin/tool-search.ts packages/sdk/test/fixtures/item-14/builtin-tool-search.v1.json packages/sdk/test/item-14/p0/builtin-tool-search.test.ts
```

DoD：metadata-only；list 恰好一次；无 `008-C`；无 `FX-ITEM-14-001`；008-A 回归绿；`ARCHITECTURE_VALID`。不得声称 web-search / Host 发网已通。

## 8. 失败与恢复

需要 hostname / HTTP / Provider / multimodal / parent-summary，或把 14-010 / 12-005 / 14-009-B 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 只实现 §0.7 allowlist。
2. focused `FX-ITEM-14-025` + 008-A 回归 + isolated tsc 0 + `ARCHITECTURE_VALID`。
3. 不得新建 `008-C`。不得改 009 mock runtime 产品。
