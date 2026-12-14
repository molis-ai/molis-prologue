# Model

> 集合：运行内核
> 模板：模块 / 引擎父分册

## 文档身份

- 拥有：怎么对语言模型说话。状态机在下面各逻辑说明里。
- 不拥有：密钥库、大文件本体、Agent 何时换模型。
- 依赖：Host 只写密钥与网络；大图大文走 Resource 引用。
- 被谁组合：只调模型、有限函数、Agent、多模态场景。

## 这是什么

App 选定协议、服务地址和模型名。Prologue 把请求变成该协议认识的形状，把流式字节变成公开事件，把用量和错误变成稳定事实。密钥由 Host 在出网前注入。

## 逻辑说明

- [协议适配](./model/protocol.md)：OpenAI / Anthropic 兼容，不自动探测
- [模型目录与解析](./model/catalog.md)：精确引用、歧义失败、端点与备选
- [一次调用](./model/call.md)：准备与发出、流式、取消、结构化、图文、体积
- [Prompt cache](./model/prompt-cache.md)：关闭 / 尽力 / 必须
- [用量](./model/usage.md)：reported / estimated / unknown 与花费预算
- [备选链](./model/fallback.md)：默认关；换目标就是新尝试、新回执
- [结构化输出](./model/structured-output.md)：不要 / 必须原生 / 本地校验三档
- [限流与重试](./model/retry.md)：服从 `Retry-After`；已派出未知绝不自动重发
- [出图](./model/image.md)：与语言模型平级的独立图像协议 adapter（生成 / 改图 / 局部重绘，字节只进资源库）
- [说话与听写](./model/speech.md)：与语言模型平级的独立合成与听写 adapter（按字节收音频、不进事件账）

## 不拥有

钥匙串、Memory、压缩摘要、大结果分块、计费后台、实时音视频通道。

## 依赖哪些其他模块

- [Host](../modules/host.md)：密钥、网络、认证注入。
- [Session](./session.md)：调用挂在 Run 上。
- [Resource](./resource.md)：多模态引用。
- [副作用与策略](./effect-policy.md)：出网是否允许。
- [Context](./context.md)：打包指纹供缓存失效；token 估计不在这里。

## 同名但不是本模块的概念

Prompt cache ≠ Memory 热缓存 ≠ 压缩摘要 ≠ 大结果分块。
