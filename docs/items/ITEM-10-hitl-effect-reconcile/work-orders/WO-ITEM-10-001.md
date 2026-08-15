# WO-ITEM-10-001 Pending / Effect pure Domain foundation

> 本Work Order已交付并验收Pending / Effect pure Domain foundation；它不证明CAS、durability、Clock、Host authority、crash recovery或executor at-most-once。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-10` / `ACT-ITEM-10-001` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | `accepted`；focused 263/263、accepted predecessor 208/208、strict TypeScript、scoped architecture、diff/no-index whitespace均通过；fresh Terra review Blocker/P1/必要P2=`0/0/0` |
| 优先级 / Milestone | `P0` / `M3` |
| Contract / Behavior | `CTR-ITEM-10-000`；`BEH-ITEM-10-001～006/008/009`的pure state slice |
| Schema / fixture | record `1` / `item-10-fixture/1` |
| 已完成直接前置 | ITEM-02 ExactRef type owner、ITEM-06 exact-ref validator、ITEM-05 CanonicalJson type owner、CTR-ITEM-12-001/CTR-004/X-01 capability/effect-class literal vocabulary、ITEM-04 Operation pure reducer均已冻结或`done/accepted` |
| 直接后继 | `WO-ITEM-10-002`；本WO accepted前不得开工 |
| 迁移分类 | `部分直接迁移（统一 reducer 本身全新实现）` |

**当前结论：已交付并验收。** exact四文件与247个唯一literal rows已落盘；accepted owners、精确七个value exports与closed行为均已复核。本任务未等待也未冒充Clock、repository、Host或public facade。

## 1. 功能与目标

交付ITEM-10唯一的同步pure状态核心：Application给出一个closed Pending/Effect record与Application-supplied fact，Domain只做结构/关系校验并返回immutable transition proposal或stable closed error；它不认证fact authority。后继可以据proposal做一次CAS/atomic commit，而不在service、Mock或consumer复制状态表。

本切片包括：schema-v1 internal records、descriptor-safe closed decode、public-shaped safe projection、Pending kind/response exact匹配、Effect全部legal/illegal edge、Pending+Effect pair proposal、ref revision规则，以及一份hand-authored literal fixture/test。

明确不做：I/O、Clock读取、CAS/lease/idempotency、repository/journal/outbox、ref或hash mint、Policy求值、PolicyReceipt issue/assert、Grant/Fence/Receipt/Denial mint、Host/executor调用、restart scanner、legacy读取migration、public/package/Mock export。Pure测试不得声称证明持久化、跨进程并发winner、crash recovery、one-shot authority或executor at-most-once。

## 2. 必要背景与系统边界

Adeptify行为可部分迁移：text/single_choice/confirmation的mode-response匹配、issued option id+value冻结、invalid零变化、旧record缺responseMode只读按confirmation；DecisionGate的allow/adjust/deny/later；CapabilityOperation的timeout/crash unknown→reconcile、自动重放0、identity/fingerprint和terminal replay。Adeptify confirmation machine id+value只属于legacy读取/compat参考；Prologue canonical CTR-001仍是`confirmed:boolean`，本WO不得把前者扩成新public/internal options Contract。

统一reducer为全新实现：Adeptify有两个HITL owner和多套effect-like ledger，没有Prologue单一Pending+Effect record、ExactRef revision、Grant/Fence分离或pair proposal。参考路径仅限`adeptify-next/client-core/ts/ai/execution-store/pending-confirmation-*`、`task-command/runtime/{pending-input-answer-resolution,confirmation-decision}.ts`、`task-command/decision-gate/*`、`capability-runtime/*`及对应tests；不复制源码、不导入运行时、不做vendor-in，legacy adapter后置WO-005。

## 3. 架构位置与调用链

```text
future public/application
→ validate/mint external facts（后置）
→ pending.ts + effect.ts closed decode / projection / pure proposal（本WO）
→ one atomic repository/CAS + outbox commit（WO-003/004）
→ Host executor / receipt / reconcile（后置）
```

### 3.1 只读accepted source

| Source | 本任务只消费 |
|---|---|
| `packages/sdk/src/kernel/identity.ts` | type-only `ExactRef<K>`；不重声明、不mint |
| `packages/sdk/src/kernel/admin/exact-ref.ts` | `validateExactRef(input, expectedKind)`；catch dependency error并映射本Domain error |
| `packages/sdk/src/kernel/contract-schema.ts` | type-only `CanonicalJson`；本任务逐字消费ITEM-05 canonical graph grammar，只做更窄resource cap下的detached copy，不拥有validator/bytes/hash |
| `packages/sdk/src/session/domain/{operation,attempt,transitions}.ts` + WO-ITEM-04-003 | accepted pure aggregate的closed decode、proposal-before-ref与“不冒充CAS/restart”边界；不得import或复制其状态机 |

Capability/effect-class只逐字使用CTR-ITEM-12-001/CTR-004/X-01 frozen literal membership；`agent/domain`不得import `policy/domain`、导出重复type或实现Policy classifier。任何accepted路径/export/signature/status漂移，或实现需要第二ref/canonical/effect-class owner，零产品写入并报告`contract_review_required`。

## 4. 技术逻辑

唯一write allowlist：

```text
packages/sdk/src/agent/domain/pending.ts
packages/sdk/src/agent/domain/effect.ts
packages/sdk/test/fixtures/item-10/state-transitions.v2.json
packages/sdk/test/item-10/p0/state-transitions.test.ts
```

- `pending.ts`：Pending record/options/response/error/result/proposal types；decoder、safe projector、Pending及Pending+Effect create/update pair reducer。它可以value-import `effect.ts`的source-internal narrow linked-edge helper，不能复制Effect state table；`effect.ts`不得反向import pending，避免Domain cycle。
- `effect.ts`：Effect record/command/proposal types；decoder、safe projector、唯一Effect reducer。
- fixture/test：literal oracle和hostile descriptor assertions；不是runtime schema或evidence artifact。

禁止barrel、package export、API Report、ITEM-04/05/06/12 source、任何application/ports/testing/mock/Host/Rust/docs/roadmap变化。若需要第五个实现文件即停止回设计。

## 5. Contract

### CTR-ITEM-10-000

- **Surface：** exact四文件internal schema-v1 Pending/Effect records、七个value functions（含只供pending.ts消费的linked-effect helper）、closed domain result/error/proposal types与literal oracle；无package/public/application/Port/Mock export。
- **输入 / 输出：** 七个函数均同步接收`unknown`；decoder/projector/reducer返回fresh recursively frozen `HitlDomainResultV1<T>`，applied proposal携带exact before ref与after record，pair edge可同时携带Pending/Effect after；无Promise、callback、I/O或partial output。
- **稳定错误：** 只允许CTR-ITEM-10-000列出的13个Pending/Effect pure-domain code；`currentRevision`仅随两个stale code存在；dependency error/raw cause/body/path/canonical input不进入error。
- **Mock / 消费方：** 本WO只用literal deterministic driver；直接消费者为WO-002/003，未来Mock必须调用同一reducers，不能复制状态表或用caseId分派。
- **版本：** record/result/command/proposal schema `1`，fixture schema `item-10-fixture/1`；kind/response、state/edge、ref revision、record optional invariant、error code/precedence、projection redaction或pair atomicity变化均需Contract review。

所有record、response、proposal、function names、stable error、state-specific optional-field invariant和edge table逐字使用`contract.md`的`CTR-ITEM-10-000`，不在本WO建第二声明。关键冻结如下：

1. `ExactRef.revision`是唯一record revision；applied时changed record恰好`+1`，id/session/operation不变，`1..2147483647`之外拒绝。Stale同id返回currentRevision，different id为not-found。
2. Pending只有open可变。text受record冻结的UTF-8上限；single_choice command只含optionId，reducer从冻结option解析selectedValue放入accepted canonical response；confirmation exact为confirmed:boolean且record无options。effect_approval必须绑定current awaiting Effect identity。
3. allow→resolved+authorized(approval)；adjust→old Pending resolved + detached CanonicalJson + non-committable adjustment intent，不产生Effect/hash；deny→resolved+denied；later→只升open Pending revision，Effect和issuance ref零写；cancel/expiry分别为cancelled+cancelled、expired+denied。普通Pending只改自身。Pending expiresAt始终是canonical UTC string并由projector逐值输出。
4. Effect reducer只允许Contract edge table。dispatching不能cancel/authorize/retry；reconciliation-required只能known terminal或`keep-reconciliation` no-change；terminal不可reopen。Reducer只消费Application-supplied policy/grant/fence/receipt/inputHash facts，不认证或mint。`commit-adjusted-prepared(inputHash)`只接收hash，支持prepared/awaiting/authorized且清旧authority；ACT-003必须经ACT-002计算hash后与adjustment intent exact compose并一次atomic commit。
5. Normal pair proposal只包含`beforePendingRef/afterPending`和可选`beforeEffectRef/afterEffect`；Pending.effectRef exact指向current Effect，Effect.approvalPendingRef固定为same Pending id的revision-1 issuance ref而非current revision。Effect发生mutation时afterPending.effectRef指向afterEffect.ref并保留issuance ref。Adjust是discriminated intent：只有beforeEffectRef，afterPending.effectRef预指向下一Effect revision，单独不可commit。prepared→awaiting另接收Application-supplied revision-1 open Pending并返回`pendingCreate + afterEffect`。Commit-ready pair必须atomic create/update或update/update；两个caller从同before算出的proposal不产生winner，后继CAS只能接收一个，loser不得silent rebase。

每个函数固定phase：closed outer descriptor preflight → nested record/command/ref bounds → accepted ref validator / local literal membership → detached recursive copy/freeze → state/response edge与relation → proposal/projection。Pending outer先decode record/command但不读boundEffect nested value；open→kind→response通过后才decode存在的boundEffect，invalid固定`EFFECT_INVALID`，随后missing/unexpected/identity mismatch固定`PENDING_EFFECT_MISMATCH`。拒绝extra/missing/symbol/inherited/accessor/class/null-prototype/sparse array、throwing/revoked Proxy；getter读取0次；dependency throw不泄漏。CanonicalJson graph grammar逐字消费ITEM-05：只接受null/boolean、finite且非`-0`并满足`abs(value)≤Number.MAX_SAFE_INTEGER`的number、无unpaired surrogate的string及closed dense arrays/plain objects；本record另施加depth≤64、nodes≤100000、累计key/string UTF-8≤1048576 bytes的更窄resource cap。这只是detached copy，不声明第二validator，不生成canonical bytes/fingerprint。

## 6. 行为与边界

- invalid/kind mismatch/stale/illegal edge返回closed error，before object不变，无partial proposal、callback或外部调用。
- reducer前后被kill都无durable fact；健康进程可用同一accepted input重算相同proposal。只有WO-004可以证明restart读取和未提交proposal不可见。
- 同一before并发调用无共享cache/alias，结果只由input决定；测试只检查共同beforeRef和确定性，不选winner。
- Pending safe projection byte-compatible输出CTR-001的optionIds和原expiresAt string，不输出selectedValue/text/adjust canonical input；Effect projection不增加CTR-004字段；其余raw target/path/secret、dependency cause或owner override同样禁止。Accepted response只在transient internal proposal。
- unknown永远保持reconciliation-required且executor replay proposal数为0；真实proof authority与terminal commit后置。

## 7. 验收

`state-transitions.v2.json` root exact为`{schemaVersion:1,fixtureId:"FX-ITEM-10-001",contractVersion:2,cases:[...]}`。每行exact含`id,operation,input,expected`；operation只允许`decode-pending|project-pending|transition-pending|decode-effect|project-effect|transition-effect`。Test按operation调用真实candidate，禁止按case id分派、用expected配置fake、scan source或用candidate output生成expected。固定case数不是DoD。

Literal rows必须覆盖：四种valid Pending shape；Pending四种state×respond/cancel/expire command family的全部legal/illegal组合，其中open再覆盖四种kind×七种response family的全部compatible/incompatible组合；single_choice unknown optionId与selectedValue解析、confirmation非boolean；effect allow/adjust/deny/later/cancel/expiry pair；Effect九种state×全部standalone/pair command family的完整applicability矩阵，literal标明applied/no-change/`EFFECT_INVALID_TRANSITION`，并覆盖terminal immutable、dispatch unknown与reconcile no-change/terminal；revision increment/stale/exhaustion、issuance/current binding mismatch、boundEffect invalid/missing/unexpected precedence、安全projection、adjustment intent non-committable与`commit-adjusted-prepared`三种legal source state。矩阵完整性来自closed enum交叉核对，不依赖固定case总数。Test-local hostile cases覆盖getter0、accessor/symbol/inherited/null-prototype/sparse、throwing/revoked Proxy、caller mutation/deep freeze/no alias。恢复代表case对同literal input重跑；并发代表case从同before计算两个proposal并确认本模块不产生winner。

### 7.1 Direct validation

`cwd=/Users/yijunwang/code/prologue`，environment至少`CI=1,NO_COLOR=1`，expected exit均`0`：

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-10/p0/state-transitions.test.ts"]
```

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--pretty","false","--noEmitOnError","--target","ES2024","--lib","ES2024,DOM","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/agent/domain/pending.ts","packages/sdk/src/agent/domain/effect.ts","packages/sdk/test/item-10/p0/state-transitions.test.ts"]
```

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-04/operation-state.test.ts","packages/sdk/test/item-05/contract-schema.test.ts","packages/sdk/test/item-06/exact-ref.test.ts","packages/sdk/test/item-12/p0/policy-domain.test.ts"]
```

```json
["node","--input-type=module","--eval","import{checkArchitecture}from'./scripts/check-architecture.mjs';const r=await checkArchitecture({mode:'production'});const q=new Set(['packages/sdk/src/agent/domain/pending.ts','packages/sdk/src/agent/domain/effect.ts']);const bad=r.findings.filter(x=>q.has(x.relativeRef));if(bad.length)throw new Error(JSON.stringify(bad));"]
```

```json
["git","diff","--check","--","packages/sdk/src/agent/domain/pending.ts","packages/sdk/src/agent/domain/effect.ts","packages/sdk/test/fixtures/item-10/state-transitions.v2.json","packages/sdk/test/item-10/p0/state-transitions.test.ts"]
```

## 8. 失败与恢复

任一input/edge失败都没有partial output或durable state；调用方可在健康进程用同一accepted input重算。任一validation失败只在四文件内修复。需要改变public/Policy/Effect state、引入I/O或第二owner、或连续补丁无法解释失败时停止并`contract_review_required`；不修改accepted upstream迎合实现。回滚范围是本WO完整四文件patch，不清理或覆盖共享dirty worktree的其他改动。

## 9. 开工顺序

1. 只读核对第3.1节accepted exports与第7.1节owner regression；漂移即停止。
2. 只领取第4节四文件，先实现Effect record/reducer，再Pending pair reducer与两个projector，最后写literal fixture/test。
3. 按第7.1节逐条验证并复核下列DoD；失败只能在allowlist内修正。
4. ready for review时提交scoped diff与命令结果；accepted后由主Session更新共享状态，本执行者不改roadmap或后继WO。

### 9.1 Definition of Done与handoff

- [x] exact四文件allowlist；无public/application/port/Mock/legacy或额外依赖。
- [x] records/decoders/projections/functions与CTR-000 exact一致；全部outputs fresh recursively frozen，hostile input non-throwing。
- [x] literal fixture真实驱动candidate，覆盖Pending kind×response与Effect state×command全部legal/illegal矩阵，以及security/recompute/concurrent-proposal边界；不以case总数、checksum或source scan自证。
- [x] 五条direct validation通过；逐条确认本WO没有durability/CAS/crash/Host/authority claim。
- [x] handoff只报告changed paths、命令结果、覆盖的edge family、迁移=`部分直接迁移`、vendor copy=`0`和精确未决项；未生成artifact/evidence/checksum/manifest。
