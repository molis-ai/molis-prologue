# `prologue-host-tauri`

桌面 App 自带的原生 Host。窗口里的 JS 调 SDK，真正碰这台电脑的是这一层。

每条命令都是类型化入口，没有通用「随便 invoke 一下」的后门。JS 只拿到不透明引用和回执，看不到密钥、真实路径或原始报文。

## 写入与进程的职责

`Mutation` 只拥有文件修改、检查点及回退；`Processes` 只拥有命令派出、前台/后台/交互进程、输出与取消。Host 命令入口先解析授权根，再调用对应主人，不增加第二套 SDK 副作用链。stdout/stderr 同时排空且各保留至多 64 KiB；多字节跨块与截断不产生坏字符，非法字节游标明确失败。进程及管道结束后才发布 done/退出码；取消仍杀进程组，已结束的取消返回 false。

## 现有能力

- **握手与身份。** 报出这台 Host 真有的能力；缺必需能力就失败，不降级成「先用着」。**报的是这次构建真的授予的那几档**——见下面「能力表照实报」。
- **只写凭证。** API Key 进钥匙串，JS 读不回来。出网前由本层注入 `Authorization: Bearer` 或 `x-api-key`。
- **模型发网。** 准备、执行、取消、查询四条命令，流式字节回给 JS 解析。
- **授权根内文件操作。** 用户点名一棵目录后签发不透明根引用，列举、搜索、读取、补丁、移动与回退都经同一授权根检查，挡住 `..` 与符号链接逃逸。进程退出授权失效。
- **进程与存储。** 前台、后台及交互进程共用输出与取消规则；本地存储支持 CAS、批次和安全正文。写文件与进程需要 App 的相应 ACL/能力声明，且 read-only 档位默认拒绝；不提供 OS 沙箱。

网络目标按解析后的 IP 检查，包括 IPv6 与 IPv4 映射地址；每一跳 DNS 的所有候选必须通过，HTTP 客户端固定使用该次结果，不能再次解析或经环境代理绕过。解析服从取消和总超时。对应 SYS-16/17 的范围与验证见 [本次短合同](../../docs/slices/system-review-fixes.md)。

## 能力表照实报（**接入方要改一行**）

`permissions/default.toml` 里，**改文件（`workspace-write`）和跑命令（`workspace-command`）是要显式再加的两档**。而握手回执从前无条件把它们报成 `present`——那张表是编译期常量，跟这次构建实际授予的档位无关。

后果不是一句风格问题：Runtime 的 `require` 检查依据的就是这张表，所以**那道门在这台 Host 上永远通过**，真正的拒绝要等到第一次写盘。那时「有没有这个能力」已经被当成「有」用了一路。消费 App 发现了这件事，只好自己绕过去问 Tauri 的真实 ACL。

插件问不到那份 ACL：Tauri 的 `RuntimeAuthority` 是 crate 私有的，`Context` 上那个入口标着不稳定且只在构建期。**但 App 说得出**——capability 文件是它自己写的。所以现在由它声明：

```rust
// 默认那一档：读得了，改不了，跑不了命令。
tauri::Builder::default().plugin(prologue_host_tauri::init())

// 也授予了改文件和跑命令（记得 capability 文件里也要加上那两档）。
tauri::Builder::default().plugin(prologue_host_tauri::init_with_grants(
    prologue_host_tauri::HostGrants::default_set()
        .with_workspace_write()
        .with_workspace_command(),
))
```

**默认是最小的那一档。** 一个什么都不说的 App 拿到的是一份诚实的表；要多的得自己开口，而它正是知道答案的那一个。说谎仍然可能——但那得是一次主动的谎，不是一个没人改得动的常量。

声明能力表**不是一个把没实现的东西说成有的口**：`sandbox` 和 `resource.intake` 照旧是 `absent`，App 说什么都改不动它们——那两样这台 Host 真的没做。

> **已经在用 `init()` 而且确实授予了写/命令档的 App：要改成 `init_with_grants(...)`**，否则握手会照实报 `absent`，而 `require(["workspace.write"])` 会在创建 Runtime 那一刻就失败。**那正是这次改动要的行为**——它把「第一次写盘才发现」提前到了握手。

## 消费 App 原生授权入口

公开 `authorize_workspace` 供受信任 App 的 Rust 代码在确认用户已授权后调用；与 workspace_authorize IPC 共用同一根登记实现和当前插件状态，返回公开 WorkspaceGrant，不暴露路径或 HostState。未安装插件/目录不可用明确失败。它不替 App 判断用户是否授权，App 必须先核验；不得把它接成不受限的插件业务入口。行为与验收见 [补充合同](../../docs/slices/host-grant-adoption.md)。

存储 CAS 的版本检查与落盘由逐记录独占写声明覆盖，跨进程仍只有一个写主人。声明崩溃遗留不自动抢占，返回 STORAGE_CONFLICT 并交回对账；读口可检查已提交记录。
