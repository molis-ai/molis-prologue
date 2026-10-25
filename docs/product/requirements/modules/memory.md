# Memory

目标恢复维护必须只装配现 Memory/Candidate 删除主人与固定 Session 原决定，不触发普通 Runtime 自动恢复或改写未选执行状态；当前权限、版本与同步 App 维护屏障仍不可跳过。见[目标维护装配](../../../slices/memory-strategy.md#mem-40-目标维护装配)。

离线恢复读取在不启动 Runtime、不修复来源的条件下区分精确原件 present、可信 canonical cleared 与 absent；原 App 决定和 target 当前版本分别保留，不能用普通缺失推断删除完成。原采用清理预览也应走同一纯读装配，沿原孤儿/墓碑选择规则与权限，不升级旧形状。见[只读 inspection 合同](../../../slices/memory-strategy.md#mem-40-离线恢复的只读-inspection)。

> 集合：通用模块
> 模板：模块 / 引擎父分册

## 文档身份

- 拥有：可复用记忆。状态机在下面各逻辑说明里。
- 不拥有：Prompt cache、压缩摘要、大结果分块、App 产品数据。
- 依赖：Session 或明确作用域、Resource、Host 存储。
- 被谁组合：Agent、Character、工作台、场景包。

2026-10-22 的 Molis Work 消费前置扩展采用 [记忆策略首期短合同](../../../slices/memory-strategy.md)。本模块继续拥有唯一正式写口、候选决定与召回执行；App 拥有分类词典、场景/使用方配方、形成信号和界面。分类不改变 scope/owner、namespace 或授权。此项是已确认设计，尚未实现或验收；写入与召回、提炼按新的完成门重新验收。

## 这是什么

一条条可版本化的记忆，不是产品数据库，也不是这一轮对话的压缩稿。

## 逻辑说明

- [写入与召回](./memory/write-recall.md)
- [热缓存](./memory/hot-cache.md)
- [提炼](./memory/extract.md)
- [版本化导出](./memory/export.md)：带版本、已脱敏、说清归属重映射

## 不拥有

AppData、资料源索引。

## 依赖哪些其他模块

Runtime、Session、Context、Host、Character、Artifact、Resource。

## 同名但不是本模块的概念

四种缓存里只有热缓存在这里。
