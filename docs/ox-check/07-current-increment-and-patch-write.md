# G：当前增量集成度与 Patch 写入链复验

日期：2026-08-23
当前 HEAD：`9919fef4`
对比基线：`8324cd10`（2026-08-22 ox-check 初版）

## 结论

这 105 个 commit 延续了“局部函数和局部测试清楚、生产组装很弱”的模式。增量中没有发现已接入生产的新插件链路；大部分新增代码仍是无产品消费者的信封校验器或只由 `#[path]` 测试编译的 Rust 模块。

最重要的新问题是 `patch_swap`：它当前明确未注册到 Host，因此不是可利用的线上漏洞；但它的路径式原子替换仍有 policy-check 后的 TOCTOU 窗口，不能按现状接入 HostState/Tauri command。

## 1. 增量画像

`8324cd10..9919fef4`：

- 105 commits，388 files changed，+65,581 / -168。
- SDK production +11,114 行，SDK tests +25,970 行。
- Rust production +3,451 行，Rust tests +11,808 行。
- 新增 62 个 TypeScript 导出函数；逐函数扫描 `packages/sdk/src` 的真实引用后，48/62 没有生产消费者。
- 新增 16 个 `crates/prologue-host-tauri/src/*.rs`，16/16 都没有在 `src/lib.rs` 声明；focused tests 通过 `#[path]` 自建模块图。

这不表示这些函数本身错误，而表示当前验收证据只证明“叶子切片可独立运行”，不能证明它已经进入 SDK/Host 调用链。

## 2. F-22：`patch_swap` 的路径竞态与持久化缺口（P1，接入阻塞）

### 实际调用链

```text
apply_held_text_atomically
→ preflight_held_capture_then_stage
→ proposal.stored_text
→ assert_path（两次 no-follow walk）
→ GuardedPath.host_path: PathBuf
→ OpenOptions::create_new(temp path)
→ file.sync_all()
→ fs::rename(temp path, target path)
→ written receipt
```

### 问题

`assert_path` 的第二次 walk 只能证明检查瞬间的物理事实；`GuardedPath` 随后只携带 `PathBuf`。`patch_swap.rs:128-140` 又按字符串路径打开 tempfile 并 rename。检查结束到实际 I/O 之间，攻击者仍可替换目标的祖先目录；最终 open/rename 可能落到检查时未授权的位置，或对错误的目录项执行写入。

这与 ITEM-13 的“policy 后 target rename/symlink swap 必须拒绝、actual I/O=0”不一致。修复方向应是让 guard 返回稳定的目录 handle，并基于该 handle 执行 no-follow create/rename（平台等价于 `openat`/`renameat` 语义）；不能在 rename 前再做一次路径检查来缩小窗口，因为仍然存在同类竞态。

另外，代码只 `sync_all` tempfile，rename 后没有 fsync parent directory。即使 API 返回 `written`，崩溃恢复仍不能证明目录项已落盘；崩溃窗口也可能遗留 `.prologue-held-text-write-*` 文件。若替换既有文件，还要明确 mode/ACL/xattr 是否保留，不能让平台默认行为替代 Contract。

### 当前可达性

文件头明确写明只由 focused tests 的 `#[path]` 编译，未注册到 `HostState` 或 Tauri command；`src/lib.rs` 也没有声明该模块。因此当前不是生产可达漏洞，严重度定义为“P1 接入阻塞”，而不是当前 Blocker。

## 3. F-23：新增实现仍以孤岛切片为主（P2）

本轮的 TypeScript 叶子函数有 48/62 在 production source 中没有消费者；Rust 新模块 16/16 不在 crate 编译图。最近的 patch 内部确实已经形成 `preflight → lock/stage → swap → result` 的测试链，但该链由测试自建，无法被 SDK、Tauri adapter 或 public facade 到达。

风险不只是“暂时没接线”：

- 测试数量和代码行数快速增长，但没有同时压缩到一个可运行主链路，容易产生完成错觉。
- 每个微 WO 冻结自己的源码形状和测试扫描器，后续组装一条边就会破坏旧测试的固定 import/owner 清单；本轮全量 vitest 已再次出现这类失败。
- 真正集成时才会暴露跨模块状态、恢复、错误映射和 Host 注册问题，叶子测试无法提前覆盖。

建议把下一阶段的完成单位改为“最小生产纵切”：一条 public/application 调用必须能走到一个真实 adapter/Host receipt；未接入纵切的叶子函数不再单独计作功能进度。

## 4. F-24：两类扩展 seam 必须物理隔离（P2，潜在边界风险）

当前 `RuntimeAdapter.attach` 会得到完整 `PrologueHost`，包括 authorized root、policy receipt、三个 store、secure content 和 schema。对内置、可信的 composition adapter，这个边界可以成立；对 ITEM-22 package plugin 则明确不成立，因为 Plugin Contract 要求：

- Plugin 没有 execute/storage/network/process/secret API，也没有 Host handle；
- 动态 Tool 只通过可信、窄接口 `ExtensionLoaderPort` 解析 handler；
- 实际执行继续委托 Tool/Skill/MCP/Hook 各域唯一 owner。

因此需要把命名和类型层面钉死：`RuntimeAdapter` 是 internal trusted adapter，不是 Plugin adapter；Plugin composition 只能拿 Plugin-specific narrow ports/handlers，不能接收 `PrologueHost`，也不能把 `RuntimeAdapter` 当作实现捷径。

## 5. 验证结果

| 验证 | 结果 | 说明 |
|---|---|---|
| `node scripts/check-architecture.mjs --verify-only` | 通过 | `ARCHITECTURE_VALID`；但该门不检查未进入 crate/lib 的 Rust 孤岛，也不区分两类扩展 seam |
| ITEM-22 focused vitest | 通过 | 6 files / 60 tests；只覆盖 6 个 Domain validators |
| ITEM-12/13/16 focused vitest | 通过 | 81 files / 982 tests |
| ITEM-13 Rust focused tests | 通过 | 25 tests；只证明当前 path-based 实现符合 frozen source/fixture，未覆盖祖先目录竞态和 crash durability |
| 全量 vitest | 失败 | 834 files passed / 12 failed；9,912 tests passed / 36 failed。失败含已知治理漂移、固定依赖图漂移和负载超时 |
| `node scripts/check-docs.mjs` | 失败 | 778 条 `DOCS_INVALID` |

Grok 4.6 xhigh 的独立只读复核按仓库协议启动，但账号周额度为 0%，未产出 reviewer 结论；以上发现均由主会话回到源码、Contract、调用关系和测试独立核实。
