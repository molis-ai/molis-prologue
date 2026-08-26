# WO-ITEM-04-028 Directory extension consolidation and Session flat closure

> 本 WO 是 R-D Session 模块最后一刀。它把29个未装配Directory/purge-preview flat生产文件收成8个内聚extension文件，退役4个零production-consumer且已被唯一owner覆盖的重复surface，删除全部旧路径而不留shim。它只整理accepted fragment，不解冻`WO-ITEM-04-012-A`，不安装Directory/list/purge，不改变public/API/runtime/composition、Session core状态机或安全语义。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-028` / `CTR-ITEM-04-124` |
| 设计修订 | `3` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收状态 | `accepted`；fresh A级实现复核Blocker/P1/P2=`0/0/0` |
| 优先级 / Milestone | `P0` / `R-D module-core consolidation` |
| 直接前置 | `WO-ITEM-04-027 done/accepted`，checkpoint=`cb8b299b`；012-C～AF相关fragment均accepted |
| 后继 | Session flat closure完成后继续全项目module consolidation Gate；不直接解冻M2 |
| 迁移分类 | `直接迁移 + 微文件内聚 + 重复surface退役`；vendor copy=`0` |
| 风险等级 | `A`：退役accepted fragments、ExactRef/owner安全边界与012-A blocked真相 |
| 完成等级 | extension内部实现保持`internal_implemented`；Directory/list/purge-preview仍`designed / stable unavailable`，Session不称composed/public/consumer_proven |

## 1. 功能与目标

027后Session flat目录只剩Directory/purge-preview的29个文件（4392 LOC）。这些文件没有production/runtime/composition consumer，却把一个未完成产品能力横向拆成大量微文件，并保留5套Session ref parser、重复archive wrapper与无owner组合factory，使Session无法完成物理closure。

本刀把仍有current requirement owner的25个surface按共同变化边界收成8个extension文件；删除4个在retirement closure之外没有production consumer、且已被canonical链或Session core覆盖的surface。其中archive wrapper当前只被另外两个同批退役的组合factory内部消费。完成后`session/{application,domain,ports}`生产TS文件为0，extension仍未装配，012-A的native window、authenticated cursor、完整purge impact与recovery blocker全部保留。

## 2. 必要背景与系统边界

Current accepted fragments只证明deterministic entry/query/cursor/page projection、get-one semantic source、owner-bound get与pure purge digest/expiry；它们不构成native Directory product。`CTR-ITEM-04-108`也只是type-only `getDirectoryEntry` facade。Session archive mutation唯一owner已在core `setArchiveState`，因此Directory extension不得再保留第二archive wrapper。

Baseline truth：retirement closure之外external production incoming=`0`；archive wrapper有exact两个internal production incoming，分别来自同批退役的`session-directory-application.ts`与`session-directory-owner-bound-application.ts`；testing static consumers=`30 files / 70 edges`；target internal edges=`45`；29个source均singleton SCC。退役4个surface后surviving direct tests=`26`，加topology=`1`。Public 21 specifiers、API digest、Runtime/composition registration均不变。

## 3. 架构位置与调用链

```text
tests only / future 012-A composition
→ session/extensions/directory/application/{get,pages}.ts
→ session/extensions/directory/domain/{entry,query,cursor,page,purge-preview}.ts
→ session/extensions/directory/ports/source.ts
→ Session core explicit index + Kernel core primitives
```

Extension可依赖Session core explicit index、Kernel stable primitives和本extension更低层；不得deep import Session core叶子。Session core→extension、extension→adapter/public/testing/composition/Host/Storage/Admin均禁止。Extension不创建barrel/index，不进入core index或public/package/runtime/composition。

### 3.1 Exact old → new mapping

```text
extensions/directory/domain/entry.ts
  ← domain/session-directory-operation-counts.ts
  ← domain/session-directory-last-activity.ts
  ← domain/session-directory-entry.ts

extensions/directory/domain/query.ts
  ← domain/session-directory-p0-filter.ts
  ← domain/session-directory-sort-primary.ts
  ← domain/session-directory-query.ts

extensions/directory/domain/cursor.ts
  ← domain/session-directory-cursor-logical.ts
  ← domain/session-directory-cursor-window.ts
  ← domain/session-directory-cursor-bind.ts
  ← domain/session-directory-cursor-identity.ts
  ← domain/session-directory-after-cursor.ts
  ← domain/session-directory-cursor-anchor.ts

extensions/directory/domain/page.ts
  ← domain/session-directory-first-page.ts
  ← domain/session-directory-continuation-page.ts
  ← domain/session-directory-page-uniq.ts
  ← domain/session-directory-page-order.ts

extensions/directory/domain/purge-preview.ts
  ← domain/session-purge-preview-digest.ts
  ← domain/session-purge-preview-expiry.ts

extensions/directory/ports/source.ts
  ← ports/session-directory-source.ts

extensions/directory/application/get.ts
  ← application/session-directory-source-entry.ts
  ← application/session-directory-get.ts
  ← application/session-directory-owner-bound-get.ts

extensions/directory/application/pages.ts
  ← application/session-directory-list-first-page.ts
  ← application/session-directory-list-continuation.ts
  ← application/session-directory-list-pages.ts
```

不迁移、直接退役：

```text
domain/session-directory-get-entry.ts                    # CTR-081，被090/091/094链覆盖
application/session-directory-archive.ts                 # CTR-092，Session core为唯一archive owner
application/session-directory-application.ts             # CTR-093，无owner组合且production consumer=0
application/session-directory-owner-bound-application.ts # CTR-095，重复组合且production consumer=0
```

`CTR-081/092/093/095`保留历史记录并标`historical/superseded by CTR-124`，不再是current production Contract；它们的4份test与4份fixture同刀删除。S-01 archive仍由Session core/public type seam保留，不因退役wrapper而删除。

## 4. 技术逻辑

### 4.1 Extension closures

`entry.ts`拥有operation counts、last activity与P0 entry投影；`query.ts`拥有P0 filter/sort/query closed decoder；`cursor.ts`拥有logical cursor、window、binding、identity、after与anchor；`page.ts`拥有first/continuation projection、uniq与order；`purge-preview.ts`只做pure digest/TTL/stale。所有named exports、own descriptor检查、fresh/frozen结果、digest/preimage、error与fixture output保持。

`ports/source.ts`仍只提供get-one semantic Port，不新增list/native window/HMAC/queryDigest。`application/get.ts`保留source→entry、get和owner-bound get唯一链，`deriveOwnerNamespaceDigest`只在这里一个owner；foreign/missing同形`SESSION_NOT_FOUND`。`application/pages.ts`只是未装配snapshot helper kit，不mint nextCursor、不调用Port.list。

同一target内的private top-level binding不得因机械拼接重名。凡两个旧source的private binding同名，统一按旧source stem加camel前缀重命名，例如`cursorIdentityReadClosed`、`continuationPageFail`；只有具备逐字节/逐分支等价证据才允许真正合并helper。Public named export、函数体控制顺序与runtime shape不得改变。既有whole-file SOURCE negative assertion在合并后会误把同文件的合法dependency当违规，以下六份测试必须改为function/declaration-scoped AST/source assertion，并保留原negative evidence，不得删除断言或仅替换path：`session-directory-cursor-identity`、`continuation-page`、`page-order`、`list-pages`、`owner-bound-get`、`sort-primary`。

### 4.2 ExactRef与安全owner

Surviving四个Session ref site精确为：entry ref、source-entry requested ref、source Port request、source Port nested observation ref。四处都调用`kernel/core/index.ts#decodeExactRefV1(input,"session")`并检查`status`，删除所有本地`ID_PATTERN/REF_KEYS/readSessionRef` grammar；成功值fresh-copy/freeze。Exact schedule按调用site分别冻结：

| Site | 固定顺序与失败调用数 |
|---|---|
| entry | root → ref decode → state classification → persistence classification → lastActivity → operationCounts → unified verdict；坏ref时后四类仍各调用一次，即`state/persistence/activity/count=1/1/1/1`，最后返回`SESSION_INVALID` |
| application source-entry | observation closed decode（含nested ref）→ requested ref decode → entry projection；坏observation或request保持现有错误映射，后继entry projection=0；本函数不拥有上游source调用 |
| canonical Source Port | request ref decode → backing `get` → planted observation decode；坏request=`SESSION_INVALID`且`get=0`；planted坏ref=`STORAGE_CORRUPT`且`get=1` |
| application get with arbitrary injected source | source `get` → source-entry decode/projection；特别是invalid requested ref + source返回合法observation时，`get=1`后返回`SESSION_INVALID`；坏source result也不得倒推source调用为0 |

Entry测试必须用declaration-scoped AST或可观察nested input冻结上述六步顺序，并证明坏ref时四个后继compiler仍各执行一次；Source Port测试必须用spy明确覆盖坏request时`get=0`以及planted坏ref时`get=1`后`STORAGE_CORRUPT`；Application get测试必须精确覆盖invalid requested ref + 合法source observation → `get=1`后`SESSION_INVALID`。Cursor的`lastSessionId/lastRevision`是logical cursor字段，不是ExactRef，不得错误改用decoder。Owner/digest/cursor/idempotency不进入public input、result、error或log；无Date/timer/HMAC/Host/Storage/native/body/path/key/SQL/raw receipt。

### 4.3 Retire rules与blocked truth

四个retired surface的production declaration/export与测试/fixture清零；禁止用兼容wrapper恢复。Archive继续只由Session core mutation service拥有。Purge-preview仍pure且Clock/effect/write=`0`，不是preview Application或outer purge authority。012-A页首保持`incomplete/blocked`、32 blockers与KEEP_BLOCKED；禁止012-K、Port.list、native snapshot window、authenticated cursor、queryDigest mint、purge coordinator或auto retry/resume/purge。

## 5. Contract

### CTR-ITEM-04-124

- **Surface：** 25个surviving accepted fragment surface迁入8个Directory extension文件；4个duplicate surface标historical/superseded并退役；29个旧flat specifier删除无shim。
- **输入 / 输出：** surviving named types/functions、runtime object shape、closed validation、freeze/copy、digest/preimage、call order/count与result逐字段不变。
- **稳定错误：** 沿用`SESSION_INVALID`、`SESSION_NOT_FOUND`、`SESSION_FILTER_UNSUPPORTED`、`CURSOR_INVALID`、`RUNTIME_OPTIONS_INVALID`、`STORAGE_CORRUPT`及现有safe context；foreign/missing继续同形not-found。
- **依赖 / owner：** extension单向依赖Session/Kernel core；Session core反向边0；Archive只归Session core；Session ref只归Kernel decoder。
- **Mock / 消费方：** production/package/runtime/composition=`0`；surviving direct tests=`26`加topology=`1`；clean consumer只做package/public非回归。
- **版本：** extension topology revision`1`；public/API/schema/digest/state/capability availability不变；Directory/list/purge-preview保持stable unavailable。

## 6. 行为与边界

### BEH-ITEM-04-045

相同input/fixture必须产生相同result/error、own descriptors、freeze/copy、call order/count与digest。Entry坏ref时state/persistence/activity/count仍各调用一次，最后`SESSION_INVALID`；canonical Source Port坏request时backing get=0，planted坏observation时get=1后`STORAGE_CORRUPT`；Application get收到invalid requested ref且source返回合法observation时，先get一次再以`SESSION_INVALID`结束。Owner-bound get的foreign/missing保持`SESSION_NOT_FOUND`；list helper不新增nextCursor/HMAC/queryDigest/Port.list；purge-preview仍Clock/effect/write=`0`。四个retired wrapper/export/test/fixture不再构成current production Contract。旧flat path、local Session ref parser、duplicate archive wrapper、core reverse、extension public/composition attachment与multi-node SCC均为0。

## 7. 验收

Focused baseline与最终门：

```bash
node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-04/session-directory-{after-cursor,continuation-page,cursor-anchor,cursor-bind,cursor-identity,cursor-logical,cursor-window,entry,first-page,get,last-activity,list-continuation,list-first-page,list-pages,operation-counts,owner-bound-get,p0-api,p0-filter,page-order,page-uniq,query,sort-primary,source-entry,source}.test.ts \
  packages/sdk/test/item-04/session-purge-preview-{digest,expiry}.test.ts \
  packages/sdk/test/item-04/session-core-boundary.test.ts \
  --maxWorkers=1 --fileParallelism=false

node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04 --maxWorkers=1 --fileParallelism=false
node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false
node scripts/check-architecture.mjs --verify-only
node scripts/check-write-owners.mjs
node scripts/generate-api-report.mjs --verify-baseline
node scripts/check-docs.mjs
git diff --check
```

Baseline focused=`27 files / 241 tests`。API digest必须保持`sha256:a2a97c663464f0343dad1e650ad870f7e4efc7e1103379bba618548383df6f54`。

RC/clean gate：

```bash
PROLOGUE_WO028_RC_ROOT="$(realpath "$(mktemp -d "${TMPDIR:-/tmp}/prologue-item04-028.XXXXXX")")"
PROLOGUE_WO028_RC_OUTPUT="$(node scripts/build-sdk-rc.mjs --scratch "$PROLOGUE_WO028_RC_ROOT" --build-id item-04-directory-extension)"
PROLOGUE_WO028_RC_LOCATOR="$(node -e 'process.stdout.write(JSON.parse(process.argv[1]).rcCandidateLocatorRef)' "$PROLOGUE_WO028_RC_OUTPUT")"
node scripts/test-clean-consumer.mjs --candidate-root "$PROLOGUE_WO028_RC_ROOT" --candidate-build-id item-04-directory-extension --candidate-locator-ref "$PROLOGUE_WO028_RC_LOCATOR"
node -e 'const fs=require("node:fs");const p=process.argv[1];fs.rmSync(p,{recursive:true});try{fs.lstatSync(p);process.exit(1)}catch(e){if(e?.code!=="ENOENT")throw e}' "$PROLOGUE_WO028_RC_ROOT"
unset PROLOGUE_WO028_RC_ROOT PROLOGUE_WO028_RC_OUTPUT PROLOGUE_WO028_RC_LOCATOR
```

Builder必须`verified`，clean consumer保持21 public specifiers。Production composition smoke=`N/A`，因为extension明确未装配；clean smoke不证明Directory可调用。

Accepted evidence：writer/integration/cumulative allowlist=`72/77/80`；focused=`27 files / 241 tests`；ITEM-04 full=`101 files / 2649 tests`；strict、architecture、write-owner、API、docs/diff均通过；API digest保持`sha256:a2a97c663464f0343dad1e650ad870f7e4efc7e1103379bba618548383df6f54`。RC builder=`verified`，locator=`sha256:fa3a92830531420d8592a9415b1a03975e98f6a011fb01d72847fdf29238aa06`；clean-installed 21 specifiers=`passed`并完成scratch清理。Fresh A级implementation review=`ACCEPT`，Blocker/P1/P2=`0/0/0`。

Topology必须冻结：8个targets、29个old paths不存在、flat application/domain/ports文件=0、无extension barrel、8个singleton SCC/multi-node SCC=0、production incoming=0、exact26 tests、retired四owner=0、本地ref parser=0、core/public/package/runtime/composition attachment=0；mutant覆盖五种旧specifier语法、reverse/deep edge、local parser、第二owner、public/composition attachment、Port.list/HMAC、漏迁consumer与SCC。

Definition of Done：focused、ITEM-04 full、strict、architecture、write-owner、API、docs/diff、writer exact72/integration exact77/cumulative exact80、RC/clean通过；29 old source、4 tests、4 fixtures删除，8 extension source与26 tests换向；Session flat path、shim、duplicate owner/parser和SCC为0；012-A仍blocked；fresh A级implementation review Blocker/P1=`0/0`。

## 8. 失败与恢复

发现surviving consumer不是exact26、存在新的production/runtime consumer、retirement closure之外仍有retired surface的非测试consumer，或必须修改public/API/core index/runtime/composition、Port.list/HMAC/native window/Clock/purge coordinator、Session core state/archive/purge/Host/Storage owner时，停止并回设计。Archive wrapper来自同批退役CTR-093/095的exact两个internal consumer是已冻结baseline，不触发停止。不得扩大allowlist、保留shim、弱化012-A blocker或以测试fragment冒充产品能力。

## 9. 开工顺序

先冻结29-source/30-test/4-fixture baseline并创建design checkpoint；建立8个extension closure并统一四处Session decoder；迁26 tests；删除4 retired surface/test/fixture和全部旧source；强化topology；相对design checkpoint跑writer exact72、focused/full/static/RC、fresh review；coordinator同步5份真实状态docs后，相对design checkpoint跑integration exact77，并相对原始前置`cb8b299b`跑cumulative exact80，最后做一个accepted checkpoint。

## 10. Exact writer scope

Writer exact72由：§3.1列出的29旧source删除、8新source新增、以下30份direct tests（前26迁移、末4退役删除）、4 fixture删除、1份topology test修改组成：

```text
packages/sdk/test/item-04/session-directory-after-cursor.test.ts
packages/sdk/test/item-04/session-directory-continuation-page.test.ts
packages/sdk/test/item-04/session-directory-cursor-anchor.test.ts
packages/sdk/test/item-04/session-directory-cursor-bind.test.ts
packages/sdk/test/item-04/session-directory-cursor-identity.test.ts
packages/sdk/test/item-04/session-directory-cursor-logical.test.ts
packages/sdk/test/item-04/session-directory-cursor-window.test.ts
packages/sdk/test/item-04/session-directory-entry.test.ts
packages/sdk/test/item-04/session-directory-first-page.test.ts
packages/sdk/test/item-04/session-directory-get.test.ts
packages/sdk/test/item-04/session-directory-last-activity.test.ts
packages/sdk/test/item-04/session-directory-list-continuation.test.ts
packages/sdk/test/item-04/session-directory-list-first-page.test.ts
packages/sdk/test/item-04/session-directory-list-pages.test.ts
packages/sdk/test/item-04/session-directory-operation-counts.test.ts
packages/sdk/test/item-04/session-directory-owner-bound-get.test.ts
packages/sdk/test/item-04/session-directory-p0-api.test.ts
packages/sdk/test/item-04/session-directory-p0-filter.test.ts
packages/sdk/test/item-04/session-directory-page-order.test.ts
packages/sdk/test/item-04/session-directory-page-uniq.test.ts
packages/sdk/test/item-04/session-directory-query.test.ts
packages/sdk/test/item-04/session-directory-sort-primary.test.ts
packages/sdk/test/item-04/session-directory-source-entry.test.ts
packages/sdk/test/item-04/session-directory-source.test.ts
packages/sdk/test/item-04/session-purge-preview-digest.test.ts
packages/sdk/test/item-04/session-purge-preview-expiry.test.ts
packages/sdk/test/item-04/session-directory-get-entry.test.ts
packages/sdk/test/item-04/session-directory-archive.test.ts
packages/sdk/test/item-04/session-directory-application.test.ts
packages/sdk/test/item-04/session-directory-owner-bound-application.test.ts
```

Fixture/topology paths：

```text
packages/sdk/test/fixtures/item-04/session-directory-get-entry.v1.json
packages/sdk/test/fixtures/item-04/session-directory-archive.v1.json
packages/sdk/test/fixtures/item-04/session-directory-application.v1.json
packages/sdk/test/fixtures/item-04/session-directory-owner-bound-application.v1.json
packages/sdk/test/item-04/session-core-boundary.test.ts
```

以下8份docs均为coordinator-only，implementation writer全部禁止触碰；它们在设计checkpoint内一次冻结：

```text
GOAL.md
docs/items/ITEM-01-repository-governance/roadmap.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/plan.md
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-012-A.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-028.md
```

实现candidate不得stage/commit或改docs。Writer与integration都以design checkpoint为比较基线：writer gate同时读取unstaged、staged、untracked并断言actual exact等于72；review通过后coordinator只同步`WO-028/README/plan/GOAL/roadmap`五份真实状态owner，integration actual exact等于77。最终还必须相对原始前置`cb8b299b`断言cumulative exact80（writer72 + design docs8；五份状态docs已包含在design docs8内），再创建一次accepted checkpoint。Contract/behavior/012-A没有新事实时不制造验收期churn。

以下命令是唯一allowlist gate；`writer|integration`在design checkpoint后运行，`cumulative`固定与`cb8b299b`比较：

```bash
PROLOGUE_WO028_SCOPE=writer node --input-type=module <<'NODE'
import { execFileSync } from "node:child_process";

const lines = (args) => execFileSync("git", args, { encoding: "utf8" }).split("\n").filter(Boolean);
const prefixed = (dir, stems) => stems.map((stem) => `${dir}/${stem}.ts`);
const oldSources = [
  ...prefixed("packages/sdk/src/session/domain", [
    "session-directory-operation-counts", "session-directory-last-activity", "session-directory-entry",
    "session-directory-p0-filter", "session-directory-sort-primary", "session-directory-query",
    "session-directory-cursor-logical", "session-directory-cursor-window", "session-directory-cursor-bind",
    "session-directory-cursor-identity", "session-directory-after-cursor", "session-directory-cursor-anchor",
    "session-directory-first-page", "session-directory-continuation-page", "session-directory-page-uniq",
    "session-directory-page-order", "session-purge-preview-digest", "session-purge-preview-expiry",
    "session-directory-get-entry",
  ]),
  ...prefixed("packages/sdk/src/session/application", [
    "session-directory-source-entry", "session-directory-get", "session-directory-owner-bound-get",
    "session-directory-list-first-page", "session-directory-list-continuation", "session-directory-list-pages",
    "session-directory-archive", "session-directory-application", "session-directory-owner-bound-application",
  ]),
  "packages/sdk/src/session/ports/session-directory-source.ts",
];
const newSources = prefixed("packages/sdk/src/session/extensions/directory", [
  "domain/entry", "domain/query", "domain/cursor", "domain/page", "domain/purge-preview",
  "ports/source", "application/get", "application/pages",
]);
const tests = prefixed("packages/sdk/test/item-04", [
  "session-directory-after-cursor.test", "session-directory-continuation-page.test",
  "session-directory-cursor-anchor.test", "session-directory-cursor-bind.test",
  "session-directory-cursor-identity.test", "session-directory-cursor-logical.test",
  "session-directory-cursor-window.test", "session-directory-entry.test", "session-directory-first-page.test",
  "session-directory-get.test", "session-directory-last-activity.test", "session-directory-list-continuation.test",
  "session-directory-list-first-page.test", "session-directory-list-pages.test",
  "session-directory-operation-counts.test", "session-directory-owner-bound-get.test",
  "session-directory-p0-api.test", "session-directory-p0-filter.test", "session-directory-page-order.test",
  "session-directory-page-uniq.test", "session-directory-query.test", "session-directory-sort-primary.test",
  "session-directory-source-entry.test", "session-directory-source.test", "session-purge-preview-digest.test",
  "session-purge-preview-expiry.test", "session-directory-get-entry.test", "session-directory-archive.test",
  "session-directory-application.test", "session-directory-owner-bound-application.test",
]);
const fixtures = [
  "session-directory-get-entry.v1.json", "session-directory-archive.v1.json",
  "session-directory-application.v1.json", "session-directory-owner-bound-application.v1.json",
].map((name) => `packages/sdk/test/fixtures/item-04/${name}`);
const topology = ["packages/sdk/test/item-04/session-core-boundary.test.ts"];
const writer = [...oldSources, ...newSources, ...tests, ...fixtures, ...topology];
const statusDocs = [
  "GOAL.md", "docs/items/ITEM-01-repository-governance/roadmap.md",
  "docs/items/ITEM-04-session-operation-resource/README.md",
  "docs/items/ITEM-04-session-operation-resource/plan.md",
  "docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-028.md",
];
const designDocs = [
  ...statusDocs,
  "docs/items/ITEM-04-session-operation-resource/contract.md",
  "docs/items/ITEM-04-session-operation-resource/behavior.md",
  "docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-012-A.md",
];
const scope = process.env.PROLOGUE_WO028_SCOPE;
const expected = new Set(scope === "writer" ? writer : scope === "integration" ? [...writer, ...statusDocs] : scope === "cumulative" ? [...writer, ...designDocs] : []);
if (!expected.size) throw new Error("PROLOGUE_WO028_SCOPE must be writer|integration|cumulative");
const actual = new Set(scope === "cumulative"
  ? [...lines(["diff", "--name-only", "cb8b299b"]), ...lines(["ls-files", "--others", "--exclude-standard"])]
  : [...lines(["diff", "--name-only"]), ...lines(["diff", "--cached", "--name-only"]), ...lines(["ls-files", "--others", "--exclude-standard"])]);
const missing = [...expected].filter((path) => !actual.has(path)).sort();
const extra = [...actual].filter((path) => !expected.has(path)).sort();
if (actual.size !== expected.size || missing.length || extra.length) {
  console.error(JSON.stringify({ scope, expected: expected.size, actual: actual.size, missing, extra }, null, 2));
  process.exit(1);
}
console.log(JSON.stringify({ scope, exact: actual.size }));
NODE
```

运行integration或cumulative时只替换第一行的scope值；不得改脚本内expected集合来迁就candidate。
