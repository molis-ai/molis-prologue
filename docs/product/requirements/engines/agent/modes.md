# 执行模式

> 集合：工作引擎 / Agent 的逻辑说明
> 主人：[Agent](../agent.md)
> 不拥有：任务图上的离开计划确认实体、副作用链、审批档（`ApprovalPolicy`）、Ask 产品 UI。

## 这是什么

模式只有两档：`read-only`（别名 `plan`）与 `build`。它是这次执行碰得到什么的剖面，不是一段提示词。只读态可以调模型，但不能改世界。离开计划要专门点一次头；点头不等于批准后面每一笔 Diff。问不问人归审批档，不归模式。

例如「先给出补测试的计划」。只读态下搜索、`git status` / `git diff` / `git log` 照跑，写文件次数为零，跑测试命令也不行（不在点名的只读名单里）。用户确认离开计划后，每一笔写入仍单独过门（默认审批档下本机写同域放行）。闲聊问「方案可以吗」不算离开。

## 谁可以写

模式由开始输入冻进 Run。任务图记录图上的计划/建造门，剖面语义在这里。

## 状态与转换

1. **read-only（plan）。** 模型出网与工具出网分开计数。写文件、工具出网次数必须为零。命令只跑点名的只读那几条（`DEFAULT_DIAGNOSTIC_COMMANDS`，可由 `config.agent.diagnosticCommands` 换）——目录只读拦的是写，不拦看。名单按开头比，以 `$` 结尾的只认整条（`node --version$`）；不收 `env`（`env 别的命令` 等于换名跑任意命令）。git 的查看命令里 `--output*`、`--ext-diff`、`--textconv` 当场拒，`git diff` / `log` / `show` 交给 Host 前一律补上 `--no-ext-diff --no-textconv`，仓库配的外部 diff / textconv 驱动调不起来。离开必须走专用出口；那次确认不设倒计时，也不因计划或策略之后变过而作废。
2. **build。** 默认可写，仍受策略、审批档和 Host 约束。
3. **求交。** 切模式时若父亲或 Host 更窄，有效权限仍是交集。模式名字不得扩大磁盘或网络。
4. **同轮校验。** 默认开：同一 Run 里验产物。可关。关掉则没有评审开销。

**退役的两档读得回来，不拒跑**（2026-11-29，`PS-05`）：旧的 `debug`（只读 + 点名诊断）读成 `read-only`；旧的 `ask`（每件事都问）读成 `build` 加这一跑的审批档盖成 `ask-all`（`reason: "tier-default"`、`via: "tier_default"`）——和 Runtime 设成 `ask-all` 同一个意思：人记住的批准和 App 的允许规则照样作数。真不认得的名字（拼错）才报 `AGENT_MODE_UNKNOWN`。

## 正常、失败、取消、恢复

- 正常：只读态下零写入，点名的只读命令照跑；离开计划后每笔写入仍单独过门。
- 失败：只读态下提出改文件或没点名的命令，调用次数为零（工作区 `prepareCommand` 与系统工具执行器用同一把尺 `isNamedCommand` 拦）。
- 取消：未确认的离开计划不进入建造。
- 恢复：确认成功和模式切换必须是同一份可恢复事实，不能「确认已吃、模式未知」。

## 对照旧版与参考

- 旧版 Plan-only、Exit Plan 对标 Claude ExitPlanMode；Ask/Debug 对标 Cursor（现役已收成两档，见上）。
- OpenCode Tab plan 意图是只读，但 V2 可能仍放行 bash。学意图，不学只禁 edit 放行任意 shell。
- Claude：规划回合只能 AskUser 或 ExitPlanMode。学专用出口。不学把离开计划当成批准所有后续写入。

## 怎样才算这块可用

**两档都是真剖面。** `read-only` 不改世界：文件不许改，命令只跑点名的只读那几条——查状态要跑命令，但那是 `git status` 这一类，不是任意 shell。它有一条 `leave-plan` 出口，离开后去 `build`。

命令名单比的是**开头**：`git status --short` 算 `git status` 那一条。整条精确匹配的话，一条多带参数的只读命令就跑不了；按子串比又会让 `rm -rf /` 后面缀一句 `git status` 混过去。名单是 `undefined`（`build`）表示「模式这一层不限制」，不是「一条都不许」。

**顺序：硬边界和策略在前，模式在后。** 模式**不是最后一道门**：一条在只读名单里、但策略不放行的命令照样跑不了，而人看到的必须是策略那句。模式这一关判在 `runCommand` 之前——那一步才会 `prepare` 出一笔副作用，拒在它后面会在账上留下一条从没打算做的动作。

只读态下写文件为零、没点名的命令为零。离开计划后具体 Diff 仍单独过门。

## 还缺什么

按 [`function-review`](../../../../function-reivew/missing.md) 逐条对照补上。标 `必须` 的会**改变本册的完成门**；标 `应有` 的不进完成门。判据和名单见 [`placement.md`](../../../../function-reivew/placement.md)。

当前没有未补的 `必须`。
