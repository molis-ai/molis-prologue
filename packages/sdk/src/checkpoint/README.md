# checkpoint

改授权根里的文件之前，先打一份检查点；出事了可以 rewind 回去。它不管 Agent 怎么想，也不自己拷文件字节——抓盘是 Host 的事。

旧代码实际在做这些事：

- **检查点有生命周期。** capturing → ready / failed。为什么打：改之前（before_mutation）、一批改完（after_batch）、或人手打（manual）。快照绑在 session / operation / authorized-root 上，可以有父检查点，形成一条线。
- **Host 才真正抓盘。** host-snapshot 只记不透明路径、字节哈希和大小。symlink、目录、套接字、过大文件、跨根改名会被判 excluded，不会假装能回退。covered / skipped 分开记账。
- **回退是另一次受控动作。** rewind 先立 proposal，等人批准，再派发给 Host 去套回去：prepared → awaiting_approval → dispatching → completed / failed / reconciliation_required。可以先 preview，再 confirm；也可以 revoke 掉还没执行的提案。
- **落盘的是索引和状态，不是整棵树。** persist-checkpoint / persist-rewind 加上 session index，方便按会话把点找回来。给 Host 的 m3-checkpoint 把手专门对应「动手前先打点」。

## 现役怎么拆

- `core/`：检查点状态、覆盖范围、回退提案规则。
- `api/`：打点、查看、预览回退、确认回退的入口。
- `plugin/`：Host 侧抓盘方式可替换，什么算可回退仍由 core 定。

现役尚未实现。不从 Archive 迁回源码。
