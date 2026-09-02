# Function

> 集合：工作引擎
> 模板：模块 / 引擎父分册

## 文档身份

- 拥有：有输入输出约定的有限 AI 函数。状态机在下面各逻辑说明里。
- 不拥有：App 的 Prompt 产品含义、开放 Agent 循环、产品对象本身。
- 依赖：Runtime、Session、Model、Resource。
- 被谁组合：有限函数场景、多模态、有界工作流里的类型化步骤。

## 这是什么

跑一次有限的 AI 步骤，拿到类型化结果。App 自己写提示、形状和校验。Prologue 负责可靠执行和可回放事实。它不打开工具循环。

## 逻辑说明

- [函数约定](./function/contract.md)：登记、版本、启动时重挂
- [函数执行](./function/execute.md)：校验、调用、回放、幂等

## 不拥有

产品按钮文案、Schema 的业务含义、Agent 循环。

## 依赖哪些其他模块

- [Runtime](../kernel/runtime.md)、[Session](../kernel/session.md)、[Model](../kernel/model.md)、[Resource](../kernel/resource.md)、[AppData](../modules/app-data.md)。

## 同名但不是本模块的概念

Agent 见 [Agent](./agent.md)。
