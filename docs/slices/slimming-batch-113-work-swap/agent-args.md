# Agent 工具入参与运行控制（113-7 `A-02`、`A-04`（余项）、`A-05`、`A-10`（余项）、`A-11`（control / handoff）、`HP-03`）

## A. 必须改

- 删除导出 `MAX_TODO_ITEMS`（根入口）、`MAX_TODO_CHARS`（`@prologue/sdk/experimental`）。换成 `DEFAULT_TODO_LIMITS`（`{ maxItems: 100, maxChars: 1000 }`）与类型 `TodoLimits` / `TodoTrim`；上限归 `config.agent.todo`。
- 删除错误码 `MODEL_TOOL_NOT_DECLARED`、`AGENT_STEER_NOT_FOUND`、`AGENT_STEER_ALREADY_APPLIED`。旧账本里的这些码不做读回映射（零迁移）。
- `model-response-repair` 的 `reason` 去掉 `"tool-not-declared"`，只剩 `"output-truncated" | "stop-held"`。
- `AgentControl.withdrawSteer(steerId)` 返回 `Promise<SteerWithdrawal>`（`{ steerId, outcome: "withdrawn" | "already-applied" | "not-found" }`），原来是 `Promise<void>` 加两个错误码。
- `AgentControl.sleep(ms)` 返回 `Promise<SleepReceipt>`（`{ untilMs, ms }`），多了 `ms`（实际睡多久）。
- `TodoList.replace(...)` 返回 `TodoTrim`（`{ droppedItems, shortenedItems }`），原来是 `void`。
- `AgentStartInput.mount.sources` / `mount.artifacts` 的类型变成 `readonly string[] | "all"`（见 C）。直接读开始输入里这两项的代码要处理 `"all"`；`FrozenStart.mount` 里仍是展开的名单。
- `freezeStart` 入参 `defaultMode?: AgentMode` 改为 `planFirst?: boolean`；`available` 多了可选 `searchableSources`；`start.idempotencyKey` 不给时 `freezeStart` 报 `AGENT_START_INVALID`（键由 `startAgentRun` 处理）。直接调 `freezeStart` 的才受影响。
- `SystemToolInput.surfaces` 多了可选 `limits?: SurfaceToolLimits`；`handOff` 窄口的结果多了 `unchanged?: true`；`sleep` 窄口的结果多了 `ms`。只有自己接系统工具执行器的才受影响。
- `runtime.findAgentStart("")` 现在报 `AGENT_START_INVALID`（键先规整，空串不是键）。
- 新错误码 `GUARDRAIL_NOT_FOUND`：开始输入点名了没装的护栏（原来是 `AGENT_START_WIDENS_ACCESS`）。
- `StartRunInput.credentialRef`（`startAgentRun({ start })`、`session.startRun`）与 `runtime.probeModel({ credentialRef })` 变为可选。直接读 `start.credentialRef` 的代码要处理 `undefined`。

## B. 行为变了

1. **`AgentStartInput.idempotencyKey` 可选、收任意非空文字。** 内部规整成一个寻址片段：本来合法的（`[A-Za-z0-9][A-Za-z0-9._~-]{0,127}`）原样用，别的换成 `h-` 加 32 位十六进制摘要；同一串永远规整成同一个键。`runtime.findAgentStart(key)` 给开跑时那一串就找得回来（`FrozenStart.idempotencyKey` 是规整后的）。**不给键就不进幂等账**：不提交、`findAgentStart` 找不到、不接任务图的接续；冻住的配方只带一个这一跑内用的随机身份（`auto-…`）。空串仍是 `AGENT_START_INVALID`。原来非法片段报 `AGENT_START_INVALID`。接续（`collaboration`）按规整后的键比请求键。
2. **`skillNames` 点了这一跑用不了的 Skill：滤掉照跑**，`ledgerFailures` 记一条 `tool-names-ignored`。原来是 `AGENT_START_WIDENS_ACCESS`。`guardrailNames` 点了没装的护栏仍拒，码换成 `GUARDRAIL_NOT_FOUND`。
3. **没点名 `mode` 的跑行为变了。** 会话装的包要先计划（`planning.planFirst`）就 `read-only`；否则看冻住的沙箱：可写（`workspace-write` / `danger-full-access`）就 `build`，只读就 `read-only`。原来没装包时一律 `read-only`、装了不先计划的包一律 `build`。
4. **`AgentRunGrants.paths` 收根内任意规范化相对子目录**（`"src/app"`、`"./src//app/"` 规整成 `src/app`）。绝对路径、`..`、反斜杠、盘符照旧 `AGENT_START_INVALID`；没有根时任何路径授权照旧拒。硬敏感地板（`.git`、真 `.env`、私钥……）在任何授权下照旧拒写。原来只收 `[]` / `["."]`。
5. **待办（`update-todo`）**：`items[].id` 收任意非空文字（原来 1–40 个 `[A-Za-z0-9._-]`）；可以同时几条 `in-progress`；`done` / `abandoned` 可以重开；超过 `config.agent.todo.maxItems`（默认 100）的条数丢掉、超过 `maxChars`（默认 1000）的截短（不劈开代理对），工具结果里写明截了几条，不报错（原来 20 条 / 200 字、超了整次 `AGENT_CONTROL_INVALID`）。
6. **`control.sleep(ms)` 超上限夹到上限**（`config.agent.sleep.maxMs`），回执 `ms` 是实际睡多久；模型的 `sleep` 工具结果里说明夹过。原来超上限 `AGENT_CONTROL_INVALID`。没接定时器的跑照旧 `AGENT_CONTROL_INVALID`。
7. **`control.withdrawSteer` 不抛错**，按结果回 `outcome`：
   - `withdrawn`：还排着，已移出、不入模、账上一笔 `steer-withdrawn`；同一编号再撤一次也回它；
   - `already-applied`：已放进模型上下文，撤不回（要改口再发一条）；
   - `not-found`：这一跑没有这一条还排着（编号不对）。
   - **跑已经结束时**不再改账，也不回此前的撤回回执：读到过的回 `already-applied`，其余一律 `not-found`（不再抛 `RUN_NOT_RUNNING`）——没读到的那几条已回到会话排队里，去会话那一层撤。
   - 落账失败照旧拒绝（Promise 失败）。
8. **`control.resume()` 对正在跑的是空操作**（原来 `AGENT_CONTROL_INVALID`）；已结束的报 `RUN_NOT_RUNNING`（原来 `AGENT_CONTROL_INVALID`）。
9. **`hand-off` 点名现在这个角色**：回 `{ to, dropped: [], unchanged: true }`，工具结果写「already the current character; nothing changed」，**不发 `handed-off` 事件**；`drop` 里写错的类名照样 `HANDOFF_FILTER_INVALID`，写对的不丢任何东西。原来 `HANDOFF_TARGET_UNAVAILABLE`。公开的 `prepareHandoff` 本身不变（交给自己仍拒）。
10. **模型点了这一次请求没摆出来的工具名**（编的、名单里有但角色没给的、接管前旧角色的、只在历史里出现的）：那一条**不执行**，回一条失败的 `tool-result`（`errorCode: "AGENT_TOOL_NOT_ALLOWED"`）进历史，不算工具次数；同一批里合法的照跑，下一轮照常。原来 Model 层整批以 `MODEL_TOOL_NOT_DECLARED` 拒、发 `model-response-repair`（`tool-not-declared`）、只纠正一次、再错整跑失败。单次模型调用（非 Agent 路径）现在把模型点的名字原样交给调用方（线上名能翻回规范名就翻），不再失败。
11. **网页通道（`fetch-page`、App 调的网页摄入 `ingestWebPage`、网页搜索 `webSearch` 与模型的 `web-search`）不吃回环开关。** `network.loopback` 是整台 Runtime 的（为本机模型 / MCP 开），网页通道上 http 与 https 到回环、私网、链路本地、云元数据一律 `NETWORK_TARGET_DENIED`，重定向逐跳照核；唯一例外是 App 在 Host 配置里点了名的主机（Node `createNodeHost({ network: { allowedPrivateHosts } })`，明文也行）：局域网主机，或**连同端口**点名的回环主机（`"127.0.0.1:8888"`、`"localhost:8888"`、`"[::1]:8888"`；不带端口的回环条目不算，同一台主机上没点名的端口、重定向到没点名的端口照旧拒）。Node、Memory 同义；Tauri Host 还没有点名名单（`D-19`），网页通道到回环与局域网一律拒。原来开了 `loopback` 时网页通道能到 `https://127.0.0.1`。`fetch-page` 工具这一层也收 `http://`（原来只收 `https://`，`TOOL_ARGUMENTS_INVALID`）——公网明文照旧被 Host 拒，实际多出来的只有 App 点了名的主机（局域网主机、连同端口点名的回环主机）的明文。点了名的条目带端口时只认那个端口；不是回环名的条目（`nas.lan:8080`）DNS 解析到回环一律拒；已知云元数据地址（`169.254.169.254`、`100.100.100.200`、`fd00:ec2::254`）点了名也到不了。名单里写坏的条目（带协议、路径或通配）不报错，只是什么都对不上。
12. **`find-skills` 命中一个词也列**，按命中词数排序，理由里写「n of m words」。原来要每个词都命中。
13. **写后检查（`after-write-check`）**：执行器回答里多出来的键（顶层、`command` 里的 `grants` / `escalate` / `envAllowlist` 等）忽略、一样都不带过去；`timeoutMs` 超过 `config.tool.maxTimeoutMs` 夹到上限（非正整数照旧「没跑」）。原来多余键与超时都写成「not checked」。

14. **不带钥匙的模型调用**：`start.credentialRef` / `probeModel` 的 `credentialRef` 不给，就按 `authScheme: "none"` 发，只许打 App 放行的回环（`network.loopback`）或在 Host 配置里点了名的主机（Node / Memory 的 `allowedPrivateHosts`，回环要连同端口；Tauri 只认回环）。别的目标在准备时就拒（`MODEL_NETWORK_FAILED` / `NETWORK_TARGET_DENIED`），出网零次。原来这两处必填。中途换模型（`control.switchModel`）、备选目标（`start.fallback`）没给自己的钥匙时：**只有和开始那个目标同一个来源**（协议 + 主机 + 端口，不看模型名）才沿用开始时那把；来源不同就不带钥匙（C-02：钥匙只送给它绑着的那个来源）——放行的回环或点了名的主机照不带钥匙发，别的在准备时拒（`MODEL_NETWORK_FAILED`，原因写明「这一跑的钥匙只送给开始时那个地址」），出网零次。原来不论来源都沿用开始时那把（present on main，例如 3f9d5ff62）。准备时就被拒、再发也不会变的（地址闸按策略拒 `NETWORK_TARGET_DENIED`、通道没放行 `NETWORK_CHANNEL_DENIED`、不带钥匙不收）不再等待重试，直接换下一个备选或收尾；主机名一时解析不出来改报新码 `NETWORK_RESOLVE_FAILED`（Node 与 Tauri Host，原来是 `NETWORK_TARGET_DENIED`），照常等待重试、可以换备选。
15. **依赖「备选 / 换模型自动带上开始时那把钥匙」的 App 要改：** 备选或换过去的目标在另一个来源（另一家服务、另一个端口）时，**给它自己的 `credentialRef`**。同一个来源只换模型名的不用改。

## C. 新增

- `AgentStartInput.mount.sources` / `mount.artifacts` 可以给 `"all"`：开跑那一刻这台 Runtime 上登记的全部（资料源只算有就绪索引、没撤销的）。不给仍是一样都不挂。开始指纹记 `"all"` 本身，同一个键重发按账上那份名单挂、不冲突（账上的资料源之后撤销了就滤掉，记 `mount-sources-dropped`，不让重发失败）。子任务照父亲冻住的那份名单挂。
- `config.agent.todo?: { maxItems?: number; maxChars?: number }`（默认 100 / 1000）。
- `config.tool.surface?: { maxTextChars?: number; maxPathChars?: number }`（`surface-act` 一次打字 / 上传下载路径的上限，默认 8192 / 1024；类型 `SurfaceToolLimits`，默认值在 `tool` 模块）。数值写坏的夹到至少一，不拒装配。
- 导出：`DEFAULT_TODO_LIMITS`、类型 `TodoLimits`、`TodoTrim`、`SteerWithdrawal`、`SleepReceipt`。
- 错误码 `GUARDRAIL_NOT_FOUND`。
- 错误码 `NETWORK_RESOLVE_FAILED`：目标主机名这一次没解析出来（不是地址闸的拒绝），可以再试。直接接 Host 的、按 `NETWORK_TARGET_DENIED` 判「解析失败」的代码要改看这个码。
- Node Host `network.allowedPrivateHosts` 的条目可以带端口（`"127.0.0.1:8888"`、`"[::1]:8888"`）；带端口的只认那一个端口，回环主机只认带端口的条目。`createMemoryHost` 新增同名入参 `allowedPrivateHosts`。
- 审计种类 `mount-sources-dropped`（`runtime.ledgerFailures`）：同一个开始键重发时，账上那份挂载里已撤销或搜不了的资料源被滤掉，照常开跑。

## D. 注意事项

- 一台 Runtime 上托管多个空间的 App **不该用 `mount: { sources: "all", artifacts: "all" }`**：它会挂上别的空间登记的资料源与资产（跨空间，C-11）。照旧逐项点名。`mount` 的形状是 `{ sources?: readonly string[] | "all"; artifacts?: readonly string[] | "all"; textResources?: readonly ResourceBinding[] }`，三项各管各的。
- **没点名 `mode` 的跑行为变了**（见 B3）：可写沙箱上默认 `build`。原来只读的跑现在可能开始写文件、跑命令，从而**带来原来没有的审批提示**。要保持只读就点名 `mode: "read-only"` 或给 `sandbox: "read-only"`。
- 按 `AGENT_STEER_ALREADY_APPLIED` / `AGENT_STEER_NOT_FOUND` / `RUN_NOT_RUNNING` 分支的 `withdrawSteer` 调用方，换成读 `outcome`：`withdrawn` = 撤成了；`already-applied` = 已进上下文、撤不回；`not-found` = 去撤会话排队里那一条（跑已结束时也是这个结果，不再抛 `RUN_NOT_RUNNING`）。
- 展示或断言 `model-response-repair`（`reason: "tool-not-declared"`）或 `MODEL_TOOL_NOT_DECLARED` 的代码：这个 reason 与这个码都没了。点了没摆出来的工具，现在就是一次普通的失败工具调用（`tool-result`，`errorCode: "AGENT_TOOL_NOT_ALLOWED"`），按普通工具失败展示即可。
- 幂等键里原来为满足 ASCII 片段规则做的转义 / 哈希可以删掉，直接传原文；`findAgentStart` / `inspectIdempotent` / `releaseIdempotent`（`agent-start`）查询用同一串原文。要能重发、要能 `findAgentStart` 的跑**必须给键**——不给键的跑不进账。
- 依赖「超过 20 条待办报错」「同时只有一条进行中」的界面逻辑要改：可能同时几条进行中、做完的可能重开。
- **自建的本机搜索（SearXNG）、本机文档服务、局域网服务**：网页搜索、App 的网页摄入与 `fetch-page` 都受同一条规则。要用就在 Node Host 的 `allowedPrivateHosts` 里点名——本机的连同端口写（`"127.0.0.1:8888"`），局域网的写主机名或 IP。只开 `network.loopback` 不够（它只给模型 / MCP）。Tauri Host 上暂时没有这个口子。
- 本机模型（无密码 Ollama / LM Studio）不用再填假钥匙：`startAgentRun({ start: { …无 credentialRef } })` 并放行回环，或在 Node Host 的 `allowedPrivateHosts` 里连同端口点名。
