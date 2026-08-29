# WO-ITEM-01-074 Runtime Core public checkpoint.inspect leftover-pin after same-key stop replay

> ITEM-01 唯一 composition writer。阶段 3 Runtime Core：把 01-033 public `runtime.checkpoint.inspect` leftover-pin 进 01-049 same-key stop replay 之后。不二次构造 factory。不改 01-032/01-033/01-049/01-063/01-073 产品测试。不 execute。不得占用 `CTR-ITEM-01-027` / `040`～`088` / `FX-ITEM-01-027`～`079`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior | `ITEM-01` / `ACT-ITEM-01-074` / `CTR-ITEM-01-089` / `BEH-ITEM-01-071` |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| Contract review | fresh scoped A 级 r1 `ACCEPT 0/0/1`（P2 wrapping-too-thin：test-only leftover-pin，产品不变） |
| Implementation review | fresh scoped A 级 `ACCEPT 0/0/1` |
| Milestone / 风险 / 完成等级 | `Runtime Core` / `A` / `composition + public checkpoint.inspect after same-key stop replay leftover-pin` |
| 前置 | `WO-ITEM-01-073`、`WO-ITEM-01-063`、`WO-ITEM-01-049` accepted |
| 后继 | 阶段 3 Runtime Core 后继 unique 切片；不把 01-014 / 01-015 / 08-006 leftover 标 ready |
| 迁移分类 | `全新组装`；vendor copy=`0` |

01-073 leftover-pin checkpoint.inspect 在 failed-settled stop 之后仍 `capturing`。01-063 leftover-pin effect.inspect 在 same-key stop replay 之后。GOAL §7.2 禁止再堆无人消费的半边。本页唯一把 public checkpoint.inspect leftover-pin 进 01-049 same-key stop replay 之后。不是二次构造。不是 execute。不是改 01-032/01-033/01-049/01-063/01-073 fixture。不是 retry。不是 08-006 leftover KEEP_BLOCKED。不领取 invoke。

## 1. 功能与目标

clean App `createRuntime` 闭集不变，`composition.preset="local_agent"` 后 legal-min：

```text
01-042 链 → tool.prepare 八键
→ session.createSession → agent.prepare → 四键 attached start（public toolCallHandle）
→ activate → first control kind=stop → same-key replay → checkpoint.inspect capturing checkpointRef
```

- start `toolCallHandle` leftover-pin **CTR-ITEM-14-033** 八键（禁止 synthetic）
- first stop leftover-pin **CTR-ITEM-08-044**；`previousState="running"`；`state="cancelled"`
- same-key replay leftover-pin `state` / `runRevision` 与 first 全等；`previousState="cancelled"`
- inspect leftover-pin 01-033 输入；same-key stop replay 之后仍 leftover-pin `record.state="capturing"`
- `toolCallRef` 三键全等 public `callRef`
- agent/tool/policy/effect/checkpoint/root/skill own-keys 不变

用户结果：public checkpoint.inspect 在 01-049 same-key stop replay 之后仍消费 capturing handle 并 leftover-pin `capturing`。

非目标：不 execute。不二次构造 factory。不改 01-032/01-033/01-049/01-063/01-073 测试。不 `kind:"retry"`。不领取 invoke。不改 AssembledModuleIdV1。不新增 specifier。Host command 增量=`0`。不把 01-014 / 01-015 / 08-006 leftover 标 ready。

## 2. 必要背景与系统边界

01-027/01-030/01-032/01-033/01-038/01-049 已构造 factory。本页 **禁止** 再写。composition 不改产品接线。

禁止：改 07-011 / 08-018 factory；deep import `persistCheckpointV1` / `getCheckpointV1` / `controlAgentRunV1`；execute；wrapping 08-006 leftover。

## 3. 架构位置与调用链

```text
01-049 public same-key stop replay
→ 01-033 public checkpoint.inspect leftover-pin capturing
```

`createM3CheckpointSourceV1` / `createM3AttachedAgentLoopSourceV1` / `createM3AttachedAgentControlSourceV1` / `createM3ToolBrokerSourceV1` 各恰 1 次构造。`m2-runtime.ts` 不新增 getter。`projectModule` **不**改 m3 set。

## 4. 技术逻辑

### 4.1 构造

不二次构造。源码出现第二次上述 factory `(` 为本页 Blocker。attachment 工厂键闭集 **不变**。

### 4.2 legal-min 链

1. public 01-042 链签发 `m3-tool-call` 八键（断言 CTR-ITEM-14-033 八键闭集）并保留 capturing `checkpointRef`
2. public `session.createSession` + `agent.prepare`
3. public 四键 `start` leftover-pin CTR-ITEM-08-041，`toolCallHandle` 为 public 八键
4. public `activate` leftover-pin CTR-ITEM-08-041
5. public `control` leftover-pin CTR-ITEM-08-044，`kind="stop"`；`previousState="running"`；`state="cancelled"`
6. public same-key `control` leftover-pin 同一 `idempotencyKey`；`state` / `runRevision` 与 first 全等；`previousState="cancelled"`
7. public checkpoint.inspect leftover-pin capturing `checkpointRef`，`record.state="capturing"`

永不 throw。

### 4.3 类型 / package / Host

不改 `Runtime` 字段名。Host command 增量=0。禁止改 07-011/08-018 产品。禁止改 01-032/01-033/01-049/01-063/01-073 测试文件。数字字面不得下划线。

## 5. Contract

### CTR-ITEM-01-089

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。legal-min 链 leftover-pin 01-033 public inspect 进 01-049 same-key stop replay 之后。agent own-keys 仍 leftover-pin CTR-ITEM-01-047。不占用 CTR-ITEM-01-027/040～088。composition 源码上述四 factory 各恰 1。不得含 `persistCheckpointV1` / `getCheckpointV1` / `controlAgentRunV1` / `execute(` / `spawn` / `issue(`。
- **输入 / 输出：** attachment 工厂闭集不变。inspect/control 原样透传。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** 透传 01-033 inspect / CTR-ITEM-08-044。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。inspect 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-080`。01-032/01-033/01-049/01-063 回归。Memory 不证明 Host。
- **版本：** `1`。legal-min 退回 fail-stop-only checkpoint inspect、升 execute/retry、二次构造 factory、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0 为 breaking。本条 **不** supersede CTR-ITEM-01-047 / 058 / 078 / 086 / 088。本条 **不** 拥有 01-033 inspect Contract。

## 6. 行为与边界

允许修改：

```text
packages/sdk/test/item-01/p0/m3-attached-tool-checkpoint-replay.test.ts
packages/sdk/test/fixtures/item-01/m3-attached-tool-checkpoint-replay.v1.json
docs/items/ITEM-01-repository-governance/{README.md,plan.md,contract.md,behavior.md}
docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-074.md
docs/items/ITEM-01-repository-governance/roadmap.md
GOAL.md
```

禁止改 `m3-runtime.ts` / `m2-runtime.ts` 产品、01-032/01-033/01-049/01-063/01-073 测试与 fixture、07-011/08-018 产品、`architecture.md`、`crates/**`、Host ACL。禁止占用 `FX-ITEM-01-001`～`079`。禁止 `new Date`、`persistCheckpointV1`、`getCheckpointV1`、`controlAgentRunV1`、`execute(`、`spawn`、`issue(`。禁止 wrapping 08-006 leftover。禁止二次构造。数字字面不得下划线。禁止 import `agent/core/application`。

N/A：Host/Provider/Tauri。secret：error/handle 不得含 prompt/path。

## 7. 验收

fixture `{schemaVersion:1,fixtureId:"FX-ITEM-01-080",contractVersion:1,cases:[...]}`。至少：

1. `local_agent` 后 agent own-keys 恰 `activate,continue,control,prepare,settle,start`；effect/tool/policy/checkpoint/root/skill own-keys 不变
2. legal-min：public 01-042 链（八键闭集）→ 四键 start → activate → first stop `previousState="running"` `state="cancelled"` → same-key replay `state`/`runRevision` 全等 `previousState="cancelled"` → checkpoint.inspect capturing `record.state="capturing"`；`toolCallRef` 三键全等 public `callRef`
3. 源码四 factory 各 1 次构造；无 `persistCheckpointV1` / `getCheckpointV1` / `controlAgentRunV1` / `execute(` / `spawn` / `issue(`；`m2-runtime.ts` 无那四 factory；specifier 集仍 8

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-01/p0/m3-attached-tool-checkpoint-replay.test.ts packages/sdk/test/item-01/p0/m3-attached-tool-checkpoint-fail-stop.test.ts packages/sdk/test/item-01/p0/m3-attached-tool-replay-inspect.test.ts packages/sdk/test/item-01/p0/m3-attached-effect.test.ts --maxWorkers=1 --fileParallelism=false
node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false
node scripts/check-architecture.mjs --verify-only
node scripts/check-write-owners.mjs
node scripts/check-docs.mjs
node scripts/generate-api-report.mjs --verify-baseline
```

## 8. 失败与恢复

checkpoint inspect persist 仍走 07-011 leftover-pin。control persist 仍走 08-021 leftover-pin。本 inspect 不能替代 Host execute。不领取 invoke。不 retry。

## 9. 开工顺序

01-073 + 01-063 + 01-049 accepted → 冻结 CTR-ITEM-01-089 revision 1 → Contract r1 → 实现 focused public checkpoint-inspect-after-same-key-replay 链 + fixture（不二次构造、不改 01-049/01-063/01-073）→ 回归 focused 两遍 + tsc/architecture/write-owners/docs/API baseline → implementation Blocker/P1=0 → `ready/done/accepted`。
