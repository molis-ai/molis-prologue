# 06 分域检查明细（附录）

> 六个域的深查明细。每节含：实现状态盘点、关键发现（含 [02](./02-too-loose.md)/[03](./03-too-strict.md)/[04](./04-negative-impacts.md) 未展开的次级条目）、域内拓展点。证据格式 `文件:行`，均相对仓库根。

---

## 一、存储与 Host 底座（ITEM-02 / 27 / 28 + crates）

**状态**：Tauri adapter/bridge（27 命令真 IPC，host/tauri/adapter.ts 1546 行）与 Rust prologue-storage（WAL+synchronous=FULL、AEAD、zeroize、fence/clock recheck 真事务）是真实逻辑；app-data 有 7 个真 application 服务；ITEM-28 仅 4 个 domain classifier，registry/driver/query/mutation 全 blocked；公开 facade 全缺。

**本域特有条目**：
- wire 层与契约不一致：commit 接受 8 MiB value vs 契约 0..1MiB（仅 JS kernel 强制 1MiB，atomic-store.ts:204）——Host 失去 defense-in-depth。
- 读路径不复核 valueDigest（lib.rs:1724-1735），完整性完全依赖 JS kernel 重编码兜底。
- 大 collection 遍历成本：list limit∈[1,200] 且禁止跨页自动扫描（contract.md:575-576），跨 collection 行直接丢弃——多 collection 大 owner 下枚举一个小 collection 需调用方手写 cursor 循环。
- cursor 重启即 `CURSOR_INVALID`（contract.md:576），长任务续扫需 durable snapshot cursor（缺失）。
- Mock/Real 鸿沟：kernel 内存版自加 4096 records/32 windows 上限，SQLite 无对应上限；FaultHost 不模拟进程 kill。
- 写路径性能税：commit 需 encode×2+byte 比较+decode+clone/freeze+re-encode+SHA256（contract.md:556），大值场景吞吐受限。
- 正面：owner 隔离扎实——attested_owner 将 appId+ownerSubjectId 绑定 handshake attestation（lib.rs:1206-1216）；SecureContent AAD 绑定完整；时间戳全程 ClockPort 数值型（本域无"字符串化"问题）。

**拓展点**：谓词下推/二级索引、变更 watch、retention TTL、at-rest 加密选项、ITEM-28 整层（最大空白）。

---

## 二、模型与会话（ITEM-03 / 04 / 33）

**状态**：两家 provider adapter 完整 wire 编码 + 增量 SSE 状态机（stateDigest 防篡改、UTF-8 边界、CRLF/LF 探测、严格 JSON tokenizer；openai 测试 24 案例 40 变异、anthropic 测试 1303 行）质量高；usage/cost bigint half-up 计算真实；session Operation/Attempt 状态机（operation-service.ts 4923 行）含幂等键/CAS settle/usage digest 复核。网络发送双侧 fail-closed；ModelFacade 不存在；prompt cache 解析后丢弃；retry/failover 只有分类无编排。

**本域特有条目**：
- Anthropic adapter 入口缺请求校验：prepare 直接 buildRequestBody（anthropic.ts:2027-2028），畸形输入以裸 TypeError 抛出再被归 `UNKNOWN/dispatchKnown:false`（:2281-2288）——同类错误在两家 adapter 得到不同错误码。
- canonical JSON 手工字符串拼装投影（anthropic.ts:120-140,1025-1081；model.ts:960-980），见 [04](./04-negative-impacts.md) N8。
- 超时仅有校验闭集（timeouts.ts 100ms~30min），无执行体；`retryEligible` 三码无消费者。
- credential 链路正面确认：JS 全程不见明文（credential-host-tauri.ts:162-206），SecureContent 化完整。

**拓展点**：多模态、cache 接线、thinking 归一、batch/非流式（请求体硬编码 `stream:true,n:1`，core:531-533）、provider 注册表化。

---

## 三、Agent 内核与规划（ITEM-07 / 08 / 09 / 11 / 36）

**状态**：start-agent 链路真实走到"持久化 committed resolution receipt + prepared Run + turn-1"为止（canonicalize 1704 行 → merge 2384 行 → freeze → resolve-start-input.ts:530-583）；此后无激活方。TaskBoard 仅 Goal 切片落盘；ContextPack 仅 5 个 domain 文件；测试全部为切片级 fake-store 单测，无端到端。

**本域特有条目**：
- mode 词表三张（StartInput 四值 / TaskBoard 两值 / override 单向 plan→build），见 [03](./03-too-strict.md) S4。
- steer 队列 8 条且 prompt/steer 均 64KiB（steer.ts:14-15）；subscribe limit/buffer 1..1000（subscribe-window.ts:10-11）。
- expiresAt 用 regex+`Date.parse` 往返等值校验（start-input.ts:776-777、resolution-merge.ts:1018-1019）——全 src 无 Date.now()，确定性纪律贯彻彻底，但 wallTimeMs 预算与过期判定在 loop 缺席时无执行点。
- `@prologue/sdk/agent` subpath 已声明但 src 无入口文件（package.json:11-13 vs src 实况）。
- ITEM-36 为纯治理投影，无 SDK consumer，对运行时功能无影响。

**拓展点**：loop driver 可插拔（A7）、retry-boundary 多 turn 重试扩展点、compaction registry 化（A8）、事件流接 ITEM-24 观测回放。

---

## 四、安全策略与工具执行（ITEM-10 / 12 / 13 / 14 / 15 / 16）

**状态**：evaluatePolicy 是真实全序求值器并被 receipt service 消费（item-12 下 23 个测试文件）；Rust fence/lease/receipt 是真实状态机但均为进程私有 `Mutex<HashMap>`；root guard 真实防护 symlink/TOCTOU；tool broker 两阶段防指纹漂移真实，但 confirm 后无第三步；builtin 工具仅 read-file/search-files 只读两项；checkpoint 不能捕获真实文件（001-K 注入 bytes 且模块不挂进 lib.rs）；hooks runner 缺失。

**本域特有条目**：
- 审批 respond 无时钟级过期（详见 [02](./02-too-loose.md) L2）；pending response 的 allow/deny/later 为单次语义，无"always allow"记忆位。
- hard-deny corpus 仅词表登记（hard-deny.ts:317-331 有 contentDigest 锚点），物理检测归 ACT-006-B 未实现。
- 命令边界具体数值：logical program ≤128B、argv≤64、单参 ≤4096B、总量 32KiB（ITEM-13 contract.md:325-327）。
- 测试断言产品源码不含 `sandbox-exec`（tests/item_16_checkpoint_snapshot.rs:411）——P0 明确无 OS 隔离代码。
- "今天能执行 ls 或写文件吗？都不能，只能安全地读"——完整证据链见 [01](./01-implementation-status.md) §2。

**拓展点**：规则热更新（rule snapshot revision+fingerprint 地基已备）、per-project 信任持久化（RuleSource project/user 排序已在 decision.ts:39-44）、审计导出（receipt digest 齐备缺导出器）、并行调度与结果截断策略（schedule/completion-order/sibling-cancel domain 已验收无消费者）。

---

## 五、五域与能力包扩展（ITEM-18 / 19 / 20 / 21 / 22 / 23 / 34 / 35）

**状态**：character 与 memory CRUD 真实落盘（AtomicStore CAS + REVISION_CONFLICT 映射）；其余四域纯 domain 校验。逐域文件比：character application 7/domain 20；memory 4/24；skill 0/43；mcp 0/10；plugin 0/6；artifact 0/10；scenario-pack 0/3。

**本域特有条目**：
- memory list 连 `scope/states` 过滤键都在 FORBIDDEN 拒收（list-memory.ts:27-45），`MEMORY_SCOPE_DENIED` 仅作跨 owner 防御——contract 设计的 query 排序/receipt/search AsyncIterable（ITEM-19 contract.md:41,46,250）零实现。
- skill 渐进披露三阶段零实现：plan 规划的 skill-index-service/skill-resource-read 目录不存在；未提交新文件 register-pack-blob.ts 是 body 外置第一步（方向正确仍无 persist）。
- MCP connection-transition 只是 9 条边的 Set（connection-transition.ts:24-34）。
- tags ≤64 且重复合法（tags.ts:86-92）——重复 tag 会污染未来 fingerprint 与检索计数。
- 时间戳全字符串化的域内后果：排序退化字典序、artifact mutation intent 过期只能字符串比较（mutation-intent-expiry.ts）。

**拓展点**：向量检索、SKILL.md 兼容、MCP OAuth transport、artifact 版本树、character 记忆连续性、scenario codec。

---

## 六、编排、交付与外围消费面（ITEM-17 / 24 / 25 / 29 / 30 / 31 / 26）

**状态**：本域所有 Item 采用"纯 Domain 校验切片"交付——ITEM-17/29/31/25/30 src 下只有 domain 一层；唯一有完整三层的是 observability（canonical 事件路由/redaction/error catalog/memory audit sink 3608 行，但只落 memory adapter，无 OTel/journal/health）。examples 与 compat 见下。

**本域特有条目**：
- delivery TTL/hop 纸面语义（详见 [02](./02-too-loose.md) L4）；九字面状态机 rejected/responded 死端。
- wait targets dense 1..8、timeoutMs/afterCursors forbidden（wait-targets.ts:13-27）——连"带超时的等待"都无法表达，而 BEH-ITEM-17-019 本身要求 per-target afterCursor 与 timeoutMs=0 语义（设计自我矛盾）。
- headless 接受 `catch_up_bounded` 却把 maxRuns 列 forbidden（missed-run-policy.ts:14），bounded 悬空。
- ui-control 各文本字段统一 ≤256B：长 URL 与真实页面摘要直接被拒；untrusted 常量 true 但无消费点。
- **examples 实况**：clean-consumer 24 行 compile-only 冒烟，全部 import type + `void PACKAGE_NAME`；依赖 file:./vendor/prologue-sdk.tgz 但 vendor 不存在、无 scripts——即便打包成功，其引用的 21 个 subpath memberCount=0，"干净消费"证明的只是空面。
- **adeptify-compat 实况**：src 783 行 = 2 个清单 validator；package.json 无 main/exports/scripts，作为包不可导入。仅为迁移盘点账本（符合 D-01 方向，但 MIG 目前的可用度为零）。
- wyj-verify 近况：第一份 WO 对齐即发现 P1 lockfile 冻结锚漂移（已独立复核属实）。

**拓展点**：WorkerQueuePort 跨进程落地、DestinationPort webhook/push、OTel exporter、health check。

---

## 附：本次检查方法与覆盖说明

- 输入：roadmap v0.34、AGENTS.md、requirements/architecture 关键节、36 个 Item 中 20 个的 contract/behavior/README、六组源码目录精读（约 60 个核心文件）、crates 抽样、api-report、examples/compat、wyj-verify、全量 vitest 两次运行。
- 高严重度论断均经第二人抽查复核（execute 恒拒桩、preflight 工具禁用、pending 无过期判定、plan 32/64、memory FORBIDDEN 键、lockfile 漂移共 6 项，全部属实）。
- 局限：ITEM-01/06/24/30 的 WO 级文档只抽样；Rust crates 未逐行审读；未做动态 fuzz/性能压测；测试失败清单基于两次取样，波动项以第二次为准。
