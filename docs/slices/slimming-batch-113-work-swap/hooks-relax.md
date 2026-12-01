# hooks-relax（R4-17：`PL-18`、`PL-19`、`PL-20`、`PL-21`、`PL-22`、`D-52`）

合同条目见 [slimming-batch-113.md](../slimming-batch-113.md)。

## A. 必须改

- 删除导出 `CARD_KINDS`（卡片类型改为开放，没有闭集可列）。
- 删除错误码 `CARD_KIND_UNKNOWN`（`emitCard` 不再按类型拒）。
- `assertFixtureUsable(fixture, { allowRecorded })` → `assertFixtureUsable(fixture)`：第二个参数删除。
- 自己实现 `HookBus` 的：`register` 多一个可选参数 `options?: HookRegisterOptions`（不处理也能编译，但 `replace: true` 就不生效）。
- 自己实现 `EventSubscription` 的：多一个必填字段 `ready: Promise<void>`。
- 对 `AuditKind` 做穷举 `switch` 的：多了 `model-activity`、`waiting`、`control`、`subagent`、`context`、`inbound-flagged`、`run-tripped` 七种。

## B. 行为变了

1. **事后观测钩子默认不等、不挡**（`D-52`）：`tool-after`、`tool-failed`、`session-start`、`session-end`、`subagent-end` 上没写 `blocking` 的登记排进后台，`fire` 立刻返回；回执里这几条记成 `{ id, kind: "detached" }`、计入 `ran`；它们挂了、超时、回 `deny` 都不改这一次的处置。要它等、失败按挡住算，明写 `blocking: true`。门前那几个点（`tool-before`、`prompt-submit`、`compaction-before`……）照旧默认挡。后台按「每条钩子 × 每条会话」一条队：同一条钩子按发生顺序看事件，不同钩子互不等。每条会话最多积压 256 个；事后钩子在一跑之外又去调工具时按代截，到 8 代不再排。排不进的在回执里记 `{ id, kind: "skipped", why }`。
   - `tool-after` 现在带 `origin`（和 `tool-before` 同一个取法）。
2. **没写 `timeoutMs` 的钩子等 30 秒**（原 5 秒）。真挂住的仍被掐掉、按失败算。超过 JS 定时器上限的夹到上限。
3. **忙时不再对别的会话说不**（`PL-19`）：门前递归护栏从全 Runtime 64 个在途改为每条会话 64 个；别的会话满了，这条会话的工具照常过钩子。说不出会话的那几次（一跑之外的调用）共用一格。后台积压另行计数，不挡门前的调用。
4. **命令型钩子退出 0 且 stdout 为空 → 放行**（原为 `HOOK_VERDICT_UNREADABLE`）。stdout 说了话却读不懂、非零退出、超时仍是失败。钩子的放行盖不过地板和别的钩子的拒绝。
5. **命令型钩子缺省环境名单**从 `["PATH"]` 放宽为 `PATH`、`HOME`、`USER`、`LANG`、`TZ`、`TMPDIR`；给了 `envAllowlist` 就只给名单里的。名字像密钥的、改写加载的注入变量仍由 Host 剥掉。事件正文仍从**最后一个参数**递进去（改走 stdin 未做，见 D）。（这半句已被 #197 取代：事件正文改从 stdin 读，见 [host-contract-b](./host-contract-b.md) A。）
6. **Prompt 型钩子缺省等 30 秒**（原 5 秒）；回话整段裹在 Markdown 代码围栏里（```` ```json … ``` ````）时照读。`readVerdict` 对三种执行器同样容忍围栏。
7. **卡片超界不再清空**（`PL-21`）：条数或长度超上界时全量仍进 `payloadRef`，`items` 留开头放得下的那几条当预览（原为 `[]`）。有 `payloadRef` 就说明 `items` 只是预览。
8. **卡片类型开放**：`emitCard` 收任意类型字符串；`readCard` 对认不得的类型照常读（原 `usable: false`），只有类型不是非空字符串才读不出。
9. **审计投影补全现代 Run 事件**：原来落成 `unknown` 的等人、控制、子 Agent、压缩 / 记忆、模型换目标 / 重试 / 用量、入站可疑、护栏收工各有归类；`tool-result` 的 `detail` 由 `"result"` 改为 `result:<工具名>[:failed]`，失败时带 `code`。只留种类、名字、计数和机器码，正文不抄；送出前照样再脱敏。
10. **审计投影的 `entries` 只留最近 1000 条**（`createAuditProjection(sink, { maxEntries })` 可改）；每一条照样交给 sink / exporter。
11. **事件账**（`PL-20`）：`subscribe({ after })` 真的从落盘那份补齐 `after` 之后的历史（补完 `ready` 之前 `next()` 回空；超过缓冲的最老那些记成缺口）；`after` 越界或不是序号时 `subscribe` 抛 `OBSERVABILITY_CURSOR_INVALID`（原静默忽略）。缺省订阅缓冲 256 → 4096。并发追加不再拿到重复序号；一条超过 256 KB 的事件不再让读和重启后的序号接续停在它前面。
12. **录制夹具带了脱敏许可就能用**（`PL-22`），不再另要 `allowRecorded`；没有许可标记的仍是 `FIXTURE_NOT_USABLE`。默认回放集只放合成夹具归测试 / CI 指引。

## C. 新增

- `HookRegistration.toolFilter?: readonly string[]`：只给点名的工具使；说不出工具名的那几次不叫它。
- `HookBus.register(registration, { replace: true })` 与类型 `HookRegisterOptions`：热替换同 id 那一条（同一个点上留在原位）。
- `HookBus.close?({ waitMs })`：不再排新的后台钩子，丢掉排着的，掐掉在跑那几条的 `HookContext.signal`，最多等 `waitMs`（缺省 5 秒）。
- `HookContext.signal?: AbortSignal`：后台钩子才有；内置命令型 / HTTP 型 / Prompt 型执行器见它已掐就报 `CANCELLED`、不再起外部的活。
- `EventSubscription.ready`：补读完成的信号。还没 `hydrate` 就按游标订也不报错：先读回落盘那份再补。
- `emitCard({ limits })` 与类型 `CardLimits`：卡片手上带多少条 / 多少字。
- `createAuditProjection(sink, { maxEntries })`。

## D. 注意事项

- 命令型钩子的事件正文**仍在最后一个参数里**。改走 stdin 需要 Host 的命令请求（`CommandRequest`，含 Tauri 侧）先能带一段标准输入，不在这一刀的文件范围里；钩子脚本暂不用改读法。（已被 #197 取代：Host 命令请求已能带 stdin，事件正文改从 stdin 读，钩子脚本要改读法，见 [host-contract-b](./host-contract-b.md) A。）
- 写在事后观测点上、靠「失败就挡住」做护栏的钩子（以前默认会挡），现在要明写 `blocking: true`。
- 在一跑之外连续直调工具、又挂着一条一直没跑完的慢事后钩子时，那条钩子可能被当成一层套一层而跳过（回执里有 `skipped`），调用本身不受影响。
- `runtime.shutdown()` 会先调 `hooks.close()`：关机之后不再有后台钩子去起进程或出网；App 自己装的总线若实现了 `close`，同样会被调到。
