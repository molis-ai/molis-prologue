# WO-ITEM-12-011 Policy core Admin consumer / ExactRef owner / SCC 纠偏

> 本 WO 是 GOAL.md 阶段 0 的 R-C 第一刀：把 Policy core 从 Admin ExactRef consumer 上拆下来，只消费 Kernel core checked decoder/encoder。它不移动 `kernel/admin`，不闭合 AppData，不进入 M2。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-12` / `ACT-ITEM-12-011` / `CTR-ITEM-12-033` |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `R-C Policy Admin/ExactRef/SCC` |
| 直接前置 | `WO-ITEM-12-010` `done/accepted`；Kernel ExactRef owner `kernel/core` current |
| 后继 | AppData module-core closure；不得把本刀解释为 R-D/R-F 或 M2 |
| 迁移分类 | `适配复用`：ExactRef owner 收敛到 Kernel core；vendor copy=`0` |
| 风险等级 | `A`：ExactRef / 安全边界 / Admin consumer 脱钩；Blocker/P1 必须为 0 |
| 完成等级 | `功能可用`：Policy core 不再经 Admin 拥有 ExactRef；产品行为等价；`@prologue/sdk/permissions` 仍 unavailable |

## 1. 功能与目标

Policy core 十个 Domain ExactRef 触点目前调用 Admin `validateExactRef` / `canonicalExactRefBytes`，因此 malformed ref 先变成 `ADMIN_INPUT_INVALID` 再被各站点 catch 映射，并让 `policy/core` 继续作为 `kernel/admin` consumer，卡在 9 模块 SCC 里。

完成后：每个 Policy core ExactRef object/byte 站点只调用 `decodeExactRefV1` / `encodeCanonicalExactRefV1`；`invalid` 映射到该站点已经 accepted 的 Policy 错误；Policy core `kernel/admin` import 为 0；Admin mutation/query/delete/snapshot/error 类型只留在 Policy Admin adapter/registration。Mock sandbox 的 ExactRef 同步改用 Kernel decoder，不再经 Admin。

明确非目标：AppData closure、Tool/Agent R-C、物理搬迁 `kernel/admin`、解冻 `WO-ITEM-12-005` / `007-B` / `WO-ITEM-03-029`、改 public Policy/permissions export、加旧路径 shim 或 scanner exemption。

## 2. 必要背景与系统边界

Kernel `decodeExactRefV1` / `encodeCanonicalExactRefV1` 是唯一 canonical object/byte owner。Admin `validateExactRef` 只是 Admin error-policy adapter，非法输入精确为 `ADMIN_INPUT_INVALID`。Policy core 不是 Admin。

`canonicalizePermissionRuleSetDefinition` 的 fail-closed 仍是 accepted `ADMIN_INPUT_INVALID`（`retry=never`，`recovery=fix_input`，message 同码）。本刀允许该站点在 Domain 内构造这一已冻结错误，但不得 import Admin error factory、ExactRef helper 或 `AdminSnapshot` 类型；`projectPermissionRuleSetSnapshot` 改为消费 `unknown` 闭集，由 adapter 继续传入 Admin snapshot 值。

## 3. 架构位置与调用链

```text
unknown ExactRef object/bytes
→ Kernel decodeExactRefV1 / encodeCanonicalExactRefV1
→ Policy core site maps invalid → existing Policy error
→ adapters/admin-registration.ts 仍可调用 Admin validateExactRef / createAdminError
```

- core 只依赖 Kernel core/identity/sha256 与同模块 core。
- core 禁止 `kernel/admin`、`policy/adapters|testing`、Host、Composition、Public。
- Adapter 继续实现 Admin registration；不得把 Admin 类型经 core index 反向导出。

## 4. 技术逻辑

允许：

```text
packages/sdk/src/policy/core/**
packages/sdk/src/policy/testing/mock-sandbox-host.ts
packages/sdk/test/item-12/p0/policy-module-core.test.ts
docs/items/ITEM-12-policy-sandbox/{README,plan,contract,behavior}.md
docs/items/ITEM-12-policy-sandbox/work-orders/WO-ITEM-12-011.md
docs/items/ITEM-01-repository-governance/roadmap.md
GOAL.md
```

禁止修改 fixture expected/value、package manifest、public entrypoint、API Report baseline、Host Rust/command/ACL、DB/wire、requirements、其他 Item、M2 WO。测试只允许新增 topology/ExactRef/SCC 断言；不得删行为断言或降低 case 数。

每个 object 站点：`const decoded = decodeExactRefV1(input, kind); if (decoded.status !== "ok") return <existing site error>;`。不得 wrap `validateExactRef`，不得复制 Kernel grammar。byte 站点对 `encodeCanonicalExactRefV1` 的 `invalid` 映射为该站点已有错误（hash 为 `SNAPSHOT_INVALID`）。rule-set 的 `invalid()` 保持 `ADMIN_INPUT_INVALID` 字段，但不 import `kernel/admin`。

## 5. Contract

### CTR-ITEM-12-033

- **Surface：** Policy module-local core 继续是 `policy/core/index.ts`；不新增 public export。ExactRef 实现 owner 是 Kernel core；Policy core 只消费 checked result。
- **输入 / 输出：** 既有函数、类型、ref/event/receipt shape 与调用次数保持原值。`projectPermissionRuleSetSnapshot` 运行时输入仍是七键 snapshot 对象，TypeScript 参数改为 `unknown`。
- **稳定错误：** 各站点错误码不变。target/rule/decision/profile 仍 `POLICY_INPUT_INVALID`；apply/revoke 仍 `SANDBOX_INPUT_INVALID`；snapshot hash 仍 `SNAPSHOT_INVALID`；receipt 非法 ref 仍原 receipt 错误；rule-set canonicalizer/digest 仍 `ADMIN_INPUT_INVALID/never/fix_input`。不得泄漏 Admin ExactRef helper 名称或新增错误码。
- **Mock / 消费方：** Policy Mock 继续 `osAdapter="none"`；testing ExactRef 改 Kernel decoder。Admin adapter 仍是唯一 Admin consumer。P0 行为断言与 fixture expected 保持。
- **版本：** topology revision `1`。新增 public export、core 再 import `kernel/admin`、恢复 Admin ExactRef、旧路径 shim 或改变既有产品 Contract 均须 Contract review。

## 6. 行为与边界

正常、失败、恢复、并发与安全结果沿用当前 Behavior。合法 ref 仍 detached frozen；非法/hostile/kind mismatch 在原触点以原错误失败。不写新持久状态。canonical bytes/digest、Host command/ACL 与 public unavailable truth 不变。

## 7. 验收

必须通过：

```bash
node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-12/p0/policy-module-core.test.ts \
  --maxWorkers=1 --fileParallelism=false

node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-12/p0 \
  --maxWorkers=1 --fileParallelism=false

node scripts/check-architecture.mjs --verify-only
```

P0 suite 跑两次，case 数不得减少。topology test 必须扫描真实 Policy core source，证明：Kernel decoder/encoder 使用、`kernel/admin` import=0、无 Admin ExactRef helper、无本地 ref grammar、core 不依赖 adapter/testing/public/composition、Policy production graph 无多节点 SCC、无第二 ExactRef owner。

Definition of Done：topology 全绿；Policy P0 两次全绿；architecture verify 无新 exemption；diff 不含 M2、不含 `kernel/admin` 搬家、不含 AppData closure。

## 8. 失败与恢复

失败时回滚本刀全部 ExactRef 换向，不保留一半 Admin 一半 Kernel，不以 shim、scanner exemption 或弱化测试恢复绿色。若必须改变 public/Port shape、canonical bytes、Host wire 或安全语义，停止并进入 Contract review。

## 9. 开工顺序

先冻结 core Admin import 与 ExactRef 站点清单，再逐站点换向 Kernel decoder/encoder，把 Admin 类型留在 adapter，补 topology/SCC 断言，跑 topology 与 P0 两次及 architecture verify。测试未全绿前不得把本刀标完成，也不得把 GOAL/roadmap 写成 AppData、R-F 或 M2 已通过。

本 WO 已于 2026-08-26 完成实现与本切片验收：Policy core 十个 ExactRef object/byte 站点改用 Kernel `decodeExactRefV1` / `encodeCanonicalExactRefV1`；core 与 Policy-owned testing 的 `kernel/admin` import 为 0；Admin mutation/query/delete/snapshot/error 仍只在 adapter。topology `9/9`，Policy P0 两次 `28 files / 355 tests`，`ARCHITECTURE_VALID`。本刀不闭合 AppData、R-F 或 M2，不解冻 `WO-ITEM-03-029` / `12-005` / `12-007-B`。A 级 Codex fresh scoped review 仍按 GOAL.md §4.6 要求，本记录不把它标成已完成。
