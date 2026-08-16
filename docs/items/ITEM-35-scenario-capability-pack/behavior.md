# ITEM-35 Scenario / Capability Pack Behavior

`WO-ITEM-35-001-A` 已验收 Domain pack `sourceKind`：`local|fixed-git|catalog-draft|app-embedded`。未知字面为 `SCENARIO_PACK_INVALID_MANIFEST`。digest / codec / store 仍归 001 整页。

`WO-ITEM-35-001-B` 已验收 Domain pack memory `writePolicy`：`deny|explicit-only|policy-governed`。未知字面为 `SCENARIO_PACK_INVALID_MANIFEST`。digest / codec / store 仍归 001 整页。

`WO-ITEM-35-001-C` 已验收 Domain pack memory `scope`：`session|character|app|owner`。未知字面为 `SCENARIO_PACK_INVALID_MANIFEST`。digest / codec / store 仍归 001 整页。

## 1. 行为矩阵（对齐诉求）

| ID | 场景 | 必须行为 |
|---|---|---|
| `BEH-ITEM-35-001` | 无包 / 模块未装 | public subpath 已发布但 composition 未装配时，调用 facade 得到 typed `CAPABILITY_UNAVAILABLE`；模块已装配且尚无 pack 时 `list` 才返回空页。Agent 仍可按 Runtime 默认 / Character 运行；**不**假装已场景化 |
| `BEH-ITEM-35-002` | 内容-only 包 | 仅 contributions 合法；explain 标明非完整 execution profile；enable 只委托内容安装 |
| `BEH-ITEM-35-003` | 完整场景包 enable | requirement 满足后：策略剖面 + 内容 + Fleet/plan（若有）+ prompt/memory/startDefaults 生效；可审计 receipt |
| `BEH-ITEM-35-004` | coding vs research（或 data-analysis） | 同构 schema；explain 差分可观测；下游委托调用集差异符合 fixture |
| `BEH-ITEM-35-005` | 缺 Host/module | prepare 或 enable 失败；registry 无半套 enabled 状态 |
| `BEH-ITEM-35-006` | 硬边界对抗 | manifest 试图关 system-tooling/hard deny → `SCENARIO_PACK_HARD_BOUNDARY_VIOLATION`；Policy/Effect 路径不变 |
| `BEH-ITEM-35-007` | 编排中 crash | 不进入 enabled；reconcile 或 disabled+receipt；不双写、不丢 hard fail 证据 |
| `BEH-ITEM-35-008` | disable / 切换包 | 新 Start 不再解析旧包贡献；已冻结 Run 仍用旧 snapshot；无 silent latest |
| `BEH-ITEM-35-009` | 与裸 ITEM-22 插件并存 | 可同时存在；场景包 enable 不删除无关 plugin；冲突 ref 有确定 fail 或 CAS 规则 |
| `BEH-ITEM-35-010` | Mock parity | Runtime/Mock 同 validate 与状态机；Mock 不声称真实场景业务正确性 |
| `BEH-ITEM-35-011` | Character Fleet + 分角色 Skill Set | enable 后每个 member 对应 Character 绑定 **各自** skillSet；角色 A 的 skill 不自动出现在角色 B 的冻结 executor 中（除非 B 的 skillSet 也声明） |
| `BEH-ITEM-35-012` | Plan 配置 | planConfig 指定 plannerRole；`mode=plan` 时使用 planner Character；未 Exit Plan 批准前写文件/命令 Tool count=0（A-08/A-08b）；批准后可解析 builderRole |
| `BEH-ITEM-35-013` | 场景化任务拆分 | planIngestion 策略 ref / hints 只影响 ITEM-09 ingest 输入；不创建第二 Board；非法 plannerRole → enable 或 start fail closed |
| `BEH-ITEM-35-014` | TestKit fault / adversarial | 每个脚本化 owner outcome 都逐行驱动 production reducer；hard-boundary、half-install、CAS、unknown/crash mutants 必须被独立 oracle 杀死，不能以复制 production 常量自证 |
| `BEH-ITEM-35-015` | public / packed consumer | consumer 只从 `@prologue/sdk` 与 `@prologue/sdk/scenario-pack` 导入；未装配、空 catalog、已装 pack 三态可区分；tarball 中无 deep-import 依赖或未声明文件 |

## 2. 单 owner 与委托

1. ITEM-35 只拥有 **pack 记录与编排状态**。
2. Skill/Hook/MCP/Tool/Character/Memory/strategy **实现** 的写入永远在各自 Item。
3. 「场景化效果」= 各域启用结果的 **组合**；禁止 35 内部再实现一套 loop/Memory。
4. App 产品层可对 pack 做 UI/定价；不得要求 SDK 提供商店 API。

## 3. 诉求回归（评审用检查表）

启用本 Item 的设计评审时，必须能回答：

- [ ] 不装任何 Skill、只换 executionProfile/startDefaults/memory 时，是否仍算「场景差异」且可测？
- [ ] Fleet 是否支持「规划角色一套 Skill、执行角色另一套 Skill」且可证明互不串套？
- [ ] Plan 模式是否复用引擎 A-08/A-08b，场景只配 planner + 拆分偏好？
- [ ] App 能否只依赖标准 pack 结构扩展「数据分析」Team 而不改 SDK 内核？
- [ ] 用户是否理解：场景包增强体验，但不能关闭安全地板？
- [ ] 卸载后是否回到可预期的默认 composition？

任一项「否」→ 回 plan §0 改诉求或补 CTR，而不是用 Skill 文案补洞。
