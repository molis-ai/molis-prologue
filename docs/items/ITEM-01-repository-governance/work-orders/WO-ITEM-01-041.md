# WO-ITEM-01-041 Runtime Core public policy.evaluate leftover-pin

> ITEM-01 唯一 composition writer。阶段 3 Runtime Core：在已验收 `createM3RuntimeAttachmentV1` 上 **unique-consume** 已构造的 `createM3PolicySourceV1`，发布 public `runtime.policy.evaluate` leftover-pin **`CTR-ITEM-12-035`**，输入 leftover-pin 01-034 prepared handle；成功九键 leftover-pin 01-035 authorize `policyHandle`。不二次构造 factory。不 mint PolicyReceipt。不得占用 `CTR-ITEM-01-027` / `040`～`055` / `FX-ITEM-01-027`～`046`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior | `ITEM-01` / `ACT-ITEM-01-041` / `CTR-ITEM-01-056` / `BEH-ITEM-01-038` |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| Contract review | fresh scoped A 级 r1 `ACCEPT 0/0/0` |
| Implementation review | fresh scoped A 级 `ACCEPT 0/0/0` |
| Milestone / 风险 / 完成等级 | `Runtime Core` / `A` / `composition + public policy.evaluate leftover-pin` |
| 前置 | `WO-ITEM-01-034`、`WO-ITEM-01-035`、`WO-ITEM-01-027`、`WO-ITEM-12-013` accepted；OBS-M2/M3 overall `pass` |
| 后继 | 阶段 3 Runtime Core 后继 unique 切片；不把 01-014 / 01-015 / 08-006 leftover 标 ready |
| 迁移分类 | `全新组装`；vendor copy=`0` |

12-013 已交付 `createM3PolicySourceV1`，01-027 已构造一次并发布 `runtime.policy.evaluate`，但 focused 仍喂 synthetic 七键 preparedHandle。01-034 已把 public `runtime.effect.prepare` 接到 `createRuntime`。01-035 authorize leftover-pin CTR-ITEM-12-035 九键，但 focused 仍喂 synthetic policyHandle。GOAL §7.2 禁止再堆无人消费的半边。本页唯一把 public evaluate leftover-pin 到 01-034 public handle，并把该九键 leftover-pin 到 01-035 authorize。不是二次构造。不是 receipt mint。不是 14-008 leftover KEEP_BLOCKED。

## 1. 功能与目标

clean App `createRuntime` 闭集不变，`composition.preset="local_agent"` 后：

- `runtime.policy` own-keys 恰 `evaluate`
- `evaluate({schemaVersion,preparedHandle,approvalPolicy,capability,target,rules})` leftover-pin **`CTR-ITEM-12-035`**
- `preparedHandle` leftover-pin **CTR-ITEM-10-071** / **CTR-ITEM-01-049**
- 成功九键 leftover-pin **CTR-ITEM-12-035**，并原样作为 01-035 `policyHandle`
- agent/effect/checkpoint/root/skill/tool own-keys 不变

用户结果：public facade 上用 01-034 prepared handle 签发 `m3-policy-decision`，`decision="allow"` 后可 leftover-pin 01-035 authorize。

非目标：不 mint PolicyReceipt / Grant / Fence。不二次构造 `createM3PolicySourceV1`。不 `compileApplySandboxIntentV1`。不改 AssembledModuleIdV1。不新增 specifier。Host command 增量=`0`。不把 01-014 / 01-015 / 08-006 leftover 标 ready。

## 2. 必要背景与系统边界

01-027 已构造 `createM3PolicySourceV1({schemaVersion:1})`。本页 **禁止** 再写一次该调用。composition 只 leftover-pin public 六键 evaluate 透传到已捕获 source。`snapshots.get` leftover-pin CTR-ITEM-01-045；本页不改。

禁止：改 12-013 factory 键；deep import `evaluatePolicy` / `getCurrentHardDenyCorpus` 到 composition；receipt mint；wrapping 08-006 leftover。

## 3. 架构位置与调用链

```text
createM3RuntimeAttachmentV1 已构造一次 createM3PolicySourceV1
→ runtime.policy.evaluate leftover-pin CTR-ITEM-12-035
→ preparedHandle leftover-pin 01-034
→ allow 九键 leftover-pin 01-035 authorize policyHandle
```

composition 源码必须已含 `createM3PolicySourceV1` 恰好一次。禁止 import `evaluatePolicy`。`m2-runtime.ts` 不新增 getter。`projectModule` **不**改 m3 set。

## 4. 技术逻辑

### 4.1 构造

不二次构造。若源码出现第二次 `createM3PolicySourceV1(` 为本页 Blocker。attachment 工厂键闭集 **不变**。

### 4.2 public `evaluate`

evaluate required 恰 `schemaVersion,preparedHandle,approvalPolicy,capability,target,rules` leftover-pin **CTR-ITEM-12-035**。extra-key → leftover-pin 12-013 `POLICY_INPUT_INVALID`。`preparedHandle` **原样**交给 12-013；composition **不**重读 ExactRef。

`preparedHandle` leftover-pin CTR-ITEM-10-071 七键，`kind="m3-prepared-effect"`，`state="prepared"`。legal-min 必须用 public `runtime.effect.prepare` 成功值，不得再喂 synthetic 七键。`approvalPolicy/capability/target/rules` 原样交给 12-013（EVAL-ALLOW 矩阵字面）。成功九键 leftover-pin 12-013：`schemaVersion,kind,effectRef,inputHash,decision,reasonCode,hard,targetFingerprint,handleDigest`；`kind="m3-policy-decision"`。digest 独立 oracle leftover-pin 12-013 tag `prologue-m3-policy-decision-v1\0`。无 persist。永不 throw。

### 4.3 leftover-pin authorize

`decision="allow"` 九键原样作为 01-035 `policyHandle`。`policyReceiptRef` leftover-pin ExactRef `"policy-receipt"`。成功七键 leftover-pin 10-010：`schemaVersion,kind,effectRef,state,inputHash,storeRevision,handleDigest`；`kind="m3-authorized-effect"`；`state="authorized"`。digest 独立 oracle leftover-pin 10-010 tag `prologue-m3-authorized-effect-v1\0`。本页 **不**改 01-035 产品。

### 4.4 类型 / package / Host

不改 `Runtime` / `M2RuntimeV1` 字段名（`policy?: unknown` 已存在）。不改 `EXPECTED_PACKAGE_INFO`。不改 `agent-p0.ts`。Host command 增量=0。禁止改 12-013 / 10-010 产品。

## 5. Contract

### CTR-ITEM-01-056

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。`runtime.policy` own-keys 恰 `evaluate`。evaluate leftover-pin **CTR-ITEM-12-035**。agent/checkpoint/effect/root/skill/tool own-keys 仍 leftover-pin CTR-ITEM-01-047/048/050/051/052/053。不占用 CTR-ITEM-01-027/040～055。composition 源码 `createM3PolicySourceV1` 出现次数恰 1。不得含 `evaluatePolicy` / `getCurrentHardDenyCorpus` / `createPolicyReceiptService` / `compileApplySandboxIntentV1` / `issue(`。
- **输入 / 输出：** attachment 工厂闭集不变。evaluate 六键原样透传。success 九键 leftover-pin 12-013。allow 九键 leftover-pin 01-035 authorize。digest tag 由 CTR-ITEM-12-035 / CTR-ITEM-10-072 拥有。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** 透传 CTR-ITEM-12-035 `POLICY_INPUT_INVALID`。evaluate extra-key `POLICY_INPUT_INVALID`。prepared `kind`/`state` mismatch `POLICY_INPUT_INVALID`。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。evaluate 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-047`。01-034/01-035 回归。12-013 leftover-pin 回归。Memory 不证明 Host。
- **版本：** `1`。去掉 public evaluate leftover-pin、升 receipt mint、二次构造 12-013 factory、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0 为 breaking。本条 **不** supersede 其他 facade own-keys。本条 **不** 拥有 CTR-ITEM-12-035。

## 6. 行为与边界

允许修改：

```text
packages/sdk/test/item-01/p0/m3-attached-policy.test.ts
packages/sdk/test/fixtures/item-01/m3-attached-policy.v1.json
docs/items/ITEM-01-repository-governance/{README.md,plan.md,contract.md,behavior.md}
docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-041.md
docs/items/ITEM-01-repository-governance/roadmap.md
GOAL.md
```

禁止改 12-013 公式与 policy 产品、10-010 产品、`m3-runtime.ts` / `m2-runtime.ts` 产品（除非发现未接线，本页预期已接线）、`architecture.md`、`crates/**`、Host ACL、AssembledModuleIdV1。禁止占用 `FX-ITEM-01-001`～`046`。禁止 `new Date`、`evaluatePolicy`、`issue(`、`apply(`。禁止 wrapping 08-006 leftover。禁止二次构造 `createM3PolicySourceV1`。数字字面不得下划线。禁止 import `agent/core/application`。

N/A：Host/Provider/Tauri。secret：error/handle 不得含 path。

## 7. 验收

fixture `{schemaVersion:1,fixtureId:"FX-ITEM-01-047",contractVersion:1,cases:[...]}`。至少：

1. `local_agent` 后 `runtime.policy` own-keys sort 恰 `["evaluate"]`；agent/effect/checkpoint/root/skill/tool own-keys 不变
2. legal-min：public `effect.prepare` → `policy.evaluate` EVAL-ALLOW；ok 九键 leftover-pin 12-013；`kind="m3-policy-decision"`；`decision="allow"`；digest 独立 oracle leftover-pin 12-013 tag `prologue-m3-policy-decision-v1\0`
3. same evaluate input replay digest 不变
4. extra-key 或 prepared `kind` mismatch → `POLICY_INPUT_INVALID`
5. legal-authorize：上一步 allow 九键 leftover-pin 01-035；ok 七键 `{effectRef,handleDigest,inputHash,kind,schemaVersion,state,storeRevision}`；`kind="m3-authorized-effect"`；`state="authorized"`；digest 独立 oracle leftover-pin 10-010 tag `prologue-m3-authorized-effect-v1\0`
6. factory extra-key throw frozen `{code:"RUNTIME_OPTIONS_INVALID"}`（非 Error）
7. 源码 `createM3PolicySourceV1` 出现 1 次；无 `evaluatePolicy` / `getCurrentHardDenyCorpus` / `createPolicyReceiptService` / `compileApplySandboxIntentV1` / `issue(`；`m2-runtime.ts` 无 `createM3PolicySourceV1`；specifier 集仍 8

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-01/p0/m3-attached-policy.test.ts packages/sdk/test/item-01/p0/m3-attached-authorize.test.ts packages/sdk/test/item-12/p0/m3-policy-source.test.ts --maxWorkers=1 --fileParallelism=false
node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false
node scripts/check-architecture.mjs --verify-only
node scripts/check-write-owners.mjs
node scripts/check-docs.mjs
node scripts/generate-api-report.mjs --verify-baseline
```

## 8. 失败与恢复

无 durable 行（evaluate）。same closed input 两次 digest 相等。authorize 仍走 01-035 persist。本 handle 不能替代 Host receipt/lease；崩溃后 caller 再 evaluate。

## 9. 开工顺序

01-034 + 01-035 + 01-027 + 12-013 accepted → 冻结 CTR-ITEM-01-056 revision 1 → Contract r1 → 实现 focused public evaluate 链 + fixture（不二次构造）→ 回归 focused 两遍 + tsc/architecture/write-owners/docs/API baseline → implementation Blocker/P1=0 → `ready/done/accepted`。
