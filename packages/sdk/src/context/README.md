# context

> 层：内核层 · 终态分包的一员，不可增删改名
> 需求主人：[`docs/product/requirements/kernel/context/`](../../../../docs/product/requirements/kernel/context.md)
> 进入队列：第 8 段（读侧）、第 13 段（压缩）

## 唯一职责

这一轮模型看见什么：来源与权限、忽略规则、项目指令、嵌套规则、预算计数、打包，以及压缩与分支摘要。

## 不拥有

不拥有 Memory 条目本身，不拥有大结果分块，不拥有 Prompt cache。只有本模块提交「本轮正式包」。

## 落点

`core/` 内部实现与状态，`api/` 本模块对外入口与类型，`plugin/` 真实适配器。**只建真的有内容的那几个**，不为对称留空目录。

**未开工。目录只占名字，不是开工理由。** 由执行队列 第 8 段（读侧）、第 13 段（压缩） 带进来；在那之前这里只有本文件，不建 `core/`、`api/`、`plugin/`，也不放代码。

## 旧实现做过什么（行为参考）

下面是 旧 `agent` 的打包侧 + 旧 `context-source` 的边界 旧实现提炼出来的机制。**这是行为参考，不是本模块的规格，也不是待办清单。** 现役该有什么只看需求分册的完成门；这一节用来开工时知道该去 `Archive/` 看什么、当年踩过哪些坑。

- **按来源和预算装箱。** context-pack 按授权根、记忆、对话、规则、显式资源分类，超了记省略，不偷偷塞爆。budget ledger 管迭代次数、输入输出 token、墙钟时间。
- **来源种类是闭集。** provider-kind 只有 local-file、local-folder、public-web、connector，不是任意插件名。
- **索引清单有状态。** index-manifest-state：staging / ready / quarantined。坏了的进隔离，不假装能搜。
- **硬上限。** max-depth 0–64、max-files 最多 10000、search-limit 1–200、redirect-limit 0–10。超了直接拒绝，不在运行时再发明一套配额。

功能定义只在需求分册里。本文件不复述功能清单，也不记进度。
