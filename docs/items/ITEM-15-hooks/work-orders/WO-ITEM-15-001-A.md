# WO-ITEM-15-001-A Hook outcome domain（P0 event × kind，无 bus / persist）

> 本页是 ACT-ITEM-15-001 的 **001-A** 唯一开工入口。实现者只读本页、CTR-ITEM-15-015、以及 CTR-ITEM-15-003 / 007 / 012 的 P0 kind 表。不得从 001 整页 registry、HookBus、10-002 或 08-004 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-15` / `ACT-ITEM-15-001` 切片 `15-001-A` / `CTR-ITEM-15-015` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | 纯 Domain `classifyHookOutcomeV1`：P0 event × continue/block/rewrite。**不覆盖** registry、bus、delivery、fingerprint |
| 已完成前置 | 无产品代码前置。只读 CTR-ITEM-15-003/007/011/012 |
| 直接后继 | 001 整页 / bus 仍 blocked。不得把 15-001 整页 / 10-002 / 08-004 / 12-005 标 ready |
| 迁移分类 | `全新实现` outcome 分类；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` CTR-ITEM-15-003 / 012 kind 表 | **closed**（本页收窄） |
| `02` 001 整页 HookDefinition / registry | **out of scope** |
| `03` HookBus / deliveryKey / receipt | **out of scope** |
| `04` 10-002 / 08-004 / command handler | **out of scope** |

**最终验收：`ACCEPT`。** focused 9/9；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。001 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 bus / registry / fingerprint。不得把 001 / 10-002 / 08-004 整页标 ready。post 不得 rewrite；P1 event 为 `HOOK_EVENT_UNSUPPORTED`。

## 1. 功能与目标

给 Hook handler 一条同步 Domain 分类：closed `{ eventType, outcome }` → 冻结 outcome 或稳定错误。不跑 bus，不写 receipt。

P0 `eventType` ∈ `PreToolUse|PostToolUse|PostToolUseFailure|SessionStart|SessionEnd|Stop|StopFailure`。

- `PreToolUse`：`continue` / `block` / `rewrite`
- `SessionStart`：`continue` / `block`（不得 rewrite）
- `PostToolUse|PostToolUseFailure|SessionEnd|Stop|StopFailure`：仅 `continue`（可带 annotations）
- P1 名或未知 event → `HOOK_EVENT_UNSUPPORTED`
- 表外 kind → `HOOK_OUTPUT_INVALID`

### 1.1 非目标

`HookDefinition`；registry/bus；deliveryKey；fingerprint；http/prompt/command handler；改 08/10/12/14 产品文件；public facade。

## 2. 必要背景与系统边界

CTR-ITEM-15-003：只有明确允许 rewrite 的 pre event 可 rewrite。CTR-ITEM-15-012：post 只能 continue/annotation，不能改终态。本刀把 annotation-only 收成 `continue` + 可选 `annotations`。

## 3. 架构位置与调用链

```text
classifyHookOutcomeV1({ eventType, outcome })
→ decode closed event / outcome
→ event × kind 表
→ frozen { outcome }
```

无 I/O、无 Promise、无 `Date`。不 import ITEM-10 pending。

### 3.1 只读 accepted source

CTR-ITEM-15-003/007/011/012。禁止发明 outcome fingerprint。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-15-hooks/contract.md
docs/items/ITEM-15-hooks/behavior.md
docs/items/ITEM-15-hooks/README.md
docs/items/ITEM-15-hooks/work-orders/WO-ITEM-15-001.md
docs/items/ITEM-15-hooks/work-orders/WO-ITEM-15-001-A.md
packages/sdk/src/hooks/domain/hook-outcome.ts
packages/sdk/test/fixtures/item-15/hook-outcome.v1.json
packages/sdk/test/item-15/p0/hook-outcome.test.ts
```

禁止改 08/10/12/14 产品文件、001 整页页首、`FX-ITEM-15-001` 预留路径。

root 闭集：`eventType`、`outcome`。

`outcome` 按 `kind` 闭集：

- `continue`：可选 `annotations`
- `block`：必填 `reasonCode`（UTF-8 1..256，无 NUL）
- `rewrite`：必填 `canonicalInput`（非 null 普通对象，本刀不解释 keyword / 不算 digest）+ 可选 `annotations`

`annotations` 若出现：数组长度 0..64；每项闭集 `key`/`value`；`key` UTF-8 1..256、`value` UTF-8 0..256，均无 NUL。缺省保持 absent，不得把 omitted 写成 `[]` 再当第三态。

P1 event 字面：`UserPromptSubmit|PreCompact|PostCompact|SubagentStart|SubagentFinalize|SubagentStop|TaskCreated|TaskCompleted` → `HOOK_EVENT_UNSUPPORTED`。`SubagentEnd` / `TaskAssigned` 同码。

extra-key / 缺字段 / 禁止键 `owner` / `callback` / `execute` / `grant` / `fingerprint` / `latest` → `HOOK_OUTPUT_INVALID`。

成功 `{ status:"ok", value:{ outcome } }`，递归 freeze。本切片不发 `HOOK_BLOCKED`。

## 5. Contract

### CTR-ITEM-15-015

**Surface：** `packages/sdk/src/hooks/domain/hook-outcome.ts#classifyHookOutcomeV1`。无 public export。

**输入 / 输出：** closed `{ eventType, outcome }` → frozen `{ outcome }` 或 `{ status:"error", code }`。

**稳定错误：** `HOOK_OUTPUT_INVALID`、`HOOK_EVENT_UNSUPPORTED`。

**Mock / 消费方：** focused `FX-ITEM-15-011`。后继 001 bus。Memory ≠ Host。

**版本：** `1`。把 bus / fingerprint / 001 整页放进本切片，或把 15-001 / 10-002 / 08-004 整页标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock、Pending。无 `Date`。不读正文。

## 7. 验收

`hook-outcome.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-15-011",contractVersion:1,cases:[...]}`。至少：PreToolUse rewrite 合法、post rewrite 非法、SessionStart block 合法、P1 event unsupported、extra-key、reasonCode 空串。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-15/p0/hook-outcome.test.ts
git diff --check -- packages/sdk/src/hooks/domain/hook-outcome.ts packages/sdk/test/fixtures/item-15/hook-outcome.v1.json packages/sdk/test/item-15/p0/hook-outcome.test.ts
```

DoD：仅本切片；bus/persist=0；001 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 bus、fingerprint 或把 15-001 / 10-002 / 08-004 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 001 整页页首。
