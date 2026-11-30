# tool-concurrency（R4-04：`T-04`、`D-63`、`T-05`）

合同条目见 [slimming-batch-113.md](../slimming-batch-113.md)。#199 之后的例外：本刀经统筹批准，放宽了一个公开类型（只增值），其余只加可选字段 / 可选入参。

## A. 必须改

- **类型放宽（只增值）**：模型消息 `tool-result` 上的 `image.mediaType` 从字面量 `"image/png"` 放宽为 `"image/png" | "image/jpeg" | "image/webp"`。只读这个字段、并对它做穷举判断（或把它赋给只收 `"image/png"` 的变量）的代码要多收两个值；只是透传给协议的不用改。
- **测试断言要跟着改（不改产品代码）**：断言「工具观察里**没有**输出末尾那几行」的测试会变红——超长观察现在留开头和结尾。新的内联正文**逐字**是：

  ```text
  <开头>
  …(<N> lines, <M> bytes omitted)…
  <结尾>
  …(truncated; full output is in resource <资源 id>)
  ```

  - 行：开头 `ceil(maxLines/2)` 行、结尾 `floor(maxLines/2)` 行（`config.tool.observation.maxLines`，默认 200 → 各 100 行）。
  - 字节：开头最多 `ceil(maxBytes/2)`、结尾最多 `floor(maxBytes/2)`（默认 32 KiB → 各 16 KiB），一头用不完的让给另一头；切口不劈开一个 UTF-8 字。
  - 省略那一行：`N` 是一个字都没露出来的行数，`M` 是没露出来的 UTF-8 字节数；数为 1 时写单数（`1 line` / `1 byte`）。开头或结尾为空时那一段（连同它的换行）不出现。
  - 最后一行仍是原来那行资源引用，全文照旧在资源里；`tool-result` 事件多带 `truncated: true`。
  - 正向断言可写成：开头那几行在、末尾那一行在、`/\n…\(\d+ lines?, \d+ bytes? omitted\)…\n/` 匹配、`/…\(truncated; full output is in resource [^)]+\)$/` 匹配、中间某一行不在。例：200 行上限下一段 400 行的输出里有 `line 1` … `line 100` 和 `line 301` … `line 400`，没有 `line 200`，省略行是 `…(200 lines, <M> bytes omitted)…`。

## B. 行为变了

1. **同一轮的只读调用同时飞**（`T-04` / `D-63`）：模型一轮里连着的**只读且幂等**（`effectKind: "read"`、`idempotent: true`）调用最多 `config.tool.maxParallel` 个（默认 4）同时跑，原来是一个跑完才开下一个（只有流里前缀那几条会提前开跑）。其余——写、跑命令、要问人的、提问、派活——每一条都是屏障：轮到它时前面的都已交回，它独自跑完后面的才开。结果、`tool-result` 事件和历史的顺序**一字不变**，与谁先完成无关；名单、停写、工具次数按模型给的顺序核（`maxToolCalls` 用完时，超出的那几条照旧各回 `AGENT_BUDGET_EXCEEDED`，执行器一次都没被叫到）。App 自带的执行器（`runTool` / Runtime 级执行器）现在可能被同时调用多次——但只会是只读且幂等的那几样。
2. **流里提前开跑也受池宽限**：原来流里前缀的只读调用全部提前开跑，现在同时最多池宽那么多条，其余等前面的交回再开。
3. **取消 / 撤权停跑时**：不再开新的；已经开跑、还没交回的只读调用结果丢掉，占位说清「开跑过、结果丢了」（`TOOL_INTERRUPTED: … the read-only tool had already started and its result was discarded. Nothing changed.`），没开的仍是「Nothing ran」。写是屏障，取消时不会有写和读一起在飞；写自己的取消 / 回执语义不变。
4. **`invokeAll` 不再连坐、不再拒多**：超过池宽的请求分批跑完，不再报 `TOOL_PARALLEL_LIMIT`；一条失败只是那一条的失败观察，后面的照跑，不再给它们发 `TOOL_NOT_DISPATCHED` 占位。分段规则和循环同一份（不再按 `lockOn` 切锁波：写一律独占、按原序）。给了 `signal` 时，取消之后没开的回 `TOOL_INTERRUPTED: this call was cancelled before the tool ran. Nothing ran.`，在飞的只读结果换成「已开跑、结果丢了」那句；给了 `onAwaiting*` 时落到等人上会停下来报给调用方（原来 `invokeAll` 不收这几个，等人的写直接因未授权失败）。**例外：一笔结果未知**（执行器抛 `EFFECT_RECONCILE_REQUIRED`）之后不再开新的屏障（写、命令、提问、派活……），没开的各回 `TOOL_INTERRUPTED: this run stopped because an earlier action needs reconciliation. Nothing ran.`（与 Agent 循环停在对账时的占位同一句）；只读且幂等的照常跑。
5. **观察超长时留开头和结尾**（`T-05`）：形状见 A。原来只留开头、按字节硬切（可能在一个汉字中间切出乱码）。`run-command` 结果里开头那句 `receipt: not saved …`（若有）仍在开头那一截里。
6. **窗口图认 PNG / JPEG / WebP**（`T-05`）：类型按图的头几个字节认，原样带到协议（Anthropic `media_type`、OpenAI `data:<类型>;base64,…`）。原来非 PNG 整轮停（`RESOURCE_PARSE_FAILED`）。
7. **窗口图认不出或太大不再停这一轮**：超过 4 000 000 字节或不是这三种时，这一步只交字，观察**第一行**明说：`(window picture not sent: it is not a PNG, JPEG or WebP image; this step returns text only)` 或 `(window picture not sent: it is <字节数> bytes, over the 4000000-byte limit for one picture; this step returns text only)`。模型下一轮和 `tool-result` 事件都看得见这一句；没有图片字段。原来整轮以 `RESOURCE_PARSE_FAILED` 失败。
8. **`run-script` 结果过长不再失败**：返回值超过 `maxResultChars`（默认 32 768 字）时不抛 `CODE_MODE_RESULT_TOO_LARGE`，状态是 `succeeded`，每一次调用的回执一条不少，结果截成 `<开头>\n…(<N> lines, <M> characters omitted)…\n<结尾>`（按字计，开头 `ceil(max/2)`、结尾 `floor(max/2)`，不劈开代理对），`CodeRun.resultTruncated: true`。整份观察（回执 + 结果）再过观察上限（A 的形状），进模型上下文的那一份始终是截过的；资源里存的是这份观察的全文——回执全文加**已经截过的**结果，结果中间被截掉的那一段不另存。原来模型收到「脚本失败了」，容易把前面已经做过的写再做一遍。

9. **`update-todo` 与 `sleep` 不再算「同参同果」的只读**（不标 `idempotent`）：它们改的是这一跑自己的状态（待办清单、睡一会儿），同一轮两次不并排飞、按原序一个个跑。随之：同一跑里参数一样的第二次 `sleep` / `update-todo` 真的再做一次（原来按参数回放第一次的结果），旧观察微压缩时也不再标成「再调一次就拿得回」。

## C. 新增

- `config.tool.maxParallel?: number`：同一轮只读且幂等的调用最多几个同时飞。默认 `DEFAULT_TOOL_LIMITS.maxParallel`（4）。小于 1 或不是数按 1，并在 `runtime.ledgerFailures` 记一条开发期诊断（kind 沿用 `tool-timeout-clamped`，`detail` 写明 `config.tool.maxParallel`）；小数向下取整。设 1 就是逐个跑，与改动前的逐个等待逐字相同（`tool-result` 不带 `group`）。场景包配置里也能写，App 压得住包。
- `ResolvedConfig["tool"].maxParallel?: number`：`resolveModuleConfig` 总会填上。
- `tool-result` 事件可选字段：`truncated?: boolean`（内联正文截过时为 `true`，没截过不出现）；`group?: number`（这一条和哪几条同时飞：同一个数就是同一个并发段，这一轮里从 1 数；独自跑的不出现）。
- `CodeRun.resultTruncated?: boolean`。
- `ToolInvoker.maxParallel?: number`（池宽，只读）；`ToolInvoker.invokeAll` 新增可选入参 `signal`、`onAwaiting`、`onAwaitingInput`、`onAwaitingInputClosed`。

## D. 注意事项

- 错误码 `TOOL_PARALLEL_LIMIT`、`CODE_MODE_RESULT_TOO_LARGE` 仍在 `PrologueErrorCode` 联合类型里，SDK 不再产生；`TOOL_NOT_DISPATCHED` 这串前缀的占位观察也不再产生。按它们分支的代码不会编译红，只是那一支再也走不到。
- `intoWaves` 与 `ToolRegistration.lockOn` 仍公开、照旧可用（按锁键切波的纯函数），但内置调度（`invokeAll` 与 Agent 循环）不再按它排：只读且幂等的才同飞，写一律独占。
- **留待下一批接口窗口（AGENTS.md §6.12「零死代码」的有意例外）**：`intoWaves`、`ToolRegistration.lockOn`、错误码 `TOOL_PARALLEL_LIMIT` 与 `CODE_MODE_RESULT_TOO_LARGE` 这一刀只是不再使用 / 不再产生，没有删（#199 之后不改接口）；下一次允许改接口的换包再连根删掉，Work 届时去掉对它们的引用与分支。
- 池宽夹紧的诊断复用 `tool-timeout-clamped`，不另起新种类：`AuditKind` 是封闭的字面量联合，新增成员会让按它穷举 `switch` 的代码编译失败（此前各刀新增种类都列在 A），而 #199 之后不改接口。`detail` 里写明 `config.tool.maxParallel`，App 要区分就看它。下一批接口窗口可改成单独的种类（如 `tool-parallel-clamped`）。
- 池宽数的是「已开跑、还没按顺序交回」的调用：结果按原序消费，排在前面的一条慢，后面已完成的也占着位，直到前面那条交回。
- 池宽写坏的诊断只在 Runtime 装配时看 App 的 `config.tool.maxParallel`；场景包配置里写坏的照样按 1 跑，但不另记诊断。
- 窗口图在内存暂存那条路上按 SDK 认出的类型记；接了 Host 暂存（`intake.holdBytes`）的由 Host 自己再认一遍记类型（三种都认得）。窗口图降级只走观察正文和 `tool-result` 事件，不新增审计种类。
- `run-script` 结果被截时，截掉的那一段结果不另存一份；脚本里每一步的全文仍在各自那一步的资源里（内层观察超长时照常进资源）。
