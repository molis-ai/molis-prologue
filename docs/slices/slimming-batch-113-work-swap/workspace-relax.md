# workspace-relax（R4-08：`W-01`、`W-02`、`W-03`、`W-04` 部分、`W-05` 余项、`W-07`）

合同条目见 [slimming-batch-113.md](../slimming-batch-113.md)。

## A. 必须改

（无。）

## B. 行为变了

1. **点名读不再过忽略规则**（`W-01`）。`WorkspaceReader.read` 和模型的 `read` 工具读 `dist/`、`build/`、`coverage/`、`.gitignore` 里写的路径都读得到；原来报 `WORKSPACE_PATH_HIDDEN`（工具那一层是 `ROOT_PATH_PROTECTED`）。硬敏感（真 `.env`、私钥、`.ssh`、`.aws`、`.npmrc`……）照旧读不到，错误码不变。列举、检索的默认集合照旧按忽略规则。
2. **`.prologue`、`.claude`、`.husky` 按档位可写**（`W-02`）。`workspace.canWrite` 对它们答 `true`；Node 与 Tauri Host 对 `.prologue/` 能读能写（原来连读都报 `ROOT_PATH_PROTECTED`）。`.git`（含 `hooks`、`config`、对象库）与 `node_modules` 照旧只读，错误码不变。导出常量 `READ_ONLY_METADATA` 的值变成 `[".git", "node_modules"]`（它的字面元组类型跟着变窄；当 `readonly string[]` 用的不受影响）。
3. **行窗超 2000 行按 2000 行取**（`W-03`）。`sliceLines` / `reader.read({ lines })` 的 `take` 超过 `MAX_READ_LINES` 时不再抛 `RUNTIME_OPTIONS_INVALID`，按上界取，`window` 说清取到哪一行、`truncated: true`。模型 `read` 工具的 `limit` 参数说明去掉了 `maximum: 2000`（多给按 2000 取，原来工具那一层就这么夹）。
4. **不取行窗的整份读超过 64 KiB 交前段**（`W-03`）。`reader.read({ path })` 原来报 `WORKSPACE_TOO_LARGE`；现在交前段（整行切；第一行就超的交这一行的前段）、`truncated: true`、带 `totalLines` 和 `window`。上限是 `config.workspace.read.wholeReadBytes`（默认 64 KiB）。模型 `read` 工具在正文后多一行 `[truncated, totalLines=N: lines 1–k shown; pass offset and limit to read the rest]`。超过 2 MiB 的文件仍报 `WORKSPACE_TOO_LARGE`（Host 整读上限归 `HP-18`）。只交了前段的那次不算「看过」：改这份文件仍要先整读（`edit` 工具自己会整读）。
5. **无变化的补丁不报错**（`W-04`）。`mutator.preparePatch` 在目标已存在且正文完全相同时，原来抛 `PATCH_APPLY_FAILED`（"That patch would not change the file."）；现在交回一份没有改动块的计划（`preview.hunks` 为空）。把这份计划送去 `applyPatch` 照样走同一条链（过门、检查点、回执都是真的）。模型的 `write` / `edit` 见到无变化直接答 `unchanged <path>: the file already has exactly this content …`，不送进链、不问人、不写盘、不打检查点。
6. **调用方不给 `timeoutMs` 的命令默认 120 秒**（`W-05`，原来 30 秒），可用 `config.workspace.commandTimeoutMs` 改。影响：App 直接 `createMutator().prepareCommand()` 不传 `timeoutMs` 的；写后检查执行器不给 `timeoutMs` 的；后台命令、交互进程审查卡和指纹里的 `timeoutMs`（Node Host 不按它掐后台 / 交互进程）。模型的 `run-command` 不变（跟调用期限）。
7. **`escalate` 与 `grants` 一起给不再拒**（`W-05`）。原来抛 `COMMAND_DENIED`（"either runs outside the sandbox (escalate) or names extra grants inside it, not both"）；现在按出沙箱那一笔算：计划里 `escalate: true`、没有 `grants`，指纹与只给 `escalate` 的同一笔。出沙箱照旧单独过门、照旧再问。`grants` 的形状照样核（写坏了仍是 `COMMAND_DENIED`）。
8. **按名字找、正则检索的上界放宽并可配**（`W-07`）：找到的路径 200 → 5000、走的目录 500 → 5000、正则检索读的文件 200 → 5000，结果条数仍 100；`config.workspace.read.{maxFindPaths, maxFindDirs, maxSearchFiles, maxSearchMatches}` 改得了。
9. **正则安全判据只认真嵌套量词**（`W-07`）。`assertPatternIsSafe`（正则检索和 `config.workspace.secretPatterns` 共用）不再把 `?`（`https?`）、转义字符（`\+`）、字符类里的字符（`[+*]`）、组前缀 `(?:` / `(?<名>` 当量词：`(?:https?:\/\/)+`、`(?<h>ab)+`、`(\+\d)+` 不再拒。组里真有 `*` / `+` / `{m,n}` 又被外层量词套住的照旧拒（`(a+)+`、`(?:[^/]+)+`）。
10. **授权根上的忽略文件坏行只跳过那一行**（`W-07`）。`.gitignore` / `.ignore` 里有指到根外的行（`../secrets`）时，`authorize` / `adopt` 原来报 `CONTEXT_IGNORE_INVALID`、不登记；现在跳过那一行，授权照常成立，`AuthorizedRoot.ignoreLines` 里没有那一行。App 配置 `config.context.ignored` 里写越根的仍报 `CONTEXT_IGNORE_INVALID`。
11. **续跑子任务换新授权根不再要求「这份授权没被别的尝试用过」**（`W-07`，删 `unusedRoots`）。原来报 `SUBAGENT_ESCALATION`（"A renewed workspace grant must be unused by other attempts."）；其余核对（父任务与尝试对得上、档位不宽于原来）不变。

12. **整份读交前段之后，读整份的那几处不把前段当整份**：`runtime.ingestSourceFrom` 碰到超过整份读上限的文件照旧跳过（不进索引，和原来一样）；`runtime.discoverSkillsIn` 读 `SKILL.md` 改读整份（到 Host 的 2 MiB 上限）——原来一份超过 64 KiB 的 `SKILL.md` 会让它所在那一整个目录的 Skill 都发现不到；项目指令超了照旧改走 2000 行行窗、截断留痕。
13. **链到真凭据的路径点名也读不到、写不进**（`C-03`）。Node 与 Tauri Host 按真实路径再判一次硬敏感名单：`dist/cfg` 是链到 `../.env` 的符号链接时，读、写、`readBytes`、命令工作目录与 `rm` 等的操作数都报 `ROOT_PATH_PROTECTED`；原来域那一侧只看点名的路径，放过去了。链到模板（`.env.example`）的照读。
14. **Host 自己的存储目录经工作区进不去**（单一写主人，补 `W-02` 放开 `.prologue` 之后的口子）。Node Host 的 `storageRoot`（默认 `~/.prologue/store/…`）、Tauri Host 的 App 私有数据目录下 `store` 落在某一份授权根里时，读、写、列举、检索、命令工作目录都报 `ROOT_PATH_PROTECTED`；授权这个目录或它里面的目录也报 `ROOT_PATH_PROTECTED`。按真实路径判、与名字无关；macOS、Windows 上不认大小写（`.Prologue/Store` 就是存储；用大小写变体授权的根也一样），Linux 上按原样比；存储目录还没建出来时往它里面写也拒；同一父目录里的别的文件照常。会删、会挪、会改权限的入口（`changePath` 的两头，`rm` / `rmdir` / `chmod` 的操作数）对存储的**上级**也拒：`rm -r -f .prologue` 报 `COMMAND_DENIED`、挪走存储所在的目录报 `ROOT_PATH_PROTECTED`，存储完好；读、列举、写一个文件、当工作目录不受这条管。Node Host 的工作区监视不发存储里的变动。只有 App 把包含存储的目录（如家目录）整个授权成根时才碰得到。

15. **正则安全判据改为一遍扫描、按栈逐层折叠**（第 9 条的补充；判据本身是线性的，模式再长也不会把判断拖成平方级）。一个被**重复**（`*`、`+`、`{m,}`、`{m}`、`{m,n}`）套住的组里，凡有不定次数的重复（含更里层组带上来的：`((a+))+`、`(?:(a+)b)+`、`(?:x(a+))+`、`(a+){3}`）、两个以上 `?`（`(a?a?)+`、`(a?a?){20}b`），或有一处分支不全是首字符互不相同的纯字面串（`(a|aa)+`、`(\d|\w)+`、`([ab]|[cd])+`、`(?:a|a)+`、`(a|a){25}b`、`(\.js|\.ts)+`）的都拒；`(foo|bar)+`、`(a|b)*` 不拒。组里有有界的范围重复（`{m,n}`）时：外层不定次数就拒（`(?:a{1,3})+`），外层也有界只在组里有一道必经的字面分隔符时放行（`(\d{1,3}\.){3}\d{1,3}` 放行，`(\d{1,3}){3}` 拒）。凡 main 上旧判据拒的危险形状，这里也拒（有回归测试）。带分隔符的重复（`(\.\w+)+$`、`([a-z]+-)*[a-z]+`）仍会误拒，和改前一样。
16. **`.prologue/instructions.md` 与 `.prologue/skills` 这两个默认值在真实 Host 上真的生效了**（原来 Host 连读 `.prologue/` 都拒，默认名单里写着却读不到）。项目指令仍受 `projectTrusted` 管。`.husky` / `.claude` 可写之后，SDK 之外信这两个目录的工具（git 钩子、别的编码助手）会读到 Agent 改过的内容——要不要再加一道是 App 的事。

## C. 新增

- `workspace.authorize({ …, trusted?: boolean })`、`workspace.adopt(grant, { …, trusted?: boolean })`：App 在自己的界面问过人，就在授权这一刻直接信任这一份根。不给照旧不信任。
- `WorkspaceReader.list / search / find` 收 `includeIgnored?: boolean`：连忽略规则藏起来的也带上；硬敏感照样不带。模型的 `list` / `search` 工具多一个同名可选参数。
- `config.workspace.commandTimeoutMs?: number`（默认 120 秒）。
- `config.workspace.read?: Partial<WorkspaceReadLimits>`：`maxFindPaths` / `maxFindDirs` / `maxSearchFiles`（默认各 5000）、`maxSearchMatches`（默认 100）、`wholeReadBytes`（默认 64 KiB）。不是正数按下层的值，不拒装配。
- `ResolvedConfig.workspace` 多两个**可选**字段 `commandTimeoutMs`、`read`（`resolveModuleConfig` 总会填上；可选是为了自己拼这份配置的调用方不用改）。

## D. 注意事项

- `READ_ONLY_METADATA` 的字面元组类型变窄（`[".git", "node_modules"]`）；它从包入口导出，Work 侧没有引用它。`claimUnusedWorkspaceRoot` 从来没从包入口导出过（只在模块内部）。
- 续跑子任务换授权根不再要求「这份授权没被别的尝试用过」之后，换上的根可以和父任务或兄弟任务正在用的根是同一份（只有 App 自己这样传才会发生）；两边共用同一本「看过什么」的账。
- `W-04` 的另两半没做：「只在要问人时才生成完整审查快照」要改副作用链的准备顺序（`reviewRef` 现在是提案的一部分、进账、进恢复核对），且 App 读已放行写入的 `reviewRef` 看差异的用法会断；「大文件 / 二进制检查点按摘要回退」要改 `RewindReview.files[].current/restored.text` 的形状。两样都会让 Work 改代码，按本刀「只改行为」的口径留下，记进 [未做清单](./not-done.md)。
- `node_modules` 仍只读（合同 `W-02` 只点名 `.prologue` / `.claude` / `.husky`；统筹定为不放开）。
- Host 存储目录的守卫只管工作区这条路（读写、命令工作目录、`rm` 等的操作数）；在工作目录是它上级时，一条命令自己在进程里改存储（`node -e …`）仍归沙箱档位管，和根里其他文件一样。
- 递归检索为了不炸仍跳过 `.git` / `.prologue` / `node_modules` / `dist` / `target`（遍历自保，不是策略）；点名读、列举、`includeIgnored` 的正则检索不受它影响，Host 字面检索仍跳过。
