# 03 功能面"过严"检查（过度限制 / 过早冻结 / 粒度过细）

> 本文档回答：哪里**该放宽而没放宽**——硬编码上限砍掉合法场景、闭集拒绝演进、或流程粒度把功能卡死。分产品约束与流程约束两部分；证据格式 `文件:行`。

## A. 产品功能约束过严

### S1.【高】工具调用在模型 preflight 被无条件关闭
- 证据：[model-call.ts:520-528](../../packages/sdk/src/model/domain/model-call.ts#L520-L528) —— 即使 model 与 adapter 双双声明 `parallelToolCalls:true`，请求该选项仍一律 `toolUnavailable()`；`toolChoice.kind!=="none"` 一律拒绝；`toolDefinitions` 必须为空数组（:583-587）。
- 影响：两个 adapter 里完整实现的 tool-call 流式累积/回放（openai-chat-completions-core.ts:1313-1365、anthropic.ts:1691-1724）经公共 preflight 后是**不可达能力**。模型域目前只支持纯文本单轮补全——这是所有"过严"里对产品定位（Agent Runtime）伤害最大的一条。

### S2.【高】SSE 语法闭集对兼容生态过脆
- 证据：OpenAI core 只接受恰好 `data: ` 开头的单行记录（openai-chat-completions-core.ts:1180-1199），`: keep-alive` 心跳注释行会令整流 PROTOCOL 失败；delta 键闭集遇新字段（如 `annotations`）即终止（:1405-1409）；缺 `[DONE]` 判失败（:1505-1508）。Anthropic 侧 `message_delta.usage` 要求 exact `["output_tokens"]`（anthropic.ts:1833）、content_block 只认 `text|tool_use`（thinking 块 hard-fail）、消息序列强制首尾均为 user（assistant prefill 不可表达）。
- 影响：上游协议一加字段就在**已收完全部正文之后**整单失败——最坏的可观测失败模式（钱花了、结果丢了）。这与 X-02 的 `source_event_unknown` 原则（不静默丢弃但也不整流炸掉）相悖。

### S3.【高】Plan 图 32 节点 / 64 边硬限且无 override
- 证据：[plan-graph-size.ts:27-28](../../packages/sdk/src/taskboard/domain/plan-graph-size.ts#L27-L28)；`PLAN_TOO_LARGE` 无 host 配置通道。
- 影响：多步迁移/大规模重构的规划直接不可表达；32 节点扇出图很容易触到 64 边上限。对比：`hostLimits.maxListLength` 已有 host 可配先例，此处却钉死。

### S4.【中】mode 闭集跨 Item 不一致
- ITEM-07 StartInput 接受 `plan|build|ask|debug`，TaskBoard P0 只认 `plan|build`（execution-mode.ts；ITEM-09 contract.md:498 未知字面一律 `MODE_UNAVAILABLE`），continue override 只放行 plan→build（ITEM-07 contract.md:1023）。
- 影响：`mode:"ask"` 启动的 Run 拿不到任何 ModeProfile；build→plan 重规划被永久拒绝。同一概念在三个 Item 有三张不同的词表。

### S5.【中】D-08 no-shell 对编码 agent 的影响实质存在
- 证据：ITEM-13 contract.md:325-327 —— logical program ≤128B、argv≤64、单参≤4096B、总量 32KiB，"不得降级为 shell"；唯一出路是受控解释器切片（node/python3 固定指纹、禁 `-e/-c`、source ≤64KiB 经私有临时文件）。
- 影响：管道、循环、多步文件变换无法表达；真实编码工作流（grep|xargs、for 循环重命名）要么拆多次审批、要么不可表达。安全方向正确，但缺少"受控 shell profile"这类中间形态的规划位。

### S6.【中】fail-closed + deny-wins 叠加的开箱体验
- 证据：无命中规则即 default deny（policy-evaluator.ts:221-229），任何 deny 压倒一切 allow、排序不参与 winner 选择（policy-evaluator.ts:215-219，契约定死于 ITEM-12 contract.md:130）；path 匹配大小写敏感且要求预 NFC（target.ts:140）。
- 影响：一条粗粒度 user deny 即可让 managed 细粒度 allow 永远失效；macOS 大小写不敏感文件系统上 `Docs/a.md` 规则匹配不了 `docs/a.md` 目标 → 静默 default deny。方向安全，但对"开箱即用"是硬墙，且大小写问题是纯 bug 性质的过严。

### S7.【中】一组偏紧且分散的数值上限
- turns≤256（lifecycle.ts:506）、maxIterations≤256（budget.ts:32）、maxListLength 硬顶 64 且 host 不得调大（ITEM-07 contract.md:114）、prompt/steer 均 65536 字节、steer 队列 8 条（steer.ts:14-15）、wait targets dense 1..8 且禁 timeoutMs/afterCursors（wait-targets.ts:13-27）、subscribe limit/buffer 1..1000、数组统一 ≤128（character bindings / memory artifactRefs）、字符串 identity 统一 ≤256B（长 URL 与页面摘要直接被拒）。
- 影响：单独看各有理由；合起来意味着**长会话、大上下文、深 fan-out 场景全部需要 breaking change 才能放宽**。建议集中收进 host limits 配置并留升级通道。

### S8.【中】协议与迁移被主动冻结
- client protocol range 固定 `{1,0}..{1,0}`（ITEM-02 contract.md:248），升 minor 需修订 Contract+全部 adapter+fixture oracle；migration catalog 冻结为唯一一步 0→1，target≥2 稳定 `SCHEMA_PATH_UNAVAILABLE`（contract.md:643-655）。
- 影响：schema 迁移有引擎无路线；`dataCompatibilityVersion>1` 的 App 无法启动。provider routeKey 白名单仅两家（network-host.ts:62-65），新增 OpenAI 系 provider 必须改核心代码（dialect 其实已参数化，白名单却钉死二元组）。

### S9.【中】错误零信息量策略
- 证据：`message===code`、stack 强制 undefined、不回显任何 cause（runtime-error.ts:181-194；ITEM-27 contract.md:267）+ 各 domain 单一错误码折叠（见 [02-too-loose.md](./02-too-loose.md) L13）。
- 影响：安全上正确，排障上等于让消费者对着一串码猜。缺一个 Host 内部的受控诊断 ref 实际落地（shape 里有 `causeRef` 但多数路径不填）。

### S10.【低】其余值得记录的点
- rewind conflictPolicy 仅字面 `"fail"`，无 merge/force 分支；Skill finite DAG 一律禁环（含自环/补偿自指），迭代式工作流只能外置编排；fork 仅 `contextInheritance:"none"`（子代理永远从零开始）；delivery 九字面状态无 dispatching→queued 回退边（失败重发只能新建 envelope）；headless 接受 `catch_up_bounded` 却把 `maxRuns` 列 forbidden，bounded 语义悬空；Anthropic 同时给 temperature+topP 即拒（比 API 本身更紧）；请求体 1MiB 上限（长对话+多工具 schema 会撞）。

## B. 流程与治理过严（对功能吞吐的伤害）

### P1.【最高】1208 份微切片 WO 与"每信封字段一刀"
- 证据：ITEM-04 有 112 份 WO、ITEM-17 57 份、ITEM-29 37 份、ITEM-16 34 份；典型如 ITEM-16 用 001-SNAP/TIME/PARENT/COVER/SKIP/LINE 六刀逐字段验收同一个 snapshot 信封；ITEM-05 run 阶段产出 75 个 `run-product-function-prepared-attempt-*` 微步函数。AGENTS 规定的 800～1500 词区间只有 241/1210 份落在其中。
- 功能影响：单位功能价值的流程成本极高；更严重的是**集成债**——每个切片契约越冻越细，最后组装者（loop 编排、run 整页）要同时满足几十份已冻结契约的组合约束，这正是 05-007/05-008/08 整页长期 blocked 的结构性原因之一。

### P2.【高】roadmap 状态单元格已不可读
- roadmap.md 第 9 行是数千词的单表格单元格，用上百个 WO 后缀缩写追加式记账（"008-DOCK/MOOR/TWINE/CLEAT 已 done…"）。
- 影响："状态唯一 owner"在形式上成立、在实践中失效——没有任何人能从这份文件回答"现在主链路差哪几步"。状态应投影为机器可读清单 + 人类可读摘要两层。

### P3.【高】冻结锚漂移正在成批爆发
- 证据：wyj-verify 第一份 WO 复核发现 verifier 冻结 lockfile digest `a2922f…` vs 仓库实际 `96d437…`（HEAD 同样，已独立复核属实）；本轮全量测试 **44 个失败中 37 个集中在治理门测试**（bootstrap/api-report/package-integrity/reproducible-build/architecture/entrypoint-generation），同根因——冻结的字节级锚随仓库演化持续产生假阳性拒绝。
- 影响：门禁从"防篡改"退化为"常态红灯"，团队只能学会忽略它——这是安全机制最坏的失效方式。字节级 digest 只应锚定发布物，不应锚定活仓库的日常状态。

### P4.【中】串行人工对齐流程无法收敛
- docs/wyj-verify 规则：每次只对齐一份 WO、未经确认不进入下一份；已完成 9/1208 且全部是 ITEM-01 工具类 WO。
- 影响：按此节奏功能 WO 的业务确认遥遥无期。建议按 Item/能力簇批量确认，人工精力只花在安全语义与业务口径上。

### P5.【中】文档间漂移已出现
- docs/items/README.md 的完成计数与 roadmap 大面积不一致（ITEM-05 显示 0/15，roadmap 记录数十个 accepted）；AGENTS 的词数规范与现实脱钩。
- 影响：多文档宣称"唯一事实源"，实际需要交叉仲裁——新会话/新执行者的启动成本持续上升。

## 小结

产品侧的"严"大多是**有意的安全姿态**（fail-closed、default deny、no-shell、closed sets），方向不必推翻；真正的问题是三点：(1) 少数几处把"暂时没实现"固化成了"永不可达"（S1 工具调用 preflight、S3 无 override 的 Plan 上限）；(2) 上限缺乏统一的 host-config 逃生通道（S7/S8）；(3) 流程粒度和冻结锚的"严"已经反噬功能吞吐与门禁公信力（P1～P3）。分类建议见 [05-expansion.md](./05-expansion.md) §4。
