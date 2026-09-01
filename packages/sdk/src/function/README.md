# function

Product Function：给一次模型调用钉死「输入长什么样、输出长什么样、用哪套提示词、用哪个模型」。不是任意 JS 函数，也不是 Agent 工具循环。跑完要拿到对得上 schema 的结果。

旧代码实际在做这些事：

- **合同。** contract 是一份编译过的 JSON Schema，方向是 input 或 output。登记走 admin。语义校验器（validator）可以挂到输出上，但挂的是描述符，不是把校验代码写进定义里。
- **产品函数定义。** 绑一对输入/输出合同、一个 prompt-builder、模型怎么选（指定模型或按 purpose 解析）、结构化输出模式、超时和预算、结果是有界内联还是落到 resource。定义会编译成指纹，后面 prepare 必须对上这枚指纹。
- **先 prepare，再 run。** prepare 把合同冻结、校验调用方输入、解析模型、挂上 prompt-builder、把这次要用的绑定收成 prepared 指纹。run 才真正发网。prepared attempt 有 known_not_dispatched / dispatched / unknown，取消和失败都有终态，不靠「看起来停了」。
- **提示词是挂上去的。** prompt-builder 把类型化输入变成模型消息。descriptor（key/version/fingerprint）写在定义里，真正的 JS 回调经 attachment 挂到当前 Runtime；对不上就不能跑。
- **输出要过两道。** 先按输出合同做 schema-validation；需要的话再跑语义 validator。预算、超时、purpose digest 对不上会在闸门拦住，不会把半截结果当成成功。

## 现役怎么拆

- `core/`：合同编译、prepare 冻结、schema 校验和终态规则。
- `api/`：登记合同/产品函数、prepare、run 的入口。
- `plugin/`：App 自定义 prompt-builder 和 semantic validator，只能挂到冻结描述符上。

现役尚未实现。不从 Archive 迁回源码。
