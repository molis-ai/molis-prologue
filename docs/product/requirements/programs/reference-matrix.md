# 参考实现与需求矩阵

> 集合：程序（不是产品场景）
> 本文不是第二份功能清单。功能只写在各主人分册。本文只回答：向谁学了什么、明确不学什么、学到的东西写在哪一份分册。

## 文档身份

- 拥有：参考仓的检出位置、许可边界、学 / 不学、以及「学到的语义」到唯一主人分册的映射。
- 不拥有：任何产品功能的状态机、公开入口形状、排期。
- 被谁使用：写分册时对照；开发时不得把参考仓当运行时依赖。

## 这是什么

旧版需求里有一张业界对标表。新产品需求不再用编号账本，但「向谁学引擎语义」仍要有一份可核对的矩阵。

例如：Codex 把沙箱和审批分成两轴。这件事学进来之后，只写进 [副作用与策略](../kernel/effect-policy.md) 和 [Host](../modules/host.md)，不在 Agent、Tool、场景里再写一套。

## 采用规则

1. 参考仓只用来理解行为和失败语义。公开约定由现役分册和 `architecture.md` 决定。
2. 禁止把任一参考仓做成 npm / git / path 运行时依赖。CI 必须在这些仓库不存在时通过。
3. MIT / Apache-2.0 若将来要拷具体文件，必须先登记来源、commit、许可和改造点。本矩阵不是复制授权清单。
4. CodePilot 无论技术相似度如何，都只作净室行为参考：不拷源码、测试夹具、接口形状或可识别实现。
5. Claude Code 官方仓主要是文档、插件示例和变更说明，不是完整引擎源码。学权限、钩子、计划门、检查点边界，不 vendor-in。
6. Maka 口头的「Runtime Host」对应 Prologue 的 **Runtime 权威**，不是 Prologue 的 Host。Host 仍是密钥、网络、文件、进程和沙箱落地。
7. 市场产品只借鉴引擎能力，不复制 UI、品牌工作流、IM 壳或专有云。
8. 本轮沙箱检出是当前 HEAD 的浅克隆，用来核对行为；旧文档里的冻结 commit 只作历史对照，不覆盖本表路径。

## 本轮检出

沙箱根目录：`prologue/.checkpoint-tmp/ref-checkout/`（已被忽略，不进版本库）。

| 参考 | 读法 | 路径 | 本轮 commit | 许可 |
|---|---|---|---|---|
| Pi v2 | 本地冻结仓 | `/Users/yijunwang/code/reference/pi` | `5cd93f6` | MIT |
| qm | 本地仓 | `/Users/yijunwang/code/reference/qm` | `568252b`（旧文档曾冻 `7f2c916`） | MIT |
| CodePilot | 净室，不读实现 | `/Users/yijunwang/reference/CodePilot` | `73a7f880` | BUSL-1.1，2029-03-16 后转 Apache-2.0 |
| Apache Maka | 沙箱浅克隆 | `ref-checkout/maka` | `6c632b1`（旧文档曾冻 `8801edc`） | Apache-2.0，Incubating，含 NOTICE/DISCLAIMER |
| OpenAI Codex | 沙箱浅克隆 | `ref-checkout/codex` | `eb10d91` | Apache-2.0 |
| OpenCode | 沙箱浅克隆 | `ref-checkout/opencode` | `69c172e` | MIT |
| Claude Code | 沙箱浅克隆（文档/示例） | `ref-checkout/claude-code` | `aef74af` | Anthropic 商业条款；**不拷源码** |
| OpenAI Agents JS | 沙箱浅克隆 | `ref-checkout/openai-agents-js` | `8e862b3` | MIT |
| Vercel AI SDK | 沙箱浅克隆 | `ref-checkout/vercel-ai` | `8a09c78` | Apache-2.0 |
| LangGraph JS | 沙箱浅克隆 | `ref-checkout/langgraphjs` | `dd287b4` | MIT |
| Mastra | 沙箱浅克隆 | `ref-checkout/mastra` | `f4af10ca` | 主体 Apache-2.0；`ee/` 另有许可，不读不拷 |
| OpenClaw | 沙箱浅克隆 | `ref-checkout/openclaw` | `b517dc77` | MIT |
| Apodex | 本地检出（两仓：harness 与 frontier agent） | `/Users/yijunwang/reference/apodex-agent-harness`、`…/apodex-frontier-agent` | `7cc9e3b` / `1233828` | Apache-2.0 |
| Cline | 本地检出 | `/Users/yijunwang/reference/cline` | `5de79a7` | Apache-2.0 |
| Cherry Studio | 本地检出 | `/Users/yijunwang/reference/cherry-studio` | `bfa8ba8` | GPL；**只读行为，不拷源码** |
| DeerFlow | 本地检出 | `/Users/yijunwang/reference/deer-flow` | `83cb676` | MIT |
| Hermes Agent | 本轮浅克隆未完成 | 官方文档 + 旧市场快照 | — | 仓库声明 MIT；本轮无完整源码审计 |
| Grok Build / Cursor | 无开源引擎可拉 | 产品文档级 | — | 只学引擎语义，不拷产品壳 |

## 按参考系

每一家只记「会改变 Prologue 分册的行为」。产品壳一律不学。

### Pi v2

**学**

| 行为 | 主人 |
|---|---|
| `agentLoop` 开新用户消息，`agentLoopContinue` 从已有工具结果续跑，不必塞假用户消息 | [Agent](../engines/agent.md) |
| 会话是可分叉的树，崩溃后续跑；即将执行先入账，再真正调用 | [Session](../kernel/session.md) / [Run 与事件](../kernel/session/run.md) |
| 压缩只换模型看见的前缀，全量历史留下；切分支另做摘要 | [Context](../kernel/context.md) |
| 编码七件套 + 同文件写入串行 + 工具输出截断 | [Tool](../modules/tool.md) / [工作区](../modules/workspace.md) |
| Skill 先目录后正文；发现遵守忽略规则 | [Skill](../modules/skill.md) |
| 进程内动态工具只许加法 | [Plugin](../modules/plugin.md) |
| 类型化遥测与测试接缝 | [可观察性](../modules/observability.md) |

**不学**

- 把项目信任当成沙箱。Pi 自己写明没有内置文件系统/网络隔离。
- 默认无审批的命令。
- TUI / CLI 产品壳、把会话上传到公开 gist、远程 CBOR 服务。

### Apache Maka

**学**

| 行为 | 主人 |
|---|---|
| 桌面、终端、评测都回到同一个执行权威 | [Runtime](../kernel/runtime.md) |
| 事件账是真值；界面、压缩、恢复都是投影 | [Session](../kernel/session.md) / [Run 与事件](../kernel/session/run.md) |
| 恢复不是重试；证明不了就停住对账，接着跑开新 Run | [Run 与事件](../kernel/session/run.md) |
| 子工作是调度，复用同一循环和账本，不是第二套 Runtime | [编排](../engines/orchestration.md) / [子 Agent](../engines/orchestration/subagent.md) |
| 权限模式编译成沙箱档位；真正挡住的是 OS 沙箱 | [副作用与策略](../kernel/effect-policy.md) + [Host](../modules/host.md) |
| 密钥在渲染进程不可读 | [Host](../modules/host.md) |

**不学**

- 把 Maka「Runtime Host」当成 Prologue Host。
- Electron 壳、评测实验内核、明文凭证文件当权威、默认自动 resume 再打模型。
- 多客户端写同一份状态根、IM Bot、桌面宠物。

### Codex

**学**

| 行为 | 主人 |
|---|---|
| 沙箱三档与审批档位正交：碰得到什么 ≠ 要不要问人 | [副作用与策略](../kernel/effect-policy.md) |
| 只读 / 工作区内可写时网络默认关 | [副作用与策略](../kernel/effect-policy.md) + [Host](../modules/host.md) |
| 工作区内可写仍锁危险元数据（如钩子目录） | [工作区](../modules/workspace.md) |
| 「几乎不问」叠在非危险全开上要失败 | [副作用与策略](../kernel/effect-policy.md) |
| 未信任项目不加载项目指令；指令按家目录 / 仓库根到工作目录分层 | [Context](../kernel/context.md) |
| MCP 的 elicitation 走同一审批面 | [MCP](../modules/mcp.md) |
| 子 Agent 分叉历史：不继承 / 最近若干轮 / 全部已提交 | [子 Agent](../engines/orchestration/subagent.md) |
| 生成的图片**不留在对话历史里** | [出图](../kernel/model/image.md) |
| 云任务只留接口 | [编排](../engines/orchestration.md)（后置） |
| **界面控制按「对谁动手」授权**：桌面按应用身份（bundle id / AUMID），浏览器按 origin | [浏览器与桌面控制](../modules/ui-control.md) + [副作用与策略](../kernel/effect-policy.md) |
| **Windows 一支按签名主体加产品名，不按 exe 路径** | [浏览器与桌面控制](../modules/ui-control.md) |
| 看得见一页 ≠ 能往上传文件：传输和访问是分开的轴 | [浏览器与桌面控制](../modules/ui-control.md) |
| 「以后都准」有类型的寿命，且能被上层整个关掉 | [副作用与策略](../kernel/effect-policy.md) |

**不学**

- 把危险全开当默认。
- 企业托管规则产品、强制 Git 仓库、云虚拟机产品、TUI/IDE 壳。
- **原始 CDP 那个逃生口**（他们的 `full_cdp_access`）。我们这一册的立场是「动作是有类型的，不是一段脚本」——留一个能跑任意页面脚本的口，上面那一整套有类型动作就都只是建议。

### Claude Code

**学**

| 行为 | 主人 |
|---|---|
| 权限是规则不是一个开关；组织 / 用户 / 项目分层；拒绝优先 | [副作用与策略](../kernel/effect-policy.md) |
| 模式改变默认问不问，不能关掉拒绝 | [副作用与策略](../kernel/effect-policy.md) |
| 离开计划必须走专用出口；批准计划 ≠ 批准每一笔写入 | [Agent](../engines/agent.md) + [任务图](../engines/orchestration/taskboard.md) |
| 钩子到点必响；调用前可挡住或改写；改写后旧批准作废 | [Hooks](../modules/hooks.md) |
| 钩子的允许盖不过规则拒绝；钩子的询问不能把拒绝降成询问 | [Hooks](../modules/hooks.md) |
| 子 Agent 独立上下文，权限只能更窄；只回摘要 | [子 Agent](../engines/orchestration/subagent.md) |
| 回滚只覆盖自己跟踪过的常规文件；命令、子 Agent、外部写入、符号链接身份不在内 | [检查点与回滚](../modules/workspace/checkpoint.md) |
| Skill 三级披露；Plugin 是声明包，无独立执行权 | [Skill](../modules/skill.md) / [Plugin](../modules/plugin.md) |

**不学**

- 把「几乎不问」当默认。
- 企业强制托管市场、用再问模型的钩子当审批门。
- 为省缓存去复制整段父上下文；Teammate / Swarm / 后台梦境等产品附加面。

### OpenCode

**学**

| 行为 | 主人 |
|---|---|
| 计划 / 建造是权限角色，不是两个产品 | [Agent](../engines/agent.md) |
| 配置里的拒绝不能被「以后都准」盖掉；无规则默认询问 | [副作用与策略](../kernel/effect-policy.md) |
| 多 Session 并行；同一 Session 内转向并入下一安全边界，排队等空闲再取 | [Agent](../engines/agent.md) / [Session](../kernel/session.md) |
| 切模型后，旧推理元数据不得当新协议原生续跑 | [Model](../kernel/model.md) |
| Skill 正文只经已授权入口进入 | [Skill](../modules/skill.md) / [Context](../kernel/context.md) |
| 脱敏导出是引擎能力，公开分享默认关 | [Session](../kernel/session.md) |

**不学（硬约束）**

- 「权限提示 = 安全」。官方写明没有沙箱，bash 以宿主用户跑。
- 默认 `*` 允许、计划态只禁编辑却放行 shell。
- 默认公开分享。

### qm

**学**

| 行为 | 主人 |
|---|---|
| 严格 / 自动 / 危险只是沙箱×审批×规则的展开 | [副作用与策略](../kernel/effect-policy.md) |
| 危险命令在所有姿态下都硬拒绝，危险档也不能关 | [副作用与策略](../kernel/effect-policy.md) |
| 组织地板只能加严 | [副作用与策略](../kernel/effect-policy.md) |
| Agent 不能自己批准「以后我可以做什么」 | [副作用与策略](../kernel/effect-policy.md) |
| 外来内容当数据；分类失败不能当批准 | [Context](../kernel/context.md) |
| Skill 包从 git 拉：固定提交、无嵌入凭据、冲突失败 | [Skill](../modules/skill.md) |
| 定时和后台走队列，到点仍过原门；无人时不得把「要批准」当成自动过 | [编排](../engines/orchestration.md) |
| 可换循环（`agent-loop` 槽），核心门不能换 | [Agent](../engines/agent.md) |
| 可选的本机个人范围 | [Runtime](../kernel/runtime.md) |

**不学**

- 频道 / 团队 / 组织多人协同、跨人授权、Slack/Web/Admin。
- 用分类器当授权，用命令文本扫描冒充隔离。
- Postgres 多租户全套。

### OpenAI Agents JS

**学**

| 行为 | 主人 |
|---|---|
| Agent 是配方，Runner 才执行；等人是暂停不是失败 | [Agent](../engines/agent.md) / [副作用与策略](../kernel/effect-policy.md) |
| 暂停状态可搬走，恢复必须对上精确版本的配方和工具 | [Session](../kernel/session.md) / [副作用与策略](../kernel/effect-policy.md) |
| 同一次 Run 里换执行者，权限只能更窄 | [子 Agent](../engines/orchestration/subagent.md) |
| 入口 / 出口检查不能撤销已经发生的外部动作 | [Hooks](../modules/hooks.md) / [副作用与策略](../kernel/effect-policy.md) |
| 追踪只读，快照不带密钥 | [可观察性](../modules/observability.md) |

**不学**

- 聊天壳、语音 Realtime、托管沙箱当内核。
- 交接回调里直接改世界。
- 「本轮以后都准」变成跨重启的永久通行证。

### Vercel AI SDK

**学**

| 行为 | 主人 |
|---|---|
| Provider 登记、类型化工具形状、流式事件、中间件包模型 | [Model](../kernel/model.md) / [Tool](../modules/tool.md) |
| **出图是和语言模型平级的另一种 adapter**，不是它的一种；生成 / 改图 / 局部重绘同一个口；张数上限由 provider 声明；结果不做无谓转换 | [出图](../kernel/model/image.md) |
| MCP 客户端发现工具 / 资源 / 提示 | [MCP](../modules/mcp.md) |

**不学（硬约束）**

- `execute` 回调不是安全边界。有回调只说明谁去干活，不说明允不允许干。
- React 聊天组件、生成式 UI、把密钥放进工具上下文再流进遥测。

### LangGraph JS

**学**

| 行为 | 主人 |
|---|---|
| 一条可恢复的执行线；打断可无限等；回放已执行步，不重跑 | [Session](../kernel/session.md) / [Run 与事件](../kernel/session/run.md) |
| 人可以改即将执行的参数，改完旧批准作废 | [副作用与策略](../kernel/effect-policy.md) |
| 分叉是新检查点，旧线保留 | [Session](../kernel/session.md) / [工作区](../modules/workspace.md) |

**不学**

- 通用图 DSL。产品流留在 App。
- 回放时把未登记、结果未知的副作用再执行一遍。

### Mastra

**学**

| 行为 | 主人 |
|---|---|
| 有类型的暂停 / 继续；快照含暂停点和已完成步 | [Function](../engines/function.md) / [Session](../kernel/session.md) |
| 大正文用引用，不塞进快照 | [Resource](../kernel/resource.md) |
| 定义变了，时间旅行先失败 | [Function](../engines/function.md) / [Session](../kernel/session.md) |

**不学**

- Studio、IM、云沙箱桌面、把产品工作流状态机放进 SDK。
- `ee/` 许可区。快照里塞可执行回调。

### OpenClaw

**学**

| 行为 | 主人 |
|---|---|
| 通道与内核解耦：IM 只投递，不拥有 Session | [跨 Session 投递](../modules/delivery.md)；通道产品归 App |
| 插件扩展声明，无独立执行权 | [Plugin](../modules/plugin.md) |
| 跨会话记忆，注入仍是资料 | [Memory](../modules/memory.md) |
| 完成后通知 App，不绑某个聊天软件 | [Agent](../engines/agent.md) |
| 外来消息默认不可信，要配对 / 批准 | [Context](../kernel/context.md) / [副作用与策略](../kernel/effect-policy.md) |

**不学**

- Gateway + 多 IM 壳整包、ClawHub 商店运营、团队共享网关产品。
- 主会话默认在宿主机跑工具（他们自己也说先读安全指南）。

### Hermes Agent（文档级）

**学**

| 行为 | 主人 |
|---|---|
| Skill 渐进披露；清单只声明哪类密钥 | [Skill](../modules/skill.md) |
| 硬拒绝在所有姿态下生效 | [副作用与策略](../kernel/effect-policy.md) |

**不学**

- 容器后端跳过危险命令。换执行环境仍走同一条门。
- 自营 Skills Hub、默认让 Agent 任意改 Skill、YOLO 产品开关。

### Apodex / Cline / Cherry Studio / DeerFlow（本轮只作证据源，未做学 / 不学）

这四家在 [`docs/function-reivew`](../../../function-reivew/) 里当过对照证据，但**一直没进这张矩阵**——表上十四家，磁盘上二十三个检出，而 `function-reivew/README.md` 自报用了十七家。差的就是这几个。

**先把它们记上，而不是先编几条「学」出来。** 这张表的契约是「每一条『学』都能指到唯一主人分册」；没读过就往上写，等于把这张表变成愿望清单，而那正是它要挡的东西。本轮为 Computer Use 查过一遍：这四家都**没有**可学的界面控制实现（Apodex 那两仓里 `screenshot` 只出现在读 PDF 和 TUI 演示里），所以 Computer Use 这一段的唯一参考系是 Codex。

各自该学什么，等真正读它们的那一刀再补——补的时候连同「不学」一起写，并指到唯一主人。

### CodePilot（净室）

只复述可独立验证的行为，不写他们的接口名。

| 行为 | 主人 |
|---|---|
| 请求的能力 vs 实际具备的能力都进回执；缺了就失败，不静默回落 | [Runtime](../kernel/runtime.md) |
| 不认识的事件保留元数据并发 unknown，不丢弃、不当成功 | [Run 与事件](../kernel/session/run.md) |
| 适配器会话不透明；App 拿不到对方原始句柄 | [Session](../kernel/session.md) / [Model](../kernel/model.md) |
| 每一笔动作能回答谁批的、哪条规则、哪份 Host 能力 | [副作用与策略](../kernel/effect-policy.md) / [可观察性](../modules/observability.md) |
| 握手时摊开有 / 无 / 不可用；JavaScript 不能自己宣布已隔离 | [Host](../modules/host.md) |

**不学**

- 仅内存检查点、重启即失效的批准秘密、产品 UI。

### Grok Build / Cursor（文档级）

| 行为 | 主人 | 不学 |
|---|---|---|
| 多 Agent / 长任务图、熔断 | [编排](../engines/orchestration.md) | 产品工作流 UI |
| Ask / Debug 更窄剖面 | [Agent](../engines/agent.md) | IDE、Tab 补全、行内编辑 |
| 嵌套目录规则 + glob | [Context](../kernel/context.md) | 编辑器规则产品 |
| 统一补丁预览再应用 | [工作区](../modules/workspace.md) | 云 VM Agent、PR Bot 即服务 |
| 生成的图**只把引用回给模型**，不回字节 | [出图](../kernel/model/image.md) | 「关掉就整个不登记工具」——我们照实报不可用 |
| 本地后台队列 | [编排](../engines/orchestration.md) | 云 worker 产品 |

## 按分册反向索引

写某一份分册时，先看这里再去参考仓，避免把别人的功能抄进自己的文件。

| 分册 | 主要学到的行为 |
|---|---|
| Runtime | 单一执行权威；请求 vs 实际能力回执；个人范围；启动不重放副作用；测试可重复随机；关闭后不再派出 |
| Session / Run | 事件账是真值；未知事件；恢复≠重试；可搬走的暂停快照；多 Session；脱敏导出 |
| Model | 协议显式选择；流式/取消；换模型后旧推理元数据失效；中间件不代替权限 |
| 副作用与策略 | 沙箱×审批正交；网络默认关；硬拒绝不可关；deny 压过 always；计划态禁命令；询问≠隔离 |
| Context | 压缩是投影；未信任不加载项目指令；外来内容不可信；技能正文不整包灌入 |
| Resource | 大正文只进引用；快照不塞字节 |
| Function | 有类型暂停/回放；定义变了时间旅行失败 |
| Agent | 续跑不必假用户消息；plan/build/ask/debug；转向 vs 排队；完成后通知 |
| 任务图 / Goal | 离开计划专用门；图是执行真相；任务计划器只出提案、只吃已确认叶子 |
| 子 Agent | 权限只收窄；独立上下文；分叉历史档；不是第二 Runtime；等待本轮派出的一个或多个孩子 |
| Host | 钥匙串只写不读；刷新串行；OS 沙箱落地；能力真相；确认 UX 不能冒充隔离；代理与证书不进 JS |
| 工作区 / 检查点 | 七件套落地；写入队列按真实路径；文本补丁不改二进制；危险元数据只读；回滚排除命令/外部/符号链接 |
| Tool | 目录≠执行；输出截断；`execute` 不是门 |
| Skill | 渐进披露；发现≠登记；git 固定提交；允许工具不能提权 |
| MCP | 三控制面分开；版本协商；elicitation 走审批 |
| Hooks | 到点必响；允许盖不过拒绝 |
| Plugin | 声明包；安装不执行代码；动态工具只加不减 |
| Character | 可关闭；只能收紧 |
| Memory | 跨会话召回仍是资料 |
| Artifact | 候选→确认才发布（Adeptify 差异化，参考仓普遍弱） |
| 资料源 | 项目指令分层加载的「文件从哪来」走工作区；打包规则在 Context；以后定时拉取走本机队列 |
| AppData | 参考仓几乎没有；保留 App 自有对象安全存放 |
| 投递 | 通道解耦；同 Run 换执行者不是本信封；以后目的地不接受任意网址；同步只投影 |
| DataSource | 请求 vs 实际驱动进回执 |
| 浏览器与桌面控制 | 本机观察→过门→执行；云桌面后置 |
| 可观察性 | 只读追踪；完成证据；不带密钥 |
| 场景包 | 角色舰队+计划配置，不是再装几个 Skill |
| 无界面 / 后台 | 队列与心跳分开；参考仓的 IM 常驻进程不抄 |

## 共性能力 → 主人

旧版「三十项共性」的无编号翻译。功能仍只在分册里写一次。

| 共性 | 主人 | 第一版 |
|---|---|---|
| 循环、读写、命令、搜索、等人、沙箱网络、项目指令 | Agent / 工作区 / 副作用与策略 / Context | 要有 |
| Skills、MCP、Hooks、子 Agent、任务图、计划门、压缩、检查点、并行工具 | 各自主人 | 要有 |
| Session 恢复、多 Session、模型路由、用量熔断、Plugins | Session / Model / Plugin | 要有或应有 |
| Memory、Character、Artifact、网页只读抓取 | Memory / Character / Artifact / Tool | 要有；后两项是差异化 |
| 完成后通知、脱敏导出 | Agent / Session | 应有 |
| 写 Git、云沙箱 | 工作区 / 编排 | 以后 |
| IM / TUI / IDE 壳 | — | 不做 |

## 明确不纳入

- 各家产品 UI、TUI、IDE、Tab 补全、IM 通道壳、商店/Hub 运营。
- 通用工作流图 DSL、云虚拟机产品、移动端 Runtime、多人实时共编。
- 参考仓当运行时依赖。
- 用确认提示、文本扫描、分类器或容器标签冒充已经隔离。
- 旧治理的需求编号账、工单证据链、源码清单。

## 本轮端到端复查补进的缺口

对照旧版能力表、plan-review 已确认项、开源仓和「可被许多独立 App 嵌入」的野心之后，下列行为已写进唯一主人，而不是另开一份清单：

| 缺口 | 主人 |
|---|---|
| 公开入口六要素、精确引用、期望版本、幂等键范围、管理面随模块启用 | Runtime |
| 无网启动的能力真相；跨应用错误同形；干净包不依赖源码树 | Runtime |
| 墓碑/物理清除原语、磁盘满、Host 时钟、路径正规化 | Host |
| 采样参数 fail-closed、用量单位、请求体积、不做实时音视频 | Model |
| 同 Session 写路径串行、归档≠清除 | Session |
| 待办只投影任务图；等人 / 转向 / 插入分开 | Agent / 任务图 |
| 子运行深度与扇出上限 | 子 Agent |
| 默认超时与并行上限 | Tool |
| 缺密钥要先配置；按能力过滤目录 | Skill |
| 未列 MCP 能力明确不支持 | MCP |
| HTTP 钩子要认证、防重放 | Hooks |
| 列表游标绑快照 | AppData |
| 不装 Agent 也能跑有限函数 | Function |
| 夹具合成优先、录制须脱敏 | 可观察性 |
| 可选包内容扫描 | Plugin |

## 拆分后对照补进的缺口

子册拆成不可再分功能之后，再对照旧版能力表、已确认规划与参考仓，把仍合理、且还没写硬的行为补进唯一主人。不是第二份功能清单。

| 缺口 | 主人 |
|---|---|
| 钩子可改输入同时仍询问；稍后求值不是允许 | [钩子总线](../modules/hooks/bus.md) |
| 工具派出前，上一轮观察必须处理完 | [Agent 循环](../engines/agent/loop.md) |
| 完成后通知可配总是 / 只失败；不接受任意网址 | [Agent 控制](../engines/agent/control.md) |
| 推理力度的默认档来自 Runtime 配置（`config.model.reasoningEffort`）；子任务默认模型、打断说明**不设 Runtime 默认** | [能力装配](../kernel/runtime/composition.md) |
| Skill 人可点名、允许自动选用，默认不乱调 | [Skill 定义](../modules/skill/definition.md) |
| 截断必须标明；网页抓取惰性有界 | [工具调用](../modules/tool/invoke.md) |
| 写入排队按解析后真实路径 | [补丁](../modules/workspace/patch.md) |
| 无界面稍后只是挂起询问，不是允许 | [等人](../kernel/effect-policy/pending.md) |
| 等待本轮派出的一个或多个孩子；超时为零立刻快照；全部结束只是反复等任意一个；游标仍是 Session | [子 Agent](../engines/orchestration/subagent.md) |
| 任务计划器只出提案、只吃已确认 Goal 叶子、不能创建或改写 Goal、图自己比较交换 | [任务图](../engines/orchestration/taskboard.md) |
| 测试可注入可重复随机数 | [能力是否可用](../kernel/runtime/capability.md) |
| 资料定时拉取消费本机队列，不另建调度器 | [资料摄入](../modules/source/ingest.md) / [本地后台队列](../engines/orchestration/queue.md) |
| 以后有类型的目的地：不接受任意网址或令牌 | [投递信封](../modules/delivery/envelope.md) |
| 以后多端同步只同步内容寻址投影 | [投递信封](../modules/delivery/envelope.md) |
| 关闭时未派出取消、已派出对账、关闭后再派为零 | [创建与关闭](../kernel/runtime/bootstrap.md) |
| 密钥刷新串行，环境变量不静默覆盖已存钥匙 | [密钥库](../modules/host/secrets.md) |
| 文本补丁默认不改二进制 | [补丁](../modules/workspace/patch.md) |
| 企业代理与证书只经 Host | [网络放行](../modules/host/network.md) |
| MCP 连接与刷新是有界副作用，未知不自动再连成风暴 | [MCP 连接](../modules/mcp/connection.md) |

复查后仍明确**以后或不做**（不写进主人当分季必做）：

- 云沙箱、执行位置搬家、写 Git / 发 PR、Worktree 产品、LSP 产品面
- 实时音视频、Tab 补全、PR 机器人即服务
- 多人协同、跨人授权、IM 壳、商店/账号/分发平台本身
- 通用工作流图 DSL、移动端 Runtime
- 旧编号账、工单证据链、源码清单
- 有类型的外部 webhook 目的地、多端同步、资料订阅拉取：第一版不实现，只在主人里留「以后」，且必须走已有队列或副作用链

Hermes 本轮浅克隆失败，仍按官方文档与旧市场快照约束；不把未读到的源码写成已审计。

## 怎样才算这份矩阵可用

每一条「学」都能指到唯一主人分册；每一条「不学」不会在分册里被当成要做的功能；沙箱里的开源仓可以对照，删掉这些仓也不影响仓库构建。端到端复查和拆分后对照补进的缺口也必须有唯一主人，不能只停在本表。
