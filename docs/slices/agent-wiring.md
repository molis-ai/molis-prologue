# Slice：把链子串起来（Agent 接线与冗余清理）

> 状态：done
> 完成等级：整条主链端到端跑通（真实 Provider + 真实磁盘）
> 队列位置：第 9、10 段的接线收口——消掉六项的「还没接进循环」前提
> 落点：`agent/`、`session/`、`tool/`、`composition/`

## 用户结果

`runtime.startAgentRun(...)` 一次把整条链串齐：冻住配方 → 模式限制 → 工具闭集筛可用与名单 → 调用器（核对/过门/观察有界）→ 执行器 → 循环。**开始输入的工具名单真的拦得住**，**模式限制真的按得死**，**停止和转向真的能停住循环**。

## 当前问题与证据

零件都在，链子没串起来：

1. **循环绕开了所有新东西。** `runReadOnlyAgent` 自己 `MAX_TURNS = 8`、自己分发工具、自己硬编码 `READONLY_TOOLS`——`FrozenStart` / `ModeLimits` / `AgentControl` / `ToolInvoker` 一个都没消费。所以「名单之外调用为零」「plan 下改世界为零」只是**保证得出来**，没有拦截点。
2. **冗余。** `tool/core/readonly.ts` 的三个工具规格与 `tool/core/system.ts` 的闭集蓝图是同一件事的两份。
3. **分层倒挂。** `session/core/run.ts` 直接 `import runReadOnlyAgent`——Session 认识了 Agent。

## 按 §3.7 分四层

| 层 | 这一刀里是什么 |
|---|---|
| **硬边界** | 副作用单链不可绕过；观察是不可信数据；工具名单外调用为零；plan 态改世界为零；事件只能经 `emit` 落账 |
| **插件 / 可装配** | **`ToolRunner` 是插件缝**——App 传 `runTool` 就整个换掉工具执行；**`RunDriver` 是策略槽**——Run 的执行驱动可换（默认「打一次模型」，Agent 循环是另一种） |
| **App 可配置** | 预设、档位、规则、工具名单、模式、轮次预算、协议/endpoint/model |
| **终端用户可调** | 选目录、批准、选模型——归 App 的 UI，SDK 只收结果 |

**换不掉的**：换了 `runTool` 也换不掉它下游那条门。测试里 App 自己的执行器直接想写文件，副作用链默认拒绝把它挡在外面，执行器**一次没被叫到**。

## 包含

- `runReadOnlyAgent` → `runAgentLoop`：消费 `frozen`（轮次上限、工具名单）、`control`（边界停下、转向排队）、`invoker`（核对+过门+观察有界）、`runTool`（插件）、`toolSpecs`（闭集筛出来的）。
- **删掉 `tool/core/readonly.ts`**：工具规格从闭集来，执行从插件来。孤儿导出为零。
- `session/core/run.ts` 收 `RunDriver` 而不是 import Agent。**Session 不再认识 Agent**；驱动器拿到的只有 `emit` / `isCancelled` / `setHandleId`，拿不到 Run 内部状态。
- `composition/core/system-tools.ts`：默认系统工具执行器。写入和编辑走**工作区的补丁路径**——不绕过副作用链，基础内容照样复核；问人走**同一个等待实体**；命令的退出码只当执行事实。
- `runtime.startAgentRun`：装配根把链串齐并返回 `{ run, control }`。

## 消掉的前提

`agent/start-input`、`agent/modes`、`agent/control`、`tool/invoke`、`context/pack`（消费者）、`workspace/root` 六项的「还没接进循环」。

## 仍在的前提

- **Context 打包还没喂进循环。** `runAgentLoop` 现在把消息原样送出去，没有经过 `packContext`。忽略规则、项目指令、嵌套规则因此还没在真实链路上生效——**下一刀接**。
- Rust 侧写入与命令、桌面 smoke。

## 验证

已跑：`tsc`（0 error）、`vitest run packages/sdk/test`（325 passed）、`cargo check`（0 error/warning）。

**真实证据**：`s2-readonly-agent.live.test.ts` 改走 `startAgentRun` 后仍然通过——真实 MiniMax 经过冻结配方、模式限制、工具闭集、调用器和默认执行器，读到 fixture 里的内容并答对。

接线单测 7 项（`agent-wiring.test.ts`）：

- **工具名单之外调用为零**：模型要 `read` 但名单里只有 `list`，执行器一次没被叫到。
- 名单里有就正常跑，观察回灌后续跑不插假用户消息。
- 轮次预算用开始输入给的数（`maxTurns: 1` 时到顶就失败）。
- **插件缝**：App 换掉执行器后工具由 App 的实现回答。
- **换执行器换不掉过门**：App 的执行器直接想写，被默认拒绝挡住，`calls === 0`，观察里是 `EFFECT_NOT_AUTHORIZED`。
- **停止真的停住循环**：观察回灌后叫停，下一个模型边界收尾成 `cancelled`。
- **转向排队到下一轮**且不改当轮冻住的指纹。

---

## 补：Context 接线（同一刀的第二半）

上面留的前提「Context 打包还没喂进循环」已经消掉。

### 调用链

```text
startAgentRun
→ assembleAgentContext（装配根）
   → 从授权根读 AGENTS.md / CLAUDE.md / .prologue/instructions.md
     **只在项目被信任时**；家目录说明由 App 读进来传入
   → resolveNestedRules 按 frozen.workingDirectory
   → packContext：指令 + 用户消息，按窗口预算
→ packToMessages → 循环的初始消息
→ 忽略规则交给系统工具执行器：list / search / read 都过它
```

`AgentContextOptions` 是 **App 可配置**那一层：项目信任、家目录说明、嵌套规则、忽略规则行、显式允许路径、窗口大小。SDK **不去翻用户家目录**——那是 App 的事。

### 顺带修掉的排序缺陷

打包原来按 `required` 排序，结果**用户的问题被顶到项目约定前面**。`required` 只该决定「放不下时谁被丢」，不该决定位置。改成：指令在数据之前，指令内部按来源排（开发者 → 项目 → 用户），**同档保持输入序**——工具观察的先后是时序信息，强行全序会打乱它。

连带纠正一条写歪的测试：它断言「输入换个顺序指纹不变」。那是错的——顺序不同就是**另一份提示词**，Prompt cache 本来就该失效；不变才是骗缓存。改成断言「同一份输入指纹稳定」+「换顺序指纹必变」。

### 真实证据

`agent-context.live.test.ts`（真实磁盘上的 `AGENTS.md` / `.env` / `node_modules`）：

- **信任项目后根目录说明真的进了上下文**，且排在用户问题之前。
- **标成未信任后仓库说明进包为零**，家目录的仍在。
- 嵌套规则按 `workingDirectory` 生效：在 `packages/web` 里只带那条，不带整仓那条。
- 同一份输入指纹稳定，换了问题指纹就变。
- 忽略规则：`.env` 在 Host 层面看得见（**被忽略不等于磁盘上没有**），但走 Agent 的执行器时被挡在默认集合外。
