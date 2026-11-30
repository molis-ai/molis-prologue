import { describe, expect, it } from "vitest";
import { createRuntime, type ModelEvent, type PrologueHost, type Run } from "../src/index.js";
import { createMemoryHost, type MemoryHostPrepareProbe } from "../src/testing/api/index.js";

/**
 * 113-7 HP-03：模型点了这一次请求没摆出来的工具名（编出来的、名单里有但角色没给的、接管前旧角色的），
 * 那一条只回一条失败的工具结果（`AGENT_TOOL_NOT_ALLOWED`）进历史：不执行、不算工具次数；同一批里合法的照跑，
 * 下一轮模型看得见、自己改。没有整批作废，没有「纠正一次」的特别轮次（C-11：只收窄不扩权）。
 */
function calls(...items: { id: string; name: string; input?: Record<string, unknown> }[]) {
  return { frames: [
    `data: ${JSON.stringify({ choices: [{ delta: { tool_calls: items.map((item, index) => ({ index, id: item.id, function: { name: item.name, arguments: JSON.stringify(item.input ?? { path: "a.ts" }) } })) } }] })}\n`,
    'data: {"choices":[],"usage":{"prompt_tokens":11,"completion_tokens":3}}\n',
    'data: [DONE]\n',
  ] };
}
const answer = { frames: ['data: {"choices":[{"delta":{"content":"done"}}]}\n', 'data: [DONE]\n'] };
function terminal(run: Run) {
  return new Promise<ModelEvent>(resolve => run.subscribe(event => {
    if (["completed", "failed", "cancelled"].includes(event.type)) resolve(event);
  }));
}

/** 一台数 Host 写盘次数的 MemoryHost。 */
function countingHost(turns: { frames: string[] }[], probe: MemoryHostPrepareProbe) {
  const inner = createMemoryHost({ script: { turns }, files: { "a.ts": "export const a = 1;\n" } }, probe);
  const writes: string[] = [];
  const host = new Proxy(inner, { get(target, key, receiver) {
    const value = Reflect.get(target, key, receiver) as unknown;
    if (typeof value !== "function") return value;
    return (...args: unknown[]) => {
      if (key === "writeFile" || key === "applyPatch") writes.push(String(key));
      return (value as (...a: unknown[]) => unknown).apply(target, args);
    };
  } }) as PrologueHost;
  return { host, writes };
}

async function boot(turns: { frames: string[] }[], agent: Record<string, unknown> = {}) {
  const probe: MemoryHostPrepareProbe = {};
  const { host, writes } = countingHost(turns, probe);
  const runtime = await createRuntime({ app: { appId: "repair.test", appVersion: "1.0.0" }, host,
    preset: "local-agent", network: { model: true }, posture: { sandbox: "workspace-write" },
    rules: [{ source: "user", effect: "allow", match: { what: "tool" } }] });
  const credential = await runtime.credentials.write({ label: "test", secret: { plaintext: new TextEncoder().encode("test-key") } });
  const root = await runtime.workspace.authorize({ path: "/project" });
  const reader = runtime.characters.create({ id: "reader", name: "Reader", role: "only reads", tools: ["read"] }).ref;
  const builder = runtime.characters.create({ id: "builder", name: "Builder", role: "reads and writes", tools: ["read", "write", "hand-off"] }).ref;
  const session = await runtime.sessions.create();
  // 数「到了工具门口的有哪几样」：被拒的那几条连门口都不到。
  const reached: string[] = [];
  runtime.hooks.register({ id: "count", event: "tool-before", forSession: session.ref.id, handler: async (event) => { reached.push(event.toolName ?? ""); return { kind: "allow" }; } });
  const { run } = await runtime.startAgentRun({ session, rootRef: root.ref,
    start: { protocol: "openai-compatible", endpoint: "https://api.example.com/v1/chat/completions", model: "test", credentialRef: credential.ref, messages: [{ role: "user", text: "Inspect a.ts" }] },
    agent: { idempotencyKey: "repair", mode: "build", toolNames: ["read", "write", "hand-off"], ...agent },
  });
  const events: ModelEvent[] = [];
  run.subscribe(event => events.push(event));
  return { runtime, run, probe, events, reached, writes, refs: { reader, builder } };
}

const resultOf = (events: readonly ModelEvent[], callId: string) =>
  events.find((event): event is Extract<ModelEvent, { type: "tool-result" }> => event.type === "tool-result" && event.callId === callId);

describe("模型点了这一次没摆出来的工具（C-11 / HP-03）", () => {
  it("名单有 write、角色只给 read：同一批 write + 编的名字 + read → 前两条 AGENT_TOOL_NOT_ALLOWED、零执行零写盘，read 照跑，下一轮收工", async () => {
    const withRole = await boot([
      calls({ id: "w", name: "write", input: { path: "a.ts", text: "changed" } }, { id: "x", name: "secret_unknown_tool", input: { v: 1 } }, { id: "r", name: "read" }),
      answer,
    ], { characterRef: { kind: "character", id: "reader", revision: 1 }, budget: { maxToolCalls: 1 } });
    try {
      expect((await terminal(withRole.run)).type).toBe("completed");
      // 这一次请求只摆出 read。
      const offered = (JSON.parse(withRole.probe.bodies![0]!).tools as { function: { name: string } }[]).map(one => one.function.name);
      expect(offered).toEqual(["read"]);
      for (const id of ["w", "x"]) {
        expect(resultOf(withRole.events, id)).toMatchObject({ outcome: "failed", errorCode: "AGENT_TOOL_NOT_ALLOWED" });
      }
      expect(resultOf(withRole.events, "r")).toMatchObject({ outcome: "returned" });
      expect(resultOf(withRole.events, "r")?.text).toContain("export const a = 1");
      // 写执行器零次（连工具门口都没到），Host 写盘零次；被拒的两条不算工具次数（上限 1，read 仍跑了）。
      expect(withRole.reached).toEqual(["read"]);
      expect(withRole.writes).toEqual([]);
      // 拒绝进了历史：下一次请求里模型看得见那条失败。
      expect(withRole.probe.bodies![1]).toContain("AGENT_TOOL_NOT_ALLOWED");
      expect(withRole.probe.prepareCount).toBe(2);
      expect(withRole.events.some(e => (e.type as string) === "model-response-repair")).toBe(false);
    } finally { await withRole.runtime.shutdown(); }
  });

  it("接管之后，点只有旧角色才有的工具被拒；接管给现在这个角色是空操作、不发 handed-off", async () => {
    const ctx = await boot([
      calls({ id: "same", name: "hand-off", input: { character: "builder", drop: ["reasoning"] } }),
      calls({ id: "bogus", name: "hand-off", input: { character: "builder", drop: ["everything"] } }),
      calls({ id: "h", name: "hand-off", input: { character: "reader" } }),
      calls({ id: "w", name: "write", input: { path: "a.ts", text: "changed" } }),
      answer,
    ], { characterRef: { kind: "character", id: "builder", revision: 1 } });
    try {
      expect((await terminal(ctx.run)).type).toBe("completed");
      expect(resultOf(ctx.events, "same")?.text).toContain("already the current character");
      // 接管给自己也照样核 drop 的闭集：写错的类名和真接管一样报错。
      expect(resultOf(ctx.events, "bogus")).toMatchObject({ outcome: "failed", errorCode: "HANDOFF_FILTER_INVALID" });
      const handed = ctx.events.filter(e => e.type === "handed-off");
      expect(handed).toHaveLength(1);
      expect(handed[0]).toMatchObject({ from: "builder", to: "reader" });
      expect(resultOf(ctx.events, "w")).toMatchObject({ outcome: "failed", errorCode: "AGENT_TOOL_NOT_ALLOWED" });
      expect(ctx.reached).not.toContain("write");
      expect(ctx.writes).toEqual([]);
    } finally { await ctx.runtime.shutdown(); }
  });

  it("拒答照旧是失败，不当工具错误处理", async () => {
    const ctx = await boot([{ frames: ['data: {"choices":[{"delta":{},"finish_reason":"content_filter"}]}\n', 'data: [DONE]\n'] }, answer]);
    try {
      expect(await terminal(ctx.run)).toMatchObject({ type: "failed", error: { code: "MODEL_REFUSED" } });
      expect(ctx.probe.prepareCount).toBe(1);
    } finally { await ctx.runtime.shutdown(); }
  });
});
