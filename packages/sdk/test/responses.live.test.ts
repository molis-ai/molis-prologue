import { createServer, type ServerResponse } from "node:http";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, onTestFinished } from "vitest";
import { collectRun, createRuntime, type ModelEvent, type ModelRequestObserved, type Run } from "../src/index.js";
import { testNodeHost } from "./support/node-host.js";
import { createResponsesParser } from "../src/model/plugin/responses-stream.js";

const frames = (...events: unknown[]) => events.map(e => "data: " + JSON.stringify(e) + "\r\n\r\n").join("");
const message = (text: string) => ({ type: "message", role: "assistant", content: [{ type: "output_text", text }] });
const end = (...output: unknown[]) => ({ type: "response.completed", response: { status: "completed", model: "example",
  output, usage: { input_tokens: 27, input_tokens_details: { cached_tokens: 17 }, output_tokens: 8 } } });
const tool = (key: string, args: string) => ({ type: "function_call", id: "fc-" + key, name: "read", call_id: "call-" + key, arguments: args });
const add = (index: number, key: string) => ({ type: "response.output_item.added", output_index: index, item: tool(key, "") });
const delta = (index: number, key: string, args: string) => ({ type: "response.function_call_arguments.delta",
  output_index: index, item_id: "fc-" + key, delta: args });
const collect = (run: Run) => collectRun(run, { maxEvents: 100, maxTextChars: 1000, signal: AbortSignal.timeout(8000) });

function parse(data: string, cancelled = false) {
  const events: ModelEvent[] = [];
  const parser = createResponsesParser(event => events.push(event));
  for (let i = 0; i < data.length; i += 5) parser.push(data.slice(i, i + 5));
  parser.finish(cancelled ? "cancelled" : "completed");
  parser.finish("completed");
  return events;
}

describe("Responses", () => {
  it("publishes final-only summaries without private replay material", () => {
    const events = parse(frames(end({ type: "reasoning", summary: [{ type: "summary_text", text: "a summary" }] }, message("ok"))));
    expect(events.filter(e => e.type === "reasoning-delta")).toEqual([{ type: "reasoning-delta", text: "a summary" }]);
  });
  it("does not accept a changed call after output_item.done", () => {
    const events = parse(frames(add(0, "a"), { type: "response.output_item.done", output_index: 0, item: tool("a", "{}") },
      end(tool("a", '{"path":"other"}'))));
    expect(events.filter(e => e.type === "tool-call")).toEqual([]);
    expect(events.at(-1)?.type).toBe("failed");
  });
  it("counts final arguments once when the endpoint omits delta and done", () => {
    const args = JSON.stringify({ path: "正文.log" });
    const events = parse(frames(add(0, "a"), end(tool("a", args))));
    expect(events.find(e => e.type === "tool-generation" && e.phase === "ready"))
      .toMatchObject({ bytes: Buffer.byteLength(args), target: "正文.log" });
  });
  it("only emits complete, distinct calls in provider order after validating the terminal event", () => {
    const events = parse(frames(add(0, "a"), add(1, "b"), delta(1, "b", "{}"), delta(0, "a", '{"path":"é"}'),
      end(tool("a", '{"path":"é"}'), tool("b", "{}"))));
    expect(events.filter(e => e.type === "tool-call").map(e => e.call)).toEqual([
      { id: "call-a", name: "read", input: { path: "é" } }, { id: "call-b", name: "read", input: {} },
    ]);
    expect(events.at(-1)).toEqual({ type: "completed", stopReason: "tool-use" });
    expect(events.find(e => e.type === "usage")).toMatchObject({ receipt: {
      input: { tokens: 27 }, output: { tokens: 8 }, cacheRead: { tokens: 17 }, promptIncludesCache: true,
    } });
  });

  it.each([
    [frames(add(0, "a"), delta(0, "a", "{")), "MODEL_RESPONSE_INVALID"],
    [frames(add(0, "a"), delta(0, "b", "{}"), end(tool("a", "{}"))), "MODEL_RESPONSE_INVALID"],
    [frames(add(0, "a"), delta(0, "a", "{"), end(tool("a", "{}"))), "MODEL_RESPONSE_INVALID"],
    [frames(end(tool("a", "[]"))), "MODEL_RESPONSE_INVALID"],
    [frames(end(tool("a", "{}"), tool("a", "{}"))), "MODEL_RESPONSE_INVALID"],
    [frames(add(0, "a"), end()), "MODEL_RESPONSE_INVALID"],
    [frames({ type: "response.refusal.delta", delta: "private" }, end(tool("a", "{}"))), "MODEL_REFUSED"],
    [frames({ type: "response.incomplete", response: { incomplete_details: { reason: "max_output_tokens" } } }), "MODEL_OUTPUT_TRUNCATED"],
    [frames({ type: "response.failed", response: { error: { code: "bad_request", message: "private" } } }), "MODEL_HTTP_ERROR"],
  ])("no actionable event on invalid stream %#", (wire, code) => {
    const events = parse(wire);
    expect(events.at(-1)).toMatchObject({ type: "failed", error: { code } });
    expect(events.some(e => e.type === "tool-call" || e.type === "completed")).toBe(false);
    expect(JSON.stringify(events)).not.toContain("private");
  });

  it("cancel wins even after receiving the terminal frame, before transport settlement", () => {
    const events = parse(frames(end(tool("a", "{}"))), true);
    expect(events.at(-1)).toEqual({ type: "cancelled" });
    expect(events.some(e => e.type === "tool-call")).toBe(false);
  });

  it("real Node Host sends schema, tool result and sealed state only to the selected endpoint", async () => {
    const args = '{"path":"note.txt"}';
    const privateState = "private-opaque-material";
    const first = frames(
      { type: "response.reasoning_text.delta", delta: privateState },
      { type: "response.reasoning_summary_text.delta", delta: "short summary" },
      add(2, "r"), delta(2, "r", args),
      { type: "response.function_call_arguments.done", output_index: 2, item_id: "fc-r", arguments: args, name: "read" },
      end({ type: "compaction", encrypted_content: privateState },
        { type: "reasoning", encrypted_content: privateState, summary: [{ type: "summary_text", text: "short summary" }] }, tool("r", args)),
    );
    const seen: string[] = [], observed: ModelRequestObserved[] = [];
    const reply = (response: ServerResponse, body: string) => {
      response.writeHead(200, { "Content-Type": "text/event-stream" });
      response.write(body.slice(0, 11));
      response.end(body.slice(11));
    };
    const server = createServer((request, response) => {
      let body = "";
      request.setEncoding("utf8").on("data", part => { body += String(part); }).on("end", () => {
        seen.push(body);
        reply(response, seen.length === 1 ? first : seen.length === 2
          ? frames({ type: "response.output_text.delta", delta: "ok" }, end(message("ok!")))
          : frames(end(message('{"ok":true}'))));
      });
    });
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    const root = await mkdtemp(join(tmpdir(), "responses-"));
    const store = await mkdtemp(join(tmpdir(), "responses-store-"));
    onTestFinished(async () => {
      server.closeAllConnections();
      server.close();
      await Promise.all([root, store].map(path => rm(path, { recursive: true, force: true })));
    });
    const runtime = await createRuntime({ app: { appId: "prologue.responses", appVersion: "1.0.0" },
      host: testNodeHost({ storageRoot: store }), preset: "local-agent", network: { model: true, loopback: true },
      onModelRequest: event => observed.push(event), rules: [{ source: "user", effect: "allow", match: { what: "tool" } }] });
    try {
      await writeFile(join(root, "note.txt"), "field note");
      const session = await runtime.sessions.create();
      const start = { protocol: "openai-responses", model: "example", endpoint: "http://127.0.0.1:" +
        String((server.address() as { port: number }).port) + "/v1/responses", messages: [{ role: "user" as const, text: "Read note." }] };
      const { run } = await runtime.startAgentRun({ session, rootRef: (await runtime.workspace.authorize({ path: root })).ref,
        start: { ...start, params: { reasoningSummary: "auto", compactThresholdTokens: 4000, parallelToolCalls: false } },
        agent: { idempotencyKey: "reading", mode: "plan", toolNames: ["read"] } });
      const result = await collect(run);
      expect(result.terminal).toMatchObject({ type: "completed" });
      expect(result.text).toBe("ok!");
      expect(seen).toHaveLength(2);
      expect(JSON.parse(seen[0]!)).toMatchObject({ model: "example", store: false, stream: true,
        reasoning: { summary: "auto" }, parallel_tool_calls: false, tools: [expect.objectContaining({ type: "function", name: "read" })],
        context_management: [{ type: "compaction", compact_threshold: 4000 }] });
      expect(JSON.parse(seen[1]!)).toMatchObject({ input: expect.arrayContaining([
        { type: "compaction", encrypted_content: privateState },
        expect.objectContaining({ type: "reasoning", encrypted_content: privateState }),
        expect.objectContaining({ type: "function_call", call_id: "call-r", arguments: args }),
        expect.objectContaining({ type: "function_call_output", call_id: "call-r", output: expect.stringContaining("field note") }),
      ]) });
      expect(observed).toHaveLength(2);
      expect(new TextDecoder().decode(observed[0]!.body)).toBe(seen[0]);
      expect(observed[1]?.bodyRedacted).toBe(true);
      expect(new TextDecoder().decode(observed[1]!.body)).not.toContain(privateState);
      const history = await session.replay(run.ref);
      expect(history).toContainEqual(expect.objectContaining({ type: "reasoning-delta", text: "short summary" }));
      const progress = history.filter(event => event.type === "tool-generation");
      expect(progress[0]).toMatchObject({ phase: "started", callId: "call-r", name: "read", modelCallId: observed[0]!.callId });
      expect(progress.at(-1)).toMatchObject({ phase: "ready", bytes: Buffer.byteLength(args), target: "note.txt" });
      expect(history.indexOf(progress.at(-1)!)).toBeLessThan(history.findIndex(e => e.type === "tool-call"));
      expect(JSON.stringify(history)).not.toContain(privateState);
      const structured = await collect(await session.startRun({ ...start, params: { structured: { mode: "auto", name: "check",
        schema: { type: "object", required: ["ok"], properties: { ok: { type: "boolean" } } } } } }));
      expect(structured.state).toBe("completed");
      expect(JSON.parse(seen[2]!)).toMatchObject({ text: { format: { type: "json_schema", name: "check" } } });
      expect(seen[2]).not.toContain(privateState);
      expect(seen[2]).not.toContain("context_management");
    } finally {
      await runtime.shutdown();
    }
  });
});
