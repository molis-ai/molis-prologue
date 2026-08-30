# WO-ITEM-01-107 RC incremental-cut 与 clean-consumer Contract 回归纠偏

> revision 3 保留 revision 2 fresh `ACCEPT 0/0/0` 的全部边界，并纳入实现后首次完整RC门揭开的RC2-05旧tarball文件表：current 10-binding生成入口会依赖对应10份内部P0 JS/declaration，existing builder已正确打包，测试必须exact验收这31份declaration闭包而不能继续沿用legacy-4辅助文件表。actual package/public/API/wire不变。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior | `ITEM-01` / `ACT-ITEM-01-107` / `CTR-ITEM-01-122` / `BEH-ITEM-01-104` |
| 设计修订 | `3` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 当前 blocker | 无 |
| Design review | revision 1 `REJECT 1/4/1`；revision 2 fresh `ACCEPT 0/0/0`；revision 3 fresh `ACCEPT 0/0/0` |
| Implementation review | first `REJECT 0/1/0`；plan-row authority correction后fresh `ACCEPT 0/0/0` |
| Milestone / 风险 / 完成等级 | `Runtime Core / M8 release gate 回归收口` / `A` / `内部完整恢复` |
| 前置 | `WO-ITEM-01-004`、`006-A`、`007`、`019`、`102`～`106` 均 `done/accepted` |
| 后继 | 恢复 M2/M3 mandatory observation、M8 RC build 与 clean installed-package consumer 的可信绿基线 |
| 迁移分类 | `全新纠偏`；vendor copy=`0` |

## 1. 功能与目标

当前 `main@cef135a4` 的 live M2/M3 composition 已恢复，但 release 主链仍红：entrypoint focused 为 `4/18`，reproducible-build 为 `2/14`，clean-consumer focused 为 `2/10`。多数 RC case 在目标 fault 前被 `BUILD_INPUT_INVALID` 遮蔽，clean consumer则先被 `CLEAN_CONSUMER_RECIPE_INVALID` 遮蔽。

实现后首个完整RC门进一步证明：producer/fixture恢复后RC2-03与clean-consumer均通过，RC2-05才到达既有exact tarball文件闭包断言；该断言只列出legacy-4的`package-info/function/model/session`内部P0 JS/declaration，遗漏current app-data、M3 trio、testing与host-tauri六组内部P0 JS/declaration。实际tarball的新增12条正是10个generated facade在运行时/类型解析所需的私有依赖，且API digest、plan digest、native absence均保持。本revision只修正该exact测试oracle；不删除实际依赖、不增加public export或native文件。

完成后：

- generator 的 accepted `4 / 5 / 8 / 9 / 10` source-binding cuts 均可 `createEntrypointPlan → emitEntrypoints`；
- current CLI/build仍固定exact 10-binding，构建真实deterministic RC tarball；
- clean consumer从该tarball离线安装、21入口resolution/typecheck，并只执行 `implemented ∩ node`；
- `@prologue/sdk/host/tauri` 在Node harness中为 `not_applicable / implemented / ENVIRONMENT_NOT_EXECUTABLE`，不是unavailable或passed；
- current 10-binding plan/API identity byte-for-byte不变。

非目标：不实现`artifact`、不制造11-binding cut、不解锁01-012/01-008、不publish、不改public export/API Report/package/lock、Entrypoint/Build/Recipe wire版本、staging/lease/CAS、错误闭集或Host命令。

## 2. 必要背景与系统边界

### 2.1 Producer / emitter 自相矛盾

`6f1c1ce7` 首次引入：`sourceRefsForSpecifier` 对agent/tool/permissions无条件返回ref。4/5-binding输入中三者digest是空字符串，planner仍把它们判为unavailable，却生成带空digest的`sourceRefs`；emitter按accepted closed plan规则要求unavailable行`sourceRefs=[]`，于是拒绝producer自己的plan。修复只把这三项与app-data/testing/host一致地按non-empty digest发ref；不得放宽emitter validator。

旧4-binding pin由该非法plan导出。本WO用独立preimage oracle重签合法4-cut：

```text
generationIdentityDigest = sha256:20fd64b97ef787e1517c7efc1bc79f5401265267bc650c4747a9c07cee842f5c
planDigest               = sha256:32bf8bd42759ff1b49124fab8e21d16889c5ae36d1a1bdbf6eb91bd0fcbc3705
```

这只supersede `CTR-ITEM-01-119` 的legacy 4-binding bug-derived pin，不改写`WO-ITEM-01-104`历史。current 10-binding必须继续为：

```text
planDigest   = sha256:60186c73b3627193fc4d77bc7b084021a6b956692c9f0a771ccf7c0a10c7d3ee
api digest   = sha256:056a659da11776a59ed835d1fe718169a938c84243c65471454cf446a6c6150b
compatDigest = sha256:59a9313ec2960f02390532af6ced70c34135df16e94978f93d61baf5a83c11c1
```

### 2.2 Current cut、fixture 与 environment 语义漂移

`fa0920fb`把current cut从8升为9，`cd8be69b`再升为10；tracked `FX-ITEM-01-006`仍停在8。Builder因此在真实provenance/fault前拒绝fixture。更关键的是，builder和runner都未完整实现accepted clean-consumer Contract：`implemented`不等于Node可执行。Tauri-only host必须resolution/typecheck passed，但execution not_applicable，reason必须是`ENVIRONMENT_NOT_EXECUTABLE`。

唯一派生表为：

| plan state / environment | execution | capability evidence | reason |
|---|---|---|---|
| `implemented` 且含`node` | `passed` | `implemented` | `null` |
| `implemented` 且不含`node` | `not_applicable` | `implemented` | `ENVIRONMENT_NOT_EXECUTABLE` |
| `unavailable` | `not_applicable` | `unavailable` | `ENTRYPOINT_SOURCE_UNAVAILABLE` |

## 3. 架构位置与调用链

```text
4/5/8/9/10 source bindings
→ createEntrypointPlan（state与sourceRefs同源）
→ emitEntrypoints（closed plan validation）

current exact 10-binding source truth
→ buildSdkRc / CleanConsumerRecipe/2
→ test-clean-consumer candidate validation
→ external offline install
→ 21 resolution + declaration typecheck
→ only implemented ∩ node child execution
→ bounded clean-consumer receipt
```

Generator拥有source-ref一致性；builder拥有tracked spec到durable recipe的派生；clean-consumer拥有recipe/plan/observed receipt validation。三层不得各自发明不同的implemented/executable规则。

## 4. 技术逻辑

1. `sourceRefsForSpecifier`只在对应canonical digest为non-empty string时给app-data、M3 trio、testing、host各一条canonical ref；unavailable条目始终零ref。M3 agent/tool/permissions仍all-or-none，partial trio继续`ENTRYPOINT_SOURCE_BINDING_INVALID`。
2. entrypoint测试保留legacy 4-binding兼容基线并更新tracked `PACKAGE_INFO_TEXT`与本页完整exact pin表；新增4/5/8/9/10独立输入矩阵，每个cut都重算preimage、检查implemented恰等于bindings、unavailable ref为空，再真实emit。10-cut pin不得变化。
3. architecture oracle只把legacy 4-cut改到本页新pin；10-binding API oracle与report baseline不动。
4. `FX-ITEM-01-006`同步到current 10：testing=`implemented/passed/implemented/null`；host/tauri=`implemented/not_applicable/implemented/ENVIRONMENT_NOT_EXECUTABLE`；其余11个仍unavailable。embedded `src/index.ts`必须与tracked example exact相同，并以`keyof Testing.TestingP0PartialV1` / `keyof TauriHost.HostTauriP0PartialV1`分别检查type-only key `createMemoryHost` / `createTauriHost`；禁止新增或调用同名value export。
5. builder在spec validation与recipe generation两处都用上表；runner在recipe validation、execution-plan derivation/validation与expected execution set处使用相同纯规则。不得以specifier名称硬编码host特例，也不得让recipe传入execution allowlist。
6. installed consumer在canonical row order为exact 9个`expectedExecution=passed`入口分别启动独立Node child并import该行specifier；root child额外核验PACKAGE_NAME/SDK_VERSION。只有对应child成功才记录passed；host与11个unavailable零spawn。任一非root Node entry import失败归一`CLEAN_CONSUMER_RUNTIME_FAILED`且不签receipt。测试必须以mutation-sensitive command probe证明至少一个非root child真实执行、exact 9次且host trap不触发，不能只读取自产receipt。
7. `reproducible-build.test.ts`把RC2-03 title/current expectation同步为10 implemented、11 unavailable、host type-only implemented且native subtree absent；同时只扩充`expectedTarPaths`的internal P0 dependency闭包，使RC2-05 exact包含app-data/agent/tool/permissions/testing/host-tauri各自`.js + .d.ts`。`emittedCandidateInput()`与RC2-04等使用的legacy 4-cut mutant/input保留；其余negative/tamper/fault/recovery oracle不得改expected来迁就实现。

## 5. Contract

### CTR-ITEM-01-122

- **Surface：** internal `createEntrypointPlan/emitEntrypoints`、RC fixture→recipe派生与clean-consumer execution-plan/receipt seam；public package、current RC CLI/wire不变。
- **输入 / 输出：** accepted 4/5/8/9/10 source-binding cut → internally consistent plan与emission；current exact 10 plan + API/build/fixture → CleanConsumerRecipe/2；Node harness → 21个resolution/typecheck rows与9个由独立child实际成功后签发的passed execution rows，host/tauri为implemented但not_applicable。
- **稳定错误：** 沿用`ENTRYPOINT_INPUT_INVALID/ENTRYPOINT_PLAN_INVALID`、`BUILD_INPUT_INVALID/PROVENANCE_INCOMPLETE`、`CLEAN_CONSUMER_RECIPE_INVALID/CLEAN_CONSUMER_EXECUTION_SET_MISMATCH`等现有闭集；不新增或放宽precedence。
- **Mock / 消费方：** independent digest oracle、5-cut真实emitter矩阵、RC2-03 current-cut与RC2-05 exact current private dependency closure、其余unchanged reproducible-build fault/recovery oracle、tracked fixture/example parity、real external offline installed-package consumer；synthetic clean-consumer test不替代真实install。
- **版本：** `1`。本条只supersede `CTR-ITEM-01-002` 的legacy-4 exact-pin段与`CTR-ITEM-01-119`的legacy-4 generation/plan pins；保留二者其余语义及119的10-binding plan/API/report/compatibility identity。current host/tauri只是type-only、non-Tauri-capable binding：RC tarball继续无`package/native/**`，不声称Tauri runtime/security；后继只有value facade+native bundle均满足既有Contract后才能称Tauri-capable。改变current 10 cut/public API/wire、制造11-cut、把Tauri-only当Node passed/unavailable或放宽closed validation均为breaking并超出本WO。

Corrected legacy-4 exact pin表：

| pin | digest |
|---|---|
| manifest | `sha256:2b898d6c7ecb4ce94f5415dec7a55c1fa91f2b4e21d08bd0e7891edb6653298b` |
| package | `sha256:1740f9a45a21a27b426198979bbfad33d10da371d4d85fb2652fb71886de6073` |
| packageInfo | `sha256:8d8f137a2ff7ac4d1c5049b5f82d206dca0a9d171b79b18a9279689cf264d7f9` |
| functionP0 | `sha256:324a2a1391dd41463af030af1655ca20af1b8ec5b987556861af9563b3498978` |
| modelP0 | `sha256:4ff552f1239198e072a09a1dfe6fc7d9f595c8b14ab681f4130336580f005075` |
| sessionP0 | `sha256:12cc9379542182fc1a29e2b21828c54400bf55c437f5074eb1e95888161189c1` |
| sourceBindings | `sha256:eb42b347fa85d4670449d8c2f30a2c99ea1d7ab462f24494a2c7587aa8602503` |
| identity | `sha256:20fd64b97ef787e1517c7efc1bc79f5401265267bc650c4747a9c07cee842f5c` |
| plan | `sha256:32bf8bd42759ff1b49124fab8e21d16889c5ae36d1a1bdbf6eb91bd0fcbc3705` |
| rootSource | `sha256:9436a197619e675fc59d52b32be2339630bf1d01abb3a9c89007d147e66c8726` |
| functionSource | `sha256:f66f395390f9401fccc6fbb2df66966565edeb5c2a1420cb6f5c14a011090dcf` |
| modelSource | `sha256:7a2741d17e280f03bb5ec11828cfa09784afb9ad6704167da7dc214cc1459654` |
| sessionSource | `sha256:b3992dc6a34e825290e28750ef809df21279d0925ef65696df1c2d4d114b7bbe` |
| unavailableSource | `sha256:6a2ec6f8662bc78e7f598d8c67ddf280d67a1be4323ead0cd735c92e230206a1` |
| fileSet | `sha256:34c20ea1c1a4cd105675caafb6f1e5c0500382fe2bec9bb70596a805b30b19c9` |
| emittedReceipt | `sha256:e72f999d7c2cd56dbd05c3fd0fd3968f9a35b3b69fac1362526ddab33d782e1b` |
| noOpReceipt | `sha256:c7b625b9a00b90ac515d44a6c83a0dd7fbb11a2a43f25a62a7a7b75ed4c8e5b3` |

## 6. 行为与边界

- 安全：unavailable绝不携source ref；environment mismatch不伪装capability unavailable，也不执行Tauri-only入口。
- 并发/幂等/恢复：沿用emitter atomic target、builder lease/CAS和clean-consumer fresh scratch/cleanup；本WO不改状态机。相同immutable输入仍byte-stable。
- I/O：planner与pure validation保持零I/O；只有现有emitter/build/installed consumer路径执行已有I/O。

允许修改：

```text
scripts/generate-entrypoints.mjs
scripts/build-sdk-rc.mjs
scripts/test-clean-consumer.mjs
packages/sdk/test/governance/entrypoint-generation.test.ts
packages/sdk/test/governance/architecture.test.ts
packages/sdk/test/governance/clean-consumer.test.ts
packages/sdk/test/governance/reproducible-build.test.ts
packages/sdk/test/fixtures/item-01/clean-consumer-v1.bundle.json
examples/clean-consumer/src/index.ts
docs/items/ITEM-01-repository-governance/README.md
docs/items/ITEM-01-repository-governance/plan.md
docs/items/ITEM-01-repository-governance/contract.md
docs/items/ITEM-01-repository-governance/behavior.md
docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-107.md
docs/items/ITEM-01-repository-governance/roadmap.md
```

禁止修改：`generate-api-report.mjs`、`api-report.test.ts`、public/source declarations、package manifests/lock、`GOAL.md`、`WO-ITEM-01-104/105`历史、artifact、Host与Rust源码。`reproducible-build.test.ts`只允许§4.7的RC2-03 current-cut同步与`expectedTarPaths`六组current private P0 `.js/.d.ts`闭包修正；禁止改`emittedCandidateInput()`、fault/tamper/recovery oracle。禁止降低当前10-binding、改expected error绕过真实失败、添加public value、打包native、联网或publish。

## 7. 验收

1. 4/5/8/9/10矩阵各自producer→emitter成功；每cut 21行exact order/state/environment，implemented恰等于输入binding，implemented一条valid ref，unavailable零ref；M3 partial trio以`ENTRYPOINT_SOURCE_BINDING_INVALID`拒绝。4-cut完整pin表与本页一致，10-cut三项identity与`CTR-ITEM-01-119`一致。
2. entrypoint完整套件在新增矩阵后`19/19`；architecture full通过；package-info static literal与current tracked bytes相等。
3. fixture/example byte parity；current 10 rows中testing passed，host/tauri not_applicable + implemented + `ENVIRONMENT_NOT_EXECUTABLE`；clean-consumer focused `10/10`且mutants仍mutation-sensitive。
4. reproducible-build `14/14`；RC2-03同步为current 10 implemented/11 unavailable、host type-only implemented与native absent；RC2-05 exact tar path在原21对public入口与legacy-4内部P0基础上，补齐app-data/agent/tool/permissions/testing/host-tauri六组private `.js/.d.ts`，总声明仍31且native仍0；legacy emitter input保持4-cut。原RC2-02～14不再被前置`BUILD_INPUT_INVALID`遮蔽，各fault仍命中原stable code。
5. real builder CLI产生VERIFIED candidate；real clean-consumer CLI从其locator离线安装并返回passed receipt。21行resolution/typecheck全passed；canonical顺序exact 9个Node入口各由独立child真实import后才passed，至少一个nonroot execution的mutation-sensitive oracle可杀死receipt-only实现；host trap与unavailable trap均零触发；外部scratch清理完成。
6. M2/M3 mandatory observations、strict/checkJs、architecture、write-owner、API baseline、docs与diff通过；public/API/package/lock/GOAL diff=0。
7. fresh scoped A级implementation review=`ACCEPT`且Blocker/P1=`0/0`；WO/Item/roadmap状态同步并形成allowlist-only本地checkpoint。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/governance/entrypoint-generation.test.ts packages/sdk/test/governance/architecture.test.ts packages/sdk/test/governance/clean-consumer.test.ts --maxWorkers=1 --fileParallelism=false
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/governance/reproducible-build.test.ts --maxWorkers=1 --fileParallelism=false
node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false
node scripts/verify-m2-gate.mjs
node scripts/verify-m3-gate.mjs
node scripts/check-architecture.mjs --verify-only
node scripts/check-write-owners.mjs
node scripts/generate-api-report.mjs --verify-baseline
node scripts/check-docs.mjs
git diff --check
```

真实builder→consumer smoke必须使用caller签发的repository-external空root、新buildId与builder返回的`rcCandidateLocatorRef`；完成后按existing cleanup Contract删除该external root。不得使用placeholder evidence或repo-local staging替代。

## 8. 失败与恢复

任一cut round-trip、10-binding identity、fixture parity、private dependency closure或environment三态不满足即停止，不改emitter validator、API baseline或fault/recovery oracle。Partial RC按既有INCOMPLETE/FAILED规则non-publishable，同buildId不得续写；consumer失败必须清理或报告`CLEAN_CONSUMER_CLEANUP_FAILED`。若实现要求改变public/release cut、wire、stable error、state machine或artifact owner，返回design并请求一骏确认。

## 9. 开工顺序

revision 1 `REJECT 1/4/1` → revision 2 fresh A级design review `ACCEPT 0/0/0` → generator + five-cut与clean-consumer 10/10首切片 → RC full揭开RC2-05 stale private dependency oracle → revision 3 fresh A级design review `ACCEPT 0/0/0` → 只补expectedTarPaths → focused/strict + RC/real installed consumer → first implementation review `REJECT 0/1/0`定位runner specifier/allowlist第二权威 → recipe结构校验按自身row、derive按validated plan row、receipt按execution-plan row统一派生，并以agent/host environment swap和coherent state drift杀死旧实现 → exact checkJs类型纠偏 → fresh implementation review `ACCEPT 0/0/0` → `ready/done/accepted`。focused三文件`51/51`，clean focused`10/10`，strict/checkJs、architecture、write-owner、API、docs与diff通过；reproducible-build完整绿基线`14/14`，修正后RC2-10已知full-order时序波动隔离`1/1`通过且未改该case；M2/M3所有可运行mandatory rows（含真实RC tarball与offline clean consumer）通过，review row由本页fresh review补足，optional Host/provider保持`not_run`。
