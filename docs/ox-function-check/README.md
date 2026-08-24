# ox-function-check 功能层检查报告

> 只读检查产物，2026-08-22。检查对象：Prologue 仓库的**已实现部分与未实现方案**，从功能层面评估哪里过宽、哪里过严、实现对功能有何负面影响、还有哪些拓展空间。本目录是本次检查唯一新增内容；未修改任何生产代码、测试或既有文档。

## 总体结论（TL;DR）

1. **架构与安全内核质量高，但对外功能价值当前≈0。** 公开 API 面只有 2 个版本常量（21 个 subpath 全部 `unavailable`）；给 key 发不出一条请求、执行不了一条命令、写不了一个文件；Agent loop 整体缺位。唯一打通的危险操作是在 authorized-root 内读文件。
2. **最大的问题不是"宽"而是"严"的结构性反噬。** fail-closed/default-deny/no-shell 等安全姿态方向正确；真正卡死功能的是：工具调用被 preflight 一刀切禁用、上限无逃生通道、1208 份微切片 WO 的集成债、以及冻结锚漂移导致治理门在主干上 37 连败。
3. **过宽集中在信任链的"第二强制点缺失"。** usage/cost 信任自报值、审批无时钟级过期、MCP transport 仅验 ref 形状、delivery TTL/hop 无比较逻辑——共同模式是：契约写了约束，但没有一层真正执行它。
4. **最优先行动是打通最小 live 纵切**（单 provider 单模型真实发送），让已建成的管线接受真实流量检验；其次把散装硬上限收进 host limits 并解封 capability 门控。
5. **（第二轮补充）治理门已整体停摆**：check-docs 在 HEAD 上 522 处失败（335 份 WO 文件名语法违规 + 185 结构项 + 白名单/坏链接）；ITEM-05 run 阶段 75 个微步函数组装覆盖率 0/75；未实现方案的 owner 划分质量很高，但已出现"方案与已验收代码反向冲突"（wait timeout 语义）。

## 文档索引

| 文档 | 内容 |
|---|---|
| [01-implementation-status.md](./01-implementation-status.md) | 实现状态盘点：全局量化画像、"今天能干什么"问答表、36 Item 分域矩阵（●/◐/○）、流程与文档状态、测试失败清单 |
| [02-too-loose.md](./02-too-loose.md) | 过宽：13 组约束缺失/语义含糊发现（L1～L13），按严重度排序，附正面确认清单 |
| [03-too-strict.md](./03-too-strict.md) | 过严：A 产品约束过严（S1～S10）+ B 流程治理过严（P1～P5） |
| [04-negative-impacts.md](./04-negative-impacts.md) | 实现方式对功能的负面影响（N1～N9）：最后一厘米缺失、只写孤岛、时间戳字符串化、微切片组装债等 |
| [05-expansion.md](./05-expansion.md) | 拓展方向：解锁型 A1～A9 + 分域增值型 B + 流程吞吐 C + 过严项分类处置 D |
| [06-domain-appendix.md](./06-domain-appendix.md) | 六个域的深查明细附录：存储Host / 模型会话 / Agent内核 / 安全工具 / 五域扩展 / 编排交付外围 |

### 第二轮（2026-08-22，聚焦第一轮盲区与深度）

| 文档 | 内容 |
|---|---|
| [07-governance-and-release-chain.md](./07-governance-and-release-chain.md) | 治理与发布链深查：11 个门禁脚本盘点、check-docs 在 HEAD 上 522 处失败的四族分析、锚策略重构建议 |
| [08-function-run-assembly.md](./08-function-run-assembly.md) | ITEM-05 run 阶段组装态：75 个微步函数 src 内调用方 0/75 全悬空；管线断点与 blocked 根因 |
| [09-cross-domain-consistency.md](./09-cross-domain-consistency.md) | 跨域一致性审计：错误码无注册表、102 个 ExactRef kind、校验器复制粘贴文化、6 处新文档-代码漂移（含 D5 behavior 与已验收代码反向冲突） |
| [10-unimplemented-design-review.md](./10-unimplemented-design-review.md) | 未实现方案评审：ITEM-26/32/33/34/35/36 逐项 + 方案间矛盾扫描 + 提前/合并建议 |
| [11-admin-observability-testkit.md](./11-admin-observability-testkit.md) | Admin 覆盖率约 3/14、observability 只有内存 sink、TestKit 角色错位（生产代码 import testing 包） |
| [12-ox-check-cross-validation.md](./12-ox-check-cross-validation.md) | 与并行复验产物 docs/ox-check 的交叉验证：5/5 抽查属实、无事实冲突、功能层升权解读 |

### 第三轮（2026-08-23，插件化与当前增量）

| 文档 | 内容 |
|---|---|
| [13-plugin-architecture-and-integration.md](./13-plugin-architecture-and-integration.md) | ITEM-22 插件方案与真实实现差距、三类扩展 seam、代码边界、冗余校验文化、最小纵切建议 |
| [disposition-5752949f.md](./disposition-5752949f.md) | L/S/P/N/D/C 全部旧结论相对最新 HEAD 的逐项裁定与修复队列 |

## 检查方法

- 全局文档通读：roadmap v0.34、AGENTS.md、requirements/architecture 关键节、core-release-profile、wyj-verify 记录。
- 第一轮（横向）：6 个并行只读审查覆盖 20 个 Item 的 contract/behavior 与对应 src（约 60 个核心文件精读）+ Rust crates 抽样。
- 第二轮（纵向补盲，07～12 号文档）：主会话直查治理发布链 / ITEM-05 run 组装态 / 跨域一致性统计 / 未实现方案评审 / Admin-Observability-TestKit，并与并行产物 docs/ox-check 做交叉验证（5/5 抽查属实）。
- 动态验证：全量 vitest 运行两次（9151 用例）+ item-12 单测复现；check-docs/check-architecture 实跑；lockfile digest 独立复核；关键论断逐条回到源码核实（两轮合计 11 项高严重度论断全部属实）。
- 局限：ITEM-24/30 WO 级文档仅抽样；Rust crates 未逐行审读；未做 fuzz/压测；第二轮原计划的并行深查因 API 限流改由主会话完成，覆盖面以 grep 统计 + 定向精读为主。

## 一页速览：四类问题的代表样本

| 类别 | 最重的一条 | 证据 |
|---|---|---|
| 过宽 | usage/cost 完全信任调用方自报值，预算账本可被灌水 | model/domain/usage.ts:326-341 |
| 过严 | 工具调用在模型 preflight 被无条件禁用——adapter 里已写好的 tool-call 流式回放成为不可达代码 | model/domain/model-call.ts:520-528 |
| 负面影响 | execute 双侧 fail-closed 使整条建成的模型管线空转；SSE 解析器从未发过一个真实请求 | model/ports/network-host.ts:256 |
| 流程过严 | 1208 份 WO 微切片 + 冻结锚漂移 → 治理测试主干 37 连败、人工对齐 9/1208 无法收敛 | test/governance/* 失败清单、docs/wyj-verify/README.md |

> 本报告只陈述事实与功能层判断，不改写任何 Contract/roadmap 结论；对状态的权威认定仍以 `docs/items/ITEM-01-repository-governance/roadmap.md` 为准。
