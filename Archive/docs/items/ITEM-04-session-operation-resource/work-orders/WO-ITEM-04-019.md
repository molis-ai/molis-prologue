# WO-ITEM-04-019 Session Application / semantic Ports / Atomic adapter inversion

> 本 WO 是 R-D Session 模块第三刀。它把已验收的 Session 应用编排与两组语义 Port 收进 module-local core，并把 AtomicStore、三套 canonical codec、持久化关系校验与 Host/Storage 错误映射归到 adapter；旧 flat Application/Ports source 同刀删除无 shim。它不改变 Session 行为、public/API、wire bytes、状态机、安全或恢复语义，也不把尚未存在的 native Session composition 伪装为可用。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-019` / `CTR-ITEM-04-115` |
| 设计修订 | `3` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收状态 | `accepted`：fresh implementation review最终Blocker/P1/P2=`0/0/0` |
| 优先级 / Milestone | `P0` / `R-D M2 mainline module-core consolidation` |
| 直接前置 | `WO-ITEM-01-024`、`WO-ITEM-04-018`、`WO-ITEM-04-002/002-A`均`done/accepted` |
| 后继 | Operation Application/repository inversion → ResultResource core → ModelCall typed composition；native Session ledger/Host composition仍受`WO-ITEM-04-011`阻塞 |
| 迁移分类 | `直接迁移 + 边界反转`；vendor copy=`0` |
| 风险等级 | `A`：持久化codec、跨行关系、CAS/response-loss恢复owner发生物理移动 |
| 完成等级 | Session internal Application/Port/Atomic adapter slice达到`功能可用`；Session module maturity不升级，不代表native/composed/public consumer_proven |

## 1. 功能与目标

当前`session/ports/session-repository.ts`同时拥有两种职责：前90余行定义Session Application真正需要的语义records/Port，后续约两千行又直接依赖Host `AtomicStorePort`、Storage fingerprint、三套codec、durable relation validator与错误映射。结果是Port反而成为adapter实现，core无法独立组装；`session/application/session-service.ts`与`session/ports/session-effects.ts`仍停在flat目录，public/testing继续deep import这些临时路径。

本刀建立真实的`core/application`、`core/ports`与`adapters`：应用编排和语义Contract进入core，Atomic实现进入adapter，所有真实production/testing consumer同刀迁移，旧三source物理删除。现有18-case fixture及codec/command oracle是行为基线，不新建fixture、不改literal expected。

## 2. 必要背景与系统边界

目标结构只包含本刀有真实代码的目录：

```text
packages/sdk/src/session/
├── core/
│   ├── application/session-service.ts
│   ├── ports/session-repository.ts
│   ├── ports/session-effects.ts
│   └── index.ts
├── adapters/atomic-session-repository.ts
└── public/...
```

`core/ports/session-repository.ts`只表达Application要读写的Session、command、create-claim语义和八个方法；不得出现`AtomicStorePort`、`CanonicalStoreCodec/Data`、`StoreCommit/StoredEnvelope`、raw lease/fence、Host/Storage error alias或codec实现。`core/ports/session-effects.ts`保持已验收三方法与unknown Host response边界。Atomic adapter是三套durable codec与Store映射的唯一owner，不拆第二codec文件。

## 3. 架构位置与调用链

```text
public/testing consumer
→ core/application/session-service.ts
→ core/domain/session-lifecycle.ts
→ core/ports/{session-repository,session-effects}.ts

testing/native composition
→ adapters/atomic-session-repository.ts
→ core/ports/session-repository.ts
→ Storage AtomicStore + Host contract
```

Core Application不得依赖adapter/public/testing/composition，也不得经`core/index.ts`形成自循环；它直达same-core Domain/Ports。Core Ports只依赖same-core Domain与Kernel稳定identity shape。Adapter可以依赖core、Kernel、Host与Storage。Public保持薄type facade；testing只负责组装core service、Atomic adapter和Memory effects。

## 4. 技术逻辑

### 4.1 Application与Effects原样迁移

`session-service.ts`函数、type、factory、输入校验、错误precedence、Clock采样/连续性、command fingerprint、idempotency、FIFO/CAS、effect dispatch、unknown与inspectRecovery顺序原样迁入。只调整相对import：Domain与语义Ports改走same-core direct source。`session-effects.ts`三方法、参数与`unknown`返回逐字段不变；不把Host receipt type、ClockPort或generic invoke引入Port。

### 4.2 Semantic repository Port

Port的named export集合保持恰好八个：`SessionCommandKind`、`SessionCommandStage`、`SessionStoredRecord`、`SessionCommandRecord`、`SessionCreateClaim`、`SessionStoredEnvelope`、`SessionCommandEnvelope`、`SessionRepository`。去Host alias使用两个不导出的structural alias，不增加第九个named export：

```ts
type SessionAcceptedClock = Readonly<{
  wallTimeMs: number;
  monotonicMs: number;
  clockFingerprint: string;
}>;

type SessionDestroyReceipt = Readonly<{
  ref: ExactRef<"secure-content">;
  keyDestroyed: true;
  cleanup: "pending" | "complete";
  idempotencyKey: string;
}>;
```

`acceptedClock`继续使用exact readonly三字段。`destroyReceipt`的runtime/wire仍是当前exact四字段；`keyDestroyed:boolean → true`是本WO明确接受的source-internal静态收窄，用来对齐已验收decoder和durable invariant，不改变accepted bytes或运行时分支。Application仍先对`unknown` Host response做exact validation，再构造该record，Domain只接收narrow destruction proof。

Port方法固定为：`getSession`、`getCommand`、`getCreateClaim`、`reserveCreateClaim`、`commitCreateClaim`、`reserveCommand`、`advanceCommand`、`commitSession`。不得借重组增加list/delete/reconcile方法、raw Store request或adapter error union。

### 4.3 Atomic adapter

原repository的codec、canonical JSON/bytes、Store key/kind、owner namespace、commit fingerprint、receipt验证、command/claim/session relation validator、Atomic error normalization与`createAtomicSessionRepository`完整迁入`adapters/atomic-session-repository.ts`。三codec ID/version、schema、wire bytes、digest、raw claim revision `0→1→2`、command/session revisions、lease-presence corruption、current/key/proposal/result relations与response-loss行为逐字节不变。

Adapter必须消费core Port type并返回`SessionRepository`，不能在adapter重定义第二套semantic record/interface。Codec decoder负责不可信durable bytes的exact validation；Application负责不可信Host effect response；Domain不读取durable bytes或Host receipt。

### 4.4 Consumer与删除边界

`session/public/session-p0-api.ts`与`session/public/session.ts`改为从core消费type；`testing/item-04-memory/session-operation.ts`从core消费Port、从adapter消费factory；`testing/session-operation-resource.ts`与现有tests同步。旧三source删除且不保留re-export shim、path alias或scanner exemption。`core/index.ts`使用explicit named export汇总Application/Ports，但core内部不得反向import该index。

Exact生产范围：

```text
packages/sdk/src/session/core/application/session-service.ts       # 新建
packages/sdk/src/session/core/ports/session-repository.ts          # 新建
packages/sdk/src/session/core/ports/session-effects.ts             # 新建
packages/sdk/src/session/adapters/atomic-session-repository.ts      # 新建
packages/sdk/src/session/core/index.ts
packages/sdk/src/session/public/session-p0-api.ts
packages/sdk/src/session/public/session.ts
packages/sdk/src/testing/item-04-memory/session-operation.ts
packages/sdk/src/testing/session-operation-resource.ts
packages/sdk/src/session/application/session-service.ts             # 删除
packages/sdk/src/session/ports/session-repository.ts                # 删除
packages/sdk/src/session/ports/session-effects.ts                   # 删除
```

Exact测试范围：

```text
packages/sdk/test/item-04/session-service.test.ts
packages/sdk/test/item-04/session-core-boundary.test.ts
packages/sdk/test/item-04/memory-parity.test.ts
packages/sdk/test/item-04/session-p0-api.test.ts
```

允许主Session修改ITEM-04 README/plan/contract/behavior、本WO与accepted后的roadmap。`session-service-v1.json`和全部其他behavior fixture只读；不改Operation/ResultResource/Event产品代码、package entrypoint/API baseline、Runtime/native Host/Rust或历史accepted WO。

## 5. Contract

### CTR-ITEM-04-115

- **Surface：** source-internal explicit Session core Application/Port exports与`adapters/atomic-session-repository.ts` factory；旧flat Application/Ports specifier删除无shim；package/public named value surface不变。
- **输入 / 输出：** Session service五方法、recovery inspection、semantic repository八方法、Effects三方法、records/envelopes与factory runtime/wire input/output逐字段不变；Port不新增named export，两个private structural alias按§4.2冻结，其中destroy receipt的`keyDestroyed` source type显式收窄为accepted literal`true`。
- **稳定错误：** `SESSION_INVALID`、`SESSION_NOT_FOUND`、`REVISION_CONFLICT`、`INVALID_TRANSITION`、`IDEMPOTENCY_CONFLICT`、`PURGE_UNCERTAIN`及既有canonical Host/Storage error映射不变，不新增adapter error mirror。
- **Mock / 消费方：** current public type facade、ITEM-04 Memory/testing composition、session-service exact fixture、memory parity与clean-installed SDK consumer；当前没有native Session ledger成功composition。
- **Owner：** Application控制顺序只在core Application；semantic records/Port只在core Ports；Atomic codec/Store/durable relation只在adapter；Host effect response validation只在Application。
- **版本：** topology revision`1`；三codec/schema/command preimage/wire/public/API/runtime capability版本不变。

## 6. 行为与边界

### BEH-ITEM-04-036

相同Runtime identity、repository/effects、fixture schedule与fault plan在重组前后必须产生逐字段相同的snapshot/receipt/error、逐字节相同的三codec输出、相同revision/digest与恢复判定。现有fixture已冻结的Clock/Host/Store调用次数、durable facts、edge-specific before/after fault结果、CAS winner、response-loss replay与unknown处理不变；本WO不新增一个此前不存在的跨Port全局ordered-trace Contract。重组后core对Host/Storage/adapter/public/testing/composition反向边为0，Port中Store/codec/lease/fence type为0，旧三source/specifier与第二semantic owner为0。

## 7. 验收

```bash
node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-04/session-service.test.ts \
  packages/sdk/test/item-04/session-core-boundary.test.ts \
  packages/sdk/test/item-04/memory-parity.test.ts \
  packages/sdk/test/item-04/session-p0-api.test.ts \
  packages/sdk/test/item-04/session-p0-partial.test.ts \
  packages/sdk/test/item-04/session-recover-p0-partial.test.ts \
  packages/sdk/test/governance/session-p0-surface.test.ts \
  packages/sdk/test/governance/architecture.test.ts \
  --maxWorkers=1 --fileParallelism=false

node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-04 --maxWorkers=1 --fileParallelism=false

node node_modules/typescript/bin/tsc --noEmit --pretty false --strict \
  --noUncheckedIndexedAccess --exactOptionalPropertyTypes \
  --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules \
  --noEmitOnError --forceConsistentCasingInFileNames --skipLibCheck false \
  --target ES2024 --module NodeNext --moduleResolution NodeNext \
  --lib ES2024,DOM,DOM.Iterable --types node,vitest \
  packages/sdk/src/session/core/domain/session-lifecycle.ts \
  packages/sdk/src/session/core/application/session-service.ts \
  packages/sdk/src/session/core/ports/session-repository.ts \
  packages/sdk/src/session/core/ports/session-effects.ts \
  packages/sdk/src/session/adapters/atomic-session-repository.ts \
  packages/sdk/src/session/core/index.ts \
  packages/sdk/src/session/public/session-p0-api.ts \
  packages/sdk/src/session/public/session.ts \
  packages/sdk/src/testing/item-04-memory/session-operation.ts \
  packages/sdk/test/item-04/session-service.test.ts \
  packages/sdk/test/item-04/session-core-boundary.test.ts \
  packages/sdk/test/item-04/session-p0-api.test.ts

node scripts/check-architecture.mjs --verify-only
node scripts/generate-api-report.mjs --verify-baseline
node scripts/check-docs.mjs
git diff --check
```

上述direct strict命令是owned-source zero-diagnostic gate。`packages/sdk/src/testing/session-operation-resource.ts`作为修改过的testing composition由focused Vitest的Type Errors=0覆盖；若把它作为direct tsc root，会递归引入本WO未修改、且由后继Operation/ResultResource切片拥有的四条foreign source。accepted predecessor与current在相同strict flags下均固定为exact 26条diagnostic：`session/application/operation-service.ts` 8、`session/application/resource-retention.ts` 10、`session/domain/preparation-stage-proposal.ts` 5、`session/ports/resource-use.ts` 3；diagnostic path/line/code multiset不增加，current owned/changed source diagnostic为0。该broad nonzero结果是冻结债务对照，不得写成全绿、不得在本WO越界修复或降低strict。

Topology/AST gate必须证明：旧三source/specifier/unresolved edge为0；Application/semantic Port/Effects/Atomic factory各一owner且explicit core exports完整；core内部不import core index；core到Host/Storage/adapter/public/testing/composition边为0；semantic Port不出现Store/codec/lease/fence/Host receipt import；repository Port named export集合exact八个，两个private alias的readonly字段/literal逐项等于§4.2；adapter不重定义semantic records；三个codec owner且codec ID各一；全部production/testing consumer走冻结方向；Session production graph多节点SCC为0。Mutant至少覆盖旧路径、core reverse edge、Port注入Atomic type、private alias字段/literal漂移、adapter第二record owner、缺失/额外export与unresolved import。

RC exact argv延续本轮module-core smoke：

```text
["node","scripts/build-sdk-rc.mjs","--scratch","<external root>","--build-id","item-04-session-app-adapter-core"]
["node","scripts/test-clean-consumer.mjs","--candidate-root","<same root>","--candidate-build-id","item-04-session-app-adapter-core","--candidate-locator-ref","<builder stdout literal>"]
```

repo cwd、timeout各180s、exit 0；builder=`verified`，21 public specifier resolution/declaration与implemented/unavailable投影不变，external root清理后`ENOENT`。该smoke证明安装/声明兼容，不证明native Session ledger已装配。

Definition of Done：focused、ITEM-04 full、owned-source strict、architecture、API、docs/diff、RC clean consumer全绿；broad testing composition的predecessor/current diagnostic multiset保持exact 26且current changed source为0；fixture bytes不变；旧三source/specifier、core reverse edge、Port Store/codec依赖与duplicate owner清零；factory/service/Port exports与18-case behavior无漂移；fresh scoped review Blocker/P1=`0/0`。

## 8. 失败与恢复

除§4.2唯一允许的两个private structural alias替换与`destroyReceipt.keyDestroyed:true` source-internal收窄外，若拆分需要改变任何public/Port方法shape、其他Session/command/claim record shape、codec bytes/ID/version、Store kind/key、digest/preimage、Clock/effect顺序、CAS/idempotency/response-loss/unknown语义、error precedence或fixture literal，立即停止并回到Contract review。不得用旧路径shim、export-star、dual codec、adapter error mirror、duck-typedStore穿透core、fixture改写或scanner exemption恢复绿色。

## 9. 开工顺序

1. 冻结旧三source exports/import graph、三codec bytes与18-case行为baseline。
2. 先提取semantic Port/Effects，再原样迁Application，保证core内只依赖Domain/Ports/Kernel。
3. 将所有Atomic/codec/durable relation实现整体迁入唯一adapter并复用core types。
4. 同刀更新public/testing/test consumer与topology gate，删除旧三source无shim。
5. 跑focused/full/strict/architecture/API/docs/diff与RC；fresh scoped review清零Blocker/P1后由主Session同步accepted状态并精确checkpoint。

## 10. 验收记录

2026-08-25 已完成实现并验收。Session service与semantic repository/effects Ports已进入module-local core；AtomicStore、三套codec、durable relation validator与Host/Storage错误映射已整体归入唯一`adapters/atomic-session-repository.ts`。旧三flat source物理删除无shim，public/testing与全部真实consumer同刀换向。Repository Port named exports exact八个，两个private structural alias逐项匹配§4.2；除`destroyReceipt.keyDestroyed:true`的accepted source-internal收窄外，service主体、runtime/wire、codec bytes/ID/version、claim `0→1→2`、Clock/CAS/effect/response-loss/unknown与error precedence均无漂移。

Focused `8 files / 1048 tests`、ITEM-04 full `101 files / 2584 tests`、topology `33/33`、owned-source strict、architecture、API、docs/diff通过。Broad testing composition在detached accepted predecessor与current均保持exact 26条foreign diagnostic（Operation 8、ResourceRetention 10、Preparation 5、ResourceUse 3），current owned/changed source diagnostic为0。RC builder=`verified`，clean-installed consumer 21个public specifier resolution/declaration与implemented/unavailable投影不变；temporary root原路径清理后`ENOENT`。Fresh A级implementation review在revision 3 strict事实纠偏后最终Blocker/P1/P2=`0/0/0`。

本刀只使Session internal Application/Port/Atomic adapter slice达到功能可用；native Session ledger/Host composition仍受`WO-ITEM-04-011`阻塞，public/runtime maturity未升级。
