# WO-ITEM-27-008 production metadata atomic-batch adapter

> Revision 3。revision 1 fresh design review=`REJECT 0/5/1`；revision 2关闭manifest真实错误码、envelope/batch绑定、durable relation、raw error redaction、roadmap状态与unavailable direct-call六项本地缺口。实现后的write-owner Gate证明call/capture按source semantic writer匹配，不能由physical family delegation放行；revision 3只把既有`AtomicBatchStorePort.commitBatch` sink同时登记到`app-data` semantic family，并删除无效的physical delegation exact path，不改变实现或产品行为。`WO-ITEM-02-044` 已以 checkpoint `02cef203` 交付 generic batch capability、hidden companion、SQLite one-transaction commit/ledger、terminal replay与read-only inspect；本WO只把 accepted `AppDataAtomicHeaderBatchV1` 精确适配到该 foreign owner。它不新增 `app-data@1`，不关闭 public Operation/event/recovery，也不改27-005 application Port。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior / Fixture | `ITEM-27` / `ACT-ITEM-27-008` production metadata-batch adapter slice / `CTR-ITEM-27-005` production-adapter amendment / `BEH-ITEM-27-007` production-adapter amendment / `FX-ITEM-27-037` |
| 设计修订 | `3` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 设计复核 | revision 1=`REJECT 0/5/1`；revision 2 correction=`ACCEPT 0/0/0`；revision 3 ownership first=`REJECT 0/2/0`、correction=`ACCEPT 0/0/0` |
| 实现复核 | first=`REJECT 0/1/0`；test-oracle correction=`ACCEPT 0/0/0` |
| 风险 / 完成等级 | `A` / `功能可用：source-internal production adapter`；不等于composed/public/consumer_proven |
| 直接前置 | `WO-ITEM-27-005 ready/done/accepted`、`WO-ITEM-02-044 ready/done/accepted` |
| 后继 | `WO-ITEM-27-009`唯一composition/public owner可消费本adapter；本WO不自动把009标ready |
| 迁移分类 | `适配复用 + 全新实现`：复用27-005 AppData语义与02-044 generic batch；Adeptify只作行为参考，vendor copy=`0` |

## 1. 功能与目标

让27-005已验收的metadata batch service可以注入真实Memory/Tauri AtomicStore上的generic batch companion：全部header在一个Host transaction内提交，same-key terminal replay返回原receipt，CAS conflict不产生部分写；调用结果不确定时保持`unknown → APP_DATA_RECONCILIATION_REQUIRED`，另由source-internal read-only inspection对账，绝不自动retry/repair。

用户结果只达到内部adapter可用：未来composition可以把同一`AppDataBatchServiceV1`从Memory-only commit seam接到真实Host。public `runtime.appData`、`@prologue/sdk/app-data`、OperationHandle、event与真实consumer不在本WO。

## 2. 必要背景与系统边界

27-005唯一拥有collection/schema/dataClass/CAS/fence、canonical `AppDataRecordEnvelopeV1`与旧`AppDataAtomicHeaderCommitPortV1`；02-044唯一拥有Clock attestation、generic batch fingerprint、SQLite record/ledger transaction、Host command/ACL与durable inspection。旧008 blocker所列foreign缺口已经关闭；剩余工作只是一个AppData adapter，不能再造table、ledger、Clock、Host command或第二writer。

保留：27-005 Port与service、Memory helper、errors、fixtures和控制顺序；02-044 hidden symbol、capability/command、fingerprint与receipt关系。替换：把旧文档中的“foreign producer未冻结”改为accepted事实，并冻结exact adapter。忽略：历史`app-data@1`缺口标签、single-record SecureContent与Policy applicability，它们不是本切片问题。

## 3. 架构位置与调用链

```text
future 009 composition / focused production harness
→ createHostAppDataAtomicHeaderAdapterV1({store, hostManifest})
→ adapter.commitPort → existing createAppDataBatchService
→ hidden ATOMIC_BATCH_STORE.commitBatch / inspectBatch
→ Memory or Tauri bridge → atomic_batch_v1
→ ITEM-02 SQLite atomic_records + one batch ledger
→ closed AppData receipt / inspection
```

本切片属于`app-data/adapters`，只实现AppData语义Port到ITEM-02平台primitive的调用。`RFProductionOwnership/1`的call/capture edge按source semantic writer匹配，因此既有`AtomicBatchStorePort.commitBatch` sink同时登记到`app-data` semantic family，由既有`packages/sdk/src/app-data/adapters/**` writer boundary唯一拥有；ITEM-02 `atomic-store-primitive`继续拥有同一sink的physical implementation与foreign delegate，但不为本adapter新增delegation path。除这一个sink复用登记外，不得改writer、adapterImplementation、family、root或其他boundary。

## 4. 技术逻辑

Factory deps闭集恰好`store,hostManifest`。第一步直接调用accepted `validateHostManifest`重新验证manifest；其失败只保持accepted safe `HOST_MANIFEST_INVALID | HOST_PROTOCOL_INCOMPATIBLE | HOST_COMMAND_MISSING`三码，不重写、不带raw cause。capability只由validated manifest是否含exact `storage.atomic-batch@1`与其唯一`plugin:prologue-host|atomic_batch_v1`命令决定，禁止由symbol/property existence推断。capability absent时返回`commitPort.capability="unavailable"`，不得读取hidden symbol；005正常路径在调用前返回`APP_DATA_BATCH_UNSUPPORTED`。若source-internal caller绕过capability直接调`commitAtomic`，必须不读取input并reject fresh `HOST_CAPABILITY_MISSING`；`inspectAtomic`同样不读取input而稳定返回`reconciliation`。两条direct path的symbol/codec/Clock/Host/state effect均为0。

capability present时一次捕获`store`的own non-enumerable/non-writable/non-configurable `ATOMIC_BATCH_STORE` data descriptor；companion必须frozen、own key exact为`commitBatch,inspectBatch`且两者为data functions。factory bind/capture后不再读取caller object。缺失、extra、accessor、proxy throw、explicit undefined或descriptor漂移均同步`RUNTIME_OPTIONS_INVALID`，Host/codec/Clock/state effect=0。

每次available commit/inspect都先closed snapshot `AppDataAtomicHeaderBatchV1`：root exact`owner,items`；items为dense `Array.prototype`、长度`1..100`、ID唯一；每项exact`id,expectedRevision,value,inputFingerprint,idempotencyKey`。必须先逐项验证所有用户`idempotencyKey`字节相同，再选common key；禁止只取第一项。adapter用accepted `validateAppDataRecordEnvelopeV1`取得detached frozen envelope，并额外绑定：`value.owner===batch.owner`逐字段；`value.ref.kind="app-data-record"`、`value.ref.id===item.id`、`value.ref.revision===expectedRevision+1`；全部`value.collectionRef`逐字段相同；state只允许`live|tombstone`，live必须`secureBody.presence="absent"`，tombstone的`lastLiveRef.id===item.id`且`lastLiveRef.revision===expectedRevision`；quarantined/secure/mixed一律拒绝。codec固定`app-data-record-envelope-v1@1`，kind固定`app-data-record`；adapter用accepted codec重算valueDigest，以`computeAtomicCommitFingerprint`重算并byte-equal校验每项27-005 ordinary fingerprint，最后用`hashAtomicBatchCommitIdentity`生成ordered batch fingerprint。adapter不接收或采样Clock；commit Clock只由Host companion拥有，inspect无Clock。

`commitBatch`的`committed`必须closed验证batch receipt exact keys/schema/fingerprint及item count/order；每个item receipt exact验证ref三键、`ref.kind="app-data-record"`、id、`ref.revision===revision`、`previousRevision===expectedRevision`、`revision===expectedRevision+1`、ordinary fingerprint与valueDigest，再投影旧fresh frozen `{status:"ok",items:StoreCommitReceipt[]}`。owner只由请求与Host ledger绑定，`ExactRef`没有owner字段。`revision_conflict`必须exact验证id属于prepared batch、currentRevision canonical且`currentRevision!==该item.expectedRevision`后才投影旧conflict；否则unknown。Host error只在own enumerable data `code==="IDEMPOTENCY_CONFLICT"`且无getter/proxy throw时新建fresh同码error供27-005映射，禁止透传raw cause；其余throw、malformed或不完整关系投影旧`{status:"unknown"}`，不得在commit路径自动inspect或重试。

adapter另提供source-internal `inspectAtomic(same frozen batch)`，不加入27-005 Port。它构造同一digest-only generic inspection并closed验证结果：`absent.current`必须dense、与prepared items等长同序且row exact `id,fact`；expectedRevision=0时fact exact `{kind:"absent"}`，expectedRevision>0时fact exact live、revision等于expected、codec ID/version等于AppData codec且valueDigest canonical。matching `committed`必须通过与commit相同的receipt relation；exact `{kind:"conflict"}`→`conflict`；任何长度/顺序/id/fact/receipt mismatch、tombstone、malformed、throw或unsupported→`reconciliation`。inspection不写、不采Clock、不调用commit、不repair/fallback。

## 5. Contract

### CTR-ITEM-27-005

```ts
type AppDataAtomicHeaderInspectionV1 =
  | Readonly<{ status: "not_committed" }>
  | Readonly<{ status: "committed"; items: readonly StoreCommitReceipt[] }>
  | Readonly<{ status: "conflict" }>
  | Readonly<{ status: "reconciliation" }>;

interface HostAppDataAtomicHeaderAdapterV1 {
  readonly commitPort: AppDataAtomicHeaderCommitPortV1;
  inspectAtomic(
    input: AppDataAtomicHeaderBatchV1,
  ): Promise<AppDataAtomicHeaderInspectionV1>;
}

function createHostAppDataAtomicHeaderAdapterV1(input: Readonly<{
  store: AtomicStorePort;
  hostManifest: HostCapabilityManifest;
}>): HostAppDataAtomicHeaderAdapterV1;
```

- **Surface：** 仅新source-internal adapter文件；`AppDataAtomicHeaderCommitPortV1`、core、public/package/API与Host surface不变。
- **输入 / 输出：** 上述closed batch→旧commit closed union；同batch→四态read-only inspection。返回对象、port、arrays、refs、receipts均fresh frozen closed data。
- **稳定错误：** `validateHostManifest`失败保持`HOST_MANIFEST_INVALID|HOST_PROTOCOL_INCOMPATIBLE|HOST_COMMAND_MISSING`；unavailable direct commit=`HOST_CAPABILITY_MISSING`；其余malformed factory/batch=`RUNTIME_OPTIONS_INVALID`；available commit只把safe own-code `IDEMPOTENCY_CONFLICT`重建为fresh同码，其余Host不确定性折叠为old `unknown`；27-005正常路径继续映射`APP_DATA_BATCH_UNSUPPORTED|APP_DATA_REVISION_CONFLICT|APP_DATA_RECONCILIATION_REQUIRED`。无新public error。
- **Mock / 消费方：** 27-005 service是直接语义消费者；accepted Memory/Tauri companion是foreign producer；009是唯一后继composition owner。Mock不证明SQLite/Tauri durability，因此复跑02-044 focused Rust/TS parity。
- **版本：** adapter schema=`1`。改旧Port、generic fingerprint/ledger、自动retry/repair、公开inspection或新增Host command均需新A 级Contract review。

## 6. 行为与边界

允许修改：

```text
docs/product/architecture.md                         # 仅semantic sink复用登记与无效physical delegation删除
docs/items/ITEM-01-repository-governance/roadmap.md # 仅协调者状态同步
docs/items/ITEM-27-app-data-store/{README.md,plan.md,contract.md,behavior.md}
docs/items/ITEM-27-app-data-store/work-orders/WO-ITEM-27-008.md
packages/sdk/src/app-data/adapters/atomic-batch-host-adapter.ts
packages/sdk/test/item-27/app-data-host-atomic-batch-adapter.test.ts
packages/sdk/test/item-27/fixtures/host-atomic-batch-adapter-v1.json
```

禁止修改27-005 service/Port/Memory helper、`app-data-application-module.ts`、core、Kernel/Storage/Host/Tauri/Rust/manifest/ACL、composition/public/package/API、DDL与其他Item。无SecureContent/mixed batch、lease、Operation/event/ResultResource、per-row fallback、second ledger/writer/Clock。取消/timeout没有新input；Host timeout按uncertain→old unknown，显式inspect只读。

## 7. 验收

`FX-ITEM-27-037`必须由字面行驱动，至少覆盖：validated manifest available committed两行；manifest absent的005 unsupported、direct commit `HOST_CAPABILITY_MISSING`与inspection reconciliation，且input/symbol/codec/commit/inspect=0；manifest invalid/protocol incompatible/missing command三码；hidden descriptor missing/extra/accessor；empty/sparse/101/duplicate ID、different per-item keys与malformed fingerprint在companion前拒绝；envelope owner/id/revision/collection misbinding、quarantined、live secureBody present与tombstone lastLiveRef mismatch均companion=0；same-key/same-input byte-equivalent replay；same-key/different-input idempotency conflict；CAS conflict无partial write；tainted idempotency error重建fresh safe error；commit transport/malformed/matching-expected conflict→unknown且inspect=0；inspect exact absent/committed/conflict正向，以及wrong count/order/id/pre-state fact/tombstone/receipt/reject→reconciliation；restart新adapter同key terminal replay；different-key same-CAS并发一winner一conflict；errors不含owner、metadata、path、SQL或Host raw cause。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-27/app-data-host-atomic-batch-adapter.test.ts packages/sdk/test/item-27/app-data-batch.test.ts packages/sdk/test/item-27/app-data-batch-fence.test.ts packages/sdk/test/item-27/app-data-batch-get-live.test.ts --maxWorkers=1 --fileParallelism=false
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --noEmitOnError --forceConsistentCasingInFileNames --skipLibCheck false --target ES2024 --module NodeNext --moduleResolution NodeNext --lib ES2024,DOM,DOM.Iterable --types node,vitest packages/sdk/src/app-data/adapters/atomic-batch-host-adapter.ts packages/sdk/src/app-data/adapters/app-data-batch-service.ts packages/sdk/src/app-data/core/ports/record-store-codec.ts packages/sdk/src/host/manifest.ts packages/sdk/src/kernel/store.ts packages/sdk/src/kernel/atomic-commit-fingerprint.ts packages/sdk/test/item-27/app-data-host-atomic-batch-adapter.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-02/atomic-batch.contract.test.ts packages/sdk/test/item-02/fault-host.contract.test.ts packages/sdk/test/item-02/tauri-host-adapter.contract.test.ts --maxWorkers=1 --fileParallelism=false
cargo test --locked --manifest-path crates/Cargo.toml -p prologue-storage --test atomic_batch -- --test-threads=1
cargo test --locked --manifest-path crates/Cargo.toml -p tauri-plugin-prologue-host --test item_02_atomic_batch -- --test-threads=1
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-27 --maxWorkers=1 --fileParallelism=false
node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false
node scripts/check-architecture.mjs --verify-only
node scripts/check-write-owners.mjs
node scripts/generate-api-report.mjs --verify-baseline
node scripts/check-docs.mjs
git diff --check
```

DoD：上述门通过；fresh implementation review Blocker/P1=`0/0`；diff exact allowlist；27-005 service真实消费`adapter.commitPort`；available/unavailable、commit/inspect/replay/concurrency/redaction闭合；public/API/product composition diff=0。`CTR-ITEM-27-008`的Operation/Attempt/event/public recovery handle、APP-02整体、secure/mixed batch、migration/portability、Runtime/Mock/public consumer与consumer_proven均明确未关闭。

## 8. 失败与恢复

commit结果不确定只返回old unknown，由27-005映射reconciliation；不得自动inspect、重放、repair或补偿删除。调用方显式持有同一prepared batch时才可调用source-internal inspection；`not_committed`也不自动retry。若实现需要改旧Port/service、composition/public、generic Contract、Clock或Host/Rust，立即停止并回到Contract review。

回滚只删除新adapter/test/fixture，撤销architecture semantic sink复用登记并恢复本Item状态说明；02-044 primitive、27-005 application与durable数据无需迁移。

## 9. 开工顺序

1. fresh A级design review清零Blocker/P1，由协调者把本WO与README/plan/contract/behavior/roadmap同步为`ready/ready`。
2. 只实现factory/capture、closed batch projection、commit mapping与read-only inspection。
3. 先跑focused fixture/strict，再跑ITEM-27、02-044 parity、Rust focused与governance gates。
4. fresh A级implementation review清零Blocker/P1；协调者同步`done/accepted`并创建聚焦local checkpoint。

## 10. 验收结果

2026-08-30 revision 3 已 `ready/done/accepted`，完成等级为source-internal `功能可用 / internal_implemented`。ownership correction first review发现README与roadmap两处历史状态冲突（`REJECT 0/2/0`），文案纠正后`ACCEPT 0/0/0`；implementation first review发现六个负向样本被旧fingerprint或非canonical envelope遮蔽（`REJECT 0/1/0`），test-only correction为每个样本重建canonical envelope与accepted ordinary fingerprint，并加入mutation-sensitivity oracle，correction review=`ACCEPT 0/0/0`。

最终验证：新测试`49/49`；WO focused `4 files / 76 tests`；ITEM-27 full `41 files / 507 tests`；ITEM-02 batch parity `3 files / 21 tests`；Rust Storage `10/10`、Tauri `6/6`；exact strict TypeScript与repository typecheck通过；`ARCHITECTURE_VALID`；`WRITE_OWNER_OK cases=6 sources=1032 candidates=89 edges=254 scan=clean`；API baseline digest不变；`DOCS_VALID`与`git diff --check`通过。27-005 service真实消费`adapter.commitPort`，available/unavailable、commit/inspect/replay/restart/concurrency/redaction与零自动retry/repair均闭合。

本WO没有修改005 Port/service、Kernel/Storage/Host/Tauri/Rust、composition/public/package/API或DDL。`CTR-ITEM-27-008`的Operation/Attempt/event/public recovery、secure/mixed batch、009 composition、Runtime/Mock/public consumer、clean tarball与`consumer_proven`继续未关闭。
