# WO-ITEM-01-003 Architecture scanner v2

> 这是本 Work Order 的唯一开工入口。执行者只读本页和 §2.2 列出的 accepted source 即可实现；不得从旧 scanner、相邻 Work Order、聊天或目录形状补猜语义。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-01` / `ACT-ITEM-01-003` |
| Design anchor / revision | `architecture-scanner-v2` / `5` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `governance` / `M1` |
| Contract / Behavior | `CTR-ITEM-01-001`、`CTR-ITEM-01-013` / `BEH-ITEM-01-002`、`BEH-ITEM-01-020` |
| 前置 | accepted `WO-ITEM-01-001`、`WO-ITEM-01-002`、`WO-ITEM-01-002-A`、`WO-ITEM-02-002-D`、`WO-ITEM-02-002-E`、`WO-ITEM-04-001-A`、`WO-ITEM-04-002-A`、`WO-ITEM-04-002` revision 5 |

## 1. 功能与目标

### 1.1 用户结果

SDK 实现者与发布 owner 在提交前得到一个可重复、fail-closed 的只读结论：

- Domain、Application 与 public facade 的 dependency direction 是否符合架构；
- `examples/**` / `templates/**` 是否只消费 21 个正式 public specifier；
- source 与 runtime package maps 是否仍含 `@adeptify`；
- 21 个 package exports 是否仍与 accepted WO-002 plan 一致；
- 注释、普通字符串、regex 和 inert template text 不会造成误报，真实 type/value dependency edge 不会漏报；
- 输出只有稳定 code、相对 ref 与 digest，不泄漏源码、依赖值、绝对路径或环境。

旧实现使用自制 tokenizer、可变 path 参数和三套 gate 聚合测试，JSON findings 还会错误 exit `0`。本 revision 以 root exact-pinned `typescript@5.9.3` compiler API AST 作为唯一 parser，并冻结独立 API、CLI、fixture、report、preimage 与 focused validation。

### 1.2 唯一调用链与 owner

```text
fixed CLI argv or internal caller
→ checkArchitecture({mode, root?, abort?})                  [ITEM-01 owner]
→ closed fixture + accepted WO-002 package/plan truth      [ITEM-01 inputs]
→ component-safe collector + two-pass immutable snapshot   [ITEM-01 owner]
→ TypeScript 5.9.3 AST dependency extraction               [ITEM-01 owner]
→ exact five-rule evaluator                                 [ITEM-01 owner]
→ canonical bounded ArchitectureReport/1 or stable error    [ITEM-01 owner]
→ WO-ITEM-01-009 CI / release checks                        [consumer]

resolveExport(specifier, environment)
→ accepted WO-002 createEntrypointPlan(...)                 [single package truth]
→ four-field PackageExportResolution                        [resolution only]
```

ITEM-01 是 scanner、rule fixture、report 与 package-resolution adapter 的唯一写 owner。领域 Item 仍拥有自己的 source 与 public facade；scanner 只报告，不修复、不授予 readiness。

### 1.3 明确非目标

- 不实现、移动或修复任何领域产品代码；§2.3 的 ITEM-04 冲突只能由其 owner 修订。
- 不生成 entrypoint，不修改 package/export/source-binding，不维护第二份 21-entry registry。
- 不做 API compatibility、tarball/archive、secret、vendor/license、SBOM 或 release provenance 检查；这些仍归后续 Action。
- 不把 export resolution、空 generated module 或 clean scan解释为 capability `implemented/ready`。
- 不自动修 import，不扫描用户产品仓库，不读正文以外的 Git history/network/environment secret。
- 不引入 dependency、不改 root/package manifest、lockfile 或 `node_modules`；TypeScript 已由 WO-001 exact pin。
- 不使用 regex/tokenizer/grep 作为 dependency parser，不做 TypeScript type-checker/模块解析或语义 alias 分析。

## 2. 必要背景与系统边界

### 2.1 开工条件

五个开工条件均已 accepted；本 revision 为 `ready/ready`。执行者仍须按 accepted SHA逐项核验，任一漂移则零写入：

1. `WO-ITEM-01-001` 的 exact bootstrap/toolchain/21-entry manifest production result已 accepted；
2. `WO-ITEM-01-002` current revision的 production source与 focused validation已 accepted；`ready/ready` 或文件存在不等于 accepted；
3. `WO-ITEM-01-002-A` 必须 accepted：它的 accepted handoff source `docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-002-A.md` SHA-256 必须为 `34c04ceba0584aaab41c45e616ff8783693f470894ea3d3bb2b37efcc6451e01`；两份 governance test 中的 dependency-position nonliteral import 已改为 static-literal source conformance，WO-001/002 各自 focused + strict + zero-drift 全部重跑，且 exact post-amendment SHA 已由维护者回填到该 WO accepted handoff；
4. `WO-ITEM-02-002-D` accepted：shared `ExactRef<K>` / `OwnerScope` only declaration位于 `kernel/identity.ts`，Host只 type re-export；
5. `WO-ITEM-04-001-A` accepted：§2.3 两个 production source零Host import，真实 production scan对它们零 finding，且 ITEM-04 focused tests通过。

条件未满足时执行者零写入本 WO allowlist，不用 fixture、governance-test path、parser 或 type-only exemption 绕过。

### 2.2 唯一 accepted source list

| Source | 只读用途 | 必须成立 |
|---|---|---|
| `scripts/generate-entrypoints.mjs` | import `createEntrypointPlan`；取得唯一 21-row plan truth | accepted WO-ITEM-01-002 `entrypoint-generation-v4` source，SHA-256=`d547ac0e27ac45c6c14a3245dcaf2738cb72fc8d70f67bf6466020fd1125959a`；wire `generatorContract`仍为v3；runtime exports恰好class + planner + emitter；import-safe |
| `packages/sdk/test/fixtures/item-01/export-manifest.v2.json` | planner raw `exportManifestBytes` | accepted WO-001 21-row raw bytes；不得重排或复制成代码 allowlist |
| `packages/sdk/package.json` | planner raw `packageManifestBytes` | accepted WO-002 exact exports/types/peer metadata；SHA-256=`1740f9a45a21a27b426198979bbfad33d10da371d4d85fb2652fb71886de6073` |
| `packages/sdk/src/package-info.ts` | planner唯一 root source binding raw bytes | binding=`@prologue/sdk / ITEM-01 / packages/sdk/src/package-info.ts`；SHA-256=`73fbe2beb0757e042ccf9075616c23284ad5c5cf6e33dc0f8323387c2c8442e0` |
| `packages/sdk/test/governance/bootstrap.test.ts` | fixed production-root source input | accepted `WO-ITEM-01-002-A` post-amendment source；SHA-256=`5b43b4c671c4060be753908a6622df4ae131cb3384ac2655a56c10b4d8319dbd`；13/13、strict/CLI/source-conformance/zero-drift 已独立验收 |
| `packages/sdk/test/governance/entrypoint-generation.test.ts` | fixed production-root source input | accepted `WO-ITEM-01-002-A` post-amendment source；SHA-256=`a4c03732397524dba34d41d6c0999aa2f04b2e5f9a4bb7e35cdeb0f341312e42`；18/18、strict/CLI/source-conformance/zero-drift 已独立验收 |
| root `package.json`、`pnpm-lock.yaml` | TypeScript/Vitest version preflight；package runtime-map scan | read-only；`typescript=5.9.3`、`vitest=4.1.10` exact |
| `node_modules/typescript/{package.json,lib/typescript.js,bin/tsc}` | fixed compiler API/parser 与 direct tsc | regular files；package version `5.9.3` |
| `node_modules/vitest/{package.json,vitest.mjs}` | direct focused test | regular files；package version `4.1.10` |
| `docs/product/architecture.md` §4 | 本页已投影的 dependency direction source | execution 不重新解释或扩展规则 |
| production roots in §4.2 | scanner data input | read-only；不是可修改 source list |

除了 accepted current WO-ITEM-01-002 planner，scanner不读取 WO-002文档、receipt sidecar、Map、mtime marker或“latest”结果来重建 package truth。

### 2.3 已关闭的外部 source-conformance 前置

amendment 前的真实 source曾包含以下两个 `DOMAIN_DEPENDENCY_DIRECTION / ARCHITECTURE_LAYER_VIOLATION`；它们保留为 synthetic negative fixture的历史依据，不再描述 current production source：

| Source | amendment 前 dependency edge | 冲突 |
|---|---|---|
| `packages/sdk/src/session/domain/operation-ref.ts` | type-import `ExactRef` from `../../host/contract.js` | Domain → Host，即使 type-only 也越界 |
| `packages/sdk/src/session/domain/session.ts` | type-import `ExactRef`、`OwnerScope`、`SecureContentDestroyReceipt` from `../../host/contract.js` | Domain → Host；ITEM-04 current Contract 还明确要求该错误边 |

这不是 scanner 例外，也不是本 WO 的产品代码范围。唯一 owner修订路径已经完成：

1. `WO-ITEM-02-002-D`：`packages/sdk/src/kernel/identity.ts` 唯一声明 exact `ExactRef<K>` / `OwnerScope`；`host/contract.ts`只 `import type` + `export type` compatibility，不增加 public entrypoint或第二 owner。
2. `WO-ITEM-04-001-A`：`operation-ref.ts` 与 `session.ts` 直接消费 kernel types；Session Domain定义 narrow `SessionKeyDestructionProof {ref,keyDestroyed:true}`。Host-only `SecureContentDestroyReceipt`只留在 Application/repository，只有 exact validated + matching ref/revision + literal true时才投影 proof；cleanup/idempotency不进入Domain。
3. 两个 amendment不得把Host改名为kernel、增加 scanner exemption、在Domain重声明 generic ref/Host receipt，或只 suppress 测试。

accepted current source如下；执行者必须在写入前核对 exact SHA，不得复用 amendment 前 source或创建 exemption：

| Accepted source | SHA-256 | Current fact |
|---|---|---|
| `packages/sdk/src/kernel/identity.ts` | `c69d754bcf8f74690257daa12b9925812f732e01043eb13fcafb4ef2121ed360` | `ExactRef<K>` / `OwnerScope`唯一 declaration owner |
| `packages/sdk/src/host/contract.ts` | `fb5651f6d587db71ecd5cbdc65b9f49050b954e42b5a873568d425ef14dcea83` | compatibility type re-export；不被 Domain import |
| `packages/sdk/src/kernel/runtime-error.ts` | `694134e7899540c87dfc6078e45b4a3bfbd514171beaa3a57801886265825d83` | stable RuntimeHostError唯一implementation owner |
| `packages/sdk/src/session/domain/operation-ref.ts` | `bb17eb740e9e57fc7a24ad5c5df3ac021378c42d33ab1aca28c38b65a0b4f54d` | 只从 kernel type-import `ExactRef` |
| `packages/sdk/src/session/domain/session.ts` | `911188d0e0e656f92fb627342e39c179333cb8d0f7615ea89049530dada9cfab` | 零 Host import；只接收 Domain-owned destruction proof |
| `packages/sdk/src/session/ports/session-effects.ts` | `ec6afb3dc1ac92a98b8829eb499ffa4268aa617846df0beb8d7de9a9dda88b62` | Session semantic effects窄Port；零Host/error mirror |
| `packages/sdk/src/session/application/session-service.ts` | `fcdbdf5c26c98592192da452da1575a786a7bd4232267ed7d467103622957e34` | Application只依赖Kernel/Domain/Ports；Session业务accepted |

WO01-002 revision 4、WO01-002-A、WO02-002-D/E、WO04-001-A、WO04-002-A与WO04-002 revision 5均为 `done/accepted`。`WO-ITEM-04-002` accepted WO bytes SHA-256为`c0600d75051c7eac0348e0e66912744fe6bcc3c3cdfa54cbaf5b7707ee9e4ced`；current Session Domain/Application对Host均零direct edge，source-conformance与业务语义已独立验收。本 WO revision 5现为`ready/ready`，不得恢复旧Host edge或添加test/type/parser/path exemption。

### 2.4 当前可继续 candidate 与恢复裁决

Terra 已在本 WO 三文件 allowlist 中产生一个可继续 candidate。它仍不是 accepted handoff或 release evidence，但 source-conformance amendment 已 accepted，因此可按本 revision 从这些 exact bytes继续：

| Reviewable candidate | SHA-256 | 状态 |
|---|---|---|
| `packages/sdk/test/fixtures/item-01/illegal-imports.v2.json` | `30b4faeee75d0abeb304de99fd75505d7f9e6c0b5dfac678c9f0b981aa27ad09` | `ready_candidate_non_accepted` |
| `scripts/check-architecture.mjs` | `60a1dbd3365c6da810d8ad983c9b660fa4c1f5c432e0c5a093394a3a1958b151` | `ready_candidate_non_accepted` |
| `packages/sdk/test/governance/architecture.test.ts` | `24de67e31ee37123afe38898e32409a5aa23e31148bccb89b1c4a40df3fbda10` | `changes_requested_pre_report_fence_oracle` |

三文件 scanner candidate 现已由全部 accepted source前置解锁，执行者必须从上表三个 exact bytes整体继续。任一 candidate/source SHA漂移则零写入停止并回审，不自行挑选部分 candidate。

独立 reviewer 已确认 scanner production语义正确，但现有 test有两项 acceptance-oracle缺口；均只允许在 `architecture.test.ts` 内修复，不授权修改 scanner/fixture或放宽规则：

1. test必须从fixture raw bytes经test-local parser/canonicalizer独立重算 `SHA256("prologue-architecture-rule-set-v2\0" + canonicalJson(fixture))`，并在clean、failed/truncated与concurrent report断言exact `ruleSetDigest`；不得调用candidate helper或用candidate report自算expected。
2. CASE-017必须用唯一FS probe证明：pre-aborted cancel/timeout在首个FS call前终止且calls=`[]`；mid-collection由命名source/path事件触发；pre-report必须先证明collection、parse/evaluate与second pass全部完成，再abort并断言无report。test-only temp scanner copy还必须在report构造入口加入独立marker/poison：abort必须发生在marker前且marker未触发；精确删除post-second-pass/pre-report `checkAbort(input.abort)` 的mutant必须变红，不能把触发顺延到后续abort check。用第2/7次read或signal读取次数近似阶段不算验收。

## 3. 架构位置与调用链

### 3.1 Runtime named exports

`scripts/check-architecture.mjs` runtime named exports **恰好**三个：

```ts
export class ArchitectureScannerError extends Error {
  readonly code: ArchitectureScannerErrorCode;
  readonly retryable: false;
  readonly causeRef?: ArchitectureCauseRef;
}

export function resolveExport(
  specifier: unknown,
  environment: unknown,
): Promise<Readonly<PackageExportResolution>>;

export function checkArchitecture(
  input: ArchitectureScanInput,
): Promise<Readonly<ArchitectureReport>>;
```

下列只是 TypeScript contract notation，不是额外 runtime exports：

```ts
type ArchitectureEnvironment = "node" | "browser" | "tauri";

type ArchitectureScanInput =
  | Readonly<{
      mode: "production";
      abort?: Readonly<{
        signal: AbortSignal;
        code: "ARCHITECTURE_SCAN_CANCELLED" | "ARCHITECTURE_SCAN_TIMEOUT";
      }>;
    }>
  | Readonly<{
      mode: "fixture";
      root: string;
      abort?: Readonly<{
        signal: AbortSignal;
        code: "ARCHITECTURE_SCAN_CANCELLED" | "ARCHITECTURE_SCAN_TIMEOUT";
      }>;
    }>;

type ArchitectureRuleId =
  | "DOMAIN_DEPENDENCY_DIRECTION"
  | "APPLICATION_DEPENDENCY_DIRECTION"
  | "PUBLIC_FACADE_DEPENDENCY_DIRECTION"
  | "CONSUMER_PUBLIC_IMPORT_BOUNDARY"
  | "ADEPTIFY_RUNTIME_DEPENDENCY";

interface ArchitectureFinding {
  readonly ruleId: ArchitectureRuleId;
  readonly relativeRef: string;
  readonly contentDigest: `sha256:${string}`;
  readonly code:
    | "ARCHITECTURE_LAYER_VIOLATION"
    | "DEEP_IMPORT_FORBIDDEN"
    | "FORBIDDEN_DEPENDENCY";
}

interface ArchitectureReport {
  readonly schemaVersion: 1;
  readonly verdict: "passed" | "failed";
  readonly fixtureDigest: `sha256:${string}`;
  readonly ruleSetDigest: `sha256:${string}`;
  readonly exportManifestDigest: `sha256:${string}`;
  readonly generationIdentityDigest: `sha256:${string}`;
  readonly entrypointPlanDigest: `sha256:${string}`;
  readonly packageManifestSetDigest: `sha256:${string}`;
  readonly sourceSetDigest: `sha256:${string}`;
  readonly scannedSourceFileCount: number;
  readonly scannedPackageManifestCount: number;
  readonly totalFindingCount: number;
  readonly truncated: boolean;
  readonly findings: readonly ArchitectureFinding[];
  readonly reportDigest: `sha256:${string}`;
}
```

所有成功对象 fresh-copy、recursive deep-freeze，不保留 caller/AST/Buffer alias；不含 `implemented`、`ready`、source body、import specifier、package version value、absolute path、PID/time/locale 或 scratch path。

### 3.2 `resolveExport` 唯一语义

1. closed-validate两个 unknown 参数；deep path（`@prologue/sdk/` 前缀但不在 21 行）先报 `DEEP_IMPORT_FORBIDDEN`，其他 unknown specifier报 `PACKAGE_EXPORT_UNKNOWN`，unknown environment报 `PACKAGE_TARGET_UNSUPPORTED`。
2. 以 §2.2 三份 raw bytes和一条 root binding调用 accepted `createEntrypointPlan`；不得自行 parse export map生成第二 registry。
3. 查找 exact row；environment 必须属于该 row；返回恰好 `{specifier,importPath,typesPath,environments}`。
4. accepted plan的 `state/reasonCode/sourceRefs/generationIdentityDigest` 只用于内部 identity check，永不进入 resolution output。

planner failure映射为 `ARCHITECTURE_PACKAGE_TRUTH_INVALID`，`causeRef="entrypoint-plan"`；不得泄漏或透传 mutable raw error。

### 3.3 Error type、stable codes 与 precedence

```ts
type ArchitectureScannerErrorCode =
  | "PACKAGE_EXPORT_UNKNOWN"
  | "PACKAGE_TARGET_UNSUPPORTED"
  | "DEEP_IMPORT_FORBIDDEN"
  | "ARCHITECTURE_INPUT_INVALID"
  | "ARCHITECTURE_FIXTURE_INVALID"
  | "ARCHITECTURE_PACKAGE_TRUTH_INVALID"
  | "ARCHITECTURE_PATH_INVALID"
  | "ARCHITECTURE_SOURCE_UNREADABLE"
  | "ARCHITECTURE_PARSE_FAILED"
  | "ARCHITECTURE_DEPENDENCY_UNRESOLVED"
  | "ARCHITECTURE_REPORT_INVALID"
  | "ARCHITECTURE_SCAN_CANCELLED"
  | "ARCHITECTURE_SCAN_TIMEOUT";

type ArchitectureCauseRef =
  | "argv" | "cwd" | "fixture" | "export-manifest"
  | "package-manifest" | "package-info" | "entrypoint-plan"
  | "scan-root" | "source" | "report" | "abort";
```

`name="ArchitectureScannerError"`、`message=code`、`retryable=false`；enumerable own fields恰好 `code,retryable,causeRef?`，`stack` non-enumerable且不得序列化，raw cause不保存。finding codes不作为 thrown operational error。

第一个失败按以下顺序唯一裁决：input own-shape → abort shape → already-aborted → root/path identity → fixture → export manifest → SDK package manifest → package-info → accepted WO-002 plan → root collection → source/package reads → parse/extract → five-rule evaluation → second-pass identity/bytes → canonical report。后续 operational failure覆盖已发现 finding；从不返回 partial report。cleanup不是 scanner 副作用，因此没有 retryable error。

## 4. 技术逻辑

### 4.1 TypeScript 5.9.3 AST 是唯一 parser

module固定 `import ts from "typescript"`。每个 source 用：

```js
const sourceFile = ts.createSourceFile(
  relativeRef,
  sourceText,
  ts.ScriptTarget.ES2024,
  true,
  ts.getScriptKindFromFileName(relativeRef),
);
const diagnostics = /** @type {
  { readonly parseDiagnostics: readonly import("typescript").Diagnostic[] }
} */ (sourceFile).parseDiagnostics;
```

TypeScript public `.d.ts` 未声明 `parseDiagnostics`，因此只允许上述 version-anchored structural cast；5.9.3 package version先于任何 scan验证。任一 parse diagnostic（包括 JSON）立刻 `ARCHITECTURE_PARSE_FAILED`，不输出位置/message/source snippet。遍历只用 `ts.forEachChild`，提取：

| AST form | dependency edge |
|---|---|
| `ImportDeclaration` | static/default/named/side-effect，含 `import type` |
| `ExportDeclaration` | `export ... from` / `export * from`，含 `export type` |
| `ImportEqualsDeclaration` + `ExternalModuleReference` | `import x = require("x")` |
| `ImportTypeNode` | `import("x").T`，包含 JSDoc import type |
| `CallExpression` expression=`ImportKeyword` | `import("x")` |
| `CallExpression` identifier text=`require` | `require("x")`；即使 local shadow也保守计入 |

module argument只接受 `StringLiteral` 或 `NoSubstitutionTemplateLiteral`。dependency position出现非 literal、空/NUL/backslash-ambiguous specifier时 `ARCHITECTURE_DEPENDENCY_UNRESOLVED`；不静默忽略。comments、ordinary string、regex、template literal text不会形成 edge；template substitution内部的真实 AST dependency call照常遍历。type-only edge与 value edge执行同一规则，不做豁免。

JSON用 fatal UTF-8 + `ts.parseJsonText(relativeRef,text)`；遍历 object properties检测 duplicate key，再做 closed schema。禁止 `JSON.parse` 作为权威 parser。source/JSON均拒绝 BOM、CR、NUL、无 final LF或超过 limits。

### 4.2 Production/fixture roots 与不可变读取窗口

production repository root从本 module URL固定派生；`process.cwd()` realpath必须与其相等。source roots按合同顺序：

| Root | 状态 | 内容 |
|---|---|---|
| `packages` | required | recursive source + package manifests |
| `scripts` | required | recursive source；不收 package manifest |
| `examples` | optional | recursive consumer source + package manifests |
| `templates` | optional | recursive consumer source + package manifests |

root `package.json` 另加入 package manifest set。source extension exact为 `.cjs,.cts,.js,.jsx,.mjs,.mts,.ts,.tsx`。ignored directory name exact为 `.generated,coverage,dist,node_modules,target`；只有 lstat为真实 directory才忽略，同名 symlink仍拒绝。

fixture mode只接受 `{mode:"fixture",root}`；root必须是绝对 real directory、basename以 `prologue-architecture-` 开头、与 production root互不包含，并由测试使用 `mkdtemp(join(tmpdir(),"prologue-architecture-"))` 创建。它必须镜像 fixture `inputPaths` 和同一四个 scan roots；不接受 caller supplied roots/path arrays。scanner仍 import repository accepted planner，但给它 fixture root内的 raw package inputs。

对 root-to-leaf 每一 component先 `lstat`：directory必须 real directory，leaf必须 regular file；任何 symlink、special file、escape、empty/`.`/`..`、backslash、drive/UNC、NUL、case/path spelling drift都 `ARCHITECTURE_PATH_INVALID`。收集每个 component的 `(dev,ino,mode,type)` 和每个 leaf raw bytes；完成 parse/evaluate后按同一路径重做 lstat与read，required/optional root presence、identity、type与bytes任一变化即 fail，不重试。parent/root swap、symlink swap和 delete/recreate即使最终 bytes相同也因 identity变化失败。

limits exact：每个 fixture/source/package manifest `≤1,048,576` bytes；source files `≤10,000`；source raw bytes合计 `≤67,108,864`；package manifests `≤1,000`。超限分别归 `ARCHITECTURE_FIXTURE_INVALID` 或 `ARCHITECTURE_SOURCE_UNREADABLE`，无 partial result。

### 4.3 Path classes 与 exact five rules

relative module specifier以 importer POSIX dirname做 lexical normalization；`.js`不改写为`.ts`、不访问 target，规则只看 normalized path components。逃出 selected root、absolute/backslash/NUL或不能唯一分类时 `ARCHITECTURE_DEPENDENCY_UNRESOLVED`。bare specifier定义为不以 `./`、`../` 或 `/` 开头。

production layer classes：

- `domain(D)`：`packages/sdk/src/<D>/domain.<ext>` 或 `packages/sdk/src/<D>/domain/**.<ext>`；
- `application(D)`：`packages/sdk/src/<D>/application.<ext>` 或 `packages/sdk/src/<D>/application/**.<ext>`；
- `ports(D)`：同一 grammar 的 `ports`；
- `public(D)`：同一 grammar 的 `public`；
- `kernel`：`packages/sdk/src/kernel/**.<ext>`；
- generated entrypoint、Host/adapter/storage/composition等为 `other`，本 WO不为它们创建隐含全局 layer convention。

五个 rule按下表固定顺序执行；每个 source/rule/code最多一条 finding：

| # | Rule ID | from | 唯一 allow / deny 判定 | finding code |
|---:|---|---|---|---|
| 1 | `DOMAIN_DEPENDENCY_DIRECTION` | `domain(D)` | 只允许 relative edge到 `kernel`或同 D `domain`；bare、其他 domain/public/application/ports、Host/adapter/storage/repository/provider/Node/Tauri/Electron全部 deny | `ARCHITECTURE_LAYER_VIOLATION` |
| 2 | `APPLICATION_DEPENDENCY_DIRECTION` | `application(D)` | 只允许 relative edge到 `kernel`、同 D `domain/application/ports`、任意 domain的 explicit `public`；其他/bare均 deny | `ARCHITECTURE_LAYER_VIOLATION` |
| 3 | `PUBLIC_FACADE_DEPENDENCY_DIRECTION` | `public(D)` | 只允许 relative edge到 `kernel`、同 D `application/public`、其他 domain explicit `public`；domain/ports/adapter/Host/storage/repository/composition/provider/bare均 deny | `ARCHITECTURE_LAYER_VIOLATION` |
| 4 | `CONSUMER_PUBLIC_IMPORT_BOUNDARY` | source under `examples/**` or `templates/**` | `@prologue/sdk` edge必须 exact属于 fixture的21行；任何 `@prologue/sdk/*` extra或 relative/bare edge lexical-reaching `packages/sdk/src/**` / `packages/sdk/dist/**` deny；其余 consumer deps不由本规则判定 | `DEEP_IMPORT_FORBIDDEN` |
| 5 | `ADEPTIFY_RUNTIME_DEPENDENCY` | all collected source + package manifests | source specifier等于 `@adeptify` 或以 `@adeptify/` 开头；或 package `dependencies/optionalDependencies/peerDependencies` key同条件即 deny；`devDependencies`不属于 runtime rule | `FORBIDDEN_DEPENDENCY` |

rule 2/3只验证可机械判定的 dependency direction；它不证明某 cross-domain public module的行为合同正确。任何新增 global path convention或 exception都必须升级 fixture/Contract，而不是靠文件名猜测。

### 4.4 Abort、并发、崩溃与恢复

- scanner不创建 timer；caller传入 exact signal + cancel/timeout code。input shape先验证，此后在第一次 read前、每次 lstat/read/parse/evaluate之间、second pass与report前检查；命中即对应稳定 code，`causeRef="abort"`，无 report。
- 两次 concurrent scan不共享 Map/cache/lock/receipt；同一 immutable bytes必须 report byte-identical。文件变化由读取窗口拒绝，不做 last-writer-wins。
- scanner零写入；进程崩溃后从头运行。不存在 `reconciliation_required`、partial receipt或自动重放。
- CLI pipe可能在 OS crash 后看到截断 bytes；consumer只有在 process exit `0`、完整 canonical JSON parse与 `reportDigest`复算都成立时接受，单独 stdout片段不是 evidence。

## 5. Contract

### CTR-ITEM-01-001

- **Surface：** `resolveExport(specifier, environment) → PackageExportResolution`。
- **输入 / 输出：** 只消费 accepted current WO-002 planner的21-row package truth；返回恰好`specifier/importPath/typesPath/environments`，不返回state/readiness。
- **稳定错误：** `PACKAGE_EXPORT_UNKNOWN`、`PACKAGE_TARGET_UNSUPPORTED`、`DEEP_IMPORT_FORBIDDEN`、planner drift统一`ARCHITECTURE_PACKAGE_TRUTH_INVALID`。
- **Mock / 消费方：** independent 21-row resolver oracle；WO-004/005/006与clean consumer。
- **版本：** 消费 design anchor `entrypoint-generation-v4`，其 wire `generatorContract=entrypoint-generation-v3`与digest pins不变；沿用ExportManifest/2；resolution字段/环境语义变化需package/API review。

### CTR-ITEM-01-013

- **Surface：** `checkArchitecture(input) → ArchitectureReport/1`与`ArchitectureScannerError`。
- **输入 / 输出：** fixed production/external-fixture roots + closed FX-ITEM-01-002 + accepted current WO-002 plan → canonical bounded report；§3.3拥有完整error set。
- **稳定错误：** §3.3 exact 13个operational code；finding只用`ARCHITECTURE_LAYER_VIOLATION`、`DEEP_IMPORT_FORBIDDEN`、`FORBIDDEN_DEPENDENCY`。
- **Mock / 消费方：** external `mkdtemp` AST/path/hash/CLI mutation oracle；WO-009 CI/release owner。
- **版本：** design anchor `architecture-scanner-v2`、fixture schema `2`、report schema `1`；parser/rule/path class/specifier/report/preimage/exit变化必须review。

### FX-ITEM-01-002 v2 closed oracle

`packages/sdk/test/fixtures/item-01/illegal-imports.v2.json` 必须为 UTF-8、LF、final LF、无 BOM/CR/NUL；顶层及所有 nested object exact keys、array order和值如下，不允许 description/regex/glob/exception等自由字段：

```json
{
  "schemaVersion": 2,
  "fixtureId": "FX-ITEM-01-002",
  "parser": {
    "package": "typescript",
    "version": "5.9.3",
    "scriptTarget": "ES2024",
    "sourceExtensions": [".cjs", ".cts", ".js", ".jsx", ".mjs", ".mts", ".ts", ".tsx"],
    "dependencyForms": ["import-declaration", "export-declaration", "import-equals", "import-type", "dynamic-import", "commonjs-require"]
  },
  "scan": {
    "sourceRoots": [
      {"path": "packages", "required": true},
      {"path": "scripts", "required": true},
      {"path": "examples", "required": false},
      {"path": "templates", "required": false}
    ],
    "packageManifestRoots": ["package.json", "packages", "examples", "templates"],
    "ignoredDirectoryNames": [".generated", "coverage", "dist", "node_modules", "target"],
    "limits": {"maxFileBytes": 1048576, "maxSourceFiles": 10000, "maxSourceBytes": 67108864, "maxPackageManifests": 1000}
  },
  "rules": [
    {"ruleId": "DOMAIN_DEPENDENCY_DIRECTION", "fromClass": "domain", "decision": "same-domain-domain-or-kernel-only", "stableCode": "ARCHITECTURE_LAYER_VIOLATION"},
    {"ruleId": "APPLICATION_DEPENDENCY_DIRECTION", "fromClass": "application", "decision": "same-domain-domain-application-ports-or-explicit-public-or-kernel-only", "stableCode": "ARCHITECTURE_LAYER_VIOLATION"},
    {"ruleId": "PUBLIC_FACADE_DEPENDENCY_DIRECTION", "fromClass": "public", "decision": "same-domain-application-public-or-cross-domain-public-or-kernel-only", "stableCode": "ARCHITECTURE_LAYER_VIOLATION"},
    {"ruleId": "CONSUMER_PUBLIC_IMPORT_BOUNDARY", "fromClass": "consumer", "decision": "exact-21-public-specifiers-only", "stableCode": "DEEP_IMPORT_FORBIDDEN"},
    {"ruleId": "ADEPTIFY_RUNTIME_DEPENDENCY", "fromClass": "source-and-runtime-package-maps", "decision": "deny-adeptify-runtime", "stableCode": "FORBIDDEN_DEPENDENCY"}
  ],
  "allowedPublicSpecifiers": [
    "@prologue/sdk", "@prologue/sdk/agent", "@prologue/sdk/app-data", "@prologue/sdk/artifact", "@prologue/sdk/character", "@prologue/sdk/data-source", "@prologue/sdk/delivery", "@prologue/sdk/function", "@prologue/sdk/hooks", "@prologue/sdk/host/tauri", "@prologue/sdk/mcp", "@prologue/sdk/memory", "@prologue/sdk/model", "@prologue/sdk/permissions", "@prologue/sdk/plugin", "@prologue/sdk/session", "@prologue/sdk/skill", "@prologue/sdk/source", "@prologue/sdk/testing", "@prologue/sdk/tool", "@prologue/sdk/ui-control"
  ],
  "inputPaths": {
    "exportManifest": "packages/sdk/test/fixtures/item-01/export-manifest.v2.json",
    "packageManifest": "packages/sdk/package.json",
    "packageInfo": "packages/sdk/src/package-info.ts",
    "entrypointPlanner": "scripts/generate-entrypoints.mjs"
  }
}
```

validator必须逐字段与上述常量相等；21 specifier还要与 accepted current WO-002 plan exact-set/order/target/environment相等，fixture不是第二 package truth。

## 6. 行为与边界

| Behavior | 场景 | 可观察结果 |
|---|---|---|
| `BEH-ITEM-01-002` | unknown/deep/unsupported export或export能解析但plan state unavailable | stable resolver code；四字段resolution不升级capability state |
| `BEH-ITEM-01-020` | AST five-rule scan、malformed/path race、abort、并发/重跑 | exact finding/error/report/exit semantics；无partial report、write、shared cache或type-only豁免 |

### Canonical report、preimages 与 CLI

### 6.1 Canonicalization 与 hashes

SHA-256统一 `sha256:` + 64 lowercase hex。canonical JSON只允许 null/boolean/string/finite safe integer/array/plain object；object keys递归按 JS UTF-16 code-unit comparator (`a < b`) 排序，array保留合同顺序；禁止 `localeCompare`、insertion order、undefined/NaN/Infinity/bigint/symbol/accessor。

| Field | exact preimage |
|---|---|
| `fixtureDigest` | fixture raw bytes |
| `ruleSetDigest` | UTF8(`prologue-architecture-rule-set-v2\0` + canonicalJson(validated complete fixture object)) |
| `packageManifestSetDigest` | UTF8(`prologue-architecture-package-set-v1\0` + canonicalJson(rows)) |
| `sourceSetDigest` | UTF8(`prologue-architecture-source-set-v1\0` + canonicalJson(rows)) |
| `reportDigest` | UTF8(`prologue-architecture-report-v1\0` + canonicalJson(reportWithoutReportDigest)) |

source/package rows恰好 `{relativeRef,byteLength,contentDigest}`，分别按 `relativeRef` code-unit排序。`exportManifestDigest`、`generationIdentityDigest` 与 `entrypointPlanDigest`必须直接取 accepted planner output并独立重算验证，不另造 hash。

finding按 `(ruleId,relativeRef,contentDigest,code)` 使用 code-unit comparator去重排序；`totalFindingCount`是完整 unique count，`findings`保留前 200，`truncated = totalFindingCount > 200`，`verdict="passed"`当且仅当 count=0。report构造两次 canonical bytes必须相同，否则 `ARCHITECTURE_REPORT_INVALID`。

### 6.2 Exact CLI grammar/output

module direct-run guard与 accepted WO-002相同，不用 fs realpath识别主模块。只接受：

```text
node scripts/check-architecture.mjs --verify-only
node scripts/check-architecture.mjs --verify-only --json
```

禁止无参数、`--fixture`、`--root`、`--environment`、`--output`、`--json=...`、重复/换序/extra参数与 stdin config。argv在任一 product read前验证。

| 情况 | stdout | stderr | exit |
|---|---|---|---:|
| clean / text | `ARCHITECTURE_VALID\n` | empty | 0 |
| clean / json | canonical report JSON + LF | empty | 0 |
| findings / text | empty | `ARCHITECTURE_VIOLATION\n` | 1 |
| findings / json | canonical failed report JSON + LF | empty | 1 |
| operational error / either | empty | `<stable-code>\n` | 1 |

`ARCHITECTURE_VIOLATION`只是 CLI marker，不是 thrown error code。CLI不得先写 partial JSON/text；完整结果准备后一次 write。

## 7. 验收案例与 independent oracle

focused test可 import三个 production exports；必须自己用 literal expected rows、Node `crypto`与 canonical oracle重算，不调用 production canonical/hash helper，不复制 production parser或依赖旧 fixture v1。

| Case | 触发 | exact oracle |
|---|---|---|
| `CASE-001` | import module本身 | 无 scan read/write、stdout/stderr/exitCode mutation；exports恰好3个 |
| `CASE-002` | 21 specifier × allowed environment | resolver恰好四字段、frozen；unknown/deep/unsupported分别三 stable codes；无 capability state |
| `CASE-003` | comment/string/regex/no-substitution template含 import-like text | 零 edge；同文件真实 import仍被提取 |
| `CASE-004` | static import、side-effect import、import type、export/export type from、import=、ImportTypeNode/JSDoc | type/value均按同一 layer rule finding |
| `CASE-005` | literal dynamic import/require；template substitution内真实 call | 提取；local-shadowed require仍保守提取 |
| `CASE-006` | nonliteral dynamic import/require | `ARCHITECTURE_DEPENDENCY_UNRESOLVED`、无 report |
| `CASE-007` | malformed TS/JS/JSON、duplicate JSON key、BOM/CR/NUL/no final LF | exact parse/input stable error、无 partial findings |
| `CASE-008` | Domain allowed same-domain/kernel与 forbidden Host/adapter/provider/repository/other-domain/bare | positive零 finding；每种 negative exact rule/code；accepted WO02-002-D/WO04-001-A source为positive regression，amendment前两条Host edge为external negative fixture |
| `CASE-009` | Application allowed set与每个 forbidden class | exact `APPLICATION_DEPENDENCY_DIRECTION` matrix |
| `CASE-010` | Public allowed set与每个 forbidden class | exact `PUBLIC_FACADE_DEPENDENCY_DIRECTION` matrix |
| `CASE-011` | examples/templates用21 public、extra deep、relative repo src/dist | allowed零 finding；deep exact code；resolution不变 readiness |
| `CASE-012` | source `@adeptify` / `@adeptify/*`；三 runtime package maps；devDependency only | 前四命中；dev-only不命中 runtime rule |
| `CASE-013` | 201 unique file/rule/code findings | total=201、retained=200、truncated=true、verdict=failed、canonical first 200 |
| `CASE-014` | source/package traversal permutations | set/report bytes与digests相同，不依赖 locale/time/cwd spelling |
| `CASE-015` | file/dir/root symlink、special file、parent swap、delete/recreate、optional-root appear/disappear | `ARCHITECTURE_PATH_INVALID`或unreadable；不跟随、不重试、无 report |
| `CASE-016` | 1 MiB/10k/64 MiB/1k边界恰好与+1 | 恰好上限可继续；+1 fail closed |
| `CASE-017` | pre-read、named mid-collection、post-evaluate/second-pass pre-report三类fence，cancel/timeout逐类覆盖 | pre-read FS calls exact `[]`；其余由test-only named probe证明已到目标阶段；caller code exact、无 report；invalid input优先于 abort |
| `CASE-018` | 两个并发 immutable fixture scan | canonical reports byte-identical；无 shared state/lock/write |
| `CASE-019` | accepted WO-002 generated identity header出现在 generated `.ts` comment | parser忽略 header；wire v3 plan identity fields exact透传；不增加 export/member |
| `CASE-020` | CLI clean/findings/error × text/json + all invalid argv | §6.2 stdout/stderr/exit exact；failed JSON exit 1（修复旧 bug） |
| `CASE-021` | validation中任一命令尝试改 lock或node_modules | wrapper以 entry count/digest drift失败 |

### 7.1 Definition of Done 与唯一 validation wrapper

#### 7.1.1 DoD

- [ ] 三文件 scoped diff；fixture字节恰好§5 closed schema，无 v1/regex/glob第二真相。
- [ ] TypeScript `5.9.3` AST覆盖六种 dependency forms与parse diagnostics；没有 tokenizer/grep/substring authority。
- [ ] 五条 rule、path classes、package maps、21 specifier resolution-only语义与本页 exact。
- [ ] API/error/report/preimage/CLI均 exact；输出 bounded/redacted/deep-frozen；failed JSON exit `1`。
- [ ] `ruleSetDigest`由fixture raw bytes经test-local canonicalizer独立复算，并覆盖clean/failed-truncated/concurrent reports；不使用candidate helper或candidate-derived expected。
- [ ] external `mkdtemp`测试覆盖正负、type-only、malformed、201 truncation、symlink/parent swap、limits、abort、并发与恢复。
- [ ] accepted WO02-002-D/WO04-001-A production scan零 finding；不以 exemption隐藏 amendment前 ITEM-04 violation。
- [ ] direct installed Vitest `--no-cache`、direct strict ES2024 tsc、两条 CLI全部通过；lock + `node_modules` zero drift。
- [ ] 无 corepack/pnpm/npm/npx/install、无产品代码/package/lock/artifact/evidence/cache改动。

#### 7.1.2 唯一 exact wrapper

`cwd=/Users/yijunwang/code/prologue`，timeout `180s`，expected exit `0`。预先要求 Node `v24.14.0`、Vitest `4.1.10`、TypeScript `5.9.3` exact；不满足即停止，不安装或修复。

```sh
CI=1 NO_COLOR=1 node --input-type=module <<'NODE'
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, readFileSync, readdirSync, readlinkSync } from "node:fs";
import { join, relative } from "node:path";

const root = process.cwd();
const regular = (path) => {
  const stat = lstatSync(path);
  if (!stat.isFile()) throw new Error(`NOT_REGULAR:${relative(root, path)}`);
};
if (process.version !== "v24.14.0") throw new Error("NODE_VERSION_MISMATCH");
regular(join(root, "node_modules/vitest/vitest.mjs"));
regular(join(root, "node_modules/typescript/bin/tsc"));
const vitestPackage = JSON.parse(readFileSync(join(root, "node_modules/vitest/package.json"), "utf8"));
const typescriptPackage = JSON.parse(readFileSync(join(root, "node_modules/typescript/package.json"), "utf8"));
if (vitestPackage.version !== "4.1.10" || vitestPackage.bin?.vitest !== "./vitest.mjs") {
  throw new Error("VITEST_ENTRY_MISMATCH");
}
if (typescriptPackage.version !== "5.9.3" || typescriptPackage.bin?.tsc !== "./bin/tsc") {
  throw new Error("TSC_ENTRY_MISMATCH");
}

function snapshot() {
  const entries = [];
  const visit = (path) => {
    const stat = lstatSync(path, { bigint: true });
    const type = stat.isFile() ? "file" : stat.isDirectory() ? "directory" : stat.isSymbolicLink() ? "symlink" : "other";
    const target = stat.isSymbolicLink() ? readlinkSync(path) : "";
    const rawDigest = stat.isFile() ? createHash("sha256").update(readFileSync(path)).digest("hex") : "";
    entries.push([
      relative(root, path).replaceAll("\\", "/"), type, stat.mode, stat.uid, stat.gid, stat.size,
      stat.mtimeNs, stat.ctimeNs, stat.birthtimeNs, target, rawDigest,
    ].join("\0"));
    if (stat.isDirectory()) for (const name of readdirSync(path).sort()) visit(join(path, name));
  };
  visit(join(root, "pnpm-lock.yaml"));
  visit(join(root, "node_modules"));
  return {
    count: entries.length,
    digest: createHash("sha256").update(entries.join("\n")).digest("hex"),
  };
}

const commands = [
  ["node", ["scripts/check-architecture.mjs", "--verify-only"]],
  ["node", ["scripts/check-architecture.mjs", "--verify-only", "--json"]],
  ["node", ["node_modules/vitest/vitest.mjs", "run", "--no-cache", "packages/sdk/test/governance/architecture.test.ts"]],
  ["node", [
    "node_modules/typescript/bin/tsc", "--noEmit", "--pretty", "false", "--strict",
    "--noUncheckedIndexedAccess", "--exactOptionalPropertyTypes", "--useUnknownInCatchVariables",
    "--verbatimModuleSyntax", "--isolatedModules", "--noEmitOnError", "--forceConsistentCasingInFileNames",
    "--module", "NodeNext", "--moduleResolution", "NodeNext", "--target", "ES2024", "--lib", "ES2024",
    "--types", "node,vitest", "--allowJs", "--checkJs", "--skipLibCheck", "false",
    "scripts/check-architecture.mjs", "packages/sdk/test/governance/architecture.test.ts",
  ]],
];
const before = snapshot();
for (const [program, args] of commands) {
  const result = spawnSync(program, args, {
    cwd: root,
    env: { ...process.env, CI: "1", NO_COLOR: "1" },
    stdio: "inherit",
  });
  if (result.status !== 0 || result.signal !== null) {
    throw new Error(`COMMAND_FAILED:${program} ${args.join(" ")}`);
  }
}
const after = snapshot();
if (before.count !== after.count || before.digest !== after.digest) {
  throw new Error("VALIDATION_WRITE_DETECTED");
}
console.log(JSON.stringify({
  status: "VALIDATION_ZERO_DRIFT",
  entries: after.count,
  snapshotDigest: after.digest,
}));
NODE
```

wrapper不创建 snapshot/evidence file；`atime`因 read可改变而不入 oracle，其余 path/type/mode/uid/gid/size/mtime/ctime/birthtime/symlink-target/file-bytes与entry count必须前后 exact。禁止用三个 suite aggregate、package-manager wrapper或缓存结果替代。

## 8. 失败与恢复

- 五项 prerequisite/source-conformance任一不满足：零本 WO产品写入，按§2报告 exact未 accepted WO ID/source；当前没有未关闭 prerequisite。
- input/parser/path/read/report失败：无 report、无重试；修正 owner input后从头运行。
- finding：返回完整 bounded failed report；不是 operational error，也不自动修复。
- crash/abort：零 durable state；新进程在新 external fixture root从头重跑，不复用 partial stdout。
- validation失败：只保留 allowlist内便于 review的 patch；不得改 Contract/fixture oracle、删断言、安装依赖或加 exemption制造通过。
- 若实现需要新增 parser、rule、path class、error、report field、public specifier或写 side effect，停止并交回 ITEM-01 design owner。

## 9. 开工顺序

### 9.1 三文件 allowlist

| Path | 操作 | Owner |
|---|---|---|
| `packages/sdk/test/fixtures/item-01/illegal-imports.v2.json` | create | ITEM-01 / this WO |
| `scripts/check-architecture.mjs` | replace | ITEM-01 / this WO |
| `packages/sdk/test/governance/architecture.test.ts` | replace | ITEM-01 / this WO |

禁止修改其他 docs/product source/package/lock/workflow/API report、旧 fixture、generator、领域 source，以及 `node_modules/**`、artifact/evidence/manifest/generated/cache/repo-local scratch。测试临时文件仅在 OS temp，必须 `finally/afterEach`清理；cleanup失败使测试失败。

### 9.2 执行顺序与下游 handoff

1. 核对 `WO-ITEM-01-002-A` 为 `done/accepted`，并核对本页§2.2两份 exact post-amendment SHA。
2. 核对§2.4三个 candidate SHA与两个 accepted source SHA；任一不等零写入回审。
3. 记录三文件 scoped status，保留共享脏工作树；不回滚其他 patch。
4. 从§2.4 exact candidate 继续；不重建或只挑部分 candidate，不改任何 accepted source 或增加 exemption。
5. 运行§7.1.2 wrapper与 scoped diff/whitespace；任何失败按§8。
6. handoff只报告三文件、fixture raw digest、`ruleSetDigest`、focused/tsc/CLI/zero-drift结果与 unresolved；不创建额外结果目录。
7. reviewer accepted后向 WO-ITEM-01-009交付 `CTR-ITEM-01-013`、`BEH-ITEM-01-020`、report schema/preimage、exact CLI semantics和validation result；下游不得复制 parser/rules或把 clean scan当 capability truth。

### 9.1 Accepted handoff（2026-08-10）

| Path | Accepted SHA-256 | 结论 |
|---|---|---|
| `packages/sdk/test/fixtures/item-01/illegal-imports.v2.json` | `30b4faeee75d0abeb304de99fd75505d7f9e6c0b5dfac678c9f0b981aa27ad09` | closed rule/case fixture |
| `scripts/check-architecture.mjs` | `60a1dbd3365c6da810d8ad983c9b660fa4c1f5c432e0c5a093394a3a1958b151` | TypeScript 5.9 AST scanner / CLI |
| `packages/sdk/test/governance/architecture.test.ts` | `e8a930c8914e759d7646ec4fc5c3e4de7e4ed3f58a3f05bafca7ae2eaf960646` | 21 cases；independent rule-set digest与abort-fence mutation oracle |

独立 reviewer 验收：Blocker/P1/P2均为0，`unresolved=[]`；formal focused `21/21`、strict TypeScript、CLI text/JSON与zero-drift均通过。production clean report为48 sources、2 manifests、0 findings；`ruleSetDigest=sha256:90537d5c04bbef0a45883b0a5ae069ced305759b1e3536908d6bdb580d682e53`。精确删除post-second-pass/pre-report abort fence的mutant得到20/21、唯一CASE017失败，证明report construction marker gate有效。
