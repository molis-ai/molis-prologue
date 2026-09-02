# function

> 层：引擎层 · 终态分包的一员，不可增删改名
> 需求主人：[`docs/product/requirements/engines/function/`](../../../../docs/product/requirements/engines/function.md)
> 进入队列：第 12 段

## 唯一职责

有输入输出合同的 AI 函数：先钉死 schema 再调模型，拿类型化结果。不装 Agent 时它仍是完整产品。

## 不拥有

不是 Agent 工具循环。本地校验失败不算类型化成功。

## 落点

`core/` 内部实现与状态，`api/` 本模块对外入口与类型，`plugin/` 真实适配器。**只建真的有内容的那几个**，不为对称留空目录。

**未开工。目录只占名字，不是开工理由。** 由执行队列 第 12 段 带进来；在那之前这里只有本文件，不建 `core/`、`api/`、`plugin/`，也不放代码。

## 旧实现做过什么（行为参考）

下面是 `function` 旧实现提炼出来的机制。**这是行为参考，不是本模块的规格，也不是待办清单。** 现役该有什么只看需求分册的完成门；这一节用来开工时知道该去 `Archive/` 看什么、当年踩过哪些坑。

- **合同是编译过的 JSON Schema**，方向 input 或 output。语义校验器挂的是描述符，不是把校验代码写进定义。
- **函数定义**绑一对输入/输出合同、prompt-builder、模型怎么选、结构化输出模式、超时和预算、结果是有界内联还是落 resource。定义编译成指纹，prepare 必须对上。
- **先 prepare，再 run。** prepare 冻结合同、校验输入、解析模型、收成 prepared 指纹；run 才真正发网。prepared attempt 有 known_not_dispatched / dispatched / unknown。
- **输出过两道。** 先 schema 校验，需要时再跑语义 validator。预算、超时、purpose digest 对不上会在闸门拦住，**不把半截结果当成成功**。

功能定义只在需求分册里。本文件不复述功能清单，也不记进度。
