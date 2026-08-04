# Prologue 协作与开发规则

本文件适用于整个 Prologue 仓库。目标是持续交付一个可替换并优化 Adeptify SDK、同时能被第三方 App 独立嵌入的无 UI AI Client / Agent Runtime SDK。

## 1. 开工前先读什么

按顺序读取：

1. `docs/requirements.md`：产品范围与需求 ID 的唯一真相源。
2. `docs/architecture.md`：系统边界、依赖方向、调用链与不可破坏的不变量。
3. `docs/development/ssot.md`：里程碑、Item、依赖、状态与关闭证据的唯一交付真相源。
4. 当前 Item 目录下的 `plan.md`、`contract.md`、`behavior.md`。
5. 当前 Action 的 Work Order 与 `docs/development/work-order-schema.md`；没有 `dispatchable` Work Order 不得改产品代码。

若上述五类来源冲突，不得自行选择一个版本继续：先停止该 Item，记录冲突并由 5.6 Sol XHigh 更新设计文档。状态、负责人和进度只写在 `docs/development/ssot.md`，Item 文档不复制状态。

## 2. 模型与 Agent 分工

- 架构、公共 API、Contract、行为语义、状态机、里程碑拆解与变更裁决：`gpt-5.6-sol`，reasoning `xhigh`。
- 已冻结 Item 的编码、单元测试、契约测试、fixture、文档证据整理：`gpt-5.6-luna`，reasoning `max`。
- 主 Session 负责计划、分工、接口冲突裁决、验收与最终集成；执行 Agent 一次只领取一个原子 Action 对应的不可变 Work Order。
- Luna 不可用时不得静默换成其他模型执行；向一骏说明环境限制并等待确认。
- 未经一骏明确授权“开始开发”，只能做只读审计、技术方案、Contract、Behavior、计划与文档治理，不进入产品代码实现。

标准交接顺序：

```text
Sol 设计并冻结 Item
→ Sol 生成绑定 source digest/CTR/BEH/文件范围/命令的 Work Order
→ 主 Session 确认依赖、Luna Max 可用性和验收门
→ Luna Max 实现与自测
→ Luna 提交 Evidence Manifest，不改变设计合同
→ Sol XHigh 审查 Contract/Behavior/安全/兼容性与证据
→ 主 Session 验收证据并关闭 Item
```

## 3. Item 是唯一开发单位

任何代码改动必须绑定 `ITEM-*`。每个 Item 必须存在：

```text
docs/items/ITEM-xxx-name/
├── plan.md       # 范围、依赖、Action、文件落点、测试与退出门
├── contract.md   # public/port contract：input/output/error/mock/consumer/version
└── behavior.md   # 状态机、正常/失败/恢复/并发/安全行为
```

进入实现前，三份文件必须由 Sol XHigh 设计并达到 `ready`。实现中发现 Contract 必须改变时：

1. 停止扩散代码改动。
2. 将 Item 标为 `contract_review`。
3. 由 Sol 更新 Contract、Behavior、影响范围与迁移策略。
4. 重新进入 `ready` 后再交给 Luna。

禁止使用“代码已写完”关闭 Item。关闭至少需要：Contract tests、Behavior tests、Mock parity、文档、需求 ID 覆盖和消费方证据；安全或恢复 Item 还必须有 crash-window / fail-closed 证据。

Work Order 必须精确写出 prerequisite Contract/Behavior、输入输出、唯一 write allowlist/denylist、fixture/oracle、argv/cwd/timeout/expected exit、失败/部分提交/崩溃/回滚和 handoff。执行中若需要修改 public/port Contract、状态机、安全、恢复或文件 owner，必须停止并进入 `contract_review_required`，不能由 Luna 补设计。

## 4. 架构与 API 纪律

- 对外只从 `@prologue/sdk` 及明确子路径导入；禁止消费者 deep import。
- 公开 API 必须具备 input、output、error、mock/test double、consumer、versioning 六要素。
- 公开 ref 使用精确 `id + version/revision`；禁止运行中静默解析“同名最新”。
- Domain 不做 I/O；Application 编排用例；Port 定义边界；Adapter 实现 Provider/Host/Storage/MCP 等外部交互。
- Host 是密钥、网络、文件、命令、加密存储和 OS sandbox 的最终执行边界。JS 侧不得获得可读 secret 或绕过 Host。
- 所有外部副作用必须走 `prepare → policy/approval → execute → receipt`；崩溃窗口无法证明结果时进入 `reconciliation_required`，不得自动重放。
- Sandbox 决定“技术上碰得到什么”，Approval 决定“何时问人”，两者独立求交；硬拒绝规则在所有姿态生效。
- 大正文、二进制与多模态内容走 `ResultResource`，事件、TaskBoard 和公共错误只保留有界安全摘要与 ref。
- Runtime/Mock 必须共享 Contract 与状态机；Mock 不得伪造生产 Host 才能保证的安全能力。

## 5. 参考源码与许可

参考优先级：

1. `/Users/yijunwang/code/adeptify`：替换目标和主要行为基线。
2. `/Users/yijunwang/reference/CodePilot`：产品与行为参考，BUSL-1.1，禁止复制代码。
3. `/Users/yijunwang/code/reference/pi`、`qm`：补足实现参考；复制任何 MIT 代码前仍须登记来源、commit、范围与版权声明。
4. 官方产品文档与协议规范。

在 `/Users/yijunwang/code/adeptify` 工作时，不读取、不加载、不调用仓库内任何 `adeptify-*` Skill。一骏已于 2026-08-04 以 Adeptify 作者身份明确授权 Prologue 为替换 SDK 复制、修改和再发布相关源码；当前 Prologue 默认为 private/proprietary RC。授权不等于允许整仓复制：仍只可按 Item 做最小 vendor-in，并先登记文件级来源、改造点与归属。

Nexus 的产品将退役，但 Nexus runtime/domain 是正式 capability mine。以 Adeptify 固定 source revision 的 Nexus checklist 为封闭基线：7 个不计入 248 的 foundations；原始池 195 个本期 + 53 个 N/A，latest-code/scope 核实后的当前源状态为 187 个本期 + 61 个 N/A；总计始终为 248 个 exact `NX-*` feature ID。每个 ID 必须在 `docs/migration/nexus-feature-disposition.yaml` 恰好出现一次，不能用 prefix/range 代替。任何相关能力都必须固定 source/test/consumer evidence，并明确为 `vendor | reshape | app-owned | drop`；Nexus 的本期/N/A 只作来源证据，不自动决定 Prologue scope。Session/TaskBoard/Character/Plan/Intervention/Context/Result/Harvest/HITL/Host callback/privacy/usage/worker 等通用引擎能力不得仅因 Nexus 退役而 drop。只有 UI、Shell composition、路由、产品文案和产品对象 owner 可据此淘汰。

处置每个 Nexus feature 时必须先剥离 UI/Shell，再判断是否仍有跨 App 的状态机、协议、effect、安全或恢复行为；有则进入 `vendor/reshape`。产品对象留在 App 时用 `app-owned`，但要同时给出 SDK mechanism owner。只有剥离后不剩通用行为的纯展示/导航/文案，或已证明无真实 owner 的 stub，才能 `drop`。目标调用链只能是 `App adapter → Prologue public facade → application/state machine → Port → Host/Provider/connector → receipt/event`，禁止迁入 Nexus view-model/repository，也禁止 App 绕过 facade。

任何 vendor-in 必须先更新 `docs/VENDOR.md`，记录来源绝对路径、源 commit、许可证、复制文件、改造点和后续归属；禁止把 Adeptify、CodePilot、Pi 或 qm 作为 Prologue 的运行时 path/git 依赖。

## 6. 代码整洁与调用链

- 文件只承担一个清楚职责；公共 facade 不承载存储、网络或状态机实现。
- 优先使用带语义的窄接口，不暴露 `Record<string, unknown>`、裸 SQL、裸路径、Provider raw frame 或任意 transport。
- 错误必须是稳定机器码 + 安全上下文；日志、事件、错误均不得包含 secret、未授权路径和任意正文。
- 不创建同一资源的第二写入 owner。Admin API、Agent Tool 与迁移 facade 必须汇入同一 application service 和 repository。
- 并发修改必须有 CAS、lease 或 mutation queue；禁止依赖最后写入者获胜。
- 公共类型变更必须更新 API Report，并由 CI 检查未声明 breaking change。

## 7. 验证与提交门

每个实现 Item 至少运行与改动成比例的：

- typecheck、lint、unit tests；
- public contract tests 与 runtime/mock parity；
- 状态机的失败、取消、超时、重启、幂等和并发测试；
- package tarball + clean consumer 测试；
- `@adeptify/*`、产品 UI、deep import、secret 和未登记 vendor 扫描。

没有真实 Provider key 时使用录制 fixture；真实 smoke 只能显式运行，不能成为普通单测前置。不得用 mock 成功代替 Tauri Host、安全、Keychain、网络或 crash recovery 证据。

## 8. 变更维护

- 新需求先进入 `docs/requirements.md` 并分配需求 ID，再映射到 Item。
- 新 Item、状态、依赖、里程碑或关闭证据只在 `docs/development/ssot.md` 修改。
- 公共行为先改 `contract.md` / `behavior.md`，再改代码。
- 架构级决策更新 `docs/architecture.md`；市场或参考事实更新 `docs/market-reference.md`。
- 提交应聚焦单一 Item；不要夹带无关重构，不回滚用户已有改动。
