# WO-ITEM-03-040 Model private-root strict correction

> 本 WO 修正真实 `m2-runtime.ts` 私有组合图中归 ITEM-03 Model owner 的 22 条严格类型诊断，并纠正 Provider 三类 timeout 被错误投影成 caller cancel 的现存行为。它不替代后继 package closure，也不把其他 owner 的诊断算作本切片完成。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior | `ITEM-03` / `ACT-ITEM-03-040` / `CTR-ITEM-03-096` / `BEH-ITEM-03-060` |
| 设计修订 | `3` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 当前 blocker | 无；Model owner strict correction已验收，后继继续关闭foreign owner diagnostics |
| Design review | revision 1=`REJECT 0/2/2`；revision 2=`REJECT 0/1/2`；revision 3=`ACCEPT 0/0/0` |
| Implementation review | first=`REJECT 0/1/0`（唯一P1为foreign ITEM-02 bridge count stale）；owner-scoped C correction=`c3cefdd0`，相关full gate复跑通过；final=`ACCEPT 0/0/0` |
| 风险等级 | `A`（Model production source、Operation terminal code/digest 与恢复语义） |
| 完成等级 | owner strict closure：Model-owned diagnostics 清零且 timeout 语义正确；不声称 private root、tarball、M2 milestone 或真实 Provider 已闭合 |
| migration 分类 | `全新纠偏`；vendor copy=`0` |
| depends_on | `WO-ITEM-03-029`、`WO-ITEM-03-037`、`WO-ITEM-03-038`、`WO-ITEM-03-039` 均 `done/accepted` |
| 后继 | 其余 owner strict corrections；全部 accepted 后由 `WO-ITEM-01-111` 闭合完整 package graph 与 actual-tarball Gate 0 |

## 1. 功能与目标

当前 RC 根入口能编译，是因为发布脚本没有把 `package-info.ts#createRuntime()` 动态导入的 private composition closure 纳入同一严格编译图。以真实 `packages/sdk/src/composition/m2-runtime.ts` 为 program root 后，Model owner 暴露 22 条诊断：19 条是闭包/可变变量导致的 narrowing 丢失，1 条是外国 schema owner 可能返回非法 ref 时缺少显式 guard，另 2 条揭示真实语义错误——合法的 `connect_timeout | idle_timeout | total_timeout` 当前都与不存在的字面量 `"timeout"` 比较，因此最终误报为 `MODEL_CANCELLED`。

完成后，Model production source 可以作为 private package graph 的严格成员被证明；caller cancel 仍返回 `MODEL_CANCELLED`，三种 Provider timeout 都返回 `MODEL_TIMEOUT`。legacy `start`继续写CTR-092 settlement-intent，prepared `resume`恢复CTR-093已经冻结的prepared terminal proof；durable settlement facts不迁移、不重算，public terminal与digest从这些facts确定性重建。

非目标：不改 composition、public facade、Port、wire/schema version、错误集合、状态机、Host/Provider adapter Contract、持久化格式、API Report、package builder或消费者仓库；不为prepared API新增当前不存在的authority-bound recovery/cancel分支，也不得把legacy `start`的该分支冒充prepared修复；不修其他 owner 的14条当前诊断；不以本地 Mock 宣称真实 Provider/Host、tarball或M2完成。

## 2. 必要背景与系统边界

当前严格 profile 为 `ES2024 + DOM + DOM.Iterable / NodeNext / strict / noUncheckedIndexedAccess / exactOptionalPropertyTypes / useUnknownInCatchVariables / verbatimModuleSyntax / isolatedModules / types=[] / skipLibCheck=false`，唯一 program root 为 `m2-runtime.ts`。Model owner exact baseline：

| 位置 | 数量 | 根因 |
|---|---:|---|
| `m2-model-call-source.ts:1434-1451` | 4 | 初始 `attemptRef` 从可空结果窄化后又被闭包更新，TypeScript 正确撤销后续 narrowing |
| `m2-model-call-source.ts:1562` | 1 | 可空 Provider capture 在 guard 前直接赋给非可空变量 |
| `m2-model-call-source.ts:1947-2244` | 14 | factory dependencies 虽已统一 guard，但 `return source` 后定义的 nested helpers不能继承该 narrowing |
| `m2-model-call-schema-resolution.ts:325` | 1 | `sameRef(undefined, expected)` 不是类型谓词；hostile owner确实可能返回缺失/非法 `outputContract` |
| `m2-model-call-source.ts:1758,2262` | 2 | `ProviderCancellationReason` 没有 `"timeout"` variant |

保留：既有 dependency capture 次数、receiver/method identity、调用顺序、Operation pair与terminal replay、Resolution/Schema/Provider/ResultResource/Usage/settle owner、安全错误投影及全部 digest owner。替换：只把已经验证的nullable值转成明确的非空局部绑定，并新增穷尽 cancellation reason 映射。忽略：其他 owner 的 Agent、Checkpoint、ITEM-01 composition诊断由各自WO处理；本WO的严格测试不得固定、过滤后宣称它们已解决。

## 3. 架构位置与调用链

本切片属于 `model/adapters` 内部生产边界：

```text
M2 runtime private composition
→ Model factory closed capture
→ start 或 prepare → resume
→ Operation pair / terminal replay
→ Resolution + ModelInput + schema owner
→ Provider prepare/finalize
→ ResultResource + Usage
→ Operation settle
→ bounded terminal + digest
```

Model继续只消费已冻结的internal Port/object seam；composition root不因本切片修改。foreign schema/ref与provider lease仍在进入下游副作用前closed decode。调用receiver、method及snapshot必须只捕获一次，修复不得重新读取getter或改变异常边界。

## 4. 技术逻辑

1. 将 `attemptFrom(attemptFact)` 先绑定为不可变 `initialAttemptRef`，显式拒绝缺失值后再初始化可变 `attemptRef` 与 `originalPreparedAttemptRef`；后续 pair update仍只由现有 `acceptCurrentPair` owner执行。
2. 对 factory dependencies 在统一closed guard后建立非可空captured aliases；source methods与其后定义的nested helpers只闭包这些aliases。不得重复capture、使用non-null assertion或改变receiver。
3. Provider adapter先进入可空临时值，在现有 `try` 内完成closed guard后才赋给非可空 `provider`。legacy `start` 的malformed lease继续由该`try`的existing catch转换为最后发生的`failed {code:"MODEL_INPUT_INVALID"}` Operation settlement：正常窗口settle invocation=1；已知response-loss窗口只以同一frozen command invocation≤2且durable mutation恰1次；两次均失败则返回`reconciliation_required/operation_settle`，Model不做第三次调用也不猜durable outcome。prepared `resume` 的同类malformed lease继续返回 `reconciliation_required/input`且settle=0。两支均不得调用Provider adapter、Credential、authority或network。
4. schema resolver显式要求 `resultRef` present并与requested ref exact相等；`schemaFingerprint`、`definitionFingerprint` 先由现有digest guard窄化，再构造结果。缺失/错kind/错revision继续返回 `M2_SCHEMA_OWNER_RELATION_MISMATCH`，source继续投影 `reconciliation_required/input`，无新错误码。
5. 新增类型穷尽、无default heuristic的reason映射：

   ```text
   caller          → MODEL_CANCELLED
   connect_timeout → MODEL_TIMEOUT
   idle_timeout    → MODEL_TIMEOUT
   total_timeout   → MODEL_TIMEOUT
   ```

   legacy `start` 与prepared `resume` 必须共用同一owner helper。Operation settle仍最后发生；ResultResource、Usage、authority completion与Provider finalize不重放。restart时不迁移或改写durable settlement facts，而是继续用既有terminal helper从owner reason/ref/evidence确定性重建byte-identical public projection与digest。
6. terminal fingerprint compatibility按调用surface冻结，不能再让prepared写入CTR-092 fingerprint、却用CTR-093 proof恢复：

   - legacy `start` 的completed/failed/cancelled及authority-bound cancel继续使用`computeM2ModelCallSettlementIntentFingerprintV1`与CTR-092既有tag/preimage，不改任何历史或未来legacy行；
   - prepared `resume` 的completed/failed/cancelled一律使用existing `computeM2ModelCallPreparedTerminalProofV1`，把`[preparedCommandFingerprint, callerInputFingerprint, sessionRef, operationId, attemptId, resolutionBinding, terminalBinding]`算出的digest写入Operation `terminalFingerprint`；`terminalBinding`只含DTO-visible kind、code/cause或reason、terminal result、result/usage refs与digests，不含stored fingerprint、`retryEligible`、`final`或pre-settle exact revisions；
   - prepared resume的non-null`resolutionBinding=[modelRef,source,resolutionReceiptDigest]`必须逐字段来自continuation已captured/closed的`payload.receipt`，不能改取foreign `prepareUse`返回的`resolvedUse.receipt`。reopen后的`prepare`必须先读真实Operation terminal，再由existing`resolution.replayByKey`恢复同一binding、重算同一proof并返回带context terminal；Operation command自身的canonical command fingerprint/idempotency仍绑定pre-settle pair、outcome与evidence，Model不得复制或替代该owner；
   - 本纠偏不新增tag/helper、Port、row、schema、storage migration或public field。修正前错误写入legacy settlement-intent的prepared terminal无法从final facts安全重建pre-settle intent，继续fail closed为reconciliation，不允许双算法fallback或猜测接受。
7. 禁止新增或用现有位置扩散 `as`、`as unknown as`、non-null `!`、`@ts-ignore`、`@ts-expect-error`、broad `unknown` wrapper、compiler option弱化或scanner exemption。schema返回块现有两个digest cast在本切片一并删除。

## 5. Contract

### CTR-ITEM-03-096

**Surface：** package-private Model production source与schema anti-corruption adapter。public/Port/API Report、wire、persistence与composition surface均不变。

**输入 / 输出：** 输入继续服从 `CTR-ITEM-03-092/093`。四种 `ProviderCancellationReason` exact映射如§4；输出terminal union不变。hostile schema owner缺失或伪造 `outputContract` 仍被closed拒绝。missing initial Attempt继续在Resolution/Schema/Credential/authority/network之前进入existing reconciliation。

**稳定错误：** 不新增错误。legacy malformed Provider lease正常窗口=`failed {code:"MODEL_INPUT_INVALID"}`、settle invocation=1/mutation=1；known response-loss窗口同一command invocation≤2且mutation=1；两次失败=`reconciliation_required/operation_settle`且不再调用。prepared malformed lease=`reconciliation_required/input`且settle=0；schema relation drift=`M2_SCHEMA_OWNER_RELATION_MISMATCH`并由source映射`reconciliation_required/input`；caller cancel=`MODEL_CANCELLED`；三种timeout=`MODEL_TIMEOUT`。

**Mock / 消费方：** 直接消费者为existing ModelCall production harness、schema resolver harness、`m2-runtime.ts` private composition program和后继ITEM-01 package closure。Mock证明控制流、settlement与digest，不证明真实网络、Provider、Host或OS安全。

**版本：** Contract/schema/source version保持`1`；本WO design revision=`3`。legacy settlement-intent contract不变；prepared future terminal写入恢复accepted CTR-093 proof。durable settlement facts不迁移、不改写；public terminal/digest继续从reason/ref/evidence确定性重建。修正前错误写入的prepared terminal保持fail-closed reconciliation，不引入migration或fallback。

## 6. 行为与边界

### BEH-ITEM-03-060

Given合法factory与真实private composition program，When TypeScript以§2 profile检查，Then `packages/sdk/src/model/**` syntactic+semantic diagnostics exact为0；其他owner诊断不被固定数量、吞掉或升格为通过。

Giveninitial Attempt ref缺失，Then在terminal replay、Resolution、Schema、Credential、authority、network前返回既有reconciliation，任何下游I/O=0。Givenhostile schema owner返回缺失、错kind或错revision ref，Thenowner resolve恰调用一次、stable relation error被安全投影，Provider/Credential/authority/network与settle=0。Givenlegacy路径收到malformed Provider lease/adapter，Then正常窗口返回resolved `failed {code:"MODEL_INPUT_INVALID"}`、settle invocation=1/mutation=1且最后发生；Given已知loss-before-commit或commit-before-response窗口，Then同一frozen command invocation≤2、durable mutation恰1次并返回同一failed terminal；Given两次均失败，Then返回`reconciliation_required/operation_settle`且无第三次调用。Givenprepared resume收到同类malformed值，Then返回`reconciliation_required/input`且settle=0；两支adapter invocation及Credential/authority/network=0。

GivenProvider artifact以四种合法reason terminal cancelled，Whenlegacy `start`或prepared `prepare → resume`分别运行，Thencaller exact为`MODEL_CANCELLED`，三种timeout exact为`MODEL_TIMEOUT`；legacy行写CTR-092 settlement-intent，prepared行写CTR-093 non-null prepared proof，Operation reason、public terminal code与receipt digest一致，settle最后发生且次数不变。Givenlegacy completed/failed/cancelled/authority-bound terminal已durable，When`start` early replay，Then继续接受既有settlement-intent并从final facts重建public terminal/digest。Givenprepared completed/failed/`MODEL_CANCELLED`/`MODEL_TIMEOUT`由真实`prepare → resume`写入actual Operation owner，When该owner reopen且fresh source对same input再`prepare`，Then必须经过真实Operation replay与`resolution.replayByKey`，用non-null binding重算CTR-093 proof，返回byte-identical带context terminal与public digest；Operation mutation、Provider/Credential/authority/network均0，不得用手工terminal DTO替代roundtrip。Givenprepared command/caller fingerprint、resolution binding或terminal facts任一漂移，Thenproof不匹配并fail closed reconciliation；不得回退CTR-092或接受修正前错误行。

Given任一prepared completed/failed/cancelled settle处于normal或已知response-loss窗口，Then分别为invocation=1或same frozen command invocation≤2，Operation canonical command fingerprint/idempotency不变且durable mutation恰1次；两次调用均失败只返回`reconciliation_required/operation_settle`，不做第三次调用或猜测durable结果。

## 7. 验收

实现只允许：

```text
packages/sdk/src/model/adapters/m2-model-call-source.ts
packages/sdk/src/model/adapters/m2-model-call-schema-resolution.ts
packages/sdk/test/item-03/model-call-production.test.ts
packages/sdk/test/item-03/model-call-schema-resolution.test.ts
packages/sdk/test/item-03/m2-model-private-root-strict.test.ts
```

状态/Contract同步只允许本WO、同Item `README.md/plan.md/contract.md/behavior.md` 与repository roadmap。禁止修改 `packages/sdk/src/composition/**`、`model/core/**`、其他module、Host/Rust、public/package/tsconfig/API baseline、requirements、architecture、GOAL、lockfile或消费者仓库。

新增strict test必须用TypeScript Compiler API从真实 `m2-runtime.ts` 建Program，固定§2完整options，并只断言Model-owned source diagnostics为0；不得root到两个adapter来掩盖真实graph，也不得把其他owner诊断数写死。行为测试必须覆盖两条调用路径×四种reason、hostile schema ref、legacy failed与prepared reconciliation两种malformed provider lease、missing Attempt；legacy malformed lease另覆盖normal、loss-before-commit、commit-before-response与double-failure窗口，分开断言invocation与mutation。prepared completed/failed/cancel/timeout必须走actual Operation owner的`prepare → resume → settle → owner.reopen → fresh source → prepare`，不得手工注入terminal DTO；断言proof使用captured `payload.receipt` binding、response-loss same command/单次mutation、CTR-093 byte-identical context/terminal/digest、zero replay mutation/I/O，并以command/caller/resolution/terminal drift mutation cases证明fail closed。legacy terminal replay继续覆盖CTR-092且不受prepared修复影响。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03/m2-model-private-root-strict.test.ts packages/sdk/test/item-03/model-call-production.test.ts packages/sdk/test/item-03/model-call-schema-resolution.test.ts --maxWorkers=1 --fileParallelism=false
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03 --maxWorkers=1 --fileParallelism=false
node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false
node scripts/check-architecture.mjs --verify-only
node scripts/check-write-owners.mjs
node scripts/generate-api-report.mjs --verify-baseline
node scripts/check-docs.mjs
git diff --check -- packages/sdk/src/model/adapters/m2-model-call-source.ts packages/sdk/src/model/adapters/m2-model-call-schema-resolution.ts packages/sdk/test/item-03/model-call-production.test.ts packages/sdk/test/item-03/model-call-schema-resolution.test.ts packages/sdk/test/item-03/m2-model-private-root-strict.test.ts docs/items/ITEM-03-model-credential-usage docs/items/ITEM-01-repository-governance/roadmap.md
```

Definition of Done：22条Model baseline diagnostics全部消失；两路径四reason与三个hostile边界通过mutation-sensitive tests；full ITEM-03与相关governance gates全绿；public/API/Port/composition diff=0；fresh A级implementation review Blocker/P1=`0/0`；状态同步后创建只含allowlist的本地checkpoint。完整private root、actual tarball与M2继续由后继证明。

## 8. 失败与恢复

任何foreign outcome在副作用后uncertain，继续按原stage进入reconciliation且不自动重放。Operation settle normal/response-loss/double-failure分别遵守§4/§6的1次、same-command至多2次与零第三次边界；prepared reopen只凭actual Operation terminal与historical Resolution proof恢复，无法重证就fail closed。修正前错误prepared fingerprint不迁移、不回写、不回退CTR-092。本切片不改变crash/restart owner、idempotency key、Attempt/Operation revision或authority completion顺序。

## 9. 开工顺序

1. revision 1 design review=`REJECT 0/2/2`；revision 2修正legacy malformed lease主结果、durable public digest、compiler options与039前置，但re-review=`REJECT 0/1/2`，发现prepared write/replay proof不兼容及response-loss次数表述错误。revision 3冻结CTR-092/093分流、真实owner reopen roundtrip与调用/持久化次数，fresh scoped A级re-review=`ACCEPT 0/0/0`，现可实施。
2. 单一writer只修改§7 implementation allowlist，先补严格/行为test使其在baseline失败，再做最小production修复。
3. 跑focused → ITEM-03 full → strict/static/API/docs/diff。
4. fresh A级implementation review清零Blocker/P1；协调者串行同步WO、Item README与roadmap状态并创建精确checkpoint。
5. 转入下一个owner strict blocker；全部owner accepted后才冻结/执行`WO-ITEM-01-111`。

## 10. 验收结果

2026-08-31 已 `ready/done/accepted`。Model-owned private-root diagnostics `22→0`；focused `103/103`，ITEM-03 full `73 files / 1109 tests`，Type Errors `0`；typecheck、architecture、write-owner、API Report、docs、diff gates全绿。public/API/Port/composition diff=`0`。完整private root仍有14条foreign-owner diagnostics，因此package graph、actual tarball、真实Provider/Host与M2 milestone仍未关闭。
