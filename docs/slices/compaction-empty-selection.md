# 显式空摘录的压缩语义

状态：2026-09-16，已授权实现的 Flyleaf 连续使用消费前置；实现及消费验收已通过。补充 compaction-retention.md 的空结果条款，其余合同保持。目标完成等级：压缩路径功能可用；真实 Tauri/M3 编码结果由 Flyleaf 父项验收。

## 问题与决定

真实 Flyleaf/M3 Adaptive + 8192 的第二次摘要正常 end，返回合法 `{"selections":[]}`，Adapter 和 SDK 均拒绝。提示同时要求只选必要事实、避免重复，却未定义没有新摘录时的表达。输出预算实际已是 8192，此次不是截断。

显式 `{ excerpts: [] }` 是一次有效选择：摘要器认为 older 中没有需要新增保留的原文。它不等于缺失结果、空文本或已证明不存在有用信息。选择充分性仍由摘要实现和真实任务验收负责；Runtime 不用随意抽取一行、生成占位摘要或另一模型掩盖这一判断。

## 主人、输入输出及硬边界

Context 拥有结果类型和逐字选择校验，Agent 拥有当前请求历史的候选与原子提交，Session 拥有持久执行账。公开结果联合类型不增加字段；明确的空 excerpts 数组允许返回零条 validated excerpt。非数组、缺失结果、空 string、条目空 text、越界和非原文仍拒绝。非空数组整批校验、来源及顺序保持。

Agent 只移除切点前可替换的 older；当前用户原话/已生效 steer、已有 retained、配方和最近完整工具批次继续按原规则保留。空选择也必须走同一真实 UTF-8 缩短检查、完整窗口预算、累计 retained 上限、父取消重查和原子提交。没有可替换旧段不调用摘要；没有真实缩短 skip；窗口不足失败。只在确实提交时发 compacted/replaced。Session 原始调用、结果、失败/取消终态不删，不重放工具，不持久化原生思考。

旧 `compact()` string 摘要路径仍要求非空正文。`renderContextCompactionResult()` 用于分支生成文字，空 excerpts 不能冒充有正文的摘要，仍失败并由现役 Session fork 语义记录 summary 缺失；分叉本身成功、历史继承不变。不增加状态或兜底 marker。

硬边界不可配置。可替换实现仍是 context-compaction；App 通过现有结果类型明确作出选择，无新配置；用户控制仍属于 App。无模型、预算、阈值、工具、Host、协议、存储或权限变更。

## 范围与执行

唯一生产 writer Grok CLI grok-4.6/xhigh，fresh context，在 /private/tmp/flyleaf-continuous-use/runtime-repair/prologue 实现。Main 负责合同、独立验收和集成。保留此前已正式集成的工具历史与原生续接实现。

允许生产：packages/sdk/src/context/core/compaction.ts、packages/sdk/src/agent/core/compaction-history.ts（仅本语义必要改动）。允许测试：packages/sdk/test/compaction-retention.test.ts、branch-summary.test.ts、新 compaction-empty.test.ts。不要改其他生产文件；需要时先报告具体依赖。不改 Worklog、正式仓、共享文档，不使用 Git、web、额外 Agent。

## 验收

- 公开 startAgentRun 经真实工具调用，先保留关键摘录、随后显式空选择：下一实际模型请求保留任务/纠正/摘录/近期调用结果，淘汰冗余旧记录，配对合法，事件账完整，无工具重复执行，运行继续完成。
- 首次选择也可显式空，不能用“必须已有 retained”的任意限制代替语义。无旧段及无实际缩短不发虚假 compacted、不空转。
- 缺失/非数组/空文本/坏摘录仍失败，原子性不变；取消摘要等待后迟到空选择不提交、无后续模型请求；窗口不足也不继续。
- 分支空 excerpts 生成不留下空 summary，继承完整；旧非空 string 与非空 excerpts 兼容。
- 测试调用生产或公开 Runtime，不写只验证声明/fixture 的测试。Main 独立用例先旧实现失败、后候选通过。

命令：./node_modules/.bin/vitest run packages/sdk/test/compaction-empty.test.ts packages/sdk/test/compaction-retention.test.ts packages/sdk/test/branch-summary.test.ts packages/sdk/test/compaction-tool-groups.test.ts packages/sdk/test/agent-compaction-public.test.ts packages/sdk/test/loop-compaction.test.ts packages/sdk/test/agent-native-continuation.test.ts；./node_modules/.bin/tsc -p packages/sdk/tsconfig.build.json。全仓已有类型错误不夹带修复。

## 开放限制

合法空选择不证明模型没有漏选。本次真实四条 older 已经由原生面板核对：CLI全文、测试调用、exit 1/19过3错的详细测试结果、Run failed 终态。当前任务原文已明确无编辑/测试失败/修复范围，但不能据此宣称所有失败细节均冗余；不得用结构测试替代选择质量。修复后真实 M3 必须完成已有 Worklog 任务并保住边界；失败按事实记录，不继续自动加预算或修 JSON。

## 候选验收（2026-09-16）

Grok writer 01a0a5d8-020e-7ed2-8397-04ae4423461d 已完成，exec38204结束0。5路径（2生产，其中history仅解释注释；3测试）。主会话对照完整生产diff和测试审查，无阻塞项。7个SDK文件79项回归及SDK构建通过；Main独立4项通过，其中首次空与已留摘录后空两项先在旧正式SDK失败，取消及分支兼容基线保持。实际请求包含任务/steer/retained、全请求工具配对合法，旧段淘汰、真实执行账结果无缺失/重复。日志 R/empty-runtime-check-0/1.log、empty-main-before/after.log。真实Tauri/M3待Flyleaf消费。

正式集成：R/integrate-empty-runtime.py --write 已执行5路径，正式SDK重建与Main4项再验证通过。不是Git提交；不得重跑基于旧内容的该integrator。全仓typecheck未重跑，旧已知诊断仍不宣称解决。

真实消费收口：2026-09-16，Flyleaf/M3在Adaptive/8192下多次显式空选择后继续，最终完成测试、README与四文件Git交付。当前用户原话/工具事实/旁侧文件保持，详见/Users/yijunwang/code/flyleaf/specs/flyleaf-v01/work-items/continuous-use/evidence/final-acceptance.md。历史偶发摘要失败不统称已修复；本项不保证选择器每次成功。
