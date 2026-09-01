# model

模型目录、密钥和一次调用。JS 准备请求、看流式事件；真正的 HTTP 和 API Key 在 Host 里。没有「读回密钥」的口。

旧代码实际在做这些事：

- **目录和凭证。** 模型条目走 admin 登记。credential 只写：创建/替换把 SecretIngress 交给 Host，inspect 只能看到 provider、标签和状态（ready / reauth_required / unavailable / deleted），看不到明文。轮换和删除有独立阶段，删完要能证明 keyDestroyed。
- **这次用哪台模型。** resolution 可以指定模型，或按 purpose 绑。会冻住目录快照和凭证状态；凭证要重登就不能假装还能调。
- **先准备，再让 Host 发网。** prepare 把路由、鉴权方案、头、请求体收成 digest 和 dispatch 意图。Host 的 model.network 用 use token 去发，不把 Key 带回 JS。可以 inspect 进行到哪、可以 cancel。
- **协议 adapter，不是平台 SDK。** openai、openai-compatible、anthropic 把内部的规范请求/事件翻成对应线上格式（流式文本、工具调用、失败）。用户显式选协议，不做自动探测。
- **用量和冻结工具。** usage 分 provider 上报和本地估算，对不上就记 unknown 原因，不编数字。一次调用可以冻住工具表，避免跑到一半工具清单变了。

## 现役怎么拆

- `core/`：凭证状态、解析、准备、取消、用量规则。
- `api/`：登记模型/凭证、发起调用、订阅流式事件的入口。
- `plugin/`：OpenAI-compatible / Anthropic-compatible 等协议 adapter，由用户显式选择。

现役尚未实现。不从 Archive 迁回源码。
