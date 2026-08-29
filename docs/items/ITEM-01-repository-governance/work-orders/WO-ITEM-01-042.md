# WO-ITEM-01-042 Runtime Core public evaluate leftover-pin tool.prepare chain

> ITEM-01 唯一 composition writer。阶段 3 Runtime Core：把 01-041 public `runtime.policy.evaluate` allow 九键 leftover-pin 进 01-038 public `runtime.tool.prepare` legal-min 链。不二次构造 factory。不改 01-038 产品测试。不执行 Tool。不得占用 `CTR-ITEM-01-027` / `040`～`056` / `FX-ITEM-01-027`～`047`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior | `ITEM-01` / `ACT-ITEM-01-042` / `CTR-ITEM-01-057` / `BEH-ITEM-01-039` |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| Contract review | fresh scoped A 级 r1 `ACCEPT 0/0/0` |
| Implementation review | fresh scoped A 级 `ACCEPT 0/0/0` |
| Milestone / 风险 / 完成等级 | `Runtime Core` / `A` / `composition + public evaluate→tool leftover-pin` |
| 前置 | `WO-ITEM-01-041`、`WO-ITEM-01-038` accepted |
| 后继 | 阶段 3 Runtime Core 后继 unique 切片；不把 01-014 / 01-015 / 08-006 leftover 标 ready |
| 迁移分类 | `全新组装`；vendor copy=`0` |

01-038 legal-min 仍喂 synthetic `policyHandle`。01-041 已 leftover-pin public evaluate 到 01-034 prepared handle，allow 九键 leftover-pin 01-035 authorize。GOAL §7.2 禁止再堆无人消费的半边。本页唯一把 01-041 public allow 九键 leftover-pin 进 public tool.prepare 链。不是二次构造。不是 execute。不是改 01-038 fixture。不是 14-008 leftover KEEP_BLOCKED。

## 1. 功能与目标

clean App `createRuntime` 闭集不变，`composition.preset="local_agent"` 后 legal-min：

```text
effect.prepare → policy.evaluate EVAL-ALLOW → effect.authorize
→ checkpoint.prepare → root.prepare → tool.prepare
```

- `runtime.policy` own-keys 恰 `evaluate`
- `runtime.tool` own-keys 恰 `prepare`
- authorize `policyHandle` leftover-pin **CTR-ITEM-12-035** 九键（01-041 public evaluate 成功值，禁止 synthetic）
- tool.prepare leftover-pin **CTR-ITEM-14-033** 五键；authorizedHandle leftover-pin 01-035；commandHandle leftover-pin 01-036
- agent/effect/checkpoint/root/skill own-keys 不变

用户结果：public tool-call prepared handle 的 legal-min 链消费 01-041 public allow handle。

非目标：不 execute。不二次构造 `createM3PolicySourceV1` / `createM3ToolBrokerSourceV1`。不改 01-038 测试/fixture。不 mint PolicyReceipt。不改 AssembledModuleIdV1。不新增 specifier。Host command 增量=`0`。不把 01-014 / 01-015 / 08-006 leftover 标 ready。

## 2. 必要背景与系统边界

01-027 已构造 `createM3PolicySourceV1` 与 `createM3ToolBrokerSourceV1` 各一次。本页 **禁止** 再写。composition 不改产品接线。`snapshots.get` leftover-pin CTR-ITEM-01-045；本页不改。

禁止：改 12-013 / 14-013 factory；deep import `evaluatePolicy` / `deriveM3ToolCallIdV1`；execute；wrapping 08-006 leftover。

## 3. 架构位置与调用链

```text
01-041 public evaluate allow 九键
→ 01-035 authorize policyHandle
→ 01-033 checkpoint + 01-036 root.prepare
→ 01-038 tool.prepare leftover-pin CTR-ITEM-14-033
```

`createM3PolicySourceV1` / `createM3ToolBrokerSourceV1` 各恰 1 次构造。`m2-runtime.ts` 不新增 getter。`projectModule` **不**改 m3 set。

## 4. 技术逻辑

### 4.1 构造

不二次构造。源码出现第二次 `createM3PolicySourceV1(` 或 `createM3ToolBrokerSourceV1(` 为本页 Blocker。attachment 工厂键闭集 **不变**。

### 4.2 legal-min 链

1. public `effect.prepare` leftover-pin CTR-ITEM-01-049
2. public `policy.evaluate` leftover-pin CTR-ITEM-01-056 / CTR-ITEM-12-035，`preparedHandle` 为上一步成功值，矩阵 `EVAL-ALLOW`
3. public `effect.authorize` leftover-pin CTR-ITEM-01-050，`policyHandle` 为上一步 allow 九键（**禁止** synthetic）
4. public `checkpoint.prepare` leftover-pin CTR-ITEM-01-048
5. public `root.prepare` leftover-pin CTR-ITEM-01-051
6. public `tool.prepare` leftover-pin CTR-ITEM-14-033 五键

成功八键 leftover-pin 14-013：`schemaVersion,kind,callRef,effectRef,toolRef,state,commandKind,handleDigest`；`kind="m3-tool-call"`；`state="prepared"`；`commandKind="execute-program"`。digest 独立 oracle leftover-pin 14-013 tag `prologue-m3-tool-call-v1\0`。same prepare input replay digest 不变。永不 throw。

### 4.3 类型 / package / Host

不改 `Runtime` 字段名。不改 `EXPECTED_PACKAGE_INFO`。Host command 增量=0。禁止改 12-013 / 14-013 / 10-010 产品。禁止改 01-038 测试文件。

## 5. Contract

### CTR-ITEM-01-057

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。`runtime.policy` own-keys 恰 `evaluate`。`runtime.tool` own-keys 恰 `prepare`。legal-min 链 leftover-pin 01-041 allow 九键进 01-038 tool.prepare。agent/checkpoint/effect/root/skill own-keys 仍 leftover-pin CTR-ITEM-01-047/048/050/051/052。不占用 CTR-ITEM-01-027/040～056。composition 源码 `createM3PolicySourceV1` / `createM3ToolBrokerSourceV1` 各恰 1。不得含 `evaluatePolicy` / `deriveM3ToolCallIdV1` / `execute(` / `spawn` / `issue(`。
- **输入 / 输出：** attachment 工厂闭集不变。tool.prepare 五键原样透传。success 八键 leftover-pin 14-013。digest tag 由 CTR-ITEM-14-033 拥有。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** 透传 CTR-ITEM-14-033 `TOOL_INPUT_INVALID`。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。prepare 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-048`。01-041/01-038 回归。Memory 不证明 Host。
- **版本：** `1`。legal-min 退回 synthetic policyHandle、升 execute、二次构造 factory、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0 为 breaking。本条 **不** supersede CTR-ITEM-01-053 / 056。本条 **不** 拥有 CTR-ITEM-12-035 / CTR-ITEM-14-033。

## 6. 行为与边界

允许修改：

```text
packages/sdk/test/item-01/p0/m3-attached-policy-tool.test.ts
packages/sdk/test/fixtures/item-01/m3-attached-policy-tool.v1.json
docs/items/ITEM-01-repository-governance/{README.md,plan.md,contract.md,behavior.md}
docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-042.md
docs/items/ITEM-01-repository-governance/roadmap.md
GOAL.md
```

禁止改 `m3-runtime.ts` / `m2-runtime.ts` 产品、01-038/01-041 测试与 fixture、12-013 / 14-013 产品、`architecture.md`、`crates/**`、Host ACL。禁止占用 `FX-ITEM-01-001`～`047`。禁止 `new Date`、`evaluatePolicy`、`deriveM3ToolCallIdV1`、`execute(`、`spawn`、`issue(`。禁止 wrapping 08-006 leftover。禁止二次构造。数字字面不得下划线。禁止 import `agent/core/application`。

N/A：Host/Provider/Tauri。secret：error/handle 不得含 path。

## 7. 验收

fixture `{schemaVersion:1,fixtureId:"FX-ITEM-01-048",contractVersion:1,cases:[...]}`。至少：

1. `local_agent` 后 policy own-keys 恰 `["evaluate"]`、tool own-keys 恰 `["prepare"]`；agent/effect/checkpoint/root/skill own-keys 不变
2. legal-min：public prepare → evaluate EVAL-ALLOW → authorize → checkpoint → root.prepare → tool.prepare；ok 八键 `{callRef,commandKind,effectRef,handleDigest,kind,schemaVersion,state,toolRef}`；`kind="m3-tool-call"`；`state="prepared"`；digest 独立 oracle leftover-pin 14-013 tag `prologue-m3-tool-call-v1\0`
3. same tool.prepare input replay digest 不变
4. 源码 `createM3PolicySourceV1` / `createM3ToolBrokerSourceV1` 各 1 次构造；无 `evaluatePolicy` / `deriveM3ToolCallIdV1` / `execute(` / `spawn` / `issue(`；`m2-runtime.ts` 无那两个 factory；specifier 集仍 8

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-01/p0/m3-attached-policy-tool.test.ts packages/sdk/test/item-01/p0/m3-attached-policy.test.ts packages/sdk/test/item-01/p0/m3-attached-tool.test.ts --maxWorkers=1 --fileParallelism=false
node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false
node scripts/check-architecture.mjs --verify-only
node scripts/check-write-owners.mjs
node scripts/check-docs.mjs
node scripts/generate-api-report.mjs --verify-baseline
```

## 8. 失败与恢复

evaluate 无 durable 行。authorize/checkpoint 仍走既有 persist。same closed tool.prepare 两次 digest 相等。本 handle 不能替代 Host execute。

## 9. 开工顺序

01-041 + 01-038 accepted → 冻结 CTR-ITEM-01-057 revision 1 → Contract r1 → 实现 focused public evaluate→tool 链 + fixture（不二次构造、不改 01-038）→ 回归 focused 两遍 + tsc/architecture/write-owners/docs/API baseline → implementation Blocker/P1=0 → `ready/done/accepted`。
