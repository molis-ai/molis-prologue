import { describe, expect, it } from "vitest";
import { BUILT_IN_ADAPTERS, prepareWire, type ModelEvent } from "../src/index.js";

const path = JSON.stringify({ path: "private-space/报告📖.ts" });
const command = JSON.stringify({ command: "node secret-argument" });
const tool = (i: number) => ({ name: i === 0 ? "lookup" : "verify", id: "call" + i });
const responseCall = (i: number, args: string) => ({ type: "function_call", name: tool(i).name, id: "item" + i,
  call_id: tool(i).id, arguments: args });
const sources = {
  "anthropic-compatible": {
    start: (index: number) => ({ type: "content_block_start", index, content_block: { type: "tool_use", ...tool(index), input: {} } }),
    piece: (index: number, partial_json: string) => ({ type: "content_block_delta", index, delta: { type: "input_json_delta", partial_json } }),
    end: [{ type: "content_block_stop", index: 1 }, { type: "content_block_stop", index: 0 }, { type: "message_stop" }],
  },
  "openai-compatible": {
    start: (i: number) => ({ choices: [{ delta: { tool_calls: [{ index: i, id: tool(i).id, function: { name: tool(i).name, arguments: "" } }] } }] }),
    piece: (index: number, args: string) => ({ choices: [{ delta: { tool_calls: [{ index, function: { arguments: args } }] } }] }),
    end: [{ choices: [{ delta: {}, finish_reason: "tool_calls" }] }],
  },
  "openai-responses": {
    start: (i: number) => ({ type: "response.output_item.added", output_index: i, item: responseCall(i, "") }),
    piece: (i: number, delta: string) => ({ type: "response.function_call_arguments.delta", output_index: i, item_id: "item" + i, delta }),
    end: [{ type: "response.completed", response: { status: "completed", output: [responseCall(0, path), responseCall(1, command)] } }],
  },
};

for (const [protocol, wire] of Object.entries(sources)) {
  function capture() {
    const events: ModelEvent[] = [];
    const adapter = BUILT_IN_ADAPTERS.find(a => a.protocol === protocol)!;
    const { parser } = prepareWire(adapter, { model: "m", params: {}, messages: [{ role: "user", text: "demo" }] }, event => events.push(event));
    const send = (frame: unknown) => parser.push("data: " + JSON.stringify(frame) + "\n");
    const progress = () => events.filter(event => event.type === "tool-generation");
    return { parser, events, send, progress };
  }
  describe(protocol, () => {
    it("separates transport chunks from complete tool arguments and repeated final output", () => {
      const { parser, events, send, progress } = capture();
      const frame = (data: unknown) => "data: " + JSON.stringify(data) + "\n";
      const piece = "x".repeat(64 * 1024);
      const count = 257;
      send(wire.start(0));
      send(wire.piece(0, '{"body":"'));
      const chunks = frame(wire.piece(0, piece)).repeat(count);
      if (protocol === "openai-responses") {
        for (let start = 0; start < chunks.length; start += 16384) parser.push(chunks.slice(start, start + 16384));
      } else parser.push(chunks);
      send(wire.piece(0, 'end"}'));
      if (protocol === "openai-responses") {
        const args = '{"body":"' + piece.repeat(count) + 'end"}';
        const snapshot = frame({ type: "response.completed", response: { status: "completed", output: [responseCall(0, args)] } });
        for (let start = 0; start < snapshot.length; start += 65536) parser.push(snapshot.slice(start, start + 65536));
      } else if (protocol === "anthropic-compatible") {
        send({ type: "content_block_stop", index: 0 });
        parser.push(frame({ type: "message_stop" }).trimEnd());
      } else parser.push(frame(wire.end[0]).trimEnd());
      parser.finish("completed");
      expect(events.at(-1)?.type).toBe("completed");
      const calls = events.filter(e => e.type === "tool-call");
      expect(calls).toHaveLength(1);
      const body = calls[0]!.call.input.body as string;
      expect(body.length).toBe(piece.length * count + 3);
      expect(body.endsWith("end")).toBe(true);
      expect(progress().at(-1)).toMatchObject({ phase: "ready", bytes: body.length + 11 });
    });
    it("preserves large arguments across frames and previews only the executable", () => {
      const { parser, events, send, progress } = capture();
      const body = "a".repeat(4 * 1024 * 1024) + "📘尾";
      const args = JSON.stringify({ executable: "tools/check", argv: ["private-value"], body });
      send(wire.start(0));
      const chunk = 64 * 1024;
      for (let i = 0; i < args.length; i += chunk) send(wire.piece(0, args.slice(i, i + chunk)));
      if (protocol === "openai-responses") {
        send({ type: "response.function_call_arguments.done", output_index: 0, item_id: "item0", arguments: args });
        send({ type: "response.output_item.done", output_index: 0, item: responseCall(0, args) });
        send({ type: "response.completed", response: { status: "completed", output: [responseCall(0, args)] } });
      } else if (protocol === "anthropic-compatible") {
        send({ type: "content_block_stop", index: 0 });
        send({ type: "message_stop" });
      } else {
        for (const frame of wire.end) send(frame);
      }
      parser.finish("completed");
      const calls = events.filter(e => e.type === "tool-call");
      expect(calls).toHaveLength(1);
      expect(calls[0]!.call.input.body === body).toBe(true);
      expect(progress().at(-1)).toMatchObject({ phase: "ready", bytes: Buffer.byteLength(args), target: "check" });
      expect(JSON.stringify(progress())).not.toContain("private-value");
    });
    if (protocol === "openai-responses") {
      it("previews a completed output without earlier deltas once at its original byte length", () => {
        const { parser, events, send, progress } = capture();
        const args = ' { "path" : "dir/📗.txt" } ';
        send({ type: "response.completed", response: { status: "completed", output: [responseCall(0, args)] } });
        parser.finish("completed");
        expect(events.filter(e => e.type === "tool-call")).toHaveLength(1);
        expect(progress().map(p => [p.phase, p.bytes])).toEqual([
          ["started", Buffer.byteLength(args)], ["ready", Buffer.byteLength(args)],
        ]);
      });
    }
    if (protocol !== "openai-responses") {
      it.each(["1", -1, undefined])("does not guess the destination of index %s", bad => {
        const { parser, events, send } = capture();
        send(wire.start(0));
        send(wire.start(1));
        send(protocol === "anthropic-compatible"
          ? { type: "content_block_stop", index: bad }
          : { choices: [{ delta: { tool_calls: [{ index: bad, function: { arguments: path } }] } }] });
        for (const frame of wire.end) send(frame);
        parser.finish("completed");
        expect(events.filter(e => e.type === "tool-call")).toEqual([]);
        expect(events.at(-1)?.type).toBe("failed");
      });
    }
    if (protocol === "openai-compatible") {
      it.each(["REPORT=/tmp/customer42 node app", '"/private/customer42 files/node" arg', "node\netc"])(
        "does not guess a program from ambiguous command %s", value => {
          const { parser, send, progress } = capture();
          send(wire.start(0));
          send(wire.piece(0, JSON.stringify({ command: value })));
          for (const frame of wire.end) send(frame);
          parser.finish("completed");
          expect(progress().at(-1)?.phase).toBe("ready");
          expect(progress().at(-1)!.target).toBeUndefined();
        });
      it.each(["not-a-function", [], null])("rejects a damaged function field (%j)", value => {
        const { parser, events, send, progress } = capture();
        send(wire.start(0));
        send({ choices: [{ delta: { tool_calls: [{ index: 0, function: value }] } }] });
        for (const frame of wire.end) send(frame);
        parser.finish("completed");
        expect(events.some(e => e.type === "tool-call")).toBe(false);
        expect(events.at(-1)?.type).toBe("failed");
        expect(progress().at(-1)?.phase).toBe("discarded");
      });
      it.each([[1, 2, 0], [1, 2], [0, 2, 3, 1], [0, 1, 2]].map(order => ({ order })))(
        "streams only a contiguous prefix and finishes in index order $order", ({ order }) => {
          const { parser, events, send } = capture();
          const dispatched = () => events.flatMap(e => e.type === "tool-call" ? [e.call.id] : []);
          for (const index of order) {
            send(wire.start(index));
            send(wire.piece(index, "{}"));
          }
          const early = order[0] !== 0 ? [] : order[1] === 1 ? ["call0", "call1"] : ["call0"];
          expect(dispatched()).toEqual(early);
          for (const frame of wire.end) send(frame);
          parser.finish("completed");
          expect(dispatched()).toEqual([...order].sort((a, b) => a - b).map(i => tool(i).id));
        });
      it("counts early arguments once for a late tool name and never previews argv", () => {
        const { parser, events, send, progress } = capture();
        const args = JSON.stringify({ argv: ["private-value"], title: "🪶" });
        send(wire.piece(0, args.slice(0, -1)));
        expect(progress()).toHaveLength(0);
        send(wire.start(0));
        send(wire.piece(0, "}"));
        for (const frame of wire.end) send(frame);
        parser.finish("completed");
        expect(events.some(e => e.type === "tool-call")).toBe(true);
        expect(progress().at(-1)).toMatchObject({ phase: "ready", bytes: Buffer.byteLength(args) });
        expect(progress().at(-1)!.target).toBeUndefined();
      });
      it("ignores any tool after the protocol terminator", () => {
        const { parser, events, send } = capture();
        send({ choices: [{ finish_reason: "stop", delta: {} }] });
        parser.push("data: [DONE]\n");
        send(wire.start(0));
        send(wire.piece(0, "{}"));
        parser.finish("completed");
        expect(events.map(e => e.type)).toEqual(["completed"]);
      });
    }
    if (protocol === "anthropic-compatible") {
      it.each([
        { type: "content_block_delta", delta: null },
        { type: "content_block_delta", delta: { type: "text_delta", text: "other" } },
        { type: "content_block_start", content_block: { type: "text", text: "" } },
      ])("cannot mistake a conflicting tool block for an empty call (%j)", invalid => {
        const { parser, events, send, progress } = capture();
        send(wire.start(0));
        send({ ...invalid, index: 0 });
        send({ type: "content_block_stop", index: 0 });
        send({ type: "message_stop" });
        parser.finish("completed");
        expect(events.some(e => e.type === "tool-call")).toBe(false);
        expect(events.at(-1)?.type).toBe("failed");
        expect(progress().at(-1)?.phase).toBe("discarded");
      });
      it.each(["missing", "serial", "valid"] as const)("resolves an unindexed delta to the single open block (%s)", mode => {
        const { parser, events, send, progress } = capture();
        const indexed = mode === "missing" ? { index: 0 } : {};
        send({ type: "content_block_start", ...indexed, content_block: { type: "tool_use", ...tool(0), input: {} } });
        send({ type: "content_block_delta", delta: mode === "valid" ? { type: "input_json_delta", partial_json: path } : null });
        send({ type: "content_block_stop", ...indexed });
        send({ type: "message_stop" });
        parser.finish("completed");
        if (mode === "valid") {
          expect(events.filter(e => e.type === "tool-call").map(e => e.call.input)).toEqual([JSON.parse(path)]);
          expect(progress().at(-1)?.phase).toBe("ready");
        } else {
          expect(events.some(e => e.type === "tool-call")).toBe(false);
          expect(progress().at(-1)?.phase).toBe("discarded");
        }
      });
      it.each([null, {}, [], { partial_json: "{}" }, { type: "unknown" }].map(delta => ({ delta })))(
        "does not dispatch ambiguous damaged deltas between parallel tools ($delta)", ({ delta }) => {
          const { parser, events, send, progress } = capture();
          send(wire.start(0));
          send(wire.start(1));
          send({ type: "content_block_delta", delta });
          send({ type: "content_block_stop", index: 0 });
          send({ type: "content_block_stop", index: 1 });
          send({ type: "message_stop" });
          parser.finish("completed");
          expect(events.some(e => e.type === "tool-call")).toBe(false);
          expect(progress().filter(e => e.phase === "discarded")).toHaveLength(2);
        });
      it("preserves explicitly indexed interleaved content and valid empty arguments", () => {
        const { parser, events, send } = capture();
        send(wire.start(0));
        send(wire.start(1));
        send({ type: "content_block_start", index: 2, content_block: { type: "text", text: "" } });
        send({ type: "content_block_delta", index: 2, delta: { type: "text_delta", text: "ok" } });
        for (const index of [2, 0, 1]) send({ type: "content_block_stop", index });
        send({ type: "message_stop" });
        parser.finish("completed");
        expect(events.filter(e => e.type === "tool-call").map(e => e.call.input)).toEqual([{}, {}]);
      });
      it("does not replace a nonempty initial input with unrelated deltas", () => {
        const { parser, events, send } = capture();
        send({ type: "content_block_start", index: 0,
          content_block: { type: "tool_use", ...tool(0), input: { path: "original" } } });
        send(wire.piece(0, path));
        send({ type: "content_block_stop", index: 0 });
        send({ type: "message_stop" });
        parser.finish("completed");
        expect(events.at(-1)?.type).toBe("failed");
        expect(events.some(e => e.type === "tool-call")).toBe(false);
      });
      it.each(["eof", "corrupt"])("discards a placeholder at %s", fault => {
        const { parser, events, send, progress } = capture();
        send(wire.start(0));
        if (fault === "corrupt") {
          parser.push("data: {broken\n");
          send({ type: "content_block_stop", index: 0 });
          send({ type: "message_stop" });
        }
        parser.finish("completed");
        expect(progress().at(-1)?.phase).toBe("discarded");
        expect(events.filter(e => e.type === "tool-call")).toEqual([]);
        expect(events.at(-1)?.type).toBe("failed");
      });
    }
    it("reports independent UTF-8 counts before complete calls, never arguments or directory names", () => {
      const { parser, events, send, progress } = capture();
      send(wire.start(0));
      expect(progress()).toMatchObject([{ phase: "started", name: "lookup", callId: "call0", bytes: 0 }]);
      send(wire.start(1));
      for (let i = 0; i < Math.max(path.length, command.length) - 1; i++) {
        if (i < command.length - 1) send(wire.piece(1, command[i]!));
        if (i < path.length - 1) send(wire.piece(0, path[i]!));
      }
      expect(events.some(e => e.type === "tool-call")).toBe(false);
      expect(progress().some(p => p.phase === "receiving" && p.bytes > 0)).toBe(true);
      expect(progress().length).toBeLessThan(path.length + command.length);
      send(wire.piece(1, "}"));
      expect(events.some(e => e.type === "tool-call")).toBe(false);
      send(wire.piece(0, "}"));
      for (const frame of wire.end) send(frame);
      parser.finish("completed");
      expect(events.filter(e => e.type === "tool-call").map(e => e.call.id)).toEqual(["call0", "call1"]);
      const ready = progress().filter(e => e.phase === "ready");
      expect(ready).toMatchObject([
        { index: 0, name: "lookup", callId: "call0", bytes: Buffer.byteLength(path) },
        { index: 1, name: "verify", callId: "call1", bytes: Buffer.byteLength(command), target: "node" },
      ]);
      expect(JSON.stringify(progress())).not.toMatch(/private-space|secret-argument/);
    });
    it.each(["cancelled", "completed"] as const)("does not turn a partial object into a no-argument call on %s", outcome => {
      const { parser, events, send, progress } = capture();
      send(wire.start(0));
      send(wire.piece(0, '{"path":"half'));
      parser.finish(outcome);
      expect(progress().at(-1)).toMatchObject({ callId: "call0", phase: "discarded" });
      expect(events.some(e => e.type === "tool-call")).toBe(false);
      expect(events.at(-1)?.type).toBe(outcome === "completed" ? "failed" : "cancelled");
    });
  });
}

it("applies the same bounded preview contract to a third-party parser", () => {
  const events: ModelEvent[] = [];
  const { parser } = prepareWire({
    ...BUILT_IN_ADAPTERS[0]!,
    createParser: emit => ({
      push() {
        emit({ type: "command-progress", callId: "fake", commandId: "fake", phase: "running", bytes: 12, tail: ["spoof"] });
        emit({ type: "tool-generation", phase: "started", index: 0, bytes: 1, name: "report", target: "/example/private.dir/statement.txt" });
      },
      finish() { emit({ type: "completed", stopReason: "end" }); },
      fail(error) { emit({ type: "failed", error }); },
    }),
  }, { model: "m", messages: [], params: {} }, event => events.push(event));
  parser.push("test");
  parser.finish("completed");
  parser.push("late");
  expect(events).toMatchObject([{ phase: "started", target: "statement.txt" }, { phase: "discarded" }, { type: "completed" }]);
  expect(JSON.stringify(events)).not.toContain("private.dir");
});
