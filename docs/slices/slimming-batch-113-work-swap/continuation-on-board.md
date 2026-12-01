# 续跑落在原来那一步上（113-7 G2，换包前补做）

2026-12-01 用户裁定：子任务续跑也要挂在任务板上，在原来那一步上开新尝试。孩子已经做成的那一步只在续跑这条路上重开；整张板已经终态就拒。（2026-12-01 晚问题 11 改口：被停的格之后续跑可以重开、代次加一；「整板终态就拒」随任务板重构 T1 合成一种板、板不再终态而删除。）

## A. 必须改

无。公开类型只多了两个方法（见 C），Work 不实现这两个接口。

## B. 行为变了

1. **`runtime.subagents.continue` 开的新一跑绑在孩子原来那一步上。**
   - 那一步换到新的一代、交给孩子的子会话，上面多一次尝试，记着这一跑的 Run。
   - 这一跑里 `board-read` / `board-report` 能用，报得进那一步。原来续跑没有绑定，这两个工具在它上面不可用。
   - 以前的尝试和进展都留着，另留一条进展「the app continued this subtask」。
2. **每次续跑都是新的一代。** 同一个子会话前一跑的迟到写（带旧代次的报告或转换）报 `TASKBOARD_STALE_GENERATION`，板不动。
3. **已结束的那一步会重开。** 包括 `succeeded`、`failed`、`cancelled` 和卡住等人的 `blocked`：回到没开工（依赖满足就是 `ready`），交给孩子。
   - **只有续跑这条路重开做成了的那一步。** 板的 `retry` 和模型的 `board-*` 工具照旧「成功的不重来」。
4. **这些情况续跑被拒，什么都不起（不发请求、登记表不多尝试）：**
   - 那一步结果未知等核对（`needs-reconciliation`）或挂着等待（`waiting`）：`TASKBOARD_CONFLICT`。
   - 那一步已经被板按 `keepFinished` 裁掉：`TASKBOARD_NOT_FOUND`。
   - 登记里没有那一步（任务步骤入登记之前派出的孩子）：`SUBAGENT_ESCALATION`。
5. **续跑这一跑没报完，那一步交还派出方。** 交给此刻持有上一级步骤的会话，和派出那一跑结束时一样。孩子自己报了 `succeeded` / `failed` 的，留在孩子名下。
6. **登记表的终态等交还落定之后才落。** 原来续跑那一跑一到终态，登记表同一拍就回到终态；现在要等板上那一步交还完。这和派出那一跑一直以来的顺序相同。等结果请订 `subagents.subscribe` 的 `settled`，或等登记表状态，不要假设和 Run 的终态事件同一拍。
7. **起跑时被拒（那一步已经交回孩子之后），那一步回到续跑之前的样子**（[任务板重构 T1](../taskboard-refactor.md) 起；原来是交还派出方）：状态、负责人、结束时刻照旧，只多一代和一条进展「the continuation did not start」。做成了的还是做成了，父步骤不被它挂住；那一步在这期间被别人改过的，才交还派出方。 登记里的 `authority.generation` 跟着更新。下一次带 `expected` 的续跑按新的一代核对，不会因为上一次被拒而报 `TASKBOARD_STALE_GENERATION`。
8. **同一个开始键再续跑一次，仍然是一次新尝试。** 板上一步对同一个开始键只开一次尝试，所以续跑在板上用的请求键带上了代次：`start:<key>#g<代次>`。这一跑冻住的 `idempotencyKey` 也是 `<key>#g<代次>` 这个形式。
9. **板事件。** 重开发 `retried`；从派出方手里拿回来发 `handed-over`；孩子手里本来就有发 `node-reported`。之后是照常的 `attempt` 事件。

## C. 新增

- `TaskBoardStore.resume({ ref, nodeId, session, note, atMs, limits? })`：续跑把那一步交回孩子，规则见 B1–B4。
- `SubagentRegistry.recordAuthority(ref, authority)`：记下孩子那一步现在的位置（代次）。

## D. 注意事项

- 整张板被取消过、或步骤都收场了，续跑照样重开那一步、换一代（[任务板重构 T1](../taskboard-refactor.md) 删掉了板的终态和 `TASKBOARD_TERMINAL`）。
- 板界面会看到做成了的步骤被续跑重开（回到没开工、多一次尝试）。这是预期的，前面的进展和尝试都还在。
- 开始键接近 200 字的，续跑在板上的请求键会再长几个字符；超过 200 会报 `TASKBOARD_PROPOSAL_INVALID`。
