# App 自有条目：随会话落盘、分叉、导出，永远不进模型

> 状态：done（2026-09-30）。队列项：[标签与隐私](../product/requirements/kernel/session/metadata.md)（第 13 段）补一档；来源是 2026-09-30 对照别家 harness 的第 3 项。

## 完成后能做什么

消费 App 可以往一条会话上记自己的事实——「这一轮的结果用户什么时候看到的」「这条 Run 在界面上折叠了」「这次回答被点了赞」——按键分类、可指向某一次 Run，随会话落盘、跨重启还在、分叉时按继承规则带走、导出时脱敏带走、清除时一起作废。**模型永远看不见它们**：不进上下文、不进压缩、不进检索。

## 当前问题与证据

- 事件账是 Session 单写，App 的状态只能去 app-data；一条「关于某次 Run」的事实在 app-data 里和会话是两本账，重启、分叉、导出各走各的。
- 真实消费者已经绕路：队列 2026-09-20 那笔记着 Molis「已在其原 Host 索引保存新轮次的显示观察时间」，因为「SDK 事件时间合同未改」。
- Pi 的 `appendEntry` 是同一件事的参照：扩展往会话里追加不进模型上下文的条目，随分支走。

## 为什么不塞进 Run 的账

Run 的账**到终态就关了**（`persistRunProgress` 只在未结束时可写），而 App 记的事多半发生在终态之后（人看到结果那一刻）。往关了的账里补一条，等于让「已结束的 Run 被迟到事件改写」——那一册明说不许。回退那一册也早给了先例：「回退不是一次 Run，塞进某本账里会让那一轮多出一条从没发生过的事」，所以回退记在会话上。条目同理：**记在会话上，指向 Run**。

## 调用链与写主人

```text
App → session.appendEntry({ key, data, about? })
    → session/core：校验（键、体积、条数、指向的 Run 是这条会话的）→ 追加进会话的条目记录（加密体）
    → 回执 { seq, atMs, key, data, about }
App → session.entries({ key?, run? })
```

- 条目记录归 Session（单写），落在自己的 `session-entries` 记录里，**正文进加密体**，和 Run 的账同一条规矩；明文元数据只有身份与条数。
- 上限归 Runtime 配置（`config.session.maxEntries` / `maxEntryBytes`，默认值按惯例落在 `runtime/core/config.ts`），装配根经 `SessionDeps.entryLimits` 发下来。
- 分叉：`all` 全带；`anchored` 只带指向已继承 Run 的那些；`none` 一条不带。
- 导出：条目进包，字符串一律过同一份脱敏；导入还原。旧包没有 `entries` 照常读。
- 回退：不动条目（事件账不删，回退删的是视野）。清除：条目记录随会话一起墓碑并物理清除。

## 四层

- **硬边界：** 模型写不了、看不见（没有工具、不进任何投影）；体积和条数有界；导出必脱敏；指向的 Run 必须是这条会话的。
- **可替换：** 无。
- **App 可配：** 两个上限。
- **用户可调：** 无——这是 App 的数据，不是人的设置。

## 包含

- `session/core/entries.ts`：类型、校验、上限默认、脱敏。
- `session/core/records.ts`：`ENTRIES_KIND` 与读写。
- `Session` 接口：`appendEntry`、`entries`、`adoptEntries`（分叉与导入用，和 `adoptRun` 同类）。
- 分叉继承规则、导出 / 导入、清除。
- `config.session.maxEntries` / `maxEntryBytes`。

## 不包含

- 改或删某一条（只增；要撤销就再记一条）。
- 按条目检索会话（会话检索那一册搜的是对话）。
- 条目进模型上下文的任何形式，包括「作为资料」。
- 跨会话投递条目。

## 允许修改路径

`packages/sdk/src/session/core/entries.ts`（新）、`session/core/records.ts`、`session/core/session.ts`、`session/core/export.ts`、`session/core/index.ts`、`session/api/index.ts`、`runtime/core/config.ts`、`composition/core/runtime.ts`、`src/index.ts`；`packages/sdk/test/session-app-entries.test.ts`、`test/session-app-entries.live.test.ts`；`docs/product/requirements/kernel/session/metadata.md`、`export.md`、`fork.md`、`docs/slices/requirement-order.md`、`docs/slices/README.md`。

## 正常 / 失败 / 取消 / 恢复

- 正常：记一条、列得出来、重启后还在、分叉按规则带走、导出脱敏后还原得回来。
- 失败：键非法、体积超限、条数超限、指向的 Run 不是这条会话的 → `SESSION_ENTRY_INVALID`，零写入；会话已清除 → `SESSION_NOT_ACTIVE`。
- 取消：无。
- 恢复：记录按 CAS 提交，崩在中间要么有这一条要么没有，不出现半条。

## 验证与完成标准

1. `tsc` 两份；结构测试。
2. `vitest run packages/sdk/test/session-app-entries.test.ts packages/sdk/test/session-app-entries.live.test.ts packages/sdk/test/session-metadata.live.test.ts packages/sdk/test/session-rewind.live.test.ts packages/sdk/test/session-fork*.test.ts`。
3. 真实 Node Host 证据：记一条 → 关 Runtime → 换 Runtime 重开 → 条目还在；导出包里字符串已脱敏且导入还原；清除后读不到。
4. 模型看不见：一次 Agent 运行的实际请求体里没有条目内容（内存 Host 探针）。
5. 变异测试：去掉分叉里的条目复制、去掉导出脱敏，对应用例变红。
