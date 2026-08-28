# WO-ITEM-04-033 Operation terminal replay complete evidence correction

> M2 Model restart 的 foreign-owner 前置。现有 `replayTerminal` 只对 completed 返回最后 Attempt 的 Result/Usage 证据，failed/cancelled 还缺 final Attempt ref、owner-stored terminal fingerprint 与 Result/Usage arrays，导致 Model 无法在进程重启后从 Session owner 重建原 terminal。本 WO 只修正 ITEM-04 已有只读投影，不改变 Operation 写入、状态机、持久化 schema、public package 或 Runtime composition。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-033` / `CTR-ITEM-04-128` |
| 设计修订 | `2` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| Milestone / 风险 / 完成等级 | `M2` / `A` / `内部完整、foreign owner correction` |
| 已满足前置 | `WO-ITEM-04-023`及其 Stage0 aggregate baseline已`done/accepted`；`WO-ITEM-04-026` retained-fact replay与`WO-ITEM-04-031` M2 Session source已`done/accepted` |
| Contract review | revision 2 fresh scoped A级Contract review=`ACCEPT 0/0/1`；唯一P2为修订号元数据，已随本状态更新关闭 |
| Implementation review | fresh scoped A级implementation correction review=`ACCEPT 0/0/0`；首轮fixture oracle P1与projection version P2均已关闭 |
| 后继 | `WO-ITEM-03-029` revision 24；随后`WO-ITEM-05-021`与`WO-ITEM-01-026` |
| 迁移分类 | `借鉴 + 最小 owner correction`；Adeptify无可直接迁移源码，vendor copy=`0` |

## 1. 功能与目标

完成后，Session/Operation owner 可以只凭 exact terminal Operation ref 返回一份足以重建原终态的 frozen projection：最终 Operation ref、owner-stored terminal fingerprint、终态 Attempt ref（若该 Operation 确有 Attempt）以及该 Attempt 的 ResultResource/Usage refs与Usage digests。Model 在 settle/cancel 已提交但进程丢失响应后，可以重启、读取该 projection，并用最终 owner pair重新计算同一 public terminal digest；不必直读Store、猜 Attempt successor或用空数组伪造失败/取消证据。

非目标：不改变`settleAttempt/cancel/failValidation/reconcile`输入、写入顺序、idempotency、Operation/Attempt revision、terminal fingerprint语义或codec；不新增 latest/list/query、第二terminal ledger、Host/Rust/SQLite字段、background recovery、public npm subpath、global Runtime facade或 Model-specific分支；不让`replayTerminal`执行mutation、Clock、Effect、Provider、Resource或Usage I/O。

## 2. 必要背景与系统边界

唯一写 owner仍是既有Operation repository/state machine。本切片属于Session module core的Application read projection；它只消费repository已closed decode的aggregate。Model只能消费`OperationApplicationService`窄方法，不能deep import Application实现或Operation aggregate、不能查询AtomicStore，也不能扩写本DTO。

## 3. 架构位置与调用链

```text
WO-ITEM-03-029 Model source restart
→ OperationApplicationService.replayTerminal(exact terminal Operation ref)
→ OperationRepository.get(exact id)
→ accepted Operation aggregate + final Attempt
→ frozen OperationTerminalProjection
```

## 4. 技术逻辑

实现只在现有`replayTerminal`读路径内完成terminal aggregate relation校验、证据closed copy与projection冻结；不新增写路径、查询索引或foreign owner调用。

## 5. Contract

### CTR-ITEM-04-128

**Surface：** 只扩充module-internal `OperationApplicationService.replayTerminal`与`OperationTerminalProjection`；不新增public/package export、Port、Store query或mutation。

**输入 / 输出：** 输入仍是exact terminal Operation ref；输出为下述五个互斥、fresh deep-frozen terminal projection arms，含final Operation ref、owner-stored fingerprint、适用的final Attempt ref与Result/Usage refs/digests。

**稳定错误：** invalid/not-found/stale/nonterminal/reconciliation沿用`OPERATION_INVALID|OPERATION_NOT_FOUND|REVISION_CONFLICT|INVALID_TRANSITION|RECONCILIATION_REQUIRED`；aggregate relation、copy或证据corrupt统一`STORAGE_CORRUPT`且不返回部分证据。

**Mock / 消费方：** `FX-ITEM-04-126`以真实Operation service/repository、reopen与fault wrapper验收；直接后继消费者为`WO-ITEM-03-029` revision 24，Mock不证明Model或Host durability。

**版本：** WO design revision `2`；internal projection version `1`。Operation写Contract、aggregate/codec/schema、terminal fingerprint持久化语义和public API不变。

### 3.1 `OperationTerminalProjection`

所有variant新增共同必填字段：

```ts
readonly terminalFingerprint: `sha256:${string}`;
readonly usageReceiptRefs: readonly ExactRef<"usage-receipt">[];
readonly usageReceiptDigests: readonly `sha256:${string}`[];
readonly resultResourceRefs: readonly ExactRef<"result-resource">[];
```

projection冻结为五个互斥union arms：completed、attempt-bound failed、zero-attempt failed、attempt-bound cancelled、zero-attempt cancelled。completed和两个attempt-bound arm必有`attemptRef: ExactRef<"attempt">`及普通readonly evidence arrays；两个zero-attempt arm显式为`attemptRef?: never`，三个arrays的类型和值都固定为fresh frozen empty tuple `readonly []`。这让“无Attempt但带非空evidence”或“zero arm偷带Attempt”无法通过TypeScript。accepted `fail-validation` 与无Attempt cancel只能产生对应zero-attempt arm。存在Attempt时始终返回aggregate最后、controlling Attempt exact ref；不声称历史Attempt不会碰巧拥有相同terminal字段。各variant既有`terminalResultRef/errorCode/causeRef/reasonCode`保持不变。

`terminalFingerprint`逐字取accepted Operation terminal；存在Attempt时还必须逐字等于Attempt terminal fingerprint。它是传入ITEM-04 terminal command并由owner持久化的opaque binding，不是M2 public `receiptDigest`，调用方不得把两者当成同一digest。

### 3.2 投影与校验顺序

`replayTerminal(ref)`固定执行：

1. closed decode exact Operation ref；repository `get(ref.id)`一次；absent=`OPERATION_NOT_FOUND`，same-id revision drift=`REVISION_CONFLICT`；
2. `reconciliation_required`=`RECONCILIATION_REQUIRED`，非terminal=`INVALID_TRANSITION`；
3. 读取`operation.terminal`与aggregate最后、controlling Attempt，不扫描历史匹配项、不latest、不查询其他owner；
4. completed必须存在最后committed Attempt；failed/cancelled若存在Attempt，必须分别为failed/cancelled且与Operation terminal kind、fingerprint、code/reason/cause/retry relation一致；合法zero-attempt只允许failed/cancelled；
5. 对存在Attempt的两个exact-ref arrays做closed dense copy、max-64、exact ref grammar与duplicate rejection；Usage digest array只做dense/max-64/digest grammar，允许不同Usage refs按位置绑定相同digest，并要求`usageReceiptRefs.length===usageReceiptDigests.length`；completed的`terminalResultRef`若存在必须属于同一Attempt的`resultResourceRefs`；
6. 任一内部relation/copy失败=`STORAGE_CORRUPT`，不得以`[]`吞掉corrupt evidence；成功返回fresh deep-frozen projection。

repository codec/aggregate invariant仍是第一道canonical validation；Application再次做的是跨ownership read projection边界校验，不复制codec或状态机。

### 3.3 恢复、并发与安全

- same exact ref在同一service、fresh service/repository reopen及并发读取时逐字段一致，repository commit/Clock/lease/Effect/Host/Provider/Usage/Resource body read全部为0；
- stale exact ref稳定`REVISION_CONFLICT`，调用方不得自动改读latest；corrupt或关系漂移fail closed，不回写修复；
- projection不含Session正文、Provider frame、Usage正文、ResultResource正文、路径、secret、raw Store envelope或cause object；只含有界稳定码、exact refs、digests与既有safe optional fields；
- arrays保持owner-confirmed顺序，不排序、不去重修复、不采用higher revision；response-loss只重读，不重放terminal mutation。

## 6. 行为与边界

### 6.1 允许修改范围

实现/测试exact allowlist：

```text
packages/sdk/src/session/core/application/operation-service.ts
packages/sdk/test/item-04/operation-terminal-replay-evidence.test.ts
packages/sdk/test/item-04/operation-service.test.ts
packages/sdk/test/item-04/attempt-usage-receipt-digests.test.ts
packages/sdk/test/item-04/settle-attempt-usage-binding.test.ts
packages/sdk/test/item-04/session-core-boundary.test.ts
```

文档/status由协调者串行修改：本WO、ITEM-04 `README.md/plan.md/contract.md/behavior.md`、ITEM-03 `README.md/plan.md/contract.md/behavior.md/WO-ITEM-03-029.md`、`GOAL.md`与roadmap。

禁止修改Operation aggregate/domain、repository Port/adapter/codec、Memory coordinator、Model实现、Rust/Host/Storage、public/package/API baseline、composition与其他Item产品代码。若实现证明必须改这些owner，停止并回到Contract review，不扩大allowlist。

## 7. 验收

`FX-ITEM-04-126`必须以真实`OperationApplicationService`和可跨factory复用的accepted repository驱动，不按case id返回expected：

1. settle-attempt的completed、final failed、cancelled分别写入非空Result refs、Usage refs/digests，replay逐字段返回最终Operation/Attempt pair、stored fingerprint及全部arrays；
2. fail-validation返回zero-attempt failed，fail-preparation返回attempt-bound failed；cancel-operation分别覆盖有Attempt与无Attempt两形状；
3. reconcile-attempt的completed、failed、cancelled三variant从真实unknown→terminal command进入相同projection，并覆盖空/非空evidence的owner合法组合；
4. completed optional terminalResultRef、failed causeRef、cancelled reasonCode presence/absence保持exact；两个不同Usage refs可带相同digest且按位置原样返回；
5. same service replay、fresh service reopen、并发replay结果byte-equivalent，commit/Clock/lease/外部I/O为0；
6. nonterminal、reconciliation、not-found、stale ref稳定按既有码失败；
7. malformed/duplicate exact ref/sparse/ref kind-drift/digest invalid、Usage ref/digest长度不等、terminal kind/fingerprint/code/reason/retry relation drift及completed result不属于Attempt均`STORAGE_CORRUPT`，不返回部分证据；
8. compile-time negatives拒绝zero-attempt arm携带`attemptRef`或非空arrays，也拒绝attempt-bound arm缺`attemptRef`；不新增public export、Store/latest/Model import或第二digest helper。

### 7.1 验证命令

```bash
node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-04/operation-terminal-replay-evidence.test.ts \
  packages/sdk/test/item-04/operation-service.test.ts \
  packages/sdk/test/item-04/attempt-usage-receipt-digests.test.ts \
  packages/sdk/test/item-04/settle-attempt-usage-binding.test.ts \
  packages/sdk/test/item-04/session-core-boundary.test.ts \
  --maxWorkers=1 --fileParallelism=false

node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-04 --maxWorkers=1 --fileParallelism=false

node node_modules/typescript/bin/tsc --noEmit --pretty false --noEmitOnError \
  --target ES2024 --lib ES2024,DOM,DOM.Iterable \
  --module NodeNext --moduleResolution NodeNext \
  --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes \
  --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules \
  --forceConsistentCasingInFileNames --resolveJsonModule --skipLibCheck false \
  --types node,vitest/globals \
  packages/sdk/src/session/core/application/operation-service.ts \
  packages/sdk/test/item-04/operation-terminal-replay-evidence.test.ts \
  packages/sdk/test/item-04/operation-service.test.ts \
  packages/sdk/test/item-04/attempt-usage-receipt-digests.test.ts \
  packages/sdk/test/item-04/settle-attempt-usage-binding.test.ts \
  packages/sdk/test/item-04/session-core-boundary.test.ts
node scripts/check-architecture.mjs --verify-only
node scripts/check-write-owners.mjs
node scripts/generate-api-report.mjs --verify-baseline
node scripts/check-docs.mjs
git diff --check
```

上述literal direct TypeScript 5.9.3 argv覆盖一个source与五份tests，要求diagnostics=0；不得用旧project入口假绿、ignore、`any`或unknown double-cast。API Report必须byte-identical，因为本类型仍是module-internal surface；clean-installed RC在后继03-029/M2 aggregate gate统一运行，本 correction不增加package export。

Definition of Done：上述focused/full/static gates通过；`FX-ITEM-04-126`真实覆盖settle三variant、fail-validation、fail-preparation、cancel有/无Attempt及reconcile三variant，并覆盖fault/restart/concurrency/corruption；fresh A级implementation review Blocker/P1=`0/0`；随后同步本WO/Item/roadmap状态并创建精确本地Git checkpoint。

## 8. 失败与恢复

出现以下任一情况立即停止：需要改变Operation写Contract/terminal fingerprint语义、持久化schema或public API；无法从accepted aggregate唯一定位terminal Attempt；需要查询Usage/ResultResource Store补证据；需要Model自行解释failed/cancelled空数组；focused真实行为与本文冲突。handoff必须带本WO、基线commit、exact allowlist、focused/full/static结果、scoped diff和fresh review结论，不依赖聊天历史。

## 9. 开工顺序

本WO页首为`ready/ready`后，writer先实现单一投影与focused fixture，再跑ITEM-04 full/static gates；任一越界或Contract冲突按上节停止，fresh A级implementation review通过后才由协调者同步accepted状态与checkpoint。

### 9.1 反讲

保留：现有Operation状态机、写入、fingerprint、repository与错误。改变：`replayTerminal`对三种终态都返回完整owner证据；zero-attempt失败/取消明确以无Attempt+空数组表达。忽略：Model如何计算public digest、Host网络恢复与M3 Operation/Event adapter。完成证明不是“类型加了字段”，而是fresh service重启后只读同一durable aggregate，三种有Attempt终态都能逐字段恢复且corrupt不能伪装成功。
