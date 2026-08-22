# 04 实现方式对功能的负面影响

> 本文档回答：**实现选择本身**在哪里伤害了功能——不是"没做完"，而是"做的方式"使功能变弱、变慢、变得不可诊断或不可演进。按影响排序。

## N1.【致命】最后一厘米缺失，使已建成的管线整体空转
- 事实：模型域的 resolution→freeze→preflight→wire 编码→三组 digest→durable claimed/ambiguous ledger 全部就绪（含高质量 SSE 状态机），但 `execute` 双侧 fail-closed（[network-host.ts:256](../../packages/sdk/src/model/ports/network-host.ts#L256)、Rust `MODEL_NETWORK_SEND_CLOSED`）；工具 broker 的 prepare→confirm 两阶段真实存在且防 TOCTOU，confirm 后什么也不调；文件读是唯一打通的危险操作。
- 影响：这不是安全设计的代价，而是**排期结构的产物**——所有中间层在真实流量下从未被验证过（SSE 解析器没有发过一个真实请求）。一旦放开 execute，预期会暴露一批只在真网上出现的缺陷。建议把"最小 live send 纵切"（单 provider、单模型、无工具）提为最高优先级，让已建成的管线尽早接受真实检验。

## N2.【高】Agent loop 缺位使其余切片成为"只写孤岛"
- 事实：`activate-turn`/`mark-model-dispatched` 等 turn 命令只有 domain reducer、全 src 无调用方（lifecycle.ts:526,743）；Runtime 公共接口只有 identity/state/hostCapabilities/shutdown（runtime-contract.ts:13-19）。steer 入队后无消费者、budget 的 "no reservation no dispatch" 无执行者、事件 projection 无 sequence/cursor 消费端、ContextPack 只有纯 reducer 无 builder/TokenizerPort 实现。
- 影响：这些切片单独测试全绿，但互不闭环；loop 落地时要一次性接通五条悬空管线，集成风险集中后置。

## N3.【高】公开 API 面为零，消费者契约无法被现实检验
- 事实：api-report 显示 21 个 subpath 全部 `unavailable`、根入口仅 2 个版本常量；src/index.ts 不存在；examples/clean-consumer 是 import-type 冒烟且 vendor 包不存在。
- 影响：303 个需求 ID 中大量"P0 contract 已明确"的能力，实际上从未被任何外部消费者调用过。API 设计质量只能靠内部评审维持——而 API 可用性缺陷（参数顺序、异步形态、错误呈现）恰恰只有真实消费才会暴露。

## N4.【高】时间戳字符串化：确定性换走了可用性
- 事实：domain 层 `createdAt/expiresAt/deadlineAt` 一律钉 identity UTF-8 1..256、"不解 Date"（如 memory snapshot-time.ts:14、character snapshot-time.ts:16、artifact mutation-intent-expiry、delivery envelope-ttl）。格式无归一约束（非 RFC3339 也合法）、排序退化为字典序、TTL 只能字符串比较、无法做过期计算。
- 影响：(a) 与 [02-too-loose.md](./02-too-loose.md) L2/L4 直接因果相关——过期判定无处落地；(b) 跨域快照的时间字段无法互相比较；(c) ClockPort 的 wallTimeMs/monotonicMs 设计本来很好（architecture.md §5.5），但 wire 层字符串化把它架空了。建议：domain 保持 opaque 没问题，但应冻结一种 canonical 时间编码（如 RFC3339 UTC 毫秒）并要求 application 层校验，否则每个消费点都要自带解析器。

## N5.【中高】微切片组装债
- 事实：ITEM-05 run 阶段 75 个微步函数 + prompt-* 编排各自通过千行级 fixture 测试，但 run 整页编排（05-007/05-008）blocked；ITEM-16 用六刀验收同一个 snapshot 信封；每切片一个 JSON oracle + 读源码文本断言 forbidden 键的元测试。
- 影响：(a) 组合正确性无人验证——两个各自身绿的切片对同一字段的语义冲突（如 mode 词表三张）只能在集成时发现；(b) "改注释即红"的文本断言测试训练团队忽略红灯（本轮治理测试 37 连败即例证）；(c) 契约冻结越细，未来重构的组合约束越多，迭代速度持续下降。

## N6.【中】Mock 与真实的静默鸿沟
- 证据：JS kernel 自加契约外上限（4096 records / 32 open windows / 4096 streams / 64MiB journal，atomic-store.ts:204-208、journal-store.ts:19-22），真实 SQLite 无对应上限；tool broker 簿记与 Rust fence/lease/receipt 均为进程内 `Mutex<HashMap>`，重启清空；FaultHost 只模拟 call-boundary loss 不模拟进程 kill；跨进程 lease 互斥 conformance（02-011）blocked。
- 影响："测试通过"与"durable 承诺成立"之间有系统性缝隙——最核心的可恢复性声明目前只在单进程内存里被证明过。

## N7.【中】错误呈现策略伤害可诊断性
- 事实：`message===code`、stack 强制 undefined（runtime-error.ts:181-194）；domain 层普遍折叠为单一码（SKILL_INVALID_MANIFEST 等）；adapter classify 把一切未知异常归 `UNKNOWN/dispatchKnown:false`（openai-chat-completions-core.ts:1605-1617）。
- 影响：开发期排障成本极高（尤其单人仓库）；provider 侧故障与调用方输入错误不可区分，恢复策略失真。建议保留公共面零信息的同时，为 Host 内部日志提供结构化 detail 通道（shape 里 `causeRef`/`safeContext` 多数路径未填实）。

## N8.【中】canonical JSON 手工拼装的脆弱面
- 证据：stateProjection/PROTOCOL_CONFIG_PROJECTION（anthropic.ts:120-140,1025-1081）与 model 快照投影（model.ts:960-980）依赖 `String(ms)`/`JSON.stringify` 手工拼装作为防篡改指纹输入。
- 影响：任一字段类型门失效即静默改变 stateDigest 语义。目前各入口有 isSafeInteger 门，属脆弱面而非现行 bug；已有 kernel canonical-json 实现可复用，宜收敛到单一实现。

## N9.【低】文档与状态系统自身的维护成本反噬开发
- roadmap 单元格记账、items README 计数漂移、1208 份 WO 的前置 DAG 维护——这些流程工件本身消耗的吞吐已可与代码相当；wyj-verify 串行确认进一步放大。详见 [03-too-strict.md](./03-too-strict.md) B 节。

## 总体判断

实现质量本身不差——求值器、SSE 状态机、root guard、Rust 存储四件套都是认真写的代码。负面的根源高度集中在**一个结构性选择**上：把"可证明的安全"置于"可达的功能"之前，并用微切片 + 冻结锚来保证前者。这个选择在 M0～M2 阶段是对的；进入 M3 之后，它的边际成本已经超过边际收益，需要的是**打通最小纵切让真实流量进来**，而不是继续加厚信封层。
