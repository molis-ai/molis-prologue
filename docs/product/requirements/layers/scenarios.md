# 纵向场景层

> 集合：层
> 模板：层

## 这层解决什么问题

描述一类产品用法如何把横向能力串成用户结果。场景只组合，不拥有横向语义。

用法从薄到厚，每一级都可以单独成为完整产品，升级时不必重写前一级的 Session、错误和恢复。

## 本层有哪些模块

- [只调模型](../scenarios/model-call.md)
- [有限函数](../scenarios/typed-function.md)
- [多模态大内容](../scenarios/multimodal.md)
- [有界工作流](../scenarios/bounded-workflow.md)
- [编码 Agent](../scenarios/coding-agent.md)
- [工作台](../scenarios/workstation.md)
- [数据工作台](../scenarios/data-workbench.md)
- [研究](../scenarios/research.md)
- [无界面 / 后台](../scenarios/headless.md)

## 向上提供什么 / 向下要求什么

向上：给 App 开发者看「这类产品怎么用 Prologue」。  
向下：只引用横向分册里已经写清的功能。

## 本层禁止做什么

不重新定义 Host、Memory、Agent、审批或密钥处理。不把排期写进场景。
