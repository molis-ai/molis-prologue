# Prologue 开发指引

Prologue 是一个可独立嵌入 App 的无 UI AI Client / Agent Runtime SDK，目标是替换并优化 Adeptify SDK。本文只规定开发方式和不可破坏的工程边界，不绑定任何模型、Agent 产品或 Runtime。

## 1. 从哪里开始

执行开发任务时只走这一条路径：

1. 从 `docs/items/README.md` 选择 Item。
2. 打开该 Item 的 `README.md`，确认任务顺序和前置关系。
3. 需要理解整个 Item 时，读取同目录的 `plan.md`、`contract.md`、`behavior.md`。
4. 实现时只领取 `work-orders/` 下的一份 `WO-*.md`。该文件是这个任务的唯一技术需求书。

产品范围或架构发生变化时，才需要先读：

- `docs/product/requirements.md`：产品需求和需求 ID 的唯一来源。
- `docs/product/architecture.md`：全局架构边界和依赖方向。
- `docs/items/ITEM-01-repository-governance/roadmap.md`：Item、里程碑、依赖和状态。

不要从聊天记录、历史实现、相邻 Item 或文件名猜需求。WO 缺少必要信息时，先补设计，不直接编码。

## 2. 一个可执行 WO 必须包含什么

每份 WO 必须在一个 Markdown 文件中完整写清：

- 功能与用户结果；
- 完成本任务所需的背景，以及明确非目标；
- 所处架构层、上下游 owner 和完整调用链；
- 模块职责、关键算法、控制顺序和状态转换；
- 输入、输出、错误、版本、Mock 和真实消费者；
- 安全、并发、幂等、失败、崩溃、恢复和回滚边界；
- 允许修改的文件、禁止修改的范围和前置任务；
- 正向、负向、边界、恢复、并发验收案例；
- 可直接运行的测试命令和 Definition of Done。

只有页首同时满足以下条件才可开工：

- `设计状态 = ready`
- `执行状态 = ready`
- 前置 Work Order 已完成

`incomplete` 或 `blocked` 表示不能实现。执行者应指出缺失项，不应自行改变 Contract、状态机、安全语义或文件 owner。

## 3. 正常开发流程

```text
需求或缺陷
→ 更新 Item 设计（需要时）
→ 写清并评审单个 WO
→ 实现代码和测试
→ 运行 WO 中的验收命令
→ 代码审查
→ 更新 WO 与 roadmap 状态
```

这是普通单人仓库流程：不维护 dispatch、envelope、独立测试结果归档、签名链或独立 artifact 仓库。验收事实来自代码、自动化测试、Git diff 和 CI 结果。

治理门直接读取当前需求、Item/WO 文档、代码与测试命令；需要真实 Host 或消费者迁移时，直接运行对应验收命令。旧 `trace manifest`、Work Order JSON schema、evidence manifest、accepted-evidence-set 与模型/Runtime 绑定不是当前流程的一部分，不得恢复为开工或发布前置。

执行者可以是任何具备当前任务所需能力的 Runtime。实现质量由 Contract、测试和代码审查决定，不由模型名称或 reasoning 档位决定。

## 4. Item 与文档归属

每个 Item 的全部资料放在自己的目录：

```text
docs/items/ITEM-xx-name/
├── README.md       # 入口、任务顺序和状态
├── plan.md         # Item 范围、依赖、模块拆分和退出门
├── contract.md     # API / Port Contract
├── behavior.md     # 正常、失败、恢复、并发和安全行为
└── work-orders/
    ├── WO-ITEM-xx-001.md
    └── ...
```

不要在其他目录复制同一事实。Item 状态只在 `roadmap.md` 和 Item README 表达；公共行为先更新 `contract.md` / `behavior.md`，再改实现。

## 5. 架构与 API 边界

- 对外只从 `@prologue/sdk` 及明确公开的子路径导入；禁止 consumer deep import。
- 调用链固定为 `App adapter → public facade → application/state machine → Port → Host/Provider/connector → receipt/event`。
- Domain 不做 I/O；Application 编排用例；Port 定义边界；Adapter 实现外部交互。
- Public facade 不承载存储、网络或状态机实现。
- Host 是密钥、网络、文件、命令、加密存储和 OS sandbox 的最终执行边界；JS 不得读取 secret 或绕过 Host。
- 外部副作用遵循 `prepare → policy/approval → execute → receipt`。结果不确定时进入 `reconciliation_required`，不得自动重放。
- Sandbox 与 Approval 独立求交；硬拒绝规则始终生效。
- 大正文、二进制和多模态内容走 `ResultResource`；事件和错误只携带有界安全摘要与 ref。
- Runtime 与 Mock 共享 Contract 和状态机；Mock 不得伪造真实 Host 才能保证的安全能力。
- 同一资源只有一个写 owner；并发修改使用 CAS、lease 或 mutation queue，禁止最后写入者获胜。
- 公共错误使用稳定机器码和安全上下文；日志不得泄漏 secret、正文、绝对路径或未授权资源。
- 公共类型变更必须更新 API Report，并明确兼容性影响。

## 6. 参考源码与许可

参考优先级：

1. `/Users/yijunwang/code/adeptify`：主要替换目标和行为基线。
2. Adeptify Nexus：通用 runtime/domain capability 来源；产品 UI/Shell 不直接迁入。
3. `/Users/yijunwang/reference/CodePilot`：产品与行为参考；BUSL-1.1，禁止复制代码。
4. `/Users/yijunwang/code/reference/pi`、`qm`：补充实现参考；复制 MIT 代码前仍需登记来源。
5. 官方产品文档与协议规范。

一骏作为 Adeptify 作者，已授权 Prologue 在替换 SDK 的范围内复制、修改和再发布相关源码。仍应按 Item 做最小 vendor-in，并在 `docs/items/ITEM-30-adeptify-compat-migration/migration/VENDOR.md` 登记源路径、commit、许可证、复制文件、改造点和归属。

禁止把 Adeptify、CodePilot、Pi 或 qm 作为 Prologue 的运行时 path/git 依赖。在 Adeptify 仓库工作时，不读取或调用其中的 `adeptify-*` Skill。

## 7. 实现与验证纪律

- 一次只实现一份 WO，改动只落在它列出的文件范围内。
- 文件保持单一职责，接口窄且有语义；避免裸路径、裸 SQL、Provider raw frame 和无约束 `Record<string, unknown>`。
- 实现中若必须改变 public/port Contract、状态机、安全、恢复或文件 owner，停止编码并先修订设计。
- 测试至少覆盖 WO 指定的正向、失败、取消、超时、重启、幂等、并发和安全场景。
- 按改动范围运行 typecheck、lint、unit/contract/behavior tests；包发布任务还需 tarball 和 clean-consumer 测试。
- 没有真实 Provider key 时使用脱敏录制 fixture；真实 smoke 必须显式运行，不能作为普通单测前置。
- 不用 mock 结果替代 Tauri Host、Keychain、网络、安全或 crash recovery 的真实证据。
- 完成后只需报告改动文件、测试结果和未决问题；不生成额外证据目录。

## 8. 变更维护

- 新需求先写入 `docs/product/requirements.md` 并分配需求 ID，再映射到 Item。
- 新 Item、里程碑、依赖或状态更新写入 `docs/items/ITEM-01-repository-governance/roadmap.md`。
- 架构级决策更新 `docs/product/architecture.md`。
- 市场或参考事实更新 `docs/product/market-reference.md`。
- 文档结构运行 `node scripts/check-docs.mjs` 检查。
- `check-docs` 同时核对 36 个 Item、303 个需求 ID（P0 208 / P1 84 / P2 11）和已登记的 Work Order 迁移映射；它不生成或消费独立 trace/evidence 文件。
- 提交聚焦单一 Item，不夹带无关重构，也不回滚用户已有改动。
