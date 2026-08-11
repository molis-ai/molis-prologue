# 真实消费者迁移设计

状态：设计审计

审计日期：2026-08-08

## 1. 锁定仓库与依赖现状

| 消费者 | 仓库根 | 审计 revision | 依赖现状 |
|---|---|---|---|
| Adeptify current SDK / Host / migration | `../adeptify` | `02401953a1a0bcf0962a35b8ad7382fb6529e621` | 当前替换面；authorized-root command 与 Cognia reverse-import/read-only/write-guard |
| Adeptify frozen Nexus mine | `../adeptify` | `409f9ff2efb1b8748aeff363757e4fcfd7c71271` | 248 exact `NX-*` identity 基线；不随 current HEAD 漂移 |
| Elsewhere | `../elsewhere` | `ebd723d0c14b4925b475939fc797decb29bb31b2` | `file:../adeptify/adeptify-next/client-core/ts/sdk` |
| Pocket Museum | `../pocket-museum` | `606cf6b9062dc0c82082af16fa6f17954ecf90dd` | `file:../adeptify/adeptify-next/client-core/ts/sdk` |
| Collision | `../collision` | `4e631dfb9264e9df83b3f906dd1bde3c73bb4058` | `file:../adeptify/adeptify-next/client-core/ts/sdk` |
| Flyleaf | `../flyleaf` | `979ece14263947702c1bd58e90d3d3a4907941a4` | `file:../adeptify/adeptify-next/client-core/ts/sdk`；live authorized-root command consumer |

四个外部消费者当前都不是 clean package consumer。迁移验收不能复用这些 path dependencies；Prologue 内先用无 sibling source 的临时 fixture 验证 tarball 与 adapter 形状，真实消费者 Gate 则必须由各自 owner 在 exact clean revision 的授权分支上安装同一 tarball、执行完整 App/Rust/Tauri 命令并回传证据。两层结果不可互相替代。

机器唯一来源是 [`consumer-source-lock.json`](./consumer-source-lock.json)：它冻结 clean HEAD、production import 的 file/specifier/symbol exact set、行为漂移和每套 conformance 必须消费的 CTR/BEH exact set。本文只做人读投影；source lock drift 由 `ruby scripts/migration/audit-consumer-source-lock.rb` fail closed，并使对应 Work Order 重新签发。

### 外部执行与证据导入边界

每个消费者固定两份独立 Work Order。A 类在 Prologue 内运行 synthetic conformance，并从 source-lock row、Prologue tarball digest 与 compat slice digest 生成 content-addressed execution packet；B 类不修改消费者仓库，只导入 owner authorization 与 external manifest，验证后生成 accepted receipt。审计要求 A+B 的 CTR/BEH target union 与 source lock 严格相等，并禁止 A 类声明 `BEH-ITEM-30-018` 的真实外部执行事实。

外部 Runtime 只能在 owner authorization 的 consumer/repository/revision/write-set/expiry 全部匹配后开始写入；只读 exact revision 的 Git tracked files，只写 packet allowlist，不读取 `.env`、Keychain、未跟踪文件或真实 Provider key。它按 packet 固定顺序运行 install、App check/test/build、Rust test 与 Tauri debug build，任何命令失败都保留失败 receipt 但不发布 accepted receipt。

回传 manifest 只包含 content digest、有界命令 receipt、changed-path set、Host receipt ref 与 forbidden-scan verdict。Prologue importer 要求 packet/authorization/tarball/commands/changed paths/真实 Tauri Host/零 `@adeptify/*`/零 deep import/零 secret finding 全部吻合；缺任一项均 fail closed。首个 production cutover 明确是 Flyleaf，并且还需要与 conformance authorization 分开的 production-cutover authorization；一个消费者的授权不能批量授权其他消费者。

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

current source 在 frozen Nexus revision 之后新增两组独立证据：Tauri authorized-root command 的 execute/inspect/cancel、immutable registry/input fingerprint、observed/retained/returned byte truth、lossy UTF-8、journal/private supervisor；以及 Cognia 独立 App 的 reverse package import、SecureContent re-key、idempotent content-ref map、read-only bridge/Open-in-Cognia 与 post-cutover write guard。前者进入 ITEM-13/10/12/14；后者只补强 ITEM-30 generic data migration/cutover/removal Gate。`cognia.domain` materialization、banner 与 deep link 均留 App owner；两组 current evidence 都不得改写 Nexus 248 feature identity。

### Capability mine → Prologue Item

Nexus 的产品壳会退役，但通用 runtime/domain 实现不能只作为 retired evidence。固定 source checklist 含 7 个不计入 248 的 foundations；原始池是 195 个本期 + 53 个 N/A，latest-code/scope 核实后的当前源状态是 187 个本期 + 61 个 N/A，总计始终为 248 个 exact `NX-*` feature ID。它们必须逐项进入 `nexus-feature-disposition.yaml`，再聚合到下表的 capability family；Nexus 的本期/N/A 不自动决定 Prologue priority/disposition。实际复制仍需锁定具体文件并先写 `docs/items/ITEM-30-adeptify-compat-migration/migration/VENDOR.md`。只有 UI、Shell composition、产品 DTO 和产品写入 owner 默认删除。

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

当前 revision 的 production imports 为 7 files / 8 declarations。connection test 已固定 `maxTokens=16` 且 `reasoningDisposition="disabled"`；迁移到 `CTR-ITEM-03-010` 后由 SDK 收紧为 `maxOutputTokens=1` + reasoning disabled。`compose/ground/style/letter/positive` 五步进度只映射 ITEM-04 canonical Operation events，步骤名、文案与视觉仍归 Elsewhere，不新增 SDK Journey/Progress entity。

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

当前 revision 的 production imports 为 15 files / 24 declarations。输入已从“固定三份来源”升级为 **2～6 个有序 text/image/web fragments**，Contract/schema fingerprint 为 v2；Prologue 不新增 Fragment domain，只要求 ProductFunction input schema 与 ResultResource/source lineage 对全部动态 exact refs 做集合相等，恢复路径不得硬编码 count=3。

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

当前 revision 的 production imports 为 12 files / 16 declarations。`src/sdk/authorized-root-command.ts` 与 `project-command-capability.ts` 是 live command consumer；conformance 必须覆盖 input/registry fingerprint、observed/retained/returned bytes、lossy/truncate、journal locked/corrupt、protocol invalid 与 inspect/replay no-rerun。新 `src/product/application/**` production shell 只说明 App 侧 workspace/search/command 编排在成形，不下沉其 UI、路由或产品 operation vocabulary。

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
- synthetic conformance receipt 与 owner-authorized external accepted receipt 都存在，且真实 App/Rust/Tauri 证据不能由 fixture、Web 或 TestKit 代替；
- 临时 adapter 已删除，或有明确 owner、截止 Item 与不持久化证明；
- 产品/UI/connector 代码没有反向进入 Prologue core。
