# streaming-append（R4-20：`D-62`、`S-09` 余项）

合同条目见 [slimming-batch-113.md](../slimming-batch-113.md)。

## A. 必须改

（无。公开类型、导出、错误码、事件形状都没变；`config.model.timeoutMs` 是可选新字段。）

## B. 行为变了

1. **流式文字先推后存**（`D-62`）。`text-delta` 与 `reasoning-delta` 进账当拍就推给订阅者，原来要等所在那份快照落盘才推。其余每一种事件——开场与补充 `prompt`、工具调用与结果、审批与提问（等待 / 已答 / 过期 / 取消）、`effect-unknown` 与恢复对账事件、用量、换模型 / 备选 / 重试等待、轮次与控制事件、子代理开始 / 结束等——仍然**存下才推**，终态仍然整本账存下才推，`completed` 仍是「已完成且已保存」。完整名单见 [session 模块合同](../../../packages/sdk/src/session/README.md#run-持久生命周期合同)。顺序不变：一条边界事件还没存下时，它后面的流式文字也等着；现场流和回放逐条相同。
2. **崩溃或重连之后，流式文字以 `replay` / `readRunProgress` 为准。** 界面上显示过的流式文字，已推未存的是正在写的那一块加它之后攒下的流式文字（只有流式文字时攒到约 8 千字就交去存；不加背压，盘慢时这一段会变长）；崩溃后 `readRunProgress` 是崩溃前已推内容的前缀，可能少这一段。**App 不应把 `text-delta` / `reasoning-delta` 当已存事实**写进自己的存储或据它触发动作：要落 App 自己的账、要据此行动，读边界事件（如 `tool-result`、`usage`、终态）或回放。原来崩溃后 `readRunProgress` 与上一刻看到的完全相同，现在是它的前缀。终态之后的回放与现场流逐条相同，和原来一样。
3. **模型调用默认超时 60 → 180 秒**（`S-09`）。没给 `timeoutMs`、也没配 `config.model.timeoutMs` 时，单次 Run 与 Agent 循环都按 180 秒：这是 Host「连上」（发出到拿到响应头）与「帧间静默」两张表的缺省，不是整条流的总时长——一直在吐字的流不会因为它被掐。和自动重发叠起来是这样：
   - **对方一直不回（连上表到点）**：照「已派出、不重发」处理，不重试也不换备选，**180 秒**后这次调用以 `MODEL_NETWORK_FAILED`（"No response arrived within 180000ms."）失败。原来是 60 秒。
   - **吐到一半停了（帧间静默到点）**：收到过正文字节的一律不重发，静默 **180 秒**后失败（"The model stream went quiet for more than 180000ms."）。
   - **会自动重发的失败**（对方明说可重试的 429 / 5xx、确定没发出去、收头后首字节前断线）：Agent 循环按 `defaults.retry` 重发，默认一共最多 3 次、「没回答就断」那一类一共最多 2 次；重发只在**同一目标这 180 秒预算还没用完、且等待时间小于剩余时间**时才开始。
     **单个模型目标最坏 < 360 秒（原 < 120 秒）的推算**：设超时为 T（默认 180 秒，原 60 秒）。① 最后一次重发必须在 `已用 + 退避 < T` 时才开始，所以它的开始时刻 < T；② 这一次请求自己的连上表仍是完整的 T，对方一直不回就在 T 后报错，且这种失败照「已派出」处理、不再重发；③ 二者相加：报错时刻 < T + T = 2T = **360 秒**（原 2 × 60 = 120 秒）。中途收到过正文字节的不重发，只受帧间静默 T 约束，不在这个推算里（流一直在吐就不算挂）。配了备选的，每换一个目标重新计这笔预算，最坏再各加不到 360 秒；没配备选（默认）就只有这一个目标。单次 Run（`session.startRun`）不自动重发，最坏 180 秒。
   - **这期间界面看到什么**：一次请求在等对方时不发事件（Run 仍是 `running`，App 自己显示「等模型」）；每次自动重发之前先发一条 `retry-waiting`（第几次、等多久、`retryAtMs`、原因 `rate-limited` / `unavailable` / `not-sent`、安全的原因文字、HTTP 状态），换备选时发 `fallback`；它们都是边界事件，存下才推。最后以 `failed` 收场。
   - **Agent 另有整跑墙钟** `config.agent.maxWallClockMs`（默认 15 分钟，开始输入 `budget.maxWallClockMs` 可按次给）：它管整跑、不管单次调用，到点会打断正在等的那一次，以 `AGENT_BUDGET_EXCEEDED` 收场。所以上面「每个目标 < 360 秒」再多也越不过这条墙钟；单次 Run（`session.startRun`）没有这条墙钟，只受 180 秒那两张表约束。
   - 依赖原 60 秒尽快报错的界面，要么配 `config.model.timeoutMs`，要么按次给 `timeoutMs`。

## C. 新增

- `config.model.timeoutMs?: number`：每次模型调用默认等多久（毫秒，默认 180 000）。按次显式给的 `timeoutMs` 盖它；不是有限正数就当没配（取整）。场景包可配，App 压得住包。`ResolvedConfig.model.timeoutMs` 为可选字段，解析后总有值。

## D. 注意事项

- 盘上多了一种记录 `run-blocks`（未收场 Run 的过程块，正文加密，明文只有会话、跑和起止号）。已终态的 Run 记录不变；清除会话连块一起清。Work 若自己按种类扫 Runtime 的存储，忽略这一种即可。
- 未收场 Run 记录的元数据多了可选的 `through`（正文装了几条）与 `nextBlock`（从第几块接着读）；没有它们的旧记录照常读。
- **过程块读到断口会报出来，不悄悄少字。** 盘上的过程块接不上（存储损坏、被外部删了一块）时，`readRunProgress` / 停放 / 恢复收口读到断口为止，并经原有的账失败口报一次：`runtime.ledgerFailures` 多一条（`readRunProgress` 与恢复收口那两处同时进 audit sink / exporter，和停放失败一样，停放那处只进 `ledgerFailures`） `ledger-write-failed`，码 `STORAGE_RECONCILE_REQUIRED`，只带跑的身份、不带正文和密钥。不新增事件或错误码，Work 不必处理；已在看 `ledgerFailures` 的照常能看见。
- **读与写同时进行时不会误报断口，也不会少读。** 同进程的 `session.readRunProgress` 总能读稳（实在跟不上并块时排进会话写链再读一遍）；另一台 Runtime 读同一份存储、又明显慢于写的那一侧时，可能得到可重试的 `STORAGE_UNAVAILABLE`（已有错误码），再读一次即可——不会拿到变短的前缀。
- **并块一直失败时**：`ledgerFailures` 多一条 `ledger-write-failed`（每一跑只一条，只带跑的身份与错误码），Run 照常跑完；这时「恢复读的块数有上界」不成立，只剩写量线性。
- **中断收口之后盘上留一条栅栏记录**（种类 `run-blocks`，没有起止号）：它占住那一跑下一块的块号，挡住别处可能还在写的那一跑（读到断口时不放）；清除会话时一起清。
- 写量：流式文字为主约终账字节的 4 倍以内，全是边界事件、每块一条时约 11 倍以内。
- 首字前其余几次串行写与 `onSteer` 刷盘合并（`OM-C14` 余项）没做，见 [未做清单](./not-done.md)。
- Tauri 真实 Host 上没跑这一刀的证据；Node 真实子进程强杀已跑。没改 Host 合同、没改 Rust。
