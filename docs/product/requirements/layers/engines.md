# 工作引擎层

> 集合：层
> 模板：层

## 这层解决什么问题

在内核之上提供三种干活方式：一次有限函数、一个可循环的 Agent、一套多步编排。

## 本层有哪些模块

- [Function](../engines/function.md)
- [Agent](../engines/agent.md)
- [编排](../engines/orchestration.md)（[任务图](../engines/orchestration/taskboard.md)、[Goal](../engines/orchestration/goal.md)、[子 Agent](../engines/orchestration/subagent.md)）

## 向上提供什么 / 向下要求什么

向上：可以开始、继续、取消一次工作，并给出结果或等人决定。  
向下：Session、Model、副作用链、上下文、资源引用；需要工具或记忆时调用通用模块。

## 本层禁止做什么

不重新定义 Tool、Memory、文件命令或审批状态机。不拥有 App 的产品任务对象。
