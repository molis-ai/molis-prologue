# Prologue 开发唯一真相源

| 字段 | 内容 |
|---|---|
| 版本 | v0.5-draft |
| 日期 | 2026-08-04 |
| 当前阶段 | M0 需求/决策评审 + M1 架构/Item/Nexus feature-level 设计 |
| 当前状态 | `in_review` |
| 设计模型 | `gpt-5.6-sol` / `xhigh` |
| 执行模型 | `gpt-5.6-luna` / `max`（当前环境不可用，尚未进入编码） |
| 状态 owner | 本文件；其他文档不得复制实时状态 |

## 1. 文档所有权

| 事实 | 唯一 owner |
|---|---|
| 产品范围、优先级、需求 ID | [`../requirements.md`](../requirements.md)；当前 §5 为 279 个唯一需求 ID（P0 193 / P1 74 / P2 12） |
| 架构边界、调用链、不变量 | [`../architecture.md`](../architecture.md) |
| Item、依赖、里程碑、状态、阻塞、关闭证据 | 本文件 |
| Item 交付方法 | `../items/ITEM-*/plan.md` |
| 对外/Port API 承诺 | `../items/ITEM-*/contract.md` |
| 正常/失败/恢复/并发/安全语义 | `../items/ITEM-*/behavior.md` |
| 原子执行授权与证据格式 | [`work-order-schema.md`](./work-order-schema.md)；实例唯一目录 `../work-orders/ITEM-XX/WO-ITEM-XX-YYY[-slice].json` |
| Requirement → CTR → BEH → Work Order → evidence 机器真相 | [`../coverage/traceability-manifest.yaml`](../coverage/traceability-manifest.yaml)；由 `../coverage/generate-traceability.rb` 生成并 fail-closed 校验 |
| 需求覆盖的人类可读投影 | [`../coverage/requirements-traceability-audit.md`](../coverage/requirements-traceability-audit.md)；不是第二状态源 |
| 真实消费者与产品场景 | [`../product-scenarios.md`](../product-scenarios.md) |
| Nexus capability family/target/evidence | [`../migration/nexus-capability-manifest.yaml`](../migration/nexus-capability-manifest.yaml) |
| Nexus 248 个 exact feature ID 的唯一 disposition | `../migration/nexus-feature-disposition.yaml`；index SHA256 `42e25aa1d645dfe27ada703f94e52bd14cb1fc805b9b27f4cddf38c4ed12e08e` |
| 来源事实与许可 | [`../market-reference.md`](../market-reference.md)、[`../VENDOR.md`](../VENDOR.md) |

状态允许值：`proposed | design | ready | implementing | contract_review | verifying | blocked | done | deferred`。

## 2. 里程碑

| 里程碑 | 开发者闭环 | 核心 Item | 状态 | 退出门 |
|---|---|---|---|---|
| M0 需求与关键决策冻结 | 能清楚回答做什么、不做什么、安全和发布承诺 | 全局 | `in_review` | D-01～D-13 已确认；P0 矛盾消除；需求有可验收 owner |
| M1 架构与可执行基线 | 能按 Item 找到 Contract、Behavior、Work Order、路径和验收命令 | 01 | `in_progress` | 架构、SSOT、30 个 Item 三文件、原子 Work Order、覆盖清单、来源/许可清单、项目 AGENTS 完成 |
| M2 安全模型调用纵切 | 独立 App 安全保存凭据和产品数据，并得到可恢复 typed result | 02～06、24、27 基础 | `planned` | Host handshake、Credential、Model、Session/Operation/Resource、AppData、Function、Mock/clean consumer 通过 |
| M3 安全 Agent 纵切 | 在授权根内读改文件/跑命令，审批、崩溃与对账语义成立 | 07、08、10、12～14、16 core | `planned` | 安全 evaluator、before-mutation checkpoint 和 Host enforcement 先于写/命令；minimal-agent 完整闭环 |
| M4 规划与上下文控制 | Plan/Build、TaskBoard、rules/ignore/compaction 可恢复 | 09、11 | `planned` | Exit Plan 前零写；DAG snapshot；嵌套规则和压缩证据通过 |
| M5 深度控制与编排 | Hook 可阻断、文件可 rewind、子 Agent 权限为父真子集，Session 可精确投递 | 15～17、24、29 | `planned` | Hook/Checkpoint/Subagent/Delivery/trace 的安全、恢复、摘要与并发行为通过 |
| M6 五域、扩展与数据端口 | Character/Memory/Skill/Tool/MCP/Plugin 可管理并可执行；App driver 可安全查询数据 | 18～22、28 | `planned` | Admin CRUD + 精确 ref + Mock parity + Agent 绑定 + DataSource conformance 通过 |
| M7 Artifact 闭环 | ResultResource 可进入 Intake 并晋升/变更/回退 Artifact | 23 | `planned` | 核心类型、关联、发布、mutation、Harvest 与统一权限 owner 通过 |
| M8 Adeptify 替换与 1.0 RC | clean consumer 与四个 Adeptify 消费者都切到 Prologue 单一调用链 | 01、24、27、30 + 全部 P0 | `planned` | AC-1～25、包清洁、安全门、API Report、Flyleaf-shaped local-first conformance、四消费者迁移、Nexus capability manifest 全关闭、无旧 owner/双写 |
| V1.x | Headless、后台、advanced providers/agent/extension | 03/04/09/11/14/15/17/20/21/25 的 P1 | `deferred` | 另立 release gate |
| P2 | 云沙箱、多人 scope、远程市场、computer use 等 ports | 22/26 | `deferred` | 不进入 V1 可达执行路径 |

## 3. Item Registry

需求 ID 的详细原文以 `requirements.md` 为准。下表中的“覆盖”是 owner 映射，不复制需求内容。

| Item | Outcome | 覆盖 | 依赖 | 目标 | 状态 | 关闭证据 |
|---|---|---|---|---|---|---|
| ITEM-01 repository-governance | 独立、可安装、可测试、可发布的单包多入口 SDK、Quick AI App composition 与治理门 | G1～G8；N1～N6/N8～N10；R-06/R-07；O-03/O-04；KIT-01～KIT-06；DX-01～DX-03；TRC-01～TRC-03；AC-1/2/5/6/12/15/16/19/20/24（KIT/AC-5/AC-24 integration primary）；AC-13 integration consumer | — | M1/M2/M7/M8 | `design` | 待实现 |
| ITEM-02 runtime-host-storage | App/owner 隔离、Host 握手、CAS、SecureContent 与稳定底座 | R-01～R-05；SEC-01/06；REL-01；R-09 P1 real multi-process conformance | 01 | M2/V1.x | `design` | 待实现 |
| ITEM-03 model-credential-usage | 多 Provider、opaque credential、流式调用、能力/费用与显式 failover | M-01～M-10/M-10b；U-01；ADM-07；SEC-01/SEC-04；REL-05 | 02；联网依赖 12 | M2/V1.x | `design` | 待实现 |
| ITEM-04 session-operation-resource | Durable Session/Operation/Attempt/ResultResource/事件与 replay | S-01～S-10；SEC-05/SEC-06；REL-01～REL-03/REL-05/REL-06 | 02 | M2 | `design` | 待实现 |
| ITEM-05 contract-product-function | App Contract 与 typed Product Function | F-01～F-04；KIT-02、DX-01/DX-02 consumer；F-04 Agent/Function shared Session/Resource conformance | 03/04/06/08 | M2/V1.x | `design` | 待实现 |
| ITEM-06 admin-registry | 十类资源统一 CRUD/CAS/owner/mock 管理合同 | ADM-01～ADM-10；GAP-01；SEC-14 | 02 | M2→M7 | `design` | 待实现 |
| ITEM-07 agent-start-input | Start/Continue 精确执行指定与冻结 resolution receipt | §5.6.1；GAP-02；AC-14；SEC-15 | 03/04/06/12 | M3 | `design` | 待实现 |
| ITEM-08 agent-loop-control | Agent loop/continue、生命周期、统一流事件与预算 | A-01/A-01b/A-02/A-03/A-22/A-23 | 03/04/07/10/14 | M3 | `design` | 待实现 |
| ITEM-09 taskboard-modes | TaskBoard、Plan/Build/Ask/Debug、Exit Plan、Todo | A-04/A-05/A-07/A-08/A-08b/A-09/A-09b/A-09c/A-29；AC-18 | 08/10/12 | M4/V1.x | `design` | 待实现 |
| ITEM-10 hitl-effect-reconcile | PendingInput、DecisionGate、one-shot approval 与 Effect Ledger | A-10～A-13；AC-3/4；SEC-05 | 04/12 | M3 | `design` | 待实现 |
| ITEM-11 context-instructions-compaction | ContextPack、层级 rules、ignore、compaction、切换/导入导出 | A-14/A-15/A-15b/A-25/A-25b/A-26～A-28/A-30 | 03/04/08/13/15 | M4/V1.x | `design` | 待实现 |
| ITEM-12 policy-sandbox | Sandbox × Approval、姿态、规则层级、硬拒绝与 Host enforcement | A-16/A-17；P-01～P-08（含 P-04b/P-04c）；H-07/H-08；T-20；AC-7/8；SEC-02/SEC-03/SEC-04/SEC-08/SEC-10/SEC-11/SEC-15 | 02/06 | M2/M3 | `design` | 待实现 |
| ITEM-13 authorized-root-command | opaque root、文件/命令/diff/mutation queue、本机上下文 | H-01～H-06/H-09/H-11；T-04b/T-05/T-05b/T-11/T-16；REL-04/REL-06 | 02/12；file commit activation→16/24 secret scan | M3/V1.x | `design` | 待实现 |
| ITEM-14 tool-runtime | Tool registry/执行/prepare-confirm/网页/并行/AskUser/大结果；P1 web-search 使用独立 exact Provider/config 与 Host network gate | T-01～T-04/T-06～T-10/T-12～T-15/T-17/T-18；A-24；KIT-02/DX-02 consumer | 04/10/12/13 | M3/M5/V1.x | `design` | 待实现 |
| ITEM-15 hooks | 确定性生命周期 Hook 且不能提权；P1 user/compact/subagent/task catalog 与 http/prompt handler 独立 gate | HK-01～HK-08（含 HK-07b）；ADM-09；AC-9 | 08/12/14 | M5/V1.x | `design` | 待实现 |
| ITEM-16 checkpoint-rewind | Session 隔离的文件 checkpoint/rewind 与 receipt 关联 | CP-01～CP-04；REL-04；AC-10；SEC-12 | 04/13/14；CP-04→23 | M5 | `design` | 待实现 |
| ITEM-17 subagent-orchestration | Worker/Subagent/Branch/Synthesis/多 Agent、权限岛与 external-agent consumer | A-06/A-18～A-21/A-32/A-35 consumer；AC-11/17 | 08/09/11/12/14；P2 external→26 | M5/V1.x/P2 | `design` | 待实现 |
| ITEM-18 character | Character CRUD/版本/绑定/协作与 default executor | C-01～C-08；ADM-01 | 06/07/09/17 | M6 | `design` | 待实现 |
| ITEM-19 memory | Memory CRUD/query/scope/injection/delete-retention/export 与 Memory→Artifact exact relation | MEM-01～MEM-07（含 MEM-02b/MEM-06b）；ADM-05 | 02/06/11 | M6/V1.x | `design` | 待实现 |
| ITEM-20 skill | finite recipe 与 Skill package manifest/discovery/intent/权限岛/INLINE/FORK/plugin | SK-01～SK-13；ADM-02；KIT-02/DX-02 consumer；AC-17 | 06/07/11/12/15/17 | M6/V1.x | `design` | 待实现 |
| ITEM-21 mcp | MCP server CRUD、transport、tool snapshot/auth/policy/resources/prompts | MCP-01/MCP-01b/MCP-02～MCP-07；ADM-04；SEC-07 | 03/06/12/14 | M6/V1.x | `design` | 待实现 |
| ITEM-22 plugin-extension | 本地 Plugin 生命周期、权限 diff 与动态 Tool | PL-01～PL-05；ADM-10；SEC-13 | 06/12/15/20/21 | M6/P2 | `design` | 待实现 |
| ITEM-23 artifact-intake | 通用 Artifact registry、CRUD、mutation、Intake/Harvest/Tool | AR-01～AR-09；T-19；ADM-06 | 04/06/10/14/16/19 | M7 | `design` | 待实现 |
| ITEM-24 observability-quality | trace/audit/error/privacy/eval/card/completion evidence | O-01/O-02/O-05～O-08；A-37；CARD-01；SEC-09；REL-06；TRC-01～TRC-03 | 从 M2 横切全部 | M2→M8 | `design` | 待实现 |
| ITEM-25 headless-background-harness | Headless、后台/cron、通知、Harness、personal Workspace | R-08；A-31/A-34/A-38；WS-01 | 02/04/08/12/17 | V1.x（D-06 待确认） | `design` | 待实现 |
| ITEM-26 p2-ports | 云/远程沙箱、worktree、computer use、多人 scope、Feed、External Agent、Destination 与 Sync ports | A-33/A-35；H-10/H-12；WS-02～WS-04；FEED-01；DST-01；SYNC-01；PL-03 的远程部分 | 04/12/17/20/22/23/24/25 | P2 | `deferred` | 只冻结 port/ADR，不实现 |
| ITEM-27 app-data-store | App-owned typed collection、SecureContent、atomic batch、migration/export/purge 与 Flyleaf-shaped local-first conformance | APP-01～APP-08；REL-01/REL-06；AC-21；KIT-01/KIT-03/KIT-05/KIT-06、DX-01/DX-03 consumer；G9 | 01/02/04/05/06/08/12/13/16/24 | M2/M8 | `design` | 待 AppData 实现、Flyleaf-shaped build/test conformance Work Order 与追踪审计 |
| ITEM-28 data-source-query | App/plugin driver、schema inspect、受控 query/mutation、ResultResource lineage | DS-01～DS-10；AC-26 | 02/03/04/06/10/12/14/21/24/27 | M6/P1 | `design` | 三文件已完成；待 Work Order/追踪审计 |
| ITEM-29 session-delivery | exact recipient、durable request/handoff/response receipt 与 TaskBoard 投影 | DLV-01～DLV-10；AC-25 | 04/08/09/10/12/17/24 | M5 | `design` | 三文件与 P0/P2 Work Order split 已完成；待重签/追踪审计 |
| ITEM-30 adeptify-compat-migration | 可删除 compat、四消费者 cutover、数据迁移与 Nexus capability mining | MIG-01～MIG-10；G8/G10；DX-03；TRC-01/TRC-02；AC-20/22/23；AC-19/24 consumer evidence | 01～25、27～29（按切片） | M8 | `design` | Nexus 248 exact design disposition 已完成；实现、consumer 与 drop-negative evidence 尚未关闭 |

### 3.1 跨 Item 集成的唯一 primary owner

| Integration / AC | Primary owner | Consumer-only Items | 唯一关闭规则 |
|---|---|---|---|
| `KIT-01`～`KIT-06`、`DX-01`～`DX-03`、`AC-24` Quick AI App | ITEM-01：preset、composition truth、starter matrix、App adapter、TestKit→Tauri Host swap | ITEM-02/05/14/20/27/30 只提供各自模块或 consumer evidence | `CTR-ITEM-01-006/007` + `BEH-ITEM-01-013/014` + `ACT-ITEM-01-011/012`；任何 consumer 不得创建第二套 preset/template owner |
| `AC-5` five-domain E2E | ITEM-01：example root、composition 与 end-to-end evidence | ITEM-18～23 只拥有领域 Contract、repository/handler 与 example fragment；该 E2E 同时向 ITEM-06 primary 的 `AC-13` 提供 integration evidence | `CTR-ITEM-01-008` + `BEH-ITEM-01-015` + `ACT-ITEM-01-013`；领域 Item 不得分别修改 root；`AC-13` 的 Admin/Agent 同 application-service primary owner 保持 ITEM-06 |
| `AC-19` clean package | ITEM-01 | ITEM-30 提供 Adeptify/checkout/import/dependency negative evidence | 两侧 evidence 汇入 ITEM-01 package Gate，不产生第二 AC owner |
| `AC-24` migration consumer proof | ITEM-01 | ITEM-30 只验证迁移后消费者复用 ITEM-01 starter/truth/Host-swap | ITEM-30 可阻塞 consumer evidence，但无权改写 preset、starter 或 capability truth |
| `G9` Flyleaf-shaped local-first conformance | ITEM-27：只拥有 build/test harness、synthetic fixture 与 conformance receipt | ITEM-01 仍是 `flyleaf-shaped-adapter` starter/template/capability truth 唯一 owner；其他 Item 只提供 exact public refs | `CTR-ITEM-27-013` + `BEH-ITEM-27-013` + `ACT-ITEM-27-011`；不扩大 Runtime facade，真实 Flyleaf cutover/Tauri evidence 仍归 ITEM-30 |

## 4. Critical path

```text
01 Governance
→ 02 Runtime/Host/Storage
→ 06 Registry + 04 Operation ledger + 27 AppData
→ 03 Model → 05 Product Function
→ 12 Policy evaluator + Host enforcement
→ 13 Authorized root/process
→ 16 before-mutation Checkpoint core
→ 10 Approval/reconciliation
→ 14 Tool broker
→ 07 StartInput → 08 Agent loop
→ 09 TaskBoard/modes + 11 Context/rules
→ 15 Hooks + 16 advanced Rewind + 17 Subagent + 29 Delivery
→ 18–22 Domains/extensions + 28 DataSource
→ 23 Artifact
→ 24/30/01 RC and migration gates
```

硬约束：ITEM-12 的 evaluator 与 ITEM-13 的 Host enforcement 未通过前，不得开放写文件、命令、网络 Tool。Observability/错误不是 M8 才补；ITEM-24 从 M2 开始随每个纵切同步落地。

## 5. 近期 Action Items

| Action | Owner | 前置 | 完成定义 | 状态 |
|---|---|---|---|---|
| ACT-001 确认 D-01～D-13 | 一骏 + Sol | 当前方案 | 决策写回 requirements/architecture，本文件解除阻塞 | `waiting_confirmation`（D-04 已确认） |
| ACT-002 修正 requirements 的实质矛盾、重复 alias 与缺失原子需求 | Sol XHigh | 当前审计 | v1.8 原子需求；P0 scope-only 与反向追踪缺口全部获得 owner | `completed_design`（279 个唯一需求 ID；P0 193 / P1 74 / P2 12） |
| ACT-003 冻结 Adeptify API/consumer/source inventory | Sol XHigh | D-01 | `VENDOR.md` + migration map + 源 commit/许可/复制分类 | `completed_design`（Adeptify 主基线、四消费者、CodePilot clean-room 与候选 vendor slice 已登记；实际复制仍逐 Work Order 登记） |
| ACT-003A 冻结 Nexus feature-level disposition | Sol XHigh | ACT-003 | source revision 的 248 个 exact `NX-*` ID 各出现一次，逐项有 disposition、target CTR/BEH 或合法 drop 证据 | `completed_design`（248/248；design gap=0；index digest 见 §1） |
| ACT-004 完成 30 个 Item 的三文件设计 | Sol XHigh | ACT-001/002 | 每项 plan/contract/behavior 的 API、状态、失败与 owner 无需执行者补设计 | `completed_draft`（30/30 三文件；待 Work Order/机器追踪与决策确认后冻结 ready） |
| ACT-004A 裁决执行就绪审计 X-01～X-09 | Sol XHigh | 架构/Item 合同 | owner、词表、拓扑和安全语义只有一个答案 | `completed_design`（当前机器审计无 design/source/priority/target/predecessor gap） |
| ACT-004B 为每个原子 Action 生成 Work Order | Sol XHigh | 对应 Item 冻结 | 输入/输出/CTR/BEH/文件 allowlist/fixture/命令/失败/交接/证据齐全 | `completed_design`（346 Actions → 388 Work Orders；AJV 388/388；648 predecessor refs stale=0/cycles=0） |
| ACT-004C 机器验证 requirement→CTR→BEH→WO→evidence | Sol XHigh | ACT-002/004B | 每个 P0 fail-closed；P1/P2 明确 gate/deferred；manifest、schema、compiler 与 evidence-set digest 固定 | `completed_design`（279 requirements → 406 exact links → 388 Work Orders；仅 implementation evidence 与未确认决策保持 blocked） |
| ACT-005 创建 package/toolchain skeleton | Luna Max | 一骏授权开发；ITEM-01 `ready` | build/typecheck/lint/test/API report/package smoke | `blocked`（未授权且 Luna 不可用） |
| ACT-006 M2 Model vertical slice | Luna Max | 01/02/03/04/05/06 ready | clean consumer + Tauri Host + recovery evidence | `blocked` |

## 6. 设计阻塞决策

推荐值不是已确认值。未确认前，受影响 Item 不得进入 `ready`。

| 决策 | 问题 | 推荐值 | 阻塞 Item |
|---|---|---|---|
| D-01 | 是否签名级兼容 Adeptify SDK | 不承诺 442-symbol 永久 drop-in；提供由四消费者反推、整体可删除的 `@prologue/adeptify-compat` | 01/30/M8 |
| D-02 | 首版 OS 范围 | macOS P0；Windows/Linux 保证 Contract 可实现，后续实装 | 02/12/13/16 |
| D-03 | npm 名称/发布 | 单包 `@prologue/sdk` 多 subpath；先 internal/private RC | 01 |
| D-04 | Adeptify proprietary 源码复制/改造/再发布授权及 Prologue 许可证 | **已确认**作者授权；当前 private/proprietary RC，公开许可证另行评审 | 已解除；vendor-in 仍需逐文件登记 |
| D-05 | V1 Artifact 必选类型 | Goal/Task/Knowledge/Material/Note + 可扩注册表 | 23 |
| D-06 | Headless Host 是否 P0 | 保持 P1；P0 真实安全证据由 Tauri thin consumer 提供 | 01/13/25/AC-6 |
| D-07 | P0 Provider 集合 | OpenAI、Anthropic、通用 OpenAI-compatible（含 DeepSeek fixture） | 03/M2 |
| D-08 | P0 命令模型 | Host 只允许 executable+argv；任意 shell 延后到真实 sandbox 下 | 12/13/14 |
| D-09 | P0 sandbox 强保证 | macOS OS/process enforcement + workspace root + no network；软规则不能称 sandbox | 02/12/13 |
| D-10 | P0 多 Character/Subagent 是否要求真并行 | P0 支持 Board/权限岛/独立上下文，可串行；同工程并行为 P1 | 09/17/18 |
| D-11 | 1.0 是否要求当前矩阵 279 项中的全部 193 个 P0 | 是；alpha 按纵切发布但不改 P0，1.0 全部通过；新增/改期必须更新计数与 trace manifest | 全部/M8 |
| D-12 | V1 是否内置 LangGraph/Mastra 类通用 durable workflow graph DSL | 不内置；V1 保持 App-owned finite state/workflow，复用 Product Function、Agent、Operation、Checkpoint 与 AppData；通用 graph DSL 作为独立 P1/P2 Item 评估 | 05/09/25/KIT |
| D-13 | Collision 现有 in-memory MCP 如何迁移 | 推荐保留为受信任的 process-local attachment：公开配置只存 descriptor ref/fingerprint，callback/object 仅在 Runtime composition 期挂接，统一经过 Tool broker/Policy/Approval/Effect；禁止 Plugin attach、持久化 callback、stdio/HTTP 静默 fallback 与 unknown 自动重放 | 21/30/MIG-05（待一骏确认） |

### 6.1 跨 Item 裁决

以下表是 [`execution-readiness-audit.md`](./execution-readiness-audit.md) 所列 X-01～X-08 的当前裁决；审计原文保留当时快照，不作为实时状态。

| ID | 唯一裁决 | 状态 |
|---|---|---|
| X-01 | Effect class 统一为 `safe_read / mutating_local / mutating_external / user_visible_effect / unknown`；ITEM-10/12/14/15/21～23 只消费这一词表 | `resolved_design`；待逐 Item Contract 复扫 |
| X-02 | ITEM-04 唯一拥有 canonical event journal/sequence/cursor/backpressure；各领域拥有错误码，ITEM-02 拥有 error shape，ITEM-24 只拥有聚合 catalog 与 telemetry/audit projection | `resolved_design`；待 Work Order owner 检查 |
| X-03 | ITEM-13 只拥有 Host/application file/process ports；`packages/sdk/src/tool/adapters/builtin/**` 全部归 ITEM-14 | `resolved_design` |
| X-04 | Remote catalog Contract 与唯一 port 文件归 CTR-ITEM-22-009；ITEM-26 只可用 ADR 扩展 P2 transport/attestation | `resolved_design` |
| X-05 | 依赖顺序为 ITEM-10 Effect/Approval → ITEM-14 Tool broker；SSOT critical path 已修正 | `resolved_design` |
| X-06 | ExactRef kind 统一 lower-kebab-case；public command 不接受 owner principal，Runtime 派生 OwnerScope | `resolved_design`；待全仓词表扫描 |
| X-07 | Plan 允许 ITEM-03 Provider model transport，但禁止 write/command/Tool 或 Host network effect；两类计数分开 | `resolved_design` |
| X-08 | P0 file commit 强制绑定 before-mutation checkpoint；Checkpoint core 前移到 M3，创建/验证失败则零写入 | `resolved_design`；待 ITEM-13/16 联合 Contract 冻结 |
| X-09 | Work Order 必须声明单一 `deliveryPriority` 与 `releaseTarget`；P0 提交边界不得混入或依赖 P1/P2 输出。已将 ITEM-02 real multi-process lease、ITEM-03 usage query/local endpoint、ITEM-05 fallback/F-04 E2E、ITEM-09 ask/debug 拆为独立 P1 Action；对应 P0 facade 不导出或依赖这些能力 | `resolved_design`；等待 01～30 Work Order 按新 Action 重签并由 trace compiler 校验 |

## 7. v1.8 已冻结的需求归一化规则

以下已反映在当前 requirements / architecture / Item design 中，不是待执行的产品代码任务；后续改变任一规则必须同时更新需求计数、owner map、Contract/Behavior、Work Order 与 trace manifest：

- `M-10/M-10b`、`A-24/T-14`、`O-05/S-10`、`O-08/CARD-01`、`T-05/T-11` 合并 owner 或设为 alias。
- `GAP-01～15` 只作为历史 alias，不拥有独立状态。
- 混合发布优先级必须拆成独立需求 ID：`HK-07/HK-07b`、`MEM-06/MEM-06b` 分别拥有 P0/P1 Contract、Behavior、Work Order 与 release gate。
- 新增 rate-limit 原子 ID；明确 P0 Provider 数量、Artifact 类型、OS/toolchain、事件 backpressure/cursor、schema migration/corruption、ResultResource GC、checkpoint 文件边界与性能基线。
- “build 是默认模式”不等于获得写权限；仍与 sandbox/approval 求交。
- `org` policy source 在 V1 改称本地 `managed` source；多人 org 身份仍为 P2。
- `ownerSubjectId` 是 P0 安全身份；P1 Workspace 是聚合实体，二者不混用。
- AC-4 改为“确定已执行的不重放；结果不确定进入 reconcile，绝不自动重放”。
- AC-6 若 D-06 保持推荐值，真实 S3 由 Tauri thin consumer 验收，脚本只证明 Mock contract。
- Nexus 的处理单位是 capability，不是产品目录；每项必须有源码/测试/消费者证据和 `vendor | reshape | app-owned | drop` 结论，只有 UI/Shell/产品 Owner 可因产品退休直接 drop。
- AppData、Session Delivery、DataSource 与四消费者迁移分别由 ITEM-27～30 拥有；不得继续塞进 ITEM-01 或内部 storage port。

## 8. 状态与关闭规则

- 状态只在本文件更新；Item 文档不写“当前进度”。
- `design → ready`：三份 Item 文档已由 Sol XHigh 冻结，全部 blocking decision 已关闭，依赖 contract 已稳定。
- `ready → implementing`：主 Session 分配给 Luna Max，并限定 Action/文件边界/验收命令。
- `implementing → contract_review`：实现需要改变 public/port contract、状态机、安全或恢复承诺。
- `implementing → verifying`：实现与自测完成，交给 Sol XHigh 审查。
- `verifying → done`：requirements → contract → behavior → tests → evidence 全链绿色，Mock parity 与消费者证据成立。
- `done` 后 contract 改变必须新建 change record 或新 Item，不在旧证据上覆盖。
- 当前执行环境未提供 `gpt-5.6-luna/max` 时，任何 Work Order 即使设计完整也不得标记 `dispatchable` 或推动 Item 进入 `implementing`；不得静默换模型。
