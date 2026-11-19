import { describe, expect, it } from "vitest";
import { createRuntime, type ModelEvent, type ModelRequestObserved, type ModelRequestObserver, type Run } from "../src/index.js";
import { createMemoryHost, type MemoryHostPrepareProbe } from "../src/testing/api/index.js";

const read = { frames: [
  `data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: "first", function: { name: "read", arguments: JSON.stringify({ path: "a.ts" }) } }] } }] })}\n`,
  'data: {"choices":[],"usage":{"prompt_tokens":11,"completion_tokens":3}}\n',
  "data: [DONE]\n",
] };
const answer = { frames: ['data: {"choices":[{"delta":{"content":"done"}}]}\n', "data: [DONE]\n"] };

function terminal(run: Run) {
  return new Promise<ModelEvent>(resolve => run.subscribe(event => {
    if (["completed", "failed", "cancelled"].includes(event.type)) resolve(event);
  }));
}

const ENDPOINT = "https://api.example.com/v1/chat/completions?tenant=private#frag";

async function start(observe?: ModelRequestObserver, script: { turns?: { frames: string[] }[]; frames?: string[]; hang?: boolean } = { turns: [read, answer] }) {
  const probe: MemoryHostPrepareProbe = {};
  const runtime = await createRuntime({ app: { appId: "observer.test", appVersion: "1.0.0" },
    host: createMemoryHost({ script, files: { "a.ts": "export const a = 1;\n" } }, probe),
    preset: "local-agent", network: { model: true }, ...(observe === undefined ? {} : { onModelRequest: observe }) });
  const credential = await runtime.credentials.write({ label: "test", secret: { plaintext: new TextEncoder().encode("test-key") } });
  const root = await runtime.workspace.authorize({ path: "/project" });
  const session = await runtime.sessions.create();
  const { run } = await runtime.startAgentRun({ session, rootRef: root.ref,
    start: { protocol: "openai-compatible", endpoint: ENDPOINT, model: "test-model", credentialRef: credential.ref,
      messages: [{ role: "user", text: "Inspect a.ts" }] },
    agent: { idempotencyKey: "observer", mode: "plan", toolNames: ["read"], budget: { maxTurns: 4 } },
  });
  const events: ModelEvent[] = [];
  run.subscribe(event => events.push(event));
  return { runtime, session, run, probe, events };
}

describe("App 看得到一次 Agent 运行发给模型的每一次请求", () => {
  it("每个请求结局定下时交一次：发给 Host 的原字节、这一跑与会话、调用号与目标；地址不带用户名密码与查询串", async () => {
    const seen: ModelRequestObserved[] = [];
    const ctx = await start(request => { seen.push(request); });
    try {
      expect((await terminal(ctx.run)).type).toBe("completed");
      expect(seen).toHaveLength(2);
      expect(seen.map(one => new TextDecoder().decode(one.body))).toEqual(ctx.probe.bodies);
      expect(new TextDecoder().decode(seen[1]!.body)).toContain("export const a = 1");
      const usage = ctx.events.filter(event => event.type === "usage-recorded").map(event => event.callId);
      expect(seen.map(one => one.callId)).toEqual(usage);
      for (const one of seen) {
        expect(one).toMatchObject({ runId: ctx.run.ref.id, sessionId: ctx.session.ref.id, endpoint: "https://api.example.com/v1/chat/completions",
          protocol: "openai-compatible", model: "test-model", attachments: 0, status: "response-observed" });
        expect(JSON.stringify(one)).not.toContain("test-key");
        expect(JSON.stringify(one)).not.toContain("tenant=private");
        expect(JSON.stringify(one)).not.toContain("#frag");
        expect(Object.isFrozen(one)).toBe(true);
      }
    } finally { await ctx.runtime.shutdown(); }
  });

  it("每次交出的请求体各是一份：观察方把一份清零，后面那次请求照样是完整的字节", async () => {
    const seen: ModelRequestObserved[] = [];
    const ctx = await start(request => { request.body.fill(0); seen.push(request); });
    try {
      expect((await terminal(ctx.run)).type).toBe("completed");
      expect(seen).toHaveLength(2);
      expect(ctx.probe.bodies![0]).toContain("Inspect a.ts");
      expect(ctx.probe.bodies![1]).toContain("export const a = 1");
      expect(seen[0]!.body).not.toBe(seen[1]!.body);
      expect(seen[0]!.body.every(byte => byte === 0) && seen[1]!.body.every(byte => byte === 0)).toBe(true);
    } finally { await ctx.runtime.shutdown(); }
  });

  it("模型还没回话就取消：这次请求在关口收尾时交一次，结局不是「看到了回应」，调用号是这一跑的那次", async () => {
    const seen: ModelRequestObserved[] = [];
    const ctx = await start(request => { seen.push(request); }, { frames: [], hang: true });
    try {
      const ended = terminal(ctx.run);
      for (let i = 0; i < 100 && (ctx.probe.prepareCount ?? 0) === 0; i += 1) await new Promise(resolve => setTimeout(resolve, 5));
      expect(ctx.probe.prepareCount).toBe(1);
      await ctx.run.cancel();
      expect((await ended).type).toBe("cancelled");
      await new Promise(resolve => setTimeout(resolve, 20));
      expect(seen).toHaveLength(1);
      expect(["not-dispatched", "dispatched-or-unknown"]).toContain(seen[0]!.status);
      expect(seen[0]).toMatchObject({ runId: ctx.run.ref.id, sessionId: ctx.session.ref.id });
      expect(new TextDecoder().decode(seen[0]!.body)).toBe(ctx.probe.bodies![0]);
      // Cancelled before any frame, the call may or may not have been recorded as used; when it was, it is this call.
      const usage = ctx.events.filter(event => event.type === "usage-recorded").map(event => event.callId);
      expect(usage.length).toBeLessThanOrEqual(1);
      if (usage.length === 1) expect(usage[0]).toBe(seen[0]!.callId);
      expect(seen[0]!.callId).toMatch(/\S/u);
    } finally { await ctx.runtime.shutdown(); }
  });

  it("观察方抛错不影响这一跑：同样完成、同样的请求与事件", async () => {
    const quiet = await start();
    const loud = await start(() => { throw new Error("observer broke"); });
    try {
      const [a, b] = await Promise.all([terminal(quiet.run), terminal(loud.run)]);
      expect([a.type, b.type]).toEqual(["completed", "completed"]);
      expect(loud.probe.bodies).toEqual(quiet.probe.bodies);
      expect(loud.events.map(event => event.type)).toEqual(quiet.events.map(event => event.type));
    } finally { await quiet.runtime.shutdown(); await loud.runtime.shutdown(); }
  });

  it("嵌入 URL 的用户名密码在 Host 网络闸即被拒，且自定义 Host 放行时观察方收到的地址仍不带用户名密码", async () => {
    const dirtyEndpoint = "https://proxy-user:proxy-secret@api.example.com/v1/chat/completions?tenant=private";
    const blocked = await createRuntime({
      app: { appId: "observer.test", appVersion: "1.0.0" },
      host: createMemoryHost({ script: { turns: [answer] } }),
      preset: "local-agent",
      network: { model: true },
    });
    try {
      const cred = await blocked.credentials.write({ label: "test", secret: { plaintext: new TextEncoder().encode("test-key") } });
      const root = await blocked.workspace.authorize({ path: "/project" });
      const session = await blocked.sessions.create();
      const { run } = await blocked.startAgentRun({
        session, rootRef: root.ref,
        start: { protocol: "openai-compatible", endpoint: dirtyEndpoint, model: "test-model", credentialRef: cred.ref, messages: [{ role: "user", text: "hi" }] },
        agent: { idempotencyKey: "observer-creds-blocked", mode: "plan", toolNames: ["read"], budget: { maxTurns: 2 } },
      });
      const end = await terminal(run);
      expect(end.type).toBe("failed");
    } finally { await blocked.shutdown(); }

    const seen: ModelRequestObserved[] = [];
    const base = createMemoryHost({ script: { turns: [answer] } });
    const customHost = {
      ...base,
      prepareModelNetwork: (req: Parameters<typeof base.prepareModelNetwork>[0]) =>
        base.prepareModelNetwork({ ...req, endpoint: "https://api.example.com/v1/chat/completions" }),
    };
    const runtime = await createRuntime({
      app: { appId: "observer.test", appVersion: "1.0.0" },
      host: customHost,
      preset: "local-agent",
      network: { model: true },
      onModelRequest: (req) => { seen.push(req); },
    });
    try {
      const cred = await runtime.credentials.write({ label: "test", secret: { plaintext: new TextEncoder().encode("test-key") } });
      const root = await runtime.workspace.authorize({ path: "/project" });
      const session = await runtime.sessions.create();
      const { run } = await runtime.startAgentRun({
        session, rootRef: root.ref,
        start: { protocol: "openai-compatible", endpoint: dirtyEndpoint, model: "test-model", credentialRef: cred.ref, messages: [{ role: "user", text: "hi" }] },
        agent: { idempotencyKey: "observer-creds-stripped", mode: "plan", toolNames: ["read"], budget: { maxTurns: 2 } },
      });
      expect((await terminal(run)).type).toBe("completed");
      expect(seen).toHaveLength(1);
      expect(seen[0]!.endpoint).toBe("https://api.example.com/v1/chat/completions");
      expect(JSON.stringify(seen[0])).not.toContain("proxy-secret");
    } finally { await runtime.shutdown(); }
  });
});
