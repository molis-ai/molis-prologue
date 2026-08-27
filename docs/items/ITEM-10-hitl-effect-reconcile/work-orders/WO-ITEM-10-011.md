# WO-ITEM-10-011 Effect current-lineage inspection

> 本页是 M2 Model recovery 所需的唯一 foreign Effect producer。它只在ITEM-10 owner内按stable original prepared Effect ref读取同一durable row并投影current exact ref/lineage；不新增状态、mutation、索引、第二row或public API。`WO-ITEM-03-029`不得自行读取Effect Store/codec或猜revision。

| 项目 | 值 |
|---|---|
| Item / Contract | `ITEM-10` / `CTR-ITEM-10-070` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收状态 | `accepted`：fresh scoped A级实现终审Blocker/P1/P2=`0/0/0` |
| Contract review | fresh scoped A级最终结论`ACCEPT`，Blocker/P1/P2=`0/0/0`；只解锁本WO实现 |
| 优先级 / Milestone | `P0` / `M2-A1` |
| 风险 | `A`：Effect durable owner、restart recovery、cross-module internal use case |
| 已完成前置 | `WO-ITEM-10-001`、`WO-ITEM-10-004-A/G/J/K/L/M/N` accepted |
| 直接后继 | `WO-ITEM-03-029`；本页实现accepted只关闭其Effect current-lineage foreign blocker，03自身Contract review与02 SQLite blocker独立保留 |
| 迁移分类 | `适配复用` accepted Effect row/codec/decoder；vendor copy=`0` |

**完成说明（2026-08-28）：** ITEM-10 owner现可凭revision-1 original prepared Effect ref只读同一durable row，复用accepted Store codec与decoder投影owner-confirmed current exact ref/lineage。Store envelope `valueDigest`会与accepted codec编码内容的Kernel SHA-256精确比对，mismatch fail-closed为`EFFECT_INVALID`。focused `6 files / 48 tests`、Type Errors 0、strict、write-owner、API baseline、docs与scoped diff通过；全仓architecture gate的唯一进行中噪音来自正交Session writer尚未收口的public文件，不属于本WO diff。fresh scoped A级实现终审Blocker/P1/P2=`0/0/0`。本WO只关闭`03-029`的Effect lineage blocker；Model仍等待`02-015-B` accepted shared Host/SQLite baseline。

## 1. 功能与目标

交付ITEM-10-owned `createEffectCurrentLineagePortV1({store,runtimeOwner})`。factory capture accepted Atomic Store与OwnerScope；返回Port method set恰为`inspectCurrent`。Model composition只能捕获该Port，不能import `EFFECT_RECORD_STORE_CODEC`、`decodeEffectRecordV1`或直接读Store。

不做：Effect mutation/state change、list/latest、revision arithmetic、Host/network/Session、public facade/package export、Mock authority、第二codec/index/row/pointer。

## 2. 必要背景与系统边界

现有Effect读取API要求caller已经持有current exact ref，无法让重启后的Model仅凭original prepared ref恢复current lineage。该缺口必须由ITEM-10 owner内部读取同一accepted row并复用同一codec/decoder；ITEM-01与ITEM-03只能消费窄Port，不能直接读取raw Store或复制持久化解释权。

## 3. 架构位置与调用链

```text
03 Model restart derives originalPreparedEffectRef revision 1 from the original idempotency key
→ opaque binding captures ITEM-10 EffectCurrentLineagePortV1.inspectCurrent
→ ITEM-10 owner reads exactly one effect-record row by original id
→ accepted codec/decoder validates current record
→ current exact ref + safe lineage projection
→ 03 passes current ref only to accepted Effect inspect/transition and stable authority binding only to Host
```

## 4. 技术逻辑

factory root own enumerable data keys恰`store,runtimeOwner`；拒绝extra/symbol/accessor/inherited/Proxy并在构造时捕获original `store.get` receiver。Port input恰：

```ts
type EffectCurrentLineageInspectionInputV1 = Readonly<{
  schemaVersion: 1;
  originalPreparedEffectRef: ExactRef<"effect">;
}>;
```

`originalPreparedEffectRef.revision`必须恰为`1`。owner内部唯一读取为`get({owner:runtimeOwner,kind:EFFECT_RECORD_KIND,id:originalPreparedEffectRef.id,codec:EFFECT_RECORD_STORE_CODEC})`；然后复用accepted envelope codec与`decodeEffectRecordV1`，要求row owner相同、`effectId===originalPreparedEffectRef.id`、decoded current ref id相同。不得要求current revision等于1，也不得由caller提交expected/current revision。

## 5. Contract

### CTR-ITEM-10-070

**Surface：** internal module-core `createEffectCurrentLineagePortV1({store,runtimeOwner}) → EffectCurrentLineagePortV1`，method set恰为`inspectCurrent`；不进入package public/API Report。

**输入 / 输出：** 输入恰为`{schemaVersion:1,originalPreparedEffectRef:ExactRef<"effect">}`且original revision恰为1；成功返回`HitlDomainResultV1`的ok arm与fresh frozen `EffectCurrentLineageSnapshotV1`，只投影同一row的current exact ref、state与safe lineage。

**稳定错误：** 闭集恰为`EFFECT_INVALID | EFFECT_NOT_FOUND`；不返回mutation error，不透传Store/raw decoder error。

**Mock / 消费方：** `FX-ITEM-10-044`与focused deterministic Atomic Store覆盖九态、negative、restart/concurrency；唯一直接production consumer是`WO-ITEM-03-029`，ITEM-01只捕获accepted Port。

**版本：** schema/version=`1`；改变factory/input keys、state/optional presence、错误闭集、owner lookup或投影字段属于breaking，public activation不属于本版本。

success为既有`HitlDomainResultV1`的`status:"ok"`，value root恰：

```ts
type EffectCurrentLineageSnapshotV1 = Readonly<{
  schemaVersion: 1;
  originalPreparedEffectRef: ExactRef<"effect">;
  currentEffectRef: ExactRef<"effect">;
  state: EffectStateV1;
  sessionRef: ExactRef<"session">;
  operationRef: ExactRef<"operation">;
  inputHash: `sha256:${string}`;
  policyReceiptRef?: ExactRef<"policy-receipt">;
  fenceRef?: ExactRef<"dispatch-fence">;
  terminalReceiptRef?: ExactRef<"effect-receipt">;
  storeRevision: number;
}>;
```

optional presence逐字继承accepted `EffectRecordV1`：prepared无三ref；awaiting-approval/authorized必有Policy且无Fence/terminal；dispatching及后继保留Policy并必有Fence；succeeded/failed必有terminal；reconciliation-required无terminal；denied/cancelled不得伪造Fence/terminal。decoder已覆盖的approval/grant/denial detail不向Model投影。返回值fresh recursively frozen，`storeRevision`为positive safe integer。无行=`EFFECT_NOT_FOUND`；invalid root/ref/owner/envelope/record/presence/store throw=`EFFECT_INVALID`。response loss后以同original ref重试，只读同一row当前committed snapshot；不把transport uncertainty合成旧或新revision。

本Port的stable error closed set恰为既有`HitlDomainResultV1`中的`EFFECT_INVALID | EFFECT_NOT_FOUND`。`EFFECT_INVALID_TRANSITION | EFFECT_STALE_REVISION | EFFECT_REVISION_EXHAUSTED`只属于mutation use case，本inspect不得返回；`IDEMPOTENCY_CONFLICT`不存在于`HitlDomainErrorCodeV1`，不得声明、cast或合成。

## 6. 行为与边界

Atomic Store是唯一并发线性化owner。本Port不CAS；读到的`storeRevision/currentEffectRef`属于同一次get。只有后续Effect mutation可能按其accepted Contract返回`EFFECT_STALE_REVISION`并要求reinspect；本只读Port自身从不返回stale、不重试也不选择“最大revision”。same original ref可跨authorize/begin-dispatch/settle与restart始终命中同一Effect id；不同owner、id或非revision-1 original ref fail closed。

### 文件范围

允许实现修改：

```text
packages/sdk/src/agent/core/application/get-effect-current-lineage.ts
packages/sdk/src/agent/core/index.ts
packages/sdk/test/item-10/p0/get-effect-current-lineage.test.ts
packages/sdk/test/fixtures/item-10/effect-current-lineage.v1.json
docs/items/ITEM-10-hitl-effect-reconcile/README.md
docs/items/ITEM-10-hitl-effect-reconcile/plan.md
docs/items/ITEM-10-hitl-effect-reconcile/contract.md
docs/items/ITEM-10-hitl-effect-reconcile/behavior.md
docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-011.md
docs/items/ITEM-01-repository-governance/roadmap.md
GOAL.md
```

禁止修改existing Effect mutation/reducer/codec、composition、Model、Host、Session、public/API Report。`core/index.ts`只作internal module-core export，不进入`@prologue/sdk` public surface。

## 7. 验收

`FX-ITEM-10-044` hand-authored literal state rows恰为`prepared-no-lineage`、`awaiting-approval-policy-lineage`、`authorized-policy-lineage`、`dispatching-policy-fence-lineage`、`succeeded-policy-fence-terminal-lineage`、`failed-policy-fence-terminal-lineage`、`reconciliation-required-policy-fence-lineage`、`cancelled-no-fence-terminal`、`denied-no-fence-terminal`。runner逐值断言current ref/state与optional refs；`awaiting-approval | authorized | dispatching | succeeded | failed | reconciliation-required`每个positive row必须有exact `policyReceiptRef`，对应missing-Policy negative row必须`EFFECT_INVALID`。其余literal覆盖同一original ref在successor revision后返回owner-confirmed current ref、different owner/id、original revision≠1、malformed optional presence、store failure、response-loss retry与并发snapshot一致；错误断言只允许`EFFECT_INVALID | EFFECT_NOT_FOUND`。测试源码禁止`list`、`latest`、`revision + 1`、第二codec/row与Host/Model import，并验证factory capture后替换raw get无效。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-10/p0/get-effect-current-lineage.test.ts packages/sdk/test/item-10/p0/persist-effect.test.ts packages/sdk/test/item-10/p0/persist-effect-terminal.test.ts packages/sdk/test/item-10/p0/persist-effect-authorize.test.ts packages/sdk/test/item-10/p0/persist-effect-begin-dispatch.test.ts packages/sdk/test/item-10/p0/persist-effect-settle.test.ts --maxWorkers=1 --fileParallelism=false
node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false
node scripts/check-architecture.mjs --verify-only
node scripts/check-write-owners.mjs
node scripts/generate-api-report.mjs --verify-baseline
node scripts/check-docs.mjs
git diff --check -- packages/sdk/src/agent/core/application/get-effect-current-lineage.ts packages/sdk/src/agent/core/index.ts packages/sdk/test/item-10/p0/get-effect-current-lineage.test.ts packages/sdk/test/fixtures/item-10/effect-current-lineage.v1.json docs/items/ITEM-10-hitl-effect-reconcile/README.md docs/items/ITEM-10-hitl-effect-reconcile/plan.md docs/items/ITEM-10-hitl-effect-reconcile/contract.md docs/items/ITEM-10-hitl-effect-reconcile/behavior.md docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-011.md docs/items/ITEM-01-repository-governance/roadmap.md GOAL.md
```

## 8. 失败与恢复

invalid input/owner/envelope/record/presence/store只进入`EFFECT_INVALID`，absent只进入`EFFECT_NOT_FOUND`；本Port不重试、不选择最大revision、不推进Effect状态。response loss与restart只以同一original ref重新读取current committed row；后续Effect mutation若返回stale，由consumer重新inspect，不由本Port猜successor。

## 9. 开工顺序

Contract fresh A级最终复核已`ACCEPT 0/0/0`，当前可实现。Definition of Done：全部命令绿；fresh implementation review Blocker/P1=`0/0`；实际diff等于allowlist；direct consumer用module-core export且没有raw Store/codec import。accepted后协调者只关闭03-029的Effect lineage blocker，不自动关闭其自身Contract review或02-015-B SQLite blocker。
