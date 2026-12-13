import { createServer, type IncomingMessage, type Server } from "node:http";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mkdtemp, rm } from "node:fs/promises";
import { describe, expect, it, afterEach } from "vitest";
import {
  BUILT_IN_ADAPTERS,
  createRuntime,
  prepareWire,
  collectRun,
  type ModelParams,
  type ModelEvent,
  type Run,
  type JsonSchema,
} from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import { testNodeHost } from "./support/node-host.js";

/**
 * 模型调用在真实 Node Host 上（本机 HTTP 模型）：推理力度到达线上、多张原图恰好送出一份、结构化结果先校验再发终态。
 * 每个顶层 describe 对应合并前的一个 `<名字>.live.test.ts`（名字即原文件名），同名的 `<名字>.test.ts` 是它在内存 Host 上的那一半。
 */

describe("model-reasoning-effort", () => {
  const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
  const ingress = (text: string) => ({ plaintext: new TextEncoder().encode(text) });

  /**
   * 一台**把请求体原样记下来**的本机服务。
   *
   * 这一刀要证明的只有一件事：内置 adapter 组出来的那份体，**在真实 Host、
   * 真实 socket 上到了对面**时字段还在、值还对。回什么不重要，所以回一帧
   * 就收。
   */
  function recorder(): Promise<{ server: Server; port: number; bodies: string[] }> {
    const bodies: string[] = [];
    const server = createServer((request: IncomingMessage, response) => {
      let raw = "";
      request.setEncoding("utf8");
      request.on("data", (chunk: string) => {
        raw += chunk;
      });
      request.on("end", () => {
        bodies.push(raw);
        response.writeHead(200, { "content-type": "text/event-stream" });
        response.write("data: [DONE]\n\n");
        response.end();
      });
    });
    return new Promise((resolve) => {
      server.listen(0, "127.0.0.1", () => {
        resolve({ server, port: (server.address() as { port: number }).port, bodies });
      });
    });
  }

  function adapterFor(protocol: "openai-compatible" | "anthropic-compatible") {
    const held = BUILT_IN_ADAPTERS.find((one) => one.protocol === protocol);
    if (held === undefined) throw new Error(`no built-in adapter for ${protocol}`);
    return held;
  }

  /** 只走公开入口：`prepareWire` 组体，Node Host 派出，本机回环显式打开。 */
  async function send(
    port: number,
    protocol: "openai-compatible" | "anthropic-compatible",
    params: ModelParams,
  ): Promise<void> {
    const host = testNodeHost();
    await createRuntime({
      app: APP,
      host,
      require: ["network"],
      network: { model: true, loopback: true },
    });
    const cred = await host.writeCredential({ label: "k", secret: ingress("sk-x") });
    const wired = prepareWire(
      adapterFor(protocol),
      { model: "m", messages: [{ role: "user", text: "hi" }], params },
      () => undefined,
    );
    const handle = await host.prepareModelNetwork({
      channel: "model",
      endpoint: `http://127.0.0.1:${port}/v1`,
      credentialRef: cred.ref,
      body: wired.body,
      authScheme: wired.authScheme,
      timeoutMs: 10_000,
    });
    await host.executeModelNetwork({ handle, onFrame: () => undefined });
  }

  describe("推理力度真的到了线上（真实 Node Host + 本机 HTTP）", () => {
    it("openai 兼容线：reasoning_effort 原样到达；不给就没有这个字段", async () => {
      const { server, port, bodies } = await recorder();
      try {
        await send(port, "openai-compatible", { reasoningEffort: "low" });
        await send(port, "openai-compatible", {});
        expect(bodies).toHaveLength(2);
        const set = JSON.parse(bodies[0] ?? "{}") as Record<string, unknown>;
        const omitted = JSON.parse(bodies[1] ?? "{}") as Record<string, unknown>;
        expect(set.reasoning_effort).toBe("low");
        expect("reasoning_effort" in omitted).toBe(false);
      } finally {
        server.close();
      }
    }, 30_000);

    it("anthropic 兼容线：output_config.effort 原样到达，thinking 同行不互相挤掉", async () => {
      const { server, port, bodies } = await recorder();
      try {
        await send(port, "anthropic-compatible", { reasoningEffort: "xhigh", thinking: "adaptive" });
        expect(bodies).toHaveLength(1);
        const body = JSON.parse(bodies[0] ?? "{}") as Record<string, unknown>;
        expect(body.output_config).toEqual({ effort: "xhigh" });
        expect(body.thinking).toEqual({ type: "adaptive" });
      } finally {
        server.close();
      }
    }, 30_000);
  });
});

describe("attachment-placeholders", () => {
  /**
   * 公开入口、真实 Node Host、真实 HTTP：一次调用带 11、21、50 张原图都发得出去。
   *
   * 以前序号没有结尾，`…-1` 是 `…-10` 的开头，Host 数到不止一处就整次拒发——带第 11 张起
   * 这次调用以 `MODEL_NETWORK_FAILED` 结束，本机模型一个请求都收不到。现在要看到的是：
   * 请求真的到了，体里每张图恰好一份，没有残留的占位串。
   */

  const APP = { appId: "prologue.attachments.live", appVersion: "0.1.0" };
  const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];
  /** 每张图字节都不同、长度相同：一张的 base64 不会是另一张的一段。 */
  const picture = (index: number) => Uint8Array.from([...SIGNATURE, index & 0xff, index >> 8, 7, 7]);
  const occurrences = (text: string, needle: string) => text.split(needle).length - 1;

  const closers: (() => Promise<void>)[] = [];
  afterEach(async () => {
    for (const close of closers.splice(0).reverse()) await close();
  });

  function ended(run: Run): Promise<ModelEvent> {
    return new Promise((resolve) => {
      const stop = run.subscribe((event) => {
        if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
          stop();
          resolve(event);
        }
      });
    });
  }

  async function fixture(n: number) {
    const home = mkdtempSync(join(tmpdir(), "prologue-attachments-live-"));
    closers.push(async () => rmSync(home, { recursive: true, force: true }));
    mkdirSync(join(home, "photos"));
    for (let index = 0; index < n; index += 1) writeFileSync(join(home, "photos", `${String(index)}.png`), picture(index));

    const bodies: string[] = [];
    const server = createServer(async (request, response) => {
      let body = "";
      for await (const chunk of request) body += chunk;
      bodies.push(body);
      response.writeHead(200, { "content-type": "text/event-stream" });
      response.end(
        `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: "seen" }, finish_reason: null }] })}\n\n` +
          `data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`,
      );
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (address === null || typeof address === "string") throw new Error("the model has no address");
    closers.push(async () => {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    });

    const runtime = await createRuntime({
      app: APP,
      host: createNodeHost({ storageRoot: join(home, "store") }),
      preset: "local-agent",
      require: ["resource.intake"],
      network: { model: true, loopback: true },
      // 一批默认最多 30 份；50 张放进同一批，看的是一次调用里的占位串，不是批次上限。
      config: { resource: { intake: { maxItemsPerBatch: 50 } } },
    });
    closers.push(() => runtime.shutdown().then(() => undefined));
    const root = await runtime.workspace.authorize({ path: home, posture: "read-only" });
    const batch = runtime.beginIntake(root.ref);
    const items = [];
    for (let index = 0; index < n; index += 1) items.push(await batch.add(`photos/${String(index)}.png`));
    await batch.publish();
    const credentialRef = (await runtime.credentials.write({ label: "fixture", secret: { plaintext: new TextEncoder().encode("synthetic") } })).ref;
    const session = await runtime.sessions.create();
    const run = await session.startRun({
      protocol: "openai-compatible",
      endpoint: `http://127.0.0.1:${String(address.port)}/v1/chat/completions`,
      credentialRef,
      model: "local-model",
      messages: [{ role: "user", text: "what are these?" }],
      attachments: items.map((item) => ({ ref: item.ref, as: "original" as const })),
    });
    return { run, bodies };
  }

  describe("一次调用带很多张原图：真实 Host 上每张恰好送出一份", () => {
    for (const n of [11, 21, 50]) {
      it(`${String(n)} 张原图：请求到了本机模型，每张图恰好一份、顺序不变，没有残留占位串`, async () => {
        const { run, bodies } = await fixture(n);
        const end = await ended(run);
        expect(end.type === "failed" ? end.error.code : end.type).toBe("completed");
        expect(bodies).toHaveLength(1);
        const body = bodies[0]!;
        expect(body).not.toContain("PROLOGUE-ATTACHMENT-");
        for (let index = 0; index < n; index += 1) {
          expect(occurrences(body, `data:image/png;base64,${Buffer.from(picture(index)).toString("base64")}"`)).toBe(1);
        }
        const sent = JSON.parse(body) as {
          messages: { role: string; content: { type: string; image_url?: { url: string } }[] }[];
        };
        // 模型收到的图按给定的顺序排：第 1 张在最前面。
        expect(
          sent.messages
            .at(-1)
            ?.content.filter((block) => block.type === "image_url")
            .map((block) => block.image_url?.url),
        ).toEqual(
          Array.from(
            { length: n },
            (_, index) => `data:image/png;base64,${Buffer.from(picture(index)).toString("base64")}`,
          ),
        );
      }, 20_000);
    }
  });
});

describe("bounded-run-results", () => {
  it("real Node Host validates local structured output before terminal publication, keeps receipts and cancels the original request", async () => {
    const home = await mkdtemp(join(tmpdir(), "prologue-collected-"));
    let text = '{"title":"ok"}', requests = 0, hold = false;
    const entered = Promise.withResolvers<void>();
    const server = createServer(async (request, response) => {
      for await (const _ of request) { /* consume request */ }
      requests++;
      if (hold) { entered.resolve(); return; }
      response.writeHead(200, { "content-type": "text/event-stream" });
      response.end(`data: ${JSON.stringify({ model: "reported-model", choices: [{ index: 0, delta: { content: text }, finish_reason: null }] })}\n\n` +
        `data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: "stop" }], usage: { prompt_tokens: 12, completion_tokens: 3 } })}\n\ndata: [DONE]\n\n`);
    });
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    const address = server.address(); if (!address || typeof address === "string") throw new Error("no endpoint");
    const runtime = await createRuntime({ app: { appId: "prologue.collected", appVersion: "1.0.0" },
      host: createNodeHost({ storageRoot: home }), network: { model: true, loopback: true } });
    try {
      const credentialRef = (await runtime.credentials.write({ label: "fixture", secret: { plaintext: new TextEncoder().encode("synthetic-key") } })).ref;
      const session = await runtime.sessions.create({ ephemeral: true });
      const schema: JsonSchema = { type: "object", required: ["title"], properties: { title: { type: "string", minLength: 1 } }, additionalProperties: false };
      const start = (shape = schema) => session.startRun({ protocol: "openai-compatible", model: "configured-model",
        endpoint: `http://127.0.0.1:${address.port}/v1/chat/completions`, credentialRef,
        messages: [{ role: "user", text: "return JSON" }], params: { structured: { mode: "local", schema: shape } } });
      const options = () => ({ signal: AbortSignal.timeout(10_000), maxTextChars: 1000, maxEvents: 100 });
      const successful = await start();
      const result = await collectRun(successful, options());
      expect(result).toMatchObject({ ref: successful.ref, state: "completed", text, reportedModels: ["reported-model"], usage: [{ input: { source: "reported", tokens: 12 }, output: { source: "reported", tokens: 3 } }] });
      expect(await collectRun(successful, options())).toEqual(result);
      expect(requests).toBe(1);
      text = '{"title":""}';
      const invalid = await start(), failed = await collectRun(invalid, options());
      expect(invalid.state).toBe("failed");
      expect(failed.terminal).toMatchObject({ type: "failed", error: { code: "MODEL_STRUCTURED_INVALID" } });
      expect(failed.usage).toHaveLength(1);
      expect(requests).toBe(2);
      await expect(start([] as unknown as JsonSchema)).rejects.toMatchObject({ code: "MODEL_STRUCTURED_UNSUPPORTED" });
      expect(requests).toBe(2);
      hold = true;
      const cancelled = await start(), controller = new AbortController();
      const pending = collectRun(cancelled, { ...options(), signal: controller.signal });
      const rejection = expect(pending).rejects.toMatchObject({ name: "AbortError" });
      await entered.promise; controller.abort(); await rejection;
      await cancelled.cancel();
      expect(cancelled.state).toBe("cancelled");
      expect(requests).toBe(3);
    } finally {
      await runtime.shutdown(); server.closeAllConnections();
      await new Promise<void>(resolve => server.close(() => resolve())); await rm(home, { recursive: true, force: true });
    }
  });
});

describe("one-shot-declared-tools", () => {
  it("real Node Host sends one declared tool with a forced choice on both protocol lines and returns its arguments as data", async () => {
    const home = await mkdtemp(join(tmpdir(), "prologue-declared-tools-"));
    const bodies: Record<string, unknown>[] = [];
    let args: Record<string, unknown> = { title: "ok" };
    const server = createServer(async (request, response) => {
      let raw = "";
      for await (const chunk of request) raw += String(chunk);
      bodies.push(JSON.parse(raw) as Record<string, unknown>);
      response.writeHead(200, { "content-type": "text/event-stream" });
      const json = JSON.stringify(JSON.stringify(args));
      response.end(request.url?.includes("messages")
        ? `data: {"type":"message_start","message":{"id":"m","model":"reported-a","usage":{"input_tokens":7,"output_tokens":1}}}\n\n` +
          `data: {"type":"content_block_start","index":0,"content_block":{"type":"tool_use","id":"toolu_1","name":"submit_answer","input":{}}}\n\n` +
          `data: {"type":"content_block_delta","index":0,"delta":{"type":"input_json_delta","partial_json":${json}}}\n\n` +
          `data: {"type":"content_block_stop","index":0}\n\ndata: {"type":"message_delta","delta":{"stop_reason":"tool_use"},"usage":{"output_tokens":4}}\n\n` +
          `data: {"type":"message_stop"}\n\n`
        : `data: {"model":"reported-o","choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"call_1","type":"function","function":{"name":"submit_answer","arguments":${json}}}]},"finish_reason":null}]}\n\n` +
          `data: {"choices":[{"index":0,"delta":{},"finish_reason":"tool_calls"}],"usage":{"prompt_tokens":7,"completion_tokens":4}}\n\ndata: [DONE]\n\n`);
    });
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    const address = server.address(); if (!address || typeof address === "string") throw new Error("no endpoint");
    const runtime = await createRuntime({ app: { appId: "prologue.declared-tools", appVersion: "1.0.0" },
      host: createNodeHost({ storageRoot: home }), network: { model: true, loopback: true } });
    try {
      const credentialRef = (await runtime.credentials.write({ label: "fixture", secret: { plaintext: new TextEncoder().encode("synthetic-key") } })).ref;
      const session = await runtime.sessions.create({ ephemeral: true });
      const schema: JsonSchema = { type: "object", required: ["title"], properties: { title: { type: "string", minLength: 1 } } };
      const tool = { name: "submit_answer", description: "Submit the answer.", parameters: schema };
      const options = () => ({ signal: AbortSignal.timeout(10_000), maxTextChars: 1000, maxEvents: 100 });
      for (const [protocol, path] of [["openai-compatible", "chat/completions"], ["anthropic-compatible", "messages"]] as const) {
        args = { title: "ok" };
        const start = () => session.startRun({ protocol, model: "configured-model", endpoint: `http://127.0.0.1:${address.port}/v1/${path}`,
          credentialRef, messages: [{ role: "user", text: "answer" }], tools: [tool], params: { toolChoice: "required", parallelToolCalls: false } });
        const done = await collectRun(await start(), options());
        expect(done).toMatchObject({ state: "completed", text: "", toolCalls: [{ name: "submit_answer", input: { title: "ok" } }] });
        expect(done.usage).toHaveLength(1);
        const sent = bodies.at(-1)!;
        expect(sent.tool_choice).toEqual(protocol === "openai-compatible" ? "required" : { type: "any", disable_parallel_tool_use: true });
        if (protocol === "openai-compatible") expect(sent.parallel_tool_calls).toBe(false);
        expect(JSON.stringify(sent.tools)).toContain('"required":["title"]');
        args = { title: "" };
        const bad = await collectRun(await start(), options());
        expect(bad.terminal).toMatchObject({ type: "failed", error: { code: "TOOL_ARGUMENTS_INVALID" } });
        expect(bad.toolCalls).toMatchObject([{ name: "submit_answer", input: { title: "" } }]);
        expect(bad.usage).toHaveLength(1);
      }
      expect(bodies).toHaveLength(4);
    } finally {
      await runtime.shutdown(); server.closeAllConnections();
      await new Promise<void>(resolve => server.close(() => resolve())); await rm(home, { recursive: true, force: true });
    }
  });
});
