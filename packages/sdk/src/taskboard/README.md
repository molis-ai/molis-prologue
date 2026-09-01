# taskboard

一张任务板：目标、节点、依赖。Agent 可以按这张图走，但板本身不执行工具。

旧代码实际在做这些事：

- **板和节点。** 创建板、设/清目标、加节点、改依赖。节点种类：agent / tool / approval / checkpoint / synthesis。节点可以开始、完成、失败、取消；整板也可以取消。
- **依赖是 DAG。** dag-reduce 根据依赖算出谁能跑。失败策略：连带失败、连带取消、或堵住依赖者。
- **计划灌进去。** plan-ingest 把某次 run/turn 的计划图（有大小和预算上限）灌进板，带哈希和幂等，避免同一份计划灌两次。
- **怎么跑这张板。** execution-mode 在这层是 plan 或 build。可以按状态过滤节点、分页列出、subscribe 看变更。

goal-outcome 只记目标结果这句话，不在板上另开执行通道。

## 现役怎么拆

- `core/`：板、节点、DAG 和计划灌入规则。
- `api/`：建板、改节点、灌计划、订阅变更的入口。
- `plugin/`：计划从哪来可换；节点怎么变成 effect 仍走 Agent/tool。

现役尚未实现。不从 Archive 迁回源码。
