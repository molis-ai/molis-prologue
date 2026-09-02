# artifact

工作产物的形状和「打算怎么改它」，不是资料库，也不负责真的把文件写出去。一份产物是带类型、标题、发布状态和所有者的快照；改它要先立一份变更意图。

旧代码实际在做这些事：

- **快照长什么样。** snapshot 一层层收齐：类型（artifact-type）、标题、publication（draft / published / archived）、引用、snapshot-owner、时间戳，最后挂上 snapshot-asset（内容是 `result-resource`）。字段闭集，不能夹带路径、授权或可执行回调。
- **改之前先立意图。** mutation-intent 对着某一版产物：要对上期望版本和策略版本，带过期时间，mutation-intent-preview 也是一份 `result-resource`，再用 mutation-intent-hash 把这次改动钉死。预览和哈希对不上，意图就不成立。
- **只管合同，不落地。** 这包只校验形状。持久化、真正改内容、给用户看预览 UI，都不在这里。

## 现役怎么拆

- `core/`：产物快照和变更意图的闭集规则。
- `api/`：登记、预览、发布产物时要遵守的入口形状。
- `plugin/`：App 增加产物类型或预览方式，仍走同一套变更意图，不另开写入通道。

现役尚未实现。不从 Archive 迁回源码。
