# official-defaults（R4-19：`D-46` 默认件包部分）

合同条目见 [slimming-batch-113.md](../slimming-batch-113.md)。循环默认、截图缩图、`guardrailOnError` 不在这一刀。

## A. 必须改

（无。只新增可选导出；现有导出、类型、默认值、错误码、事件都没变。不装这些默认件，行为一字不变。）

## B. 行为变了

（无。没有任何默认件会被自动装上：`context-compaction`、`document-parser`、`guardrail` 三槽没挂时照旧 `unavailable`、调用次数为零。）

## C. 新增

都从 `@prologue/sdk` 导出，App 显式装才有。

1. **同模型压缩器** `createSameModelCompactor(input: SameModelCompactorInput): ContextCompactor`
   - `input.sessions: () => CompactionModelSessions`：一般写 `() => runtime.sessions`。给函数不给对象，是因为装进 `slots["context-compaction"].impl` 时 Runtime 还没造出来；也可以按次 `startAgentRun({ compactor })` 给。
   - `input.target: ModelTarget`：用哪个模型写摘要，「同模型」就是把这一跑用的那个目标原样给进来（钥匙只以 `credentialRef` 出现）。
   - `input.prompt?: string`：换掉内置的摘要说明；`input.timeoutMs?: number`：这一次摘要调用的超时。
   - 每次摘要开一条临时会话、跑一跑，走和 App 自己发模型调用同一条 Run / Host 链，Runtime 照记用量；那一跑的用量经 `reportUsage` 归到父 Run（事件 `compaction-usage-recorded`）。
   - 取消：父 Run 的 `signal` 一到就取消那一跑，按取消交回，不提交摘要。失败：那一跑失败就原样抛它的错误；模型说了个空抛 `CONTEXT_COMPACTION_INVALID`；两种都交给 `context.continueWhenCompactionFails` 决定接着跑还是收工。摘要超过 `MAX_COMPACTION_SUMMARY_BYTES` 时夹到上限并标明。
   - 新类型：`SameModelCompactorInput`、`CompactionModelSessions`、`CompactionModelRun`（`runtime.sessions` 与它交回的 `Run` 直接满足后两个）。
2. **基础文本解析器** `createBasicTextDocumentParser(): DocumentParser`
   - 认 `text/plain`、`text/markdown`、`application/json`。UTF-8 解码，开头 BOM 去掉，坏的字节序列换成 U+FFFD、不抛；JSON 原样交回、不重排。
   - 只解码够用的开头；超过 `maxChars` 时由解析那一层截断并标 `truncated`。
   - 空文件或只有空白：按 `DocumentParser` 合同抛 `RESOURCE_PARSE_FAILED`，不交回空文本。
3. **词表护栏机制** `createTermGuardrail(input: TermGuardrailInput): Guardrail`
   - `input.name`、`input.terms`（App 给的字面词，不是正则；SDK 不带任何词）、`input.stages?`（只核点名的那一头，不给就两头都核）、`input.why?`、`input.timeoutMs?`。
   - 文本与词都做 NFKC 归一并转小写后字面匹配，空白词跳过。绊线时 `why` 默认只报「第几条词」，不含原文。
   - 新类型：`TermGuardrailInput`。

## D. 注意事项

- **基础文本解析器今天经 Runtime 那两条路走不到。** Node / Tauri Host 读授权根文件时按后缀只认图片与 PDF，资源库按字节也认不出纯文本，所以 `runtime.parseDocument` / `parseResource` 对 `.txt` / `.md` / `.json` 仍报「认不出是什么文件」（`RESOURCE_PARSER_UNAVAILABLE`）。装进槽不会改变这一点；现在只能经公开的 `parseDocument({ parser, bytes, mediaType })` 直接用。见 [未做清单](./not-done.md)。
- **同模型压缩器跟的是 App 给的那个目标**，不跟这一跑中途换模型：跑到一半换了模型，摘要仍由当初给的 `target` 写。
- 摘要那一跑本身也要窗口装得下：旧段大到超过目标模型的窗口时，那一次调用会失败，按上面的「失败」处理（默认接着跑）。
- 没改 Host 合同、没改 Rust。
