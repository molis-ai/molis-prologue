# WO-ITEM-04-020 Canonical Event semantic core / Journal adapter inversion

> 本 WO 是 R-D Session 模块第四刀。它把 Canonical Event Domain、Journal/Subscription Application 与两组语义 Port 收进 module-local core，把 JournalStore/LeaseStore、owner namespace、physical offset、lease/fence 与 Host/Storage 错误映射归入唯一 adapter；所有真实 consumer 同刀迁移并删除旧 flat source，无 shim。本刀只做边界反转与重复 decoder 收敛，不改变 Event public/API、wire、cursor、状态、背压、安全或恢复行为。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-020` / `CTR-ITEM-04-116` |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收状态 | `accepted`：fresh A级implementation review最终Blocker/P1/P2=`0/0/0` |
| 优先级 / Milestone | `P0` / `R-D M2 mainline module-core consolidation` |
| 直接前置 | `WO-ITEM-01-024`、`WO-ITEM-04-017`、`WO-ITEM-04-019`、`ACT-ITEM-04-005/005-A/006/010`均`done/accepted` |
| 后继 | ResultResource semantic core → Operation Application/repository inversion → ModelCall typed composition |
| 迁移分类 | `直接迁移 + 边界反转 + 重复 validator 收敛`；vendor copy=`0` |
| 风险等级 | `A`：canonical codec/cursor、Journal response-loss、lease/fence 与 backpressure owner 发生物理移动 |
| 完成等级 | Event internal Domain/Application/Port/Journal adapter slice达到`功能可用`；Event module maturity不升级，不代表native/composed/public consumer_proven |

## 1. 功能与目标

当前 Event 五个 production source 分散在 flat `domain/application/ports`。`event-journal-store.ts`名为 Port，实际同时定义 semantic Port 并直接实现 Host JournalStore/LeaseStore adapter；Domain、Journal、Subscription和Store又各自复制 ref/ID closed decoder。结果是 core 无法独立组装、Port 反向携带 Host/Storage、同一不可信输入存在多个近似 validator，Operation、Memory 与 tests 继续 deep import 临时路径。

本刀建立真实 Event core：Domain独占canonical intent/record/source、safe payload、wire codec与Event-ref closed decode；Application独占Journal/cursor/subscription控制顺序；Core Port只描述Application所需的语义能力；adapter独占物理Journal/lease实现。现有literal fixture、API类型与clean-install projection是行为基线，不改expected、不新增第二manifest或迁移台账。

## 2. 必要背景与系统边界

Event同时承接Operation/Board/Agent已持久化事实的有界投影，是M2/M3都会消费的主链基础；但它不拥有这些foreign producer状态机，也不拥有Host Journal/Lease。当前public Event仍为type-only，native Event ledger仍未闭合，本刀不能因为内部重组而提升maturity或声明已生产装配。

## 3. 架构位置与调用链

```text
packages/sdk/src/session/
├── core/
│   ├── domain/event.ts
│   ├── application/event-journal.ts
│   ├── application/event-subscription.ts
│   ├── ports/event-journal-store.ts
│   ├── ports/event-subscription-wake.ts
│   └── index.ts
└── adapters/event-journal-store.ts

public/testing/Operation consumer
→ core/application/{event-journal,event-subscription}.ts
→ core/domain/event.ts + core/ports/*

testing/native composition
→ adapters/event-journal-store.ts
→ Host JournalStore/LeaseStore + Storage semantics
```

Core不得依赖Host、Storage、adapter、public、testing或composition；Core内部直达same-core source，不经`core/index.ts`形成自循环。Adapter可以依赖core、Kernel、Host与Storage。Public仍是薄type facade；Memory仍是testing adapter，不冒充native durability。

## 4. 技术逻辑

### 4.1 Canonical Event Domain

将`session/domain/event.ts`整体迁到`core/domain/event.ts`，保留全部公开type/function、closed own-data读取、safe payload caps/freeze、source union关系、materialize、canonical record codec、digest/preimage、cursor attachment和payload byte measure。删除当前无调用的private `intentJson`；除此之外不改canonical JSON字段顺序、bytes或error verdict。

Domain新增唯一helper：

```ts
export function decodeCanonicalEventRefV1<
  K extends "event-stream" | "operation" | "attempt" | "task-board" | "agent-run",
>(input: unknown, expectedKind: K): EventValidationVerdict<ExactRef<K>>;
```

它只从`core/domain/event.ts`导出，供same-module Domain/Application/adapter direct import；不得从`core/index.ts`再导出，也不得成为package/public API。失败固定返回frozen `{ok:false,code:"EVENT_INVALID"}`，成功返回frozen `{ok:true,value:<fresh frozen exact ref>}`。它是本模块唯一Event ExactRef closed decoder；Journal、Subscription与adapter必须复用，不能各保留`copyRef/copyStreamRef`。它冻结当前accepted Event grammar：`expectedKind`必须属于上列五种，输入为plain own enumerable exact三键、kind exact、ID UTF-8 `1..256`且pattern `[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}`、revision integer `1..2147483647`。Kernel `decodeExactRefV1`当前不接受`/`，因此本次禁止用Kernel decoder替换后静默收紧行为；若未来要统一grammar，必须另做Contract/behavior变更和consumer迁移。

### 4.2 Journal 与 Subscription Application

`event-journal.ts`原样迁入core Application：intent fingerprint、filter digest、cursor codec、payload registry、per-stream FIFO、append/page read、gap与relation校验、stable Event error mapping不变。删除private重复`EventStoreBoundary`，直接消费core `EventJournalStorePort`；Runtime identity仍按既有Kernel identity Contract验证，不把Host Store type带入core。

`event-subscription.ts`原样迁入core Application：AsyncIterator contract、reader limit-1 pump、pending-next直达、Runtime/stream caps、queue item/byte caps、Abort/wake hint、overflow/cancel/error descriptor不变。Subscription消费same-core reader与wake Port；wake只是提示，读Journal才是truth，不新增timer、polling或writer callback。

### 4.3 Semantic Ports 与 adapter

`core/ports/event-journal-store.ts`只保留当前`EventJournalStorePort`的`append/read/inspect`三方法和semantic records。禁止出现`JournalStorePort`、`LeaseStorePort`、`JournalAppendReceipt`、physical offset、stream key、owner namespace、lease/fence或Host/Storage error type。

`core/ports/event-subscription-wake.ts`保留`EventJournalWakeOutcome`与`EventJournalWakePort`，只表达`advanced/cancelled`提示。

原`event-journal-store.ts`实现迁入`adapters/event-journal-store.ts`：`createEventJournalStore`、identity/owner绑定、stream key、physical offset `sequence=offset+1`、30s lease/fence、append/read/inspect、receipt exact验证、response-loss recovery与Host/Storage error normalization全部保留。Adapter返回core semantic Port，不能重定义第二套semantic interface/record，也不能把physical Journal事实泄漏回core。

### 4.4 Consumer、删除与文档事实纠偏

同刀更新Operation、Memory testing composition、public type test与Event tests的真实import；旧五source物理删除且不保留re-export、path alias、scanner exemption或兼容壳。Agent自己的`agent/domain/event.ts`不是ITEM-04 Event，不在范围内。

ITEM-04 `plan.md`当前登记不存在的`FX-ITEM-04-008 event-owner-architecture-v1.json`，且`check-architecture.mjs --fixture FX-ITEM-04-008`真实返回input invalid。本WO同步删除该伪fixture行，将`VAL-ITEM-04-006`改为真实可执行的`node scripts/check-architecture.mjs --verify-only`；历史accepted WO文字与`memory-parity-v1.json`里的同名scenario label不改。

### 4.5 Exact allowlist

Production source：

```text
packages/sdk/src/session/core/domain/event.ts                         # 新建
packages/sdk/src/session/core/application/event-journal.ts            # 新建
packages/sdk/src/session/core/application/event-subscription.ts       # 新建
packages/sdk/src/session/core/ports/event-journal-store.ts             # 新建
packages/sdk/src/session/core/ports/event-subscription-wake.ts         # 新建
packages/sdk/src/session/adapters/event-journal-store.ts               # 新建
packages/sdk/src/session/core/index.ts
packages/sdk/src/session/application/operation-service.ts
packages/sdk/src/session/ports/operation-repository.ts
packages/sdk/src/testing/item-04-memory/event.ts
packages/sdk/src/testing/session-operation-resource.ts
packages/sdk/src/session/domain/event.ts                               # 删除
packages/sdk/src/session/application/event-journal.ts                  # 删除
packages/sdk/src/session/application/event-subscription.ts             # 删除
packages/sdk/src/session/ports/event-journal-store.ts                  # 删除
packages/sdk/src/session/ports/event-subscription-wake.ts              # 删除
```

Test source：

```text
packages/sdk/test/item-04/event-journal.test.ts
packages/sdk/test/item-04/canonical-event-source-union.test.ts
packages/sdk/test/item-04/event-subscription.test.ts
packages/sdk/test/item-04/memory-parity.test.ts
packages/sdk/test/item-04/event-p0-api.test.ts
packages/sdk/test/item-04/session-core-boundary.test.ts
```

主Session可修改ITEM-04 README/plan/contract/behavior、本WO与accepted后的roadmap。四份Event/Memory fixture只读；不改ResultResource产品代码、package entrypoint/API baseline、Runtime/native Host/Rust或历史accepted WO。

Exact named export基线如下；`core/index.ts`只投影core的稳定组合surface，adapter factory和Event-ref decoder均不进入index：

| Source | Exact named exports |
|---|---|
| `core/domain/event.ts` values | `validateCanonicalEventIntent`、`measureCanonicalSafeEventPayloadBytes`、`materializeCanonicalEvent`、`encodeCanonicalEvent`、`decodeCanonicalEvent`、`attachCanonicalEventCursor`、`decodeCanonicalEventRefV1` |
| `core/domain/event.ts` types | `CanonicalEventId`、`EventCursor`、`EventDigest`、`SafeEventValue`、`CanonicalEventSourceV1`、`CanonicalEventIntentV1`、`CanonicalEventRecordV1`、`CanonicalEvent`、`EventValidationVerdict`、`CanonicalEventPayloadDescriptor`、`CanonicalEventPayloadRegistry` |
| `core/application/event-journal.ts` | value `createCanonicalEventJournal`；types `AppendCanonicalEventInput`、`CanonicalEventReceipt`、`ReadCanonicalEventsInput`、`CanonicalEventPage`、`CanonicalEventJournalWriter`、`CanonicalEventPageReader`、`CanonicalEventJournal` |
| `core/application/event-subscription.ts` values | `DEFAULT_EVENT_SUBSCRIPTION_BUFFER_LIMIT`、`MAX_EVENT_SUBSCRIPTION_BUFFER_LIMIT`、`MAX_EVENT_SUBSCRIPTION_PAYLOAD_BYTES`、`MAX_ACTIVE_EVENT_SUBSCRIPTIONS_PER_RUNTIME`、`MAX_ACTIVE_EVENT_SUBSCRIPTIONS_PER_STREAM`、`createCanonicalEventSubscriber` |
| `core/application/event-subscription.ts` types | `SubscribeCanonicalEventsInput`、`CanonicalEventSubscription`、`CanonicalEventSubscriber`、`CanonicalEventReader` |
| `core/ports/event-journal-store.ts` | type `EventJournalStorePort` only |
| `core/ports/event-subscription-wake.ts` | types `EventJournalWakeOutcome`、`EventJournalWakePort` only |
| `adapters/event-journal-store.ts` | value `createEventJournalStore` only |
| `core/index.ts` Event addition | 上述全部core values/types，唯独排除`decodeCanonicalEventRefV1`；不得使用`export *` |

## 5. Contract

### CTR-ITEM-04-116

- **Surface：** source-internal explicit Event core Domain/Application/Port exports与`adapters/event-journal-store.ts` factory；旧五flat specifier删除无shim；package/public named value surface不变。
- **输入 / 输出：** Event intent/source/record/page/receipt/subscription、semantic Store三方法与wake一方法逐字段不变；Event-ref decoder保留当前含`/`的ID grammar；wire/cursor/digest bytes不变。
- **稳定错误：** `EVENT_INVALID`、`CURSOR_INVALID`、`EVENT_GAP`、`EVENT_SEQUENCE_CONFLICT`、`RECONCILIATION_REQUIRED`及subscription/Host/Storage既有映射不变。
- **Mock / 消费方：** Operation outbox、Event P0 type facade、ITEM-04 Memory/testing composition、四份accepted fixture与clean-installed SDK consumer；当前没有native Event ledger成功composition。
- **Owner：** Domain codec/ref validator、Journal/cursor、Subscription、semantic Ports、Journal/lease adapter各一个owner。
- **版本：** topology revision`1`；schema/payload/source union/public/API/runtime capability版本不变。

## 6. 行为与边界

### BEH-ITEM-04-037

相同identity、Journal/Lease/Clock、intent/page/subscription输入、fixture schedule与fault plan在重组前后必须产生逐字段相同receipt/page/event/error/call count、逐字节相同record/cursor/fingerprint/digest，以及相同sequence/FIFO/idempotency/conflict/gap/response-loss/restart/backpressure/Abort结果。重组后旧五source/specifier、Application private Store mirror、Event内部重复ref decoder、core反向边、semantic Port中的Host/Storage/lease/fence事实和第二codec/Journal owner均为0。

## 7. 验收

```bash
node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-04/event-journal.test.ts \
  packages/sdk/test/item-04/canonical-event-source-union.test.ts \
  packages/sdk/test/item-04/event-subscription.test.ts \
  packages/sdk/test/item-04/memory-parity.test.ts \
  packages/sdk/test/item-04/event-p0-api.test.ts \
  packages/sdk/test/item-04/operation-service.test.ts \
  packages/sdk/test/item-04/session-core-boundary.test.ts \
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
  packages/sdk/src/session/core/domain/event.ts \
  packages/sdk/src/session/core/application/event-journal.ts \
  packages/sdk/src/session/core/application/event-subscription.ts \
  packages/sdk/src/session/core/ports/event-journal-store.ts \
  packages/sdk/src/session/core/ports/event-subscription-wake.ts \
  packages/sdk/src/session/adapters/event-journal-store.ts \
  packages/sdk/src/session/core/index.ts \
  packages/sdk/src/session/ports/operation-repository.ts \
  packages/sdk/src/testing/item-04-memory/event.ts \
  packages/sdk/test/item-04/event-journal.test.ts \
  packages/sdk/test/item-04/event-subscription.test.ts \
  packages/sdk/test/item-04/event-p0-api.test.ts \
  packages/sdk/test/item-04/session-core-boundary.test.ts

node scripts/check-architecture.mjs --verify-only
node scripts/generate-api-report.mjs --verify-baseline
node scripts/check-docs.mjs
git diff --check
```

Owned-source strict必须0 diagnostic。`operation-service.ts`和`testing/session-operation-resource.ts`不进入zero root；后者使用与上面相同strict flags单独执行：

```bash
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict \
  --noUncheckedIndexedAccess --exactOptionalPropertyTypes \
  --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules \
  --noEmitOnError --forceConsistentCasingInFileNames --skipLibCheck false \
  --target ES2024 --module NodeNext --moduleResolution NodeNext \
  --lib ES2024,DOM,DOM.Iterable --types node,vitest \
  packages/sdk/src/testing/session-operation-resource.ts
```

该命令accepted/current预期exit `2`且exact `{relative path, TS code}` multiset为：`operation-service.ts`=`TS2379×1 + TS2322×1 + TS2339×6`；`resource-retention.ts`=`TS2379×7 + TS2375×3`；`preparation-stage-proposal.ts`=`TS2322×5`；`resource-use.ts`=`TS7006×3`；总数26。`session-core-boundary.test.ts`必须以child process运行该exact argv，按repo-relative path+TS code解析并断言上述multiset、stderr无额外诊断、current moved/changed Event source诊断0，从而成为可重复gate；不得按line number或完整英文message绑定。该债务不在本WO越界修复或降strict。

通用`check-architecture --verify-only`只证明canonical layer/import方向，不单独证明Event owner。`session-core-boundary.test.ts`必须额外证明：旧五source/specifier/unresolved edge为0；Domain/Journal/Subscription/两个Port/adapter各一owner；§4.5逐source/index exact export集合；core内部不importindex，core到Host/Storage/adapter/public/testing/composition边为0；semantic Port无Journal/Lease/offset/key/fence/Host error；Event ref closed decoder唯一且Domain/Journal/Subscription/adapter复用，含`/` positive baseline与malformed negative mutant；codec/writer/cursor owner各一；ITEM-04以外production module不得定义/调用Event writer/codec，ITEM-24只允许reader/projection import；production graph多节点SCC为0。Mutant覆盖旧路径、foreign writer、core reverse edge、Port注入Host type、adapter第二semantic owner、重复copyRef、缺失/额外export与unresolved import。

RC执行：

```text
["node","scripts/build-sdk-rc.mjs","--scratch","<external root>","--build-id","item-04-event-semantic-core"]
["node","scripts/test-clean-consumer.mjs","--candidate-root","<same root>","--candidate-build-id","item-04-event-semantic-core","--candidate-locator-ref","<builder stdout literal>"]
```

repo cwd、timeout各180s、exit 0；builder=`verified`，21 public specifier resolution/declaration与implemented/unavailable投影不变，external root清理后`ENOENT`。该smoke证明安装/声明兼容，不证明native Event ledger已装配。

Definition of Done：focused、ITEM-04 full、owned strict、architecture、API、docs/diff、RC clean consumer全绿；broad foreign diagnostic multiset不增加且changed Event source为0；四份fixture bytes不变；旧五source/specifier、重复Event ref decoder、core reverse edge、Port Host/Storage依赖与duplicate owner清零；canonical bytes、100-case Journal、source union、backpressure与Memory parity无漂移；fresh A级scoped review Blocker/P1=`0/0`。

## 8. 失败与恢复

若迁移需要改变Event ref accepted grammar（包括`/`）、source union、intent/record/page/subscription shape、canonical JSON顺序、digest/preimage、cursor encoding、sequence/offset关系、lease TTL、FIFO/idempotency、gap/response-loss、queue cap、Abort/wake、error descriptor或fixture literal，立即停止并回到Contract review。不得用旧路径shim、dual codec/decoder、adapter error mirror、Store穿透core、fixture改写或scanner exemption恢复绿色。

## 9. 开工顺序

执行顺序：先冻结五source export/import graph、fixture bytes与focused baseline；再迁Domain与唯一Event-ref decoder；提取semantic Ports；迁Journal/Subscription；整体迁adapter；更新全部consumer并删除旧source；最后跑分层门、RC与fresh review，accepted后由主Session同步状态并精确checkpoint。

## 10. 验收记录

2026-08-25 已完成实现并验收。Canonical Event Domain、Journal/Subscription Application与两个semantic Port已进入Session module-local core；JournalStore/LeaseStore、owner namespace、physical offset、30s lease/fence、response-loss recovery与Host/Storage错误映射归入唯一adapter。旧五flat source物理删除无shim，Operation、Memory/testing与相关tests全部换向。`decodeCanonicalEventRefV1`成为模块内唯一Event-ref decoder，保留含`/`grammar并仅供same-module direct import，未进入core index；per-source/index exports与semantic Port边界逐项匹配§4.5。

Focused `8 files / 1296 tests`、ITEM-04 full `101 files / 2596 tests`、topology `45/45`、owned-source strict、architecture、API、docs/diff通过。Broad testing composition保持exact 26条既有foreign diagnostic（Operation 8、ResourceRetention 10、Preparation 5、ResourceUse 3），changed Event source diagnostic为0。RC builder=`verified`，clean-installed consumer 21个public specifier resolution/declaration与implemented/unavailable投影不变，external scratch已清理。Fresh A级implementation review独立复跑topology `45/45`与Event定点 `245/245`，最终Blocker/P1/P2=`0/0/0`。

本刀只使Event internal Domain/Application/Port/Journal adapter slice达到功能可用；native Event ledger、public/runtime composition与consumer maturity未升级。主链下一刀为ResultResource semantic core，之后才解除Operation Application/repository inversion的双前置。
