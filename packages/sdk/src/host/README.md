# host

> 层：模块层 · 终态分包的一员，不可增删改名
> 需求主人：[`docs/product/requirements/modules/host/`](../../../../docs/product/requirements/modules/host.md)
> 进入队列：第 1 段

## 唯一职责

JS 与原生 Host 之间的合同和窄桥：握手、只写凭证、网络放行、时钟、原子存储、沙箱声明。授权根上的路径由 Host 强制解析和挡住；读、补丁、命令的产品状态机在 `workspace/`。

## 不拥有

不定义 Session/Run 状态，不拥有产品交互。不拥有授权根上的读、补丁、命令状态机——那些见 `workspace/`。JS 侧不做权限判定——判定在原生 Host。

## 可配与可换

- **槽（可换执行逻辑）：** `host`——原生能力：存储、网络、命令、时钟、沙箱。**现役唯一真的能换的槽。**
  - **可用性：** `host` ✅ 已建。**别读成「今天就能换」**——判据和整张表见 [AGENTS.md §3.7.1](../../../../AGENTS.md)。
- **可配（`config.<模块>`）：** `network` 放行、超时三档（连接 / 空闲 / 总时长）。吸入上限归 `config.resource.intake`，不在这一层。
- **不可配（硬边界）：** 密钥不进 JavaScript、授权根由 Host 强制解析、派出权威只能 Host 回答。

判据见 [AGENTS.md §3.7](../../../../AGENTS.md)。**换一个场景这个数会不会变？会变就该配。**

## 落点

`core/` 内部实现与状态，`api/` 本模块对外入口与类型，`plugin/` 真实适配器。**只建真的有内容的那几个**，不为对称留空目录。

**已开工。** 现役文件按真实职责落在下面的落点里。

**两个真实装配**：`plugin/node.ts` 是桌面那台；`plugin/node-headless.ts` 是没有图形窗口的那台（第 18 段），包着同一台执行器，改的只有能力表（本机吸入 `absent`）、授权根入口（配置点名，不是人点）和凭证入口（环境注入，只进不出）。**少的是能力，不是门。**

## 旧实现做过什么（行为参考）

下面是 `host` + 旧 `storage` 旧实现提炼出来的机制。**这是行为参考，不是本模块的规格，也不是待办清单。** 现役该有什么只看需求分册的完成门；这一节用来开工时知道该去 `Archive/` 看什么、当年踩过哪些坑。

- **握手回执。** JS 交出 App 身份和需要的能力，Host 回 ownerSubjectId、runtimeInstanceId、能力清单、时钟基线。**owner 只能来自这份回执，JS 不能自己编一个用户。**
- **能力清单。** manifest 列这台 Host 会哪些命令：原子存储、日志、租约、schema 迁移、secure-content、读文件、准备/提交补丁、授权根、dispatch-fence、跑程序、沙箱、模型发网、权限快照、policy-receipt。**缺的能力在装配时就是 unavailable，不是跑到一半才发现。**
- **密钥只进不出。** secure-content 写入 SecretIngress，授权使用只拿 use token 和过期时间，可销毁。没有「读回明文」的口。stage / publish 把敏感正文分两步落稳。
- **崩了能对账。** recovery-inspection 给原子提交、secure stage/publish、schema 留可检查指纹，重启后问 Host「做到哪了」，不靠 JS 内存猜。
- **原子存储三件套。** atomic-store 按 owner + kind 读写，commit 必须对上期望版本和 input fingerprint，支持 batch。journal-store 按流追加、按 offset 读，有条数和字节上限。lease-store acquire / renew / release 带 fence——别人占着是 `LEASE_HELD`，自己丢了是 `LEASE_LOST`。
- **schema 迁移**按目录一步步从 fromVersion 升到 toVersion，每步有 verified 回执；租约丢了或步失败就停，**不跳步**。

功能定义只在需求分册里。本文件不复述功能清单，也不记进度。
