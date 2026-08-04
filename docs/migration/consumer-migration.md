# 真实消费者迁移设计

状态：设计审计

审计日期：2026-08-04

## 1. 锁定仓库与依赖现状

| 消费者 | 仓库根 | 审计 revision | 依赖现状 |
|---|---|---|---|
| Adeptify Shell / Nexus | `/Users/yijunwang/code/adeptify` | `409f9ff2efb1b8748aeff363757e4fcfd7c71271` | 内部 legacy public-api；只零散使用新 SDK provider/Host |
| Elsewhere | `/Users/yijunwang/code/elsewhere` | `ba7e06238a8c2eae249744cb68cbf4520c24e301` | `file:../adeptify/adeptify-next/client-core/ts/sdk` |
| Pocket Museum | `/Users/yijunwang/code/pocket-museum` | `606cf6b9062dc0c82082af16fa6f17954ecf90dd` | `file:../adeptify/adeptify-next/client-core/ts/sdk` |
| Collision | `/Users/yijunwang/code/collision` | `4e767e66a4442f0625c6ab720554487528305297` | `file:../adeptify/adeptify-next/client-core/ts/sdk` |
| Flyleaf | `/Users/yijunwang/code/flyleaf` | `62899125123b4f67230ddf6975e4ec572f95b40e` | `file:../adeptify/adeptify-next/client-core/ts/sdk`；文档记录 symlink 问题 |

四个外部消费者当前都不是 clean package consumer。迁移验收不能复用这些 path dependencies；必须先打 `@prologue/sdk` tarball，再复制最小 fixture 到无 sibling source 的临时目录安装和运行。

## 2. 总切换协议

每个消费者按能力纵向切，不按“先复制所有类型、再改所有调用者”横切：

1. 锁定旧读写 owner、数据 key/schema、operation identity、effect receipt 与调用链；
2. 新 Prologue Contract 先通过 runtime/mock parity；
3. 必要时建立一次性 `adapter`，只翻译输入输出，不持有数据、不生成第二个 id；
4. 旧 owner 进入只读 shadow compare；禁止同时向新旧 provider 发真实请求；
5. 在一个原子 cutover 中关闭旧写，开启新写；迁移既有数据并校验 checksum/count/ref；
6. 切读，观察错误/恢复/性能；
7. 删除 adapter、path dependency、旧 state key 和 import；扫描无 `@adeptify/*`。

任何副作用不可 shadow execute。只能比较 `prepare`/policy 结果；真实 `execute` 始终只有一个 owner。

## 3. Adeptify Shell / Nexus

### 真实调用链

`adeptify-next/client-app-adeptify/pc/shell/src/ai/createShellAppAiComposition.ts` 创建 legacy `createAiApi`、legacy `createRuntimeAiSession`、`createFileResultResourceStore`，同时从发布 SDK 获取 `BUILT_IN_PROVIDER_ADAPTERS` / `ProviderAdapterRegistry`。同目录的 `createShellModelResolver.ts` 又委托 legacy `ModelProfileApi.resolveEffectiveModel`。这是一条混合链，不是 `createClientCoreRuntime` 的产品验证。

Nexus 的唯一 stream subscription 在 `adeptify-next/client-app-adeptify/modules/nexus/runtime/stream-subscription.ts` 调用 `AiApi.executeTaskCommand()`；draft/session 分别位于相邻的 `runtime/draft-session-lifecycle.ts` 与 `service/session-service.ts`。Cognia 也通过 `adeptify-next/client-app-adeptify/modules/cognia/runtime/cognia-runtime-ai-owner.ts`、`runtime/cognia-ai-adapter.ts`、`service/query-answer-service.ts` 创建/预检 session 并调用 task command。Settings 的 model UI 在 `adeptify-next/client-app-adeptify/modules/settings/model/ui/components/ModelManagerSection.tsx` 写 legacy model/credential。

### Capability mine → Prologue Item

Nexus 的产品壳会退役，但通用 runtime/domain 实现不能只作为 retired evidence。固定 source checklist 含 7 个不计入 248 的 foundations；原始池是 195 个本期 + 53 个 N/A，latest-code/scope 核实后的当前源状态是 187 个本期 + 61 个 N/A，总计始终为 248 个 exact `NX-*` feature ID。它们必须逐项进入 `nexus-feature-disposition.yaml`，再聚合到下表的 capability family；Nexus 的本期/N/A 不自动决定 Prologue priority/disposition。实际复制仍需锁定具体文件并先写 `docs/VENDOR.md`。只有 UI、Shell composition、产品 DTO 和产品写入 owner 默认删除。

| 行为证据 | 目标 Item | 迁移策略 | 产品 owner / drop |
|---|---|---|---|
| task start、stream、cancel、error、session continuation | ITEM-04/07/08/24 | `reshape` | Nexus Card、draft UI、导航、view state 全部产品层/drop |
| mode、plan、TaskBoard、progress | ITEM-09 | `reshape` 行为，不保留 Nexus DTO | 产品看板渲染与页面状态不入 SDK |
| HITL、tool prepare/confirm、artifact mutation | ITEM-10/12/14/23 | `reshape` 到单 effect/write owner | Nexus modal、toast、Card 不入 SDK |
| context、instructions、compaction | ITEM-11 | `reshape` | workspace UI 与产品 prompt 文案不入 core |
| local file/folder/web Source ingestion、versioned index、search、citation、Context binding | ITEM-13/23 + ITEM-04/11 resource/context | P1 通用机制 `reshape`；产品 Source schema `app-owned` | Nexus Source workbench/UI、Flyleaf Source/Knowledge lifecycle 不入 core |
| checkpoint/restart、subagent、hooks | ITEM-15/16/17 | `reshape` | Nexus-specific routing 不兼容 |
| cross-Session request/handoff/response 与 late-result isolation | ITEM-29 + ITEM-09/17 | `reshape` 到 durable delivery receipt；Board 只做投影 | Nexus inbox/card/routing UI 为产品层/drop |
| model/credential/settings | ITEM-03 | 发布/legacy 两 owner 合并 | Settings UI 留产品层 |
| Character | ITEM-18 | domain/executor binding `reshape` | Character Studio UI 留产品层 |
| Skill/MCP | ITEM-20/21 | pack/transport/schema/policy `reshape` | 内置 skill 内容按产品/pack 管理 |
| Web/Slack/Feishu/RSS | ITEM-22/23 或产品 plugin | `adapter/drop` | connector auth、reader、source Card 都不进 core |
| artifact intake/library/lifecycle/mutation | ITEM-23 | 汇入单 application service | artifact UI/type-specific editor 留产品层 |
| 产品对象持久化、secure body/header commit、schema migration | ITEM-27 | 通用 typed/secure/atomic 机制 `reshape`；具体 schema `app-owned` | Nexus DTO/repository owner 不进入 SDK |
| data/query connector 与 schema/result lineage | ITEM-28（P1）/ITEM-21/22 | 通用 driver/query safety `reshape`；具体 connector `app-owned/plugin` | Nexus data view、连接 UI 与产品 query history 不进入 core |
| privacy、usage、diagnostics、worker lifecycle | ITEM-24/25 | 通用 receipt/retention/background state `vendor/reshape` | 产品 analytics、页面状态和 worker UI `drop` |

### Adeptify 切片顺序与 fixture

1. **Model seam（ITEM-03）**：把 settings 与 `createShellModelResolver` 切到 Prologue model service；fixture 覆盖 credential key 不回 JS、default resolution receipt、reasoning/tool capability、restart。
2. **Session/operation/resource seam（ITEM-04/05）**：从 legacy execution store 迁移；fixture 覆盖 Nexus 与 Cognia 的 create/continue/cancel/restart/purge，以及 ProductFunction replay。
3. **Agent seam（ITEM-07..17）**：用 `stream-subscription.ts` 的 observed event sequence 做 golden fixture；只保留 canonical event 与 refs。
4. **Domain seam（ITEM-18..23）**：Character/Memory/Skill/MCP/Artifact 逐 owner 切；Nexus-specific sources 作为 plugin/product adapter。
5. 删除 legacy public-api runtime 依赖。Nexus 产品壳被淘汰时，已提炼的通用 runtime/domain 实现由 Prologue Item 正式拥有，consumer sequences 留作 contract fixture；不留下永久 `AiApi`/TaskCommand compatibility layer。

验收：同一任务绝不同时调用两个 provider；同一 session/artifact 不双写；旧 state 与新 state count/ref 对账；Nexus UI 删除不影响 Prologue tests。

## 4. Elsewhere

### 真实 imports 与调用点

- `src/core-adapter/create-elsewhere-runtime.ts`：从 `model-runtime` 启动 `createClientCoreRuntime` 和 Tauri Host，并把 `host.storage`、`host.secureContent` 交给产品 repository。
- `src/core-adapter/create-core-model-settings.ts`：credential/model create、update、replace、delete、default、resolve；用 raw ModelCall 做连接测试。
- `src/core-adapter/create-core-product-journey-ai.ts`：注册 contracts 与 8 个 ProductFunctions；ensure session；`product.run().result()`。
- `src/core-adapter/create-core-ai-session-deletion.ts`：get/purge session。
- `src/core-adapter/create-core-journey-repository.ts`：直接用 raw Host storage/secure content 保存产品域数据。

### 迁移映射

| 切片 | Item | 策略 | 退出门 |
|---|---|---|---|
| Host/runtime bootstrap | ITEM-02 | `reshape` | manifest mismatch fail closed；无 raw Host 泄漏 |
| credential/model/connection test | ITEM-03/04 | `reshape` | secret 不回 JS；connection test 也是可取消、可追踪 operation |
| session/resource | ITEM-04 | `keep/reshape` | create/restart/purge/key-first delete |
| contracts + 8 ProductFunctions | ITEM-05 | `keep/reshape` | exact ref、validation、idempotent replay、result resource |
| journey repository | 产品 owner + ITEM-27 AppData | `reshape/adapter` | raw storage 依赖退出；typed collection + secure body/header atomic commit；adapter 无第二份数据/identity |

验收 fixture：8 个 function 的 schema fingerprint；正常/validation/provider failure/cancel/restart/replay；journey privacy 与 AppData key-first purge；旧 repository 到 ITEM-27 collection 的逐记录 checksum/version/receipt；package tarball clean install。

## 5. Pocket Museum

### 真实 imports 与调用点

- `src/sdk/runtime.ts`：Host/runtime、credentials/models/resolve/session。
- `src/domain/curatorial-function.ts`：Contract 与 ProductFunction 注册。
- `src/domain/workflow.ts`：ProductFunction run/result。
- `src/sdk/source-import.ts`：创建 original/preview ResultResources，失败时回滚 purge。
- `src/domain/workspace-repository.ts`、`src/domain/exhibition-repository.ts`：把 ResultResource 当产品记录数据库，以 create/regenerate/list/read 实现 CRUD。

### 迁移映射

| 切片 | Item | 策略 | 退出门 |
|---|---|---|---|
| bootstrap/model/session | ITEM-02/03/04 | `keep/reshape` | 与 Elsewhere 共用 runtime fixture |
| curatorial function | ITEM-05 | `keep/reshape` | multimodal、structured output、exact function/contract ref |
| source import | ITEM-04 | `keep/reshape` | original/preview lineage、range read、failure rollback、purge |
| workspace/exhibition repository | 产品 owner + ITEM-27；仅用户晋升资产时进入 ITEM-23 | `reshape/adapter` | ResultResource 只存正文/opaque resource；typed 产品索引、CAS、关系由 AppData collection，Artifact 不成为第二 owner |

验收 fixture：同一 source 的 original/preview provenance；中途失败无 orphan；CAS 冲突不 last-write-wins；重启后可读；resource purge 与产品记录删除边界清楚；不能把 list ResultResources 当无约束 domain query。

## 6. Collision

### 真实 imports 与调用点

- `src/sdk/runtime.ts`：runtime、一个 capabilities extension、public document source。
- `src/domain/capabilities.ts`：Tool、有限 Skill、MCP 和 side-effecting docket。
- `src/domain/workflow.ts`：prepare/execute/readResult 与 ProductFunction。
- `src/App.tsx`：显式 `prepare → decide → execute`；feedback list/delete。
- `src/domain/feedback-preferences.ts`：Preference collection CRUD。
- `src/domain/recovery.ts`：列 pending/reconciliation 与 ProductFunction operations/open。
- `src/sdk/source-input.ts`：public web/image/text 输入。

### 迁移映射

| 切片 | Item | 策略 | 退出门 |
|---|---|---|---|
| base runtime/function/resource | ITEM-02..05 | `keep/reshape` | 与共同 contract fixtures 一致 |
| Tool + approval + side effect | ITEM-10/12/14 | `reshape` | effect class、policy、sandbox、approval、receipt、unknown/reconcile |
| finite Skill | ITEM-20 | `adapter/reshape` | 不能把旧有限 definition 当完整 Skill Contract |
| MCP | ITEM-21 | `reshape` | transport/auth/schema snapshot/policy/raw content resource 化 |
| explicit feedback preference | 产品 owner + ITEM-27；可选显式 promotion→ITEM-19 | `reshape/adapter` | Preference CRUD 用 typed AppData；只有用户明确选择的 feedback 才成为有 provenance 的 Memory，不复制旧 Preference API |
| public web/image/text | ITEM-04/12/14 | `reshape` | URL policy、size limits、resource refs、redaction |

验收 fixture：allow/deny/ask 与 sandbox 求交；用户拒绝、超时、取消；execute 后崩溃进入 reconciliation；MCP schema drift；explicit feedback provenance 和 delete；public document redirect/size/content-type 拒绝。

## 7. Flyleaf

### 真实 imports 与调用点

- `src/sdk/runtime.ts`：Tauri Host；web/Vite 路径动态使用 `createMemoryClientCoreHost` 作为默认 fallback。
- root/file/mutation/command gateway：手工检查 Host manifest 后直接调用 Host methods。
- `src/domain/project-source-capability.ts`、`project-change-capability.ts`、`project-command-capability.ts`：每个都单独调用 `createClientCoreCapabilities`。
- `src/App.tsx` 约 271–277 行并发启动上述三个 capability runtime。
- `src/sdk/client-core-storage-port.ts`：把 ResultResource 当 serialized notebook DB，并用 `localStorage` mirror 支持 web reload。

### 必须先消除的风险

三个 capability runtime 各自拥有相同 app runtime 下的 state key/write queue，是多 owner 与 CAS 冲突；raw Host mutation/command 可绕开统一 Effect Ledger；memory Host 冒充 Tauri 使生产-like web flow 获得虚假安全承诺；`localStorage` mirror 是第二耐久路径。

### 迁移映射

| 切片 | Item | 策略 | 退出门 |
|---|---|---|---|
| runtime/Host | ITEM-02 | `reshape` | 生产无 memory fallback；Host capability 缺失 fail closed |
| root/select/read/search | ITEM-13 CTR-001..003 | `keep/reshape` | canonical root、bounded output、path escape 拒绝 |
| write/command | ITEM-10/12/13/14 | `reshape` | prepare/policy/approval/execute/receipt，Host 不接受裸调用 |
| 三个 capability owners | ITEM-06/14 | `drop/merge` | 一个 registry、一个 mutation queue、一个 effect ledger |
| notebook persistence | 产品 owner + ITEM-27 AppData + ITEM-04 resource | `reshape/adapter` | 删除 `localStorage` durability；AppData 保存 typed header/ref，ResultResource 只保存 opaque/large body，不再用 snapshot hack |

验收 fixture：一个 root 下 select/scan/search/read/write/command；outside-root/symlink escape；write conflict；command timeout/cancel/output cap；execute crash unknown/reconcile；重启后单 owner 状态一致；web 环境明确报 unsupported，无 memory Host 降级。

## 8. 跨消费者回归矩阵

| Fixture | Adeptify/Nexus | Elsewhere | Pocket Museum | Collision | Flyleaf |
|---|:---:|:---:|:---:|:---:|:---:|
| package tarball / no path dependency | ✓ | ✓ | ✓ | ✓ | ✓ |
| model resolve + durable receipt | ✓ | ✓ | ✓ | ✓ | — |
| session restart/cancel/purge | ✓ | ✓ | ✓ | ✓ | ✓ |
| Contract/ProductFunction exact ref/replay | 可替代 TaskCommand 流 | 8 functions | curatorial | workflow | — |
| ResultResource range/lineage/purge | ✓ | ✓ | original/preview | operation output | notebook payload |
| policy/approval/effect/reconcile | tools/artifact | indirect | indirect | 核心 | 核心 |
| authorized root/file/command | tools | — | — | — | 核心 |
| Skill/MCP | evidence | — | — | 核心 | — |
| no second writer/request | legacy cutover | journey repo | domain records | capability store | 三 runtime + localStorage |
| mock capability honesty | ✓ | ✓ | ✓ | ✓ | 必须拒绝 web fallback |

## 9. 完成定义

某消费者只有在以下全部成立时才算迁移完成：

- package 与 lockfile 中无 `@adeptify/*`、path/git Adeptify dependency；
- 源码无 legacy public-api、SDK deep import 和 raw Host escape hatch；
- canonical IDs、refs、data counts、purge receipts 与必要 checksum 已对账；
- provider/effect 在 cutover 期间始终只有一个执行 owner；
- runtime/mock、restart/crash、cancel/timeout、concurrency 与 security fixtures 通过；
- 临时 adapter 已删除，或有明确 owner、截止 Item 与不持久化证明；
- 产品/UI/connector 代码没有反向进入 Prologue core。
