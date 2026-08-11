# WO-ITEM-01-002-A Governance test source-conformance amendment

> 这是一个 post-acceptance、test-only 的原子 source-conformance amendment。它不改 production Contract，不修 scanner，不为 test 增加 parser/path exemption。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-01` / `ACT-ITEM-01-002-A` |
| Design anchor / revision | `governance-test-static-loader-conformance-v1` / `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `governance` / `M1` |
| 已完成前置 | accepted `WO-ITEM-01-001` 与 `WO-ITEM-01-002` |
| 后继 | `WO-ITEM-01-003` revision 4；本 WO accepted 前其保持 `ready/blocked` |
| Contract / Behavior | `CTR-ITEM-01-001`、`CTR-ITEM-01-013` / `BEH-ITEM-01-001/002/005/011/020` |

## 1. 功能与目标

修复两份已 accepted governance test source 与 architecture scanner 的真实 Contract 冲突：

1. `bootstrap.test.ts` 在 dependency position 使用 `ImportKeyword + TemplateExpression(${importNonce})`；
2. `entrypoint-generation.test.ts` 在 dependency position 使用带 URL query 的 `ImportKeyword + TemplateExpression`。

scanner 的原则保持不变：**fixed production roots 内任一 source、任一 dependency position 的 nonliteral import 都必须 fail closed**。Test、fixture、governance harness、type-only edge 均没有豁免。

本 amendment 的唯一结果是把两处 runtime loading 改为在 AST 和真实运行中都不存在 dependency-position nonliteral edge 的形式，同时保留 WO-001/002 所有已 accepted 行为、case、独立 oracle、direct CLI、strict TypeScript 与 zero-drift 回归。

## 2. 必要背景与系统边界

### 2.1 Exact accepted pre-amendment source

开工前必须使用 independent SHA-256 核对；任一不等则零写入停止，不从 Git HEAD、聊天或相邻 WO 猜测新 preimage：

| Accepted source | Exact pre-amendment SHA-256 | 历史 owner |
|---|---|---|
| `packages/sdk/test/governance/bootstrap.test.ts` | `d6abc3190284f42c6cf5cfa612fdeec950493e4bd9daecd4e4736df0badac07d` | WO-ITEM-01-001 accepted test source |
| `packages/sdk/test/governance/entrypoint-generation.test.ts` | `8c68b2be35bb050c2011f6ce1484c14e86c838b360b85d5781de428eeee54926` | WO-ITEM-01-002 accepted handoff |

下列 production/source truth 只读且必须保持 exact：

| Read-only source | SHA-256 |
|---|---|
| `scripts/verify-toolchain-bootstrap.mjs` | `58167bc868871d903346a0f339800c13f5f7e1556a9907462341ad1b1a7a20c5` |
| `scripts/generate-entrypoints.mjs` | `d547ac0e27ac45c6c14a3245dcaf2738cb72fc8d70f67bf6466020fd1125959a` |
| `packages/sdk/test/fixtures/item-01/export-manifest.v2.json` | `2b898d6c7ecb4ce94f5415dec7a55c1fa91f2b4e21d08bd0e7891edb6653298b` |
| `packages/sdk/package.json` | `1740f9a45a21a27b426198979bbfad33d10da371d4d85fb2652fb71886de6073` |
| `packages/sdk/src/package-info.ts` | `73fbe2beb0757e042ccf9075616c23284ad5c5cf6e33dc0f8323387c2c8442e0` |

### 2.2 不可改的原 accepted 行为

- `bootstrap-anchor-v5` suite title、case matrix、raw/self/semantic/path/Git timeout/process/window/write/redaction oracle 不变。
- Bootstrap module surface 仍必须真实调用 external repository copy 的 `verifyBuildInput()`；module success 仍检查 receipt exact keys、descriptors、recursive freeze、freshness 与 canonical digest；module failure 仍检查原始 child 中 error 的 name/message/code/retryable/own keys/descriptors/no-cause/undefined-stack/redaction，不能用 CLI result 代替 module oracle。
- `entrypoint-generation-v4` 仍恰好 18 个 top-level `CASE-001`～`CASE-018`；package/plan/identity/atomic emitter/fault/crash/Proxy/redaction/declaration/environment 断言不变。
- Generator runtime named exports 仍恰好 `EntrypointGenerationError/createEntrypointPlan/emitEntrypoints`；只能改取得 namespace 的方式，不能删除 exact export-set assertion。
- WO-001/002 的 historical accepted source SHA 不得被覆写为 amendment SHA；本 WO accepted 后以 post-amendment note 显式 supersede 两份 **test source only**。Production outputs、wire digest 和原 accepted 结论不 supersede。

### 2.3 非目标

- 不改 scanner 的 parser/rule/error/report/fixture，不把 test 排除出 production roots。
- 不改 verifier/generator production source、package/lock/workspace/tsconfig、`node_modules/**`、Vitest config 或任一其他 test。
- 不使用 `vi.importActual`、`createRequire`、`new Function`、运行时 `eval()`、`vm`、opaque Worker loader、parser ignore comment、改扩展名或 test path allowlist 来隐藏 dependency edge。
- 不将 dynamic import 改成 dynamic `require`/loader API 规避 AST；不削弱 scanner 对 nonliteral import 的 `ARCHITECTURE_DEPENDENCY_UNRESOLVED`。
- 不创建 artifact、evidence、manifest、snapshot file、cache、repo-local scratch 或新 fixture。

## 3. 架构位置与调用链

```text
accepted WO-001/002 test source + exact production pins
→ two-file test-only source amendment                       [ITEM-01 / this WO]
   ├─ bootstrap: parent test → fixed child module source
   │             → static literal import of temp verifier
   │             → module API call + in-child oracle projection
   └─ entrypoint: static literal namespace import
                 → existing runtime export-set assertion
→ independent TypeScript 5.9.3 dependency-position oracle
→ WO-001 focused + strict + zero-drift regression
→ WO-002 focused + strict + zero-drift regression
→ maintainer records exact post-amendment SHA and accepts
→ WO-ITEM-01-003 revision 4 may resume from its frozen candidate
```

Scanner 仍是 production-root dependency conformance 的唯一 owner。本 WO 只让已 accepted tests 符合该 Contract，不会产生第二 scanner、第二 package truth 或 readiness receipt。

## 4. 技术逻辑

### 4.1 Bootstrap test：fixed child module runner

`bootstrap.test.ts` 必须删除 production AST 中的 `importNonce`、`importVerifier(root)` 及实际 `ImportKeyword + TemplateExpression`。不得保留 dead helper 或只用 comment suppress。

以 test-owned fixed child module source 取代。Child source 的唯一被测 dependency declaration必须是这条 static literal import：

```js
import { verifyBuildInput } from "./scripts/verify-toolchain-bootstrap.mjs";
```

parent 以 `process.execPath` 启动该 fixed source：cwd 恰好 external repository root，argv 恰好 `--input-type=module --eval <fixed-child-source>`，`encoding=utf8`、`maxBuffer=65536`、`timeout=5000`、`windowsHide=true`，env 是当前 test env 的 fresh copy。这里的 Node `--eval` 只执行冻结的 **static-literal module source**；禁止在 child source 中构造 specifier、调用 runtime `eval()` 或使用 nonliteral import。每次新 child process 自然提供 fresh module graph，不再需 URL query/cache nonce。

Child 必须在原始对象所在 process 内生成 closed JSON envelope：

```ts
type BootstrapModuleEnvelope =
  | Readonly<{
      kind: "success";
      receipt: BootstrapReceipt;
      oracle: Readonly<{
        receiptFrozen: boolean;
        digestRowsFrozen: boolean;
        everyDigestRowFrozen: boolean;
        toolchainFrozen: boolean;
        receiptOwnKeys: readonly string[];
        statusDescriptor: Readonly<{
          configurable: boolean;
          enumerable: boolean;
          value: "passed";
          writable: boolean;
        }>;
      }>;
    }>
  | Readonly<{
      kind: "failure";
      error: Readonly<{
        isError: boolean;
        name: string;
        message: string;
        code: unknown;
        retryable: unknown;
        enumerableKeys: readonly string[];
        enumerableJson: string;
        codeDescriptor: unknown;
        retryableDescriptor: unknown;
        nameEnumerable: boolean;
        stackValueIsUndefined: boolean;
        hasOwnCause: boolean;
      }>;
    }>;
```

- success 只在原 receipt 完成 freeze/descriptor/own-key 投影后输出一行 JSON + LF；stderr empty，exit `0`。Parent 必须同时断言 envelope oracle 和原 receipt canonical fields/digests。
- failure 在 catch boundary 直接投影原 error descriptors/redaction fact，输出一行 JSON + LF；stderr empty，exit `0`；parent 不得伪造一个本地 Error 再断言它。`assertModuleError` 必须改为对 child projection 的 exact assertion。
- spawn/timeout/signal/nonzero/malformed envelope/extra stdout/stderr 是 test harness failure，不得被归一为 `BUILD_INPUT_INVALID`。
- 原 Git-window、timeout shim、PATH process markers、environment override 与 watchdog 均继续在 parent 组织；async child 必须允许 parent 在 marker 出现后完成原 mutation/release。CLI surface 继续走原 `runCli`，不用 child envelope 代替。
- 原已存在的 child-script strings 中若执行 module import，specifier 必须是在该 child source 中已 JSON-quoted 成 `StringLiteral` 的 exact file URL；不增加新 nonliteral dependency position。

### 4.2 Entrypoint test：static namespace oracle

test 当前已有对 `../../../../scripts/generate-entrypoints.mjs` 的 static literal import。必须改为唯一 namespace import，并从该 namespace 取得原三个 bindings；不增加第二 import source：

```ts
import * as generatorModule from "../../../../scripts/generate-entrypoints.mjs";

const {
  EntrypointGenerationError,
  createEntrypointPlan,
  emitEntrypoints,
} = generatorModule;
```

`CASE-017` 尾部删除带 query 的 runtime dynamic import，原 exact export-set assertion直接使用 `Object.keys(generatorModule).sort()`。不改 case title、case count、redaction checks、generator bindings 或任一其他 oracle。`pathToFileURL` 若仍被其他 accepted child-script literal 使用则保留；只有在整个 source 无引用时才可删除 import。

### 4.3 Source-conformance invariant

两文件 amendment 后必须同时成立：

1. TypeScript 5.9.3 `createSourceFile(..., ES2024, true, ...)` parse diagnostics 为零；
2. 所有 `ImportDeclaration` / `ExportDeclaration from` / `ImportEquals` / `ImportTypeNode` / actual `ImportKeyword` / actual `require` dependency position 都是 literal；
3. 对两份 accepted test source，actual `ImportKeyword` call 数量必须为 `0`；child source 文本另外用 TypeScript AST parse，恰好一条上述 static verifier import、零 `ImportKeyword` call；
4. `importNonce`、`?v5-oracle=`、`?redaction-exports=` 不得再出现于两文件的可执行 source；
5. 不存在 scanner fixture/rule/path 改动，不存在 `@ts-ignore`、scanner-ignore 或 parser exemption marker。

## 5. Contract

本 WO 不新增 public/runtime Contract ID。它是 `CTR-ITEM-01-001` 的 accepted test harness 与 `CTR-ITEM-01-013` fixed-root fail-closed 义务的 source-conformance amendment。

### CTR-ITEM-01-001

- **Surface：** accepted bootstrap/entrypoint governance test source-conformance amendment；不新增 runtime export。
- **输入 / 输出：** 两份 exact accepted pre-amendment test source → 两份只改 module-loading 方式的 post-amendment test source。
- **稳定错误：** preimage/production pin drift、child runner protocol drift、原 case/descriptor/deep-freeze/redaction/digest oracle 缺失均为 `precondition_failed`，零 accepted handoff。
- **Mock / 消费方：** 原 WO-001/002 independent test oracle；consumer 为它们各自的 focused/strict/zero-drift gate 与后继 WO-003。
- **版本：** 不改 `bootstrap-anchor-v5`、`entrypoint-generation-v4`、wire schema 或 production digest；只以 `governance-test-static-loader-conformance-v1` 显式 supersede test source SHA。

### CTR-ITEM-01-013

- **Surface：** fixed production-root dependency-position source conformance；governance test 与test path 无例外。
- **输入 / 输出：** 两份 amended test source + fixed child module source → TypeScript 5.9.3 AST 中零 actual dynamic ImportKeyword、所有 dependency position literal、零 parser/path exemption。
- **稳定错误：** 任一 dependency-position nonliteral edge 仍按 production scanner Contract 归 `ARCHITECTURE_DEPENDENCY_UNRESOLVED`；本 WO 不新增或映射稳定错误。
- **Mock / 消费方：** 第 7.2 节 independent AST oracle；consumer 为 WO-ITEM-01-003 revision 4 production scan。
- **版本：** `architecture-scanner-v2`、fixture 2、report 1 全部不变。

| 状态 | 事件 | 结果 |
|---|---|---|
| `ready` | 两份 pre-amendment SHA 与五份 read-only production SHA exact | 可写两文件 allowlist |
| `ready` | 任一 pin drift、需改第三文件或需削弱 scanner | 零写入，回到 `contract_review` |
| `implementing` | 任一 group validation 失败 | 只保留两文件内 reviewable patch；不删断言、不安装修复 |
| `verifying` | 两组原回归 + source-conformance 全部 exit 0，scoped diff exact | 交维护者独立复审 |
| `done` | 维护者重算 post-amendment SHA、确认无未决项并 accepted | 将两份 exact SHA 记录在本 WO accepted handoff，再显式解锁 WO-003 |

amendment 没有 durable product state、partial commit 或 reconciliation。验收进程崩溃后从两文件 scoped diff 和 exact preimage 重新运行；不重用 test temp root，不从旧 stdout 猜测 pass。

## 6. 行为与边界

### 6.1 Write allowlist

| Path | 操作 | 唯一 owner |
|---|---|---|
| `packages/sdk/test/governance/bootstrap.test.ts` | modify | ITEM-01 / this WO |
| `packages/sdk/test/governance/entrypoint-generation.test.ts` | modify | ITEM-01 / this WO |

最终任务 diff 必须恰好两份文件，不是“最多两份”。

### 6.2 Denylist

`scripts/check-architecture.mjs`、`packages/sdk/test/fixtures/item-01/illegal-imports.v2.json`、`packages/sdk/test/governance/architecture.test.ts`、两份 production module、所有 package/lock/workspace/config、`node_modules/**`、`docs/**`、`.github/**`、API report、artifact/evidence/cache/snapshot/generated output、任一其他 source/test 都是禁止写入。

OS `mkdtemp` 只用原 tests 已冻结的临时运行；每次必须 finally 清理。它不属于 repository output。

## 7. 验收

| Case | Trigger | Independent oracle |
|---|---|---|
| `AMEND-001` | 核对两 source + 五 production pins | 任一 drift 在 write 前失败 |
| `AMEND-002` | bootstrap success module surface | child 内 receipt/descriptors/deep-freeze，parent 内 canonical receipt/digest；无 CLI 代替 |
| `AMEND-003` | bootstrap raw/path/semantic/Git/process/window/error cases | 原 suite 全数通过；child runner failure 不被归一为 product error |
| `AMEND-004` | entrypoint `CASE-001`～`CASE-018` | 18/18；namespace keys exact；plan/identity/fault/crash/declaration oracle 不变 |
| `AMEND-005` | TypeScript AST 扫两文件与 fixed child source | 零 parse diagnostic；actual `ImportKeyword` count=0；所有 dependency position literal |
| `AMEND-006` | 分别运行 bootstrap / entrypoint regression group | 每组自己的 `pnpm-lock.yaml` + `node_modules` snapshot before/after exact；无交叉掩盖 |
| `AMEND-007` | scoped status/diff | 只有两 allowlist source；scanner candidate SHA 不变；无 artifact/evidence/cache |

### 7.1 Exact direct argv manifest

下列 JSON 是执行 argv 的唯一 machine-readable 投影。`stdinRef` 指向本页后续 exact inline source，不是 caller 可替换参数：

```json
{
  "cwd": "/Users/yijunwang/code/prologue",
  "environment": {"CI": "1", "NO_COLOR": "1"},
  "groups": [
    {
      "id": "bootstrap-regression",
      "timeoutMs": 180000,
      "commands": [
        ["node", "scripts/verify-toolchain-bootstrap.mjs", "--verify-only"],
        ["node", "scripts/verify-toolchain-bootstrap.mjs", "--verify-only", "--json"],
        ["node", "node_modules/vitest/vitest.mjs", "run", "--no-cache", "packages/sdk/test/governance/bootstrap.test.ts"],
        ["node", "node_modules/typescript/bin/tsc", "--noEmit", "--pretty", "false", "--strict", "--noUncheckedIndexedAccess", "--exactOptionalPropertyTypes", "--useUnknownInCatchVariables", "--module", "NodeNext", "--moduleResolution", "NodeNext", "--target", "ES2024", "--lib", "ES2024", "--types", "node,vitest", "--allowJs", "--checkJs", "--skipLibCheck", "false", "scripts/verify-toolchain-bootstrap.mjs", "packages/sdk/test/governance/bootstrap.test.ts"]
      ]
    },
    {
      "id": "entrypoint-regression",
      "timeoutMs": 180000,
      "commands": [
        ["node", "scripts/generate-entrypoints.mjs", "--verify-only"],
        ["node", "scripts/generate-entrypoints.mjs", "--verify-only", "--json"],
        ["node", "node_modules/vitest/vitest.mjs", "run", "--no-cache", "packages/sdk/test/governance/entrypoint-generation.test.ts"],
        ["node", "node_modules/typescript/bin/tsc", "--noEmit", "--pretty", "false", "--strict", "--noUncheckedIndexedAccess", "--exactOptionalPropertyTypes", "--useUnknownInCatchVariables", "--module", "NodeNext", "--moduleResolution", "NodeNext", "--target", "ES2024", "--lib", "ES2024", "--types", "node,vitest", "--allowJs", "--checkJs", "--skipLibCheck", "false", "scripts/generate-entrypoints.mjs", "packages/sdk/test/governance/entrypoint-generation.test.ts"]
      ]
    },
    {
      "id": "source-conformance",
      "timeoutMs": 30000,
      "argv": ["node", "--input-type=module"],
      "stdinRef": "WO-ITEM-01-002-A#7.2"
    }
  ]
}
```

### 7.2 Exact independent source-conformance stdin

```js
import { readFileSync } from "node:fs";
import ts from "typescript";

const paths = [
  "packages/sdk/test/governance/bootstrap.test.ts",
  "packages/sdk/test/governance/entrypoint-generation.test.ts",
];
const literal = (node) => ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node);
for (const path of paths) {
  const text = readFileSync(path, "utf8");
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.ES2024, true, ts.ScriptKind.TS);
  if (source.parseDiagnostics.length !== 0) throw new Error(`PARSE_DIAGNOSTIC:${path}`);
  let importKeywordCalls = 0;
  const visit = (node) => {
    if (ts.isImportDeclaration(node) && !literal(node.moduleSpecifier)) throw new Error(`NONLITERAL_STATIC:${path}`);
    if (ts.isExportDeclaration(node) && node.moduleSpecifier !== undefined && !literal(node.moduleSpecifier)) throw new Error(`NONLITERAL_EXPORT:${path}`);
    if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
      if (node.moduleReference.expression === undefined || !literal(node.moduleReference.expression)) throw new Error(`NONLITERAL_IMPORT_EQUALS:${path}`);
    }
    if (ts.isImportTypeNode(node) && (!ts.isLiteralTypeNode(node.argument) || !literal(node.argument.literal))) throw new Error(`NONLITERAL_IMPORT_TYPE:${path}`);
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      importKeywordCalls += 1;
      if (node.arguments.length !== 1 || !literal(node.arguments[0])) throw new Error(`NONLITERAL_DYNAMIC:${path}`);
    }
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "require") {
      if (node.arguments.length !== 1 || !literal(node.arguments[0])) throw new Error(`NONLITERAL_REQUIRE:${path}`);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  if (importKeywordCalls !== 0) throw new Error(`ACTUAL_DYNAMIC_IMPORT_FORBIDDEN:${path}`);
}
const bootstrap = readFileSync(paths[0], "utf8");
const entrypoint = readFileSync(paths[1], "utf8");
if (bootstrap.includes("importNonce") || bootstrap.includes("?v5-oracle=")) throw new Error("BOOTSTRAP_NONCE_REMAINS");
if (!bootstrap.includes('import { verifyBuildInput } from "./scripts/verify-toolchain-bootstrap.mjs";')) throw new Error("STATIC_CHILD_IMPORT_MISSING");
if (entrypoint.includes("?redaction-exports=")) throw new Error("ENTRYPOINT_QUERY_IMPORT_REMAINS");
if (!entrypoint.includes('import * as generatorModule from "../../../../scripts/generate-entrypoints.mjs";')) throw new Error("STATIC_NAMESPACE_IMPORT_MISSING");
console.log(JSON.stringify({status:"GOVERNANCE_TEST_SOURCE_CONFORMANT",files:paths.length}));
```

### 7.3 Exact zero-drift wrapper

process 必须是 Node `v24.14.0`，Vitest/TypeScript package 必须分别是 `4.1.10` / `5.9.3`；不符即停止，不 install/sync。用下列唯一 wrapper 执行前两组；它在每组前后独立 snapshot，不产生文件：

```sh
CI=1 NO_COLOR=1 node --input-type=module <<'NODE'
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, readFileSync, readdirSync, readlinkSync } from "node:fs";
import { join, relative } from "node:path";

const root = process.cwd();
if (process.version !== "v24.14.0") throw new Error("NODE_VERSION_MISMATCH");
const vitest = JSON.parse(readFileSync(join(root, "node_modules/vitest/package.json"), "utf8"));
const typescript = JSON.parse(readFileSync(join(root, "node_modules/typescript/package.json"), "utf8"));
if (vitest.version !== "4.1.10" || typescript.version !== "5.9.3") throw new Error("TOOL_VERSION_MISMATCH");
const sha = (value) => createHash("sha256").update(value).digest("hex");
function snapshot() {
  const rows = [];
  const visit = (path) => {
    const stat = lstatSync(path, {bigint:true});
    const type = stat.isFile() ? "file" : stat.isDirectory() ? "directory" : stat.isSymbolicLink() ? "symlink" : "other";
    const target = stat.isSymbolicLink() ? readlinkSync(path) : "";
    const raw = stat.isFile() ? sha(readFileSync(path)) : "";
    rows.push([relative(root,path).replaceAll("\\","/"),type,stat.mode,stat.uid,stat.gid,stat.size,stat.mtimeNs,stat.ctimeNs,stat.birthtimeNs,target,raw].join("\0"));
    if (stat.isDirectory()) for (const name of readdirSync(path).sort()) visit(join(path,name));
  };
  visit(join(root,"pnpm-lock.yaml"));
  visit(join(root,"node_modules"));
  return {count:rows.length,digest:sha(rows.join("\n"))};
}
const groups = [
  ["BOOTSTRAP_REGRESSION_ZERO_DRIFT", [
    ["node",["scripts/verify-toolchain-bootstrap.mjs","--verify-only"]],
    ["node",["scripts/verify-toolchain-bootstrap.mjs","--verify-only","--json"]],
    ["node",["node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/governance/bootstrap.test.ts"]],
    ["node",["node_modules/typescript/bin/tsc","--noEmit","--pretty","false","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--module","NodeNext","--moduleResolution","NodeNext","--target","ES2024","--lib","ES2024","--types","node,vitest","--allowJs","--checkJs","--skipLibCheck","false","scripts/verify-toolchain-bootstrap.mjs","packages/sdk/test/governance/bootstrap.test.ts"]],
  ]],
  ["ENTRYPOINT_REGRESSION_ZERO_DRIFT", [
    ["node",["scripts/generate-entrypoints.mjs","--verify-only"]],
    ["node",["scripts/generate-entrypoints.mjs","--verify-only","--json"]],
    ["node",["node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/governance/entrypoint-generation.test.ts"]],
    ["node",["node_modules/typescript/bin/tsc","--noEmit","--pretty","false","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--module","NodeNext","--moduleResolution","NodeNext","--target","ES2024","--lib","ES2024","--types","node,vitest","--allowJs","--checkJs","--skipLibCheck","false","scripts/generate-entrypoints.mjs","packages/sdk/test/governance/entrypoint-generation.test.ts"]],
  ]],
];
for (const [marker, commands] of groups) {
  const before = snapshot();
  for (const [program,args] of commands) {
    const result = spawnSync(program,args,{cwd:root,env:{...process.env,CI:"1",NO_COLOR:"1"},stdio:"inherit"});
    if (result.status !== 0 || result.signal !== null) throw new Error(`COMMAND_FAILED:${program} ${args.join(" ")}`);
  }
  const after = snapshot();
  if (before.count !== after.count || before.digest !== after.digest) throw new Error(`${marker}:WRITE_DETECTED`);
  console.log(JSON.stringify({status:marker,entries:after.count,snapshotDigest:after.digest}));
}
NODE
```

source-conformance 再单独运行第 7.1 组 3 exact argv，stdin 恰好第 7.2 code block，timeout `30000ms`，expected exit `0`。禁止 `corepack/pnpm/npm/npx/.bin`、install/update/sync、删除 `--no-cache` 或用 package script 替代 direct entries。

## 8. 失败与恢复

- **Preflight failure：** 任一 accepted/source/tool pin 不等时零写入；不生成新 pin，不改 production 重签。
- **Child runner failure：** spawn timeout/signal/nonzero/malformed envelope/extra stdout/stderr 是 test-harness failure，不归一为 product error；下次从新 child process 重跑。
- **Regression failure：** 只保留两文件 allowlist 中的 reviewable patch；不删断言、改 expected、安装依赖或修 scanner 制造通过。
- **Crash/cancel：** 没有 durable product state；清理原 tests 的 OS temp roots，在新 process/root 从头重跑，不复用 partial stdout。
- **Partial source edit：** 未通过两组回归与维护者 accepted 前，两文件都不是 accepted handoff；WO-003 持续 blocked。
- **Rollback：** 只回退本 WO 两文件 patch，不回滚共享工作树、scanner candidate 或任一 production source。

## 9. 开工顺序

### 9.1 Definition of Done 与 accepted handoff 规则

- [x] 两份 pre-amendment source 与五份 production source 开工 pin exact。
- [x] 最终 diff 恰好两份 allowlist；scanner candidate 三 SHA 与 production bytes 未变。
- [x] Bootstrap actual AST 无 dynamic ImportKeyword；fixed child source 只有 static literal verifier import；module/deep-freeze/error/redaction oracle 仍在原 child object/process 上断言。
- [x] Entrypoint 只使用 static literal namespace import；`CASE-017` exact export set 与全部 18 cases 不变。
- [x] 第 7.3 两组分别 exit `0` 且各自 zero drift；第 7.2 source-conformance exit `0`。
- [x] 无 parser/test path exemption，无 production/scanner/fixture/package/lock/node_modules/docs 代码外的任务 diff，无 artifact/evidence/cache。
- [x] 维护者独立复算两份 post-amendment SHA、确认 `unresolved=[]`，将 execution 置 `done`，在本页追加 exact accepted output table。
- [x] 只在上一步完成后，修订 WO-ITEM-01-003 的 accepted source pin 并将它从 `blocked` 转 `ready`；不以文件已改或自测绿色静默改 accepted handoff。

Accepted handoff（2026-08-10，Sol XHigh 独立复审 `ACCEPT`）：

| Accepted output | SHA-256 | 验收事实 |
|---|---|---|
| `packages/sdk/test/governance/bootstrap.test.ts` | `5b43b4c671c4060be753908a6622df4ae131cb3384ac2655a56c10b4d8319dbd` | 13/13；同 child fresh/no-alias；import-only 零副作用；canonical stdout framing；strict/CLI 通过 |
| `packages/sdk/test/governance/entrypoint-generation.test.ts` | `a4c03732397524dba34d41d6c0999aa2f04b2e5f9a4bb7e35cdeb0f341312e42` | 18/18；static namespace import；`CASE-017` exact export set；strict/CLI 通过 |

两组 zero-drift 均为 `entries=1433`、snapshot digest `3db1ad62309f0b98b14a14b1d3ff51ff077157049e8a1cfebb35316d3116be22`；第 7.2 返回 `GOVERNANCE_TEST_SOURCE_CONFORMANT`；production 五个 pin 与 WO-003 三个 candidate pin 均未漂移；`unresolved=[]`。

实现者 handoff 只报告：两份 changed source、两份 post-amendment SHA、两个 zero-drift marker/count/digest、source-conformance result、scoped diff/whitespace 和 unresolved。不创建额外证据文件。

### 9.2 Exact implementation order

1. 核对§2.1 两份 accepted test SHA、五份 production SHA、Node/Vitest/TypeScript exact version与两文件 scoped status；任一不符即停止。
2. 先在 `bootstrap.test.ts` 实现 fixed child module protocol、in-child success/error descriptor projection 与 parent exact assertions，删除 nonce/nonliteral loader；运行 bootstrap group。
3. 再在 `entrypoint-generation.test.ts` 改为 static namespace import并保留 exact export-set assertion；运行 entrypoint group。
4. 运行§7.2 independent source-conformance argv；再重跑§7.3 整体 wrapper，防止后一文件改动影响前一回归。
5. 检查 scoped diff/whitespace、重算两份 post-amendment SHA，确认§2.1 五份 production SHA 与 WO-003 三 candidate SHA 不变。
6. 只提交§9.1 的 handoff facts；维护者独立复审/accepted 前不改 WO-003 状态或 source pins。
