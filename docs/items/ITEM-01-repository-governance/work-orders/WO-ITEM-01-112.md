# WO-ITEM-01-112 Package-integrity ancestor identity window correction

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior | `ITEM-01` / `ACT-ITEM-01-112` / `CTR-ITEM-01-126` / `BEH-ITEM-01-108` |
| 设计修订 | `3` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 当前 blocker | 无；revision 3 implementation review=`ACCEPT 0/0/3`。RC2-06证明真实tarball scan不再被ancestor sibling误杀。WO-111剩余RC2-10 emitter wait不阻塞本页accepted。 |
| Design review | revision 1 `REJECT 0/4/0`；revision 2 `REJECT 0/2/1`；revision 3 `ACCEPT 0/0/1` |
| Implementation review | revision 3 `ACCEPT 0/0/3` |
| Milestone / 风险 / 完成等级 | `M2` / `A`（release integrity、filesystem identity、TOCTOU 与 fail-close）/ `功能可用 correction` |
| 直接前置 | `WO-ITEM-01-005`、`WO-ITEM-01-021`均已`done/accepted`；`WO-ITEM-01-111` full gate 提供真实阻塞证据 |
| 后继 | `WO-ITEM-01-111`：本 WO accepted 后恢复 actual-tarball Gate 0 全量验收 |
| Requirement | `O-03`；不新增 requirement ID |
| 迁移分类 | `全新实现`；vendor copy=`0` |

## 1. 功能与目标

Current package-integrity scanner会把filesystem root到四个输入leaf之间的每一级目录`size/mtimeNs/ctimeNs`都当成目标文件身份。目录中的任意无关sibling被创建或删除，都会改变这些字段；即使tarball、package truth、policy与VENDOR的path、inode、bytes和digest完全没变，最终窗口仍返回`SCANNER_UNAVAILABLE/input-window`。609-path真实RC把扫描窗口拉长后，`WO-ITEM-01-111`的exact single-worker reproducible gate稳定暴露该缺口：focused与隔离case可过，但full只有`10/14`，mutant有时在目标stage之前先被ambient目录活动截断。

本 correction把“目标路径或文件被替换”与“祖先目录发生无关sibling活动”分开。完成后，scanner仍严格绑定canonical path、每级目录身份、leaf完整metadata与exact bytes；只有目录自身的`size/mtimeNs/ctimeNs`不再作为输入身份。Leaf改用open file handle完成有界读取与前后`fstat`，避免只删除目录比较而扩大check/use窗口。

用户结果：真实RC可在普通多进程开发、CI与系统临时目录环境中稳定完成同一安全扫描；真实parent/leaf replacement、symlink、special file、同路径新inode或内容漂移仍fail closed。`WO-ITEM-01-111`不需要test retry、sleep、scanner ignore或更宽expected即可证明mutant到达冻结stage。

非目标：不修改`PackageIntegrityReport/1`、finding、policy/VENDOR schema或raw truth；不改变tar/gzip/PAX/四deny rule；不改builder、release staging、WO-111实现、package/lock或SDK source；不承诺Node path API能检测从未被任何checkpoint观察到且最终仍指向同一leaf object的瞬时hostile parent ABA；不引入native helper、platform私有常量或第二scanner policy。

## 2. 必要背景与系统边界

`WO-ITEM-01-005` §4.2冻结了root-to-leaf component与final reread，但把directory namespace metadata和target identity混为一体。`WO-ITEM-01-021`已观察到同类`input-window`误失败，却只把一个bounded oracle搬到test-owned root，明确没有修production语义。当前生产有两套独立目录比较：`sameSnapshot`对每个component含目录比较`size/mtimeNs/ctimeNs`；`verifyInputWindow`另对`rootState.size/mtimeNs/ctimeNs`做全字段比较。609-path tarball的控制实验进一步证明：同一tarball quiet scan为pass；只在其ancestor中反复create/remove无关sibling，scanner稳定返回`SCANNER_UNAVAILABLE/input-window`。

| 输入 / 输出 | owner | 本 WO 责任 |
|---|---|---|
| external staged `.tgz` | RC builder / caller-owned scratch | 以handle绑定leaf exact bytes，允许ancestor无关sibling churn |
| package truth / policy / VENDOR | existing ITEM-01 / ITEM-30 owners | 保留fixed path、raw bytes、semantic validation与final reread |
| component topology | package-integrity scanner | 唯一role-aware comparator覆盖全部比较点，不跟随link |
| `PackageIntegrityReport/1` / `IntegrityError` | `CTR-ITEM-01-003` | wire、finding、causeRef、redaction与retryable全部不变 |

Scanner仍是read-only owner；不会创建scratch、lock、receipt或cache。Caller仍须提供absolute、normalized、realpath-equal且位于repository外的regular tarball。Test只在test-owned roots制造sibling churn与swap，不写真实package/VENDOR/policy或shared SDK source。

## 3. 架构位置与调用链

```text
fixed input path
→ pre realpath + ordered component lstat
→ directory identity(path/kind/dev/ino/mode)
→ leaf identity(path/kind/dev/ino/mode/size/mtime/ctime)
→ readonly FileHandle open + fstat
→ bounded positional read + EOF probe + fstat + close
→ gzip/tar/package/policy/VENDOR/four-rule scan twice
→ post realpath + component revalidation + second bound-leaf read
→ exact bytes/digest equality
→ PackageIntegrityReport/1 | SCANNER_UNAVAILABLE
```

本 WO只修正`CTR-ITEM-01-003`的filesystem input binding；package truth、dependency policy、VENDOR ledger、archive reader和finding owner均不移动。`CTR-ITEM-01-126`是对accepted `WO-ITEM-01-005` §4.2与`WO-ITEM-01-021` production未修正边界的窄supersession：只替换目录namespace metadata identity与leaf read mechanism。

## 4. 技术逻辑

1. **唯一role-aware comparator。** 生产只允许一个component比较函数，用于：`snapshotComponents`每一级（含filesystem root）、`rootState`/`verifyInputWindow`仓库根、capture与final window的pre/post重验。禁止再保留全字段`sameSnapshot`作为生产比较。Role在snapshot时由`lstat.isDirectory()`/`lstat.isFile()`决定；可继续用`PathSnapshot.leaf`布尔，不新增wire字段。目录身份 = ordered absolute path + directory role + `dev/ino` + exact `mode`；**禁止**比较目录`size/mtimeNs/ctimeNs`。`RootSnapshot`一律按directory identity比较，忽略已存储的size/mtime/ctime。Leaf身份 = absolute path + regular-file role + `dev/ino/mode/size/mtimeNs/ctimeNs`。fstat侧用open的path + `isFile()` + bigint的dev/ino/mode/size/mtimeNs/ctimeNs填进**同一个**leaf identity比较。四input leaf互alias仍只用现有`sameIdentity(dev,ino)`，不得改用带path的role-aware comparator。任何component path缺失、换inode、换type、变symlink/special或mode drift仍拒绝。
2. **realpath与topology。** 每次capture与final window都在read前后要求`realpath(candidatePath) === candidatePath`，并重做ordered component snapshot。Policy/VENDOR caller path仍必须等于fixed canonical repository path；tarball仍必须在root外且四输入leaf不得alias同一`(dev,ino)`。
3. **FD-bound bounded read。** component snapshot和leaf size bound通过后，以`fs.open(path, "r")`得到readonly `FileHandle`。禁止`fs.readFile`、`handle.readFile()`或path-based `fs.stat`充当leaf bind。顺序固定：pre `fstat({bigint:true})`必须与captured leaf完整相等 → 只分配`declaredSize`的有界buffer → positional `read`读满exact bytes → 在offset=`declaredSize`做1-byte positional EOF probe且`bytesRead`必须为0 → post `fstat`必须与pre相等且仍等于captured leaf → 显式`close`。Open/stat/read/EOF/close任一异常、短读（未满declared size即`bytesRead===0`）、增长（probe `bytesRead!==0`）、identity或metadata漂移都归现有closed error。close失败即使bytes已读完也不得返回report或partial output。不得无界重新分配。不得为杀死mutant而放松post-fstat对captured leaf的完整相等。
4. **错误相位。** 对该path的**第一次**handle bind（`captureInput`）可见的故障映射该leaf的capture causeRef：tarball=`input`，package=`package-truth`，policy=`dependency-policy`，vendor=`vendor-ledger`。只对**第二次**bind（`verifyInputWindow`）可见的故障映射`input-window`。两份report construction仍须canonical equal。不得用一次handle读取删除final reread，也不得把`SCANNER_UNAVAILABLE`改成finding或retryable error。既有`skip-final-reread`必须用第二次bind可见、第一次bind不可见的故障，使capture完整成功而window才应失败。
5. **swap/restore按Unix句柄语义夹心`native.open`，不是open之后的二选一。** 目标leaf的production `lstat`完成之后，shim的`open(path,"r")`才允许碰该path。FD可见的path/inode swap固定为：在`native.open`**之前**把path换成替换对象；`native.open`绑到替换对象；在`native.open`**返回之后、把handle交给production pre-fstat之前**把path恢复成原inode。因此`fstat(FD)`≠captured leaf，即使path已恢复。祖先entry-only restore只在祖先目录create/remove sibling，不碰leaf、不夹心open；production必须与quiet scan byte-equal。退役现有「`readFile`后一次性restore、断言`input-window`」oracle；不得为保住它而跳过capture后检。禁止再把leaf swap接到path `readFile`。growth必须是**同一inode**上declared size之后+1，让已打开句柄的EOF probe看见。短读/close经同一shim的positional `read`/`close`注入。
6. **Threat claim保持诚实：** persistent或任一checkpoint可观察的parent replacement、intermediate symlink与leaf replacement必须失败；如果攻击者在所有checkpoint之间瞬时切换parent、最终恢复且实际opened leaf object未改变，Node没有`openat`/dirfd-relative topology lock，仍属于caller保持parent topology的precondition。不得硬编码macOS `O_NOFOLLOW_ANY/O_RESOLVE_BENEATH`或用`/dev/fd`模拟跨平台保证。`open`默认可能follow symlink；失败闭合靠lstat拒绝symlink、fstat对齐captured regular leaf、post-lstat与post-realpath。
7. **Test-owned shim，不是production seam。** 只改`package-integrity.test.ts`现有sandbox shim：instrument `open`、`FileHandle.stat`、positional `read`、`close`；继续export `readFile`给既有`cli-read-before-argv`。用bind ordinal区分第一次（capture）与第二次（window）`open`。`PI2-FS-001` transcript改为包含`fs:open`/`fs:fstat`/`fs:read`/`fs:close`，happy path不得出现`fs:readFile`，仍`not.toContain("writeFile")`。
8. **不在test harness加入bounded retry、新buildId循环、sleep、quiet-period或全局锁。** 它们只能降低误失败概率，而且builder会把真实mutant与scanner window error都映射成`PROVENANCE_INCOMPLETE`，会破坏“已到达目标stage”的证据。
9. **Mutant / LIFE 冻结（选项B，五个可独立杀死的satellite）。** 现有14个`MUTANT_IDS`与`PI2-LIFE-001`集合相等断言一字不改。22个`it("PI2-...")`名称不变，新覆盖进`PI2-FS-001`/`PI2-LIFE-001`。下列五个LIFE外mutant不得加入`MUTANT_IDS`，不得调用`expectMutantPasses`/`markMutantKilled`：
   - `restore-directory-size-mtime-ctime`：三类churn上production pass且与quiet byte-equal，mutant=`SCANNER_UNAVAILABLE`且causeRef属于`input|package-truth|dependency-policy|vendor-ledger|input-window`（capture after-read或final window均可暴露目录mtime）。
   - `drop-directory-ino`：同path parent inode替换（leaf可hardlink到原对象）；production fail closed，mutant产出report。
   - `drop-directory-mode`：同一directory inode `chmod`，path/kind/dev/ino不变；production fail closed，mutant产出report。
   - `skip-post-fstat`：读满且EOF probe仍为0之后，对已打开inode做chmod/utimes（size不变，probe仍为0）；production在post-fstat失败，mutant产出report。
   - `path-based-read`：改回`fs.readFile`或`handle.readFile()`；杀死向量只允许FD可见的真实path/inode变化（lstat→open same-bytes new-inode夹心：production的`fstat(FD)`失败，path read得到相同bytes并产出report）。
   删除无法独立杀死的`drop-directory-dev`（当前Node/macOS没有path/kind/ino/mode相等且仅dev不同的可移植向量）、`skip-pre-fstat`（与「pre和post都对captured完整相等」等价）、`skip-post-realpath`（能被realpath看见的symlink/解析漂移已被post-lstat拒绝）。既有`skip-final-reread`仍在14-id LIFE内，必须用第二次bind的FD夹心swap杀死。

## 5. Contract

### CTR-ITEM-01-126

- **Surface：** existing `inspectPackage({tarballPath,vendorRegistryPath,dependencyPolicyPath})`与CLI；不新增export、argv、report字段或test-only production seam。允许的测试改动只发生在既有test-owned scanner sandbox shim。
- **输入 / 输出：** canonical fixed paths + 唯一role-aware comparator + handle-bound leaf bytes → unchanged fresh deep-frozen `PackageIntegrityReport/1`。目录身份不含`size/mtimeNs/ctimeNs`；无关ancestor或仓库根sibling churn不属于input drift；opened leaf object drift仍为unavailable。
- **稳定错误：** unchanged `SCANNER_UNAVAILABLE`与closed `causeRef`；capture映射`input|package-truth|dependency-policy|vendor-ledger`，final window映射`input-window`，`retryable=false`，不泄漏path/body/errno/stack。
- **Mock / 消费方：** 22个现有`PI2-*` case内新增三类churn、native.open夹心FD swap、祖先entry-only restore、handle short-read/growth/close-fault与§4.9五个LIFE外mutant；RC builder、release staging、CI、ITEM-30及`WO-ITEM-01-111`继续消费同一production surface。
- **版本：** report/policy schema仍`1`，design anchor仍`package-integrity-v2-current`；本Contract只supersede目录component metadata identity和leaf read mechanism。相同immutable inputs的report bytes/digest不变。Node没有dirfd-relative `openat` topology lock，瞬时unobserved parent ABA仍是caller precondition。

## 6. 行为与边界

- **正常：** 扫描期间在tarball parent、repository fixed-input中间祖先、或仓库根目录本身create+retain或create+remove无关sibling，目标component identity与leaf不变时，结果与quiet scan canonical equal且non-alias。
- **失败：** real-directory parent replacement（即使hardlink同一leaf）、intermediate symlink/special、directory path/kind/dev/ino/mode漂移、opened FD或leaf checkpoint与captured leaf不一致（含same-bytes new-inode、lstat→open窗口替换后path恢复但FD已变）、same-inode bytes/metadata drift、growth、short read、EOF异常或close fault全部fail closed；无partial report/output。
- **并发：** sibling churn不再cross-talk；真实target swap与churn同时发生仍必须拒绝，不能靠churn豁免swap。
- **恢复：** production仍无durable state；失败后caller隔离未知artifact并在fresh process完整重跑，同buildId不续写。Test cleanup unknown覆盖原verdict。
- **安全：** leaf完整identity/bytes强度不降低；目录只删除无关namespace metadata，不删除path/kind/dev/ino/mode。Native `openat`级hostile-parent hardening留作明确future design，不伪称当前已具备。

允许修改：

```text
scripts/check-package-integrity.mjs
packages/sdk/test/governance/package-integrity.test.ts
docs/items/ITEM-01-repository-governance/README.md
docs/items/ITEM-01-repository-governance/plan.md
docs/items/ITEM-01-repository-governance/contract.md
docs/items/ITEM-01-repository-governance/behavior.md
docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-111.md
docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-112.md
docs/items/ITEM-01-repository-governance/roadmap.md
```

禁止修改policy、VENDOR、fixtures、package/lock、`packages/sdk/src/**`、builder、release staging、clean consumer、WO-111 code/tests、Host/Rust、live consumer与`.pnpm-store/`。若需要新public error/report field、native helper、retry policy或第五个production owner，停止并修订设计。

## 7. 验收

1. Test-owned canonical root中，下列三类位置各自覆盖`create+retain`及`create+remove`无关sibling：tarball parent、repository fixed-input中间祖先、**仓库根目录本身**。original production scanner必须pass且report与quiet oracle byte-equal。`restore-directory-size-mtime-ctime`必须被LIFE外断言杀死。
2. Real parent replacement即使alternate tree hardlink到同一leaf也必须失败；intermediate symlink、directory/special仍失败。`drop-directory-ino`用parent inode替换杀死；`drop-directory-mode`用同一directory inode chmod杀死。不声称可移植的跨设备`dev`-only向量。
3. Leaf same-bytes new-inode必须经`native.open`夹心：open前换成替换对象，open后、pre-fstat前恢复原path；production因`fstat(FD)`≠captured失败。祖先entry-only restore不得要求unavailable。`skip-final-reread`必须用第二次bind的同一夹心swap杀死。`path-based-read`与`skip-post-fstat`按§4.9独立向量杀死。
4. Declared size后**同一inode**增长`+1`、短读、EOF probe异常与close fault全部经shim bounded fail closed；close失败不得返回report。不得无界重新分配或吞close error。
5. Existing 22/22 `it("PI2-...")`名称与14-mutant LIFE总账保持；五个LIFE外mutant不进入`MUTANT_IDS`、不得`expectMutantPasses`/`markMutantKilled`。strict checkJs、architecture与docs通过；report/error/CLI bytes、四finding与redaction不变。
6. `WO-ITEM-01-111` frozen focused与reproducible exact commands不加retry/sleep/ignore即可全绿，609-path真实RC scanner与mutant stage evidence恢复。
7. Fresh scoped A级design review先将本页从`incomplete/blocked`推进到`ready/ready`；实现后fresh A级implementation review必须`ACCEPT`且Blocker/P1=`0/0`，协调者再同步状态并创建allowlist-only checkpoint。

验证命令：

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/governance/package-integrity.test.ts --maxWorkers=1 --fileParallelism=false
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --noEmitOnError --forceConsistentCasingInFileNames --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024 --types node,vitest --allowJs --checkJs --skipLibCheck false scripts/check-package-integrity.mjs packages/sdk/test/governance/package-integrity.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/governance/reproducible-build.test.ts --maxWorkers=1 --fileParallelism=false
node scripts/check-architecture.mjs --verify-only
node scripts/check-docs.mjs
git diff --check -- scripts/check-package-integrity.mjs packages/sdk/test/governance/package-integrity.test.ts docs/items/ITEM-01-repository-governance/README.md docs/items/ITEM-01-repository-governance/plan.md docs/items/ITEM-01-repository-governance/contract.md docs/items/ITEM-01-repository-governance/behavior.md docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-111.md docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-112.md docs/items/ITEM-01-repository-governance/roadmap.md
```

## 8. 失败与恢复

设计review发现parent/leaf guarantee不足、Node API不能实现已写claim或需要改变public/wire时，保持`incomplete/blocked`并修订本页，不以test隔离替代production correction。实现失败只保留allowlist内scoped diff，不改scanner expected、删mutant或加入retry。若cleanup无法证明absent，测试失败并best-effort回收其余owned roots。

Rollback只撤销本WO allowlist内自己的改动；不得回滚WO-111现有实现candidate或用户其他dirty work。Accepted correction可独立回滚到旧scanner，但随后WO-111重新blocked且不得声称full gate通过。

## 9. 开工顺序

1. revision 1=`REJECT 0/4/0`；revision 2=`REJECT 0/2/1`。revision 3闭合`native.open`夹心注入、五个可独立杀死的LIFE外mutant与comparator适配。fresh re-review `ACCEPT`且Blocker/P1=`0/0`后才能标`ready/ready`并领取代码。
2. 先写三类churn、真实parent/leaf-object swap、handle short/growth/close与五个LIFE外mutant的独立oracle，再实现role-aware comparator和handle-bound bounded read。
3. 运行package-integrity focused/static门，再原样重跑WO-111 exact full gates；不得用isolated单例替代full。
4. Fresh A级implementation review清零Blocker/P1后，由协调者同步WO-112 accepted、恢复WO-111验证并创建精确checkpoint；不push。
