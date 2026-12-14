# Prologue 产品需求

> 状态：总纲与分册已按横纵向正交集合写完功能
> 本文和 `requirements/` 一起构成产品需求。不定义排期、目录骨架或完成进度。

## 1. 怎么读

先读本文，知道产品是什么、层怎么分、文件各管什么。再按需要打开分册。

- 当前做哪一项、按什么顺序、做到哪了，只看 [`../slices/requirement-order.md`](../slices/requirement-order.md)。那是全量需求的标准执行顺序和唯一开发队列。
- 每一项算不算做完，只看该项分册自己的「怎样才算这块可用」。队列不复述完成门。
- 产品最终结果、端到端验证里程碑和工程边界看根目录 `GOAL.md`。
- 调用链和安全边界看 [`architecture.md`](./architecture.md)，全仓文档路由看 [`../SSOT-MATRIX.md`](../SSOT-MATRIX.md)。眼前这一刀看 `docs/slices/` 里标记为 active 的切片。
- 向谁学了什么、不学什么，看 [`requirements/programs/reference-matrix.md`](./requirements/programs/reference-matrix.md)；那份矩阵不是第二份功能清单。

分册约定见 [`requirements/README.md`](./requirements/README.md)。

## 2. 产品是什么

Prologue 是可嵌入 App 的无 UI AI Client / Agent Runtime SDK。

它负责 AI 怎样安全、可靠、可观察地执行：模型调用、会话、有限函数、Agent、工具、副作用、审批、本机能力和结果回执。消费 App 负责用户在做什么、界面如何呈现、产品对象如何组织。

App 用少量公开入口即可：创建 Runtime，打开 Session，发起一次模型或 Agent 执行，订阅有界事件，处理需要人决定的状态，拿到结果、错误或回执。App 不必理解 Provider 原始协议、本机命令或内部存储。

## 3. 谁用、四种用法

给桌面或本地优先的 AI App 开发者用。他们要模型、Agent、文件或命令能力，但不想把密钥和系统权限交给前端 JavaScript；他们要自己的产品，不要一个固定聊天壳。

用法从薄到厚，每一级都可以单独成为完整产品：

1. 只安全地调模型。
2. 跑一个有输入输出校验的有限 AI 函数。
3. 加上大图、长文或有界工具 / Skill / MCP，仍不是开放 Agent。
4. 开放 Agent：读改本地项目、等人批准、跑检查命令、多步编排。

## 4. 分层

```text
纵向场景        只组合，不拥有横向语义
    ↑
工作引擎        Function / Agent / 编排
    ↑
通用模块        Tool、Memory、Character、文件命令…
    ↑
运行内核        Runtime、Session、Model、副作用链、上下文、大结果
    ↑
Host            密钥、网络、文件、命令、存储、沙箱（电脑上的真值）
```

消费 App 的界面、Project、Prompt 不属于 Prologue。总纲只规定交接：App 拥有产品对象和展示，Prologue 拥有执行事实，Host 拥有本机真值。

## 5. 正交规则

- 一条功能只写在一份分册里。
- 引用可以，复述不行。
- 通用能力进横向；只有某一类场景才有的约束进纵向。
- 密钥不进 JavaScript。外部副作用走同一条准备、策略或审批、执行、回执链。结果不确定时不自动重放。
- 一个事实只有一个写的人。未装配的能力要明确说不可用，不许假装已执行。

同名能力也要拆开。例如「缓存」至少有四种，不是同一个 Memory：

| 功能 | 写在 |
|---|---|
| Memory 热缓存 / 召回工作集 | Memory 模块 |
| 模型 Prompt cache | Model |
| 压缩后的上下文摘要 | Context |
| 大结果分块 | Resource |

## 6. 文档地图

### 层

- [Host 层](./requirements/layers/host.md)
- [运行内核层](./requirements/layers/kernel.md)
- [工作引擎层](./requirements/layers/engines.md)
- [通用模块层](./requirements/layers/modules.md)
- [纵向场景层](./requirements/layers/scenarios.md)

### 运行内核

- [Runtime](./requirements/kernel/runtime.md)
- [Session](./requirements/kernel/session.md)（逻辑说明见该父分册地图）
- [Model](./requirements/kernel/model.md)
- [副作用与策略](./requirements/kernel/effect-policy.md)
- [Context](./requirements/kernel/context.md)（逻辑说明见该父分册地图）
- [Resource](./requirements/kernel/resource.md)

### 工作引擎

- [Function](./requirements/engines/function.md)
- [Agent](./requirements/engines/agent.md)
- [编排](./requirements/engines/orchestration.md)

以上父分册是地图；不可再分功能在各自目录的逻辑说明里。

### 通用模块

- [Host](./requirements/modules/host.md)
- [工作区](./requirements/modules/workspace.md)
- [Tool](./requirements/modules/tool.md)
- [Skill](./requirements/modules/skill.md)
- [MCP](./requirements/modules/mcp.md)
- [Hooks](./requirements/modules/hooks.md)
- [Plugin](./requirements/modules/plugin.md)
- [Character](./requirements/modules/character.md)
- [Memory](./requirements/modules/memory.md)
- [Artifact](./requirements/modules/artifact.md)
- [资料源](./requirements/modules/source.md)
- [AppData](./requirements/modules/app-data.md)
- [跨 Session 投递](./requirements/modules/delivery.md)
- [DataSource](./requirements/modules/data-source.md)
- [浏览器与桌面控制](./requirements/modules/ui-control.md)
- [可观察性](./requirements/modules/observability.md)
- [场景包机制](./requirements/modules/scenario-pack.md)

以上父分册是地图；不可再分功能在各自目录的逻辑说明里。

### 纵向场景

- [只调模型](./requirements/scenarios/model-call.md)
- [有限函数](./requirements/scenarios/typed-function.md)
- [多模态大内容](./requirements/scenarios/multimodal.md)
- [有界工作流](./requirements/scenarios/bounded-workflow.md)
- [编码 Agent](./requirements/scenarios/coding-agent.md)
- [工作台](./requirements/scenarios/workstation.md)
- [数据工作台](./requirements/scenarios/data-workbench.md)
- [研究](./requirements/scenarios/research.md)
- [无界面 / 后台](./requirements/scenarios/headless.md)

### 程序

- [扩展缝总表](./requirements/programs/extension-seams.md)
- [迁移约束](./requirements/programs/migration.md)
- [迁移台账](./requirements/programs/migration-ledger.md)
- [参考实现与需求矩阵](./requirements/programs/reference-matrix.md)

## 7. 目标

- 可装配的无 UI 引擎，给独立 App 嵌入。能力真相可被查询：外面的 App 或以后的分发层能问「这个 Runtime 能干什么」，按需装配，而不是把整个世界一次塞进去。
- 密钥、副作用和恢复语义可承诺。
- 覆盖主流 Agent Runtime 的引擎能力，不复制各家产品壳。
- 不依赖 Adeptify 运行时；旧消费者按纵切迁过来后，旧调用链可以删掉。
- 新 App 能从有限函数开始，按需加到 Agent，不必一开始装配整个世界。不装 Agent 时，有限函数仍是完整产品。

## 8. 非目标

- 不提供产品 UI、资料库页面、IM 壳、运营后台。
- 不把 AI 做成一个固定 Chat 组件。
- 不提供万能 `invoke`、全局服务定位，也不为每个函数抽一层接口。
- 不让 JavaScript 持有密钥或代替 Host 做权限判定。
- 不保证模型侧绝对只执行一次；提供幂等和对账，不确定时不自动重放。
- 不内置某一种产品人格或工作流。
- 第一版不做移动端 Runtime、多人协同、云沙箱产品、通用工作流 DSL、实时音视频或语音通话通道。
- 不做 Tab 补全、行内编辑器内核、PR 机器人即服务。
- 不做商店、账号、计费、上架排名或「AI 应用分发平台」本身。那是公司更外一层的产品；本 SDK 只做可被那些层接住的引擎。
- 不按文件数、测试数或旧工单数衡量产品是否完成。
- 不把需求编号对代码的追踪账、工单证据链、源码清单、里程碑施工图当成产品功能。旧实现路径里这些东西已经做过；新产品需求不恢复它们。
- 多人协同、跨人授权、云沙箱产品、通用工作流图 DSL、移动端 Runtime 仍后置，不是当前引擎主链。

## 9. 什么叫可用

一个能力只有同时满足这些，才能称为可用：

1. 有公开入口，有真实消费者用它。
2. 公开入口写清输入、输出、错误、测试替身、给谁用、版本。少一项不能声称可用。
3. 正常、拒绝、失败、取消说得清。
4. 涉及本机或网络时，走真实 Host，不能只用 Mock 充当完成证据。
5. 未装配时明确不可用，外部副作用为零。

长期能力写在分册里，不代表已经做完，也不代表现役代码里此刻该有对应目录。现役树只反映做过的开发。

哪一项该现在做，只看 `docs/slices/requirement-order.md` 的顺序；不要按分册目录结构或名字对称自己铺开。分册里标 `应有`、`以后` 的条目不属于任何一项的完成门。
