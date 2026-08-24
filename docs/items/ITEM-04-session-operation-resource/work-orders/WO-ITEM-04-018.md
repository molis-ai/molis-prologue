# WO-ITEM-04-018 Session lifecycle module-local core

> 本 WO 是 R-D Session 模块第二刀。它只把已验收的 pure Session lifecycle/record/projector 与 state/persistence classification 收进 module-local core，删除三条旧 flat source 并同步真实 consumer；不迁 Session Application、repository/codec、Effects、Host/Storage adapter、public facade，也不改变任何状态、wire、安全、恢复或 Runtime 能力。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-018` / `CTR-ITEM-04-114` |
| 设计修订 | `2` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收状态 | `accepted`：fresh implementation review Blocker/P1/P2=`0/0/0` |
| 优先级 / Milestone | `P0` / `R-D M2 mainline module-core consolidation` |
| 直接前置 | `WO-ITEM-01-024`、`WO-ITEM-04-017`及`WO-ITEM-04-001/001-A/001-B/001-C/001-D/002/002-B`均`done/accepted` |
| 后继 | Session Application/Port/Atomic adapter inversion → Operation Application/repository inversion → ResultResource core → ModelCall typed composition |
| 迁移分类 | `直接迁移 + 内聚合并`；vendor copy=`0` |
| 风险等级 | `A`：canonical Session state machine与future-public-shaped source types同时移动 |
| 完成等级 | Session lifecycle internal slice达到`功能可用`；Session module maturity不升级，不代表composed/public/consumer_proven |

## 1. 功能与目标

当前`session/domain/session.ts`是Session record、create/transition/P0 projector的唯一owner；`session-state.ts`与`session-persistence.ts`又复制同一literal union，Application、repository和directory直接deep import三条flat路径。Session子图没有SCC，本刀不以“大合并”制造复杂度：生命周期原样迁入一个core owner，两个小分类器合并为classification owner并引用canonical type alias。旧三source物理删除无shim，所有真实production/test consumer同刀切换。

本刀有真实production-source consumer（Session service/repository/directory），但当前没有Runtime Session facade或native Session ledger成功composition；Memory kit仍只是testing consumer。因此目录迁移不能被宣称为产品Session已装配。

## 2. 必要背景与系统边界

```text
packages/sdk/src/session/core/
├── domain/session-lifecycle.ts
├── domain/session-classification.ts
└── index.ts                         # 追加explicit named exports
```

只创建上述两个真实Domain source并扩展既有index；不创建空目录。当前Session service/repository/directory是生产source consumer，Runtime facade/native ledger仍未装配，本刀只证明internal slice。

## 3. 架构位置与调用链

```text
Session Application / Ports
→ session/core/index.ts
→ core/domain/session-lifecycle.ts

remaining same-module flat Domain directory
→ core/domain/session-classification.ts
```

Core只依赖Kernel core/identity/hash与same-core Domain，不得依赖flat Application/Ports/Public/Testing/Composition、Host、Storage、Admin或foreign module。Application/Ports经core index消费；仍在迁移中的same-module flat Domain必须direct import`core/domain/session-classification.ts`，不得import会被架构门归类为Application的core index。不得创建空`application/ports/adapters/testing`目录。

## 4. 技术逻辑

### 4.1 Session lifecycle原样迁移

`session-lifecycle.ts`迁入原`session.ts`全部named exports与函数体。只调整Kernel相对import路径；record/command/proof、closed decode、owner检查、revision、metadata fingerprint、archive/purge edge、key destruction proof、fresh copy/freeze、error precedence和projector逐字段不变。不得趁机改用新的Session ref decoder、拆parser、改metadata默认值或接入I/O。

### 4.2 Classification合并

`session-classification.ts`合并原state/persistence classifier，并固定：

- `type SessionStateV1 = SessionState`；
- `type SessionPersistenceV1 = SessionPersistence`；
- state/persistence result、forbidden keys、descriptor/Proxy行为与`SESSION_INVALID`不变；
- 相同`isDataDescriptor`合并一份；两组`ROOT_KEYS`/`FORBIDDEN`分别改为语义名；两个`invalid`与`readClosed`分别语义重命名，函数体和校验顺序不变；不得保留第二份literal type union。

### 4.3 不变边界

- Session schema/repository codec/command preimage版本仍为`1`；
- create revision 1 active、archive双向、begin purge、ephemeral/encrypted finish purge、key proof exact revision+1、purged projector not-found不变；
- `SessionSnapshot`、state/persistence、proof与Domain result的TS shape、descriptor、freeze、alias与stable error不变；
- service/repository方法、Clock/CAS/FIFO/idempotency/response-loss/recovery、Host receipt、wire bytes全部不变；
- public/package/API/Runtime capability与Memory security/durability truth不变。

### 4.4 Exact修改范围

生产文件：

```text
packages/sdk/src/session/core/domain/session-lifecycle.ts       # 新建
packages/sdk/src/session/core/domain/session-classification.ts  # 新建
packages/sdk/src/session/core/index.ts
packages/sdk/src/session/application/session-service.ts
packages/sdk/src/session/ports/session-repository.ts
packages/sdk/src/session/domain/session-directory-entry.ts
packages/sdk/src/session/domain/session-directory-query.ts
packages/sdk/src/session/domain/session-purge-preview-digest.ts
packages/sdk/src/session/ports/session-directory-source.ts
packages/sdk/src/session/domain/session.ts                       # 删除
packages/sdk/src/session/domain/session-state.ts                 # 删除
packages/sdk/src/session/domain/session-persistence.ts           # 删除
```

测试/source locator：

```text
packages/sdk/test/item-04/session-core-boundary.test.ts
packages/sdk/test/item-04/session-domain.test.ts
packages/sdk/test/item-04/session-state.test.ts
packages/sdk/test/item-04/session-persistence.test.ts
packages/sdk/test/item-04/session-service.test.ts
packages/sdk/test/governance/architecture.test.ts
packages/sdk/test/fixtures/item-04/session-domain-source-conformance-v1.json
```

允许主Session修改current ITEM-04 README/plan/contract/behavior、本WO与accepted后的roadmap。全部behavior fixture只读；source-conformance fixture只允许把Session source/module path迁到core，不改proof case、input、expected或顺序。不改package/public/API baseline、Runtime composition、Host/Storage/Rust、Operation/ResultResource/Event产品代码或历史accepted WO。

## 5. Contract

### CTR-ITEM-04-114

- **Surface：** source-internal explicit`session/core/index.ts`追加Session lifecycle/classification named exports；不新增package value export；旧三flat source删除无shim。
- **输入 / 输出：** existing Session record、command、Domain result、snapshot与classification verdict逐字段、descriptor、freeze、revision和metadata digest不变。
- **稳定错误：** `SESSION_INVALID`、`SESSION_NOT_FOUND`、`REVISION_CONFLICT`、`INVALID_TRANSITION`、`PURGE_UNCERTAIN`不变。
- **Mock / 消费方：** existing Session service/repository/directory、Memory parity、type-only Session P0 facade与accepted literal behavior fixtures；source-conformance fixture只更新Session source path/import topology。
- **owner：** lifecycle/type owner只在`session-lifecycle.ts`；classification只用canonical aliases；repository/application/adapter owner保持原层。
- **版本：** topology revision`1`；schema/wire/public/API/runtime版本不变。

## 6. 行为与边界

### BEH-ITEM-04-035

相同Runtime identity、record、command和时间输入在重组前后必须产生逐字段相同的Domain result、record/snapshot、revision、metadata fingerprint与stable error。重组新增I/O、Clock、async、retry、state和owner均为0；旧三source/specifier、重复state/persistence literal union与core reverse edge均为0。

## 7. 验收

```bash
node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-04/session-core-boundary.test.ts \
  packages/sdk/test/item-04/session-domain.test.ts \
  packages/sdk/test/item-04/session-state.test.ts \
  packages/sdk/test/item-04/session-persistence.test.ts \
  packages/sdk/test/item-04/session-service.test.ts \
  packages/sdk/test/item-04/session-directory-entry.test.ts \
  packages/sdk/test/item-04/session-directory-query.test.ts \
  packages/sdk/test/item-04/session-purge-preview-digest.test.ts \
  packages/sdk/test/item-04/session-directory-source.test.ts \
  packages/sdk/test/item-04/session-directory-source-entry.test.ts \
  packages/sdk/test/item-04/memory-parity.test.ts \
  packages/sdk/test/item-04/session-p0-api.test.ts \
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
  packages/sdk/src/session/core/index.ts \
  packages/sdk/src/session/core/domain/session-lifecycle.ts \
  packages/sdk/src/session/core/domain/session-classification.ts \
  packages/sdk/src/session/application/session-service.ts \
  packages/sdk/src/session/ports/session-repository.ts \
  packages/sdk/src/session/domain/session-directory-entry.ts \
  packages/sdk/src/session/domain/session-directory-query.ts \
  packages/sdk/src/session/domain/session-purge-preview-digest.ts \
  packages/sdk/src/session/ports/session-directory-source.ts \
  packages/sdk/test/item-04/session-core-boundary.test.ts \
  packages/sdk/test/item-04/session-domain.test.ts \
  packages/sdk/test/item-04/session-state.test.ts \
  packages/sdk/test/item-04/session-persistence.test.ts \
  packages/sdk/test/item-04/session-service.test.ts

node scripts/check-architecture.mjs --verify-only
node scripts/generate-api-report.mjs --verify-baseline
node scripts/check-docs.mjs
git diff --check
```

`architecture.test.ts`只允许current owner path一行机械迁移，其自身既有direct strict有11条predecessor诊断，故不作为上述strict root；dedicated governance Vitest与architecture CLI必须全绿，current不得新增诊断。

Topology gate必须以TypeScript AST/module resolution证明：旧三source/specifier/unresolved edge为0；旧三source的全部23个named type/value export在lifecycle/classification与explicit core index完整保留且无额外兼容export；lifecycle/classification/core-index owner各一；core无反向边；Application/Ports走index；flat Domain只直达classification；duplicate SessionState/SessionPersistence literal type union为0；resolved Session production graph多节点SCC为0。至少覆盖旧五种import语法、缺失/额外named export、第二owner/union、core reverse edge、flat Domain→core index与unresolved mutant。`session-domain.test.ts`必须更新core source locator并断言旧三source物理不存在；service AST只改accepted Domain import/re-export specifier，方法/Port export集合不变。

RC exact argv：

```text
["node","scripts/build-sdk-rc.mjs","--scratch","<external root>","--build-id","item-04-session-lifecycle-core"]
["node","scripts/test-clean-consumer.mjs","--candidate-root","<same root>","--candidate-build-id","item-04-session-lifecycle-core","--candidate-locator-ref","<builder stdout literal>"]
```

repo cwd、timeout各180s、exit 0；builder=`verified`，21 public specifier resolution/declaration与implemented/unavailable投影不变，external root清理后`ENOENT`。该smoke证明安装/声明兼容，不证明Session Runtime facade已装配。

Definition of Done：focused、ITEM-04 full、strict、architecture、API、docs/diff、RC clean consumer全绿；behavior fixture bytes不变且source-conformance只改Session path/topology；旧三source、重复literal union与旧consumer path清零；旧23个named exports经core owner/index完整保留；fresh scoped review Blocker/P1=`0/0`。

## 8. 失败与恢复

若迁移需要改变Session type/record/command/snapshot、transition/revision、metadata digest、proof/error、service/repository/Port、wire/fixture/public/API/runtime truth，立即停止并回到Contract review。不得用旧路径shim、export-star、scanner exemption、第二type/state/parser或改behavior fixture恢复绿色。

## 9. 开工顺序

1. 记录旧三source/export/import baseline与classification重复union。
2. 迁lifecycle、合并classification并追加explicit core exports。
3. 同刀更新production/test/source-locator consumer，删除旧三source无shim。
4. 跑focused/full/strict/architecture/API/docs/diff与RC。
5. Fresh scoped review清零Blocker/P1；主Session同步accepted状态、roadmap并精确checkpoint。

## 10. 验收记录

2026-08-25 已完成实现并验收。Pure Session lifecycle/record/create/transition/projector已原样迁入`session/core/domain/session-lifecycle.ts`，仅调整Kernel相对路径；state/persistence classifier已合并到canonical-alias classification owner。旧三flat source物理删除无shim，旧23个named exports经explicit core index完整保留；Application/Ports与remaining flat Domain按冻结方向消费。

Focused `13 files / 1089 tests`、ITEM-04 full `101 files / 2577 tests`、scoped strict、architecture、API、docs/diff通过；RC builder=`verified`，clean-installed consumer 21个public specifier resolution/declaration通过且implemented/unavailable投影不变，external root清理后`ENOENT`。Fresh implementation review确认lifecycle函数体、classification descriptor/Proxy顺序、behavior fixture、schema/wire/public/API/runtime truth无漂移，最终Blocker/P1/P2=`0/0/0`。
