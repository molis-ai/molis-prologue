# WO-ITEM-01-038 Runtime Core public tool-call prepare

> ITEM-01 唯一 composition writer。阶段 3 Runtime Core：在已验收 `createM3RuntimeAttachmentV1` 上 **unique-consume** 已构造的 `createM3ToolBrokerSourceV1`，发布 public `runtime.tool.prepare` leftover-pin **`CTR-ITEM-14-033`**，输入 leftover-pin 01-035 authorized handle 与 01-036 command handle。不二次构造 factory。不执行 Tool。不得占用 `CTR-ITEM-01-027` / `040`～`052` / `FX-ITEM-01-027`～`043`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior | `ITEM-01` / `ACT-ITEM-01-038` / `CTR-ITEM-01-053` / `BEH-ITEM-01-035` |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| Contract review | fresh scoped A 级 r1 `ACCEPT 0/0/2` |
| Implementation review | fresh scoped A 级 `ACCEPT 0/0/1` |
| Milestone / 风险 / 完成等级 | `Runtime Core` / `A` / `composition + public tool-call prepare` |
| 前置 | `WO-ITEM-01-037`、`WO-ITEM-01-036`、`WO-ITEM-14-013` accepted |
| 后继 | 阶段 3 Runtime Core 后继 unique 切片；不把 01-014 / 01-015 / 08-006 leftover 标 ready |
| 迁移分类 | `全新组装`；vendor copy=`0` |

14-013 已交付 `createM3ToolBrokerSourceV1`，01-027 已构造一次并发布 `runtime.tool.prepare`，但当时 public 拿不到 leftover-pin 10-010/13-012 handle。01-035/01-036 已把 authorized/command 接到 `createRuntime`。GOAL §7.2 禁止再堆无人消费的半边。本页唯一把 public tool.prepare leftover-pin 到那两枚 public handle。不是二次构造。不是 execute。不是 14-008 leftover KEEP_BLOCKED。

## 1. 功能与目标

clean App `createRuntime` 闭集不变，`composition.preset="local_agent"` 后：

- `runtime.tool` own-keys 恰 `prepare`
- `prepare({schemaVersion,authorizedHandle,commandHandle,toolRef,idempotencyKey})` leftover-pin **`CTR-ITEM-14-033`**
- `authorizedHandle` leftover-pin **CTR-ITEM-10-072** / **CTR-ITEM-01-050**
- `commandHandle` leftover-pin **CTR-ITEM-13-066** / **CTR-ITEM-01-051**
- agent/effect/checkpoint/root/skill own-keys 不变

用户结果：public facade 上签发 `m3-tool-call` prepared handle。

非目标：不 execute / confirm / cancel。不二次构造 `createM3ToolBrokerSourceV1`。不改 AssembledModuleIdV1。不新增 specifier。Host command 增量=`0`。不把 01-014 / 01-015 / 08-006 leftover 标 ready。

## 2. 必要背景与系统边界

01-027 已构造 `createM3ToolBrokerSourceV1({schemaVersion:1})`。本页 **禁止** 再写一次该调用。composition 只 leftover-pin public 五键 prepare 透传到已捕获 broker。`snapshots.get` leftover-pin CTR-ITEM-01-045；本页不改。

禁止：改 14-013 factory 键；deep import `deriveM3ToolCallIdV1` 到 composition；execute/spawn；wrapping 08-006 leftover。

## 3. 架构位置与调用链

```text
createM3RuntimeAttachmentV1 已构造一次 createM3ToolBrokerSourceV1
→ runtime.tool.prepare leftover-pin CTR-ITEM-14-033
→ authorizedHandle leftover-pin 01-035
→ commandHandle leftover-pin 01-036
```

composition 源码必须已含 `createM3ToolBrokerSourceV1` 恰好一次。禁止 import `deriveM3ToolCallIdV1`。`m2-runtime.ts` 不新增 getter。`projectModule` **不**改 m3 set。

## 4. 技术逻辑

### 4.1 构造

不二次构造。若源码出现第二次 `createM3ToolBrokerSourceV1(` 为本页 Blocker。attachment 工厂键闭集 **不变**。

### 4.2 public `prepare`

prepare required 恰 `schemaVersion,authorizedHandle,commandHandle,toolRef,idempotencyKey` leftover-pin **CTR-ITEM-14-033**。extra-key → leftover-pin 14-013 `TOOL_INPUT_INVALID`。两枚 handle 与 `toolRef` **原样**交给 14-013；composition **不**重读 ExactRef。

`authorizedHandle` leftover-pin CTR-ITEM-10-072 七键，`kind="m3-authorized-effect"`，`state="authorized"`。`commandHandle` leftover-pin CTR-ITEM-13-066 八键，`kind="m3-authorized-root-command"`，`state="prepared"`，`commandKind="execute-program"`。`toolRef` leftover-pin ExactRef `"tool"` `{kind,id,revision}`。`authorized.effectRef` 与 `commandHandle.effectRef` 三键必须全等，否则 `TOOL_INPUT_INVALID`。成功八键 leftover-pin 14-013：`schemaVersion,kind,callRef,effectRef,toolRef,state,commandKind,handleDigest`；`kind="m3-tool-call"`；`state="prepared"`；`commandKind="execute-program"`。handle 无 path/argv/env。无 persist。永不 throw。

### 4.3 类型 / package / Host

不改 `Runtime` / `M2RuntimeV1` 字段名（`tool?: unknown` 已存在）。不改 `EXPECTED_PACKAGE_INFO`。不改 `agent-p0.ts`。Host command 增量=0。禁止改 14-013 产品。

## 5. Contract

### CTR-ITEM-01-053

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。`runtime.tool` own-keys 恰 `prepare`。prepare leftover-pin **CTR-ITEM-14-033**。agent/checkpoint/effect/root/skill own-keys 仍 leftover-pin CTR-ITEM-01-047/048/050/051/052。不占用 CTR-ITEM-01-027/040～052。composition 源码 `createM3ToolBrokerSourceV1` 出现次数恰 1。不得含 `deriveM3ToolCallIdV1` / `execute(` / `spawn` / `issue(`。
- **输入 / 输出：** attachment 工厂闭集不变。prepare 五键原样透传。success 八键 prepared tool-call handle leftover-pin 14-013。digest tag 由 CTR-ITEM-14-033 拥有。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** 透传 CTR-ITEM-14-033 `TOOL_INPUT_INVALID`。prepare extra-key `TOOL_INPUT_INVALID`。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。prepare 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-044`。01-036/01-035 回归。14-013 leftover-pin 回归。Memory 不证明 Host。
- **版本：** `1`。去掉 `runtime.tool.prepare`、升 execute、二次构造 14-013 factory、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0 为 breaking。本条 **不** supersede 其他 facade own-keys。

## 6. 行为与边界

允许修改：

```text
packages/sdk/test/item-01/p0/m3-attached-tool.test.ts
packages/sdk/test/fixtures/item-01/m3-attached-tool.v1.json
docs/items/ITEM-01-repository-governance/{README.md,plan.md,contract.md,behavior.md}
docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-038.md
docs/items/ITEM-01-repository-governance/roadmap.md
GOAL.md
```

禁止改 14-013 公式与 tool 产品、`m3-runtime.ts` / `m2-runtime.ts` 产品（除非发现未接线，本页预期已接线）、`architecture.md`、`crates/**`、Host ACL、AssembledModuleIdV1。禁止占用 `FX-ITEM-01-001`～`043`。禁止 `new Date`、`execute(`、`spawn`、`issue(`。禁止 wrapping 08-006 leftover。禁止二次构造 `createM3ToolBrokerSourceV1`。数字字面不得下划线。禁止 import `agent/core/application`。

N/A：Host/Provider/Tauri。secret：error/handle 不得含 path。

## 7. 验收

fixture `{schemaVersion:1,fixtureId:"FX-ITEM-01-044",contractVersion:1,cases:[...]}`。至少：

1. `local_agent` 后 `runtime.tool` own-keys sort 恰 `["prepare"]`；agent/effect/checkpoint/root/skill own-keys 不变
2. legal-min：public prepare effect → authorize → checkpoint → root.prepare → tool.prepare 五键；ok 八键 `{callRef,commandKind,effectRef,handleDigest,kind,schemaVersion,state,toolRef}`；`kind="m3-tool-call"`；`state="prepared"`；digest 独立 oracle leftover-pin 14-013 tag `prologue-m3-tool-call-v1\0`
3. same prepare input replay digest 不变
4. extra-key 或 authorized `state` mismatch 或 effectRef 三键不等 → `TOOL_INPUT_INVALID`
5. 源码 `createM3ToolBrokerSourceV1` 出现 1 次；无 `deriveM3ToolCallIdV1` / `execute(` / `spawn`；`m2-runtime.ts` 无 `createM3ToolBrokerSourceV1`；specifier 集仍 8

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-01/p0/m3-attached-tool.test.ts packages/sdk/test/item-01/p0/m3-attached-root.test.ts packages/sdk/test/item-14/p0/m3-tool-broker-source.test.ts --maxWorkers=1 --fileParallelism=false
node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false
node scripts/check-architecture.mjs --verify-only
node scripts/check-write-owners.mjs
node scripts/check-docs.mjs
node scripts/generate-api-report.mjs --verify-baseline
```

## 8. 失败与恢复

无 durable 行。same closed input 两次 digest 相等。本 handle 不能替代 Host execute；崩溃后 caller 再 authorize/root/tool.prepare。

## 9. 开工顺序

01-037 + 01-036 + 14-013 accepted → 冻结 CTR-ITEM-01-053 revision 1 → Contract r1 → 实现 focused public tool-call 链 + fixture（不二次构造）→ 回归 focused 两遍 + tsc/architecture/write-owners/docs/API baseline → implementation Blocker/P1=0 → `ready/done/accepted`。
