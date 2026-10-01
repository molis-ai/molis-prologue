# 切片

这里存放现役开发切片。一次只能有一份文件标记为 `active`。

每份切片保持短小，至少写清：

1. 用户完成后能做什么。
2. 当前问题与证据。
3. 完整调用链和唯一 owner。
4. 包含、不包含与允许修改路径。
5. 正常、失败、取消和必要恢复行为。
6. 验证命令和完成标准。

## 完成证据的下限

每一刀必须有一个**真实可运行的消费者入口**：`packages/sdk/test/*.live.test.ts` 或同等脚本，只走 `@prologue/sdk` 公开入口，跑在真实 Host 上（真实网络、真实磁盘、真实进程）。

内存假 Host 只能证明状态机和拒绝路径，**不算完成证据**。缺 Key 或缺环境时真实证据没跑，切片里必须写「未跑」，不得用跳过或 Mock 顶替。

## 现状

- [`s1-openai-compatible.md`](./s1-openai-compatible.md)、[`s1-anthropic-compatible.md`](./s1-anthropic-compatible.md)、[`s2-readonly-agent.md`](./s2-readonly-agent.md)：done。这三刀是 V1 / V2 的验证记录，不是队列上某一项的完整落地。
- [`model-reasoning-effort.md`](./model-reasoning-effort.md)：done（2026-09-30，对照别家 harness 补缺第 1 项：推理力度旋钮；Provider 侧接受与否未跑）。
- [`workspace-secret-scan.md`](./workspace-secret-scan.md)：done（2026-09-30，对照别家 harness 补缺第 2 项：写前扫密钥）。
- [`session-app-entries.md`](./session-app-entries.md)：done（2026-09-30，对照别家 harness 补缺第 3 项：App 自有条目）。
- [`agent-model-switch.md`](./agent-model-switch.md)：done（2026-09-30，对照别家 harness 补缺第 4 项：中途换模型）。
- [`host-enterprise-network.md`](./host-enterprise-network.md)：done（2026-09-30，对照别家 harness 补缺第 5 项：企业网络只经 Host）。
- [`agent-streaming-tools.md`](./agent-streaming-tools.md)：done（2026-09-30，对照别家 harness 第 6 项：流式边收边跑；未声明工具的整批拒绝改成逐条核名）。
- 对照清单第 7 项「本轮点名 Skill 注入」按用户指示跳过：它的价值在斜杠交互，归 App。
- [`mcp-rule-allow.md`](./mcp-rule-allow.md)：done（2026-09-30，对照别家 harness 第 8 项：MCP 工具按规则放行；不改代码，补真实 Host 证据与分册）。
- [`sandbox-grants.md`](./sandbox-grants.md)：done（2026-09-30，对照别家 harness 第 9 项：沙箱内点名扩权；OS 级放开随真隔离一起做，两台 Host 仍报 `absent`）。
- [`subagent-writeback.md`](./subagent-writeback.md)：done（2026-09-30，对照别家 harness 第 10 项：子任务后台化与父亲让出；顺手补上「已接受的注入不进 Agent 包」的旧缺口）。
- [`agent-sleep.md`](./agent-sleep.md)：done（2026-09-30，对照别家 harness 第 11 项：Run 内自节奏休眠）。
- [`context-micro-compaction.md`](./context-micro-compaction.md)：done（2026-09-30，对照别家 harness 第 12 项：旧工具观察微压缩）。
- [`evidence-turn-changes.md`](./evidence-turn-changes.md)：done（2026-09-30，对照别家 harness 第 13 项：Turn 级变更摘要）。
- [`memory-auto-promotion.md`](./memory-auto-promotion.md)：done（2026-09-30，对照别家 harness 第 14 项：自动记忆提炼与伪标记中和）。
- [`workspace-copy-root.md`](./workspace-copy-root.md)：done（2026-09-30，对照别家 harness 第 15 项：隔离副本）。
- [`coding-diagnose-after-write.md`](./coding-diagnose-after-write.md)：done（2026-09-30，对照别家 harness 第 16 项：写后诊断回灌）。
- [`observability-exporter-slot.md`](./observability-exporter-slot.md)：done（2026-09-30，对照别家 harness 第 17 项：exporter 槽）。
- [`host-lease-queue.md`](./host-lease-queue.md)：done（2026-09-30，对照别家 harness 第 18 项：多窗口锁与租约排队）。
- 对照别家 harness 的 18 项到此全部处理完（第 7 项按指示跳过）。
- [`research-scenario.md`](./research-scenario.md)：done（2026-09-30，队列第 16 段：研究场景验收；没有新功能项，只加真实 Host 上的验收）。
- [`data-workbench-scenario.md`](./data-workbench-scenario.md)：done（2026-09-30，队列第 17 段最后一格：数据工作台场景验收；没有新功能项，不改 SDK 代码，附一条待用户决定的读路径边界）。
- [`headless-scenario.md`](./headless-scenario.md)：done（2026-09-30，队列第 18 段最后一格：无界面 / 后台场景验收；没有新功能项，不改 SDK 代码，用真实无窗口进程）。
- 当前无 active 切片。

**下一项做什么看 [`requirement-order.md`](./requirement-order.md)**：从上往下第一个不是 `[x]` 的项。产品最终结果和验证里程碑见根目录 [`GOAL.md`](../../GOAL.md)。
