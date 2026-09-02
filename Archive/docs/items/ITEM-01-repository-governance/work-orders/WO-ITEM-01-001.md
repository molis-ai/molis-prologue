# WO-ITEM-01-001 技术任务书

> 这是本 Work Order 的唯一技术需求书。执行者不得从旧实现、聊天或历史结果猜需求；本文列出的 byte anchor、控制顺序、错误和测试 oracle 均为规范。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-01` / `ACT-ITEM-01-001` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `governance` / `M1` |
| Anchor revision | `bootstrap-anchor-v5` |

## 1. 功能与目标

冻结 root package/workspace/lock、TypeScript/Rust 配置和 21-entrypoint manifest，提供 import-safe、只读、可独立复算的 BuildInput verifier。同一 checkout、同一当前 Node 进程版本和同一 Git HEAD 必须产生 byte-identical receipt；任一受保护输入、verifier source、路径身份或 Git HEAD 漂移必须 fail closed。

`BootstrapBuildInputReceipt.toolchain` 表示由受保护配置声明的 build toolchain identity，不是“本机已逐个执行过所有工具”的证明。verifier 只观察当前 Node 进程版本；pnpm、TypeScript、Rust 和 Tauri 版本只由 raw-byte anchor、semantic validator 和 normalized-self-anchored常量固定。

**v5 交付：** 只修正 verifier 与其独立 contract test。七个 BuildInput source inputs 已冻结且不得改写；不生成 artifact/evidence/cache，不改变 public schema、21-entry manifest、lock truth 或产品能力。

**Post-acceptance source-conformance note：** 本 WO 的 production output、v5 Contract、case oracle 与 historical accepted test SHA 不变。Architecture scanner 后续发现 accepted `bootstrap.test.ts` 自身含 dependency-position nonliteral import；该 test source 只能由 `WO-ITEM-01-002-A` 在两文件 allowlist 内修订，并必须重跑本页 focused、strict 与 zero-drift 验收。在 002-A 被维护者 accepted 并记录 exact post-amendment SHA 前，不得静默替换本 WO 的 accepted handoff。

## 2. 必要背景与系统边界

调用链固定为：

`CLI 或 WO-006 caller → verifyBuildInput() → canonical-root/path-component guard → self/raw-byte guard → semantic validators → current Node fact → read-only Git HEAD → canonical BuildInput twice → final full reread → receipt/stdout`

- ITEM-01 拥有本任务 anchor；WO-002 消费 package/export/config truth；WO-006 调用 module API；WO-009 在 CI 调用相同 CLI。
- verifier 的唯一 child process 是只读 `git rev-parse HEAD`。verifier 不得启动 package manager、compiler、Rust toolchain manager或其他 version command。
- verifier 只读 repository regular files和 Git metadata；不联网、不安装、不更新 lock、不写 `node_modules`、Git、cache、receipt 或 evidence。
- 本 WO 不创建 Runtime、entrypoint implementation、API report、tarball、SBOM、staging 或测试框架配置，不升级依赖。

## 3. 架构位置与调用链

### 3.1 七个 BuildInput source inputs

verifier source 内必须直接声明以下 frozen map。key 集合、code-unit 升序和 `sha256:` 小写 hex 值均为 exact；摘要基于整个 regular-file raw byte sequence，不做换行、Unicode、JSON 或 YAML normalization。

| path | frozen raw-byte SHA-256 |
|---|---|
| `.npmrc` | `sha256:4bfde026c9925179bcd92a02766ad15cca05c036583ab9839917ae7ce34d0cd9` |
| `package.json` | `sha256:f370a52b108dc387379230444e9da3382257d4958c9c493c0eb336fa5e8208da` |
| `packages/sdk/test/fixtures/item-01/export-manifest.v2.json` | `sha256:2b898d6c7ecb4ce94f5415dec7a55c1fa91f2b4e21d08bd0e7891edb6653298b` |
| `pnpm-lock.yaml` | `sha256:a2922f827917ab2712ba1ee76cd4b8b608316154a22a770e91e6ddbba4aeb05e` |
| `pnpm-workspace.yaml` | `sha256:0dc528462167e1ab41223ac11f1d178198d355de3f7bd3d6434ec45cae25a51b` |
| `rust-toolchain.toml` | `sha256:2c388180d0d5476ed0d69975b382feaf709bb072d51a342add3030cfb3d1bdb2` |
| `tsconfig.base.json` | `sha256:b0e98e9f3c7003f77b36ca073408c9483e3b77f86b1376cc26e80e14e05ea97a` |

`pnpm-lock.yaml` 的 frozen header 为：

```yaml
lockfileVersion: '9.0'

settings:
  autoInstallPeers: false
  excludeLinksFromLockfile: false
```

它与 `.npmrc` 的 `auto-install-peers=false` 一致。lock 必须包含唯一 root importer、root 的五个 exact devDependencies/package/snapshot identities，以及合法 empty `packages/sdk: {}` importer；语义必须拒绝 duplicate root、absolute、dot-dot、backslash、malformed inline map 和 three-space indentation。NUL 在进入 parser 前由 raw framing guard 拒绝。

### 3.2 verifier normalized-self anchor

verifier 必须包含且只能包含一次下列 exact declaration；marker、空格、引号和分号都是匹配的一部分：

```js
const EXPECTED_NORMALIZED_SELF_DIGEST /* PROLOGUE_SELF_DIGEST_SENTINEL_V1 */ = "sha256:<64 lowercase hex>";
```

实现中的 placeholder 必须替换为真实 64 位 `[0-9a-f]`。算法 exact：

1. 通过第 4.2 节同一个 component-safe reader读取 verifier；拒绝 empty、BOM、invalid UTF-8、CR、NUL 或无 final LF。
2. 以 raw byte/ASCII 搜索完整 declaration prefix、恰好 64 个 lowercase hex和 suffix；匹配数必须恰为 `1`。
3. 提取 expected；拒绝 all-zero seed。只把这 64 个 hex byte替换为 64 个 ASCII `0`，其他 byte 不变。
4. 对 normalized full source bytes做 SHA-256并加 `sha256:`；必须与 expected相等。

self digest 只用于 verifier drift guard；不得进入 `sourceInputDigests`、`toolchainDigest`、`buildInputDigest` 或 receipt 任一字段。

v5 唯一授权的首次 signing：Terra 完成 verifier 其余 bytes后，将 sentinel 暂设 all-zero；用与生产代码无共享 helper 的独立 Node `crypto` oracle计算 normalized source digest；只替换 sentinel 64 位 expected。reviewer 必须再独立复算。v5 首次验收后，执行者不得通过同时改 source 与 expected自行重签；后续变化必须先由 design owner递增 anchor revision。

## 4. 技术逻辑与 Contract

### 4.1 API、CLI 与 receipt

- `scripts/verify-toolchain-bootstrap.mjs` 只 export async `verifyBuildInput(): Promise<BootstrapBuildInputReceipt>`。import 不读取文件、不 spawn、不打印、不改 cwd/env/`process.exitCode`。
- CLI 只接受 `--verify-only` 或 `--verify-only --json`。缺失、重复、换序或多余 argv必须在任何 repository read和 Git spawn前失败。
- text success stdout恰为 `BUILD_INPUT_VALID\n`；JSON success stdout恰为 canonical receipt JSON加一个 LF；success stderr empty。
- CLI entry只能由 `if (import.meta.main)`触发。module import永不隐式执行 CLI。
- Receipt schema仍为 `1`，own keys恰为 `schemaVersion,status,sourceRevision,sourceInputDigests,toolchain,toolchainDigest,buildInputDigest`；结果、toolchain、数组和每个 digest row都 fresh deep-frozen且无 alias。
- Receipt 不含 self digest、absolute path、environment value、stderr、timestamp、random ID或 source body。

### 4.2 canonical root 与逐 component只读算法

`SELF_PATH` 必须等于 lexical `resolve(REPOSITORY_ROOT, "scripts/verify-toolchain-bootstrap.mjs")`。验证开始时执行：

1. `lstat(REPOSITORY_ROOT, {bigint:true})`；root本身必须是 non-symlink directory。对 root做 `realpath`得到唯一 `rootRealPath`。
2. 对 `process.cwd()`做 `realpath`并要求与 `rootRealPath`逐 code unit相等。不得用 lexical path相等替代，也不得因 macOS `/var → /private/var` ancestor alias误拒绝。
3. 只从 repository root向下检查；不检查 root以上的 OS ancestor。root以下任何 symlink均不因最终 realpath仍在 root内而被接受。

self 和七个 source input必须共用一个 internal reader；不得为 self、top-level file或 deep leaf保留较弱分支。每次读取一个 frozen repository-relative path都按以下顺序：

1. path必须是 frozen map或 exact self path中的 literal POSIX path；不得 absolute、empty、含 `\\`、NUL、empty segment、`.` 或 `..`。
2. 从 lexical `REPOSITORY_ROOT`开始，对 root以及 path的每个累计 component逐级 `lstat(...,{bigint:true})`，不能并行、不能跳级、不能改用会跟随 link的 `stat`。中间 component必须是 non-symlink directory；leaf必须是 non-symlink regular file；directory、symlink、FIFO、socket、device和其他不支持的 file kind全部 fail closed。
3. pre-read为每个 component保存 identity tuple `(dev,ino,mode,nlink,uid,gid,size,mtimeNs,ctimeNs)`。对 leaf做 `realpath`，结果必须恰等于 `resolve(rootRealPath, ...literalSegments)`；同时再次确认结果位于 canonical root内。
4. 读取 leaf raw bytes。随后以相同顺序再次逐 component `lstat`和 leaf `realpath`；每个 identity tuple、canonical leaf和 root identity必须与 pre-read完全相同。任何可观察的 rename、type change或component swap都拒绝，不重试。
5. source input先比较 raw SHA-256，再做 fatal UTF-8/LF framing；self按第 3.2 节处理。不得用 parser-normalized bytes替代 raw anchor。

返回 receipt前必须重新取得 `realpath(REPOSITORY_ROOT)`并与首值相同，再按同一算法重读 self与七个 inputs。该算法不是 OS sandbox声明；它只保证本 verifier 对所有可观察到的 component/path identity变化 fail closed。

### 4.3 semantic validation与配置 truth

raw anchor全部通过后，按 exact顺序执行：

1. `validatePackageJson`
2. `validateWorkspace`
3. `validateLockfile`
4. `validateNpmrc`
5. `validateTsconfig`
6. `validateRustToolchain`
7. `validateExportManifest`

保持现行 exact fields、closed keys、21-entry order/environment、lock root/importer/package/snapshot规则，不扩大或缩小 parser范围。toolchain tuple仍恰为：

| 字段 | 值 | truth来源 |
|---|---|---|
| `node` | `24.14.0` | `package.json` + self-anchored tuple；另与当前 `process.versions.node`比较 |
| `pnpm` | `11.9.0` | `package.json`、workspace/lock配置 + self-anchored tuple |
| `typescript` | `5.9.3` | `package.json`、workspace/lock配置 + self-anchored tuple |
| `rust` | `1.96.0` | `rust-toolchain.toml` + self-anchored tuple |
| `tauriJsApi` | `2.11.1` | `package.json`、workspace/lock配置 + self-anchored tuple |
| `tauriCli` | `2.11.4` | `package.json`、workspace/lock配置 + self-anchored tuple |
| `tauriRustCrate` | `2.11.5` | normalized-self-anchored tuple；后续 native lock由其 owner验证 |

非 Node字段不得被描述为 observed/installed/executed。它们进入 `toolchainDigest`是为了绑定声明配置，而不是证明本机二进制可用。

### 4.4 允许的运行时事实与 Git probe

1. Node只读 `process.versions.node`，必须恰为 `24.14.0`；不 spawn `node --version`。
2. Git使用专用 `readGitRevision()`，内部唯一 argv为 `execFile("git", ["rev-parse", "HEAD"], {cwd: REPOSITORY_ROOT, encoding:"utf8", maxBuffer:4096, timeout:2000, killSignal:"SIGTERM", windowsHide:true, env:{...process.env,GIT_OPTIONAL_LOCKS:"0"}})`。`2000 ms`是 production deadline；不得由 env、caller或 test覆盖。
3. Git成功必须满足 exit `0`、无 signal/timeout、stderr empty，stdout恰为一个 `[0-9a-f]{40,64}`加单个 LF；CR、NUL、空值、多行、前后空白或 overflow均拒绝。
4. 不保留接受任意 program/argv的通用 version-probe helper。生产 source中不得出现或执行 `corepack`、`pnpm`、`npm`、`npx`、`typescript`/`tsc`、`rustc`、`rustup`、`cargo`或 Tauri version probe。

### 4.5 exact control order 与 build identity

`verifyBuildInput()` 每次严格串行：

1. 建立 canonical root/cwd/root identity。
2. component-safe读取并验证 normalized self，保存首读 bytes。
3. 按第 3.1 表的 code-unit path顺序 component-safe读取七 inputs，完成 raw digest与 framing，保存首读 bytes。
4. 按第 4.3 节顺序做 semantics，取得 package version。
5. 比较当前 Node进程版本。
6. 第一次只读 Git HEAD。
7. 以独立 fresh objects连续构造两份相同 BuildInput，分别 canonicalize为 UTF-8 bytes并要求逐 byte相等。
8. 重新验证 root realpath/identity、normalized self、七 inputs raw bytes/digests；每项必须与首读相同。
9. 第二次只读 Git HEAD并要求与第一次相同。
10. 由第一份 canonical BuildInput构造 fresh deep-frozen receipt。

canonical JSON递归按 object key code-unit升序；array保持既定顺序；不接受 non-finite number、`-0`或非 plain object。`toolchainDigest = SHA256(UTF8(canonicalJson(toolchain)))`；`buildInputDigest = SHA256(firstCanonicalBuildInputBytes)`。BuildInput恰含 schema `1`、package name/version、Git revision、七行 sorted digests、toolchain和toolchainDigest。

### 4.6 错误、写入与恢复

所有 path/fs/realpath/UTF-8/parse/Git spawn/exit/signal/timeout错误都在 module boundary归一为：

- `name = "BootstrapBuildInputError"`
- `message = code = "BUILD_INPUT_INVALID"`
- `retryable = false`
- enumerable JSON恰为 `{"code":"BUILD_INPUT_INVALID","retryable":false}`
- 无 `cause`、stack value、errno、raw message、stderr、source body或 repo/temp absolute path

CLI failure stdout empty、stderr恰为 `BUILD_INPUT_INVALID\n`、exit code `1`。验证器零写入且不自动 retry/replay；外部纠正输入后由 caller显式重跑。

## 5. Contract

### CTR-ITEM-01-004

- **Surface：** bootstrap BuildInput identity / RC staging input
- **输入 / 输出：** 七个 frozen configuration inputs、normalized-self guard、当前 Node fact与 Git HEAD → schema-1 `BootstrapBuildInputReceipt`
- **稳定错误：** `BUILD_INPUT_INVALID`；module与 CLI不泄漏 raw filesystem/Git cause
- **Mock / 消费方：** 外部 `mkdtemp` repository、受控 read-only Git shim；WO-002、WO-006、WO-009
- **版本：** receipt schema `1`；anchor `bootstrap-anchor-v5`；public fields和七 raw anchors不变

| From | 事件 | To | 可观察结果 |
|---|---|---|---|
| unvalidated | root/component/self/raw/semantics/Node/Git均通过 | validated | 七项配置 digest；零写入 |
| unvalidated | 任一 path/byte/parse/Node/Git/sentinel异常 | rejected | bounded `BUILD_INPUT_INVALID`；无 partial result |
| validated | 双构造、末尾全重读和第二次 Git相同 | reported | deterministic module/CLI result |
| validated | 构造、路径身份、bytes或 Git变化 | rejected | no retry/replay；显式恢复后可重跑 |

## 6. 行为与边界

### 6.1 开工 preflight

开始写文件前必须确认以下 independently rehashed pre-v5 production preimage；任一不符时零写入停止并报告，不得重新生成 anchor或 lock。v5只改变待实现的 timeout Contract，因此 reviewed verifier/test preimage SHA保持下表值，不得伪造一个尚未实现的 post-v5 SHA：

| path | expected current SHA-256 |
|---|---|
| `scripts/verify-toolchain-bootstrap.mjs` | `bdaece637eeb9dbfed29e3892be7a44bca1e3fab85390da393108092f6554736` |
| `packages/sdk/test/governance/bootstrap.test.ts` | `876ead739cead38076089639d7fdedeed5cc187a89b41fa02ce0536f66fe25d1` |

七个 source input必须仍等于第 3.1 节 frozen map。记录开工前 `git diff --name-only`；共享工作树其他改动属于用户，不回滚、不格式化、不纳入本任务。

### 6.2 exact write allowlist

Terra只允许修改：

- `scripts/verify-toolchain-bootstrap.mjs`
- `packages/sdk/test/governance/bootstrap.test.ts`

禁止修改七个 source inputs、`docs/**`、package/workspace/lock、workflow、Vitest config、其他源码、`node_modules/**`或创建任何 artifact/evidence/cache。若 exact实现需要第三个文件，停止并交回 design owner，不自行扩 allowlist。

### 6.3 exact 实现顺序

1. 先在 test中加入 v5独立 path/semantic/process oracle和失败 case，确认它们能杀死 reviewed v3缺陷和 parent-watchdog-before-production-timeout缺陷。
2. 在 verifier实现第 4.2 节统一 component-safe reader；self与七 inputs全部切换到该 reader，删除 leaf-only路径。
3. 删除 installed-tool probe和通用 command helper；实现 current Node compare与 literal-only `readGitRevision()`。
4. 按第 4.5 节重排 control flow；receipt schema、canonicalization和七 semantic validators保持不变。
5. 更新 Git-window recovery、parent-directory symlink、禁止进程和真实 semantic reachability tests。
6. 完成 v5首次 normalized-self signing；独立复算 sentinel count/digest。
7. 只运行第 8 节 exact wrapper；失败时不得改 anchor、删断言或运行 package manager“修复”。

### 6.4 must / must-not

**Must：** 逐 component lstat；canonical root边界；pre/post identity sandwich；self同等保护；只观察 current Node和两次 Git HEAD；semantic tests独立 reanchor/re-sign并有 bypass control；module/CLI bounded；所有 raw错误脱敏；receipt fresh deep-freeze。

**Must not：** 跟随任一 repository-internal symlink；仅 leaf lstat；仅 `resolve/relative` lexical guard；执行 package manager/compiler/rustup；调用生产 signer生成测试 expected；导出 test signer/helper；让 raw digest failure冒充 semantic parser coverage；写 lock/`node_modules`/cache/evidence；修改 public schema、anchor map、manifest或 validator范围。

## 7. 验收

### 7.1 external repository 与独立 oracle

`packages/sdk/test/governance/bootstrap.test.ts` 只使用 Node `fs/crypto/child_process/os/path/url`和 Vitest。它必须在 OS `mkdtemp` external root复制七 inputs与 verifier、创建 local Git commit；每个 mutation case使用独立 temp root并在 finally安全清理。

测试必须以 literal copy维护七个 expected digest、toolchain tuple、canonical JSON和 normalized-self算法；不得从 verifier import hash、canonicalization、path validator、self normalizer、frozen constants或 signer。动态 import只可取得被测 `verifyBuildInput()`。

top-level suite name必须更新为 `describe.sequential("bootstrap-anchor-v5", ...)`，防止旧 revision测试结果被误认作 v5 acceptance。

除第 7.3 节 dedicated Git-timeout case外，module watchdog固定 `5000 ms`；CLI使用 `spawnSync(process.execPath, ...)`、`timeout:5000`和 64 KiB maxBuffer。watchdog只负责证明 surface有界，不能作为 production timeout结果。失败必须同时断言 module error、`--verify-only`和`--verify-only --json`的 exact bounded结果。

### 7.2 semantic parser reachability harness

所有 manifest/lock semantic negative必须绕过 raw digest guard后真正到达目标 parser。test-local `buildReanchoredSemanticCandidate` exact执行：

1. 在 external temp repo写入 mutated input bytes；用 test自己的 Node `createHash`计算新 raw digest。
2. 在 external verifier copy中定位 target map的 exact一行；old literal必须出现恰好一次，只替换该 path的 digest。
3. normal candidate不改 validator call。test-owned ASCII self算法把 sentinel digits置零、独立计算完整 source digest并写回；不得调用 production helper或把 signer导出。
4. normal candidate的 module和两个 CLI shape必须全部 `BUILD_INPUT_INVALID`。
5. 从同一 reanchored source创建 test-only bypass candidate：目标 call必须恰好替换一次，lock为 `validateLockfile(lock.text); → void lock.text;`，manifest为 `validateExportManifest(manifest.text); → void manifest.text;`；再次由 test oracle独立 self-sign。
6. bypass candidate的 module、CLI text和 CLI JSON必须成功且 receipt可由独立 oracle复算。若 normal接受、bypass仍拒绝、call找不到/不唯一或 receipt不符，测试失败。

bypass candidate只存在 external temp repo，不进入产品、package/public API或验收产物。它的 success不是产品通过证据，只证明 normal rejection来自目标 parser。若生产 parser/call退化，normal negative会被接受或 replacement invariant失败，因此 suite必须变红。

### 7.3 exact case matrix

| Case | Mutation / setup | Required oracle |
|---|---|---|
| V5-POS-001 | clean external repo；macOS lexical temp root可与 realpath不同 | 两次 module、两次 CLI JSON byte-identical；CLI text exact；independent receipt/digests相等 |
| V5-RAW-001 | 七 inputs各 append one byte，互相独立 | 不 reanchor；module + 两 CLI bounded reject |
| V5-RAW-002 | BOM、CRLF、NUL、missing、leaf directory、leaf symlink | module + 两 CLI bounded reject；无 path/body/errno泄漏 |
| V5-PATH-001 | `packages` parent移到 repository外，原位置改为指向 exact bytes的 symlink | module + 两 CLI bounded reject；不得因 real leaf有效而通过 |
| V5-PATH-002 | deep parent改为 in-root symlink；另将一个 intermediate component改为 regular file | 每种 module + 两 CLI bounded reject |
| V5-PATH-003 | verifier的 `scripts` parent使用 symlink indirection | module + 两 CLI bounded reject |
| V5-SELF-001 | appended byte、sentinel remove/duplicate/wrong/all-zero | module + 两 CLI bounded reject；self不出现在 receipt |
| V5-SEM-MANIFEST | reorder、duplicate/add、remove、environment drift | 每种按第 7.2 节 normal reject + manifest-bypass success |
| V5-SEM-LOCK | setting true、duplicate root、absolute、dot-dot、backslash、malformed inline、three-space indentation | 每种按第 7.2 节 normal reject + lock-bypass success |
| V5-WINDOW-001 | 第一次 Git shim暂停；其间改 input bytes，释放后恢复 | 当前调用末尾重读拒绝；不自动重放；显式恢复后新调用成功 |
| V5-WINDOW-002 | 第一次 Git shim暂停；其间把 deep parent换成 symlink | 当前调用拒绝；恢复真实 directory后新调用成功 |
| V5-GIT-001 | missing、ordinary nonzero、真实 signal、oversize、stderr、non-LF、multiline、invalid hash；前后 HEAD不同 | module + 两 CLI在各自 `5000 ms` watchdog内 bounded reject |
| V5-GIT-002 | exact Git argv shim写 invocation marker后 `exec sleep 30`，不输出、不自行退出、不 trap/忽略 `SIGTERM` | production在约 `2000 ms`以 `SIGTERM`终止 shim；module + 两 CLI依次均返回规范化错误，绝不由外层 watchdog产生 |
| V5-PROCESS-001 | PATH放置会写 marker并 exit的 corepack/pnpm/npm/npx/tsc/rustc/rustup/cargo/tauri shims | clean module/CLI仍成功且所有 marker不存在；Git shim只接受 exact `rev-parse HEAD`并每次调用两次 |
| V5-IMPORT-001 | 只 dynamic import；另测 invalid argv且七 inputs missing | 零 fs/Git/stdout/stderr/exitCode变化；invalid argv在 repository read/Git前拒绝 |
| V5-ERROR-001 | 上述 raw/path/Git mutation body含绝对 temp path和独特 secret-like text | module JSON与 CLI只出现稳定 bounded error |
| V5-WRITE-001 | clean/module/CLI及全部 mutation前后枚举 external root | 除 test先创建的 `.git`、受控 shim/marker和主动 mutation外，verifier无新增或改变文件 |

`V5-GIT-002` 必须是单独的 `it(..., 20_000)`，不能与其他 Git mutation共享 case timeout。它按 module、CLI `--verify-only`、CLI `--verify-only --json`三种 surface严格顺序执行；每种 surface各有独立 `5000 ms`外层 watchdog，但 shim必须由 production `2000 ms` deadline先终止。每次用 monotonic clock断言 elapsed `>= 1500 ms && < 5000 ms`；module必须返回 exact `BootstrapBuildInputError`，两次 CLI必须 `result.error === undefined`、`status === 1`、`signal === null`、stdout empty、stderr exact。若 module watchdog返回 test-owned sentinel，或 `spawnSync`返回 `ETIMEDOUT`/outer signal/null status，测试必须失败，不能把它归一成产品成功证据。

timeout shim必须先校验 argv恰为两个参数 `rev-parse HEAD`，向 external marker追加一次 invocation和自身 PID，然后 `exec sleep 30`。它不得使用 `timeout(1)`、alarm、自定时器、`exit 124`、普通 nonzero exit、SIGTERM handler或忽略 SIGTERM；否则无法证明 `execFile`自己的 timeout/killSignal分支。三种 surface完成后 invocation count必须恰为 `3`。test `finally`必须对记录的 PID做 best-effort `SIGTERM` cleanup并清理 external temp root，防止 production timeout退化时留下 orphan；cleanup不改变失败 verdict。

Git window shim只用于 external test：必须验证 exact argv，输出预先读取的真实 commit id；不得调用 package manager。失败调用不自动重跑；恢复调用独立产生两次 Git read。

## 8. 失败与恢复

- [ ] 只存在 allowlist两文件的任务 diff；七 raw anchors逐 byte未变。
- [ ] root和每个 anchored leaf的每层 component均执行 pre/post `lstat`，canonical boundary和 parent-symlink cases通过。
- [ ] verifier source无 package manager/compiler/rustup process；仅 current Node fact与 literal Git probe。
- [ ] semantic mutation全部使用 independent reanchor/re-sign；normal拒绝且目标 bypass成功，证明 parser reachability。
- [ ] exact order、double construction、final self/inputs/Git reread、error redaction、fresh deep freeze全部通过。
- [ ] `V5-GIT-002`三种 surface均由 production `2000 ms` deadline先触发并在 `5000 ms`外层 watchdog前规范化失败；dedicated case timeout恰为 `20_000 ms`，无 exit 124或 watchdog伪证。
- [ ] process Node恰为 `24.14.0`；local Vitest/TypeScript entries为 regular file，package versions恰为 `4.1.10`/`5.9.3`。不符即停止，不安装修复。
- [ ] 下列 in-memory wrapper exit `0`并输出唯一 `VALIDATION_ZERO_DRIFT` JSON。它对完整 `pnpm-lock.yaml`与`node_modules`的 path、bytes和除 atime外 metadata在 preflight/四条命令前后做零漂移比较。

```sh
node --input-type=module <<'NODE'
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, readFileSync, readdirSync, readlinkSync } from "node:fs";
import { join, relative } from "node:path";

const root = process.cwd();
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");

function snapshot() {
  const entries = [];
  const visit = (path) => {
    const stat = lstatSync(path, { bigint: true });
    const type = stat.isFile() ? "file" : stat.isDirectory() ? "directory" : stat.isSymbolicLink() ? "symlink" : "other";
    const target = stat.isSymbolicLink() ? readlinkSync(path) : "";
    const rawDigest = stat.isFile() ? sha(readFileSync(path)) : "";
    entries.push([
      relative(root, path).replaceAll("\\", "/"), type, stat.dev, stat.ino, stat.mode, stat.nlink,
      stat.uid, stat.gid, stat.rdev, stat.size, stat.blksize, stat.blocks,
      stat.mtimeNs, stat.ctimeNs, stat.birthtimeNs, target, rawDigest,
    ].join("\0"));
    if (stat.isDirectory()) for (const name of readdirSync(path).sort()) visit(join(path, name));
  };
  visit(join(root, "pnpm-lock.yaml"));
  visit(join(root, "node_modules"));
  return { count: entries.length, digest: sha(entries.join("\n")) };
}

const before = snapshot();
const regular = (path) => {
  const stat = lstatSync(path);
  if (!stat.isFile()) throw new Error(`NOT_REGULAR:${relative(root, path)}`);
};
if (process.version !== "v24.14.0") throw new Error("NODE_VERSION_MISMATCH");
regular(join(root, "pnpm-lock.yaml"));
regular(join(root, "node_modules/vitest/vitest.mjs"));
regular(join(root, "node_modules/typescript/bin/tsc"));
const vitestPackage = JSON.parse(readFileSync(join(root, "node_modules/vitest/package.json"), "utf8"));
const typescriptPackage = JSON.parse(readFileSync(join(root, "node_modules/typescript/package.json"), "utf8"));
if (vitestPackage.version !== "4.1.10" || vitestPackage.bin?.vitest !== "./vitest.mjs") throw new Error("VITEST_ENTRY_MISMATCH");
if (typescriptPackage.version !== "5.9.3" || typescriptPackage.bin?.tsc !== "./bin/tsc") throw new Error("TSC_ENTRY_MISMATCH");

const commands = [
  ["node", ["scripts/verify-toolchain-bootstrap.mjs", "--verify-only"]],
  ["node", ["scripts/verify-toolchain-bootstrap.mjs", "--verify-only", "--json"]],
  ["node", ["node_modules/vitest/vitest.mjs", "run", "--no-cache", "packages/sdk/test/governance/bootstrap.test.ts"]],
  ["node", ["node_modules/typescript/bin/tsc", "--noEmit", "--pretty", "false", "--strict", "--noUncheckedIndexedAccess", "--exactOptionalPropertyTypes", "--useUnknownInCatchVariables", "--module", "NodeNext", "--moduleResolution", "NodeNext", "--target", "ES2024", "--lib", "ES2024", "--types", "node,vitest", "--allowJs", "--checkJs", "--skipLibCheck", "false", "scripts/verify-toolchain-bootstrap.mjs", "packages/sdk/test/governance/bootstrap.test.ts"]],
];
for (const [program, args] of commands) {
  const result = spawnSync(program, args, {
    cwd: root,
    env: { ...process.env, CI: "1", NO_COLOR: "1" },
    stdio: "inherit",
  });
  if (result.status !== 0 || result.signal !== null) throw new Error(`COMMAND_FAILED:${program} ${args.join(" ")}`);
}
const after = snapshot();
if (before.count !== after.count || before.digest !== after.digest) throw new Error("VALIDATION_WRITE_DETECTED");
console.log(JSON.stringify({ status: "VALIDATION_ZERO_DRIFT", entries: after.count, snapshotDigest: after.digest }));
NODE
```

四个 exact argv固定为 direct local Node entries，环境固定 `CI=1`、`NO_COLOR=1`。Vitest必须保留 `--no-cache`；TypeScript必须保留 `--noEmit`和全部 flags。不得用任何 dependency-resolving wrapper替代，也不得先运行 install/sync。

## 9. 开工顺序

实现者只报告：两份改动文件、v5 normalized-self expected、四条命令结果、zero-drift entry count/digest和未决项。reviewer逐条核对第 7.3 节、独立复算七 raw anchors/self/receipt并确认产品 diff恰等于 allowlist；不接受测试自证、绿色但未到 parser的 negative、以外层 watchdog/exit 124冒充 production Git timeout，或无 `--no-cache`的历史运行。
