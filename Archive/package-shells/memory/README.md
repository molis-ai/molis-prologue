# memory

长期记忆：一条条有主人、有作用域的笔记。默认不会在对话里悄悄写进去。召回是查询，不是把整本日记塞进 prompt。

旧代码实际在做这些事：

- **一条记忆。** snapshot 带 scope（owner / app / 某个 character / 某个 session）、状态（active / tombstoned / purge_pending / purged）、内容、标签、时间、和产物的关系。persist 按 owner CAS 写入；删除同样比版本。
- **先候选，再收下。** candidate 是 prepared / accepted / rejected / expired。Agent 想记一件事，先立候选，人接受了才变成正式条目。
- **怎么找。** query-strategy：keyword / full_text / vector / auto，带 query-limit。检索实现可以换，写入仍只有这一处 owner。
- **导出要脱敏。** export 可选带不带正文；redaction-profile 是 standard 或 private。删一个 scope 要写原因，不是静默清空。

## 现役怎么拆

- `core/`：条目、作用域、候选、召回和删除规则。
- `api/`：写入、查询、导出记忆的入口。
- `plugin/`：全文/向量检索可挂，写入仍只有这一处 owner。

现役尚未实现。不从 Archive 迁回源码。
