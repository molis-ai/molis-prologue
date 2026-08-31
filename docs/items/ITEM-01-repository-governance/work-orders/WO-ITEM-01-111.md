# WO-ITEM-01-111 actual-tarball private graph 与 createRuntime Gate 0

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior | `ITEM-01` / `ACT-ITEM-01-111` / `CTR-ITEM-01-125` / `BEH-ITEM-01-107` |
| 设计修订 | `3` |
| 设计状态 | `ready` |
| 执行状态 | `blocked` |
| 当前 blocker | `WO-ITEM-01-112`已`ready/done/accepted`。focused=`39/39`，RC2-06真实tarball scan通过，frozen full=`13/14`。剩余RC2-10=`TEST_EMITTER_CREATION_NOT_OBSERVED`：`prepareCurrentCandidate`在`mkdtemp(prologue-entrypoints-)`前捕获546 sources，30s wait不够。 |
| Design review | revision 1 `REJECT 0/5/1`；revision 2 `REJECT 0/1/0`；revision 3 fresh `ACCEPT 0/0/0` |
| Implementation review | pending |
| Milestone / 风险 / 完成等级 | `M2` / `A`（release artifact、build provenance、installed-package execution、public→private composition 首跳）/ `功能可用 Gate 0` |
| 直接前置 | `WO-ITEM-01-107`、`WO-ITEM-01-110`、`WO-ITEM-01-112`均已`done/accepted` |
| 后继 | `WO-ITEM-01-109` external consumer proof及M2 Host/Provider、成功Runtime、restart/recovery收口 |
| 迁移分类 | `全新实现`；vendor copy=`0` |

当前implementation candidate保留在shared dirty worktree，不回滚、不拆散。Focused组合门=`39/39`，真实graph=`546 sources / 609 tar paths / 1138 SBOM source-input rows`。`WO-ITEM-01-112`已accepted，RC2-06真实tarball scan通过，ancestor `input-window`误杀已消除。frozen full=`13/14`；RC2-10两次复现`TEST_EMITTER_CREATION_NOT_OBSERVED`，不是scanner retry/sleep/ignore。

## 1. 功能与目标

当前真实RC tarball可被仓库外clean consumer离线安装，public root import也能成功；但root `createRuntime()`延迟导入`./composition/m2-runtime.js`，builder只打包generated entrypoints、`package-info`与九个其余P0 source outputs，tarball exact只有63 files且不含`dist/composition/m2-runtime.js`。2026-08-31真实复现为：root输出`@prologue/sdk / function`后，`await createRuntime(null)`失败`ERR_MODULE_NOT_FOUND`。

完成后，repository-external clean consumer从真实RC tarball离线安装，只经`@prologue/sdk` public root调用`createRuntime(Object.freeze({}))`，必须真实加载`dist/composition/m2-runtime.js`及其完整compiler-reachable private package graph，并稳定拒绝`RUNTIME_OPTIONS_INVALID`。这证明发布物的public→private第一跳成立，称为actual-tarball **Gate 0**。

非目标：不创建成功Runtime，不执行Host handshake、Provider网络、Session/Operation副作用、crash/restart或reconciliation；不修改Elsewhere/FlyLeaf或其他live consumer；不改变public export、10-binding plan、API Report、package manifest/lock、native bundle、wire/schema、stable error或M2/M3 milestone状态。Gate 0通过不等于M2完成或`consumer_proven`。

## 2. 必要背景与系统边界

调用链当前是：

```text
@prologue/sdk root
→ dist/index.js
→ dist/package-info.js#createRuntime
→ dynamic import ./composition/m2-runtime.js
→ missing from actual tarball
→ ERR_MODULE_NOT_FOUND
```

`scripts/build-sdk-rc.mjs#compileCandidate`的closed compiler只接收21个generated sources、`package-info.ts`与九个其余P0 sources；rootNames和expected outputs同样限制该集合。`createCurrentCandidateUnchecked`随后只把这份public outputs map写入package。`scripts/test-clean-consumer.mjs`对root child只核验`PACKAGE_NAME/SDK_VERSION`，没有调用`createRuntime`，因此现有RC与clean-consumer门可以假绿。

accepted `WO-ITEM-01-110`的真实strict program已证明`composition/m2-runtime.ts`当前可达546个SDK production `.ts` source且syntactic/semantic diagnostics为0。该图唯一外部module declaration输入是pinned optional peer `@tauri-apps/api/core.d.ts@2.11.1`；它只参与编译，不进入tarball。Private graph由一个closed JS-emit Program生成：每个reachable source产生一个`.js`，新增546 outputs；独立测试oracle另用`noEmit` Program重算source set与diagnostics。与现有63 paths互斥union后，current tarball exact为609 paths。private `.d.ts`不打包，public declaration/API truth继续只属于现有31 declarations。测试不手写546文件清单或mutable digest。

## 3. 架构位置与调用链

```text
HEAD-tree packages/sdk/src path authority
∩ current filesystem exact-set parity
→ identity-bound candidate/compiler captures
→ closed private compiler host
→ exact root composition/m2-runtime.ts
→ zero-diagnostic 546-source reachable graph
→ 546 private .js outputs

existing public compile map（62 dist outputs）
+ private output map（546，path-disjoint）
+ package/package.json
→ deterministic 609-path tarball / SBOM / integrity report
→ external offline install
→ public root createRuntime({})
→ RUNTIME_OPTIONS_INVALID + runtime child zero output
```

Public entrypoint planner、API Report与private runtime packaging是三个不同owner。Public API cross-binding只能消费原public output map；private graph不得混入31-declaration API Report。RC builder拥有二者的closed capture、path-disjoint union和tarball provenance；clean consumer拥有真实installed-package Gate 0观察。

## 4. 技术逻辑

1. Private source path权威固定为BuildInput已捕获`sourceRevision`的immutable Git tree，不是每次重解析的mutable `HEAD`、index或工作区自行猜测。Builder先以既有exact `git rev-parse HEAD`捕获并校验`sourceRevision`，再在2秒/8 MiB上限内只允许新增一类read-only Git child：`git ls-tree -r -z --full-tree <sourceRevision> -- packages/sdk/src`；`<sourceRevision>`必须是刚捕获的40或64位lowercase hex，禁止再传`HEAD`或caller tree-ish。Parser只接受NUL-separated `100644 blob <40|64 lowercase hex>\tpackages/sdk/src/<safe>.ts`，要求code-unit严格递增、无重复，其他mode/type/path或越界输出都是`BUILD_INPUT_INVALID`。这一条精确例外只supersede`CTR-ITEM-01-004`的“只运行`git rev-parse HEAD`”child allowlist；其他Git command仍禁止。
2. Builder用`readdir({withFileTypes:true})`在同一`packages/sdk/src`根内做deterministic recursive walk，只接受regular、非symlink、safe relative `.ts`。初始以`ls-tree <sourceRevision> + filesystem walk`建立窗口；VERIFIED前要求当前`git rev-parse HEAD === sourceRevision`，并重跑同一`ls-tree <sourceRevision> + filesystem walk`。两次tree rows/path set必须完全相等，且每次filesystem set都必须等于该immutable tree；因此HEAD-tree path新增/删除、filesystem新增/删除、untracked source、symlink/special/path escape或list drift都在emit/VERIFIED前`PROVENANCE_INCOMPLETE`。Index明确不是authority且不读取；index-only变化不参与build。同path的tracked working-tree修改允许参与build，但必须由下述captured bytes与identity绑定。
3. 初始path-set中的全部SDK source先通过existing bound-read安全capture，再放进无repository fallback的virtual compiler host；合计上限64 MiB。Private root唯一固定为`packages/sdk/src/composition/m2-runtime.ts`。Builder只有一个emit Program：`ES2024 + DOM + DOM.Iterable / NodeNext / strict / noUncheckedIndexedAccess / exactOptionalPropertyTypes / useUnknownInCatchVariables / verbatimModuleSyntax / isolatedModules / types=[] / skipLibCheck=false / declaration=false / emitDeclarationOnly=false / sourceMap=false / declarationMap=false / noEmitOnError=true`。独立test oracle使用同根、同resolution/strict options且`noEmit=true`，不共享builder的source/output期望表。
4. Compiler host只额外读取exact TypeScript 5.9.3 lib roots `lib.es2024.d.ts/lib.dom.d.ts/lib.dom.iterable.d.ts`及其`/// <reference lib>` closure、SDK `package.json`，以及从canonical real package root解析的`@tauri-apps/api@2.11.1/package.json + core.d.ts`；其他external module为0。peer declaration仅用于解析两处dynamic import，不打包、不证明Tauri Host安全。
5. Emit Program必须从唯一root推导current exact 546个repository source，pre-emit与emit diagnostics=0；输出必须恰为每reachable source同relative stem的一个`.js`，current546项，无`.d.ts`、map、JSON、native或额外文件。漏root、漏直接/深层dependency、全树glob输出或额外external module均fail closed。
6. 现有public compiler、62-output map、31-declaration API Report与10-binding identity保持byte-identical。`verifyApiCrossBinding`仍只接收public map；private JS map先独立验证，再要求与public map path交集为0，最后union进package。current package总路径固定`1 + 62 + 546 = 609`。
7. Existing `BuildInput/1.sourceInputDigests`与SBOM schema不变，但其exact sorted rows扩展为：原有7个public anchor rows；`packages/sdk/package.json`的repository-relative row；一个logical `build-input/sdk-src-head-tree.v1` row（digest绑定已解析的mode/blob oid/path canonical rows）；全部初始SDK candidate source的repository-relative path/byte digest；以及不暴露绝对路径的`toolchain/typescript/5.9.3/lib/<basename>`和`toolchain/tauri-api/2.11.1/{package.json,core.d.ts}`logical rows。所有SDK/compiler-only bytes、realpath、component/file identity在编译后和VERIFIED前重读必须与初始相等；sourceRevision、HEAD-tree rows和filesystem set亦必须不变。tarball digest、SBOM file rows、integrity report和VERIFIED marker继续绑定最终union，不新增第二manifest/evidence或absolute path。
8. Clean consumer root child除既有identity检查外，必须执行`await sdk.createRuntime(Object.freeze({}))`并在child内catch；只有rejected error的`code === "RUNTIME_OPTIONS_INVALID"`且runtime child `stdout/stderr` exact 0 bytes时Gate 0才成功。runtime child的bounded-output mode与install/typecheck的既有bounded-ignore mode分开。resolve/import-only、成功返回、`ERR_MODULE_NOT_FOUND`、其他错误、stdout/stderr任何输出（包括绝对路径/canary/secret）或未执行call均=`CLEAN_CONSUMER_RUNTIME_FAILED`且不签passed receipt。
9. `consumeCandidate`作为非package-public的controlled test seam从runner module导出，CLI仍先做完整identity validation后才调用它；该seam的责任起点明确在locator/SBOM/manifest identity验证之后。Missing-root/deep runtime mutants必须从真实package map重打一份deterministic、结构自洽的gzip/tar bytes，通过该seam在repository-external scratch真实安装；install/resolution/typecheck的distinct errors未出现、canonical root又是首个runtime row，最终exact `CLEAN_CONSUMER_RUNTIME_FAILED`才证明已到达root child。Deep mutant固定删除`package/dist/agent/core/application/start-agent.js`，其runtime import chain是`m2-runtime.js → agent/core/index.js → application/start-agent.js`，不用可被TS擦除的type-only path。另用command-spy mutant证明root child确实包含`createRuntime` call，import-only替换不能通过。

## 5. Contract

### CTR-ITEM-01-125

- **Surface：** internal RC private-graph compiler/package union与existing external clean-consumer root execution；public specifier、export map、CLI argv及artifact wire不变。
- **输入 / 输出：** exact HEAD-tree SDK source path authority + initial/final filesystem parity + identity-bound current source/compiler bytes → public 62 outputs与private 546 JS outputs的path-disjoint union；加`package.json`后actual tarball exact 609 paths。external offline installed root `createRuntime({})` → rejected error `RUNTIME_OPTIONS_INVALID`、runtime child零输出并把root row记为passed。
- **稳定错误：** builder沿用`BUILD_INPUT_INVALID/PROVENANCE_INCOMPLETE/BUILD_NON_DETERMINISTIC/STAGING_INCOMPLETE`；installed Gate 0错误沿用`CLEAN_CONSUMER_RUNTIME_FAILED`。public runtime仍产出`RUNTIME_OPTIONS_INVALID`。不新增error或改变precedence。
- **Mock / 消费方：** independent `noEmit` TypeScript graph oracle、RC reproducibility/integrity/SBOM tests、HEAD-tree/filesystem-set与compiler-input identity mutants、经controlled `consumeCandidate` seam真实安装的structurally coherent missing-root/deep tar mutants、import-only/output-canary command mutants、real repository-external offline installed clean consumer。source import、Memory Host或同进程调用不替代actual tarball。
- **版本：** `1`。本条只supersede`CTR-ITEM-01-122`中“十组private P0 `.js/.d.ts`即exact tarball private closure”的陈述，并只为private source authority在`CTR-ITEM-01-004`的read-only Git child allowlist中新增上述exact `ls-tree <captured sourceRevision>`；禁止用mutable `HEAD`作该child的tree-ish。保留其10 implemented / 11 unavailable、21 public entrypoints、31 public declarations、plan/API identity、Node九行执行、native absence、wire/staging/error全部语义。Private graph固定JS-only；BuildInput/SBOM schema不变，不增加第二事实源。

## 6. 行为与边界

正常build继续deterministic、external scratch only、precommit verify与INCOMPLETE/VERIFIED状态机不变。Private graph capture/compile是pure build输入阶段，不执行SDK代码；Gate 0在fresh child执行，但invalid closed input必须在Host/Store/Provider I/O前拒绝。两次相同source/toolchain输入产生byte-identical tarball与artifact refs。

安全：禁止workspace/deep-import consumer、repository fallback、index代替HEAD-tree authority、untracked source、symlink/path escape、arbitrary external declarations和diagnostic suppression；optional Tauri peer只作为exact compiler declaration输入且其bytes/identity必须绑入existing provenance。runtime child必须零输出，不向parent透出error/path/secret。并发/恢复沿用现有builder lease、durable staging与consumer cleanup；任一capture、path set或artifact漂移不产出VERIFIED/pass receipt。无数据迁移与外部补偿。

允许修改：

```text
scripts/build-sdk-rc.mjs
scripts/test-clean-consumer.mjs
packages/sdk/test/governance/reproducible-build.test.ts
packages/sdk/test/governance/clean-consumer.test.ts
packages/sdk/test/governance/actual-tarball-runtime.test.ts
packages/sdk/test/item-01/m2-installed-consumer.test.ts
docs/items/ITEM-01-repository-governance/README.md
docs/items/ITEM-01-repository-governance/plan.md
docs/items/ITEM-01-repository-governance/contract.md
docs/items/ITEM-01-repository-governance/behavior.md
docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-111.md
docs/items/ITEM-01-repository-governance/roadmap.md
```

禁止修改`packages/sdk/src/**`、`packages/sdk/package.json`、root package/lock、generator、API Report generator/baseline、integrity scanner/policy、release staging、GOAL、Host/Rust、其他Item/WO、live consumer checkout与`.pnpm-store/`。若实现需要改变public/API/wire/package/native/runtime状态机或新增外部dependency，停止并返回设计。

## 7. 验收

1. Exact `rev-parse`、`ls-tree <captured sourceRevision>` parser与filesystem walker闭合immutable revision-tree authority；initial/final path set与当前HEAD均绑定同一`sourceRevision`。Malformed/oversize/timeout Git output、在`rev-parse`与`ls-tree`两个child边界切换HEAD、把mutable `HEAD`错用为tree-ish、revision-tree path add/remove、filesystem path add/remove、untracked source、symlink/special/path escape及final re-list drift mutants全部在VERIFIED前失败；同path字节变化由capture window单独杀死，index-only变化不读取且不冒充authority。
2. Independent real-filesystem `noEmit` strict Program与builder唯一closed JS-emit Program都以m2-runtime为唯一root，current graph=546 SDK sources、diagnostics=0；source set与546 JS outputs exact相等，private `.d.ts`输出为0，只有exact pinned Tauri core declaration作为external module。
3. SDK source、TypeScript lib closure、Tauri package/core declaration与logical sourceInput rows/digests exact相等，不含absolute path；compiler-only byte/inode/realpath/component及HEAD-tree row在final window不变。Private graph root、代表性direct dependency和deep dependency均存在；删除任一source、加unreachable source output、用all-tree glob打包、注入第二external module，或交换compiler-only bytes/inode/realpath的mutant均在VERIFIED前失败。
4. Existing public output map仍62、public declarations仍31，plan/API digest与baseline不变；private outputs不进入API Report且与public paths交集为0。actual tar exact609，SBOM package-file rows同集合、private `.d.ts`、native与source maps为0。
5. Real builder CLI产生VERIFIED candidate；real clean-consumer从caller提供的repository-external root离线安装。21 resolution/typecheck与既有9个Node rows保持；root child真实调用`createRuntime({})`，只接受`RUNTIME_OPTIONS_INVALID`且stdout/stderr exact 0 bytes。基于真实package map重打的structurally coherent tar mutants分别删除`package/dist/composition/m2-runtime.js`与`package/dist/agent/core/application/start-agent.js`；它们通过identity验证之后的controlled seam，必须完成install/resolution/typecheck并在首个runtime root child得到exact `CLEAN_CONSUMER_RUNTIME_FAILED`。import-only、stdout、stderr、absolute-path与secret-canary mutants均必须被同一stage杀死。
6. Focused/reproducible build、strict private-root、M2/M3 mandatory gate、typecheck、architecture、write-owner、API baseline、docs与diff通过。review前对照preflight的`git status --short --untracked-files=all`，本WO新增/修改的path set必须是allowlist子集，既有`.pnpm-store/`保持未修改且不stage；checkpoint exact-stage后`git diff --cached --name-only`必须恰为本WO的accepted files，两阶段`diff --check`都为0。existing ITEM-01/04 full八项历史baseline若同集合保留，只诚实记录，不跨scope修复或声称repository full green。
7. fresh scoped A级implementation review=`ACCEPT`且Blocker/P1=`0/0`；协调者同步WO/Item/roadmap并创建allowlist-only本地checkpoint。

```bash
node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-01/m2-composition-private-root-strict.test.ts \
  packages/sdk/test/governance/clean-consumer.test.ts \
  packages/sdk/test/governance/actual-tarball-runtime.test.ts \
  --maxWorkers=1 --fileParallelism=false

node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/governance/reproducible-build.test.ts \
  --maxWorkers=1 --fileParallelism=false

node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false
node scripts/verify-m2-gate.mjs
node scripts/verify-m3-gate.mjs
node scripts/check-architecture.mjs --verify-only
node scripts/check-write-owners.mjs
node scripts/generate-api-report.mjs --verify-baseline
node scripts/check-docs.mjs
git status --short --untracked-files=all
git diff --check -- scripts/build-sdk-rc.mjs scripts/test-clean-consumer.mjs packages/sdk/test/governance/reproducible-build.test.ts packages/sdk/test/governance/clean-consumer.test.ts packages/sdk/test/governance/actual-tarball-runtime.test.ts packages/sdk/test/item-01/m2-installed-consumer.test.ts docs/items/ITEM-01-repository-governance/README.md docs/items/ITEM-01-repository-governance/plan.md docs/items/ITEM-01-repository-governance/contract.md docs/items/ITEM-01-repository-governance/behavior.md docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-111.md docs/items/ITEM-01-repository-governance/roadmap.md
# coordinator exact-stage后：
git diff --cached --name-only
git diff --cached --check
```

## 8. 失败与恢复

任一private graph诊断、HEAD/path-set/capture/compiler-input漂移、external declaration越界、public/private collision、output/tar/SBOM不一致或Gate 0非exact错误/非零输出都停止构建，不写VERIFIED。失败candidate按existing FAILED/INCOMPLETE规则处理，同buildId不续写；consumer失败按existing cleanup规则删除scratch，cleanup失败仍优先`CLEAN_CONSUMER_CLEANUP_FAILED`。本WO只有build artifact与临时consumer I/O，无用户数据迁移；accepted checkpoint可完整回滚。

## 9. 开工顺序

1. revision 1 `REJECT 0/5/1`后闭合compiler mode、tree/path-set authority、compiler-input provenance、runtime-stage coherent mutants、zero-output oracle与exact allowlist；revision 2 `REJECT 0/1/0`定位`sourceRevision`/mutable HEAD tree竞态，revision 3将所有`ls-tree`绑定已捕获revision并获fresh scoped A级design review=`ACCEPT 0/0/0`。Implementation candidate已完成focused门，但full gate暴露`WO-ITEM-01-112` scanner foreign blocker；correction accepted前暂停验证与实现收口。
2. 单一writer先实现private source authority/capture/closed compile和独立graph oracle，保持public compile/API map不变。
3. 完成path-disjoint package union、sourceInput/SBOM/final-window与RC exact path tests。
4. 最后强化clean consumer root child的real `createRuntime({})` Gate 0，并加入coherent missing-root/deep、import-only与output-canary mutants。
5. 跑focused→real RC/clean consumer→M2/M3 gates→static/governance；fresh A级implementation review清零Blocker/P1。
6. 协调者同步状态并创建精确本地checkpoint；不push、不修改live consumer。
