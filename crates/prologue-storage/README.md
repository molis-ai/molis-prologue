# `prologue-storage`

Host 背后的本地库。原子提交、加密正文、会话大结果都写在这里。

旧代码由 Tauri Host 调用，不向 JavaScript 暴露 SQL 或文件路径。App 看不到库长什么样，只能通过 Host 回执知道成没成功。

## 现在

crate 已建好，源码还是空的。当前切片真正需要落盘时再写，不为了目录对称提前做完整数据库。
