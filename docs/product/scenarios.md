# Prologue 产品场景、真实消费者与迁移验收

| 字段 | 内容 |
|---|---|
| 日期 | 2026-08-04 |
| 性质 | 产品/SDK 组合设计与只读消费者审计；不改变 requirements、architecture、SSOT 或 Item 状态 |
| 本地证据范围 | `/Users/yijunwang/code/{flyleaf,elsewhere,collision,pocket-museum,adeptify}` |
| 重要边界 | 当前四个 App 都没有消费 Prologue；它们仍消费 Adeptify SDK/path crates。本文描述的是迁移目标与 Gate，不是完成声明 |

## 1. 产品结论

Prologue 不应只用一个“万能 Agent demo”证明价值。四个真实消费者天然形成四级纵向验证梯度：

1. **Elsewhere**：最小、有限、强隐私的 typed Product Function；证明一个 App 不需要 Agent 也能快速完成真实 AI 产品。
2. **Pocket Museum**：多模态、大内容、ResultResource、血缘、CAS；证明“把图片/长文安全送进模型并形成可恢复产品对象”。
3. **Collision**：App Tool、有限 Skill、MCP、网页来源、审批与多候选；证明能力组合不必升级成开放 Agent。
4. **FlyLeaf**：Project Workstation、authorized root、文件/命令、Agent、TaskBoard、Memory/Artifact；证明完整桌面 Agent Runtime。

Adeptify 原生 **Nexus** 的产品目标已经退役，但其实现是 Prologue 的 **capability mine**：以 source revision 的 7 个 foundations（不计入 feature 总数）和 248 个 exact `NX-*` ID 为封闭基线；清单原始池为 195 本期 + 53 N/A，当前源状态为 187 本期 + 61 N/A。start/continue/control、legacy `PendingInput`/`DecisionGate`、Intervention、Branch、TaskBoard、ResultResource、Source ingestion/index/citation 等能力都必须逐项作出 `vendor`、`reshape`、`app-owned` 或 `drop` 决策，不能因为 Nexus 产品退役就整体丢弃。Prologue 的 canonical runtime 只存在 ITEM-10 `Pending`；两个旧名仅用于 source identity 与一次性读取迁移，不是第二个状态 owner。只有 UI/Shell 组合和具体产品 owner 默认允许从 SDK `drop`；其余 runtime 能力默认至少进入 `vendor/reshape` 评估。

这四级梯度同时定义了“快速 AI App 迭代”的正确路径：开发者先从 typed function 得到第一个真实结果，按产品需要逐层增加 Resource、Tool/MCP、Agent；不需要先装配完整 Agent 世界。

## 2. 只读证据快照

### 2.1 实际路径与 revision

| 对象 | 实际路径 | 审计时 Git HEAD | Worktree |
|---|---|---|---|
| FlyLeaf | `/Users/yijunwang/code/flyleaf` | `62899125123b4f67230ddf6975e4ec572f95b40e` | clean |
| Elsewhere | `/Users/yijunwang/code/elsewhere` | `ba7e06238a8c2eae249744cb68cbf4520c24e301` | clean |
| Collision | `/Users/yijunwang/code/collision` | `4e767e66a4442f0625c6ab720554487528305297` | clean |
| Pocket Museum | `/Users/yijunwang/code/pocket-museum` | `606cf6b9062dc0c82082af16fa6f17954ecf90dd` | clean |
| Adeptify / Nexus evidence | `/Users/yijunwang/code/adeptify` | `409f9ff2efb1b8748aeff363757e4fcfd7c71271` | clean |

以上是本次只读审计的证据定位。一骏作为 Adeptify 作者已明确授权 Prologue 复制、修改和再分发必要代码；`docs/items/ITEM-30-adeptify-compat-migration/migration/VENDOR.md` 在后续实现时用于记录逐文件来源、revision、改造点和归属，不再是等待授权的阻塞门。本轮仍是设计审计，没有复制产品代码。

### 2.2 四个真实消费者

| Consumer | 当前依赖与调用（源码证据） | 产品 owner | Prologue 所需能力 | 迁移 Gate |
|---|---|---|---|---|
| **Elsewhere** | `package.json` 使用 `file:../adeptify/.../ts/sdk`；Rust 使用 Adeptify storage/crypto/network/host path crates。`src/core-adapter/create-elsewhere-runtime.ts` 创建 Tauri Host/Runtime；adapter 使用 Atomic storage、SecureContent、Credential/Model、Contract/Product Function、Session/purge、replay/reconcile。 | App 拥有 Journey、有限四段仪式、Prompt/Schema/validator、Fact Spine、可能人生、归来信、删除与导出体验；无 Character/ReAct/TaskBoard。 | ITEM-02～05、24、27、30；`APP-01～08` 已把 App-owned encrypted product state 原子化，`MIG-04` 定义迁移 conformance。 | 所有 Core import 只换成 Prologue public surface；全部 bounded functions 与 input-aware validator 等价；journey 正文不进普通 store/event；cancel/restart/reconcile 通过；删除 key-first；无 Agent 依赖；移除 TS `file:` 与 Rust Adeptify path 后 clean build。 |
| **Pocket Museum** | `package.json`/Rust 同样为 Adeptify path。`src/sdk/runtime.ts` 使用 Runtime/Model/Credential/Session；`src/sdk/source-import.ts` 把 8–30 个图片/文本写入 original/preview ResultResource；`curatorial-function.ts` 使用 multipart + `native_required` + source-integrity validator。 | App 拥有 Exhibition、Exhibit、路线、编辑/确认、文件与 preview 策略；不使用 Adeptify Artifact/Agent。 | ITEM-03～05、13、27、30；M-07/S-06/F-*、`REL-03/06`、`MIG-06`；Host opaque source由CTR-ITEM-13-013提供，ITEM-04 CTR-ITEM-04-014拥有native staging/atomic publish。 | original→preview→function output→confirmed Exhibition 血缘不变；8–30/128 MiB/512 MiB/preview budget 负例；事件和 pointer 只有 ref；terminal replay Provider 调用为 0；generation CAS 冲突；key-first purge；移除全部 Adeptify path。 |
| **Collision** | `src/sdk/runtime.ts` 使用 Runtime、capabilities、public document source；`domain/capabilities.ts` 注册 App Tool、finite Skill、需审批 Tool；`sdk/official-mcp.ts` 使用官方 MCP SDK in-memory transport；`product-concept-function.ts` 使用 text/image/resource、`native_required` 与 lineage validator。 | App 拥有 Product Concept、Creative Seed、Prompt/Schema、2–4 候选、keep/discard Preference、有限固定编排；不是开放 Agent。 | ITEM-03～05、10、14、20、21、24、27、30；`MIG-05`；CTR-ITEM-21-014把in-process MCP冻结为trusted App composition attachment：exact ref/fingerprint、restart重挂、不持久化callback、broker-before-invoke。Preference可放在AppData，不强塞进Memory。 | text/image/public HTTPS 三类来源；Tool→finite Skill→MCP 固定各最多一次；exact schema snapshot；审批前副作用 0；unknown 不重放；多候选 semantic validator；Preference 与 Seed CAS；不升级成 Agent；移除 Adeptify path。 |
| **FlyLeaf** | `package.json` 与 Rust crates 为 Adeptify path；`src/sdk/runtime.ts` 使用 Runtime/Model/Credential/Session；`refine-function.ts` 是 typed Product Function；`client-core-storage-port.ts`/`leaf-repository.ts` 使用 ResultResource；authorized-root/files/mutation/command 与 capability adapters 已存在。`docs/FLYLEAF.md` 明确未来 target 是 Prologue，当前新 Workstation 仍以 local fixture ports 为主。 | FlyLeaf 拥有 Project、Goal/Milestone/product Task、Workspace、Document、Thread、Source/Knowledge 的产品语义、Change Set、Decision/Artifact 体验、全部 UI/Prompt。Prologue 拥有执行 Session/Operation/Effect/Agent Run/执行 DAG 与 Host 安全事实。 | 第一切片 ITEM-02～05/27；编码闭环 ITEM-07～16；编排/五域/Delivery ITEM-17～24/29；迁移 ITEM-30；通用 ContextSource ingestion/index/citation 与 Data pane 分别走 P1 ITEM-32/28，Artifact promotion 仍走 ITEM-23。`MIG-03` 冻结 product ports 与 Prologue refs 的单 owner 映射。 | 先切 `refine-passage` typed function，再切 authorized-root coding loop，最后 Agent/TaskBoard/五域/Delivery；每个切片单请求单写；真实 Tauri + kill/restart；删除旧 adapter/owner/path；产品 UI 不因 adapter 切换重构。 |

### 2.3 不能从现有证据推导的事实

- 四个消费者当前都没有 `@prologue/sdk` import，不能称为 Prologue consumer。
- FlyLeaf SSOT 明确 `SDK-001` 和 `REAL-001` 仍是 future；旧 Notebook/Nexus 的绿色测试不能证明新 Workstation 已集成。
- Elsewhere/Pocket Museum/Collision 文档中的 conformance 结论属于 Adeptify SDK，不自动转移给 Prologue。
- 本次没有运行四个项目的 build/test/Tauri；路径与调用结论来自只读源码、package manifests 和文档。
- 当前 Prologue 没有产品代码或 tarball，因此迁移 Gate 只能设计，不能关闭。

## 3. Nexus：退役产品，仍是必须清点的 capability mine

### 3.1 四种处置

| 处置 | 含义 | 默认规则 |
|---|---|---|
| `vendor` | 直接引入必要实现或高价值 fixture，再按 Prologue 边界修改 | 适合纯逻辑、状态机与 adversarial fixture；实施时登记 `docs/items/ITEM-30-adeptify-compat-migration/migration/VENDOR.md` |
| `reshape` | 保留能力语义，但按 exact ref、Port、Effect、恢复和 public API 重新塑形 | runtime 能力的默认处置；不得因旧 API 不合适而直接删除能力 |
| `app-owned` | 能力仍存在，但 owner 留在 FlyLeaf/其他 App，Prologue 只提供窄 contract/ref/receipt | 产品实体、UI interaction、产品 projection 的默认处置 |
| `drop` | Prologue 与消费者迁移后均不需要 | 仅 UI/Shell 具体组合、过期产品流程或重复产品 owner 可默认候选；其他能力需要明确证据才能 drop |

授权已经明确，因此 `vendor` 与 `reshape` 的选择应由边界适配成本、测试价值和安全不变量决定，而不是由旧仓库许可证状态决定。直接复用仍要保留来源 revision 与变更记录。该清单是 `MIG-07` / `AC-23` 的场景级输入，最终 manifest 由 ITEM-30 拥有。

### 3.2 逐项处置清单

本地路径 `/Users/yijunwang/code/adeptify/adeptify-next/client-app-adeptify/modules/nexus` 的 runtime/types/tests 不只是行为参考；它们是进入 Item 设计和实现前必须逐项采矿的候选：

| Capability / Nexus evidence | 初始处置 | 落点与保留条件 |
|---|---|---|
| start/continue/stop/pause/resume/retry；`runtime/nexus-runtime-types.ts` | `reshape` | ITEM-07/08；保留生命周期与幂等语义，换成 Prologue exact refs、稳定错误和 public facade |
| exact model/character/context/skill/tool start input | `reshape` | ITEM-08/18/20；保留快照与 attachment 约束，不沿用 deep import/types |
| legacy text/choice/confirmation `PendingInput`；`runtime/nexus-pending-input.ts` | `reshape` + fixture `vendor` 候选 | ITEM-10 canonical `Pending`；旧名仅标 source symbol；保留 exact request/response 绑定、过期与 restart，复用有价值的 transition/negative fixtures |
| legacy allow/adjust/deny/later `DecisionGate`；`runtime/nexus-decision-gate.ts` | `reshape` + pure decision fixture `vendor` 候选 | ITEM-10 canonical `Pending(kind=effect_approval)` + ITEM-12；旧名仅标 source symbol；target/scope/risk/input/policy/expiry 与 Effect/Grant 单 owner 对齐 |
| Intervention runtime/tests | `reshape` | ITEM-17；补足 command、anchor、receipt lookup、错误、取消和恢复，关闭 `A-19` partial |
| Branch/Fork/Side Session runtime/tests | `reshape` | ITEM-17；保留 lineage、promote、late-event isolation，补齐 `A-20` contract/behavior |
| TaskBoard assignment/synthesis/tests | `reshape`，adversarial fixtures 可 `vendor` | ITEM-09/17/18；保留 DAG projection、Character assignment、missing child、synthesis/retry，补齐 `A-21` |
| Source/Context/ResultResource paths | `reshape` | ITEM-04/11/13/23/24；统一 exact source、ContextPack、versioned index/search/citation、resource preview、bounded/redacted event 与 retention |
| Tool/Skill/MCP + approval/recovery/unknown-effect tests | `reshape`，安全 fixture 可 `vendor` | ITEM-08/10/12/14/20/21；所有副作用汇入同一 Effect owner，不保留旁路 |
| provider interception、late result、retry/reconcile hostile cases | test fixture `vendor` 候选 | 按 Prologue schema 脱敏改造；用于 Contract/Behavior parity，不能代替真实 Tauri/Host evidence |
| Nexus Page、Deck/Card 墙、Working Tabs、Composer、copy、主题、布局、路由 | `drop`（从 SDK） | 产品目标已退役；若 FlyLeaf 另行采用交互概念，由 FlyLeaf 自己设计和拥有，不形成 Prologue UI |
| Shell composition、Settings、Notebook callback、产品 Task/Session projection | `app-owned` | 不丢失产品责任；迁移到 FlyLeaf application port/projection，Prologue 只返回 exact ref/status/receipt |
| 旧 `@adeptify/client-core-ts/public-api` 与 deep/internal import 形态 | `drop` | 能力迁到 Prologue public surface；旧依赖形态无兼容承诺 |

### 3.3 处置门

- 每个 Nexus capability 在对应 Item 进入实现前，必须记录 source path/revision、四类处置、目标 Contract/Behavior、迁移或删除证据；不能只写“参考 Nexus”。
- `drop` 必须说明它是 UI、Shell 具体组合、产品 owner，或已被另一条能力完整取代；runtime/safety/recovery 能力没有此证据时一律回到 `vendor/reshape` 评估。
- `vendor` 必须通过 Prologue 的 public/port 边界、secret/path/deep-import 扫描；授权允许复用，不允许绕过架构不变量。
- Nexus 不作为第五个待迁移产品，也不以旧 UI 绿色测试关闭 Prologue Item；它作为 capability mine 提供实现、状态机与 hostile fixture，最终仍由 Prologue Contract/Behavior 和真实 Host evidence 验收。

## 4. “快速 AI App 迭代”的 SDK 梯度

### 4.1 白话定义

快速迭代不是让开发者一开始配置 Character、TaskBoard、Skill、MCP 和 Agent。它是让 App 在保留自己产品语义的前提下，按需要逐级增加能力：

```text
App-owned Prompt / Schema / UI
  → typed Product Function
  → ResultResource / multimodal
  → bounded Tool / Skill / MCP
  → open Agent / TaskBoard / checkpoint
```

每一级都能单独成为完整产品；升级一级不要求重写前一级的 Session、Operation、错误或恢复逻辑。

### 4.2 四级组合

| 级别 | 适合什么 App | Prologue 组合 | 不需要 |
|---|---|---|---|
| L1 Typed Function | 改写、分类、提取、有限生成、Elsewhere | root SDK + Tauri/Mock Host + Model/Credential + Session/Operation/Resource + Contract/Function | Agent、Character、TaskBoard、Tool |
| L2 Multimodal Resource | 图片/文档分析、Pocket Museum | L1 + ResultResource streaming/lineage/retention + multipart model | Agent、MCP |
| L3 Bounded Capabilities | Collision 类固定步骤产品 | L2 + Tool + Policy/Effect + optional finite Skill/MCP | ReAct、开放规划 |
| L4 Agent Runtime | FlyLeaf 类长期工作台 | L3 + AgentStart/Loop + TaskBoard/Modes + Context + authorized root + Hook/Checkpoint/Subagent + optional five domains | SDK UI、App 产品对象 |

### 4.3 E2E-QAI-01：从空 App 到第一个 typed AI 功能

**目标：** App 开发者只定义输入、输出、Prompt 和结果校验，即可在 Mock 与真实 Tauri Host 上运行同一产品函数。

```text
createRuntime(app/host/composition/provider-config)
→ register input/output Contract + executable validators
→ define Product Function + app-owned prompt builder
→ create encrypted Session
→ resolve exact Model
→ functions.run(input, session, idempotencyKey)
→ stream safe progress
→ validate typed result
→ App preview / accept / discard
→ terminal replay without Provider
```

**Owner：** App 拥有 Prompt、Schema 的产品含义、accept/discard 和目标实体；Prologue 拥有 Contract fingerprint、Model resolution、Operation/Attempt、ResultResource、usage 和恢复。

**验收：**

- clean consumer 只安装发布 tarball，并只 import public exports；没有仓库 path/deep import。
- `ownerSubjectId` 只能由 Host authentication/handshake receipt 派生；App 不把 `owner` / `principalId` / `subjectId` 传给 `createRuntime`。
- 修改 Prompt、Schema 或 semantic validator 只改 App；不改/重建 Prologue 源码。
- `@prologue/sdk/testing` 运行 deterministic Provider fixture；缺真实 Host 能力时明确 unavailable。
- invalid input 在 Provider dispatch 前失败；invalid output 不进入 typed result。
- 相同 idempotency/input 重试的 Provider call count 不增加；终态 replay 为 0 次 Provider 调用。
- 真实 Tauri smoke 单独证明 Keychain、Host network、加密与 restart，不用 Mock 冒充。
- R-06 / KIT / AC-24 的可回归装配 Gate 已冻结为 ITEM-01 `CTR-ITEM-01-006/007`、`BEH-ITEM-01-013/014` 与 `ACT-ITEM-01-011/012`；实现证据未产生前仍不能宣称 Gate 已通过。

### 4.4 E2E-QAI-02：把图片/长文加进现有功能

**目标：** 不改 Product Function 生命周期，只把正文从 inline 值换为有 lineage 的 ResourceRef。

```text
user-authorized bytes
→ original ResultResource
→ bounded preview/transcode ResultResource(parent=original)
→ multipart input uses preview ref
→ function result resource(parents=model inputs)
→ App-confirmed resource/object(parents=result + originals)
```

**验收：** 大内容不进 event/TaskBoard/local pointer；MIME/size/part count fail closed；partial upload 只留下 orphan 且可 GC；cancel 清理；restart 可读取完整旧值或完整新值；Provider 输入与 original 区分；资源过期时 replay 明确失败。

### 4.5 E2E-QAI-03：增加一个需要审批的能力，但仍不是 Agent

**目标：** 有限工作流显式调用 App Tool/Skill/MCP，并复用安全链。

```text
App workflow chooses exact capability
→ validate exact ref/schema
→ prepare
→ Hook rewrite/block
→ Policy evaluate
→ ITEM-10 canonical Pending if needed
→ one-shot grant
→ dispatch fence
→ execute
→ receipt / reconciliation_required
→ typed observation feeds Product Function
```

**验收：** workflow 顺序由 App 固定；模型不能自行增加步骤；确认前 executor count=0；改写后旧 grant 失效；MCP schema drift fail closed；dispatch 后未知不自动 replay；结果正文进 ResultResource；Tool/Skill/MCP 使用同一个 Effect owner。

## 5. FlyLeaf 类 Working Laboratory E2E

### 5.1 Owner topology

| Truth | 唯一 owner | 说明 |
|---|---|---|
| Project、Goal、Milestone、product Task、Workspace、Document、Thread | FlyLeaf application services | SDK 不认识页面、产品文案或对象生命周期 |
| Session、Operation、Attempt、Effect、Agent Run、执行 DAG/Node、ResultResource | Prologue | FlyLeaf 只保存 exact ref 与产品 projection，不复制运行状态 |
| FlyLeaf product Task ↔ execution TaskBoard | FlyLeaf product Task 为产品 owner；Prologue Board 为执行 owner | 通过 exact link/receipt 关联；不得双写 status |
| Change Set | FlyLeaf 产品 owner | 底层 PatchProposal、Effect、Checkpoint/rewind receipt 由 Prologue 提供 |
| Knowledge/Decision/Artifact 产品语义 | FlyLeaf | 若使用 Prologue generic Artifact/Memory，FlyLeaf application port 委托唯一 Prologue service；不再保留第二 repository |
| Credential、network、root/path、file/process、sandbox enforcement | Native Host | App/JS 只能取得 opaque ref/status/receipt |
| Character/Skill/Tool/MCP technical registry | Prologue | FlyLeaf 拥有设置体验和产品标签，不直接访问 repository/handler |

### 5.2 E2E-FLY-01：计划、读改测、审核、恢复

```text
1. FlyLeaf 打开 Local Project，恢复自己的 Workspace/Document/Task。
2. PrologueAdapter 以固定 appId 与 composition request 创建 Runtime；owner 只由 Host attestation 派生，handshake fail closed。
3. App 选择/创建 encrypted Session，冻结 Model/Character/Skill/Tool/MCP refs。
4. authorized-root 由 Native 选择；FlyLeaf 只保存 rootRef 与安全显示名。
5. 用户发起任务；agent.start(mode=plan) 产生 Run、Board root、ContextPack。
6. Agent 读取/搜索项目；Plan 导入 TaskBoard，不允许 write/command/network effect。
7. 用户检查 Plan；Exit Plan one-shot approval 后切 build，但不自动批准具体写入。
8. Agent prepare patch；Hook/Policy 检查；FlyLeaf 展示 Change Set preview。
9. 用户确认；创建 before checkpoint；Host 原子写入并返回 receipt。
10. Agent prepare exact executable+argv 测试；独立审批/执行；stdout 进入有界 observation/resource。
11. 失败时 continuePending 使用现有 observation，不插入伪 user message；再次 patch/test。
12. 完成时生成 CompletionEvidence、Result/Change refs；FlyLeaf 将其关联到 product Task。
13. 用户 Apply/Keep/Save-as；FlyLeaf product service 更新唯一产品 owner。
14. 任一点 kill/reopen：已终态本地 replay；dispatch 未知进入 reconciliation，绝不自动重做命令/写入。
```

### 5.3 E2E-FLY-01 验收

| Gate | 必须证明 |
|---|---|
| Public boundary | FlyLeaf adapter 只 import `@prologue/sdk` 及声明子路径；React/domain 不 import Prologue；无 deep import |
| Product isolation | Project/Document/Workspace/Product Task 不进入 Prologue domain；Agent/Effect/Operation 不在 FlyLeaf 建第二状态机 |
| Plan safety | Exit Plan 前 file mutation、command、network dispatch 全为 0；批准 Plan 后具体 effect 仍单独求 policy |
| Root safety | JS 无绝对路径；symlink/rename race 在 Host 执行期拒绝；无 shell string |
| Change integrity | preview hash、expected fingerprint、approval、Effect、Checkpoint、Host receipt 可串联；stale preview 不写 |
| Failure/cancel | model/tool/command 每阶段 cancel/timeout 有单一终态；unknown 不变成 retry |
| Recovery | kill-at-every-fence；终态不重放；unknown 进入 reconcile；late result 不写错 Project/Thread/Task/Change |
| Context | nested rules/ignore/compaction 保留安全指令和 pending refs；大 Tool/child output 不进父 messages |
| Evidence | CompletionEvidence 只引用真实 test/change/operation receipt；缺测试列 unresolved |
| UI boundary | Approval、Diff、TaskBoard、Activity、Recovery 的交互归 FlyLeaf；Prologue 不输出产品文案或组件 |
| Real vs Mock | Mock 只证明合同；真实 Tauri 单独证明 root/file/process/sandbox/Keychain/restart |

### 5.4 E2E-FLY-02：五域组合，但不制造第二 owner

```text
Character exact snapshot
  → default Model + Skill/Tool/MCP + Memory policy
  → AgentStartInput 进一步收紧
  → Memory query 只产生 untrusted ContextFragment
  → Skill INLINE 或 FORK
  → Tool/MCP 统一 Effect chain
  → ResultResource harvest 为 Artifact candidate
  → 用户 confirm 后才 promote/publish
```

**验收：** Character 可完全关闭；所有 ref 精确 version/revision；Skill FORK 只回 summary/ref；Memory 不静默写；Tool/MCP 无旁路；Harvest 默认 candidate；Admin 与 Agent Tool 进入同一 application service；重启后 attachment 缺失显式 unavailable。`AC-5` / `AC-13` 的单一 E2E integration owner 已冻结为 ITEM-01：`CTR-ITEM-01-008`、`BEH-ITEM-01-015`、`ACT-ITEM-01-013` 拥有 example root 与整链证据，ITEM-18～23 只拥有各自领域 Contract 与 fragment。

### 5.5 E2E-FLY-03：跨 Session request/handoff

FlyLeaf 的 Thread/Task 仍是产品 owner；Prologue ITEM-29 只拥有可恢复投递事实：

```text
source Session/Agent exact ref
→ request or handoff envelope(correlation/replyTo/resource refs)
→ TTL/hop/fan-out/context narrowing
→ durable queued/delivered receipt
→ recipient accept/reject/respond
→ TaskBoard projects the same delivery fact
→ FlyLeaf projects status into Thread/Task
```

**验收：** 同 key+fingerprint 只产生一个 delivery；delivered 不冒充 accepted/completed；kill/reopen 后 receipt 唯一；unknown dispatch 不重发；取消/过期后的 late response 不能写错 Thread/Task/Run；不携带 credential、裸路径或完整子对话；FlyLeaf 不建第二 delivery 状态机。该场景已冻结到 ITEM-29 `CTR-ITEM-29-001`～`012`、`BEH-ITEM-29-001`～`015` 与 `ACT-ITEM-29-001`～`013`；实现/Host evidence 未产生前不能称为可用。

### 5.6 E2E-FLY-04：Data pane 与 Agent 共用 DataSource（P1）

```text
FlyLeaf registers App-owned driver + opaque credential
→ inspect bounded schema snapshot
→ read-only parameterized query
→ stream rows into ResultResource(lineage=schema/query)
→ Data pane reads product projection
→ optional Agent Tool consumes the same resource
→ mutation uses Effect/approval/receipt
```

**验收：** UI 不持有 driver cursor；默认只读且有 rows/columns/time/bytes 上限；schema drift fail closed；取消/断连/partial stream 有 deterministic fixture；mutation 确认前 executor count 为 0，unknown 不自动重放；数据库描述和结果都视为 untrusted。该场景对应 `DS-01～10` / `AC-26`；ITEM-28 合同与证据未验收前不能宣称 adapter ready。

## 6. 四个消费者的建议迁移顺序

### 6.1 每个纵切的共同协议

```text
freeze consumer revision/import inventory
→ 录制脱敏 request/result/error/recovery fixtures
→ 在现有 App-owned port 后新增 PrologueAdapter
→ 用 Mock 跑 contract parity（不发真实请求）
→ 用真实 Tauri 跑 Host/security/restart gate
→ 选择一个纵切做 single-call/single-write cutover
→ 删除该切片旧 adapter/owner/import/path dependency
→ tarball clean consumer + regression
```

禁止生产 shadow 双请求、双写、把同一 idempotency key 同时发给两个 Runtime，或用“比较结果”保留两个 owner。需要对比时只重放脱敏 fixture/已完成 ResultResource，不重新产生外部副作用。

### 6.2 建议顺序与理由

| 顺序 | Consumer / 切片 | 原因 | 关闭证据 |
|---|---|---|---|
| 1 | Elsewhere：一个 bounded Product Function | 最小表面，最快验证 root SDK、typed function、privacy/replay | 真实函数单链切换；restart replay 0 provider；Adeptify TS/Rust dependency 对该切片为 0 |
| 2 | Pocket Museum：source import + curatorial function | 压实 multipart/ResultResource/lineage/GC | 大资源、取消、orphan、CAS、purge 的真实 Host evidence |
| 3 | Collision：Tool + finite Skill + MCP | 压实 opt-in 扩展与统一 Effect，不引入 Agent 复杂度 | exact snapshot、approval 0-effect-before-confirm、MCP drift/unknown recovery |
| 4 | FlyLeaf `refine-passage` | 让大型消费者先完成一个低风险 `AC-20` 切片 | App UI 不变；Product Function 单链；旧 adapter 删除 |
| 5 | FlyLeaf authorized-root coding loop | 验证 Prologue 安全关键路径 | real root/read/patch/command/checkpoint/restart |
| 6 | FlyLeaf Agent/TaskBoard/five domains | 最后验证完整 Runtime | E2E-FLY-01/02 与 Nexus-derived hostile behaviors |

这套顺序不代表项目排期或优先级已被 SSOT 接受；它是供 ITEM-30 的 `MIG-01～10` migration contract 与各 capability Item 冻结时采用的建议。

## 7. 迁移前必须解决的消费者级 Contract gap

| Gap | 受影响消费者 | 为什么不能靠 adapter 猜 |
|---|---|---|
| AppData concrete contract | Elsewhere、FlyLeaf、Collision/Pocket 的产品投影 | `APP-01～08` 与 ITEM-27 已选定窄 typed collection/SecureContent 路径；三文件稳定并验收前，不能让 App 访问 internal repository，也不能把 Journey/Document 偷塞进 SDK domain。 |
| Host-side large file intake/streaming | Pocket Museum、Collision/FlyLeaf source | 已冻结：CTR-ITEM-13-013签发opaque file source并native direct-to-staging；CTR-ITEM-04-014拥有1..32 batch、per/total cap、atomic publish、cancel/crash/orphan/reconcile，JS/IPC bytes=0。 |
| In-process/custom MCP transport attachment | Collision | 已按推荐方案冻结CTR-ITEM-21-014：trusted App composition exact attachment/ref/fingerprint、restart显式重挂、不持久化callback、不允许Plugin注册、Tool broker-before-callback；待D-13最终确认。 |
| Local/private model endpoint semantics | Elsewhere 等 BYOK App | 已冻结为 P1 ITEM-03 `CTR-ITEM-03-011` / `BEH-ITEM-03-019` / `ACT-ITEM-03-022`：loopback/private 显式 opt-in、Host policy、redirect effective target 与 credential-origin binding；实现证据未产生。 |
| Consumer migration/cutover contract | 四者 | `MIG-01～10` / ITEM-30 的三文件已稳定；schema migration、rollback、old owner deletion、package scan 必须等待对应 Work Order 与真实 consumer evidence，不能由 adapter 自行执行或宣称完成。 |
| Quickstart/iteration gate | 所有新 App | 已冻结ITEM-01 CTR-ITEM-01-006/007、ACT-ITEM-01-011/012：preset truth、六starter matrix、App adapter、clean tarball与TestKit→Tauri parity；AC-24 primary owner唯一。 |

## 8. 场景 → Requirement / Item 验收索引

| 场景 | 关键 requirements | 主要 Items |
|---|---|---|
| E2E-QAI-01 typed function | R-01～R-07、M-01～M-08、S-01～S-08、F-01～F-04、KIT-01～05、DX-01/02、SEC-01/04/05/06 | 01～05、24、27 |
| E2E-QAI-02 multimodal/resource | M-07、S-06、T-10、REL-03/06、SEC-06/07 | 03、04、05、24、27 |
| E2E-QAI-03 bounded capability | A-10～A-13、T-01～T-10、SK-01～SK-12、MCP-01～MCP-07、DX-02 | 10、12、14、20、21、24、27 |
| E2E-FLY-01 working loop | A-01～A-18、A-22～A-26、P-01～P-08、H-01～H-08、CP-01～CP-03、REL-01/02/04～06、O-01/02 | 07～17、24、27 |
| E2E-FLY-02 five domains | ADM-01～ADM-10、C-01～C-08、MEM-01～MEM-07、SK-01～SK-13、T-*、MCP-*、AR-* | 06、18～23、24 |
| E2E-FLY-03 delivery | DLV-01～DLV-09、AC-25 | 04、08～10、12、17、24、29 |
| E2E-FLY-04 DataSource | DS-01～DS-10、AC-26 | 02～04、06、10、12、14、21、24、27、28 |
| Consumer cutover | G3、G6、G8～G10、MIG-01～MIG-10、AC-6/19/20/22/23/24 | 01、24、27～30 + 每个纵切 owner |

## 9. Definition of Done

本文档中的任何消费者只有同时满足以下条件，才可标记为 “migrated to Prologue”：

- 生产调用链已切到发布的 Prologue tarball/Host artifact；不是源码 path 或 sibling checkout。
- 对应纵切不存在 Adeptify import、Rust path crate、旧 runtime owner、双写或双 Provider 请求。
- App-owned domain/UI/Prompt/Schema 仍由 App 持有；没有把产品对象塞入 Prologue internal。
- Runtime/Mock contract parity 与真实 Tauri Host evidence 分开通过。
- failure、cancel、timeout、restart、late result、idempotency、concurrency 与 reconciliation 有自动化或真实 evidence。
- package/API report、secret/deep-import/vendor/license 扫描通过。
- 数据迁移有 version、receipt、可恢复策略；rollback 不依赖同时运行两个写 owner。
- SSOT 中 `AC-20` 的关闭证据引用具体 consumer revision、测试、tarball、删除的旧 owner/import，而不是只写“adapter 已完成”。
