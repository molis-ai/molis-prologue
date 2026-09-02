# Slice：开始时指定、执行模式与控制

> 状态：done
> 完成等级：按三份完成门验收（与循环接线见前提）
> 队列位置：第 9 段 ·「[开始时指定](../product/requirements/engines/agent/start-input.md)」「[执行模式](../product/requirements/engines/agent/modes.md)」「[控制](../product/requirements/engines/agent/control.md)」
> 落点：`agent/`

## 用户结果

一次 Agent 开始**必须带幂等键**，同键同内容不会变成两次 Run。开始输入只能把权限收窄——想靠它扩大网络触达直接失败。默认是 `plan`，plan 下写文件、命令、工具出网**全为零**，而且**连 shell 一起禁**。离开计划要走专用出口且绑当前计划和策略指纹；离开计划**不等于批准任何一次具体写入**。运行中转向在下一模型边界生效，改不了当轮冻住的东西；暂停后恢复**不重放已有回执的副作用**；取消和停止是终态，不写成成功。

## 当前问题与证据

`agent/` 只有 S2 的 `runReadOnlyAgent`——一个写死 `MAX_TURNS = 8` 的循环。没有开始输入（所以没有幂等键、没有工具名单、没有求交）、没有模式（所以 plan 不存在，写文件和命令没有任何按死的地方）、没有控制（所以停止/暂停/转向/重试一个都没有）。

## 调用链与 owner

```text
freezeStart({ start, posture, assembled, networkCeiling, availableToolNames })
  → 幂等键必填；模式解析；出网求交；工具名单核对；工作目录不越根
  → 冻住 + 内容指纹
resolveModeLimits({ mode, posture, assembled })
  → plan：三件事按死成零，沙箱按成只读
  → build：和 Host/父亲求交，模式名字不扩大磁盘或网络
leavePlan({ ticket, currentPlan/PolicyFingerprint })  → 指纹对不上就作废
createAgentControl(frozen)
  → stop / pause / resume / steer / takeSteer / markReconcileRequired
```

- **`agent/` 写**轮次编排与控制状态。它不直接读文件、不持有密钥、不自己批准写入。
- 真正的权限上限来自 `effect-policy/` 的档位和 `runtime/` 的装配；这一刀只**求交**，从不放宽。

## 包含

- `freezeStart`：幂等键必填 + 内容指纹（同键不同内容可判冲突）；模式默认 `plan`；**出网只能求交**，想放开 Runtime 没给的通道报 `AGENT_START_WIDENS_ACCESS`；工具名单点了不存在的工具直接拒（静默忽略会让人以为它在名单里）；工作目录不能跳出授权根；结果冻住。
- `isToolAllowed`：**名单之外调用为零**；不给名单则不额外收窄。
- `resolveModeLimits`：plan 把 `mayMutateFiles` / `mayRunCommands` / `mayToolEgress` 全按成 `false` 且沙箱按成只读——**外面是危险全开也一样**；build 与 Host/父亲求交，没装工作区就写不了。
- `assertModeAvailable`：`ask` / `debug` 名字在闭集里，未装配时报 `AGENT_MODE_UNAVAILABLE`（**不是** `UNKNOWN`）；真不认识的名字才 `UNKNOWN`。
- `leavePlan`：绑计划 + 策略双指纹，任一变了就作废。
- `createAgentControl`：终态不可改写；终态后不能暂停或转向；`resume` 不重放已落回执的副作用；转向排队到下一边界且不动当轮配方；`markReconcileRequired` 是**终态且取消盖不过它**——不知道有没有发生比「已取消」更要紧；`assertRetryable` 在对账态拦住重试。

## 不包含

- **循环接线**：`runReadOnlyAgent` 还没消费 `FrozenStart` / `ModeLimits` / `AgentControl`。见前提。
- 协作角色、MCP 子集、是否注入记忆、只读资料、权限档案、同轮校验（`start-input.md` 第 2 步列了这些字段，但它们各自的模块在第 14、15 段）。
- **排队**（`control.md` 第 4 步的 `应有`，且「中断后不丢」要持久化）。
- 完成后通知（`应有`）。

## 前提

1. **还没接进循环。** 三份完成门里「开始时指定的工具名单之外调用为零」「plan 下写文件和命令为零」现在由 `isToolAllowed` 和 `ModeLimits` **保证得出来**，但真正的拦截要在 `Tool` 调用点和循环里用上它们。**第 10 段把写入与命令接上时一并接线并复验**，届时这三项退回 `[~]`。
2. **「离开计划后具体 Diff 仍要批准」**由副作用链保证（`leavePlan` 只返回 `build`，不签发任何批准），但要等第 10 段有真实 Diff 才能端到端证明。

## 验证

已跑：`tsc`（0 error）、`vitest run packages/sdk/test`（295 passed）、`cargo check`（通过）。

状态机单测 23 项（`agent-start-modes-control.test.ts`）：

**模式 5 项**：**plan 在「危险全开 + 几乎不问」下仍把三件事按成零且沙箱按成只读**、build 与 Host 求交（只读档下写不了）、没装工作区时 build 也写不了、**`ask`/`debug` 报 `UNAVAILABLE` 而 `yolo` 报 `UNKNOWN`**、离开计划的计划指纹与策略指纹任一变了都作废。

**开始输入 9 项**：幂等键必填、同键同内容指纹相同而不同内容指纹不同、默认 plan、不绑 Character 也能跑、**想扩大网络触达失败**、出网求交结果正确、**工具名单之外 `isToolAllowed` 为 false**、点不存在的工具直接拒且错误点名、工作目录越根拒、冻住改不动。

**控制 6 项**：取消与停止是终态且不能互相改写、终态后不能暂停或转向、**暂停恢复后已落回执的两笔一次不重放**、没暂停就恢复是调用方的错、**转向排队且不动当轮指纹、只消费一次**、空转向拒、**对账态不许重试且取消盖不过对账态**。

### 顺带

测试原来用赋值改 getter 去伪造对账态——那是 hacky，而且暴露了真缺口：**没有任何路径能让 Agent 进入对账态**。补了 `markReconcileRequired()`，测试因此变成真的。
