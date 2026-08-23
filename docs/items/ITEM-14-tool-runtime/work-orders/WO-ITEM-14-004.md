# WO-ITEM-14-004 技术任务书

> 本页是 ACT-ITEM-14-004 **父页**剩余 **后续波 dispatch** 的唯一开工入口。**不得**新建 `004-D`。实现者只读本页 leftover remaining unique、CTR-ITEM-14-030、已验收第一波 `dispatchToolWaveV1`、006 leftover write-file/run-command、005 leftover web-fetch、007 leftover ask-user。不得把 12-005 / 13-007 / 03-010 整页标 ready。不得开放 edit-file hunk / script。不得 `fetch` / `origin` / `path`。不得占用 `FX-ITEM-14-001` / `003` / `004` / `005`。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-14` / `ACT-ITEM-14-004` leftover subsequent-wave |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | leftover subsequent-wave：read-then-write invokeCount=2；first-fail 写 invoke=0；edit 第二波 UNAVAILABLE invoke=0；focused 14/14；schedule 11/11；ARCHITECTURE_VALID；无 `004-D` |
| 优先级 / Milestone | `P0` / `M3` |

## 当前结论

独立切片 004-A/B/C 已 `done`。13-004 file-write 与 10-002 `{ref,hash}` 已 `ready/done`：原文「13-004 写闸 / BLOCK-10-002-02 仍开」已过期。12-005 leftover 仍 blocked。规则仍禁止 **写/命令** Tool Host execute。006-A 已证明 `read-file` / `search-files` 不需要等 12-005 整页（lease 只 own-key）。

本页领取 **Application `dispatchToolWaveV1`**：004-A 第一波 + 只读 builtin 才 `invoke`；write/command/script/web-fetch → `TOOL_DISPATCH_UNAVAILABLE` 且 invoke=0。004-B 只作用在**同一波**。004-C 消费 invoke 交回的 `occurredAtMs` 事实。不写 journal，不调 ClockPort，不调 13-004 `commitPatch`。

### 2026-08-23 leftover 核对（14-006 leftover run-command 之后；不冻）

`createRunCommandBuiltin` 已交付。本轮再核：

- **不能把第一波改成允许 `run-command`。** CTR-ITEM-14-022 仍只读。无 Contract 改动不得把 command 放进 `waves[0]`。
- wrapping `dispatchToolWaveV1` 再调一次 read invoke 过薄。
- 第二波依赖前波终态，本轮不冻。禁止 `004-D`。
- 不得把 12-005 / 03-010 / 13-007 整页标 ready。

### 2026-08-23 leftover 核对（03-010 leftover settle 之后；不冻）

03-010 leftover settle 已关。本轮再核第一波：

- **KEEP 第一波只读。** CTR-ITEM-14-022 不变。不得无 Contract 改动把 `run-command` / `write-file` 放进 `waves[0]`。
- wrapping `dispatchToolWaveV1` 过薄。第二波仍不冻。禁止 `004-D`。
- 不得把 12-005 / 03-010 / 13-007 / 14-006 整页标 ready。

### 2026-08-23 leftover 核对（13-004 leftover HOLD hash 之后；冻后续波）

13-004 leftover HOLD hash 与 14-006 leftover write-file / run-command 已 `ready/done`。本轮再核第二波：

- wrapping 第一波再调一次 read **过薄**。`waves[0]` 仍只读（CTR-ITEM-14-022 不改）。
- **剩余 unique 现可独立观察：** 同 lock 第二波今天 `invokeCount=1`；write-file 在 `waves[1]` 从不 invoke。第一波 invoke 结果就是前波终态。禁止 `004-D`。
- edit-file hunk / script Host **诚实 out of scope**。不得把 12-005 / 13-007 / 03-010 整页标 ready。

## leftover（004 剩余 unique：后续波 dispatch）

第一波 leftover 已关。wrapping `dispatchToolWaveV1` 只读再当产品 **过薄**。剩余 14-owned unique 是 **前波全部 succeeded 后再 dispatch 下一波**。`waves[0]` 仍只 `{read-file,search-files}`。后续波允许 `{read-file,search-files,write-file,run-command,web-fetch,ask-user}`。`edit-file` / `script` 任一波均 `TOOL_DISPATCH_UNAVAILABLE` 且 invoke=0。journal / ClockPort / Host crate **诚实 out of scope**。禁止 `004-D`。不得占用 `FX-ITEM-14-001` / `003` / `004` / `005`。

**本轮领取：**

```text
dispatchToolWaveV1({ calls, siblingFailurePolicy, invoke })
→ classifyToolScheduleV1
→ preflight 全部波（invoke=0）：
   waves[0] 任一非 read-file/search-files → TOOL_DISPATCH_UNAVAILABLE
   后继波任一 edit-file/script → TOOL_DISPATCH_UNAVAILABLE
→ 按 ordinal 逐波 dispatch
→ 当前波全部 succeeded 才进入下一波
→ 当前波失败 → 004-B 只收本波 sibling；后继波 invoke=0
→ classifyToolCompletionOrderV1 吃已 succeeded 的全部 completions
```

- 不改 `waves[0]` 只读。write-file 并行进 `waves[0]` 仍 `write-in-wave-blocked`。
- FX-016 `same-lock-first-wave-only` 期望改为两波都 invoke（leftover remaining unique 的同 lock 读）。
- SOURCE 必须按 `scheduled.value.waves` 循环；不得 import `tool/adapters` / `host/` / `policy/`。禁止 `Date`。禁止 `004-D`。

**CTR-ITEM-14-030。** fixture `FX-ITEM-14-024`。FX-016 必须仍绿（same-lock 期望按上列修订）。

允许修改：

```text
packages/sdk/src/tool/application/tool-wave.ts
packages/sdk/test/fixtures/item-14/tool-wave.v1.json
packages/sdk/test/fixtures/item-14/tool-wave-subsequent.v1.json
packages/sdk/test/item-14/p0/tool-wave.test.ts
docs/items/ITEM-14-tool-runtime/work-orders/WO-ITEM-14-004.md
docs/items/ITEM-14-tool-runtime/contract.md
docs/items/ITEM-14-tool-runtime/behavior.md
docs/items/ITEM-14-tool-runtime/README.md
```

禁止改 006/007/005 产品、Host crate、`default.toml`、public `@prologue/sdk/tool`。不得新建 `004-D`。数字字面不得下划线。

### leftover 验收

`tool-wave-subsequent.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-14-024",contractVersion:1,cases:[...]}`。至少：

| id | expected |
|---|---|
| `read-then-write` | 同 lock 读→写；invokeCount=2；write 被 invoke |
| `first-fail-skips-write` | 第一波 fail → 写 invoke=0 |
| `edit-in-second-wave` | 第二波 `edit-file` → `TOOL_DISPATCH_UNAVAILABLE`，invoke=0 |

另证：SOURCE 含按 `waves` 循环；不含 `preparePatch` / `tool/adapters` / `new Date`；FX-016 `write-in-wave-blocked` / `command-builtin-blocked` 仍 `invokeCount=0`。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-14/p0/tool-wave.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-14/p0/tool-schedule.test.ts
node scripts/check-architecture.mjs --verify-only
```

DoD：上列门 0；`waves[0]` 仍只读；无 `004-D`；12-005 / 13-007 页首未改成整页 ready。

### 2026-08-23 leftover 核对（subsequent-wave 产品之后；不冻）

leftover 后续波已交付。本轮再核 edit-file / script / journal：

- wrapping 后续波当 edit-file hunk **过薄**。13-004 P0 仍只 `replace-text-v1`。
- wrapping 后续波当 script **过薄**。Host ScriptPort 仍无 ITEM-02 topology。
- journal persist / ClockPort **诚实 out of scope**。
- **不能冻本页再开 leftover ready。** 禁止 `004-D`。不得把 12-005 / 13-007 / 03-010 整页标 ready。

### 2026-08-23 leftover 核对（08-008 leftover tools.dispatch 设计冻结之后；不冻）

08-008 leftover 领取 duck-type dispatch。本轮再核 edit-file / script / journal：

- wrapping 后续波当 edit-file hunk **过薄**。
- wrapping 后续波当 script **过薄**。
- **KEEP_BLOCKED。** 禁止 `004-D`。不得把 08-008 整页标为完整 loop。

### 2026-08-23 leftover 核对（03-010 leftover structuredOutput.finalize 产品之后；不冻）

03-010 leftover `structuredOutput.finalize` 已交付。本轮再核 edit-file / script / journal：

- wrapping leftover-pin finalize 当 edit-file hunk **过薄**。13-004 P0 仍只 `replace-text-v1`。
- wrapping leftover-pin 后续波当 script **过薄**。Host ScriptPort 仍无 ITEM-02 topology。
- journal persist / ClockPort **诚实 out of scope**。
- **KEEP_BLOCKED。** 禁止 `004-D`。不得把 12-005 / 13-007 / 03-010 整页标 ready。

## leftover（004 已关闭 unique：第一波只读 dispatch）

**已关闭的 Domain 半边：**

- 004-A：`classifyToolScheduleV1` 波次。fixture `FX-ITEM-14-010`。
- 004-B：`classifyToolSiblingCancelV1` sibling 表。fixture `FX-ITEM-14-013`。
- 004-C：`classifyToolCompletionOrderV1` commit 序。fixture `FX-ITEM-14-015`。

**本轮明确不另冻：**

- **A+B 无规则组合**：现冻「B 只吃当前 004-A 波」。不得打洞回填更早波，不得跨波 cancel。
- **第二波及以后**：依赖前波终态。本刀只 dispatch `waves[0]`。
- **fingerprint 复验 / 10-002 handoff**：可消费但本刀不冻。不得假装 next-wave fingerprint 已关。
- **写/命令 Host execute / 13-004 commit / 12-005 OS**：仍禁止。
- **ITEM-04 journal persist**：out of scope。
- **004-D 字母页**：禁止。

### 0.7 剩余产品（本页 `ready/ready` 唯一 allowlist）

```text
dispatchToolWaveV1({ calls, siblingFailurePolicy, invoke })
→ classifyToolScheduleV1({ calls: 004-A 四键 })
→ current = waves[0]
→ 任一 current builtin ∈ {write-file,edit-file,run-command,script,web-fetch}
   → TOOL_DISPATCH_UNAVAILABLE，invoke=0
→ 只对 current 且 builtin ∈ {read-file,search-files} 调 invoke({ ref, builtinId, payload })
→ 失败且 cancel-siblings → classifyToolSiblingCancelV1（仅本波；已 invoke 的 dispatched=true）
→ classifyToolCompletionOrderV1({ completions: invoke 交回 occurredAtMs })
→ { status:"dispatched", waves, dispatchRefs, cancelRefs, commitRefs }
```

`calls[]` 闭集：`logicalIndex, concurrency, lockKeys, ref, builtinId`；`payload` 可选，原样转发给 invoke。`invoke` duck-type，禁止 import `tool/adapters/**`。invoke 结果闭集 `{ status:"succeeded"|"failed", occurredAtMs }`。

**CTR-ITEM-14-022。** fixture `FX-ITEM-14-016`。不得占用 `FX-ITEM-14-003`。

允许修改：

```text
packages/sdk/src/tool/application/tool-wave.ts
packages/sdk/test/fixtures/item-14/tool-wave.v1.json
packages/sdk/test/item-14/p0/tool-wave.test.ts
docs/items/ITEM-14-tool-runtime/work-orders/WO-ITEM-14-004.md
docs/items/ITEM-14-tool-runtime/contract.md
docs/items/ITEM-14-tool-runtime/behavior.md
docs/items/ITEM-14-tool-runtime/README.md
docs/items/ITEM-14-tool-runtime/plan.md
```

A/B/C 切片不替代本页。本页剩余唯一产品见 §0.7。

## 1. 功能与目标

Deliver Conflict-aware parallel Tool scheduler with exact refs, bounded outputs, stable errors and evidence for the frozen ACT-ITEM-14-004 boundary.

> 这是候选描述，不代表 Contract 已冻结。

## 2. 必要背景与系统边界

待设计：说明为什么做、处于哪一层、真实消费者、上游/下游 owner，以及明确不做什么。A/B/C 三份独立切片不替代本页。

## 3. 架构位置与调用链

待设计：给出实际组件、输入输出、副作用边界，以及从 public/application/domain/port/adapter 到 receipt/event 的完整调用链。

## 4. 技术逻辑

待设计：写清模块职责、关键算法和顺序、状态转换、幂等/并发/失败/恢复机制，以及禁止的替代实现。

## 5. Contract

待设计：逐项写出本任务消费或产出的 Contract，包括 input、output、stable error、Mock、consumer 和 versioning。

本 leftover 冻结 CTR-ITEM-14-022。写/命令 Host execute 不得由执行者补猜。

## 6. 行为与边界

待设计：覆盖正常、校验失败、取消/超时、并发、崩溃恢复、安全与隐私行为，并列出唯一允许修改的文件。

## 7. 验收

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-14/p0/tool-wave.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-14/p0/tool-schedule.test.ts
node scripts/check-architecture.mjs --verify-only
```

DoD：第一波只读 invoke；write/command invoke=0；B 只本波；C 只按 logicalIndex；无 `004-D`；12-005 整页仍 blocked。

## 8. 失败与恢复

- 越出 §0.7 的 write/command Host execute / journal / 第二波 / `004-D` 属于越界。
- 不得借本页把 12-005 / 14-006 整页标 ready。

## 9. 开工顺序

1. 只实现 §0.7 allowlist。
2. focused `FX-ITEM-14-016` + 004-A 回归 + `ARCHITECTURE_VALID`。
3. 不得新建 `004-D`。
