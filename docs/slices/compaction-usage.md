# 上下文整理请求的父 Run 用量归属

依据：Model 用量合同 `docs/product/requirements/kernel/model/usage.md`、Context 压缩合同 `docs/product/requirements/kernel/context/compaction.md`。当前消费者 Molis Work 的摘要器通过同一 Runtime 的临时 Session.startRun 请求模型；Runtime 总预算已经计入，但父 Agent Run 没有该回执，产品报告漏算。本刀只补这条归属。

ContextCompactor 的输入增加可选 `reportUsage({callId,receipt}) => Promise<void>` 窄口。摘要器转交同一 Runtime 已经结算的 usage-recorded 原回执，并在结束前等待。该窄口不执行模型、不记录 Runtime 总预算，不得用于伪造或重复消费外部账单；外部模型的统一预算归属不在本刀范围。现役无模型的摘要器和旧调用方无需提供或使用它，缺失回执保持未知，不能假定免费。

父 Agent loop 按真实 callId 去重，只加入本 Run 既有预算，发出 `compaction-usage-recorded`，通过原 Run 持久发布屏障保存。Runtime 总账继续由原模型请求写一次，不再写一次。正常、摘要无效或未缩短时都保留已经发生的用量；成功/未缩短事件带 usageRecorded 标志，仅说明摘要器交付了回执，不把其中的未知字段变成已知。取消后迟到回执不复活或改写父 Run，显示该操作统计不完整。保存失败沿原 Run 失败路径，不发布虚假完整报告。未缩短增加 compaction-skipped 可见结束事件，保留原上下文，不冒充压缩成功。

允许修改：context/core/compaction.ts（输入窄口）、model/core/types.ts（事件）、agent/core/loop.ts（预算与持久事件）、相关模块 README、相应公开 API/真实 Host 测试。无新包、存储、审批、权限、阈值、设置或任务账。摘要器仍可替换，是否调模型及选何模型由 App 决定；人看到的合计与来源归 App UI，未知/不重复总账/历史不可改写是硬边界。

验证：公开 startAgentRun + 同 Runtime 的真实子请求，父事件只转交一次、Runtime 总预算不翻倍、父预算超额拦截后续请求；摘要失败仍有回执、取消迟到不入终态；持久恢复保持回执。SDK typecheck/build/full regression，再打包到 Molis 实际依赖。Molis 正式 MiniMax 长任务触发整理后看合计与来源、保存报告、重启复核；没有这步不能报产品完成。

## 本次验证与消费边界（2026-09-21）

SDK build/typecheck 通过。公开 startAgentRun 定向验证同 Runtime 临时模型请求、父归属去重、Runtime 总账只加一次、父预算超额阻止后续请求、无效摘要保留已发生费用和取消迟到不改终态。最终全量 3254 项：3232 通过、2 个既有 DNS 安全拒绝失败、20 跳过；首次全量另有命令耗时断言失败，原测试单独及限制 worker=2 的全量复查通过，未放宽断言。

Molis 实际消费新 tarball（500 个 dist 文件一致）。正式 MiniMax 长任务整理 51 条模型可见记录后准确复述历史关键事实；输入 33318、输出 771、缓存读取 1664 的合计含 1 次整理请求。报告保存后正常重启，完整会话和报告逐项一致。另一次真人停止生效时整理已结束、主回答已开始，仅能证明整理后停止保留消耗，不声称覆盖真实整理中取消。旧轮没有整理回执仍显示不完整，不补造费用。完整产品证据和未完成范围继续记在 Molis 原 Coding spec，不以该切片替代其完整 Goal。
