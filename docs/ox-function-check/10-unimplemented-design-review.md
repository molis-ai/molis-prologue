# 10 未实现方案评审（第二轮）

> 评的是**方案本身**：这些尚未实现的 Item 一旦落地，会不会过宽/过严/与已实现部分对不上。逐 Item 结论 + 矛盾清单 + 优先级建议。证据 `path` 或 `path:#节`。

## 1. 逐 Item 评审

### ITEM-33 prompt-cache（P1，8 WO 全 blocked）
- **设计完整度：高，可直接开工（等 owner seam）。** contract 自我定位准确："target contract / not executable"；只给 `ModelCallOptions.promptCache?` 与 `UsageReceipt.promptCache?` 两个 additive optional 字段，明确禁止第二 facade/subpath/repository。
- 接口对得上：依赖的 ITEM-03 `UsageReceipt`、Anthropic adapter 已解析的 cache token（anthropic.ts:1630-1651）真实存在——**解析后丢弃正是本方案的接入点**。
- 过严风险小；过宽无；唯一疑问是"serialized-prefix breakpoint 由 ITEM-03 serializer 选择、caller 不能传"——把缓存断点完全黑盒化，高级消费者无法控制成本/性能权衡，建议留一个 P2 的显式 breakpoint hint 槽位。

### ITEM-34 memory-auto-refine（P1 default-off，9 WO 全 blocked）
- 设计完整度：中高。contract v0.2.0-draft 明确"冻结目标 closed contract 与 amendment 条件，不授权实现"；public target 钉死为 `runtime.memory.refinement` 单一 additive 扩展，禁止独立 subpath。
- 安全姿态正确：default-off / no-silent-write / hard-deny 三不变量 + manual_batch 门闩。
- 接口依赖链最长（ITEM-04 Operation opaque extension bytes + ITEM-19 candidate + ITEM-05 extractor + ITEM-12 policy），是典型的"上游全通才能开工"设计——建议为 extract→candidate 最小闭环开一条窄缝 WO，否则该 Item 会长期停在纸面。
- 过严风险：SelectionSpec/staged-disposition 全闭集设计使"用户自定义提炼规则"无处安放，P1 先这样是对的，但应在 non-goals 里显式写明，避免被当遗漏。

### ITEM-32 context-source（M7，整页 blocked）
- Contract version 已到 `1.0.0-rc.1`——**未实现却已 RC 版本号**，与 roadmap"001 整页 blocked"并存，版本语义超前于现实。
- provider 四分类 local-file/local-folder/public-web/connector 合理；connector P1 归位清晰。与 ITEM-23 的 promotion 边界（32 只产 Source、23 唯一拥有 promotion）在两份 contract 中表述一致，无双 owner。
- 过严点：`SOURCE_INPUT_DENIED` 对未知字面一律拒绝 + provider kind 闭集，未来新增 provider 类型（如 S3 bucket）需改核心词表——建议词表预留 registry 扩展位。

### ITEM-35 scenario-capability-pack（schema 先冻结）
- 三个 accepted WO 只交付字面分类器；digest/codec/store 明确 blocked 等 owner cut。方向（不唯 Skill、组合 Character+Plan+策略剖面）与 D-17/D-18 一致。
- 风险：**codec 未定导致包格式悬空**，而 ITEM-20 register-pack-blob 已经先走了 `contentRef: result-resource` 外置路线——scenario 包若另立 codec 将出现两套包体引用形态，建议 scenario 直接复用 skill pack 的 blob 模式。

### ITEM-26 p2-ports（deferred）
- defer 得彻底：contract 只定义 port 形状与错误族（P2_CAPABILITY_UNAVAILABLE 等十字族），明确"不定义 market、package registry"，fake 固定标 test_only/unavailable_for_production。抽查未见 P0 代码隐式依赖 P2 概念（delivery/ui-control 的 remote 位均为显式 unavailable）。**这是全部未实现 Item 中边界最干净的一份。**

### ITEM-36 plan-review-disposition
- 自我定位"无功能实现、3 个轻量 WO、避免建议被误当必做"——治理占位，无功能风险。唯一问题：plan-review.md 828 行建议的采纳状态散落在各 Item README，缺一张 disposition 总表（这正是 ITEM-36 要产出的东西，尚未产出）。

## 2. 方案间矛盾扫描

| # | 矛盾点 | 严重度 | 说明 |
|---|---|---|---|
| C1 | ITEM-35 包格式 vs ITEM-20 register-pack-blob | 中 | 如上——两套 contentRef 引用形态正在分叉 |
| C2 | ITEM-17 behavior（wait 带 timeout/afterCursor）vs 已验收 validator（FORBIDDEN） | 高 | 见 [09](./09-cross-domain-consistency.md) D5——不是方案间而是方案与存量代码的反向冲突 |
| C3 | ITEM-33 断点黑盒化 vs 成本敏感场景 | 低 | 见上 |
| C4 | specs/architecture-layer-corrections vs docs/items WO 体系 | 低 | 第二事实源残留（已完成未归档） |

未发现 ITEM-32/23 promotion、ITEM-34/19 write path、ITEM-33/03/11 owner 划分的双 owner 冲突——**owner 表设计质量普遍很高，矛盾集中在"新方案 vs 已冻代码"而非"方案 vs 方案"。**

## 3. 优先级建议

**应提前（杠杆效应）：**
1. ITEM-33 的 pure 部分（WO-001~004 vocabulary/codecs 不依赖外部 owner）——cache usage 归一是成本可见性的最快增量。
2. ITEM-19 query/search 的最小关键词实现——memory 无检索则五域演示价值减半。
3. ITEM-32 的 local-file/local-folder 两类 provider——ContextSource 是 M7 的入口能力且不依赖网络通路。

**应合并或砍：**
1. specs/ 三目录归档进对应 Item 的 plan.md 附注，删除目录（D23 精神）。
2. ITEM-36 尽快产出 disposition 表后关闭，避免 plan-review.md 长期处于"半采纳"模糊态。

**维持原判：** ITEM-26 继续 deferred；ITEM-34 等上游缝隙；ITEM-35 等 codec owner cut 但先对齐 skill blob 形态。

## 4. 总评

未实现层的方案质量高于实现层的组装进度：owner 划分几乎无双主、additive-only 的扩展纪律一致、安全默认值统一。真正的系统性风险只有一个——**方案冻结得越精确，与已验收存量代码的方向性冲突越难调和**（C2 为实证）。建议给所有 blocked contract 加一条元规则：开工前必须先做一次"contract vs 已 accepted 存量"的对账，冲突项走 contract review 而非默默绕过。
