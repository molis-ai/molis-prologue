# 起命令时 PATH 只留绝对项：裸名不再解析到授权根里的文件

> 状态：工程通过（2026-10-18）。不进队列：Host 安全收紧，写后检查那一刀（`coding-diagnose-command`）叠在它上面，在它合入后另开。

## 完成后能做什么

人批的命令就是 Host 跑的那一条。`node --check x` 跑的是 `PATH` 里绝对目录下的 `node`，不会是授权根里模型改过的 `node`。

## 当前问题与证据

- 两台 Host 都只跑裸名（`host/plugin/node-processes.ts` 的 `runCommand`，`crates/prologue-host-tauri/src/processes.rs` 的 `assert_runnable`）：带路径的一律拒，硬拒绝名单也按名字认。为的就是不跑工作区里的文件。
- 裸名按子进程环境里的 `PATH` 找。`PATH` 从 Host 自己的进程环境里原样拷（命令的环境名单默认是 `PATH`、`HOME`、`LANG`、`TZ`，`workspace/core/mutate-command.ts`；钩子与 MCP stdio 的默认名单也带 `PATH`）。起进程不经 shell，`cwd` 是授权根里的目录。
- `PATH` 里的 `.`、空项（`::`、结尾的 `:`）、相对项，在两台 Host 上都相对子进程的 `cwd` 解析，也就是授权根。本机实测（macOS，Node v24.14.0；Rust 1.96.0）：这四种都跑到了根里的同名可执行文件；`PATH=""` 也算一个空项，同样找到。
- 模型改写已有文件时权限照旧（`host/plugin/node-mutation.ts`：临时文件按旧文件的 `mode` 建）。根里已有的可执行文件，模型改了内容仍可执行。
- 合起来：Host 的 `PATH` 里有这几种项时，「只跑裸名」被绕开了，审查卡上写的 `node --check x` 和实际跑的不是同一个东西。`run-command`、后台命令、交互进程（含 MCP stdio）都受影响。

## 调用链与写主人

```text
run-command / prepareCommand / 钩子 / MCP stdio → PrologueHost（runCommand、startBackgroundCommand、openInteractive）
  → Node Host：commandEnv(envAllowlist)            // node-processes.ts，前台和后台/交互两处起子进程都用它
  → Tauri Host：configured_command(…) → absolute_path_entries  // processes.rs，前台和后台/交互同一处
  → spawn（不经 shell）
```

- 写主人：拼子进程环境的，就是这两处。别的 Host 不拼：内存 Host 不起进程（`testing/api/memory-host.ts` 的 `runCommand`：脚本给什么就回什么）；`host/plugin/tauri.ts` 只把名单转给 Rust，环境在 Rust 那一侧拼。SDK 里起子进程的只有 `node-processes.ts` 那两处 `spawn`。

## 规则

- 名单里有 `PATH` 时，只留它的绝对项，顺序不变；`.`、空项、相对项（含 `~/bin` 这种 shell 才展开的）丢掉。
- 一个绝对项都不剩时**不给** `PATH`：给空串等于给一个空项。不给时由系统的默认查找处理（Node 实测找不到根里的文件）。
- 名单里的别的变量照旧原样给。

## 四层

- **硬边界：** 上面三条，两台 Host 都一样，关不掉。
- **可替换：** 无。
- **App 可配：** 无。App 要跑的工具在相对目录里时，给 Host 进程一个绝对的 `PATH`。
- **用户可调：** 无。

## 包含

- `packages/sdk/src/host/plugin/node-processes.ts`：`commandEnv`，两处起子进程都改用它。
- `crates/prologue-host-tauri/src/processes.rs`：`absolute_path_entries`，`configured_command` 用它。
- 测试：`packages/sdk/test/host-command-path.test.ts`（真实 Node Host、真进程），`crates/prologue-host-tauri/tests/command_path.rs`（真实进程）。
- 文档：本文件、切片索引、`modules/host/sandbox.md`、`modules/hooks/transport.md`。

## 不包含

- 放开带路径的可执行文件：那要改「只跑裸名」和按名字认的硬拒绝名单，`/bin/rm` 就能绕过它。
- Windows：`CreateProcess` 先找当前目录、再找 `PATH`，丢 `PATH` 的项挡不住；Node Host 杀进程组的写法本来就只在 POSIX 上成立。
- 根外的绝对目录里装了什么：那是 Host 进程的环境，不是模型写得到的地方。

## 对调用方的影响

`PATH` 靠相对项（`.`、`node_modules/.bin`、空项）找工具的命令会找不到：前台命令回 `exitCode` 为空的回执，后台和交互进程报 `COMMAND_FAILED`。要让 Host 找到这些工具，给 Host 进程一个绝对的 `PATH`。

## 正常 / 失败 / 取消 / 恢复

- 正常：绝对项照常找，排在它们前面的 `.` 被丢掉。
- 失败：只在被丢掉的项里才有的命令找不到，和别的「起不来」一样报。
- 取消、恢复：不变。

## 验证与完成标准

1. `pnpm exec tsc -p tsconfig.typecheck.json --noEmit`；`pnpm exec tsc -p packages/sdk/tsconfig.build.json --noEmit`。
2. `vitest run packages/sdk/test`（不含 live）。
3. `cargo test --offline --manifest-path crates/Cargo.toml -p prologue-host-tauri --test command_path --test processes`。
4. 变异：每条规则一处改动，记红绿。

## 落地记录

- 用例：Node 6 条（前台：`.`、空项、结尾的 `:`、相对项各一条，绝对项照常一条；后台一条）；Rust 6 条，同样的几种。两边在 main 的写法上全红。
- 变异：Node 8 处、Rust 6 处，全部有红（留下 `.`、留下空项、留下相对项、一项不剩时给空串、整个丢掉 `PATH`；Node 另有前台、后台各一处不过滤）。
