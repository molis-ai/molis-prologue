# `@prologue/sdk` 终态分包

> **这是一个封闭集合：29 个模块，不可增删改名。**
> 清单按 [需求父分册](../../../docs/product/requirements.md) 1:1 推出来，不是按旧实现分的。
> 谁什么时候开工由 [执行队列](../../../docs/slices/requirement-order.md) 决定；队列里每一项都预先标了落点包。

## 为什么要封闭

预先钉死落点，是为了后面不发散：每一项需求开工前就知道代码落在哪，不会临时新建目录、不会同一件事在两处各写一半、不会靠名字对称长出没有主人的模块。

想不出落点，或觉得需要第 30 个模块，说明这一项的职责没想清楚——**停下来先想，不要新建目录**。真要改这份清单，先改 `architecture.md` 和需求分册，再改本文件和守护测试。

## 清单

| 模块 | 唯一职责 | 需求主人 | 队列 |
|---|---|---|---|
| `kernel` | 共用原语：身份值对象、时钟读数、不透明引用、密钥字节、公开错误码 | 无（架构要求的最底层） | 随主链 |
| `runtime` | Runtime 自己的事实：状态、能力表、身份与幂等 | `kernel/runtime/` | 第 2 段 |
| `composition` | 唯一装配根：`createRuntime`，把 Host、adapter、模块装进 Runtime | `kernel/runtime/` | 第 2 段 |
| `session` | Session 范围与 Run：状态、尝试、事件顺序、终态、分支、导出 | `kernel/session/` | 第 3 段 |
| `model` | 一次调用的准备与发出、协议翻译、模型目录、cache、用量 | `kernel/model/` | 第 4 段 |
| `resource` | 大内容的有界引用：发布、吸入、血缘、回收 | `kernel/resource/` | 第 5、11 段 |
| `effect-policy` | 所有外部副作用共用的唯一一条门；规则、沙箱档位、审批姿态 | `kernel/effect-policy/` | 第 6 段 |
| `context` | 这一轮模型看见什么：来源、忽略、指令、预算、打包、压缩 | `kernel/context/` | 第 8、13 段 |
| `function` | 有输入输出合同的 AI 函数 | `engines/function/` | 第 12 段 |
| `agent` | 单 Agent 从开始跑到停：输入冻结、模式、轮次、控制 | `engines/agent/` | 第 9 段 |
| `orchestration` | 多单元协作：子 Agent、任务图、等待、本机队列 | `engines/orchestration/` | 第 14、15、18 段 |
| `host` | JS 与原生 Host 的合同与窄桥；各 Host 实现 | `modules/host/` | 第 1 段 |
| `workspace` | 授权根上的事：读取、补丁、检查点、受控命令 | `modules/workspace/` | 第 8、10 段 |
| `tool` | 工具形状与一次调用；系统工具闭集 | `modules/tool/` | 第 7 段 |
| `skill` | 可安装技能包：定义、发现、调用 | `modules/skill/` | 第 14 段 |
| `mcp` | MCP 服务器作为外部工具源 | `modules/mcp/` | 第 14 段 |
| `hooks` | 固定时机的钩子总线 | `modules/hooks/` | 第 14 段 |
| `plugin` | App 扩展包的安装合同 | `modules/plugin/` | 第 20 段 |
| `character` | 这次谁在干活：人设与绑定 | `modules/character/` | 第 15 段 |
| `memory` | 长期记忆：写入、召回、热缓存、提炼 | `modules/memory/` | 第 15 段 |
| `artifact` | 工作产物：类型查询、变更意图、晋升 | `modules/artifact/` | 第 15 段 |
| `source` | 可引用资料源：摄入、索引、搜索 | `modules/source/` | 第 15 段 |
| `app-data` | App 业务表：集合、加密正文、升级 | `modules/app-data/` | 第 12 段 |
| `delivery` | 同一 App 内两个 Run 之间投递 | `modules/delivery/` | 第 15 段 |
| `data-source` | 可查数据源的登记与语句分类 | `modules/data-source/` | 第 17 段 |
| `ui-control` | 受控地观察界面并动作 | `modules/ui-control/` | 第 19 段 |
| `observability` | 对外投影：审计、脱敏、证据、夹具 | `modules/observability/` | 第 4、10、13 段 |
| `scenario-pack` | 情景包机制 | `modules/scenario-pack/` | 第 20 段 |
| `testing` | 测试替身。**不具备真实安全，不算完成证据** | 无 | 随主链 |

**纵向场景不占包。** 九个场景分册只组合横向能力，不拥有实现——不要为「编码 Agent」「工作台」建目录。

## 结构规则

- **两层门，别当成一层。** 对**消费 App**：公开入口只有 `packages/sdk/package.json#exports` 声明的子路径（根入口 `index.ts`、`experimental.ts`、`node.ts`、`tauri.ts`、`native.ts`，以及各自指向模块公开入口的 `./testing` 与 `./illustration`），根入口与 `experimental.ts` 只从各模块 `api/index.ts` 转出，`node.ts`/`tauri.ts`/`native.ts` 只从 `api/index.ts` 或 `plugin/` 转出，App 不 deep import `core/` 或内部 `plugin/`。对**兄弟模块**：走对方的 `core/index.js`（那就是跨模块那道窄口），不直取内部文件。所以「不 deep import `core/`」这句管的是 App，不是模块之间——把两层读成一层，会把一百多处正常的跨模块引用误判成违规。装配根和 `testing/` 另有点名的例外（见守护测试）。
- 模块内三个落点：`core/` 内部实现与状态，`api/` 对外入口与类型，`plugin/` 真实适配器。**只建真的有内容的那几个**，不留占位文件、不建空目录。
- 未开工的模块目录里只有一份 README。**目录存在不是开工理由。**
- 以上由 [`test/live-tree.test.ts`](../test/live-tree.test.ts) 守住。

## 旧包名去哪了

旧实现有 30 个包，终态清单去掉了 8 个——它们的职责都有明确的新主人。每份旧 README 的机制知识已经融进对应模块的「旧实现做过什么」一节。

| 旧包 | 现在归谁 | 为什么 |
|---|---|---|
| `policy` | `effect-policy` | 策略求值本来就是副作用门的一部分，不是独立模块 |
| `checkpoint` | `workspace` | 检查点是授权根上的事，需求里是 `modules/workspace/checkpoint.md` |
| `storage` | `host`（原子存储、日志、租约、迁移）+ `resource`（内容权威） | 落盘真值在原生 Host，JS 侧不再另设存储内核 |
| `subagent` | `orchestration` | 需求里是 `engines/orchestration/subagent.md` |
| `taskboard` | `orchestration` | 同上 |
| `headless` | `orchestration` | 调度语义属于编排；`scenarios/headless.md` 是场景，不占包 |
| `context-source` | `source` + `context`（边界上限） | 需求里资料源叫 `modules/source/` |
| `admin` | 分散到 `tool`、`skill`、`plugin`、`artifact`、`data-source` 各自的登记 | 需求里没有通用登记册；每类东西的登记归它自己的主人 |

补上的 7 个是 `runtime`、`effect-policy`、`context`、`resource`、`orchestration`、`source`、`workspace`——旧实现里这些职责散在别处或没有独立主人。
