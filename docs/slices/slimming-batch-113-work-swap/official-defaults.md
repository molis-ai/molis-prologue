# official-defaults（R4-19：`D-46` 默认件包部分）

合同条目见 [slimming-batch-113.md](../slimming-batch-113.md)。循环默认、截图缩图、`guardrailOnError` 不在这一刀。

## A. 必须改

（无。只新增可选导出；现有导出、类型、默认值、错误码、事件都没变。不装这些默认件时，只有 B1 一处行为变化：`parseDocument` 截断不再切开代理对，对所有解析器都生效。）

## B. 行为变了

1. **解析截断不再切开代理对。** `parseDocument`（以及 `runtime.parseDocument` / `parseResource`）超过 `maxChars` 截断时，若切点正好落在一个 emoji 等代理对中间，就往回退一个码元：交回的正文比原来少那半个字（原来末尾会留一个孤立的高位代理）。`truncated` 与截断说明不变。

其余没有变化：没有任何默认件会被自动装上，`context-compaction`、`document-parser`、`guardrail` 三槽没挂时照旧 `unavailable`、调用次数为零。

## C. 新增

都从 `@prologue/sdk` 导出，App 显式装才有。

1. **同模型压缩器** `createSameModelCompactor(input: SameModelCompactorInput): ContextCompactor`
   - `input.sessions: () => CompactionModelSessions`：一般写 `() => runtime.sessions`。给函数不给对象，是因为装进 `slots["context-compaction"].impl` 时 Runtime 还没造出来；也可以按次 `startAgentRun({ compactor })` 给。
   - `input.target: ModelTarget | (() => ModelTarget)`：用哪个模型写摘要，「同模型」就是把这一跑用的那个目标给进来（钥匙只以 `credentialRef` 出现）。给函数就每次摘要时现取：装槽时钥匙引用还没写、或 App 中途换了模型，都跟得上。
   - `input.prompt?: string`：换掉内置的「怎么写摘要」那一段；记录边界与信任规则那一段总会附上，换不掉。`input.timeoutMs?: number`：这一次摘要调用的超时。
   - 每次摘要开一条临时会话、跑一跑，走和 App 自己发模型调用同一条 Run / Host 链，Runtime 照记用量；那一跑的用量经 `reportUsage` 归到父 Run（事件 `compaction-usage-recorded`）。
   - 旧段按数据交过去：每次调用一个随机边界标签；记录正文、角色、来源、出处（`origin`）里的 `<` `&` `"` 先中和，工具输出造不出能闭合的假记录或假「当前请求」；系统提示写明「用户要求」只认 `source="user"` 的记录。
   - 取消：父 Run 的 `signal` 一到就取消那一跑，抛 `CANCELLED`（调用方给的原因挂在不可枚举的 `cause` 上），不提交摘要。失败：那一跑失败就原样抛它的错误；模型说了个空抛 `CONTEXT_COMPACTION_INVALID`；两种都交给 `context.continueWhenCompactionFails` 决定接着跑还是收工。
   - 超长：攒到上限就取消那一跑，按已收的文字收尾，夹到**包装之后**仍不超 `MAX_COMPACTION_SUMMARY_BYTES`（与循环核的是同一条上限）并标明 `…[summary truncated]`，经循环照常提交。
   - 新类型：`SameModelCompactorInput`、`CompactionModelSessions`、`CompactionModelRun`（`runtime.sessions` 与它交回的 `Run` 直接满足后两个）。
2. **基础文本解析器** `createBasicTextDocumentParser(): DocumentParser`
   - 认 `text/plain`、`text/markdown`、`application/json`。UTF-8 解码，开头 BOM 去掉，坏的字节序列换成 U+FFFD、不抛；JSON 原样交回、不重排。
   - 只解码够用的开头；超过 `maxChars` 时由解析那一层截断并标 `truncated`。
   - **整份**只有空白（含空文件、只有 BOM）：按 `DocumentParser` 合同抛 `RESOURCE_PARSE_FAILED`，不交回空文本。开头一大段空白、后面有字的照常交回（截断标明）。
3. **词表护栏机制** `createTermGuardrail(input: TermGuardrailInput): Guardrail`
   - `input.name`、`input.terms`（App 给的字面词，不是正则；SDK 不带任何词）、`input.stages?`（只核点名的那一头，不给就两头都核）、`input.why?`、`input.timeoutMs?`。
   - 文本与词都做 NFKC 归一并 `toLowerCase()` 后字面匹配，空白词跳过。绊线时 `why` 默认只报「第几条词」（按 `terms` 数组的原始下标，从 1 数），不含原文。
   - 新类型：`TermGuardrailInput`。

## D. 注意事项

- **基础文本解析器经 Runtime 槽按 `text/plain` 可达**（R4-09）：Node / Tauri Host 读授权根文件时按后缀只认图片与 PDF，资源库按字节也认不出纯文本；`runtime.parseDocument` / `parseResource` 遇到认不出类型、而整份是合法 UTF-8 且没有 NUL 的字节时把类型定为 `text/plain`，交给槽里认 `text/plain` 的解析器（装了这一份就是它）。`.md` / `.json` 也按 `text/plain` 走：要按 `text/markdown` / `application/json` 分派仍需 Host 后缀映射（见 [未做清单](./not-done.md)）。也可以经公开的 `parseDocument({ parser, bytes, mediaType })` 直接用。
- **词表护栏的边界**：NFKC + 小写不是完整的 Unicode 大小写折叠，也不去零宽字符、不认形近字，夹一个零宽字符就能绕过；扫描是同步的，`timeoutMs` 拦不住一次已经开始的长扫描（文本长度由调用方先截）。要更强的判定，App 自己写一条 `Guardrail`。
- **`target` 给对象时是固定的**：跑到一半换了模型，摘要仍由当初给的那个目标写；要跟着换就给函数。
- 摘要那一跑本身也要窗口装得下：旧段大到超过目标模型的窗口时，那一次调用会失败，按上面的「失败」处理（默认接着跑）。
- 循环 `stop` 或进待对账收工时，压缩那一层只按取消结算，不会 abort 摘要那一跑（`ContextCompactor` 合同只给 `signal`），它会自己跑完或超时；见 [未做清单](./not-done.md)。
- 没改 Host 合同、没改 Rust。
