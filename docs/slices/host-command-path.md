# 起命令时 PATH 只留授权根之外的绝对项：裸名不再解析到模型写得进的地方

> 状态：工程通过（2026-10-18）。不进队列：Host 安全收紧，写后检查那一刀（`coding-diagnose-command`）叠在它上面，在它合入后另开。

## 完成后能做什么

人批的命令就是 Host 跑的那一条。`node --check x` 跑的是授权根之外某个绝对目录下的 `node`，不会是授权根里模型改过的 `node`。

## 当前问题与证据

- 两台 Host 都只跑裸名（`host/plugin/node-processes.ts` 的 `runCommand`，`crates/prologue-host-tauri/src/processes.rs` 的 `assert_runnable`）：带路径的一律拒，硬拒绝名单也按名字认。为的就是不跑工作区里的文件。
- 裸名按子进程环境里的 `PATH` 找。`PATH` 从 Host 自己的进程环境里原样拷（命令的环境名单默认是 `PATH`、`HOME`、`LANG`、`TZ`，`workspace/core/mutate-command.ts`；钩子与 MCP stdio 的默认名单也带 `PATH`）。起进程不经 shell，`cwd` 是授权根里的目录。
- `PATH` 里的 `.`、空项（`::`、结尾的 `:`）、相对项，在两台 Host 上都相对子进程的 `cwd` 解析，也就是授权根。本机实测（macOS，Node v24.14.0；Rust 1.96.0）：这四种都跑到了根里的同名可执行文件；`PATH=""` 也算一个空项，同样找到。
- 绝对项也可能指进授权根：根本身、`<根>/node_modules/.bin`（用 pnpm / npm 脚本起 Host 时，`PATH` 前面自动加的就是这一项），或根外一个指向根里的符号链接。模型写得进根，这和 `.` 是同一个绕过。
- 模型改写已有文件时权限照旧（`host/plugin/node-mutation.ts`：临时文件按旧文件的 `mode` 建）。根里已有的可执行文件，模型改了内容仍可执行。
- 合起来：Host 的 `PATH` 里有这几种项时，「只跑裸名」被绕开了，审查卡上写的 `node --check x` 和实际跑的不是同一个东西。`run-command`、后台命令、交互进程（含 MCP stdio）都受影响。

## 调用链与写主人

```text
run-command / prepareCommand / 钩子 / MCP stdio → PrologueHost（runCommand、startBackgroundCommand、openInteractive）
  → Node Host：commandEnv(envAllowlist, 已授权的根)          // node-command-env.ts；node-processes.ts 前台和后台/交互两处起子进程都用它
  → Tauri Host：configured_command(…, 已授权的根) → path_outside_roots  // processes.rs，前台和后台/交互同一处
  → spawn（不经 shell）
```

- 写主人：拼子进程环境的，就是这两处。别的 Host 不拼：内存 Host 不起进程（`testing/api/memory-host.ts` 的 `runCommand`：脚本给什么就回什么）；`host/plugin/tauri.ts` 只把名单转给 Rust，环境在 Rust 那一侧拼。SDK 里起子进程的只有 `node-processes.ts` 那两处 `spawn`。
- 已授权的根：Node 是 `NodeWorkspace` 的根表（`rootPaths()`）；Rust 是 `HostState.roots`，和 `Processes` 共用同一份（`Processes::with_roots`）。

## 规则

- 名单里有 `PATH` 时，只留它的**授权根之外的绝对项**，顺序不变：
  - `.`、空项、相对项（含 `~/bin` 这种 shell 才展开的）丢掉；
  - 绝对项落在**任何一个**已授权的根里（根本身或根里面）也丢掉。用所有根，不只这条命令自己的根：模型写得进每一个。
- 「落在根里」按真实路径判断，**照写法取**：找最长的那段存在的前缀，取它的真实路径，再接上没走到的那几段。
  - 不先按字面消掉 `..`：`<根外>/指向根里的链接/../bin` 字面上在根外，内核却先跟链接、再退一级，落在根里。
  - 还不存在的目录也照算：模型之后可能建它。
  - 盘上的大小写：Node 用 `realpathSync.native`（不分大小写的盘上，`realpathSync` 照抄写法里的大小写），根也再取一次 `native`（授权时记下的是 `realpathSync`）；Rust 授权时记下的就是 `fs::canonicalize`，已是盘上的大小写。
  - macOS 的 `/var`、`/tmp` 是 `/private/…` 的链接：两边比的都是真实路径。
- 一个都不剩时**不给** `PATH`：给空串等于给一个空项。不给时由系统的默认查找处理（Node 实测找不到根里的文件；Rust 有 `env_clear`，默认查找不含当前目录）。
- 名单里的别的变量照旧原样给。

## 四层

- **硬边界：** 上面几条，两台 Host 都一样，关不掉。
- **可替换：** 无。
- **App 可配：** 无。App 要跑的工具只在根里（例如 `<根>/node_modules/.bin`）时，装到根外，再把那个绝对目录放进 Host 进程的 `PATH`。
- **用户可调：** 无。

## 包含

- `packages/sdk/src/host/plugin/node-command-env.ts`：`commandEnv`；`node-processes.ts` 两处起子进程都改用它，`node-workspace.ts` 给出根表，`node.ts` 接起来。
- `crates/prologue-host-tauri/src/processes.rs`：`path_outside_roots`、`physical`，`configured_command` 用它；`Processes::with_roots`；`lib.rs` 让 `HostState.roots` 和它共用一份。
- 测试：`packages/sdk/test/host-command-path.test.ts`（真实 Node Host、真进程），`crates/prologue-host-tauri/tests/command_path.rs`（真实进程）。
- 文档：本文件、切片索引、`modules/host/sandbox.md`、`modules/hooks/transport.md`。

## 不包含

- 放开带路径的可执行文件：那要改「只跑裸名」和按名字认的硬拒绝名单，`/bin/rm` 就能绕过它。
- Windows：`CreateProcess` 先找当前目录、再找 `PATH`，丢 `PATH` 的项挡不住；Node Host 杀进程组的写法本来就只在 POSIX 上成立。
- 根外的绝对目录里装了什么：那是 Host 进程的环境，不是模型写得到的地方。
- 检查和起进程之间的那一瞬：判断在 `spawn` 之前做一次，之后再改链接、建目录，赶不上这一次查找。

## 对调用方的影响

靠下面这几种 `PATH` 项找工具的命令会找不到：
- 相对项（`.`、`node_modules/.bin`、空项）；
- 指进授权根的绝对项（根本身、`<根>/node_modules/.bin`、指进根的符号链接）。用 pnpm / npm 脚本起 Host 时自动加的那一项就属于这一种。

找不到时，前台、后台和交互进程都报 `COMMAND_FAILED`，两台 Host 一样（前台原来在 Node Host 上回一张 `exitCode` 为空的回执，[`command-no-exit-code.md`](./command-no-exit-code.md) 改掉）。要让 Host 找到这些工具，把它们装在授权根之外，再把那个绝对目录放进 Host 进程的 `PATH`。

## 正常 / 失败 / 取消 / 恢复

- 正常：根外的绝对项照常找，排在它们前面被丢掉的项不影响。
- 失败：只在被丢掉的项里才有的命令找不到，和别的「起不来」一样报。
- 取消、恢复：不变。

## 验证与完成标准

1. `pnpm exec tsc -p tsconfig.typecheck.json --noEmit`；`pnpm exec tsc -p packages/sdk/tsconfig.build.json --noEmit`。
2. `vitest run packages/sdk/test`（不含 live）。
3. `cargo test --offline --manifest-path crates/Cargo.toml -p prologue-host-tauri --test command_path --test processes`。
4. 变异：每条规则一处改动，记红绿。

## 落地记录

- 用例：Node 14 条、Rust 14 条，同样的几种：
  - 前台：`.`、空项、结尾的 `:`、相对项；根本身、根里的 `bin`、根外指进根的链接、先跟链接再 `..`；另一个已授权的根；
  - 拼出来的 `PATH`：根里还不存在的目录被丢掉，根外的照留；
  - 不分大小写的盘上：换大小写写根里的 `bin`、根是换了大小写授权的（分大小写的盘上这两条没有可证的，Node 用 `it.runIf` 跳过，Rust 直接返回）；
  - 根外的绝对项照常找；后台一条。
  - 两边在 main 的写法上全红。
- 变异：Node 16 处、Rust 11 处，每处都有用例变红。Rust 起初多写了一层「根再取一次真实路径」，变异下没有用例变红，查明是多余的（授权时已是 `fs::canonicalize`），删掉了。
- 「不存在的不往上找祖先」那处变异，靠「根外的链接进根、再接一个还不存在的目录」那一项变红，不依赖 macOS 的 `/var` → `/private/var`；大小写那两条只在不分大小写的盘上有证据。
