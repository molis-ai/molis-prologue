# 现役代码完整度

对照源码、测试和队列勾选。不看「主线是不是绿了」，看代码本身做到哪一层。

现役 SDK 大约 1.8 万行 TypeScript、0.28 万行 Rust、1.1 万行测试。四个模块仍是空 README：`data-source`、`plugin`、`scenario-pack`、`ui-control`。编排里没有心跳、队列、harness、隔离评审的源文件。这些和队列里还没勾的段是对齐的。

## 代码实际分三层，队列几乎都叫完成

**1. 接到真实 I/O 的（完整度高）**

Host（Node 全套 + Tauri 命令层：握手、钥匙串、存储、网络闸、工作区读、补丁、命令）、Model 两条协议、Session 落盘加密、Agent 循环、副作用链、Tool 读/写/改/命令、Context 打包、Resource 吸入发布、Function、AppData。这些有真实磁盘、真实进程或 MiniMax 证据，和队列 `[x]` 匹配。

**2. 领域状态机完整、进了装配根，但库在进程内存里（文档标完成，完整度是逻辑层）**

Goal、TaskBoard、投递、Character、Memory、Artifact、Source 索引、钩子总线、MCP 注册表。规则是真的（非法图整张为零、Goal 绿了也不算验收、投递终态后迟到只记录），测试很多是纯函数和内存表，再加一条工作台接线。

对照代码：

- Memory / Goal / TaskBoard 是内存 `Map`。记忆队列自己也写了还没落盘。
- TaskBoard 只有进图和改节点状态，没有调度器去跑节点上的 Agent。图不会自己干活。
- MCP 的 stdio / HTTP 只是类型，传输要 App 注入握手，没有真实 MCP 进程。连接项标未完成是对的；调用项标完成只覆盖「提案进同一条门」。
- Source 有网页种类，摄入实现走授权根读文件；公开网页没做。
- 钩子只有进程内回调，事件点是工具前/后/失败和会话起停，没有命令型或 HTTP 钩子，也没有压缩前/后、用户提交提示那些点。

**3. 名字在、执行器没有（闭集比执行面宽）**

系统工具名单里有抓网页、有界脚本、离开计划，执行器里没有对应分支，落到「不可用」。转向、任务图吸入计划、浏览器/桌面控制不在名单或没有执行器。这和「未装配显示不可用」一致，但闭集「能被模型点名且有人干活」并不完整。

## 按模块对照进度

| 模块 | 队列 | 代码 | 公允完整度 |
|---|---|---|---|
| host | 完成 | Node 实做 + Rust 约 2.8k 行 | 高。JS 对 Tauri 窗口握手仍未完成 |
| composition / runtime / kernel | 几乎完成 | 装配根把各域接起来 | 高 |
| session / model / agent / tool / workspace / effect-policy / context / resource | 完成 | 有状态机也有 I/O | 高，若干跨重启和应有档未做 |
| function / app-data | 完成 | 有实现，干净包能起 | 高 |
| skill / hooks / subagent | 完成 | 有实现并进闭集 | 中高。Skill 无 git 导入；钩子无外部命令 |
| mcp | 连接未完成、调用完成 | 注册表 + 注入握手 | 中。没有自带传输 |
| orchestration Goal / Board | 完成 | 内存图和承诺 | 中。不调度执行 |
| memory / artifact / delivery / character / source | 完成 | 内存库 + 部分接线 | 中。Source 无网页；Memory 不落盘 |
| data-source / plugin / scenario-pack / ui-control | 未开始 | 零 TypeScript | 空，和队列一致 |
| heartbeat / queue / harness / 隔离评审 | 未开始 | 无文件 | 空，和队列一致 |

## 进度文档高估了什么

1. 把「状态机 + 接到 Runtime 上的字段」写成产品完成。工作台完成证据是人调用 Goal / 图 / 投递 API 走完一条，不是 Agent 按任务图自己跑完一个项目。
2. Host 完整度是 Node 真加上 Tauri 命令层，不是桌面 App 全链路。写入和命令在 Node 上是真进程真磁盘；Rust 侧有 mutation，但 JS 还没对窗口握过手。
3. 测试行数不能当实现行数。大约 1.1 万行测试对 1.8 万行实现，比例健康；其中不少是内存表的合同测试，证明规则，不证明落盘或真 MCP。
4. 公开入口导出了大量「自己 new 一个注册表」。这对测试方便，也说明不少能力的完成是可单独造出来的域对象，不一定经过一次真实 Run。

## 进度文档没撒谎的地方

- 空模块没有标完成。
- MCP 连接、Runtime 对 Tauri 窗口握手留了未完成。
- 分册里标应有、以后的（完整 OS 隔离、写前扫密钥、有界脚本、网页抓取、用量对方报数）多数写在备注里，没假装做完。
- 没把 Archive 三十多万行改名充数。这是另一套薄实现。

## 结论

代码完整度：编码 Runtime 内核完整，工作台 / Skill / 函数等域模型完整，大约四分之一产品面还是空的。

若一百分是「旧版能力矩阵里仍要具备的功能，在真实 Host 上按完成门全部成立」：现在大约五十五到六十五。Host / Model / Session / Agent / Effect / Workspace / Tool 能到八十；Goal / Memory / MCP / Source 大约四十到六十；DataSource / Plugin / 后台 / 桌面控制接近零。

队列作为「做了哪些状态机」基本可信；作为「每一项都达到分册可用定义里的真实 Host、跨重启、闭集可执行」不可信。差距主要在：内存库当完成、闭集有名无执行器、传输和桌面全链路还没接上。
