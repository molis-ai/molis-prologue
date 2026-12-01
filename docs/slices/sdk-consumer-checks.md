# SDK 公开消费与检查基线修复

2026-09-16。消费 App V0.1 全面复查的消费前置；用户已授权检查 SDK 并补齐缺陷。只修当前公共接口和检查基线，不启动研究、数据工作台或后台场景。

## 已复现问题

完整 `tsc --noEmit -p tsconfig.typecheck.json` 有 41 条测试诊断。`vitest run --typecheck.enabled=false`：245 文件通过、3 文件失败，3110 通过、4 失败。

- `ClockReading`、`ToolSpec`、`WireMessage` 已被公开 Host/协议适配器签名使用，却不能从根入口命名导入。补现有类型的公开导出，不新增运行能力。
- 测试仍使用旧字段、遗漏 fixture 必需内容、把只读脚本当可变队列、回调误返回数组长度、缺少 MJS fixture 声明；负向输入需明确表达故意越过类型边界，不能放宽生产类型来迁就测试。
- MCP 重启测试预期只含用户与模型正文，与已经验收的工具执行事实续聊语义冲突。应该独立检查历史工具调用/结果/终态确实传入、正文顺序和工具服务零重放，不能过滤掉新事实后只验旧结果。
- Session rewind 的实际视野保留日期系统消息，测试只预期用户消息。按角色和真实边界检查系统消息保留、用户截点、后续内容移除和磁盘回退；不改正确的恢复实现来匹配旧断言。
- `requirement-marks.test.ts` 仅解析文档、固定数量和完成词句，并错误地把缺少“必须”列表当作必须翻为完成。这不验证生产行为，也与 AGENTS §6.7–8 的禁止流程自证一致性检查冲突，移除该文件；不能改队列勾选来让测试变绿。队列仍由主会话按真实证据维护。

## 行为与边界

消费 App → SDK 根入口/公开 Host 子路径 → 模块 API → 现有执行主链保持。硬边界与执行、审批、冻结、预算、取消、恢复语义不变。没有新槽、阈值或 UI 配置。仅公开既有值类型，修正测试输入和观察以覆盖现行合同。若发现生产行为不符合需求，先报告复现并单独更新合同，不能在本项偷偷修状态机。

依据模块合同：kernel/model README、`session-tool-history.md`、`model-native-continuation.md`、`compaction-empty-selection.md`、Session lifecycle 与 workspace rewind 分册。新增类型导出经各模块 api，不允许测试 deep import 来绕过缺失出口。

## 允许修改

生产仅 `packages/sdk/src/index.ts` 与 `packages/sdk/src/model/api/index.ts` 的类型导出。README/本合同/队列由主会话维护。

测试：`approval-lands.test.ts`、`board-tools.test.ts`、`compaction-retention.test.ts`、`data-source-mutate.test.ts`、`effect-pending-recovery.live.test.ts`、`heartbeat.test.ts`、`host-headless.live.test.ts`、`mcp-http.live.test.ts`、`model-tool-names.test.ts`、`resource-gc.test.ts`、`runtime-slots.test.ts`、`scenario-pack.test.ts`、`session-pack-bindings.test.ts`、`skill-run-snapshot.test.ts`、`speech.test.ts`、`subagent-dispatch.test.ts`、`subagent-node.live.test.ts`、`subagent-workspaces.test.ts`、`workstation.test.ts`、`mcp-model-wire.live.test.ts`、`session-rewind.live.test.ts`、`requirement-marks.test.ts`（移除）、`fixtures/mcp-http-server.d.mts`、新增 `public-consumer.typecheck.ts`，均位于 `packages/sdk/test/`。

不使用 `any`、大范围忽略、skip/exclude、降低 strict/typecheck 配置或宽化生产接口。故意非法输入仅在该具体负向用例标明 `@ts-expect-error` 或显式 `unknown` 边界，断言仍必须证明拒绝与无副作用。有效 fixture 按真实公共类型构造，不用断言伪造合法。

## 验收与命令

完整类型检查、完整 Vitest（含类型用例）、SDK build 通过；编译后的公开包在隔离消费者项目中可导入这些类型并走已有公开 Runtime/真实 Node Host 读写及恢复。MCP 重启与 Session 回退测试证明事实传递、不重放和真实磁盘结果；测试预期不能由生产核心函数自生成。消费 App 受影响 adapter 及最终 check/build 通过。纯导出与测试修正不需要重新向真实 Provider 发请求；这不替代后续整版真实桌面验收。

命令：`./node_modules/.bin/tsc --noEmit -p tsconfig.typecheck.json`；`./node_modules/.bin/vitest run`；`./node_modules/.bin/tsc -p packages/sdk/tsconfig.build.json`。独立消费验证由主会话运行并记录真实结果。现有脏树不覆盖，隔离候选完成审查后按路径集成；不提交或发布。

## 独立验证补充（2026-09-16）

候选 full typecheck 已无诊断。第一次完整测试中 15 条跨进程测试因主会话尚未构建候选 dist 而不能启动子进程，这是验证准备顺序错误，不是生产缺陷；先 build 再复验。

另复现 `mcp-lifecycle.live.test.ts` 的超时测试未处理 Promise rejection：invoke 后先 await 日志轮询，50ms 超时可能先拒绝，然后才挂 failure 捕获。根因是测试捕获挂得过晚，不能修改生产取消/对账语义。将该测试加入允许修改范围，在发起时立即捕获同一个 Promise，仍等待真实 request 发出，继续断言 EFFECT_RECONCILE_REQUIRED、持久未知状态、迟到结果与同连接再次调用。不能忽略 unhandled rejection、加重试或扩大超时掩盖它。

## 当前独立检查结果

2026-09-16 隔离候选完整 typecheck 通过，SDK build 通过。第一次完整 Vitest 中除验证准备顺序造成的跨进程失败外，其余 238 文件通过；构建后重跑涉及的 6 文件/68 行为全部通过（含 MCP 连接生命周期）。该次重跑未出现 late-catch，但已发生的时序缺陷仍按上节修，不以偶发绿色撤销问题。20 条跳过保留，未当作通过。

独立目录 npm install 本地 npm pack 产物，TypeScript 仅通过公开 package exports 导入 ClockReading/ToolSpec/WireMessage 与真正 ProtocolAdapter 输入，通过。真实 Node Host 黑盒也通过：读取、准备零写入、应用补丁、重复执行拒绝、回退、过期基线拒绝且保留后来用户改动、真实命令输出/退出码、Session 元数据跨 Runtime 重启、无关文件字节保持。消费者路径 `/private/tmp/flyleaf-v01-completeness/sdk-consumer`，日志 `sdk-consumer-*.log`。

这些证明公共消费与已修测试的窄范围健康，不能抵消新发现的 Agent 控制/熔断/未知副作用缺陷；那些按独立合同先修复再正式集成及联合回归。本项尚未正式集成，不声称全 SDK 完成。

## 公开错误工厂补充

消费 App 的已登记 ContextCompactor 需要通过 SDK 错误合同说明“摘要预算耗尽/没有正文/非法选择”等具体失败。`kernel/api/index.ts` 已公开 `createPrologueError`，根入口只导出错误类型与识别函数，导致正常包消费者不能使用既有工厂。将该工厂从根入口导出，沿用现有 `CONTEXT_COMPACTION_INVALID` 和安全说明；不新建错误码、异常形状或取消语义。范围仅 sdk/src/index.ts、公共类型消费用例/打包消费者和相关错误文档；完成后用真正安装产物创建错误、进入实际 compactor 失败路径，验证 SDK 保留安全原因且不提交错误摘要。此补充与前述候选改动串行集成。
# 2026-09-16 MCP 超时夹具的初始化竞争

子摘要扩大回归以及单独 MCP 复验均在 initialize 阶段超过 90ms，未进入被测的工具取消。该配置同时限制进程冷启动/握手和工具请求；生产代码按要求超时正确，失败来自夹具把初始化也压到 90ms。验收侧只将两条 requestTimeoutMs 用例改为 300ms，并将故意慢回复延长到 1500ms，保持请求期限远早于回复、仍晚于通常进程初始化。仍断言精确超时原因、对应请求 id 的取消、外层等待写完、未知 Effect 和后续连接可用，不改生产超时或放宽业务断言。调用 Promise 立即接失败观察，避免日志等待遮住已发生拒绝。
