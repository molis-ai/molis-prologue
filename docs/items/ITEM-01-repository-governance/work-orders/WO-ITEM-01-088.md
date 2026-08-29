# WO-ITEM-01-088 Runtime Core public effect.inspect leftover-pin after policy.evaluate duplicate-collapse

> ITEM-01 唯一 composition writer。阶段 3 Runtime Core：把 01-034 public `runtime.effect.inspect` leftover-pin 进 01-041 `policy.evaluate` duplicate-collapse 之后。不二次构造 factory。不改 01-034/01-041/01-052/01-079/01-080/01-085/01-086/01-087 产品测试。不 execute。不得占用 `CTR-ITEM-01-027` / `040`～`102` / `FX-ITEM-01-027`～`093`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior | `ITEM-01` / `ACT-ITEM-01-088` / `CTR-ITEM-01-103` / `BEH-ITEM-01-085` |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| Contract review | fresh scoped A 级 r1 `ACCEPT 0/0/1`（P2 wrapping-too-thin：test-only leftover-pin，产品不变） |
| Implementation review | fresh scoped A 级 `ACCEPT 0/0/1` |
| Milestone / 风险 / 完成等级 | `Runtime Core` / `A` / `composition + public effect.inspect after policy.evaluate duplicate-collapse leftover-pin` |
| 前置 | `WO-ITEM-01-087`、`WO-ITEM-01-079`、`WO-ITEM-01-041` accepted |
| 后继 | 阶段 3 Runtime Core 后继 unique 切片；不把 01-014 / 01-015 / 08-006 leftover 标 ready |
| 迁移分类 | `全新组装`；vendor copy=`0` |

01-079 leftover-pin effect.inspect 在 EVAL-ALLOW 之后再 authorize。01-087 leftover-pin 在 EVAL-WINNER-TOTAL-ORDER 之后。本页唯一把 public effect.inspect leftover-pin 进 EVAL-DUPLICATE-COLLAPSE 之后。duplicate-collapse `decision="allow"` `hard=false` `reasonCode="POLICY_RULE_ALLOW"`，`approvalPolicy="on_request"`，三份重复 allow 规则折叠为 1，effect current lineage 仍 leftover-pin `prepared`。不二次 authorize（01-079 已 leftover-pin allow 后 authorize）。不是二次构造。不是 execute。不是改 01-034/01-041/01-052/01-079/01-080/01-085/01-086/01-087 fixture。不是 retry。不是 08-006 leftover KEEP_BLOCKED。不领取 invoke。不领取 3-key loop activate。

## 1. 功能与目标

clean App `createRuntime` 闭集不变，`composition.preset="local_agent"` 后 legal-min：

```text
effect.prepare → policy.evaluate EVAL-DUPLICATE-COLLAPSE
→ effect.inspect original prepared（仍 prepared）
```

- evaluate leftover-pin 01-041；`decision="allow"`；`hard=false`；`reasonCode="POLICY_RULE_ALLOW"`
- inspect leftover-pin **CTR-ITEM-10-070** 输入 / **CTR-ITEM-10-071** 表面；duplicate-collapse 之后仍 leftover-pin `value.state="prepared"`
- 不二次 authorize / 不 root.prepare / 不 tool.prepare（01-079 已 leftover-pin allow 后 authorize）
- agent/tool/policy/effect/checkpoint/root/skill own-keys 不变

用户结果：public effect.inspect 在 01-041 policy.evaluate duplicate-collapse 之后仍消费 original prepared ref 并 leftover-pin `prepared`。

非目标：不 execute。不二次构造 factory。不改 01-034/01-041/01-052/01-079/01-080/01-085/01-086/01-087 测试。不 `kind:"retry"`。不领取 invoke。不领取 3-key loop activate。不改 AssembledModuleIdV1。不新增 specifier。Host command 增量=`0`。不把 01-014 / 01-015 / 08-006 leftover 标 ready。

## 2. 必要背景与系统边界

01-027/01-034/01-038/01-041 已构造 factory。本页 **禁止** 再写。composition 不改产品接线。

禁止：改 10-009 / 12-013 factory；deep import `persistPreparedEffectV1`；execute；wrapping 08-006 leftover。

## 3. 架构位置与调用链

```text
01-041 public policy.evaluate duplicate-collapse
→ 01-034 public effect.inspect leftover-pin CTR-ITEM-10-070/071
```

`createM3PreparedEffectSourceV1` / `createM3PolicySourceV1` 各恰 1 次构造。`m2-runtime.ts` 不新增 getter。`projectModule` **不**改 m3 set。

## 4. 技术逻辑

### 4.1 构造

不二次构造。源码出现第二次上述 factory `(` 为本页 Blocker。attachment 工厂键闭集 **不变**。

### 4.2 legal-min 链

1. public effect.prepare
2. public `policy.evaluate` leftover-pin 01-041 EVAL-DUPLICATE-COLLAPSE，`decision="allow"`，`hard=false`，`reasonCode="POLICY_RULE_ALLOW"`
3. public effect.inspect leftover-pin CTR-ITEM-10-070 输入，`value.state="prepared"`

永不 throw。不二次 authorize。

### 4.3 类型 / package / Host

不改 `Runtime` 字段名。Host command 增量=0。禁止改 10-009/12-013 产品。禁止改 01-034/01-041/01-052/01-079/01-080/01-085/01-086/01-087 测试文件。数字字面不得下划线。

## 5. Contract

### CTR-ITEM-01-103

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。legal-min 链 leftover-pin 01-034 public inspect 进 01-041 policy.evaluate duplicate-collapse 之后。agent own-keys 仍 leftover-pin CTR-ITEM-01-047。不占用 CTR-ITEM-01-027/040～102。composition 源码上述两 factory 各恰 1。不得含 `persistPreparedEffectV1` / `execute(` / `spawn` / `issue(`。
- **输入 / 输出：** attachment 工厂闭集不变。inspect/evaluate 原样透传。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** 透传 CTR-ITEM-10-070 / CTR-ITEM-10-071 / 01-041 evaluate。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。inspect 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-094`。01-034/01-041/01-079/01-087 回归。Memory 不证明 Host。
- **版本：** `1`。legal-min 退回 EVAL-ALLOW-only inspect、升 execute/retry、二次构造 factory、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0 为 breaking。本条 **不** supersede CTR-ITEM-01-047 / 059 / 067 / 069 / 094 / 100 / 102。本条 **不** 拥有 CTR-ITEM-10-070 / 071。

## 6. 行为与边界

允许修改：

```text
packages/sdk/test/item-01/p0/m3-attached-tool-evaluate-duplicate-collapse-inspect.test.ts
packages/sdk/test/fixtures/item-01/m3-attached-tool-evaluate-duplicate-collapse-inspect.v1.json
docs/items/ITEM-01-repository-governance/{README.md,plan.md,contract.md,behavior.md}
docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-088.md
docs/items/ITEM-01-repository-governance/roadmap.md
GOAL.md
```

禁止改 `m3-runtime.ts` / `m2-runtime.ts` 产品、01-034/01-041/01-052/01-079/01-080/01-085/01-086/01-087 测试与 fixture、10-009/12-013 产品、`architecture.md`、`crates/**`、Host ACL。禁止占用 `FX-ITEM-01-001`～`093`。禁止 `new Date`、`persistPreparedEffectV1`、`execute(`、`spawn`、`issue(`。禁止 wrapping 08-006 leftover。禁止二次构造。数字字面不得下划线。禁止 import `agent/core/application`。

N/A：Host/Provider/Tauri。secret：error/handle 不得含 prompt/path。

## 7. 验收

fixture `{schemaVersion:1,fixtureId:"FX-ITEM-01-094",contractVersion:1,cases:[...]}`。至少：

1. `local_agent` 后 agent own-keys 恰 `activate,continue,control,prepare,settle,start`；effect/tool/policy/checkpoint/root/skill own-keys 不变
2. legal-min：public effect.prepare → policy.evaluate EVAL-DUPLICATE-COLLAPSE `decision="allow"` `hard=false` `reasonCode="POLICY_RULE_ALLOW"` → effect.inspect `value.state="prepared"`
3. 源码两 factory 各 1 次构造；无 `persistPreparedEffectV1` / `execute(` / `spawn` / `issue(`；`m2-runtime.ts` 无那两 factory；specifier 集仍 8

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-01/p0/m3-attached-tool-evaluate-duplicate-collapse-inspect.test.ts packages/sdk/test/item-01/p0/m3-attached-tool-evaluate-winner-total-order-inspect.test.ts packages/sdk/test/item-01/p0/m3-attached-tool-evaluate-inspect.test.ts packages/sdk/test/item-01/p0/m3-attached-policy.test.ts --maxWorkers=1 --fileParallelism=false
node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false
node scripts/check-architecture.mjs --verify-only
node scripts/check-write-owners.mjs
node scripts/check-docs.mjs
node scripts/generate-api-report.mjs --verify-baseline
```

## 8. 失败与恢复

effect inspect persist 仍走 10-009 leftover-pin。policy.evaluate persist 仍走 12-013 leftover-pin。本 inspect 不能替代 Host execute。不领取 invoke。不领取 3-key loop activate。不 retry。不二次 authorize（01-079 已 leftover-pin allow 后 authorize）。

## 9. 开工顺序

01-087 + 01-079 + 01-041 accepted → 冻结 CTR-ITEM-01-103 revision 1 → Contract r1 → 实现 focused public effect-inspect-after-policy.evaluate-duplicate-collapse 链 + fixture（不二次构造、不改 01-041/01-079/01-087）→ 回归 focused 两遍 + tsc/architecture/write-owners/docs/API baseline → implementation Blocker/P1=0 → `ready/done/accepted`。
