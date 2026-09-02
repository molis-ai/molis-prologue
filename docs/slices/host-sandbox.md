# Slice：沙箱能力诚实与解析后不再重解析

> 状态：done
> 完成等级：本刀范围内验收；档位拦截与 OS 隔离见前提
> 队列位置：第 1 段 ·「[沙箱落地](../product/requirements/modules/host/sandbox.md)」
> 落点：`host/`（原生侧 `crates/`）

## 用户结果

Host 不会宣称自己有它没有的隔离。读一个文件时，**读到的一定是刚才检查过的那个东西**——不会先校验一条路径、再按路径重新打开一次，中间被换掉。

## 这一项现在能做到哪一步

先说清边界，免得做出一个空层：

- 完成门第二条「没有 OS 隔离时能力表写不可用」**已经满足**：两侧都报 `sandbox: "absent"`。这一点是诚实的——我们确实没有实现 seatbelt / bwrap。
- 分册第 1 步「按冻住档位拦截」的**档位由第 6 段定义**（`effect-policy/sandbox.md`），要拦的写入和命令在**第 10 段**才存在。现在做等于造一个没有输入也没有拦截对象的层。
- 分册第 3 步「没有真正挡住时写不可用」——也不能靠探测机器上有没有 `sandbox-exec` 就报 `present`：**工具存在不等于我们用了它**。报 `present` 会是谎。

所以本刀只做**现在就有真实缺口**的第 2 步。

## 当前问题与证据

`NodeWorkspace.resolvePath` 先 `realpathSync(joined)` 再 `inside(root, canonical)` 校验，返回路径；随后 `read` 用 `readFileSync(target)` **按路径重新解析一次**，`list` / `search` 同理。两次解析之间：

- 最后一段可以被换成指向根外的符号链接——检查时它是普通文件，打开时它是链接。
- 判「是不是目录」用的是 `statSync(target)`，又是一次独立解析。

分册第 2 步明写「路径正规化后再判。符号链接、改名竞赛逃逸失败」。现役挡住了**静态**符号链接（S2 已验），没挡住**解析之后再换**。

## 包含

- 读取改成「打开一次，然后只认这个句柄」：`O_NOFOLLOW` 拒绝最后一段是符号链接，`fstat` 在**同一个句柄**上判类型和大小，正文从句柄读。
- 列举与搜索遍历时对每个候选用 `lstat` 判类型，不跟链接。
- Rust 侧同样用 `O_NOFOLLOW` 打开并从句柄读。
- `sandbox` 能力保持 `absent`，并在合同里写明：**只有真的实现了 OS 级拦截才允许改成 `present`**。

## 不包含

- 档位拦截（只读 / 工作区内可写 / 危险全开）→ 第 6 段定义档位、第 10 段才有写入与命令可拦。
- seatbelt / bwrap 集成。
- 网络那一半（「工作区内可写默认无网」）——通道放行已在网络那一项做完，档位与它的连接归第 6 段。

## 前提

1. **中间目录的换名竞赛没有关掉。** 彻底防住要按路径逐段 `openat(O_NOFOLLOW)`，Node 不暴露 `openat`。本刀关掉的是最后一段被换、以及「校验一次又按路径打开一次」这两个口子；中间目录在 `realpath` 与 `open` 之间被换掉仍有窗口。**这正是分册说「软规则不是隔离证据、要真 OS 隔离」的地方**，随 seatbelt / bwrap 一起做。
2. **档位拦截未做**，见上。**第 10 段有写入与命令时这一项退回 `[~]` 复验。**

## 行为

- **正常**：根内普通文件照常读到，内容与之前一致。
- **失败**：最后一段是符号链接 → `ROOT_PATH_DENIED`（不跟过去）；不是普通文件 → `WORKSPACE_READ_FAILED`；根外 → `ROOT_PATH_DENIED`。
- **恢复**：与既有读取语义一致。

## 允许修改路径

`packages/sdk/src/host/`、`packages/sdk/test/`、`crates/prologue-host-tauri/`、`docs/slices/`。

## 验证

```bash
pnpm exec tsc -p tsconfig.typecheck.json --noEmit && pnpm exec vitest run packages/sdk/test && cd crates && cargo check
```

真实证据（真实磁盘）：把一个已经读过的普通文件换成指向 `/etc/passwd` 的符号链接，再读同一条相对路径必须失败而不是读到系统文件；根内目录不能当文件读；既有的越根与静态符号链接拒绝不回退。

## 完成情况

已跑：`tsc`（0 error）、`vitest run packages/sdk/test`（97 passed）、`cargo check`（通过）。

真实证据（`host-sandbox.live.test.ts`，真实磁盘 + 真实符号链接）：

- **「校验之后再换」被挡住了。** 先正常读到 `notes.md` 的真内容，然后把它换成指向 `/etc/passwd` 的符号链接，同一条相对路径再读得到 `ROOT_PATH_DENIED`，读不到系统文件。这一条在改之前是会读到 `/etc/passwd` 的。
- 能力表把 `sandbox` 报成 `absent`，`require: ["sandbox"]` 直接创建失败——不是先建出 Runtime 再发现没有。
- 根内目录不能当文件读；指向根外的静态符号链接照旧拒绝；根内正常读取和列举不受影响。

两侧都改成「打开一次，之后只认句柄」：`O_NOFOLLOW` + 在同一句柄上 `fstat` 判类型和大小 + 从句柄读正文。列举时用 `lstat`，链接本身是什么就报什么。

**没做的部分写在前提里**：中间目录的换名竞赛需要逐段 `openat`，档位拦截需要第 6 段的档位和第 10 段的写入命令。这一项因此留在 `[~]`。
