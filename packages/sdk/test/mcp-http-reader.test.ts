import { describe, expect, it } from "vitest";
import type { PrologueError } from "../src/index.js";
import { MAX_MCP_FRAME_CHARS, readJsonRpcReply } from "../src/mcp/core/protocol.js";
import {
  createHttpJsonAssembler,
  createSseAssembler,
  isJsonMediaType,
  isSseMediaType,
} from "../src/mcp/plugin/http-response.js";

describe("HTTP JSON 有界读到 EOF", () => {
  it("完整无换行对象在 finish 时才交出", () => {
    const reader = createHttpJsonAssembler();
    reader.push('{"jsonrpc":"2.0","id":1,"result":{}}');
    expect(reader.pending).toBeGreaterThan(0);
    const text = reader.finish();
    const frame = readJsonRpcReply(text ?? "");
    expect(frame).toEqual({ id: 1, result: {} });
  });

  it("分块到达仍是一个对象", () => {
    const reader = createHttpJsonAssembler();
    reader.push('{"jsonrpc":"2.0",');
    reader.push('"id":2,"result":{"ok":true}}');
    const frame = readJsonRpcReply(reader.finish() ?? "");
    expect(frame).toEqual({ id: 2, result: { ok: true } });
  });

  it("超限是稳定安全错误，不带正文", () => {
    const reader = createHttpJsonAssembler();
    try {
      reader.push("x".repeat(MAX_MCP_FRAME_CHARS + 1));
      throw new Error("expected a failure");
    } catch (error) {
      const failed = error as PrologueError;
      expect(failed.code).toBe("MCP_PROTOCOL_UNSUPPORTED");
      expect(JSON.stringify(failed)).not.toContain("xxxxx");
    }
  });
});

describe("HTTP SSE 按事件边界组装", () => {
  it("CRLF、多 data 行、注释和空事件", () => {
    const reader = createSseAssembler();
    const first = reader.push(": ping\r\n\r\n");
    expect(first).toEqual([]);
    const second = reader.push("data: {\"jsonrpc\":\"2.0\",\"id\":1,\r\ndata: \"result\":{}}\r\n\r\n");
    expect(second).toHaveLength(1);
    expect(readJsonRpcReply(second[0] ?? "")).toEqual({ id: 1, result: {} });
  });

  it("分块停在 CRLF 中间", () => {
    const reader = createSseAssembler();
    expect(reader.push("data: {\"jsonrpc\":\"2.0\",\"id\":3,\"result\":{}}\r")).toEqual([]);
    const done = reader.push("\n\r\n");
    expect(readJsonRpcReply(done[0] ?? "")?.id).toBe(3);
  });

  it("EOF 时未以空行结束的半个事件丢弃", () => {
    const reader = createSseAssembler();
    reader.push("data: {\"jsonrpc\":\"2.0\",\"id\":4,\"result\":{}}");
    expect(reader.finish()).toEqual([]);
  });

  it("只认同一份 JSON-RPC 答复规则，通知和带 method 的请求不算答复", () => {
    const notice = readJsonRpcReply('{"jsonrpc":"2.0","method":"notifications/ready"}');
    const asked = readJsonRpcReply(
      '{"jsonrpc":"2.0","id":1,"method":"sampling/createMessage"}',
    );
    const reply = readJsonRpcReply('{"jsonrpc":"2.0","id":1,"result":{"ok":true}}');
    expect(notice).toBeUndefined();
    expect(asked).toBeUndefined();
    expect(reply).toEqual({ id: 1, result: { ok: true } });
  });
});

describe("Content-Type 分支", () => {
  it("json 和 sse 按 media type 识别，charset 不影响", () => {
    expect(isJsonMediaType("application/json; charset=utf-8")).toBe(true);
    expect(isJsonMediaType("text/json")).toBe(false);
    expect(isJsonMediaType(undefined)).toBe(false);
    expect(isSseMediaType("text/event-stream")).toBe(true);
    expect(isSseMediaType("application/json")).toBe(false);
  });
});
