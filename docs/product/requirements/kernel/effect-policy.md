# 副作用与策略

> 集合：运行内核
> 模板：模块 / 引擎父分册

## 文档身份

- 拥有：改外界的事怎么过门。状态机在下面各逻辑说明里。
- 不拥有：Host 如何强制路径和进程、某个 Tool 的具体行为、产品按钮文案。
- 依赖：Host 能力真值；Session / Run 作为归属。
- 被谁组合：所有会改世界的模块和场景。

## 这是什么

凡是会改外界的事都走同一条门：先准备可见提案，再按策略决定自动过、问人、还是拒绝，通过后由 Host 再检查再执行，最后给回执。

例如 Agent 要改一个文件。它先拿出 Diff。用户批准后，Host 核对内容再写入。结果未知就对账，不自动再写。

## 逻辑说明

- [副作用链](./effect-policy/chain.md)：准备 → 派出栅栏 → 执行一次 → 回执或对账
- [等人](./effect-policy/pending.md)：唯一等待实体；审批的允许/调整/拒绝/稍后；无界面稍后不是允许
- [沙箱与审批](./effect-policy/sandbox.md)：碰得到什么 × 要不要问人
- [规则求值](./effect-policy/rules.md)：五档种类、按种类的同域默认放行、硬拒绝地板、预演
- [权限快照](./effect-policy/snapshot.md)：这次 Run 生效的那一份，冻住并落盘

## 不拥有

文件检查点回滚、Hook 拦截实现、产品确认按钮、Host 沙箱落地。

## 依赖哪些其他模块

- [Host](../modules/host.md)：最终强制路径、进程、网络和能力是否真的有。
- [Session](./session.md)：副作用挂在哪一次 Run 上。
- [工作区](../modules/workspace.md)：文件和命令的具体执行。
- [Agent](../engines/agent.md)、[Tool](../modules/tool.md)：发起准备，不自己审批。

## 同名但不是本模块的概念

- Host 沙箱落地：见 [Host](../modules/host.md)。
- 文件检查点：见 [工作区](../modules/workspace.md)。
- Hook 拦截：见 [Hooks](../modules/hooks.md)。
