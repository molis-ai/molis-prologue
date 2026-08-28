# WO-ITEM-06-018 Frozen bundle command-key read

> M2 direct foreign owner correction：给唯一 `AdminFreezeService` 增加按original command key读取existing immutable bundle的internal窄seam。它恢复历史frozen facts，不证明historical resolve成功，也不授权use或dispatch。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior | `ITEM-06` / `ACT-ITEM-06-018` / `CTR-ITEM-06-022` / `BEH-ITEM-06-015` |
| 设计修订 | `2` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| Contract review | fresh joint scoped A 级 `ACCEPT 0/0/0` |
| Implementation review | fresh scoped A 级 `ACCEPT 0/0/2` |
| 优先级 / Milestone | `P0` / `M2 direct foreign owner correction` |
| 直接前置 | `WO-ITEM-06-005`、`WO-ITEM-06-017-A`均`done/accepted` |
| 直接消费者 | `WO-ITEM-03-038` foreign recovery adapter；其Model映射与historical-success proof仍由ITEM-03拥有 |
| 迁移分类 | `全新实现`；vendor copy=`0` |
| 风险等级 | `A`：durable recovery/idempotency与foreign internal Contract；fresh scoped review必需 |
| 完成等级 | `功能可用`：Admin internal read seam真实工作；public/composition仍不增加能力 |

## 1. 功能与目标

existing `readBundle`要求caller持有historical exact bundle ref、receipt digest与exact operation revision。foreign recovery在response loss或restart后只稳定持有original freeze key、exact session与stable operation ID；current operation row可能已经前进到新revision，不能拿current exact ref替换历史scope，也不能deep-read Admin Store。

revision 2的新证据是consumer `computeCapabilityContextDigestFromInput`包含exact `operationRef` revision。prepared safe retry创建new Attempt会推进current Operation revision，因此把incoming current capability digest与stored旧digest比较会错误拒绝合法same-operation retry。本修订从Admin DTO彻底删除capability digest；Admin只用stored digest重证stored row，consumer拿receipt后再验证selection/requirements/payload。

完成后，foreign adapter可让同一Admin owner按captured owner/resource kind与original key定位existing revision-1 bundle：row不存在得到closed `absent`；row存在且历史command完整得到detached/deep-frozen original receipt。current operation revision、current resource、Clock、attachment或binding漂移都不会改写历史结果。

保留逐字行为：`freeze`、`readBundle`、`resolveForUse`的input/output/error、fingerprint/preimage、调用顺序、bundle schema、Store row、current-use线性化与conformance driver。明确不做：

- 不证明freeze之后的foreign resolve/credential/consumer步骤曾成功；consumer仍须用自己的durable owner proof。
- 不产生use lease、Policy/approval/dispatch/Host authority，不调用callback。
- 不新增row/table/column/schema/ledger/cache/index/ref、第二codec、scan/list/latest或write owner。
- 不修改Host、Session、foreign Item、public/package/API Report、composition或conformance driver。

## 2. 必要背景与系统边界

直接前置`WO-ITEM-06-005`、`WO-ITEM-06-017-A`均已`done/accepted`，fresh joint scoped A级Contract review已`ACCEPT 0/0/0`。本切片只在Admin core owner内增加internal read seam；foreign consumer、public/composition、Host/Session、schema与existing methods均在边界外。

## 3. 架构位置与调用链

```text
foreign recovery adapter
→ Admin core index internal declaration
→ AdminFreezeService.readBundleByCommandKey(input)
   → validate/copy closed input
   → existing computeFreezeKey(captured ownerDigest, resourceKind, key)
   → AtomicStore.get(exact revision-1 bundle row) at most once
   → existing bundle codec/envelope/header integrity
   → stored session / stored operation ID binding
   → existing command fingerprint from stored historical exact facts
   → absent | present(original receipt)
```

`AdminFreezeService`仍是bundle row/codec/key/fingerprint唯一owner。core index只named export既有factory/service与本切片新增input/result declaration，不实现wrapper或第二read owner。foreign consumer不得拿Store、private codec或current operation revision参与重建。

## 4. 技术逻辑

method先closed validate/copy三键input，再用captured factory facts和existing key helper执行one-get lookup；absent直接返回，present则经existing codec/integrity与stored command self-proof后返回detached/deep-frozen original receipt。完整顺序与判定由下一节Contract冻结。

## 5. Contract

### CTR-ITEM-06-022

**Surface：** `AdminFreezeService.readBundleByCommandKey`与core index internal named input/result exports；不公开、不装配wrapper。

**输入 / 输出：** closed exact `{sessionRef,operationId,idempotencyKey}`；输出`{kind:"absent"}|{kind:"present",receipt}`，均为detached/deep-frozen closed value。

**稳定错误：** `ADMIN_INPUT_INVALID`、`IDEMPOTENCY_CONFLICT`、`STORAGE_CORRUPT`、`STORAGE_UNAVAILABLE`；沿用existing Runtime safe normalization，不增加error code。

**Mock / 消费方：** focused Admin Store fixture/mock验证one-get/no-write与historical stored command self-proof；真实消费者为`WO-ITEM-03-038` foreign recovery adapter，并由其owner验证selection/requirements/payload/capability equality。

**版本：** internal revision `2`；existing bundle codec/schema/preimage/public API版本均不变。

```ts
export interface ReadFrozenBundleByCommandKeyInput {
  readonly sessionRef: ExactRef<"session">;
  readonly operationId: string;
  readonly idempotencyKey: string;
}

export type ReadFrozenBundleByCommandKeyResult<
  K extends string,
  Definition,
> =
  | Readonly<{ kind: "absent" }>
  | Readonly<{
      kind: "present";
      receipt: FrozenResourceReceipt<K, Definition>;
    }>;

interface AdminFreezeService<K extends string, Definition, Callback = never> {
  // accepted freeze/readBundle/resolveForUse remain byte-for-byte behaviorally unchanged
  readBundleByCommandKey(
    input: ReadFrozenBundleByCommandKeyInput,
  ): Promise<ReadFrozenBundleByCommandKeyResult<K, Definition>>;
}
```

Input required keys恰为`sessionRef,operationId,idempotencyKey`，无optional。session复用existing exact-ref validator；operationId只复用existing operation exact-ref ID grammar/limit复制stable safe ID，不接受revision，不查询current operation；key复用freeze grammar。`capabilityContextDigest`作为required、optional、ignored或兼容extra都必须拒绝，不能留在DTO。missing/extra/symbol/inherited/accessor/class/array/Proxy/coercion/explicit `undefined`在Store前为`ADMIN_INPUT_INVALID`。

factory construction必须捕获Atomic Store `get` method与original receiver；调用时不重读dependency property。service result和Store result都只能经own data descriptor读取；hostile accessor/Proxy/extra/symbol/inherited/mutable graph不得越过对应边界。Store返回值在existing canonical codec/envelope/header验证与fresh copy完成前不得投影给caller。

### 5.1 Key lookup、historical fingerprint与结果

1. 以captured `ownerNamespaceDigest`、`resourceKind`与incoming `idempotencyKey`调用existing `computeFreezeKey`，构造exact `{kind:"frozen-resource-bundle",id:freezeKey,revision:1}`。不得另写preimage/helper。
2. 对该row执行最多一次existing Store get；不retry、不scan/list/latest。`null`返回frozen `{kind:"absent"}`，这是合法结果，不是`RESOLUTION_DENIED`。
3. present逐字复用existing bundle codec/envelope/header integrity：owner digest、kind、exact ref/revision、codec ID/version、optional binding version、value digest、receipt/canonical cross-link均必须成立。
4. stored receipt的session必须与incoming exact相等；stored operationRef必须存在且`stored.operationRef.id===operationId`。same key但任一ID binding不同稳定`IDEMPOTENCY_CONFLICT`，不得回显stored scope、revision或receipt。
5. binding通过后，以stored historical exact session/operation refs（保留原operation revision）、stored resources的exact refs/fingerprints、stored capability digest、incoming key与captured owner/resource kind/codec/delete policy/attachment-binding facts调用existing command fingerprint算法。current operation revision/current capability digest不得替换stored facts，current resource不得读取。重算值与stored `commandFingerprint`不等为`STORAGE_CORRUPT`，不是caller conflict。
6. success返回frozen `{kind:"present",receipt}`；receipt是从validated canonical decoded facts得到的fresh detached/deep-frozen original value，不返回Store alias。不同key只访问其derived row；若该row absent即`absent`。

所有分支调用上限：bundle Store get=`0`（input invalid）或`1`（其余）；current resource/Clock/binding/attachment/commit/list/latest=`0`，write=`0`。corrupt、Store unavailable、transport/unknown/malformed dependency保持existing Runtime safe normalization（`STORAGE_CORRUPT|STORAGE_UNAVAILABLE`），供consumer映射reconciliation；不得转成absent/present、自动freeze、调用existing methods或second read。

本method只证明“derived row存在且stored command自洽”，不是完整incoming command equality。Admin generic row/key owner不解释selection、requirements、payload或consumer capability digest；foreign consumer必须在取得present receipt后按自己的Contract完成这些equality checks，drift时fail/reconcile closed。

## 6. 行为与边界

- response loss/read unavailable不产生durable mutation；same-key later retry重新做一次独立one-get read，不能从process cache猜结果。
- read与freeze并发时，get在线性化点只可观察`absent`或完整revision-1 row；不得观察partial candidate。absent不自动等待或重读。
- 多个并发reader互不写入，均按各自one-get结果返回同一detached value；mutable Store aliases或caller mutation不影响其他结果。
- same key + same stored historical command返回original receipt；same key + different session/operation ID为conflict；stored command/resources/capability/factory cross-link不一致为corrupt；different key只定位different derived row。
- same session/operation ID/key下current capability、selection、requirements或payload drift不由Admin裁决；Admin返回self-proven stored receipt，consumer负责拒绝或reconcile。
- error/result不得携带secret、definition正文、raw bytes、absolute path、callback、raw cause、stored scope或current operation revision。
- crash recovery只依赖existing immutable row；schema、migration、rollback data与Host真实网络均`N/A`。

### 6.1 Implementation allowlist

实现只允许修改以下四个路径：

```text
packages/sdk/src/admin/core/application/freeze-service.ts
packages/sdk/src/admin/core/index.ts
packages/sdk/test/item-06/freeze-service.test.ts
packages/sdk/test/fixtures/item-06/freeze-command-key-read-v1.json
```

禁止修改conformance driver、foreign consumer、Host/Session/Rust、composition、package/public/API baseline、existing fixture bytes、schema、Store或fingerprint helper。若四路径内无法闭合，停止并回到Contract review，不建shim/cache/第二owner。

## 7. 验收

### 7.1 Fixture与验收案例

`freeze-command-key-read-v1.json`是hand-authored closed fixture，root/schema与literal vectors由test独立消费，candidate不得调用production helper生成expected。至少覆盖：

- same key/same historical command present、different key absent、row absent；
- same key的different stored command integrity、session与operation ID；stored capability只作为command self-proof；
- historical stored operation revision与current revision漂移但ID相同，current capability digest也因此变化，仍返回original receipt；测试不得把current ref/digest交method；
- same receipt面对consumer capability/selection/requirements/payload drift时，Admin不裁决；fixture/test明确把equality check留给consumer owner；
- codec/envelope/header/ref/receipt/command corrupt，Store unavailable、unknown/response loss；
- concurrent read/read与read/freeze visibility，只允许absent或完整present；
- method/receiver capture；input与Store result的accessor、Proxy、extra、symbol、inherited、mutable alias；success result detached/deep-frozen；
- per-case one-get/no-write，current resource/Clock/binding/attachment/commit/list/latest调用0；
- existing `freeze/readBundle/resolveForUse`全部原case回归，service method set/index exports exact；conformance driver diff为0。

### 7.2 Validation与Definition of Done

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-06/freeze-service.test.ts --maxWorkers=1 --fileParallelism=false
node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false
node scripts/check-architecture.mjs --verify-only
node scripts/check-write-owners.mjs
node scripts/generate-api-report.mjs --verify-baseline
node scripts/check-docs.mjs
git diff --check -- packages/sdk/src/admin/core/application/freeze-service.ts packages/sdk/src/admin/core/index.ts packages/sdk/test/item-06/freeze-service.test.ts packages/sdk/test/fixtures/item-06/freeze-command-key-read-v1.json docs/items/ITEM-06-admin-registry/README.md docs/items/ITEM-06-admin-registry/plan.md docs/items/ITEM-06-admin-registry/contract.md docs/items/ITEM-06-admin-registry/behavior.md docs/items/ITEM-06-admin-registry/work-orders/WO-ITEM-06-018.md
```

DoD：fresh A级Contract review Blocker/P1=`0/0`后才可执行；实现只命中四个产品路径；上述behavior/fixture全部真实通过；existing three methods与conformance driver逐字回归；type/architecture/write-owner/API/docs/diff全绿；public/API/schema/write-owner diff=0；fresh A级implementation review Blocker/P1=`0/0`。accepted后只解锁foreign consumer继续自己的映射/验收，不宣称historical resolve、M2 composition或release完成。

## 8. 失败与恢复

rollback只移除未公开method、input/result named exports、focused tests与new fixture；existing bundle row/schema/preimage无迁移、无数据回滚。handoff必须包含scoped diff、每条DoD结果、one-get/no-write counter、historical revision drift oracle、fresh review结论与未决问题；不得stage/commit夹带其他共享脏树改动。

## 9. 开工顺序

当前设计/执行状态为`ready / done`。实现者先复核direct predecessors与fresh Contract review结论，再只在四路径allowlist内实现和定点验证；随后运行本WO全部gates并交给fresh scoped A级implementation review，Blocker/P1清零后才能进入accepted状态同步。

## 10. 验收结果

2026-08-29 已 `ready/done/accepted`。四产品路径交付 `readBundleByCommandKey`：closed 三键、existing `computeFreezeKey`、Store get `0|1`、writes `0`、`absent|present(original receipt)`、historical stored operation revision 2 仍返回 original receipt、capability digest 作为 extra 在 Store 前拒绝。command-fingerprint 在 codec/envelope 仍闭合但与 stored facts 不一致时为 `STORAGE_CORRUPT`。existing `freeze/readBundle/resolveForUse` 16 CASE 回归。DoD 门两次全绿；fresh A 级 implementation review=`ACCEPT 0/0/2`。public/API/schema/composition 不变。accepted 只解锁 `WO-ITEM-03-038` 做 actual-export preflight，不宣称 historical resolve、M2 composition 或 release 完成。
