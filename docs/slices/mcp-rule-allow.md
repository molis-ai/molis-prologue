# MCP 工具按规则放行：名单内自动跑，名单外仍问人

> 状态：done（2026-09-30）。队列项：[MCP 调用](../product/requirements/modules/mcp/invoke.md)（第 14 段）的「白名单自动、其余询问」由应有落地；来源是 2026-09-30 对照别家 harness 的第 8 项。

## 完成后能做什么

App 用**已有的策略规则**给 MCP 工具放行：按连接写 `namePrefix: "mcp:<连接名>/"`，或按工具写精确名 `mcp:<连接名>/<工具>`；`allow` 的自动跑、`deny` 的一笔不发、没写到的照旧问人。拒绝压过放行、精确压不过拒绝，和别的工具规则同一条优先级链。**不另做一套审批**：Claude Code、Cline、Codex 的「按工具自动批准」在这里就是一条规则。

## 当前问题与证据

- [invoke.md](../product/requirements/modules/mcp/invoke.md) 标应有：「已放行的 MCP 工具可以自动跑，名单外仍要问人——复用权限模式，不是再做一套审批。」
- 机制其实已经在：2026-09-12 为 Flyleaf 补的 `namePrefix`（[tool-policy-prefix.md](./tool-policy-prefix.md)）让规则能挑到 `mcp:` 这一整段命名空间，MCP 工具的规范名又天然带连接名（`mcp:<连接>/<工具>`）。那一刀验的是**前缀问**；「前缀放行、精确拒绝、名单外仍问」三件事没有一份公开入口上的真实 Host 证据，分册也还标着应有。

## 调用链与写主人

```text
App → createRuntime({ rules: [{ effect: "allow", match: { what: "tool", namePrefix: "mcp:wire/" } }] })
    → Agent 调 mcp:wire/<tool> → Tool 经纪人送进副作用链 → 规则求值（deny › ask › allow，地板不可配）
    → allow：直接派出到 MCP 连接；deny：零派出；无规则：awaiting-approval，人答之前零派出
```

- 规则语义归副作用与策略（`effect-policy/core/rules.ts`），本刀**不改**。
- MCP 只是目录里的工具来源，走同一本目录、同一道门；本刀不碰 `mcp/`。

## 四层

- **硬边界：** 硬拒绝地板不可配；`deny` 压过 `allow`；无规则默认问。
- **可替换：** 无。
- **App 可配：** 规则本身（哪条连接、哪个工具、allow / ask / deny）。
- **用户可调：** 人在界面上勾选「这个工具以后自动」归 App，SDK 收到的是一条规则。

## 包含

- 真实 Node Host + 真实 stdio MCP 服务的公开入口证据：按连接前缀放行零询问且服务收到调用；精确拒绝零调用；放行另一条连接并用 `mcp:` 前缀 ask 兜底时本连接问人且答之前零调用；**一条规则都不写时默认拒绝**（策略那一册「默认拒绝」的立场，要问人得写 ask）。
- 分册把应有改成必须并记证据；队列条目更新。

## 不包含

- 新的规则形状、新的审批档。
- 「以后都准」这类有寿命的批准（那是策略那一册的应有）。

## 允许修改路径

`packages/sdk/test/mcp-rule-allow.live.test.ts`（新）；`docs/product/requirements/modules/mcp/invoke.md`、`docs/slices/requirement-order.md`、`docs/slices/README.md`。若证据暴露出规则求值或经纪人送门的缺口，再回来加 `effect-policy/core/` 或 `tool/core/invoke.ts` 到这份名单。

## 正常 / 失败 / 取消 / 恢复

- 正常：放行的连接上的工具零询问跑完；服务日志有且只有那一次调用。
- 失败：被精确拒绝的调用以 `EFFECT_NOT_AUTHORIZED` 进账，零派出。
- 取消：等人时取消，零派出。
- 恢复：不变。

## 验证与完成标准

1. `vitest run packages/sdk/test/mcp-rule-allow.live.test.ts packages/sdk/test/tool-policy-prefix.test.ts packages/sdk/test/mcp-model-wire.live.test.ts`。
2. 四条场景各自零意外：放行有调用、拒绝零调用、错连接零调用且问人、无规则问人。
