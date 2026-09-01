# testing

写测试时用的假 Host、假时钟和替身。它们认同一份合同，所以测试能跑；它们不能证明真电脑上的安全和真模型调用。

旧代码实际在做这些事：

- **内存 Host。** memory-host 实现握手、时钟、原子存储、授权根等，数据在进程里。fault-host 按脚本在这些口上制造失败。
- **假时间。** virtual-clock 让测试把墙钟拨到想测的那一刻，不用真等。
- **假的人机和工具。** mock HITL（controller / pair / terminal）、mock-tool-runtime、mock-authorized-root、mock-effect-ledger。用来测「等人拍板」和「副作用记账」，不是真的点按钮、真的写盘。
- **拼输入和合同套件。** agent-input-builder、resolution-fixtures、item-02 合同套件、item-04 的内存 session/event。方便把一次 start/continue 的输入摆对。

S1 的完成证据不认这些替身。真模型、真 Host 另测。

## 现役怎么拆

- `core/`：替身必须遵守的同一合同。
- `api/`：测试里创建 Memory Host、推进虚拟时钟的入口。
- `plugin/`：脚本化故障点和 resolver，只在测试里挂。

现役尚未实现。不从 Archive 迁回源码。
