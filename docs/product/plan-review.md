# Prologue 设计 Plan Review：建议修改项

| 字段 | 内容 |
|------|------|
| 日期 | 2026-08-07（R124～R135 追加；原 2026-08-05 正文保留） |
| 性质 | 只读设计评审结论；只列**建议改**的点 |
| 范围 | 设计缺口、对标可吸收、能力冗余、**非必要不增实体**、**原始 requirements/architecture 错误与遗漏**；不含执行、迁移路径、进度（超范围但需单列的 SSOT/执行/环境一致性问题见 **SR-01～SR-04**） |
| 不列入 | Host 边界、Effect 单链、ExactRef 机制本身、Operation/Attempt 两级、Function≠Agent——合理；问题在 kind/字段/类的**增殖方式** |
| **SDK 边界（全文适用）** | Prologue 只交付**引擎合同与机制**（API/registry/recipe 解析/fingerprint/安全求交）。**不**在 SDK 内实现产品化：Settings UI、配方可视化编辑器、Prompt Builder 拼装界面、**插件/Skill/模型「商店」页与运营市场**、Coding/Research 产品壳与品牌工作流。**外部市场/Hub/目录只经 Catalog Source Adapter 摄入**（R124），SDK 不运营 listing、评分、计费或账号体系。这些由 **App** 消费 SDK 合同后实现；Plugin/Skill **包内容**可作可选 composition 资产，仍无 UI。 |

### 本文已闭合的裁决（消除前后歧义）

| 议题 | 裁决 |
|------|------|
| Skill 模型是否可 invoke | **默认 A**：系统 Tool `invoke-skill`（exact skillRef / SkillIntent + args，走 Tool broker + 权限岛）。**B**（仅 Start/App 预绑定、模型不可 invoke）仅作 L1/`model_only` 可选姿态，不是场景包默认 |
| 1.0 / P0 边界（配合 R1） | **安全内核** + **编码 Agent 内核**可先闭合；编码 Agent 内核显式含：authorized-root、七件套、ask-user、exit-plan、Plan/Build、Checkpoint、Effect/HITL、spawn-subagent（见 R46）。完备矩阵不挡「可称为 Runtime」。G1/AC-2/D-11 与此冲突的记载见 R55（**仅 plan-review 记录，不回写原始文档**） |
| 多文件 checkpoint 批处理 | **P0 整批零写入**（R7）；禁止模糊 partial success |
| OS sandbox 声称 | **P0 可证明边界 + truth**；完整 OS isolation = P1（R74/R98） |
| ModelCall 不支持参数 | **P0 fail-closed**（R75） |
| StartInput 身份字段 | public **禁止** `ownerSubjectId` / 裸 `sessionId` / 裸 `mcpServerIds`；只用 ExactRef，owner 仅 Host 派生（见 R56） |
| Subagent 权限 | `childEffective ⊆ parentFrozen ∩ requested ∩ Host ∩ Policy`，**允许集合相等**；禁止扩大；Spawn 深度与禁止子再开子写死 |
| Memory 是否独立域 | **保留 Memory 为独立 domain**（注入/召回/保留策略）；与 AppData/Artifact/ResultResource 边界写死，**不**降为 AppData 别名 |
| HITL 词表 | 统一 **`Pending`** 一种 durable 实体；`kind` = `text` \| `single_choice` \| `confirmation` \| `effect_approval`（decision 用 allow/adjust/deny/later）。旧名 PendingInput/DecisionGate 仅 alias |
| Plugin 与 P0 | **Plugin 合同机制**（manifest、install/enable/disable、recipe/skill/tool 贡献、权限 diff）要有；**商店 UI / SDK 自营市场** 不做。**Catalog Source Adapter**（浏览/解析/校验/导入到 registry）为 SDK 机制，P1 起可合同化（R124）；具体 market adapter 由 App/插件提供。场景包（Coding/Research）走 Plugin **数据包**，优先级 P1；全量 Hooks catalog 仍后置 |
| system-tooling | 所有 agent 类 recipe 的 **不可关 atom**；不能被 material 开关或 plugin overlay 关掉 |
| Refinement 默认 on 的解释 | **`refinement` 默认 on = `standard` 预置的 verification 阶段**（同一 Run 内校验产物）；detached 评审 / 完整 refine 流程仍按策略显式启用，避免默认每 Run 额外烧钱（R120，产品方 2026-08-05 确认默认 on） |
| Heartbeat 语义 | **Heartbeat P0 = Runtime 存活期间**的 session-attached 线程唤醒；Headless（D-06）保持 P1，不因 Heartbeat 提前；若未来要求 App 关闭仍跑，必须先升 Headless（R101，产品方 2026-08-05 确认 P0） |

### 状态速览（2026-08-05）

| 状态 | 条目 |
|---|---|
| **已确认待落地** | 「本文已闭合的裁决」表全部；R9（steer，P0）；R101（Heartbeat，P0）；R116（UI-control Tool，P0）；R117（Composable Core，P0）；R118（Goal 并入 TaskBoard，P0）；R119（wait-any/wait-all，P0）；R120（开关 P0 / 流程 P1）；R121（Character = Agent，P0）；R122（Handoff P2 / Fork P1）；R123（编排控制面，P0） |
| **已丢弃** | 持久 / 交互式 Shell（产品方 2026-08-05 明确不要，见 class c） |
| **已确认待落地（追加）** | **R11** → **ITEM-33** + **M-11**（2026-08-10：prompt-cache / usage 归一 / compaction 失效；不改 ITEM-03 P0 non-cache 退出门）；**自动长期提炼** → **ITEM-34** + **MEM-04b**（2026-08-10：opt-in refine pipeline，默认关闭，委托 ITEM-19 唯一写入；对齐 R49 Harvest 默认 candidate） |
| **默认待裁决** | 其余 R 行（评审建议，未获产品方确认前不回写 requirements / architecture / ssot）；**R124～R134** 为 2026-08-07 Skill/Tool/Hermes/市场 Adapter 对照新增；**R135** 为开发者/AI 协作用的 Prologue Dev Skill 指引（**实现完成后再做**），待产品方确认 |

---

| ID | 建议改什么 | 来源 | 原因 | 说明 |
|----|------------|------|------|------|
| R1 | 拆开「可替换内核」与「对标完备矩阵」两套成功定义；不要默认 1.0 = 全部矩阵 P0 | 自身（范围过满） | 安全内核与 Hooks/全 Admin/场景包等绑成同一出口 | **安全内核**：Runtime/Host/Model/Session/AppData/Function/Policy 基础。**编码 Agent 内核**：root、七件套 Tool、ask-user、exit-plan、Plan/Build、Checkpoint、Effect/`Pending`、spawn-subagent、loop/steer。其余（Delivery、全 Hooks catalog、Coding/Research 包、DataSource…）进矩阵/P1，不挡 Runtime 可替换。G1/AC-2/D-11 冲突见 R55（仅目录，不回写） |
| R2 | ContextSource 从 Artifact（ITEM-23）拆成独立域 / 独立 primary owner | 自身（归属不合理） | 摄入·索引·搜索·引用 与 类型化业务对象生命周期不同 | 保留 `src/source` 与 SRC-*；Artifact 只持 exact source/revision relation |
| R3 | 术语表固定 SDK 名与禁止承载的产品语义 | 自身 | Task / Source / Workspace / Artifact / Intervention 多义 | 一行对照：TaskBoard Task ≠ 产品 Task；ContextSource ≠ 产品 Source 等 |
| R4 | 钉死 `ownerSubjectId` 在无账号桌面 App 的签发规则 | 自身 | Host handshake 要求有、单用户默认算法无 | 设备/安装 identity、多 profile、禁止 App 伪造、restart 稳定 |
| R5 | 写清 Plan：允许 Provider 调模型，禁止 Tool/Host 网络与写副作用 | 自身 | 易读成「Plan = 完全离线」 | A-08 / 架构 Plan 段一句话钉死两类网络 |
| R6 | Subagent 权限：`childEffective ⊆ parent…`，**允许相等** | 自身；CodePilot | 「真子集」与「可相等」混用 | 禁止扩大任一分量；Spawn 深度与禁止子再开子；与 R46 ceiling 一致 |
| R7 | 多文件 mutation 在 Checkpoint 失败/部分成功时的唯一策略 | 自身 | partial 后继续/停止/补偿未唯一 | **P0 固定**：同批任一份 checkpoint 创建/绑定失败 → **整批零写入**（无 partial commit）。逐文件独立 commit 仅可作显式 P1 API，不得与 P0 批处理语义混用 |
| R8 | 未装配 module 的 facade：不存在 vs `CAPABILITY_UNAVAILABLE` | 自身；Pi | 单包面长，第三方默认全家桶在 | 关闭则稳定错误、零副作用；Mock 不谎称已装配；未装 Coding/Research 插件时 recipe 亦 unavailable |
| R9 | Agent loop 补齐 steer / 消息队列，并与 stop·pause·`Pending` 区分 | Pi；qm；Codex 编排文章对照（2026-08-05） | 缺「人推引擎」中途注入 | **产品方确认 steer = P0（2026-08-05）**。steer 语义钉死：向 running Turn 追加方向、不新建 Turn、**不改变当前 Turn 已冻结的 model/cwd/outputSchema**（对齐 ITEM-07 frozen resolution；本轮内轻推、不重新解析）；空闲线程用 continue / delivery。与 Intervention 分工：intervention = 锚点级重定向，新 continuation 可重新 resolve（新 receipt），但不得扩权、不得改写已提交事实（对齐 ITEM-17 fixture）。取消 Attempt / 下轮前注入 / queue mode；**Pending = 引擎等人**；**steer = 人推引擎** |
| R10 | Tool broker 统一模型可见有界视图：inline 预算 → 摘要 + ResultResourceRef | Pi | 截断语义可各工具私自定义 | 禁止 builtin 私自截断；与 redaction 共用规则 |
| R11 | Model Call 增加 prompt cache / usage 归一字段（可 unknown） | Pi | 长会话成本与 provider 行为难解释 | **已纳入 ITEM-33**（`docs/items/ITEM-33-prompt-cache-usage/`）+ 需求 **M-11**（P1）。cacheRetention、命中/读写归一、compaction 后失效；与 ITEM-03 P0 non-cache 路径 additive 共存，不回改 frozen adapter 退出门。产品方 2026-08-10 确认纳入 |
| R12 | 增加 project trust（配置/扩展信任 ≠ 写权限） | Pi | authorized-root 不覆盖项目配置信任 | trust receipt；未信任不加载项目 Hook/Plugin/自动 Skill |
| R13 | ContextPack 带 provenance；非 user 来源可收紧工具；**跨 Session/Delivery 读回内容统一 untrusted 规则族** | qm（规则化，不抄 ML）；Codex 编排文章对照（2026-08-05） | 出站强、入站提权未合同化；跨会话标题/摘要/汇报不得当指令 | user/tool/mcp/web/memory + 跨 Session/Delivery/wait 读回内容 = **数据非指令（never-as-instructions）**，不得提升权限；R119 / R123 / DLV-08 引用同一规则族，不各写一套 |
| R14 | Background 增加有界 ProcessWatch | qm | 缺长跑进程 pattern 唤醒 | processId + 受限 pattern + TTL + cancel |
| R15 | Subagent 有依赖必须走 Board durable edge + terminal 注入 | CodePilot | 同批 tool 顺序≠结果依赖 | 无 depends_on 可并行；有则启动前注入 upstream receipt |
| R16 | Run 级 tool snapshot 冻结；动态 Tool 仅后续 Run 或显式 refresh | Pi | 运行中工具集变则恢复/权限不可复现 | 新 fingerprint；running Attempt 默认不可见新工具 |
| R17 | Credential：OAuth/刷新单飞、失败不降级、env 与 Keychain 优先级 | Pi；Adeptify | refresh 竞态与 env 静默 fallback 未钉 | 串行 refresh；不静默 env 覆盖已存 credential |
| R18 | 开放决策只保留 SSOT D 表并确认影响合同的项 | 自身（文档冗余） | Q* 与 D* 双表重叠 | D-01～D-13 唯一裁决；确认 D-02/03/05/07/08/09 等后再冻 contract |
| R19 | **权限对外只留两轴 + rules + hard deny**；posture / permission mode 降为 named preset | 自身（过分冗余）；Codex 两轴 | 多套旋钮并列 | preset 只展开为 sandbox+approval+rule refs；插件可**建议** profile，不建第三求值器 |
| R20 | **HITL 一种 durable `Pending`**，`kind` 区分 text / single_choice / confirmation / effect_approval | 自身（过分冗余） | 三套状态机易双轨 | 单一 ledger；effect_approval 的 decision = allow/adjust/deny/later；**不**再独立 DecisionGate owner |
| R21 | **扩展分层**：Hook callback + Tool/Skill 注册为基线；Plugin **合同机制**要有；**不自营市场**；摄入走 Adapter（R124） | 自身；与 R51/R52/R54/R124 对齐 | 既要减 P0 膨胀，又要场景包能挂 Plugin | **要有**：Plugin manifest、enable/disable、recipe/skill/tool 贡献、权限 diff。**不做**：SDK 内商店 UI、listing 运营。**P1 机制**：Catalog Source Adapter 把外部包导入 registry（R124）。command/http Hook 全家桶仍后置。动态 Tool 注册并入一条合同且服从 R16 |
| R22 | **写死四桶边界**（AppData / Memory / Artifact / ResultResource） | 自身（冗余风险） | 多套「可召回数据」易双实现 | **Memory 保留独立 domain**（跨会话回忆与注入策略）；AppData=产品实体；Artifact=可发布类型化资产；Resource=大二进制。禁止 Memory 再实现第二套通用 CRUD 存储栈（复用 CAS/journal 内核即可） |
| R23 | **协作：TaskBoard + Subagent 为一等**；Delivery 不与 Board 边混用 | 自身 | 四条协作路 | Delivery = 同 App 多 Session 邮箱，**P1**；steer 归 loop（R9），不另开 Intervention 产品面 |
| R24 | **Admin 按 module 启用**：统一 shape，未装配域不要求该域 Admin 关闭证据 | 自身（过分冗余） | 十类 Admin 全 P0 过重 | 保留统一 contract；关闭证据随 composition 启用域 |
| R25 | **模式 P0 只做 plan + build（+ Exit Plan）**；ask/debug 用 profile 映射 | 自身（过分冗余） | 不宜各开状态机 | 映射到 sandbox+tool set+approval |
| R26 | **TaskBoard 为唯一 durable 规划图**；Todo 禁止第二写入 owner | 自身（过分冗余） | 三层任务列表 | Todo 若存在，只作 Board 投影或 **非 durable** UI 态；**不得**另存 checklist 库 |
| R27 | 对外分清 **workspace rewind / artifact revert / typed result replay** | 自身（概念冗余） | 都叫回滚 | CP / AR / Operation replay 分清；CP-04 只对齐语义 |
| R28 | **嵌套 rules / Hooks 全 catalog 降负**：P0 精简 rules+ignore + Pre/PostTool + Session | 自身（对标过深） | L1 过重 | 完整 Hooks 目录与深层 rules → P1；与 R21 一致 |
| R29 | DataSource / 外部 Harness / 远程 P2 ports **保持 deferred** | 自身（过早写满） | 合同厚易当 V1 必做 | 可留 port/ADR；不进 R1 内核成功定义 |
| R30 | `@prologue/adeptify-compat` **只覆盖已证明 callsite** | 自身（不合理膨胀） | MIG 易成第二产品面 | 其余 reshape 到 canonical |
| R31 | **收敛 ExactRef.kind 爆炸**：一等 kind 只留给 durable 实体 | 自身（实体过多） | 过程回执各成 kind | 过程 outcome 用 `receipt`+`receiptKind` 或父实体字段；`Pending` 保留一等 kind（单一） |
| R32 | **禁止与 ExactRef 并行的裸 `*Id` 公共字段** | 自身（身份双轨） | sessionId/operationId 与 ExactRef 并存 | 公共 API/事件只认 ExactRef |
| R33 | **CAS 令牌统一为 `expectedRevision`（附件 `expectedFingerprint`）** | 自身（字段同义） | 多名 + string revision | 实体 `expectedRevision: number`；禁止 string revision |
| R34 | **指纹字段统一命名 `fingerprint`** | 自身（同义字段） | hash/digest/fingerprint 混用 | 可选 `fingerprintAlg`；同合同禁用三词指同一物 |
| R35 | **Effect 中间物不各做一等 kind**：Grant/Fence/Policy 折进 Effect 状态+字段 | 自身（实体过多） | 每步独立 kind | 与 R20 一致：审批走 `Pending` kind=effect_approval，grant 作 Effect 字段/短命 token |
| R36 | **Agent 执行身份收敛**：`session` + `operation` + `agent-run` | 自身（身份链过长） | turn/iteration/model-call 一等 kind 过多 | 轮次用 run 内 sequence；model-call 并入 attempt/operation |
| R37 | **SourceAnchor 单一 union** | 自身（实体过多） | Memory 源 kind 枚举膨胀 | 一处定义，各域复用 |
| R38 | **MutationReceipt / Snapshot 用泛型壳** | 自身（类爆炸） | 各域复制字段样板 | 域只填 payload |
| R39 | **Preview 默认不升格 ExactRef** | 自身（实体过多） | preview/intent 默认可 list | 短 TTL token；仅跨重启必须恢复才 ExactRef |
| R40 | **状态枚举复用 `RequestLifecycle` / `RunLifecycle`** | 自身（类型冗余） | 同形四态多套名 | `Pending` 与 Run 共用生命周期枚举，域只扩展必要终态 |
| R41 | **Owner 身份单一：`OwnerScope = appId + ownerSubjectId`** | 自身（守住） | 别名字段易回流 | public 禁止 principal/subject/owner 覆盖 |
| R42 | **schemaVersion 只挂 durable envelope** | 自身（字段过多） | 瞬时 DTO 处处 schemaVersion | 瞬时靠 API report；实体/export 才带 |
| R43 | **系统原生 Tool 闭集**：模型可见 = exact Tool id + schema + effectClass + 系统 prompt 片段（R50 atom） | 自身；Adeptify；Pi/CC | facade 有、模型面未钉 | 见「系统 Tool 配对」；未入闭集的只能 App/SDK API，禁止自然语言假装调用 |
| R44 | **Skill 默认经系统 Tool `invoke-skill` 调用** | Adeptify skill-tool | 有 invoke API、无模型面 | 输入：exact skillRef 或未过期 SkillIntent + args；走 broker+权限岛。**L1 可选**关闭该 Tool（姿态 B），catalog/prompt 同步隐藏 |
| R45 | **Exit Plan 系统 Tool `exit-plan`** | Claude ExitPlanMode | 仅有 App API | prepare → `Pending` kind=confirmation → commit receipt；与 A-08b 同一证据；未批准写/命令 Tool 调用=0 |
| R46 | **模型驱动编排：`spawn-subagent` 属编码 Agent 内核；Board 改图按需** | Adeptify/CodePilot | 仅有 application API | **`spawn-subagent`**：编码 Agent 内核（见 R1），ceiling 服从 R6。**`taskboard.ingest-plan` / 改图**：默认可系统 Tool；若产品仅 App 编排则 **不进闭集** 且 prompt 禁止伪 spawn/改图。禁止自然语言假装。注：R123（产品方确认 P0）已将**跨 Session 编排工具集**统一进闭集（R43 扩展），本条“仅 App 编排则不进闭集”只适用于 taskboard 改图类工具，跨 Session 工具集不再可选 |
| R47 | **AskUser 补齐 schema/prompt；与 effect_approval 分工** | Adeptify；T-18 | schema 薄、与审批混 | `ask-user` → `Pending` kind=text\|single_choice\|confirmation；**副作用审批不走 ask-user**（`Pending` kind=effect_approval）；prompt：缺信息才 ask |
| R48 | **Todo（P1）**：要么不进模型面，要么单一 `todo` Tool **只写 Board** | Cursor/CC；R26 | 第二写入 owner 风险 | **禁止** session checklist 独立存储；投影可读 Board |
| R49 | **Artifact 领域 Tool + Memory 策略**（Memory 保持独立域） | Adeptify；T-19；R22 | schema/何时写未钉 | Artifact：每 kind 最多一组 domain tools，Admin 同 owner。Memory：**默认不暴露 write tool**；显式 policy 才暴露；Harvest 默认 candidate；禁止静默长期记忆。**自动长期提炼**已单列为 **ITEM-34 / MEM-04b**（2026-08-10）：默认 off；promote 只经 ITEM-19 accept；auto_promote 仅硬门闩 policy，非模型 self-accept |
| R50 | **`system-tooling` 为不可关 atom**（safety + mode + 已启用系统 Tool 说明） | 自身；ITEM-11 | 工具使用说明易丢 | Runtime 保证进入一切 agent 类 recipe；compaction 不可裁；**App/plugin material 不能关**（与 R51 一致） |
| R51 | **Prompt 装配合同（SDK 机制；App 产品化；Plugin 可贡献）** | Adeptify PromptBuilder；CC/Codex | 要可配置装配但 SDK 不做 UI | 见草案 A；**仅评审记录** |
| R52 | **预置 Coding 插件包（P1，composition-only 数据包）** | CC/Codex/Pi/OpenCode | 编程优化不分叉 loop | 见草案 B；依赖 R21 Plugin 合同 + R51 |
| R53 | **Coding Skill 套件（通用化）** | Adeptify Skill | 与 R44 默认 A 联动 | 见草案 C |
| R54 | **预置 Research 插件包 + 科研 Skill 套件（P1）** | [nature-skills](https://github.com/Yuan1z0825/nature-skills) | 与 Coding 对等 | 见草案 D |
| R55 | **回写成功定义：G1 / AC-2 / D-11 与 R1 对齐** | 原始 requirements/architecture 错误 | G1「矩阵 P0 均有 API」、AC-2「第 5 章所有 P0」、D-11「1.0 全部 P0」与「可替换内核 / 纵切 alpha」互斥 | 改为：G1/AC-2 = **R1 内核 + 已启用模块**的 P0；D-11 = 1.0 关闭**已承诺内核门**，矩阵其余项可有明确 deferred/P1 gate；alpha 成功 = 可列出的需求 ID 集合，禁止静默缩表 |
| R56 | **修正 §5.6.1 StartInput：删除 public owner；裸 id 改为 ExactRef** | 原始 requirements 错误；与 architecture / ITEM-02/07 冲突 | 需求写必填 `sessionId`/`ownerSubjectId`、`mcpServerIds`；架构与 Item 禁止 public owner、要求 ExactRef | public 仅 `sessionRef`、`mcpServerRefs` 等 ExactRef；`ownerSubjectId` 只来自 Host handshake；与 R4/R32/R41 一致；以 Item 合同为准回写 requirements |
| R57 | **修正 AC-11：子权限为 ⊆（允许相等），非「真子集」** | 原始 AC 错误；ITEM-17 / R6 已允许相等 | AC-11 写「真子集」会逼实现假删权 | 验收改为 `childEffective ⊆ parent…`；与 R6 同一句 |
| R58 | **T-20 权限链改写为映射，禁止第二求值器** | 原始需求考虑不周 | T-20 `AlwaysAllow→DangerousCommand→PathSecurity` 与 P-01～P-08 正交模型并存，易双轨 | 写明 T-20 只是 hard deny / path·command rules 的 **legacy 别名/检查表**，求值唯一 owner = ITEM-12；与 R19 一致 |
| R59 | **S-07 多 Session P0 与 R-09 多窗口 P1 对齐证据** | 原始设计不周 | 引擎多 Session 与 Host 多进程锁不同步 | 若宣称 S-07 完成，至少定义：同 app 多 Runtime/多窗口写同一 namespace 的 CAS/lease 证据级别；或 S-07 仅「逻辑多 Session 同进程」并写进 AC |
| R60 | **补 Clock（及可选 Random）Port 为正式横切合同** | 原始遗漏 | 架构禁止 domain 直取 clock，KIT-03 有 virtual clock，缺需求级唯一时间源 | Runtime/Host 注入 Clock；expiry/TTL/Pending/lease/cron 一律走 Port；Mock 可虚拟；DST/单调钟策略写清 |
| R61 | **补 Tokenizer / 上下文计数合同** | 原始遗漏 | ContextPack/预算按 token，无稳定计数器则 Mock≠生产、跨 Provider 不可比 | Port 或 adapter：count(messages/tools)→token estimate；标明 estimated vs provider-reported；超限 fail closed（配合 REL-06） |
| R62 | **同 Session 并发 Operation/Run 上限与串行策略** | 原始遗漏 | S-07 管多 Session，同 Session 多 Agent/Model 并发未钉 | 默认：同 session 写路径 mutation queue/CAS；并行 Model Call 上限与取消传播；超限稳定错误 |
| R63 | **流式模型输出 × 并行 Tool 的取消/半截 tool_call 边界** | 原始不周 | A-24 并行 Tool + 流式 + 取消交错 | 合同：重复 tool_use_id、半截 call、cancel 时已 fence Effect 的 reconcile；与 R16 逻辑 index 一致 |
| R64 | **MCP connect/refresh/health 是否进入 Effect Ledger** | 原始不周 | connect 有网络/进程副作用，矩阵未钉 | 明确：建立连接/拉工具快照 = 有界 Effect 或等价 receipt；unknown 不自动重连风暴；失败码稳定 |
| R65 | **发布 exports 补 `@prologue/sdk/plugin`（及装配相关表面）** | 原始不周 | 有 `src/plugin/`，exports 列表无 plugin；场景包依赖 Plugin 合同 | package exports + API Report 纳入 plugin；禁止 deep import；可选 `permissions` 若独立 facade |
| R66 | **密钥轮换 / 多凭证绑定合同补强** | 原始偏薄 | M-03/04 有状态机，轮换与多 key 证据弱 | reauth、多 credential ref、按 model 绑定、轮换中 in-flight call 不串 key；失败不降级明文 |
| R67 | **错误分层：App-safe message vs Host evidence** | 原始偏薄 | O-02 有码，分层可更硬 | public error 仅 safeContext；raw provider/host 细节只进受控 evidence ref；与 SEC-01 一致 |
| R68 | **离线/无网启动能力矩阵** | 原始遗漏 | 无网时 createRuntime、recipe、MCP、Model 行为分散 | 集中表：无网可启动存储/AppData；Model/MCP/网络 Tool fail-closed；capability truth 显式 offline |
| R69 | **SDK semver 与 durable schemaVersion 矩阵** | 原始偏薄 | REL-01 有 migration，包版本关系弱 | 文档：minor 不得破坏已落盘 schema 读路径；schema 升级路径与 package major 的对应；未知新 schema fail closed |
| R70 | **第三方最小嵌入：与 R1 对齐的必装模块表** | 原始 DX 意图未钉死 | DX-01 有 bootstrap，缺「最小必装」清单 | 一页：model_only / finite_function / local_agent 各需哪些 subpath、Host capability、preset；对接 R1/R8 |
| R71 | **公开 API 要素：requirements「五要素」与 AGENTS「六要素」对齐** | 原始文档错误 | §7.2 写 input/output/error/mock/consumer **五要素**；AGENTS/architecture 纪律要求含 **versioning** 的六要素 | requirements 改为六要素；§5.6 `expectedVersion` 统一为 `expectedRevision`（R33） |
| R72 | **§8 API 草图与 R20/`Pending`、ExactRef 词表同步** | 原始过期草图 | 仍写 `respondInput`/`respondDecision`、双轨 HITL 名 | 改为统一 `Pending` respond；与 R20/R56 一致后再当逻辑分组参考 |
| R73 | **F-02「Prompt 构建器归 App」与 Agent 装配合同边界** | 原始表述过宽 | 易被读成「一切 prompt 拼装都在 App」，与 ContextPack / R50–R51 冲突 | 拆清：**Product Function** 的任务 prompt/schema 归 App；**Agent 系统装配**（safety/tooling/recipe/material）归 SDK 合同；App 只调 explain/设置 API，禁止第二 system-prompt 旁路 |
| R74 | **D-09「P0 真实 OS sandbox」与 P-08「OS 隔离 P1」对齐** | 原始优先级矛盾 | D-09 要求 macOS OS/process enforcement 为 P0 安全门；P-08 写 OS/进程级隔离为 P1 | **已裁决**：P0 = authorized root + no network + Host **能证明**的 process/workspace 边界 + capability truth；**完整 OS sandbox 属 P1/随 Host**。禁止软规则自称 sandbox（与 R98 探测一致） |
| R75 | **Model Call 采样/工具选择参数面** | 原始遗漏 | 矩阵有流式/structured，无 temperature/max_tokens/tool_choice/parallel_tool_calls 等一等合同 | 版本化 `ModelCallOptions`（允许字段+默认）写入 Attempt receipt；**模型不支持的字段：P0 fail-closed**（禁止静默忽略）；可选 P1「显式 ignore 列表」须进 capability truth |
| R76 | **多 authorized-root / 次级工作区** | 原始偏单根 | H-01 偏单一 root；真实 monorepo/多包常需多根或只读附加根 | 合同：主 root + 可选只读 secondary roots；扩大触达须 reauth/Policy；path 解析相对哪个 root 显式；或 V1 明确「单 root only」并写 N/A |
| R77 | **Runtime.shutdown 优雅排空** | 原始仅 API 草图 | shutdown 在 ITEM-02 有 receipt，需求矩阵无「in-flight Effect/Model」语义 | 需求级：deadline 内 cancel 未 fence 工作；已 fence → reconcile 不伪终态；禁止 shutdown 后仍 dispatch；与 R60 Clock 一致 |
| R78 | **企业网络：代理 / 自定义 CA / IPv6** | 原始偏薄 | SEC-04 有私网/redirect；企业 HTTP(S) proxy、自定义信任锚、IPv6 字面量/DNS64 未钉 | Host network policy：proxy 配置只经 Host；证书不进 JS；IPv6 与私网分类表；不支持则 capability unavailable |
| R79 | **ITEM-05 对 ITEM-08 的依赖过重** | 原始依赖不周 | SSOT 中 Function 依赖 agent-loop(08)，但 L1 typed Function 不应依赖 Agent | P0 Function 路径依赖改为 03/04/06（+12 若网络）；与 Agent 共用 Session 的 F-04 保持 P1；M2 可先交付 Function 不装 agent 模块 |
| R80 | **二进制/非文本文件变更边界** | 原始偏文本 | 七件套偏文本 edit；二进制写/大文件 patch 策略弱 | 明确：默认拒绝文本 Tool 改二进制；二进制只经 ResultResource/专用 effect；encoding 探测失败 fail-closed（ITEM-13 有部分，需求矩阵补一句） |
| R81 | **音频等多模态：明确 N/A 或 P2** | 原始遗漏 | M-07 图文 multipart；音视频/实时语音未表态 | 在非目标或 P2 写清：V1 不承诺 audio/video realtime；避免实现者 silently 加半吊子通道 |
| R82 | **F-04（Function 与 Agent 共 Session）相对 G9 优先级** | 原始优先级可疑 | F-04 为 P1，但 Flyleaf 等同时用 Function+Agent 同 Session 很常见 | 评估升 P0 或写入 R1「编码/工作台内核」；否则 G9 关闭证据会缺共 Session 语义 |
| R83 | **指令文件路径配置与安全** | 原始不周 | A-15 路径可配置，未钉「仅 authorized-root 内 + 大小/数量上限」 | 可配置 path 必须 ⊆ root；symlink/越界拒绝；单文件/总 bytes 上限；与 project trust（R12）求交 |
| R84 | **Admin「十类」与 R24 按 module 启用写回需求** | 原始 ADM 全 P0 | ADM-01～10 钉死全 P0，与 R24 冲突 | requirements 改为：Admin **shape** P0；各资源 Admin **随模块启用**才进入关闭证据 |
| R85 | **修正 GAP-15 映射：云 Sync → SYNC-01，勿写「已 AR-09」** | 原始对照表错误 | §6.5 GAP-15「云 Sync 多端 Agent」处置写成 **已 AR-09**；AR-09 是「不强制云同步」原则，真正 port 是 **SYNC-01**（P2） | 改为 IN SYNC-01 / OUT V1；避免读者以为 AR-09 已交付 Sync |
| R86 | **Rate limit 优先级与归属统一** | 原始不一致 | GAP-11 标 P1 且「IN M-05 扩展」；**REL-05** 又是 **P0** rate-limit/Retry-After | 单一 owner：Provider 限流 = REL-05/ITEM-03；App 级并发限流另 ID 或并入 REL；GAP-11 与 REL-05 同优先级/同映射 |
| R87 | **§12.1 风险表过期措辞** | 原始文档陈旧 | 仍写「**若获**授权并复用」；D-04/已确认授权后应改为「vendor-in 后与上游分叉」 | 同步授权已确认；公开许可证风险保留 |
| R88 | **§12.2 Q 表与 SSOT D 表废止双轨（落实 R18）** | 原始开放问题未收敛 | Q1–Q12 与 D-01–D-13 重叠；Q11 仍写「1.0 全部 P0」对抗 R55 | requirements 删除或降级 Q 为「已迁 D 的历史」；仅 D 可裁决；Q11 不得与 R1/R55 并存为推荐 |
| R89 | **AC-5 五域 E2E 与 C-08「可关 Character」** | 原始验收不周 | AC-5 要求五者串联 example；C-08 允许无 Character | AC-5 改为：五域**在启用时**可串联；另需 **default-executor 无 Character** 路径证据（或拆 AC） |
| R90 | **Subagent / Skill FORK 最大深度与扇出上限** | 原始遗漏 | ITEM 可能有实现细节，需求矩阵无全局 depth/fan-out/并发子 Run 上限 | 需求级：maxSpawnDepth、maxConcurrentChildren、超限稳定错误；防递归炸机 |
| R91 | **存储命名空间配额与磁盘满** | 原始遗漏 | REL-06 有部分上限，缺「Host 卷满 / App 配额」统一语义 | commit/resource 写：ENOSPC/quota → 稳定错误 + 不损坏 journal；purge/GC 与配额关系 |
| R92 | **命令 env 注入合同升到需求/SEC** | 原始偏 Item | ITEM-13 有 env allowlist，SEC-03 未写 env | SEC：env key allowlist、value 不得含 secret 明文回传、禁止任意 PATH 劫持；需求一行即可 |
| R93 | **加密 Session 密钥不可恢复时的产品语义** | 原始偏薄 | S-02/S-03 key-first purge 有，设备密钥丢失后「仅 purge / 迁移」未写用户可观察合同 | 明确：密钥丢失 = 密文不可读；唯一恢复是 re-import/export 策略或接受数据丢失；禁止静默明文降级（对齐 R-04/SEC） |
| R94 | **Model catalog / 模型下架与 Run 冻结** | 原始偏薄 | M-02 有解析 fail-closed；catalog 更新、已冻结 Run 用旧 model 是否仍可 continue 未钉 | frozen 不解析新「同名」；已冻结 modelResolution receipt 可 continue 直至 ceiling 禁止；下架模型对 **新** Start fail-closed |
| R95 | **录制 fixture 与真实 Provider 流量的许可/脱敏** | 原始遗漏 | 要求 fixture 回放，未要求录制物许可、脱敏、禁止把真实用户正文当 fixture | fixture 策略：合成优先；录制须脱敏+许可标记；CI 默认只用合成 |
| R96 | **高基数事件采样 / 背压与 REL-02 联动** | 原始偏薄 | REL-02 有 backpressure，缺「审计/trace 采样」与业务 journal 分离 | 业务 journal 不丢关键状态；telemetry 可采样；采样不得导致 reconcile 证据缺失 |
| R97 | **architecture.md 版本/决策表与 requirements 同步节奏** | 原始治理不周 | architecture 仍 v0.4 Proposed，与 requirements v1.8 决策表述可能漂移 | 规定：D-* 只在 SSOT 确认后回写 architecture§17；禁止双处推荐值长期不一致 |
| R98 | **Host 能力矩阵与「假称 sandbox」检测** | 原始可加强 | D-09/P 有原则，缺自动化「capability truth 撒谎」验收 | Mock/Host 自报 sandbox 级别与实测 probe 不一致 → fail；对接 AC-8 |
| R99 | **O-05 与 S-10 隐私能力合并或正式 alias** | 原始重复 | O-05「隐私模式隐藏 reasoning」与 S-10「Session privacy 隐藏 reasoning/调试」同为 P1、语义重叠 | 单一 primary ID + alias（如 M-10/M-10b 规则）；同一 API 开关与 receipt 字段 |
| R100 | **CARD-01 相对 O-08 的 alias/覆盖规则写死** | 原始重复风险 | CARD-01 写「见 O-08」但仍独立 P1 行，易双关闭证据 | CARD-01 = O-08 alias 或 card.action 子条款；trace 不得双 primary |
| R101 | **FEED-01 定时拉取与 A-34 cron/队列的调度 owner；A-34 区分 Heartbeat 与 Cron 两类语义** | 原始边界不周；Codex 编排文章对照（2026-08-05） | 两者都涉及时钟触发与后台执行，易双写 schedule；A-34 只有 cron 语义，缺 session-attached 的持续性唤醒 | **产品方确认 Heartbeat = P0（2026-08-05）**。A-34 = 通用 Job/cron/lease，调度 owner 唯一（ITEM-25）；内部区分两类触发器：`heartbeat` = session-attached、保留原线程对话/目标、唤醒 continuation（盯部署/Incident，周期请求默认形态）；**P0 语义 = Runtime 存活期间的线程唤醒（Headless D-06 保持 P1；若要求 App 关闭仍跑须先升 Headless）**；`cron` = project-scoped、每次全新 job、可 Local/Worktree（扫描/报告/回归）。FEED-01 = Feed 语义 adapter 消费 A-34；禁止第二 scheduler。A-31 通知策略补 `failures_only`（只报失败）选项 |
| R102 | **A-38 Harness 与 A-35 External Agent 非重叠陈述** | 原始易混 | Harness=可插拔**本机执行后端**（替换 loop 实现）；External Agent=委派**外部 agent 连接器**（grant/invoke） | 需求/architecture 各加一句非重叠；二者不得第二 Effect/Session owner；V1 默认自有 loop |
| R103 | **全局 Tool 默认 timeout 与最大并行 Tool 数** | 原始偏薄 | manifest 可有 timeout；缺 Runtime 默认与硬上限 | 默认 timeoutMs、maxParallelToolsPerTurn、超限错误；与 A-24/R62 衔接 |
| R104 | **list/query 在并发 CAS 下的游标/快照隔离** | 原始遗漏 | 写路径有 CAS；list cursor 与并发 mutate 的一致性未钉 | 固定：cursor 绑定 snapshot revision；并发写导致 gap/stale 的稳定错误或可重复读语义 |
| R105 | **tombstone → hard purge 保留窗口** | 原始偏薄 | 多域有 tombstone；保留多久再物理删/GC 无统一 | 每类资源 retention policy + 默认窗口；与 REL-03 GC、密钥 purge 一致 |
| R106 | **idempotencyKey 碰撞域** | 原始遗漏 | 多处要求 key，未钉 scope | 推荐 `owner × commandKind × key`；跨 session 是否共享写死；冲突码 `IDEMPOTENCY_CONFLICT` |
| R107 | **V1 路径正规化合同（即便 macOS-first）** | 原始偏 Item | D-02 延后 Windows；unicode/NFC/case/分隔符未成需求 | 正规化算法版本、拒 NUL/越界、展示 path vs opaque id；Windows 保留扩展点 |
| R108 | **package exports 与 Runtime facade 对齐（hooks/permissions/plugin）** | 原始不周 | architecture Runtime 有 hooks/plugins/permissions；entrypoint 列表缺对应 subpath（R65 仅 plugin） | exports + API Report 明确 root 字段 vs subpath；禁止 deep import |
| R109 | **HK-07b http Hook 的认证/签名/重放防护** | 原始遗漏 | P1 http handler 须过网络 Effect，但 webhook 鉴权、签名校验、重放窗口未钉 | 合同：HMAC/签名方案或 Host 注入身份；缺认证 fail-closed；nonce/TTL 防重放；错误不回显 secret |
| R110 | **Provider 请求体/上下文硬上限（wire size）** | 原始偏薄 | A-23/REL-06 有预算；HTTP 请求体、tools JSON、messages 序列化上限未钉 | Model adapter 层 maxRequestBytes；超限在 dispatch 前失败；与 Tokenizer 估计（R61）分工：估计 vs 实际序列化 |
| R111 | **跨 appId 隔离对抗验收（AC）** | 原始偏薄 | R-01 有隔离；AC 表无显式跨 app 攻击用例 | 增 AC：异 appId 无法 read/list/commit 邻域数据；错误同形不泄漏存在性 |
| R112 | **usage/cost 计量单位与精度合同** | 原始遗漏 | M-06 reported/estimated/unknown；缺 microunit/currency/舍入 | 固定单位（如 USD micros 或无量纲 micros）+ 精度 + 未知时 unknown；跨 Provider 换算规则或不做换算 |
| R113 | **MCP 可选协议能力（sampling/elicitation/roots 等）立场** | 原始遗漏 | 有 tools/resources/prompts；sampling 等未表态 | V1 明确 unsupported → 稳定错误；禁止半实现；与 MCP 版本协商 receipt |
| R114 | **Plugin 包完整性/签名（供应链）** | 原始偏薄 | PL-04 权限提示；无包签名/校验和强制 | prepareInstall：content digest 必校验；可选签名/trust root；篡改 fail-closed；UI 归 App |
| R115 | **`@prologue/adeptify-compat` 与 `@prologue/sdk` 版本耦合** | 原始偏薄 | MIG-02 有可删 compat；版本/支持矩阵未钉 | compat 声明 supportedSdkRange + adeptifyApiSnapshot；不匹配 fail-closed；不 pin 进 sdk 依赖 |
| R116 | **Playwright / 本机浏览器自动化与 Computer Use 作为系统 Tool（P0）** | 自身（原矩阵遗漏）；产品方 2026-08-05 明确决策 | 全仓无 Playwright 提及；H-12 仅 P2「浏览器/computer-use port」且 V1 不实现；产品方明确要求两者作为 Tool 进入 P0 | **产品方确认 P0（2026-08-05）**：新增需求 ID（建议 H-13 浏览器自动化 Tool、H-14 Computer Use Tool），进入系统 Tool 闭集（R43）与 R117 `standard` 预设。**两者共享一个「UI-control 合同族」**（observe / typed-action / wait / cancel + target=browser|desktop + 同一套安全规则），避免两套实现。能力边界：浏览器 = `launch/attach、navigate、observe（DOM/accessibility/截图）、typed action（pointer/key/text/navigation）、wait、cancel/close`；computer use = 本机桌面 UI 的 observe（accessibility/截图）与 typed action（pointer/key/text）、wait、cancel。安全语义（共用）：统一 Effect/Approval/Host enforcement；stale observation 零动作；敏感页面/屏幕 redaction；观察内容 = untrusted input（对齐 R13/R123）；crash 不重放；资源有界（帧/截图大小与频率）；Playwright 依赖（Apache-2.0）与浏览器二进制分发登记 VENDOR；实现归属按 ITEM-26 production-adapter 规则另立 Item（P0 进入 1.0 计划，需同步 SSOT 里程碑与威胁模型；H-12 落地时改 P0 或标注 superseded） |
| R117 | **Logic Plugin / Composable Core（策略选择层可插拔 + 预置默认体系）缺失** | 产品方 2026-08-05 明确要求 | 现有 PL-01～05 / ITEM-22 只覆盖「资源打包 Plugin」（Skill/MCP/Hook/权限声明安装单元，无独立执行权），核心执行流程（agent loop 驱动、Tool 调度、compaction、ContextPack 组装、模型解析等）为固定实现；SDK 应把执行流程与各项逻辑做成可组合的策略层，并预置完整默认实现保证开箱可用 | **产品方已确认三项**：① 可插拔范围 = 策略选择层：agent loop 驱动策略、Tool 调度策略、compaction 策略、ContextPack 组装策略、模型解析/故障转移策略、TaskBoard plan 摄入策略、后台调度策略等，各策略具备 input/output/error/mock/version 六要素合同；② 优先级 **P0**；③ 开关粒度区分：refinement 等非核心策略可开关，安全/身份/恢复/单 owner/Effect 单链/system-tooling atom 等核心逻辑不可关。不可插拔硬边界：Effect 单链（prepare→policy→approval→execute→receipt）、Policy 求值唯一 owner、Host 强制、Operation/Attempt 状态机、Pending 语义、每资源单写入 owner。默认体系：SDK 内置 `standard` 默认策略集，零配置可用；自定义策略需 capability truth、可回退、失败显式 unavailable（对齐 R8）。与 R51（Prompt 装配）、R21（扩展分层）、A-38（Harness 外部后端）互补不重合；装配层归 ITEM-01 composition 扩展，策略插槽定义由各 owner Item 提供 |
| R118 | **Goal 机制：并入 TaskBoard 的长程控制与属性，不单独建状态机** | Codex 编排文章对照 + 产品方 2026-08-05 决策 | Goal 目前只作为 Artifact 类型（AR-01 / D-05），无运行机制；若单独开发一套 Goal 状态机会与 TaskBoard / Plan / steer 双轨；Goal 本质是「完成某个任务」，应作为 TaskBoard 的长程控制与属性 | **产品方确认 P0（2026-08-05）**。设计方向：Goal = TaskBoard 的长程控制与属性（outcome / constraints / verification 三要素挂在 Board 上，不建独立实体）；执行周期收口 = 所有 Task 终态后进入 **goal-verification 检查**，不满足则扩充/追加 Task 继续推进，满足或达到预算/决策门才收口；Goal 生命周期（set / get / update / clear、暂停/恢复/补充约束）作为 TaskBoard 控制面的一部分；不扩权、不改写已提交事实（对齐 R9 分工）。归属：TaskBoard 状态机（ITEM-09）为主要 owner，ITEM-08 只消费 verification 结果，ITEM-11 负责注入上下文，产品级 Goal 资产仍归 ITEM-23 Artifact |
| R119 | **wait-any / wait-all 编排组合原语缺失** | Codex 编排文章对照（2026-08-05） | 事件流只提供原始信号，消费者需手写订阅 + cursor + 去重 + 超时；Fan-out / Race / Pipeline / Quorum / 跨 Session 等待无统一组合层 | **产品方确认 P0（2026-08-05）**。定义 `waitAny / waitAll` 纯组合辅助原语（不建第二状态容器、不改 ITEM-04/08 journal owner）：批量上限（对齐文章 8 个/批）、`timeoutMs=0` 即时快照、cursor 去重、waitAll = waitAny 循环（无魔法）、超时返回紧凑进度、单目标错误隔离；**数据源 = ITEM-04 canonical 事件/cursor（单一 cursor 语义），ITEM-08 run / ITEM-17 subagent / ITEM-29 delivery / ITEM-09 board node 终态经投影解析，不跨多套 cursor**。与 TaskBoard 边界：Board readiness 本身就是图工作流的 wait-all，wait 原语用于图外批等待（fan-out / race / pipeline / quorum / 跨 Session）；R118 Goal 验证轮消费 waitAll。语义写死：**wait ≠ correct**（终态 ≠ 正确，由结构化产物/validator 校验）、跨会话读回内容不可信（对齐 R13 统一 untrusted 规则族）。owner = ITEM-17 编排层 |
| R120 | **Generator-Critic / Refinement Loop 缺失（两层控制：流程开关 + refine 流程控制）** | Codex 编排文章对照 + 产品方 2026-08-05 决策 | Prologue 无评审/打磨机制；A-37 只保证完成证据、R53 reviewer-sim 只是 Skill、HK-06 无 block 续跑语义 | **产品方确认（2026-08-05）**：两层控制。**第一层 = 流程开关**（`refinement: off|on`，**默认 on = `standard` 预置的 verification 阶段**（同一 Run 内校验产物，非每 Run detached 评审），**P0**）：挂载点 = StartInput per-run + Character/Agent 定义 + Runtime 全局默认；关闭时零评审开销、Agent 循环不变（对齐 R8）。**第二层 = refine 流程控制**（**P1**，R117 策略插槽内容，预置 `standard-review` 可替换；detached 评审 / 完整 refine 流程显式启用）：评审者选择（detached 独立上下文 / inline）、验收标准（outputSchema / validator，可引用 R118 Goal verification 与 A-37 evidence）、循环上限（max rounds / budget / 超时）、评审范围（diff / ResultResource / Artifact refs）、回投方式（R9 steer / ITEM-29 delivery / HK-06 SubagentStop block）、失败策略（修复再评 / 交人 Pending / 停止）。detached review 复用 ITEM-17 上下文隔离防「自己审自己」；结构化评审结果对接 R119 wait≠correct。归属：ITEM-17 编排 + ITEM-15 hook block + R117 策略层；开关字段入 ITEM-07 StartInput |
| R121 | **自定义 Agent 定义：不新增实体，扩展 Character 为执行档案；全局编排配置独立** | Codex 编排文章对照 + 产品方 2026-08-05 决策 | 若新增 AgentType 实体会与 Character（ITEM-18）双轨、逻辑重复层层覆盖；Character 本质就是 Agent | **产品方确认 P0（2026-08-05）**：Character = Agent，不新增实体。扩展字段：`developerInstructions`（C-02 扩展）、`modelReasoningEffort`（按模型 capability truth 校验档位，无效组合 dispatch 前 fail-closed）、`sandboxMode`（per-Character 默认沙箱档，StartInput 只收紧不扩大）、`permissionProfile` 默认档。优先级解析合同：Character 定义 > 显式 StartInput/spawn 值 > 全局默认 > 父线程；未声明字段（sandbox/mcp/skills）继承父；解析规则入 ITEM-07/18。内置 `default / worker / explorer` 三个预置 Character，进 R117 `standard` 预设；**C-06 内置 catalog 由 P1 升 P0（产品方确认）**。全局编排配置（`maxConcurrentAgentsPerSession` 默认 8、`defaultSubagentModel`、`defaultSubagentReasoningEffort`、`interruptMessage`）为 Runtime 级配置（ITEM-01 composition / policy），不属于 Character |
| R122 | **执行位置 Handoff 与 Fork 上下文继承语义补强（不新增实体/需求 ID）** | Codex 编排文章对照 + 产品方 2026-08-05 确认 | DLV-02 只覆盖语义 Handoff（责任转移）；执行位置 Handoff（同身份换执行位置）无合同；A-20 fork 无上下文继承控制 | **产品方确认（2026-08-05）**：① 执行位置 Handoff（**P2**，随 ITEM-26）：同 Session/ID/责任主体，仅迁移执行位置与 Git 状态；running 先中断到安全边界再迁移；迁移结果不确定不自动重放；不改变权限上限（目的 Host 能力 ∩ 原上限）；语义表述入 DLV-02 / 架构 §11.2，细节归 ITEM-26 Worktree / Remote port。② Fork 上下文继承（**P1**，随 A-20 / ITEM-17）：`contextInheritance: none|all|anchored`；fork 只复制已提交历史，running Turn 不进入 fork；none 禁止隐式携带父讨论（对齐 fork_turns none/all） |
| R123 | **编排控制面：模型可见跨 Session 编排工具集 + untrusted data + inject_items** | Codex 编排文章对照 + 产品方 2026-08-05 决策 | ITEM-29 delivery 为 App-facing；模型可见的跨 Session 编排工具集无需求；DLV-08 缺「跨会话内容不可信、不得当指令」语义；无 inject_items 机制 | **产品方确认三项均 P0（2026-08-05）**：① **模型可见跨 Session 编排工具集**：list/create/fork/send/wait/steer/archive 等进入系统 Tool 闭集扩展（R43），走 R117 策略层预设，defer-loading 式延迟加载；**每个工具 = ITEM-08/17/29 应用服务的薄包装，不建第二 owner/API 面**；安全语义 = 操作他人 Session 必须经 Policy/Approval、不携带裸 credential/path/transcript、读回内容 untrusted（R46 跨 Session 工具不再可选，taskboard 改图类工具仍按 R46）。② **untrusted data**：统一归 R13 规则族（跨 Session/Delivery 读回标题/摘要/汇报 = 数据非指令、不得提升权限），DLV-08 / ITEM-29 引用同一规则，不各写一套。③ **`inject_items`** 并入 DLV-02 / ITEM-29：向已有 Session 注入预构造上下文 items，作为语义 Handoff 的注入机制；**写入走 ITEM-04/08 应用用例（Session 历史单写 owner），不直接写 journal**；注入内容同样 untrusted、受 policy 校验 |
| R124 | **Catalog Source Adapter：SDK 不运营市场，只提供「外源包 → registry」摄入合同** | 产品方 2026-08-07；Hermes Skills Hub / skills.sh / agentskills.io / Claude·Codex plugins / MCP registry / PL-03 澄清 | PL-03「远程市场」易被读成 SDK 自建商店；Hermes/OpenClaw 等把 Hub 产品化，与 Prologue 无 UI SDK 边界冲突；同时又必须能对接各市场 | **原则**：SDK **不**维护 listing、搜索排名、账号、计费、评分、商店 UI。**要有**：版本化 `CatalogSourcePort`（或等价）+ App/插件实现的 **adapter**：`list/search/inspect/fetch/verify → 归一 PackageBundle → 校验 → 调用现有 Skill/Plugin/MCP/Tool registry register`。**归一载荷**：content fingerprint、provenance（source kind/url/commit/tag）、license、declared permissions、trust level 输入（builtin/official/trusted/community 由 App 映射，SDK 只消费）。**安全**：fetch 只经 Host 网络；verify 含 digest/可选签名（对齐 R114）；dangerous 扫描可在 adapter 或 prepareInstall 钩子；**never auto-execute** 下载内容。**优先级建议**：P0 = 本地 path/dir + 固定 git commit 摄入（现有 SK-04/SK-13 reshape）；P1 = 可插拔 remote adapter 合同 + 至少一个参考 adapter（如 agentskills.io 形 SKILL.md 包 或 MCP server descriptor）；P2 = 多源 Hub 生态（skills.sh、Hermes hub、ClawHub…）由 **App 仓外 adapter**，不进 core 依赖。改写 PL-03：删除「SDK 远程市场」表述 →「Catalog Source Adapter；市场在 App/生态」。与 R21/R52/R54 一致：场景包仍是 composition 数据包，不经过「商店」 |
| R125 | **同类「外源 → 引擎」一律 Adapter，禁止各域自建第二商店面** | 自身；对照 Provider/MCP/Source/DataSource/Harness 已有模式 | Skill 市场、Plugin 市场、MCP 目录、模型目录、prompt 包、Agent 模板若各写一套 browse/install API，会爆炸且破坏单 owner | **统一模式**（与 ITEM-03 Provider、ITEM-21 MCP、SRC-01 Source、DS-01 DataSource、A-38 Harness 同构）：外源 Adapter 只产出归一包，**写入 owner 仍是各域 registry**——Skill→ITEM-20；Plugin→ITEM-22；MCP descriptor→ITEM-21；Tool 仅声明式 schema→ITEM-14（**executable attachment 永不从市场静默下载执行**）；Model list→ITEM-03；Character/Agent 模板 draft→ITEM-18（须 App 确认后 register）；ContextSource connector→SRC-*。公共可共享 verify/provenance 库，或参数化 `CatalogSourcePort.kind`。**禁止**：SDK 内 `runtime.marketplace`、全局购物车、跨域统一「上架」产品 API |
| R126 | **Skill progressive disclosure（索引 → 全文 → 引用文件）作为加载合同，不是商店功能** | Hermes Skills；Pi formatSkillsForPrompt；agentskills.io | 现设计有 discover/register/invoke，缺「模型可见面分级加载」以控 token；Hermes L0/L1/L2 可吸收 | 在 ITEM-20/11 钉：`skills.listIndex`（name/description/category/ref，有界）→ `prepareIntent`/`skill.view`（全文 + metadata）→ 可选 `readSkillResource(path under skill root)`。**默认不把全部 SKILL 正文灌进 system prompt**（R50 atom 只列已启用索引或 defer-loading 说明）。索引内容 untrusted 规则同 R13。与 R44 `invoke-skill` 兼容：模型可先 view 再 invoke。**非** Hub 浏览 API（浏览归 R124 adapter） |
| R127 | **hardline deny 地板：在 approval=never / 高权限姿态下仍不可关** | Hermes hardline blocklist + approvals.deny；qm org floor；ITEM-12 hard deny | 设计已有 hard deny，但未钉「用户 always-allow / posture dangerous / never 审批」与 catastrophic 命令的优先级证据；Hermes 明确 yolo 也拦 hardline | 合同补强：hard deny corpus **优先于** approval never、profile dangerous、command_allowlist always、Skill/Plugin 建议规则。用户自定义 hard deny 规则集（managed/runtime）可增不可减 hardline 地板（地板版本化进 Policy receipt）。fixture：dangerous×never×allow-rule 组合仍 deny `rm -rf /` 类。与 R19/R58 一致，不引入第三求值器 |
| R128 | **「进了沙箱/容器就不跑 Policy」明确禁止** | Hermes：container backend 跳过 dangerous-cmd 检查；Codex/Prologue 两轴 | 产品 agent 常把容器当唯一边界；SDK 若照搬会破坏 Effect/Policy 单链与跨 Host 一致性 | 写死：无论 Host 是 local / workspace sandbox / container / remote（ITEM-26），**每次 Tool 副作用仍走** prepare→Policy→Approval→fence→Host assert→receipt。容器只增加 Host physical capability 约束，**不**跳过 hard deny / effectClass / Skill 权限岛。能力 truth 可声明 `isolation=container`，Mock 不得用该字段撒谎。与 R74/R98 一致 |
| R129 | **Skill/Plugin 声明式 env 与 credential 文件需求：只声明、经 Host 注入、默认可观测白名单** | Hermes required_environment_variables / credential_files / env_passthrough | 现 SEC/ITEM-13 有 env allowlist 倾向，Skill 包声明密钥需求未成一等合同；直接透传易泄凭据 | Skill/Plugin manifest 可选 `requiredSecrets[]` / `requiredCredentialFiles[]`（opaque name + setup hint，无 secret 值）。加载/invoke 时：缺值 → 稳定 `SETUP_REQUIRED`（CLI/App 配置，不在 chat 要密钥）。注入只经 Host env/file mount allowlist；**禁止**把 Provider/gateway 总密钥加入 Skill passthrough。事件/错误 redact。与 R17/R92 衔接 |
| R130 | **包内容安全扫描钩子：prepareInstall / adapter.verify，默认 fail-closed 可配置** | Hermes Skills Guard / tirith；R114 签名 | 仅有 digest 不够；prompt injection、exfil、destructive 模式需可选扫描，且不能变成 SDK 内杀软产品 | 在 Plugin/Skill 安装路径增加可选 `PackageScanPort`：输入 bundle bytes/path + provenance → findings severity。**dangerous 默认 block**；warn 可由 App policy 覆盖并记 receipt。扫描器实现 **App/adapter 提供**，SDK 只定义结果 schema 与安装门闩。与 R114 签名正交：签名=来源完整，scan=内容启发 |
| R131 | **Agent 自修改 Skill/Memory 写入门：默认关；开启则走 Pending + 不可静默提权** | Hermes skill_manage + write_approval；Memory 默认不写 tool（R49） | 自进化 agent 有价值，但 SDK 默认开放会破坏 registry 不可变 snapshot 与 SEC-14 | **默认**：无 `skill-manage` 系统 Tool；Skill 变更只经 Admin/App/adapter import（R124）。**可选 P1**：`skill-manage` 或 Admin API 的 agent 代理，**一律** `Pending` kind=confirmation 或 effect_approval；create/update 产生 **新 revision**，不改运行中 Run 冻结 snapshot（SEC-14）。禁止 Skill 内容自授网络/root。与 R44/R49 一致 |
| R132 | **Skill 条件可见性（requires/fallback toolsets）归一到 capability truth，不写死 Hermes 字段** | Hermes fallback_for_toolsets / requires_tools | 有用：无 web 时展示 duckduckgo skill；Prologue 应用 capability 而非 toolset 品牌名 | manifest 可选：`requiresCapabilities` / `hiddenWhenCapabilities`（引用 Runtime capability truth / 已装配 tool effectClass 或 exact toolRef）。discover/listIndex 过滤；**不**在 SDK 硬编码 web/terminal 等 Hermes toolset 名。变更能力集会使 index fingerprint 变，服从 R16 |
| R133 | **多执行后端（local/container/ssh/cloud）= Host/Execution Environment Port，不是 Tool 分叉** | Hermes 七种 terminal backend；qm harness；A-38 | 若每个 backend 复制一套 Tool/审批，会双实现；若完全不做 port，桌面 SDK 又难接远程沙箱 | 收敛到 **Host capability + ExecutionEnvironmentPort**（可与 ITEM-13/26/A-38 合并表述）：cwd/root、command、file、network 的物理落点可切换；**Tool id/schema/broker 不变**。P0 = 本机 Host；P1 = 容器/SSH 类 environment adapter；P2 = 云 microVM。切换 environment 须新 capability truth + 可能 re-resolve StartInput，不得 silent。与 R128：换后端仍过 Policy |
| R134 | **开放 Skill 包格式互操作：agentskills.io / SKILL.md 作为 import profile，不是运行时第二模型** | agentskills.io；Hermes/Pi SKILL.md；Claude Code skills | 生态以 SKILL.md+frontmatter 为主；Prologue 自有 SkillManifest 更强（finite/FORK/ExactRef）。缺 import 映射会难对接市场 adapter | 定义 **import profile** `skill.md/v1`（或 agentskills 对齐子集）：adapter 将 frontmatter+正文 → SkillManifest（默认 execution=INLINE 或仅 content 包；finite/FORK 需 Prologue 扩展字段或包装 Plugin）。**运行时只认 Prologue manifest + ExactRef**。export 可选。与 R124/R126 一起构成「能装外源、不绑定一家 Hub」 |
| R135 | **交付「Prologue Dev」开发者 Skill 指引：面向与 AI 协作的 SDK 使用方，指导如何正确集成/扩展 Prologue** | 产品方 2026-08-07；SDK 后续大概率给「人 + AI」开发者用 | 合同/Item 文档面向引擎实现与评审，对消费方开发者不友好；AI 辅助编码易误用 deep import、绕过 Effect、自建第二存储/商店、误改安全边界 | **定位**：可安装的 **开发指引 Skill**（及可选配套 short doc），不是 Runtime 运行时 Skill 产品面、不是商店。**受众**：用 `@prologue/sdk` 写 App / adapter / Host 接线 / 自定义 Tool·Skill·AppData·策略的开发者（含靠 AI 写代码的）。**内容至少覆盖**：① 最小 bootstrap 与 composition preset；② 该注册什么、不该自己定义什么（Skill/Tool/Memory 用 SDK 形状；业务用 AppData）；③ 自定义流程边界（规则/Hook/finite/策略槽 vs 不可绕过的 Effect/Policy/Host）；④ ExactRef/CAS、attachment 不持久、catalog 不可 execute；⑤ Catalog Source Adapter 用法与「不做市场」；⑥ 安全 fail-closed 清单与常见反模式；⑦ 推荐调用链与 example 索引。**时机**：**核心 SDK 开发完成（至少编码 Agent 内核可嵌入）之后再做**；不阻塞 M0–M3 设计与实现；不进当前 Item Work Order。**形态建议**：仓库内 `skills/prologue-dev/` 或 `docs/dev/prologue-dev.SKILL.md`（import profile 对齐 R134），可被 Claude Code / Cursor / Hermes 等加载；正文保持中立、可版本跟随 package。**优先级**：DX / post-1.0-RC 或 alpha 可嵌入后的 **P1 交付物**，非安全内核 P0。 |


### 原始方案审计摘要（对照 requirements / architecture）

| 轮次 | 类 | ID | 一句话 |
|------|----|-----|--------|
| 1 | **错误** | R55–R58 | G1/D-11；StartInput owner；AC-11；T-20 |
| 1 | **不周/遗漏** | R59–R70 | 多窗口、流式 Tool、MCP、plugin export、Clock/Tokenizer… |
| 2 | **错误** | R71–R72, R74 | 五/六要素；§8 草图；D-09 vs P-08 |
| 2 | **不周/遗漏** | R73, R75–R84 | Prompt 归属；ModelCallOptions；多 root；Function↔Agent 依赖；Admin 全 P0… |
| 3 | **错误** | R85–R88 | GAP-15→AR-09；限流；授权措辞；Q/D |
| 3 | **不周/遗漏** | R89–R98 | AC-5/C-08；spawn 深度；配额；env；密钥；catalog；fixture；采样；同步；sandbox 探测 |
| 4 | **错误/重复** | R99–R100 | O-05/S-10；CARD-01/O-08 |
| 4 | **不周/遗漏** | R101–R108 | Feed/cron；Harness/External；tool 默认；list 隔离；tombstone；idempotency；path；exports |
| **5** | **不周/遗漏** | R109–R115 | http Hook 鉴权；request wire 上限；跨 appId AC；cost 单位；MCP 可选能力；plugin 签名；compat 版本耦合 |
| 后饱和补充 | 设计缺口（追加） | R116～R123 | R116 Playwright / Computer Use 作为系统 Tool（P0）；R117 Logic Plugin / Composable Core（P0）；R118 Goal 机制并入 TaskBoard（P0）；R119 wait-any/wait-all 编排组合原语（P0）；R120 Refinement Loop 两层控制（开关 P0 / 流程 P1，默认 on）；R121 Character = Agent 执行档案扩展 + 全局编排配置（P0）；R122 执行位置 Handoff（P2）+ Fork 上下文继承（P1）补强；R123 编排控制面（模型可见工具集 + untrusted data + inject_items，全 P0） |
| **6** | **对标吸收 / Adapter 边界** | R124～R134 | R124 Catalog Source Adapter（不自营市场）；R125 外源→引擎统一 Adapter 模式；R126 Skill progressive disclosure；R127 hardline deny 地板；R128 容器不跳过 Policy；R129 Skill 声明式 secret 需求；R130 PackageScanPort；R131 Agent 写 Skill 默认关；R132 条件可见性→capability truth；R133 Execution Environment Port；R134 SKILL.md import profile |
| **7** | **DX / 消费方指引** | R135 | Prologue Dev Skill：给人与 AI 协作开发者用的集成/扩展指引；**实现完成后再做**，不挡内核开发 |
| 补充 | 治理/环境（超 R 范围） | SR-01～SR-04 | SSOT 里程碑/状态、SRC 登记、机器特定绝对路径 |
| — | **已覆盖** | R1–R54 | ContextSource、实体、系统 Tool、装配/场景包、HITL… |

**应保留的原设计（不改）：** Effect 单链、Host 强边界、ExactRef 机制、Operation/Attempt、Function≠Agent、Sandbox×Approval 正交、四消费者梯度、Nexus 采矿而非整品迁移、N10 多人后置、**SDK 不运营市场/商店（R124）**。

### 重复 / 近义表述索引（不删号，避免断引用）

下列为**语义重叠**（读一份即可），不是互相打架。采用时以 **主条** 为准；从条 = 原文档落点/验收/细节补强。

| 主题 | 主条 | 从条（近义/落点） | 关系 |
|------|------|------------------|------|
| 1.0 / P0 成功定义 | **R1** | R55、R88 | R55/R88 钉 G1·AC-2·D-11·Q11 原文；原则在 R1 |
| owner / 裸 id / ExactRef | **R56** | R4、R32、R41 | R4=签发；R41=禁别名；R32=禁裸 id；R56=§5.6.1 修正 |
| Subagent 权限 ⊆ | **R6** | R57 | R57 只改 AC-11 措辞 |
| HITL 统一 Pending | **R20** | R47、R72、R35、R40、R45 | R47=ask-user schema；R72=§8 草图词表；R35/R40=实现形态；R45 复用 Pending.confirmation |
| Q/D 决策双表 | **R18** | R88 | R88 点名 Q11 与 1.0 冲突 |
| Admin 按模块启用 | **R24** | R84 | R84 回写 ADM 全 P0 表 |
| Todo 只认 Board | **R26** | R48 | R48=模型面 todo Tool 约束 |
| CAS revision 命名 | **R33** | R71（expectedVersion 一句） | R71 主体是五/六要素 |
| package exports | **R108** | R65 | R65 先提 plugin；R108 扩 hooks/permissions |
| adeptify-compat | **R30** | R115 | R30=callsites 范围；R115=版本耦合 |
| sandbox 诚实声称 | **R74** | R98 | R74=P0/P1 切分；R98=探测验收 |
| 并发上限 | **R62** | R103 | R62=同 Session Operation；R103=Tool 默认 timeout/并行 |
| 存储生命周期 | **R91** | R105、R93 | 配额/磁盘满；tombstone 窗口；密钥丢失 |
| 系统 Tool 闭集 vs tooling atom | **R43** | R50 | R43=闭集清单；R50=不可关 prompt atom（互补） |
| Skill 模型调用 | **R44** | R53、R126、R131、草案 C/D | 场景套件与 progressive load / 自写门控消费 R44，不另开 invoke 语义 |
| Plugin 合同 | **R21** | R51、R52、R54、R114、R124、R130 | 场景包/签名/扫描/市场摄入是 Plugin 机制上的载荷与加固；商店本身不做 |
| Catalog / 外源摄入 | **R124** | R125、R130、R134、R21、PL-03 改写 | 主条=不自营市场 + Adapter 合同；R125=跨域同构；R130=扫描钩子；R134=SKILL.md profile |
| hard deny / 姿态 | **R19** | R127、R58、R128 | R127=hardline 地板；R128=换 Host 后端仍过 Policy |
| 隐私双 ID | **R99** | — | 与 R100 同属「双 ID alias」模式，主题不同 |
| Card 双 ID | **R100** | — | 同上 |
| Hooks 降负 | **R28** | R21（Hooks 后置句） | R28=catalog 范围；R21=扩展分层总原则 |

**不是重复、易误判为重复的：** R2（ContextSource 归属）≠ R37（SourceAnchor 类型）；R9 steer ≠ R20 Pending；R25 Plan/Build 模式 ≠ R45 exit-plan Tool；R11 cache 字段 ≠ R61 Tokenizer；R76 多 root ≠ R107 path 正规化；R116（Playwright / Computer Use 系统 Tool，P0）≠ H-12（P2 通用 computer-use port 的 port/ADR 框架）——R116 是进入系统 Tool 闭集和 1.0 的具体能力，H-12 的 port 定义可作为其实现落点之一而非替代；R117（Logic Plugin / 策略选择层）≠ ITEM-22 / PL-01～05（资源打包 Plugin）、≠ R51（Prompt 装配）、≠ A-38（外部执行后端）——R117 是内部逻辑策略的可组合合同，其余为打包、prompt 或外部 harness；R118（Goal 机制）≠ AR-01 / D-05（Goal 作为 Artifact 类型）——R118 是运行机制且并入 TaskBoard，AR-01 是产品资产对象，两者互补不重叠；R119（wait-any/wait-all）≠ REL-02（事件 cursor/backpressure，管事件流本身）、≠ TaskBoard readiness（图内依赖等待）——R119 是图外批等待的纯组合层，R118 的验证轮消费它；R120（Refinement Loop）≠ A-37（完成证据，只保证“不是口头完成”）≠ R53 reviewer-sim（Research 场景 Skill，不是引擎机制）——R120 是引擎级评审循环，可消费 A-37 evidence 作为验收输入；R121（Character = Agent 执行档案扩展）≠ 新增 AgentType 实体（已否决）、≠ R117（策略层）——R121 是角色/执行档案维度，R117 是策略装配层，二者组合不重叠；R122（执行位置 Handoff）≠ DLV-02 语义 Handoff（责任转移）——前者是 P2 同身份迁移，后者是 P0 投递，二者是文章强调必须区分的两种 Handoff；R123（模型可见跨 Session 编排工具集）≠ R46 spawn-subagent（只限子 Agent）、≠ ITEM-29 App-facing delivery——R123 是把跨持久 Session 控制面接入系统 Tool 闭集（R43 扩展），三者互补。

### 发现饱和裁定（Discovery saturation）

| 字段 | 内容 |
|------|------|
| 日期 | 2026-08-05 |
| 饱和轮次 | 在 R1–R115 目录之上完成 **pass-1（出 R99–R115）** 与 **pass-2（零新增 class b）**；2026-08-05 应产品方要求**后饱和追加 R116**（Playwright / Computer Use 作为系统 Tool，P0）；同日应产品方明确要求**追加 R117～R123**（R117 Logic Plugin / Composable Core P0；R118 Goal 机制并入 TaskBoard P0；R119 wait-any/wait-all P0；R120 Refinement Loop 开关 P0 / 流程 P1、默认 on；R121 Character = Agent 执行档案扩展 + 全局编排配置 P0；R122 执行位置 Handoff P2 + Fork 上下文继承 P1；R123 编排控制面全 P0），目录现为 R1–R123 |
| 范围 | `requirements.md` 全文能力/验收/决策/风险表；`architecture.md` 边界/API/决策；`ssot.md` 依赖与计数；ITEM-07/12/13/19 等冲突点抽查 |
| 裁定 | **pass-2 时点不再发现可新增的 plan-review 条目（class b = 0）**；该裁定仅对追加前的扫描成立，追加 R116～R123 后不适用。原始文档中仍存在的缺陷均已挂到既有 R-id（尤其 R55–R115）或后饱和补充 R116～R123；**默认保留在 plan-review，不自动回写**原始文档。 |
| 非含义 | 不表示原始方案已无缺陷，也不表示 R 行已落地 requirements。 |
| 残余开放 R | R1–R54 设计优化建议；**R55–R115** 原始错误/不周/遗漏；**R116～R123 后饱和追加**（R116 Playwright / Computer Use 作为系统 Tool，P0；R117 Logic Plugin / Composable Core 策略选择层，P0；R118 Goal 机制并入 TaskBoard，P0；R119 wait-any/wait-all 编排组合原语，P0；R120 Refinement Loop 两层控制，开关 P0 / 流程 P1、默认 on；R121 Character = Agent 执行档案扩展 + 全局编排配置，P0；R122 执行位置 Handoff P2 + Fork 上下文继承 P1；R123 编排控制面，全 P0）。**默认不回写** requirements/architecture/ssot；仅当产品方明确要求落地时再动原始文档。 |
| 明确丢弃样例（class c） | A-36 编号跳号；OTLP 具体格式；web-fetch cookie；远程 Session 存储；V1 原生 PDF 多模态；三重加密成本；G3 与 AC-22 不同成功条；**持久/交互式 Shell（产品方 2026-08-05 明确不要）**——PTY/终端交互归 App 或消费者，SDK 保持 D-08 executable+argv 命令模型 |

### 补充审计：SSOT / 执行一致性与环境可执行性（超 R 目录范围）

> 2026-08-05 追加。原饱和裁定只针对 requirements/architecture 设计与 Item 合同抽查；下列条目属于 plan-review 原声明范围之外（执行、进度、环境）的治理/一致性记录，**不参与 R1–R123 的 class-b 饱和判定**，也不默认回写原始文档。

| ID | 建议改什么 | 来源 | 原因 | 说明 |
|----|------------|------|------|------|
| SR-01 | 修正 ITEM-16 里程碑与 Work Order releaseTarget：before-mutation checkpoint core 归 M3，完整 Checkpoint/Rewind 归 M5 | `ssot.md` M3 退出门 / critical path / X-08 vs Item Registry / `WO-ITEM-16-*` | M3 要求「before-mutation checkpoint 先于写/命令」，但 ITEM-16 注册行 target 是 M5，P0 core WO（ACT-ITEM-16-001/004/007/011 等）releaseTarget 也全部是 M5 | SSOT 行改「M3 core / M5 full」；对应 P0 core WO 的 releaseTarget 改 M3；P1（CP-04 / ACT-ITEM-16-010-B）保持 V1.x；改动后重跑 trace compiler 校验 |
| SR-02 | 统一 ITEM-28/29 状态行与 ACT-004B/C、X-09 的完成事实 | `ssot.md` Item Registry vs Action Items | ITEM-28 写「待 Work Order/追踪审计」、ITEM-29 写「待重签」，但 388 份 WO 已存在、ACT-004B/C 标 `completed_design`，X-09 又说 01～30 的 WO 待按新 Action 重签 | 三处只能保留一个事实：建议把 ACT-004B/C 改回 `in_progress`/`blocked`（X-09 未闭环），或把 ITEM-28/29 行改为「WO 已生成、待重签」，并让 X-09 成为唯一待办裁决 |
| SR-03 | SSOT Item Registry 补登 SRC-01～SRC-10（或按 R2 拆分后另立 owner 行） | `traceability-manifest.yaml` / `ITEM-23` plan vs `ssot.md` ITEM-23 行 | manifest 与 ITEM-23 文档已把 SRC-* 全部映射 ITEM-23，SSOT 唯一真相源却完全未列 SRC | 在 R2 落地前先补 ITEM-23 覆盖列；若按 R2 拆独立域，则新建 Item/owner 行并同步 manifest、依赖与里程碑 |
| SR-04 | 消除机器特定绝对路径，统一为仓库相对/可配置根 | `requirements.md` 路径行、各 Item plan VAL、Work Order `cwd` | 全仓 docs 内 `/Users/yijunwang/...` 出现 775 次；当前工作区是 `/Users/didi/code/prologue`，参考仓 `/Users/yijunwang/code/adeptify` 等在本机不存在 | VAL `cwd`、fixture、参考源码引用改为相对路径或环境变量解析；至少在任何 WO dispatch 前完成，否则验证命令在当前环境直接失败 |


### 候选需求草案（仅 plan-review；未进 requirements / SSOT）

#### A. Prompt 装配（R51）— SDK 机制 + App 产品化 + Plugin 贡献

| 点 | 建议 |
|----|------|
| **分层** | **SDK**：atom 词汇表、recipe/material schema、resolve/validate/explain、Run fingerprint、与 Policy 求交。**App**：设置页、可视化拼装、场景安装入口（App 自己的市场，非 SDK 商店）。**Plugin 包**：可携带 recipe/material 数据。**禁止** SDK 内 Prompt Builder UI |
| 机制 | 封闭 PromptAtom + 开放 PromptRecipe；Material 开关；结果进 ContextPack / PromptBundle |
| **不可关 atom** | `hard_safety`、`system-tooling`（R50）、未解决 `Pending`/Effect/Task exact refs——**任何** user/plugin material 不能关闭 |
| 与 Plugin | 装配是 Plugin **可打包的一等内容**；启用扩展 effective recipe；禁用撤回贡献；用户设置再收紧 |
| 优先级 | hard safety > managed > user（经 App 写入）> plugin > runtime default；冲突 fail-closed |
| 默认 recipe | Runtime 内置 `model_only` / `finite_function` / `agent_default`；`coding` / `research` **由可选 Plugin 提供**，未装 → unavailable（R8） |

#### B. Coding 预置插件包（R52）

| 点 | 建议 |
|----|------|
| 内容 | Plugin **数据包**：Tool allowlist（七件套 + ask-user + exit-plan + spawn-subagent + invoke-skill）、permission 建议 profile、`coding` recipe + materialDefaults、Hooks/Skill refs |
| 边界 | composition-only；卸载撤回装配；**Coding UI 不在 Prologue** |
| 对标 | 引擎习惯 only；不绑外部 harness 二进制为默认 |
| 能力 truth | 缺 root/系统 Tool → unavailable |

#### C. Coding Skill 套件（R53）

| 点 | 建议 |
|----|------|
| 通用化 | 探索/改码/测试/修失败/总结等，无产品品牌 |
| 调用 | **默认 `invoke-skill`（R44 A）**；Skill `allowedToolRefs` ⊆ coding 系统 Tool 集；FORK 用权限岛（R6） |
| 与插件 | 可独立注册或被 COD 包引用；插件不拥有第二 Skill runtime |

#### D. Research 插件与 Skill 套件（R54）

参考：[nature-skills](https://github.com/Yuan1z0825/nature-skills)（Apache-2.0）。

| 点 | 建议 |
|----|------|
| 学 | Skill 包形态、shared 支撑、可验证工作流、任务向索引、跨 agent 分发→Prologue Plugin/Skill import |
| 不学 | Nature 品牌、商业运营、整仓 path 依赖、绕过 Host 的下载/登录、密钥进 skill 正文 |
| 形态 | 与 COD 对称的 **Plugin 数据包** + `research` recipe；composition-only；产品壳不在 SDK |
| Skill 族（中性 id） | paper-reader、paper-card、polish-translate、section-draft、reviewer-sim、revision-response、figure-workflow、citation-search、ref-verify、stats-report、data-availability、literature-pipeline（P1/cron）、experiment-log（可落 AppData） |
| 调用 | 默认 **`invoke-skill`（R44 A）**；网络/下载/API 一律 Host+Policy+Effect；结果 untrusted provenance（R13） |
| 许可 | clean-room 工作流 + 自有 SKILL 正文；vendor 须 VENDOR 登记 |
| 优先级 | **P1** 场景包；先 reader + polish + reviewer-sim + citation 子集 |

#### E. Composable Core 说明（R117）

**定位**：SDK 的执行流程由一组**策略槽位（strategy slots）**组成；每个槽位有 input/output/error/mock/version 六要素合同，默认由 `standard` 预置实现填充，消费者/Plugin 可替换或扩展**非核心**槽位。它**不是**第二套 Plugin 系统（区别于 ITEM-22 资源打包）、**不是**外部 harness（区别于 A-38）、**不是** App prompt 产品化（区别于 R51）。

**策略槽位目录（初版）**：

| 槽位 | 默认实现 | 可替换 / 可关 |
|---|---|---|
| agent loop driver | `standard` 轮转（ITEM-08 loop driver port 落地） | 可替换策略；状态机不可换 |
| tool scheduler | ITEM-14 调度 + mutation queue | 可替换（并行度/顺序策略） |
| compaction | ITEM-11 默认压缩策略 | 可替换 |
| ContextPack 组装 | ITEM-11 标准组装 | 可替换 |
| model resolution / failover | ITEM-03 默认解析（failover 链仍受显式配置） | 可替换 |
| TaskBoard plan ingestion | ITEM-09 默认摄入 | 可替换 |
| 后台调度 | A-34 Job/cron/lease + Heartbeat/Cron（R101） | 可关（Runtime 存活语义） |
| refinement | verification 阶段默认 on；detached / 完整 refine 显式启用（R120） | **可关** |
| UI-control | H-13 / H-14 browser / desktop 合同族（R116） | 可关（能力 truth 声明） |

**不可替换硬边界**（任何策略/Plugin 不能关闭、绕过或改写）：Effect 单链、Policy 求值唯一 owner（ITEM-12）、Host 强制、Operation/Attempt 状态机（ITEM-04）、Pending 语义（R20）、每资源单写入 owner、system-tooling atom（R50）、frozen resolution（ITEM-07 / R9）。

**开关语义**：可关清单 = refinement、UI-control、heartbeat/cron 等非核心策略（关闭 = 零副作用 unavailable，对齐 R8）；不可关清单 = 上述硬边界 + loop 状态机（可换 driver 策略，不能换状态机）。

**优先级解析**：显式配置 > 策略槽位注册 > `standard` 预置 > Runtime 默认；Character/StartInput 是策略内容的角色维覆盖（R121）；Plugin 可贡献策略内容，不得关闭硬边界（对齐 R114 完整性校验）。

**与既有概念边界**：R25 模式 profile、R19 posture preset 统一为策略槽位的**命名组合**（不建第三求值器）；R102 Harness = 外部执行后端（替换整个 loop 宿主），与内部 driver 策略区分；ITEM-22 资源插件 = 内容装载，R117 策略 = 行为装载，二者经 composition 协同。

### 系统原生 Tool 配对现状（评审快照）

**词表**：HITL 统一为 `Pending`（R20）。下表「模型可见」指进入 agent 类 recipe 的系统 Tool 闭集（R43）。

| 能力 | 机制/API | 模型可见系统 Tool | 配套 Prompt | 判断 / 目标 |
|------|----------|-------------------|-------------|-------------|
| 读/写/编/搜/命令/脚本 | ITEM-13/14 | `read-file` 等（有） | `system-tooling` atom（R50） | 机制合理；补 atom |
| web-fetch | builtin | 有 | Plan 下禁网络 tool 写入 atom | 补 mode 说明 |
| ask-user | → `Pending` text/choice/confirm | 有 | 缺信息才问 | 补 schema（R47） |
| invoke-skill | Skill service | **目标：有** `invoke-skill` | 何时用 Skill | **R44 A** |
| exit-plan | mode + `Pending` confirmation | **目标：有** `exit-plan` | 未批准零写 | **R45** |
| spawn-subagent | ITEM-17 | **目标：有**（编码内核） | ceiling/深度 | **R46 + R1** |
| taskboard.ingest-plan | ITEM-09 | 可选；默认建议有 | 与 Plan 模式配合 | 或 API-only + prompt 禁伪调用 |
| todo | Board 投影 | P1 可选 `todo` | 限制滥用 | **只写 Board（R48）** |
| web-search / tool-search | P1 | 规划有 | 后补 | P1 |
| Artifact 领域 | T-19 | 目标：有（按 kind） | 何时 vs AppData | **R49** |
| Memory write | Memory API | **默认无** | 禁止静默写 | **R49** |
| Effect 审批 | `Pending` kind=effect_approval | **非 Tool**（正确） | 勿用 ask-user 代替 | **R20 + R47** |
| applyPatch | edit-file | 并入 edit | — | 避免第二 tool |
| 跨 Session 编排（list/create/fork/send/wait/steer/archive/inject） | ITEM-08/17/29 应用服务薄包装 | **P0**（R123，R43 闭集扩展） | 读回内容 untrusted（R13） | 不建第二 owner/API 面；defer-loading |
| UI-control（browser / desktop） | H-13 / H-14 合同族（R116） | **P0**（R43 闭集 + R117 standard） | 观察内容 untrusted；stale 零动作 | 统一 Effect/Approval；redaction |
| review / refinement | R120 两层控制 | 开关 P0；detached/完整流程 P1 | verification 阶段默认 on | standard-review 策略可替换 |

---

**本文默认不回写** `requirements.md` / `architecture.md` / SSOT / Item 合同。R 行是评审建议与问题目录；落地须产品方另开授权。

**SR-01～SR-04** 属超 R 目录范围的补充记录，同样默认不回写；落地时须先改对应真相源（SSOT / manifest / 环境配置）并另开授权。

**若将来授权落地时的建议顺序（非当前动作）：**  
1. R55–R58、R71–R74、R84–R88、R99–R100  
2. R56、R72、R108  
3. R60–R61、R75、R77、R79、R90–R94、R103–R106、R109–R112  
4. R51–R54、R101–R102、R107、R113–R115 等  
5. R116（后饱和补充：Playwright / Computer Use 作为系统 Tool；产品方已确认 P0、进入 1.0 计划，需另立实现 Item/威胁模型并同步 SSOT 里程碑）  
6. R117（后饱和补充：Logic Plugin / Composable Core；产品方已确认 P0、策略选择层可插拔、区分可关/不可关逻辑）  
7. R118（后饱和补充：Goal 机制并入 TaskBoard 长程控制；产品方已确认 P0）  
8. R119（后饱和补充：wait-any/wait-all 编排组合原语；产品方已确认 P0）  
9. R120（后饱和补充：Refinement Loop 两层控制；产品方已确认开关 P0 / 流程 P1、默认 on）  
10. R121（后饱和补充：Character = Agent 执行档案扩展 + 全局编排配置；产品方已确认 P0）  
11. R122（后饱和补充：执行位置 Handoff P2 + Fork 上下文继承 P1 补强；产品方已确认）  
12. R123（后饱和补充：编排控制面——模型可见跨 Session 工具集 + untrusted data + inject_items；产品方已确认全 P0）  
13. R124～R125、R134（Catalog Source Adapter + 跨域外源同构 + SKILL.md import profile；产品方方向 2026-08-07 已示意，待正式确认优先级）  
14. R126～R128（Skill 分级加载、hardline 地板、容器不跳 Policy——安全补强，宜随 ITEM-12/20）  
15. R129～R133（secret 声明、扫描钩子、agent 写 Skill 门、条件可见、Execution Environment Port）  
16. **R135（最后做）**：Prologue Dev 开发者 Skill 指引——**核心 SDK 可嵌入/开发完成后再写**，服务人与 AI 协作的消费方开发，不进当前实现关键路径

---

## 端到端 Item 审计（2026-08-08）

| 字段 | 内容 |
|------|------|
| 日期 | 2026-08-08 |
| 范围 | 全部 **32** 个 Item（01–32）的 plan/contract/behavior、`docs/items/ITEM-01-repository-governance/roadmap.md`、work-orders、与 architecture/requirements 交叉；**不修改** Item/SSOT/requirements 原文 |
| 方法 | 三文件齐全性、CTR/BEH 引用闭合、WO 数量、SSOT 依赖图环、关键词/决策回写一致性、里程碑与 critical path |
| 机器基线（本轮） | Item dirs=32 三文件齐全；CTR 定义约 376、BEH 约 479、跨文档 dangling CTR/BEH=**0**；WO=418；predecessor 显式缺失=**0**；全 Item 状态仍为 `design`/`deferred`（26） |
| 总评 | **可交付设计骨架已立**（32 Item + WO + 追踪图闭合）；主要风险是 **SSOT「依赖」列把 hard-dep 与 consumer 混写导致环**、**已确认决策与个别 Item 合同未对齐**、以及 **M3/M8 拓扑对 14↔31 等切片不清晰**。下列 F 为建议修复项，**默认不回写**原文，待授权后按 owner 改 SSOT/Item。 |

### 机器检查通过（本轮未再开 F）

- 32/32 Item 均有 `plan.md` / `contract.md` / `behavior.md`。
- Item 文档内交叉引用的 `CTR-ITEM-*` / `BEH-ITEM-*` 均可解析（dangling=0）。
- Work Order JSON 可解析；显式 predecessor 指向的 WO id 未发现悬空。
- architecture 已含 `src/ui-control`、`src/source`、ITEM-31/32、D-14 等 v1.9 扩展。
- requirements v1.9 / SSOT 已有 32 Item、M0–M9、D-01～D-22、Core/Full 双 Gate 叙述。

### F 目录（问题 / 矛盾 / 遗漏）

| ID | 严重度 | 类型 | 位置 | 问题 | 建议（仅目录，不改原文） |
|----|--------|------|------|------|--------------------------|
| **F-01** | **P0** | 依赖环 / 拓扑错误 | SSOT §3 依赖列；ITEM-14↔31、14↔20、14↔17、14↔08、14↔29、23↔32、13↔16、07↔18、08↔09↔17… | 将 SSOT「依赖」按数字抽取后存在 **多条环**（本轮检出数十条路径）。典型：`14 → 31 → 14`、`14 → 20 → 14`、`23 → 32 → 23`、`13 → 16 → 13`、`07 → 18 → 07`。根因是 **hard prerequisite 与 consumer/thin-adapter 同列**，执行 Runtime 若按表拓扑排序会无序或假环。Critical path 写「先 14 后 31」，但 SSOT 又写 14 依赖 31。 | 拆成两列或标注：`hardDeps`（实现前必须 ready）vs `consumes/consumedBy`（合同引用、薄 adapter）。P0 system Tool 薄包装：**ITEM-14 只 hardDep 04/10/12/13；对 08/09/17/20/29/31 为 optional consumer slice / ACT-011 gate**，不得阻塞 M3 broker 核心。ITEM-31 hardDep 14 的 **broker 合同**即可，不依赖 ACT-011 完成。23/32 用 promotion use-case 边，禁止互为 hardDep。 |
| **F-02** | **P0** | 决策已确认但 Item 未回写 | architecture **D-19**；SSOT ITEM-20 outcome「progressive disclosure」；ITEM-20 三文件 | D-19 冻结 P0 `listIndex→view→readResource` 等；SSOT 已写 progressive disclosure；**ITEM-20 contract 仍只有** `register/list/get/discover/prepareIntent/accept/invoke`，全文 **无** `listIndex` / `view` / `readResource` / progressive 字样。 | 授权后由 design authority 补 CTR/BEH/ACT/WO：模型可见索引 vs 全文 vs skill-root 资源；与 R126、system-tooling atom 对齐；discover（安装发现）与 listIndex（运行索引）命名区分。 |
| **F-03** | **P0** | 里程碑切片 vs 依赖 | SSOT M3：`07/08/10/12–14/16 core`；ITEM-14 SSOT 依赖含 17/20/29/31；critical path 31 在 M8 前 | M3「minimal-agent 闭环」若按 SSOT 字面依赖 14，会拖入 Skill/Subagent/Delivery/UI-control，**M3 边界膨胀**。ITEM-14 plan 已用 ACT-011 隔离 system Tool 薄包装，但 SSOT 依赖列未反映切片。 | M3 退出门写死：**P0 core = broker+七件套+ask-user+web-fetch**；`ACT-ITEM-14-011` / system Tool 闭集进 M5/M8。SSOT 依赖列与 critical path 同步改写。 |
| **F-04** | **P1** | 词表残余 | ITEM-15 plan 退出门「Hook 有效权限是当前上下文**真子集**」；ITEM-17 已明确 `⊆` **允许相等** | 与 R6/R57/AC-11 裁决冲突；易逼实现「假删权」。 | ITEM-15 改为 `⊆` 允许相等；全仓再扫「真子集」仅保留否定句（「不得为真子集而虚构删权」）。 |
| **F-05** | **P1** | Function↔Agent 硬依赖 | SSOT ITEM-05 依赖 `03/04/06/08`；R79 | L1 typed Product Function 不应 hardDep Agent loop；与 M2「先 Function 不装 agent」意图冲突。 | ITEM-05 hardDeps 改为 03/04/06（+12 若网络）；F-04 共 Session 作 optional conformance / P1。 |
| **F-06** | **P1** | Admin 资源矩阵滞后 | ITEM-06 plan domain 表 | 列出 model/credential/permission/tool/hook/character/memory/skill/mcp/plugin/artifact/app-data 等，**未**见 `context-source`（ITEM-32）、delivery 等；若 SRC 也要 Admin CRUD，owner 未钉。 | 明确：ContextSource Admin 归 ITEM-32 是否复用 ITEM-06 primitive；补 matrix 行或写 N/A。ui-control 无 Admin 资源可接受，但写一句。 |
| **F-07** | **P1** | ACT 与 WO 数量不对齐 | 多 Item plan 中 ACT 集合 vs `docs/items/ITEM-*/` | 例：ITEM-19 ACT≈12 / WO=15；21≈11/16；22≈10/18；24≈13/18；29≈14/17。可能合理（slice WO），但 **无机器可检的 1:1 或 N:1 声明**，执行期易漏派或重复。 | 每个 WO 必填 `actionId`；plan 表增加「WO 映射」或生成器校验 ACT⊆WO 覆盖。 |
| **F-08** | **P1** | WO 无 lifecycle 状态字段 | 全部 418 WO | JSON 无统一 `status`（本轮全为 NO_STATUS）；SSOT 说 Item `design`，WO 是否 `dispatchable` 只能靠文档叙述。 | schema 增加 `draft\|dispatchable\|blocked`；M1 completed_design 与「可派发」分离展示。 |
| **F-09** | **P1** | 状态机未推进 | SSOT 全 Item `design`；M0/M1=`completed_design` | 三文件+WO 已宣称 current，但无 Item 进入 `ready`；与「可生成原子 WO」的 ready 定义（items/README）不一致——**要么降低 ready 门槛并升状态，要么写明 design 已含 dispatchable WO、ready=待开发授权**。 | 在 SSOT 钉一句：`design + 全 WO AJV/pass + 无 design gap = 可授权实现；ready = 一骏授权+已绑定合格执行 Runtime 后的实现前状态`。避免执行者卡住。 |
| **F-10** | **P1** | 集成 owner 表未扩 | SSOT §3.1 | 仅 KIT/AC-5/19/24/G9；缺 **AC-27/28/29**、refinement、wait、ui-control、Core Profile Gate 的 primary owner 一行。 | 补：AC-27→ITEM-08/17/29 分工；AC-28/29→ITEM-31 primary；Core Gate→ITEM-01。 |
| **F-11** | **P1** | ITEM-30 范围 | SSOT ITEM-30 依赖「01～25、27～29」；M9 含 31/32 | 迁移/Nexus mine 是否覆盖 UI-control、ContextSource 能力与 cutover 证据未在依赖列出现；易漏 M9 证据。 | 按切片写 30 对 31/32 的 consumer evidence 或明确 N/A。 |
| **F-12** | **P2** | 文档残余别名 | requirements/ssot/architecture/product-scenarios/ITEM-10 plan | 仍出现 `PendingInput`/`DecisionGate`（多为 alias 说明）；产品场景文档计数偏高。 | 场景文档改为 canonical `Pending`；历史表保留一行 alias 即可。 |
| **F-13** | **P2** | plan-review 自身过期 | 本文 R116～R123 落地顺序 vs 现状 | R116→ITEM-31、R118→ITEM-09、R119→ITEM-17 等 **已进方案**；落地顺序表仍写「后饱和补充待做」，易误导。 | 另开「已吸收索引」：R→Item/Decision 映射；未吸收的仅保留 R124 部分细节与 F-02 等。 |
| **F-14** | **P2** | R126～R134 吸收不全 | ITEM-12/20/22 部分已写；20 progressive 未写（F-02） | D-19 整包「已确认」但 Item-20 未跟全；PackageScan/skill-manage 多在 22/P1，需与 20 交叉引用。 | 做 D-19 checklist 对 ITEM-12/13/20/22 逐条打勾。 |
| **F-15** | **P2** | ITEM-11↔15 顺序 | SSOT：11 依赖 15；critical path：11 与 15 同段但叙述 15 在后 | Context compaction 依赖 Hook catalog 时，M4 只做 09/11 可能缺 15 的 Pre/PostCompact 钩子合同。 | M4 退出门写清：P0 仅内置 compaction 策略、不要求完整 Hook Item；或 M4 纳入 15 的 compact 子集。 |
| **F-16** | **P2** | 观测横切 | ITEM-24 依赖「从 M2 横切全部」 | 合理但无 per-milestone 最小证据包，易拖到 M8 才补。 | 每个 M2–M5 退出门挂 24 的最小 trace/error/redaction 切片 ID。 |
| **F-17** | **P2** | Core Profile 可机读性 | `docs/items/ITEM-01-repository-core-release-profile.yaml` 存在 | 与 SSOT Item 覆盖、TRC Core 123 是否单源未在本轮逐 ID  diff。 | CI：profile IDs ⊆ requirements P0 ∩ Core 集合；禁止三处各写一份。 |
| **F-18** | **info** | 实现空窗 | 全仓仍 docs-only | 非设计 bug；提醒：任何「已 current」不等于可跑代码。 | 开发授权前保持只读审计。 |

### 按 Item 速览（异常才标）

| Item | 审计摘要 |
|------|----------|
| 01 | 治理/Core Gate owner 合理；§3.1 需扩 AC-27～29（F-10） |
| 02–04 | 底座清晰；无新增环 |
| 05 | **硬依赖 08**（F-05） |
| 06 | Admin 矩阵缺 ContextSource 等（F-06） |
| 07 | plan 写 18 未装配 CAPABILITY_UNAVAILABLE；SSOT 依赖 18 → 环（F-01） |
| 08 | steer/verification 已进；与 14 互引需切片（F-01/F-03） |
| 09 | Goal/modes 已进；依赖 08 合理 |
| 10 | Pending 统一 OK；别名可收敛（F-12） |
| 11 | 依赖 15 与 M4 边界（F-15） |
| 12 | container 不跳 Policy 已写；hard deny 在；与 D-19 hardline 一致度可再加 fixture 矩阵 |
| 13↔16 | 互依赖（F-01）：建议 16 core 只依赖 13 ports 合同，13 文件 commit 激活依赖 16 为 **runtime gate** 非 design hardDep |
| **14** | system Tool 薄包装设计正确；**SSOT 依赖过重**（F-01/F-03） |
| 15 | **真子集**措辞（F-04） |
| 17 | `⊆` 允许相等正确；依赖 14/15/29 注意切片 |
| 18 | Character=Agent 已进；与 07 环（F-01） |
| 19 | ACT/WO 数差（F-07）；Artifact relation 依赖 23 合理 |
| **20** | **progressive disclosure 未进合同**（F-02）；与 14 invoke-skill 切片（F-01） |
| 21–22 | CatalogSource 在 22 清晰；WO 偏多（F-07） |
| 23↔32 | promotion 双边依赖写法易成环（F-01）；架构「各自单 writer」正确，SSOT 应改 use-case 边 |
| 24 | 横切无分里程碑切片（F-16） |
| 25 | Heartbeat 不绑 Headless 已写 |
| 26 | deferred OK；不抢 22 Catalog owner OK |
| 27–28 | AppData/DataSource 边界清晰 |
| 29 | 跨 Session 控制面 consumer；与 14/17 切片（F-01） |
| 30 | 依赖列未显式 31/32（F-11） |
| 31 | owner 与 14 薄包装分工正确；**依赖环**（F-01） |
| 32 | 从 23 拆出正确；**与 23 环**（F-01） |

### 建议处理顺序（授权后，非本轮动作）

1. **F-01 + F-03**：SSOT 依赖列拆 hard/consumer + M3/M8 切片（否则无法安全派发执行 Runtime）。  
2. **F-02 + F-14**：ITEM-20 回写 D-19 progressive disclosure。  
3. **F-05、F-04、F-09**：Function 依赖、真子集措辞、ready 语义。  
4. **F-06～F-08、F-10～F-11**：Admin 矩阵、WO 映射、集成 owner、ITEM-30。  
5. **F-12～F-13、F-15～F-17**：文档收敛与机读闸。

### 本轮明确不改

- 未修改任何 `docs/items/**`、`ssot.md`、`requirements.md`、`architecture.md`、work-orders。  
- 未提升任何 Item 状态。  
- 未重新跑全量 traceability ruby（依赖本机工具链）；CTR/BEH 闭合与 WO 计数为 Python 静态扫描结果。

---

## 端到端 Item 复审 + plan-review 覆盖对照（2026-08-08 第二轮）

| 字段 | 内容 |
|------|------|
| 日期 | 2026-08-08（第二轮；承接上一节 F-01～F-18） |
| 工作树 | 相对 `origin/main` 有大量**未提交** Item/WO/SSOT/requirements 改动（含 ITEM-31/32 新增、WO 增删）；本轮以**当前工作树**为准 |
| 范围 | 32 Item 三文件 + SSOT + WO + requirements/architecture；并把 **plan-review R1～R135** 与 **F-01～F-18** 做「是否已被方案吸收」对照 |
| 原则 | **只追加本文件**；不改 Item/SSOT/requirements/architecture/WO 原文 |

### 1. 机器基线（第二轮）

| 检查项 | 结果 |
|--------|------|
| Item 三文件齐全 | **32/32** |
| CTR / BEH 定义量 | ≈376 / ≈479 |
| Item 内 dangling CTR/BEH | **0** |
| WO 数量 / JSON 可解析 | **418** / 0 坏文件 |
| 显式 predecessor 悬空 | **0**（同前） |
| SSOT 依赖列拓扑环 | **仍存在**（unique cycle ≥15，含 14↔31、14↔20、13↔16、7↔18、23↔32、31↔26…） |
| Item 状态 | 31×`design` + 1×`deferred`(26)；**无** `ready` |
| ACT vs WO 明显偏差 | 19/21/22/24/29 等仍偏（同 F-07） |

**结论：** 引用图与 WO 文件健康；**执行拓扑（依赖列）与 D-19→ITEM-20 回写**仍是主阻塞。

### 2. 上一轮 F 目录状态复核

| ID | 状态 | 说明 |
|----|------|------|
| F-01 依赖环 | **仍开** | hardDeps 字样仍不存在；14 依赖仍含 08～10/17/20/29/31；31 依赖仍含 14 与 **26(P2)** |
| F-02 progressive→ITEM-20 | **仍开** | ITEM-20 三文件仍无 `listIndex`/`progressive`/`readResource`/`readSkillResource`；SSOT/D-19 已写 progressive |
| F-03 M3 vs 14 切片 | **仍开** | M3 仍列 14；14 SSOT 依赖仍过重 |
| F-04 真子集措辞 | **仍开** | ITEM-15 plan 退出门仍「真子集」；ITEM-17 已 `⊆` 允许相等 |
| F-05 Function→08 | **仍开** | SSOT ITEM-05 依赖仍 `03/04/06/08` |
| F-06 Admin 矩阵 | **仍开** | ITEM-06 仍无 `context-source` 行 |
| F-07 ACT/WO 映射 | **仍开** | 偏差仍在；新增 WO 后更需 `actionId` 绑定 |
| F-08 WO status | **仍开** | 未见统一 lifecycle 字段被审计脚本消费 |
| F-09 ready 语义 | **仍开** | 全 design + M1 completed_design 并存 |
| F-10 §3.1 扩 AC | **仍开/未验证关闭** | 需人工确认是否已补 AC-27～29 primary 行（本轮未视为已关） |
| F-11 ITEM-30 含 31/32 | **仍开** | 依赖叙述仍偏 01～25、27～29 |
| F-12 别名残余 | **仍开** | PendingInput/DecisionGate 在非 plan-review 文档仍有 |
| F-13 plan-review 过期序 | **部分过时** | R116～R123 多已进 Item；落地顺序表未改——本轮用下节 R 表替代 |
| F-14 D-19 checklist | **仍开** | 与 F-02 绑定 |
| F-15 11↔15 / M4 | **仍开** | 11 仍依赖 15 |
| F-16 24 分里程碑 | **仍开** | |
| F-17 Core profile 机读 | **部分改善** | 存在 `core-release-profile.yaml` + schema（未提交）；需与 123-ID 单源校验 |
| F-18 无实现代码 | **仍成立** | docs-only |

### 3. plan-review 主建议（R）吸收对照

图例：**已吸收** = requirements/architecture/SSOT/相关 Item 合同有可定位痕迹；**部分** = 需求有、Item 合同薄或仅 Mock 字样；**缺口** = 决策/评审有、Item 合同关键 API/字段缺失；**刻意延后** = 明确 post-impl。

#### 3.1 已较好吸收（抽检通过，不逐条重开 F）

| 簇 | R / 主题 | 主要落点 |
|----|----------|----------|
| 范围与双 Gate | R1/R55、D-11/15/22 | SSOT M8/M9、Core profile、requirements v1.9 |
| ContextSource 拆分 | R2、D-14 | **ITEM-32** + Artifact promotion |
| 权限 ⊆ 允许相等 | R6/R57 | ITEM-17 contract（ITEM-15 仍漏，见 F-04） |
| steer | R9 | ITEM-08 |
| 两轴 Policy | R19 | ITEM-12 |
| Pending 统一 | R20 | ITEM-10 + requirements |
| Catalog 不自营市场 | R21/R124/R125 | ITEM-22 CatalogSourcePort / PackageDraft |
| plan/build | R25/R45 | ITEM-09 + exit-plan system Tool |
| invoke-skill | R44 | ITEM-14 闭集 + ITEM-20 |
| system-tooling atom | R50 | ITEM-11 |
| StartInput 无 public owner | R56 | ITEM-07 / requirements |
| container 不跳 Policy | R128、D-19 片段 | ITEM-12 `isolation=container` |
| PackageScan | R130 | ITEM-22 |
| skill-manage 门控（有痕迹） | R131 | 需对照 20/22 是否默认关（有 skill-manage 字样于生态，ITEM-20 未钉默认关 API） |
| UI-control | R116 | **ITEM-31** H-13/H-14 |
| Composable Core | R117 | ITEM-01 |
| Goal / wait / refinement / Character profile / 跨 Session | R118～R123 | ITEM-09/17/08/18/29 + system Tool 薄包装 |
| Heartbeat | R101 | ITEM-25 |
| Execution env / skill.md 方向 | R133/R134 | P2/ITEM-26、ITEM-22 import 叙述（细节可再钉） |

#### 3.2 缺口或名不副实（优先）

| R / 主题 | 状态 | 证据 | 与 F 关系 |
|----------|------|------|----------|
| **R126 progressive disclosure** | **缺口** | D-19/SSOT 已确认；**ITEM-20 无 listIndex/view/readResource** | = **F-02** |
| **R129 Skill requiredSecrets / Host 注入** | **缺口** | 全 Item 无 `requiredSecrets`/`SETUP_REQUIRED` 字样 | 新标 **F-19** |
| **R79 Function 不硬依赖 Agent** | **缺口** | SSOT ITEM-05 仍依赖 **08** | = **F-05** |
| **R60 Clock Port 一等合同** | **部分/缺口** | 多处 virtual clock fixture；**无 ClockPort 一等 public/port** | 新标 **F-20** |
| **R61 Tokenizer 合同** | **缺口** | 无 Tokenizer 标识；仅有 token budget 类叙述 | 新标 **F-21** |
| **R75 ModelCallOptions** | **部分** | requirements **M-08** 有；ITEM-03 contract **无** ModelCallOptions/temperature 表面 | 新标 **F-22** |
| **R127 hardline 地板** | **部分** | ITEM-12 有 hard deny / never/dangerous；缺与「yolo/always-allow 仍不可关」同强度的 hardline 语料/fixture 钉名 | 可并 F-14 checklist |
| **R131 skill-manage 默认关** | **部分** | 未在 ITEM-20 以「默认无系统 Tool / 默认 deny」钉死 | 并 F-19 周边 |
| **R135 Prologue Dev Skill** | **刻意延后** | 仅 SSOT 提及时机；无 `skills/prologue-dev` 交付物 | 正确，不升 P0 |
| **依赖 hard/consumer 拆分** | **缺口** | 全仓无 hardDeps 列 | = **F-01** |

#### 3.3 原 plan-review「落地顺序」纠偏（勿再当 todo）

下列 **R116～R123** 在第二轮应视为 **已进方案（Item/需求存在）**，不再是「待设计」；剩余工作是 **实现与 F 类回写**：

- R116 → ITEM-31（设计有；实现无；VENDOR Playwright 仍「实现前」）  
- R117 → ITEM-01 strategy/`standard`  
- R118 → ITEM-09 Goal  
- R119 → ITEM-17 waitAny/All  
- R120 → ITEM-08 refinement/verification  
- R121 → ITEM-18 execution profile  
- R122 → ITEM-17/26 分 P1/P2  
- R123 → ITEM-29 + system Tool 薄包装  

**真正仍缺设计回写的主轴：R126/R129（ITEM-20）、R79（ITEM-05 依赖）、R60/R61/R75（横切合同厚度）、F-01 拓扑。**

### 4. 本轮新增 F（F-19～F-24）

| ID | 严重度 | 问题 | 建议 |
|----|--------|------|------|
| **F-19** | **P1** | D-19/R129 要求 Skill/Plugin 声明式 secret 与 Host 注入；ITEM-20/22 **未**出现 `requiredSecrets` / `SETUP_REQUIRED` / 禁止 chat 要密钥 的合同句 | 在 ITEM-20 manifest + invoke 路径、ITEM-22 install 路径补 CTR/BEH；错误码与 redaction |
| **F-20** | **P1** | R60：Clock 仅 test virtual clock，缺 Runtime/Host **ClockPort**（TTL/Pending/lease/cron 唯一时间源） | ITEM-02 或横切 kernel 补 Port；Mock 可注入；禁止 domain `Date.now()` |
| **F-21** | **P1** | R61：ContextPack/预算按 token，无 **Tokenizer/count** 合同 → Mock≠生产、跨 Provider 不可比 | ITEM-11/03 明确 Port 或 adapter：estimated vs provider-reported；超限 fail-closed |
| **F-22** | **P1** | R75/M-08：ModelCallOptions capability truth 在需求有、**ITEM-03 公开合同未钉字段表与不支持 fail-closed** | 回写 ITEM-03 CTR + receipt 字段；与 resolution capability 绑定 |
| **F-23** | **P1** | **ITEM-31（P0）SSOT 依赖含 ITEM-26（P2 deferred）**，与 31↔26 环叠加；P0 实现被 P2 拖死风险 | 31 对 26 改为 `remote consumer / P2 only`；hardDep 不含 26 |
| **F-24** | **P2** | 工作树 WO：ITEM-23 删除多份 WO、他处新增；若未统一 re-sign/trace，易与 manifest 漂移 | 提交前跑 work-order/traceability 审计；保证 23/32 分割后 WO 集与 CTR 一致 |

### 5. 设计不合理 / 矛盾（浓缩）

1. **同一列「依赖」既当编译期 hard graph 又当运行期 consumer** → 假环、无法拓扑派发（F-01）。  
2. **D-19「已确认」vs ITEM-20 API 未变** → 决策层与合同层分裂（F-02）。  
3. **Critical path「14 后 31」vs SSOT「14 依赖 31」** → 文档自相矛盾（F-01/F-03）。  
4. **P0 ITEM-31 依赖 P2 ITEM-26** → 优先级边反向（F-23）。  
5. **M-08/R75 需求有、Model Item 合同无** → 验收无法对准字段（F-22）。  
6. **「真子集」与「⊆ 允许相等」并存** → 实现歧义（F-04）。  
7. **ITEM-05→08** 与 L1 Function 无 Agent 目标冲突（F-05）。  

### 6. 遗漏项（相对完整 Agent Runtime 期望）

| 遗漏 | 说明 |
|------|------|
| Progressive skill load API | 上表 R126 |
| Skill secret 声明 | R129 |
| 一等 Clock / Tokenizer | R60/R61 |
| ModelCallOptions 表 | R75/M-08 |
| hardDeps 机读列 | F-01 |
| Prologue Dev Skill 正文 | R135 延后 OK |
| Admin/ContextSource 登记 | F-06 |
| Core 123 与 trace 单源 CI | F-17 |
| 实现与 VENDOR Playwright 登记 | ITEM-31 自述「实现前」 |

### 7. 非问题（避免误报）

- CTR/BEH 交叉引用闭合、WO JSON 完整：说明 **合同 ID 体系健康**。  
- ITEM-14 system Tool **薄包装** + 业务 owner 在 08/09/17/20/29/31：方向正确，问题在 SSOT 依赖列未切片。  
- ITEM-22 不自营市场、CatalogSourcePort：与 R124 一致。  
- R135 未做：符合「开发完成后再做」。  

### 8. 建议优先级（授权后）

1. **F-01 + F-03 + F-23**（依赖列 / M3 切片 / 31↛26 hardDep）— 否则不宜派发实现。  
2. **F-02 + F-14 + F-19**（ITEM-20 对齐 D-19 全包）。  
3. **F-05 + F-04**（Function 依赖、真子集）。  
4. **F-20～F-22**（Clock / Tokenizer / ModelCallOptions）。  
5. **F-06～F-11、F-24**（Admin/WO/30/提交前审计）。  
6. **R135** 仍置后。

### 9. 本轮明确不改

- 未改 Item、SSOT、requirements、architecture、work-orders。  
- 未 resolve 工作区未提交变更。  
- 未声称 F-01～F-18 已关闭；第二轮仅复核并新增 F-19～F-24。

---

## 端到端持续审计（2026-08-08 第三轮 / goal 终态）

| 字段 | 内容 |
|------|------|
| 日期 | 2026-08-08 |
| 触发 | goal：持续检查计划文档直至查不出**未编目**问题；只审计 + 追加本文件 |
| 工作树 | HEAD `bbae61a` + 大量未提交 docs（含 ITEM-31/32）；以当前 worktree 为准 |

### 机器结果摘要

| 检查 | 结果 |
|------|------|
| Item 三文件 | **32/32** |
| CTR / BEH | 376 / 479；dangling **0** |
| WO | **418** JSON；parse **0** 错；均有 `actionId`；`artifactState` 存在（F-08 **关闭**） |
| SSOT 依赖环 unique | **29**（仍 = F-01，非新 bug） |
| 新的未编目 P0/P1 | **无** |

### F-01～F-24 终态矩阵（第三轮）

| ID | sev | status | 一句话证据 |
|----|-----|--------|------------|
| F-01 | P0 | still-open / **needs-write-auth** | SSOT §3 依赖环 29；无 hardDeps 列 |
| F-02 | P0 | still-open / **needs-write-auth** | ITEM-20 无 listIndex/progressive/readResource；D-19 已确认 |
| F-03 | P0 | still-open / **needs-write-auth** | M3 含 14 且 14 依赖 17/20/29/31 |
| F-04 | P1 | still-open / **needs-write-auth** | ITEM-15 plan「真子集」 |
| F-05 | P1 | still-open / **needs-write-auth** | SSOT ITEM-05 依赖仍含 08 |
| F-06 | P1 | still-open / **needs-write-auth** | ITEM-06 matrix 无 context-source |
| F-07 | P1 | still-open / **needs-write-auth** | ACT vs WO 数差（19/21/22/24/29…）；有 actionId 但无数等校验 |
| F-08 | P1 | **closed-with-evidence** | WO schema dispatchable；实例 `artifactState`+`actionId`+`ssotItemStateAtIssue` |
| F-09 | P1 | still-open / **needs-write-auth** | 全 design/deferred；ready 语义未钉 |
| F-10 | P1 | still-open / **needs-write-auth** | §3.1 无 AC-27～29 primary 行 |
| F-11 | P1 | still-open / **needs-write-auth** | ITEM-30 依赖叙述省略 31/32 |
| F-12 | P2 | still-open | PendingInput 别名残余 ~5 文件 |
| F-13 | P2 | superseded | R116–123 已吸收 |
| F-14 | P2 | still-open | 随 F-02 |
| F-15 | P2 | still-open | ITEM-11 依赖 15 |
| F-16 | P2 | still-open | ITEM-24 无分里程碑证据包 |
| F-17 | P2 | partial | core-release-profile.yaml 存在 |
| F-18 | info | informational | 无实现代码 |
| F-19 | P1 | still-open / **needs-write-auth** | 无 requiredSecrets/SETUP_REQUIRED |
| F-20 | P1 | still-open / **needs-write-auth** | 无 ClockPort |
| F-21 | P1 | still-open / **needs-write-auth** | 无 Tokenizer |
| F-22 | P1 | still-open / **needs-write-auth** | M-08 有、ITEM-03 无 ModelCallOptions 面 |
| F-23 | P1 | still-open / **needs-write-auth** | ITEM-31 依赖含 26(P2) |
| F-24 | P2 | informational | 未提交 worktree；ruby WO audit pass |

~~**本轮无新增 F-25+**~~（**已更正**：见下方 F-25；skeptic 指出 AC-29 误挂未编目）。

### plan-review R 缺口终态

| 缺口 | 状态 | 映射 |
|------|------|------|
| R126 progressive | still-open / needs-write-auth | F-02 |
| R129 secrets | still-open / needs-write-auth | F-19 |
| R79 Function↛08 | still-open / needs-write-auth | F-05 |
| R60/R61/R75 横切厚度 | still-open / needs-write-auth | F-20～F-22 |
| hardDeps 列 | still-open / needs-write-auth | F-01 |
| R135 Dev Skill | **deferred-intentional** | 实现后 DX |
| R116–R125、R117–R123 等 | **已吸收进 Item/需求** | 见第二轮 §3.1 |

### 可操作基础判定

| 维度 | 判定 |
|------|------|
| 合同 ID 图 / WO 文件 | **具备**（audit-item-design + audit-work-orders pass） |
| 按 SSOT 依赖列拓扑派发执行 Runtime | **不具备**（F-01 环；需 hardDeps 拆分） |
| D-19 声称 vs ITEM-20 合同 | **不一致**（F-02） |
| M3 最小纵切边界 | **模糊**（F-03） |

### 终态声明（goal 完成语义）

在 **禁止改 SSOT/Item 正文** 的约束下：

1. **查不出新的未编目设计问题**（第三轮 new_uncatalogued = none）。  
2. **结构门通过**（32 三文件、dangling 0、WO parse 0）。  
3. **所有仍开的 P0/P1** 均已编目，且统一归类为 **`needs-write-auth`**（关闭必须改 SSOT/Item，超出本 goal）。  
4. 因此「直至查不出问题」= **无未跟踪缺陷 + 残余项全部分类**；**不是** F 行清零。

关闭残余 F 的下一步（需用户另开授权）：按 F-01→F-03→F-23→F-02/F-19→F-05/F-04→F-20～F-22 改 SSOT/Item。

### 本轮产物

- 未改 Item/SSOT/requirements/architecture/work-orders 正文（仅 plan-review + 上述测试脚本）


---

## F-10 勘误 + F-25（2026-08-08 skeptic 纠偏）

| 字段 | 内容 |
|------|------|
| 触发 | 对抗验证：第三轮 F-10「AC-28/29→ITEM-31 primary」**写错**；与 requirements AC 定义矛盾 |
| 原则 | 只追加本文件；不改 SSOT/Item 正文（closing 仍 **needs-write-auth**） |

### requirements 正本（owner 语义）

| AC | 标题（requirements §验收） | 正确 primary owner |
|----|---------------------------|-------------------|
| **AC-28** | UI-control（browser/desktop 共用 observe/action…） | **ITEM-31** |
| **AC-29** | Composable Core / system Tool（`standard` 预设、strategy slots、不得绕过 Effect/…） | **ITEM-01** |
| AC-27 | 编排控制面（steer/Goal/wait/inject） | 多 Item 集成：至少 ITEM-08/09/17/29；**须在 §3.1 钉 primary**（非 ITEM-31） |

证据：
- `docs/product/requirements.md` AC-28 / AC-29 行（约 1170–1171）
- ITEM-01 `VAL-ITEM-01-009` 显式覆盖 **AC-29**（Composable Core）
- ITEM-31 `VAL-ITEM-31-004` 显式覆盖 **AC-28 only**（非 AC-29）

### 矛盾（P1，此前未正确编目）

| 位置 | 错误陈述 |
|------|----------|
| SSOT ITEM-31 覆盖列 | `AC-28/29` — **把 AC-29 误挂到 UI-control** |
| ITEM-31 plan §2 Composite | `` `AC-28/29` `` — 同上 |
| plan-review 第二/三轮 F-10 建议 | 曾写「AC-28/29→ITEM-31 primary」— **勘误作废** |

SSOT ITEM-01 覆盖列用 `AC-1/2/…/24/29` 斜杠列表**已包含 AC-29**（正确 primary 侧），与 ITEM-31 误列并存 → **双归属假象**。

### F-25

| ID | 严重度 | status | 问题 | 关闭所需（需写授权） |
|----|--------|--------|------|----------------------|
| **F-25** | **P1** | still-open / **needs-write-auth** | **AC-29 误挂 ITEM-31**：SSOT ITEM-31 与 ITEM-31 plan 写 `AC-28/29`；requirements 规定 AC-29=Composable Core→**ITEM-01**，AC-28=UI-control→**ITEM-31**。第三轮 F-10 建议沿误写扩大。 | ① SSOT ITEM-31 覆盖改为仅 **AC-28**；② ITEM-31 plan 同步；③ SSOT §3.1 增行：AC-28→ITEM-31 primary，AC-29→ITEM-01 primary，AC-27→明确 multi-owner/primary；④ 作废「AC-28/29 均归 31」的任何审计建议 |

### F-10 勘误

| 原建议（作废） | 正确建议 |
|----------------|----------|
| AC-28/29 → ITEM-31 primary | **AC-28 → ITEM-31 primary**；**AC-29 → ITEM-01 primary**；AC-27 单独在 §3.1 钉集成 primary（08/09/17/29 分工） |

### 对其它 AC 的快速重扫（本轮）

| AC | SSOT 覆盖侧 | 明显冲突？ |
|----|-------------|------------|
| AC-28 | ITEM-31 only（若去掉 /29） | 误在 /29 连带 |
| AC-29 | ITEM-01（斜杠列表）+ **ITEM-31 误列** | **是 → F-25** |
| AC-27 | ITEM-08 registry；plan 17/29 作 evidence | 集成型，缺 §3.1 行（仍属 F-10 范围，不新开号） |

### 第三轮「无新增 F-25+」更正

第三轮声明 **作废**。本勘误追加 **F-25**。`new_uncatalogued_P0_P1` 在纠偏前不成立；纠偏后该矛盾已编目。

### 终态（更新）

- 结构门仍 PASS；无实现代码改动。
- 开放 P0 仍为 F-01～F-03；开放 P1 **含 F-25**（及 F-04～F-07、F-09～F-11、F-19～F-23）。
- 全部 still-open 设计缺陷仍 **needs-write-auth** 才能关闭。

---

## 2026-08-08 最终问题表（仅 open；关 F 需写授权）

| ID | 级 | 问题 | 建议改法 |
|----|----|------|----------|
| **F-01** | P0 | SSOT「依赖」列混 hard-dep 与 consumer，约 29 条环（14↔31、14↔20、13↔16、07↔18、23↔32…） | 拆 `hardDeps` / `consumes`；14 对 08/17/20/29/31 仅 thin-adapter 边 |
| **F-02** | P0 | D-19 已确认 progressive disclosure，ITEM-20 仍无 `listIndex`/`view`/`readResource` | 回写 ITEM-20 CTR/BEH/ACT/WO |
| **F-03** | P0 | M3 含 14，但 14 依赖 17/20/29/31，纵切边界糊 | M3 只做 broker+七件套；system Tool 闭集进 M5/M8 |
| **F-04** | P1 | ITEM-15 仍写 Hook 权限「真子集」，与 ⊆ 允许相等冲突 | 改为 `⊆`（允许相等） |
| **F-05** | P1 | ITEM-05 仍 hardDep ITEM-08 | hardDeps 改为 03/04/06；共 Session 作 optional |
| **F-06** | P1 | ITEM-06 Admin 矩阵无 `context-source` | 补行或写 N/A owner |
| **F-07** | P1 | 多 Item ACT 数与 WO 数不对齐 | 强制 `actionId` 覆盖校验 |
| **F-09** | P1 | 全是 `design`，与「可派发」/ready 语义不清 | 钉：design+WO 齐=可授权；ready=授权后 |
| **F-10** | P1 | §3.1 缺 AC-27/28/29 primary 行 | 补集成 owner（**AC-28→31，AC-29→01**；勿把 29 挂 31） |
| **F-11** | P1 | ITEM-30 依赖叙述省略 31/32 | 按切片写 consumer evidence 或 N/A |
| **F-12** | P2 | PendingInput/DecisionGate 别名残余 | 场景/旧表收敛为 `Pending` |
| **F-14** | P2 | D-19 checklist 未闭环（随 F-02） | 12/13/20/22 逐条打勾 |
| **F-15** | P2 | ITEM-11 hardDep 15 与 M4 边界 | M4 退出门写清是否含 Hook compact 子集 |
| **F-16** | P2 | ITEM-24 无分里程碑证据包 | M2–M5 各挂最小 trace 切片 |
| **F-17** | P2 | Core 123 profile 与 trace 未必单源 | CI：profile ⊆ requirements Core 集 |
| **F-18** | info | 仍无实现代码 | 开发授权前保持 docs-only |
| **F-19** | P1 | 无 Skill `requiredSecrets` / Host 注入合同 | ITEM-20/22 补 CTR/BEH |
| **F-20** | P1 | 无一等 ClockPort | ITEM-02/kernel 补 Port |
| **F-21** | P1 | 无 Tokenizer/count 合同 | ITEM-11/03 补 |
| **F-22** | P1 | M-08 有、ITEM-03 无 ModelCallOptions 面 | 回写 ITEM-03 字段与 fail-closed |
| **F-23** | P1 | P0 ITEM-31 hardDep 含 P2 ITEM-26 | 26 改为 remote-only consumer |
| **F-24** | info | worktree 大量未提交 | 提交前跑 WO/trace 审计 |
| **F-25** | P1 | **AC-29 误挂 ITEM-31**（SSOT+plan `AC-28/29`）；AC-29 应为 Composable Core→**ITEM-01** | 31 只留 **AC-28**；§3.1：28→31、29→01 |

**优先关序（有写授权时）：** F-01 → F-03 → F-23 → F-02/F-19 → F-25 → F-05/F-04 → F-20～F-22。
**已关闭不列入：** F-08（WO 已有 actionId/artifactState）、F-13（R116–123 已吸收）。

---

## 2026-08-08 authorized `维护者` 设计吸收结果

本节是对上方“最终问题表”的后续处置记录；历史审计快照保留，不再把其中的 `still-open` 当作当前状态。实时交付状态仍只以 `docs/items/ITEM-01-repository-governance/roadmap.md` 为准。

| 结论 | Review IDs | 当前设计处置 |
|---|---|---|
| 接受并关闭 | F-01～F-06、F-09～F-12、F-14～F-16、F-19～F-23、F-25 | 已回写 Architecture、SSOT 与对应 Item Plan/Contract/Behavior；新增 ClockPort、TokenizerPort、ModelCallOptions、Skill progressive disclosure、requiredSecrets/Host-only injection，并修正 hard/staged DAG、milestone slice、AC owner 与 migration evidence。 |
| 以现有机器证据关闭 | F-07、F-17 | Action→Work Order 允许合法 1:N split，以 `actionId` exact-set/priority/target/contract proof 检查闭合，不要求文件数相等；Core profile 已由 compiler 检查为 requirements P0 exact subset，并固定 digest。 |
| 维持已关闭 | F-08、F-13 | 无需重复设计。 |
| 信息项，不转成设计缺陷 | F-18、F-24 | 当前仍为 docs-only 且工作树未提交；不影响方案固定点，进入开发或提交前继续执行既有门禁。 |

新增设计由 `ACT-ITEM-02-012`、`ACT-ITEM-11-009`、`ACT-ITEM-20-012/013` 及既有 ITEM-03/13/22 Action 增量承担。此处是历史吸收记录，不再拥有任务状态；是否可开发只看对应 `work-orders/WO-*.md` 页首的设计状态、执行状态和前置关系。

## 2026-08-10 文档与开发流程收敛

- `docs/` 只保留 `product/` 与 `items/` 两类内容。
- 同一 Item 的 Plan、Contract、Behavior、README、Work Orders 和专属迁移资料全部归入自己的目录。
- 一个 Work Order 只对应一份 Markdown 技术任务书；不再维护并行机器任务包或仓库内证据目录。
- 实现者可以是任何 Runtime。开工输入是自包含 WO；验收输入是代码、自动化测试、Git diff 和 CI 结果。
- 当前只有 ITEM-01 全部 WO、ITEM-02 全部 WO、ITEM-03 前五个 WO 完成逐任务设计；其他任务保持 `incomplete`，不得靠实现者猜设计。实时状态仍只看各 Item README、WO 页首与 roadmap。
