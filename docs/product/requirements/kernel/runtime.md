# Runtime

> 集合：运行内核
> 模板：模块 / 引擎父分册

## 文档身份

- 拥有：App 进入 Prologue 的那一扇门。状态机在下面各逻辑说明里。
- 不拥有：模型协议、Session 状态机、具体 Tool / Memory / 文件命令。
- 依赖：Host 握手与能力声明。
- 被谁组合：所有场景的第一步。

## 这是什么

创建成功之后，App 拿到一个可用的引擎实例：知道自己是谁、Host 能做什么、哪些模块已装上。它自己不去调模型、不去改文件。

## 逻辑说明

- [创建与关闭](./runtime/bootstrap.md)：握手、结构升级、关闭回执
- [应用身份与幂等](./runtime/identity.md)：隔离、精确引用、幂等键范围
- [能力装配](./runtime/composition.md)：预设、策略槽、硬边界、单一权威
- [能力是否可用](./runtime/capability.md)：请求 vs 实际、无网、测试 Host、可重复随机、一页启动
- [登记表落盘](./runtime/registry-store.md)：各域登记表怎么存的统一合同
- [仓库信任门](./runtime/workspace-trust.md)：未信任的根不跑它自带的自动化

## 不拥有

Host 密钥库、场景包舰队、Agent 循环。

## 依赖哪些其他模块

- [Host](../modules/host.md)：握手、能力声明。
- [可观察性](../modules/observability.md)：启动关闭的安全摘要。

不依赖 Agent、Tool、Memory 才能创建。

## 同名但不是本模块的概念

场景包预设见 [场景包机制](../modules/scenario-pack.md)。Maka 口头的 Runtime Host 是本模块，不是 Host。
