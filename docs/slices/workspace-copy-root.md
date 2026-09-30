# 隔离副本：第二份授权根即副本，血缘登记、档位只能更窄，回写原根仍走同一条队列

> 状态：done（2026-09-30）。队列项：[授权根与读取](../product/requirements/modules/workspace/root.md)「以后：隔离副本」落地；来源是 2026-09-30 对照别家 harness 的第 15 项。

## 完成后能做什么

App（或官方编码包）用 `git worktree add` / 复制目录做出一份项目副本，`workspace.authorize({ path, copyOf: origin.ref })` 把它登记成**原根的副本**：一份完整的授权根（自己的引用、忽略行、检查点、写队列），只是身上多一条血缘 `copyOf`，`workspace.copiesOf(origin)` 列得出来。副本的档位默认继承原根，**只能更窄**——要一份比原根宽的副本当场失败、零登记。子 Agent 各拿一份副本就能真并行（不同根本来就并行）；写回原根走原根自己的 mutator，同一条按路径的写队列、同一份基础核对：基础变了就 `PATCH_BASE_CHANGED`，不覆盖。

**SDK 不建副本、不跑 git**：怎么做 worktree、怎么合并回去归编码包 / App；这里只登记血缘、守档位、守回写的门。

## 当前问题与证据

- [root.md](../product/requirements/modules/workspace/root.md) 标以后：「隔离副本」。子任务独立目录（2026-09-13）已经能把不同根分给不同孩子，但根之间没有血缘：App 看不出哪几份是同一个项目的副本，也没有「副本不得比原根宽」这条。

## 调用链与写主人

```text
App/编码包 建副本目录 → workspace.authorize({ path, posture?, copyOf }) → Host 签发根 → 域登记（copyOf、档位 ≤ 原根）
子 Agent 派出 workspaces: [副本…] → 各自根上读写（已有）
回写原根 → createMutator({ rootRef: origin }) → preparePatch / applyPatch → 同一队列 → Host 核基础 → PATCH_BASE_CHANGED 不覆盖
```

- 血缘与档位天花板归 `workspace/core/root.ts`；解析与逃逸拦截仍在 Host；冲突检测是已有的 `patchBaseUnchanged`。

## 四层

- **硬边界：** 副本档位不得宽于原根；副本仍是独立根（越根照样失败）；回写不绕队列不绕基础核对；SDK 不建副本。
- **可替换：** 无。
- **App 可配：** 无。
- **用户可调：** 选哪个目录做副本归 App。

## 包含

- `AuthorizedRoot.copyOf`；`authorize` / `adopt` 的 `copyOf`；`Workspace.copiesOf`；错误码 `ROOT_COPY_INVALID`；分册、README、队列、切片索引。

## 不包含

- 建 worktree、合并、删除副本；副本之间自动同步；跨重启的血缘（授权本来就不跨重启）。

## 允许修改路径

`packages/sdk/src/workspace/core/root.ts`、`kernel/core/error.ts`；测试 `packages/sdk/test/workspace-copy-root.test.ts`、`workspace-copy-root.live.test.ts`；文档 `docs/product/requirements/modules/workspace/root.md`、`packages/sdk/src/workspace/README.md`、`docs/slices/{requirement-order,README}.md`。

## 正常 / 失败 / 取消 / 恢复

- 正常：两份副本各写同一相对路径互不影响、原根不动；回写原根先读后写成功；基础变了 `PATCH_BASE_CHANGED`。
- 失败：`copyOf` 指向不存在的根、副本要比原根宽 → `ROOT_COPY_INVALID`，零登记。
- 取消 / 恢复：不变。

## 验证与完成标准

1. `tsc` 两份；`vitest run packages/sdk/test/workspace-copy-root.test.ts packages/sdk/test/workspace-copy-root.live.test.ts packages/sdk/test/workspace-root.live.test.ts packages/sdk/test/subagent-workspaces.test.ts`。
2. 真实 Node Host：真目录复制两份、并行各写、原根不动；回写时基础变了不覆盖。
3. 变异：去掉档位天花板、去掉血缘登记，对应用例变红。

## 落地记录

- 代码：`AuthorizedRoot.copyOf`；`authorize` / `adopt` 收 `copyOf`，在 Host 签发之前核血缘与档位天花板（`resolveCopy`）；`copiesOf`；错误码 `ROOT_COPY_INVALID`。回写原根的队列与基础核对是已有的（`PATCH_BASE_CHANGED`），本刀只用证据钉住。
- 证据：`workspace-copy-root.test.ts` 3 条（血缘与继承档位、可窄不可宽且宽了零登记、原根不存在零登记）；`workspace-copy-root.live.test.ts` 1 条真实 Node Host（真目录复制两份、并行各写互不影响且原根不动、回写时基础变了 `PATCH_BASE_CHANGED` 不覆盖、重新准备后写回成功）。两处变异各自敏感：去掉档位天花板 1 红、不登记血缘 2 红。
- 说明：内存 Host 给每次授权同一个根 id，单元测试里副本经 `adopt` 用另一份授权登记；真实目录的独立性在 live 里核。
- 未跑：官方编码包的 `git worktree` 路径（包在别的仓库）。
