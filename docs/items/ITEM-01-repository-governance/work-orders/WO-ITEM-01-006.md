# WO-ITEM-01-006 技术任务书（revision 2）

> Revision 2 取代旧版 root-only 草案。它以 current accepted WO-001/004/005 语义和当前五文件 candidate 为唯一开工上下文；不消费历史 evidence、普通源码 checksum、全树 snapshot、执行者/模型身份或聊天记录。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-01` / `ACT-ITEM-01-006` |
| Design anchor / revision | `sdk-rc-staging-current` / `2` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `release/API mainline` / `M1` |
| Design owner | ITEM-01 maintainers |
| Implementation owner | ITEM-01；只写 §7.1 五文件 |
| Direct semantic predecessors | current `done` WO-ITEM-01-001 revision 5、WO-ITEM-01-004 revision 3、WO-ITEM-01-005 revision 3 |
| Contract / Behavior | `CTR-ITEM-01-004`；`BEH-ITEM-01-001/004/005/006/007/010` |
| Current cut | accepted planner/API cut：root `implemented`、20 subpath `unavailable`、无 `package/native/**` |
| Final review | `ACCEPT`；Blocker / P1 / P2 = `0 / 0 / 0` |

## 1. 功能与目标

本 Action 把 current accepted package/API/integrity truth 组装成第一份可交给下游的真实 RC：两个互相隔离的构建必须产生 byte-identical npm gzip tarball、canonical SBOM、`BuildManifest/2` 与 clean-consumer handoff recipe；release staging 必须在 crash、tamper、并发 holder 和 stale CAS 下保持 fail closed，且本 Action 永不 publish。

**Readiness 裁决：`ready/ready`。** 旧 blocker 已过期：WO-001、WO-004、WO-005 均为 current `done`，WO-005 scanner 已验收。Current `WO-ITEM-02-008` revision 3 也已 `done`，但它不会自动把 current accepted entrypoint plan 的 `host/tauri` 从 `unavailable` 改为 `implemented`；本 revision 只切 accepted root-only base RC。Tauri-capable cut 必须先另行重签 ACT-002/004/005 的 source/API/integrity chain，再重跑本 Action，不能由执行者在五文件内偷带 native tree。

当前五文件已存在但只是 correction candidate。定向测试现为 `1/9`：fixture shape 通过，其余八项在 `scripts/build-sdk-rc.mjs` 的旧 `validateSdkPackage` 处以 `BUILD_INPUT_INVALID` 停止。Current `packages/sdk/package.json` 的 exact top-level set 是 `name/version/type/types/exports/peerDependencies/peerDependenciesMeta`；实现必须适配 current package truth，禁止删除合法字段来迁就旧 validator。

另一个旧机制也不得恢复：WO-001 verifier 内历史 `pnpm-lock.yaml` raw digest 与 current committed lock bytes 不同。WO-006 不把该普通 raw pin作为 execution receipt；builder直接验证 current bootstrap anchors 的 frozen语义并计算本次 `BuildInput`、`sourceInputDigests`、`toolchainDigest` 与 `buildInputDigest`。这些 digest 是 RC 产品 identity，并由 SBOM/manifest链绑定；它们不是开工前人工预登记的源码 checksum。

## 2. 必要背景与系统边界

```text
current bootstrap anchors + Git HEAD
→ current createEntrypointPlan / emitEntrypoints
→ pinned TypeScript 5.9.3 emit of the exact generated overlay
→ current buildCurrentApiSurface report cross-check
→ current package metadata + emitted JS/declarations
→ deterministic npm gzip tarball in external staging
→ current inspectPackage with fixed policy/VENDOR paths
→ canonical SBOM → BuildManifest/2 → CleanConsumerRecipe/2
→ VERIFIED marker and reinspection
→ single-version lease / CAS authorization fence
→ WO-007 clean install, WO-009 CI/release (later)
```

| 输入 / 输出 | 唯一 truth owner | 本 Action 的责任 |
|---|---|---|
| root toolchain/workspace/lock anchors、Git HEAD | WO-001 / repository | current semantic validation、final reread、构造产品 BuildInput；不执行 Corepack/rustup、不比较历史 raw pin |
| export/package/source-binding plan | WO-002 | 只调用 current `createEntrypointPlan` / `emitEntrypoints`；不建第二份21-entry registry |
| `ApiSurfaceReport/2` | WO-004 | 只调用 `buildCurrentApiSurface({repositoryRoot})`；重算 report canonical digest并与实际 declaration graph交叉校验 |
| `PackageIntegrityReport/1` | WO-005 | 对本次真实 staged `.tgz` 调用 `inspectPackage`；policy/VENDOR使用固定 current owner path |
| RC tarball/SBOM/manifest/recipe/staging/lease | 本 WO | 只写 caller-owned repository-external root；可复验、不可 publish |
| `CleanConsumerRecipe/2` | 本 WO 生成、WO-007 消费 | 本 WO只生成与复验 handoff，不安装、不typecheck、不执行consumer |

### 2.1 明确非目标

- 不联网、不 install、不运行 package manager、不 publish、不写 registry、不签 registry receipt。
- 不执行 clean consumer；`npm install`、21 target resolution/typecheck与 `implemented ∩ node` runtime属于 WO-007。
- 不执行 Tauri/Cargo，不复制或 glob ITEM-02 crates，不生成 `NativeBundleManifest/1`。
- 不修改 package/export/API baseline、VENDOR、policy、lock、source binding或任何领域 source。
- 不扫描全部 `packages/sdk/src/**` 来制造普通源码快照；只绑定实际消费的 plan/source/declaration/package/build anchors。
- 不把当前已存在的领域 source 文件自动升级为 public capability；current accepted plan仍是唯一 state truth。

### 2.2 Adeptify 迁移分类

本实现是 **project-owned clean-room governance/release replacement**：不复制 Adeptify 源码或文档正文，不新增 runtime dependency，不修改 VENDOR ledger。`VENDOR.md` 仅作为 current WO-005 scanner 的只读 provenance input；因此本 Action 分类为“行为替代、无 vendor-in”，无需新增 ITEM-30 登记。

## 3. 架构位置与调用链

本 Action 位于governance producer与consumer/release workflow之间：上游producer只提供current semantic truth，本Action拥有同一candidate的compile/pack/cross-binding与repository-external durable staging，下游只能消费重验通过的tarball/manifest/recipe/receipt。它不取得package、API、scanner或Host source owner。

### 3.1 Bootstrap/Product anchors

Builder从 repository root固定读取并在 success 前同序重读：

```text
.npmrc
package.json
pnpm-lock.yaml
pnpm-workspace.yaml
rust-toolchain.toml
tsconfig.base.json
packages/sdk/test/fixtures/item-01/export-manifest.v2.json
packages/sdk/package.json
packages/sdk/src/package-info.ts
packages/sdk/test/fixtures/item-01/package-integrity-policy.v1.json
docs/items/ITEM-30-adeptify-compat-migration/migration/VENDOR.md
```

每个 path必须是 repository内 normalized non-symlink regular file，root-to-leaf component不得是symlink或special file；每项有界读取，read前后及最终重读的可观察identity/bytes必须一致。Builder只执行 `git rev-parse HEAD` 获取 `sourceRevision`；不要求整个worktree clean，也不把未消费的普通source/test SHA作为开工门。

前七个bootstrap anchors必须满足以下current语义：private root固定`name=prologue/version=0.0.0-rc.1/packageManager=pnpm@11.9.0`及Node/pnpm engines；root devDependencies exact为`@tauri-apps/api=2.11.1,@tauri-apps/cli=2.11.4,@types/node=24.13.3,typescript=5.9.3,vitest=4.1.10`；workspace globs exact为`packages/*,examples/*,templates/ai-app/*,templates/app-adapter`且catalog同版本；`.npmrc`七项current安全配置保持exact；Rust为`1.96.0/minimal/rustfmt+clippy`；tsconfig保持Plan冻结的ES2024/NodeNext/strict flags；export manifest恰21行。Lock必须是v9，root importer将上述五项锁到exact版本，`packages/sdk` importer只含exact `@tauri-apps/api=2.11.1`，不得有workspace/path/git/link/url依赖；lock settings及完整resolution bytes进入本次digest，但不被当成已执行pnpm证明。

`BuildInput.packageName`固定`@prologue/sdk`，`BuildInput.packageVersion`取current `packages/sdk/package.json#version`，不能误取private root package version；`sourceInputDigests`按repository-relative path code-unit升序，`toolchainDigest`与`buildInputDigest`使用当前 `BuildInput/1` canonical preimage。仅校验当前 `process.versions.node=24.14.0`；pnpm/Rust/Tauri是配置identity，本 Action不执行它们。实际 compiler必须从 direct installed `typescript@5.9.3` 加载并核对版本。

### 3.2 Current candidate identity

Builder必须独立获得并交叉绑定：

1. current planner返回的 `EntrypointPlan/1` 与 emission receipt；plan恰21行，root `implemented/member source present`，其余20行 `unavailable`，`host/tauri`也是 unavailable；
2. current emitter在其自己要求的 canonical OS tmpdir直属 `prologue-entrypoints-*` root写exact generated overlay；builder在所有结局清理并证明absent。该短寿命compiler input root是accepted emitter contract所需的唯一staging-root例外，不是RC output；
3. pinned TypeScript 5.9.3从该overlay及exact source binding生成JS/declaration graph；zero diagnostic，所有entry target存在，unavailable row declaration member count只能为0；
4. `buildCurrentApiSurface({repositoryRoot})`返回current `ApiSurfaceReport/2`；`entrypointPlanDigest`、`declarationGraphDigest`、21 entry rows、每个declaration digest/member count与builder实际输出逐项相同；
5. tarball中的 `package/package.json` canonical semantics必须与current `packages/sdk/package.json`相等，包括exact `types`、optional exact `@tauri-apps/api=2.11.1` peer及peer meta。不得通过删字段、改peer或写第二份manifest让旧测试通过。

Builder compiler必须使用与current API producer相同的closed source/library boundary，只读21份generated TS、`packages/sdk/src/package-info.ts`、current SDK package JSON和`lib.es2024.d.ts`递归standard-lib closure；不得读取tsconfig、ambient `@types`、其他领域source、`dist`或filesystem-discovered module。Compiler options exact为`target=ES2024`、`module/moduleResolution=NodeNext`、`lib=[lib.es2024.d.ts]`、`rootDir=<candidate>/packages/sdk/src`、`outDir=<candidate>/dist`、`declaration=true`、`emitDeclarationOnly=false`、`declarationMap=false`、`sourceMap=false`、`strict=true`、`noUncheckedIndexedAccess=true`、`exactOptionalPropertyTypes=true`、`useUnknownInCatchVariables=true`、`verbatimModuleSyntax=true`、`skipLibCheck=false`、`noEmitOnError=true`、`types=[]`、`newLine=LF`、`composite/incremental=false`、`stripInternal=false`。任何diagnostic、unexpected read/write或非exact JS/declaration output为`PROVENANCE_INCOMPLETE`。

Current root-only tarball exact file set由plan/compiler graph推导：一个 `package/package.json`、21个public JS target、21个public declaration target，以及root implemented source所需的transitive `dist/package-info.js/.d.ts`；不得有 `package/native/**`、source map、`.ts`、test、fixture、lock、cache或额外file。若compiler graph改变，必须由plan/API exact rows重签后再构建，不能硬编码旧“43 entries”。

## 4. 技术逻辑

### 4.1 Module surface 与 errors

`scripts/build-sdk-rc.mjs` import时零fs、零child process、零stdout/stderr、零exitCode副作用。其implementation-facing named exports至少保留：

```js
export class BuildError extends Error {}
export async function buildSdkRc(input) {}
export function createBuildManifest(input) {}
```

`buildSdkRc`只接受plain data object，required own enumerable keys恰为 `scratchRoot/buildId`，可选 `abort/faultAt`；无accessor、symbol、extra key、class、array或Proxy trap。`scratchRoot`必须是caller已创建的repository外空real directory；`buildId`匹配`[A-Za-z0-9][A-Za-z0-9._-]{0,127}`。`abort`若存在，恰含real `AbortSignal`与 `cancel|timeout`；abort在visible commit前使staging保持failed/incomplete，commit后只允许完成reinspection，绝不反转verified bytes。`faultAt`只接受§6 fixture的exact crash point，用于trusted test在该durable window返回`STAGING_INCOMPLETE`并保留与process disappearance相同的non-publishable layout；production caller与CLI不得传入。

稳定 Build error code closed set沿用CTR：

```text
BUILD_INPUT_INVALID
PROVENANCE_INCOMPLETE
BUILD_NON_DETERMINISTIC
STAGING_INCOMPLETE
```

所有异常都重新签发fresh `BuildError`：`name/message/code`只含stable code，`retryable=false`，无`cause`、path、errno、command output、source/body/secret或stack detail。输入/Proxy trap、current input无效使用`BUILD_INPUT_INVALID`；plan/API/integrity/candidate cross-bind不完整使用`PROVENANCE_INCOMPLETE`；相同输入两次产物不同使用`BUILD_NON_DETERMINISTIC`；external path/write/cleanup/partial staging使用`STAGING_INCOMPLETE`。

Public `BuildError`实例不是可信brand。Module-private issued-error `WeakMap`只登记内部控制流错误；每个public API最外层catch只读取已登记code并重新抛出一份未登记、fresh canonical error。Caller注入的public/mutable/malicious/revoked error或任何introspection trap一律按当前surface generic code归一，不能raw rethrow或泄漏trap text。`ReleaseError`采用同一规则。

### 4.2 Deterministic pack 与 integrity

Pack只接受code-unit排序的exact candidate file table，生成单member gzip + USTAR、mtime/uid/gid/mode固定、gzip header固定、两个zero terminator且无trailing bytes。相同input在两棵隔离scratch的 tarball bytes必须完全相同。

Tarball写入staging后、生成SBOM前，必须调用current scanner：

```js
inspectPackage({
  tarballPath: stagedTarballPath,
  vendorRegistryPath: fixedCurrentVendorPath,
  dependencyPolicyPath: fixedCurrentPolicyPath,
})
```

只接受 `passed=true/truncated=false/findings=[]`，且report `tarballDigest`等于builder重算值。`integrityReportDigest = SHA256(canonical PackageIntegrityReport/1 bytes)`；不得使用fake registry、empty policy、virtual bundle或“scanner未抛错”代替passing report。

### 4.3 Canonical SBOM 与 `BuildManifest/2`

SBOM schema 1恰含以下keys；object key由canonical JSON排序，两个row array都按path code-unit严格升序且唯一：

```ts
type RcSbomV1 = Readonly<{
  schemaVersion: 1;
  packageName: "@prologue/sdk";
  packageVersion: string;
  sourceRevision: string;
  buildInputDigest: `sha256:${string}`;
  sourceInputDigests: readonly Readonly<{ path: string; digest: `sha256:${string}` }>[];
  toolchainDigest: `sha256:${string}`;
  entrypointPlanDigest: `sha256:${string}`;
  declarationGraphDigest: `sha256:${string}`;
  apiReportDigest: `sha256:${string}`;
  integrityReportDigest: `sha256:${string}`;
  tarballDigest: `sha256:${string}`;
  files: readonly Readonly<{ path: string; digest: `sha256:${string}` }>[];
}>;
```

`files`恰覆盖tarball内每个regular file，path使用去掉唯一`package/`prefix后的normalized ref。SBOM不含timestamp、absolute path、PID、tmp name、stdout、environment或source body。Bytes为canonical JSON + single LF；`sbomRef`是这些exact bytes的SHA-256。

`BuildManifest/2`恰为current Contract fields：

```ts
type BuildManifestV2 = Readonly<{
  schemaVersion: 2;
  packageName: "@prologue/sdk";
  packageVersion: string;
  sourceRevision: string;
  toolchainDigest: `sha256:${string}`;
  entrypointPlanDigest: `sha256:${string}`;
  declarationGraphDigest: `sha256:${string}`;
  apiReportDigest: `sha256:${string}`;
  integrityReportDigest: `sha256:${string}`;
  tarballDigest: `sha256:${string}`;
  sbomRef: `sha256:${string}`;
}>;
```

任一digest missing、格式错误、来自另一candidate或与actual bytes/report不等，均不得生成VERIFIED。Manifest schema 1、只含api/tarball/SBOM的旧candidate明确拒绝。

## 5. Contract

### CTR-ITEM-01-004

- **Surface：** Build identity / RC staging。
- **输入 / 输出：** current semantic `BuildInput/1`、EntrypointPlan/API/integrity candidate → byte-identical tarball、SBOM、`BuildManifest/2`、`CleanConsumerRecipe/2`、VERIFIED inspection与lease/CAS receipt。
- **稳定错误：** `BUILD_INPUT_INVALID`、`PROVENANCE_INCOMPLETE`、`BUILD_NON_DETERMINISTIC`、`RELEASE_VERSION_CONFLICT`、`STAGING_INCOMPLETE`。
- **Mock / 消费方：** deterministic source/compiler test seam；WO-007、WO-009与support tooling。Mock staging不得替代真实tarball/scanner/external-fs oracle。
- **版本：** BuildInput `1`、BuildManifest `2`、CleanConsumerRecipe `2`、内容寻址；current root-only cut无native。

### 5.1 `FX-ITEM-01-006` 静态 spec

Tracked `clean-consumer-v1.bundle.json`是project-owned `CleanConsumerRecipeSpec/1`，只冻结network-disabled dependency substitution、exact三份virtual file bytes与21行 current plan expectation；它不持久化sourceRevision、tarball或manifest动态digest，避免tracked fixture与Git revision形成循环。Fixture顶层恰含：

```text
schemaVersion=1
fixtureId=FX-ITEM-01-006
harnessEnvironment=node
network=disabled
dependencySubstitution
files
entrypointExpectations
```

`files` exact set为 `package.json, tsconfig.json, src/index.ts`，内容满足current Contract：唯一dependency为`file:./vendor/prologue-sdk.tgz`；strict ES2024/NodeNext/noEmit；root为唯一current implemented Node value import，其余20个unavailable specifier只作type import，禁止deep/workspace/link/git/url/Adeptify import。`entrypointExpectations`按specifier code-unit排序恰21行，每行exact keys为`specifier/plannedState/environments/expectedExecution/expectedCapabilityEvidence/reason`；current root行为是`implemented/passed/implemented/null`，其余20行是`unavailable/not_applicable/unavailable/ENTRYPOINT_SOURCE_UNAVAILABLE`，environment exact来自current plan。

Builder在external staging生成真正 `CleanConsumerRecipe/2`，填入同一candidate的buildManifest/API/plan/tarball digest、report declaration digest/member count与上述virtual bytes；`recipeDigest`使用current Contract preimage。它只作为WO-007 handoff，不在本WO install/typecheck/execute。

### 5.2 Staging layout 与状态

成功build目录exact regular-file set：

```text
VERIFIED
build-manifest.json
clean-consumer-recipe.json
sbom.json
prologue-sdk-<packageVersion>.tgz
```

构建开始先exclusive创建`INCOMPLETE`；tarball、SBOM、manifest、recipe与VERIFIED均用exclusive create + file/directory fsync，最后写canonical VERIFIED并移除INCOMPLETE。VERIFIED marker反向绑定tarball/SBOM/manifest/recipe digests。任一失败保留INCOMPLETE或写FAILED；同buildId不续写，不覆盖，不自动replay，新构建使用新buildId。

`scripts/release-staging.mjs` import同样零副作用，named exports恰为current release seam：

```js
ReleaseError
inspectStaging
acquirePublishLease
advanceReleaseFence
releaseLease
```

`inspectStaging`不信任marker：重读exact layout、canonical JSON、tarball/SBOM/manifest/recipe bytes，并从current repository再次构造BuildInput/plan/API report、对staged tarball再次运行current scanner；current Git HEAD必须等于manifest sourceRevision。只有重算的plan/graph/API/integrity/tarball/SBOM/manifest/recipe全部cross-bind，才返回`state=verified,publishable=false,eligibleForAuthorization=true`。因此revision/input变化后的旧staging稳定non-publishable并要求新build，不以旧marker续用。missing/incomplete/failed/corrupt/tampered均返回bounded non-publishable inspection；输入/path/I/O unavailable才抛`STAGING_INCOMPLETE`。

同package version lease以exclusive version directory作为winner fence；exact holder/build/digest重试可返回同一held record，其他竞争统一`RELEASE_VERSION_CONFLICT`。`advanceReleaseFence`持有exclusive update lock，先按expected lease digest做CAS，再重新调用`inspectStaging`；只有current verified exact candidate可从held进入publish_authorized并递增fence。stale CAS、terminal/released/quarantined/corrupt lease不可重开；本模块没有registry client，`publish_authorized`仍不等于published。

`ReleaseError`只暴露`PROVENANCE_INCOMPLETE | RELEASE_VERSION_CONFLICT | STAGING_INCOMPLETE`及retryable boolean，不泄holder/path/body/errno。CLI invalid argv在任一fs/read/hash前失败；stdout/stderr异步write failure归一为stable nonzero结局，不能产生成功receipt。

CLI exact shapes：builder只接受`--scratch <absolute-external-root> --build-id <safe-id>`；release CLI只接受`--command inspect --scratch <absolute-external-root> --build-id <safe-id>`或单独`--help`。Builder success stdout是single-LF canonical JSON，keys恰为`status/buildId/tarballDigest/sbomDigest/buildManifestDigest/cleanConsumerRecipeDigest`且无path；inspect stdout是bounded canonical inspection。普通失败stdout empty、stderr恰`<stable-code>\n`、exit 1。若stdout/stderr stream本身失败，child必须settle为nonzero且无unhandled raw error text；不要求在损坏的stream上再次写错误。

## 6. 行为与边界

- **Cancel/timeout：** visible VERIFIED前停止并保持non-publishable；cleanup不明覆盖原失败为`STAGING_INCOMPLETE`。
- **Crash：** 任一partial layout只有INCOMPLETE/FAILED或缺失必需file；restart不扫描续写旧buildId，只可inspect后以新buildId重建。
- **Tamper：** tarball/SBOM/manifest/recipe/VERIFIED任一byte或layout变化使inspection quarantined/corrupt，authorization失败。
- **Reproducibility：** 两个独立build可并行；相同immutable inputs的tarball/SBOM/manifest/recipe bytes及digests必须相同，scratch path与调度顺序不得进入preimage。
- **Lease concurrency：** 同version只一个holder；CAS fence单调递增，stale digest永不提交。
- **Final window：** 生成VERIFIED前最终同序重读所有repository inputs、artifact bytes与staging identity；任何drift零verified receipt。
- **Recovery：** release staging只观察durable bytes，不依据目录名或旧stdout猜成功；无法证明complete时保持non-publishable。

`release-crash-v1.json`是closed `ReleaseFaultSchedule/1`：顶层恰含`schemaVersion/fixtureId/crashPoints/tamperTargets/oracle`，`fixtureId=FX-ITEM-01-008`；`crashPoints` exact order为`after-incomplete,after-compile,after-tarball,after-integrity,after-sbom,after-manifest,after-recipe`，`tamperTargets` exact order为`tarball,sbom,manifest,recipe,verified-marker`。Oracle恰含`afterCrash={eligibleForAuthorization:false,publishable:false}`、`afterTamper`同值，以及`afterSuccessfulRebuild={status:"verified",byteIdenticalTarball:true}`。Test每个row必须实际执行并计数一次，不能只检查array shape。

## 7. 验收

### 7.1 Exact implementation allowlist

只允许修改以下五文件，均为`modify`：

```text
scripts/build-sdk-rc.mjs
scripts/release-staging.mjs
packages/sdk/test/governance/reproducible-build.test.ts
packages/sdk/test/fixtures/item-01/clean-consumer-v1.bundle.json
packages/sdk/test/fixtures/item-01/release-crash-v1.json
```

禁止修改package/lock/API baseline、WO-001/004/005 source/test/fixture、VENDOR/policy、任何领域/ITEM-02 source、roadmap、`node_modules`或生成repo-local output。测试临时文件只能在test-owned OS tmp roots，afterEach逐根`rm`并以`lstat=ENOENT`证明清理。

### 7.2 Fourteen acceptance cases

| Case | 触发 | 独立 oracle |
|---|---|---|
| `RC2-01` | import两module；invalid CLI argv矩阵 | import零副作用；argv在任一fs/hash/compiler前失败；exact bounded streams/exit |
| `RC2-02` | current package含`types/peerDependencies/peerDependenciesMeta` | accepted且tar manifest语义逐项等于current package；删/改/extra drift拒绝 |
| `RC2-03` | current planner/API root-only cut | exact 21 rows，root implemented，20 unavailable；host/tauri unavailable且native subtree absent |
| `RC2-04` | actual TypeScript emit与current API producer | plan/graph/report/declaration/member/digest逐项相等；custom empty replacement mutant失败 |
| `RC2-05` | 两棵隔离external scratch同输入构建 | tarball、SBOM、manifest、recipe bytes/digests全部相同；npm gzip/tar exact file set |
| `RC2-06` | current scanner检查built tarball | fixed current policy/VENDOR、zero findings、tarball digest相等、integrity digest进入SBOM/manifest |
| `RC2-07` | manifest任一identity missing/mixed/old schema1 | `PROVENANCE_INCOMPLETE`，无VERIFIED |
| `RC2-08` | repo-local/nonempty/symlink/special/escaping scratch或unsafe buildId | pre-write stable failure；worktree零dynamic output |
| `RC2-09` | cancel/timeout与release-crash fixture每个partial window | old build non-publishable；新buildId重建得到同一candidate digest |
| `RC2-10` | tamper tarball/SBOM/manifest/recipe/marker或增加extra entry | inspect为corrupt/quarantined且authorization失败 |
| `RC2-11` | 12 holders同version并发 | exact one held winner；其余`RELEASE_VERSION_CONFLICT`；exact winner retry idempotent |
| `RC2-12` | correct CAS后重放stale digest；released/authorized/quarantined/corrupt lease重开 | fence只递增一次，所有重开/旧digest稳定conflict |
| `RC2-13` | tracked spec与generated recipe mutations | spec exact三files/21 rows；runtime recipe五向identity、declaration/member与digest变异全失败；不执行consumer |
| `RC2-14` | malicious input/Error/Proxy、fake path/secret/errno/write failure | 只出现stable code/ref/digest；无raw body、absolute path、secret、stack/cause |

Test必须有14个top-level title且每个title实际到达所声明behavior；不能以fixture shape、mock tarball、path existence、marker existence或“某种throw”代替。现有offline npm install/20 node import case移出本suite，留给WO-007；本suite只验证recipe handoff。

### 7.3 Direct validation argv

所有命令`cwd=/Users/yijunwang/code/prologue`，不运行package manager、不联网、不写evidence/artifact目录：

```text
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/governance/reproducible-build.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --noEmitOnError --forceConsistentCasingInFileNames --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024 --types node,vitest --allowJs --checkJs --skipLibCheck false scripts/build-sdk-rc.mjs scripts/release-staging.mjs packages/sdk/test/governance/reproducible-build.test.ts
node scripts/generate-api-report.mjs --verify-baseline
node scripts/check-docs.mjs
```

Focused/strict/API/docs全部exit 0。Builder test中的真实 scanner pass是本次tarball integrity integration gate；不重复运行WO-003全仓architecture或WO-005的22-case/14-mutant acceptance。实现者另执行module import与两CLI invalid-argv direct probes；这些probe由RC2-01断言pre-FS与exact streams，不生成repo文件。

### 7.4 Definition of Done

- [x] 五文件scope内完成current correction；package current字段、planner/API/scanner接口均无旧版假设。
- [x] 14/14 cases、strict、API baseline与docs通过；无package-manager command。
- [x] `BuildManifest/2` exact 11 fields，SBOM/recipe/VERIFIED与真实tarball/scanner报告同candidate。
- [x] 两棵隔离root byte-identical；crash/tamper/concurrency/CAS/redaction全部fail closed。
- [x] worktree无动态tarball/SBOM/manifest/recipe/staging/lease/cache；测试tmp roots证明absent。
- [x] 普通代码审查确认未改变public package/API capability state、VENDOR/policy或ITEM-02 owner。

## 8. 失败与恢复

- 开工前若current owner path/schema/semantic validator不满足，零实现写入并报告exact blocker；不得改package/lock/API/scanner来制造通过。
- 实现或测试失败时只保留五文件scoped diff供检查；dynamic external roots必须清理，无法证明清理则报告`STAGING_INCOMPLETE`。
- 已存在partial staging只能inspect为non-publishable；不得在同buildId续写、删除持久lease后重抢或根据旧stdout恢复。
- 若实际实现要求改变public Contract、entrypoint capability state、scanner wire、staging状态机或owner，停止并先发ITEM-01 design revision。

## 9. 开工顺序

1. 读取本revision与current五candidate，确认页首`ready/ready`、exact allowlist和shared diff；不要运行install或改package/lock。
2. 先修current input/API/scanner binding：接受current package exact字段，删除旧raw pin/full-source scan/corepack工具探测与fake integrity inputs。
3. 改为current planner/emitter + TypeScript + `buildCurrentApiSurface`的单一candidate链，再签`BuildManifest/2`。
4. 更新release inspector为schema2 + recipe exact layout，保持lease/CAS API与non-publish边界。
5. 把tracked clean fixture改成静态spec、扩充crash/tamper schedule；将test改成14个真实case并删除WO-007 offline install执行。
6. 运行§7.3一次；检查exact五文件diff、whitespace与repo动态output absent。
7. Handoff只报告五文件diff、14/14、strict/API/docs结果、生成物产品digests、tmp cleanup和未决项；不报告普通source SHA、全树snapshot、evidence包或执行者身份。

若实现必须修改 package/export/source-binding、API report wire、scanner wire、BuildManifest字段、staging状态机、public Contract或第五文件之外owner，立即停止并请求ITEM-01 design review；不能在产品代码里猜新语义。
