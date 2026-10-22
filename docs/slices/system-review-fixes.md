# 系统评审：原生 Host 的网络与写入边界

状态：执行中，2026-10-21，Codex；本轮只做本地提交与验证，不发布包。

SYS-16 修复 Native 的字符串私网判据：按 URL 解析后的 IP 检查 IPv4、IPv6、IPv4 映射地址，DNS 所有候选均通过才连接，逐跳重新解析并将该次解析固定到 HTTP 客户端。显式 loopback、同源凭据与五跳上限不变；原生 Host 未声明代理入口，不从环境暗中绕过地址检查。解析受原调用取消与总超时控制，解析拒绝没有派出记录。文件边界是 `network_guard.rs` 与命令装配，测试走原生 IPC 和本机 TCP。

SYS-17 在文件变更、回退、进程启动与交互输入处核当前 sandbox 声明。默认 read-only 拒绝且无文件或进程副作用；workspace-write/danger-full-access 仍受已有授权根、命令和 ACL 约束。取消和读进程输出仍可用，收紧档位不代替取消已运行进程。本次不实现 OS 沙箱，能力表继续报 absent，不改变公开 wire schema。同步写持有档位锁到落盘；进程入口只持锁到 spawn/输入完成，不能让长命令阻塞收紧。

SYS-38 同步 Host README 的现有文件、进程和存储能力。消费方换包（SYS-13）单独沿原计划，不将原生 Rust 修复冒充 Node SDK 已换包。

验收：SYS-16 私网/映射地址和重定向拒绝，DNS 拒绝零派出，允许的本机 TCP 真正工作；SYS-17 实际 IPC 的 patch/move/rewind/command/background/interactive 在 read-only 下失败且目标不变，切换档位后正向路径可用，重新收紧后拒绝。执行 `cargo test -p prologue-host-tauri`、`cargo clippy -p prologue-host-tauri --all-targets -- -D warnings`、`cargo fmt --all -- --check`，并按仓库要求跑质量检查。测试编号写在对应测试名中。

## 本轮验证结果

SYS-16/17 的 Native 全套 `cargo test -p prologue-host-tauri --locked` 通过（真实本机 TCP、文件与进程，IPC 分发使用 Tauri MockRuntime，没有启动原生 WebKit）。私网和 IPv4 映射地址在 prepare 拒绝；看起来是域名的 localhost. 在 DNS 阶段拒绝，dispatched 保持 false；合法本机首跳能发出，私网重定向无第二跳。默认 read-only 的补丁、移动、前台、后台、交互启动拒绝且无目标变化；已有交互输入和回退在重新收紧后拒绝；放宽后的真实 patch/command/rewind 通过。

Native clippy 全目标无告警，fmt 通过。`pnpm quality` 通过：67 个测试文件、679 条测试，干净安装消费者的边界拒绝、本机 HTTP、导入重放、磁盘重开通过。没有调用外部商业模型、没有换 Molis Work 的 vendored 包，没有宣称原生 WebKit 或用户本人验收完成。日志位于本机 `/tmp/system-review-prologue-native-3.log`、`/tmp/system-review-prologue-quality.log`。
