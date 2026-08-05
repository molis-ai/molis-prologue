# Prologue 文档导航

本文件只做**导航**，不承载事实。事实的唯一 owner 见下方「文档纪律」。

## 谁在什么时刻读什么

| 角色 / 场景 | 读什么 | 不读什么 |
|---|---|---|
| 任何工作开始前 | `AGENTS.md` → `requirements.md` → `architecture.md` → `development/ssot.md` → 当前 Item 三文件 → 当前 Work Order | plan-review、migration 细节 |
| 产品方裁决范围 | `requirements.md` §5 能力矩阵 + `development/ssot.md` §6 决策表 | Item 内部实现细节 |
| Sol 设计 / 评审 | Item `contract.md` / `behavior.md`、`coverage/` manifest、`plan-review.md` | WO 执行细节 |
| Luna 实现 | 对应 `work-orders/ITEM-XX/*.json` + 前置 contract | requirements 全量、plan-review |
| 主 Session 验收 | `ssot.md` + `coverage/requirements-traceability-audit.md` + WO evidence | — |
| 迁移 / 来源问题 | `migration/` + `VENDOR.md` | — |
| 评审建议 | `plan-review.md` | — |

## 文档纪律（轻量）

1. **事实只有一个 owner**：需求 → `requirements.md`；架构 → `architecture.md`；状态 → `ssot.md`；契约/行为 → Item `contract.md` / `behavior.md`；执行 → Work Order JSON；覆盖 → `coverage/` manifest；来源/许可 → `VENDOR.md` + `migration/`。其余文档只引用，不复制事实。
2. **新写 plan.md 不复制 WO 细节**：前置 CTR/BEH 列表、fixture、argv/cwd/timeout、handoff 清单只存在于 Work Order JSON；plan.md 只写范围 / 依赖 / 文件落点 / 退出门，并指向对应 WO。
3. **冲突规则**：requirements / architecture / ssot / Item 文档 / WO 冲突时，停止该 Item 并交由 Sol 更新设计文档，不自行选一个版本继续。
4. **状态只写在 `ssot.md`**；Item 文档不写“当前进度”。

## 目录地图

```text
docs/
├── requirements.md             # 需求唯一真相源（要什么）
├── architecture.md             # 架构（怎么架构）
├── plan-review.md              # 评审建议目录 R1～R123（默认不回写）
├── VENDOR.md                   # 复制来源 / 许可登记
├── market-reference.md         # 对标事实（低频阅读）
├── product-scenarios.md        # 消费者场景（低频阅读）
├── reference-code-summary.md   # 参考实现结论（低频阅读）
├── development/                # ssot（状态）、WO schema、执行审计
├── items/ITEM-*/               # 每 Item plan / contract / behavior
├── work-orders/ITEM-*/         # 388 份 Work Order JSON（执行授权）
├── coverage/                   # 覆盖机器真相 + 生成投影
└── migration/                  # 迁移路线与来源证据
```
