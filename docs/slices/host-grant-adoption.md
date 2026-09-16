# 消费已有原生目录授权

## 目标与依据

Flyleaf V0.1 Coding Agent 多轮读取的前置接缝。依据 workspace/root、Host README 与 Session 无关；沿第 8 段已完成「授权根与读取」做真实消费补充验收，不插入新的业务功能队列。

当前 `runtime.workspace.authorize({path})` 只能让 JS 提交路径；Tauri 的真实授权实现 `workspace::authorize` 与 HostState 为私有，消费 App 只能调用明确标为非公开的 testing 入口。Flyleaf Projects 已在 Rust 持有用户选中目录，不能为 AI 再选一次，也不能把裸路径传回 WebView。缺的仅是公开接入。

## 行为与唯一主人

1. `prologue_host_tauri::authorize_workspace(&AppHandle, PathBuf)`（最终命名可作同语义调整）是给受信任消费 App 原生代码的公开入口，返回公开 `WorkspaceGrant`。内部使用当前 Tauri 插件的同一 HostState/roots 和现有授权实现；已有 IPC 命令同用该实现。无重复根表，不导出 HostState、不调用 testing、不新增允许 JS 任意方法调用的通道。插件未安装、目录不存在/非目录时明确失败，回执和错误不含原始路径。公开函数不自动代表用户授权，调用 App 必须先核验已有用户授权；这条在消费 App 原生桥验收。
2. `runtime.workspace.adopt(grant, options?)` 消费 Host 已签发的 `WorkspaceGrant`，不消费路径。先校验引用形状并通过同一 Host 核验根可用，拒绝伪造/另一 Host 的根；成功后与原 authorize 共用域登记流程：有界读取根忽略规则、冻结档位/工作目录与不可信初态。失败不留下域根，既有根不受影响。不存在无校验的 registerRoot 后门。
3. authorize 与 adopt 都只由 workspace 拥有域事实；Host 拥有原生授权与读取。原接口保持。进程退出根仍失效，消费 App 须按自己的持久授权规则在新进程重新核验并签发；本项不持久化 Prologue 根，不改变用户信任、不扩大写入权限。

## 四层与范围

硬边界：有效 Host 授权、路径只在原生、根不互通、失败零域登记。可替换：既有 Host 实现。App 配置：既有 posture 与忽略规则；不加新阈值。用户：目录选择与项目信任，SDK 不假定选择。

允许生产路径：`packages/sdk/src/workspace/core/root.ts`、必要的 workspace 公开导出、`crates/prologue-host-tauri/src/lib.rs`、`crates/prologue-host-tauri/src/workspace.rs`。测试只新增/修改相关 workspace grant/adopt 测试及原生相关测试。文档由 Codex 维护；不得改 composition/runtime、Session/Run/Agent、依赖或 Archive。Grok CLI / grok-4.6 / xhigh 是唯一生产 writer，独立副本实现；遇到超范围必要改动先报事实。

## 验收

- 原 authorize 行为不变，adopt 的真实 Host 授权可 list/read，忽略规则与默认不信任一致；同样的根内/越根限制仍成立。
- 无效/跨 Host/失效根拒绝且无新域根；传入对象修改不能改变已登记根。
- 两个真实临时目录不混读；新 Host 不认旧授权。定向测试必须调用生产公开入口，独立预期并核最终 roots 状态。
- Tauri 公开 Rust 入口编译，最终 Flyleaf 真桌面从既有 Projects 授权到模型读文件的链路补真实消费证据；此证据未跑前队列保持补验收状态。

验证：SDK typecheck/build、相关 workspace 定向测试（含真实 Node Host 磁盘）、crate check/相关原生测试；消费端真实 Tauri。不上模型也可完成当前接口验证，模型与桌面验证由父项继续。未运行明确写未运行。

## 2026-09-09 接口验收

Grok CLI / grok-4.6 / xhigh 在独立副本实现，主会话审查并无冲突集成 3 个生产文件与 2 个测试文件。新增授权测试 4 项、既有 root/ignore/trust 回归 27 项通过；SDK 构建通过；Rust workspace_grant 5 项公开原生入口测试通过，证明和 IPC 共享根、跨 App 不互通、越根拒绝及缺插件/无效目录安全失败。Rust 测试使用 Tauri MockRuntime 加真实磁盘，不是可见桌面证据。

全仓 tsconfig.typecheck.json 有 10 处既有测试类型错误，改动前副本与候选输出完全相同，不在本项扩修。目录授权接口已具备接入条件；最终 Flyleaf 真实 Tauri 与模型读文件仍未跑，关联队列继续保持补验收。
