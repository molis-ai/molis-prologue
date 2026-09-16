# 并发启动共用权限快照

2026-09-16 子任务摘要继承的双父并发验收在生产 Runtime 中失败：`policySnapshots.save → ScopedStorage.commit → MemoryStorage.plan` 报 `STORAGE_CONFLICT`，第二次启动看见版本 1 而预期 0。两个调用先读到同一快照不存在，然后同时按版本 0 写入。真实条件写存储的行为正确，缺的是快照保存的幂等处理。

权限快照沿用已有按规则与档位产生的引用，跨 Run 相同引用必须能共用。不能通过改快照 ID、去掉条件提交、串行整个 Run 或让测试错开启动消除竞争。Effect/Policy 仍拥有快照格式，composition 的存储接线只负责安全保存。

最小实现：首次按原条件提交；仅当存储返回 `STORAGE_CONFLICT`，重读目标引用并确认已有非墓碑记录时视作另一个调用已保存成功。不自动重试写入，不吞其他存储故障，重读不存在/墓碑/读取失败仍失败且不开模型。原有同引用跳过保存语义保持；不引入新锁、全局任务队列或新的 snapshot API。

范围：`packages/sdk/src/composition/core/runtime.ts` 中权限快照保存接线、`packages/sdk/test/policy-snapshot.live.test.ts`、必要的 `subagent-compaction.test.ts` 测试问题修复。后者必须保留真实并行启动，不得隐藏本竞争。

验收：用两次真实 Runtime 启动并在存储 get/commit 处制造两者都看见缺失的交错，两者成功返回且只有一条权限快照，加载内容与规则/档位相同；非冲突存储失败及冲突后仍无有效记录仍阻止启动，无模型请求。保留现有双父摘要隔离回归，独立安装包真实 Node 存储并发消费通过。完整类型、build 和相关回归通过。无产品权限、SDK 公共类型或 Host 存储协议变更。

根目录队列记录本项作为子摘要验收暴露的串行前置，不替换父子未知副作用合同。代码验证由主会话执行，候选不自动等于正式集成。

## 候选验证

保存接线仅在 STORAGE_CONFLICT 后重读并确认非墓碑记录；未改条件写或规则语义。完整类型/build 通过，权限快照11项、子摘要5项及其他相关回归通过。实际 npm pack 安装的 `policy-concurrency-node.mjs` 用真实 Node Host/磁盘并以 get 屏障制造两方均读缺失：2次提交尝试、两次启动成功、持久版本1、加载权限一致、2次独立模型请求。原基线同脚本第二次启动 STORAGE_CONFLICT；修后通过。未正式集成。
