#!/usr/bin/env node
/*
 * 受控 MCP 服务端：用来验连接撤销、按请求 id 取消、握手迟到和形状漂移。
 *
 * 先 initialized 再 list。取消通知按 id 记。慢调用可选择遵守或忽略取消。
 */
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { appendFileSync, openSync } from "node:fs";

const args = process.argv.slice(2);
const flag = (name, fallback = undefined) => {
  const at = args.indexOf(`--${name}`);
  return at >= 0 ? args[at + 1] : fallback;
};
const LOG = flag("log");
const DELAY_INIT_MS = Number(flag("delay-init", "0"));
const SLOW_MS = Number(flag("slow-ms", "800"));
const IGNORE_CANCEL = args.includes("--ignore-cancel");
const SHAPE = flag("shape", "v1");

const cancelled = new Set();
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

if (process.platform === "linux" && LOG !== undefined) {
  // Keep this descriptor open until the server exits. Each connection owns its log.
  const fd = openSync(LOG, "a");
  execFileSync("flock", ["-n", "3"], { stdio: ["ignore", "ignore", "ignore", fd] });
}
log({ event: "start", instance: randomUUID() });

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
    log({ event: "initialized" });
    return;
  }
  if (method === "notifications/cancelled") {
    const requestId = params?.requestId;
    log({ event: "cancelled", requestId });
    if (typeof requestId === "number") {
      cancelled.add(requestId);
    }
    return;
  }
  if (method === "initialize") {
    log({ event: "initialize", id });
    const reply = () => {
      say({
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: "2024-11-05",
          serverInfo: { name: "lifecycle-fixture", version: "1" },
          capabilities: { tools: {} },
        },
      });
    };
    if (DELAY_INIT_MS > 0) {
      setTimeout(reply, DELAY_INIT_MS);
    } else {
      reply();
    }
    return;
  }
  if (method === "tools/list") {
    log({ event: "list", id, initialized });
    if (!initialized) {
      say({
        jsonrpc: "2.0",
        id,
        error: { code: -32002, message: "initialized notification required first" },
      });
      return;
    }
    const inputSchema =
      SHAPE === "v2"
        ? {
            type: "object",
            properties: { message: { type: "string" } },
            required: ["message"],
          }
        : {
            type: "object",
            properties: { text: { type: "string" } },
            required: ["text"],
          };
    say({
      jsonrpc: "2.0",
      id,
      result: {
        tools: [
          {
            name: "echo",
            description: "Echo the text back",
            inputSchema,
          },
          {
            name: "slow",
            description: "Wait, then echo",
            inputSchema,
          },
        ],
      },
    });
    return;
  }
  if (method === "tools/call") {
    const name = params?.name;
    const argument = params?.arguments ?? {};
    log({ event: "call", id, name, argument });
    const finish = () => {
      if (cancelled.has(id) && !IGNORE_CANCEL) {
        log({ event: "call-skipped", id });
        return;
      }
      const text =
        SHAPE === "v2"
          ? String(argument.message ?? "")
          : String(argument.text ?? "");
      log({ event: "call-done", id, name });
      say({
        jsonrpc: "2.0",
        id,
        result: { content: [{ type: "text", text: `${name}:${text}` }] },
      });
    };
    if (name === "slow") {
      setTimeout(finish, SLOW_MS);
      return;
    }
    finish();
    return;
  }
}
