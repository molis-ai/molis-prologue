# R4-09 装配：资源 / MCP / 探活 / 配置（OM-C05 余项、OM-C10、OM-C11 探活、OM-C12、OM-C13）

## A. 必须改

（无。没有删除或改名的公开导出、错误码、`AuditKind`，没有新增必填参数，没有改了取值的类型；只有下面 C 节的可选字段与可选参数。）

## B. 行为变了

1. **数值配置写坏了夹紧，不拒装配（OM-C13）**：`config.tool.maxTimeoutMs` / `quickTimeoutMs` 不是数、不到 1 时按下层的值（缺省 180 000 / 30 000），带小数取整，`Infinity` 夹到 `Number.MAX_SAFE_INTEGER`；原来 `resolveModuleConfig` / `createRuntime` 抛裸 `RangeError`（"tool.maxTimeoutMs must be a positive integer"）。`session.maxInputOriginalChars`、`memory.maxRevisionsPerEntry`（含 `memory.limits.maxRevisionsPerEntry`）不到 1 夹到 1、带小数取整；原来报 `RUNTIME_OPTIONS_INVALID`。`skill.maxSummaryChars`、`config.source.*` 同样夹紧。每夹一项，`runtime.ledgerFailures` 记一条 `tool-timeout-clamped`（沿用这一种，不另开 `AuditKind`），文案形如 `config.skill.maxSummaryChars asked for -1; it is not a whole number in the allowed range, so 1 is used.`；配的是 `Infinity`（不设上限）时另说一句 `asked for no ceiling (Infinity); …`，不当成写坏。超过 JS 定时器上限的超时天花板照旧当「不设上限」，不夹。
2. **对象引用题自动补题型（OM-C13）**：`config.tool.askUserReferenceKinds` 配了、而 App 和场景包**哪一层都没写** `askUserQuestionTypes` 时，按 `["choice", "reference"]`；原来报 `RUNTIME_OPTIONS_INVALID`。有一层显式写了题型（哪怕没列 `"reference"`）就照它写的，不替它补——场景包列一份种类盖不过 App 明说的题型。`askUserQuestionTypes` 里重复的题型去重，不再报错；没有 `choice`、不在闭集里的仍报 `RUNTIME_OPTIONS_INVALID`。种类名单本身的检查（不重复、一行、有界）不变。
3. **Skill 说明摘要变长（OM-C05）**：`config.skill.maxSummaryChars` 缺省 200 → 8 000（`discoverSkillsIn` 的目录摘要）。
4. **要凭据的 Skill 认得出已配的凭据（OM-C05）**：原来 `invoke-skill` 的「配好了哪些凭据」恒为空，声明了 `needsCredentials` 的 Skill 一律报 `SKILL_CREDENTIAL_MISSING`。现在 Runtime 记下经 `runtime.credentials.write` / `replace` 拿到过的凭据标签（`inspect` 回的标签是调用方传进去的，只补还不认得的引用、不改已记下的标签），调用时再向 Host `inspectCredential` 核一次，`ready` 的才算配好；`destroy` 之后不再算。**只按名字**，明文不经过 JS。Host 合同没有列凭据的口，所以进程重启后 App 要对需要的凭据再 `runtime.credentials.inspect(ref, label)` 一次（或重写）才认得；Node Host `envCredentials` 给的那几把不经 `runtime.credentials`，同样要 `inspect` 一次。
5. **有配方的 Skill 点了 `fork` 就地跑（OM-C05）**：原来报 `RECIPE_NO_EXPANSION`（"cannot dispatch"）、一步不跑；现在按步骤就地跑完，回执 `mode: "inline"`，每一步仍走同一道门（被规则拒的照样零执行）。`RECIPE_NO_EXPANSION` 不再产生。
6. **MCP 资料引用跨刷新 / 重连仍可翻页（OM-C10）**：`read-mcp-resource` 带 `resource` 翻页时，刷新或重连换了快照不再报 `MCP_NOT_CONNECTED`；只有那个 uri 当时在对方清单上、现在不在了才报（"That server no longer lists this resource…"）；新清单被截断（快照 `truncated` 含 `resources`）时说不清「不在了」，按仍在提供。断开时、换连接 / uri、另一个 runner 发的引用仍报 `MCP_NOT_CONNECTED`。
7. **MCP 资料首读可直接分页（OM-C10）**：`read-mcp-resource` 第一次读（不带 `resource`）就带 `offset` / `max_bytes` 时，长资料直接回第一页（`resource …: bytes 0..N of M`），原来报 `TOOL_ARGUMENTS_INVALID`。短正文仍整段回。
8. **`readMcpPrompt` 按快照复用提示清单（OM-C10）**：同一份快照上读提示不再每次 `prompts/list`。缓存只当优化：缓存里找不到这个名字时再列一次（对方刚加的也读得到），新列的那张顶替缓存；列完仍没有才报 `MCP_PROMPT_ARGUMENTS_INVALID`（"no prompt called …"）。刷新 / 重连后按新快照重列。
9. **`adoptMcpTools` 的超时跟天花板（OM-C10）**：收进目录的 MCP 工具 `timeoutMs` 从写死的 60 000 变成 `config.tool.maxTimeoutMs`（缺省 180 000）。
10. **探活跟真调用一致（OM-C11）**：`runtime.probeModel` 只在协议 adapter 的 `supports` 含 `maxOutputTokens` 时才带输出上限；等待时间从写死的连接 5 秒 / 总 10 秒改为 `config.model.timeoutMs`（缺省 180 秒，不另设连接表）。连不上的目标照样很快失败；本机模型冷启动不再被误报连不上。探活成功的判据也变了：原来收到第一帧就算通，现在要等对方把回复发完才算通。
11. **认不出类型的文本文件按 `text/plain` 交给解析器（OM-C12）**：`runtime.parseDocument` / `parseResource` 遇到认不出类型、但整份是合法 UTF-8 且没有 NUL 和别的 C0 控制字符（制表、换行、回车、换页、垂直制表、ESC 除外）的字节，类型定为 `text/plain`，在 `document-parser` 槽里挑认 `text/plain` 的解析器（例如 App 装的 `createBasicTextDocumentParser()`）；挑中了就照常解析（截到 `config.resource.parse.maxChars`、发布带血缘的派生资源，原件的 `mediaType` 记 `text/plain`）。**没装能解 `text/plain` 的解析器**（槽没挂、显式 `disabled`、或挂的都不认文本）照原合同报 `RESOURCE_PARSER_UNAVAILABLE`、解析次数为零，报错里提示可装 `createBasicTextDocumentParser()`；`parseResource` 遇到认不出类型、又没装文本解析器时不读字节就报。SDK 自己不解码、不替解析器处理空文件 / BOM / 坏 UTF-8。`.txt` / `.md` / `.json` 这类 Node Host 不按扩展名认的都走 `text/plain` 这条（`.md` / `.json` 还没有按自己的类型派发，见未做清单）。不是文本的仍报「认不出是什么文件」；认得出类型却没有解析器的（如 PDF、PNG）仍报原错。
12. **`parseDocument` 一次读（OM-C12）**：原来先读 1 字节探类型、再整份读；现在一次读到 `config.resource.parse.maxBytes`。超上限的照旧 `RESOURCE_LIMIT_EXCEEDED`、零解析，但那一次读本身会读到上限那么多字节；认得出类型但没有解析器的也是读完才报。Host 认不出类型时按头几个字节再嗅一次（同 `sniffMediaType`）。
13. **`ingestSourceFrom` 递归、切块、并发（OM-C12）**：原来只吃 `dir` 那一层；现在连同子目录（守忽略规则），按层列一层读一层；`.git` 无条件不进（目录或 worktree 的指针文件都算，大小写不敏感；不靠可配的 `config.context.ignored`）。原来整份读只交前 64 KiB 的文件被跳过、超 4000 字的文件整块进隔离；现在整份读（到 Host 2 MiB 读上限），长过 `config.source.maxChunkChars` 的按 `chunkText` 切成 `路径#0`、`路径#1`…，不长的仍一份一块、块号就是路径（已有的引用不变）。一层里同时读 `config.source.maxParallelReads` 份；块数超过 `maxChunks` 就同时停列、停读，`build.truncated: true`。摄入读文件不再替模型记「看过」（不满足编辑前「先读后改」）。
14. **`config.source` 生效**：原来装配根建资料源时没递进去，`sources.build` 总按模块缺省（4000 字 / 5000 块）。现在按 App 配的值。
15. **`ingestSourceFrom` 失败分清楚**：单个文件或子目录读不了（二进制、太大、符号链接逃逸、读到一半没了）照旧跳过，但计进新的 `build.skipped`；**根本身不可用了**（撤根、目录没了、Host 传输断）、取消、Runtime 关了，照实抛出（`ROOT_*` / `CANCELLED` / `RUNTIME_NOT_READY` / Host 的原错误），不建一版更少的新修订，同层别的读也跟着停——原来这些错误一律吞掉、照样建版。判法：明说是「这一份」的错误（`WORKSPACE_NOT_TEXT` / `WORKSPACE_TOO_LARGE` / `WORKSPACE_IS_DIRECTORY` / `WORKSPACE_PATH_HIDDEN`）直接跳过；别的错误再列一次起点，列得出就只跳过这一份，列不出就抛。

## C. 新增

- `config.tool.questionnaire?: Partial<QuestionnaireLimits>`：问卷 / `ask-user` 的上界（几题、几个选项、几个字……），逐项覆写 `QUESTIONNAIRE_LIMITS`，每项夹到 `1..1 000 000`；缺省不变。**只读 App / Runtime 这一层**：场景包 `config` 里写的这一项不生效（问卷存储、`openQuestionnaire` 与工具都是 Runtime 级的，一份上界）。开跑时 `agent.askUserReferenceKinds` 的种类数也按同一份上界核；场景包 `config.tool.askUserReferenceKinds` 同样按 App 叠完之后的那一份核（App 放宽了包就能多列，App 收紧了包列多了就报 `RUNTIME_OPTIONS_INVALID`）。按大上界存下的问卷，上界调低后照样读回。`ResolvedConfig.tool.questionnaire?` 是解析后的那一份。
- `config.source.maxParallelReads?: number`（`SourceLimits` 上的可选字段）：`ingestSourceFrom` 同时读几份，缺省 `4`，夹到 `1..64`。
- `validateQuestionnaireAnswer(questions, answers, limits?)`：可选第三参，App 配了 `config.tool.questionnaire` 时用同一份上界预校验。
- `createSourceRegistry(purgeChunks?, defaults?)`：可选第二参，`build` 不带 `limits` 时用它。
- `SystemToolInput.questionnaireLimits?`：自己组系统工具执行器（`createSystemToolRunner`）的调用方可以传同一份上界。
- `runtime.probeModel({ …, signal?, timeoutMs? })`：`signal` 取消探活（发出前就取消则一次不发、正在等的取消那一次网络调用），抛 `CANCELLED`；`timeoutMs` 只管这一次探活最长等多久（取整；不到 1 按 `config.model.timeoutMs`）。
- `runtime.ingestSourceFrom({ …, signal? })`：取消摄入，抛 `CANCELLED`、不建新版本。
- `IndexBuild.skipped?: number`：`ingestSourceFrom` 跳过了几份文件 / 几层子目录；别的构建不带。

## D. 注意事项

- 依赖「配错就启动失败」来发现配置写错的 App，改看 `runtime.ledgerFailures` 里的 `tool-timeout-clamped`。
- 依赖「探活 5 秒内一定返回」的 App：黑洞地址现在最多等 `config.model.timeoutMs`；要更快就给这一次探活传 `timeoutMs`，或用 `signal` 随时取消。
- 想让 `.txt` / `.md` 经 `runtime.parseDocument` 解析的 App：在 `slots["document-parser"]` 装 `createBasicTextDocumentParser()`（或自己的 `text/plain` 解析器）；不装就是 `RESOURCE_PARSER_UNAVAILABLE`。
- 场景包里写了 `config.tool.questionnaire` 的：不生效，改由 App 在 `createRuntime({ config })` 里给。
- 依赖「摄入什么错都吞」的 App：根不可用时 `ingestSourceFrom` 现在会抛，上一版照旧可搜。
- 长文件切出的块号 `路径#n` 可能和一份真叫 `路径#n` 的文件撞上（见未做清单）。
- 声明了 `needsCredentials` 的 Skill：App 启动后对相关凭据调一次 `runtime.credentials.inspect(ref, label)`，重启后才认得。
- `RECIPE_NO_EXPANSION` 仍在 `PrologueErrorCode` 里、不再产生；下一次允许改 App 接口时删。
