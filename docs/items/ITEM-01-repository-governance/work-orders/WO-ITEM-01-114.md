# WO-ITEM-01-114 Public host/tauri createTauriHost value source-binding

> ITEM-01 唯一 package source-binding writer。把 `@prologue/sdk/host/tauri` 从 `WO-ITEM-01-103` type-only leftover-pin 接到 public value `createTauriHost`。产品 adapter 仍由 ITEM-02 拥有；本页只做 overlay / sourceBinding / 公开 value barrel。不在 01-109 实现 Host。不 wrapping Memory Host。不制造 11-cut。不解锁 01-012 / 01-008。Host command 增量=0。不改 adapter 业务。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior | `ITEM-01` / `ACT-ITEM-01-114` / `CTR-ITEM-01-129` / `BEH-ITEM-01-111` |
| 设计修订 | `3` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 当前 blocker | 无 |
| Design review | fresh scoped A 级 `ACCEPT 0/0/3`（P2：leftover `hostTauriP0*` 命名；WO r2 措辞已对齐 r3；durable-gate0 标题已对齐 614） |
| Implementation review | fresh scoped A 级 `ACCEPT 0/0/3`；Blocker/P1=`0/0`；focused 25/25；CLI `item-01-114-r3` VERIFIED 614-path |
| Milestone / 风险 / 完成等级 | `M2` / `A`（public Host factory、API Report、RC overlay）/ `功能可用 public value` |
| 直接前置 | `WO-ITEM-01-103`、`WO-ITEM-02-008`、`WO-ITEM-01-109` 观察、`WO-ITEM-01-113` 均已闭合或 accepted |
| 后继 | `WO-ITEM-01-109` 再跑授权 worktree：`import { createTauriHost } from "@prologue/sdk/host/tauri"` |
| 迁移分类 | `适配复用`；vendor copy=`0` |

## 1. 功能与目标

01-109 两次安装 01-113 tarball：`createRuntime` 为 function，`{}`→`RUNTIME_OPTIONS_INVALID`，但 `import("@prologue/sdk/host/tauri")` keys=`[]`。产品 `createTauriHost` 已在 `host/tauri.ts`；RC overlay 仍 `export * from "../host-tauri-p0.js"`。

完成后，installed `@prologue/sdk/host/tauri` 的 runtime export 含 `createTauriHost` function，无参，模块求值后同步调用并返回 `PrologueHost`。`host-tauri-p0.ts` 留作历史 leftover 文件，不再作为 public specifier binding。

非目标：不改 adapter/handshake/ACL/native；不 wrapping Memory Host；不把 Host 写进 01-109 allowlist；不宣布 M2 complete；不制造 11-cut；不解锁 01-012；inspect `{module:"host"}` 仍 `CAPABILITY_MODULE_UNKNOWN`。

## 2. 必要背景与系统边界

| 输入 / 输出 | owner | 本 WO 责任 |
|---|---|---|
| 产品 `createTauriHost` | ITEM-02 / `host/tauri.ts` + adapter | 不改业务，不改产品 bytes |
| package source-binding | ITEM-01 generator | overlay payload、binding path/owner、公开 value barrel |
| 01-103 leftover-pin | CTR-ITEM-01-118 | 本条 supersede **public specifier value=[]**；p0 文件与 01-103 表面测试继续钉 type-only p0 本身 |
| 01-109 消费者 | CTR-ITEM-01-127 | 本页交付 public value；01-109 只读消费 |

公开 RC 有两套互不重叠的编译图：

- public `compileCandidate`：只含 generated overlay + p0/value 绑定文件。静态 `from "./tauri/adapter.js"` 会在这张图里解析失败；若把 adapter 放进 public 图，会 emit `host/tauri/adapter.js` 并与 private 546 输出碰撞。
- private `compilePrivateRuntime`：从 `composition/m2-runtime.ts` 可达的 546 源，含真实 adapter，**不含** 公开 barrel `host/tauri.ts`。

因此不能把 sourceBinding 指到 overlay 同路径 `packages/sdk/src/host/tauri.ts`（API `addSource` duplicate），也不能让 overlay 静态 re-export adapter。本页沿用 `package-info.createRuntime`：公开 value 文件动态 import 私有 adapter；`createTauriHost` 保持同步无参（模块顶层 `await import`，求值完成后导出的仍是 function）。

## 3. 架构位置与调用链

```text
packages/sdk/src/host-tauri-value.ts
  top-level await import("./host/tauri/adapter.js")
  export const createTauriHost
→ generate-entrypoints overlay dist/host/tauri.js
   `export { createTauriHost } from "../host-tauri-value.js";`
→ sourceBinding ownerItem=ITEM-01 path=packages/sdk/src/host-tauri-value.ts
→ API Report member createTauriHost kind=value
→ clean tarball @prologue/sdk/host/tauri
→ 01-109 import { createTauriHost }
```

## 4. 技术逻辑

1. 新增 ITEM-01 `packages/sdk/src/host-tauri-value.ts`：与 `createRuntime` 相同的 `@ts-expect-error` 动态 import，指向 `./host/tauri/adapter.js`。导出 `createTauriHost` 为无参 function。
2. `generatedPayload` / `generatedBodyKind` 对 host/tauri 改为 `export { createTauriHost } from "../host-tauri-value.js";\n` 与 `host-tauri-value-reexport-v1`。
3. sourceBinding `ownerItem=ITEM-01`、`path=packages/sdk/src/host-tauri-value.ts`；expected bytes 恰好该文件。p0 不再是 public specifier 的 sourceRef。
4. public extra compile root 用 value 文件替换 p0。private compile 增加第二 root `packages/sdk/src/host/tauri/adapter.ts`，把 m2-runtime 达不到的 5 个 adapter 图文件编进 tarball（adapter、secure-content、permission-snapshot-relation 及两条 policy adapter）。private 546→551，tar 609→614。p0 文件留在仓库供 01-103 测试，不进入 public outputs。这 supersede CTR-ITEM-01-125 的 exact-546-only 闭集，仅为此 Host factory 可达图。
5. `generate-api-report.mjs` / `build-sdk-rc.mjs` / `test-clean-consumer.mjs` / entrypoint / API / clean-consumer / reproducible-build 测试同步同一 binding。更新 frozen plan/API digests 为 current 真值。
6. 不改 `adapter.ts`、产品 `host/tauri.ts` bytes、crates、ACL。Host command 增量=0。

## 5. Contract

### CTR-ITEM-01-129

- **Surface：** `@prologue/sdk/host/tauri` public value `createTauriHost`；ITEM-01 overlay/sourceBinding/`host-tauri-value.ts`；API Report member。无新 specifier。无 Host command。
- **输入 / 输出：** 无参 `createTauriHost()`；runtime export 含该 function。payload 恰好 `export { createTauriHost } from "../host-tauri-value.js";\n`。binding owner ITEM-01 path=`packages/sdk/src/host-tauri-value.ts`。p0 不再是 public specifier 的 sourceRef。
- **稳定错误：** overlay/binding 漂移=`ENTRYPOINT_SOURCE_BINDING_INVALID`。inspect `{module:"host"}` 仍 `CAPABILITY_MODULE_UNKNOWN`。不新增 public error。
- **Mock / 消费方：** 01-109 授权 Elsewhere worktree。Memory Host 不是本条证据。01-103 p0 表面测试继续钉 p0 文件本身。
- **版本：** `3`。本条 supersede CTR-ITEM-01-118 中 **public specifier value=[] / p0 payload**。不 supersede 01-012 exact11 裁决。升 native bundle、改 adapter、Host command 增量非 0、把 binding 指到 overlay 同路径或静态 import adapter，均为 breaking。本条 additive 把 private compile 第二 root 定为 `host/tauri/adapter.ts`，private JS 546→551，tarball 609→614。

## 6. 行为与边界

允许修改：

```text
packages/sdk/src/host-tauri-value.ts
scripts/generate-entrypoints.mjs
scripts/generate-api-report.mjs
scripts/build-sdk-rc.mjs
scripts/test-clean-consumer.mjs
packages/sdk/test/governance/entrypoint-generation.test.ts
packages/sdk/test/governance/reproducible-build.test.ts
packages/sdk/test/governance/api-report.test.ts
packages/sdk/test/governance/clean-consumer.test.ts
packages/sdk/test/governance/actual-tarball-runtime.test.ts
packages/sdk/test/item-01/host-tauri-value-surface.test.ts
packages/sdk/test/item-01/durable-gate0-candidate.test.ts
api-report/@prologue-sdk.api.md
docs/items/ITEM-01-repository-governance/{README.md,plan.md,contract.md,behavior.md,roadmap.md}
docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-114.md
```

禁止改 `packages/sdk/src/host/tauri/adapter.ts`、`packages/sdk/src/host/tauri.ts` 产品 bytes、`packages/sdk/src/host-tauri-p0.ts`、`crates/**`、01-109 实现 Host、Memory Host value barrel、GOAL.md。禁止把 01-012 / 01-008 标 ready。

## 7. 验收

1. 九章节与 `### CTR-ITEM-01-129` 五字段闭合。
2. `createEntrypointPlan` host/tauri payload 为 `export { createTauriHost } from "../host-tauri-value.js";\n`；sourceRef path=`packages/sdk/src/host-tauri-value.ts` owner=`ITEM-01`。
3. installed/public import `createTauriHost` 为 function；无参；模块求值后同步返回 Host。
4. CASE-09 仍 mismatch；implemented 仍 10；不 11-cut。01-103 p0 表面测试仍绿。
5. `node scripts/check-docs.mjs` 退出 0。

```bash
node scripts/check-docs.mjs
node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-01/host-tauri-value-surface.test.ts \
  packages/sdk/test/governance/entrypoint-generation.test.ts \
  packages/sdk/test/governance/host-tauri-p0-surface.test.ts \
  --maxWorkers=1 --fileParallelism=false
node scripts/generate-entrypoints.mjs --verify-only
node scripts/generate-api-report.mjs --verify-baseline
```

## 8. 失败与恢复

binding 非法 fail closed。API digest 漂移先重跑 generator 取 current 真值再冻结。不领取 invoke。文档可独立回滚。

## 9. 开工顺序

1. 冻结本页 revision 3。
2. 新增 value barrel，改 generator overlay/binding。
3. 更新测试与 API baseline。
4. private 第二 root `adapter.ts`；CLI `item-01-114-r3` 供 01-109 只读。
5. 默认不 push。
