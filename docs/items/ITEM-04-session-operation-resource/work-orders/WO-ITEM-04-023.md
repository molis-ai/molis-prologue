# WO-ITEM-04-023 Operation Application / repository module-core inversion

> 本 WO 是 R-D Session 模块第六刀。它把 Operation preparation Domain、Application orchestration 与 semantic Ports 收进 module-local core；把 AtomicStore/LeaseStore、canonical codec 与 Host/Storage error mapping 归到唯一 adapter；把四个总是随 Operation service 共同变化的 preparation/run signal 微文件合并到其稳定 owner。全部真实 consumer 在同一切片换向，旧路径删除无 shim。纯重组不得改变产品行为、public/Port Contract、状态机、安全、wire、digest、Clock、CAS 或恢复语义。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-023` / `CTR-ITEM-04-119` |
| 设计修订 | `3` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收状态 | `accepted`：fresh A级implementation review最终Blocker/P1/P2=`0/0/0` |
| 优先级 / Milestone | `P0` / `R-D M2 mainline module-core consolidation` |
| 直接前置 | `WO-ITEM-04-022`及其列出的全部前置均`done/accepted` |
| 后继 | ModelCall typed production composition |
| 迁移分类 | `直接迁移 + 边界反转 + 微文件/重复 owner 收敛`；vendor copy=`0` |
| 风险等级 | `A`：Operation command/repository 是 Session/Function 主链写 owner，136 个 direct tests 需要同刀换向 |
| 完成等级 | Operation internal Domain/Application/semantic Ports/Atomic adapter 达到`功能可用`；production composition 仍为 0，不提升 native/composed/public/consumer_proven maturity |

## 1. 功能与目标

当前 Operation aggregate 已在 `session/core/domain`，但 preparation pure Domain 仍横向拆成六个 flat 文件；Application service、cancel/live signal、run lease 又拆成四个共同变化的 flat 文件；`operation-repository.ts` 同时拥有 semantic Port、canonical codec、AtomicStore/LeaseStore 实现与 Host/Storage error mapping。结果是 core 仍依赖 flat Operation owner，adapter 无法独立装配，semantic Port 也被物理存储事实污染。

本刀一次形成完整边界：core 拥有 preparation pure rules、Operation use case、effects/resource-use/repository semantic Ports；adapter 独占 codec 与 Atomic/Lease 翻译；public 仍是薄 type facade；testing 只负责 Memory/composition。之所以不再拆为两份 WO，是因为 preparation Domain、Application 与 repository Port共享同一个 Operation aggregate/write owner，若分开会制造临时 core→flat Port 或让 100 个 ITEM-05 consumer 二次迁移。

## 2. 必要背景与系统边界

`WO-ITEM-04-017`已经把Operation/Attempt aggregate迁入core，`WO-ITEM-04-022`已经把ResultResource semantic owner与Operation resource-use transaction反转完成；因此本刀的直接依赖稳定，且旧flat Operation Application/repository是M2继续组合ModelCall前最后一个主干反向边。`WO-ITEM-04-011`仍blocked，所以本刀不实现native Operation ledger；现有Atomic adapter与Memory只证明既有语义和process-local composition。后继ModelCall composition不属于本刀，禁止为其提前改变Operation Port。

## 3. 架构位置与调用链

```text
Function / public / testing consumer
→ session/core/index.ts
→ core/application/operation-service.ts
→ core/domain/operation-preparation.ts + existing Operation aggregate
→ core/ports/{operation-repository,operation-effects,operation-resource-use}.ts
→ adapters/{atomic-operation-repository,operation-resource-use}.ts
→ Host AtomicStore / LeaseStore / Storage reference transaction
→ Operation envelope / receipt / event intent / ResultResource use
```

Core 只可依赖 Kernel稳定原语和 Session same-core source；不得依赖 Host、Storage、adapter、extension、public、testing、composition 或自己的 `core/index.ts`。Function/Model 不得 deep import Operation Application implementation，只经 public type seam、owner-frozen internal use-case interface、Port、stable ref/event/receipt。Adapter 可以单向依赖 core；core 不得反向依赖 adapter。

## 4. 技术逻辑

### 4.1 Exact scope

新增或迁入以下 source：

```text
packages/sdk/src/session/core/domain/operation-preparation.ts
packages/sdk/src/session/core/application/operation-service.ts
packages/sdk/src/session/core/ports/operation-repository.ts
packages/sdk/src/session/core/ports/operation-effects.ts
packages/sdk/src/session/core/ports/operation-resource-use.ts
packages/sdk/src/session/adapters/atomic-operation-repository.ts
```

允许同步修改：

```text
packages/sdk/src/session/adapters/operation-resource-use.ts
packages/sdk/src/session/core/index.ts
packages/sdk/src/session/public/preparation-receipts.ts
packages/sdk/src/testing/item-04-memory/coordinator.ts
packages/sdk/src/testing/item-04-memory/session-operation.ts
packages/sdk/src/testing/session-operation-resource.ts
packages/sdk/test/item-04/session-core-boundary.test.ts
```

删除以下 11 条旧 source，不保留 re-export、path shim、dual owner 或 scanner exemption：

```text
packages/sdk/src/session/application/operation-service.ts
packages/sdk/src/session/application/preparation-cancel-signal.ts
packages/sdk/src/session/application/preparation-live-signal.ts
packages/sdk/src/session/application/product-function-run-lease.ts
packages/sdk/src/session/ports/operation-repository.ts
packages/sdk/src/session/domain/preparation-begin-intent.ts
packages/sdk/src/session/domain/preparation-begin-proposal.ts
packages/sdk/src/session/domain/preparation-deadline-gate.ts
packages/sdk/src/session/domain/preparation-stage-edge.ts
packages/sdk/src/session/domain/preparation-stage-proposal.ts
packages/sdk/src/session/domain/preparation-finalize-proposal.ts
```

Direct test consumer 基线为 136：ITEM-04 exact 36，组成是六份 `attempt-usage-receipt-digests/canonical-event-source-union/memory-parity/operation-dispatch-use/operation-p0-api/operation-service`、16份引用本刀旧owner的`preparation-*`（明确排除已消费core且不需换向的`preparation-fail-copy`、`preparation-fail-transition`）、12份`product-function-*` Operation tests与两份settle usage tests。ITEM-05 exact 100，组成是九份`prepare-*` pipeline/bind/gate/halt/outcome/resume tests、`run-function`、`run-product-function-begin/fence`、75份`run-product-function-prepared-attempt-*`、13份`run-product-function-prompt*`（明确排除不消费本刀owner的`run-product-function-prompt-policy.test.ts`）。Topology gate必须以exact数组/过滤条件冻结上述集合和数量。

通常只允许修改这136份 tests 的 import、source locator与export inventory；fixture JSON、runtime assertions和行为 expected不改。唯一形态例外是`preparation-cancel-signal.test.ts`、`preparation-live-signal.test.ts`、`product-function-run-lease.test.ts`：三者当前断言旧微文件必须物理独立，与本刀明确合并并删除旧路径冲突，必须在同刀将 source oracle 改为对合并后AST/function body的等价约束。替代断言固定为：cancel projector自身仍只创建并立即abort一个controller且不持有registry/不依赖callContext/Date/adapter；live registry与run lease registry保持source-private且不进入core index/public，live helper不依赖callContext/Date/adapter，run lease helper不新增digest/Date/adapter；不得弱化其runtime assertions。五个 external source consumer 是 operation-resource-use adapter、preparation public facade和三份 testing authority/composition。

禁止修改 package/public entrypoint、API baseline、fixture JSON、Rust/native、Host/Storage implementation、Function production source、Model source、其他 Item或历史 accepted WO。

### 4.2 Preparation Domain 收敛

六份 pure preparation source 合并到 `core/domain/operation-preparation.ts`，保留当前 named export 与逐字段行为。共享一个 private descriptor-safe closed reader，不增加 I/O、Clock、async、retry 或 state。`ProductFunctionPreparationStageFactV1` 直接成为 repository canonical stage-fact type的 alias，不再保留第二份 literal union；stage edge、begin/finalize proposal与deadline分类的 accepted valid/invalid/error结果不变。

`preparation-begin-intent` 对 ExactRef 的依赖改为 Kernel core canonical decoder/validator，禁止 Kernel Admin edge。所有 Domain proposal仍只计算确定性 value/result，不做 repository commit。

### 4.3 Operation Application 收敛

`core/application/operation-service.ts` 保留现有 service factory、input/receipt/API named exports和控制顺序。`OperationEffectsPort`与`OperationDispatchUseFencePort`分别移到 core Ports；service 只 import其 semantic shape。

三份单消费者微实现并入 service：

- live signal registry与 run lease registry改为 source-private helper；只保留当前 public consumer需要的 `ProductFunctionPreparationLiveSignalReceipt` named type；
- cancelled signal projector与 `ProductFunctionPreparationCancelledSignalReceipt` 保持 named export，继续 exact closed validation后返回已 abort 的 signal；
- registry factory/interface不进入 core index，不形成第二 public surface。

Factory DI shape、method capture、mutation顺序、replay、response-loss、error mapping与 abort/lease lifecycle逐字段不变。Usage 暂时保留当前 optional private `{ get(input: unknown) }` seam，不 deep import Model repository；ModelCall typed composition由后继 WO 闭合。

### 4.4 Semantic repository Port 与 Atomic adapter

旧 repository 中 `OperationAcceptedClockV1` 到 `OperationRepository` 的 semantic record/fact/envelope/list/guard/Port 类型移到 `core/ports/operation-repository.ts`。`OperationPreparationStageFactV1` 复用 Domain canonical alias。Port不得 import AtomicStore、LeaseStore、CanonicalStoreCodec、StoredEnvelope、lease fence、Host error或Storage helper。

codec ID/version、1 MiB上限、258 facts上限、canonical bytes、closed decode、envelope/receipt validation、owner namespace、30 秒 lease、FIFO/CAS与 `createOperationRepository` 全部原样迁到 `adapters/atomic-operation-repository.ts`。Adapter exact value exports仅为：

```text
OPERATION_AGGREGATE_KIND_V1
OPERATION_STORED_RECORD_CODEC_V1
encodeOperationStoredRecordV1
createOperationRepository
```

`operation-resource-use.ts` 保持独立 adapter，单向复用 Atomic adapter的唯一 codec/kind，同时实现 core `OperationDispatchUseFencePort`；不得复制 decoder、stored-envelope projection或 raw transaction mapping。Memory session-operation继续复用同一 codec与同 generation raw transaction，不创建 local parser/codec。

### 4.5 Index、public 与 owner规则

`core/index.ts` 必须显式导出 Operation preparation Domain、Application public named types/factory及三个 semantic Port文件所需 named exports；不得 `export *`，不得导出 adapter factory/codec/kind、private registry或Storage/Host type。Core内部不得 import自己的 index。

`public/preparation-receipts.ts` 改从 core显式拿现有八个 receipt types，package API Report必须 byte-identical。Function继续只消费 public structural seam，本刀不修改其 production source。

本刀结束后：Operation aggregate/preparation/state machine一个 Domain owner；Operation Application一个 owner；semantic repository一个 Port owner；Atomic codec/repository一个 adapter owner；operation-resource-use raw transaction一个 adapter owner；Memory只复用，不复制。production 多节点 SCC、core reverse edge和跨模块 Application deep import为0。

### 4.6 冻结行为与 strict 债务

冻结：全部 command/fact/record/envelope字段，codec ID/version/bytes，1 MiB与258 facts limit，30 秒 lease，FIFO/CAS/revision/idempotency/replay，Clock sample/continuity，event intent relation/fingerprint，no-latest/list/terminal规则，response-loss与reconciliation，usage binding，ResultResource dispatch-use open/close，abort/run lease，错误码/safe context，以及021/022全部行为。

当前 broad strict exact13全部由本刀 owner：旧 `operation-service.ts` 的 `TS2379×1 + TS2322×1 + TS2339×6`，旧 `preparation-stage-proposal.ts` 的 `TS2322×5`。迁移时必须通过真实 narrowing与exact-optional conditional spread修复；禁止 `as unknown as`、widen Port、降低 strict或新增 ignore。最终新 core/adapters/public/testing双 root strict diagnostic exact 0，topology gate冻结为0。

## 5. Contract

### CTR-ITEM-04-119

- **Surface：** source-internal Operation preparation Domain、Application、semantic Ports与Atomic/operation-use adapters；旧11 flat specifier删除无shim；public/package named surface不变。
- **输入 / 输出：** accepted Operation/preparation/run/dispatch/settle/reconcile input、snapshot、receipt、fact、record、envelope、list、signal逐字段不变；canonical codec/digest bytes不变。
- **稳定错误：** Operation/Clock/lease/CAS/idempotency/Host/Storage/ResultResource-use existing closed error、safe context、response-loss与restart语义不变；raw Host/Storage facts不进入core。
- **Mock / 消费方：** ITEM-04 Memory/TestKit、Function ITEM-05 structural consumers、136 direct tests与clean-installed SDK；production ModelCall composition仍未安装。
- **Owner：** Domain/Application/semantic repository/Atomic codec+repository/raw resource transaction/Memory各一owner。
- **版本：** topology revision`1`，schema/wire/digest/public/API/runtime capability版本不变。

## 6. 行为与边界

### BEH-ITEM-04-040

相同 Runtime identity、Operation/Attempt record、command、Clock、Atomic/Lease/Resource transaction schedule与fault plan，在重组前后必须产生逐字段相同 snapshot/receipt/error/call count/facts，逐字节相同 codec/fingerprint/digest，并保持相同 preparation deadline/stage/finalize、run lease/abort、FIFO/CAS/idempotency/response-loss/restart/reconciliation/usage/resource-use结果。旧11 source/specifier、core reverse/Admin/Host/Storage边、Port内physical Store/codec/lease事实、重复 stage union/decoder/codec/write owner、跨模块 Application deep import和production多节点SCC为0；public/API/runtime maturity不变。

## 7. 验收

Focused representative gate：

```bash
node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-04/operation-service.test.ts \
  packages/sdk/test/item-04/operation-dispatch-use.test.ts \
  packages/sdk/test/item-04/preparation-begin-intent.test.ts \
  packages/sdk/test/item-04/preparation-stage-proposal.test.ts \
  packages/sdk/test/item-04/preparation-finalize-proposal.test.ts \
  packages/sdk/test/item-04/preparation-deadline-gate.test.ts \
  packages/sdk/test/item-04/preparation-cancel-signal.test.ts \
  packages/sdk/test/item-04/preparation-live-signal.test.ts \
  packages/sdk/test/item-04/product-function-run-lease.test.ts \
  packages/sdk/test/item-04/memory-parity.test.ts \
  packages/sdk/test/item-05/prepare-pipeline.test.ts \
  --maxWorkers=1 --fileParallelism=false

node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04 --maxWorkers=1 --fileParallelism=false
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05 --maxWorkers=1 --fileParallelism=false
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/session-core-boundary.test.ts --maxWorkers=1 --fileParallelism=false
```

Strict gate须以 NodeNext/ES2024、`--strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --skipLibCheck false`覆盖本 WO 全部 core/adapters/index/public/testing roots并 exit0；topology test内冻结同一 broad roots与 zero diagnostic。随后运行：

```bash
node scripts/check-architecture.mjs --verify-only
node scripts/generate-api-report.mjs --verify-baseline
node scripts/check-docs.mjs
git diff --check
```

API digest必须仍为`sha256:a2a97c663464f0343dad1e650ad870f7e4efc7e1103379bba618548383df6f54`。RC按以下可执行流程运行：

```bash
PROLOGUE_WO023_RC_ROOT="$(realpath "$(mktemp -d "${TMPDIR:-/tmp}/prologue-item04-023.XXXXXX")")"
PROLOGUE_WO023_RC_OUTPUT="$(node scripts/build-sdk-rc.mjs --scratch "$PROLOGUE_WO023_RC_ROOT" --build-id item-04-operation-application-core)"
PROLOGUE_WO023_RC_LOCATOR="$(node -e 'process.stdout.write(JSON.parse(process.argv[1]).rcCandidateLocatorRef)' "$PROLOGUE_WO023_RC_OUTPUT")"
node scripts/test-clean-consumer.mjs \
  --candidate-root "$PROLOGUE_WO023_RC_ROOT" \
  --candidate-build-id item-04-operation-application-core \
  --candidate-locator-ref "$PROLOGUE_WO023_RC_LOCATOR"
node -e 'const fs=require("node:fs"); const p=process.argv[1]; fs.rmSync(p,{recursive:true}); try { fs.lstatSync(p); process.exit(1); } catch (e) { if (e?.code!=="ENOENT") throw e; }' "$PROLOGUE_WO023_RC_ROOT"
unset PROLOGUE_WO023_RC_ROOT PROLOGUE_WO023_RC_OUTPUT PROLOGUE_WO023_RC_LOCATOR
```

Builder JSON必须`status="verified"`；clean consumer保持21个public specifier resolution/declaration与implemented/unavailable投影不变，内部consumer scratch与external root清理后都验证`ENOENT`。该 smoke只证明安装/声明兼容，不证明 production ModelCall/Host ledger已经组合。

Definition of Done：focused、ITEM-04 full、ITEM-05 full、topology、strict zero、architecture/API/docs/diff、RC与clean consumer通过；136 direct tests与五个external source consumer同刀换向；11旧source/specifier、所有本刀reverse/deep-import边、重复owner与SCC为0；fresh A级 review Blocker/P1=`0/0`。

## 8. 失败与恢复

若实现需要改变 factory/Port runtime shape、state/fact/wire/digest/lease/CAS/Clock/recovery/error、021/022行为、production composition/package/native、fixture expected，或需要把 Host/Storage/raw transaction/Model repository带入core，立即提交精确 blocker并停止。不得用 shim、dual path、scanner exemption、第二owner或 unsafe cast恢复绿色。

## 9. 开工顺序

开工顺序：冻结11旧source、136 tests、codec/API/strict13/topology50基线；先合并 pure preparation Domain并建立 semantic Ports；迁 Operation service且合并cancel/live/run微实现；拆 Atomic adapter并让operation-use/Memory复用唯一codec；更新public/testing/全部direct tests和explicit index；删除旧source；最后分层验收、fresh review、状态同步与精确local checkpoint。

## 10. 验收记录

2026-08-25 已完成实现并验收。Operation preparation pure Domain、Application与repository/effects/resource-use semantic Ports已进入Session module-local core；AtomicStore/LeaseStore、canonical codec、durable relation与Host/Storage error mapping归唯一`atomic-operation-repository` adapter，operation-resource-use adapter与Memory testing只复用该codec和同generation raw transaction。Cancel projector、live signal registry与run lease registry已内聚到Operation service，其中registry/factory保持source-private且未进入core index/public。

11条旧flat source物理删除无shim，五个external source consumer与exact 136个direct tests（ITEM-04 36 + ITEM-05 100）完成同刀换向；topology以literal expected集合对独立resolved-import扫描做完整排序比对，不能用成员置换维持数量。六份preparation Domain保留原closed validation/freeze/copy/error行为，stage fact只剩Domain canonical union且repository复用alias。Strict原exact13通过真实branch narrowing、exact-optional spread与union-safe copy清零，没有unsafe cast、ignore或Port widening。

Focused `11 files / 1038 tests`、ITEM-04 full `102 files / 2613 tests`、ITEM-05 full `167 files / 903 tests`、topology `51/51`与broad strict zero、architecture=`ARCHITECTURE_VALID`、docs/diff通过。API baseline/candidate digest均为`sha256:a2a97c663464f0343dad1e650ad870f7e4efc7e1103379bba618548383df6f54`。RC builder=`verified`；clean-installed consumer 21个public specifier resolution/declaration与implemented/unavailable投影通过，consumer与candidate scratch均清理并验证不存在。macOS scratch path先canonicalize为`realpath(mktemp)`，从而满足clean-consumer identity fail-closed Contract。

Fresh A级implementation review独立复跑topology/strict与六份敏感行为测试，确认state/fact/wire/digest/Clock/lease/CAS/FIFO/response-loss/recovery/error及021/022行为未漂移；唯一P1（consumer gate只冻数量）已改为literal 36+100 membership并定点复核关闭，最终Blocker/P1/P2=`0/0/0`。

本刀只使Operation internal Domain/Application/semantic Ports/Atomic adapters达到功能可用；production composition仍为0，native/public/runtime maturity未升级。R-D下一刀为ModelCall typed production composition。
