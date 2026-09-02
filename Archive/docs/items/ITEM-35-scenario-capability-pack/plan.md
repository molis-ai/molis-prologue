# ITEM-35 Scenario / Capability Pack 实施计划

## 0. 产品诉求（本 Item 存在的原因）

### 0.1 要解决什么问题

使用 Prologue 的 App 需要面向 **不同专业场景**（至少包括但不限于：软件 Coding、科研/文献工作流、数据分析、以及未来 App 自建场景）交付 Agent 能力。

仅靠 **Skill 文案与工具列表** 不够：

- 场景差异往往体现在 **执行底层习惯**：loop 推进方式、Tool 调度节奏、上下文组装与压缩、模型解析、是否强 verification、权限姿态、Memory 召回/写入/提炼策略、主 Agent 档案等；
- 专业场景通常需要 **Character Fleet（角色队/团队）**：多个 Character，**各自搭配不同 Skill Set / Tool / 权限姿态**（例如规划者 vs 执行者 vs 审阅者），而不是单一「万能」角色堆全部 Skill；
- 引擎已有 **Plan 模式**（见下）；场景包应能配置 **场景特定的任务拆分/规划习惯** 与 **专职 planning Character**，而不是所有场景共用同一套拆任务方式；
- App 需要 **可安装、可卸载、可切换、可版本化** 的标准交付物，而不是每个场景在 App 里私写一套 Runtime 拼装；
- 同一 SDK 内核必须保持 **安全硬边界一致**（Effect / Policy / Host / 单写 owner），场景化只能发生在允许的组合层。

### 0.1b Plan 模式（引擎已有，场景包要绑定）

Prologue **已有** Plan 相关能力（非本 Item 新造）：

| 能力 | 需求/机制 | 场景包要配置什么 |
|---|---|---|
| 子任务规划 | **A-07** TaskBoard 拆任务 | 场景默认的 plan ingestion / 拆分策略偏好（挂 `taskboard-plan-ingestion` 等，不复制 Board） |
| Plan-only 模式 | **A-08** `mode=plan`：可调模型，禁止写世界副作用 | `startDefaults.mode` 或场景推荐默认 mode |
| Exit Plan 批准门 | **A-08b** 批准前写文件/命令 Tool=0 | 场景是否默认走 Plan→批准→Build；专职 **planner Character** |
| 系统 Tool | `exit-plan`、`taskboard-ingest-plan` | planner 的 toolAllowlist 可偏规划面；builder 偏执行面 |
| 多角色协作 | **C-07** TaskBoard assignment | Fleet 成员如何被 assign 到 Board 节点（角色槽） |

场景包 **不** 实现第二套 Plan 状态机；只声明「本场景用谁规划、如何拆、默认是否 plan-first」。

### 0.2 期望的用户可见效果（App / 集成方）

1. **一包适配场景**
   安装（或启用）一个符合标准结构的 **场景/能力包** 后，Runtime 在能力 truth 允许的范围内，按该包声明的组合生效：内容贡献 + **Character Fleet** + 策略剖面 + 默认 Run 旋钮 + 权限建议 +（可选）Plan 规划配置等——**不是**仅多了几个 Skill。

2. **Character Fleet + 分角色 Skill Set**
   包内可定义一支角色队（team/fleet）：每个 Character 有独立 Skill Set（及可选 Tool/MCP/Memory/权限收紧）。App 可展示「规划角色 / 编码角色 / 审阅角色」等产品叙事；SDK 只认 exact Character + bindings。

3. **场景化 Plan**
   若场景启用 Plan 路径：可指定 **planningCharacter**（或 fleet 内 `role: planner`）、任务拆分/ingest 策略引用、默认 `mode=plan` 与 Exit Plan 门习惯；Build 阶段切换到执行向 Character，**不**在未批准前产生写副作用（对齐 A-08/A-08b）。

4. **精细化、场景化差异**
   两个包（如 Coding vs 数据分析）在同一任务表面上应能测出 **可证明的行为差异**（Fleet 组成、分角色 Skill、Context 组装、refinement、Memory、loop/调度、Plan 是否默认开启等），且 **不能**测出硬边界被绕过。

5. **标准包结构，服务 App 产品**
   包是 **版本化、可校验、可解释（explain）** 的标准格式。App 可据此设计：场景市场/安装页、多场景并存与切换、Team 可视化、企业托管包——**商店 UI / 运营不在 SDK**。

6. **明确不是什么**
   - 不是第二套 Runtime / 第二套 Policy / 第二套 TaskBoard；
   - 不是「场景包可关掉 hard deny / system-tooling / Effect 单链」；
   - 不是只做 Skill 压缩包（Skill 挂在 **各 Character** 上，且只是包的一部分）；
   - 不是 SDK 内置品牌化 Coding IDE / 科研产品壳；
   - 不是把 Fleet 做成与 Character 平行的第二身份实体（Fleet = 包内编排的 Character 集合 + 角色槽，持久实体仍是 Character）。

### 0.3 成功判据（验收语言，先于实现）

| ID | 判据 |
|---|---|
| S-01 | 存在封闭的 **Scenario Capability Pack** schema，字段覆盖：身份/版本、requires、contributions、executionProfile、**characterFleet（队/角色槽 + 每角色 Skill Set）**、**planConfig（可选）**、promptAssembly、permissions、memory、startDefaults、provenance。 |
| S-02 | `prepare → accept/enable → disable/uninstall` 有界、幂等、可审计；失败 **不**留下「半套场景当成功」。 |
| S-03 | enable 后：委托各域 registry **单写**；本 Item **不**直接写 Skill/Memory entry/Tool broker/TaskBoard 状态机。 |
| S-04 | 切换/卸载包：撤回本包贡献与 Fleet 预置绑定；**已冻结 Run** 不 silent 漂移；新 Run 使用新 resolution receipt。 |
| S-05 | 至少两类官方样例结构同构：`coding`、`research`（数据分析可作为第三样例）；样例须展示 **≥2 Character + 不同 skillSets**（若宣称 multi-role）。 |
| S-06 | 任意包不能关闭 hardline deny、system-tooling、Effect/Policy/Host 单链；fixture 对抗通过。 |
| S-07 | App 仅依赖 public pack facade + 各域 public API 即可完成「装包 → 起 Agent / 起 Plan」；禁止 deep import。 |
| S-08 | **Fleet**：每个 member 可声明独立 `skillRefs`（及可选 tool/mcp/memory/permission 收紧）；同一 Skill 可被多角色引用但不强制共享全套。 |
| S-09 | **Plan**：`planConfig` 可指定 planner 角色/Character、拆分策略引用、默认 plan-first；未批准前写副作用计数仍为 0（消费 A-08/A-08b，不重实现）。 |

### 0.4 与既有决策的关系

| 来源 | 关系 |
|---|---|
| PL-01～05 / ITEM-22 | 内容包与安装生命周期的 **子集/委托面**；本 Item 是 **整场景组合** 的 owner |
| R117 / R-10 Composable Core | 策略槽 **平台** 在 ITEM-01；本 Item 打包 **选用哪组策略**（StrategyBundle / named profile） |
| R51 / D-17 recipe·material | 场景 Prompt 装配是包的一等内容；机制落地归 11/01，本 Item 拥有 **打包与启用绑定** |
| R52 / R54 Coding·Research | 官方 **实例包**，不是唯一场景；格式必须可扩展到数据分析等 |
| R121 Character=Agent | 场景可携带预置执行档案，不新建 AgentType；**Fleet 成员 = Character** |
| C-07 / ITEM-09 | 多 Character Board assignment；包声明角色槽，Board 仍唯一图 owner |
| A-07 / A-08 / A-08b | 子任务规划、Plan-only、Exit Plan 门；包只绑定配置与 planner 角色 |
| R8 / R50 | 未装包 → unavailable；system-tooling 不可被 material 关掉 |
| ITEM-33 / 34 | 可选增强；**可被包引用**，不是包的必要条件 |

---

## 1. Outcome 与 owner

本 Item 交付 **Scenario Capability Pack（场景/能力包）** 的：

- 标准结构与版本化 schema；
- 校验、prepare、enable/disable、explain、list；
- **安装编排**（orchestration）：把包声明 **委托** 到 ITEM-01/22/18/11/19/34/… 的既有 owner；
- 与 Catalog/本地源的 **inert draft → pack prepare** 衔接（不自营市场）；
- Mock/parity 与官方样例 pack 结构（coding/research，可选 data-analysis）。

它 **不** 实现：领域 strategy 算法本体、Skill 运行时、Memory 存储、Policy 求值、App 商店 UI。

## 2. 覆盖与非目标

| 类型 | 内容 |
|---|---|
| Primary requirements | **SCEN-01～SCEN-08**（见 requirements 登记）；消费 PL-01、R-10、D-17、R52/R54 意图 |
| P0 security gate | **SCEN-05**：任何 pack 都不能削弱 hard deny、system-tooling、Effect / Policy / Host 单链；该门不等同于把整个 Item 提升为 P0 |
| P1 feature scope | **SCEN-01～04、SCEN-06～08**：schema、prepare/enable/disable/explain、owner 委托、Character Fleet、Plan 配置、样例、TestKit 与 public composition |
| 非目标 | SDK 场景商店、品牌工作流 UI、每场景分叉 Runtime、包内 eval 可执行代码、绕过 hard deny |

### 2.1 Requirement → owner closure

| Requirement | 本 Item 唯一责任 | Actions / Contract / Behavior |
|---|---|---|
| `SCEN-01` | 标准 schema、codec 与 version | ACT-001；CTR-001；BEH-002/003 |
| `SCEN-02` | prepare / enable / disable / uninstall 编排 | ACT-003/004；CTR-002/003/004；BEH-003/005/007/008 |
| `SCEN-03` | 证明非 Skill 维度的场景差异 | ACT-001/005/006；CTR-001/005/006-SAMPLE；BEH-002/004 |
| `SCEN-04` | 可扩展 `packId` 与 app-defined consumer | ACT-001/006/008；CTR-001/006-SAMPLE/008；BEH-004/015 |
| `SCEN-05` | 不可关闭的 P0 安全地板与对抗回归 | ACT-001/003/004/007；CTR-001/007；BEH-006/014 |
| `SCEN-06` | capability truth、list / explain 与 public-safe projection | ACT-003/005/008；CTR-002/005/008；BEH-001/003/015 |
| `SCEN-07` | Character Fleet 与 per-role Skill Set | ACT-001/002/004/006/007/008；CTR-001/002-P/003/006-SAMPLE/007/008；BEH-011/014/015 |
| `SCEN-08` | 复用 A-07/A-08/A-08b 的 Plan 配置 | ACT-001/002/003/004/006/007/008；CTR-001/002-P/002/003/006-SAMPLE/007/008；BEH-012/013/014/015 |

## 3. 依赖与调用链

| 依赖 | 角色 |
|---|---|
| ITEM-01 | strategy registry 解析、capability truth、composition；本 Item 只提交 requested profile/bundle digests |
| ITEM-06 | ExactRef / CAS 形态（若 pack 自身 durable） |
| ITEM-12 | permissionDiff 求交；本 Item 不自判 allow |
| ITEM-22 | Plugin 内容安装/复用 contribution 段 |
| ITEM-18 | Character Fleet 成员 register/bind；每角色 Skill/Tool 绑定（staged） |
| ITEM-09 | TaskBoard assignment 消费 Fleet 角色槽；plan ingest 策略引用（staged） |
| ITEM-11 | recipe/material 生效（staged） |
| ITEM-20/15/14/21 | 经 22 或直接 contribution 的最终 owner |
| ITEM-19/34 | memory / refine policy refs（staged） |
| ITEM-07 | Start 默认旋钮只影响 **新** resolution |

```text
App: install/enable ScenarioPack
  → ITEM-35 validate manifest + requirement truth (modules/Host)
  → prepare intent (fingerprints, permissionDiff, contribution plan)
  → accept/enable orchestration:
       → ITEM-01 resolve strategy profile / record StrategyResolutionReceipt inputs
       → ITEM-22 (or domain use-cases) attach skills/hooks/mcp/tools
       → ITEM-18 Character Fleet members + per-role skill/tool bindings
       → ITEM-11 optional recipe/material activation refs
       → ITEM-19/34 optional policy refs
       → planConfig 校验（planner 必须 ∈ fleet；策略 ref 可解析）
  → PackSnapshot enabled + explain()（含 fleet 与 plan 摘要）
App:
  - agent.start({ characterRef: primary | planner | builder, mode: plan|build, … })
  - TaskBoard assignment 使用 fleet 角色槽
  → 既有 07/08/09/… 路径；无第二 loop / 第二 Board
```

## 4. 原子 Actions

| Action | 交付 | 边界 |
|---|---|---|
| `ACT-ITEM-35-001` | domain：pack identity、sections、requirement、fingerprint codecs | 纯逻辑 |
| `ACT-ITEM-35-002` | ports：source read、delegate 到 01/22/18/… 的窄编排 port | 无 raw registry |
| `ACT-ITEM-35-003` | validate + prepareInstall（零副作用或仅 staging） | inspect 零执行 |
| `ACT-ITEM-35-004` | accept/enable 编排 + disable/uninstall | 部分失败 → disabled/reconcile，不伪 enabled |
| `ACT-ITEM-35-005` | explain / effective resolution 投影（安全摘要） | 无 secret/正文 |
| `ACT-ITEM-35-006` | 官方样例 pack（coding/research）结构 + 可选 data-analysis | 无品牌 UI |
| `ACT-ITEM-35-007` | TestKit、parity、对抗（hard boundary、半安装） | Mock 不伪造 Host |
| `ACT-ITEM-35-008` | public `@prologue/sdk/scenario-pack`、`runtime.scenarioPacks` 与 composition | export / API report 经 ITEM-01 owner cut |

## 5. Fixtures / Validation（纲要）

| ID | 证明 |
|---|---|
| FX-001 | 最小合法 pack roundtrip |
| FX-002 | coding vs research 结构同构、字段差分可解释 |
| FX-003 | 缺 module/Host → unavailable，零 enable |
| FX-004 | 半安装 crash → 非 enabled |
| FX-005 | 试图关 system-tooling / hard deny → fail closed |
| FX-006 | disable 后新 Run 无包贡献；旧 frozen Run 不漂移 |
| FX-007 | TestKit 与 production 共用 validator / reducer；脚本化故障、CAS、crash cut 与 hard-boundary mutants 全部 fail closed |
| FX-008 | 只经 public subpath 的 packed clean consumer 完成 inspect/list 与一条安装路径；无 deep import，未装配时返回 typed unavailable |

VAL：domain / install / explain / adversarial / tsc / package（细节在 WO ready 时钉死 argv）。

## 6. 退出门

- §0.3 S-01～S-09 均有 CTR/BEH + 测试或明确 deferred 标记。
- 文档与 API 叙事统一为：**场景包 = 标准组合安装物**，Skill 只是其中一节。
- ITEM-22 仍可单独安装「纯内容插件」；ITEM-35 是 **场景级** 组合，可内嵌或引用 22 贡献。
- 不阻塞 Core 安全内核；本 Item 默认 **P1 场景产品能力 / 可与 M6+ 并行设计**，其中 SCEN-05 是不可延期、不可降级的 P0 安全验收门。

## 7. 里程碑建议

| Slice | 内容 |
|---|---|
| SCEN-M1 | 诉求冻结 + schema + prepare/explain（零或最小委托） |
| SCEN-M2 | enable 委托 22 + capability/profile 绑定 01 |
| SCEN-M3 | Character / recipe / memory 段 + coding/research 样例 |
| SCEN-M4 | 数据分析样例或 App 扩展指南；Catalog 衔接 |
