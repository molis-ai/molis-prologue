# WO-ITEM-01-109 M2 外部消费者证明

> 本 WO 只冻结真实消费者证明的授权边界、工作副本、观察合同与缺口交回规则。未获显式 consumer-owner authorization 前不得实现。Gate 0 / OBS `pass`、Memory Host 与 in-tree example 都不能关闭 M2 或本切片。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior | `ITEM-01` / `ACT-ITEM-01-109` / `CTR-ITEM-01-127` / `BEH-ITEM-01-109` |
| 设计修订 | `2` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 当前 blocker | 无。授权已闭合。含 03-045 的 `item-03-045-observe-1` VERIFIED 620-path 已只读 persist+同库 recover。空 catalog 正码=`MODEL_RESOLUTION_AMBIGUOUS`/`MODEL_REF_STALE`。Host/Provider smoke=`not_run`。本页不重建、不实现 Host、不 Mock transport。不把 M2 标 complete |
| Design review | revision 1 `REJECT 0/1/4`；revision 2 fresh scoped A 级复核=`ACCEPT 0/0/1` |
| Implementation review | closeout fresh scoped A 级 `ACCEPT 0/0/3`；观察记录已写入 ITEM-01；未改 SDK / live consumer；本页 `ready/done/accepted` 只证明授权工作副本公开调用链 fail-closed，不宣称 M2 complete |
| Milestone / 风险 / 完成等级 | `M2` / `A`（真实消费者迁移、Host/secret 边界、持久化与 restart、发布消费者证据）/ `授权+worktree+r3+真实 IPC+四 facade+persist+同库 recover 已跑；typed call fail-closed；Host/Provider smoke leftover` |
| 直接前置 | `WO-ITEM-01-026`、`WO-ITEM-01-108`、`WO-ITEM-01-111` 均 `done/accepted` |
| 后继 | 空 catalog 正码已观察。typed 成功发网 / Host-Provider smoke 仍后继，不解冻 05-007 / 03-012。M3 / Stage 3 / M8 / M9 产品实现不得因本页 accepted 而启动 |
| 迁移分类 | `适配复用`；把冻结的 Elsewhere 最小调用从 Adeptify `file:` 依赖迁到 shipped `@prologue/sdk` public `createRuntime`；vendor copy=`0` |

本页 `ready/done/accepted` 不计 executable buffer。`WO-ITEM-01-115`=`ready/done/accepted`。含 03-045 的 persist **已跑**，空 catalog 正码已到。`WO-ITEM-05-007` 整页仍 blocked。Host/Provider smoke=`not_run`。M2 仍 `planned`。

### 2026-09-01 closeout 观察（03-045 identity 只读 persist + recover）

授权五键仍有效。worktree `prologue-m2-consumer-042obs` HEAD exact `690b87a1fddc083cbcb1803346ba1301e8b3db2a`。existing CLI 在空 scratch `/Users/yijunwang/code/prologue-rc-m2-045` 写出 `item-03-045-observe-1` VERIFIED 620-path（digest `sha256:27360efd10a5a65f3aa9b52b2cc9385da9e6d3905f028d34372a7afd7e943222`，sourceRevision `9cd64a67efac720618d6569703c25c0d027d1f06`，含 03-045）。01-109 只读安装，未重建 builder、未改计数闭集。live Elsewhere 未写。证据：`host-ipc/logs/observe-run-109-045-persist.json` 与 `observe-run-109-045-recover.json`。

| 观察 | 结果 |
|---|---|
| Gate 0 `createRuntime({})` | `RUNTIME_OPTIONS_INVALID` |
| `createRuntime` + Host | persist `state=ready` 57ms；recover 同库 `state=ready` 38ms |
| 四 facade `projectModule` | persist 与 recover 均为 `ready + facadeBound:true` |
| `session.createSession.encrypted` | persist ok 57ms `m2.observe.session.1` rev 1 |
| AppData attach/create/query/get | persist ok |
| `model.prepare` purpose=`chat` | **return** 35ms `terminal_without_context` **`MODEL_RESOLUTION_AMBIGUOUS`** |
| `model.prepare` exact `model:model-1` | **return** 27ms `terminal_without_context` **`MODEL_REF_STALE`** |
| `model.start` purpose=`chat` | **return** 29ms `kind=failed` **`MODEL_RESOLUTION_AMBIGUOUS`** receiptDigest `sha256:3728ccc95cecfc57856c999f23079f9987799f70e8685579368353f42edfb734` |
| `functions.create` catalog.get | ok 23ms；stored exact `modelRef.id=model:model-1` |
| `functions.createContract` input/output | ok |
| `functions.run` | **return** 39ms `kind=failed` **`MODEL_RESOLUTION_FAILED`** `issueRefs=[{code:MODEL_REF_STALE,path:/model}]` evidence `pair_without_resolution` `modelCode=MODEL_REF_STALE` receiptDigest `sha256:a7366d6404c5616d7500c1bf708fed66a065c533a39ee054b2550f330bf518f8` |
| 同库 recover | `session.resumeSession` ok 3ms；`appData.get.restart` ok 3ms exact `record.01` |

这是 Node 044 / 03-045 的空 catalog 正码，不再是 stub `ATTACHMENT_MISSING`。Host/Provider smoke 仍 `not_run`。未把 M2/M3 标 complete。未解冻 05-007。本页不实现 catalog seed / execute；typed 成功发网仍后继。观察 worktree `prologue-m2-consumer-042obs` 不是 live Elsewhere，本轮保留作 harness，不等于 live checkout。

| identity | sourceRevision | tar | 含 045 | 结论 |
|---|---|---|---|---|
| `item-01-113-gate0` | `8f4f2a2a9197ee55264c82cff68e08e5811c676b` | 609 | 否 | 原 Gate 0，仍 VERIFIED |
| `item-01-114-r3` | `9ab28e0136124b8090446e9395e0b8320cacdc48` | 614 | 否 | Host value factory |
| `item-01-115` | `34def8c2398a5ba2dbaa69571eba883f5710e510` | 620 | 否（含 044） | persist 当时 `ATTACHMENT_MISSING` |
| `item-03-045-observe-1` | `9cd64a67efac720618d6569703c25c0d027d1f06` | 620 | 是 | 只读 persist+recover；空 catalog 正码 |

### 2026-09-01 owner-gap 观察（01-115 identity 只读 persist）

授权五键仍有效。worktree `prologue-m2-consumer-042obs` HEAD exact `690b87a1fddc083cbcb1803346ba1301e8b3db2a`。只读安装 `item-01-115`（digest `sha256:d4b46428558f2b66dc2c8151af786eb2a048fdd53952465a1eeb11e079f89627`）。live Elsewhere 未写。证据：`host-ipc/logs/observe-run-115-persist.json`。

| 观察 | 结果 |
|---|---|
| Gate 0 `createRuntime({})` | `RUNTIME_OPTIONS_INVALID` |
| `createRuntime` + Host | `state=ready` 55ms；四 facade `ready + facadeBound:true` |
| `session.createSession.encrypted` | ok 60ms |
| AppData attach/create/query/get | ok |
| `model.start` purpose=`chat` | **return** 35ms `kind=failed` `ATTACHMENT_MISSING` receiptDigest `sha256:24b22e52dc82c567392f5c5e1c6a4d715de9df900bdffb82f3fb7ef2d16438ac` |
| `functions.create` catalog.get | ok 26ms；stored exact `modelRef.id=model-1` |
| `functions.createContract` input/output | ok |
| `functions.run` | **return** 39ms `kind=failed` `ATTACHMENT_MISSING` `issueRefs=[{code:ATTACHMENT_MISSING,path:/model}]` evidence `pair_without_resolution` `modelCode=ATTACHMENT_MISSING` receiptDigest `sha256:d21cd1b0eee34a9bc0b76e61b9238d647f8c174f68398b5e0b75b3fdfb8cd16e` |

不是 Node 044 focused 的 `MODEL_RESOLUTION_FAILED` / `MODEL_REF_STALE`。不是 `MODEL_RESOLUTION_AMBIGUOUS`。Host/Provider smoke 仍 `not_run`。未把 M2/M3 标 complete。未解冻 05-007。下一 owner 不是 05-007：Tauri 空 catalog `start`/`run` 仍走 `ATTACHMENT_MISSING` / `pair_without_resolution`，与 Memory Host Node 正码不一致。

| identity | sourceRevision | tar | 含 044 | 结论 |
|---|---|---|---|---|
| `item-01-113-gate0` | `8f4f2a2a9197ee55264c82cff68e08e5811c676b` | 609 | 否 | 原 Gate 0 |
| `item-03-043-observe-1` | `d3373236649d6527e0bfe9cf4742b45bbe3ff782` | 614 | 否 | persist `ATTACHMENT_MISSING` |
| `item-01-115` | `34def8c2398a5ba2dbaa69571eba883f5710e510` | 620 | 是 | 已只读 persist；正码仍 `ATTACHMENT_MISSING` |

### 2026-08-31 owner-gap 观察（授权闭合后 fail closed）

一骏指向 `/code/elsewhere` 并授权本会话执行。闭合对象：

```text
schemaVersion: 1
repository: /Users/yijunwang/code/elsewhere
exactRevision: 690b87a1fddc083cbcb1803346ba1301e8b3db2a
writeSet: src/core-adapter/create-elsewhere-runtime.ts, src/core-adapter/create-core-product-journey-ai.ts, package.json, pnpm-lock.yaml
expiry: 2026-09-07T23:59:59+08:00
```

`exactRevision` 是该仓库当时 `git rev-parse HEAD` 的完整 40 位小写 hex，不是把历史短 SHA `690b87a1` 当成执行 revision 猜出来的。内存 decode 通过后：`realpath(repository) !== realpath(Prologue)`；`git worktree add --detach` 的 HEAD exact 等于授权 revision；write-set `lstat/realpath` 落在 scratch 内且不等于 live 对应文件。Node 证明结束后删除第一份 worktree。真实 WebView 证明用第二份 worktree，结束后同样 `worktree remove --force`。live Elsewhere 仍为预先存在的 dirty，本页未写 live checkout。

精确缺口（本页不 JIT owner WO、不改 `packages/sdk/**`）：

1. **Gate 0 tarball identity：** `WO-ITEM-01-114` 已在 `/Users/yijunwang/code/prologue-rc-m2-gate0/staging/item-01-114-r3/` 留下 VERIFIED 614-path 包（digest `sha256:4267dc433d72d7fadc6f6834ce98ebc6e600987bd3aaa4463fb432af74b7de6c`）。本页只读消费，未重建。
2. **Installed `createRuntime`（两次相同）：** 授权 worktree 将 `@prologue/sdk` 改为该 tarball 的 `file:` 引用并安装。两文件静态 `import { createRuntime } from "@prologue/sdk"`，不再 import `@adeptify/*`。`createRuntime({})` 两次都是 `RUNTIME_OPTIONS_INVALID`。worktree 已删除；live Elsewhere 仍为预先 20 条 dirty。
3. **Host value factory：** `import { createTauriHost } from "@prologue/sdk/host/tauri"` 为 function，keys=`["createTauriHost"]`。01-103 leftover-pin 的 public value=[] 已被 01-114 supersede。
4. **Host handshake / transport：** Node 工作副本两次 `HOST_TRANSPORT_UNAVAILABLE`。随后在 scratch 真实 Wry WebView 安装 `prologue_host_tauri::init()`（不是 MockRuntime / Memory Host）：`plugin:prologue-host|handshake_v1` 可达。同一 webview 第二次 handshake=`ROOT_GRANT_REQUIRED`，因此两次证明必须是两个 OS 进程。授权 worktree 两文件（`create-elsewhere-runtime.ts` / `create-core-product-journey-ai.ts`）各一进程调用 shipped `createRuntime({app, host: createTauriHost(), startup, composition})`，两次同码 `HOST_MANIFEST_INVALID`（retry=`never`，recovery=`upgrade_host`，5.690s / 5.409s）。raw IPC 成功 ≠ JS closed decode 成功。`prologue-host:default` permission set 未把 `handshake_v1` 授给窗口；显式 `prologue-host:allow-handshake-v1` 才允许。本页不 Mock transport、不读 `.env` / Keychain、不改 `packages/sdk/**`。
5. **Host/Provider smoke：** 默认 `not_run`。四 facade typed call / AppData / restart 未跑，因 handshake 回执未通过 JS manifest 校验。

未把 M2/M3 标 completed，未把 Gate 0 / OBS `pass` / Memory Host / raw IPC 升格为 `consumer_proven`。

### 2026-08-31 owner-gap 观察（真实 WebView 后 fail closed）

一骏授权本会话继续跑。同一五键对象仍有效。新 detached worktree HEAD exact `690b87a1fddc083cbcb1803346ba1301e8b3db2a`；write-set realpath 落在 scratch；只读消费 r3 tarball；两文件改为静态 `@prologue/sdk` / `@prologue/sdk/host/tauri`。scratch Tauri 二进制在 Prologue 仓外：`builder.plugin(prologue_host_tauri::init())`，capability 含显式 `prologue-host:allow-handshake-v1`。两次独立进程：

| 进程 | 工作副本入口 | Gate 0 | createRuntime |
|---|---|---|---|
| 1 | `create-elsewhere-runtime.ts` | `RUNTIME_OPTIONS_INVALID` | `HOST_MANIFEST_INVALID` 5690ms |
| 2 | `create-core-product-journey-ai.ts` | `RUNTIME_OPTIONS_INVALID` | `HOST_MANIFEST_INVALID` 5409ms |

`createTauriHost` keys=`["createTauriHost"]`，length=`0`。日志：`/Users/yijunwang/code/prologue-rc-m2-gate0/host-ipc/logs/result-run-1.json` 与 `result-run-2.json`。随后 `worktree remove --force`。live Elsewhere 仍为预先 dirty，未写 live checkout，未 push。

精确缺口（本页不 JIT owner WO）：

1. **ITEM-02 Host manifest closed-decode：** 真实 `handshake_v1` 已返回 identity/manifest/digest，但 shipped JS `validateHostManifest` 拒绝为 `HOST_MANIFEST_INVALID`。owner=ITEM-02，不是 ITEM-01。
2. **Consumer plugin ACL：** App 需 `prologue_host_tauri::init()` + 显式 `prologue-host:allow-handshake-v1`（`prologue-host:default` set 在 Tauri 2.11.5 未授权该 command）。Elsewhere `src-tauri` 仍注册 Adeptify handlers；不在本授权 write-set。
3. **同一 webview 只能绑定一次 runtime：** 第二次 handshake=`ROOT_GRANT_REQUIRED`。两次证明必须两个进程。

未把 M2/M3 标 completed。

### 2026-08-31 owner-gap 观察（02-045 后 handshake 通过）

`WO-ITEM-02-045` 把生产 `handshake_v1` digest 改为 CTR canonical UTF-8。同一授权五键、r3 tarball、scratch Wry + `prologue_host_tauri::init()`。两干净独立 OS 进程（不复用上一进程 sqlite）：

| 进程 | 入口 | Gate 0 | createRuntime |
|---|---|---|---|
| 1 | `create-elsewhere-runtime.ts` | `RUNTIME_OPTIONS_INVALID` | `ok` `state=ready` 7561ms |
| 2 | `create-core-product-journey-ai.ts` | `RUNTIME_OPTIONS_INVALID` | `ok` `state=ready` 141ms |

复用同一 app-data sqlite 的第二进程曾 `CLOCK_UNSAFE`（新 HostClock fingerprint 对已有 durable epoch）。清库后再跑才 `ready`。日志：goal scratch `m2-consumer-run-1.log` / `m2-consumer-run-2.log`。worktree 已删。live Elsewhere 未写。未把 M2 标 complete。

### 2026-09-01 owner-gap 观察（typed call / persist / restart）

一骏授权本会话继续跑。同一五键对象仍有效。新 detached worktree `prologue-m2-consumer-87pruux6` HEAD exact `690b87a1fddc083cbcb1803346ba1301e8b3db2a`；write-set realpath 落在 scratch；只读消费 r3 tarball；两文件静态 `@prologue/sdk` / `@prologue/sdk/host/tauri`。scratch Tauri：`prologue_host_tauri::init()` + 显式 `allow-handshake-v1`。先清 `com.prologue.m2.host-ipc` sqlite，再跑 persist；recover 复用同一库、不擦盘。

| 进程 | 入口 | 阶段 | Gate 0 | createRuntime | 其余 |
|---|---|---|---|---|---|
| 1 | `create-elsewhere-runtime.ts` | persist | `RUNTIME_OPTIONS_INVALID` | `ok` `state=ready` 16004ms | 四 `projectModule`=`ready+facadeBound:true`；encrypted Session `m2.observe.session.1` rev 1；AppData `notes.v1`/`record.01` create/query/get `ok`；`model.start`=`RECONCILIATION_REQUIRED`；`functions.run`=`FUNCTION_NOT_FOUND`；shutdown `storageFlushed=true` |
| 2 | `create-core-product-journey-ai.ts` | recover 同库 | `RUNTIME_OPTIONS_INVALID` | `CLOCK_UNSAFE` 6161ms `retry=after_restart` `recovery=reopen_runtime` | `resumeSession` / `appData.get` 未达（Runtime 未 ready） |

日志：`/Users/yijunwang/code/prologue-rc-m2-gate0/host-ipc/logs/observe-run-1.json` 与 `observe-run-2.json`。随后 `worktree remove --force`。live Elsewhere 仍为预先 dirty，未写 live checkout，未 push。Host/Provider smoke=`not_run`。未把 M2 标 complete。

### 2026-09-01 owner-gap 观察（02-046 后同库 recover）

`WO-ITEM-02-046` 把非 live 租约的异 fingerprint `acquire` 做成 owner-global `mutation_clocks` epoch restart。同一五键、r3 tarball、scratch Wry + `prologue_host_tauri::init()`。detached worktree `prologue-m2-consumer-avokn18r` HEAD exact `690b87a1fddc083cbcb1803346ba1301e8b3db2a`。先清 `com.prologue.m2.host-ipc` sqlite 跑 persist；recover 复用同一库、同一签名二进制、不擦盘。

| 进程 | 入口 | 阶段 | Gate 0 | createRuntime | 其余 |
|---|---|---|---|---|---|
| 1 | `create-elsewhere-runtime.ts` | persist | `RUNTIME_OPTIONS_INVALID` | `ok` `state=ready` 89ms | 四 `projectModule`=`ready+facadeBound:true`；encrypted Session `m2.observe.session.1` rev 1；AppData `notes.v1`/`record.01` create/query/get `ok`；`model.start`=`RECONCILIATION_REQUIRED`；`functions.run`=`kind=failed` `FUNCTION_NOT_FOUND`；shutdown `storageFlushed=true` |
| 2 | `create-core-product-journey-ai.ts` | recover 同库 | `RUNTIME_OPTIONS_INVALID` | `ok` `state=ready` 66ms（不再 `CLOCK_UNSAFE`） | exact-ref `resumeSession` `ok` 3ms；`appData.get.restart` `ok` 4ms；四 facade `ready+facadeBound:true`；`mutation_clocks` fingerprint 已换成 recover 进程 |

日志：`/Users/yijunwang/code/prologue-rc-m2-gate0/host-ipc/logs/observe-run-046-1.json` 与 `observe-run-046-2.json`。随后 `worktree remove --force`。live Elsewhere 仍为预先 dirty，未写 live checkout，未 push。Host/Provider smoke=`not_run`。未把 M2 标 complete。

### 2026-09-01 owner-gap 观察（03-041 tarball WebView persist）

existing CLI 在 `/Users/yijunwang/code/prologue-rc-m2-041` 写出 `item-03-041-observe-2` VERIFIED 614-path tarball（digest `sha256:18e915ff436ed227aca8f6c05f53281e005b2fe0f754b09c436a8e82a79a4ffb`，sourceRevision `6e774ea5bf1f91f8180595455c7eeb36f416b5ad`）。同一五键、scratch Wry + `prologue_host_tauri::init()` + `allow-handshake-v1`。detached worktree `prologue-m2-consumer-041obs` HEAD exact `690b87a1fddc083cbcb1803346ba1301e8b3db2a`。只读安装该 tarball；清 `com.prologue.m2.host-ipc` sqlite 后 persist。

| 进程 | 入口 | 阶段 | Gate 0 | createRuntime | typed Model |
|---|---|---|---|---|---|
| 1 | `create-elsewhere-runtime.ts` | persist | `RUNTIME_OPTIONS_INVALID` | `ok` `state=ready` 42ms | `model.start` throw `ModelDomainError` `RECONCILIATION_REQUIRED` 13ms（`retry=never`，`recovery=reconcile`）。不是 `kind=failed` `ATTACHMENT_MISSING`。`functions.run`=`kind=failed` `FUNCTION_NOT_FOUND`。四 facade `ready+facadeBound:true` |

日志：`/Users/yijunwang/code/prologue-rc-m2-gate0/host-ipc/logs/observe-run-041-1.json`。随后 `worktree remove --force`。live Elsewhere 仍为预先 dirty，未写 live checkout，未 push。Host/Provider smoke=`not_run`。未把 M2 标 complete。SDK focused `12/12` 不能替代本观察。

精确缺口（本页不 JIT owner 实现、不改 `packages/sdk/**`；协调者只入队下列 named owner）：

1. **`WO-ITEM-03-041`/`WO-ITEM-03-042`/`WO-ITEM-02-047` public Model start：** Node 用真实 `OperationApplicationService` + 生产 `projectM2ModelReplayTerminalRefV1` 已把 unassembled Resolution 收成 `kind=failed` `ATTACHMENT_MISSING`（focused `8/8` + 041 `12/12`）。WebView 旧诊断 `observe-run-043-site.json` 钉死 throw 根因是 Host leaseful `atomic_commit` 五键 receipt 缺 `leaseFence`（`validate-receipt`），不是 `validateStart`。01-109 用 614-path tarball `item-02-047-observe-1` digest `sha256:b65d5f20d331c8a1108b15ce26709ff64472b141010b76c49519962e36a3f29c` 在 scratch WebView 干净 sqlite persist：`createRuntime` ready 52ms；`model.start` **return** 24ms `kind=reconciliation_required` `stage=dispatch_prepare` `operation.m2.observe` rev 2 / `attempt.m2.observe` rev 1（`observe-run-047-persist.json`）。不再 throw。不是 `kind=failed` `ATTACHMENT_MISSING`。同库 recover `createRuntime` 34ms + `resumeSession`/`appData.get` exact-ref 成功（`observe-run-047-recover.json`）。不是 smoke pass。
2. **`WO-ITEM-05-024` Function catalog create：** public `functions.run` 无 catalog create 表面；对 `catalog.get` 返回 `kind=failed` `FUNCTION_NOT_FOUND`。composition 已有 durable repository。不得解冻 `WO-ITEM-05-007`，不得新建 `007-PUBLIC`。
3. **Consumer plugin ACL / 单 webview 一次 bind：** 仍成立；两次证明必须两个 OS 进程。

## 1. 功能与目标

`WO-ITEM-01-111` 已证明：仓库外 clean consumer 能离线安装真实 609-path tarball，并从 `@prologue/sdk` 调用 `createRuntime({})`，稳定得到 `RUNTIME_OPTIONS_INVALID`。这是 Gate 0，不是成功 Runtime，也不是 `consumer_proven`。

`WO-ITEM-01-026` 的 composition 与 Node 测试仍是 accepted 实现基线，但其 Elsewhere 两文件迁移、真实 typed call、restart、Host/Provider 与完整 M2 DoD 已被 `WO-ITEM-01-108` supersede 为未完成。GOAL §5 仍要求至少一个真实消费者（冻结为 Elsewhere）走完：

```text
安装真实 tarball
→ 只经 public API 创建 Runtime
→ Host handshake 与凭证边界成立
→ Session / Operation / Attempt
→ typed Function / Model call
→ 有界事件、Usage、Receipt、ResultResource
→ 持久化
→ 新进程按 exact ref 恢复或对账
```

完成后，调度者只能得到两种诚实结论之一：

1. 授权的 Elsewhere 工作副本已用 shipped `createRuntime` 证明上述观察；或
2. 证明在精确产品缺口处 fail closed，并在 ITEM-01 留下观察记录，由后继设计切片写独立 owner WO。

非目标：不修改 live Elsewhere/FlyLeaf checkout；不读未跟踪文件、`.env` 或 Keychain；不把 Memory Host、`@prologue/sdk/testing` value barrel、in-tree `examples/**`、source import 或 OBS Node `pass` 当成消费者证据；不实现 Host/Model/Function/Session/AppData 产品缺口；不改变 public/API/10-binding/package/native/wire；不把 Gate 0 的 `createRuntime({})` 当成成功；不宣布 M2/M3/M8/M9 完成；不进入 Stage 3；不 push。

## 2. 必要背景与系统边界

当前已确认事实：

1. public `createRuntime` 的 closed 输入键是 `app/host/startup`，可选 `composition.preset`（缺省 `finite_ai_workflow`）。空对象 `{}` 必须继续拒绝 `RUNTIME_OPTIONS_INVALID`。
2. `@prologue/sdk/host/tauri` 与 `@prologue/sdk/testing` 都是 type-only leftover-pin。公开 value `createTauriHost` / `createMemoryHost` 不存在；把 Memory Host 经 testing-p0 做成 value export 会改变 62-output public compile map，且不能关闭 `consumer_proven`。
3. `WO-ITEM-01-026` §4.5 冻结消费者为 Elsewhere，最小调用文件恰为 `src/core-adapter/create-elsewhere-runtime.ts` 与 `src/core-adapter/create-core-product-journey-ai.ts`。历史 freeze SHA `690b87a1` 只说明当时基线，不是本 WO 的执行 revision。ITEM-30 lock SHA 禁止复用。FlyLeaf 不是本切片冻结消费者；替换消费者必须由一骏确认。
4. 历史绝对路径 `/Users/oreal/adeptify-home/repos/elsewhere` 不是本机可执行事实。本机会话不得把任意 disk checkout 推断为授权 repository。
5. 真实 Host/Provider 条件在 OBS 中为 optional `not_run`。本切片默认同样 `not_run`，不得用 Mock 冒充。

根因不是 Gate 0 算错，而是 M2 退出门要求的真实消费者纵切尚未发生。本 WO 拥有证明程序，不拥有 Host/facade 产品实现。

| 输入 / 输出 | owner | 本 WO 责任 |
|---|---|---|
| 609-path RC tarball 与 Gate 0 | `CTR-ITEM-01-125` | 只消费与 Gate 0 相同的已 VERIFIED candidate identity，不改 builder、不重建 |
| public `createRuntime` / M2 facades | `CTR-ITEM-01-040` | 只经 public specifier 调用；缺口写成 ITEM-01 观察记录 |
| Host value factory / handshake | ITEM-02 / leftover-pin `01-103` | 不实现、不 wrapping、不用 Memory Host 顶替 |
| consumer-owner authorization | 一骏 | 本 WO 只做 in-memory-first closed decode 与 fail-closed |
| Elsewhere 最小两文件 | 授权 write-set | 只在 detached worktree 内按 write-set 修改跟踪源 |
| M2/M3 milestone 投影 | `CTR-ITEM-01-124` | 本 WO 永不把 milestone 标 completed |

## 3. 架构位置与调用链

本切片属于 governance / consumer-proof integration，不是 module core：

```text
consumer-owner authorization/1
→ in-memory closed decode（零消费者 I/O）
→ realpath(repository) ≠ realpath(Prologue)
→ git worktree add --detach <scratch> <exactRevision>
→ write-set ⊆ authorization.writeSet 且 realpath 落在 scratch
→ 只读消费 Gate 0 已 VERIFIED tarball identity
→ 两文件只从 @prologue/sdk 静态 import
→ shipped createRuntime({app, host, startup, composition?})
→ observe bound model/session/functions/appData
   或 ITEM-01 owner-gap 观察记录
→ Host/Provider 默认 not_run
→ 始终删除 worktree
→ 只把结论写回 ITEM-01 文档
```

调用链必须从 shipped public `createRuntime` 的 option decode 开始，不得从内部 composition、测试 seam 或已经 ready 的 Runtime fixture 起跳。禁止 consumer deep import。

所属层：ITEM-01 composition/public 的消费者证明，依赖方向为 App adapter → public facade。禁止反向改 module core、Host、testing leftover-pin 或 RC builder。

## 4. 技术逻辑

### 4.1 授权 closed decode

实现前必须拿到一份由一骏发出的 `ConsumerOwnerAuthorization/1`。它不是仓库文件，也不是聊天暗示。Closed 对象只允许这些 own enumerable 数据键：

```ts
type ConsumerOwnerAuthorizationV1 = Readonly<{
  schemaVersion: 1;
  repository: string;
  exactRevision: string;
  writeSet: readonly string[];
  expiry: string;
}>;
```

校验必须按下面唯一顺序执行。第 1–4 步只在内存里解码，通过之前禁止任何消费者 path/git/fs I/O，包括 `exists`、`realpath`、`lstat` 和 `git -C <repository>`。

1. own enumerable 数据键恰好上述五键；`schemaVersion` 必须是 number `1` 且不是 `-0`；五值类型闭合（`repository`/`exactRevision`/`expiry` 为 string，`writeSet` 为只含 string 的非空数组）。缺一、多一、原型不是 `Object.prototype`、accessor 或不可枚举键全部无效。
2. `exactRevision` 匹配 `^[0-9a-f]{40}$` 或 `^[0-9a-f]{64}$`。`HEAD`、tag、branch、短 SHA、大写 hex 全部无效。
3. `writeSet` 每项都是非空仓库相对 POSIX 路径：无绝对前缀、无 `..`、无空段、无反斜杠。未列入的跟踪源文件即使“看起来必要”也不得修改。
4. `expiry` 是带时区的 ISO-8601；`Date.parse` 成功且开工瞬间仍在未来。
5. 第 1–4 步全部通过后才允许文件系统：`realpath(repository)` 必须存在、为 git work tree，且 `realpath(repository) !== realpath(Prologue)`。相等性只比较 canonical realpath，禁止字符串字面比较。
6. 预期最小跟踪路径是上述两份 Elsewhere 文件。`package.json` / lockfile 只有出现在 write-set 里才能改跟踪内容；否则停止并请求扩大授权，不得静默扩 allowlist。
7. 不得从 ITEM-30、`690b87a1`、本机 `/Users/yijunwang/code/elsewhere` 或其他 checkout 推断上述字段。

第 1–4 步失败 ⇒ 执行状态保持 `blocked`，消费者 I/O = 0。第 5 步失败同样保持 blocked；此时允许的唯一 I/O 是对 `repository` 与 Prologue 的 realpath/git 身份检查，随后立即停止。

该五键对象不授予任何 env、secret、Keychain 或 Host/Provider 能力。本切片 Host/Provider smoke 默认 `not_run`。若将来要做公开环境变量存在性检查，必须另开设计并点名那份契约；不得给本对象加第六键。

### 4.2 工作副本

内存 decode 通过后：

1. 不覆盖 `TMPDIR`。
2. 在 `realpath(os.tmpdir())` 下 `mkdtemp` 得到 `prologue-m2-consumer-*` scratch。`realpath(scratch)` 必须既不是 `realpath(repository)` 的前缀/自身，也不等于或位于 `realpath(Prologue)` 内。
3. `git worktree add --detach <scratch> <exactRevision>`。随后在 scratch 内 `git rev-parse HEAD` 必须 exact 等于授权 revision。
4. 跟踪源文件只修改 write-set 子集。每个 write 目标必须先 `lstat` 再 `realpath`，结果必须落在 `realpath(scratch)` 内，且不等于 live `realpath(repository)` 下的对应文件。symlink 逃出 scratch 或指向 live checkout / Prologue / `.env` 即停止。
5. gitignored 安装产物（如 scratch 内 `node_modules`）不是越权写，但只能留在该 scratch 内，并随 worktree 删除。它们不能变成跟踪源文件，也不能写进 live checkout。
6. 禁止 `git add -A`、禁止写 live checkout、禁止 merge/push/reset live 分支。
7. 不读未跟踪文件、`.env`、Keychain、secret 文件或 Host 凭据存储。
8. 成功、失败、过期或中断都必须删除该 worktree；cleanup 失败要报告，不得留下可被当成 live checkout 的副本。

### 4.3 安装与调用

tarball 只消费与 Gate 0 相同的已 VERIFIED candidate identity（现有 RC staging / clean-consumer 已验证产物）。只读，不重建，不改 `scripts/**`。找不到该 identity 则本实现停止并保持 blocked / `not_run`，不得新造第二 locator，也不得为了拿包重跑 builder。

工作副本必须离线安装该 tarball。若安装需要改跟踪的 `package.json` / lockfile 而它们不在 write-set 中，停止并请求扩权。scratch 内 gitignored 安装产物按 §4.2.5 处理。依赖只能是 `@prologue/sdk` 的 tarball/file 引用，禁止 workspace link、git/url/tag/range、`@adeptify/*` 与 deep import。

两份最小文件必须改为只从 `@prologue/sdk` 静态 value-import `createRuntime`，并调用：

```ts
createRuntime(Object.freeze({
  app,
  host,
  startup,
  composition: Object.freeze({ preset: "finite_ai_workflow" }),
}))
```

`composition` 可省略，preset 缺省相同。`host` 必须是消费者可得的真实 `PrologueHost` 值。禁止 Memory Host、测试 double、或从 `@prologue/sdk/testing` 取 value。空 `{}` 仍是 Gate 0，不是本切片成功。

若 shipped public surface 不能提供 Host value factory，或 ready Runtime 的 `model/session/functions/appData` 仍缺席 / `facadeBound:false` / 只能 type-only，则只在 ITEM-01 状态文档写下观察记录（owner、缺失 factory、`facadeBound:false`、type-only specifier）并停止。独立 owner WO 由后继设计切片书写；本页不 JIT 其他 Item/WO，不改 `packages/sdk/**`、`scripts/**`、testing-p0 或 host-tauri-p0。

### 4.4 观察与里程碑

实现阶段的成功观察必须同时包括：四 facade 绑定且 `projectModule` 为 `ready + facadeBound:true`；一次 typed Function 或 Model 调用；AppData CRUD/query 持久化；新进程按 exact ref 恢复。拒绝、超时、取消、Provider 失败至少覆盖一条真实路径；其余无条件时诚实 `not_run`。本切片 Host/Provider smoke 默认 `not_run`。

任一 `not_run`、任一 owner gap、或真实消费者未走完上述闭环，都不得把 M2/M3 milestone 从 `planned` 改为 completed，也不得把 OBS `pass` 或 Gate 0 升格为 `consumer_proven`。本 WO 永不改 milestone 表；那是 `CTR-ITEM-01-124` 与协调者的后继状态更新。本 WO accepted 最多证明“授权消费者工作副本上的公开调用链”，不等于 GOAL §5 M2 退出门已全部满足。

## 5. Contract

### CTR-ITEM-01-127

- **Surface：** consumer-owner authorization closed decode、临时 detached worktree、授权 write-set 内的 Elsewhere 最小两文件，以及 ITEM-01 状态文档。无新的 SDK export、argv、error code、API Report 成员或 package 路径。
- **输入 / 输出：** 输入是由一骏发出的 closed authorization（五键、in-memory-first）+ 与 Gate 0 相同的已 VERIFIED tarball identity + shipped public `createRuntime`。内存 decode 失败时消费者 I/O 必须为 0。decode 通过后才对 `repository`/Prologue 做 canonical realpath 比较，并在 scratch worktree 上观察公开调用或写下 ITEM-01 owner-gap 记录。空授权、过期授权、live checkout 写入、secret 读取或 write-set 外跟踪文件修改的输出都必须是零 live-consumer 副作用。
- **稳定错误：** 不新增 public error。空对象继续 `RUNTIME_OPTIONS_INVALID`（Gate 0）。授权无效、越权写、secret 读取和工作副本身份漂移都使本切片 fail closed，并保持 `执行状态=blocked` 或停止实现。产品缺口沿用各 owner 闭集错误，不在 ITEM-01 发明第二套码。五键对象不授予 env/secret 能力。
- **Mock / 消费方：** 只承认授权 revision 的 Elsewhere 工作副本 + 真实 tarball + shipped `createRuntime`。Memory Host、in-tree example、source test、OBS Node mandatory `pass`、clean-consumer Gate 0 和 type-only leftover-pin 都不是本 Contract 的消费方证据。
- **版本：** `1`。改变冻结消费者、授权字段、允许 live checkout、把 Gate 0/OBS/`not_run`/Memory Host 升格为 M2 complete，或把 Host/facade 产品实现并进本 allowlist，均为 breaking，必须另行设计并由一骏确认。

## 6. 行为与边界

设计阶段允许修改：

```text
docs/items/ITEM-01-repository-governance/README.md
docs/items/ITEM-01-repository-governance/plan.md
docs/items/ITEM-01-repository-governance/contract.md
docs/items/ITEM-01-repository-governance/behavior.md
docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-109.md
docs/items/ITEM-01-repository-governance/roadmap.md
```

实现阶段额外允许修改的路径，只能是授权 `writeSet` 在 detached worktree 中的跟踪源子集，以及该 scratch 内 gitignored 安装产物。Prologue 侧仍只更新上列 ITEM-01 状态文档，可写入 owner-gap 观察记录，但不 JIT 其他 Item/WO，也不把 M2/M3 标 completed。禁止修改 `packages/**`、`scripts/**`、GOAL.md、其他 Item/WO、API Report、Prologue package/lock、live consumer checkout、`.pnpm-store/` 与 Git history。

安全：禁止读 secret、`.env`、Keychain；Host 是唯一执行边界。并发：同时只允许一个消费者 worktree writer。幂等：同授权重复开工必须先清理旧 scratch，不得续写。失败：任一越权或身份漂移立即停。崩溃恢复：worktree 不是 durable consumer 数据；消费者持久化只在 shipped Runtime 的 exact-ref 恢复路径上观察。不适用的 native helper、retry、sleep、ignore 全部禁止。

## 7. 验收

设计-ready（revision 2 已过；实现 closeout 后页首为 `ready/done`）：

1. 九个必需章节存在；`### CTR-ITEM-01-127` 五字段闭合。
2. 页首 `设计状态=ready`、`执行状态=done`；授权五键仍记录在观察段。
3. 文本明确 Gate 0 ≠ M2 complete，OBS `pass` ≠ milestone pass，Memory Host / in-tree example 不能关闭本切片。
4. 不把本页计入 executable buffer；roadmap 仍为 Stage 1 M2，M2/M3=`planned`。
5. fresh scoped A 级 design review=`ACCEPT` 且 Blocker/P1=`0/0`。
6. `node scripts/check-docs.mjs` 退出 0；Gate 0 测试仍证明 `createRuntime({})` → `RUNTIME_OPTIONS_INVALID`。
7. 只精确暂存设计 allowlist 并本地 checkpoint；不 push；live consumer 与 `.pnpm-store/` 不被修改。

实现验收（授权到达后；本 closeout 已跑）：

1. 第 1–4 步内存 decode 通过后才发生消费者 I/O；worktree HEAD exact 等于 `exactRevision`；write 目标 realpath 落在 scratch 内。
2. 两文件只经 `@prologue/sdk` 调用 shipped `createRuntime({app,host,startup})`，四 facade 绑定且可做 typed call、AppData 持久化与新进程 exact-ref 恢复；或 ITEM-01 已写下精确 owner-gap 观察记录且本页不改 SDK、不写其他 WO。
3. Host/Provider smoke 默认 `not_run`；不得用 Mock 冒充。
4. live checkout diff 为空；scratch worktree 已删除。
5. 本页不把 M2/M3 标 completed。

```bash
node scripts/check-docs.mjs
node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-01/m2-installed-consumer.test.ts \
  packages/sdk/test/governance/actual-tarball-runtime.test.ts \
  --maxWorkers=1 --fileParallelism=false
git status --short --untracked-files=all
git diff --check -- \
  docs/items/ITEM-01-repository-governance/README.md \
  docs/items/ITEM-01-repository-governance/plan.md \
  docs/items/ITEM-01-repository-governance/contract.md \
  docs/items/ITEM-01-repository-governance/behavior.md \
  docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-109.md \
  docs/items/ITEM-01-repository-governance/roadmap.md
```

## 8. 失败与恢复

授权缺席、内存 decode 失败、过期或 revision 不匹配：保持 blocked；decode 失败时零消费者 I/O。发现 live checkout 已被修改：立即停止，不把该 diff 当证据，不回滚用户既有改动，只报告路径。产品缺口：停止本页实现，只在 ITEM-01 写下观察记录；独立 owner WO 留给后继设计切片。Gate 0 回归失败：先交回 01-111 owner，不继续消费者迁移。找不到已 VERIFIED tarball identity：停止 / `not_run`，不重跑 builder。文档设计可独立回滚；worktree 失败按 §4.2 删除 scratch。无用户数据迁移，无外部补偿。

## 9. 开工顺序

1. 本 revision 只做设计冻结与 A 级 design review；执行保持 blocked。
2. 一骏发出 `ConsumerOwnerAuthorization/1` 后，把页首执行状态改为 `ready`，再以 fresh handoff 领取实现。
3. 单一 writer 先做 in-memory decode，再创建 detached worktree，只改 write-set 跟踪源，先观察 `createRuntime`，再决定 typed call/restart 或 ITEM-01 owner-gap 记录。
4. 不得并行改 SDK 或第二个消费者。
5. 实现后跑本页命令、fresh A 级 implementation review，Blocker/P1 清零，再由协调者同步 ITEM-01 状态并精确 checkpoint；默认不 push。
