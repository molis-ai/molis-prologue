# 通用模块层

> 集合：层
> 模板：层

## 这层解决什么问题

提供可装配的通用能力。App 按需启用。未启用时要明确不可用，不能假装已经执行。

每个可管理的资源都有创建、读取、列出、更新、删除（或注册 / 注销）。这些动词写在该资源自己的模块里，不另建一套总管理后台。共用约定：更新要带期望版本，冲突失败；删除是作废，列表不再当活的，精确引用仍能说明已经删除；列表分页用稳定游标；可执行的校验或提示构建器在启动时重新挂上，不把可执行对象当持久态。

## 本层有哪些模块

Host、工作区、浏览器与桌面控制见 [Host 层](./host.md)，本层不重复挂名。

- [Tool](../modules/tool.md)
- [Skill](../modules/skill.md)
- [MCP](../modules/mcp.md)
- [Hooks](../modules/hooks.md)
- [Plugin](../modules/plugin.md)
- [Character](../modules/character.md)
- [Memory](../modules/memory.md)
- [Artifact](../modules/artifact.md)
- [资料源](../modules/source.md)
- [AppData](../modules/app-data.md)
- [跨 Session 投递](../modules/delivery.md)
- [DataSource](../modules/data-source.md)
- [可观察性](../modules/observability.md)
- [场景包机制](../modules/scenario-pack.md)

## 向上提供什么 / 向下要求什么

向上：可发现、可调用、可管理的能力。  
向下：内核的 Session、副作用链、资源引用，以及 Host 的本机执行。

## 本层禁止做什么

模块之间不互相抄状态机。需要副作用时走同一条审批链。不能绕过 Host。不能因为「以后可能用到」先建空模块。
