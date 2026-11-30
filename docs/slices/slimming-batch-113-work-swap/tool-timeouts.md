# tool-timeouts（R4-03：`T-01`、`A-09` 余项、`D-51` 删桩）

合同条目见 [slimming-batch-113.md](../slimming-batch-113.md)。

## A. 必须改

- **Work 要从工具名单里去掉 `bounded-script`。** 它已从系统工具闭集 `SYSTEM_TOOL_NAMES`（及类型 `SystemToolName`）里删掉，`runtime.systemTools` 里不再有这一项，执行器里也没有它的分支。Work 的工具目录（`run-script`、`invoke-skill` 旁边那一条）不能只靠 SDK 过滤，要把这个名字从名单里删掉；角色档案、授权名单、场景包里写着它的也一并删掉（留着不会拒跑，只会被当成这台 Runtime 没有的名字滤掉，记一条 `tool-names-ignored`）。
- 对 `AuditKind` 做穷举 `switch` 的：多了 `tool-timeout-clamped`。
- 自己实现 `ResolvedConfig`（而不是从 `resolveModuleConfig` 拿）的：`tool` 多一个必填字段 `quickTimeoutMs: number`。

## B. 行为变了

1. **工具超时天花板默认 60 秒 → 180 秒**（`DEFAULT_TOOL_LIMITS.maxTimeoutMs` / `config.tool.maxTimeoutMs` 默认值）。
2. **系统工具不再统一 30 秒，分两档**（`T-01`）：
   - 跟天花板（`config.tool.maxTimeoutMs`）走：`run-command`、`await-commands`、`await-subagents`、`invoke-skill`、`run-script`、`fetch-page`、`web-search`、`generate-image`、`speak`、`transcribe`、`surface-act`、`list-mcp-resources`、`read-mcp-resource`。
   - 其余用快的那一档 `config.tool.quickTimeoutMs`（默认 30 秒，和原来一样；高过天花板时按天花板算）。
   - 等人的那一段两档都不计时（不变）。Work 若给 `config.tool.maxTimeoutMs` 配了很大的数，跑命令等那一档现在真的能跑那么久；轮次、预算和墙钟上限不变。Work 现在配的是 `tool.maxTimeoutMs: 300_000`，所以换包后 Work 里跑命令、抓网页这一档的单次上限从 30 秒变成约 5 分钟。
3. **`run-command` 交给 Host 的命令时限跟这次调用的期限走**：原来模型的 `run-command` 不带时限，Host 一律 30 秒掐掉；现在是调用期限（天花板）减一点余量（`CALL_DEADLINE_MARGIN_MS` = 1 秒，期限很短时最多留十分之一）。命令跑过这个数时 Host 先掐，交回的是 `exit timed-out` 的回执（已知结局），不是工具超时。命令指纹里的时限跟着变；记住的批准按命令本身（可执行文件 + 参数）认，不按时限认，不会因为天花板改了而重新问。App 直接调 `createMutator().prepareCommand()` 不传 `timeoutMs` 的仍按 30 秒。`run-script` / `invoke-skill` 里面那一步 `run-command` 同样拿到几乎整个天花板，而外层这次调用的期限更早开始计：里面的命令跑得太久时，先到的是外层调用的期限——走取消那条路，外层报 `TOOL_TIMEOUT`（里面那条命令被掐、回执照样收回），不再是里面 30 秒的 `timed-out`。天花板配得过了 JS 定时器上限（例如用 `Number.MAX_SAFE_INTEGER` 当「不设上限」）时，Node Host 用分段定时器到点才掐，不会一起来就当超时。
4. **`await-commands` / `await-subagents` 在工具里等，不比这次调用自己的期限活得久**：要等的时限（`await-commands` 缺省 600 秒、`await-subagents` 的 `timeoutMs`）高过调用期限时，只等到期限前一点（同上的余量），然后照常交回「还在跑」那句，末尾多一行提示再调一次接着等；原来到期限报的是工具超时（`TOOL_TIMEOUT`）。时限没到期限的照原样等。`await-commands` 的 `park` 不受影响。
5. **工具登记的超时高过天花板：按天花板登记，不再拒**。Runtime 目录（`runtime.tools.register` / `update`）、场景包工具、会话与这一跑的动态工具都一样；`register` 交回的登记就是夹过的那个数，同时在 `runtime.ledgerFailures` 记一条开发期诊断 `tool-timeout-clamped`（说哪样工具、要了多久、按多久跑；一批动态工具只在整批登记得进去之后才记）。原来这种情况抛 `TOOL_REGISTRATION_INVALID`（"A tool timeout may not exceed the Runtime limit…"）。超时不是正整数仍抛 `TOOL_REGISTRATION_INVALID`。
6. **`config.tool.quickTimeoutMs` 高过 `maxTimeoutMs`**：解析出来的配置里就按天花板算；App 自己配高了时记一条 `tool-timeout-clamped`。不是正整数时和 `maxTimeoutMs` 一样抛 `RangeError`。
7. **`run-command` 跑完了、附带的命令记录没存下（`command-receipt` 资源发布失败）：不再锁对账**（`A-09`）。原来这一跑以 `EFFECT_RECONCILE_REQUIRED` 失败、停在 `reconcile-required`；现在照常交回命令结果，观察**开头**是一句 `receipt: not saved (… do not run it again for that)`（观察过长被截时只留开头），这一跑继续；`runtime.ledgerFailures` 记一条 `ledger-write-failed`。这种情况下没有 `command-receipt` 事件。副作用链上那一笔的回执、真未知（派出后结果丢了）仍走对账，不变。

## C. 新增

- `config.tool.quickTimeoutMs?: number`：系统工具快的那一档的超时。
- `ToolCatalogLimits.onTimeoutClamped?(notice: { tool, askedMs, appliedMs })`：自己用 `createToolCatalog` 建目录时，夹紧发生就叫它。Runtime 里的目录已接到 `ledgerFailures`。
- `AuditKind` 新值 `tool-timeout-clamped`。

## D. 注意事项

- 写后检查（`afterWriteCheck`）执行器答的命令 `timeoutMs` 高过天花板时仍当「没查成」，没改成夹紧；执行器不给 `timeoutMs` 时仍按 30 秒（归 R4-01）。
- MCP 工具登记时的超时仍取 `DEFAULT_TOOL_LIMITS.maxTimeoutMs`（现为 180 秒），不读 `config.tool.maxTimeoutMs`（归 `OM-C10`）。Work 若把天花板配得比 180 秒低，每样 MCP 工具会按天花板登记并各记一条 `tool-timeout-clamped`，原来是登记失败。
- 后台命令（`start-command`）和交互进程的审查卡与指纹里仍带一个 `timeoutMs`（不传时是 30 秒），Node Host 不按它掐后台 / 交互进程。去掉它要把公开类型 `CommandReview.timeoutMs` 改成可选，这一刀没做。
- 场景包热重载一半失败、整包回滚时，回滚前已登记进去的那几样若被夹过，诊断照样留着（回滚不撤诊断）。
