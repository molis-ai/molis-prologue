# Prologue 开发路线图

本文件是里程碑、Item 依赖与开发状态的唯一来源。Git、测试和 CI 记录实现结果，不另建派发或证据系统。

| 字段 | 内容 |
|---|---|
| 版本 | v0.34 |
| 日期 | 2026-08-16 |
| 当前阶段 | M2/M3 主链路推进。已停止继续拆 `WO-ITEM-05-007` 单函数微 WO。已验收 `007-ORCH`～`007-PIPE`、`004-AC`～`004-AH`、`008-BEGIN`、`008-FENCE`、`008-PROMPT`、`007-K`、`008-WRITE`、`008-RECOVER`、`009-D`、`008-PARSE`、`008-ENCODE`、`008-BUILD`、`008-ASSEMBLE`、`008-RESOLVE`、`008-RECEIPT`、`008-FACT`、`008-PACKAGE`、`008-POLICY`、`008-PREFLIGHT`、`008-HANDLE`、`010-D`、`008-ATTEMPT` 与 `008-READY`。`012-A`、`008-PREP`、`008-PRIME`、`004-AJ`、`008-STAMP`、`008-SIGHT`、`008-LOCK`、`012-B`、`008-HOOK`、`008-TIE`、`008-QUIT`、`008-STOP`、`008-FAIL` 与 `008-HALT` 已 `done/accepted`。`012-C`、`008-ROUTE`、`004-AK`、`008-SEAT`、`008-VIEW`、`008-HOLD`、`008-PIN`、`008-TACK`、`008-DROP`、`008-SLIP`、`012-D`、`008-AUTH`、`004-AL`、`008-CLAMP`、`008-LOOK`、`008-GRIP`、`008-SNAP`、`008-SLIDE`、`008-PEG`、`008-RIVET`、`008-CRACK`、`008-SPLIT`、`012-E`、`008-BAND`、`004-AM`、`008-WRAP`、`008-FACE`、`008-FOLD`、`008-TEAR`、`008-RIP`、`008-HEM`、`008-SEAM`、`008-FRAY`、`008-SNAG` 与 `004-AN` 已 `done/accepted`。`008-CITE`、`008-PEEK`、`008-NOTE`、`008-SCAN`、`008-CAST`、`008-LACE`、`008-STITCH`、`008-REND`、`008-YANK`、`012-F`、`008-BIND`、`008-KNOT`、`008-SLASH`、`008-LOOSE` 与 `012-H` 已 `done/accepted`。`012-F` 已关闭 `BLOCK-03-012-05` Contract 半边。`012-H` 已关闭 `BLOCK-03-012-01` Contract prepare 半边：两阶段 Port 替换一阶段 `dispatch()`，`execute` 不可达。`008-DOCK`、`008-MOOR`、`008-TWINE` 与 `008-CLEAT` 已 `done/accepted`。JS 侧两阶段 prepare 失败/取消孪生已收口。`02-018` 已 `done/accepted`：Host model-network 命令登记，不发网。`BLOCK-03-012-03` 登记半边已关。`03-010-F` 已 `done/accepted`：010-E 后再 012-H，`execute` 不可达。`BLOCK-03-010-07` prepare 消费半边已关。`05-008-SPLICE` 已 `done/accepted`：CONFIRM 后再注入整把 010-F，`execute` 不可达。`BLOCK-05-008-05` 官方两阶段 prepare 消费半边已关。`03-010-G` 已 `done/accepted`：010-D 后再整把 010-F，`execute` 不可达。010 `runPreparedAttempt` prepare 收口半边已关。`05-008-FUSE` 已 `done/accepted`：CONFIRM 后再注入整把 010-G，`execute` 不可达。`BLOCK-05-008-05` 官方 010 Port 消费半边已关。`03-010-I` 已 `done/accepted`：010-G 后再外层 012-H，交出 `profile` 七键。官方 010 Port 的 012-E 闭集投影半边已关。字母跳过 `010-H`。`05-008-WELD` 已 `done/accepted`：CONFIRM 后再注入整把 010-I，交出 `profile` 七键。`BLOCK-05-008-05` 官方 010 Port 012-E 闭集消费半边已关。`05-008-SEIZE` 已 `done/accepted`：PEEK 后再注入整把 010-I，活七键和 digest 等于 durable。`BLOCK-05-008-05` 官方 010-I 与 durable 004-AN/004-AI 对账半边已关。`05-008-BELAY` 已 `done/accepted`：SEAL 后只 prepare 一次官方 010-I，再用它的 digest 和七键走已有 004-AI…004-AN。`BLOCK-05-008-05` 官方 010-I 作为 digest + profile 唯一写入源半边已关。`05-008-ATTEST` 已 `done/accepted`：BELAY 后再 PEEK，只凭 Operation ref 核验官方写入。`BLOCK-05-008-05` 官方 010-I 写入结果可只凭 Operation ref 核验半边已关。`03-010-J` 已 `done/accepted`：只编译 existing-attempt execute-intent 闭集。execute-intent 编译半边已关。`05-008-ADMIT` 已 `done/accepted`：PEEK 后再注入 010-J compile。官方 execute-intent 编译消费半边已关。`05-008-APPLY` 已 `done/accepted`：ATTEST 后再 ADMIT，SEAL 一次 persist 交出 `phase=execute`。官方写入与 execute-intent 编译一次 persist 收口半边已关。`03-010-K` 已 `done/accepted`：010-C 后再 010-J，绑定 timeout 三界与 Attempt 身份。execute-intent 绑定 timeout 三界与 existing-attempt 身份半边已关。`04-004-AP` 已 `done/accepted`：010-K 五键写成 durable `run.executeIntent`。execute-intent 五键可 durable 半边已关。不改 run.stage。不 mark-dispatched。字母跳过 `004-AO`。`05-008-BOUND` 已 `done/accepted`：APPLY 后再 004-AP，SEAL 一次 persist 写出 `run.executeIntent`。execute-intent 五键可由 SEAL 一次 persist 写成 durable 半边已关。`05-008-READ` 已 `done/accepted`：只凭 Operation ref 核验 durable `run.executeIntent`。execute-intent 五键可只凭 Operation ref 核验半边已关。Host execute / 三态仍依赖 012-03/04/08。Host execute 仍依赖 012-01/03/04。`WO-ITEM-05-007` / `05-008` / `04-011` 整页仍 `incomplete/blocked`，不得标 ready。08-004 / 08-005 整页 / 08-006 整页 / 08-007 整页 / 08-009 整页 / 08-010 整页 / 11-001 整页 / 14-004 整页 / 14-007 整页 / 14-008 整页 / 15-001 整页 / 16-001 整页 / 21-001-A / 21-001-B / 29-001 整页 / 13-004 / 10-002 / 12-005 / 24-009 / 27-008 / 27-009 / 25-001 整页 / 25-005 整页 / 18-001 整页 / 19-001 整页 / 22-001-A 整页 / 23-001-A 整页 / 32-001 整页 / 31-001 整页 / 35-001 整页 / 03-010 整页 / 07-009 / 12-009 / 05-007 整页 **不得**标 ready。 |
| 开发顺序 | 按 Work Order 前置关系执行；前置相同且文件不冲突时可并行，不机械按 Item 编号串行 |
| 执行者 | 不绑定模型或 Agent 产品；任何 Runtime 只要遵守 WO 边界并通过测试即可执行 |
| 状态 owner | 本文件；其他文档只做入口或设计说明 |

## 1. 文档所有权

| 事实 | 唯一 owner |
|---|---|
| 产品范围、优先级、需求 ID | [`product/requirements.md`](../../product/requirements.md)；当前 §5 为 303 个唯一需求 ID（P0 208 / P1 84 / P2 11）；D-24 的 Marketing Research Integration Profile 只组合现有能力，不新增 ID |
| Runtime 1.0 exact Core Profile | [`core-release-profile.yaml`](./core-release-profile.yaml)；D-15/D-22 已确认，当前 123-ID profile 为 `frozen`；不得自行改变需求优先级 |
| 架构边界、调用链、不变量 | [`product/architecture.md`](../../product/architecture.md) |
| Item、依赖、里程碑、状态、阻塞和完成情况 | 本文件 |
| Item 交付方法 | `../ITEM-*/plan.md` |
| 对外/Port API 承诺 | `../ITEM-*/contract.md` |
| 正常/失败/恢复/并发/安全语义 | `../ITEM-*/behavior.md` |
| 原子技术任务书 | `../ITEM-*/work-orders/WO-*.md`；完整展开功能、必要背景、架构、技术逻辑、Contract、边界与验收 |
| 文档结构约束 | `node scripts/check-docs.mjs`；验证目录、入口、必需章节、链接、36 Items、303 requirement counts、ITEM23→32 映射与 current governance 退役词；不复制产品事实 |
| 真实消费者与产品场景 | [`product/scenarios.md`](../../product/scenarios.md) |
| Nexus capability family/target/test mapping | [`nexus-capability-manifest.yaml`](../ITEM-30-adeptify-compat-migration/migration/nexus-capability-manifest.yaml) |
| Nexus 248 个 exact feature ID 的唯一 disposition | `../ITEM-30-adeptify-compat-migration/migration/nexus-feature-disposition.yaml`；layout epoch 后 current index SHA256 `684b0e763e34c66a633377585465f6e0e917e7a485a4650f822e89c0002ba9f3` |
| 来源事实与许可 | [`product/market-reference.md`](../../product/market-reference.md)、[`VENDOR.md`](../ITEM-30-adeptify-compat-migration/migration/VENDOR.md) |

状态允许值：`proposed | design | ready | implementing | contract_review | verifying | blocked | done | deferred`。

## 2. 里程碑

| 里程碑 | 开发者闭环 | 核心 Item | 状态 | 退出门 |
|---|---|---|---|---|
| M0 需求与关键决策冻结 | 能清楚回答做什么、不做什么、安全和发布承诺 | 全局 | `completed_design` | D-01～D-24 已确认并写回；303 functional IDs / P0 208 / P1 84 / P2 11 冻结；D-24 为组合现有能力的 Integration Profile，不扩范围计数 |
| M1 架构与可执行基线 | 能按 Item 找到 Contract、Behavior、Work Order、路径和验收命令 | 01/36 | `completed_design` | architecture/roadmap、36 个 Item 三文件、Markdown Work Order、Core/Full profiles、来源/许可清单、AGENTS 与直接文档审计同一 fixed point |
| M2 安全模型调用纵切 | 独立 App 安全保存凭据和产品数据，并得到可恢复 typed result | 02～06、24、27 基础 | `planned` | Host handshake、Credential、Model、Session/Operation/Resource、AppData、Function、Mock/clean consumer + `OBS-M2` 直接验证通过 |
| M3 安全 Agent 纵切 | 在授权根内读改文件/跑命令，审批、崩溃与对账语义成立 | 07、08、10、12～14、16 core | `planned` | 安全 evaluator、before-mutation checkpoint 整批 preflight 和 Host enforcement 先于写/命令；M3 只闭合 broker + 本纵切所需 system Tool 子集（含 ask/file/command/`invoke-skill` 薄 target），完整系统 Tool 集留 M5/M8；minimal-agent + `OBS-M3` 通过 |
| M4 规划与上下文控制 | Plan/Build、TaskBoard、rules/ignore/compaction 可恢复 | 09、11 | `planned` | Exit Plan 前零写；DAG snapshot；嵌套规则和压缩证据 + `OBS-M4` 通过；ITEM-15 Hook 是后续 staged integration，不是 M4 hard gate |
| M5 深度控制与编排 | Hook 可阻断、文件可 rewind、子 Agent 权限不扩大，Goal/wait/refinement/Heartbeat/跨 Session 控制面可恢复 | 08/09/15～17/24/25/29 | `planned` | steer 不重解析；wait 共用 canonical cursor；Goal verification 与 P0 same-Run verification；完整系统 Tool/Hook/Delivery/diagnostics 安全、恢复与 `OBS-M5` 通过 |
| M6 五域、扩展与数据端口 | Character/Memory/Skill/Tool/MCP/Plugin 可管理并可执行；App driver 可安全查询数据 | 18～22、28 | `planned` | Admin CRUD + 精确 ref + Mock parity + Agent 绑定 + DataSource conformance 通过 |
| M7 Artifact / ContextSource 闭环 | ResultResource/Source 可进入受控 Intake、检索/引用，并显式晋升/变更/回退 Artifact | 23/32 | `planned` | Artifact 与 ContextSource 各自单 writer；类型、索引、引用、mutation、Harvest、promotion 与权限边界通过 |
| M8 Runtime 1.0 Core RC | 安全内核 + 编码 Agent 内核 + `standard` Composable Core + P0 UI-control 可从 clean consumer 嵌入 | 01～17 core、24/25 slices、27、29/31 + Core Profile | `planned` | exact Core Profile 的 owner/CTR/BEH/WO/代码/必跑测试直接闭合；AC-1～4/6～11/14/18/19/24/27～29；包清洁、真实 Host 安全与 API Report 通过；不声称 full matrix |
| M9 Full Capability Matrix / Adeptify 完整替换 | 全部 P0 模块、四消费者和 Nexus capability mine 共同闭合 | 01～36 + 全部 P0 | `planned` | 208 个 P0 的当前代码与必跑测试通过；四消费者单调用链；Nexus 248 disposition 全闭合；无旧 owner/双写；compat 删除 Gate 通过 |
| V1.x | Headless、后台、advanced providers/agent/extension | 03/04/09/11/14/15/17/20/21/25 的 P1 | `deferred` | 另立 release gate |
| P2 | 云沙箱、多人 scope、远程 Catalog/market adapter、UI-control 远程执行位置等 ports | 22/26/31 consumer | `deferred` | 不进入 V1 可达执行路径；本地 browser/desktop UI-control 实现已前移 P0 ITEM-31 |

## 3. Item Registry

需求 ID 的详细原文以 `requirements.md` 为准。下表中的“覆盖”是 owner 映射，不复制需求内容。依赖列必须区分：`hard` 是该 Item 最早可实施 slice 的最小、必须无环前置；`staged` 是后续 Action/里程碑才消费的 exact Contract、consumer 或 release gate。真实派发顺序仍由 Work Order predecessor DAG 决定，不能把 `staged` 当全 Item hard dependency，也不能只按 Item 编号串行。

| Item | Outcome | 覆盖 | 起始 hard prerequisites / 分阶段 consumes-gates | 目标 | 状态 | 完成情况 |
|---|---|---|---|---|---|---|
| ITEM-01 repository-governance | 独立安装、测试和发布的单包多入口 SDK；工程守门、Composable Core 与 Quick App 基线 | G1～G8；N1～N6/N8～N10；R-06/R-10/R-11；O-03/O-04；KIT-01～KIT-06；DX-01～DX-03；TRC-01～TRC-03；相关 AC integration owner | hard: —；staged: 各 enabled module、Core/Full profile、consumer/package gates | M1/M2/M7/M8/M9 | `implementing` | accepted列表已推进至WO-011-A revision 1。`01-015-A` / `01-015-B` / `01-015-C` / `01-015-D` / `01-015-E` / `01-014-A` 已 `done/accepted`（015-E 冻 unavailable standard 九槽表）。014 / 015 整页仍 blocked，不得标 ready |
| ITEM-02 runtime-host-storage | App/owner 隔离、Host 握手、Clock、CAS、SecureContent 与稳定存储底座 | R-01～R-05；SEC-01/06；REL-01；R-09 P1 real multi-process conformance | hard: 01 | M2/V1.x | `implementing` | WO-009-A / 010 / 012～019 已 `done/accepted`。`02-018` 只关 `BLOCK-03-012-03` 登记半边。`02-019` 只关 `BLOCK-10-003-A-01` 登记半边。`02-020` 已 `done/accepted`（fence 产品 exact 16-file union，docs-only）。`02-021` 已 `done/accepted`：把 16 条领取权改委托给 `10-003-A-F`。`10-003-A-F` 已验收，当时 accepted topology 为 34/11。`12-005-D` 已验收 lease 产品接线，当时 accepted topology 为 38/12。`03-012-S` 已验收 JS command 产品接线，accepted topology 现为 **42/13**。`02-022` 已 `done/accepted`（docs-only：`http`/`rustls` crate 字面，产品由 `012-T` 领取）。`03-012-T` 已验收 fail-closed HTTP/TLS client（0 request byte；拓扑仍 42/13）。`02-023` 已验收 Host-internal `consume_use_token`。`02-024` 已验收 durable `claimed`。`012-U` 已验收 execute→claim→`SEND_CLOSED`。`02-025` 已验收 claimed→`dispatching_ambiguous` 同事务 consume。`012-V` 已验收八键 execute→promote→`SEND_CLOSED`。`012-W` 已验收 Host IP hard-deny 分类（不查 DNS、不发网）。`012-X` 已验收 Host-private P0 route profile 查表（不接线 execute、不发网）。`012-Y` 已验收 Host-private planted resolver（empty/denied/mixed fail-closed；不查 live DNS、不发网）。012.md §4.4 选定方案 1。`02-026` 已验收 ExactRef 单一 owner 纠偏。WO-011 仍 blocked，不得标 ready |
| ITEM-03 model-credential-usage | 多 Provider、opaque credential、流式调用、能力/费用与显式 failover | M-01～M-10/M-10b；U-01；ADM-07；SEC-01/SEC-04；REL-05 | hard: 02；联网依赖 12 | M2/V1.x | `implementing` | `WO-ITEM-03-001`～`009` / `009-D` / `010-A` / `010-B` / `010-C` / `010-D` / `010-E` / `010-F` / `012-A` / `012-B` 已 `done/accepted`。`010-G` 已 `done/accepted`。`010-I` 已 `done/accepted`。`010-J` 已 `done/accepted`。`010-K` 已 `done/accepted`。`012-C` / `012-D` / `012-E` / `012-F` / `012-H` / `012-I` / `012-J` / `012-K` / `012-L` / `012-M` / `012-N` / `012-O` / `012-P` / `012-Q` / `012-S` 已 `done/accepted`。`BLOCK-03-012-03` Host-private prepare 表半边已关。`BLOCK-03-012-01` Host-private cancel-prepared（revoke prepared 行）半边已关。`BLOCK-03-012-03` JS command 产品接线半边已由 `012-S` 关闭（accepted topology **42/13**）。`012-T` 已 `done/accepted`：crate + fail-closed client，合法六键 `MODEL_NETWORK_SEND_CLOSED`，0 request byte；`execute` 仍不可达外呼。`02-023` 已关 consume 产品半边。`02-024` 已关 durable `claimed` 原语。012.md 选定方案 1。`012-U` 已验收：七键 execute 写下 durable `claimed` 后仍 `SEND_CLOSED`。`02-025` 已关 consume+ambiguous 同事务。`012-V` 已验收八键 execute 写下 `dispatching_ambiguous` 后仍 `SEND_CLOSED`。`012-W` 已关 IP 分类半边。`012-X` 已关 Host 查表半边。`012-Y` 已关 planted resolver 半边。不得标 012 ready。`BLOCK-03-012-05` Contract 半边已关。`BLOCK-03-012-01` Contract prepare 半边已关。JS inspect 投影半边已关。JS cancel 投影半边已关。`networkRequestDigest` 公式半边已关。`guardDigest` 公式半边已关。`dispatchFingerprint` 公式半边已关。`preparationReceiptDigest` 公式半边已关。prepare 三 digest 收口半边已关。`BLOCK-03-012-03` 登记半边已由 `02-018` 关闭。`BLOCK-03-010-07` prepare 消费半边已关。execute-intent 编译半边已关。execute-intent 绑定 timeout 三界与 existing-attempt 身份半边已关。execute-intent 五键可 durable 半边已关。`013-B` 已验收 Usage identity + receiptDigest Domain。`013-C` 已验收 cost stored-record decimal Domain。`013-D` 已验收 Usage receipt persist/get Application。`013-E` 已验收 source → prepare → persist（无 settle）。`013-G` 已验收 Budget 只见 terminal refs Domain。`017-A` 已验收 Budget limit decimal Domain。`017-B` 已验收 Budget limits 四槽闭集 + `limitsStored` Domain。`017-C` 已验收 Budget 配置 stored envelope Domain。`017-D` 已验收 Budget accountingStored Domain。`004-AQ`～`004-AT` 已验收 settle 半边。013 整页 / 017 整页 / 010 整页 / 011 / 012 整页仍 blocked，不得标 ready |
| ITEM-04 session-operation-resource | Durable Session/Operation/Attempt/ResultResource/事件与 replay | S-01～S-10；SEC-05/SEC-06；REL-01～REL-03/REL-05/REL-06 | hard: 02 | M2 | `implementing` | WO-003～009 已 `done/accepted`。`004-AC`～`004-AN` 与 `007-K` 已 `done/accepted`。`004-AP` 已 `done/accepted`。`004-AQ` 已 `done/accepted` Domain usage settle binding。`004-AR` 已 `done/accepted` settleAttempt digest 接线。`004-AS` 已 `done/accepted` Attempt usageReceiptDigests。`004-AT` 已 `done/accepted` settle usage get 核对。`012-C` 已验收 Session purge-preview digest 公式。`012-D` 已验收 preview TTL / stale。`012-E` 已验收 directory operation 分桶 / 计数。`012-F` 已验收 lastActivity max。`012-G` 已验收 P0 filter 拒绝。`012-H` 已验收 sort 主字段。`012-I` 已验收 cursor logical 九键。`012-J` 已验收 P0 query 规范化。`012-L` 已验收 P0 entry 投影。`012-M` 已验收 P0 首页投影。`012-N` 已验收 cursor↔query sort 绑定。`012-O` 已验收 get-entry 绑定。`012-P` 已验收 cursor 窗口上界。`012-Q` 已验收 cursor 严格 after 比较。`012-R` 已验收 continuation page。`012-S` 已验收 cursor 窗口身份绑定。`012-T` 已验收 cursor last-tuple 锚点。`012-U` 已验收 page ref 去重。`012-V` 已验收 page 顺序校验。`012-W` 已验收 Source Port get-one。`012-X` 已验收 source→entry 投影。`012-Y` 已验收 getDirectoryEntry Application。`012-Z` 已验收 setArchiveState 委托。`012-AA` 已验收 get+archive factory。`012-AB` 已验收 owner / runtimeIdentity 绑定。`012-AC` 已验收 owner-bound get+archive factory。`012-AD` 已验收 list 首页 Application。`012-AE` 已验收 list continuation Application。`012-AF` 已验收 list pages kit。HMAC / Port.list 仍开。不得把 011 / 012-A / 012-B / 05-007 / 05-008 整页标 ready |
| ITEM-05 contract-product-function | App Contract 与 typed Product Function | F-01～F-04；KIT-02、DX-01/DX-02 consumer；F-04 Agent/Function shared Session/Resource conformance | hard: 03/04/06；staged: 08（F-04 Agent shared conformance） | M2/V1.x | `implementing` | WO-001～006及architecture corrections 001-A/002-A/006-A/006-B/006-C均已`done/accepted`。`007-ORCH`～`007-PIPE`、`008-BEGIN`、`008-FENCE`、`008-PROMPT`、`008-WRITE`、`008-RECOVER`、`008-PARSE`、`008-ENCODE`、`008-BUILD`、`008-ASSEMBLE`、`008-RESOLVE`、`008-RECEIPT`、`008-FACT`、`008-PACKAGE`、`008-POLICY`、`008-PREFLIGHT`、`008-HANDLE`、`010-D`、`008-ATTEMPT` 与 `008-READY` 已 `done/accepted`。`004-AH`、`008-RECORD`、`008-CONFIRM`、`008-SEAL`、`010-E`、`008-WIRE`、`004-AI`、`008-STORE`、`008-PROOF`、`008-CLOSE`、`012-A`、`008-PREP`、`008-PRIME`、`004-AJ`、`008-STAMP`、`008-SIGHT`、`008-LOCK`、`012-B`、`008-HOOK`、`008-TIE`、`008-QUIT`、`008-STOP`、`008-FAIL` 与 `008-HALT` 已 `done/accepted`。`012-C`、`008-ROUTE`、`004-AK`、`008-SEAT`、`008-VIEW`、`008-HOLD`、`008-PIN`、`008-TACK`、`008-DROP`、`008-SLIP`、`012-D`、`008-AUTH`、`004-AL`、`008-CLAMP`、`008-LOOK`、`008-GRIP`、`008-SNAP`、`008-SLIDE`、`008-PEG`、`008-RIVET`、`008-CRACK`、`008-SPLIT`、`012-E`、`008-BAND`、`004-AM`、`008-WRAP`、`008-FACE`、`008-FOLD`、`008-TEAR`、`008-RIP`、`008-HEM`、`008-SEAM`、`008-FRAY`、`008-SNAG` 与 `004-AN` 已 `done/accepted`。`008-CITE`、`008-PEEK`、`008-NOTE`、`008-SCAN`、`008-CAST`、`008-LACE`、`008-STITCH`、`008-REND`、`008-YANK`、`012-F`、`008-BIND`、`008-KNOT`、`008-SLASH`、`008-LOOSE` 与 `012-H` 已 `done/accepted`。`BLOCK-03-012-05` Contract 半边已关。`BLOCK-03-012-01` Contract prepare 半边已关。`008-DOCK`、`008-MOOR`、`008-TWINE` 与 `008-CLEAT` 已 `done/accepted`。JS 侧两阶段 prepare 失败/取消孪生已收口。`02-018` 已 `done/accepted`。`BLOCK-03-012-03` 登记半边已关。`03-010-F` 已 `done/accepted`。`BLOCK-03-010-07` prepare 消费半边已关。`05-008-SPLICE` 已 `done/accepted`。`BLOCK-05-008-05` 官方两阶段 prepare 消费半边已关。`03-010-G` 已 `done/accepted`。010 `runPreparedAttempt` prepare 收口半边已关。`05-008-FUSE` 已 `done/accepted`。`BLOCK-05-008-05` 官方 010 Port 消费半边已关。`03-010-I` 已 `done/accepted`。官方 010 Port 的 012-E 闭集投影半边已关。`05-008-WELD` 已 `done/accepted`。`BLOCK-05-008-05` 官方 010 Port 012-E 闭集消费半边已关。`05-008-SEIZE` 已 `done/accepted`。`BLOCK-05-008-05` 官方 010-I 与 durable 004-AN/004-AI 对账半边已关。`05-008-BELAY` 已 `done/accepted`。`BLOCK-05-008-05` 官方 010-I 作为 digest + profile 唯一写入源半边已关。`05-008-ATTEST` 已 `done/accepted`。`BLOCK-05-008-05` 官方 010-I 写入结果可只凭 Operation ref 核验半边已关。`03-010-J` 已 `done/accepted`。execute-intent 编译半边已关。`05-008-ADMIT` 已 `done/accepted`。官方 execute-intent 编译消费半边已关。`05-008-APPLY` 已 `done/accepted`。官方写入与 execute-intent 编译一次 persist 收口半边已关。`03-010-K` 已 `done/accepted`。execute-intent 绑定 timeout 三界与 existing-attempt 身份半边已关。`04-004-AP` 已 `done/accepted`。execute-intent 五键可 durable 半边已关。`05-008-BOUND` 已 `done/accepted`。`05-008-READ` 已 `done/accepted`。Host execute 仍开。WO-007 / 008 / 03-010 / 03-012 / 04-011 保持`incomplete/blocked`；不得把 007 / 008 / 010 / 011 / 012 整页标 ready |
| ITEM-06 admin-registry | 十四类 definition 资源统一 CRUD/CAS/owner/mock 管理合同；delivery/UI-control 为显式 N/A | ADM-01～ADM-10；GAP-01；SEC-14 | hard: 02；staged: 03/12/14/15/18～23/27/28/32 domain conformance rows | M2→M7 | `implementing` | WO-001～007及WO-002-A/002-B/003-A/006-A/006-B/007-A/008-A均已`done/accepted`。`WO-ITEM-06-004-A` / `004-B` / `005-A` 已 `done/accepted`。WO-008 / 010 仍 blocked；不得把 008 / 010 / 05-007 整页标 ready |
| ITEM-07 agent-start-input | Start/Continue 精确执行指定、Character/Runtime strategy/refinement 解析与冻结 receipt | §5.6.1；A-42 consumer；C-09 consumer；GAP-02；AC-14；SEC-15 | hard: 03/04/06/12；staged: 18（Character profile） | M3/M5 | `design` | `WO-ITEM-07-001`～`008` 已 `done/accepted`。`07-009-A`～`009-H` 已 `done/accepted`。`WO-ITEM-07-009` 整页仍 blocked。010 仍 blocked。不得标 ready |
| ITEM-08 agent-loop-control | Agent loop/continue/steer、生命周期、same-Run verification、统一流事件与预算 | A-01/A-01b/A-02/A-02b/A-03/A-22/A-23；A-42 executor；A-44 consumer；AC-27 | hard: 03/04/07/10/14 core broker | M3/M5 | `design` | `WO-ITEM-08-007-A` / `007-B` / `006-B` / `006-C` / `009-B` / `009-C` / `010-A` / `010-B` / `010-C` / `004-A` 已 `done/accepted`。`08-004-A` 只关 observation→next-turn 信封 Domain 半边。007 / 004 / 006 / 009 / 010 整页仍 blocked，不得标 ready |
| ITEM-09 taskboard-modes | TaskBoard、Goal verification、Plan/Build/Ask/Debug、Exit Plan、Todo projection | A-04/A-05/A-07/A-08/A-08b/A-09/A-09b/A-09c/A-29/A-40；AC-18/27 | hard: 08/10/12 | M4/M5/V1.x | `design` | `WO-ITEM-09-001-A` / `001-B` / `001-C` / `001-D` 已 `done/accepted`（failure policy + limit 1..500 + P0 plan\|build + DAG reducer）。`09-002-A` 已 `done/accepted`：CreateBoard 命令闭集 Domain，必须调用 001-A，不 persist。`09-002-B` 已 `done/accepted`：TaskNodeDraft 闭集 Domain，不 persist、不发明 fingerprint。`09-002-C` 已 `done/accepted`：DependencyDraft 两键闭集 Domain，自依赖发 `DEPENDENCY_INVALID`。`09-002-D` 已 `done/accepted`：add-nodes 命令闭集 Domain，必须调用 002-B/C。`09-002-E` 已 `done/accepted`：replace-dependencies 命令闭集 Domain。`09-002-F` 已 `done/accepted`：start-node 命令闭集 Domain。`09-002-G` 已 `done/accepted`：complete-node 命令闭集 Domain。`09-002-H` 已 `done/accepted`：fail-node 命令闭集 Domain。`09-002-I` 已 `done/accepted`：cancel-node 命令闭集 Domain。`09-002-J` 已 `done/accepted`：cancel-board 命令闭集 Domain。`09-003-A` 已 `done/accepted`：Plan 图个数 Domain，`PLAN_TOO_LARGE`=`nodes>32` 或 `deps>64`。`09-002-K` 已 `done/accepted`：listNodes `states` unique NodeState Domain，未知/重复发 `LIMIT_INVALID`。`09-011-A` 已 `done/accepted`：Goal `outcome` 有界摘要 Domain，非法发 `GOAL_INVALID`。`09-011-B` 已 `done/accepted`：Goal 闭集类型 Domain，leftover 钉 constraint / `goal-v1` / budgetCeiling。`09-011-C` 已 `done/accepted`：setGoal 信封 Domain，必须调用 011-A/B，不 persist。`09-011-D` 已 `done/accepted`：clearGoal 信封 Domain，不 persist、不包 011-C。`09-011-E` 已 `done/accepted`：Goal persist-intent Domain，leftover 钉 kind/codec/fingerprint，不写 Store。`09-011-F` 已 `done/accepted`：Goal persist-intent AtomicStore CAS，必须调用 011-E，不 journal、不发明 `goal-entry`。`09-011-G` 已 `done/accepted`：Goal persist-intent exact-ref get，复用 011-F codec，禁止 silent latest。001 / 002 / 003 / 011 整页仍 blocked，不得标 ready |
| ITEM-10 hitl-effect-reconcile | 单一 durable `Pending`、one-shot approval 与 Effect Ledger | A-10～A-13；AC-3/4；SEC-05 | hard: 04/12 | M3 | `implementing` | WO-001 pure Domain foundation已`ready/done/accepted`：exact四文件交付closed Pending/Effect records、safe projections、唯一Effect edge table、non-committable adjust intent与247-row literal oracle；focused 263/263、predecessor 208/208、strict/architecture/diff全绿，fresh Terra review `0/0/0`。WO-002 readiness已收敛但保持`incomplete/blocked`：ITEM-05 WO-002-A已关闭`BLOCK-10-002-01`；当前仅`BLOCK-10-002-02`等待ITEM-12 permission-snapshot durable aggregate/hash/ref relation及其上游六层事实与transaction owner。`10-002-A` 已 `done/accepted`（`inputHash` 公式）。`10-002-B` 已 `done/accepted`（identity/request 公式；caller hash 原样绑定，**不**关 `BLOCK-10-002-02`）。不得把 caller hash / 009-C `publication` 当 current，也不得自签 permission digest。`10-003` 已写出 prepare/adjust/expiry 控制顺序，仍 `incomplete/blocked`。`10-003-A` 已写出 Host-private fence readiness；`02-019` 已关登记半边。`10-003-B` 已 `done/accepted`（prepare 信封 + 002-A `inputHash`）。`10-003-C` 已 `done/accepted`（prepared record 组装）。`10-003-A-A` 已 `done/accepted`（issue 信封 + Domain `assert_active`）。`10-003-A-C` 已 `done/accepted`（inspect/revoke Domain）。`10-003-A-D` 已 `done/accepted`（retry 表 + mint 字面）。`10-003-A-E` 已 `done/accepted`（Host-private fence 表 + private assert；31/10 不变）。`02-021` 已 `done/accepted`。`10-003-A-F` 已 `done/accepted`（JS Port + 三 command；accepted 34/11）。`10-004-A` 已 `done/accepted`（prepared persist + get）。`10-004-B` 已 `done/accepted`（session/operation 索引）。`10-004-C` 已 `done/accepted`（open Pending persist + get）。`10-004-D` 已 `done/accepted`（普通三种 kind respond persist + get）。`10-004-E` 已 `done/accepted`（普通 cancel/expire persist）。`10-004-F` 已 `done/accepted`（Pending session/operation 索引）。`10-004-G` 已 `done/accepted`（prepared Effect cancel/deny persist）。`12-009-B` 已 `done/accepted`（snapshot content hash 公式可调用）。`10-005-A` 已 `done/accepted`（safe snapshot get）。`10-004-H` 已 `done/accepted`（startup class；`authorized`=`re-evaluate`）。`10-004-I` 已 `done/accepted`（dispatching require-reconciliation persist）。`10-004-J` 已 `done/accepted`（authorize-by-policy persist；citation 不是跨重启权威）。`10-004-K` 已 `done/accepted`（begin-dispatch persist；fenceRef 是 citation）。`10-004-L` 已 `done/accepted`（dispatching settle persist；effectReceiptRef 是 citation）。`10-004-M` 已 `done/accepted`（reconcile-settled persist）。`10-004-N` 已 `done/accepted`（keep-reconciliation persist）。`10-005-B` 已 `done/accepted`（Effect recovery view）。`10-004-O` 已 `done/accepted`（dispatching 启动恢复 persist）。`10-004-P` 已 `done/accepted`（Pending 启动 class）。`10-005-C` 已 `done/accepted`（Pending recovery view）。`10-006-A` 已验收 MockEffectLedger persist/get。`10-006-B` 已验收 MockHitlController 普通 Pending。`10-006-C` 已验收 MockHitlKit 组合。`10-006-D` 已验收 MockHitlTerminal 普通 cancel/expire。`12-009-D` 已验收 candidate persist/get，仍不解 `BLOCK-10-002-02`。`BLOCK-10-002-02` 仍开。不得把 10-003-A / 10-004 / 10-006 / 12-005 / 007 / 008 标 ready。不得把 10-003 / 10-002 / 12-005 / 03-012 / 07-009 标 ready。 |
| ITEM-11 context-instructions-compaction | ContextPack、TokenizerPort、层级 rules、ignore、compaction、切换/导入导出与不可关闭 system-tooling atom | A-14/A-15/A-15b/A-25/A-25b/A-26～A-28/A-30；T-21 consumer | hard: 03/04/08/13；staged: 15（可选 compact Hook） | M4/V1.x | `design` | `WO-ITEM-11-001-A` / `001-B` / `001-C` / `002-A` 已 `done/accepted`。`11-001-D` 已 `done/accepted`：TokenCountResult 三键 Domain，不调 Port、不 persist。001 / 002 / 009 整页仍 blocked，不得标 ready |
| ITEM-12 policy-sandbox | Sandbox × Approval、姿态、规则层级、硬拒绝与 Host enforcement | A-16/A-17；P-01～P-08（含 P-04b/P-04c）；H-07/H-08；T-20；AC-7/8；SEC-02/SEC-03/SEC-04/SEC-08/SEC-10/SEC-11/SEC-15 | hard: 02/06 | M2/M3 | `implementing` | `WO-ITEM-12-001-A`～`001-E` 已 `done/accepted`。WO-001～004、WO-004-A、WO-008、WO-006-A与WO-009-A均已`done/accepted`。WO-009-A exact union31交付optional relation exact4/27·9、typed marker get、single SQLite publication/edge/guard/receipt transaction、required Admin reference truth、reserved-kind fence、retained/legacy replay与descriptor-safe semantic graph；official Vitest 65/65、relation 18/18、storage 6/6、plugin 6/6、PolicyReceipt 7/7、Tauri relation 5/5、workspace/fmt/scoped/public gates通过，fresh scoped review Blocker/P1=`0/0`，已关闭WO-009 BLOCK-05。WO-009 aggregate仍等待context/composition owner、stable Host semantic ceiling、island/Start/subset与single current lineage；ITEM-08 WO-011已root-only缩小01/06但保持blocked。`12-005-A` 已 `done/accepted`（apply 信封 Domain）。`12-005-D` 已 `done/accepted`（lease 产品接线；38/12；不解 execute 整行）。`12-005-B` 已 `done/accepted`（revoke + 收窄 assert Domain；不发明 digest / `executorRef`）。`12-009-B` 已 `done/accepted`（snapshot content hash + ref↔hash）。`12-005-C` 已 `done/accepted`（Host-private lease 表 + private assert；不改 34/11，不领 02-016 §4.3）。`12-009-C` 已 `done/accepted`（persist-intent + exact-ref get；candidate 不解 BLOCK-10-002-02）。`12-009-D` 已验收 candidate persist/get（不 issue / attach，不解 BLOCK-10-002-02）。`12-007-A` 已验收 MockPolicyEvaluator（调用生产 evaluatePolicy；无 crate / OS）。`12-007-C` 已验收 MockSandboxHost（`osAdapter="none"`；无 crate / 007-B）。`12-007-D` 已验收 Mock policy+sandbox kit。WO-005 / 009 / 007-B 整页仍 blocked。不得把 12-005 / 12-009 / 07-009 标 ready |
| ITEM-13 authorized-root-command | opaque root、文件/命令/diff/mutation queue、Host-only secret injection、本机上下文 | H-01～H-06/H-09/H-11；T-04b/T-05/T-05b/T-11/T-16；REL-04/REL-06 | hard: 02/12；staged: 16/24（file commit activation/checkpoint/secret scan） | M3/V1.x | `implementing` | WO-001 authorized-root lifecycle、WO-002 root guard与WO-010 neutral parser owner correction均已`ready/done/accepted`。WO-010 exact3交付四个canonical root input parser唯一neutral owner，Tauri消费同一parser；descriptor-safe Array Proxy `get` trap不调用的有意修正通过focused `15/15`、strict/docs/diff/status与fresh review `0/0/0`，wire/output/error/state、public/package/API不变，并解除ITEM-02 WO-009唯一执行blocker。`13-004-A` 已 `done/accepted`（prepare 信封 Domain；不 touch）。`13-004-B` 已 `done/accepted`（commit 信封 Domain；不 touch / 不 lookup）。`13-005-A` 已 `done/accepted`（Host-private FIFO 表；不 touch / 不 durable）。13-004 / 13-005 整页仍 blocked，不得标 ready |
| ITEM-14 tool-runtime | Tool registry/broker/scheduler、P0 system Tool 闭集薄包装、prepare-confirm/网页/并行/AskUser/大结果 | T-01～T-04/T-06～T-10/T-12～T-15/T-17/T-18/T-21；A-24；SK-14/H-13/H-14/A-44 consumer；KIT-02/DX-02 | hard: 04/10/12/13；staged: 08/09/17/20/29/31 domain adapters | M3/M5/M8/V1.x | `implementing` | WO-001/002/003-A/003-B/004-A/004-B/004-C/006-A/007-A/008-A 已 `done/accepted`。004/006/007/008 整页与 Host execute/write 仍 blocked，不得标 ready |
| ITEM-15 hooks | 确定性生命周期 Hook 且不能提权；P1 user/compact/subagent/task catalog、subagent finalize 与 http/prompt handler 独立 gate | HK-01～HK-08（含 HK-07b）；A-43 consumer；ADM-09；AC-9 | hard: 08/12/14；staged: 17（subagent finalize/task hooks） | M5/V1.x | `design` | `WO-ITEM-15-001-A`～`001-F` 已 `done/accepted`（outcome + order + reentrancy + timeout\|throw 表 + retrySafety + registration state）。`15-001-G` 已 `done/accepted`：HookDefinition.events unique P0 数组 Domain，不 persist、不调 001-A。`15-001-HANDLER` 已 `done/accepted`：HookDefinition P0 handler Domain，callback/command 合法，http/prompt 发 `HOOK_HANDLER_UNAVAILABLE`。`15-001-FILTER` 已 `done/accepted`：HookDefinition.filter 三可选数组 Domain，空对象合法。`15-001-ID` 已 `done/accepted`：HookDefinition identity 三键 Domain，不调 001-B、不解 timeout。`15-001-DEF` 已 `done/accepted`：P0 HookDefinition 信封 Domain，必须调用 ID/G/HANDLER/E/FILTER，不解 timeout。001 整页 / bus 仍 blocked，不得标 ready |
| ITEM-16 checkpoint-rewind | Session 隔离的 before-mutation checkpoint core、整批 preflight/zero-write、完整 rewind 与 receipt 关联 | CP-01～CP-04；REL-04；AC-10；SEC-12 | hard: 04/13；staged: 14 receipt association、23 CP-04 consumer | M3 core / M5 full / V1.x | `design` | `WO-ITEM-16-001-A`～`001-K` 已 `done/accepted`。001-K 只关 Host-private snapshot 表半边（注入 bytes，`#[path]`）。001 整页 / disk capture / list 仍 blocked，不得标 ready |
| ITEM-17 subagent-orchestration | Worker/Subagent/Branch/Synthesis/多 Agent、waitAny/waitAll、P1 detached refinement、跨 Session 编排与 external-agent consumer | A-06/A-18～A-21/A-32/A-35 consumer/A-41/A-43/A-44；AC-11/17/27 | hard: 04/08/09/11/12/14；staged: 15 finalize、29 cross-session、26 P2 external | M5/V1.x/P2 | `design` | `WO-ITEM-17-001-A`～`001-G` 已 `done/accepted`。`17-001-LINK` 已 `done/accepted`：ParentLink 三键闭集 Domain，不 persist、不发明 fingerprint。`17-001-FANOUT` 已 `done/accepted`：spawn depth=1、concurrent=8 Domain。`17-001-BUDGET` 已 `done/accepted`：SubagentBudget 四键正安全整数 Domain。`17-001-SPAWN` 已 `done/accepted`：spawn 必填信封 Domain，必须调用 LINK/BUDGET，不 persist、不发明 kind/codec/tag。001 整页仍 blocked，不得标 ready |
| ITEM-18 character | Character=Agent 执行档案 CRUD/版本/绑定/协作、execution profile 与 `default/worker/explorer` | C-01～C-09；ADM-01 | hard: 06；staged: 07/09/17 profile/assignment/worker integration | M5/M6/M8 | `design` | `WO-ITEM-18-001-A`～`001-E` 已 `done/accepted`。`18-001-OWNER` 已 `done/accepted`：draft 闭集 + fingerprint + persist-intent。`18-003-A` 已 `done/accepted`：persist-intent AtomicStore CAS。`18-003-B` 已 `done/accepted`：exact-ref get persist-intent。`18-003-C` 已 `done/accepted`：raw list + Host cursor 往返。CTR-ITEM-18-023 已纠偏：同一 public delete 允许 `active|disabled→tombstoned`。`18-001-DELETE` 已 `done/accepted`。`18-001-DELETE-B` 已 `done/accepted`。`18-003-D` 已 `done/accepted`：tombstone AtomicStore CAS。`18-001-DISABLE` 已 `done/accepted`：`active→disabled` persist-intent。`18-003-E` 已 `done/accepted`：disabled persist-intent AtomicStore CAS。`18-001-ENABLE` 已 `done/accepted`：`disabled→active` persist-intent。`18-003-F` 已 `done/accepted`：enable persist-intent AtomicStore CAS。`18-001-BINDING` 已 `done/accepted`：replaceBindings persist-intent + 注入 resolvedTargets + 001-C。`18-003-G` 已 `done/accepted`：replaceBindings persist-intent AtomicStore CAS。`18-008-A` 已 `done/accepted`：catalog install persist-intent Domain，注入条目后必须调用 001-OWNER `create`。`18-008-B` 已 `done/accepted`：注入 catalog list/resolve Domain，必须调用 001-A，不调 008-A / live Port。001 / 003 / 008 整页 / live catalog Port 仍 blocked，不得标 ready |
| ITEM-19 memory | Memory CRUD/query/scope/injection/delete-retention/export 与 Memory→Artifact exact relation；最小 opt-in candidate→accept | MEM-01～MEM-07（含 MEM-02b/MEM-04/MEM-06b）；ADM-05 | hard: 02/06/11；staged: 34 refine consumer | M6/V1.x | `design` | `WO-ITEM-19-001-A`～`001-J` 已 `done/accepted`。content / inputFingerprint / list-query cursor 三句纠偏已写入 CTR-ITEM-19-022。`19-001-INPUT` 已 `done/accepted`：content 闭集 + Memory 自有 inputFingerprint。`19-001-OWNER` 已 `done/accepted`：owner 求交 + CAS + persist-intent。`19-003-A` 已 `done/accepted`：persist-intent AtomicStore CAS。`19-003-B` 已 `done/accepted`：exact-ref get persist-intent。`19-003-C` 已 `done/accepted`：raw list + Host cursor 往返。`19-001-DELETE` 已 `done/accepted`：单条 delete tombstone persist-intent。`19-003-D` 已 `done/accepted`：tombstone AtomicStore CAS。001 / 002 / 003 整页 / purge 仍 blocked，不得标 ready；不得冻 001-K |
| ITEM-20 skill | finite recipe 与 Skill package manifest/progressive disclosure/requiredSecrets/intent/权限岛/INLINE/FORK/plugin/模型可见 invoke-skill | SK-01～SK-14；ADM-02；KIT-02/DX-02 consumer；AC-17 | hard: 06/11/12/13；staged: 07/14/15/17/22 consumers/adapters | M6/M8/V1.x | `design` | `WO-ITEM-20-001-A`～`001-K` 已 `done/accepted`。`20-001-INLINE` 已 `done/accepted`：INLINE/FORK content 闭集 Domain，必须调用 001-B，不解 DAG/正文。`20-001-EXEC` 已 `done/accepted`：execution 信封 Domain，必须调用 001-A/B/INLINE，finite leftover 钉 `totalSteps===steps.length`。`20-001-CAP` 已 `done/accepted`：finite step capabilityRef 四 kind ExactRef Domain，不解 step id。001 整页 / step id 文法 / persist 仍 blocked，不得标 ready |
| ITEM-21 mcp | MCP server CRUD、transport、tool snapshot/auth/policy/resources/prompts | MCP-01/MCP-01b/MCP-02～MCP-07；ADM-04；SEC-07 | hard: 03/06/12/14 | M6/V1.x | `design` | `WO-ITEM-21-001-C`～`001-G` 已 `done/accepted`。001-A / 001-B 整页 / autoAllow 仍 blocked，不得标 ready |
| ITEM-22 plugin-extension | 本地 Plugin composition package 生命周期、requiredSecrets setup diff、recipe/skill/tool/MCP/hook contribution、权限 diff、动态 Tool 与 package-draft import | PL-01～PL-05；ADM-10；SEC-13 | hard: 06/12/15/20/21 | M6/P2 | `design` | `WO-ITEM-22-001-D` / `001-E` / `001-F` 已 `done/accepted`。`22-001-REQ` 已 `done/accepted`：单条 PluginSecretRequirement 信封 Domain，必须调用 001-D，不解数组冲突 / Host 注入。001-A / 001-B / 001-C 整页 / Host 注入 / 转移表仍 blocked，不得标 ready |
| ITEM-23 artifact-intake | 通用 Artifact registry、Goal/Task/Knowledge/Material/Note、CRUD、mutation、Intake/Harvest/Tool 与显式 Source promotion | AR-01～AR-09；T-19；ADM-06 | hard: 04/06/10/14/16/19；staged: 32 promotion input | M7 | `design` | `WO-ITEM-23-001-C` 已 `done/accepted`（publication）。001-A / 001-B 整页仍 blocked，不得标 ready |
| ITEM-24 observability-quality | diagnostics/audit/error/privacy/eval/card/completion evidence 与直接 release checks | O-01/O-02/O-05～O-08；A-37；CARD-01；SEC-09；REL-06；TRC-01～TRC-03 | hard: 01/02 foundation；staged: 每个纵切读取当前代码与测试结果 | M2→M8 | `design` | `WO-ITEM-24-001-A` / `001-C` / `001-D` / `001-E` 已 `done/accepted`。001-B / 009 整页 / 010-B 仍 blocked，不得标 ready。不再切 projectionKind / health。`OBS-M2/M3/M4/M5/M8` 分里程碑直接验证已冻结 |
| ITEM-25 headless-background-harness | Headless、Job/cron、Runtime-alive Heartbeat、通知、Harness、personal Workspace | R-08；A-31/A-34/A-34b/A-38；WS-01 | hard: 02/04/08/12/17 | M5 heartbeat / V1.x full（D-06） | `design` | `WO-ITEM-25-001-A` / `001-B` / `001-C` 已 `done/accepted`。001 / 005 整页 / cron / tzdb / TickId 仍 blocked，不得标 ready |
| ITEM-26 p2-ports | 云/远程沙箱、worktree/execution-location handoff、UI-control remote adapter、多人 scope、Feed、External Agent、Destination 与 Sync ports | A-33/A-35；H-10/H-12；WS-02～WS-04；FEED-01；DST-01；SYNC-01；PL-03 远程部分 | hard(P2): 04/12/17/20/22/24/25/31/32；staged consumer only，不得被任何 P0 Item 反向 hard 依赖 | P2 | `deferred` | D-18 已冻结；H-12/remote UI-control、execution-location handoff、Catalog/Feed adapter 仍按 P2 gate，待实现 |
| ITEM-27 app-data-store | App-owned typed collection、SecureContent、atomic batch、migration/export/purge 与 Flyleaf-shaped local-first conformance | APP-01～APP-08；REL-01/REL-06；AC-21；KIT-01/KIT-03/KIT-05/KIT-06、DX-01/DX-03 consumer；G9 | hard: 01/02/04/06；staged: 05/08/12/13/16/24 capability/conformance slices | M2/M8 | `design` | `WO-ITEM-27-001`～`007` 族已 `done/accepted`。`WO-ITEM-27-001-A`～`001-D` 已 `done/accepted`。008 / 009 整页仍 blocked，不得标 ready。真实 Flyleaf cutover 仍归 ITEM-30 |
| ITEM-28 data-source-query | App/plugin driver、schema inspect、受控 query/mutation、ResultResource lineage | DS-01～DS-10；AC-26 | hard: 02/03/04/06/10/12/14/21/24/27 | M6/P1 | `design` | `WO-ITEM-28-001-A` / `001-B` 已 `done/accepted`。Domain leftover=`0`。001 整页 / QueryLimits / 转移表仍 blocked，不得标 ready |
| ITEM-29 session-delivery | exact recipient、P0 窄 send/wait/inject、P1 durable request/handoff/response、跨 Session Tool 薄包装与 TaskBoard 投影 | DLV-01～DLV-10；A-44 consumer；AC-25/27 | hard: 04/08/09/10/12/24；staged: 17 cross-session orchestration | M5/M8/P2 | `design` | `WO-ITEM-29-001-A` / `001-B` 已 `done/accepted`（envelope shape + 边表）。001 整页 / hop / journal 仍 blocked，不得标 ready |
| ITEM-30 adeptify-compat-migration | 可删除 compat、四消费者 cutover、数据迁移与 Nexus capability mining | MIG-01～MIG-10；G8/G10；DX-03；TRC-01/TRC-02；AC-20/22/23；AC-19/24 consumer tests | hard: 01 inventory/governance；staged: 02～29/31/32 按 exact surface/feature/consumer slice | M8/M9 | `design` | `30-001-A` 已验收已捕获 surface/lock 5/442/289 闭包 Domain。`30-001-B` 已验收注入 catalog 的 target Contract 闭集 Domain。001 / 002 / 015 / 016 整页仍 blocked。Elsewhere lock 固定 `ebd723…`、当前 HEAD 为 `3ddfb1…`，确认目标 revision 前 consumer-source audit 保持 blocked |
| ITEM-31 ui-control | Browser 与 Desktop/Computer Use 共用 observe/typed-action/wait/cancel/receipt 合同、P0 本地 adapters、Tool adapter 与威胁模型 | H-13/H-14；T-21 consumer；R-10 ui-control slot consumer；SEC-05/07/09/10；AC-28 | hard: 01/02/04/10/12/14/24；staged: 26 P2 remote adapter | M3 foundation / M5 / M8 | `design` | `WO-ITEM-31-001-A`～`001-C` 已 `done/accepted`。`31-001-KINDS` 已 `done/accepted`：observation kinds 数组 Domain，必须调用 001-A，不解 bounds / Host。`31-001-TEXT` 已 `done/accepted`：text action Domain，必须调用 001-B，`textResourceRef` leftover 钉 ExactRef result-resource。`31-001-KEY` 已 `done/accepted`：key action Domain，必须调用 001-B，不解 modifiers。`31-001-POINTER` 已 `done/accepted`：pointer action Domain，必须调用 001-B/C，`point` leftover 钉 finite number，不发明像素上界。`31-001-NAVIGATE` 已 `done/accepted`：navigate action Domain，必须调用 001-B，`url` leftover 钉 identity UTF-8 1..256，不发明 URL 解析器。001 整页 / adapter / Host 仍 blocked，不得标 ready |
| ITEM-32 context-source | provider/local/web intake、versioned parse/chunk/index、search/citation/binding、delete 与 connector checkpoint | SRC-01～SRC-10 | hard: 02/03/04/06/10/11/12/14/24；staged: 23 promotion target | M7 | `design` | `WO-ITEM-32-001-A`～`001-F` 已 `done/accepted`。Domain leftover=`0`，不得再冻 001-G。001 整页 / revision 9 态仍 blocked，不得标 ready |
| ITEM-33 prompt-cache-usage | prompt-cache 控制面、跨 Provider cache usage 归一（可 unknown）、compaction/prefix 失效策略；ITEM-03 P0 non-cache 路径保持独立 | M-11；R11；M-06 consumer | hard: 03/04；staged: 11（compaction invalidation）、08/24 consumers；P1 provider wire mapper | M2 contract / M4 invalidation / M5+ provider mapper | `design` | 4 份 core 文档与 8 个 WO 已整体重构：全体 P1、默认关闭、非 correctness 前提；ITEM-33 只拥有 provider-neutral policy/control/usage/invalidation 语义，不新增 facade/subpath。真实 capability/prefix/native usage 归 ITEM-03，Context facts 归 ITEM-11，lease/retention/retry/public cut 分别归 ITEM-06/12/04/01；8 个 WO 均保持 incomplete/blocked，等待这些 owner amendment/source 完成 |
| ITEM-34 memory-auto-refine | 自动长期记忆提炼 pipeline（policy/job/extract/dedupe/升格/consent|auto_promote）；默认关闭 | MEM-04/MEM-04b；R49 consumer | hard: 19（candidate/create）；staged: 03/05 extract call、08/25 triggers、12 policy、24 audit | M6 foundation / P1 auto-trigger | `design` | 4 份 core 文档与 9 个 WO 已整体重构：P1、opt-in、默认关闭；ITEM-04 唯一拥有 Operation aggregate/Effect/source/delivery，ITEM-19 唯一拥有 candidate/Memory write，ITEM-05/10/12/24/25 分别提供 extractor/人工确认/策略/安全/触发。ITEM-34 只拥有 policy、编排、opaque extension reducer 与安全投影；9 个 WO 均保持 incomplete/blocked，等待上游 owner seams 完成 |
| ITEM-35 scenario-capability-pack | 场景/能力包：标准结构+安装编排；Character Fleet（分角色 Skill Set）+ Plan 配置（绑 A-08/A-08b）+ 策略剖面等；不唯 Skill | SCEN-01～08；D-17/R51/R52/R54/R117；A-07/08/08b consumer | hard: 01、06、12；staged: 22/18/09/11/19/34/20/15/14/21 | 诉求/schema 先冻结；enable 编排随 22/01/18 | `design` | `WO-ITEM-35-001-A`～`001-C` 已 `done/accepted`。Domain leftover=`0`，不得再冻 001-D。001 整页 / digest / codec 仍 blocked，不得标 ready |
| ITEM-36 plan-review-disposition | 综合讨论 plan-review 建议，裁决是否交付/延后/丢弃/已覆盖；只产出 disposition 表 | 治理；消费 plan-review.md | hard: —；输入只读 plan-review + 已有 Item | 讨论完成后 done | `design` | **无功能实现**；3 个轻量 WO；避免建议被误当成 1.0 必做 |

### 3.1 跨 Item 集成的唯一 primary owner

| Integration / AC | Primary owner | Consumer-only Items | 唯一关闭规则 |
|---|---|---|---|
| `KIT-01`～`KIT-06`、`DX-01`～`DX-03`、`AC-24` Quick AI App | ITEM-01：preset、composition truth、starter matrix、App adapter、TestKit→Tauri Host swap | ITEM-02/05/14/20/27/30 只提供各自模块或 consumer evidence | `CTR-ITEM-01-006/007` + `BEH-ITEM-01-013/014` + `ACT-ITEM-01-011/012`；任何 consumer 不得创建第二套 preset/template owner |
| `AC-5` five-domain E2E | ITEM-01：example root、composition 与 end-to-end evidence | ITEM-18～23 只拥有领域 Contract、repository/handler 与 example fragment；该 E2E 同时向 ITEM-06 primary 的 `AC-13` 提供 integration evidence | `CTR-ITEM-01-008` + `BEH-ITEM-01-015` + `ACT-ITEM-01-013`；领域 Item 不得分别修改 root；`AC-13` 的 Admin/Agent 同 application-service primary owner 保持 ITEM-06 |
| `AC-19` clean package | ITEM-01 | ITEM-30 提供 Adeptify/checkout/import/dependency negative evidence | 两侧 evidence 汇入 ITEM-01 package Gate，不产生第二 AC owner |
| `AC-24` migration consumer proof | ITEM-01 | ITEM-30 只验证迁移后消费者复用 ITEM-01 starter/truth/Host-swap | ITEM-30 可阻塞 consumer evidence，但无权改写 preset、starter 或 capability truth |
| `AC-27` cross-module orchestration | ITEM-17：跨 Run/Subagent orchestration 与统一 wait/control closing receipt | ITEM-08/09/29 分别只提供 loop、Board、delivery 的 exact consumer evidence | `CTR-ITEM-17-013` + 对应 `BEH-ITEM-17-*` 与 ITEM-08/09/29 exact receipts；任一 consumer 不得创建第二 orchestrator/wait owner |
| `AC-28` UI-control strategy / capability | ITEM-31：统一 Browser/Desktop facade、state/error/effect/Mock parity | ITEM-01 strategy registry 与 ITEM-14 Tool broker只装配/委托；ITEM-26 仅 P2 remote adapter | `CTR-ITEM-31-001/006` + `BEH-ITEM-31-001/010` + ACT-ITEM-31-001/006；P2 remote evidence 不阻塞 P0 local |
| `AC-29` Quick App `standard` preset | ITEM-01：preset、starter、composition/capability truth | ITEM-31 只是可选 ui-control capability target；不是 AC owner，ITEM-30 只提供迁移 consumer evidence | `CTR-ITEM-01-006/010` + `BEH-ITEM-01-013/017` + ACT-ITEM-01-010/015；任何领域 Item 不得重建 preset/template |
| `G9` Flyleaf-shaped local-first conformance | ITEM-27：只拥有 build/test harness、synthetic fixture 与 conformance receipt | ITEM-01 仍是 `flyleaf-shaped-adapter` starter/template/capability truth 唯一 owner；其他 Item 只提供 exact public refs | `CTR-ITEM-27-013` + `BEH-ITEM-27-013` + `ACT-ITEM-27-011`；不扩大 Runtime facade，真实 Flyleaf cutover/Tauri evidence 仍归 ITEM-30 |
| Flyleaf `MR-001` Marketing Research 三层纵切 | App owner=Founder Lab；跨仓协调=Flyleaf MR-001；Prologue 不拥有 App 对象或 UI | ITEM-04/08/10/12/14/24/25/29/35 只按既有 Contract 提供 Session/Run、Harness、Policy、Tool、Receipt、Recovery 与 ResultResource 能力；SEL 为外部证据能力 | 不新增 Prologue Item / requirement ID / hard edge；不改变现有状态或 W0～W11；只有真实纵切暴露现有 Contract 缺口时，才由对应 owner 另立 WO |

## 4. Critical path

开发不能简单按 `ITEM-01 → ITEM-32` 整 Item 串行。Item 是 owner 边界，同一 Item 可在不同 milestone 交付多个 Action slice；实际派发必须先满足 registry 的 `hard` DAG，再满足对应 Work Order 的 exact predecessors。推荐波次（同波可并行，括号表示只做当期 slice）为：

```text
W0  01 governance/package skeleton
W1  02 Runtime/Host/Clock/Storage
W2  03 model domain + 04 operation/resource + 06 admin core + 24 observability foundation
W3  05 Product Function + 12 policy evaluator + 27 AppData foundation
W4  10 Pending/Effect + 13 authorized root/command
W5  14 Tool broker core + 16 checkpoint core
W6  07 StartInput + 21 MCP core + 31 local UI-control foundation
W7  08 Agent loop
W8  09 TaskBoard + 11 Context/Tokenizer + 15 Hook core + 18 Character + 29 narrow delivery
W9  17 Subagent/wait + 19 Memory + 20 Skill progressive/secret boundary + 32 ContextSource
W10 22 Plugin + 23 Artifact + 25 Heartbeat + 28 DataSource
W11 01/24 Core gate → 30 migration slices → Full Matrix gate
P2  26 only after its exact local contracts; never a P0 predecessor
```

波次不是替代 Work Order DAG：例如 ITEM-14 的 broker core 先于 ITEM-08，但 ITEM-14 的 Agent/Skill/Delivery/UI-control 薄 adapter 分别在 ITEM-08/20/29/31 稳定后再进入 staged Action；ITEM-30 inventory 可早开，但具体 consumer cutover 必须等待其 target set。

```text
01 Governance
→ 02 Runtime/Host/Storage
→ 06 Registry + 04 Operation ledger + 27 AppData
→ 03 Model → 05 Product Function
→ 12 Policy evaluator + Host enforcement
→ 13 Authorized root/process
→ 16 before-mutation Checkpoint core
→ 10 Pending/Approval/reconciliation
→ 14 Tool broker
→ 07 StartInput → 08 Agent loop
→ 09 TaskBoard/Goal/modes + 11 Context/rules
→ 15 Hooks + 16 advanced Rewind + 17 Subagent/wait/refinement + 25 Heartbeat + 29 Delivery/control
→ 31 UI-control + 01 standard composition
→ 24/01 Runtime 1.0 Core Gate (M8)

扩展分支：18–22 Domains/extensions + 28 DataSource
→ 23 Artifact + 32 ContextSource（各自单 writer，以 exact ref/promotion use-case 集成）
→ 24/30/01 Full Matrix + four-consumer migration Gate (M9)
```

硬约束：ITEM-12 的 evaluator 与 ITEM-13 的 Host enforcement 未通过前，不得开放写文件、命令、网络 Tool。Observability/错误不是 M8 才补；ITEM-24 从 M2 开始随每个纵切同步落地。任何开发计划 都必须对 `hard` 依赖做未知 Item、self-edge、cycle 与 P0→P2 反向依赖检查；发现失败时不按表面编号继续。


## 5. 已冻结决策

一骏于 2026-08-08 确认 D-01～D-22 全部采用推荐值，2026-08-11 确认 D-23，2026-08-16 确认 D-24。下表是机器重签使用的唯一 decision row；所有行都必须保持 `**已确认**` 前缀。改变结论时先进入 requirement/contract review，不能由`执行者` 改写。

| 决策 | 问题 | 已确认结论 | 影响 / 实现门 |
|---|---|---|---|
| D-01 | 是否签名级兼容 Adeptify SDK | **已确认**：不承诺 442-symbol 永久 drop-in；提供由四消费者反推、整体可删除的 compat package | 01/30/M8；删除 Gate 仍需真实消费者证据 |
| D-02 | 首版 OS 范围 | **已确认**：macOS/Tauri P0；Windows/Linux 保证 Contract 可实现，实装后置 | 02/12/13/16；跨 OS conformance 不得伪造 |
| D-03 | npm 名称/发布 | **已确认**：单包 `@prologue/sdk` 多 subpath；先 internal/private RC | 01；公开 registry 另审 |
| D-04 | Adeptify proprietary 源码复制/改造/再发布授权及 Prologue 许可证 | **已确认**作者授权；当前 private/proprietary RC，公开许可证另行评审 | 已解除；vendor-in 仍需逐文件登记 |
| D-05 | V1 Artifact 必选类型 | **已确认**：Goal/Task/Knowledge/Material/Note + exact 可扩注册表 | 23；产品类型仍归 App |
| D-06 | Headless Host 是否 P0 | **已确认**：保持 P1；P0 真实安全证据由 Tauri thin consumer 提供 | 01/13/25/AC-6 |
| D-07 | P0 Provider 集合 | **已确认**：OpenAI、Anthropic、通用 OpenAI-compatible（含 DeepSeek fixture） | 03/M2；真实 key smoke 非普通测试前置 |
| D-08 | P0 命令模型 | **已确认**：Host 只允许 executable+argv；任意 shell 延后到真实 sandbox profile | 12/13/14 |
| D-09 | P0 sandbox 强保证 | **已确认** P0 = Host 可证明 boundary/truth；完整 OS/process isolation = P1；软规则不能称 sandbox | 已解除；02/12/13 仍需 capability conformance |
| D-10 | P0 多 Character/Subagent 是否要求真并行 | **已确认**：P0 支持 Board/权限岛/独立上下文且可串行；同工程并行为 P1 | 09/17/18 |
| D-11 | 1.0 与 P0 矩阵的关系 | **已确认** Runtime 1.0 闭合 exact Core Profile；303 项中的 208 个 P0 由 M9 Full Matrix 闭合；已装配/已声称可用模块的直接验证门不得缩减 | 已解除；01/24/M8/M9 重构 Gate |
| D-12 | V1 是否内置通用 durable workflow graph DSL | **已确认**：不内置；finite workflow 归 App，复用 Function/Agent/Operation/Checkpoint/AppData；通用 graph DSL 后置独立评估 | 05/09/25/KIT |
| D-13 | Collision 现有 in-memory MCP 如何迁移 | **已确认**：trusted process-local attachment；公开配置只存 descriptor/fingerprint，object 仅 composition 期挂接且统一经 broker/policy/effect；禁止持久化与 silent fallback | 21/30/MIG-05 |
| D-14 | ContextSource 是否从 ITEM-23 拆出独立 Item | **已确认**：拆为 ITEM-32；SRC-01～10、facade/repository/state machine 归 ITEM-32，Artifact promotion 归 ITEM-23 | 23/32/M7；双 owner 禁止 |
| D-15 | Delivery/Todo 与 P0 编排控制面如何分层 | **已确认**：P0 窄 Session control/send/wait/inject；完整 mailbox/request/handoff 为 P1；Todo 是 Board projection | 09/17/29/M5/M8；Core 123 不扩张 |
| D-16 | Admin P0 是全域强制还是统一 shape | **已确认**：shape/CAS/list 为 P0；只对 enabled module 强制域 CRUD；未装配稳定 unavailable | 01/06/18～23/32 |
| D-17 | Prompt recipe 和 Coding/Research packs | **已确认**：SDK 拥有 atom/recipe/material mechanism；Coding/Research 为 P1 Plugin 数据包，无 UI/品牌流程 | 01/11/20/22 |
| D-18 | Catalog Source Adapter/市场边界 | **已确认**：P0 local/fixed-git import，P1 参数化 port+reference adapter，P2 生态 adapter 在 App/独立包；SDK 不运营市场 | 20/21/22/26；外源只产 package draft |
| D-19 | Skill progressive disclosure/security/interop 的 P0/P1 split | **已确认**：P0 progressive disclosure/hardline/all-Host Policy/secret deny+Host injection/capability visibility；skill-manage、container/SSH、scan/`skill.md/v1` 正向 adapter 按现有 P1，cloud 为 P2 | 12/13/20/22/26 |
| D-20 | Prologue Dev Skill 形态与时机 | **已确认**：编码 Agent 内核可嵌入后，以 P1 `skills/prologue-dev/` 交付；不阻塞 M0～M3 | 01/DX/post-M8 |
| D-21 | R59～R70、R75～R115 requirement 分级 | **已确认**：整包采用 §6.1 exact R-ID split；运行正确性/fail-closed 进 P0，扩展正向实现进 P1，实时媒体 P2，纯纠错不建第二需求 | 01～32（exact owner 见 §6.1） |
| D-22 | Runtime 1.0 Core 的 123-ID exact candidate 是否冻结 | **已确认**：冻结 `core-release-profile.yaml` 当前 123 IDs；其余 P0 留 M9 Full Matrix；启用模块仍需完整代码与测试检查 | 01/07～09/14/17/18/20/25/29/31/M8 |
| D-23 | 是否保留旧 trace/evidence/dispatch/artifact/模型绑定治理体系 | **已确认**：正式退休；不恢复旧 manifest/schema/compiler。需求、测试、Git/CI、消费者迁移审计与普通代码审查继续保留，治理门直接读取这些当前事实 | 01/24/30；旧独立治理文件不得成为前置 |
| D-24 | Flyleaf / Founder Lab / SEL 三层纵切与首个外部 Runtime 怎么落 | **已确认**：保留 Prologue 原生 Runtime；首个外部 adapter 从 Claude Code / Grok 中选择，DSH 不进入当前计划；Marketing Research 由 Flyleaf MR-001 跨仓协调；逐项 capability preflight fail closed | 不新增 Prologue Item / ID / hard edge；不改变 W0～W11；真实缺口由现有 owner 另立 WO |

### 5.1 D-14 ContextSource Work Order 迁移映射

以下映射是旧 ITEM-23 ContextSource 任务迁入 ITEM-32 的唯一对应关系。十份源 WO 均为 revision 5、`artifactState=draft`、`ssotItemStateAtIssue=design`、四个 blocker，且没有实现或通过必跑测试；目标 WO 因此保持 `设计状态=incomplete`、`执行状态=blocked`。迁移只改变 owner/ID，不删除功能，也不把 draft 升级为完成。

| 旧 Work Order | 新 Work Order | 保留的功能 outcome | 状态保全 |
|---|---|---|---|
| `WO-ITEM-23-008` | `WO-ITEM-32-001` | ContextSource provider、manifest、cursor、binding、checkpoint domain/ports | `draft/design` → `incomplete/blocked` |
| `WO-ITEM-23-009` | `WO-ITEM-32-002` | hostile-safe local file/folder provider adapters | `draft/design` → `incomplete/blocked` |
| `WO-ITEM-23-010` | `WO-ITEM-32-003` | one-shot public web intake；无 background refresh | `draft/design` → `incomplete/blocked` |
| `WO-ITEM-23-011` | `WO-ITEM-32-004` | parse/chunk/index Operation 与 atomic manifest publication | `draft/design` → `incomplete/blocked` |
| `WO-ITEM-23-012` | `WO-ITEM-32-005` | summary/search/cursor/citation/pre-dispatch binding | `draft/design` → `incomplete/blocked` |
| `WO-ITEM-23-013` | `WO-ITEM-32-006` | archive、binding removal、key-first Source deletion | `draft/design` → `incomplete/blocked` |
| `WO-ITEM-23-014` | `WO-ITEM-32-007` | connector checkpoint、auth、health receipts | `draft/design` → `incomplete/blocked` |
| `WO-ITEM-23-015-B` | `WO-ITEM-32-008` | opt-in ContextSource facade 与 composition module | `draft/design` → `incomplete/blocked` |
| `WO-ITEM-23-016-B` | `WO-ITEM-32-009` | ContextSource TestKit 与 hostile provider/recovery tests | `draft/design` → `incomplete/blocked` |
| `WO-ITEM-23-017-B` | `WO-ITEM-32-010` | packed ContextSource consumer 与 product DTO exclusion | `draft/design` → `incomplete/blocked` |

### 6.1 D-21 exact 已确认分级

这张表是 D-21 的唯一冻结分级。`P0 contract` 表示首版必须明确且有失败证据；它不等于把可选正向能力全部实现进 Core。改变任一 R-ID 分组必须明确点名例外并重签完整影响链。

| 分组 | exact review IDs | 推荐处置 | primary owner |
|---|---|---|---|
| P0 正确性、恢复与有界性 | R59～R70、R75、R77、R80、R82、R83、R86、R89～R96、R98、R103、R104、R106、R107、R110～R112、R115 | 进入 Full Matrix P0 Contract/Behavior/验证；R82 将 F-04 升为 P0，但是否进入 Runtime 1.0 Core 仍只由 D-22 决定 | 01～05/08/11～14/17/18/20～24/30，按现有领域唯一 owner 路由 |
| P0 边界声明 + P1 正向实现 | R76、R78、R105、R113、R114 | P0 必须分别声明 single writable root、unsupported enterprise-network capability、retention/purge 规则、MCP optional capability 的稳定 unsupported、package digest 必验；secondary roots、proxy/custom CA、完整可选 MCP 能力与签名 trust root 的正向实现为 P1 | 01/03/04/06/12/13/21～24 |
| P1 独立能力 | R109 | http Hook auth/signature/replay protection 随 HK-07b 进入 P1，不进入 Core | 15 |
| P2 / 明确非目标 | R81 | audio/video realtime 为 P2；V1 仅承诺现有图文 multipart，不允许 adapter 静默声称实时媒体支持 | 03 |
| 设计纠错与去重，不构成 scope 选择 | R71～R74、R79、R84、R85、R87、R88、R97、R99～R102、R108 | 直接修正文档、依赖、alias、owner 与 exports；其中 R74/R101 已由产品方确认。不得因归在本组而创建第二 requirement 或第二实现 owner | 01/05/12/17/24～26 及对应治理 owner |

接受 D-21 时必须整包接受上述 split，或明确点名例外 R-ID；禁止只写“接受方向”后由`执行者` 自行猜优先级。

### 6.2 跨 Item 裁决

以下表保留执行就绪审计 X-01～X-09 的已确认裁决；当前状态仍只看本文件的 Item Registry。

| ID | 唯一裁决 | 状态 |
|---|---|---|
| X-01 | Effect class 统一为 `safe_read / mutating_local / mutating_external / user_visible_effect / unknown`；ITEM-10/12/14/15/21～23/32 只消费这一词表 | `resolved_design`；Item Contract 目录审计闭合 |
| X-02 | ITEM-04 唯一拥有 canonical event journal/sequence/cursor/backpressure；各领域拥有错误码，ITEM-02 拥有 error shape，ITEM-24 只拥有聚合 catalog 与 telemetry/audit projection | `resolved_design`；待 Work Order owner 检查 |
| X-03 | ITEM-13 只拥有 Host/application file/process ports；`packages/sdk/src/tool/adapters/builtin/**` 全部归 ITEM-14 | `resolved_design` |
| X-04 | SDK 无 marketplace owner；P0 local/fixed-git、P1 参数化 CatalogSourcePort+reference adapter、P2 App/独立包 adapter；外源只产 package draft，各域 registry 仍唯一 writer | `resolved_design`；D-18 已确认，20/21/22/26 按 priority gate 实现 |
| X-05 | 依赖顺序为 ITEM-10 Effect/Approval → ITEM-14 Tool broker；SSOT critical path 已修正 | `resolved_design` |
| X-06 | ExactRef kind 统一 lower-kebab-case；public command 不接受 owner principal，Runtime 派生 OwnerScope | `resolved_design`；待全仓词表扫描 |
| X-07 | Plan 允许 ITEM-03 Provider model transport，但禁止 write/command/Tool 或 Host network effect；两类计数分开 | `resolved_design` |
| X-08 | P0 file commit 强制绑定 before-mutation checkpoint；多文件 batch 先完成全部 capture/bind preflight，任一失败则整批零写入；dispatch 后 crash 可 partial/reconcile | `resolved_design`；待 ITEM-13/16 联合 Contract 重签 |

### 6.3 D-19 Skill 安全分级验收清单

该清单把 D-19 的一句话裁决变成可派发 Gate；它不新增 requirement ID。每格必须由具名 Contract/Behavior/fixture/Work Order 证明，不能用“支持 Skill”宽标签替代。

| Gate | 必须成立 | 唯一 owner / 证据 |
|---|---|---|
| P0 progressive disclosure | `listIndex → view → readResource` 三阶段；Run 冻结 index fingerprint；list/view 零正文，resource 只走 declared root + Host direct-to-staging + ResultResource；page/item/bytes/concurrency/deadline 有界 | ITEM-20 `CTR-012` / `BEH-016` / FX-010 / ACT-012 |
| P0 untrusted / visibility | Skill body/resource 永远是 untrusted data，不自动成为 instruction；`modelVisible=false`、姿态、capability visibility 与 `system-tooling` 同源；stale/latest fallback/越 root/device/undeclared resource 均零 publish/execute | ITEM-20 + ITEM-11/14 exact consumer receipts |
| P0 requiredSecrets | manifest/plugin 只声明 id/kind/injectionName/setupHint；public 只有 status，无 value/path/binding；required missing/stale/mismatch 零 invocation/effect/child/process，optional missing 不继承 env/空串 | ITEM-20 `CTR-013` / `BEH-017` / FX-011；ITEM-22 `BEH-015` |
| P0 Host injection / hardline | Host 在 exact owner/consumer/invocation/attempt + Effect/Policy/grant/lease/fence 后注入 allowlisted environment 或 per-attempt read-only credential file；SDK/Skill/Plugin/Tool/model不可读回；hard deny 始终优先 | ITEM-13 `CTR-005/007/009` / `BEH-012` + Tauri conformance |
| P0 interop boundary | local/fixed-git manifest 可被审计；未知 schema/capability 显式 unavailable；不执行安装脚本、不把 descriptor/handler/credential object 持久化、不 silent fallback | ITEM-20/22 P0 local import/Plugin gates |
| P1 positive extensions | `skill-manage`、container/SSH、完整 scanner/`skill.md/v1` 正向 adapter、Catalog reference adapter 各自 opt-in；未装配稳定 unavailable，不能被 P0 Mock 冒充 | ITEM-20/22 P1 Work Orders + releaseTarget=`V1.x` |
| P2 ecosystem/cloud | cloud sandbox、远程执行位置、生态 Catalog/market adapter 只实现已冻结 port；SDK 不运营 marketplace，不成为 P0 hard predecessor | ITEM-26 + App/独立包 evidence |

## 6. v1.10 需求归一化规则

以下已反映在当前 requirements / architecture / Item design 中，不是待执行的产品代码任务；后续改变任一规则必须同时更新需求计数、owner map、Contract/Behavior、Work Order、代码与测试门：

- `M-10/M-10b`、`A-24/T-14`、`O-05/S-10`、`O-08/CARD-01`、`T-05/T-11` 合并 owner 或设为 alias。
- `GAP-01～15` 只作为历史 alias，不拥有独立状态。
- 混合发布优先级必须拆成独立需求 ID：`HK-07/HK-07b`、`MEM-06/MEM-06b` 分别拥有 P0/P1 Contract、Behavior、Work Order 与 release gate。
- 新增 rate-limit 原子 ID；明确 P0 Provider 数量、Artifact 类型、OS/toolchain、事件 backpressure/cursor、schema migration/corruption、ResultResource GC、checkpoint 文件边界与性能基线。
- “build 是默认模式”不等于获得写权限；仍与 sandbox/approval 求交。
- `org` policy source 在 V1 改称本地 `managed` source；多人 org 身份仍为 P2。
- `ownerSubjectId` 是 P0 安全身份，只由 Host/Runtime 派生；public StartInput 不接受它。P1 Workspace 是聚合实体，二者不混用。
- AC-4 改为“确定已执行的不重放；结果不确定进入 reconcile，绝不自动重放”。
- AC-6 若 D-06 保持推荐值，真实 S3 由 Tauri thin consumer 验收，脚本只证明 Mock contract。
- Nexus 的处理单位是 capability，不是产品目录；每项必须有源码/测试/消费者证据和 `vendor | reshape | app-owned | drop` 结论，只有 UI/Shell/产品 Owner 可因产品退休直接 drop。
- AppData、Session Delivery、DataSource 与四消费者迁移分别由 ITEM-27～30 拥有；不得继续塞进 ITEM-01 或内部 storage port。
- HITL 只有 durable `Pending`，旧 PendingInput/DecisionGate 仅 compat alias。
- Runtime 1.0 Core 与 M9 Full Capability Matrix 是两个 exact-set Gate；前者不可伪称后者完成，后者不阻止核心 Runtime 命名。
- `standard` Composable Core 是零配置默认；Effect/Policy/Host/Operation-Attempt/Pending/单写 owner/system-tooling 不是可替换 strategy slot。

## 7. 状态与关闭规则

- `proposed`：只有候选想法，尚未进入详细设计。
- `design`：Item 级 Plan / Contract / Behavior 已存在，但仍有 Work Order 缺逐任务设计。
- `ready`：当前 Work Order 已写清背景、技术逻辑、Contract、边界、文件和验收，且所有前置已完成，可以直接编码。
- `implementing`：正在实现；只允许修改 WO 明示范围。
- `contract_review`：实现发现必须改变公共 Contract、状态机、安全、恢复或 owner，先停工修订设计。
- `verifying`：代码完成，正在运行测试和审查。
- `blocked`：有明确外部依赖或设计缺口，WO 必须写出具体原因。
- `done`：WO 的 Definition of Done、测试、Mock parity 和所需 consumer 验收全部通过。
- `deferred`：已明确不进入当前版本。

状态推进只依赖设计完整度、前置任务、代码和测试结果，不依赖执行者身份或额外的授权文件。Contract 变化必须先更新 `contract.md` / `behavior.md` 和受影响的 WO，再继续实现。
