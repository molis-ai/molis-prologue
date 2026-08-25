# WO-ITEM-03-035 Usage receipt / Budget topology consolidation

> 把 durable Usage 领域与提交用例收入 Model core，把 Atomic Store codec/CAS binding 归 adapter，并把尚未装配的 Budget fragments 明确归 extension。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-03` / `ACT-ITEM-03-035` |
| 设计状态 | `ready` |
| 执行状态 | `blocked` |
| 验收状态 | `pending` |
| 直接前置 | 语义前置 `WO-ITEM-03-031`；调度前置 `WO-ITEM-03-034` |
| 迁移分类 | `机械归位 + repository dependency inversion` |
| 风险 / 完成等级 | `A`：durable schema/codec、identity、CAS/Clock、response loss；Usage成熟度不变，Budget仍仅内部 fragments |

## 1. 范围与结构

`usage.ts` 迁入 `model/core/domain/usage.ts`；`commit-usage.ts` 迁入 `model/core/application/commit-usage.ts`；`usage-repository.ts` 迁入 `model/core/ports/usage-repository.ts`。Core Application 只消费 Model-local repository Port。

`usage-receipt-store.ts` 负责 AtomicStore、OwnerScope、codec、CAS 与持久化错误映射，迁入 `model/adapters/usage-receipt-store.ts`；`provider-usage-terminal.ts` 保持 adapter，并改为消费 core/adapter 的稳定 seam。五个 `usage-budget-*` accepted pure fragments 迁入 `model/extensions/usage-budget/domain/`，不新增 ledger/service/public/runtime composition。

九个旧 `kernel/admin/exact-ref` consumer 全部使用 Kernel core 唯一 decoder/encoder并保持各调用域原错误。允许提取一个 source-internal canonical unsigned-decimal helper，但不得改变任何 stored bytes、schema、codec id/version、Store kind、receipt ref/source identity/digest 或 pricing公式。

## 2. Allowlist

允许修改本组九个旧 flat source、上述 core/adapter/extension 目标、`adapters/provider-usage-terminal.ts`、`model/core/index.ts`、十二个 direct tests，以及 ITEM-03 README/current contract/behavior/本 WO/roadmap。029、Operation、Host/Public/API/Runtime、fixture literals 与 schema migration不在范围。

## 3. 验收

Focused 覆盖 usage domain/identity/cost/store/commit、provider terminal、全部 budget fragments 与 typecheck；必须复跑 031 的 terminal、response-loss、CAS/Clock、Operation `applied→replayed→new-key no_change` 回归。随后运行 ITEM-03 full、strict、architecture、API baseline、docs、diff、RC build和 clean-installed consumer。

DoD：九个旧 flat source/import/shim 为零；core 对 Admin/Host/Storage/adapter/extension/testing/composition 反向边为零；Store/codec/CAS 只有 adapter owner；Budget 仍显式未装配；schema 2、receipt identity、pricing、Clock/Store 调用数、replay/conflict/reconciliation 与错误安全性不变；fresh A级 review Blocker/P1为零。

本 WO accepted 后只关闭 Model consolidation：必须另跑 Model closure gate，确认 `model/domain|application|ports` 为空、production `other` 无法解释路径为零、core reverse/deep import/重复 owner 为零，并同步 current Item/roadmap。closure 不自动把 `WO-ITEM-03-029` 标 ready；只能恢复对 029 的 JIT 设计复核。
