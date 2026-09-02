# Slice：授权根的域主人与受保护元数据

> 状态：done
> 完成等级：按完成门验收（桌面 smoke 未跑）
> 队列位置：第 8 段 ·「[授权根与读取](../product/requirements/modules/workspace/root.md)」
> 落点：`workspace/`（**第五个从 README 长成实现的模块**）

## 用户结果

用户可以点名多棵目录，**每一份各自成立**：额外目录不并进原根，档位也绑在各自那一份上。换工作目录只在根内换，不扩大授权范围，而且换了什么可审计。受保护的元数据（`.git`、`node_modules`、`.prologue`）碰不到——而且**拒绝的理由是诚实的**。

## 当前问题与证据

1. **落点不对。** 队列写着「授权根与读取 → `workspace/`」，但 `workspace/` 只有 README；`runtime.workspace.authorize` 直接挂在 `composition/` 上转发给 Host。域主人不存在，所以分册第 4–6 步没有地方落。
2. **档位没有绑根。** `root.md` 第 4 步：「工作区内可写绑在当前这一份根上，根换了旧档位作废」。现役没有档位概念。
3. **额外目录没有各自授权。** 第 5 步：「可另授，各自授权、各自档位，不并进原根」。
4. **工作目录变更不存在。** 第 6 步：「可审计，不默认扩大授权根」。
5. **拒绝理由在说谎。** Host 对 `.git` / `node_modules` 完全拒读，却报 `ROOT_PATH_DENIED` +「Path is outside the authorized root」——**那条路径明明在根里**。给消费方的错误必须诚实，这和审计那一刀的清洁判据是同一件事。

## 调用链与 owner

```text
runtime.workspace                        → 要 workspace.read 能力 + 装了 workspace 模块
  .authorize({ path, posture? })         → Host 签发不透明引用；档位冻在这一份根上
  .roots() / .get(ref)                   → 本进程内已授权的
  .changeWorkingDirectory(ref, path)     → 只在根内换；返回可审计的 from/to
  .reader(ref)                           → list / search / read，相对当前工作目录
  .canWrite(ref, path)                   → 档位 + 受保护元数据两道
```

- **`workspace/` 写**根引用的域事实：档位、工作目录、可写判定。
- **Host 写**路径解析与逃逸拦截的真值。域侧不自行判权限。
- 补丁、检查点、命令归同模块的另三份分册（第 10 段）。

## 包含

- `createWorkspace`：`authorize` / `roots` / `get` / `changeWorkingDirectory` / `reader` / `canWrite`。
- **档位绑根**：`authorize({ posture })` 显式给，不给就继承 Runtime 的。两份根可以一份可写一份只读。
- **额外目录各自成立**：各自引用、各自档位；一份根里读不到另一份的文件。
- **工作目录变更**：只接受根内相对路径，`..` 和绝对路径都拒；返回 `{ from, to }` 供审计；读取相对新目录起算。
- **受保护元数据**：`canWrite` 一律 `false`，哪怕档位是可写甚至危险全开。
- **诚实的拒绝理由**：新增 `ROOT_PATH_PROTECTED`，两侧（JS `workspace-path.ts` 与 Rust `workspace.rs`）同改。
- 回执里给显示名，不给绝对路径。
- 入口挂上两道闸：Host 的 `workspace.read` 能力 + 预设装了 `workspace` 模块。

## 不包含

- **Git 只读探测**、语言服务接口、隔离副本（分册第 7 步全是 `应有` / `以后`）。
- 补丁、检查点、命令 → 第 10 段。
- 忽略规则（由 `context/` 拥有）→ 本段其余六项。

## 前提

**桌面 smoke 未跑。** Rust 侧同改了受保护段的诚实理由，但桌面路径没跑过。

## 行为

- **正常**：多根各自读写判定独立；换目录后相对路径从新目录起算。
- **失败**：越根 / 符号链接逃逸 → `ROOT_PATH_DENIED`（Host 挡）；受保护元数据 → `ROOT_PATH_PROTECTED`；未授权的引用 → `ROOT_NOT_FOUND`；没装 workspace 模块 → `RUNTIME_MODULE_UNAVAILABLE`。
- **恢复**：进程退出授权失效——`roots()` 是进程内的，重启必须重新点。

## 验证

已跑：`tsc`（0 error）、`vitest run packages/sdk/test`（246 passed）、`cargo check`（通过）。

真实证据（`workspace-root.live.test.ts`，真实两棵目录 + 真实 `.git`）：

- **额外目录不并进原根**：两个引用不同，第一份根里读第二份的文件得到 `ROOT_NOT_FOUND`，各自读自己的正常。
- **档位绑各自那一份根**：一份 `workspace-write` 可写、一份显式 `read-only` 不可写，互不影响。
- **受保护元数据在可写档位下仍不可写**（逐项验完 `READ_ONLY_METADATA`），且读它得到 `ROOT_PATH_PROTECTED`，错误里**不含「outside」**——理由诚实。
- **换工作目录不扩权**：`.` → `src` 可审计，之后 `one.ts` 读得到；`../..` 和 `/etc` 都被拒。
- 回执里不含绝对路径。
- 没装 workspace 的预设下整个入口报 `RUNTIME_MODULE_UNAVAILABLE`；没授权过的引用报 `ROOT_NOT_FOUND` 而不是崩。

### 顺带

`host-sandbox.live.test.ts` 里四条因为默认预设是 `model-only` 而变红——预设闸又抓了一次，已补 `preset: "local-agent"`。
