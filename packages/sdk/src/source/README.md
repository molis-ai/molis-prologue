# source

> 层：模块层 · 终态分包的一员，不可增删改名
> 需求主人：[`docs/product/requirements/modules/source/`](../../../../docs/product/requirements/modules/source.md)
> 进入队列：第 15 段

## 唯一职责

可引用的资料源：摄入、索引、搜索与引用。

## 不拥有

不爬网页当通用 HTTP 后门，不拥有授权根内的项目文件（那是 `workspace/`）。

## 落点

`core/` 内部实现与状态，`api/` 本模块对外入口与类型，`plugin/` 真实适配器。**只建真的有内容的那几个**，不为对称留空目录。

**未开工。目录只占名字，不是开工理由。** 由执行队列 第 15 段 带进来；在那之前这里只有本文件，不建 `core/`、`api/`、`plugin/`，也不放代码。

## 旧实现做过什么（行为参考）

下面是 旧 `context-source` 旧实现提炼出来的机制。**这是行为参考，不是本模块的规格，也不是待办清单。** 现役该有什么只看需求分册的完成门；这一节用来开工时知道该去 `Archive/` 看什么、当年踩过哪些坑。

- **来源种类是闭集。** provider-kind 只有 local-file、local-folder、public-web、connector。
- **索引清单状态。** staging / ready / quarantined，坏了的进隔离，不假装能搜。
- **硬上限。** max-depth 0–64、max-files 最多 10000、search-limit 1–200、redirect-limit 0–10。
- 真正去扫文件夹、跟跳转、建检索块是 driver 和 Host 的事，本模块把边界钉死。

功能定义只在需求分册里。本文件不复述功能清单，也不记进度。
