# 08 Product Function run 阶段组装态深查（第二轮）

> 第一轮只给了 ITEM-05"半条管线"的粗结论；本轮把 run 阶段的组装覆盖率、blocked 根因与限制项查透。证据 `path:line`。

## 1. 结论先行

**run 阶段的 75 个 `run-product-function-prepared-attempt-*` 微步函数，在 src 内的非自身调用方数量为 0/75——全部悬空。** 每个函数只被自己的测试文件调用（如 [test/item-05/run-product-function-prepared-attempt-dock.test.ts](../../packages/sdk/test/item-05/run-product-function-prepared-attempt-dock.test.ts)，976 行）。抽样验证：`dock/moor/twine/cleat/admit/apply/bound/read` 八个代表步的 src 内调用方计数均为 0。

对照 prepare 阶段：[prepare-product-function.ts:197](../../packages/sdk/src/function/application/prepare-product-function.ts#L197) 已真实组装 begin→freezeFunction→freezeContracts→inputWrite→modelResolve 五步并带失败终止处理。**prepare 组装完毕、prompt 持久化编排器存在（run-product-function-prompt.ts:236）、attempt 执行管线 75 块拼图一块未拼。**

## 2. run 阶段预期管线与现状标注

按 contract.md「Invocation algorithm」（contract.md §Invocation algorithm 与 limits）：

```text
prepared attempt（008-ATTEMPT/READY 已验收）
→ verify prepared fingerprint + one-shot run key        [008 系列, 函数在, 未组装]
→ resolve PromptBuilder use lease（builder identity, deadline ≤30s）[prompt-resolve/prompt.ts 在]
→ invoke builder → PromptBuilderOutputV1 outer wrapper 校验 [prompt-parse/encode/build/assemble 在]
→ delegate messages → ITEM-03 input-resolution + ModelCall [依赖 03-010/012 execute — fail-closed]
→ output 三级校验 syntax→schema→validator（issues ≤100, path ≤256）[compiled-schema-validation.ts 在]
→ result + terminal event 经 ITEM-04 commit             [008-WRITE/CLOSE/RECEIPT 函数在, 未组装]
→ terminal replay 零回调；retry 走 CTR-ITEM-04-008 新 Operation [008-RECOVER 在]
```

两处断点：(a) **75 个 attempt 微步无组装者**；(b) 管线中段依赖的 ITEM-03 ModelCall execute 双侧 fail-closed（见 [04](./04-negative-impacts.md) N1）。即使明天有人写出组装者，最后一公里仍然不通。

## 3. blocked 根因（读 WO 原文）

WO-ITEM-05-007 / 008 整页 `incomplete/blocked` 的登记原因（roadmap v0.34 第 9 行 + WO 页首）：等待 ITEM-03 的 010/012 系列（execute-intent 编译、Host network 命令、两阶段 prepare 消费半边）与 ITEM-12 permission-snapshot durable aggregate 关闭。即：**Function 的 run 组装被排在模型网络通路之后是刻意的依赖排序**；但反过来它也意味着——在 03-012 放开前，ITEM-05 的 165 个测试文件所保护的 75 个函数不会获得任何真实流量。

## 4. 过严 / 过宽（run 阶段特有）

过严：
- builder invocation deadline 硬顶 30s、issues max 100 且每条 path ≤256 字符（contract.md Invocation limits）：长输出结构化校验场景会截断诊断。
- retry 只允许 re-resolve Function policy 显式放行的字段（CTR-ITEM-05-017 Retry-override domain 闭集）——provider 瞬时故障重试时不能改任何输入，只能原样重发或新建 Operation。
- one-shot run key 绑定后，同 prepared attempt 无法二次执行（安全正确，但意味着 provider 超时后的恢复路径完全押注 reconciliation 流程可用——而该流程同样未组装）。

过宽：
- prepared fingerprint 的碰撞域由 canonical JSON digest 决定，未见长度/熵下限声明（contract.md Canonical JSON 节）；理论风险低但契约未钉死 digest 算法版本升级路径。
- PromptBuilderOutputV1 "outer wrapper" 校验与内部 messages 校验的边界描述依赖 behavior.md 矩阵，代码中 wrapper 解析分散在 prompt-parse/prompt-package 两处，单一权威不明确。

## 5. 对功能的净影响

ITEM-05 是"typed Product Function"卖点（S2 场景：定义 Function → typed 结果 → 重启回放）的全部载体。当前状态：**prepare 可走通（到 model resolve 为止）、run 完全不可用**。S2 场景今天对消费者不可交付；且由于公开面为空（[01](./01-implementation-status.md) §1），这种不可交付尚未被任何外部用户感知——问题被空 API 面屏蔽了。

## 6. 拓展建议

1. **先写组装者骨架再放开网络**：75 步不必逐个验收后才开始组装；建议按 contract.md 算法写一个端到端组装器（哪怕先用 stub model port），让管线形状尽早接受集成检验——这正是第一轮 N2/N5 的通用解法在本域的具体化。
2. **流式输出**：当前算法是"收完整个 Provider 输出→三级校验→一次性 commit"；SSE 状态机已支持增量解析，可增加 streaming result policy（partial result + terminal receipt 分离）。
3. **取消传播**：prepare 有 cancelPreparation/cancelled-signal（007-X/Y），run 阶段没有对应取消语义条目——长 function 运行无法中途取消，建议补 cancel-attempt 合同位。
4. **并行 Function**：use lease 每 builder identity 单租约的语义天然串行化同一 builder 的并发调用，多 function 并行需要 lease 池设计——宜在组装者定型前决定，避免返工。
