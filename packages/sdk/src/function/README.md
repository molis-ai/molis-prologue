# function

> 层：引擎层 · 终态分包的一员，不可增删改名
> 需求主人：[`docs/product/requirements/engines/function/`](../../../../docs/product/requirements/engines/function.md)
> 进入队列：第 12 段

## 唯一职责

有输入输出合同的 AI 函数：先钉死 schema 再调模型，拿类型化结果。不装 Agent 时它仍是完整产品。

## 不拥有

不是 Agent 工具循环。本地校验失败不算类型化成功。

## 可配与可换

- **槽（可换执行逻辑）：** 无。这个模块没有第二家 App 一定要换的执行逻辑。
- App 定义输入、输出、提示词、模型、可选幂等键和校验说明。用户通过应用决定是否重试。协议适配复用模型槽。
- **不可配（硬边界）：** 先钉 schema 再调模型的顺序。

判据见 [architecture.md §16.5](../../../../docs/product/architecture.md#165-每个模块开工前必答四问写入模块-readme可配与可换与短合同)。**换一个场景这个数会不会变？会变就该配。**

## 落点

`core/` 内部实现与状态，`api/` 本模块对外入口与类型，`plugin/` 真实适配器。**只建真的有内容的那几个**，不为对称留空目录。

**已开工。** 现役文件按真实职责落在下面的落点里。

- App 注册完整 id、label 和输入输出校验器，同 id 原地更新。移除 version 和 contractVersion。不兼容的定义改用新 id，校验器不落盘。
- 按函数 id 与原始键隔离成功结果，按需点读。公开调用不传键时不持久化。Runtime 幂等口对相同输入回放，输入不同报冲突。带键的输入与产出只进入 Host 加密体，失败不留半份成功。撤回校验器时只能查看已验证过的结果。可用 replayFunction(key, ref) 指定合同。
- 模型往返**接在同一套 Session / Run 上**（见 `composition/core/runtime.ts`）——不另起一条循环。

公开使用 createRuntime({ preset: "typed-function", ... }) 返回的 functions、runFunction、replayFunction。原独立工厂 createFunctionRegistry、createFunctionEngine 和内部调用、存储类型不再导出。幂等键在同一 Runtime 内合并并发。不同进程同时首次调用有可能各请求一次模型，最终只认同一份提交。显式回放只读，省略合同引用时比较已登记函数的完成时间，同毫秒取最后遍历到的函数。

## 旧实现做过什么（行为参考）

下面是 `function` 旧实现提炼出来的机制。**这是行为参考，不是本模块的规格，也不是待办清单。** 现役该有什么只看需求分册的完成门；这一节用来开工时知道该去 `Archive/` 看什么、当年踩过哪些坑。

- **合同是编译过的 JSON Schema**，方向 input 或 output。语义校验器挂的是描述符，不是把校验代码写进定义。
- **函数定义**绑一对输入/输出合同、prompt-builder、模型怎么选、结构化输出模式、超时和预算、结果是有界内联还是落 resource。定义编译成指纹，prepare 必须对上。
- **先 prepare，再 run。** prepare 冻结合同、校验输入、解析模型、收成 prepared 指纹；run 才真正发网。prepared attempt 有 known_not_dispatched / dispatched / unknown。
- **输出过两道。** 先 schema 校验，需要时再跑语义 validator。预算、超时、purpose digest 对不上会在闸门拦住，**不把半截结果当成成功**。

功能定义只在需求分册里。本文件不复述功能清单，也不记进度。

提供幂等键的 input 必须是可完整往返的 JSON 值。Date、Map 等由 App 显式转换。没有幂等键时不访问回放库，自定义提示词仍可处理这类输入。

prompt、validateInput、validateOutput 收到独立数据副本。校验器只作判定，不能修改回执或回放数据。同键以原始 JSON 输入判断，输出在命中和回放时按当前合同复核。
