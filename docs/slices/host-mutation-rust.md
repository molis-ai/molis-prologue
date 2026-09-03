# Slice：桌面 Host 的写入与命令

> 状态：done
> 完成等级：实现与 Node 侧同语义；**桌面 smoke 仍未跑**
> 队列位置：第 10 段的原生侧收口
> 落点：`crates/prologue-host-tauri/`

## 用户结果

桌面 Host 现在真的能改文件和跑命令，语义与 Node 侧**逐条对齐**：写前复核基础内容、检查点可回退、写入串行、命令不经 shell、环境变量白名单、输出有界、超时与退出码分得开。

## 当前问题与证据

上一刀让 JS 侧有了写入和命令，Tauri 桥的三条调用也接上了，但**原生命令是空的**——桌面能力表因此一直诚实报 `workspace.write: absent` / `workspace.command: absent`。这是诚实的，也意味着桌面 Host 干不了主干后半段的活。

## 包含

- `crates/prologue-host-tauri/src/mutation.rs`：
  - `apply_patch`：写前比对基础内容，不一致报 `PATCH_BASE_CHANGED`；先打检查点再写；临时文件 + `sync_all` + 原子改名。
  - `rewind`：按检查点还原，当时不存在的回退成删除。
  - `run_command`：`Command` 不经 shell；`env_clear()` 后按白名单逐个放；输出 64KB 截断并标明；轮询到期 `kill` 并把 `exit_code` 置 `None`——**超时不是退出码 0，也不是失败**。
  - 一把写锁串行所有写入与回退。
- `workspace::resolve_for_write`：与读走**同一套根内校验**，但向上找最近的已存在祖先——新建深路径和 `cwd: "."` 都要过它。
- 三条 Tauri 命令接上；能力表 `workspace.write` / `workspace.command` 从 `absent` 改成 `present`。

## 不包含

- 有界脚本（`应有`）、写 Git / 发 PR（`以后`）。
- 检查点落盘（第 13 段）。

## 前提

**桌面 smoke 仍未跑。** 这一刀让桌面 Host 有了实现，但没有任何东西在真实 Tauri 窗口里跑过它——这正是下一刀（最小 smoke 壳）要解决的。在那之前这些原生路径只有 `cargo check` 保证类型和借用，没有行为证据。

## 验证

`cargo check` 全量重编（`touch` 所有 `.rs` 后）：**0 error、0 warning**。
`tsc` 0 error、`vitest` 330 passed 不回退。

**没有桌面行为证据**——按 `GOAL.md` 的完成证据下限，这一刀不足以让第 10 段任何一项变成 `[x]`。
