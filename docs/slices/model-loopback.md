# 模型回环端点一致性

消费结果：Molis Cognia 已配置的本机 HTTP 模型可经原 Prologue Session/Run/Node Host 完成整理和取消；模型目录与 Run 不再给出相互矛盾的端点判断。基于消费包对应的 a7e785b8 修复，保留其后的当前工作区不受影响。

范围：Model 的目录及启动输入共用端点形状校验，HTTPS 或 HTTP 回环；Host 提供同一回环主机判断，精确识别 localhost、其子域、127/8 IPv4 和 ::1，拒绝看似回环的公网域名。登记不是授权。Session 继续只拥有 Run 生命周期；真正发出仍经过原 Host 网络许可、DNS、重定向和凭据来源检查，不新增执行链、槽或状态。

合同依据：[Model](../../packages/sdk/src/model/README.md)、[Session](../../packages/sdk/src/session/README.md)、[Host](../../packages/sdk/src/host/README.md)，需求为模型目录、Run 与 Host 网络放行。允许修改上述模块中的端点校验、对应测试/合同和消费包。默认禁止网络、回环需显式授权、凭据来源约束是硬边界；协议和 Host 仍通过既有槽替换；App 传 endpoint 和 network.model/loopback；用户模型设置及文案归消费 App。

不合法 URL、非回环 HTTP 在登记/启动前失败；合法回环缺少网络授权由 Host 拒绝，零请求。正常完成和取消保留原终态与回放，不自动重试；不改恢复语义。

同一回环识别修正同步到 crates/prologue-host-tauri/src/network_guard.rs，保持两个 Host 的判据一致；使用 Rust 标准 IPv4 解析而非 127 前缀匹配，识别 URL 的 [::1] 主机形式。补充 cargo test --manifest-path crates/Cargo.toml -p prologue-host-tauri --lib network_guard 验证真实原生目标检查函数。npm 包只包含 Node/Tauri JS SDK，Rust 源修正随可重建补丁保存，不声称已替换原生安装版。

验证：pnpm exec vitest run packages/sdk/test/model-loopback.live.test.ts packages/sdk/test/model-catalog-audit.test.ts packages/sdk/test/host-network.test.ts packages/sdk/test/host-network.live.test.ts；pnpm build；pnpm exec tsc -p tsconfig.typecheck.json。真实受控 HTTP Provider 经公开 Runtime/Session 入口验证请求、结果、权限拒绝和取消；再用重打包 SDK 验证 Molis 实际动作和浏览器路径。测试响应不代表商业模型质量。
