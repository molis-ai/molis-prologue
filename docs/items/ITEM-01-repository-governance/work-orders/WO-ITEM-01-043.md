# WO-ITEM-01-043 Runtime Core public tool.prepare leftover-pin attached start

> ITEM-01 唯一 composition writer。阶段 3 Runtime Core：把 01-042 public `runtime.tool.prepare` 八键 leftover-pin 进 01-030 public attached `runtime.agent.start`。不二次构造 factory。不改 01-030 产品测试。不 execute。不得占用 `CTR-ITEM-01-027` / `040`～`057` / `FX-ITEM-01-027`～`048`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior | `ITEM-01` / `ACT-ITEM-01-043` / `CTR-ITEM-01-058` / `BEH-ITEM-01-040` |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| Contract review | fresh scoped A 级 r1 `ACCEPT 0/0/1` |
| Implementation review | fresh scoped A 级 `ACCEPT 0/0/1`（P2 已关：legal-min 断言 public 八键闭集） |
| Milestone / 风险 / 完成等级 | `Runtime Core` / `A` / `composition + public tool.prepare→start leftover-pin` |
| 前置 | `WO-ITEM-01-042`、`WO-ITEM-01-030` accepted |
| 后继 | 阶段 3 Runtime Core 后继 unique 切片；不把 01-014 / 01-015 / 08-006 leftover 标 ready |
| 迁移分类 | `全新组装`；vendor copy=`0` |

01-030 attached start 仍喂 synthetic `toolCallHandle`。01-042 已 leftover-pin public evaluate→tool.prepare 八键。GOAL §7.2 禁止再堆无人消费的半边。本页唯一把该 public 八键 leftover-pin 进 attached start。不是二次构造。不是 execute。不是改 01-030 fixture。不是 08-006 leftover KEEP_BLOCKED。actual-export：08-016/08-018 leftover-pin 八键 `m3-tool-call`，与 01-038 public prepare 同形；`activeTurnRef.kind="agent-turn"` 不能 leftover-pin 20-011 `turnRef.kind="turn"`，本页不领取 invoke。

## 1. 功能与目标

clean App `createRuntime` 闭集不变，`composition.preset="local_agent"` 后 legal-min：

```text
effect.prepare → policy.evaluate EVAL-ALLOW → effect.authorize
→ checkpoint.prepare → root.prepare → tool.prepare
→ session.createSession → agent.prepare → agent.start（四键 attached）
```

- `runtime.tool` own-keys 恰 `prepare`
- `runtime.agent` own-keys 恰 `activate,continue,control,prepare,settle,start`
- start `toolCallHandle` leftover-pin **CTR-ITEM-14-033** 八键（01-042 public prepare 成功值，禁止 synthetic）
- start 成功 `toolCallRef` leftover-pin 该 `callRef` 三键
- policy/effect/checkpoint/root/skill own-keys 不变

用户结果：public attached start 消费 public tool.prepare handle。

非目标：不 execute。不二次构造 factory。不改 01-030 测试/fixture。不领取 skill.invoke（`activeTurnRef.kind` 不是 `"turn"`）。不改 AssembledModuleIdV1。不新增 specifier。Host command 增量=`0`。不把 01-014 / 01-015 / 08-006 leftover 标 ready。

## 2. 必要背景与系统边界

01-027/01-030/01-038 已构造 factory。本页 **禁止** 再写。composition 不改产品接线。

禁止：改 14-013 / 08-016 / 08-018 factory；deep import `deriveM3ToolCallIdV1` / `startAgentRunV1`；execute；wrapping 08-006 leftover；把 `activeTurnRef` leftover-pin 当 `turnRef`。

## 3. 架构位置与调用链

```text
01-042 public tool.prepare 八键
→ 01-030 attached start leftover-pin CTR-ITEM-08-041
→ handle.toolCallRef leftover-pin callRef
```

`createM3ToolBrokerSourceV1` / `createM3AttachedAgentLoopSourceV1` 各恰 1 次构造。`m2-runtime.ts` 不新增 getter。`projectModule` **不**改 m3 set。

## 4. 技术逻辑

### 4.1 构造

不二次构造。源码出现第二次 `createM3ToolBrokerSourceV1(` 或 `createM3AttachedAgentLoopSourceV1(` 为本页 Blocker。attachment 工厂键闭集 **不变**。

### 4.2 legal-min 链

1. public 01-042 链签发 `m3-tool-call` 八键
2. public `session.createSession`
3. public `agent.prepare` leftover-pin CTR-ITEM-01-044
4. public `agent.start` 四键 leftover-pin CTR-ITEM-08-041，`toolCallHandle` 为上一步 public 八键（**禁止** synthetic digest）

成功八键 leftover-pin 08-016：`schemaVersion,kind,runRef,sessionRef,operationRef,state,toolCallRef,handleDigest`；`kind="m3-agent-loop"`；`state="prepared"`；`toolCallRef` 三键全等 public `callRef`。same start 仍走 01-030 leftover-pin。永不 throw。

### 4.3 类型 / package / Host

不改 `Runtime` 字段名。Host command 增量=0。禁止改 14-013 / 08-018 产品。禁止改 01-030 测试文件。数字字面不得下划线。

## 5. Contract

### CTR-ITEM-01-058

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。`runtime.tool` own-keys 恰 `prepare`。legal-min 链 leftover-pin 01-042 public 八键进 01-030 attached start。agent own-keys 仍 leftover-pin CTR-ITEM-01-047。不占用 CTR-ITEM-01-027/040～057。composition 源码 `createM3ToolBrokerSourceV1` / `createM3AttachedAgentLoopSourceV1` 各恰 1。不得含 `deriveM3ToolCallIdV1` / `startAgentRunV1` / `execute(` / `spawn` / `issue(`。
- **输入 / 输出：** attachment 工厂闭集不变。start 四键原样透传。success 八键 leftover-pin 08-016。`toolCallRef` leftover-pin public `callRef`。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** 透传 CTR-ITEM-08-041 `AGENT_INPUT_INVALID`。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。start 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-049`。01-042/01-030 回归。Memory 不证明 Host。
- **版本：** `1`。legal-min 退回 synthetic toolCallHandle、升 execute、二次构造 factory、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0 为 breaking。本条 **不** supersede CTR-ITEM-01-045 / 053 / 057。本条 **不** 拥有 CTR-ITEM-14-033 / CTR-ITEM-08-041。

## 6. 行为与边界

允许修改：

```text
packages/sdk/test/item-01/p0/m3-attached-tool-start.test.ts
packages/sdk/test/fixtures/item-01/m3-attached-tool-start.v1.json
docs/items/ITEM-01-repository-governance/{README.md,plan.md,contract.md,behavior.md}
docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-043.md
docs/items/ITEM-01-repository-governance/roadmap.md
GOAL.md
```

禁止改 `m3-runtime.ts` / `m2-runtime.ts` 产品、01-042/01-030 测试与 fixture、14-013 / 08-018 产品、`architecture.md`、`crates/**`、Host ACL。禁止占用 `FX-ITEM-01-001`～`048`。禁止 `new Date`、`deriveM3ToolCallIdV1`、`startAgentRunV1`、`execute(`、`spawn`、`issue(`。禁止 wrapping 08-006 leftover。禁止二次构造。数字字面不得下划线。禁止 import `agent/core/application`。

N/A：Host/Provider/Tauri。secret：error/handle 不得含 prompt/path。

## 7. 验收

fixture `{schemaVersion:1,fixtureId:"FX-ITEM-01-049",contractVersion:1,cases:[...]}`。至少：

1. `local_agent` 后 tool own-keys 恰 `["prepare"]`；agent own-keys 恰 `activate,continue,control,prepare,settle,start`；policy/effect/checkpoint/root/skill own-keys 不变
2. legal-min：public 01-042 链 → prepare → attached start；ok 八键 leftover-pin 08-016；`kind="m3-agent-loop"`；`state="prepared"`；`toolCallRef` 三键全等 public `callRef`
3. 源码 `createM3ToolBrokerSourceV1` / `createM3AttachedAgentLoopSourceV1` 各 1 次构造；无 `deriveM3ToolCallIdV1` / `startAgentRunV1` / `execute(` / `spawn` / `issue(`；`m2-runtime.ts` 无那两个 factory；specifier 集仍 8

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-01/p0/m3-attached-tool-start.test.ts packages/sdk/test/item-01/p0/m3-attached-policy-tool.test.ts packages/sdk/test/item-01/p0/m3-attached-activate.test.ts --maxWorkers=1 --fileParallelism=false
node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false
node scripts/check-architecture.mjs --verify-only
node scripts/check-write-owners.mjs
node scripts/check-docs.mjs
node scripts/generate-api-report.mjs --verify-baseline
```

## 8. 失败与恢复

start persist 仍走 01-030 leftover-pin。本 handle 不能替代 Host execute。不领取 invoke。

## 9. 开工顺序

01-042 + 01-030 accepted → 冻结 CTR-ITEM-01-058 revision 1 → Contract r1 → 实现 focused public tool.prepare→start 链 + fixture（不二次构造、不改 01-030）→ 回归 focused 两遍 + tsc/architecture/write-owners/docs/API baseline → implementation Blocker/P1=0 → `ready/done/accepted`。
