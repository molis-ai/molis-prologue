# 会话检索：点名直读、流式片段合并与扫描覆盖

状态：2026-11-14，已实现并验证。消费方是 Molis Work 记忆方案的按需查原文（`specs/prologue-memory-strategy/spec.md` §15 P2-03，第 62 批「请 Prologue 补的清单」第 3 项）。这一项是 [会话检索](../product/requirements/kernel/session/search.md) 分册的补强，原分册已 `[x]`；用户 2026-11-14 明确要求先做，所以不按队列顺序等。

## 为什么现在做

Molis 要让助理、Coding 和后台整理按需查以前会话的原话，并且要能说清「搜了多少、哪里没搜到」。现役实现有三处会让结果看起来完整、其实不完整：

1. 点名会话仍先翻本应用全部会话再过滤，翻到 `SESSION_SEARCH_MAX_SESSIONS` 就停；排在后面的点名会话被静默跳过，`truncated` 只管命中数，结果就是「没命中」。
2. `text-delta`／`reasoning-delta` 逐片匹配。模型的一句话常被切成几片，跨片的那句话永远搜不到。
3. 只报命中上限截断，不报扫了几条会话、是不是因为会话数上限停的。

## 合同

主人：Session（只读；不改事件账，不把命中塞回上下文）。调用链：`runtime.sessions.search` → `session/core/search.ts` → `ScopedStorage`（本应用存储）→ Host storage。

- **点名直读。** 给了 `sessions` 就按 id 逐条 `get`，去重，不再 `list` 会话表；不存在、已墓碑或已清除的跳过。点名超过 `SESSION_SEARCH_MAX_SESSIONS` 条直接 `SESSION_SEARCH_QUERY_INVALID`，不悄悄只翻前面那些。
- **流式片段合并。** 同一类（正文 / 推理）的连续流式片段合成一段再匹配；中间夹了别的事件（工具调用、用量、换角色）就断开，不把两次回答拼成一句。命中的 `seq` 是开头所在事件，新加的 `endSeq` 是结尾所在事件，不跨片时两者相等。摘录仍从原文切。每段只报第一处命中（原来每条事件报第一处）。
- **扫描覆盖。** 报告新增 `scannedSessions`（完整扫过的会话数；有账读不出来的那条不算）和 `truncatedBy: "hits" | "sessions"`（没截断时不出现）。不点名时会话多过上限，扫完前 `SESSION_SEARCH_MAX_SESSIONS` 条后 `truncated: true, truncatedBy: "sessions"`。

不变：只收纯文本、不建索引、取消干净、归档照搜、已清除搜不到、读不出来列进 `unreadable`、按时间仍不能筛。

按 §3.7：上限是笼子（一次查询的读盘量），不可配；Host storage 可换；App 决定点名哪些会话和怎么展示；人在 App 里搜。

## 公开面变化

`SessionSearchHit.endSeq`、`SessionSearchReport.scannedSessions`、`SessionSearchReport.truncatedBy`，均为新增输出字段；`SessionSearchQuery.sessions` 语义从「过滤」改为「直读」，结果对点名范围不变，只是不再被上限静默截断。

## 验证

- `packages/sdk/test/session-search.live.test.ts`：原 14 条照过；新增跨三片的一句话命中且 `seq`/`endSeq` 指回首尾两片、点名时 `list` 会话表零次且重复点名只扫一次、501 条会话时报 `truncatedBy: "sessions"` 且 `scannedSessions === 500` 而点名第 501 条照样扫到、点名超上限报错；原有用例补了 `endSeq === seq`、`truncatedBy: "hits"`、`scannedSessions` 的断言。
- 公开 API 快照随本次更新。
