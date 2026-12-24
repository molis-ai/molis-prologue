import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { createRuntime, type AgentControl, type ModelEvent, type Runtime } from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import { dialogue, pendingTools } from "./support/history-rows.js";

/**
 * 下一跑的第一次请求，前面和上一跑最后一次请求一个字节不差：对方按前缀缓存，换个写法就整段按原价再读一遍。
 * 真的 Node Host、真的 HTTP、真的事件账；模型是本机一个照脚本回话的服务。
 */
const PROTOCOLS = ["openai-compatible", "anthropic-compatible"] as const;
type Protocol = (typeof PROTOCOLS)[number];
type Reply = { readonly text?: string; readonly thinking?: string; readonly calls?: readonly (readonly [name: string, args: object, id?: string])[] };
type Message = { readonly role: string; readonly content: unknown };
type StartInput = Parameters<Runtime["startAgentRun"]>[0];

let ids = 0;
function frames(protocol: Protocol, { text, thinking, calls = [] }: Reply): string {
  if (protocol === "openai-compatible") {
    const deltas = [...(thinking ? [{ reasoning_content: thinking }] : []), ...(text ? [{ content: text }] : []), ...(calls.length ? [{ tool_calls: calls.map(([name, args, id = `c${++ids}`], index) => ({ index, id, type: "function",
      function: { name, arguments: JSON.stringify(args) } })) }] : [])];
    return deltas.map((delta) => `data: ${JSON.stringify({ choices: [{ index: 0, delta }] })}\n\n`).join("") +
      `data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: calls.length ? "tool_calls" : "stop" }] })}\n\ndata: [DONE]\n\n`;
  }
  const out: object[] = [{ type: "message_start", message: { id: "m", type: "message", role: "assistant", model: "m", content: [], usage: { input_tokens: 1, output_tokens: 0 } } }];
  const block = (content_block: object, deltas: object[]) => {
    const index = out.filter((one) => (one as { type: string }).type === "content_block_start").length;
    out.push({ type: "content_block_start", index, content_block }, ...deltas.map((delta) => ({ type: "content_block_delta", index, delta })), { type: "content_block_stop", index });
  };
  if (thinking) block({ type: "thinking", thinking: "", signature: "" }, [{ type: "thinking_delta", thinking }, { type: "signature_delta", signature: "signed" }]);
  if (text) block({ type: "text", text: "" }, [{ type: "text_delta", text }]);
  for (const [name, args, id = `c${++ids}`] of calls) block({ type: "tool_use", id, name, input: {} }, [{ type: "input_json_delta", partial_json: JSON.stringify(args) }]);
  out.push({ type: "message_delta", delta: { stop_reason: calls.length ? "tool_use" : "end_turn" }, usage: { output_tokens: 1 } }, { type: "message_stop" });
  return out.map((one) => `event: ${(one as { type: string }).type}\ndata: ${JSON.stringify(one)}\n\n`).join("");
}

interface Bench {
  readonly bodies: { readonly messages: readonly Message[] }[];
  readonly runtime: Runtime;
  readonly session: StartInput["session"];
  readonly run: (said: string, replies: readonly Reply[], extra?: Omit<Partial<StartInput>, "agent"> & { readonly agent?: Partial<StartInput["agent"]>; readonly as?: Protocol; readonly model?: string; readonly params?: StartInput["start"]["params"] },
    during?: (event: ModelEvent, control: AgentControl) => void) => Promise<ModelEvent[]>;
}

async function bench(protocol: Protocol, use: (bench: Bench) => Promise<void>, options: Partial<Parameters<typeof createRuntime>[0]> = {}): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), "same-writing-")), project = join(dir, "project");
  mkdirSync(project);
  for (const name of ["a", "b", "c", "d"]) writeFileSync(join(project, `${name}.txt`), `${name.toUpperCase()} line\n`.repeat(80));
  const bodies: Bench["bodies"][number][] = [];
  let script: Reply[] = [], starts = 0, speaking = protocol;
  const server = createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) body += String(chunk);
    bodies.push(JSON.parse(body) as Bench["bodies"][number]);
    response.writeHead(200, { "content-type": "text/event-stream" });
    response.end(frames(speaking, script.shift() ?? { text: "All done." }));
  });
  server.keepAliveTimeout = 0;
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("loopback required");
  const runtime = await createRuntime({ app: { appId: "same-writing.example", appVersion: "1.0.0" }, preset: "local-agent",
    host: createNodeHost({ storageRoot: join(dir, "store") }), network: { model: true, loopback: true }, posture: { sandbox: "workspace-write" },
    rules: [{ source: "user", effect: "allow", match: { what: "tool" } }, { source: "user", effect: "allow", kinds: ["exec", "local_write"] }], ...options });
  try {
    const credentialRef = (await runtime.credentials.write({ label: "fixture", secret: { plaintext: new TextEncoder().encode("fixture") } })).ref;
    const rootRef = (await runtime.workspace.authorize({ path: project })).ref, session = await runtime.sessions.create();
    await use({ bodies, runtime, session, run: async (said, replies, { agent, as = protocol, model = "m", params, ...extra } = {}, during) => {
      script = [...replies];
      speaking = as;
      const { run, control } = await runtime.startAgentRun({ session, rootRef, history: "session",
        start: { protocol: as, endpoint: `http://127.0.0.1:${String(address.port)}/model`, model, credentialRef, promptCache: "best-effort", ...(params && { params }),
          messages: [{ role: "system", text: "Keep it short." }, { role: "user", text: said }] }, ...extra,
        agent: { idempotencyKey: `run-${String(++starts)}`, mode: "build", toolNames: ["read", "write", "run-command", "read-resource"], ...agent } });
      const seen: ModelEvent[] = [];
      await new Promise<void>((resolve) => run.subscribe((event) => {
        seen.push(event);
        during?.(event, control);
        if (["completed", "failed", "cancelled"].includes(event.type)) resolve();
      }));
      expect(seen.at(-1)?.type).toBe("completed");
      return seen;
    } });
  } finally {
    await runtime.shutdown();
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    rmSync(dir, { recursive: true, force: true });
  }
}

/** The messages as the provider reads them: where a cache breakpoint sits is not part of the text. */
const read = (messages: readonly Message[]): string[] => messages.map(({ role, content }) => {
  const blocks = Array.isArray(content) ? content.map(({ cache_control: _mark, ...block }: Record<string, unknown>) => block) : [{ text: content, type: "text" }];
  return JSON.stringify({ role, blocks });
});
/** How many of the last request's messages the next request opens with. */
function shared({ bodies }: Bench, last: number): number {
  const before = read(bodies[last]!.messages), after = read(bodies[last + 1]!.messages);
  const parts = before.findIndex((one, index) => one !== after[index]);
  return parts < 0 ? before.length : parts;
}
const opensTheSame = (one: Bench, last: number): void => {
  const { messages: _said, ...before } = one.bodies[last]!, { messages: _next, ...after } = one.bodies[last + 1]!;
  expect(after).toEqual(before);
  expect(read(one.bodies[last + 1]!.messages).slice(0, one.bodies[last]!.messages.length)).toEqual(read(one.bodies[last]!.messages));
};

it.each(PROTOCOLS)("上一跑的步骤、补的话、被打回后接着说的，下一跑照原样写（%s）", async (protocol) => {
  let checks = 0;
  await bench(protocol, async (one) => {
    await one.session.setObjective({ description: "Finish", conditions: [{ kind: "verifier", verifierId: "done" }] });
    let said = false;
    await one.run("FIRST TASK", [
      { text: "Two files.", calls: [["read", { path: "a.txt" }], ["read", { path: "b.txt" }]] },
      { calls: [["write", { path: "new.txt", text: "x" }]] }, { text: "Too early." }, {}, { calls: [["run-command", { executable: "echo", argv: ["hi"] }]] },
      { text: "Checking.", calls: [["read", { path: "missing.txt" }]] },
    ], {}, (event, control) => {
      if (event.type !== "tool-result" || said) return;
      said = true;
      void control.steer({ text: "MIND THE NAMES" });
      void control.steer({ text: "a build finished", source: "app" });
    });
    const last = one.bodies.length - 1;
    await one.run("SECOND TASK", [{ calls: [["read", { path: "c.txt" }]] }]);
    opensTheSame(one, last);
    const second = one.bodies.length - 1;
    await one.run("THIRD TASK", []);
    opensTheSame(one, second);
  }, { objectiveVerifiers: { done: () => ({ status: ++checks === 1 ? "continue" : "met" }) } });
});

it.each(PROTOCOLS)("旧结果收成短标记、整理过的历史，下一跑也接得上同一份（%s）", async (protocol) => {
  const reads = (names: string): Reply[] => [...names].map((name) => ({ text: `Reading ${name}.`, calls: [["read", { path: `${name}.txt` }]] }));
  await bench(protocol, async (one) => {
    await one.run("FIRST TASK", reads("abcdabcda"));
    const last = one.bodies.length - 1;
    expect(JSON.stringify(one.bodies[last])).toContain("observation compacted");
    const compactor = () => Promise.resolve("so far so good");
    let results = 0;
    const seen = await one.run("SECOND TASK", [{ calls: [["write", { path: "one.txt", text: "1" }]] }, { calls: [["run-command", { executable: "echo", argv: ["two"] }]] }, ...reads("abcd")],
      { compactor }, (event, control) => { if (event.type === "tool-result" && ++results === 4) control.compact(); });
    opensTheSame(one, last);
    expect(seen.some((event) => event.type === "compacted")).toBe(true);
    const second = one.bodies.length - 1;
    expect(JSON.stringify(one.bodies[second])).toContain("tool-receipt");
    await one.run("THIRD TASK", [], { compactor });
    opensTheSame(one, second);
  });
});

it.each(PROTOCOLS)("只属于那一跑的固定资料不带进下一跑：从它那里开始才不一样（%s）", async (protocol) => {
  await bench(protocol, async (one) => {
    const stage = one.runtime.resources.stage({ mediaKind: "text", byteLength: 14, label: "board" });
    stage.write(new TextEncoder().encode("BOARD SNAPSHOT"));
    await one.run("FIRST TASK", [{ calls: [["read", { path: "a.txt" }]] }], { agent: { mount: { textResources: [{ ref: stage.publish().ref, as: "original" }] } } });
    const last = one.bodies.length - 1;
    expect(JSON.stringify(one.bodies[last])).toContain("BOARD SNAPSHOT");
    await one.run("SECOND TASK", []);
    expect(JSON.stringify(one.bodies[last + 1])).not.toContain("BOARD SNAPSHOT");
    const at = read(one.bodies[last]!.messages).findIndex((row) => row.includes("BOARD SNAPSHOT"));
    expect(shared(one, last)).toBe(at);
    expect(read(one.bodies[last]!.messages)[at - 1]).toContain("FIRST TASK");
  });
});

it("想的过程不跟着去下一跑：从第一段想的开始不一样，步骤本身照原样", async () => {
  await bench("anthropic-compatible", async (one) => {
    await one.run("FIRST TASK", [{ thinking: "PRIVATE THOUGHT", text: "Reading.", calls: [["read", { path: "a.txt" }]] }]);
    const last = one.bodies.length - 1;
    expect(JSON.stringify(one.bodies[last])).toContain("PRIVATE THOUGHT");
    await one.run("SECOND TASK", []);
    expect(JSON.stringify(one.bodies[last + 1])).not.toContain("PRIVATE THOUGHT");
    const without = read(one.bodies[last]!.messages.map(({ role, content }) => ({ role, content: Array.isArray(content) ? content.filter((block: { type?: string }) => block.type !== "thinking") : content })));
    expect(read(one.bodies[last + 1]!.messages).slice(0, without.length)).toEqual(without);
  });
});

it.each([["换了协议线", { as: "openai-compatible" }], ["换了模型", { model: "other" }]] as const)("%s：别人写的步骤照旧当数据带，不冒充它自己的调用", async (_what, next) => {
  await bench("anthropic-compatible", async (one) => {
    await one.run("FIRST TASK", [{ calls: [["read", { path: "a.txt" }]] }]);
    await one.run("SECOND TASK", [], next);
    const body = JSON.stringify(one.bodies.at(-1));
    expect(body).not.toMatch(/tool_call_id|tool_use_id/);
    expect(body).toContain("[historical tool-result run:");
    expect(body).toContain("A line");
  });
});

it("停在一步中间的一跑：每个调用后面都紧跟着它的结果，下一次请求照样合法", async () => {
  await bench("openai-compatible", async (one) => {
    let stopped = false;
    const started = one.run("FIRST TASK", [{ calls: [["read", { path: "a.txt" }], ["read", { path: "b.txt" }], ["read", { path: "c.txt" }]] }], {}, (event, control) => {
      if (event.type === "tool-result" && !stopped) { stopped = true; control.stop("cancelled"); }
    });
    await expect(started).rejects.toThrow();
    await one.run("SECOND TASK", []);
    const body = JSON.stringify(one.bodies.at(-1));
    expect(pendingTools(body)).toBe(false);
    expect(dialogue(body).filter((row) => row.content.includes('"kind":"tool-result"'))).toHaveLength(3);
    expect(body).toContain("tool_call_id");
  });
});

/** The ids of the calls a request carries as the provider's own frames. */
const callIds = (body: unknown): string[] => [...JSON.stringify(body).matchAll(/"id":"([^"]+)","(?:input|type":"function)/g)].map((one) => one[1]!);

it("App 说调用要带着想的过程一起送回：想的过程不留过这一跑，上一跑的调用就当数据带；关掉思考时没有要带的，照原样写", async () => {
  await bench("openai-compatible", async (one) => {
    const params = { reasoningReplay: true };
    await one.run("FIRST TASK", [{ thinking: "PRIVATE THOUGHT", text: "Reading.", calls: [["read", { path: "a.txt" }]] }, { calls: [["read", { path: "b.txt" }]] }], { params });
    // Within its own Run each call goes back with the reasoning behind it.
    expect(JSON.stringify(one.bodies.at(-1))).toContain("PRIVATE THOUGHT");
    await one.run("SECOND TASK", [], { params });
    const next = JSON.stringify(one.bodies.at(-1));
    expect(next).not.toContain("tool_calls");
    expect(next).toContain("[historical tool-result run:");
    expect(next).not.toContain("PRIVATE THOUGHT");
  });
  await bench("openai-compatible", async (one) => {
    const params = { reasoningReplay: true, thinking: "disabled" } as const;
    await one.run("FIRST TASK", [{ calls: [["read", { path: "a.txt" }]] }], { params });
    const last = one.bodies.length - 1;
    await one.run("SECOND TASK", [], { params });
    opensTheSame(one, last);
  });
});

it.each(PROTOCOLS)("这一跑一个工具都不给时，以前的步骤当数据带（%s）", async (protocol) => {
  await bench(protocol, async (one) => {
    await one.run("FIRST TASK", [{ calls: [["read", { path: "a.txt" }]] }]);
    await one.run("SECOND TASK", [], { agent: { toolNames: [] } });
    const body = one.bodies.at(-1)!;
    expect((body as { tools?: unknown }).tools).toBeUndefined();
    expect(callIds(body)).toEqual([]);
    expect(JSON.stringify(body)).toContain("[historical tool-result run:");
  });
});

it.each(PROTOCOLS)("从正文里提升出来的调用不是模型写的调用，下一跑当数据带；同一个编号不送两次（%s）", async (protocol) => {
  await bench(protocol, async (one) => {
    const lifted = (name: string): Reply => ({ text: `Let me look. <read><path>${name}.txt</path></read>` });
    await one.run("FIRST TASK", [lifted("a")]);
    await one.run("SECOND TASK", [lifted("b")]);
    const inRun = callIds(one.bodies.at(-1));
    expect(inRun).toHaveLength(1);
    await one.run("THIRD TASK", [{ calls: [["read", { path: "a.txt" }, "again"]] }]);
    await one.run("FOURTH TASK", [{ calls: [["read", { path: "b.txt" }, "again"]] }]);
    await one.run("FIFTH TASK", []);
    const last = one.bodies.at(-1)!;
    expect(callIds(last)).toEqual(["again"]);
    expect(pendingTools(JSON.stringify(last))).toBe(false);
    for (const line of ["A line", "B line"]) expect(JSON.stringify(last)).toContain(line);
  });
});
