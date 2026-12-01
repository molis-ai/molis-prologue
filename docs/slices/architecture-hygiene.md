# 架构防腐与存量逻辑审计

> 状态：**done**（2026-10-01）。阶段 0（只读审计）已完成；你已批准 P1–P3 与 K1、K2 / K3、Q9，**阶段 1 守卫与这几批整改已执行，未提交**；之后按 Goal §四 步骤 2 与 §五（`createRuntime` 不再是单个巨函数）又做了 P5；你再裁决了 Q5、Q6、Q7、P4 与 Q10，这几项也已执行；最后你又授权了原先留作下一轮候选的三项——F10（`createWorkspaceMutator`）、F8（`makeSession` 的 `fork`）、Q8（`driveAgentLoop` 的 `LoopState`），也已执行（执行记录与更正见 §0.4，其中 Q8 有一处**不是纯搬家**的说明，见更正 9）。正文 §1–§11 是阶段 0 的审计原文，数字有更正处已就地标出。
> 来源：Goal「架构防腐与存量逻辑大扫除」（2026-10-01）。依据：[`AGENTS.md`](../../AGENTS.md) §3、§5、§6；[`architecture.md`](../product/architecture.md) §3.1、§13、§15。
> 范围：`packages/sdk/src`（267 文件 / 77845 行）、`packages/sdk/test`（331 文件）、`crates/`（23 个 Rust 文件 / 9301 行），以及本机 5 个真实消费者（消费 App、molis-story、goalboard、molis-work、molis-tool）对公开面的实际使用。
> 方法与口径见文末附 A。结论里的每个数字都能用那里的方法复现；能长期成立的检查已列入 §9，那才是它们的常驻形式。

## 0. 先看这里

**结论。** 结构整体没有烂：模块封闭，文件级没有值 import 环，时钟 / 随机源不变量成立，副作用单链成立，TS 与 Rust 的合同有机械对照，错误码纪律好，文档链接健康。腐烂集中在四处，彼此相关：

1. **体量堆在装配根。** `createRuntime` 一个函数 4642 行；其中一个成员 `startAgentRun` 就占 1800 行——那是「开始一次 Agent 运行」的用例，不是装配。
2. **守卫有盲区。** 层方向没人查；「模块不成环」只查两两互指，放过了现存的 10 模块环（初稿误作 5 个，见 §0.4）；「跨模块走 barrel」只是一条匹配单一写法的正则。
3. **公开面没有契约。** 公开入口导出 1095 个名字、`Runtime` 有 77 个成员；真实消费者只用了 74 个名字和 39 个成员。没有任何文档把 `Runtime` 的成员列为契约，也没有导出快照。
4. **分册的承诺有未兑现处。** 最实的一处：「运行默认」五项里四项在代码里没有任何读者（真实 Node Host 探针证实），而队列里「能力装配」记着 `[x]`（已按你的裁决删掉那四项并改了措辞，见 §0.4）。

### 0.1 整改 Top 8（按杠杆与风险排序）

| # | 发现 | 规模 | 改行为 | 触公开合同 |
|---|---|---|---|---|
| 1 | B2 破模块环（**实为 10 个模块**，初稿误作 5 个）：边来自 `runtime/core/config.ts` 的配置聚合、`model/core/types.ts` 的一处 `import()` 类型、`session/core/objective.ts` 的一条类型 import | 聚合器上移装配根；`TodoItem` 归 `model`、`ObjectiveEvidence` 归 `session`；`tool` 的默认回 `tool` | 否 | 否（公开名不变） |
| 2 | B3 收窄 barrel 豁免并改成 AST 检查：composition 有 6 处纯偷懒式绕行 | 6 条 import | 否 | 否 |
| 3 | §9 守卫组 G1–G4：层方向 / SCC / 副作用调用点白名单 / 公开导出快照 | 4 组测试 | 否 | 否 |
| 4 ✔ | F1 `createRuntime` 拆成 13 个具名装配相 + 句柄 + 成员文件；其中 1800 行的 `startAgentRun`（Q10）再拆成编排 + 同步段 + Run 驱动 | `createRuntime` 4642 → 18 行；`runtime.ts` 6663 → 1212 行；`runtimeStartAgentRun` 1877 → 370 行（10 个 `await` 全在编排里） | 否 | 否 |
| 5 | F2 `createSystemToolRunner.run` 的 47 分支 `switch` 拆成工具族处理函数 | 1391 行，仅捕获 9 个 helper | 否 | 否 |
| 6 ✔ | F6 / F7（P4）Node Host：`createNodeHost` 拆出凭据 / 出网 / 派出栅栏，`NodeMutation` 拆出检查点 / 命令与进程 | `node.ts` 1173 → 296 行；`node-mutation.ts` 1152 → 264 行 | 否 | 否（Host 是最终强制者，真实 Host 证据全过） |
| 7 | R1–R4、D1–D2 小清理：49 个纯过度导出、重复函数、2 条失效链接、「十个槽」措辞 | 零散 | 否 | 否 |
| 8 | K1 「运行默认」未兑现 | 4 个字段 | **待你裁决** | 是（`RuntimeDefaults` 公共类型） |

**不在上面 Top 8 里、后来经你授权做的三项：** F10（`createWorkspaceMutator`）、F8（`makeSession` 的 `fork`）、Q8（`driveAgentLoop`），见 §0.4。

### 0.2 基线逐项结论

Goal 第三节每一项，对照实测的结论：

| 基线项 | 结论 | 说明 |
|---|---|---|
| 体量：`createRuntime` 4642 行 / 420 嵌套函数；≥600 行 11 个、≥300 行 25 个 | **确认并补充** | 补充：体量集中在返回对象字面量里的单个成员，见 §2 |
| 层声明有、方向无人查；内核层依赖上层 10 对 | **补充，数字修正** | 其中 5 对指向 `host/core` 的 Port 合同，是合法依赖；真正越层是 **6 条**（初稿漏了 `model → agent` 的一处 `import()` 类型），见 §1.1、§0.4 |
| 「模块不成环」查不出 5 模块环 | **确认，但数字更正** | 查不出的环是 **10 个模块**，不是 5 个：初稿的解析漏了 `import("…")` 类型表达式，新守卫补上之后才量出来，见 §1.2、§0.4 |
| 「跨模块走 barrel」只是一条正则；composition 绕过 11 处 | **确认并细化** | 11 处里 5 处是 `plugin/` 接线（本职），6 处是 `session/core/*` 且 barrel 已导出同样符号，见 §1.3。另有 `model/core/types.ts` 的一处 `import()` 类型指向 `agent/core/todo.ts`，按新规则也是越界，共 7 条 |
| TS 与 Rust 须核实有无机械对照 | **推翻** | `tauri-contract.test.ts` 有 11 条测试（10 条机械对照，外加 1 条确认两边都解析出了东西），见 §1.4 |
| 无值 import 环、无不可达文件、时钟随机源不变量 | **确认** | 另有 1 个「仅测试引用」的文件，见 §3.4 |
| 副作用调用点须逐点证明过 effect 链 | **已逐点核实** | 链内的都过了；链外有 4 类靠 Host 兜底而不过审批，见 §3 |
| 公开面 1095 个名字、消费者测试覆盖 13 个；8 个无人引用、55 个仅测试引用 | **确认并补充** | 补充：真实消费者导入 74 个名字（6.5%）；55 个里有 3 个被消费者导入，见 §4 |
| `Runtime` 77 个成员混着内部件（含 `store`） | **部分推翻** | `store` 被 5 个消费者全部在用，是事实上的公开能力；初稿说真正的内部件是另外 8 个，**核对分册后只有 3 个**，见 §4.2、§0.4 更正 2 |
| `CreateRuntimeInput` 25 项，`defaults` 另开一个门 | **确认并升级** | `defaults` 五项里四项根本没有读者，见 K1（已删） |
| 字节级重复仅 1 组；`fingerprintOf`×9、`keyOf`×4 | **确认并细化** | `fingerprintOf` 九份里只有 4 份字节级相同，另 5 份输入类型各异；`keyOf` 4 份相同 |
| 落盘兼容分支至少 2 处 | **确认** | §5.4 |
| `as unknown as` 37 处 | **确认并细化；Q6 已处理** | 26 处是同一模式：存储 `metadata` 与具体形状之间的双向强转（读 18、写 8），见 §5.5；现在读侧改走带形状守卫的 `decodeMetadata`、写侧改走 `encodeMetadata`，26 处只剩后者里集中的那一处断言（全仓 37 → 14），见 §0.4 |
| `harnesses` 无生产实现、与 `agent-loop` 槽重叠 | **部分推翻** | 不是重叠而是分层（Runtime 默认循环 vs Session 级后端选择），且有完整端到端测试；只是没有生产第二实现，见 §6.2 |
| 槽已是 11 个，两处仍写「十个槽」 | **更正：只有一处是活的** | 测试标题 `extension-seams.test.ts:33` 是漂移；`code-completeness.md:71` 那句是历史记录（当时确实是十个槽），见 §7、§0.4 |

### 0.3 需要你决定

共 9 项，见 §11（后来新增 Q10、Q11）。你已裁决 Q1–Q7、Q9、Q10；Q11（F8 `makeSession`、F10 `createWorkspaceMutator` 要不要另开一轮）是整改过程中才冒出来的，你先按我的建议定了「本轮到此为止」，随后又授权 F10、F8 和 Q8（`driveAgentLoop` 的 `LoopState`）都做，三项已做完，见 §0.4。

### 0.4 执行记录与对阶段 0 数字的更正（2026-10-01）

**已执行（全部未提交）。** 四个公开入口的导出名与种类和 HEAD 逐名一致（1095 / 5 / 1 / 11，新增 0、删除 0）；公开类型上唯一的变化是 K1 删掉的 `RuntimeDefaults` 四个字段（五个本机消费者里没有任何一个引用过它们）：

| 批 | 做了什么 | 证据 |
|---|---|---|
| 守卫 G1、G2 | `live-tree.test.ts`：全部相对 import 用 `ts.preProcessFile` 抽取（静态、`export … from`、动态 `import()`、`import type`、`import("…").X` 类型表达式）；新增「层方向」「模块不成环（任意长度）」；barrel 规则只留两处点名例外（composition → `plugin/*`；testing → `host/core/workspace-path.ts`），**无存量例外** | 同一规则量整改前（HEAD）：barrel 违规 7、层方向违规 6、模块环 1（10 个模块）；整改后各 0。变异：`tool` 加一条依赖 `composition` 的 import → 只有层方向红；`agent` 直取 `session/core/session.ts` → 只有 barrel 红；`hooks` → `plugin` 闭合 `plugin → tool → hooks` 三环 → 只有模块环红 |
| 守卫 G3 | 新增 `host-call-sites.test.ts`：Host 上 14 个会改外界的方法（派出栅栏 3、写盘与后台命令 4、命令与交互进程 3、出网 1、凭据 3）× 允许调用的文件，附「过哪道门」的理由；表里不再调用的文件也红（例外只减不增）。取消 / 关闭只会让副作用变少、租约是协调状态，不在表里 | 变异：在 `session/core/session.ts` 加一个 `host.changePath` 调用 → 红；表里多列一个不调用的文件 → 红 |
| 守卫 G4 | 新增 `public-surface.test.ts` 与 `__snapshots__/public-surface.txt`：4 个入口的名字与种类（1095 + 5 + 1 + 11）；`Runtime` 的 77 个成员分 A 39 / B 35 / C 3 三档，新增成员必须表态，C 档必须标 `@internal`、A / B 档不得标 | 4 种变异各自红：去掉 `@internal`、`Runtime` 悄悄多一个成员、给 B 档成员标 `@internal`、入口少导出一个名字 |
| P1 | 聚合器 `config.ts` 从 `runtime/core/` 上移到 `composition/core/`；`DEFAULT_TOOL_LIMITS` 回 `tool`；`TodoItem` / `TodoState` 归 `model`；`ObjectiveEvidence` 归 `session`（原来借 observability 的类型）；composition 里 6 处 `session/core/*` 改走 barrel；`architecture.md` §13 写入层方向规则；`AGENTS.md` §3.7.3 那句「例外」改成现状 | `tsc`、构建（含 `.d.ts`）通过 |
| P2 | 49 个纯过度导出去 `export`；`fingerprintOf` ×4 → `kernel` 的 `fingerprintJson`、`keyOf` ×4 → `versionedKey`、`listKind` ×2 → Host 的 `listAllOfKind`；`extension-seams.test.ts` 的「十个槽」标题；文档失效链接与路径 5 处；补 `HOST_TRANSPORT_UNAVAILABLE` 的测试（`tauri-transport.test.ts`） | 文档检查：1360 条相对链接、256 个仓库路径，失效 0 |
| P3 | `createSystemToolRunner`（1820 行）拆成分派（103 行，每个名字一条明写的分支）+ 五个工具族并列文件（`system-tools-{workspace,agent,collaboration,outward,surface}.ts`）+ 共享上下文 `system-tools-context.ts`；**纯搬家**，最大的新函数 395 行 | 机械比对：36 个函数体逐行相同、47 个标签顺序不变、147 条注释一条不少、10 个顶层 helper 逐行相同；75 个相关测试文件 1008 条通过（含真实 Node Host 的 live 测试） |
| P4 | **Node Host 拆分**（F7、F6）。`createNodeHost`（873 行）拆出 `NodeCredentials`（钥匙表与发号器）、`NodeNetwork`（出网：放行声明、一次性许可、逐跳核验重定向、流式正文的计时与交付）、`NodeDispatchFence`（派出栅栏，落盘），`node.ts` 只剩装配、握手、沙箱档的每次再核和方法委托（1173 → 296 行）；`NodeMutation`（909 行）拆出 `NodeCheckpoints`（检查点索引、目录身份、回退预览）和 `NodeProcesses`（前台 / 后台 / 交互命令、取消、进程退出时的清场），`NodeMutation` 只留补丁、删挪、回退落盘与写入串行（1152 → 264 行）。顺手三处：`NodeHostOptions` 里三项出网选项移到 `NetworkDispatchOptions`（`NodeHostOptions` 继承它，形状不变）；`OutboundTransport` 加了 `export`；误挂在 `Background` 上的「一份检查点」注释还给了 `Checkpoint`。**纯搬家**；Host 方法的委托用不带 `async` 的箭头函数（返回的就是类方法那个 Promise），微任务次数不变 | 两份机械比对（打印器、去注释后逐条）：`NodeMutation` 42 处、`createNodeHost` 99 处逐条相同，原文件的 74 + 99 条注释一条不少；对比器用 3 处和 7 处各自独立的注入改动验证过抓得到。真实 Host 证据：命令 / 检查点 / 补丁 / 交互 / 后台 22 个文件 186 条（含 `command-control.live`、`checkpoint-*.live`、`patch-guards.live`、`interactive-process.live`、`workspace-mutate.live`、`background-exit.live`），凭据 / 出网 / 派出 26 个文件 208 条（含 `host-secrets.live`、`network-dispatch-authority.live`、`host-unanswered-retry.live`、`host-enterprise-network.live`、`host-headless.live`）；`tsc`、构建、全量；Rust crate `cargo test --offline -p prologue-host-tauri` 全过（只改了 `mutation.rs` 开头一行指向 JS 侧文件的注释） |
| P5 | **`createRuntime` 拆成十三个具名装配相**（`assemble-*.ts` 七个文件）：握手、存储与副作用链、各张目录、审计与钩子与 MCP、编排那一侧、领域注册表、读回落盘的东西、工具与写入口的接线；原来的局部变量收进 `runtime-scope.ts` 的 `RuntimeScope`（成员固定、有类型；三个共享的 `let` 收成 `cells`）；`Runtime` 句柄在 `runtime-handle.ts`，18 个大成员搬到 `start-agent-run.ts`、`runtime-mcp.ts`、`runtime-resources.ts`、`runtime-lifecycle.ts`、`runtime-facades.ts`。**`startAgentRun` 整体搬走、内部没有再拆。** 版面见 `composition/README.md` | 机械比对（以拆分前为底本）：13 相的 128 条装配语句、59 个没搬的成员、18 个搬走的成员的函数体、10 个跟着搬的顶层助手逐条相同，213 条注释一条不少；`tsc`、构建（含 `.d.ts`）、全量 3606 / 3611 通过（余下 5 条是已知机器相关的两个 live 文件）；G3 的允许表随之变得更精确（`runtime.ts` 不再是任何一档的例外） |
| Q10 | **`startAgentRun` 拆成编排 + 同步段 + Run 驱动**（版面见 `composition/README.md`）。先把会变的七样（`currentRunId`、`character`、`currentPrompt`、`requestRunCancel`、`flushRunProgress`、`emitToRun`、`remindedChecks`）收成 `runCells`；再把同步的几段各拆成具名函数（`admitAgentStart`、`freezeAgentRecipe`、`bindAgentTools`、`wireRunCollaborators`、`wireToolRunner`、`watchAgentRun`，以及 Run 的函数体 `driveAgentRun`），分在 `agent-run-*.ts` 六个文件里；**全部 10 个顶层 `await` 都留在编排里**，每个同步段是同步函数、没有顶层 `await`，所以每一步的先后和微任务次数不变。`runtimeStartAgentRun` 1877 → 370 行；`AgentLaunch`（58 个成员、全有类型）是各段交接的事实。`SubagentWriteback` 加了 `export`（探针要给类型起名） | 第 1 步比对 138 处；第 2 步比对 122 处（每条语句、`startRun` 回调的每条语句、6 个模块级助手），顺序不变、顶层 `await` 数 10 → 10、注释 170 条一条不少（旧文件头说「没有再拆」，按新结构重写）；对比器用 3 处和 7 处各自独立的注入改动验证过抓得到。`tsc`、构建、全量 |
| F10 | **`createWorkspaceMutator` 拆成合同 / 共用底座 / 两簇 / 装配**（`workspace/core/mutate*.ts` 五个文件；检查点那一簇原来就在 `checkpoint.ts`）。9 个公开形状（`PatchPlan`、`CommandPlan`、`WorkspaceMutator` 等）搬到 `mutate-contract.ts`，`mutate.ts` 再导出，`index.ts` 一字未动；共用的几样（授权根、「写盘那一刻是哪一次 Run」、归属、送一笔进链并在该等人时停在那儿）和**被补丁与命令共同读写的取消状态**（原来是两个局部变量 `aborted` / `abortController`，收成一格 `cancellation`）在 `mutate-context.ts`；补丁与路径 `attachPatchMutations`（240 行）、命令与进程 `attachCommandMutations`（404 行）各管各的状态，簇与簇之间不共享。命令一簇内部 9 样状态互相纠缠，拆开要整份传来传去，所以留作一个 404 行的工厂（§3.6「不该拆」）。`createWorkspaceMutator` 742 → 24 行 | 机械比对（打印器、去注释后逐条）48 处逐条相同、注释一条不少；9 处独立注入的改动 9/9 抓得到；`tsc`、补丁 / 命令 / 检查点 / 写入相关测试（含真实 Node Host 的 live 测试）全过；`host-call-sites.test.ts` 的允许表随 Host 调用点移到 `mutate-patch.ts` / `mutate-command.ts`，没有新增例外 |
| F8 | **`makeSession` 的 `fork` 成员抽成 `forkSession`**（`session/core/fork.ts`，101 行）。它只用父线递过来的几样取值的方法（`ForkSource`：活跃检查、已提交的 Run、回放、条目、开新线、摘要器与字符上限），不碰 `makeSession` 的内部状态；`session.ts` 里的 `fork` 成员是一个**不带 `async` 的委托**（返回的就是 `forkSession` 的 Promise，微任务次数不变）。**其余故意不拆**，理由见更正 8。`makeSession` 856 → 774 行 | 机械比对 33 处，注释一条不少；8 处独立注入的改动 8/8 抓得到；会话 / 分支 / 清除相关 27 个文件 280 条测试全过 |
| Q8 | **`driveAgentLoop` 按阶段拆成并列文件**（`agent/core/loop*.ts` 八个文件，版面见 `agent/README.md`）。**先让会变的东西有名字**：`LoopState`（跨轮 12 格：续写 / 重采样 / 纠正计数、当前目标、飞着的请求句柄、当前轮次……）和 `TurnState`（每轮新开一份、8 格；流解析器的回调绑在**那一轮**上，迟到的帧碰不到下一轮）；不变的引用和围绕它们的小规则（停机、前缀、可见 token 数、工具调用）是 `LoopScope`。**再按阶段拆**：骨架 `loop.ts`（输入护栏、预算起点、一轮的顺序）、模型边界、压缩一次、发出前的检查 + 逐目标逐次尝试地发出去、读回复 + 收尾、跑工具；阶段返回 `proceed` / `next` / `end`，原来的 `return` / `continue` / `continue turns` 就是这三个值，语句一字未动。**逐目标逐次尝试的那一整段仍是一个函数**（`callModel` 249 行）——它是个不可分的算法，原 README 的判据照旧。`AgentLoopInput` / `AgentLoop` 搬到 `loop-contract.ts`，公开名字与形状不变。`driveAgentLoop` 1393 → 125 行；最大的新函数 `callModel` 249、`createLoopScope` 218、`createCompactOnce` 199、`concludeAnswer` 174。**`loop.md` 里两个待决项（`maxCost` 对内置 adapter 永不触发、墙钟拦不住挂住的调用）没有碰**——预算那段代码逐条原样 | 机械比对（原函数的每条语句必须在**指定的**新函数里原样出现一次；`return` / `continue` 与三个返回值互相还原）118 处，注释 172 条一条不少（新增 52 条是新文件与新类型的说明）；58 个独立注入的改动 58/58 抓得到。**差分测试**见更正 9。`tsc`、构建（含 `.d.ts`）、相关测试 55 个文件 463 条（含真实 Node Host 与真实 MiniMax 的 `s2-readonly-agent.live`）、`--maxWorkers=4` 全量 320 个文件 318 个通过、3630 条里 3622 条通过（余下 8 条全在两个已知机器相关的文件里，见 §0.5） |
| Q5 | **公开面成熟度**。未接线的积木与只在自己文件里用的公开常量共 85 个（积木 54 + 内部常量 / 函数 31）标 `experimental`：可以用，但有第二家 App 真去用之前形状可以改，不走主版本。名单在 `public-surface.test.ts`，导出快照里这些名字后面带 `[experimental]`，`packages/sdk/README.md`「公开面的成熟度」与 `architecture.md` §14 写明；一条测试守着名单诚实：每个名字都是根入口导出的值，而且没有被 `src` 里别的文件用上（接上了就得摘掉） | `public-surface.test.ts` 4 条；变异：把一个已被生产代码用上的名字（`createAgentControl`）塞进名单 → 诚实性那条红，并点名「被 `agent-run-collaborators.ts` 用了」 |
| Q6 | **存储记录的形状读写**（唯一一批改行为的，单独成批，可单独回退）。`host/core/storage-contract.ts` 新增 `decodeMetadata`（读成某个形状，形状不对是 `STORAGE_RECONCILE_REQUIRED`，消息只说记录种类、不带 id 和路径）、`encodeMetadata`（写出去，集中的一处断言）和 `isPlainRecord` / `isStringArray`；26 处 `metadata` 强转（读 18、写 8）全部换掉，只剩 `encodeMetadata` 里那一处。守卫写在各自的主人那里：会话 `isPersisted`、登记表、幂等账、派出栅栏、血缘 `isLineageSnapshot`、权限快照 `isPolicySnapshot`、尝试账 `isFunctionAttempt`；**只核读者要解引用的字段**，缺省的可选字段和多出来的字段放行（旧记录没有后来才加的字段，整份带走再提交靠的是多出的字段能留着）。**不新增错误码**：用的是 Host 存储解不开记录时已经在用的 `STORAGE_RECONCILE_REQUIRED`。**行为变化只在坏记录上，各处的处理：** 按 id 读（会话打开 / 读注入 / 回退 / 目标 / 元数据 / 提交、幂等账、登记表的读与停用与覆盖、派出栅栏、权限快照）就失败；会话搜索把坏会话记进已有的 `unreadable`，整次搜索不失败；登记表按作用域列时，说不清自己属于哪个作用域的记录照旧不在任何人的视野里，属于本作用域而形状坏了的失败；启动时读回来的血缘图和尝试账坏了会让建 Runtime 失败——派出过没有答不出，就不能装作没发生过（血缘图原来坏了也是在 `hydrate` 里以不明的错失败）。好记录一字不变 | 写守卫之前先用本机真实存储（`~/.prologue`，测试和日常跑出来的 8000 多条记录）验证候选守卫，写完又用构建产物里真实的守卫复核一遍（会话 3690、幂等账 2914、血缘图 2、权限快照 1、尝试账 1）：**0 条被拒**；新增 `storage-metadata.live.test.ts` 18 条（现为 `host-storage-reads.live.test.ts` 的 `storage-metadata` 段）（真 Node Host、真落盘：旧的最小记录和多出字段照常，整份带走再提交时多出的字段还在；会话的 7 种坏法各一条；坏会话上再写不把坏内容整份带走；搜索；幂等账；登记表；派出栅栏；血缘图 / 权限快照 / 尝试账；`decodeMetadata` 本身）；变异：把 `decodeMetadata` 的守卫关掉 → 18 条里 16 条红（余下 2 条是「好记录照常」） |
| Q7 | **`oauth-node.ts` 不动，写明现状**：`mcp/README.md` 写了「已实现、已测试，但公开入口不可达，只有测试引用」，并写明保留与不导出的理由；等有 Node App 要用 OAuth 加 Host 凭据时再导出（那要走一次裁决） | 只改文档 |
| K1 | 删 `RuntimeDefaults` 的 4 个无读者字段（只留 `retry`）；`composition.md`「运行默认」两处、`lifecycle.md:20`、队列「能力装配」一条、`reference-matrix.md`、`missing.md`、`runtime-preset-shutdown.md` 同步更正 | `runtime-slots.test.ts` 两条改成只断言 `retry` |
| K2 / K3 | 只改分册措辞：hooks 三种执行器与命令型钩子、MCP stdio 的启动与调用，写明「过 Host 的沙箱档位与硬拒绝，不经 effect 链的审批与回执」；队列「钩子执行器」一条同步 | 未改实现 |
| Q9 | 只标 `@internal` 并分档；**标了 3 个而不是 8 个**，见下面更正 2 | `public-surface.test.ts` |

**前后度量（同一口径，整改前 = HEAD `e3bdbc7e`）：**

| 度量 | 整改前 | 现在 |
|---|---|---|
| 模块环（含类型 import） | 1 个（10 个模块） | 0 |
| 层方向违规 / barrel 违规 | 6 / 7 | 0 / 0（无存量例外） |
| `createRuntime` | 4642 行 | **18 行**（13 个具名装配相 + 句柄） |
| `runtime.ts` | 6663 行 | 1212 行 |
| `createSystemToolRunner` | 1820 行 | 103 行 + 五个族文件 |
| `startAgentRun`（原为 `createRuntime` 的一个成员） | 1800 行 | `runtimeStartAgentRun` 370 行（编排）+ 七个具名段 / 驱动函数，最大 `wireToolRunner` 552 行（那是一份依赖清单，不是流程） |
| `createNodeHost` / `NodeMutation` | 873 行 / 909 行 | 231 行（`node.ts` 共 296）/ 232 行（`node-mutation.ts` 共 264），另有 `NodeCredentials` 117、`NodeNetwork` 437、`NodeDispatchFence` 122、`NodeCheckpoints` 216、`NodeProcesses` 478（最长成员：`NodeNetwork.execute` 290、`NodeProcesses.runCommand` 174） |
| `driveAgentLoop` | 1393 行（一个 826 行的 `for turns` 单循环，35 个共享状态变量） | **125 行**（骨架：输入护栏、预算起点、一轮的顺序）；最大的新函数 `callModel` 249 行，其余 ≤ 218 |
| `createWorkspaceMutator` | 742 行 | **24 行**（装配）；`attachPatchMutations` 240、`attachCommandMutations` 404（9 样互相纠缠的状态，不拆） |
| `makeSession` | 856 行 | 774 行（只抽了 `fork`；`purge` / `startRun` / facet 要整份上下文，不拆，见更正 8） |
| ≥ 600 行的顶层函数 / 类 | 11 个 | **5 个**（`createEffectChain` 1060、`createMemoryHost` 991、`makeSession` 774、`createTaskBoardStore` 753、`subagentDispatcher` 678；各自「拆 / 不拆」的理由在 §2） |
| ≥ 300 / ≥ 150 行的顶层函数 | 25 / 57 | 31 / 79（大函数拆成许多 100–550 行的具名函数，它们各自进了统计；顶层函数总数 896 → 971） |
| 存储 `metadata` 强转（`as unknown as`） | 26 处（全仓 37） | 1 处（集中在 `encodeMetadata`；全仓 14） |
| 四个公开入口的导出名与种类 | 1095 / 5 / 1 / 11 | 逐名一致 |
| `Runtime` 成员标 `@internal` | 0 | 3（`random`、`assembled`、`defaults`） |
| 机械守卫 | 层方向无人查；环只查两两互指；barrel 一条正则 | 层方向、任意长度的环、barrel（AST）、Host 副作用调用点、公开面快照，共五类，`slot-wiring` 同时被修成不会空转 |

**改过的既有测试（都只改严、没有弱化）：** `runtime-slots.test.ts`（K1：两条改成只断言 `retry`）；`extension-seams.test.ts`（标题「十个槽」→「每个槽」）；`live-tree.test.ts`（G1 / G2 升级成更严的 AST 版）；**`slot-wiring.test.ts`**——它原来只读 `runtime.ts` 找「绕过 `slotImpl` 直接读 `slots.x.impl`」，P5 把那些代码搬走之后它会**空转通过**（只剩类型和编排，什么也扫不到），所以改成扫整个 `composition/core`，并加两条前提断言（槽声明表那一段必须找得到且只有一份、扫到的文件数不为零）；用在 `assemble-storage.ts` 里加一处裸读的变异验证过会红。`host-call-sites.test.ts` 的允许表随搬家改过两次，每次都是 G3 自己报出来的，改法是把例外从 `runtime.ts` 换到真正持有调用的新文件，没有加新的例外。P4 / Q10 之后允许表没有再变（`host/plugin` 是 Host 自己的实现，不在这张表里；`start-agent-run.ts` 的拆分没有新增任何 Host 调用点）。F10 / Q8 之后又改了三份结构类测试，**都跟着代码走、没有放宽**：`host-ports.test.ts`（Agent 循环那条出网窄口原来只盯 `loop.ts`；按阶段分文件之后窄口声明在 `loop-contract.ts`、用在 `loop-model-call.ts`，两个文件都进了表——盯的文件从一个变成两个）；`reachability.test.ts`（「引擎这一侧」原来读 `loop.ts` 一个文件，现在读 `agent/core` 下全部 `loop*.ts`，不改的话名字散到别的文件会误报红）；`host-call-sites.test.ts`（写盘与命令的调用点跟着 F10 移到 `mutate-patch.ts` / `mutate-command.ts`，出网调用跟着 Q8 移到 `loop-model-call.ts`，表里的例外换了位置，没有新增）。**本轮净增的测试**：`public-surface.test.ts`（含 Q5 的名单与诚实性）、`host-call-sites.test.ts`、`tauri-transport.test.ts`、`storage-metadata.live.test.ts`（Q6，18 条；现为 `host-storage-reads.live.test.ts` 的 `storage-metadata` 段），没有删除、也没有放宽任何既有测试的断言。

**对阶段 0 数字与结论的更正（我之前量错或说错的）：**

1. **环是 10 个模块，不是 5 个。** `agent, context, model, observability, orchestration, resource, runtime, session, source, tool`。初稿的解析漏了 `import("…")` 类型表达式；新守卫用 `ts.preProcessFile`（覆盖这种写法）一跑才量出来。多出来的边是 `model/core/types.ts` 里 `todo-changed` 事件的类型写成了 `import("../../agent/core/todo.js").TodoItem[]`（model → agent，内核层依赖引擎层），再加上 `session → observability` 和 `runtime/core/config.ts` 的聚合依赖。同理，层方向违规是 **6 条**（多出的就是这一条）、barrel 违规按新规则是 **7 条**。所以「只删 `runtime → agent` 与 `runtime → orchestration` 两条边就能破环」也是错的（§1.2 已就地更正）。
2. **Q9 的 C 档：8 个里只有 3 个该标 `@internal`。** 我把 `harnesses`、`findAgentStart`、`loadPolicySnapshot`、`idempotent`、`resourceLeases` 也划进了「不是需求定义的 App 能力」，核对分册后不成立：`findAgentStart` 在 `engines/agent/start-input.md` 里点名（幂等启动之后按键读回解析结果）；`loadPolicySnapshot` 是 `effect-policy/snapshot.md`「重启后按引用取回」的入口，审计要用；`harnesses` 是 `engines/orchestration/harness.md`「外部执行后端」的登记面；`idempotent`（`kernel/runtime/identity.md`）与 `resourceLeases`（`kernel/resource/gc.md`）是各自分册行为的原语，目前只有测试引用。标 `@internal` 会和分册打架，所以这 5 个划进 B 档、**没有标**；`random`、`assembled`、`defaults` 是诊断回显 / 基础设施，标了。你若认为 `idempotent`、`resourceLeases` 也该是内部，各加一行 `@internal` 并把名字挪到 C 档即可，测试会守着。
3. **G3 的数字：** 初稿写「22 个方法」，我列的类别加起来其实是 24，而且混进了取消 / 关闭 / 租约。实际守卫表是 14 个会改外界的方法（见上）。
4. **D1 只有一处是活的：** `extension-seams.test.ts:33` 的标题。`code-completeness.md:71` 那句「十个槽」是历史记录（当时确实是十个），已改成「当时的十个槽里有五个…」，没有改写事实。
5. **行数的账（P3 + P5 之后重量；P4 与 Q10 之后见上面度量表，那是现在的数）：** `createRuntime` 4642 → **18** 行，`createSystemToolRunner` 1820 → 103 行；≥600 行的顶层函数 11 → 10（两个出列，`startAgentRun` 整体搬走后以 `runtimeStartAgentRun` 的身份留在名单里，1868 行，现在是仓库里最大的函数）；但 ≥300 行 25 → 29、≥150 行 57 → 66、顶层函数总数 896 → 927——大函数拆成了许多 100–500 行的具名函数，它们各自进了统计。**行数不是进展的度量**，记在这里只为不让数字显得比实际好。
6. **Q10 的「九个会变的局部变量」实为七个。** 九个里 `rootRef`（只在准入那一段赋一次，之后是常量）和 `todoSeq`（只在待办那一个闭包里用）本来就不是共享的；真正被几个闭包共享着读写、需要收成显式状态的是 `currentRunId`、`character`、`currentPrompt`、`requestRunCancel`、`flushRunProgress`、`emitToRun`、`remindedChecks`。`composition/README.md` 里旧文字写的「九个」已改。
7. **Q6 不是「到处统一抛错」。** 审计 §5.5 把它写成「坏记录由静默读坏变明确的损坏错误」，落到 26 个点上，每一处的读法不同，统一抛错会让启动和扫描变脆：登记表按作用域列一遍整个种类，一条坏记录抛错会让所有作用域的读者一起失败；会话搜索本来就有 `unreadable` 这个「记一笔」的口子。所以按各处已有的约定处理（见上面 Q6 行），**没有统一的一刀切**；唯一一处故意让启动失败的是尝试账与血缘图——前者记着「派出没派出」，丢了它会让一次可能已经派出的调用看起来从没发生过。你若更想要扫描类的也一律失败，或想让血缘图坏了不挡启动，都是各改一处。

8. **F8 只抽了 `fork`，`makeSession` 其余是有意不拆。** 审计 §2 写「`fork` 与 `purge` 两块自成一体可出」；动手前逐块核对：`purge`（`purge` 58 行 + `previewPurge` 32 行）要读写 `makeSession` 的整份上下文（事件账顺序、会话状态、各个 facet 的清除、墓碑），抽出去就得把整份上下文来回传——正是 §3.6「不该拆」的判据；`startRun`（157 行）是会话写主人的主链，留下。`fork` 只用 `committedRuns()`、`assertActive()`、回放、条目、开新线、摘要器这几样**取值的方法**，所以只抽了它。`makeSession` 856 → 774 行，仍在 ≥ 600 行的名单里；这是结论，不是遗漏。
9. **Q8 不是纯搬家：阶段边界各多一个微任务回合，这一点没法避免。** 前面几刀（P3、P4、Q10）之所以能做到「微任务次数不变」，是因为搬走的是整段函数体、或者每个 `await` 都留在编排里。循环不行：一轮里三十来个 `await`（原函数共 44 个，轮次体里 30 个）散在各处，拆成异步阶段之后，**每个阶段函数返回时，调用方要多等一个微任务回合才继续**——这是 JS 里 `await` 一个 `async` 函数的语义，不是写法问题；要保持不变只有写成 generator 蹦床，那是更差的代码。所以我没有说「行为不变」，而是量了它。**量法**：在 `agent-loop` 槽里装旧循环（HEAD 里 `loop.ts` 原样），同一份随机场景分别交给新旧循环，比较两边的事件序列、送上线的每一个请求体（去掉随机 id 之后的哈希）、终态；场景覆盖：纯回答、工具调用（含并排多个）、未声明的工具名、明文写成的工具调用、被输出上限截断、空答复、拒答、思考块（Anthropic 协议）；失败后的重试与备选目标；软压缩与溢出压缩（摘要器成功 / 失败 / 太长）、窗口硬上限、微压缩；输出 / 输入护栏；轮次 / token / 工具次数预算；提示缓存档；外加在事件回调里**同步**注入的转向、打断转向、暂停、停止、取消、换模型。**结果：** **不带控制命令的场景共 5500 个**（第一版工具 3000 个，加上 Anthropic 协议 / 窗口硬上限 / 微压缩 / 续跑选项之后的最终版 2500 个）：事件序列、每个请求体的哈希、终态逐条一致，**不一致 0 个**（最终版的终态分布：失败 1414、完成 1016、绊停 43、熔断 9，另有 18 个场景在启动时就被 `CONTEXT_BUDGET_EXCEEDED` 拒了——窗口上限设得小到装不下开场的那一段，两边都一个事件没有）。**带同步注入控制命令的场景 2500 个：不一致 7 个**（终态分布：失败 1436、完成 864、取消 139、绊停 32、熔断 7、启动被拒 22）；另一版工具上的 1500 个场景是 5 个不一致，同一类。两边的不变量（终态只有一个且是最后一个事件、同一个调用没有两条结果）违反数完全相同（旧 / 新：不带控制 18 / 18、带控制 22 / 22），而且**违反的恰好就是上面「启动被拒、一个事件也没有」的那几个**——新循环没有新增任何违反；超时 0 个。 **可见的后果只在「控制命令与另一条异步链在同一个同步回调里并发注入」时出现**：新循环比旧循环晚一个微任务回合走到「读回复」的第一个停机检查，取消 / 停止恰好在这一拍之间生效时，旧循环还会多走几个同步步骤（多发一条 `model-response-repair` 事件，或给明文提升出来的调用补一条占位结果）才看到它；同一个回调里先转向再取消时，旧循环里转向那条记录赶在 `cancelled` 之前落账，新循环里 `cancelled` 先到、转向收到 `RUN_NOT_RUNNING`；暂停时 `agent-control:pausing` 与一条修复事件的先后对调。**每一例两边送上线的请求体都逐个相同、终态也相同。**真实 Host 上这几条链各是一次磁盘 / IPC 往返，**我没有复现出这类差别（相关 live 测试全过），但也没法穷举证明它不会出现**。你若认为这个差别不可接受，退路是保留 `LoopState` / `TurnState` / `LoopScope`、模型边界、压缩、解析器回调、`settleReply` 这些**不引入新边界**的部分（模型边界和压缩本来就是原来的闭包，调用点不变），只把四个异步阶段（发出前的检查、调模型、没有工具调用的收尾、跑工具）放回骨架——代价是 `driveAgentLoop` 回到约 750 行。
10. **`agent/README.md` 里「循环为什么这么长」那一节的数字早就过时了**（写着 `runAgentLoop` 415 行，实际是 1393 行）；这一节按新结构重写，保留了它的判据——目标链那一段是**一个不可分的算法**，所以 `callModel` 仍是一个函数。

### 0.5 验证（2026-10-01，F10 / F8 / Q8 之后的最终状态）

| 梯级 | 结果 |
|---|---|
| 类型 | `tsc -p tsconfig.typecheck.json` 通过 |
| 构建 | `pnpm --filter @prologue/sdk build` 通过（含 `.d.ts`）；P3 的 `system-tools*.ts`、P5 的 `assemble-*.ts` / `runtime-*.ts`、P4 的 `node-{credentials,network,dispatch,checkpoints,processes}.ts`、Q10 的 `agent-run-*.ts` / `start-agent-run.ts`、F10 的 `mutate-{contract,context,patch,command}.ts`、Q8 的 `loop-{contract,state,boundary,compaction,model-call,reply,tools}.ts` 的 `.js` / `.d.ts` 都生成了；`agent/core/index.d.ts` 从 `loop-contract.js` 转出 `AgentLoop` / `AgentLoopInput`，公开入口的导出名与种类仍与 HEAD 逐名一致（`public-surface.test.ts`） |
| 相关测试 | Q8：agent / loop / 压缩 / 控制 / 子 Agent / 熔断 / 护栏 / 槽等 55 个文件 463 条（含真实 Node Host 的 live 和真实 MiniMax 的 `s2-readonly-agent.live`：两种协议各一条，29 秒）；F10 / F8：写入 / 补丁 / 命令 / 检查点和会话 / 分支 / 清除相关各文件（含真实 Node Host 的 live）；结构类守卫 `live-tree`、`public-surface`、`host-call-sites`、`host-ports`、`reachability`、`slot-wiring`、`extension-seams`、`runtime-slots` 全过；`storage-metadata.live` 18 条（现为 `host-storage-reads.live` 的 `storage-metadata` 段） |
| 全量 `vitest run` | **`--maxWorkers=4`：320 个文件，318 个通过，3630 条里 3622 条通过，8 条失败，全在两个已知机器相关的文件里**（`workspace-watch.live` 6 条里 5 条、`computer-use.live` 11 条里 3 条）；类型检查无错误；`packaged-consumer.test.ts`（干净包上的公开入口）通过；用时 165 秒。这一次全量是在三刀都装好之后、本机同时还在跑差分测试（负载平均 6–8）时跑的；F10 / F8 / Q8 三刀各自做完时的全量只在受影响的文件范围内重跑 |
| 失败的归因 | `computer-use.live`：夹具等真 Chrome 加载页面超过 10 秒（`chrome target did not load its requested document`，每次是不同的一条）；`workspace-watch.live`：macOS 文件事件（`fseventsd`）。`computer-use.live` 在干净的 HEAD 上同样会失败；`workspace-watch.live` 单独跑、本机不忙时两边都全过，全量并行时红是负载拖慢了文件事件（上一轮 A / B 里 HEAD 也失败过 1–2 条）。交替 A / B 见下一行 |
| A / B | 本轮当前树与干净 HEAD 交替各跑 3 轮：`workspace-watch.live`（6 条）当前树失败 0 / 0 / 0 条、HEAD 失败 0 / 0 / 0 条（单独跑、本机不忙时它全过；全量并行时那 5 条红是文件事件被负载拖慢）；`computer-use.live`（11 条）当前树失败 3 / 1 / 0 条、HEAD 失败 2 / 0 / 0 条（A / B 只记了条数，没有逐条记信息；全量那次的三条都是夹具的 `chrome target did not load its requested document`）。与上一轮合并，`computer-use.live` 共 9 轮：当前树 13 条次、HEAD 12 条次（各 99 条用例次），差别在噪声里。上一轮（P5 之后）的对照：当前树与干净 HEAD 交替各跑 3 轮 `computer-use.live`（11 条）：当前树失败 3 / 2 / 3 条、HEAD 失败 2 / 2 / 2 条，全是同一个夹具错误；`workspace-watch.live`：当前树 1 / 1 / 1 条、HEAD 1 / 2 / 1 条。**HEAD 上没有整套全量对照**：那份临时工作树没有 `dist/`，要子进程加载构建产物的测试会因找不到模块而失败，不是有效对照 |
| 差分（Q8，一次性） | **不带控制命令的场景共 5500 个**（第一版工具 3000 个，加上 Anthropic 协议 / 窗口硬上限 / 微压缩 / 续跑选项之后的最终版 2500 个）：事件序列、每个请求体的哈希、终态逐条一致，**不一致 0 个**（最终版的终态分布：失败 1414、完成 1016、绊停 43、熔断 9，另有 18 个场景在启动时就被 `CONTEXT_BUDGET_EXCEEDED` 拒了——窗口上限设得小到装不下开场的那一段，两边都一个事件没有）。**带同步注入控制命令的场景 2500 个：不一致 7 个**（终态分布：失败 1436、完成 864、取消 139、绊停 32、熔断 7、启动被拒 22）；另一版工具上的 1500 个场景是 5 个不一致，同一类。两边的不变量（终态只有一个且是最后一个事件、同一个调用没有两条结果）违反数完全相同（旧 / 新：不带控制 18 / 18、带控制 22 / 22），而且**违反的恰好就是上面「启动被拒、一个事件也没有」的那几个**——新循环没有新增任何违反；超时 0 个。 这是一个临时工具，不进仓库：它在 Memory Host 上证明事件序列与请求体一致，**不是真实 Host 的证据**；真实 Host 的证据是上面的 live 测试。方法见更正 9 |
| 机械比对与负例 | F10 48 处 / F8 33 处 / Q8 118 处逐条相同，注释一条不少（Q8：172 → 224，新增的 52 条是新文件和新类型的说明）；各自注入的改动 9 / 9、8 / 8、58 / 58 抓得到。对比器对 Q8 额外做了三件事：原函数的每条语句必须出现在**指定的**新函数里（不是随便哪里）、阶段里的 `return` / `continue` 与 `end` / `next` 互相还原、骨架的语句序列与各格的类型和初值逐条对 |
| 真实存储 | 同 Q6 那一次（本轮没有再动存储；用本机真实存储检验的结果：会话 3690、幂等账 2914、血缘图 2、权限快照 1、尝试账 1，0 条被拒） |
| 未跑 | Postgres / MySQL、Tauri 桌面 App（Rust 单元测试 P4 那一次跑过；本轮 F10 / F8 / Q8 没有改 Rust，也没有拉起 App）、Windows、真实公网（只有 MiniMax 那一份 live 走了真实网络） |

## 1. 边界与分层

### 1.1 层方向（B1）

README 把 29 个模块分为内核层 8、引擎层 3、模块层 17、测试替身 1，但没有任何测试检查层与层之间的依赖方向。不含装配根 `composition`（它本来就依赖所有模块），内核层对其它层的依赖共 10 对：

| 依赖 | 文件:行 | 值 / 类型 | 判定 |
|---|---|---|---|
| effect-policy → host | `chain.ts:1`、`rules.ts:2`、`stored-policy.ts:13` | 类型 + 纯函数 `describeSandboxGrants` | 合法：消费 Host 的 Port 合同 |
| model → host | `model/core/adapter.ts:2` | 纯函数 `isLoopbackHost` | 合法 |
| resource → host | `bind.ts:2`、`intake.ts:2`、`stored-resource.ts:6` | 类型 | 合法 |
| runtime → host | `scope.ts:10`、`capability.ts:2` | 类型 + `isCapabilityPresent` | 合法 |
| session → host | `rewind.ts:6`、`run-journal.ts:4`、`session.ts:9`、`run.ts:1,8` | 类型 | 合法 |
| session → observability | `session/core/objective.ts:2` | 类型 `CompletionEvidence` | **越层**：类型应下沉到 session 或 kernel |
| model → agent | `model/core/types.ts:266` | 类型（`import("../../agent/core/todo.js").TodoItem[]`） | **越层**（初稿漏了，新守卫量出来的） |
| runtime → agent | `runtime/core/config.ts:6` | 值（`DEFAULT_*`） | **越层**，见 B2 |
| runtime → orchestration | `config.ts:18` | 值 | **越层**，见 B2 |
| runtime → delivery | `config.ts:8` | 值 `DEFAULT_DELIVERY_LIMITS` | **越层**，见 B2 |
| runtime → source | `config.ts:27` | 值 `DEFAULT_SOURCE_LIMITS` | **越层**，见 B2 |

所有指向 `host` 的边都落在 `host/core/index.js`——Host 的合同与它的纯函数。「跨模块只走 Port」本来就要求这样依赖，所以应当把规则写成：

> 内核层模块只可依赖 `kernel`、同层模块，以及 `host/core`（Port 合同）；模块层不得依赖引擎层；`host/plugin` 只有装配根与入口可依赖。

这条规则按现状需要 6 条存量例外（2 个类型 + 4 个值 import），**已全部清零**；规则文本已按你的批准写入 `architecture.md` §13（Q1）。

### 1.2 模块环（B2；初稿作「5 模块环」，实为 10 个模块，见 §0.4 更正 1）

现存的模块级强连通分量（含 `import type`）只有一个。**初稿量到的是 agent、orchestration、runtime、session、tool 这 5 个模块（实为 10 个：另有 context、model、observability、resource、source），下表是那 5 个模块里的边**，两条回路共用 `runtime`：

| 边 | 文件:行 | 值 / 类型 | 方向 |
|---|---|---|---|
| runtime → agent | `runtime/core/config.ts:6` | 值 | **向上** |
| runtime → orchestration | `runtime/core/config.ts:18` | 值 | **向上** |
| agent → tool | `agent/core/loop.ts:53` | 类型 | 向下 |
| tool → runtime | `tool/core/catalog.ts:2`、`tool/core/system.ts:1` | 值 + 类型 | 向下 |
| orchestration → session | `orchestration/core/subagent.ts:7` | 类型 | 向下 |
| session → runtime | `session/core/recovery.ts:3`、`records.ts:4` | 类型 | 向下 |

**根因只有一个：** `runtime/core/config.ts`（424 行）是整棵 `ModuleConfig` 配置树的聚合器，所以它要 import 各模块的 `DEFAULT_*`；而 `runtime` 是内核层。`AGENTS.md` §3.7.3 自己也记着这个张力：「tool / agent / session 那几项……默认从这里 import 回去会成环，所以那几个数落在配置表里」——也就是为了躲这个环，把几个模块的默认数字抄进了 runtime 的表里。

**修法（两步，零行为变化）：**
1. `tool/core/catalog.ts:61` 的 `maxTimeoutMs: DEFAULT_MODULE_CONFIG.tool.maxTimeoutMs` 是整个仓库里 `runtime` 之外对 `DEFAULT_MODULE_CONFIG` 的**唯一**引用；改为 `tool` 自己的默认值。
2. 把聚合器 `config.ts` 上移到装配根（`composition`，它本来就可以依赖所有模块），各模块的 `DEFAULT_*` 回到各自模块。`ModuleConfig`、`resolveModuleConfig` 的使用者只有 `runtime` 的 3 个文件和 `composition` 的 1 个文件；公开名字不变。

~~删掉 `runtime → agent` 与 `runtime → orchestration` 两条边后，剩下的 4 条向下的边不再成环。~~ **更正：** 只删这两条不够。实际还要断 `model → agent`（`TodoItem` 归 `model`）、`session → observability`（`ObjectiveEvidence` 归 `session`），以及 `config.ts` 对其余模块的聚合依赖（整个文件上移装配根）。守卫现状：`live-tree.test.ts:208` 的「模块之间不成环」只比较 `edges.get(b)?.has(a)`，即只查 A↔B 两两互指，**永远查不出长度 ≥3 的环**。

附：文件级另有 3 个类型环，都在单个模块内——composition（`surfaces.ts` ↔ `session-surface.ts` ↔ `runtime.ts`，会随 F1 拆分消失）、resource（`stored-resource.ts` ↔ `publish.ts`）、effect-policy（`rules.ts` ↔ `posture.ts`）。影响小，随各自模块的整理处理。

### 1.3 barrel 守卫与 composition 豁免（B3）

`live-tree.test.ts:157` 的「跨模块只从对方的 barrel 进」是一条匹配 `from "../../x/(core|plugin)/y.js"` 的正则：只认两层相对路径，不认更深的相对路径、不认动态 `import()`；`composition` 与 `testing` 整体豁免。

实测除 composition / testing / 入口外没有任何绕行，守卫目前有效。但被豁免的两处并不干净（共 12 处）：

| 来源 | 目标 | 处数 | 性质 |
|---|---|---|---|
| composition | `session/core/{session,rewind,search,objective}.js` | 6 | **纯偷懒**：`session/core/index.ts` 已导出 `createSession`、`openSession`、`judgeObjective`、`rewind`、`searchSessions` |
| composition | `model/plugin/{typesafe-systemone,registry}`、`mcp/plugin/{stdio,http}`、`source/plugin/registry` | 5 | 装配根接线适配器，本职，应保留 |
| testing | `host/core/workspace-path.js` | 1 | 测试笼子复用生产的路径规则（§3.5.3），合理；可改为从 barrel 导出 |

**建议：** 改成 AST 检查（任意相对深度、`import` / `export … from` / 动态 `import()`），composition 的豁免收窄到 `*/plugin/*`，先把那 6 处改走 barrel。

### 1.4 TS 与 Rust 的合同对照（B4，推翻基线）

基线据 `live-tree.test.ts` 里「两边分开编译曾栽三次」的注释，要求核实有无机械对照。**有，而且很全：** `tauri-contract.test.ts` 共 11 条测试（10 条机械对照，外加 1 条确认两边都解析出了东西）——JS 叫的每个命令名 Rust 都有；JS 传的每个键 Rust 都有对应参数，反向也成立；Rust 注册的命令 JS 全用得上；`build.rs` 声明与 `generate_handler!` 一字不差；每个命令都有生成的权限文件；JS 解码器要的每个字段 Rust 结构体都有；寻址片段字符集两边一致；默认权限档不含改文件和跑命令。Rust 侧 48 个 `#[tauri::command]` 与 `build.rs` 的 48 条对得上。`live-tree` 里那段注释是历史，防护已补上，建议改措辞。

### 1.5 其它

健康：无不可达文件；文件级无值 import 环；`live-tree.test.ts:194` 的时钟 / 随机源不变量成立（src 里 `Math.random` 仅 `runtime/core/random.ts`，`new Date(clock.wallTimeMs)` 是用 Host 读数格式化，不是读系统钟）；测试 252 个文件走公开入口，58 个直取内部（`kernel` 占 39）。

## 2. 巨型函数：11 个逐个结论

全量：顶层函数 / 类跨度 ≥150 行 57 个，≥300 行 25 个，≥600 行 11 个。本仓顶层 `class` 只有 8 个，所以「巨类」按闭包工厂函数量。

**一条规律：** 11 个里有 9 个是「工厂函数返回一个大对象字面量」，体量集中在那条 `return { … }` 里。成员少而每个都长的（F8、F9、F10）是在聚合一个写主人，不该硬拆；成员多、各自短、互不共享状态的（F2、F7）才是该拆的。判据取 §3.6 的两端：该拆 = 同时是写主人 + I/O + 编排 + 策略；不该拆 = 拆开要整份上下文来回传。

| # | 函数（文件:行） | 行数 | 量到的形状 | 结论 | 缝 / 理由 | 风险与前置 |
|---|---|---|---|---|---|---|
| F1 | `createRuntime`（`composition/core/runtime.ts:1481`） | 4642 | 体内 133 条语句；`runtime` 对象字面量 3015 行（65%）共 77 成员；**其中 `startAgentRun` 一个成员 1800 行、捕获 62 个外层局部变量**；其余成员都 ≤117 行；另有 `sharedSystemToolDeps` 291 行、`sessionDeps` 131 行，已是「依赖包」写法 | **拆 ✔（P5；`startAgentRun` 内部再拆是 Q10）** | ① `startAgentRun` 出去成 `composition/core/start-agent-run.ts`——它内部已分段：`builtinRunner` 394 行 / 捕获 23、`run` 317 行 / 捕获 19、`dispatchChild` 82 行 / 捕获 8，各自成具名函数；依赖沿用现成的「依赖包」写法分组，不引入容器。② 两个依赖包的构造器出去。③ `connectMcp`（117）、`parseDocument`（104）、`listOpenWork`（92）、`shutdown`（78）按关注点各一个并列文件。目标：`createRuntime` 只剩顺序与依赖传递 | 高（中心）；前置 G1–G4 + 全量测试；一批一个主题。**→ 已执行（P5，见 §0.4）：** `createRuntime` 18 行；`startAgentRun` 整体移出、内部**没有**再拆——重新量过，三个闭包各捕获 29 / 29 / 20 个 Run 级变量，九个 Run 级变量会变，拆开要先收成显式的运行状态（Q10） |
| F2 | `createSystemToolRunner`（`composition/core/system-tools.ts:371`） | 1820 | `run` 一个函数 1391 行，是 47 个分支的 `switch (registration.name)`，分支行数中位数 19，最大 `board-report` 139、`session-inject` 126、`surface-act` 99、`run-command` 92；只捕获 9 个外层 helper | **拆 ✔（P3）** | 一张伪装成 `switch` 的分派表，耦合极低。按工具族（board / session / command / surface / web / image…）拆成处理函数并列文件，`run` 保留分派；工具名是闭集，不是 strategy registry | 低到中；零行为变化；每个分支已有工具级测试 |
| F3 | `driveAgentLoop`（`agent/core/loop.ts:319`） | 1393 | 体内一个 826 行的 `for turns` 单循环，32 条直接语句：调模型 `try`（77）+ `parserEmit`（69）/ 处理工具目标（221）/ 无工具调用的收尾（173）/ 待发事件（96）；四阶段共享 35 个状态变量；`compactOnce` 173 行 / 捕获 8 | **有条件拆 → 拆 ✔（Q8，经你授权）** | 拆开要整份状态来回传，是「不该拆」的判据。**前置：先把 35 个循环状态收成一个具名 `LoopState`**，再按四阶段与 `compactOnce` 拆并列文件。**做法与一处必须说明的差别见 §0.4 Q8 行与更正 9** | 高（Run 唯一写路径；挂着 Agent 循环 `[~]` 的两个待决项，那两项没有碰）；建议最后做，先问你（Q8）——你授权了 |
| F4 | `createEffectChain`（`effect-policy/core/chain.ts:357`） | 1060 | 返回对象 391 行 / 19 成员，最大 `dispatch` 85；其余是共享状态的助手，枢纽 `held`×10、`book`×9、`persist`×7、`view`×5；最长 `hydrateOne` 138、`pendings` 98、`answerOne` 80 | **不拆（本轮）** | 它是「副作用单链」的唯一写主人，状态机的所有成员共享 5 个枢纽。可选的未来缝：恢复 / 水合（`hydrateOne` + `readRecovery` + 两个 `*RecoveryIssue`）；等守卫就位且有真实需求再议 | 安全核心，不为整理而动 |
| F5 | `createMemoryHost`（`testing/api/memory-host.ts:213`） | 991 | 返回对象 854 行 / 45 成员，最大成员 71 行（8%），均匀分布 | **不拆** | 44 方法 Host 合同的测试替身，宽度来自合同；不是生产风险 | — |
| F6 | `NodeMutation`（`host/plugin/node-mutation.ts:154`） | 909 | 29 成员；三簇：检查点（15 成员 / 402 行）、交互 + 后台（7 / 200）、补丁；`runCommand` 一个 174 行 | **拆 ✔（P4）** | 三个职责：检查点存储 / 命令与交互进程 / 补丁。Host 是最终强制者 | 中；须真实 Host 证据：`workspace-mutate.live`、`patch-guards.live`、`checkpoint-*.live`、`command-control.live` |
| F7 | `createNodeHost`（`host/plugin/node.ts:281`） | 873 | 返回对象 756 行 / 44 成员；**`executeModelNetwork` 288 + `prepareModelNetwork` 97 = 385 行（51%）只捕获 6 到 7 个局部变量**；凭据四方法约 110 行 | **拆 ✔（P4）** | 模型网络路径 → `node-network.ts`，与已拆出的 `NodeIntake`、`NodeStorage`、`NodeWorkspace`、`createNodeLeases` 同一写法；凭据四方法可并列 | 低到中；`host-secrets.live`、`network-dispatch-authority.live` 等 |
| F8 | `makeSession`（`session/core/session.ts:357`） | 856 | 返回对象 636 行 / 28 成员；`startRun` 157、`fork` 97（捕获 3）、`purge` 58 + `previewPurge` 32；枢纽 `assertActive`×10、`assertNotPurged`×7、`order`×5 | **部分拆 → 只抽了 `fork` ✔（F8）** | `fork` 与 `purge` 两块自成一体可出；`startRun` 与会话写主人留下。**动手前核对：`purge` 其实要整份上下文，没有抽，见更正 8** | 低到中 |
| F9 | `createTaskBoardStore`（`orchestration/core/taskboard.ts:374`） | 753 | 返回对象 517 行 / 13 成员，4 个共享 helper（`view`、`save`、`announce`、`guard`）；`admit` 154 行 | **不拆** | 单一写主人，拆开要整套上下文；可选：`admit` 的图校验抽成纯函数 | — |
| F10 | `createWorkspaceMutator`（`workspace/core/mutate.ts:332`） | 742 | 返回对象 557 行 / 18 成员，三簇：补丁与路径（`preparePatch` 84、`applyPatch` 84、`changePath` 43）、命令（`runCommand` 93、`prepareCommand` 71、`startBackground` 51）、交互（`openInteractive` 28、`writeInteractive` 26）；共享 `rootRef`、`gated`、`runIdNow`、`boundOrigin`、`assertMayMutate` | **拆（中）→ 拆 ✔（F10）** | 按三簇拆，5 个枢纽收进一个小上下文对象 | 中；effect 链证据（`workspace-mutate.live` 等） |
| F11 | `subagentDispatcher`（`composition/core/surfaces.ts:395`） | 678 | 返回一个 544 行的异步闭包，`deps` 已是显式依赖对象；闭包体 34 条直接语句，其中一个 315 行的 `try` | **不拆为新文件** | 一个「派出一个孩子」的完整用例；内部可把选工作区 / 收窄沙箱 / 认领命名成同文件函数（可选） | — |

**本轮建议拆的：** F1、F2、F6、F7、F10，部分 F8；**本轮不动：** F3（先问你）、F4、F5、F9、F11。**后来经你授权，F3、F8（`fork`）、F10 也做了，见 §0.4；F4、F5、F9、F11 仍不动。**

## 3. 调用链与副作用单链

`PrologueHost` 合同共 44 个方法。基线时我按名字只列了 10 个「有副作用」的，这次按合同语义列全，有 24 个（初稿写作 22，算错了）：凭据 3（写 / 替换 / 删）、模型网络 2（`executeModelNetwork`、`cancelModelNetwork`）、派出栅栏 3、文件 3（`applyPatch`、`changePath`、`rewindToCheckpoint`）、命令与交互进程 7、租约 4、`openLog`、`intake`。其余是只读与观测。其中取消 / 关闭只会让副作用变少，租约是协调状态，`openLog` 与 `intake` 没有调用点，所以 G3 只收剩下的 14 个，见 §3.4。

### 3.1 逐点结论

| 方法族 | 调用点 | 经过的门 | 结论 |
|---|---|---|---|
| 派出栅栏 `openDispatch` / `closeDispatch` / `settleDispatch` | `effect-policy/core/chain.ts:1233 / 1254,1260 / 1300`（`input.authority`） | 它自己就是门 | ✅ 唯一调用者 |
| 补丁与路径 `applyPatch`、`changePath` | `workspace/core/mutate.ts:662 / 714`；`composition/system-tools.ts:778` 经 `mutatorOf()` | 都在 `input.effects.dispatch(effect.ref, { recheck, run })` 回调内（`mutate.ts:654-662` 可见） | ✅ |
| 命令 `runCommand`、`startBackgroundCommand` | `workspace/core/mutate.ts:1051 / 867`；`composition/system-tools.ts:949` 经 `mutatorOf()` | 同上（`mutate.ts:1040-1054` 可见） | ✅ |
| 取消命令 `cancelCommand` | `mutate.ts:486,967`；`composition/runtime.ts:2641`（Run 取消）、`:6045`（shutdown） | 控制动作，不新增副作用 | ✅ |
| 检查点回退 `rewindToCheckpoint` | `workspace/core/checkpoint.ts:277` | Host 合同注释：「回退本身也是一次受控动作，由调用方过门」 | ✅ |
| 交互进程（MCP 之外） | `workspace/core/mutate.ts:896,928,942,962` | effect 链 | ✅ |
| **交互进程（MCP stdio 传输）** | `composition/core/runtime.ts:3930-3938` 把 Host 的交互进程能力原样交给 `mcp/plugin/stdio.ts:133,174,209,370,388,479` | **Host 的沙箱档位**，不过 effect 审批。探针 P2：`read-only` 档位下 `connectMcp` 被拒 `COMMAND_DENIED`，`workspace-write` 才连得上 | ⚠️ 例外，措辞需写明（见 K3） |
| **hooks 的命令与 HTTP 传输** | `hooks/plugin/transport.ts:102`（`commandHook(port, spec)`，公开工厂，App 把 host 传进来）、`:199` | **Host 的沙箱与硬拒绝**（`hook-transport.live.test.ts:97` 证明 `rm` 被拒），不过 effect 链 | ⚠️ 例外；分册措辞有歧义（见 K2） |
| **skill 的 git 抓取** | `skill/plugin/git.ts:149,160,171`（`createGitSkillFetcher({ port })`，公开，3 个消费者在用） | App 传入的 port | ⚠️ App 驱动，非模型驱动 |
| 凭据 `writeCredential` / `replaceCredential` / `deleteCredential` | `composition/core/runtime.ts:4054 / 4060 / 4066`（`runtime.credentials`，App 驱动）；`mcp/plugin/oauth-node.ts:184,185,250`（见 §3.2） | App 驱动 | ✅ 按设计 |
| 租约 | `workspace/core/mutate.ts:648,654,678`（补丁）；`orchestration/core/claim.ts:125,146,151`（任务认领） | 协调状态，非外部副作用 | ✅ |
| 出网 `executeModelNetwork`（12 处） | 模型：`agent/core/loop.ts:1232`（+ 取消 813、820、1228、1245）、`composition/model-response.ts:36`、`runtime.ts:1809`、`runtime.ts:4119`（`probeModel`）；联网搜索：`composition/search.ts:115`；语音：`speech.ts:162,249`；`hooks/plugin/transport.ts:199`；`mcp/plugin/http*` | 由 Host 按 `channel` 分类放行；审批在工具层（抽样 `search.ts:100-118`，研究场景 live 证明「搜一次、抓一页都要点头」） | ✅ |

### 3.2 结论

所有**可由模型驱动**的外部副作用都在 effect 链回调内。链外只有四类——App 驱动的凭据、MCP stdio 传输、hooks 传输、skill 的 git 抓取，它们都由 Host 的沙箱档位与硬拒绝兜底，并非无门，但**不过审批与回执**。需要裁决的是分册措辞：`hooks/transport.md:15,27`、`hooks/bus.md:15` 写「同样过门」「命令型钩子也要过门」，实现是 Host 门而不是 effect 链（Q4）。

### 3.3 `oauth-node.ts`（C4）

`mcp/plugin/oauth-node.ts` 是整个 src 里唯一「公开入口不可达、只有测试引用」的文件，也没有被任何 barrel 转出。它读写 Host 凭据（`oauth-node.ts:184,185,250`）。要么导出（若 Node App 要用 OAuth 加 Host 凭据），要么标为测试夹具，要么删除（Q7）。**你选了不动、写明现状，已写进 `mcp/README.md`。**

### 3.4 守卫 G3

**已立（`host-call-sites.test.ts`）。** 把上表固化成「Host 副作用方法的允许调用文件」白名单：14 个会改外界的方法 × 允许文件（派出栅栏 3、写盘与后台命令 4、命令与交互进程 3、出网 1、凭据 3）；新增调用点必须在白名单加一行，并写明它过哪道门或为何免；表里不再调用的文件也会红，例外只减不增。白名单按文件而不是接收者，因为 `Mutator` 上有同名方法（`mutatorOf().applyPatch` 不是 Host 调用）。这属于 AGENTS §6.8 允许的「安全硬禁令」扫描。

## 4. 对外暴露面

### 4.1 公开入口

| 入口 | 导出名 | 说明 |
|---|---|---|
| `@prologue/sdk`（`index.ts`，1267 行） | 1095（类型 730、值 365） | orchestration 134、model 93、session 73、context 73、mcp 68、agent 52、effect-policy 48…… |
| `/node` | 5 | |
| `/tauri` | 1 | |
| `/testing` | 11 | |

真实消费者对主入口共导入 **71 个不同名字（值 21、类型 50），占 6.5%**；另从子路径导入 `createNodeHost`、`createTauriHost`、`createMemoryHost` 各 1 个。被 ≥3 个消费者共同导入的有 19 个（`createRuntime`、`Runtime`、`ExactRef`、`ModelEvent`、`Effect`、`ScenarioPack`、`ToolRunner`、`installSkill`、`createGitSkillFetcher`…）。消费者没有任何一个导入已被移除的名字。

公开消费者测试（`public-consumer.typecheck.ts` + `packaged-consumer.test.ts`）只覆盖其中 13 个名字。

### 4.2 `Runtime` 接口的 77 个成员（S2）

| 组 | 数量 | 成员 | 处置建议 |
|---|---|---|---|
| **A 真实消费者在用** | 39 | `identity`、`state`、`ledgerFailures`、`capabilityReport`、`assembly`、`store`、`resources`、`hooks`、`skills`、`mcp`、`connectMcp`、`disconnectMcp`、`boards`、`delivery`、`background`、`waits`、`characters`、`subagents`、`memory`、`memoryCandidates`、`adoptMcpTools`、`discoverSkillsIn`、`beginIntake`、`effects`、`queue`、`images`、`typesafe`、`listOpenWork`、`parseResource`、`tools`、`createToolInvoker`、`createSystemToolRunner`、`createMutator`、`startAgentRun`、`readClock`、`credentials`、`sessions`、`workspace`、`shutdown` | 事实上的公开契约；`store` 被 5 个消费者全部使用，**不能下架** |
| **B 公开能力，暂无消费者**（分册定义的能力，或它的原语；更正后含 `harnesses`、`findAgentStart`、`loadPolicySnapshot`、`idempotent`、`resourceLeases`） | 35 | `capabilities`、`usage`、`usageEntries`、`models`、`probeModel`、`goals`、`memoryInbox`、`artifacts`、`sources`、`extractFromSource`、`ingestWebPage`、`ingestSourceFrom`、`readMcpResource`、`readMcpPrompt`、`collections`、`migrate`、`functions`、`runFunction`、`replayFunction`、`inspectFunction`（113-7 `PL-07` 删）、`heartbeats`、`webSearch`、`speech`、`surfaces`、`parseDocument`、`collectResources`、`acceptInjection`、`restorePendings`、`posture`、`systemTools`、`harnesses`、`findAgentStart`、`loadPolicySnapshot`、`idempotent`、`resourceLeases` | 保留；都有测试 |
| **C 基础设施 / 诊断回显** | 3（初稿列 8 个，核对分册后更正，见 §0.4 更正 2） | `random`、`assembled`、`defaults` | **已标 `@internal`**；`public-surface.test.ts` 守着档位与标注一致 |

77 个成员里没有任何一个同时「无文档、无测试、无消费者」。**但也没有任何文档把 `Runtime` 的成员列为契约**：需求分册按模块写能力，几乎不出现 `runtime.<成员>` 的写法（`sessions` 在测试里出现 688 次、在文档里 0 次）。代码里的接口就是事实上的 API。

### 4.3 52 个「已做、已测、未接线、无消费者」的积木（S3）

公开入口里「仅测试引用」的 55 个名字，扣掉被消费者导入的 3 个（`collectRun`、`installSkill`、`createGitSkillFetcher`），剩 52 个分布在 16 个模块：orchestration 9（`createRefineEngine`、`planGoals`、`planTasks`、`verifyAcceptance`、`createClaimRegistry`…）、observability 7、mcp 5（`createMcpAuthStore`、`startAuthorization`…）、data-source 5（`createDataSourceRegistry`、`runMutation`…）、session 4、context 3、skill 3、scenario-pack 3（`OFFICIAL_CODING_PACK`…）、plugin 3、hooks 3、effect-policy 2、agent 2、app-data 2、memory 2、model 1、delivery 1。它们是独立的能力积木，没有接到 `Runtime` 上，也没有消费者。

另有 8 个公开名字除定义外**无任何引用**：`stdioHandshake`、`httpHandshake`、`DeferrableToolSpec`、`OwnerScope`、`conversationToMessages`、`BranchSummarizer`、`SkillBodyReader`、`BuiltInStrategy`；此外还有 35 个被公开入口转出的「值」无人使用（其中 `stdioHandshake`、`httpHandshake`、`conversationToMessages` 与上面重叠，其余 5 个是类型），多为 `DEFAULT_*` / `MAX_*` 常量，完整名单见 §5.1。**你选了保留并标 `experimental`（Q5），已做，见 §0.4。**

### 4.4 `CreateRuntimeInput` 的 25 个顶层选项（S4）

`app`、`host`、`require`、`network`、`randomSeed`、`preset`、`posture`、`posturePreset`、`rules`、`permissionMode`、`config`、`slots`、`defaults`、`audit`、`extractor`、`imageAdapters`、`webSearchAdapters`、`speechAdapters`、`transcriptAdapters`、`surfaces`、`onRunSettled`、`onQueuedWork`、`vectorRecall`、`memoryPromotion`、`disable`（113-7 `PL-06` 删）。

没有 `*Limits` 之类的阈值旋钮混进顶层，符合 §3.7.3。两个观察：① 插件缝有两种形态——11 个槽（`slots`）与顶层的适配器数组和注入口（`imageAdapters`、`webSearchAdapters`、`speechAdapters`、`transcriptAdapters`、`extractor`、`vectorRecall`、`memoryPromotion`、`surfaces`）；extension-seams 文档应写明何时用哪一种。② `defaults` 是第二个旋钮门，且名下大半无效，见 K1。

## 5. 冗余与存量

### 5.1 纯过度导出（R1）

**已处理（P2）：** 49 个纯过度导出已去掉 `export`；63 个「被 barrel 转出但无人引用」的值没动（它们在公开面上，归 Q5）。

src 共 1569 个导出声明；定义文件之外、除 barrel 转出外**无任何引用**的有 450 个，其中 366 个是类型 / 接口（公开的载荷类型，被自己文件引用再经 barrel 转出，是正常的）。真正要关注的是值（函数 37、常量 43、类 4）：

- **49 个连任何 barrel 都没转出、也没人引用**（值 21、类型 28）：只是被写成了 `export`。零公共面风险，去掉 `export` 即可。值有：`toWireMessage`、`modelVisibleUtf8Bytes`、`windowTokensFit`（`agent/core/compaction-history.ts`）、`textMaterialByteCeiling`、`textMaterialOrigin`（`composition/core/agent-materials.ts`）、`freezeSessionExecutors`、`requiredExecutorNames`、`assertSessionExecutorsComplete`（`session-pack-bindings.ts`）、`skeletonOf`、`holesOf`（`data-source/core/statement.ts`）、`assertQuestionsAreBounded`、`assertOpenRequest`（`effect-policy/core/pending-state.ts`）、`BLANK_BROWSER_SCOPE`（`rules.ts`）、`DEFAULT_LEASE_WAIT_POLL_MS`（`host/plugin/node-lease.ts`）等。
- **63 个被 barrel 转出、但无任何引用的值**：其中 35 个到了公开入口——29 个常量（`DEFAULT_GUARDRAIL_TIMEOUT_MS`、`MAX_TODO_CHARS`、`EXPORT_SCHEMA_VERSION`、`MAX_EXPORT_ROWS`、`BUILT_IN_CHARACTERS`、`ROW_DATA_SOURCE_LABEL`、`OBSERVE_ONLY_EVENTS`、`DEFAULT_HOOK_TIMEOUT_MS`、`MAX_HOOK_OUTPUT_CHARS`、`DEFAULT_CALLBACK_TIMEOUT_MS`、`DEFAULT_RESOURCE_READ_LIMITS`、`DEFAULT_MCP_HTTP_TIMEOUT_MS`、`DEFAULT_MCP_REQUEST_TIMEOUT_MS`、`MEMORY_META_LIMITS`、`MAX_CARD_PAYLOAD_CHARS`、`DEFAULT_REFINE_BUDGET`、`DEFAULT_SCHEDULE_LIMITS`、`DEFAULT_CATALOG_LIMITS`、`EXPORT_FORMAT_VERSION`、`REDACTED_PATH`、`MAX_OBJECTIVE_CONDITIONS`、`SESSION_SEARCH_MAX_HITS`、`SESSION_SEARCH_MAX_SESSIONS`、`DEFAULT_SKILL_DIRS`、`DEFAULT_DANGER_PATTERNS`、`DEFAULT_UI_LIMITS`、`HUNK_CONTEXT`、`MAX_HUNKS`、`MAX_HUNK_LINES`）和 6 个函数（`isContextCompactionExcerptResult`、`wrapHistoricalData`、`conversationToMessages`、`assertSnapshotLive`、`httpHandshake`、`stdioHandshake`）；28 个只在模块内部 barrel 转出（含 `NodeIntake`、`NodeMutation`、`NodeStorage`、`TauriStorage`、`createNodeLeases`、`openNodeLog`、`createOutboundTransport`、`watchRoot`、`projectConversation`、`scopeKey` 等 Host 实现与内部助手）。

### 5.2 重复（R3）

**已处理（P2）：** 三组都已归并（`fingerprintJson`、`versionedKey`、`listAllOfKind`）。

| 重复 | 位置 | 判定 |
|---|---|---|
| `fingerprintOf(value)` = `fingerprintText(JSON.stringify(value))` | `agent/core/start-input.ts:228`、`effect-policy/core/snapshot.ts:36`、`workspace/core/checkpoint.ts:52`、`workspace/core/mutate.ts:175` | **4 份字节级相同**；`kernel/core/fingerprint.ts:17` 已有 `fingerprintText`，归并成 kernel 的一个函数。另 5 份同名函数输入类型各异（`context/core/pack.ts:83`、`data-source/core/registry.ts:238`、`runtime/core/slots.ts:124`、`skill/core/definition.ts:120`、`skill/core/discovery.ts:32`），不算重复 |
| `keyOf(id, version)` = `${id}@${version}` | `character/core/profile.ts:108`、`function/core/contract.ts:66`、`orchestration/core/goal.ts:132`、`skill/core/definition.ts:115` | 4 份相同；格式一旦要改须同改四处，可归并 |
| `listKind` | `resource/core/stored-resource.ts:120`、`effect-policy/core/stored-policy.ts:581` | 17 行，字节级相同 |

### 5.3 错误码（R6）

257 个，仅 2 个在 TS 的 src 里未出现：`CREDENTIAL_WRITE_FAILED`（Rust 侧 `credential.rs:33-41` 在用，TS 只是接收，**不是死码**）、`MEMORY_SCOPE_DENIED`（`code-completeness.md:92` 自认「声明早于实现」，`error-codes.test.ts` 钉着）。纪律很好。

### 5.4 落盘兼容分支（R4）

至少 2 处：`orchestration/core/subagent-persistence.ts:14`（旧 `parent` 字段）、`session/core/records.ts:37`（legacy opening-only 记录）。AGENTS §6 反对预埋兼容层；这两处是读旧落盘形状。是否保留取决于有没有「已落盘的旧版本」在外面（Q 之外的小项，随 P6 一并问）。其余 27 处「兼容 / legacy」字样几乎全是在说「OpenAI 兼容线」或旧实现的注释，不是兼容分支。

### 5.5 `as unknown as`（R5）

37 处，其中 **26 处是同一模式**：存储记录的 `metadata: Record<string, unknown>` 与具体持久化形状之间的双向强转——`runtime/core/registry-store.ts` ×6、`runtime/core/idempotency.ts` ×3、`session/core/session.ts` ×8、`composition/core/runtime.ts` ×6、`session/core/search.ts:189`、`session/core/recovery.ts:89`、`host/plugin/node.ts:385`。强转不校验形状，记录损坏或版本不同时会在远处以 `undefined` 访问的形式炸。AGENTS §5 要求持久化边界按合同重新校验。建议一个带形状守卫的编解码口；**这会把「静默读坏」变成「明确的损坏错误」，属于行为变化，须你裁决（Q6）。你批准了，已做，见 §0.4。** 其余 11 处零散：Node / DOM 流类型不匹配（`node-outbound.ts:124`）、TS lib 的 `ArrayBuffer` 类型（`memory-host.ts:209`）、`error.ts:709,710` 的鸭子类型判断（应改类型守卫）等。

## 6. 抽象与扩展性

### 6.1 槽（A1）

11 个槽（`SLOT_NAMES` 在 `runtime/core/slots.ts:15`），每个槽至少有 1 个测试文件；真实消费者只用了 `document-parser`（goalboard 的 agent-host 传了文档解析器），其余 10 个只有测试替身作第二实现：

| 槽 | 测试文件 | 其中 live | 真实消费者 |
|---|---|---|---|
| model-protocol | 4 | 1 | 0 |
| host | 2 | 0 | 0（消费者走顶层 `host` 选项） |
| agent-loop | 3 | 0 | 0 |
| context-pack | 4 | 0 | 0 |
| context-compaction | 6 | 2 | 0 |
| tool-executor | 2 | 0 | 0 |
| collaboration | 1 | 0 | 0 |
| guardrail | 4 | 0 | 0 |
| hook-transport | 2 | 0 | 0 |
| document-parser | 1 | 1 | 1 |
| exporter | 1 | 0 | 0 |

对一个年轻的 SDK 这是正常的；§15 要求抽象有第二实现或清楚的安全边界作证据，槽都满足后者。**建议：保持现状，在有第二家消费者之前不新增槽。**

### 6.2 `harnesses`（A2，部分推翻基线）

`orchestration/core/harness.ts`（211 行）声明三种后端 `builtin | external | cloud-sandbox`。它**不是**与 `agent-loop` 槽的重复：代码注释（`runtime.ts:5703-5711`）写得很清楚——槽换的是「这台 Runtime 的默认循环」，`harnesses` 换的是「这个 Session 选的执行后端」，后者更靠外所以它赢；选了一台开跑时已不在的，当场失败，不悄悄回落。`startAgentRun` 里 `harnesses.freeze(...)`（`runtime.ts:5713`）是生产路径；`harness.test.ts` 有 21 条测试，含端到端的「选了外部后端，这一轮真的交给它跑，而且门一样都在」。

实情是：**有完整的端到端测试，但生产里没有任何第二实现，也没有消费者用 `runtime.harnesses`**；`cloud-sandbox` 在类型里但按设计拒绝注册。结论：保留，但应写进 extension-seams 文档，说明它是「会话级后端选择」这一层，免得被当作与槽重复。

### 6.3 `RuntimeDefaults` 与 `config`（A3）

见 K1。

## 7. 文档与测试漂移

| # | 发现 | 位置 |
|---|---|---|
| D1 | 槽已是 11 个，仍写「十个槽」 | `test/extension-seams.test.ts:33`（标题）、`docs/function-reivew/code-completeness.md:71` |
| D2 | 失效相对链接 2 条 | `docs/product/requirements/kernel/model/call.md` → `../../../slices/model-reasoning-effort.md`（文件不存在）；`docs/product/requirements/modules/ui-control/observe-act.md` → `../effect-policy.md` |
| D2 | 反引号里的仓库路径不存在 3 个 | `docs/product/requirements/kernel/context/instructions.md` 引用了一个不存在的 sdk 包内 AGENTS.md；`docs/slices/effect-pending-recovery.md` 引用了旧的 prologue-adapter 包里的 review.ts 与 checkpoint.ts（该包不在现役树） |
| D3 | `Runtime` 的成员没有任何文档列出 | §4.2 |
| D4 | `live-tree.test.ts` 里「两边分开编译曾栽三次」是过时叙述 | §1.4 |
| D5 | 目录名 `docs/function-reivew` 拼写错误，被大量链接引用 | 改名成本不小，不建议本轮动 |

文档整体很健康：331 份 markdown、1347 条相对链接、255 个反引号仓库路径，失效的只有上面这些。**已处理：** D1、D2 在 P2 修正（D1 的更正见 §0.4）；D3 由 G4 与 §4.2 覆盖；D4 `live-tree.test.ts` 的叙述已改成指向 `tauri-contract.test.ts`；D5 不动。

## 8. 分册与实现的一致性（存量逻辑）

**方法与覆盖。** 先做名字层面的可追溯性扫描：180 份需求分册里含「必须 / 不得 / 禁止 / 一律」的行有 486 条，其中**只有 18 条引用了可核对的标识符**（错误码 / API 名 / config 键），25 个标识符里只有 2 个找不到，而那 2 个是 JS 与 vitest 自己的 API 名（`arrayBuffer`、`skipIf`），是误报。**结论：分册的承诺几乎都写成散文，名字层面的追溯查不出漂移，一致性只能靠行为探针。** 本阶段挑结构上有疑点的做真实 Node Host 探针，其余模块的「必须」句由队列里 `[x]` 项各自的真实 Host 证据覆盖（本阶段不重做）。探针文件已删除。

| # | 发现 | 证据 | 处置 |
|---|---|---|---|
| **K1** | **「运行默认」未兑现。** `RuntimeDefaults` 五项（`maxConcurrentAgents`、`subagentModel`、`subagentEffort`、`interruptNotice`、`retry`）里，**只有 `retry` 有读者**（`runtime.ts:5720`）；其余四项在 src 里只出现在定义文件 `runtime/core/preset.ts`，测试 `runtime-slots.test.ts:117-130` 只断言「值能被读回、能被覆盖」。分册要求：`lifecycle.md:20`「同一 Session 里改世界的写路径默认串行；**并行模型调用有上限**」；`composition.md:46,90`「运行默认：同一 Session 同时能跑多少 Agent、子任务默认模型和推理力度、打断说明」「**默认保守：并发一个**，子任务不预设模型，想并发、想换模型都得显式配」。当初 `runtime-preset-shutdown.md:44` 明确把它们推迟到第 14 / 15 段，那两段做完时没有接上；而队列「能力装配」一项记着 `[x]`、证据只是那个读回测试 | **探针 P1**（真实 Node Host，本地回环模型服务，收到请求后一个字不回）：`defaults.maxConcurrentAgents` 设 1 或设 3，**同一会话里第二个 `startAgentRun` 都照常起来**，没有拒绝。真正控制子任务并发的是 `config.orchestration.subagent.maxConcurrent`（默认 8，`orchestration/core/subagent.ts:91`） | **已按你的裁决处理**（Q2 删字段、Q3 分册改措辞）：见 §0.4 K1 |
| K2 | **hooks「同样过门」措辞有歧义。** 分册写命令型钩子「同样过门」「也要过门」；实现是 `commandHook(host, …)` 由 App 把 Host 直接传入，走 Host 的沙箱与硬拒绝，不经 effect 链的审批与回执 | `hooks/plugin/transport.ts:100-120`；`hook-transport.live.test.ts:97`（`rm` 被拒） | **已改措辞**（Q4） |
| K3 | **MCP stdio 起子进程由 Host 档位把关，不过 effect 审批。** 分册「MCP 不另开后门」说的是工具**调用**经 Tool 与副作用链；启动服务器进程不在这句话里 | **探针 P2**：`read-only` 档位 → `connectMcp` 被拒 `COMMAND_DENIED: The "read-only" sandbox posture does not allow running commands.`；`workspace-write` → 连上 | 不是漏洞；**已补一句**（Q4） |
| K4 | `MEMORY_SCOPE_DENIED` 声明早于实现 | `code-completeness.md:92` 自认 | 已知，不动 |
| K5 | 已记录的三个待决项 | `loop.md`：`maxCost` 对内置 adapter 永不触发、墙钟拦不住挂住的调用；队列「数据工作台」条目：数据源读路径不校验只读 | 按 Goal 约束不动 |
| K6 | `HOST_TRANSPORT_UNAVAILABLE` 是 14 个「不可用」类错误码里唯一没有测试引用的（`host/plugin/tauri.ts:59`，没有 Tauri 桥时报） | 其余 13 个都有测试 | **已补**（`tauri-transport.test.ts`） |

## 9. 阶段 1 守卫提案（先立守卫，再动代码）

**状态：G1–G4 已立（§0.4）。** 只限 AGENTS §6.8 允许的范围：依赖方向、deep import、公开导出、安全硬禁令。存量一律「冻结不增」：现有违规写成带理由、只减不增的显式例外表，整改批次逐条清零——最后落成的是**没有任何存量例外**，因为 P1 先把存量清完了。

| # | 守卫 | 内容 | 存量例外 | 落点 |
|---|---|---|---|---|
| G1 | 层方向 + SCC | AST 解析全部相对 import（含 `import type`、动态 `import()`）。规则：内核层（不含 composition）只可依赖 `kernel`、同层、`host/core`；模块层不得依赖引擎层；模块级强连通分量必须为空。替换 `live-tree.test.ts:208` 的两两互指检查 | 5 条越层（`session → observability` 类型 1 条；`runtime → agent / orchestration / delivery / source` 值 4 条）；P1 后清零 | `live-tree.test.ts` |
| G2 | barrel（AST 版） | 任意相对深度、`import` / `export … from` / 动态 `import()`；composition 豁免收窄到 `*/plugin/*`；testing 的 1 处明列 | composition 6 处 `session/core/*`；P1 后清零 | `live-tree.test.ts` |
| G3 | Host 副作用调用点白名单 | 14 个会改外界的方法 × 允许文件（§3.1、§3.4）；新增调用点须在白名单加一行并写明门或豁免理由 | 无（就是 §3.1 的表） | 新增 `host-call-sites.test.ts` |
| G4 | 公开导出快照 | 4 个入口的导出名 + 种类写成快照，变化须有意更新；`Runtime` 成员清单按 §4.2 分 A / B / C 三档，C 档标 `@internal` | 无 | 新增 `public-surface.test.ts` + 一份快照 |

**不提议常驻的检查：** 文档链接检查（AGENTS §6.8 没把文档链接列入允许的扫描范围，只一次性修复 D2）；文件 / 函数体量的自动红线（Goal 约束：行数只作排查线索，不设红线，不为凑指标拆）。

## 10. 阶段 2 整改批次（一批一个主题，可单独回退）

| 批 | 内容 | 前置 | 风险 | 需要你裁决 |
|---|---|---|---|---|
| **P1 ✔** | 破环 + 收窄 barrel：`tool/core/catalog.ts:61` 改用 tool 自己的默认；`runtime/core/config.ts` 上移到装配根；`CompletionEvidence` 类型归位；composition 6 处 import 改走 barrel；立 G1、G2 | 无 | 低 | Q1（层规则文本） |
| **P2 ✔** | 小清理：49 个纯过度导出去 `export`；`fingerprintOf` ×4、`keyOf` ×4、`listKind` ×2 归并；D1、D2 修正；`live-tree` 注释措辞；补 K6 的测试 | 无 | 低 | 无 |
| **P3 ✔** | F2：`createSystemToolRunner.run` 拆成工具族处理函数 | 全量测试 | 低到中 | 无 |
| **P4 ✔** | F7、F6：Node Host 的模型网络路径、凭据、派出栅栏、`NodeMutation` 的检查点与命令进程拆分 | 真实 Host live 测试全跑 | 中 | 你批准了 |
| **P5 ✔** | F1：`createRuntime` 拆成具名装配相 + 句柄 + 成员文件；`startAgentRun` 整体移出 | G1–G4、全量测试 | 高 | 按 Goal §四 步骤 2 与 §五执行 |
| **Q10 ✔** | `startAgentRun` 内部：七格收进 `runCells`，同步段各成具名函数，所有 `await` 留在编排里 | P5 之后；同一套机械比对 | 高（Run 的唯一写路径） | 你批准了 |
| **F10 ✔** | `createWorkspaceMutator` 按合同 / 共用底座 / 补丁与路径 / 命令与进程拆开 | 真实 Host 证据（写入、命令、检查点） | 中（工作区写入门） | 你授权了 |
| **F8 ✔** | `makeSession` 的 `fork` 成员抽成 `forkSession`；其余不拆 | 会话 / 分支 / 清除相关测试 | 中（Session 状态机） | 你授权了 |
| **Q8 ✔** | `driveAgentLoop` 按阶段拆：`LoopState` / `TurnState` / `LoopScope` + 骨架 + 模型边界 + 压缩 + 一次模型调用 + 读回复 + 跑工具 | 同一套机械比对 + 新旧循环差分 + 真实 Host live | 高（Run 的唯一写路径） | 你授权了；**阶段边界多一个微任务回合，见更正 9** |
| **P6 ✔** | Runtime 面分级与 G4（Q9）、`defaults` 的处理（Q2、Q3）、hooks / MCP 措辞（Q4）、未接线积木与公开常量标 `experimental`（Q5）、存储元数据编解码口（Q6，单独成批）、`oauth-node.ts` 写明现状（Q7）。**没做：** 落盘兼容分支（§5.4，没有真实问题证据，不为整理而动） | 各自的决定 | 视项 | Q5–Q7，你都批准了 |

**本轮不动：** F4 `createEffectChain`、F5、F9、F11；K5 三个待决项。（F3 `driveAgentLoop` 原在这一行，你授权后做了，是 Q8。）

**F8 `makeSession`（部分拆）、F10 `createWorkspaceMutator`（按三簇拆）**：§2 里建议拆，但一直没有进上面任何一批，也不在你当时批准的范围里；两者都是写主人（Session 状态机、工作区写入门），按 Goal「动写主人前先问你」的约束先没有动，列为 Q11（你先按我的建议定了「到此为止」，后来又授权做，F10 先、F8 后，之后是 Q8）。**现在三项都已执行**，见 §0.4。

## 11. 需要你决定

| # | 问题 | 选项与我的倾向 |
|---|---|---|
| Q1 ✔ | 层方向规则文本（§1.1）：写进 `architecture.md` §13，并把 `host/core` 作为 Port 基础层列为常设例外 | 批准（我的倾向）／要改措辞。**你选了批准，已写入 `architecture.md` §13。** |
| Q2 ✔ | `RuntimeDefaults` 里无读者的 4 个字段（K1） | (a) 删字段（倾向：无消费者在用，破坏面≈0；同时改 `composition.md`「运行默认」一节与队列 155 的 `[x]` 表述）；(b) 接上；(c) 保留并标 no-op。**你选了 (a)。** |
| Q3 ✔ | 「同一 Session 并行模型调用上限」（`lifecycle.md:20`、`composition.md:46,90`）：实现里不存在 | (a) 实现（行为变化：同一会话第 N+1 个并发 Run 排队或拒绝）；(b) 分册改为「不设上限，由 App 自己串行」（倾向：写路径本来就串行，目前没有消费者需要上限）。你要保守并发就选 (a)。**你选了 (b)。** |
| Q4 ✔ | hooks / MCP 的「过门」措辞（K2、K3） | (a) 改措辞：「过 Host 的沙箱档位与硬拒绝，不经 effect 链的审批与回执」（倾向）；(b) 改实现，让钩子命令也走 effect 链（行为变化：钩子命令需审批）。**你选了 (a)。** |
| Q5 ✔ | 52 个未接线积木、35 个无人使用的公开常量（§4.3） | (a) 保留，在 README 与快照里标 `experimental`（倾向）；(b) 收回公共面；(c) 不动。**你选了 (a)；已做，见 §0.4。** |
| Q6 ✔ | 26 处存储 `metadata` 强转（§5.5）：引入带形状守卫的编解码口 | (a) 做，单独成批、排在 P5 之后（倾向；行为变化：坏记录由静默读坏变明确的损坏错误）；(b) 不动。**你选了 (a)；已做，各处对坏记录的处理见 §0.4 Q6 行与更正 7。** |
| Q7 ✔ | `mcp/plugin/oauth-node.ts`（§3.3）：公开入口不可达 | (a) 导出（若有 Node App 要用 OAuth 加 Host 凭据）；(b) 标为测试夹具；(c) 删除。**你选了「不动，写明现状」；已写进 `mcp/README.md`。** |
| Q8 ✔ | `driveAgentLoop`（F3）是否在 P1–P5 之后另开一轮，先立 `LoopState` | 本轮不动（倾向），之后另议。**你一开始没有选它；后来授权了，已做（F10、F8 之后），见 §0.4 Q8 行与更正 9。** |
| Q9 ✔ | `Runtime` 的 C 档 8 个成员（`random`、`idempotent`、`findAgentStart`、`loadPolicySnapshot`、`harnesses`、`resourceLeases`、`assembled`、`defaults`）的处置（§4.2） | (a) 只标 `@internal`，在快照里分档，不动代码（倾向）；(b) 移出公共类型到 testing；(c) 不动。**你选了 (a)；执行时核对分册，实际只标了 3 个，见 §0.4 更正 2。** |
| Q10 ✔ | `startAgentRun`（现为 `start-agent-run.ts` 里的 `runtimeStartAgentRun`，1868 行，仓库里最大的函数）内部要不要再拆（F1 的后半） | (a) 本轮到此为止，只留理由；(b) 另开一轮：先把共享的会变变量收成显式的运行状态（做法同 `cells`），再分相，用同一套机械比对；分相边界要落在原来就有 `await` 的地方。**你选了 (b)；已做，见 §0.4 Q10 行（实际共享的是七个，不是九个，见更正 6）。** |
| Q11 ✔ | F8 `makeSession`（856 行）与 F10 `createWorkspaceMutator`（742 行）要不要另开一轮（§2 建议拆，但不在已批的 P1–P5、Q10 里） | (a) 本轮到此为止（倾向）：它们是 Session 状态机和工作区写入门这两个写主人，P4 / Q10 的做法（先把共享的会变变量收成显式状态、按职责拆、机械比对、真实 Host 证据）都可以照用，但每一刀都要你批；(b) 另开一轮，先 F10（三簇，共享 5 个枢纽，真实 Host 证据现成），再 F8（`fork` / `purge` 两块自成一体）。**你先按我的建议选了 (a)，随后授权 F10、F8、Q8 都做；已做：F10 按 (b) 的顺序先做，F8 只抽了 `fork`（`purge` 要整份上下文，没有抽，见更正 8）。** |

## 附 A 度量口径

- **体量 / 形状：** TypeScript 编译器 API 解析全部 267 个 src 文件；顶层函数 / 类按语句起止行计跨度；「嵌套函数」指函数体内的函数声明、函数表达式、箭头函数、方法的总数；返回对象字面量按其成员逐个计跨度，并统计每个成员引用的外层局部变量（枢纽 = 被多少条其它语句 / 成员引用）。
- **依赖图：** 同样用编译器 API 抽取 `import` / `export … from` / 动态 `import()`，区分 `import type`；模块 = `src` 下第一级目录；强连通分量用 Tarjan 算法。
- **公开面：** 解析 `index.ts`、`node.ts`、`tauri.ts`、`testing/api/index.ts` 的具名导出；引用数按词边界匹配计，减去定义自身，并排除 barrel 转出；真实消费者的使用由编译器 API 解析 5 个项目的 import 与 `createRuntime` 返回值的成员访问（含解构）得到，属**上限估计**（变量改名后的间接访问可能漏记，所以「无人使用」是上限、「在用」是下限）。
- **探针：** P1、P2 是临时的 `*.live.test.ts`，跑在真实 Node Host + 本机回环 HTTP 上，跑完即删，工作区干净；那是阶段 0；整改阶段的验证见 §0.4 与 §0.5。
- **常驻形式：** 上述检查里能长期成立的，就是 §9 的 G1–G4；一次性的（文档链接、重复函数、未使用导出）整改后不再常驻。
- **未跑：** Postgres / MySQL、Tauri 桌面 App、Windows、真实公网。
