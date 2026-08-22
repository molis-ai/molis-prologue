# 12 与 ox-check 复验记录的交叉验证（第二轮）

> 本轮发现仓库内存在另一份并行复验产物 [docs/ox-check/](../ox-check/findings.md)（按运行时链路组织的 BUG/一致性复验，2026-08-22，登记 21 项）。本文对其做独立交叉验证：哪些我们复核属实、哪些与本报告互补、有无冲突。

## 1. 独立抽查结果：5/5 属实

| ox-check 编号 | 论断 | 我们的独立验证 | 结论 |
|---|---|---|---|
| F-03 | Tauri 适配器 SecureContentHostPort 两阶段方法硬编码 `HOST_COMMAND_MISSING` | [host/tauri/adapter.ts:1086-1105](../../packages/sdk/src/host/tauri/adapter.ts#L1086-L1105) beginStage/inspectStage/publish/listUnpublished 四方法全部直接 throw | ✅ 属实 |
| F-05 | 生产代码从 testing 包值级导入 | model/admin-registration.ts:49-59（`ADMIN_CONFORMANCE_EXCLUDED_HOST_CLAIMS`、`deepFreezeData`），全仓唯一一处 | ✅ 属实 |
| F-12 | mergeHostRequirements 两处逐字节复制 | `diff` 实测 capability-presets.ts:624-653 与 capability-truth.ts:473-502 **IDENTICAL** | ✅ 属实 |
| F-15 | purge 不清理关联行；ResultResourceSessionPurgePort 零调用方 | grep 全 src：该 Port 仅在定义文件出现，无任何消费者 | ✅ 属实 |
| F-17 | execute 时序 claim→promote(烧 use token)→拒绝字节，retry 无法补偿 | crates/prologue-host-tauri/src/model_network.rs:419-425 逐行核对：refuse_request_bytes→claim→promote→record_refuse→SEND_CLOSED | ✅ 属实 |

另复核其 F-02（policy-receipt 单跑 ≈1.9s 贴近超时线）：单测实测通过（1.79s），全量并发失败——负载敏感超时结论成立。**ox-check 的证据质量与第一轮报告同级，可放心作为第三事实输入。**

## 2. 两份报告的互补关系

| 维度 | docs/ox-function-check（本目录） | docs/ox-check |
|---|---|---|
| 视角 | 功能层：过宽/过严/负面影响/拓展 + 方案评审 | 缺陷层：BUG/契约一致/链路单向/边界完整 |
| 组织 | 按 Item 域 + 横切主题 | 按运行时调用链 A～F |
| 独有贡献 | API 面=2 常量、75 步悬空、check-docs 522 失败、时间字符串化、流程粒度分析、未实现方案矛盾扫描 | SecureContent 命令缺口(F-03)、SessionService 无租约(F-14)、SEND_CLOSED 补偿语义(F-17)、错误策略表四处重复(F-08)、类型倒置三组(F-06) |
| 重叠且相互印证 | 治理测试红灯根因（我方 P3/F-01）、lockfile 锚漂移（P3/F-13）、builtin 工具无 fence 总装（F-11 与我方 D 域"confirm 后无第三步"） | 同左 |

## 3. 冲突检查

未发现两份报告存在事实冲突。两处**口径差异**需要说明：

1. **测试失败计数**：ox-check 记"并发 14 文件 71 用例 / 串行确定性 8 文件 16 用例"；本报告两次全量取样为 12 文件 36 与 13 文件 44。差异来自机器负载与 vitest 并发度——双方共同结论一致：**失败主体是治理门 + 冻结锚漂移 + 负载敏感超时，产品域确定性缺陷极少**。
2. **"无 Blocker"判定**：ox-check 判无 Blocker（安全语义未被破坏）；本报告判对外功能≈0。两者不矛盾——代码内部质量高，但端到端通路未接通；前者是 BUG 视角，后者是功能价值视角。

## 4. 对 ox-check 发现的功能层放大解读

ox-check 的部分 P2 在功能视角下应升权：

- **F-03（SecureContent 命令缺口）**：意味着 ITEM-27 的 SecureContent 承诺在真实 Host 上不可用——AppData 的加密写入路径当前只有内存实现。这把 [01](./01-implementation-status.md) 中 ITEM-27"服务真实、出口缺失"的定性进一步收紧为"出口缺失且加密出口双重缺失"。
- **F-14（SessionService 无跨进程租约）**：S10（崩溃恢复）场景若双进程并发，CAS+幂等的收敛面宽于 lease+fence；在多窗口桌面 App（Tauri 典型形态）这是现实场景而非理论场景。
- **F-17（SEND_CLOSED 补偿）**：execute 放开前必须先补"claim/promote 已烧 token 后的自动对账发现机制"，否则每次网络放开初期的故障都会堆积成 reconciliation 存货。
- **F-11（builtin invoke 直连 FileReadPort）**：与 [02](./02-too-loose.md)/D 域结论合并后形成完整判断——工具执行的安全总装层（fence→invoke→receipt）是 M3 纵切的真正缺口，写类工具落地前必须先建。

## 5. 建议

1. 三份记录各司其职：roadmap（状态权威）/ ox-check（BUG 登记）/ ox-function-check（功能评估）；但 check-docs 白名单应同时纳入两个 ox-* 目录（见 [07](./07-governance-and-release-chain.md) §6）。
2. ox-check 的 F-01 四族根因分类可直接作为治理门修复的工单分解；建议把 F-13（lockfile 锚）列为第一个修复项——它一个锚污染了 7+ 个门禁用例。
3. 两份报告共同的元教训值得写进 AGENTS.md：**冻结式锚（digest、文件名语法、fixture 清单）必须配套"随仓库演化的再锚定流程"，否则 8 月的锚会在 9 月变成常态红灯。**
