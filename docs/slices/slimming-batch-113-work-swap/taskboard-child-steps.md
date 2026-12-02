# 孩子上板与权威根（任务板重构 T3b）

见 [任务板重构](../taskboard-refactor.md) T3b。只绑板的跑能派子任务；子任务在派给它的那一步底下拆步骤；子任务也收到开场一行。

## A. 必须改

1. **`DispatchAdmission.parent.node` 可选。** App 的 `collaborationHost.admitDispatch` 收到的派出方，在派出那一跑只绑板、没持步骤时没有 `node`（孩子的步骤开在板顶层）。按 `parent.node` 找父步骤的地方要处理没有的情况。
2. **子任务拿得到 `board-plan` / `board-revise` / `board-open` 了。** 以前上游一律不给；现在和别的工具一样承接父亲这一跑授权的、按派出名单和角色档案收窄。Work 规范「工具按角色给谁」表里子任务该有的（只能在自己那一格下面拆格）照给；不该有的，在角色工具集或派出名单里去掉。上游守地板：出了派给它的那一步，加、改、接、放下一律 `TASKBOARD_NOT_ASSIGNED`、一笔不写。

## B. 行为变了

1. **`dispatch-subagent` 只要绑板。** 只绑板、没持步骤时不再报 `TASKBOARD_NOT_BOUND`：不点名就在板顶层开一步（编号就是子键），点名的必须是顶层、就绪、归自己或没人（否则 `TASKBOARD_NOT_ASSIGNED`）。孩子没做完，那一步交还派出的会话。`yield` 仍只给持着一步的顶层跑。
2. **子任务开场也有那一行**：`Task board "<id>"; you hold step "<node>".`，排在派出时那段步骤说明前面。
3. **孩子的权威根。** 派出时没持步骤的孩子，权威（`subagents.list()` 的 `authority`）多 `fromBoard: true`；续跑、发信、转向、App 继续时核到那张板为止（板在、孩子那一步没换手），不再找父那一跑的尝试。派出时持着一步的照旧。

## C. 新增

1. `SubagentAuthority.fromBoard?: true`（只读字段，随登记表落盘）。

## D. 注意事项

- `board-open` 的 `effectKind` 仍是 `read`（用户裁决 `T-02`：板工具不造 Effect、不弹审批），分叉照旧拿不到它。
- **换包前置不变**：任务板重构 T4（含一笔写：派子任务、`board-open` 开新步骤）要在换包前合入，见 [taskboard-cross-board](./taskboard-cross-board.md)。
