# WO-ITEM-14-006 技术任务书

> 本页是 ACT-ITEM-14-006 **父页**剩余 write-file Port 编排的唯一开工入口。**不得**新建 `006-B`。实现者只读本页 §0.7、CTR-ITEM-14-023、已验收 006-A、13-004 `FileWritePort`。不得把 12-005 / 13-005 / 16-001 整页标 ready。不得开放 edit-file hunk / run-command / script。不得占用 `FX-ITEM-14-003` / `FX-ITEM-14-005`。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-14` / `ACT-ITEM-14-006` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |

## 当前结论

006-A 已交付只读 `read-file` / `search-files`。13-004 父页 `ready/done`：`preparePatch` / `commitPatch` 在 Host 内 same-command `assert_active`。12-005 leftover 仍 blocked（OS）；本页不消费 Seatbelt。16-001 checkpoint 无 ready 表时 13-004 已 fail-closed `CHECKPOINT_REQUIRED`——本页不得发明 checkpoint mint。

本页 leftover 剩余唯一产品已交付 **`createWriteFileBuiltin`**：duck-type `FileWritePort`，先 `preparePatch` 再 `commitPatch`。edit-file / run-command / script / web-fetch → `TOOL_DISPATCH_UNAVAILABLE` 且 Port=0。这不是 edit hunk / command Host / checkpoint mint。

## leftover（006 剩余唯一产品，已交付）

**已关闭：** 006-A 只读 builtin。本页 leftover `createWriteFileBuiltin`。

**本轮明确不另冻：**

- **edit-file hunk grammar**：13-004 P0 只 `replace-text-v1`。hunk 后继。
- **run-command / script**：无 CommandPort/ScriptPort 本页不得发明。
- **12-005 OS isolation**：007-B P1。13-004 已消费 `assert_active`。
- **durable 13-005 queue / 16-001 checkpoint mint / Grant 表**：Host 缺表 fail-closed，本页不得造表。
- **006-B 字母页**：禁止。

### 0.7 剩余产品（本页 `ready/ready` 唯一 allowlist）

```text
createWriteFileBuiltin({ files })
  builtinId="write-file"
  invoke({ prepare, commit })
→ duck-type files.preparePatch(prepare)
→ duck-type files.commitPatch(commit)
→ 原样抛 FILE_* / PATCH_* / CHECKPOINT_REQUIRED / SECRET_SCAN_REQUIRED / SANDBOX_LEASE_*
```

factory 闭集键仅 `files`。`prepare`/`commit` 是 13-004 已冻信封，本页不发明第三 grammar。extra `origin`/`path`/`fetch`/`hunk` 非法。architecture：adapter 只 import `agent/ports`；禁止 `policy/**` / `host/**`。

**CTR-ITEM-14-023。** fixture `FX-ITEM-14-017`。不得占用 `FX-ITEM-14-003` / `005`。

允许修改：

```text
packages/sdk/src/tool/adapters/builtin/write-file.ts
packages/sdk/test/fixtures/item-14/builtin-write.v1.json
packages/sdk/test/item-14/p0/builtin-write.test.ts
docs/items/ITEM-14-tool-runtime/work-orders/WO-ITEM-14-006.md
docs/items/ITEM-14-tool-runtime/contract.md
docs/items/ITEM-14-tool-runtime/behavior.md
docs/items/ITEM-14-tool-runtime/README.md
docs/items/ITEM-14-tool-runtime/plan.md
```

## 1. 功能与目标

Deliver Authorized-root file, command and script builtin adapters with exact refs, bounded outputs, stable errors and evidence for the frozen ACT-ITEM-14-006 boundary.

> 这是候选描述，不代表 Contract 已冻结。

## 2. 必要背景与系统边界

待设计：说明为什么做、处于哪一层、真实消费者、上游/下游 owner，以及明确不做什么。

## 3. 架构位置与调用链

待设计：给出实际组件、输入输出、副作用边界，以及从 public/application/domain/port/adapter 到 receipt/event 的完整调用链。

## 4. 技术逻辑

待设计：写清模块职责、关键算法和顺序、状态转换、幂等/并发/失败/恢复机制，以及禁止的替代实现。

## 5. Contract

待设计：逐项写出本任务消费或产出的 Contract，包括 input、output、stable error、Mock、consumer 和 versioning。

本 leftover 冻结 CTR-ITEM-14-023。edit-file hunk / command / OS Seatbelt 不得由执行者补猜。

## 6. 行为与边界

待设计：覆盖正常、校验失败、取消/超时、并发、崩溃恢复、安全与隐私行为，并列出唯一允许修改的文件。

## 7. 验收

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-14/p0/builtin-write.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-14/p0/builtin-read.test.ts
node scripts/check-architecture.mjs --verify-only
```

DoD：write-file 先 prepare 再 commit；缺 Port 方法 invoke=0；CHECKPOINT_REQUIRED 原样上抛；edit/command invoke=0；无 `006-B`。

## 8. 失败与恢复

- 越出 §0.7 的 edit-file hunk / run-command / 12-005 OS / `006-B` 属于越界。
- 不得借本页把 12-005 / 13-005 / 16-001 标 ready。

## 9. 开工顺序

1. 只实现 §0.7 allowlist。
2. focused `FX-ITEM-14-017` + 006-A 回归 + `ARCHITECTURE_VALID`。
3. 不得新建 `006-B`。
