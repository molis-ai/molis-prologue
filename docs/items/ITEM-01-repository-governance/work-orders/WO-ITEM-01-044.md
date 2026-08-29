# WO-ITEM-01-044 Runtime Core public tool.prepare leftover-pin 3-key start

> ITEM-01 唯一 composition writer。阶段 3 Runtime Core：把 01-042 public `runtime.tool.prepare` 八键 leftover-pin 进 01-027/01-029 三键 `runtime.agent.start`（08-016 loop）。不二次构造 factory。不改 01-027/01-029/01-043 产品测试。不 execute。不得占用 `CTR-ITEM-01-027` / `040`～`058` / `FX-ITEM-01-027`～`049`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior | `ITEM-01` / `ACT-ITEM-01-044` / `CTR-ITEM-01-059` / `BEH-ITEM-01-041` |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| Contract review | fresh scoped A 级 r1 `ACCEPT 0/0/0` |
| Implementation review | fresh scoped A 级 `ACCEPT 0/0/0` |
| Milestone / 风险 / 完成等级 | `Runtime Core` / `A` / `composition + public tool.prepare→3-key start leftover-pin` |
| 前置 | `WO-ITEM-01-043`、`WO-ITEM-01-029` accepted |
| 后继 | 阶段 3 Runtime Core 后继 unique 切片；不把 01-014 / 01-015 / 08-006 leftover 标 ready |
| 迁移分类 | `全新组装`；vendor copy=`0` |

01-043 leftover-pin 四键 attached start。01-027/01-029 三键 `start` 仍喂 synthetic `toolCallHandle`。GOAL §7.2 禁止再堆无人消费的半边。本页唯一把 01-042 public 八键 leftover-pin 进 08-016 三键 start。不是二次构造。不是 execute。不是改 01-027 fixture。不是 01-043 再包一层 attached。不是 08-006 leftover KEEP_BLOCKED。不领取 invoke。

## 1. 功能与目标

clean App `createRuntime` 闭集不变，`composition.preset="local_agent"` 后 legal-min：

```text
effect.prepare → policy.evaluate EVAL-ALLOW → effect.authorize
→ checkpoint.prepare → root.prepare → tool.prepare
→ session.createSession → agent.prepare → agent.start（三键 loop）
```

- start required 恰 `schemaVersion,bootstrap,toolCallHandle`（无 `candidateRef`）
- `toolCallHandle` leftover-pin **CTR-ITEM-14-033** 八键（01-042 public prepare 成功值，禁止 synthetic）
- 成功 `toolCallRef` leftover-pin 该 `callRef` 三键
- agent/tool/policy/effect/checkpoint/root/skill own-keys 不变

用户结果：public 三键 start 消费 public tool.prepare handle。

非目标：不 execute。不二次构造 `createM3ToolBrokerSourceV1` / `createM3AgentLoopSourceV1`。不改 01-027/01-029/01-043 测试。不四键 attached。不领取 invoke。不改 AssembledModuleIdV1。不新增 specifier。Host command 增量=`0`。不把 01-014 / 01-015 / 08-006 leftover 标 ready。

## 2. 必要背景与系统边界

01-027 已构造 `createM3AgentLoopSourceV1` 与 `createM3ToolBrokerSourceV1` 各一次。本页 **禁止** 再写。composition 不改产品接线。exact-key 分发：三键走 08-016 loop.start；四键含 `candidateRef` 走 08-018 attached.start（01-043）。本页只领取三键。

禁止：改 14-013 / 08-016 factory；deep import `deriveM3ToolCallIdV1` / `startAgentRunV1`；execute；wrapping 08-006 leftover。

## 3. 架构位置与调用链

```text
01-042 public tool.prepare 八键
→ 01-029 public prepare bootstrap
→ 三键 start leftover-pin CTR-ITEM-08-016 / CTR-ITEM-01-044
→ handle.toolCallRef leftover-pin callRef
```

`createM3ToolBrokerSourceV1` / `createM3AgentLoopSourceV1` 各恰 1 次构造。`m2-runtime.ts` 不新增 getter。`projectModule` **不**改 m3 set。

## 4. 技术逻辑

### 4.1 构造

不二次构造。源码出现第二次 `createM3ToolBrokerSourceV1(` 或 `createM3AgentLoopSourceV1(` 为本页 Blocker。attachment 工厂键闭集 **不变**。

### 4.2 legal-min 链

1. public 01-042 链签发 `m3-tool-call` 八键（断言 CTR-ITEM-14-033 八键闭集）
2. public `session.createSession`
3. public `agent.prepare` leftover-pin CTR-ITEM-01-044
4. public `agent.start` 三键 leftover-pin CTR-ITEM-01-044 / 08-016，`toolCallHandle` 为上一步 public 八键（**禁止** synthetic digest；**禁止** `candidateRef`）

成功八键 leftover-pin 08-016：`schemaVersion,kind,runRef,sessionRef,operationRef,state,toolCallRef,handleDigest`；`kind="m3-agent-loop"`；`state="prepared"`；`toolCallRef` 三键全等 public `callRef`。永不 throw。

### 4.3 类型 / package / Host

不改 `Runtime` 字段名。Host command 增量=0。禁止改 14-013 / 08-016 产品。禁止改 01-027/01-029/01-043 测试文件。数字字面不得下划线。

## 5. Contract

### CTR-ITEM-01-059

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。三键 start leftover-pin 01-042 public 八键。agent/tool own-keys 仍 leftover-pin CTR-ITEM-01-047/053。不占用 CTR-ITEM-01-027/040～058。composition 源码 `createM3ToolBrokerSourceV1` / `createM3AgentLoopSourceV1` 各恰 1。不得含 `deriveM3ToolCallIdV1` / `startAgentRunV1` / `execute(` / `spawn` / `issue(`。
- **输入 / 输出：** attachment 工厂闭集不变。start 三键原样透传。success 八键 leftover-pin 08-016。`toolCallRef` leftover-pin public `callRef`。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** 透传 CTR-ITEM-08-016 `AGENT_INPUT_INVALID`。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。start 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-050`。01-043/01-029 回归。Memory 不证明 Host。
- **版本：** `1`。legal-min 退回 synthetic toolCallHandle、升 execute、二次构造 factory、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0 为 breaking。本条 **不** supersede CTR-ITEM-01-044 / 053 / 058。本条 **不** 拥有 CTR-ITEM-14-033 / CTR-ITEM-08-016。

## 6. 行为与边界

允许修改：

```text
packages/sdk/test/item-01/p0/m3-loop-tool-start.test.ts
packages/sdk/test/fixtures/item-01/m3-loop-tool-start.v1.json
docs/items/ITEM-01-repository-governance/{README.md,plan.md,contract.md,behavior.md}
docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-044.md
docs/items/ITEM-01-repository-governance/roadmap.md
GOAL.md
```

禁止改 `m3-runtime.ts` / `m2-runtime.ts` 产品、01-043/01-029/01-027 测试与 fixture、14-013 / 08-016 产品、`architecture.md`、`crates/**`、Host ACL。禁止占用 `FX-ITEM-01-001`～`049`。禁止 `new Date`、`deriveM3ToolCallIdV1`、`startAgentRunV1`、`execute(`、`spawn`、`issue(`。禁止 wrapping 08-006 leftover。禁止二次构造。数字字面不得下划线。禁止 import `agent/core/application`。

N/A：Host/Provider/Tauri。secret：error/handle 不得含 prompt/path。

## 7. 验收

fixture `{schemaVersion:1,fixtureId:"FX-ITEM-01-050",contractVersion:1,cases:[...]}`。至少：

1. `local_agent` 后 tool own-keys 恰 `["prepare"]`；agent own-keys 恰 `activate,continue,control,prepare,settle,start`；policy/effect/checkpoint/root/skill own-keys 不变
2. legal-min：public 01-042 链（八键闭集）→ prepare → 三键 start；ok 八键 leftover-pin 08-016；`kind="m3-agent-loop"`；`state="prepared"`；`toolCallRef` 三键全等 public `callRef`；输入无 `candidateRef`
3. 源码 `createM3ToolBrokerSourceV1` / `createM3AgentLoopSourceV1` 各 1 次构造；无 `deriveM3ToolCallIdV1` / `startAgentRunV1` / `execute(` / `spawn` / `issue(`；`m2-runtime.ts` 无那两个 factory；specifier 集仍 8

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-01/p0/m3-loop-tool-start.test.ts packages/sdk/test/item-01/p0/m3-attached-tool-start.test.ts packages/sdk/test/item-01/p0/m3-start-prepare.test.ts --maxWorkers=1 --fileParallelism=false
node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false
node scripts/check-architecture.mjs --verify-only
node scripts/check-write-owners.mjs
node scripts/check-docs.mjs
node scripts/generate-api-report.mjs --verify-baseline
```

## 8. 失败与恢复

start persist 仍走 08-016 leftover-pin。本 handle 不能替代 Host execute。不领取 invoke。不四键 attached。

## 9. 开工顺序

01-043 + 01-029 accepted → 冻结 CTR-ITEM-01-059 revision 1 → Contract r1 → 实现 focused public 三键 start 链 + fixture（不二次构造、不改 01-043）→ 回归 focused 两遍 + tsc/architecture/write-owners/docs/API baseline → implementation Blocker/P1=0 → `ready/done/accepted`。
