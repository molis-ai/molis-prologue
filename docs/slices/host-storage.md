# Slice：原子存储的条件提交与加密体

> 状态：done
> 完成等级：按完成门验收（追加与租约延后；桌面 smoke 未跑）
> 队列位置：第 1 段 ·「[原子存储](../product/requirements/modules/host/storage.md)」
> 落点：`host/`（原生侧 `crates/`）

## 用户结果

领域可以按条件提交本机记录：带对版本才写得进去，冲突就失败，不做谁后写谁赢。敏感正文加密存放，加密做不到就失败而不是退成明文。App 拿不到数据库路径，只拿 `kind` + `id`。磁盘满有稳定错误，且已提交的记录不被写坏。

## 当前问题与证据

现役**完全没有落盘**。握手报的能力表里 `storage: "absent"`（这一点是诚实的），但后面所有需要跨重启的功能都压在这一项上：幂等键（第 2 段）、检查点（第 10 段）、AppData（第 12 段）、任务图与长会话（第 13、15 段）。

## 调用链与 owner

```text
领域 → Host.storage.commit({ kind, id, expectedVersion, metadata, secureBody? })
→ 校验 kind/id（拒空字节、分隔符、`..`）
→ 读当前版本
→ 版本不符 → STORAGE_CONFLICT（不覆盖）
→ 有 secureBody 就先加密；加密不可用 → 失败，不落明文
→ 写临时文件 → fsync → 原子改名
→ 回执带新版本
```

- **Host 写**落盘真值、加密和版本。领域只拿 `kind` + `id` + 版本号。
- 记录里**什么算一条业务数据**归各自模块（AppData、检查点、任务图），本块只提供原语。
- 事件账的序号、游标、订阅归 `session/`，不在这里。

## 包含

- `kind` + `id` 寻址；**App 永远拿不到路径**。`kind`/`id` 只允许安全字符集，拒空字节、路径分隔符和 `..`。
- `get` / `list`（稳定分页）/ `commit`（CAS，`expectedVersion: 0` 表示「必须还不存在」）/ `remove`（先墓碑）/ `purge`（物理清除，显式调用）。
- 加密体：`secureBody` 用 AES-256-GCM 加密落盘。密钥由 Host 保管（桌面走钥匙串，Node 走仅本人可读的密钥文件）。**加密不可用就失败，不降级明文。**
- 原子性：临时文件 + `fsync` + 原子改名。写一半不会让已提交记录变坏。
- 磁盘满 / 配额：`STORAGE_QUOTA_EXCEEDED` 稳定错误。
- 批量：要么全成要么全不成。
- 握手能力表里 `storage` 从 `absent` 改成 `present`。

## 不包含

- **追加与租约**（分册状态机第 5 步）→ 见下方前提。
- 数据库引擎。用「目录 + 原子改名」就满足全部完成门；`App 拿不到 SQL` 是「不暴露」，不是「必须用 SQL」。真需要查询能力时再选引擎，不为流程先上 SQLite。
- Windows 路径规则（分册第 7 步明写「以后再加」）。
- AppData 的集合语义、检查点的快照语义 → 各自队列项。

## 前提

1. **追加与租约没有必须档消费者。** 分册第 5 步说它「给 Session 事件账用」，而 Session 持久化在第 13 段；租约的另一个用处是握手的多窗口锁，那是 `应有` 档。现在做就是造无人调用的原语。**第 13 段「导出与导入 / 分支」真的需要事件账落盘时补上，届时这一项退回 `[~]`。**
2. **桌面证据另记（见 `requirement-order` 文末「桌面证据」）。** 凭证的钥匙串往返已补；剩下的是「在真的桌面 App 里跑一遍」。原文： 桌面 Host 的密钥来自钥匙串，与 Node 的密钥文件是两条路径。Rust 侧实现同一合同，但钥匙串那一支要桌面环境才能真验。

## 行为

- **正常**：带对版本提交成功，版本递增；加密体能按 Host 密钥读回；重启后仍读得到。
- **失败**：版本不符 → `STORAGE_CONFLICT`，磁盘上还是旧内容；`kind`/`id` 不合法 → `STORAGE_KEY_INVALID`；加密不可用 → `STORAGE_ENCRYPTION_UNAVAILABLE`（**不写明文**）；磁盘满 → `STORAGE_QUOTA_EXCEEDED`。
- **取消**：批量中途失败则整批不生效。
- **恢复**：写入结果不确定时报 `STORAGE_RECONCILE_REQUIRED`，不自动重写。

## 允许修改路径

`packages/sdk/src/{kernel,host,composition,testing}/`、`packages/sdk/test/`、`crates/prologue-host-contract/`、`crates/prologue-host-tauri/`、`docs/slices/`。

## 事后：桌面上寻址片段的字符集曾经和 JS 不一致

`kind` 与 `id` 的安全片段规则**两边各写了一份**：JS 在 `host/core/storage-contract.ts`
（`SAFE_SEGMENT`），Rust 在 `storage.rs`（`safe_segment`）。两份的标点集合曾经不一样——
**JS 收 `~`，Rust 不收**。

`~` 不是可选的：它是保留的应用身份分隔符，`runtime/core/scope.ts` 会把每一个 kind 拼成
`<appId>~<kind>` 再交给 Host。所以在桌面上**每一次存储调用都被判成非法片段**，Runtime
起不来，窗口只剩一屏「RUNTIME DID NOT START」。

**当时所有信号都是绿的**：`cargo build` 通过（两份代码分开编译）、`tsc` 通过、613 条 JS 测试
通过（JS 那侧跑的是 Node Host，用的是 JS 那份规则）、Rust 的 storage 测试通过（它们用的
kind 里没有 `~`）。这类分岔只有在**真实 webview 进程**里点开应用才会暴露。

修法和防线：
- Rust 的字符集补上 `~`，并在注释里写明它必须和 JS 那份一模一样、以及为什么。
- Rust 加一条 `accepts_the_owner_scoped_kind_that_the_runtime_composes`：真实形状
  `flyleaf.desktop~session` 存得进、读得回；`~leading` 仍然拒（首字符必须是字母或数字）。
- `tauri-contract.test.ts` 加一条**机械对账**：把两边的标点集合解析出来直接比。
  这条自己也验过——把 Rust 那边的 `~` 去掉，它就报不一致。

这是第三次 JS↔Rust 分岔（前两次：12 条命令没在 `build.rs` 里登记、回应字段解码器硬要而
Rust 没有）。三次都是「两边分开编译，谁也看不见谁」，所以防线一律做成机械对账，不靠人记得。

## 验证

```bash
pnpm exec tsc -p tsconfig.typecheck.json --noEmit && pnpm exec vitest run packages/sdk/test && cd crates && cargo check
```

真实证据（Node Host，真实磁盘）：真的写到临时目录并读回；**换一个 Host 实例指向同一目录仍能读到**（跨重启）；加密体在磁盘上是密文而非明文；带错版本提交失败且磁盘内容没变；`kind`/`id` 带空字节或 `..` 被拒；App 拿到的回执里没有任何路径。

## 完成情况

已跑：`tsc`（0 error）、`vitest run packages/sdk/test`（92 passed）、`cargo check`（通过，无警告）。

真实证据（`host-storage.live.test.ts`，真实磁盘 + 真实 AES-256-GCM + 真实跨实例）：

- **加密体在磁盘上是密文。** 把整棵存储目录的字节拼起来搜那串明文——搜不到；用 Host 密钥读回来一模一样。
- **跨重启成立。** 换一个 `createNodeHost` 实例指向同一目录（等价于新进程，不共享任何内存状态），记录、版本和**加密体**都还能读回。
- **冲突不覆盖。** 带错版本提交失败，磁盘上仍是旧内容，且不留临时文件。
- **被改过的密文不认证。** 直接在磁盘上翻转密文一个字节，读回来报 `STORAGE_ENCRYPTION_UNAVAILABLE`，不返回半截数据。
- **回执里没有任何路径。** 序列化后既不含存储根，也不含任何 `/`。
- **寻址片段不是路径。** `..`、`a/b`、带空字节的 id 全被拒，且磁盘上连 `records` 目录都没建出来。

状态机单测 18 项（`host-storage.test.ts`）：片段校验 8 种拒绝、`expectedVersion: 0` 表示必须不存在、两个写者只有带对版本的成功、批量要么全成要么全不成、先墓碑后清除且没墓碑不许清除、分页按 id 稳定且游标能续读。

Rust 侧实现同一套语义（`crates/prologue-host-tauri/src/storage.rs`，钥匙串密钥 + AES-256-GCM + 临时文件原子改名），**桌面 smoke 未跑**——钥匙串那一支要桌面环境才能真验。

### 顺带

握手能力表里 `storage` 从 `absent` 改成 `present`（两侧都改）。既有那条断言 `storage: "absent"` 的 live 测试因此变红——正说明能力表是跟着实现走的，不是写死的；已改成断言「有的报 present、没有的报 absent」。

`TauriStorage.commitBatch` 在原生侧还没有批量命令时**明确不支持多条**，而不是逐条提交假装原子。
