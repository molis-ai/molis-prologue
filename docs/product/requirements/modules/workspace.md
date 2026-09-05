# 工作区

> 集合：通用模块
> 模板：模块 / 引擎父分册

## 文档身份

- 拥有：用户点名允许的那棵目录，以及在这棵树里读、改、跑命令。状态机在下面各逻辑说明里。
- 不拥有：沙箱 / 审批档位定义、密钥、产品 Change Set。
- 依赖：Host、副作用链、Context 的忽略规则。
- 被谁组合：编码 Agent、工作台。

## 这是什么

路径在 Host 里解析。Agent 搜索、给出 Diff、批准后写入，再批准跑测试命令。

## 逻辑说明

- [授权根与读取](./workspace/root.md)
- [补丁](./workspace/patch.md)
- [命令与有界脚本](./workspace/command.md)
- [检查点与回滚](./workspace/checkpoint.md)
- [后台命令](./workspace/background.md)：丢后台、稍后取、行事件唤醒
- [交互进程](./workspace/pty.md)：可复用的 PTY；写 stdin 也过门
- [文件监视](./workspace/watch.md)：外部改动变事件；不自动覆盖

## 不拥有

App 的项目对象、浏览器操作页面、Artifact 回退仓库。

## 依赖哪些其他模块

- [Host](./host.md)、[副作用与策略](../kernel/effect-policy.md)、[Context](../kernel/context.md)、[Resource](../kernel/resource.md)、[Tool](./tool.md)。

## 同名但不是本模块的概念

产品 Change Set 归 App。
