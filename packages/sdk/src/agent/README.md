# agent

> 层：引擎层 · 终态分包的一员，不可增删改名
> 需求主人：[`docs/product/requirements/engines/agent/`](../../../../docs/product/requirements/engines/agent.md)
> 进入队列：第 9 段

## 唯一职责

单 Agent 怎么从开始跑到停：开始输入与冻结、执行模式、轮次编排、观察屏障、停止转向排队。

## 不拥有

不直接读文件、不持有密钥、不自己批准写入。真正执行在 `workspace/` 与 `effect-policy/`。

## 落点

`core/` 内部实现与状态，`api/` 本模块对外入口与类型，`plugin/` 真实适配器。**只建真的有内容的那几个**，不为对称留空目录。

**已开工。** 现役文件按真实职责落在下面的落点里。

## 旧实现做过什么（行为参考）

下面是 `agent` 旧实现提炼出来的机制。**这是行为参考，不是本模块的规格，也不是待办清单。** 现役该有什么只看需求分册的完成门；这一节用来开工时知道该去 `Archive/` 看什么、当年踩过哪些坑。

- **Run 和 Turn。** agent-run 绑 session / operation：prepared → running，可 waiting-input / paused，终态 completed / failed / cancelled 或 reconciliation-required。Turn 是一圈「叫模型 → 收流 → 等工具 → 提交」，内部还有 activate-turn、settle-turn 节拍。公开命令 start / continue / steer / pause / resume / stop / retry。
- **副作用先记账再动手。** 读写文件、跑命令、调工具都先变成一条 effect：prepared → 可能 awaiting-approval → authorized → dispatching → 终态。Host 执行前要 dispatch-fence 把 effect 版本和输入哈希钉死；撤销或对不上就不能执行。
- **等人拍板。** pending 可以是文本、单选、确认，或「这个副作用能不能干」。用户可以允许、拒绝、改输入、或 later。批准和 effect 成对落下，不能只改一边。
- **跑完可以验证。** verification 是独立的过/不过/跳过/可修/预算耗尽，**不是 Agent 自己宣布成功**。

功能定义只在需求分册里。本文件不复述功能清单，也不记进度。
