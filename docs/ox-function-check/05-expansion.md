# 05 功能拓展方向

> 本文档回答：功能还能往哪里长。分两类：**(a) 解锁型**——设计/半成品已就位，接上一段即可释放存量价值；**(b) 增值型**——对标同类引擎（Claude Code / Codex / OpenCode / Pi 等）与目标场景的新能力面。每条注明落点 owner Item。

## A. 解锁型拓展（性价比最高）

| # | 拓展 | 已有基础 | 落点 |
|---|---|---|---|
| A1 | **最小 live send 纵切**：单 provider、单模型、无工具的真实网络发送 | wire 编码/SSE/digest/ledger 全就绪，只差 execute 放开 + 12-005 policy assert 闭合 | ITEM-03 012 系列 |
| A2 | **Prompt cache 接线**：Anthropic `cache_creation/read_input_tokens` 已解析但被丢弃，OpenAI `cached_tokens` 未采集；contract（ITEM-33）已冻结字段 | adapter 内接入点最清晰；先做 usage 归一即可产生成本可见性 | ITEM-33 + ITEM-03 |
| A3 | **工具调用 preflight 解封**：adapter 的 tool-call 流式累积/回放已实现，preflight 一刀切禁用（model-call.ts:520-528）——按 capability 三方交集放行即可打通 Agent 的核心回路 | ITEM-03 + ITEM-14 |
| A4 | **多模态**：capability 词表已预留 `"image"`（model-call.ts:91），三家 adapter 均 `input:["text"]` | ITEM-03 |
| A5 | **Reasoning/thinking 统一通道**：compatible `reasoning_content`→事件、OpenAI `reasoning_effort` 映射、Anthropic effort 写入均已存在，差 thinking block 解析与跨 provider 归一 | ITEM-03 |
| A6 | **HITL 中断恢复骨架启用**：waiting-input lease + continue-pending（resolved-input/committed-observations）+ retry-boundary 扩展点已在契约中（continue-agent.ts:624-626 当前显式拒绝，解封即用） | ITEM-07/08/10 |
| A7 | **可插拔 loop driver**：CTR-08-006 已把 turn 决策抽象为四字面；next-turn 信封已输出 continue/reconcile 二值决策——loop 落地时直接做成 strategy registry（复用 composition/strategy-resolution-port.ts 范式） | ITEM-08 |
| A8 | **compaction 策略注册表化**：现闭集 `extractive-v1|model-summary-v1` 可改为内置策略 + StrategyResolutionPort registry，避免未来自定义摘要必属 breaking | ITEM-11 |
| A9 | **Plan 上限参数化**：nodes/deps 挪入 hostLimits 配置留升级通道；同批收敛 S7 清单里的散装上限 | ITEM-09 |

## B. 增值型拓展（按域）

### Memory（ITEM-19/34）
- 向量检索落地：strategy 字面已预留 `keyword/full_text/vector/auto` 四值却无引擎消费——最小可用检索是 memory 从"存"变"有用"的关键。
- tag unique + 倒排索引；retention 目前仅 `until_explicit_purge`，可加 TTL/配额淘汰。
- ITEM-34 auto-refine 是完整的待建面（src 零文件）：manual_batch 提炼 + 规则抽取器是最安全的起点。

### Skill（ITEM-20）
- **兼容 Claude/Claude Code skill 包格式**（SKILL.md front-matter → manifest adapter）：register-pack-blob 把 body 外置为 `result-resource` ref 正好是入口；生态兼容比自建格式更快形成供给。
- 显式 loop 节点把"受控迭代"从禁环中豁免（有限次数 + budget 上界），覆盖迭代式工作流。
- skill 市场/catalog 复制 character catalog-source 模式。

### MCP（ITEM-21）
- OAuth/HTTP remote transport：contract 已设计 McpAuthPort/OpaqueEndpointRef（CTR-ITEM-21-004），是 MCP 生态的主流形态。
- refreshTools/health 应用服务；tool annotation → effect class 分级接入 Tool broker（snapshot-capability 字面已备），让 MCP 工具直接进入既有策略体系。

### Artifact / Character / ScenarioPack（ITEM-23/18/35）
- artifact 版本树/diff：mutation-intent 四件套骨架已在，补 confirm/revert 服务即可。
- character executor resolution（FrozenExecutorSnapshot 全缺）+ 经已钉入 snapshot 的 memoryPolicyRef 打通记忆连续性。
- scenario-pack codec 解 blocked 后直接复用 register-pack-blob 模式。

### 编排与交付（ITEM-17/29/25/26）
- WorkerQueuePort 已设计好 lease/fence 语义，可直接落地跨进程 worker；waitAny 升级为事件总线订阅模式。
- ITEM-26 已冻结 DestinationPort/OutboundEffectPort（webhook|email|message|app-callback）：push/webhook 通知有现成蓝本。
- delivery 补 response 关联闭环（accepted→responded 之后终态确认）与 dispatching→queued 回退边。

### 观测（ITEM-24）
- telemetry-sink 已是 Port 抽象，加 OTel exporter adapter 成本低；result envelope 已预留 `usage` 键，成本仪表盘数据源现成。
- secret-scan 规则集扩充为可注册规则表（当前硬编码 7 条）；redaction 从整包拒绝改为掩码+标记。
- health check 与公开 listErrors（006/007 blocked 中）。

### 存储/数据（ITEM-02/27/28)
- AtomicStore 加 collection-scoped window 或谓词下推，消除大 owner 全页扫描。
- 变更订阅/watch（journal primitive 已在，ITEM-04 event 未接存储层）；durable snapshot cursor 解决跨重启续扫。
- 明文 app-data at-rest 加密选项（SecureContent 已有 aes-gcm/keyring 底座）；跨 kind batch 事务。
- ITEM-28 DataSource 整层是最大空白：registry/driver/query/mutation 全 blocked，而对标引擎的 DB 查询工具已是标配。

## C. 流程层面的"拓展"（提高吞吐而非加功能）

1. **主链路纵切优先**：把 WO 入队从"信封字段完备率"改为"端到端能力闭合率"驱动——每个波次强制包含一条从 public API 到真实效果的纵切。
2. **状态投影两层化**：roadmap 保持唯一事实源，但机器生成一份人类可读的主链路看板，替代第 9 行的缩写记账。
3. **治理锚分级**：发布物字节级 digest 保留；活仓库日常状态改语义校验（结构/schema），消灭假阳性红灯（P3 根因）。
4. **人工确认批量化的安全边界**：wyj-verify 按 Item 能力簇批量确认，逐份深查只保留给 SEC-/Effect/恢复语义相关 WO。

## D. 过严项的分类处置建议

| 类型 | 例子 | 建议 |
|---|---|---|
| "暂时没实现"被固化成"永不可达" | 工具调用 preflight 一刀切（S1）、Plan 上限无 override（S3）、continue 只收 user-input | 解封为 capability 门控，不是放松安全 |
| 合理安全姿态但缺中间形态 | no-shell（S5）、deny-wins（S6） | 增加"受控解释器/shell profile"、"managed allow 例外层"规划位，保持 fail-closed 默认 |
| 散装小上限 | S7 清单 | 统一收进 host limits，带文档化升级通道 |
| 协议/迁移钉死 | protocol {1,0}、migration 0→1、provider 白名单（S8） | 白名单改注册表；migration catalog 允许声明式追加 |
| 错误零信息 | message===code（S9） | 公共面保持，Host 内部加结构化 detail 通道 |
