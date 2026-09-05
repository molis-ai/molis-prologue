# Slice：补丁、检查点与受控命令

> 状态：done
> 完成等级：按三份完成门验收（Rust 侧与完成证据见前提）
> 队列位置：第 10 段 ·「[补丁](../product/requirements/modules/workspace/patch.md)」「[检查点与回滚](../product/requirements/modules/workspace/checkpoint.md)」「[命令与有界脚本](../product/requirements/modules/workspace/command.md)」
> 落点：`workspace/`、`host/`（原生侧写入与进程）

## 用户结果

**主干的用户结果第一次真的成立**：Agent 提出改动，人看见 Diff，批准后**真的改到磁盘**，拿到能指向检查点的回执；拒绝时零写入；准备之后有人手改过同一个文件，应用就冲突而**不覆盖**。批准一条命令跑真实进程，成功和失败都回到同一个回执；退出码只是执行事实，不是「测试通过」的产品结论。`plan` 模式下写文件和命令次数都为零。

## 当前问题与证据

Host 合同里根本没有写入和命令——`workspace.write` / `workspace.command` 一直诚实报 `absent`。上一刀做完的副作用链只能用注入的 `run` 验；`agent/` 的 `ModeLimits` 也还没有任何真实拦截对象。

## 调用链与 owner

```text
runtime.createMutator({ rootRef, mode })
  → resolveModeLimits：模式 ∩ Runtime 姿态 ∩ 根档位 ∩ 装配（只会更窄）
  → preparePatch    读当前内容当基础，算 Diff。**磁盘写入为零**
  → applyPatch      effects.prepare → dispatch
                      → recheck：档位还在、路径还可写
                      → Host.applyPatch：**再核基础内容** → 打检查点 → 原子改名
  → prepareCommand  executable + argv；shell 字符串直接拒
  → runCommand      同一条链；Host 起进程，env 白名单，输出有界，超时可分辨
  → rewind          **回退也是一次受控动作**，同样过门
```

- **`workspace/` 写**提案与档位判定。
- **Host 写**磁盘真值：基础内容复核、检查点、原子改名、进程。
- **过门**归 `effect-policy/`。写入和命令**没有任何绕过它的路径**。

## 包含

- `PatchPlan`：基础内容 + 目标内容 + 行级 Diff + 输入指纹。**准备阶段不写盘。**
- **修订身份**：`readFile` 和 `applyPatch` 两头都给出**那些字节的 SHA-256**（Host 算的，小写十六进制）。读取给「上一版是哪一版」，写入回执给「现在是哪一版」。摘要**算在 UTF-8 解码之前**，所以它认的是盘上的字节；在 JS 里重算会经过一次编解码往返，那就不是同一个断言了。读取和写入回执共用同一个 `hex_digest`——两边算法不一样的话，「还是不是刚才那一份」就没法比。

  **为什么这两个摘要不违反 §6.7。** §6.7 禁的是「用 digest、证据链来证明流程正确」，只允许「产品协议、安全边界或发布产物本身要求内容完整性」时用。这两个都是消费 App 的产品协议要求的：Flyleaf 的 `DESIGN.md` 要求 Files 阅读区**核对搜索时的 SHA-256 指纹**才显示正文，要求 Thread 点名**确切的已保存修订**，并要求挂载的资料在派出前核对——盘上那份变了就挡住派出（有界披露的安全边界）。

  第一版还多加了 `PatchPlan.baseDigest` 和 `ChangeEvidence.digest`，后来**删掉了**：它们的唯一读者是断言它们存在的那条测试，没有任何生产消费者。那正是 §6.1「删掉也不影响当前用户结果，就不要加」和 §6.7 点名的那种「用摘要给流程作证」。
- `applyPatch`：Host 在写之前**重新比对基础内容**，不一致报 `PATCH_BASE_CHANGED` 且磁盘不动。写入用临时文件 + `fsync` + 原子改名。
- **同一工作区写入串行**：按解析后的真实路径排队，两个名字指向同一文件也排成一次一个。
- 检查点：应用前记下原文（`undefined` 表示当时不存在），回执带 `checkpointId`；`rewind` 能还原，**新建的文件回退成删除**。
- `prepareCommand`：拒绝带 `/`、空白和 `;&|><$\`` 的可执行名——**一段 shell 字符串会被拆成「可执行文件」加参数，那正是要挡住的**。
- 命令执行：`shell: false`、env **白名单**（默认只 `PATH`/`HOME`/`LANG`/`TZ`）、输出 64KB 上限并标截断、超时 `SIGKILL` 且 `timedOut` 与退出码分得开。
- 一组危险可执行文件在**所有姿态**下都拒。
- `plan` 模式：`preparePatch` 和 `prepareCommand` 都直接拒——**连提案都不准备**。
- 受保护元数据在可写档位下仍不可写。
- 能力表 `workspace.write` / `workspace.command` 从 `absent` 改成 `present`。

## 不包含

- **完成证据**（`observability/evidence.md`）→ 第 10 段最后一项，单独一刀。
- **有界脚本**（`command.md` 的 `应有`）、写 Git / 发 PR（`以后`）。
- 写前扫密钥（`patch.md` 的 `应有`）。
- 二进制补丁：文本补丁默认不改二进制，现役读取本来就拒二进制。
- 检查点的**跨重启**：检查点在进程内。落盘要接 `host.storage`，见前提。

## 前提

1. **Rust 侧未实现。** Tauri 桥已经有 `workspace_apply_patch` / `workspace_rewind` / `workspace_run_command` 三条调用，但**原生命令还没写**。桌面 Host 的 `workspace.write` / `workspace.command` 仍报 `absent`——诚实的。**做 Rust 侧那一刀时补上。**
2. **检查点不落盘。** `checkpoint.md` 的「按会话把点找回来」要持久化索引，第 13 段。
3. **循环还没接线。** `agent/` 的 `FrozenStart` / `AgentControl` 仍未被 `runReadOnlyAgent` 消费；工具名单的拦截也还没接到 Tool 调用点。**下一刀（第 10 段收口 + 场景验收）接。**

## 验证

已跑：`tsc`（0 error）、`vitest run packages/sdk/test`（310 passed）、`cargo check`（通过）。

真实证据（`workspace-mutate.live.test.ts`，真实磁盘 + 真实进程）17 项：

**补丁 8 项**：准备阶段磁盘不动且 Diff 正确、**批准后真的改到磁盘**且回执带检查点与字节数、**拒绝时磁盘仍是原内容**、**准备后人手改过同一文件则 `PATCH_BASE_CHANGED` 且磁盘上留的是人手那份**、新建深路径文件成功、**按检查点回退真的还原**、同一提案第二次派出报 `EFFECT_ALREADY_DISPATCHED`、**plan 模式下连提案都不准备且磁盘不动**。

**修订 2 项**：读到的摘要**就是那些字节的 SHA-256**（用独立算的值比，不用被测代码验它自己）、回执给的是**写完之后**那一版（`not.toBe(before)`，防的是把 baseText 的摘要当结果发出去）、写完再读一次两边对得上；新建文件时基础内容是空串。

Rust 侧另有一条（`crates/prologue-host-tauri/tests/mutation.rs`，真实磁盘）：`"hello\n"` 的摘要对上一个**写死的公开已知值**，写入回执不等于写前那一版，写完再读和回执对得上。

`tauri-contract.test.ts` 补了**回应那一侧**的对账。请求侧对上了，回应侧照样能在 webview 里炸：JS 解码器硬要 `digest`（缺了就 `HOST_RESPONSE_INVALID`），而 Rust 结构体可能没有它——`cargo build` 和 `tsc` 都看不见这条缝，两边是分开编译的。现在把 Rust 结构体的字段和解码器硬要的键逐个比。**这条测试自己也验过**：把 Rust 那边的 `digest` 改名成 `content_hash`，它报「readFileResult 要 digest，但 WorkspaceFile 没有这个字段」。

**命令 7 项**：`echo hello prologue` 真跑起来且输出回到回执、`false` 的非零退出是执行事实不是异常、**三种 shell 字符串全拒**、`rm -rf /` 在可写档位下仍拒、**env 白名单之外的探针变量不出现在 `env` 输出里**、`sleep 5` 在 150ms 超时且 `timedOut` 与退出码分得开、plan 模式下命令次数为零。

### 顺带修掉的两个真实 bug

写路径解析只核了**直接父目录**：新建 `src/new.ts` 时 `src/` 还不存在，`realpathSync` 抛裸 `ENOENT` 出去；命令的 `cwd: "."` 解析到根本身时，`resolve(root, "..")` 是根的父目录，被判成越根。改成**向上找到最近的已存在祖先再核**。同一个 bug 在**读路径**的「找不到」分支里也有——深路径的父目录不存在时同样抛裸 ENOENT，一并修。
