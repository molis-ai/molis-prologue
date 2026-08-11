# WO-ITEM-01-004 技术任务书

> 这是本 Work Order 的唯一开工入口。实现者只需读取 §2 明示的 accepted inputs 与本文件；不得从聊天、旧实现、目录结构或相邻 Work Order 猜需求。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-01` / `ACT-ITEM-01-004` |
| Revision / design anchor | `3` / `api-surface-compat-v3` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `governance` / `M1` |
| 唯一 owner | ITEM-01 repository governance |
| 前置 | `WO-ITEM-01-001/002/002-A/003` 均已 accepted |

## 1. 功能与目标

### 1.1 用户结果

SDK 维护者获得一个可重算、可比较、不可由空模块冒充的 API identity：它同时证明 current candidate 的 exact 21-entry plan、完整 emitted declaration graph、每个入口的 state/target/member count，以及每个 public symbol 的 transitive canonical signature。CI、RC builder 与 reviewer 因而能区分 additive、需要 patch review 的 additive、已声明 major breaking 和未声明 breaking。

本 Action 完成后：

1. `scripts/generate-api-report.mjs` 是 current candidate declaration graph 与 schema-2 `ApiSurfaceReport` 的唯一 producer；
2. `scripts/check-api-compat.mjs` 是 schema-2 compatibility classification 的唯一 owner；
3. `api-report/@prologue-sdk.api.md` 是严格可反解析的人读 baseline，不是 entrypoint、capability 或 Contract 真相源；
4. WO-ITEM-01-006 可消费 `entrypointPlanDigest/declarationGraphDigest/apiReportDigest`，WO-ITEM-01-009 可消费 no-write compatibility gate；
5. 任意 Runtime 可只按本页实现，不需要 package manager、artifact/evidence 目录、caller-provided scratch path 或另一个 21-entry registry。

### 1.2 本次不做

- 不改变 public Runtime API，不实现任何领域 facade，不把任何 unavailable entrypoint 激活为 implemented。
- 不构建 JavaScript RC、tarball、SBOM、BuildManifest，不 publish；这些属于 WO-ITEM-01-006 及后续 Action。
- 不读取 arbitrary declaration root、source barrel、`dist/` 或产品仓库，不扫描猜测 entrypoint/source owner。
- 不复制 21 个 specifier 到 fixture、脚本常量或第二 manifest；唯一 inventory 是 accepted `createEntrypointPlan` 的返回值。
- 不自动接受/覆盖 baseline；本 WO 仅允许执行者把初始 schema-2 current baseline 作为一次 source change 写入 allowlist。所有 CLI、测试和验证运行均 no-write。
- 不维护 dispatch、artifact、evidence、manifest 或额外结果目录；验收事实只来自代码、fixture、tracked baseline、测试与 diff。

## 2. 必要背景与系统边界

所有 SHA-256 都是 raw file bytes、lowercase hex。任一 accepted pin 漂移时停止执行并请求本 WO revision review；不得“按最新文件猜”。

### 2.1 设计与 accepted predecessor

| 路径 | SHA-256 | 角色 |
|---|---|---|
| `docs/product/requirements.md` | `01c4215e5a4de6f058185e98ad2c03b7108ee2201b4482e0234cfb8b152c70fc` | 产品范围与 requirement owner |
| `docs/product/architecture.md` | `7a334b5adb192bc016cc999b157a1a85386071e72ecf255780ac2a394d31e35d` | package/API report/依赖方向 |
| `docs/items/ITEM-01-repository-governance/plan.md` | `42579a057eb5701be7facd63b452fa8fd75449621ae2f30b9c91cf4e26b79bdd` | ACT-004 scope / dual-scratch owner / fixture owner |
| `docs/items/ITEM-01-repository-governance/contract.md` | `8ed02ec8651e513623546f3e19e61403852c4ffb1cd5fcd27747647b9ae341f3` | CTR-ITEM-01-002 schema/API/error/scratch truth |
| `docs/items/ITEM-01-repository-governance/behavior.md` | `b9b710d3ecb506dd531a54c4da237099153b1ad3dcc21d246b7aa1c4d0caa1c4` | BEH-ITEM-01-008 classification/lifecycle truth |
| `work-orders/WO-ITEM-01-001.md` | `15c163d1e3bfc334e58cf3aa9103e405952c420fffa0e0449f549858e846cd05` | accepted Node/TS/Vitest/toolchain pins |
| `work-orders/WO-ITEM-01-002.md` | `5a7583153fccaf1fad1291fb2d4d0b31cdb8bfc2337e4a2259a9b926c4531108` | accepted planner/emitter/21-entry truth |
| `work-orders/WO-ITEM-01-002-A.md` | `34c04ceba0584aaab41c45e616ff8783693f470894ea3d3bb2b37efcc6451e01` | accepted static-import source conformance |
| `work-orders/WO-ITEM-01-003.md` | `ac56d385ab8149c45ae3b44997349e8dd78233e05534dd6d97e54c859e2baad6` | accepted TS 5.9 architecture gate |

下游只读设计输入：WO-ITEM-01-006 SHA-256 `3eeb48ef224241891108efc23a4617bcfc33ab60a1536f4f7a0dab1c6ff08545`；WO-ITEM-01-009 SHA-256 `dd233d7f860cac48d78d75998a65c720c70d1601e4621ea15ed05750bb6b8680`。本任务不得编辑二者；若其旧命令或浅 schema 与本页冲突，以本页完成后另行升级下游 WO，不向本 Action 反向引入依赖。

### 2.2 Accepted production/source truth

| 路径 | SHA-256 | 固定语义 |
|---|---|---|
| `packages/sdk/test/fixtures/item-01/export-manifest.v2.json` | `2b898d6c7ecb4ce94f5415dec7a55c1fa91f2b4e21d08bd0e7891edb6653298b` | accepted manifest raw bytes |
| `packages/sdk/package.json` | `1740f9a45a21a27b426198979bbfad33d10da371d4d85fb2652fb71886de6073` | package `@prologue/sdk@1.0.0-rc.3` 与 export targets |
| `packages/sdk/src/package-info.ts` | `73fbe2beb0757e042ccf9075616c23284ad5c5cf6e33dc0f8323387c2c8442e0` | current 唯一 implemented source binding |
| `scripts/generate-entrypoints.mjs` | `d547ac0e27ac45c6c14a3245dcaf2738cb72fc8d70f67bf6466020fd1125959a` | accepted `createEntrypointPlan` / `emitEntrypoints` owner |
| `packages/sdk/test/governance/entrypoint-generation.test.ts` | `a4c03732397524dba34d41d6c0999aa2f04b2e5f9a4bb7e35cdeb0f341312e42` | accepted 18-case planner/emitter oracle；read-only |
| `packages/sdk/test/governance/architecture.test.ts` | `e8a930c8914e759d7646ec4fc5c3e4de7e4ed3f58a3f05bafca7ae2eaf960646` | accepted 21-case architecture oracle；read-only |

对这些 raw inputs 调用 accepted planner 的 current result 必须满足：

- `entries.length=21`；数组已按 JS UTF-16 code-unit 升序；
- `planDigest=sha256:1041f5ace368aa8b57dbced512fff25f28b7577ae360f8f0f64e3db2be9698e3`；
- `generationIdentityDigest=sha256:d07698cf732348e051af8b5ad3ddc67d7895d84d07d8c5ccdaace0100207ed0f`；
- `sourceBindingSetDigest=sha256:ff8f0d1a67ff2c964d664d64d2ba87d4bda8394e9d8d38530c7657a641657071`；
- current cut 只有 root implemented，另外 20 行 explicit unavailable；具体 21 行、targets、environment 与 generated paths 只能读取 planner output，不得复制到本 WO 的实现或 fixture。

### 2.3 Toolchain inputs

- `process.version` 必须 exact `v24.14.0`。
- `node_modules/typescript/package.json#version` 必须 exact `5.9.3`；API producer只允许 import此 installed compiler。
- `node_modules/vitest/package.json#version` 必须 exact `4.1.10`，bin 必须 `./vitest.mjs`。
- 不满足时停止，不运行 Corepack、pnpm、npm、npx 或 install，不修改 lock/`node_modules`。

### 2.4 Historical candidate preimage 与 accepted handoff

下表保留revision 3开工前的旧revision 2 candidate preimage。它们当时均为`changes_requested / non-accepted`，不能当expected、兼容输入、accepted predecessor或baseline acceptance evidence；这些历史bytes现已由本节后续accepted handoff supersede：

| 路径 | Historical SHA-256 | 当时 disposition |
|---|---|---|
| `scripts/generate-api-report.mjs` | `f1bddc4999348d177158e2e362d7d2004362782e8593d160f40214fa465affec` | revision 2 candidate；`changes_requested / non-accepted` |
| `scripts/check-api-compat.mjs` | `07beaf4b11899f890552593124df20189dee7c6b2a02784bdedc943e5dae88ee` | revision 2 candidate；`changes_requested / non-accepted` |
| `packages/sdk/test/fixtures/item-01/api-additive-v2.bundle.json` | `7facc42a3828b0819897f07b84f83c7eb3c4fecff635c8e1212bb8734a942649` | revision 2 candidate；`changes_requested / non-accepted` |
| `packages/sdk/test/fixtures/item-01/api-breaking-v2.bundle.json` | `c4f2c02b79353224161083ff05b617f8ae1e4bdf2a0bf887e05ead685b356b2f` | revision 2 candidate；`changes_requested / non-accepted` |
| `packages/sdk/test/governance/api-report.test.ts` | `972035eadc9f3542d46adcca9400595d2d7fefef4fe487426a6f1687cbdfcc27` | revision 2 candidate；`changes_requested / non-accepted` |
| `api-report/@prologue-sdk.api.md` | `4b83c9a2e896ff5e1d5beaefc774f7a5ae560867d68526b10499520970af5f97` | revision 2 candidate；`changes_requested / non-accepted` |

revision 3已由独立reviewer验收，以下六份raw bytes合在一起是唯一accepted handoff；任一SHA漂移都必须重新review，不能按worktree“最新文件”静默替换：

| 路径 | Accepted SHA-256 | disposition |
|---|---|---|
| `scripts/generate-api-report.mjs` | `5f84adba69fd52989d1f1407329e93460e5e38a6c51e7ea7848e3857a65b25fe` | accepted revision 3 declaration/report producer |
| `scripts/check-api-compat.mjs` | `39d5c1867c223e743f13a5963687b394eff2fa42c2ae1670c4bb28bda2d8325a` | accepted revision 3 compatibility gate |
| `packages/sdk/test/fixtures/item-01/api-additive-v2.bundle.json` | `0cd2494404fc264dd2792da424637af4df6c3dc7bff1f4aa79eacf13b6b833b8` | accepted FX-003；6 cases exact once |
| `packages/sdk/test/fixtures/item-01/api-breaking-v2.bundle.json` | `14afe0c60bf255b14e78cdf44b14118171fa941ce36524091e7dfc21530547bc` | accepted FX-004；10 cases exact once |
| `packages/sdk/test/governance/api-report.test.ts` | `1eafa0a959f9404e300c05d12b43e456cbd7905db9a77662ad31da6e2784ce17` | accepted independent 18-case oracle |
| `api-report/@prologue-sdk.api.md` | `fa1909237a27cfef3626732affa2116a65742bfcb778fc1b38b252e0e3b33ff1` | accepted schema-2 canonical baseline |

历史v1 mutation fixtures仍是read-only、不得修改/消费：`api-additive-v1.bundle.json` SHA-256 `248dccc741d51c7df8b250948b49ad7cf56aff5f628a112b83e7d0a021f34734`；`api-breaking-v1.bundle.json` SHA-256 `07b8e1a13a716a0c500eb0ea259ad19132f89c1990188da25fdda3387b24bb81`。

### 2.5 解锁裁决

`design=ready / execution=done / review=accepted`。revision 2把basename为`prologue-api-*`的同一`scratchRoot`直接传给只接受OS tmpdir直属`prologue-entrypoints-*`的accepted emitter，属于不可执行的Contract冲突；该旧revision与§2.4 historical preimage均non-accepted。revision 3关闭此冲突：ACT-004自己拥有唯一declaration producer和scratch dispatcher，每次在canonical OS tmpdir分别`mkdtemp`一棵`prologue-api-*`外层根与一棵`prologue-entrypoints-*`emitter根，只有后者按accepted API原样传入emitter。它只消费accepted planner/emitter与source binding，随后由closed TypeScript compiler host生成同一candidate declaration graph。accepted emitter与wire schema不变；§2.4 final pins及§9.4 validation现为下游唯一accepted handoff。WO-006的ACT-004 direct predecessor已满足，但仍等待ACT-005；WO-009仍等待ACT-005/006，不因本次acceptance单独转为ready。

## 3. 架构位置与调用链

```text
fixed manifest/package/source bytes
→ accepted createEntrypointPlan                         [WO-002 owner]
→ buildCurrentApiSurface signs fresh OS `prologue-api-*` + `prologue-entrypoints-*`
→ accepted emitEntrypoints(entrypoint scratch only)     [WO-002 owner]
→ exact generated-source byte set + emission receipt
→ TS 5.9.3 phase A declaration-only emit               [ACT-004 sole producer]
→ TS 5.9.3 phase B emitted-.d.ts checker
→ declaration rows + entrypoint rows + transitive member signatures
→ ApiSurfaceReport/2 + strict Markdown projection       [ACT-004]
→ compareApi(baseline,candidate,releaseType)
→ ApiCompatibilityReport/2 or stable error              [ACT-004]
→ WO-006 BuildManifest / WO-009 CI                      [read-only consumers]
```

| 组件 | 唯一职责 | 不得承担 |
|---|---|---|
| accepted `generate-entrypoints.mjs` | 21-entry inventory、source binding、plan identity、external atomic overlay | declaration/API/compat truth |
| `generate-api-report.mjs` | current declaration producer、dual-scratch dispatcher/cleanup owner、report parser/renderer、report identity与bounded error | caller scratch path、accepted emitter validation override、领域 API 设计、baseline acceptance、release decision |
| `check-api-compat.mjs` | validated report diff、release classification、compat digest | 编译/扫描 source、更新 baseline |
| two v2 fixtures | literal mutation schedule 与 expected change/error | 21-entry inventory、expected report generator |
| `api-report.test.ts` | independent compiler/report/compat/CLI oracle | 修改 accepted planner、使用 candidate output生成 expected |
| tracked `.api.md` | reviewed current baseline bytes | Contract、capability或source binding truth |

脚本之间只允许 static literal import：compat 脚本可从 generator 脚本 import shared `ApiReportError` 与严格 parser/current builder；不得复制 parser、hash、21-entry 或 declaration producer。Production scripts不得 import test/fixture。

## 4. 技术逻辑

### 4.1 Exact module API 与数据 Contract

本节的 API 是 repository-internal build-time API，不从 `@prologue/sdk` export。所有参数必须先 snapshot 为 closed plain data；plain object 只接受 `Object.prototype|null`、exact enumerable own data keys、无 symbol/accessor；array 必须 dense、无额外 own key；bytes必须 exact `Uint8Array`并复制。Proxy/revoked/trap、getter、class instance、sparse/extra key、caller mutation均 fail closed且不得出现在错误输出。所有成功返回为无 caller alias 的 deep-frozen JSON data。

### 4.2 Exact exports

`scripts/generate-api-report.mjs` runtime named exports 恰好：

1. `ApiReportError`；
2. `generateApiSurface`；
3. `parseApiSurfaceReport`；
4. `parseApiBaselineMarkdown`；
5. `renderApiSurfaceMarkdown`；
6. `buildCurrentApiSurface`。

`scripts/check-api-compat.mjs` runtime named export 恰好 `compareApi`。不得 default export、export CLI helper、export constants或通过re-export扩大 surface。Direct-run guard 只比较 lexical `import.meta.url === pathToFileURL(process.argv[1]).href`，不在 import 时读取文件、解析 argv、创建 scratch 或写 stdout/stderr。

### 4.3 Exact callable signatures

```ts
declare function generateApiSurface(input: Readonly<{
  exportManifestBytes: Uint8Array;
  packageManifestBytes: Uint8Array;
  sourceBindings: readonly Readonly<{
    specifier: string;
    ownerItem: string;
    path: string;
    sourceBytes: Uint8Array;
  }>[];
  emissionReceipt: EntrypointEmissionReceipt;
  generatedSources: readonly Readonly<{
    path: string;
    bytes: Uint8Array;
  }>[];
}>): Readonly<ApiSurfaceReport>;

declare function buildCurrentApiSurface(input: Readonly<{
  repositoryRoot: string;
  abort?: Readonly<{
    signal: AbortSignal;
    code: "API_REPORT_CANCELLED" | "API_REPORT_TIMEOUT";
  }>;
}>): Promise<Readonly<ApiSurfaceReport>>;

declare function parseApiSurfaceReport(bytes: Uint8Array): Readonly<ApiSurfaceReport>;
declare function parseApiBaselineMarkdown(bytes: Uint8Array): Readonly<ApiSurfaceReport>;
declare function renderApiSurfaceMarkdown(report: ApiSurfaceReport): Uint8Array;

declare function compareApi(input: Readonly<{
  baseline: ApiSurfaceReport;
  candidate: ApiSurfaceReport;
  releaseType: "patch" | "minor" | "major";
}>): Readonly<ApiCompatibilityReport>;
```

`generateApiSurface`同步且除TypeScript compiler CPU外无I/O。`buildCurrentApiSurface`是唯一I/O seam和唯一scratch dispatcher；它不接受`apiScratchRoot`、`entrypointScratchRoot`、泛化`scratchRoot`或allocator callback。Parser/renderer/comparator同步、零I/O、零time/random/cache。

### 4.4 `ApiSurfaceReport/2` closed schema

根字段 exact 为：

```ts
interface ApiSurfaceReport {
  readonly schemaVersion: 2;
  readonly packageName: "@prologue/sdk";
  readonly packageVersion: string;
  readonly typescriptVersion: "5.9.3";
  readonly entrypointPlanDigest: `sha256:${string}`;
  readonly declarationGraphDigest: `sha256:${string}`;
  readonly declarations: readonly Readonly<{
    path: string;
    byteLength: number;
    digest: `sha256:${string}`;
  }>[];
  readonly entrypoints: readonly Readonly<{
    specifier: string;
    state: "implemented" | "unavailable";
    importPath: string;
    typesPath: string;
    declarationDigest: `sha256:${string}`;
    memberCount: number;
  }>[];
  readonly members: readonly Readonly<{
    specifier: string;
    declarationPath: string;
    symbol: string;
    kind: "namespace" | "type" | "value" | "value_type";
    signature: string;
  }>[];
  readonly digest: `sha256:${string}`;
}
```

Exact invariants：

- `packageVersion` exact来自 accepted planner output，不从 CLI flag/env推断。
- `declarations` 是 emitted candidate `.d.ts` 的完整、无 orphan set，按 `path` code-unit 排序；path是 `dist/` 下POSIX relative path，无leading `./`、absolute、backslash、NUL、`.`/`..` segment。每行 digest 是 raw emitted bytes；bytes必须fatal UTF-8、LF、无BOM/NUL、exact一个final LF。
- `entrypoints` 必须与 planner entries一一对应、同顺序；`importPath/typesPath/state` exact相等。`typesPath`去掉leading `./`后必须命中一条 declaration row，`declarationDigest`必须等于该行digest。
- implemented row 的 generated source不是empty module，entry declaration非empty且`memberCount>0`；unavailable必须由plan显式声明，entry declaration semantic-only `export {}`且`memberCount=0`。import resolution成功不能升级状态。
- `members` 按 `(specifier,symbol)` code-unit排序且key唯一；每个entrypoint的行数exact等于`memberCount`。symbol是checker `getExportsOfModule`返回的exported name，包括literal `default`；不把private/reachable helper另算public member。
- 不允许 unknown/extra/missing key、duplicate/reorder、unsafe integer、非lowercase digest、非canonical signature或 caller-controlled absolute path。

### 4.5 Declaration graph 与 member signature exact算法

TypeScript phase B 对每个 entrypoint `.d.ts` source file 获取module symbol，再调用 `checker.getExportsOfModule`。每个 export 生成一条member：

1. alias symbol保留其export binding declaration，并用`checker.getAliasedSymbol`加入target declarations；循环/unknown alias失败。
2. kind由resolved symbol flags机械归一：只有namespace=`namespace`，只有type=`type`，只有runtime value=`value`，同时type+value=`value_type`；无法归一失败。
3. root declaration group包含alias与resolved symbol的全部emitted-graph declarations，按 `(declarationPath,sourcePosition)` 排序；overload顺序保持source position。
4. 对group AST递归访问Identifier；`checker.getSymbolAtLocation`命中同一 emitted graph 的named declaration时，把该symbol全部declarations加入closure并继续，cycle以 `(path,symbol,firstPosition)` visited key截断。TypeScript standard-lib symbol只保留在printed root text，不把lib declaration复制进candidate graph；任何其他外部symbol失败。
5. 每个closure node exact为 `{declarationPath,symbol,kind,declarations}`；`declarations`使用TS `createPrinter({removeComments:true,newLine:LineFeed})`打印，CRLF→LF、删除每行尾部space/tab、trim空首尾行、exact一个final LF。nodes按 `(declarationPath,symbol,kind)` code-unit排序。
6. `signature`是下面对象的canonical JSON string，不是digest、`typeToString`摘要或source substring：

```ts
interface CanonicalMemberSignatureV1 {
  readonly schemaVersion: 1;
  readonly exportedName: string;
  readonly kind: "namespace" | "type" | "value" | "value_type";
  readonly nodes: readonly Readonly<{
    declarationPath: string;
    symbol: string;
    kind: "namespace" | "type" | "value" | "value_type";
    declarations: readonly string[];
  }>[];
}
```

这套closure必须捕获alias/re-export、default、overload、generic parameter/constraint/default、interface/class/enum/namespace、call/construct/index signature、optional/readonly、union/intersection/conditional/mapped/template literal与public signature引用的non-exported named type。禁止仅用`typeToString`、`symbol.getName()`、source barrel或root `package-info`生成浅摘要。

### 4.6 Canonical JSON 与 digest preimages

SHA-256输出统一为`sha256:`+64 lowercase hex。canonical JSON只允许null/boolean/string/finite safe integer/array/plain object；object keys递归按JS UTF-16 code-unit comparator（`a < b`）排序，array保持本Contract顺序；UTF-8、无space、无trailing newline。禁止`localeCompare`、insertion order、time、PID、random、absolute path、function identity、undefined、NaN/Infinity、bigint、symbol、accessor。

```text
declarationGraphDigest = SHA256(UTF8(
  "prologue-api-declaration-graph-v2\0" + canonicalJson(declarations)
))

ApiSurfaceReport.digest = SHA256(UTF8(
  "prologue-api-surface-report-v2\0" + canonicalJson(reportWithoutDigest)
))

ApiCompatibilityReport.digest = SHA256(UTF8(
  "prologue-api-compatibility-report-v2\0" + canonicalJson(reportWithoutDigest)
))

fixtureDigest = SHA256(UTF8(
  "prologue-api-compat-mutation-fixture-v2\0" + canonicalJson(fixtureWithoutDigest)
))
```

Parser必须fatal UTF-8 decode、JSON parse、closed/deep validation、排序与全部digest重算，并要求input bytes exact等于`UTF8(canonicalJson(normalizedReport))`；任何字段只“长得像”但preimage不一致都`API_REPORT_INVALID`。

## 5. Contract

### CTR-ITEM-01-002

- **Surface：** `api-surface-compat-v3` 的 current declaration producer与dual-scratch orchestration、`ApiSurfaceReport/2`、tracked Markdown baseline与`ApiCompatibilityReport/2` compatibility gate。
- **输入 / 输出：** accepted 21-entry planner/emitter、fixed source bindings 与 TypeScript `5.9.3` → canonical current surface report；baseline + candidate + release type → deterministic compatibility report，或 stable error。
- **稳定错误：** `API_INPUT_INVALID`、`API_PLAN_INVALID`、`API_DECLARATION_EMIT_FAILED`、`API_DECLARATION_GRAPH_INVALID`、`API_REPORT_BOUNDS_EXCEEDED`、`API_REPORT_INVALID`、`API_BASELINE_MISSING`、`API_BASELINE_INVALID`、`API_BASELINE_MISMATCH`、`API_COMPAT_INPUT_INVALID`、`BREAKING_CHANGE_UNDECLARED`、`API_REPORT_CANCELLED`、`API_REPORT_TIMEOUT`、`API_REPORT_CLEANUP_FAILED`。
- **Mock / 消费方：** closed declaration/compatibility fixtures与独立 CompilerHost oracle；消费者为 ACT-ITEM-01-006 RC identity、ACT-ITEM-01-009 CI/release gate及 package maintainers。
- **版本：** design anchor `api-surface-compat-v3`；report/compatibility schema、Markdown marker与digest preimage仍为`2`。v3只收窄scratch allocation/ownership/cleanup/abort/crash/restart边界，不改report wire或current baseline bytes；entrypoint row、canonical preimage、classification或wire变更必须另行显式升版并重新验收baseline。

本节把`api-surface-compat-v3`的唯一declaration producer、dual-scratch dispatcher、TypeScript compiler semantics、baseline/compat v2 wire与稳定错误完全冻结；执行者不得以旧candidate surface、caller scratch或下游builder行为补空白。

### 5.1 唯一 declaration producer 与 TypeScript 5.9 semantics

#### 5.1.1 `buildCurrentApiSurface` 控制顺序

1. 对input做closed descriptor snapshot；outer keys exact为`repositoryRoot`加optional `abort`，明确拒绝任何`scratchRoot/apiScratchRoot/entrypointScratchRoot/tmpdir/allocator` key。验证`repositoryRoot`是absolute exact real current cwd directory并记录root-to-leaf `type/dev/ino/mode`。invalid input优先于pre-abort；CLI invalid argv在任一FS probe或`mkdtemp`前失败。
2. 检查abort；取得`canonicalTmp = realpath(tmpdir())`并记录其component identity。以`mkdtemp(join(canonicalTmp,"prologue-api-"))`签发API orchestration root，验证它是canonicalTmp直属、basename有非空suffix、exact real non-symlink directory、empty并记录identity；再检查abort，以`mkdtemp(join(canonicalTmp,"prologue-entrypoints-"))`签发emitter root并做同样验证。两根必须path不同且leaf `(dev,ino)`不同，互不包含、均与repository互不包含。任何调用只签发这一对，永不接受或扫描既有prefix，任何一个path不得被下一调用复用。canonical tmp/API root issue或identity失败为`API_INPUT_INVALID/api-scratch`；emitter root issue或identity失败为`API_INPUT_INVALID/entrypoint-scratch`，已成功签发的任一root仍进入§5.1.1.8 cleanup。
3. API root是外层lifecycle/identity fence，current revision整个调用期间必须保持empty且绝不传给planner/emitter/compiler。emitter root是accepted emitter的唯一scratch；在调用emitter前必须empty。函数拥有两根直到settle，其他线程/process与test以外probe不得rename/reparent/replace root、parent或任一已验证component。
4. 检查abort；bounded读取§2.2前三份raw input，每个regular/no symlink/special、每个最多1 MiB，并在读取后重验repository、canonicalTmp、两根component/file identity与bytes。以raw inputs调用accepted`createEntrypointPlan`；planner任一error映射`API_PLAN_INVALID/entrypoint-plan`，不得复制planner的21-entry constants或放宽其错误。
5. 再检查abort；把同一`AbortSignal`映射为`API_REPORT_CANCELLED→ENTRYPOINT_EMIT_CANCELLED`或`API_REPORT_TIMEOUT→ENTRYPOINT_EMIT_TIMEOUT`，调用accepted `emitEntrypoints({plan,repositoryRoot,scratchRoot:entrypointScratchRoot,abort:mappedAbort})`。不得把API root、nested path或改名path传给emitter，不得跳过其`prologue-entrypoints-*`/direct-child/realpath validation。只接受`status=passed,outcome=emitted`；fresh empty root出现`no_op`为`API_PLAN_INVALID/entrypoint-emission`。accepted cancel/timeout映射回caller exact API code；`ENTRYPOINT_SCRATCH_INVALID`映射`API_INPUT_INVALID/entrypoint-scratch`；其他accepted emitter error统一`API_PLAN_INVALID/entrypoint-emission`，不泄露raw code/path/errno/message。
6. emitter返回后检查abort并重验两根identity与API root empty；按receipt file rows从`entrypointScratchRoot/entrypoints`精确读取21个generated source bytes，exact set/digest/header/identity重验，禁止glob/额外file。与raw source binding一起形成closed virtual source map；生成物或receipt不复制到API root。
7. 调用`generateApiSurface`完成phase A/B、report构造；abort fences至少在phase A前、phase A/B之间与pre-report，TypeScript同步CPU段不伪造可中断。accepted emitter rename后的late abort不反转其commit；若在post-emitter或compiler fence命中，只返回caller API cancel/timeout并由finally删除两根，不返回partial report。
8. `finally`先重验并删除emitter root、再重验并删除API root；每根用其签发时的absolute path，删除后以`lstat=ENOENT`证明absent，即使第一根失败也必须独立尝试第二根。任一root identity不可证明、remove失败或absence不可证明，总是`API_REPORT_CLEANUP_FAILED/cleanup`并覆盖先前report/error；stdout/stderr在cleanup完成前保持empty。函数不保留receipt、cache或path。

函数是两根的唯一ordinary cleanup owner；caller/CLI不得并发清理。direct process crash可留下零、一或两根且没有passed API report；restart只从accepted raw inputs重新调用并由新`mkdtemp`签发全新pair，不扫描、resume、classify、传给emitter或删除旧prefix，旧root只由外部OS temp lifecycle处理。Node path API只能检测可观测component identity drift，本任务不声称openat/dirfd级瞬时no-follow保证。symlink/special/non-real/drift root、API root出现content、partial/extra/malformed generated set均fail closed。

#### 5.1.2 Phase A：closed source → emitted declarations

唯一 rootNames 是planner 21行的`generatedSourcePath`加plan `sourceRefs.path`去重set；不得读取其他repo `.ts`。CompilerHost只允许：

- closed virtual candidate source map；
- installed `node_modules/typescript/lib/` 下由`lib.es2024.d.ts`递归引用的regular standard-lib files；
- phase A `writeFile`写入in-memory declaration map，绝不写disk。

任何其他module/file request返回not found；不得读取ambient `@types`、tsconfig、workspace package、network或`dist/`。Compiler options exact：

```json
{"composite":false,"declaration":true,"declarationMap":false,"emitDeclarationOnly":true,"exactOptionalPropertyTypes":true,"forceConsistentCasingInFileNames":true,"incremental":false,"lib":["lib.es2024.d.ts"],"module":"NodeNext","moduleResolution":"NodeNext","newLine":"LineFeed","noEmitOnError":true,"noUncheckedIndexedAccess":true,"rootDir":"<virtual>/packages/sdk/src","skipLibCheck":false,"sourceMap":false,"strict":true,"stripInternal":false,"target":"ES2024","types":[],"useUnknownInCatchVariables":true,"verbatimModuleSyntax":true}
```

`<virtual>`只存在内存host，不进入output/report/error。先收集options/global/syntactic/semantic diagnostics，再emit并收集declaration diagnostics；任一Error diagnostic、emitSkipped、non-`.d.ts` output、duplicate/output越`dist/`、CR/BOM/NUL或limit失败均`API_DECLARATION_EMIT_FAILED`，不构造partial report。`transpileModule/transpileDeclaration`、single-file printer或host disk fallback禁止。

#### 5.1.3 Phase B：只从 emitted `.d.ts` 建图

以phase A的完整declaration map作为新Program root；rootNames必须恰好为planner 21个`typesPath`，CompilerHost只允许declaration map与同一TS standard libs，options除`declaration/emitDeclarationOnly/noEmitOnError`改为`false/false/false`并加`noEmit=true`外其余相同。zero diagnostics后：

- 从21 roots解析reachability；每个candidate declaration必须被至少一个root可达，missing/extra/orphan/ambiguous module均`API_DECLARATION_GRAPH_INVALID`；
- report declaration rows来自phase A完整map，不从source AST、phase A checker或filesystem复建；
- member/signature只从phase B checker与emitted AST生成。

#### 5.1.4 Bounds

| 量 | 上限（exact等于可继续，+1失败） |
|---|---:|
| raw input / generated source / declaration单文件 | 1,048,576 bytes |
| candidate source files | 10,000 |
| emitted declaration files | 10,000 |
| source或declaration总bytes | 67,108,864 |
| public members | 50,000 |
| 单member canonical signature UTF-8 | 262,144 bytes |
| report canonical JSON | 16,777,216 bytes |
| compatibility changes | 10,000；超过不truncate，fail closed |

所有limit在allocation/output前尽早检查；失败`API_REPORT_BOUNDS_EXCEEDED`且无partial report/stdout/baseline write。

## 6. 行为与边界

本节冻结 `BEH-ITEM-01-008` 在baseline、classification、error、CLI与no-write边界上的全部observable behavior。

### 6.1 Baseline exact bytes

`api-report/@prologue-sdk.api.md` exact renderer是以下UTF-8/LF拼接；`<JSON>`代表一行`canonicalJson(report)`，不是placeholder落盘：

````text
# @prologue/sdk API Surface

Generated by api-surface-compat-v2. Do not edit by hand.

<!-- prologue-api-surface-v2:start -->
```json
<JSON>
```
<!-- prologue-api-surface-v2:end -->
````

design anchor升为`api-surface-compat-v3`不改变本段wire：generator banner、marker、schema、digest preimage与current baseline bytes继续使用v2；执行者不得仅因scratch orchestration revision而重写baseline。

文件必须exact一个start/end marker、一个`json` fence、一个canonical report line、final LF且总长≤16,777,216 bytes。Parser先验证完整template，再调用report parser，最后要求`renderApiSurfaceMarkdown(parsed)` byte-equal input。missing file=`API_BASELINE_MISSING`；其他错误=`API_BASELINE_INVALID`。任何CLI都不提供`--write/--update/--accept/--output/path`。

### 6.2 `ApiCompatibilityReport/2` 与分类

```ts
interface ApiCompatibilityReport {
  readonly schemaVersion: 2;
  readonly releaseType: "patch" | "minor" | "major";
  readonly verdict: "compatible" | "review_required" | "breaking";
  readonly baselineDigest: `sha256:${string}`;
  readonly candidateDigest: `sha256:${string}`;
  readonly changes: readonly Readonly<{
    code: "added" | "removed" | "changed" | "entrypoint_changed";
    compatibility: "additive" | "breaking";
    specifier: string;
    declarationPath: string;
    symbol?: string;
  }>[];
  readonly digest: `sha256:${string}`;
}
```

Outer input/releaseType先closed验证，再独立完整验证baseline，最后candidate。比较规则exact：

| Difference | change row | compatibility |
|---|---|---|
| unavailable→implemented | `entrypoint_changed`，candidate typesPath | additive |
| 新 `(specifier,symbol)` | `added`，candidate declarationPath | additive |
| implemented→unavailable | `entrypoint_changed`，baseline typesPath | breaking |
| importPath或typesPath变化 | 每个specifier一条`entrypoint_changed`，candidate typesPath | breaking |
| existing member消失 | `removed`，baseline declarationPath | breaking |
| same member kind或signature变化 | `changed`，candidate declarationPath | breaking |
| package name/version/compiler/schema、21 specifier set、排序、report digest invalid | 无report | `API_REPORT_INVALID` |
| 仅entrypointPlanDigest、declarationGraphDigest、declaration bytes/digest/path变化，public state/targets/member kind/signature完全相同 | 无change | no API change |

同一activation可同时产生一条entrypoint additive与其新增member rows；不dedupe不同code。Changes按 `(specifier,code,declarationPath,symbol??"")` code-unit排序。

Verdict priority：有breaking且releaseType不是major，抛`BREAKING_CHANGE_UNDECLARED`且不返回report；有breaking且major=`breaking`；无breaking但有additive且patch=`review_required`；其余=`compatible`。major不是“忽略breaking”，仍输出全部exact rows。

### 6.3 Stable error object 与 precedence

`ApiReportError` descriptor exact：`name="ApiReportError"`、`message=code`，own enumerable data properties恰好`code,retryable`及可选`causeRef`；`retryable=false`；prototype唯一owner在generator模块，compat抛同一runtime identity。`causeRef` closed exact为`argv|cwd|export-manifest|package-manifest|source-binding|api-scratch|entrypoint-scratch|entrypoint-plan|entrypoint-emission|generated-source|typescript-compiler|declaration-graph|api-report|baseline|candidate|compatibility|cleanup`。不得附带input、source、signature、absolute/temp path、compiler diagnostic text、Proxy trap text、errno、stack、secret或cause object。

Error codes/causeRef以CTR-ITEM-01-002为closed set。优先级：

1. CLI argv/outer descriptor；
2. baseline固定path missing/bytes/schema（需要baseline的命令）；
3. repository identity与dual-scratch issue/identity；
4. current raw input/plan/emission；
5. declaration compiler/graph/bounds；
6. candidate report；
7. compatibility/breaking；
8. dual-root cleanup覆盖任何先前success/error。

`generateApiSurface`无baseline时按input→plan/receipt/generated set→compiler→graph/report顺序。pre-aborted signal只在input/argv合法后返回caller exact cancel/timeout code；mid-phase与pre-report fence同样不返回partial report。错误序列化只输出`{"schemaVersion":1,"code":"...","retryable":false,"causeRef":"..."}`已有字段，canonical JSON一行。

### 6.4 CLI argv/stdout/stderr/exit

| Script argv | 成功 stdout | 失败 |
|---|---|---|
| `generate-api-report.mjs --print-json` | canonical candidate report JSON + LF | operational/input error：stdout empty，stderr canonical error + LF，exit 2 |
| `generate-api-report.mjs --verify-baseline` | `{"baselineDigest":"…","candidateDigest":"…","schemaVersion":1,"status":"matched"}` canonical + LF | mismatch=`API_BASELINE_MISMATCH` exit 1；invalid/operational exit 2 |
| `check-api-compat.mjs --release-type <patch|minor|major> --format json` | canonical compatibility report + LF，exit 0 | undeclared breaking exit 1；invalid/operational exit 2 |
| `check-api-compat.mjs --release-type <...> --format text` | exact `verdict=<v> changes=<n> baseline=<digest> candidate=<digest>\n` | 同上；stderr仍canonical error |

任何缺/多/重复/重排flag、`--help`、unknown value、path/stdin/output/scratch/tmpdir flag都在FS probe与`mkdtemp`前`API_INPUT_INVALID/argv` exit 2。CLI fixed cwd repository root必须exact real current cwd，baseline path固定且需要baseline的命令先完成baseline read/parse，再调用current producer。CLI不自行接收、拼接或传入scratch path；每个candidate build只调用一次`buildCurrentApiSurface({repositoryRoot})`，由该seam签发`prologue-api-*`与`prologue-entrypoints-*`新pair。root creation、candidate、cleanup全完成后才写stdout；crash residue不可被下一CLI扫描或复用。

## 7. 验收

### 7.1 Fixtures 与独立 acceptance oracle

#### 7.1.1 Closed v2 fixture schema

两个fixture都使用`ApiCompatibilityMutationFixture/2`，top keys exact：`schemaVersion,fixtureKind,fixtureId,baselineRef,cases,fixtureDigest`。

```ts
interface ApiCompatibilityMutationFixtureV2 {
  readonly schemaVersion: 2;
  readonly fixtureKind: "api-compat-mutations";
  readonly fixtureId: "FX-ITEM-01-003" | "FX-ITEM-01-004";
  readonly baselineRef: "api-report/@prologue-sdk.api.md";
  readonly cases: readonly Readonly<{
    caseId: string;
    releaseType: "patch" | "minor" | "major";
    operations: readonly Readonly<{
      op: "activate-entrypoint" | "deactivate-entrypoint" | "set-entrypoint-target"
        | "add-member" | "remove-member" | "replace-member"
        | "replace-plan-digest" | "replace-declaration-row"
        | "reorder-entrypoints" | "tamper-report-digest";
      specifier?: string;
      symbol?: string;
      value?: unknown;
    }>[];
    expected: Readonly<{
      verdict?: "compatible" | "review_required" | "breaking";
      errorCode?: "API_REPORT_INVALID" | "BREAKING_CHANGE_UNDECLARED";
      changes: readonly Readonly<{
        code: "added" | "removed" | "changed" | "entrypoint_changed";
        compatibility: "additive" | "breaking";
        specifier: string;
        declarationPath: string;
        symbol?: string;
      }>[];
    }>;
  }>[];
  readonly fixtureDigest: `sha256:${string}`;
}
```

每个operation必须使用其op的exact required/allowed keys；unknown/unused key失败。`value`的closed subshape在fixture内必须是literal target/state/declaration/member row，不接受function/path/body lookup。FX-003恰好6 cases `ADD-01..ADD-06`；FX-004恰好10 cases `BREAK-01..BREAK-10`；case IDs与operations按数组顺序，不排序。每row必须由test读取、独立变换baseline、独立重算candidate report preimage并exact调用candidate一次；漏/重复/hand-mark consumed均失败。fixture不含21 entry rows或完整baseline copy。

FX-003 exact语义覆盖：root value/type/namespace member新增、unavailable activation+members、相同additive的patch review、仅plan/declaration digest变化且public surface不变。FX-004 exact语义覆盖：member remove/kind/signature、implemented→unavailable、import/types target、mixed additive+breaking、major breaking、entrypoint reorder invalid、report digest tamper invalid。

#### 7.1.2 Exact 18 top-level cases

`api-report.test.ts`恰好18个top-level `test/it`，name以`CASE-001`到`CASE-018`开头：

| Case | 必须真实驱动 candidate | independent expected / mutant |
|---|---|---|
| 001 | 两module static literal import、exact export descriptors、import零I/O | extra/default export、import-time FS mutant失败 |
| 002 | accepted raw inputs→current producer→planner/emitter | 独立断言producer签发一棵`prologue-api-*`与一棵`prologue-entrypoints-*`直属root、仅后者进入accepted emitter；再断言21 rows、root implemented/20 unavailable与§2.2 three digests；不复制21 list |
| 003 | phase A exact compiler options与phase B emitted graph | transpile-only、source-checker-only、ambient `@types` mutant失败 |
| 004 | alias/re-export/default/overload/generic/interface/class/enum/namespace | test-local literal emitted/signature stringsexact；浅`typeToString` mutant失败 |
| 005 | public member引用non-exported named type并改变其shape | signature必须改变；不追transitive dependency mutant失败 |
| 006 | declaration rows/order/byte digests/graph/report preimages | insertion/locale/omit-orphan/tamper任一失败 |
| 007 | implemented/unavailable empty/memberCount/state invariants | empty implemented、unavailable member、resolution-upgrade mutant失败 |
| 008 | report/parser/Markdown renderer round-trip与deep-freeze | unknown key、noncanonical JSON、marker/fence/CR/BOM mutation失败 |
| 009 | FX-003 6/6 exact once | test-local mutation+literal expected；candidate output不得构造expected |
| 010 | FX-004 10/10 exact once | 同上；non-major breaking不返回report |
| 011 | change sorting与combined major | omission/dedupe/wrong path/wrong symbol mutant失败 |
| 012 | input descriptor/Proxy/revoked/accessor/sparse/alias mutation | stable error descriptor；trap/secret/path不可检索 |
| 013 | bounds exact与+1 | 每个§5.4边界；truncate/partial report mutant失败 |
| 014 | two concurrent immutable builds + input permutation | report bytes/digests identical；四棵scratch path与leaf identity两两不同；无shared cache/lock/reuse |
| 015 | baseline missing/malformed/mismatch/current match | fixed baseline、所有verify/compare前后bytes/SHA不变 |
| 016 | pre-root/pre-read/mid-emission/post-emit/phase-A-B/pre-report cancel+timeout | named test probe；同signal双向code mapping；无report；两根cleanup failure覆盖；删任一fence mutant失败 |
| 017 | temp allocator/root probe返回same/nested/wrong-prefix/symlink/special/repo-local root，调用中observable path identity swap，另由child direct-crash留下0/1/2根 | accepted emitter production bytes不变；所有invalid/drift fail closed；ordinary settle两根absent；crash restart只出现new pair且零old-prefix scan/reuse；不声称openat |
| 018 | CLI全部valid/invalid argv、json/text/exit、dual-root transcript与zero repo writes | invalid argv FS/mkdtemp calls exact[]；valid candidate每次exact两个prefix且仅entrypoint root传emitter；stdout/stderr在双cleanup后才exact写入 |

Test oracle必须自己实现fatal decode、closed descriptor validation、code-unit comparator、canonical JSON、SHA/preimages、fixture mutation与literal expected。不得import candidate canonical/hash/signature/renderer helper，不得用`candidate.digest/members/changes`生成expected，不得只断言snapshot/self-consistency。TS compile oracle可调用同一installed compiler，但必须以独立host和literal options/expected bytes构造；accepted planner只提供inventory，不提供API expected。dual-scratch/fault/crash唯一允许的filesystem instrumentation是test复制production module到新的OS temp root，断言literal `import * as fs from "node:fs/promises";` 恰好一处并只把该行替换为test-owned forwarding probe的`file:` URL；probe默认逐调用转发真实fs，只记录bounded operation/root class或按CASE-016/017 schedule注入，不得改accepted `generate-entrypoints.mjs`、production exports或happy-path bytes。

## 8. 失败与恢复

本节同时冻结scope、安全、普通失败、取消、崩溃与restart边界；任何失败都不得通过更新baseline、删除assertion或扩大allowlist制造通过。

### 8.1 唯一 write allowlist

执行期间仓库内可create/modify恰好：

- `scripts/generate-api-report.mjs`
- `scripts/check-api-compat.mjs`
- `packages/sdk/test/fixtures/item-01/api-additive-v2.bundle.json`
- `packages/sdk/test/fixtures/item-01/api-breaking-v2.bundle.json`
- `packages/sdk/test/governance/api-report.test.ts`
- `api-report/@prologue-sdk.api.md`

测试/CLI临时文件只在OS `mkdtemp` root，`finally/afterEach`清理。不得创建repo-local scratch、cache、snapshot、artifact/evidence或results目录。

### 8.2 Denylist

禁止修改：本WO、全部docs、accepted §2 source/test、package manifests、root config、lock、`node_modules/**`、v1 fixtures、任何`packages/sdk/src/**`、其他test/script、workflow、WO-006/009、Adeptify/reference/consumer仓库。禁止新增dependency、dynamic/nonliteral import、`createRequire/eval/new Function`、package-manager wrapper、network、env truth、absolute path output。

### 8.3 Redaction 与 observable output

Report/baseline只含public declarations与repository/package-relative refs；不含source implementation body、absolute/temp path、username、env、compiler diagnostics、stdout/stderr、PID/time/random。Errors只含closed code/retryable/causeRef。Fixture synthetic token、Proxy trap text、absolute path与source secret必须在F1 input/plan/compiler及F7 baseline/compat/cleanup各独立case中证明不可检索。

### 8.4 并发、abort、crash、restart

- Pure seams无durable state/shared cache/write；同immutable input并发或新process重跑byte-identical。
- `buildCurrentApiSurface`不接受caller scratch；每次依次签发一棵never-reused `prologue-api-*`与一棵never-reused `prologue-entrypoints-*` OS tmpdir直属root。API root全程empty，只有entrypoint root进入accepted emitter；另一个build必须取得自己的pair，所有root path/leaf identity两两不同，不能互相观察或覆盖。
- scratch ownership从每次`mkdtemp`成功时归current producer，到Promise settle前不得被caller/CLI/并发build清理或替换。ordinary success与caught failure均先删除entrypoint root、再删除API root并证明absent；任一cleanup不明覆盖原结果且阻止stdout/success。
- abort/timeout只在显式fence生效，并用同一signal在API code与accepted emitter code间固定映射；accepted emitter rename后的late abort不反转其commit，但post-emitter/phase/pre-report abort仍可使API report取消，随后删除两根。report已返回后的late abort不反转结果。
- SIGKILL/direct crash可能留下零、一或两棵OS temp root，但repo/baseline无写且没有passed API report。restart必须让producer重新签发全新pair，永不枚举old prefix、把旧complete entrypoints tree传回emitter以求`no_op`、依据old dir恢复/判success或由本Action清扫旧root；stale prefix只由外部OS lifecycle处理。
- 本Action无Host/network/durable mutation，因此Effect receipt、reconciliation、CAS/lease、runtime Mock、跨进程durability为N/A；唯一恢复语义是不消费旧roots并从accepted raw inputs以全新pair重算。

## 9. 开工顺序

1. 实现开工时验证页首revision 3 / `api-surface-compat-v3` / ready/ready、§2 pins、toolchain和starting diff；accepted handoff后按页首`done`与§2.4 final pins复验。
2. 先实现closed fixture parser/test-local independent oracle与18-case skeleton，再替换generator/compat production；不得保留旧schema/self-proving expected。
3. 从accepted raw truth生成current report，人工review canonical JSON后仅在source edit中替换tracked baseline；再次执行verify证明no-write。
4. 运行本节全部validation与zero-drift；失败只修allowlist，不删case、不放宽Contract、不更新baseline掩盖unexpected diff。
5. 若必须修改planner/package/source/public Contract/classification/file owner，停止并把本WO转`contract_review`；执行者不得自行扩scope。
6. 交付六文件SHA、focused/strict/CLI/zero-drift结果、report/fixture digests与`unresolved`；独立review accepted后，才由状态owner更新README/roadmap为done并解锁WO-006/009的后续revision。

### 9.1 验收、命令与 handoff

### 9.1 Definition of Done

- [x] 六文件diff exact等于allowlist；v1 fixture、accepted inputs、docs、package/lock/`node_modules`零漂移。
- [x] unique declaration producer与两个module exact exports/call chain成立；无caller declaration root、目录扫描或第二21-entry truth。
- [x] `buildCurrentApiSurface` outer input不含scratch path；每次签发exact一棵`prologue-api-*`与一棵`prologue-entrypoints-*` OS tmpdir直属root，只有后者传accepted emitter；identity、ownership、abort、双cleanup、crash/new-pair restart均按§5.1.1/§8.4，accepted emitter source/semantics零改。
- [x] TS 5.9.3 phase A/B、full declarations、transitive signatures、bounds、redaction、abort/concurrency/restart与dual-root mutation/crash oracle全部按本页。
- [x] schema-2 report/compat/baseline/fixture closed schemas、preimages、classification、error precedence与CLI bytes exact。
- [x] 18/18 top-level cases；FX-003 6/6与FX-004 10/10各exact once；independent mutation oracle能杀§7 mutants。
- [x] current tracked baseline由current candidate renderer生成且parse/render byte-roundtrip；所有正式命令no-write。
- [x] direct Vitest `--no-cache`、strict ES2024 TypeScript、两generator CLI、compat JSON/text与zero-drift全部exit 0。
- [x] handoff只报告六文件SHA/diff、report三digest、fixtureDigest、case counts、命令结果和`unresolved=[]`；未创建artifact/evidence。

### 9.2 Exact argv matrix

所有argv均为JSON array、不得经shell/package manager。`cwd=/Users/yijunwang/code/prologue`，环境覆盖仅`CI=1,NO_COLOR=1`，单命令timeout `180000ms`，expected exit `0`：

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/governance/api-report.test.ts"]
```

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--pretty","false","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--noEmitOnError","--forceConsistentCasingInFileNames","--module","NodeNext","--moduleResolution","NodeNext","--target","ES2024","--lib","ES2024","--types","node,vitest","--allowJs","--checkJs","--skipLibCheck","false","scripts/generate-api-report.mjs","scripts/check-api-compat.mjs","packages/sdk/test/governance/api-report.test.ts"]
```

```json
["node","scripts/generate-api-report.mjs","--print-json"]
```

```json
["node","scripts/generate-api-report.mjs","--verify-baseline"]
```

```json
["node","scripts/check-api-compat.mjs","--release-type","patch","--format","json"]
```

```json
["node","scripts/check-api-compat.mjs","--release-type","patch","--format","text"]
```

### 9.3 Zero-drift wrapper

Reviewer/executor以direct Node wrapper围住§9.2六条命令：wrapper先验证Node/Vitest/TS exact版本与regular entry files；递归snapshot `pnpm-lock.yaml`和`node_modules`的relative path/type/mode/uid/gid/size/mtimeNs/ctimeNs/birthtimeNs/symlink target/file SHA，记录entry count与aggregate SHA；依序用`spawnSync("node", argv.slice(1), {cwd,env:{...process.env,CI:"1",NO_COLOR:"1"},stdio:"inherit",timeout:180000})`执行六条；任一status非0、signal、timeout失败；after snapshot必须与before count/digest exact相等，否则`VALIDATION_WRITE_DETECTED`。wrapper自身不得写repo；expected exit 0、总timeout 180s。

此外在实现前记录allowlist与denylist raw SHA/existence，完成后只允许§8.1变化；运行：

```json
["node","scripts/check-docs.mjs"]
```

以及direct `git diff --check -- <six implementation paths>` 和 scoped diff review；不stage、不commit、不回滚用户其他改动。

### 9.4 Accepted handoff（2026-08-10）

独立review结论为`ACCEPT`：`P1=[]`、`unresolved=[]`。accepted output raw SHA以§2.4 final table为准；current canonical identities为：

- `entrypointPlanDigest=sha256:1041f5ace368aa8b57dbced512fff25f28b7577ae360f8f0f64e3db2be9698e3`；
- `declarationGraphDigest=sha256:83e1ef5cbb0e66931eed36cd83149b8a0feff122ad3d1f6cedfee6101998f498`；
- `apiReportDigest=sha256:8b6fae458452c47e007f431e44ca7fca2de9a21f55d4825f0e7f48f7d1e48c58`；
- compatibility report digest=`sha256:676119282a2045234a83e05b343ca337ed077b98fa53a4b65d9e0552f9aac670`；FX-003 fixture digest=`sha256:fbcba227fe154f48dad8a4c0f7b0b490cc230949a0eeb082338e1ac6679c6622`，FX-004 fixture digest=`sha256:92e6e6fcf78f051b1c92be1a19f69ae95d7b4bb44fbcd5276ca886c059efeee6`。

验收结果：18/18 top-level cases通过；direct strict ES2024 TypeScript通过；六个direct CLI（两个invalid argv与四个valid report/compat命令）的exit/stdout/stderr符合§6.4，compat pre-FS semantic mutant只因出现`lstat → readFile → lstat` transcript被CASE-018杀死。fresh formal direct wrapper对`pnpm-lock.yaml`与`node_modules`记录`1433`项，before/after aggregate SHA-256均为`64d59fb5e6b595881a463a0194bc16c1256ddfad4231a5091a32f7d935075d0f`；独立复核用另一canonical聚合序列化得到`b6ddf3857bcc191ee459cb8d790f0c4f95574843d8fa315223476d8284c885fa`，同样before/after exact相等。

**Validation process note：** accepted formal wrapper前有一次误用package-manager wrapper的run，改写了`node_modules`中11个路径及`pnpm-lock.yaml`的metadata；文件内容SHA与Git内容diff未变。该污染run已作废且不作为acceptance evidence；未伪造或尝试恢复不可逆ctime。accepted结论只使用随后从current state重新开始的direct、before/after exact-equal validation，因此该偏差不构成产品/Contract finding，也不改变§2.4 accepted bytes。
