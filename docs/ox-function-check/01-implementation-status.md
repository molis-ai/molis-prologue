# 01 实现状态盘点（已实现 / 部分实现 / 未实现）

> 检查日期：2026-08-22。检查基线：`main` 分支当前 HEAD（含未提交的 ITEM-20 `register-pack-blob` 切片）。本目录全部报告均为只读检查产物，未修改任何生产代码、测试或既有文档。

## 1. 全局量化画像

| 维度 | 数值 | 来源 |
|---|---|---|
| Item / Work Order 总数 | 36 Items / **1208** 份 `WO-*.md` | `docs/items/`、`docs/items/ITEM-*/work-orders/` |
| TypeScript 源码体量 | 约 24.9 万行（`packages/sdk/src`） | `wc -l` 汇总 |
| 测试规模 | 784 个测试文件 / 9151 个用例；本轮全量运行两次，**13 个文件 44 个用例失败**（第二次运行；首次为 12 文件 36 用例，说明存在波动） | vitest 全量运行 |
| 提交节奏 | 1235 commits，集中在 2026-08-07～08-22（单日最高 300） | git log |
| 分层文件分布 | domain 427 / application 256 / ports 44 / admin 18 / adapters 10 / public 5 | 目录统计 |
| **公开 API 面** | 根入口仅 `PACKAGE_NAME`、`SDK_VERSION` 两个成员；21 个 subpath 入口全部 `state:"unavailable"`、`memberCount:0` | [api-report/@prologue-sdk.api.md](../../api-report/@prologue-sdk.api.md) |

分层比例本身就是最重要的状态结论：domain 校验器数量约为真实 adapter 的 40 倍，public 出口只有 5 个文件。**代码量巨大，可被消费者调用的面几乎为零。**

## 2. 端到端能力现状（回答"今天能干什么"）

| 问题 | 回答 | 关键证据 |
|---|---|---|
| 给 key 能发出一条 chat completion 吗？ | **不能。** JS 侧网络宿主端口 `execute` 是恒拒桩；Rust 侧按 roadmap 012-T/U/V 收窄为 decode→assert→`MODEL_NETWORK_SEND_CLOSED`、"0 request byte" | [network-host.ts:256](../../packages/sdk/src/model/ports/network-host.ts#L256)、ITEM-03 README 状态节 |
| 能安全执行一条命令吗？ | **不能。** TS 无 spawn 路径；Host 42 条命令无 exec/dispatch-process；命令执行属 13-006/007（blocked） | ITEM-13 README 状态表 |
| 能写一个文件吗？ | **不能。** mutation queue/commit 在 13-004（blocked）；checkpoint 只能注入 bytes 不读盘 | WO-ITEM-16-001-K §边界 |
| 能读文件吗？ | **能（唯一打通的危险操作）。** read-file → Host `file_read_text_v1` → root_guard no-follow + receipt TTL 复验，仅 macOS、仅 authorized-root 内 | [root_guard.rs](../../crates/prologue-host-tauri/src/root_guard.rs) |
| Agent loop 能跑一轮对话吗？ | **不能。** start-agent 终点是"永不激活的 prepared Run"；`activate-turn` 等 turn 命令只有 domain reducer、无任何调用方；Runtime 公共接口无 agent facade | [runtime-contract.ts:13-19](../../packages/sdk/src/composition/runtime-contract.ts#L13-L19) |
| 五域 CRUD 可落盘吗？ | character / memory 两域真实接线 AtomicStore CAS（kernel 本身是内存 Map，接 Tauri 才是真 SQLite）；skill/mcp/plugin/artifact/scenario-pack 仅 domain 校验 | [persist-character.ts:268-336](../../packages/sdk/src/character/application/persist-character.ts#L268-L336) |
| examples / compat 可用吗？ | clean-consumer 为 24 行 compile-only 冒烟且 vendor 包不存在；adeptify-compat 仅 783 行清单校验器、不可导入 | [examples/clean-consumer/src/index.ts](../../examples/clean-consumer/src/index.ts) |

一句话总结：**这是一个"防得很严但还没有门"的 SDK——安全内核、账本、状态机、信封校验质量高且一致，但 authorize→dispatch→reconcile 的最后一厘米（网络发送、进程执行、文件写入、loop 激活）全部 fail-closed 或 blocked，对外功能价值当前≈0。**

## 3. 分域状态矩阵

图例：● 真实逻辑 ◐ 信封/纯校验为主 ○ 只有文档

| 域 | 真实逻辑（●） | 信封/校验（◐） | 缺失（○） | 定性 |
|---|---|---|---|---|
| ITEM-02 存储/Host | Tauri 27 命令真 IPC；Rust prologue-storage（WAL+synchronous=FULL+AEAD+zeroize）；owner 隔离/SecureContent AAD | host manifest、identity 类型层 | 公开 facade；跨进程 lease conformance（02-011 blocked） | 底座厚实，出口未开 |
| ITEM-03 模型 | 两家 provider adapter 完整 wire 编码 + SSE 增量状态机；usage/cost bigint 计算；credential SecureContent 化 | dispatch-prepare 半边族 | **网络发送双侧 fail-closed**；ModelFacade/call 导出；retry/failover 编排；prompt cache | 管线建成、最后一厘米封死 |
| ITEM-04 会话 | Operation/Attempt 状态机、幂等键、CAS settle、usage digest 复核（operation-service 4923 行） | directory cursor 族 | 事件 sequence/cursor 消费端 | 账本真实 |
| ITEM-05 Product Function | prepare 阶段编排器已组装（begin→freeze→write→resolve）；prompt-* 编排 | run 阶段 75 个 prepared-attempt 微步函数各自可用 | run 整页编排闭合（05-007/008 blocked）；公开导出 | 半条管线 |
| ITEM-06 Admin | admin kernel mutation/freeze service（2600+ 行） | 十四类 registration 表 | 域 CRUD 强制门 | 中层真实 |
| ITEM-07 StartInput | canonicalize→merge→freeze→persist committed resolution 全链（start-input 1704 行 + merge 2384 行） | ref 存在性推迟到 freeze | continue 窄于契约（只收 user-input） | 真实但终点悬空 |
| ITEM-08 Agent loop | steer/budget/verification/event 各自的 persist 层 | turn 状态机 reducer | **loop 本体整页 blocked**；激活、调度、事件流消费全缺 | 孤岛群 |
| ITEM-09 TaskBoard | Goal persist/get（AtomicStore） | Board/Node 命令闭集 Domain 族 | Board 持久化、ingest、mode resolver、Exit Plan、goal verification 整页 blocked | 只有 Goal 落盘 |
| ITEM-10 HITL | Pending/Effect persist 层（AtomicStore CAS+幂等） | pending reducer（respond/revoke/expiry） | controller 为 Mock；**respond 不做时钟级过期判定** | 账本真实、执行缺位 |
| ITEM-12 Policy | evaluatePolicy 全序求值（hard>deny>ask>allow→default deny）；receipt TS+Rust 双侧 TTL | rule/snapshot 词表 | permission snapshot 聚合（WO-009 上游）；OS sandbox | 求值器真实 |
| ITEM-13 Root/Command | root guard（Rust no-follow、TOCTOU 用例）；neutral parser | FIFO 表 | 文件写/commit、进程执行整页 blocked | 读路径真实 |
| ITEM-14 Tool | registry/catalog/attachment（进程内） | broker 两阶段簿记（内存 Map） | **confirm 后无第三步**；builtin 仅 read-file/search-files 两个只读项 | 有登记无执行 |
| ITEM-15 Hooks | — | HookDefinition/Snapshot/Receipt 校验 | runner/bus 整页 blocked | 纯词表 |
| ITEM-16 Checkpoint | rewind proposal/traces domain | snapshot 信封族 | disk capture（001-K 注入 bytes）；Host apply | 不能捕获真实文件 |
| ITEM-17 Subagent | — | 37 个 validator（spawn/fork/wait/lease/intervene/result 全链约 3900 行） | 运行时编排、worker queue、wait I/O | 纯校验 |
| ITEM-18 Character | CRUD/状态机/bindings CAS 落盘 | snapshot 十三层信封 | executor resolution、live catalog Port | 五域中最实 |
| ITEM-19 Memory | CRUD/tombstone/list CAS 落盘 | content/tags/retention 信封 | query/search/injection/export/refine（strategy 四字面纯占位） | 只有 list |
| ITEM-20 Skill | DAG 环检测（真算法） | 43 个闭集信封 | register/discover/invoke 应用服务、渐进披露三阶段、资源声明校验 | 纯校验 |
| ITEM-21 MCP | — | transport/tool-snapshot 信封 | client 连接、OAuth、refreshTools | 纯校验 |
| ITEM-22 Plugin | — | 6 个信封 | loader/installer/lifecycle、secrets 聚合 | 纯校验 |
| ITEM-23 Artifact | — | 10 个信封 | CRUD/mutation/intake/harvest | 纯校验 |
| ITEM-24 Observability | canonical 事件路由/redaction/error catalog/memory audit sink（3608 行） | privacy 枚举 | OTel/journal/health/Eval/公开 listErrors | 域内最厚 |
| ITEM-25 Headless | — | 3 个枚举 classifier | cron/heartbeat/harness/notification | 纯词表 |
| ITEM-27 AppData | 7 个 application 服务（registry/record/secure-commit/batch/compatibility/portability/migration） | app-data/domain | runtime.appData 公开出出口；WO-008～011 blocked | 服务真实、出口缺失 |
| ITEM-28 DataSource | — | 4 个 classifier | registry/driver/query/mutation 全 blocked | 最大空白之一 |
| ITEM-29 Delivery | — | envelope/snapshot/receipt 15 层 + 15 边状态机 | dispatcher、transport、journal、hop/TTL 比较 | 纸面语义 |
| ITEM-31 UI-control | — | 19 个校验文件 | Browser/Desktop adapter、Host | 纯校验 |
| ITEM-30 Compat | surface/target 清单闭包 validator | — | 迁移 shim（设计即如此，D-01） | 账本而已 |
| ITEM-33 Prompt cache | —（Anthropic 已解析 cache token 但解析后丢弃） | contract 冻结 | 八个 WO 全 blocked | 接入点最清晰的拓展 |
| ITEM-34 Auto-refine | — | — | src 下无一文件 | design-only |
| ITEM-35 ScenarioPack | — | 6 个字面分类器 | digest/codec/store 明确 blocked | 占位 |

## 4. 流程与文档状态

| 事实 | 证据 | 含义 |
|---|---|---|
| roadmap v0.34 第 9 行是一个包含数千词的单表格单元格，追加式记录上百个 WO 后缀缩写 | [roadmap.md:9](../items/ITEM-01-repository-governance/roadmap.md#L9) | 状态事实源本身已不可读，"唯一 owner"在形式上成立、在实践中失效 |
| `docs/items/README.md` 的"已完成逐任务设计"计数与 roadmap 大面积不一致（如 ITEM-05 显示 0/15，roadmap 记录数十个 accepted） | [docs/items/README.md](../items/README.md) | 文档间漂移已经开始 |
| AGENTS 规定普通 WO 约 800～1500 词；实测 1210 份中仅 241 份落在区间、77 份超 2000 词（最大 7597 词），大量微 WO 低于区间 | `wc -w` 统计 | 粒度规范与实际脱钩 |
| 人工对齐记录 `docs/wyj-verify`：串行逐份确认，已完成 9 份（全部是 ITEM-01 工具类），第一份就发现 P1 真实阻塞——verifier 冻结的 lockfile digest（`a2922f…`）与仓库实际（`96d437…`，HEAD 同样）不一致，干净 checkout 自拒 `BUILD_INPUT_INVALID` | [wyj-verify/README.md:74-81](../wyj-verify/README.md) 、`shasum -a 256 pnpm-lock.yaml` 复核属实 | 按 1208 份 × 串行确认节奏，该流程无法收敛；同时证明"冻结摘要式治理"会随仓库演化持续产生假阳性拒绝 |
| 测试风格以 JSON fixture oracle 对拍 + **读源码文本断言 forbidden 键**为主（如 test/item-29/p0/envelope-ttl.test.ts 直接字符串匹配源码），无端到端链路测试 | 抽样多个 item 测试目录 | 高脆弱性元测试；重构改注释即可红，而真实集成断裂不会被发现 |
| 当前 HEAD 全量测试 13 文件 44 用例失败，其中 **37 个集中在治理门测试**（`test/governance/` 下 bootstrap 7、api-report 7、package-integrity 9、reproducible-build 9、architecture 3、entrypoint-generation 2），与 wyj-verify 发现的 lockfile 冻结锚漂移同根因；另有 item-02 fault-host ×2、item-03 `model-input-declaration.test.ts` 整文件加载失败（0 test）、item-04 ×2、item-12 policy-receipt ×1 | vitest 全量运行（两次取样） | 治理层在主干上成批变红且未阻断提交；"冻结摘要式门禁"正在把仓库自身状态判为非法 |

## 5. 与计划的对照结论

1. **计划侧覆盖极广**：303 个需求 ID、123-ID frozen Core Profile、D-01～D-24 决策、六域五层架构均已成文且内部引用一致性好。
2. **实现侧严重偏科**：M2/M3 纵切的"账本半边"（Operation/Pending/Receipt/resolution）推进深，"效果半边"（send/exec/write/activate）为零；这与 roadmap 中大量整页 `不得标 ready` 一致。
3. **风险不在设计而在吞吐结构**：1208 份 WO 的微切片粒度 + 串行人工对齐 + 每切片独立 fixture oracle，使单位功能价值的流程成本远高于业界同规模项目；详见 [03-too-strict.md](./03-too-strict.md) 流程部分。
