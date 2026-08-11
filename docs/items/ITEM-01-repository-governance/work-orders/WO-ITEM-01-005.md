# WO-ITEM-01-005 技术任务书（revision 3）

> Revision 3 取代 revision 2。它保留 `package-integrity-v2` 的产品与安全语义，移除普通源码 pin、历史 pre/postimage 和全仓快照门。实现者只需读取本文件、当前四文件候选、当前 package/VENDOR truth，以及已完成的 WO-004-A。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-01` / `ACT-ITEM-01-005` |
| Design anchor / revision | `package-integrity-v2-current` / `3` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `governance` / `M1` |
| Design owner | ITEM-01 maintainers |
| Implementation owner | ITEM-01；只写 §6.1 四文件 |
| Direct semantic predecessor | current `done` WO-ITEM-01-002 |
| Execution prerequisite | current `done` WO-ITEM-01-004-A revision 2 |
| Contract / Behavior | `CTR-ITEM-01-003` / `BEH-ITEM-01-003`、`BEH-ITEM-01-010`；本 revision 不修订 wire |

## 1. 功能与目标

每个 release candidate 都必须以消费者实际安装的 **真实 npm gzip tarball bytes** 进入门禁。Scanner 只接受一个 regular-file 外部 `.tgz`，用 closed one-member gzip、USTAR/local PAX reader 在内存中解析，绑定 current package manifest、reviewed dependency policy 与 canonical VENDOR ledger，再运行四类 deny rule，返回 bounded、deterministic、redacted 的 `PackageIntegrityReport/1`。

本次交付保留 `package-integrity-v2` 的完整能力：

- 真实 gzip/tar 输入；virtual bundle、目录 walk、recipe JSON 都不是 inspected artifact；
- single gzip member、closed USTAR/local PAX、path/type/duplicate/terminator/size bounds；
- tar 内 `package/package.json` 与 current `packages/sdk/package.json` 的 canonical semantics 绑定；
- exact reviewed dependency policy 与 exact canonical VENDOR ledger 绑定；
- `FORBIDDEN_DEPENDENCY`、`UNREGISTERED_VENDOR`、`SECRET_DETECTED`、`PACKAGE_CONTENT_FORBIDDEN` 四类 finding；
- 完整 finding 先 dedupe/sort，再截到 200 条；tarball/report canonical digest 可供下游绑定；
- exact module/CLI surface、22-case independent oracle、semantic mutants、architecture/docs 回归和 clean scope。

**用户结果：** WO-006 builder、WO-009 CI 与 WO-014 release gate 只能消费“这一份 tarball exact bytes 已由 current scanner、policy、vendor ledger 与 package truth 完整检查且零 deny finding”的结果。Parser unavailable、policy/ledger substitution、archive ambiguity、secret/vendor/source 污染都不能制造 pass。

当前四文件是未验收 implementation candidate，不是已完成结果。现有 focused green 只能说明已有路径可运行，不能替代 §7 的独立 oracle、mutant、严格类型检查和代码审查。

## 2. 必要背景与系统边界

### 2.1 输入、输出与 owner

| 输入 / 输出 | owner / truth | 本 Action 的责任 |
|---|---|---|
| external `.tgz` regular file | WO-006 builder / caller-owned OS scratch | 只读 exact bytes；scanner 不创建、不修复、不 extract artifact |
| `packages/sdk/package.json` | WO-002 package metadata owner | 每次调用读取 current regular file；与 tar 内 manifest 做 canonical semantic equality |
| `package-integrity-policy.v1.json` | ITEM-01 / 本 WO | exact schema-1 raw bytes、canonical digest与semantic validation；只允许 reviewed exact versions |
| ITEM-30 `migration/VENDOR.md` | ITEM-30 provenance owner | exact current raw bytes/canonical digest；只解析唯一 Approved section |
| `contaminated-package-v2.bundle.json` | ITEM-01 test fixture | test-only exact semantic vector与mutation schedule；不能传给 scanner |
| `PackageIntegrityReport/1` | `CTR-ITEM-01-003` | fresh deep-frozen report；canonical JSON由下游计算 report digest |

Dependency policy exact raw payload为 89-byte UTF-8、LF-only、final LF：

```json
{
  "schemaVersion": 1,
  "allowedDependencies": {
    "@tauri-apps/api": "2.11.1"
  }
}
```

Policy 与 VENDOR 的 raw canonical digest 是 reviewed product input，不是普通源码开工 pin。二者的 bytes、digest或语义发生变化时，必须由对应 owner review并发新 revision；scanner不得自动接受更宽 policy或替代 ledger。

### 2.2 下游消费者

- WO-ITEM-01-006 在 verified staging 前把 canonical integrity-report digest绑定进 `BuildManifest/2`。
- WO-ITEM-01-009 把 exact integrity gate 作为 CI/release required check。
- WO-ITEM-01-014 只消费 current accepted package-integrity result评估 Core gate。
- ITEM-30 用同一 gate 验证迁移后的 clean package与vendor provenance。

WO-006/009 仍等待本 WO 自身 `done`；WO-004-A 完成只解除执行前置，不提前接受本 candidate。

### 2.3 当前 candidate review findings

2026-08-11 的 current-byte code review发现以下缺口；它们不是新 Contract blocker，但必须在本 WO 内关闭：

1. 当前测试虽有 22 个 top-level title，实际只覆盖浅层样例；多个 case 与其名称不一致。`PI2-BOUND-001` 只测 compressed `+1`，`PI2-BOUND-002` 实际只测 truncated gzip，未覆盖 uncompressed/header/path/finding exact/+1 与先排序后截断。
2. 13 个 semantic mutant与 shallow-tar mutant尚未实现；当前绿测不能证明 gzip/tar/PAX/policy/VENDOR/package binding、full-scan、sort-before-slice、final reread或 CLI pre-FS gate确实可杀 bypass。
3. Scanner与test source都仍有 `// @ts-nocheck`，因此当前strict命令没有证明这两份实现通过类型检查；test另有named candidate import与实际dynamic import。Revision 3要求两份source都移除`@ts-nocheck`，test只保留一份tracked static-literal namespace import，并由strict TypeScript/architecture直接检查。
4. Scanner把 ordinary `package-info.ts` 与 package source digest当成产品输入。Current revision只读取 current package owner文件并用 read-window绑定；不得恢复普通source/test SHA开工门或第二package truth。
5. 共用 JSON parser强制所有 JSON final LF，因而会误拒绝语义合法但无 final LF 的 tar manifest；final LF只属于 exact policy/fixture bytes，不是 package JSON semantic requirement。
6. VENDOR non-empty table当前可接受零 data row，负向矩阵也不足；任意 prose/code span/other table不得注册。Vendor subtree仅指 root `vendor/`、`third_party/`、`third-party/`，不能因任意深层同名 segment误报。
7. CLI candidate未证明异步 stream write failure归一为 exit 2，invalid argv也未证明零 fs/zlib/hash；module/CLI text/JSON四结局需逐 byte验收。
8. Test cleanup只断言“某种 throw”，没有要求 exact `ENOENT`，也没有 cleanup fault、crash/restart与多输入并发覆盖；资源无法证明 absent时必须使 case失败。

实现者应从 current candidate继续修正，不恢复旧 scanner/test，不删 v2 fixtures，也不得通过削弱 oracle让现有代码保持绿色。

### 2.4 明确非目标

- 不 build/publish RC，不运行 package manager，不联网查询 advisory，不生成 SBOM，不编辑/批准 VENDOR。
- 不证明 `dist/**` 来自哪一份 source graph；WO-006拥有 source/API/plan/tarball cross-binding。
- 不扫描任意 consumer repository，不接受 in-memory bundle、directory或fixture recipe作为 artifact。
- 不把 raw body、match、offset、secret、absolute path、native parser error、stack/cause写入 report、CLI或error。
- 不新增 public field、不改变 `PackageIntegrityReport/1`、policy schema 1或 owner边界。

## 3. 架构位置与调用链

```text
WO-006 external real .tgz
→ inspectPackage exact input validation
→ current package + exact policy + exact VENDOR + tarball immutable read window
→ one-member gzip validation
→ no-extract USTAR/local-PAX parse
→ package/policy/VENDOR semantic binding
→ four scanners over every regular package file
→ full dedupe + code-unit sort + bounded report
→ final input reread fence
→ fresh PackageIntegrityReport/1
→ WO-006 BuildManifest / WO-009 CI / WO-014 Core gate
```

`packages/sdk/package.json` 仍是 package truth，ITEM-30 `VENDOR.md` 仍是 provenance truth。本 scanner只验证与绑定，不创建第二份 package/export/dependency/vendor registry。

Production不创建 scratch、cache、sidecar、lock、journal或durable receipt；唯一 write发生在 CLI stdout/stderr。Test writer只在每 case 自己的 OS temp root内创建真实 `.tgz`、temporary scanner mutant与runner，并负责严格清理。

## 4. 技术逻辑

### 4.1 Module surface、输入与稳定错误

`scripts/check-package-integrity.mjs` named exports恰好：

```js
export class IntegrityError extends Error {}
export async function inspectPackage(input) {}
```

Dynamic import module本身零 fs/zlib/hash、零stdout/stderr、零exitCode与handler副作用。`inspectPackage`只接受 non-null plain data object，own enumerable keys恰为 `tarballPath/vendorRegistryPath/dependencyPolicyPath`，三个值均为 primitive non-empty string。Array/class/accessor/symbol/extra/missing/Proxy trap或validation-time mutation全部归一化；shape invalid时不得开始任何 I/O。

所有 input/path/I/O/gzip/tar/JSON/policy/VENDOR/window/internal failure只抛：

```json
{"code":"SCANNER_UNAVAILABLE","causeRef":"<closed>","retryable":false}
```

- `name/message/code = IntegrityError/SCANNER_UNAVAILABLE/SCANNER_UNAVAILABLE`；
- `causeRef` closed set：`input | package-truth | dependency-policy | vendor-ledger | gzip | tar | package-manifest | scan | input-window`；
- `cause` absent；stack absent或 exact `IntegrityError: SCANNER_UNAVAILABLE`；
- raw error、path、body、errno、secret与parser text不得逃逸。

四个 deny rule ID只出现在 report finding，不能作为 thrown error。

### 4.2 Current input binding 与 read window

开工时直接确认四份current candidate source/fixture target、current `packages/sdk/package.json`与current VENDOR ledger都存在且为non-symlink regular file。WO-004-A必须为`done`，且没有其他active writer拥有同一路径。普通源码/test/WO SHA、历史preimage或postimage不是开工条件。

Runtime input规则：

1. 以 `import.meta.url` 推导 canonical repository root；policy与VENDOR caller path必须分别等于 fixed canonical repository path。
2. Tarball path必须absolute、normalized、realpath-equal，位于repository root外，leaf为regular non-symlink file；policy、VENDOR、package truth位于root内。
3. Root到leaf每个component在read前后都用`lstat({bigint:true})`验证；parent是non-symlink directory，leaf是non-symlink regular file。各输入不得alias同一`(dev,ino)`。
4. 顺序读取 current package、policy、VENDOR、tarball；read前按size bound，read后要求byte length一致。Scanner可为产品结果计算in-memory content digest，但不得内置普通package/source/test digest。
5. 两份独立 report construction的canonical bytes必须相同；随后以同序重新component-check与reread，identity、metadata、bytes任一变化均为`SCANNER_UNAVAILABLE/input-window`。Window通过前不得返回report或写CLI。

Bounds：compressed tarball `67,174,400` bytes inclusive，`+1`在body read前拒绝；uncompressed tar `67,108,864` bytes inclusive，`+1`拒绝。Package/policy/VENDOR仍受各自 exact product semantics与合理read bound，不接受env/caller override。

这些observable checks不宣称Node path API提供dirfd/openat级瞬时anti-ABA；但deterministic symlink/special/parent-or-leaf swap、read中bytes/inode变化与末尾恢复path必须fail closed。

### 4.3 One-member gzip

只接受一个RFC 1952 member：magic `1f 8b`、CM=`8`、FLG=`0`、MTIME=`0`、XFL=`0|2|4`、OS=`0|3|255`。拒绝optional header、reserved flag、dictionary、concatenated member与member后任意trailing byte。

Reader必须证明DEFLATE consumed-byte boundary，验证trailer CRC32与ISIZE，并在inflate时执行uncompressed max bound。不能只检查magic后调用会吞多member的宽松gunzip。Truncated/invalid block、CRC/ISIZE mismatch、output `64 MiB + 1`、非512-byte aligned tar全部`SCANNER_UNAVAILABLE/gzip`。

### 4.4 Closed USTAR、local PAX 与 path

Reader只在bounded memory解析，不extract、不调用system tar/npm。每个512-byte header必须满足：

- magic exact `ustar\0`、version exact `00`、unsigned checksum exact；numeric field只接受non-negative ASCII octal及NUL/space padding，拒绝sign、overflow、base-256与padding后数字。
- accepted typeflag只有NUL/`0` regular、`5` directory、`x` local PAX。Directory size必须0；regular/PAX body length与512 padding exact且padding全零。
- `1/2/3/4/6/7/g/L/K`及unknown type全部拒绝；accepted type的linkname/device fields必须empty/zero。
- header count最多`10,000` inclusive；stream以至少两个连续zero block结束，之后只能是完整zero block。Missing terminator、partial/nonzero tail拒绝。

Resolved path来自USTAR `prefix/name`或紧邻local PAX `path`：strict UTF-8、Unicode NFC、UTF-8 bytes `1..4096`、segment bytes `1..255`、depth `1..64`。只接受POSIX `/`；拒绝absolute/drive/backslash/NUL/control、empty/`.`/`..` segment和segment首尾ASCII whitespace。Regular path不得尾随`/`；directory必须恰有一个terminal `/`。Materialized entry只能是`package/` directory或其non-empty descendant，且恰好一个regular `package/package.json`。

Duplicate基于resolved normalized path；raw/PAX alias、file-directory collision、file-as-parent、directory-as-file与duplicate PAX carrier全部拒绝。

Local PAX只接受一个或多个 exact `<decimal-byte-length><space><key>=<UTF8-value>\n` record，length按byte计数且无leading zero。Key closed set为`path/size/mtime`，不得duplicate/unknown；`size` canonical decimal且等于下一header/body，`mtime` canonical non-negative decimal。PAX必须立即绑定下一条regular/directory；PAX→PAX、orphan、global与unconsumed override拒绝。Carrier path只接受safe `PaxHeader/<basename>`，自身不进入package file table。

### 4.5 Strict JSON、package binding 与 dependency policy

JSON使用fatal UTF-8、LF-only、无BOM/CR/NUL且能检测任意nesting duplicate key的parser；只接受object/array/string/finite number/boolean/null，拒绝`-0`。Canonical JSON递归按UTF-16 code-unit key order排序，array保序。

Tar manifest必须为object，但不要求末尾LF；其canonical semantics与本次read window中的current `packages/sdk/package.json`不等时，增加一条`PACKAGE_CONTENT_FORBIDDEN/package.json`并继续其他scanner。Malformed、duplicate-key或non-object manifest是`SCANNER_UNAVAILABLE/package-manifest`。

Dependency fields closed set为`dependencies/devDependencies/optionalDependencies/peerDependencies`；missing视为空，present必须是plain object，value必须primitive string。Name必须是normalized lowercase npm ASCII name，总长`1..214`；version必须exact SemVer 2.0.0。Range/tag/path/file/git/URL/workspace/link/alias/empty/unknown name或policy外版本都产生`FORBIDDEN_DEPENDENCY/package.json`；四个map全部检查。

Policy raw bytes必须逐byte等于§2.1 payload并匹配reviewed canonical digest；parser仍须验证root keys恰为`schemaVersion/allowedDependencies`、schema exact 1、map non-empty、keys code-unit ordered且name/version valid。Raw/semantic drift均`SCANNER_UNAVAILABLE/dependency-policy`，不能降级为content finding。

### 4.6 Canonical VENDOR parser

VENDOR whole file必须strict UTF-8、LF-only、无BOM/CR/NUL并匹配current reviewed raw length/canonical digest。`## Approved vendored entries`必须恰好一次；只解析它到下一`## `heading之间的body。

Current empty ledger只接受周围各一个blank line的exact `None.`。未来non-empty ledger必须整体替换为exact 9-column table，至少一条data row且不能同时出现`None.`：

```md
| Prologue destination | Source repository | Revision | Source path | License | Modifications | Notices | Test evidence | Approval |
|---|---|---|---|---|---|---|---|---|
| `packages/sdk/<relative-path>` | <non-empty> | <non-empty> | <non-empty> | <non-empty> | <non-empty> | <non-empty> | <non-empty> | <non-empty> |
```

每row恰9 cells，无escaped pipe/multiline/HTML；destination恰一个backtick span且为normalized `packages/sdk/` descendant。Rows按destination code-unit严格升序且唯一，其余cell trim后non-empty、无backtick/control。Approved section外的prose/list/code span/table一律不登记。

Tar中的vendor path只在relativeRef处于root `vendor/`、`third_party/`、`third-party/` subtree，或file bytes含case-insensitive `copied from`、`vendor-in:`、`source:`时进入vendor rule；只有exact approved destination可豁免。

### 4.7 Four finding families 与 canonical report

对每个regular package file扫描raw bytes；文本规则使用bounded ASCII byte matcher，不做lossy decoding：

1. `FORBIDDEN_DEPENDENCY`：§4.5 dependency violation；或任一file含case-sensitive `@adeptify/`。每个relativeRef最多一条。
2. `UNREGISTERED_VENDOR`：§4.6 vendor marker命中且relativeRef不在exact approved set。每个relativeRef最多一条。
3. `SECRET_DETECTED`：`sk-` + 至少20个safe token chars、`AKIA` + 16个uppercase/digit、PEM private-key header，或closed `api_key|secret|token` label（两侧不是ASCII identifier char）assignment + 至少20个safe chars。只记录file，不记录match/value/offset；`mytoken=`等substring不能误命中closed label rule。
4. `PACKAGE_CONTENT_FORBIDDEN`：manifest semantic drift；任一path segment为`test/tests/__tests__/fixture/fixtures/coverage/node_modules/.git`；lockfile、`.env*`、`.tsbuildinfo`、`.map/.tsx/.vue/.svelte`、non-declaration `.ts`；或bytes含case-insensitive `product-ui-route` / exact `Nexus Quiet Shell`。每个relativeRef最多一条。

Finding的`relativeRef`去掉唯一`package/`prefix；`contentDigest`是file exact bytes的`sha256:<lowercase hex>`。Dedupe/sort key为`(ruleId,relativeRef,contentDigest)`，用UTF-16 code-unit order，不用locale/OS order。

先完整收集、dedupe、sort，再保留first 200。Full count `>200`时`truncated=true`；`passed`严格等于`fullFindingCount===0 && truncated===false`。Report恰为：

```ts
type CanonicalPackageIntegrityReport = Readonly<{
  schemaVersion: 1;
  tarballDigest: `sha256:${string}`;
  passed: boolean;
  truncated: boolean;
  findings: readonly Readonly<{
    ruleId: string;
    relativeRef: string;
    contentDigest: `sha256:${string}`;
  }>[];
}>;
```

每次返回fresh recursively deep-frozen graph；相同immutable inputs的canonical report bytes与digest相同，不同调用对象不alias。Report schema不新增policy/VENDOR字段；current scanner revision与product input preflight提供绑定。

### 4.8 `FX-ITEM-01-005` v2 recipe

`contaminated-package-v2.bundle.json`保持two-space JSON、LF-only、final LF，root keys恰为`schemaVersion/fixtureId/files/archiveMutationIds/oracle`。Semantic vector保持：

- `schemaVersion=2`、`fixtureId=FX-ITEM-01-005`；
- `package.json`含`@adeptify/client-core=1.0.0`且与current package truth不同；
- `dist/index.js`含fake `sk-` canary；
- `vendor/unregistered-slice.js`含unregistered `SOURCE:` marker；
- archiveMutationIds exact ordered set：`gzip-bad-magic`、`gzip-reserved-flags`、`gzip-crc`、`gzip-isize`、`gzip-concatenated`、`gzip-trailing`、`tar-bad-checksum`、`tar-bad-magic`、`tar-base256`、`tar-short-terminator`、`tar-nonzero-tail`、`path-absolute`、`path-traversal`、`path-backslash`、`path-nul`、`duplicate-raw`、`duplicate-pax`、`symlink`、`hardlink`、`device`、`fifo`、`global-pax`、`gnu-long-path`、`unknown-type`；
- oracle requiredRuleIds exact four-rule set；mustNotContain保留fake secret与POSIX/Windows user path canary。

Test须把fixture raw text和semantics与test-owned literal双向比较；mutation ID以exhaustive switch映射真实tar/gzip writer mutation。Fixture不能提供candidate report、sort/parser/hash helper或expected shortcut。

### 4.9 Exact CLI

Main argv只接受：

```text
node scripts/check-package-integrity.mjs --tarball <canonical-absolute-external-path>
node scripts/check-package-integrity.mjs --tarball <canonical-absolute-external-path> --json
```

Argv shape必须在任何fs/zlib/hash前完成。拒绝equals form、relative/empty/NUL path、reordered/duplicate/unknown/help/version/positional/vendor/policy override。

| result | exit | stdout | stderr |
|---|---:|---|---|
| passed text | 0 | `PACKAGE_INTEGRITY_VALID\n` | empty |
| denied text | 1 | empty | `PACKAGE_INTEGRITY_DENIED\n` |
| passed JSON | 0 | canonical report + one LF | empty |
| denied JSON | 1 | canonical report + one LF | empty |
| invalid argv / unavailable | 2 | empty | `SCANNER_UNAVAILABLE\n` |
| output failure | 2 | 原目标stream的fault结果；不得二次写或改投 | 原目标stream的fault结果；不得二次写或改投 |

CLI不得输出finding摘要、usage、absolute path、raw error或stack。Report/window fence完成前不写任何byte；output callback/error必须settle，write failure不能被同步`try/catch`假装成功。

### 4.10 状态、并发、崩溃与恢复

```text
untrusted inputs
→ scannable immutable bytes
→ full candidate finding set
→ bounded canonical report
→ final reread fence
→ passed | denied

任一结构/read/parser/window failure → unavailable，无partial report/output
```

Production无durable state，不接受AbortSignal/timeout/env override；process crash后caller隔离外部artifact并在fresh process完整重跑，不恢复partial report。同input并发/串行结果byte-identical且不alias；不同tarball不得cross-talk。

Test每case使用fresh canonical OS temp direct child，所有file/runner/mutant只写该root。`finally`对每个owned path执行真实remove后`lstat`，只有`ENOENT`算absent；任一cleanup unknown覆盖case verdict并使suite失败。Crash child遗留root由parent相同owner回收，再从new root运行restart oracle。

### 4.11 禁止替代实现

- 不运行`npm pack`、npm/pnpm/corepack/npx、system tar或network command。
- 不接受`input.files`、bundlePath、virtual JSON、directory walk、source project、v1/v2 recipe作为artifact。
- 不用arbitrary Markdown code-span regex注册vendor；unsupported parser/policy/archive不得变clean或content finding。
- Test expected不得来自candidate actual、candidate constants、candidate parser/writer/report/sort/hash helper。
- 不extract/follow link、early return第一条finding、slice-before-sort、输出body/path/match/cause。
- 不通过删case、删mutant、`@ts-nocheck`、architecture ignore、test-path exemption或宽松error assertion制造绿色。

## 5. Contract

### CTR-ITEM-01-003

- **Surface：** `inspectPackage({tarballPath,vendorRegistryPath,dependencyPolicyPath})`；输入是external regular-file real npm gzip tarball、current package truth、reviewed exact policy和canonical VENDOR ledger。
- **输入 / 输出：** 输入是external regular-file real npm gzip tarball、current package truth、reviewed exact policy与canonical VENDOR ledger；输出fresh deep-frozen bounded `PackageIntegrityReport/1`。Passed只在四scanner全部运行、零finding、未截断且final window不变。
- **稳定错误：** findings为四rule ID；所有gate unavailable统一`SCANNER_UNAVAILABLE`与closed causeRef。
- **Mock / 消费方：** test-owned real gzip/USTAR/PAX writer、v2 recipe/mutation schedule；WO-006/009/014、ITEM-30。
- **版本：** report/policy schema `1`；scanner design anchor `package-integrity-v2-current`。Deny rule、policy/VENDOR binding或wire变化必须review。

## 6. 行为与边界

### Behavior closure

- `BEH-ITEM-01-003`：content污染返回完整bounded deny findings；archive/path/PAX/link/special/duplicate/bound/policy/parser不可信只返回unavailable；virtual bundle永不进入reader。
- `BEH-ITEM-01-010`：report仅含rule/package-relative ref/content digest；error与CLI只含closed stable surface，raw secret/body/path/cause不可检索。
- Determinism/concurrency：同bytes相同canonical report，不共享mutable state；不同tarball隔离。
- Crash/restart：production从头读；test parent严格回收自己的OS-temp resources。

本 revision没有public Contract、state machine、安全、恢复或owner blocker。若实现必须改变上述任一边界，停止并交ITEM-01 design owner，不在四文件内自行发明新wire。

### 6.1 Immutable implementation allowlist

| path | operation | owner |
|---|---|---|
| `scripts/check-package-integrity.mjs` | modify current candidate | ITEM-01 / this WO |
| `packages/sdk/test/governance/package-integrity.test.ts` | modify current candidate | ITEM-01 / this WO |
| `packages/sdk/test/fixtures/item-01/contaminated-package-v2.bundle.json` | preserve or correct to §4.8 exact vector | ITEM-01 / this WO |
| `packages/sdk/test/fixtures/item-01/package-integrity-policy.v1.json` | preserve or correct to §2.1 exact bytes | ITEM-01 / this WO |

如果完整实现需要第五个repository文件、改变fixture path或编辑package/VENDOR truth，停止交回design owner。

### 6.2 Denylist

禁止修改或创建：

- `packages/sdk/test/fixtures/item-01/contaminated-package-v1.bundle.json`；
- `packages/sdk/package.json`、`packages/sdk/src/**`、entrypoint/API/architecture scanner、API baseline或其他governance test/fixture；
- ITEM-30 `VENDOR.md`、其他`docs/**`、其他Item、example/template；
- root/workspace/config/package/lock、`node_modules/**`、workflow、repo-local scratch/cache/result目录；
- 本scope之外任何文件。

不安装/更新dependency，不stage/commit，不回滚或修复共享dirty tree。

## 7. 验收

### 7.1 Independent oracle规则

`package-integrity.test.ts` top-level suite恰为：

```ts
import * as integrityModule from "../../../../scripts/check-package-integrity.mjs";
describe.sequential("package-integrity-v2", () => {});
```

Scanner与test都不得有`@ts-nocheck`。Test不得有actual dynamic import、`vi.importActual`、createRequire、eval/new Function、custom loader或candidate helper import。只用Node built-ins与Vitest，自有real USTAR/checksum/padding/PAX/gzip writer、strict hash/canonical JSON/code-unit comparator、literal package/policy/VENDOR/fixture oracle与external static-literal child runner。

Expected report由test input bytes和literal rules独立构造；fixture oracle只能cross-check literal，不能决定pass。每个OS-temp root在success/failure/mutant/crash后都严格remove + `lstat ENOENT`。

### 7.2 Exact 22 cases

Top-level恰好以下22个title；每个row内可有table-driven subcases，但不得用一个浅例冒充整row：

| Case | 必须覆盖的positive / negative / boundary |
|---|---|
| `PI2-IMPORT-001` | exact exports/descriptors、import零I/O、error enumerable/stack/redaction、tracked source无forbidden loader/ts-nocheck |
| `PI2-CLEAN-001` | real one-member gzip/USTAR clean pass；canonical bytes/digest、fresh deep freeze；manifest有/无final LF都按相同semantics处理 |
| `PI2-FX-001` | fixture raw+semantic exact；real contaminated tar恰4 findings且literal tuple/digest exact；canary不泄漏 |
| `PI2-RULE-001` | 四rule全部positive；per-file dedupe；all-scanner no early return；case sensitivity、root vendor subtree与false-positive negatives |
| `PI2-PACKAGE-001` | exact semantics pass；key/order/whitespace equivalent pass；changed semantics finding；missing/duplicate/malformed/non-object unavailable |
| `PI2-DEP-001` | 四dependency maps；normalized/scoped names、exact SemVer positive；range/tag/path/git/url/workspace/link/alias/case/unknown/version negatives；one finding per manifest |
| `PI2-POLICY-001` | exact 89 bytes pass；raw drift/BOM/CR/NUL/path/symlink/special reject；reanchored extra/missing/schema/map/name/version/order/duplicate semantic negatives杀digest-only parser |
| `PI2-VENDOR-001` | current exact `None.`；reanchored canonical one-row admission；zero-row table、prose/code span/other table/wrong heading/cell/path、duplicate/unsorted/empty/escaped rows reject或不登记 |
| `PI2-GZIP-001` | fixture six mutations + bad CM/FLG/MTIME/XFL/OS、optional/reserved header、truncated/invalid deflate；CRC/ISIZE/consumed boundary exact |
| `PI2-TAR-001` | checksum/magic/version/base-256/octal/sign/overflow/size-body/padding/terminator/tail/partial block；无partial report |
| `PI2-PATH-001` | absolute/drive/`..`/`.`/empty/backslash/NUL/control/non-UTF8/non-NFC/outside package/root-only/whitespace与exact path bounds |
| `PI2-TYPE-001` | NUL/`0` regular、`5`directory positive；link/device/FIFO/contiguous/global-PAX/GNU long/unknown全部reject |
| `PI2-PAX-001` | canonical path/size/mtime positive；length±1/leading zero/CR/NUL/non-UTF8/duplicate/unknown/size mismatch/PAX→PAX/orphan/unsafe override reject |
| `PI2-DUP-001` | raw duplicate、USTAR↔PAX alias、file/dir collision、file-as-parent、dir-as-file、duplicate carrier全部reject |
| `PI2-BOUND-001` | compressed `67,174,400/+1`、tar `67,108,864/+1`、headers `10,000/+1`、path `4096/+1`、segment `255/+1`、depth `64/+1`；exact boundary到达下一阶段，`+1`在report前拒绝 |
| `PI2-BOUND-002` | findings `199/200/201/350`与input permutation；先full sort后first200，truncated/passed exact且bytes deterministic |
| `PI2-INPUT-001` | null/array/class/extra/missing/accessor/symbol/nonstring、Proxy throw/mutate/revoked、relative/in-repo/alias tar；shape invalid I/O transcript empty |
| `PI2-FS-001` | tar/policy/VENDOR/package leaf/intermediate symlink、directory/special；pre-read/read/final-reread deterministic bytes/inode/path swap；single fs forwarding transcript与零production write |
| `PI2-ERROR-001` | raw input/native/parser/temp/repo path含unique canary；error/report/CLI/stack均bounded且不可检索canary/path/errno |
| `PI2-CLI-001` | clean/denied × text/JSON，unavailable与stdout/stderr async write failure；exact exit/stream/bytes，JSON等于module canonical bytes+LF |
| `PI2-CLI-002` | 至少25个literal invalid argv；每次exit2/exact streams且pre-FS transcript empty；read-before-argv mutant被杀 |
| `PI2-LIFE-001` | 16 same-input concurrent + 8 mixed input；equal/nonalias/no cross-talk；four crash fences fresh restart；cleanup rm/lstat failure覆盖先前verdict并最终真实回收 |

### 7.3 Semantic mutant kill gate

Test在fresh external root复制current scanner与所需readonlytruth，使用static-literal child runner。每个mutant必须以single anchored semantic replacement命中，AST/strict可执行且实际到达目标behavior；仅parse/import crash不算kill。

必须杀死13个closed semantic bypass：

1. single-gzip-member boundary bypass；
2. tar header/checksum validation bypass；
3. tar type allow-all；
4. resolved path allow-all；
5. local PAX validation bypass；
6. duplicate entry bypass；
7. policy semantic validation bypass；
8. arbitrary Markdown backtick注册vendor；
9. current package semantic binding bypass；
10. first finding后return；
11. slice findings before sort；
12. skip final input reread；
13. CLI在argv validation前读取fixed input。

另有一个shallow-tar mutant：只验证first 512-byte header便返回。`TAR/PAX/DUP/BOUND`至少一例必须由original reject变mutant accept，证明测试覆盖transitive header/body/termination。

### 7.4 Direct validation与普通审查

`cwd=/Users/yijunwang/code/prologue`，使用current direct Node与installed entries，不经package-manager wrapper：

```text
node --input-type=module --eval "import * as m from './scripts/check-package-integrity.mjs'; if (Object.keys(m).sort().join(',') !== 'IntegrityError,inspectPackage') process.exit(1)"
node scripts/check-package-integrity.mjs
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/governance/package-integrity.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --noEmitOnError --forceConsistentCasingInFileNames --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024 --types node,vitest --allowJs --checkJs --skipLibCheck false scripts/check-package-integrity.mjs packages/sdk/test/governance/package-integrity.test.ts
node scripts/check-architecture.mjs --verify-only
node scripts/check-architecture.mjs --verify-only --json
node scripts/check-docs.mjs
git diff --check -- scripts/check-package-integrity.mjs packages/sdk/test/governance/package-integrity.test.ts packages/sdk/test/fixtures/item-01/contaminated-package-v2.bundle.json packages/sdk/test/fixtures/item-01/package-integrity-policy.v1.json
```

Direct import必须exit0且无输出。Intentional invalid CLI必须exit2、stdout empty、stderr exact `SCANNER_UNAVAILABLE\n`。其余command exit0。

普通scoped diff/status review必须确认implementation change只在§6.1，v1 fixture与§6.2全部不在task diff；不要求全仓snapshot，也不处理用户其他dirty files。普通代码审查逐项核对四rule、archive/bounds、policy/VENDOR/package binding、redaction、CLI、mutants和test independence。

### 7.5 Definition of Done

- [x] Implementation diff只含§6.1四路径；v1 fixture与denylist无改动。
- [x] Real gzip/USTAR/PAX、current package、exact policy/VENDOR、四scanner与bounded canonical report全部通过。
- [x] 22/22 top-level cases完整覆盖§7.2，不以title/green count替代row内容。
- [x] 13/13 semantic mutants与shallow 1/1均被对应independent oracle杀死。
- [x] Direct import/CLI、focused、strict、architecture text/JSON、docs与scoped whitespace通过。
- [x] 普通代码审查无P1或unresolved finding，当前candidate review findings全部关闭。
- [x] Maintainer已将本 WO 标为`done`；下游仍须分别满足自身current设计与其他前置，不由本状态自动解锁。

## 8. 失败与恢复

- **开工条件失败：** current source/owner/target不是regular file、WO-004-A不是done或存在同路径writer时，零写入停止并报告事实；不install/sync、不重建旧candidate。
- **Validation failure：** 保留allowlist内可审查diff，定位对应case/mutant/Contract行为后修正；不得改fixture expected、放宽rule、删mutant或把unavailable改成finding制造绿色。
- **Production crash：** scanner read-only、无durable state；caller隔离未知tarball，fresh process完整重跑，不恢复partial report。
- **Test cleanup failure：** cleanup unknown覆盖case verdict；parent继续best-effort回收其余owned paths，最终仍失败，不在repo创建cleanup record。
- **Design conflict：** 若只能通过改变public report/policy schema、package/VENDOR owner、安全/恢复语义或第五个文件实现，停止并交ITEM-01 design owner。
- **Rollback：** 只撤销本 WO allowlist内自己的实现改动；不得回滚shared dirty tree、WO-004-A、package/VENDOR或其他用户改动。

## 9. 开工顺序与 handoff

1. 读取current四候选、current package/VENDOR与本revision；确认WO-004-A done、§6.1 current targets为regular file且无同路径writer；不计算普通source/test SHA。
2. 先把test oracle修到§7.1～7.3真实可失败：移除`@ts-nocheck`/dynamic loader，补literal expected、complete bounds、VENDOR/CLI/lifecycle与14 mutants。
3. 按failed oracle修scanner：移除ordinary source pin，关闭gzip/tar/PAX/package/policy/VENDOR/finding/report/CLI/window缺口；不得为保留candidate形状弱化test。
4. 小步运行最相关case；完成后fresh运行§7.4全部direct gates，只做scoped diff/whitespace与普通代码审查。
5. Handoff只报告：四文件scope、22/22、13+1 mutants、focused/strict、direct import/CLI、architecture/docs、scoped whitespace、review findings与未决项。不要报告普通源码/测试SHA、snapshot或执行者身份。
