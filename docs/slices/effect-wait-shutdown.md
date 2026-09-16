# 待审文件操作的 Runtime 关闭收口

2026-09-16 Flyleaf V0.1 真实消费回归。依据 runtime/bootstrap 的时限内关闭、session/run 任意阶段取消、agent/control 尚未派出取消和 effect-policy/pending 的唯一等待主人要求。不是新场景；此前已通过的强杀/重建证据不覆盖本次正常 shutdown。

## 事实与范围

Flyleaf 候选通过实际 Projects/Files/Coding/Diff、公开 adapter、真实 SDK 与 Node Host，read→write 产生完整待审文本 Review，原文件尚未改变。调用 adapter.dispose → runtime.shutdown 不返回：首轮120秒测试及清理超时；随后将该调用独立限制2秒再次复现。相同路径先允许写入并结束 Run，则关闭、重建和原 Review/Artifact 恢复全部通过。模型传输为受控协议，文件及持久存储是真实 Node I/O。

证据在 `/private/tmp/flyleaf-v01-completeness/flyleaf-inputs/test/coding-changeset-retention.test.ts` 及 `artifact-retention-sdk-shutdown.log`。最短已定位等待链为 runtime.shutdown 的 await run.cancel，Run.cancel 会等待执行 work。具体哪条待审等待没有收到撤销尚需独立 SDK 复现，不能仅凭调用栈假设修复点。当前 AskUser writer 持有 SDK 相关文件，先等其释放后取新基线；不并发改正式 SDK。

## 主人和行为

Runtime 负责关闭与停止新的派出；Run/Agent 原取消链唤醒工具及审批等待；Effect/Pending 负责取消未派出提案、持久原结论；Host 继续拥有真实派出回执。不能在 Flyleaf 先帮所有审批回答拒绝、伪造取消完成或增加另一份取消账。

关闭待审且尚未派出的写入应及时收口，目标文件零写入，原提案、Review、取消事实可按现有公开恢复口读取。已派出的不假装取消成功，仍遵循原对账规则；关闭后不续模型、不自动重放工具。重复关闭不制造重复记录/副作用。正常批准、拒绝、Stop、待审期限和普通 AskUser 继续沿原语义。

允许修改范围待 SDK 最短复现确认：composition/runtime 取消接线、session/run 或 agent 取消与工具等待窄口，以及 effect-policy/workspace 现有等待实现中必要的一处根因；不新增模块/通用取消服务、不改变权限、审批策略或 Host 协议。实现前补出精确路径与根因；测试使用生产公开路径，独立安装消费验收。

## 验收

最短 SDK 复现已确认同根因：公开 startAgentRun → 内置 write → awaiting-approval 后，Run.cancel 与 Runtime.shutdown 都超过300ms不返回；手动取消原 Effect 后立即收口。`tool/core/invoke.ts` 的审批等待只等 `effects.whenSettled`，没有传 Run 的 AbortSignal；`workspace/core/mutate.ts` 的 `abortForeground` 只记前台 command 的等待引用，文件写入未进入那条命令等待。不是 Host 写入慢，也不是 Flyleaf 留住 Run。

本刀冻结为既有 EffectChain.whenSettled 增加可选 AbortSignal，由 Effect 主人取消原尚未派出提案并持久后唤醒；ToolInvoker 仅转交当前 Run signal。等待结束移除当前监听和期限定时器，存储失败如实拒绝，不能伪造已取消。允许改 `effect-policy/core/chain.ts`、`tool/core/invoke.ts`、对应模块合同与 `test/effect-wait-shutdown.test.ts`；必要的批准/停止交错在原 mutator 派出复核中检查既有 aborted 标志，不增加另一份状态。公开 Effect 复核仍只接真实记录。

- 真实 Node 上待审 write→shutdown 有界返回；文件未写；重建仍读原完整提案与已结束等待，不请求新模型、不写文件，不能再次允许已取消提案。
- 同一路径允许/拒绝/显式取消、已完成关闭正常。关闭与批准交错按真实派出边界收口；若缺失回执仍标未知，不能重放。
- SDK 类型/相关行为检查/build、打包独立消费者通过。Flyleaf 两条实际保留/重建测试复验通过；真实 Tauri 关闭另由 Flyleaf 完成门验收。
