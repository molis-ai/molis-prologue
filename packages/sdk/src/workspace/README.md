# workspace

> 层：模块层 · 终态分包的一员，不可增删改名
> 需求主人：[`docs/product/requirements/modules/workspace/`](../../../../docs/product/requirements/modules/workspace.md)
> 进入队列：第 8 段（读）、第 10 段（写与命令）

## 唯一职责

用户点名授权的那棵目录上的事：授权根与读取、补丁提案与应用、检查点与回滚、受控命令与有界脚本。

## 不拥有

不拥有审批链（`effect-policy/` 拥有），不拥有产品 Change Set 或 Project 页面。

## 可配与可换

- **槽（可换执行逻辑）：** **不另设槽。** 补丁怎么应用、命令怎么跑，缝在 `host` 上。
  - **可用性：** `host` ✅ 已建。**别读成「今天就能换」**——判据和整张表见 [AGENTS.md §3.7.1](../../../../AGENTS.md)。
- **可配（`config.<模块>`）：** 受控命令名单、脚本上限。
- **不可配（硬边界）：** 授权根外一律失败；单一写主人。

判据见 [AGENTS.md §3.7](../../../../AGENTS.md)。**换一个场景这个数会不会变？会变就该配。**

## 落点

`core/` 内部实现与状态，`api/` 本模块对外入口与类型，`plugin/` 真实适配器。**只建真的有内容的那几个**，不为对称留空目录。

**已开工。** 现役文件按真实职责落在下面的落点里。

## 旧实现做过什么（行为参考）

下面是 旧 `checkpoint` + 旧 `agent` 的补丁侧 旧实现提炼出来的机制。**这是行为参考，不是本模块的规格，也不是待办清单。** 现役该有什么只看需求分册的完成门；这一节用来开工时知道该去 `Archive/` 看什么、当年踩过哪些坑。

- **补丁不直接写。** prepare-patch / commit-patch：在授权根内对一条路径准备替换文本，进 mutation-queue，再提交。队列和补丁只认路径指纹和期望内容，**不把明文路径或文件字节散在意图里**。
- **检查点有生命周期。** capturing → ready / failed。为什么打：before_mutation、after_batch、manual。快照绑 session / operation / authorized-root，可以有父检查点形成一条线。
- **Host 才真正抓盘。** host-snapshot 只记不透明路径、字节哈希和大小。symlink、目录、套接字、过大文件、跨根改名判 excluded，**不假装能回退**。covered / skipped 分开记账。
- **回退是另一次受控动作。** rewind 先立 proposal，等人批准，再派给 Host：prepared → awaiting_approval → dispatching → completed / failed / reconciliation_required。可先 preview 再 confirm，也可 revoke 还没执行的提案。
- **落盘的是索引和状态，不是整棵树。**

功能定义只在需求分册里。本文件不复述功能清单，也不记进度。
