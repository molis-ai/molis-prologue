# streaming-append（R4-20：`D-62`、`S-09` 余项）

合同条目见 [slimming-batch-113.md](../slimming-batch-113.md)。

## A. 必须改

（无。公开类型、导出、错误码、事件形状都没变；`config.model.timeoutMs` 是可选新字段。）

## B. 行为变了

1. **流式文字先推后存**（`D-62`）。`text-delta` 与 `reasoning-delta` 进账当拍就推给订阅者，原来要等所在那份快照落盘才推。其余每一种事件——开场与补充 `prompt`、工具调用与结果、审批与提问（等待 / 已答 / 过期 / 取消）、`effect-unknown` 与恢复对账事件、用量、换模型 / 备选 / 重试等待、轮次与控制事件、子代理开始 / 结束等——仍然**存下才推**，终态仍然整本账存下才推，`completed` 仍是「已完成且已保存」。完整名单见 [session 模块合同](../../../packages/sdk/src/session/README.md#run-持久生命周期合同)。顺序不变：一条边界事件还没存下时，它后面的流式文字也等着；现场流和回放逐条相同。
2. **崩溃或重连之后，流式文字以 `replay` / `readRunProgress` 为准。** 界面上显示过的流式文字，存下的最多比显示的晚一块（只有流式文字时约 8 千字一块）；崩溃后 `readRunProgress` 是崩溃前已推内容的前缀，可能少最后一块。**App 不应把 `text-delta` / `reasoning-delta` 当已存事实**写进自己的存储或据它触发动作：要落 App 自己的账、要据此行动，读边界事件（如 `tool-result`、`usage`、终态）或回放。原来崩溃后 `readRunProgress` 与上一刻看到的完全相同，现在是它的前缀。终态之后的回放与现场流逐条相同，和原来一样。
3. **模型调用默认超时 60 → 180 秒**（`S-09`）。没给 `timeoutMs`、也没配 `config.model.timeoutMs` 时，单次 Run 与 Agent 循环都按 180 秒：这是 Host「连上」（发出到拿到响应头）与「帧间静默」两张表的缺省，不是整条流的总时长——一直在吐字的流不会因为它被掐。和自动重发叠起来是这样：
   - **对方一直不回（连上表到点）**：照「已派出、不重发」处理，不重试也不换备选，**180 秒**后这次调用以 `MODEL_NETWORK_FAILED`（"No response arrived within 180000ms."）失败。原来是 60 秒。
   - **吐到一半停了（帧间静默到点）**：收到过正文字节的一律不重发，静默 **180 秒**后失败（"The model stream went quiet for more than 180000ms."）。
   - **会自动重发的失败**（对方明说可重试的 429 / 5xx、确定没发出去、收头后首字节前断线）：Agent 循环按 `defaults.retry` 重发，默认一共最多 3 次、「没回答就断」那一类一共最多 2 次；重发只在**同一目标这 180 秒预算还没用完、且等待时间小于剩余时间**时才开始。每一次请求自己仍有完整的 180 秒连上表，所以最坏情况是最后一次重发刚好在预算末尾开始、又一直不回：**一个目标最坏不到 2 × 180 = 360 秒**才报错（原来不到 120 秒）。配了备选的，每换一个目标重新计这笔预算，最坏再各加不到 360 秒；没配备选（默认）就只有这一个目标。单次 Run（`session.startRun`）不自动重发，最坏 180 秒。
   - **这期间界面看到什么**：一次请求在等对方时不发事件（Run 仍是 `running`，App 自己显示「等模型」）；每次自动重发之前先发一条 `retry-waiting`（第几次、等多久、`retryAtMs`、原因 `rate-limited` / `unavailable` / `not-sent`、安全的原因文字、HTTP 状态），换备选时发 `fallback`；它们都是边界事件，存下才推。最后以 `failed` 收场。Agent 跑还有整跑的墙钟上限 `config.agent.maxWallClockMs`（默认 15 分钟）：到点会打断正在等的那一次，以 `AGENT_BUDGET_EXCEEDED` 收场，所以上面的最坏时长不会越过它。
   - 依赖原 60 秒尽快报错的界面，要么配 `config.model.timeoutMs`，要么按次给 `timeoutMs`。

## C. 新增

- `config.model.timeoutMs?: number`：每次模型调用默认等多久（毫秒，默认 180 000）。按次显式给的 `timeoutMs` 盖它；不是有限正数就当没配（取整）。场景包可配，App 压得住包。`ResolvedConfig.model.timeoutMs` 为可选字段，解析后总有值。

## D. 注意事项

- 盘上多了一种记录 `run-blocks`（未收场 Run 的过程块，正文加密，明文只有会话、跑和起止号）。已终态的 Run 记录不变；清除会话连块一起清。Work 若自己按种类扫 Runtime 的存储，忽略这一种即可。
- 未收场 Run 记录的元数据多了可选的 `through`（正文装了几条）；没有它的旧记录照常读。
- 首字前其余几次串行写与 `onSteer` 刷盘合并（`OM-C14` 余项）没做，见 [未做清单](./not-done.md)。
- Tauri 真实 Host 上没跑这一刀的证据；Node 真实子进程强杀已跑。没改 Host 合同、没改 Rust。
