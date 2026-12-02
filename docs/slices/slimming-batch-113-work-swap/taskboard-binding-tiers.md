# 绑定分级与工具（任务板重构 T3a）

见 [任务板重构](../taskboard-refactor.md) T3a。一跑可以只绑板、跑中途接步骤；`board-report` 报持着的那一步或它直接底下交回自己的一步；失败的子步骤可以放下。

## A. 必须改

1. **模型报别的步骤的进展被拒，只剩持着的那一步和它直接底下交回自己的。** `board-report` 报这一跑持着的那一步，或那一步直接底下、负责人是本会话、此刻没有尝试在跑的一步（孩子没做完交回来的，父亲自己接着做完）。孙步骤、别人名下或没定负责人的、有尝试在跑的报 `TASKBOARD_NOT_ASSIGNED`；没持步骤 `TASKBOARD_NOT_BOUND`。原来一跑在自己那一步底下逐个报**任意**子步骤的用法，改成：没交到本会话的那几步由持着它的那一跑报（派给孩子，或这一跑报完手上那一步再 `board-open` 接下一步）。
2. **测试里枚举系统工具闭集、`runtime.boards` 方法名的断言要加新名字**：系统工具多 `board-open`（排在 `board-revise` 之后）；`runtime.boards` 多 `abandon`（16 个）。

## B. 行为变了

1. **只给 `board` 的 `collaboration` 现在能开跑。** 原来报 `AGENT_START_INVALID`；现在这一跑绑在板上、不持步骤、开跑不开尝试。
2. **绑在板上的顶层跑，开场多一行动态区说明**：`Task board "<id>"; you hold step "<node>".`（只绑板时是 `you hold no step.`）。只有编号；怎么用写在 Work 的提示词里。
3. **`board-read` 每一步多两样**：`under <parent>`（有父步骤时），放下的步骤状态写成 `[failed, put down]`；点名读那一步时多一行 `put down by <谁> at <时刻>: <说明>`。
4. **上面那一步因为「底下有失败的」报不成成功时**，说明里写出三条路：放下它（`board-revise change "abandon"`）、由 App 重试它、或把这一步也报失败。码不变（`TASKBOARD_CONFLICT`）。
5. **同一个 Run 可以先后持几步**（一次一步）：`runtime.boards.attemptOf(run)` 回它最新那次尝试。原来一个 Run 只有一次尝试，这条结果不变。

## C. 新增

1. **`board-open`**（模型工具）：接板上一步现成的（`node`），或开一步新的给自己（`id`、`title`、`onFailure`，可选 `dependsOn`、`parent`、`version`）。同一时刻持一步。拒绝见工具说明和重构文档。T3a 里孩子拿不到它（T3b 起和别的工具一样承接，见 [taskboard-child-steps](./taskboard-child-steps.md)）。
2. **`board-revise change: "abandon"` + `note`**（模型工具）：持着上面那一步的跑放下它**直接**底下失败的步骤。顶层步骤模型放不下。
3. **`runtime.boards.abandon({ ref, expectedVersion, nodeId, note, atMs, app: true })`**（App）：放下任何一个失败的步骤。步骤上多 `abandoned?: { atMs, note, session?, app? }`。放下不满足依赖：依赖它的步骤照原失败策略留着。

## D. 注意事项

- **换包前置不变**：任务板重构 T4（含一笔写：派子任务、`board-open` 开新步骤）要在换包前合入，见 [taskboard-cross-board](./taskboard-cross-board.md)。
- T3b（孩子挂板顶层、权威根换起点、孩子在自己那一步底下拆步骤）单独一个 PR，单独审。只换到 T3a 的包，孩子仍拿不到 `board-plan` / `board-revise` / `board-open`。
