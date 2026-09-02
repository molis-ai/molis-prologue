# policy

这件事能不能干：允许、要问人、还是拒绝。评完发一张 policy-receipt，Agent 才能往下走。Host 仍会再检查一遍，策略包不能代替 Host。

旧代码实际在做这些事：

- **对着能力 + 目标评规则。** 输入是 approval-policy、能力描述、目标和当前规则集。决定 allow / ask / deny。原因包括硬拒绝、规则拒绝/询问/允许、默认拒绝、审批被关掉。
- **有些事永远不行。** hard-deny 覆盖进程（格式化磁盘、进程爆炸、shell 绕过）、路径（逃出授权根、符号链接逃逸、敏感根）和网络（DNS 乱跳、明文送密钥、连私网/元数据地址）。这些不靠用户点同意就能放行。
- **权限快照。** 一次运行钉死的规则集，有内容哈希。profile 解析出当前用哪份。sandbox-mode：read_only / workspace_write / danger_full_access。approval-policy：untrusted / on_request / never。
- **回执。** policy-receipt 可 issue / inspect / revoke / assert，状态 active / expired / revoked。过期或撤销后不能再当授权用。sandbox lease 把「沙箱已套上」变成可检查的事实。

## 现役怎么拆

- `core/`：规则、硬拒绝、权限快照和回执规则。
- `api/`：求评、发回执、发布权限快照的入口。
- `plugin/`：规则来源或沙箱套法可换；硬拒绝和 Host 再检查不能绕。

现役尚未实现。不从 Archive 迁回源码。
