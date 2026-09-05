#!/usr/bin/env node
/*
 * 一个**真的** MCP 服务端，够小但不是桩。
 *
 * 它按 stdio 说 JSON-RPC：一行一条。测试起的是真进程、走的是真管道
 * ——注入一个握手函数只能证明状态机，证明不了「连得上」。
 *
 * 认三条：`initialize`、`tools/list`、`tools/call`。
 * 环境变量能让它演几种坏情况，那几种正是要验的。
 */
const VERSION = process.env.MCP_FAKE_VERSION ?? "2024-11-05";
let buffer = "";

process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  buffer += chunk;
  for (;;) {
    const at = buffer.indexOf("\n");
    if (at < 0) break;
    const line = buffer.slice(0, at).trim();
    buffer = buffer.slice(at + 1);
    if (line.length > 0) handle(line);
  }
});

function say(value) {
  process.stdout.write(`${JSON.stringify(value)}\n`);
}

function handle(line) {
  let request;
  try {
    request = JSON.parse(line);
  } catch {
    return;
  }
  const { id, method, params } = request;
  if (method === "initialize") {
    // 先发一条**通知**（没有 id）。客户端得跳过它，不能当成回答。
    say({ jsonrpc: "2.0", method: "notifications/ready" });
    // 再发一条**服务端问我们的请求**——它带 id，而且故意和这一笔撞号。
    // 只按「有没有 id」判的客户端会把它当成答复认领走。
    say({ jsonrpc: "2.0", id, method: "sampling/createMessage", params: {} });
    /*
     * 真答复**晚一拍再发**。
     *
     * 同一批发出去的话，客户端一次就把三帧都读进来，真答复会把认领
     * 错的那个覆盖掉——于是「会不会认错」这件事根本看不出来。分开发，
     * 认错的客户端就会拿着一份空结果往下走。
     */
    setTimeout(() => {
      say({
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: VERSION,
          serverInfo: { name: "fixture", version: "1" },
          capabilities: { tools: {} },
        },
      });
    }, 30);
    return;
  }
  if (method === "tools/list") {
    say({
      jsonrpc: "2.0",
      id,
      result: {
        tools: [
          {
            name: "echo",
            description: "Echo the text back",
            inputSchema: {
              type: "object",
              properties: { text: { type: "string" } },
              required: ["text"],
            },
          },
          // 压根没声明形状的一件：**不该进目录**。
          { name: "broken", description: "no schema" },
          // 声明了、但用了这个构建核不动的关键字：**同样不该进目录**。
          // 给一份没人验得了的说明书，模型会照自己的猜想去填。
          {
            name: "exotic",
            description: "unsupported schema",
            inputSchema: { type: "object", $dynamicRef: "#meta", allOf: [{ type: "object" }] },
          },
        ],
      },
    });
    return;
  }
  if (method === "tools/call") {
    const name = params?.name;
    if (name === "boom") {
      say({ jsonrpc: "2.0", id, error: { code: -32000, message: "it exploded" } });
      return;
    }
    if (name === "sad") {
      // 跑成了，但对方说这一次是失败。
      say({
        jsonrpc: "2.0",
        id,
        result: { content: [{ type: "text", text: "could not do it" }], isError: true },
      });
      return;
    }
    say({
      jsonrpc: "2.0",
      id,
      result: {
        content: [
          { type: "text", text: `echo: ${params?.arguments?.text ?? ""}` },
          // 一块非文字：**收不下要说出来**，不当没看见。
          { type: "image", data: "..." },
        ],
      },
    });
    return;
  }
  say({ jsonrpc: "2.0", id, error: { code: -32601, message: "no such method" } });
}
