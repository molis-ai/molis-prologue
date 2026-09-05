# Resource

> 集合：运行内核
> 模板：模块 / 引擎父分册

## 文档身份

- 拥有：大正文和二进制怎么放。状态机在下面各逻辑说明里。
- 不拥有：App 产品对象、模型 multipart、Memory 热缓存。
- 依赖：Host 存储与加密；必要时由 Host 直接吸入大文件。
- 被谁组合：Model、Function、多模态、资料源、DataSource、投递。

## 这是什么

事件、错误、任务图里只带引用。真正的字节在加密存储里，按块存放，记下从哪来、谁在用、何时过期。

## 逻辑说明

- [引用与发布](./resource/publish.md)：精确引用、未发布不可读
- [血缘](./resource/lineage.md)：预览指向原件
- [本机吸入](./resource/intake.md)：Host 流式写入，界面字节为零
- [过期与回收](./resource/gc.md)：租约、孤儿、密钥作废
- [文档解析](./resource/parse.md)：PDF / PPTX 抽成有界文本或页图

## 不拥有

展览、文档、附件产品对象；Artifact 晋升。

## 依赖哪些其他模块

- [Host](../modules/host.md)、[Session](./session.md)、[工作区](../modules/workspace.md)。

## 同名但不是本模块的概念

大结果分块 ≠ Memory ≠ Prompt cache ≠ 压缩摘要。
