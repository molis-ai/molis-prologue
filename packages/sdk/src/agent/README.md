# agent

Agent 是「一个 Agent 怎么从开始跑到停」的状态机，不是模型客户端，也不是文件执行器。它管一轮 run、里面的 turn，以及中间要落地的副作用和等人拍板。真正发模型、真正读写磁盘、真正评权限，分别在 model / host / policy。

旧代码实际在做这些事：

- **Run 和 Turn。** 一次 agent-run 绑在某个 session / operation 上。状态从 prepared 到 running，可以 waiting-input、paused，最后 completed / failed / cancelled，或对不上账要 reconciliation-required。Turn 是一圈「叫模型 → 收流 → 等工具 → 提交」。公开命令是 start / continue / steer / pause / resume / stop / retry；内部还有 activate-turn、settle-turn 这些生命周期节拍。执行模式是 plan / build / ask / debug。
- **副作用必须先记账再动手。** 读文件、改文件、跑命令、调工具都先变成一条 effect：prepared → 可能 awaiting-approval → authorized → dispatching → 终态。persist-effect 这条链把准备、按策略授权、开始派发、收口、对账写成可恢复的事实。Host 真正执行前要发 dispatch-fence，把 effect 版本和输入哈希钉死；撤销或对不上就不能执行。
- **等人拍板。** pending 可以是文本、单选、确认，或「这个副作用能不能干」。用户可以允许、拒绝、改一改输入、或 later。批准和 effect 成对落下，不能只改一边。
- **改文件走准备补丁，不直接写。** prepare-patch / commit-patch：在 authorized-root 里对一条路径准备替换文本，进 mutation-queue，再提交。队列和补丁只认路径指纹和期望内容，不把明文路径或文件字节散在意图里。
- **这一轮模型看到什么。** context-pack 按来源（授权根、记忆、对话、规则、显式资源）和 token 预算装箱，超了就记省略，不偷偷塞爆。budget ledger 管迭代次数、输入输出 token、墙钟时间。
- **跑完可以验证。** verification 是一次独立的过/不过/跳过/可修/预算耗尽，不是 Agent 自己宣布成功。
- **给 Host 的把手，不是自己越权。** m3-start、agent-loop、prepared/authorized effect、authorized-root 这些是给 Host 对账的 handle。Agent 算合同，Host 才碰钥匙串、磁盘和进程。

## 现役怎么拆

- `core/`：run / turn 状态、effect 生命周期、pending、补丁队列、context pack 和预算规则。
- `api/`：App 启动、继续、转向、暂停、取消 Agent 的入口。
- `plugin/`：自定义执行器、拼上下文或验证步骤，只能挂到已经冻结的缝上，不能改生命周期。

现役尚未实现。不从 Archive 迁回源码。
