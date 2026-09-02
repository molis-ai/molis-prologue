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
- 当前无 active 切片。

**下一项做什么看 [`requirement-order.md`](./requirement-order.md)**：从上往下第一个不是 `[x]` 的项。产品最终结果和验证里程碑见根目录 [`GOAL.md`](../../GOAL.md)。
