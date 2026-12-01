# 跨板与一笔写（任务板重构 T4）

见 [任务板重构](../taskboard-refactor.md) T4。App 给一个板规则，说模型这一侧谁能读、改哪张板；跨板交办走 `board-plan`；派子任务与 `board-open` 放下的步骤和开尝试同一次写入。

## A. 必须改

1. **新错误码 `TASKBOARD_ACCESS_DENIED`**：App 的板规则不让模型这一跑读或改那张板。按错误码穷举分支的地方要收它（补救在 App 的规则那一侧，和「这一步不归你」的 `TASKBOARD_NOT_ASSIGNED` 分开处理）。
2. **原来靠「同在一张板上持有步骤就互通」隔开不同项目 / 对话的 App，要给 `boardAccess`。** 那条隐式互通删了；不给规则时，两条各在某张板上持有步骤的会话就互相够得着（同一 Runtime 默认有权）。要「同项目内互通、跨项目拒」，就在规则里这么答：

   ```ts
   createRuntime({
     boardAccess: (who, board, action) => sameProject(who.session, board),
   });
   ```

   规则同步回答，抛错按不许算。原来用工具前钩子拦板工具（拒报别的项目的板、拒 `board-plan` / `board-revise` 等）的，改成这一个规则。

## B. 行为变了

1. **会话之间够不够得着。** 同一棵会话树照旧；不在一棵树里时，`a` 许改 `b` 持步骤的某张板、`b` 也许改 `a` 持步骤的某张板，就互相够得着（寄信、注入、归档、分叉、等信，App 投递的 request / notice / reply 也按这一条）。原来要求同一张板。一步不持、又不在一棵树里的仍够不着（`DELIVERY_SCOPE_REFUSED`）。
2. **交接（`handoff`）只在同一张板上换手**，App 与模型两条路一样；跨板被拒，说法指向 `board-plan`。
3. **`board-wait` 可以等别的板上的步骤**：规则许读就行（不给规则就是任何一张板）。原来别的板上的步骤只认自己会话树里的持有人，否则按「不存在」报 `WAIT_CONDITION_INVALID`；现在不许读的报 `TASKBOARD_ACCESS_DENIED`。命令、请求、问题的等待不变。
4. **模型碰板的每一条路先问规则**：`board-read`（读），`board-plan` / `board-revise` / `board-open` / `board-report` / 交接换手 / 派子任务（写）。不许就 `TASKBOARD_ACCESS_DENIED`，零写入、零派出。
5. **`board-plan` 点名另一张板 = 跨板交办**：加上的步骤带 `from: { board, node }`（这一跑持着的那一步，由 Runtime 填，模型给不了；没持步骤就不带）。
   模型点名的会话负责人（`board-plan` 的 `session`、交接的收件会话）要在这台 Runtime 里（不在 `TASKBOARD_PROPOSAL_INVALID`），规则要许**它**改那张板（不许 `TASKBOARD_ACCESS_DENIED`；交接是 `DELIVERY_SCOPE_REFUSED`），整组零写入。不给规则时任何一条真有的会话都能被点名（同一 Runtime 一个作用域）；要隔开就给规则。
   `board-wait` 等一步算读：规则只不许改的板上照样挂得上。
6. **一步连同尝试一次写入。** `board-open` 开新步骤、派子任务开新步骤：步骤和 `dispatching` 尝试在同一个板版本出现（`node-added` 后跟 `attempt`），板版本比原来少加一。派子任务点名一步：交给孩子和开尝试同一次写入（`handed-over` 后跟 `attempt`）。开不了的什么都不留（原来新步骤会先落下、再取消）。按板版本数步数的代码要改。
7. **`board-open` 新步骤依赖没成功的说法**改成 `"<id>" still depends on …; it cannot start. Nothing changed.`（码仍是 `TASKBOARD_CONFLICT`）。

## C. 新增

1. **`createRuntime({ boardAccess })`**，类型 `BoardAccess = (who: BoardAccessor, board: string, action: "read" | "write") => boolean`，`BoardAccessor = { session, character? }`。只问模型那一侧；**App 自己调 `runtime.boards`（含 `remove` 删板、`add`、`cancelBoard`）不问它**——读写规则管不到宿主 / App 删板。
2. **`board-plan` 的节点多一个 `session`**：会话负责人（例如交办给另一张板上那条对话的会话），和 `assignee`（角色）二选一。
3. **`TaskBoardStore`（`RunBoard`）的 `beginAttempt` 多 `add` / `take`**：Work 不实现这个接口，只在读事件时看得到效果。

## D. 注意事项

- 规则只收窄，换不掉板自己的规矩：只有负责人报进展、代次、报告人由 Runtime 填、子任务只在派给它的那一步底下改。
- `from` 只是指向，不授权；它指向的那一步以后不在也没关系。
- 换包前置：本刀与 [taskboard-run-board](./taskboard-run-board.md) D 节说的「T4 须在换包前合入」是同一件事，合入本刀即满足。
