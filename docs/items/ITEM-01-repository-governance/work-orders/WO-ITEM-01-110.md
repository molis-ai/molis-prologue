# WO-ITEM-01-110 M2 composition private-root strict correction

> 本 WO 只关闭真实 `m2-runtime.ts` 私有组合图中归 ITEM-01 composition owner 的 12 条严格类型诊断，并纠正 ResultResource unavailable `read` 不满足同步 stream surface 的既有实现缺口。它复用 accepted M2 composition 与 AtomicStore projection Contract，不新增 public surface、Port、wire、状态机或 release claim。

| 项目 | 值 |
|---|---|
| Item / Action / 复用 Contract / Behavior | `ITEM-01` / `ACT-ITEM-01-110` / `CTR-ITEM-01-040`、`CTR-ITEM-01-121` / `BEH-ITEM-01-023`、`BEH-ITEM-01-103` |
| 设计修订 | `3` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 当前 blocker | 无；revision 3 design与implementation fresh scoped A级review均已`ACCEPT 0/0/0` |
| Design review | revision 1=`REJECT 0/1/0`；revision 2=`ACCEPT 0/0/0`；revision 3=`ACCEPT 0/0/0` |
| Implementation review | revision 3=`ACCEPT 0/0/0` |
| 风险 / 完成等级 | `A`（production composition root、mutation delegation projection 与 public Runtime 首跳）/ private composition source graph strict closure；不声称 package、actual tarball、外部 consumer、Host/Provider 或 M2 milestone 闭合 |
| 直接前置 | `WO-ITEM-01-026`、`WO-ITEM-01-106`、`WO-ITEM-01-107`、`WO-ITEM-01-108`、`WO-ITEM-03-040`、`WO-ITEM-08-022`、`WO-ITEM-16-014`均已`done/accepted`；历史 `08-014`、`16-012` fresh A 级缺口已关闭 |
| 后继 | `WO-ITEM-01-111`：完整 private graph + actual-tarball Gate 0；`WO-ITEM-01-109`仍保留 external consumer 显式授权 blocker |
| 迁移分类 | `全新机械纠偏`；vendor copy=`0` |

## 1. 功能与目标

真实 `packages/sdk/src/composition/m2-runtime.ts` 以 `ES2024 + DOM + DOM.Iterable / NodeNext / strict / noUncheckedIndexedAccess / exactOptionalPropertyTypes / useUnknownInCatchVariables / verbatimModuleSyntax / isolatedModules / types=[] / skipLibCheck=false` 建 Program 后仍有 12 条诊断，全部属于 ITEM-01 composition：

```text
item04-result-resource-application.ts:210:58 TS2345
item04-result-resource-application.ts:260:60 TS2556
item04-result-resource-application.ts:261:62 TS2556
item04-result-resource-application.ts:289:70 TS2556
item04-result-resource-application.ts:290:60 TS2556
item04-result-resource-application.ts:291:57 TS2556
m2-runtime.ts:1235:63 TS2345
m2-runtime.ts:1243:71 TS2345
m2-runtime.ts:1256:51 TS2345
m2-runtime.ts:1447:63 TS2345
m2-runtime.ts:1448:55 TS2345
m2-runtime.ts:1494:51 TS2345
```

完成后，真实 M2 private source graph 的 syntactic + semantic diagnostics 为 0；Session、Operation、Event、Recovery、ResultResource、Function registry 与 AppData registry 仍通过相同 production composition 运行。ResultResource Store unavailable 时，`get` 继续异步拒绝稳定 `RUNTIME_CAPABILITY_UNAVAILABLE`；同步 `read(input)` 必须返回合法 `ResultResourceReadStream`，其 `next/return` 异步拒绝同一稳定错误，而不是返回一个不具备 async-iterator surface 的 Promise。

非目标：不改 public/package exports、API Report、Port/Host Contract、wire/schema、persistence codec、Session/Operation/Event状态机、registry算法、AtomicStore owner/private companion、Runtime lifecycle、M2/M3 milestone状态、RC/tarball或消费者仓库；不执行 `01-109` / `01-111`。

## 2. 必要背景与系统边界

六条上游诊断来自 `item04-result-resource-application.ts`：

1. `secureContent` 的真实 Promise 方法被擦成 `(input: unknown) => unknown`，无法满足 `SessionEffectsPort`。
2. `Item04SessionOperationEventResourceV1` 把所有 owner 方法声明为 `(...args: never[]) => unknown`，ResultResource与Recovery再把 `never[]` spread给固定参数方法。

后三条 Session/Recovery 诊断是同一擦除继续进入 `m2-runtime.ts` 后，无法满足 `SessionRepository.getSession`、`OperationRepository.list`、`EventJournalStore.inspect`及Session source exact inputs。最后三条来自 `createExecutableAttachmentRegistry()` 的种类与callback泛型不能从唯一输入 `runtimeInstanceId` 推断，因而退化为 `ExecutableAttachmentRegistry<string, unknown>`。

这是 composition adapter/package boundary 的类型权威缺口，不是各 module core 的新行为。保留 raw Host/Store receiver、01-106 frozen exact AtomicStore projection、canonical `MODULE_ORDER`中的Model→Session attach顺序、外部可观察mutation顺序和error mapping；内部唯一变化是 composition投影不再抹除accepted owner type，且Item04 kit从Session attach局部构造前移到同一Runtime scope的Model attach并只构造一次。调用方不能注入或重排adapter；非canonical Session→Model不是本Contract接受的运行路径。忽略并留给后继的是 tarball未携带`dist/composition/m2-runtime.js`、外部消费者授权、真实Host/Provider和crash/restart证据。

## 3. 架构位置与调用链

```text
public createRuntime
→ composition/m2-runtime.ts
→ composeItem04SessionOperationEventResourceV1
→ Session / Operation / Event / ResultResource owner services
→ M2 Session source + Recovery adapter

m2-runtime.ts
→ ITEM-06 ExecutableAttachmentRegistry<K, Callback>
→ Function prompt/validator adapters 或 AppData source
```

本切片只在 ITEM-01 唯一 integration writer 内修正 exact type projection；module core、Host、Storage、Admin registry实现与public facade均不反向依赖 composition。Revision 2实现去掉类型擦除后，write-owner真实暴露9条既有边界缺口：`item04-result-resource-application.ts`直接调用一次`SecureContentHostPort.destroy`，`m2-runtime.ts`直接调用四个Operation mutation sink并向M3导出同一whole Port的四个delegate。Revision 3不把composition加入writerBoundary，而把调用改成owner构造、composition仅传递的exact delegation，并只登记两个literal source path。

```text
Host SecureContent destroy callable
→ item04-result-resource-application.ts exact receiver-preserving delegate
→ SessionEffectsPort

ITEM-04 Operation owner callable
→ Model attach构造并缓存item04 kit（同一Runtime scope只构造一次）
→ m2-runtime.ts exact delegate
→ Model/M3 consumer
```

## 4. 技术逻辑

`Item04SessionOperationEventResourceV1` 必须由 accepted owner types组成：

- `Pick<SessionApplicationService, "create" | "get">`；
- `Pick<OperationApplicationService, "prepare" | "prepareAttempt" | "get" | "markDispatched" | "settleAttempt" | "markAttemptUnknown" | "cancel" | "replayTerminal">`；
- `CanonicalEventPageReader`；
- `Pick<ResultResourceApi, "get" | "read">`；
- recovery exact methods：`SessionRepository["getSession"]`、`OperationRepository["list"]`、`EventJournalStorePort["inspect"]`。

SecureContent必须直接保留 `PrologueHost["secureContent"]` 的真实签名与原receiver；不得建立返回 `unknown` 的假Port。所有forwarder使用单个真实参数和owner方法返回类型，不使用 `never[]` spread。ResultResource available路径继续调用同一个service；unavailable路径分别实现异步`get`与同步stream `read`，stream own keys/iterator identity、`next`和`return`均符合既有Port。

SecureContent destroy不再由composition形成direct mutation call，而以exact `.bind(originalReceiver)` callable交给Session service；`architecture.md`只把`item04-result-resource-application.ts`登记为`secure-content-host`的literal delegation boundary，Host仍是唯一physical writer。

`m2-runtime.ts`依照accepted canonical `MODULE_ORDER`在Model attach取得Runtime identity后创建一次Item04 kit并写入该次`createRuntime`独享的scope；随后Session attach只接受同一identity并复用该kit，不得重建。若scope缺少kit、identity不一致、调用方尝试注入/reorder adapter或同一module重复attach，必须在owner mutation前fail closed。Model attachment直接消费该kit的exact Operation method refs，不在composition中调用四个mutation sink；M3继续消费scope内同一kit callable。两个独立`createRuntime`调用各有独立scope/kit，不得按app或owner复用全局cache。`architecture.md`只把`m2-runtime.ts`登记为`session-state-event-resource`的literal delegation boundary，Session core/application与adapter writer boundaries保持不变。Shutdown仍先令Runtime/binding失效；即使调用方保留旧Model/M3 callable，调用也必须返回既有`RUNTIME_NOT_READY`或binding-invalid稳定错误，Operation mutation sink调用数为0。

`m2-runtime.ts` 的 scope只持有上述exact kit type。三个 process-local registry factory必须显式冻结：

```text
<"product-function", PromptBuilderCallableV1>
<"contract", SemanticValidatorCallableV1>
<"app-data-collection", AppDataCollectionCallbackV1>
```

禁止通过新增 `as never`、`as unknown as`、`any`、non-null assertion、`@ts-ignore` / `@ts-expect-error`、broad wrapper、adapter-only假root、skipLibCheck或其他compiler option弱化来消除诊断。不得复制foreign owner interface或新增第二registry/ResultResource实现。

新增静态门不能只看最终diagnostics。它必须同时证明：

1. `Item04SessionOperationEventResourceV1` 的Session、Operation、Event、ResultResource和三项Recovery方法分别解析到§4列出的owner declarations/signatures，而不是结构相似的本地副本或`never[]/unknown`；
2. `AttachmentScope.operations`与`sessionGet`分别是该kit的indexed-access exact type，赋值节点不含type assertion；
3. SecureContent `provisionKeyScope`、ResultResource `get/read`、Recovery `getSession/list/inspect`及M2 Session/Recovery wiring均为exact单参数direct forwarding；SecureContent `destroy`则必须是exact receiver-preserving bound delegation而非direct mutation call；所有callee/delegate receiver symbol分别仍是原`secureContent`、service、repository/store或kit对象；
4. 三个registry call拥有exact type argument tuple，call/assignment ancestry无assertion；
5. 上述目标declaration/assignment/call subtree不得出现`as never`、`as unknown as`、explicit/implicit `any`、non-null或ignore directive。

mutation门至少逐一替换kit或scope为旧broad类型、在五组forwarding/wiring之一插入cast、删除任一registry type tuple；每个mutant都必须被owner-symbol/no-cast门杀死，不能只依赖其碰巧产生compiler diagnostic。

## 5. Contract

本 WO 不创建新产品 Contract。`CTR-ITEM-01-040` 继续规定 public caller不能注入registry、adapter、facade、authority或feature Port，四个M2 facade只由trusted composition root装配；`CTR-ITEM-01-121`继续规定Session/Operation只消费bound frozen exact base AtomicStore projection，raw owner-private companion仍留给AppData。Architecture projection只补录两个已经存在于accepted调用链的exact delegation seam，不新增mutation sink、writer、Port或authority。

本次只让 source-internal composition DTO与这些accepted owner signatures一致。ResultResource `read` 的同步 stream surface来自既有 `ResultResourceApi` / `ResultResourceReadStream` Port；unavailable adapter必须遵守同一surface，稳定错误仍为现有 `RUNTIME_CAPABILITY_UNAVAILABLE`。Contract、Behavior、schema与API版本均不变。

### CTR-ITEM-01-040

**Surface：** 复用accepted source-internal `createRuntime`、`composeItem04SessionOperationEventResourceV1`与四个M2 facade；本WO不新增export或public specifier。

**输入 / 输出：** 输入仍为closed M2 Runtime options与trusted Host；composition kit输出owner-exact Session、Operation、Event、ResultResource与Recovery methods，三个process-local registry输出原accepted Function/AppData ports。

**稳定错误：** Runtime、Session与ResultResource既有错误码不变；ResultResource Store unavailable时`get`异步拒绝、`read`同步返回stream后由`next/return`异步拒绝`RUNTIME_CAPABILITY_UNAVAILABLE`。

**Mock / 消费方：** existing Memory Host、ITEM-04 production composition、M2 Function/AppData tests与新增真实private-root TypeChecker/AST gate；Mock不证明Tauri Host、actual tarball、restart durability或external consumer。

**版本：** 沿用`CTR-ITEM-01-040` revision 5与`CTR-ITEM-01-121`既有版本；本机械纠偏不改变public/API/Port/wire/schema版本。

## 6. 行为与边界

正常Runtime、Session create/resume、Operation/Recovery、Event read、ResultResource available读取、Function catalog与AppData CRUD/query行为不变。invalid composition/Host投影仍在I/O前fail closed；raw receiver、hidden AtomicStore companion、private sentinel与descriptor不变。无新增secret、网络、写owner、并发、持久化、crash或rollback语义；这些边界由既有owners继续承担。

允许修改：

```text
packages/sdk/src/composition/item04-result-resource-application.ts
packages/sdk/src/composition/m2-runtime.ts
packages/sdk/test/item-01/m2-composition-private-root-strict.test.ts
packages/sdk/test/item-01/m2-runtime-composition.test.ts
packages/sdk/test/item-04/result-resource-production-composition.test.ts
docs/product/architecture.md
docs/items/ITEM-01-repository-governance/README.md
docs/items/ITEM-01-repository-governance/plan.md
docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-110.md
docs/items/ITEM-01-repository-governance/roadmap.md
```

禁止修改 `contract.md`、`behavior.md`、GOAL、requirements、architecture中除§3.2上述两个exact `delegationBoundaries`与解释句之外的内容、其他Item/WO、module core、Host/Rust/Storage、public/package/API baseline、tsconfig、lockfile、RC scripts、fixtures、消费者仓库与`.pnpm-store/`。不得向writerBoundary、adapterImplementationBoundary或glob扩权；若实现需要越界或改变可观察Contract，停止并重新设计。

## 7. 验收

新增strict gate必须以真实 `m2-runtime.ts` 为唯一root，固定§1完整options，确认Program实际包含两个composition文件，先断言composition-owned diagnostics为空，再因所有foreign owner已accepted而断言整个source graph diagnostics为空。TypeChecker/AST还须执行§4五项owner-symbol、exact indexed-access、direct-forwarding、receiver与no-cast检查；测试必须从独立source transform构造旧broad kit、旧broad scope、forwarder cast与registry tuple缺失代表mutants，并证明每类至少一项失败。不得仅搜索最终文本或只锁三个registry泛型。

Mutation ownership验收还须证明：两个新增architecture path均为literal exact path；composition writerBoundary/adapterImplementationBoundary增量为0；SecureContent destroy与四个Operation mutation sink在两个composition source中direct call为0，delegate分别只命中`secure-content-host`与`session-state-event-resource` exact-one owner；删除任一新增delegation path、把任一路径改成glob或恢复direct call的mutant必须失败。

行为测试必须覆盖：live Memory Host Session create/resume、AppData attach/create/query、Function lookup；ResultResource与Recovery exact forwarding；receiver-sensitive Host/Store仍使用原receiver；unavailable `get` 的Promise rejection与`read`同步返回iterator后`next/return` rejection。生命周期矩阵还必须证明：canonical Model→Session一次启动只调用一次`composeItem04SessionOperationEventResourceV1`；Session与Model/M3观察同一Operation owner state且静态门确认消费同一kit callable；两个不同Runtime identity分别构造一次且对象/状态互不共享；public adapter/order injection与重复module attach在kit构造或mutation前拒绝；shutdown后保留的Model/M3 callable返回既有not-ready/binding-invalid错误且Operation mutation调用为0。删除cache赋值、在Session attach再次构造、去掉identity一致性检查、改成module/global cache或绕过shutdown/binding失效的代表mutant必须被对应静态或行为测试杀死。不得依赖caseId分派或expected反向配置fake。

```bash
node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-01/m2-composition-private-root-strict.test.ts \
  packages/sdk/test/item-01/m2-runtime-composition.test.ts \
  packages/sdk/test/item-04/result-resource-production-composition.test.ts \
  --maxWorkers=1 --fileParallelism=false

node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-01 \
  packages/sdk/test/item-04 \
  --maxWorkers=1 --fileParallelism=false

node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false
node scripts/check-architecture.mjs --verify-only
node scripts/check-write-owners.mjs
node scripts/generate-api-report.mjs --verify-baseline
node scripts/check-docs.mjs
git diff --check -- packages/sdk/src/composition/item04-result-resource-application.ts packages/sdk/src/composition/m2-runtime.ts packages/sdk/test/item-01/m2-composition-private-root-strict.test.ts packages/sdk/test/item-01/m2-runtime-composition.test.ts packages/sdk/test/item-04/result-resource-production-composition.test.ts docs/product/architecture.md docs/items/ITEM-01-repository-governance
```

Definition of Done：composition diagnostics `12→0`且完整真实source graph为0；focused与ITEM-01/04 full、typecheck、architecture、write-owner、API、docs、diff全绿；两个exact delegation seam命中exact-one且composition mutation direct call为0；runtime/public/API/Port/Host/Storage diff符合§6；fresh scoped A级implementation review Blocker/P1=`0/0`；状态同步后创建只含allowlist的本地checkpoint。actual tarball、external consumer与M2 milestone继续由后继证明。

## 8. 失败与恢复

若revision 3仍产生composition mutation call、需要新增writer/adapter/Port、改变Runtime状态机/Host方法或无法用accepted Port表达，立即停止并转为独立Contract/WO；不得以cast、Reflect/dynamic dispatch或broad wrapper补洞。若unavailable stream修复影响既有成功路径、错误码或调用次数，回到设计并更新行为权威。单一checkpoint可回滚本WO；无数据迁移、外部补偿或消费者写入。

## 9. 开工顺序

1. revision 1 design review=`REJECT 0/1/0`；revision 2 fresh re-review=`ACCEPT 0/0/0`；revision 2实现暴露9条owner-delegation gap后停止，revision 3 fresh scoped A级design review=`ACCEPT 0/0/0`，现恢复`ready/ready`。
2. 单一writer先扩展真实root/ownership mutation门，确认12条strict baseline与9条ownership baseline均按预期被杀死。
3. 只修改两个composition source：先完成上游exact kit与SecureContent bound delegate，再由canonical Model attach构造一次Item04 kit、Session复用并向Model/M3只传exact owner callable，最后修registry泛型。
4. 跑focused → ITEM-01/04 full → typecheck/governance/API/docs/diff；allowlist外既有失败必须独立复现并诚实记录，不在本WO顺改。
5. fresh scoped A级implementation review清零Blocker/P1；协调者同步状态并创建精确本地checkpoint。
6. 后继另行冻结`WO-ITEM-01-111`，不得在本WO顺带构建tarball或写external consumer。

## 10. 验收结果

2026-08-31 revision 3已`ready/done/accepted`。真实`m2-runtime.ts` private root与完整source graph diagnostics均为0；focused三文件`48/48`、Type Errors 0。Write-owner=`WRITE_OWNER_OK cases=6 sources=1032 candidates=89 edges=264 scan=clean`，两个composition source对五个mutation sink direct call为0，SecureContent与Operation delegate分别exact-one归ITEM-02/04。Typecheck、architecture、API baseline、docs、tracked/untracked whitespace与scoped diff均通过，fresh A级implementation review=`ACCEPT 0/0/0`。

ITEM-01/04 full已真实运行：`183 files / 3017 tests`中`181 files / 3009 tests`通过，失败集合与revision 3实现前完全相同且无本WO新增项。七项来自既有`session-core-boundary.test.ts`基线：一项是本allowlist source中未改动的`createCanonicalEventJournal`旧oracle，五项由accepted `04-032` agent-lifecycle deep imports污染，另一项为accepted agent-lifecycle test的Operation consumer计数；第八项是`m3-clean-consumer-execution.test.ts`对accepted `01-040` consumer source的过期文本断言。依§9.4只记录并独立复现，不在本WO跨scope改历史测试；本页不声称repository full suite全绿。

用户现在获得的是private composition source graph strict closure、真实owner delegation closure与ResultResource unavailable同步stream修复；actual tarball、external consumer、真实Host/Provider、完整restart/execute与M2 milestone仍由`01-111/109`及后继证明。
