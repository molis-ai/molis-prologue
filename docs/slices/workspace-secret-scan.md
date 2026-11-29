# 写前扫密钥：把 Key 写进仓库的那一笔，在提案之前就停

> 状态：done（2026-09-30）。队列项：[补丁](../product/requirements/modules/workspace/patch.md)（第 10 段）的一档由「应有」升为「必须」；来源是 2026-09-30 对照别家 harness 的第 2 项。

## 完成后能做什么

模型（或 App 自己）要往授权根里写一份内容，其中**新加的行**里带着一把看得出形状的密钥——AWS 访问键、GitHub / Slack / OpenAI 一类的令牌、PEM 私钥块——这一笔在**准备提案那一步**就失败：没有 Diff 预览、没有待审资源、磁盘一个字节不动，错误说得出是哪条路径、哪一类、第几行，**不回显那一段**。App 可以再加自己的模式（比如公司内部的令牌前缀），加不掉内置那几条。

## 当前问题与证据

- [patch.md](../product/requirements/modules/workspace/patch.md) 一直把这条标为应有；[bus.md](../product/requirements/modules/hooks/bus.md) 开头举的例子就是它，但没有任何一层真的扫。
- Claude Code、Codex 都在写入前拦密钥形状。placement 复查时把它留在了 `workspace/patch`，理由是「安全关切，对所有场景成立」。
- 路径那一侧已经有硬敏感名单（真实 `.env`、私钥、`id_rsa`……配不掉），内容这一侧没有对应物：把 `AKIA…` 写进 `config.ts` 照样过。

## 调用链与写主人

```text
模型 write / edit 工具 或 App createMutator().preparePatch
    → workspace/core preparePatch：读基础 → 算出新加的行 → 扫密钥 → 组提案
    → （扫中）WORKSPACE_SECRET_DETECTED，零提案、零资源、零写入
    → （没扫中）照旧：预览 → 过门 → Host 复核 → 应用 → 回执
```

- 判据与内置名单归工作区（`workspace/core/secrets.ts`）；`preparePatch` 是唯一调用点，App 直接造的 mutator 和模型那条路走的是同一处。
- 额外模式归 Runtime 配置（`config.workspace.secretPatterns`），装配根在建 Runtime 时用 [`assertPatternIsSafe`](../../packages/sdk/src/workspace/core/root.ts) 逐条核过再交给工作区：不合法或会灾难性回溯的模式让 `createRuntime` 失败，不留到写盘那一刻。
- 拦截留审计：这一笔以工具失败进事件账（`tool-failed`，带稳定码和安全消息），不新开一本账。

## 四层

- **硬边界：** 内置名单配不掉、关不掉；扫中就是失败，不是「警告后照写」；错误里永远不带匹配到的那段字。
- **可替换：** 无。扫的是内容不是协议，第二家 App 要换的是名单不是逻辑。
- **App 可配：** `config.workspace.secretPatterns`——只能加，不能减。
- **用户可调：** 无。人在界面上不该有一个「这次允许写密钥」的按钮；真要放进仓库的东西，走密钥库。

## 只扫新加的行

扫整份 `nextText` 会让一份本来就带着占位密钥的文件改不了任何一行。判据是「**这一笔把什么写进去了**」：基础里没有、目标里有的那些行。一行原封不动留着的旧密钥不是这一笔的事；把它改成另一把才是。

## 内置名单（高精度形状，不做泛匹配）

PEM 私钥块头、AWS 访问键 `AKIA…`、GitHub `ghp_/gho_/ghu_/ghs_/ghr_` 与 `github_pat_`、Slack `xox[abprs]-`、带厂商前缀的 OpenAI / Anthropic 钥匙（`sk-proj-` / `sk-ant-` / `sk-svcacct-` / `sk-admin-` 与旧版 OpenAI `…T3BlbkFJ…` 形状）、Google `AIza…`、Stripe 生产钥匙 `sk_live/rk_live`。**2026-11-29（`W-06` / `D-31` ②）移除误杀**：泛 `sk-…`（标签、夹具、文档示例）与 Stripe 测试钥匙 `sk_test/rk_test` 不再拦。**不内置** `password = …` 一类的泛匹配：它会把 `password = "changeme"` 和一份文档里的示例都拦下来，误拦一次，模型下一次就学会绕。要泛匹配的 App 自己按项目加。

## 包含

- `workspace/core/secrets.ts`：`HARD_SECRET_PATTERNS`、`createSecretScanner(extra)`、`SecretFinding`。
- `preparePatch` 接扫描；`createWorkspaceMutator` 收可选 `secrets`，不给就用只有内置名单的那一份——**这一条不设防的口子不存在**。
- `config.workspace.secretPatterns`；装配根核模式并造扫描器；错误码 `WORKSPACE_SECRET_DETECTED`。
- 公开导出 `HARD_SECRET_PATTERNS` 与 `SecretFinding`，App 能看见自己装的 Runtime 会拦什么。

## 不包含

- 「警告后照写」档。那是另一种姿态，要接进策略那一侧才说得清谁批的；现在没有消费者要它。
- 扫命令参数、扫交互进程 stdin、扫资源吸入。各有各的门，不在补丁这一册。
- 扫已有内容里的旧密钥、做仓库级扫描。

## 允许修改路径

`packages/sdk/src/workspace/core/secrets.ts`（新）、`workspace/core/mutate.ts`、`workspace/core/index.ts`、`workspace/api/index.ts`、`runtime/core/config.ts`、`kernel/core/error.ts`、`composition/core/runtime.ts`、`src/index.ts`；`packages/sdk/test/workspace-secret-scan.test.ts`、`test/workspace-secret-scan.live.test.ts`；`docs/product/requirements/modules/workspace/patch.md`、`packages/sdk/src/workspace/README.md`、`docs/slices/requirement-order.md`、`docs/slices/README.md`。

## 正常 / 失败 / 取消 / 恢复

- 正常：不带密钥的写照旧；已有的密钥行不动照旧。
- 失败：新加的行扫中 → `WORKSPACE_SECRET_DETECTED`，零提案零写入，消息带路径、种类、行号，不带内容；配置里的模式不合法 → `createRuntime` 失败。
- 取消 / 恢复：不变，扫描发生在准备阶段之前。

## 验证与完成标准

1. `./node_modules/.bin/tsc -p tsconfig.typecheck.json --pretty false`；`./node_modules/.bin/tsc -p packages/sdk/tsconfig.build.json`。
2. `./node_modules/.bin/vitest run packages/sdk/test/workspace-secret-scan.test.ts packages/sdk/test/patch-guards.live.test.ts packages/sdk/test/live-tree.test.ts packages/sdk/test/reachability.test.ts`。
3. 真实 Node Host 证据：`packages/sdk/test/workspace-secret-scan.live.test.ts` 在真实临时目录里：扫中零写入且文件内容不变；不带密钥的写照常落盘；已有密钥行不动的改照常落盘。
4. 关键两处做变异测试：去掉 `preparePatch` 里那一次扫、去掉「只扫新加的行」，对应用例必须变红。
