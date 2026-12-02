# MCP 工具标注透传（113 换包前补的一刀，用户 2026-12-02 定）

App 要按外部 MCP 服务自己的标注定工具的效果，标注指 MCP `ToolAnnotations` 的 `readOnlyHint` / `destructiveHint` / `openWorldHint`。但 SDK 给 App 的工具快照 `McpToolSpec` 不带标注：原文在读清单时就丢了，App 读不到，只能一律当「没标注」。这一刀把这三项原样转给 App，SDK 自己不据此做判断。见 [MCP 连接](../../product/requirements/modules/mcp/connection.md)「快照冻住」与 [mcp README](../../../packages/sdk/src/mcp/README.md)。

## A. 必须改

无。只新增可选字段：

- `McpToolSpec.annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean; openWorldHint?: boolean }`。
- `McpLiveSession.trustReadOnlyHint?: boolean`。
- `McpStdioSession` / `McpHttpSession` 多一个 `trustReadOnlyHint: boolean`。这两个类型由 `openMcpStdio` / `openMcpHttp` 产出，App 不自己构造。

## B. 行为变了

1. **快照里每件工具带上对方的标注。** stdio、http 握手和 `refreshMcp` 重新发现都一样：
   - 只收值为布尔的这三个键；别的键（如 `title`、`idempotentHint`）和非布尔值丢掉；
   - 对方一个都没给时，`annotations` 不出现；
   - 不受 `trustReadOnlyHint` 影响。
2. **SDK 不据此做任何判断。** 不改效应档（MCP 工具仍是 `external_send`）、不改过门、不改对账。对账仍只看 `readOnly`，即 App 打开 `trustReadOnlyHint` 后才信的那个只读。
3. **重新发现补上 `trustReadOnlyHint`（修正）。** 原来 `refreshMcp` 读工具清单时没带这台服务器的 `trustReadOnlyHint`，重新发现之后快照里的 `readOnly` 会消失：标了只读的工具调用丢了结果时，又会按写类进对账。现在和握手一样带上。这只会从过严变回正确，不会放宽：没打开 `trustReadOnlyHint` 的服务器不受影响。

## C. 新增

见 A。

## D. 注意事项

- **Work 侧（A 线）**：W1-d 按服务自己的标注定效果时，读快照里的 `annotations`。没有这一项，就照「没标注」处理。
- 这三项是对方的说法，SDK 不校验真假。要不要信、要不要据此少问一次人，由 App 定。
- 工具清单没有版本号或指纹：握手与重新发现时整份换新。App 自己按 `McpToolSpec` 算指纹时，`annotations` 会自然算进去。
