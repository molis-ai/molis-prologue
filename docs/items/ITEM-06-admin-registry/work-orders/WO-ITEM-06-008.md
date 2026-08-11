# WO-ITEM-06-008 技术任务书

> 这是本 Work Order 的唯一设计入口。14 领域 matrix 的拓扑、聚合算法、evidence 资格、N/A 与验收边界已在本页写清；但 production result source Contract 尚未全部 accepted，当前不得写目标文件。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-06` / `ACT-ITEM-06-008` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M2` |

## 当前结论与精确 blockers

**不可开始开发，也不可创建“先填 pending 行”的 manifest。** matrix 只接受完整、当次重跑得到的 production-adapter result；scripted self-test、手填 digest、Memory-only Host claim 或缺行的 partial aggregate 都不是可提交证据。

| ID | 当前缺口 | 为什么阻塞 | 最小 source 修订 |
|---|---|---|---|
| `BLOCK-01` | `WO-ITEM-06-007` 仍为 `incomplete/blocked`；accepted `AdminConformanceAdapter` 尚无 CTR-ITEM-06-005 typed frozen-use driver | 十个 scenario 中 `frozen-resolution` 无可编译的 production input/output；任何当前 result 都只能跳过它或用 untyped/scripted 替代 | 先关闭 WO-005 的 source blockers，把 required typed frozen-use driver加入 `CTR-ITEM-06-007` adapter；WO-007 改为 `ready`、实现并通过 `VAL-ITEM-06-014/015` |
| `BLOCK-02` | 下表 13 个领域 Item 都尚未给 registration/conformance factory 分配 accepted Action/WO 和 exact named export | ACT-008 不拥有这些文件，不能自行创建 domain adapter；也不能通过动态 export 枚举或 cast 猜 factory | 每个领域 owner 在自己的 Plan/WO 接受下表 exact module、named export与production factory责任；对应 exact CTR 完成后产出可静态导入的 factory |
| `BLOCK-03` | ITEM-29 `CTR-ITEM-29-011` 与 ITEM-31 `CTR-ITEM-31-006` 只说明 composition/capability parity，尚未明写“不是 Admin definition registration” | 仅凭“当前没有文件”不能成为稳定 N/A source truth；未来新增文件会让 negative assertion失去依据 | ITEM-29/31 各自在 owner Contract 增加一句：target 是 composition/Host capability，不注册 Admin definition，并冻结下表 forbidden kind/path；不改变其领域 state owner |

`BLOCK-01～03` 未全部 accepted 前，本页保持 `incomplete/blocked`。关闭 blocker 时只核对本页表格与 actual source：完全一致即可把设计改为 `ready`；若 named export、N/A kind/path或 `AdminConformanceResult` shape 漂移，只同步相关表格/schema，不增加第二 aggregator、domain writer或 artifact 目录。

设计 blocker关闭后，执行的真实顺序仍是：`WO-ITEM-06-007` 完成 → 14 个 domain production factories 及其 exact CTR 完成 → ITEM-29/31 N/A Contract accepted → 本 WO。WO-009/010不是前置。WO-004/005要求的真实 reference/frozen/dispatch transaction evidence仍由其 source owner证明；本 matrix不会把七项 excluded Host claims改成pass。

## 1. 功能与目标

交付一个 test-only、fail-closed 的 Admin domain conformance 聚合门：

- 固定检查 13 个 owner Item 的 14 个 resource kinds，顺序、owner、exact prerequisite CTR、registration module、factory export、delete capability/policy全部唯一；
- 在同一次 focused test 中静态取得每个 domain-owned production factory，用 kind-specific fixed root seed调用 accepted `runAdminConformanceKit`；
- 只接受 `evidenceKind="production_adapter"`、`domainMatrixEligible=true` 的完整十-scenario result，并与 checked-in manifest 的 descriptor/result/source pins逐字段一致；
- 对 ITEM-29 delivery target 与 ITEM-31 UI-control target执行 2 个 explicit N/A negative assertions，不为了凑矩阵创建 registration/writer；
- 把 fixture topology、source/contract pins、14 个 production result和2个N/A assertion聚合为 deterministic row/aggregate digest；
- 任一缺失、重复、unexpected、source/version drift、partial failure、scripted spoof、Host exclusion drift或N/A误注册都让整个matrix失败，不发布partial pass。

用户与维护者得到的结果是：CI能区分“14个现有领域application adapter通过typed observable parity”与“scripted runner自测/Host-only安全证明”；ITEM-30只能读取这份完整machine matrix，不能借它获得registry write权。

## 2. 必要背景与系统边界

### 2.1 Exact registration topology

下表固定ACT-008只消费的domain source。`Required factory export` 是 future domain-owned internal export，不是 `@prologue/sdk` public API；source owner必须返回 `AdminConformanceProductionAdapterFactory`，ACT-008不能包装scripted factory或替domain创建adapter。

| 顺序 | Kind | Owner / exact prerequisite CTR | Registration module / required factory export | Delete capability / policy |
|---:|---|---|---|---|
| 1 | `model` | ITEM-03 / `CTR-ITEM-03-003` | `packages/sdk/src/model/admin-registration.ts` / `modelAdminConformanceFactory` | `enabled` / `preserve_frozen_snapshot` |
| 2 | `credential` | ITEM-03 / `CTR-ITEM-03-002` | `packages/sdk/src/model/admin-registration.ts` / `credentialAdminConformanceFactory` | `enabled` / `revoke_on_next_use` |
| 3 | `permission-rule` | ITEM-12 / `CTR-ITEM-12-001`、`CTR-ITEM-12-006` | `packages/sdk/src/policy/admin-registration.ts` / `permissionRuleAdminConformanceFactory` | `enabled` / `revoke_on_next_use` |
| 4 | `tool` | ITEM-14 / `CTR-ITEM-14-001` | `packages/sdk/src/tool/admin-registration.ts` / `toolAdminConformanceFactory` | `enabled` / `revoke_on_next_use` |
| 5 | `hook` | ITEM-15 / `CTR-ITEM-15-001`、`CTR-ITEM-15-004` | `packages/sdk/src/hook/admin-registration.ts` / `hookAdminConformanceFactory` | `enabled` / `revoke_on_next_use` |
| 6 | `character` | ITEM-18 / `CTR-ITEM-18-001`、`CTR-ITEM-18-002`、`CTR-ITEM-18-006` | `packages/sdk/src/character/admin-registration.ts` / `characterAdminConformanceFactory` | `enabled` / `preserve_frozen_snapshot` |
| 7 | `memory` | ITEM-19 / `CTR-ITEM-19-001`、`CTR-ITEM-19-002`、`CTR-ITEM-19-008` | `packages/sdk/src/memory/admin-registration.ts` / `memoryAdminConformanceFactory` | `enabled` / `preserve_frozen_snapshot` |
| 8 | `skill` | ITEM-20 / `CTR-ITEM-20-001`、`CTR-ITEM-20-002`、`CTR-ITEM-20-009`、`CTR-ITEM-20-010` | `packages/sdk/src/skill/admin-registration.ts` / `skillAdminConformanceFactory` | `enabled` / `preserve_frozen_snapshot` |
| 9 | `mcp-server` | ITEM-21 / `CTR-ITEM-21-001`、`CTR-ITEM-21-002`、`CTR-ITEM-21-004`、`CTR-ITEM-21-009` | `packages/sdk/src/mcp/admin-registration.ts` / `mcpServerAdminConformanceFactory` | `enabled` / `revoke_on_next_use` |
| 10 | `plugin` | ITEM-22 / `CTR-ITEM-22-001`、`CTR-ITEM-22-002`、`CTR-ITEM-22-004`、`CTR-ITEM-22-008` | `packages/sdk/src/plugin/admin-registration.ts` / `pluginAdminConformanceFactory` | `enabled` / `revoke_on_next_use` |
| 11 | `artifact` | ITEM-23 / `CTR-ITEM-23-001`、`CTR-ITEM-23-002`、`CTR-ITEM-23-004` | `packages/sdk/src/artifact/admin-registration.ts` / `artifactAdminConformanceFactory` | `enabled` / `deny_while_referenced` |
| 12 | `app-data-collection` | ITEM-27 / `CTR-ITEM-27-001`、`CTR-ITEM-27-002`、`CTR-ITEM-27-011`、`CTR-ITEM-27-012` | `packages/sdk/src/app-data/admin-registration.ts` / `appDataCollectionAdminConformanceFactory` | `enabled` / `deny_while_referenced` |
| 13 | `data-source-driver` | ITEM-28 / `CTR-ITEM-28-001` | `packages/sdk/src/data-source/admin-registration.ts` / `dataSourceDriverAdminConformanceFactory` | `enabled` / `revoke_on_next_use` |
| 14 | `context-source-provider` | ITEM-32 / `CTR-ITEM-32-001` | `packages/sdk/src/context-source/admin-registration.ts` / `contextSourceProviderAdminConformanceFactory` | `enabled` / `revoke_on_next_use` |

每个factory descriptor自行固定definition/filter/summary schema、registrationVersion、optional attachment capability和对应passed IDs；matrix记录并重放actual exact descriptor，但不得由fixture覆盖它。十四行全部要求delete enabled；disabled只属于WO-007 synthetic self-test。

### 2.2 Exact N/A topology

| 顺序 | Target ID / owner pin | Classification | Forbidden Admin registration |
|---:|---|---|---|
| 1 | `delivery-target` / ITEM-29 `CTR-ITEM-29-011` | delivery facade/transport 是composition capability；Delivery journal/state仍由ITEM-29拥有，不是可复用Admin definition | kind `delivery-target`；path `packages/sdk/src/delivery/admin-registration.ts` |
| 2 | `ui-control-target` / ITEM-31 `CTR-ITEM-31-006` | `ui-target` 是Host capability/strategy绑定与ITEM-31 state，不是Admin definition | kind `ui-target`；path `packages/sdk/src/ui-control/admin-registration.ts` |

N/A不是“测试没实现”。accepted source pin、forbidden path不存在、14个descriptor不含forbidden kind三项必须同时成立；否则`MATRIX_NA_VIOLATION`。N/A不得生成fake `AdminConformanceResult`、空factory、disabled registration或evidence digest。

### 2.3 上下游 owner

- **ACT-007：** 唯一拥有kit、scenario/result资格与七项Host exclusions；ACT-008只调用，不复制runner或error policy。
- **13个domain Item：** 唯一拥有14个definition/codec/repository/application service/registration/factory；同一module可由ITEM-03明确导出model和credential两个factory。
- **ACT-008：** 唯一拥有fixture topology、shared matrix manifest与聚合test；所有manifest更新由一个owner串行合并。
- **ITEM-29/31：** 唯一拥有各自composition/Host capability与N/A source truth；ACT-008只做negative assertion。
- **ACT-009：** 唯一拥有repo-wide write-owner import graph；本任务不替代它。
- **消费者：** CI、ITEM-30 migration/release gate与维护者；App/runtime不读取manifest，不获得generic repository或writer。

### 2.4 明确不做

- 不创建或修改14个domain registration/factory/test、repository、reference/frozen transaction、Host adapter或N/A owner source。
- 不实现第二conformance runner、scripted adapter、Memory repository、cursor/frozen/attachment owner、factory registry或dynamic plugin discovery。
- 不从对象枚举、目录glob、package exports或命名近似项发现factory；只使用14个exact static named imports。
- 不把source digest当安全签名，不声称七项Host-only capability通过，不保存external artifact/evidence目录。
- 不把definition/patch/filter/summary、owner/runtime ID、callback、cursor、Clock、Store bytes、secret/body/path/raw cause写入fixture/manifest/error。
- 不修改public exports/API report/package/lockfile，不让ITEM-30、Admin Tool或compat直接写domain repository。

## 3. 架构位置与调用链

```text
CI / focused Vitest
→ ACT-008 load and closed-validate FX-ITEM-06-007 topology
→ closed-validate checked-in admin-domain-matrix.v1.json
→ verify exact source/CTR/version/SHA pins before each factory run
→ exact static named import from domain-owned admin-registration.ts
→ runAdminConformanceKit(production factory, fixed kind seed)
→ domain application service → existing Ports/Host/registries → typed result
→ compare descriptor/result/source pins with manifest row
→ verify ITEM-29/31 accepted N/A pins + exact forbidden path/kind absence
→ recompute 14 row digests + 2 N/A digests + one matrix digest
→ one Vitest pass/fail; no runtime/file mutation
→ CI / ITEM-30 reads checked-in complete manifest
```

| 目标文件 | 唯一职责 | 输入 → 输出 | 副作用边界 |
|---|---|---|---|
| `packages/sdk/test/fixtures/item-06/domain-matrix-v1.json` | immutable v1 topology/negative-case oracle | 14 expected registrations + 2 N/A + invalid variants → test expected facts | project-owned JSON；不含production result或可执行值 |
| `packages/sdk/test/manifests/admin-domain-matrix.v1.json` | checked-in complete evidence projection | source pins + exact descriptor + production result projection → row/aggregate digests | only ACT-008 owner edits；CI/test只读；不是runtime registry |
| `packages/sdk/test/item-06/domain-matrix.test.ts` | closed parser、exact static imports、source pin verifier、14 production runs、N/A checks、canonical digest与negative tests | fixture + manifest + domain factories + accepted runner → test pass/fail | 可读exact repo files；不得写、update、repair、seed、reset或生成artifact |

## 4. 技术逻辑

### 4.1 Test-only manifest schema

下列shape只存在于fixture/test；不加入`@prologue/sdk`或`@prologue/sdk/testing`，也不新增AdminError code：

```ts
type MatrixDigest = `sha256:${string}`;
type MatrixEvidenceScope = "typed_production_adapter_contract_and_behavior";
type MatrixDomainKind =
  | "model" | "credential" | "permission-rule" | "tool" | "hook"
  | "character" | "memory" | "skill" | "mcp-server" | "plugin"
  | "artifact" | "app-data-collection" | "data-source-driver"
  | "context-source-provider";
type MatrixDomainOwnerItem =
  | "ITEM-03" | "ITEM-12" | "ITEM-14" | "ITEM-15" | "ITEM-18"
  | "ITEM-19" | "ITEM-20" | "ITEM-21" | "ITEM-22" | "ITEM-23"
  | "ITEM-27" | "ITEM-28" | "ITEM-32";
type MatrixRegistrationModule =
  | "packages/sdk/src/model/admin-registration.ts"
  | "packages/sdk/src/policy/admin-registration.ts"
  | "packages/sdk/src/tool/admin-registration.ts"
  | "packages/sdk/src/hook/admin-registration.ts"
  | "packages/sdk/src/character/admin-registration.ts"
  | "packages/sdk/src/memory/admin-registration.ts"
  | "packages/sdk/src/skill/admin-registration.ts"
  | "packages/sdk/src/mcp/admin-registration.ts"
  | "packages/sdk/src/plugin/admin-registration.ts"
  | "packages/sdk/src/artifact/admin-registration.ts"
  | "packages/sdk/src/app-data/admin-registration.ts"
  | "packages/sdk/src/data-source/admin-registration.ts"
  | "packages/sdk/src/context-source/admin-registration.ts";
type MatrixFactoryExport =
  | "modelAdminConformanceFactory" | "credentialAdminConformanceFactory"
  | "permissionRuleAdminConformanceFactory" | "toolAdminConformanceFactory"
  | "hookAdminConformanceFactory" | "characterAdminConformanceFactory"
  | "memoryAdminConformanceFactory" | "skillAdminConformanceFactory"
  | "mcpServerAdminConformanceFactory" | "pluginAdminConformanceFactory"
  | "artifactAdminConformanceFactory" | "appDataCollectionAdminConformanceFactory"
  | "dataSourceDriverAdminConformanceFactory"
  | "contextSourceProviderAdminConformanceFactory";

interface MatrixSourcePinV1 {
  readonly sourceId: string;          // exact CTR/BEH ID；registration source使用REG-<kind>
  readonly sourcePath: string;        // repo-relative exact path，禁止absolute/.. /glob
  readonly declaredVersion: string;   // source页首声明；registration为descriptor registrationVersion十进制
  readonly sourceSha256: MatrixDigest;
}

interface MatrixRegistrationDescriptorV1 {
  readonly suiteVersion: "1";
  readonly evidenceScope: "typed_adapter_contract_and_behavior";
  readonly kind: MatrixDomainKind;
  readonly definitionSchemaVersion: string;
  readonly filterSchemaVersion: string;
  readonly summarySchemaVersion: string;
  readonly registrationVersion: number;
  readonly capabilities: readonly AdminConformanceCapability[];
  readonly deleteCapability: AdminDeleteCapability;
  readonly deletePolicy: DeletePolicy;
  readonly stableSortFields: readonly ["id", "revision"];
  readonly excludedHostClaims: AdminConformanceExcludedHostClaims;
}

interface MatrixProductionResultV1 {
  readonly suiteVersion: "1";
  readonly kind: MatrixDomainKind;
  readonly seed: string;
  readonly evidenceKind: "production_adapter";
  readonly domainMatrixEligible: true;
  readonly scenarioDigests: AdminConformanceResult["scenarioDigests"];
  readonly passedContractIds: readonly string[];
  readonly passedBehaviorIds: readonly string[];
  readonly excludedHostClaims: AdminConformanceExcludedHostClaims;
  readonly evidenceDigest: MatrixDigest;
}

interface MatrixRegistrationRowV1 {
  readonly kind: MatrixDomainKind;
  readonly ownerItem: MatrixDomainOwnerItem;
  readonly registrationModule: MatrixRegistrationModule;
  readonly factoryExport: MatrixFactoryExport;
  readonly rootSeed: string;
  readonly sourcePins: readonly MatrixSourcePinV1[];
  readonly descriptor: MatrixRegistrationDescriptorV1;
  readonly result: MatrixProductionResultV1;
  readonly rowDigest: MatrixDigest;
}

interface MatrixNonRegistrationRowV1 {
  readonly targetId: "delivery-target" | "ui-control-target";
  readonly ownerItem: "ITEM-29" | "ITEM-31";
  readonly classification: "composition_or_host_capability";
  readonly forbiddenResourceKind: "delivery-target" | "ui-target";
  readonly forbiddenRegistrationPath:
    | "packages/sdk/src/delivery/admin-registration.ts"
    | "packages/sdk/src/ui-control/admin-registration.ts";
  readonly sourcePins: readonly MatrixSourcePinV1[];
  readonly assertionDigest: MatrixDigest;
}

interface AdminDomainMatrixManifestV1 {
  readonly schemaVersion: 1;
  readonly suiteVersion: "1";
  readonly evidenceScope: MatrixEvidenceScope;
  readonly fixtureId: "FX-ITEM-06-007";
  readonly fixtureSha256: MatrixDigest;
  readonly suitePins: readonly MatrixSourcePinV1[];
  readonly registrations: readonly MatrixRegistrationRowV1[];
  readonly nonRegistrations: readonly MatrixNonRegistrationRowV1[];
  readonly matrixDigest: MatrixDigest;
}
```

所有object必须plain/closed，字段恰好如上；array顺序固定，strings/digest/token使用accepted safe ASCII/lowercase SHA规则，numbers必须safe integer。parser创建detached/deep-frozen copy；JSON的extra/missing/wrong type和test构造的accessor/proxy/inherited shape都fail closed。manifest不能含`status/pending/skipped/mockResult/rawError/hostClaimsPassed`字段。

### 4.2 Exact source pin规则

1. `suitePins`顺序固定为`CTR-ITEM-06-007`、`BEH-ITEM-06-012`；分别只从本Item exact `contract.md`/`behavior.md`解析。
2. 每个registration row的CTR pins按第2.1节顺序逐ID记录；即使多个ID来自同一文件，也必须逐ID保留相同path/version/SHA，不能折叠成range或“all CTRs”。最后追加`REG-<kind>` pin，path/registrationVersion/SHA对应exact module。
3. N/A row只pin `CTR-ITEM-29-011`或`CTR-ITEM-31-006`及其accepted contract path/version/SHA；source必须含accepted N/A声明。
4. source path只允许本页exact repo-relative path；读取时以repo root解析后复验仍在root内。不得接受absolute、`..`、symlink逃逸、glob、URL或环境变量。
5. test读取exact bytes计算SHA-256，并验证source页首declared version和source ID存在。缺ID、近似/range替代、version或digest drift在任何对应factory call前为`MATRIX_SOURCE_DRIFT`。
6. source pin是freshness proof，不是代码签名。Git/CI仍负责review；manifest不声称SHA带来Host真实性。

### 4.3 Static imports 与 fixed root seed

`domain-matrix.test.ts`必须逐项static named import第2.1节14个factory。不得使用`import(pathVariable)`、`Object.values(exports)`、default fallback、module scanning、`require`或cast把scripted factory变为production。

每个domain registration module必须是side-effect-free internal composition descriptor：module evaluation不得创建Runtime、读写Store/Clock/network/file、attach callback或运行scenario。static import发生在Vitest body前；source pin drift保证对应factory call为0，而module自身若在import时产生I/O就是domain Contract violation，不能由ACT-008用dynamic import规避。

每行root seed exact为：

```text
"prologue-admin-domain-matrix.v1:" + kind
```

它必须与fixture和manifest exact相等，并符合WO-007 seed规则。test不使用Date/random/process ID/CI run ID重写seed；失败时不得换seed重跑。相同source/descriptor/seed必须得到相同scenario/evidence digest；漂移需要source owner review，而不是自动改manifest。

### 4.4 Canonical row与matrix digest

本节digest仅是test manifest完整性/聚合identity，不替代WO-007 `evidenceDigest`。`FRAME(bytes)`为4-byte unsigned big-endian长度+exact bytes；test可使用`node:crypto`独立计算lowercaseSHA，不新增production SHA owner。

```text
pinBytes = UTF8("prologue-admin-domain-matrix-pin-v1\0")
  || FRAME(UTF8(sourceId))
  || FRAME(UTF8(sourcePath))
  || FRAME(UTF8(declaredVersion))
  || FRAME(UTF8(sourceSha256))

descriptorBytes = UTF8("prologue-admin-domain-matrix-descriptor-v1\0")
  || FRAME(each descriptor scalar in schema order)
  || FRAME(each capability in exact order)
  || FRAME("id") || FRAME("revision")
  || FRAME(each excludedHostClaim in exact order)

resultBytes = UTF8("prologue-admin-domain-matrix-result-v1\0")
  || FRAME(suiteVersion) || FRAME(kind) || FRAME(seed)
  || FRAME(evidenceKind) || FRAME("true")
  || FRAME(each scenarioId, scenarioSeed, outcomeDigest in fixed scenario order)
  || FRAME(each passedContractId in returned canonical order)
  || FRAME(each passedBehaviorId in returned canonical order)
  || FRAME(each excludedHostClaim in exact order)
  || FRAME(evidenceDigest)

rowDigest = SHA256(
  UTF8("prologue-admin-domain-matrix-row-v1\0")
  || FRAME(kind) || FRAME(ownerItem)
  || FRAME(registrationModule) || FRAME(factoryExport) || FRAME(rootSeed)
  || FRAME(pinBytes[0]) ... FRAME(pinBytes[n-1])
  || FRAME(descriptorBytes) || FRAME(resultBytes)
)

assertionDigest = SHA256(
  UTF8("prologue-admin-domain-matrix-na-v1\0")
  || FRAME(targetId) || FRAME(ownerItem)
  || FRAME("composition_or_host_capability")
  || FRAME(forbiddenResourceKind) || FRAME(forbiddenRegistrationPath)
  || FRAME(pinBytes[0]) ... FRAME(pinBytes[n-1])
)

matrixDigest = SHA256(
  UTF8("prologue-admin-domain-matrix-v1\0")
  || FRAME("1") || FRAME("1")
  || FRAME("typed_production_adapter_contract_and_behavior")
  || FRAME("FX-ITEM-06-007") || FRAME(fixtureSha256)
  || FRAME(suitePinBytes[0]) ... FRAME(suitePinBytes[n-1])
  || FRAME(rowDigest[0]) ... FRAME(rowDigest[13])
  || FRAME(assertionDigest[0]) || FRAME(assertionDigest[1])
)
```

“each scalar in schema order”必须在test中用closed tuple常量逐字段编码，不得对arbitrary object做`JSON.stringify`/property enumeration/locale sort。fixture保存literal topology，不保存可执行factory；manifest保存literal result/aggregate digest，normal test永不写回。

### 4.5 Fixed aggregation control order

1. closed-parse fixture；验证14+2 exact count、fixed order、owner/CTR/module/export/delete mapping与invalid case union。
2. closed-parse manifest；验证schema/suite/evidence scope/fixture ID与fixture exact SHA。失败时factory calls全0。
3. 验证suite pins。任一source ID/path/version/SHA drift时14 factory calls全0。
4. 对14行按fixed order逐行执行：
   1. 验证row topology、CTR pins与registration source pin；drift则该行及后续factory call0；
   2. 验证static imported value是closed production factory，`implementationKind="production_adapter"`，factory descriptor与manifest descriptor exact；scripted discriminant/cast为`MATRIX_EVIDENCE_INELIGIBLE`；
   3. 调用`runAdminConformanceKit(factory,{suiteVersion:"1",seed:rootSeed})`一次；不得调用scripted entry；
   4. 验证result的kind/seed/十scenario顺序、`evidenceKind`、eligibility、passed IDs、七项exact exclusions与manifest逐字段相等；
   5. 重算row digest。只有该行全部成功才进入local aggregate array；不写manifest或任何外部状态。
5. 验证2个N/A accepted source pins、forbidden exact path不存在、14个descriptor均不含forbidden kind，再重算assertion digest。
6. 只有14行和2个N/A全部通过后重算matrix digest并与manifest exact相等；Vitest才报告pass。任一失败不返回partial matrix、不把已通过行缓存成下一次真相。

逐行串行是为了stable call order与诊断，不是domain mutation锁。每个factory仍必须使用seed-isolated namespace；ACT-008不创建global owner/queue/repository。未来若并行化，结果仍须按fixture顺序聚合且不得共享domain state；这属于new test schema review，不在v1执行者选择范围。

### 4.6 Eligibility、Host exclusions与stable test failure

Test-only failure code闭集如下；它们不是`AdminError`、不export、不进入manifest：

```ts
type DomainMatrixFailureCode =
  | "MATRIX_FIXTURE_INVALID"
  | "MATRIX_MANIFEST_INVALID"
  | "MATRIX_SOURCE_DRIFT"
  | "MATRIX_REGISTRATION_SET_MISMATCH"
  | "MATRIX_EVIDENCE_INELIGIBLE"
  | "MATRIX_PRODUCTION_RUN_FAILED"
  | "MATRIX_EVIDENCE_MISMATCH"
  | "MATRIX_NA_VIOLATION"
  | "MATRIX_DIGEST_MISMATCH";
```

Failure message exact等于code，可另带已验证safe `kind|targetId`供test assertion；不带absolute path、definition/filter/cursor、owner、callback、raw cause/stack。被测kit的safe `AdminError`/`RuntimeHostError`仍由其owner产生；test捕获后只把该row标为`MATRIX_PRODUCTION_RUN_FAILED`，不写成production result或修改原error table。

每个accepted result必须包含Contract exact七项`excludedHostClaims`，matrix result和descriptor两处都逐项相等。它们必须被聚合digest绑定，但永远不进入`passedContractIds/passedBehaviorIds`之外的“Host passed”字段：

- `host_runtime_identity_authenticity`
- `cross_process_mutation_durability`
- `host_cursor_unforgeability_single_use_restart`
- `cross_record_reference_tombstone_atomicity`
- `multi_resource_freeze_transaction_atomicity`
- `dispatch_fence_record_guard_atomicity`
- `os_sandbox_and_secret_enforcement`

真实Host/transaction tests由ITEM-02/04/10及domain owner另行运行。scripted result固定`domainMatrixEligible=false`，即使手改JSON为true、复制production digest或强制cast也必须在runtime discriminant/source/result交叉检查中失败。

### 4.7 Version、更新、并发与恢复

- fixture v1冻结14+2 topology、order、N/A classification和negative variants；resource kind/owner/CTR/delete/N/A变化创建v2 fixture/manifest，不原地改v1 oracle。
- manifest v1在topology不变时允许由ACT-008唯一owner更新source/evidence digests；每次必须同一个diff重算相关row和matrix digest并通过完整focused test。不能只改失败row的expected digest绕过实际run。
- suite major、scenario set/order、descriptor/result/preimage变化进入contract review；旧manifest不兼容，不能best-effort跳过unknown字段。
- domain owners可并行修改各自不相交registration module；shared manifest只能由ACT-008 owner串行更新。Git merge conflict必须重跑全部14行后解决，禁止last-writer-wins拼接两个matrix digest。
- test/CI进程crash前后都没有runtime write；rerun从fixture/manifest/source重新验证。manifest patch中断会表现为JSON/source digest失败，不存在partial pass或reconciliation row。
- source更新但observable result不变仍会触发source pin drift；维护者review后重pin。digest更新不是自动approval。

## 5. Contract 映射

### CTR-ITEM-06-007

- **消费surface：** 只静态消费14个`AdminConformanceProductionAdapterFactory`与`runAdminConformanceKit`，记录完整`AdminConformanceResult` projection；不消费scripted入口、adapter内部Port或repository。
- **输入/输出：** exact production factory + fixed safe root seed → complete ten-scenario `production_adapter/domainMatrixEligible=true` result；ACT-008把它与source pins聚合成test-onlymanifest row。
- **稳定错误：** kit的`CONFORMANCE_SETUP_INVALID/CONTRACT_MISMATCH/SECURITY_CLAIM_INVALID`保持owner；matrix只产生第4.6节test failure code，不扩展SDK error catalog。
- **Mock/消费者：** scripted self-test只验证runner且matrix拒绝；14 domain-owned production factories、CI与ITEM-30消费完整manifest。Memory result不得扩大七项Host claim。
- **版本：** suite major1；result资格、scenario/exclusion/preimage变化触发matrix schema review。

### BEH-ITEM-06-012

- 14行全部使用同一个accepted kit与fixed seed规则，command/error/revision/delete/query/freeze/attachment observable parity按descriptor适用范围记录。
- 2个N/A只有negative assertion，没有fake registration/result。
- 缺失、重复、unexpected、stale或任一production run失败时aggregate为failed；没有partial pass/pending。
- seven Host claims始终excluded；matrix pass仅表示typed production adapter Contract/Behavior evidence完整。

### Domain CTR 与 N/A owner Contract

- 第2.1节每个exact CTR是该registration能够构造typed definition/filter/summary、application service与production factory的领域事实；matrix逐ID pin，不把它们伪写进WO-007 `passedContractIds`。
- ITEM-23/27的`deny_while_referenced`必须已有真实domain relation transaction owner；matrix的typed result不替代其Host evidence。
- ITEM-29 `CTR-ITEM-29-011`、ITEM-31 `CTR-ITEM-31-006`只作为N/A classification source；它们不依赖或导出Admin factory。

## 6. 行为与边界

| 类别 | 场景 | 固定结果 |
|---|---|---|
| Happy | 14 factories完整pass + 2 N/A成立 | 每行actual result/source/descriptor与manifest exact；matrix digest exact；one test pass |
| Validation | fixture/manifest extra、missing、wrong type/order/digest | 对应safe matrix failure；可前置时factory0；不修复/写回 |
| Set integrity | missing/duplicate/unexpected kind或owner/CTR/policy drift | whole matrix fail；没有pending/skip/alias |
| Eligibility | scripted/self-test/cast/ineligible result | `MATRIX_EVIDENCE_INELIGIBLE`；不能用相同digest绕过 |
| Partial failure | 第N个production run失败 | 前N-1只存在当前test memory；无manifest update/partial pass；后续factory不调用 |
| Source/version drift | contract/behavior/registration bytes或declared version变化 | row run前`MATRIX_SOURCE_DRIFT`；review后由唯一owner重pin并全量重跑 |
| N/A | delivery/UI source accepted且forbidden path/kind absent | 两个assertion digest通过；出现registration/path立即whole matrix fail |
| Host boundary | production typed result pass | 七项exact excluded并进入digest；不声称Host/OS/transaction pass |
| Concurrency | domain branches并行落registration，或两个matrix更新竞争 | domain文件不相交；manifest串行合并并全量重跑；无last-writer-wins digest |
| Cancel/crash | test停止、CI超时或process crash | source文件不被test修改；无partial output；下次从头验证 |
| Redaction | domain fixture/error含private marker | manifest/failure/log只含safe IDs/digests；无body/owner/callback/raw path/cause |

### 目标允许修改（blocker关闭后恰好三个文件）

- `packages/sdk/test/fixtures/item-06/domain-matrix-v1.json` (`create_or_modify`)
- `packages/sdk/test/manifests/admin-domain-matrix.v1.json` (`create_or_modify`)
- `packages/sdk/test/item-06/domain-matrix.test.ts` (`create_or_modify`)

### 永久禁止修改

- 第2.1节所有domain registration/application/repository/test文件；缺factory时回到domain owner，ACT-008不得补。
- `admin-conformance.ts`、`admin-fixtures.ts`、WO-001～007其他source/test/fixture、N/A owner source、ITEM-02/04/10/Host/Rust/Tauri。
- ACT-009/010 outputs、package/lockfile、API report、public/testing exports、其他Item/docs、artifact/evidence目录。
- 第二runner/factory registry/SHA production owner/AdminError、dynamic import/export enumeration、Map repository、cursor/frozen/attachment state、Date/random/environment seed、callback invocation/serialization。

## 7. 验收

### 7.1 FX-ITEM-06-007 exact schema

fixture top-level closed字段恰好`schemaVersion,suiteVersion,registrations,nonRegistrations,invalidCases`。`registrations`恰好保存第2.1节的`kind,ownerItem,prerequisiteContractIds,registrationModule,factoryExport,rootSeed,deleteCapability,deletePolicy`；`nonRegistrations`恰好保存第2.2节六个分类字段与`sourceContractId`。不保存registrationVersion、domain schema、result/evidence/source digest；这些属于actual source+manifest。

`invalidCases.variant`闭集至少包含：

```text
extra-key | accessor | inherited | proxy-throw |
missing-registration | duplicate-registration | unexpected-registration |
owner-drift | contract-set-drift | module-export-drift | delete-policy-drift |
suite-version-drift | source-version-drift | source-digest-drift |
scenario-missing | scenario-duplicate | scenario-order-drift |
evidence-digest-drift | scripted-evidence | ineligible-evidence |
host-exclusion-missing | host-exclusion-extra | host-exclusion-order-drift |
na-missing | na-registered-kind | na-registration-path | na-source-drift |
row-digest-drift | matrix-digest-drift | private-marker
```

每个case固定`expectedCode`为第4.6节闭集、`expectedFactoryCalls`为`0..14`。JSON不能表示accessor/proxy/inherited/scripted factory时，test只按closed variant构造adversarial value，不自选近似场景。fixture为hand-authored project-owned；无产品entity、owner credential、callback、secret、path正文或真实Host token。v1发布后topology语义不原地修改。

### 7.2 Focused cases

| Case | 触发 | 必须观察到 |
|---|---|---|
| `CASE-01 topology` | load fixture/manifest | 14+2 fixed order/count；owner/CTR/module/export/delete/N/A逐项exact；objects deep-frozen/no alias |
| `CASE-02 manifest shape` | extra/missing/accessor/proxy/unsafe path/digest | exactsetup failure；factory0；无raw input/absolute path泄漏 |
| `CASE-03 source pins` | valid pins；缺ID、近似ID、version/SHA/registration source drift | valid继续；drift在对应factory前fail；不自动更新expected |
| `CASE-04 static factories` | 14 named exports | exact kind production factory；无dynamic import/export scan/cast/default fallback |
| `CASE-05 production eligibility` | actual run；scripted result/cast/fake JSON | actual production eligible；其余`MATRIX_EVIDENCE_INELIGIBLE`且whole fail |
| `CASE-06 scenarios` | 每行result | 十scenario exact order/id/seed/outcome digest；missing/duplicate/order drift fail |
| `CASE-07 result parity` | descriptor/result/manifest compare | kind/seed/passed IDs/evidence digest exact；actual变化不被manifest遮蔽 |
| `CASE-08 delete matrix` | 14 descriptors | 全enabled，四preserve、八revoke、两deny与第2.1节exact；caller无override |
| `CASE-09 Host exclusions` | descriptor/result exclusions | 七项exact tuple且未标pass；missing/extra/reorder fail；Memory/scripted不扩大claim |
| `CASE-10 missing/duplicate/unexpected` | mutation fixture topology/manifest rows | whole fail；不接受alias、pending、skip或partial count |
| `CASE-11 partial production failure` | 第1/7/14行runner失败 | 无matrix pass或file write；后续call0；rerun从row1开始 |
| `CASE-12 N/A delivery` | accepted ITEM-29 pin + path/kind absent | assertion pass；fake result、kind/path出现立即N/A violation |
| `CASE-13 N/A UI` | accepted ITEM-31 pin + path/kind absent | assertion pass；`ui-target`不得注册Admin writer |
| `CASE-14 digests` | literal pin/row/N/A/matrix vectors | test-onlyNode crypto与本页preimage exact；任一field变化改变对应digest |
| `CASE-15 version update` | source bytes变但result同；suite/schema变 | 前者source drift并需review重pin；后者contract/schema review，不best-effort继续 |
| `CASE-16 concurrency/recovery` | 两manifest patch合并；test中断 | 冲突后全量重跑；normal test写文件0；无last-writer-wins/partial recovery |
| `CASE-17 redaction` | factory/error/fixture带private marker | manifest/failure output无marker、owner、callback、cursor/raw cause/path |
| `CASE-18 source scan` | scan test imports/writes | 恰好14 static factory imports；无domain write、scripted入口、dynamic discovery、update mode、artifact输出、Date/random |

### 7.3 目标必跑命令

全部`cwd=/Users/yijunwang/code/prologue`、expected exit`0`；仅在`BLOCK-01～03`关闭且页首变为`ready/ready`后运行。

#### VAL-ITEM-06-016（focused Vitest，timeout 300s）

```bash
corepack pnpm exec vitest run packages/sdk/test/item-06/domain-matrix.test.ts
```

#### VAL-ITEM-06-017（ES2024 / NodeNext strict exact surface，timeout 180s）

```bash
corepack pnpm exec tsc --noEmit --noEmitOnError --target ES2024 --lib ES2024 --module NodeNext --moduleResolution NodeNext --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --forceConsistentCasingInFileNames --resolveJsonModule --skipLibCheck false --types node,vitest/globals packages/sdk/test/item-06/domain-matrix.test.ts
```

当前仓库没有配置好的lint script/linter；本WO不引入lint依赖。Item聚合`VAL-ITEM-06-003`由维护者集成时另跑，不替代上述focused gates。14 factory自身的domain tests及真实Host/transaction tests仍按各owner exact命令运行，不能由这两条替代。

### Definition of Done（当前均不可勾选）

- [ ] `DOD-01` `BLOCK-01～03`全部由source owner关闭，WO-007与14 domain factory前置完成；页首变为`ready/ready`。
- [ ] `DOD-02` 恰好三个allowlist文件修改；无domain/N/A owner/package/public/artifact夹带。
- [ ] `DOD-03` fixture/manifest exact14+2 topology、source/CTR/version/SHA pins、closed schema与literal digest vectors通过。
- [ ] `DOD-04` 14个actual factory全部由static named import取得并在本次run返回production eligible完整result；无scripted/手填/partial evidence。
- [ ] `DOD-05` descriptor/result/ten scenarios/passed IDs/delete policy/evidence digest逐项exact，missing/duplicate/unexpected/stale全部fail closed。
- [ ] `DOD-06` delivery/UI-control N/A有accepted source pin与path/kind双negative assertion；无fake registration/writer。
- [ ] `DOD-07` 七项Host claim每行exact excluded；真实Host evidence仍由source owner，matrix无扩大声明。
- [ ] `DOD-08` normal test无file/runtime write，partial/crash/concurrent update/redaction/source scan通过；manifest只由ACT-008 owner串行更新。
- [ ] `DOD-09` `VAL-ITEM-06-016/017`、适用domain tests、真实Host tests与Item aggregate全部exit0，无未决问题。

## 8. 失败与恢复

- 当前blocker未关闭时零目标文件写入；尤其不能先生成scripted、pending或空digest manifest。
- fixture/manifest/source preflight失败时尽可能保持factory call0；修正对应owner source或ACT-008三个文件后从头重跑。
- production row失败可能已在seed-isolated test namespace产生domain durable fact；matrix不rollback/reset/purge。按WO-007规则修复domain adapter后显式重跑同seed验证原truth，不能换seed掩盖失败。
- test crash/cancel/timeout不写source/manifest；若人工patch中断，Git diff和closed parser会暴露partial JSON。不存在matrix reconciliation ledger。
- source/result变更必须review并重算row/aggregate；不能只编辑`evidenceDigest/rowDigest/matrixDigest`制造通过。
- 若实现需要改变factory/result Contract、kind/owner/CTR/delete/N/A mapping、digest preimage、Host exclusions、file owner或allowlist，停止并先修订Item Plan/Behavior与本页；跨Itemsource由其owner修订。
- rollback只限三个allowlist文件，不覆盖domain或用户/并行改动。

## 9. 开工顺序

1. 先关闭`BLOCK-01`：accepted frozen-use driver → WO-007 `ready` → 实现并通过`VAL-ITEM-06-014/015`。
2. 由13个domain owner接受并实现第2.1节exact module/named export/CTR；ITEM-29/31接受第2.2节N/A声明。ACT-008不代写。
3. 维护者逐项核对actual source与本页；一致才把本页设计改`ready`，全部execution前置完成才改执行`ready`。
4. 只修改三个allowlist文件：先fixture/closed parser与negative cases，再static factory runs/source pins，最后manifest literal evidence与digests。
5. 运行`VAL-ITEM-06-016/017`、14个domain/Host适用tests和Item aggregate；失败不删case、不换seed、不动态改expected、不降级Host声明。
6. 交付只报告三个文件、完整14+2结果、source pins、两条focused命令、domain/Host命令与真实未决项；维护者审查后更新状态。
