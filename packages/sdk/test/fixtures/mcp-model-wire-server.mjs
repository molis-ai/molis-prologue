#!/usr/bin/env node
/*
 * 受控 MCP stdio 服务：给模型协议名称往返用。
 * 工具名是 wait，SDK 规范名会带上连接 id 和冒号斜杠。
 */
import { appendFileSync } from "node:fs";

const args = process.argv.slice(2);
const flag = (name, fallback = undefined) => {
  const at = args.indexOf(`--${name}`);
  return at >= 0 ? args[at + 1] : fallback;
};
const LOG = flag("log");
const LABEL = flag("label", "wire");

let initialized = false;
let buffer = "";

function log(event) {
  if (LOG === undefined) {
    return;
  }
  appendFileSync(LOG, `${JSON.stringify({ t: Date.now(), pid: process.pid, ...event })}\n`);
}

function say(value) {
  process.stdout.write(`${JSON.stringify(value)}\n`);
}

log({ event: "start", label: LABEL });

process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  buffer += chunk;
  for (;;) {
    const at = buffer.indexOf("\n");
    if (at < 0) {
      break;
    }
    const line = buffer.slice(0, at).trim();
    buffer = buffer.slice(at + 1);
    if (line.length > 0) {
      handle(line);
    }
  }
});

function handle(line) {
  let request;
  try {
    request = JSON.parse(line);
  } catch {
    return;
  }
  const { id, method, params } = request;
  if (method === "notifications/initialized") {
    initialized = true;
    log({ event: "initialized", label: LABEL });
    return;
  }
  if (method === "initialize") {
    say({
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: "2024-11-05",
        serverInfo: { name: `wire-${LABEL}`, version: "1" },
        capabilities: { tools: {} },
      },
    });
    return;
  }
  if (method === "tools/list") {
    log({ event: "list", id, initialized, label: LABEL });
    say({
      jsonrpc: "2.0",
      id,
      result: {
        tools: [
          {
            name: "wait",
            description: `mcp wait on ${LABEL}`,
            inputSchema: {
              type: "object",
              properties: { text: { type: "string" } },
              required: ["text"],
            },
          },
        ],
      },
    });
    return;
  }
  if (method === "tools/call") {
    const name = params?.name;
    const argument = params?.arguments ?? {};
    log({ event: "call", id, name, argument, label: LABEL });
    const text = String(argument.text ?? "");
    log({ event: "call-done", id, name, label: LABEL });
    say({
      jsonrpc: "2.0",
      id,
      result: { content: [{ type: "text", text: `${LABEL}:${name}:${text}` }] },
    });
  }
}
