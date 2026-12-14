import { describe, expect, it } from "vitest";
import { createRuntime, type ModelEvent, type ModelRequestObserved, type ModelRequestObserver, type Run } from "../src/index.js";
import { createAgentNetworkBoundary } from "../src/agent/core/index.js";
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
  it.each([
    ["America/Los_Angeles", "2026-12-12T01:30:00Z", "2026-12-11"],
    ["America/Los_Angeles", "2026-07-01T07:15:00Z", "2026-07-01"],
    ["America/Los_Angeles", "2026-07-01T07:45:00Z", "2026-07-01"],
    ["Asia/Shanghai", "2026-12-11T16:30:00Z", "2026-12-12"],
    ["unavailable-zone", "2026-12-12T01:30:00Z", "2026-12-12"],
  ])("uses the local calendar in the dynamic zone for %s at %s", async (timeZone, instant, day) => {
    const probe: MemoryHostPrepareProbe = {};
    const base = createMemoryHost({ script: answer }, probe);
    const runtime = await createRuntime({
      app: { appId: "date.test", appVersion: "1.0.0" }, preset: "local-agent", network: { model: true },
      host: { ...base, readClock: async () => ({ ...await base.readClock(), wallTimeMs: Date.parse(instant) }) },
    });
    try {
      const credential = await runtime.credentials.write({ label: "test", secret: { plaintext: new TextEncoder().encode("test-key") } });
      const session = await runtime.sessions.create();
      const { run } = await runtime.startAgentRun({ session, context: { timeZone },
        start: { protocol: "openai-compatible", endpoint: ENDPOINT, model: "test-model", credentialRef: credential.ref,
          messages: [{ role: "system", text: "stable prefix" }, { role: "user", text: "today" }] },
        agent: { idempotencyKey: "calendar", mode: "plan", toolNames: [], budget: { maxTurns: 1 } } });
      expect((await terminal(run)).type).toBe("completed");
      const body: { messages: { role: string; content: string }[] } = JSON.parse(probe.bodies![0]!);
      const system = body.messages.filter(message => message.role === "system").map(message => message.content);
      const zone = timeZone === "unavailable-zone" ? "UTC" : timeZone;
      const date = "Today's date in " + zone + " is " + day + ".";
      expect(system).toContain(date);
      expect(system.indexOf("stable prefix")).toBeGreaterThanOrEqual(0);
      expect(system.indexOf("stable prefix")).toBeLessThan(system.indexOf(date));
    } finally { await runtime.shutdown(); }
  });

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

  it("汇报 Window B 标量观测字段：ttftMs、durationMs、httpStatus、prefixHash、toolsHash 与 promptIncludesCache", async () => {
    const seen: ModelRequestObserved[] = [];
    const base = createMemoryHost({ script: { turns: [read, answer] }, files: { "a.ts": "export const a = 1;\n" } });
    // 通过虚拟时钟在 dispatch → first frame → completion 间推进确定毫秒数。
    const host = {
      ...base,
      executeModelNetwork: async (req: Parameters<typeof base.executeModelNetwork>[0]) => {
        base.clock.advance(45);
        return base.executeModelNetwork({
          ...req,
          onFrame: (frame) => {
            req.onFrame(frame);
            base.clock.advance(15);
          },
        });
      },
    };
    const runtime = await createRuntime({
      app: { appId: "observer.scalars", appVersion: "1.0.0" },
      host,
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
        start: {
          protocol: "openai-compatible", endpoint: ENDPOINT, model: "test-model", credentialRef: cred.ref,
          messages: [{ role: "system", text: "STATIC-POLICY" }, { role: "user", text: "Inspect a.ts" }],
        },
        agent: { idempotencyKey: "scalars-oai", mode: "plan", toolNames: ["read"], budget: { maxTurns: 4 } },
      });
      expect((await terminal(run)).type).toBe("completed");
      expect(seen).toHaveLength(2);
      for (const one of seen) {
        expect(one.httpStatus).toBe(200);
        expect(one.ttftMs).toBe(45);
        expect(one.durationMs).toBeGreaterThanOrEqual(45);
        expect(one.prefixHash).toMatch(/^[0-9a-f]{8}$/);
        expect(one.toolsHash).toMatch(/^[0-9a-f]{8}$/);
        expect(one.promptIncludesCache).toBe(true);
      }
      // 两轮共享同一个静态前缀与工具面指纹。
      expect(seen[0]!.prefixHash).toBe(seen[1]!.prefixHash);
      expect(seen[0]!.toolsHash).toBe(seen[1]!.toolsHash);

      // Anthropic 协议：promptIncludesCache 为 false，且 Dynamic system 不同时 prefixHash 保持一致。
      const antSeen: ModelRequestObserved[] = [];
      const antHost = createMemoryHost({
        script: {
          turns: [
            { frames: ['data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"ok"}}\n', 'data: {"type":"message_stop"}\n'] },
            { frames: ['data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"ok2"}}\n', 'data: {"type":"message_stop"}\n'] },
          ],
        },
      });
      const antRuntime = await createRuntime({
        app: { appId: "observer.ant", appVersion: "1.0.0" },
        host: antHost,
        preset: "local-agent",
        network: { model: true },
        onModelRequest: (req) => { antSeen.push(req); },
      });
      try {
        const antCred = await antRuntime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("k") } });
        const antRoot = await antRuntime.workspace.authorize({ path: "/project" });
        const s1 = await antRuntime.sessions.create();
        const s2 = await antRuntime.sessions.create();
        const r1 = await antRuntime.startAgentRun({
          session: s1, rootRef: antRoot.ref,
          start: {
            protocol: "anthropic-compatible", endpoint: "https://api.anthropic.com/v1/messages", model: "claude", credentialRef: antCred.ref,
            messages: [{ role: "system", text: "STATIC-SYSTEM" }, { role: "system", zone: "dynamic", text: "DYNAMIC-A" }, { role: "user", text: "hi" }],
          },
          agent: { idempotencyKey: "ant-dyn-a", mode: "plan", toolNames: ["read"] },
        });
        expect((await terminal(r1.run)).type).toBe("completed");
        const r2 = await antRuntime.startAgentRun({
          session: s2, rootRef: antRoot.ref,
          start: {
            protocol: "anthropic-compatible", endpoint: "https://api.anthropic.com/v1/messages", model: "claude", credentialRef: antCred.ref,
            messages: [{ role: "system", text: "STATIC-SYSTEM" }, { role: "system", zone: "dynamic", text: "DYNAMIC-B" }, { role: "user", text: "hi" }],
          },
          agent: { idempotencyKey: "ant-dyn-b", mode: "plan", toolNames: ["read"] },
        });
        expect((await terminal(r2.run)).type).toBe("completed");
        expect(antSeen).toHaveLength(2);
        expect(antSeen[0]!.promptIncludesCache).toBe(false);
        expect(antSeen[1]!.promptIncludesCache).toBe(false);
        expect(antSeen[0]!.prefixHash).toBe(antSeen[1]!.prefixHash);
        expect(antSeen[0]!.toolsHash).toBe(antSeen[1]!.toolsHash);
      } finally {
        await antRuntime.shutdown();
      }

      // HTTP 非 2xx 错误：记录 httpStatus（如 429）且仍保留 MODEL_HTTP_ERROR 失败语义。
      const errSeen: ModelRequestObserved[] = [];
      const errHost = createMemoryHost({
        script: { fail: { code: "MODEL_HTTP_ERROR", message: "rate limited", status: 429 }, failTimes: 1, failSignal: { dispatched: true, retryable: false } },
      });
      const errRuntime = await createRuntime({
        app: { appId: "observer.err", appVersion: "1.0.0" },
        host: errHost,
        preset: "local-agent",
        network: { model: true },
        defaults: { retry: { maxAttempts: 1, baseDelayMs: 1, maxDelayMs: 2 } },
        onModelRequest: (req) => { errSeen.push(req); },
      });
      try {
        const errCred = await errRuntime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("k") } });
        const errRoot = await errRuntime.workspace.authorize({ path: "/project" });
        const errSession = await errRuntime.sessions.create();
        const { run: errRun } = await errRuntime.startAgentRun({
          session: errSession, rootRef: errRoot.ref,
          start: { protocol: "openai-compatible", endpoint: ENDPOINT, model: "m", credentialRef: errCred.ref, messages: [{ role: "user", text: "hi" }] },
          agent: { idempotencyKey: "err-429", mode: "plan", toolNames: ["read"] },
        });
        const ended = await terminal(errRun);
        expect(ended.type).toBe("failed");
        expect(ended.type === "failed" && ended.error.code).toBe("MODEL_HTTP_ERROR");
        expect(errSeen).toHaveLength(1);
        expect(errSeen[0]!.httpStatus).toBe(429);
        expect(errSeen[0]!.ttftMs).toBeUndefined();
        expect(errSeen[0]!.durationMs).toBeGreaterThanOrEqual(0);
      } finally {
        await errRuntime.shutdown();
      }
    } finally {
      await runtime.shutdown();
    }
  });

  it("取消与中途断网时的时延与状态码语义：首帧前取消有 durationMs 无 ttftMs/httpStatus；首帧后取消与中途断网保留 ttftMs、durationMs 与 httpStatus=200", async () => {
    // 1) 首帧前取消：推进虚拟钟 60ms 后取消 → durationMs=60、无 ttftMs、无 httpStatus。
    {
      const seen: ModelRequestObserved[] = [];
      const base = createMemoryHost({ script: { frames: [], hang: true } });
      let dispatched!: () => void;
      const onDispatched = new Promise<void>((resolve) => { dispatched = resolve; });
      const host = {
        ...base,
        executeModelNetwork: (req: Parameters<typeof base.executeModelNetwork>[0]) => {
          dispatched();
          return base.executeModelNetwork(req);
        },
      };
      const runtime = await createRuntime({
        app: { appId: "observer.cancel.pre", appVersion: "1.0.0" },
        host,
        preset: "local-agent",
        network: { model: true },
        onModelRequest: (req) => { seen.push(req); },
      });
      try {
        const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("k") } });
        const root = await runtime.workspace.authorize({ path: "/project" });
        const { run } = await runtime.startAgentRun({
          session: await runtime.sessions.create(),
          rootRef: root.ref,
          start: { protocol: "openai-compatible", endpoint: ENDPOINT, model: "m", credentialRef: cred.ref, messages: [{ role: "user", text: "hi" }] },
          agent: { idempotencyKey: "cancel-before-frame", mode: "plan", toolNames: ["read"] },
        });
        const ended = terminal(run);
        await onDispatched;
        base.clock.advance(60);
        await run.cancel();
        expect((await ended).type).toBe("cancelled");
        await new Promise((resolve) => setTimeout(resolve, 10));
        expect(seen).toHaveLength(1);
        expect(seen[0]!.status).not.toBe("response-observed");
        expect(seen[0]!.durationMs).toBe(60);
        expect(seen[0]!.ttftMs).toBeUndefined();
        expect(seen[0]!.httpStatus).toBeUndefined();
      } finally {
        await runtime.shutdown();
      }
    }

    // 2) 首帧后取消：t+35ms 收到首帧、t+75ms 取消 → status=response-observed, httpStatus=200, ttftMs=35, durationMs=75。
    {
      const seen: ModelRequestObserved[] = [];
      const base = createMemoryHost({});
      let firstFrameSent!: () => void;
      let cancelStream: (() => void) | undefined;
      const waitFrame = new Promise<void>((resolve) => { firstFrameSent = resolve; });
      const host = {
        ...base,
        executeModelNetwork: (req: Parameters<typeof base.executeModelNetwork>[0]) =>
          new Promise<"completed" | "cancelled">((resolve) => {
            cancelStream = () => resolve("cancelled");
            base.clock.advance(35);
            req.onFrame('data: {"choices":[{"delta":{"content":"partial"}}]}\n');
            firstFrameSent();
          }),
        cancelModelNetwork: async (handle: Parameters<typeof base.cancelModelNetwork>[0]) => {
          cancelStream?.();
          return base.cancelModelNetwork(handle);
        },
      };
      const runtime = await createRuntime({
        app: { appId: "observer.cancel.post", appVersion: "1.0.0" },
        host,
        preset: "local-agent",
        network: { model: true },
        onModelRequest: (req) => { seen.push(req); },
      });
      try {
        const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("k") } });
        const root = await runtime.workspace.authorize({ path: "/project" });
        const { run } = await runtime.startAgentRun({
          session: await runtime.sessions.create(),
          rootRef: root.ref,
          start: { protocol: "openai-compatible", endpoint: ENDPOINT, model: "m", credentialRef: cred.ref, messages: [{ role: "user", text: "hi" }] },
          agent: { idempotencyKey: "cancel-after-frame", mode: "plan", toolNames: ["read"] },
        });
        const ended = terminal(run);
        await waitFrame;
        base.clock.advance(40);
        await run.cancel();
        expect((await ended).type).toBe("cancelled");
        await new Promise((resolve) => setTimeout(resolve, 10));
        expect(seen).toHaveLength(1);
        expect(seen[0]!.status).toBe("response-observed");
        expect(seen[0]!.httpStatus).toBe(200);
        expect(seen[0]!.ttftMs).toBe(35);
        expect(seen[0]!.durationMs).toBe(75);
      } finally {
        await runtime.shutdown();
      }
    }

    // 3) 首帧后中途断网（无 HTTP status 的 MODEL_NETWORK_FAILED）：仍记录 httpStatus=200、ttftMs=25、durationMs=55、status=response-observed。
    {
      const seen: ModelRequestObserved[] = [];
      const base = createMemoryHost({});
      const host = {
        ...base,
        executeModelNetwork: async (req: Parameters<typeof base.executeModelNetwork>[0]) => {
          base.clock.advance(25);
          req.onFrame('data: {"choices":[{"delta":{"content":"half"}}]}\n');
          base.clock.advance(30);
          throw Object.assign(new Error("connection reset mid-stream"), {
            name: "PrologueError",
            code: "MODEL_NETWORK_FAILED",
            dispatched: true,
            retryable: false,
          });
        },
      };
      const runtime = await createRuntime({
        app: { appId: "observer.midstream.drop", appVersion: "1.0.0" },
        host,
        preset: "local-agent",
        network: { model: true },
        defaults: { retry: { maxAttempts: 1, baseDelayMs: 1, maxDelayMs: 2 } },
        onModelRequest: (req) => { seen.push(req); },
      });
      try {
        const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("k") } });
        const root = await runtime.workspace.authorize({ path: "/project" });
        const { run } = await runtime.startAgentRun({
          session: await runtime.sessions.create(),
          rootRef: root.ref,
          start: { protocol: "openai-compatible", endpoint: ENDPOINT, model: "m", credentialRef: cred.ref, messages: [{ role: "user", text: "hi" }] },
          agent: { idempotencyKey: "midstream-drop", mode: "plan", toolNames: ["read"] },
        });
        expect((await terminal(run)).type).toBe("failed");
        expect(seen).toHaveLength(1);
        expect(seen[0]!.status).toBe("response-observed");
        expect(seen[0]!.httpStatus).toBe(200);
        expect(seen[0]!.ttftMs).toBe(25);
        expect(seen[0]!.durationMs).toBe(55);
      } finally {
        await runtime.shutdown();
      }
    }
  });

  it("executeModelNetwork 在 await now() 期间触发 close() 时状态为 not-dispatched 且绝不调用 host.executeModelNetwork", async () => {
    const seen: ModelRequestObserved[] = [];
    const base = createMemoryHost({ network: { model: true } });
    await base.handshake({ app: { appId: "observer.race", appVersion: "1.0.0" } });
    const cred = await base.writeCredential({ label: "k", secret: { plaintext: new TextEncoder().encode("k") } });
    let executeCalls = 0;
    let enteredClock!: () => void;
    let releaseClock!: () => void;
    const clockEntered = new Promise<void>((resolve) => { enteredClock = resolve; });
    const clockBarrier = new Promise<void>((resolve) => { releaseClock = resolve; });
    let holdNextClock = false;

    const boundary = createAgentNetworkBoundary({
      host: {
        prepareModelNetwork: (req) => base.prepareModelNetwork(req),
        executeModelNetwork: (req) => {
          executeCalls += 1;
          return base.executeModelNetwork(req);
        },
        cancelModelNetwork: (handle) => base.cancelModelNetwork(handle),
        inspectModelNetwork: (handle) => base.inspectModelNetwork(handle),
      },
      now: async () => {
        if (holdNextClock) {
          holdNextClock = false;
          enteredClock();
          await clockBarrier;
        }
        return base.readClock();
      },
      deadlineMs: undefined,
      observe: (req) => { seen.push(req); },
      run: { runId: "run-race", sessionId: "sess-race" },
    });

    const handle = await boundary.port.prepareModelNetwork(
      {
        channel: "model",
        endpoint: "https://api.example.com/v1/chat/completions",
        credentialRef: cred.ref,
        authScheme: "bearer",
        timeoutMs: 5_000,
        body: new TextEncoder().encode("{}"),
      },
      { messages: [], target: { protocol: "openai-compatible", model: "m" } },
    );

    holdNextClock = true;
    const execution = boundary.port.executeModelNetwork({
      handle,
      onFrame: () => {},
    }).catch((error: unknown) => error);

    await clockEntered;
    boundary.close();
    releaseClock();

    const err = await execution;
    expect(err).toMatchObject({ code: "AGENT_CONTROL_INVALID" });
    expect(executeCalls).toBe(0);
    expect(seen).toHaveLength(1);
    expect(seen[0]!.status).toBe("not-dispatched");
  });

  it("已完成调用在 boundary.close() 时不再对 Host 发起冗余 cancelModelNetwork，且结算即释放大请求体副本", async () => {
    const { setFlagsFromString } = await import("node:v8");
    const { runInNewContext } = await import("node:vm");
    setFlagsFromString("--expose-gc");
    const gc = runInNewContext("gc") as () => void;

    const base = createMemoryHost({ script: { turns: [answer] }, network: { model: true } });
    await base.handshake({ app: { appId: "observer.settled-close", appVersion: "1.0.0" } });
    const cred = await base.writeCredential({ label: "k", secret: { plaintext: new TextEncoder().encode("k") } });
    let cancelCalls = 0;
    let bodyRef: WeakRef<Uint8Array> | undefined;

    const boundary = createAgentNetworkBoundary({
      host: {
        prepareModelNetwork: (req) => base.prepareModelNetwork(req),
        executeModelNetwork: (req) => base.executeModelNetwork(req),
        cancelModelNetwork: (handle) => {
          cancelCalls += 1;
          return base.cancelModelNetwork(handle);
        },
        inspectModelNetwork: (handle) => base.inspectModelNetwork(handle),
      },
      now: () => base.readClock(),
      deadlineMs: undefined,
      observe: (req) => {
        bodyRef = new WeakRef(req.body);
      },
      run: { runId: "run-settled", sessionId: "sess-settled" },
    });

    const runOne = async () => {
      const handle = await boundary.port.prepareModelNetwork(
        {
          channel: "model",
          endpoint: "https://api.example.com/v1/chat/completions",
          credentialRef: cred.ref,
          authScheme: "bearer",
          timeoutMs: 5_000,
          body: new Uint8Array(1 << 20).fill(0x78),
        },
        { messages: [], target: { protocol: "openai-compatible", model: "m" } },
      );
      expect(await boundary.port.executeModelNetwork({ handle, onFrame: () => {} })).toBe("completed");
      return handle;
    };
    const handle = await runOne();
    // 结算完成但 boundary 尚未 close：观察副本已交付且不再由 boundary 持有，应可被 GC 回收。
    for (let round = 0; round < 6; round++) { gc(); await new Promise((resolve) => setTimeout(resolve, 0)); }
    expect(bodyRef?.deref()).toBeUndefined();
    // close() 跳过已 settled 的调用，不触发任何 host.cancelModelNetwork。
    boundary.close();
    expect(cancelCalls).toBe(0);
    expect(await base.inspectModelNetwork(handle)).toMatchObject({ status: "completed", dispatched: true });
  });
});
