import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { createRuntime, OPENAI_IMAGES, TAVILY, type CreateRuntimeInput, type ModelEvent } from "../src/index.js";
import { createNodeHost } from "../src/node.js";
const png = Buffer.from([137,80,78,71,13,10,26,10]);
const app = { appId: "prologue.bounded-inference", appVersion: "1.0.0" };
type Handler = (request: IncomingMessage, response: ServerResponse, body: Record<string, unknown>) => void;
async function fixture(handler: Handler, config?: CreateRuntimeInput["config"], beforeModelDispatch?: () => Promise<void>, allowSearch = false, observe?: (host: ReturnType<typeof createNodeHost>) => void,
  adapters?: Pick<CreateRuntimeInput, "typeSafeAdapters" | "slots" | "imageAdapters">) {
  const home = mkdtempSync(join(tmpdir(), "prologue-bounded-"));
  const seen: { url: string; headers: IncomingMessage["headers"]; body: Record<string, unknown> }[] = [];
  const server = createServer(async (request, response) => {
    let raw = ""; for await (const bytes of request) raw += bytes;
    const body = raw.startsWith("{") ? JSON.parse(raw) : {};
    seen.push({ url: request.url!, headers: request.headers, body }); handler(request, response, body);
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const bound = server.address(); if (!bound || typeof bound === "string") throw new Error("No endpoint");
  const origin = `http://127.0.0.1:${bound.port}`;
  const host = createNodeHost({ storageRoot: home, ...(allowSearch && { network: { allowedPrivateHosts: [`127.0.0.1:${bound.port}`] } }), ...(beforeModelDispatch ? { beforeModelDispatch } : {}) });
  observe?.(host);
  const runtime = await createRuntime({ app, host, preset: "local-agent", posture: { sandbox: "workspace-write" },
    rules: [{ source: "user", effect: "allow", match: { what: "tool" } },
      { source: "user", effect: "allow", kinds: ["exec", "external_send"] }], network: { model: true, web: allowSearch, loopback: true }, ...(config ? { config } : {}),
    ...adapters,
    webSearchAdapters: [{ ...TAVILY, protocol: "get-query", method: "GET", authScheme: "none",
      buildBody: ({ request }) => ({ bytes: new Uint8Array(), query: { q: request.query } }) }] });
  const credentialRef = (await runtime.credentials.write({ label: "fixture", secret: { plaintext: new TextEncoder().encode("synthetic-key") } })).ref;
  return { runtime, host, seen, origin, credentialRef, async close() { await runtime.shutdown(); server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); rmSync(home, { recursive: true, force: true }); } };
}
const json = (response: ServerResponse, body: unknown) => { response.writeHead(200, { "content-type": "application/json" }); response.end(JSON.stringify(body)); };

it.each(["openai-images", "local-images"])("explicitly accepting no images avoids dispatch for %s", async protocol => {
  const f = await fixture((_, response) => json(response, { data: [{ b64_json: png.toString("base64") }] }),
    { model: { images: { maxImages: 0 } } }, undefined, false, undefined, {
      imageAdapters: [{ ...OPENAI_IMAGES, protocol: "local-images", readOutcome: () => ({
        images: [{ bytes: png, mediaType: "image/png" }], revisedPrompt: undefined,
        spend: { amount: undefined, currency: undefined, tokens: undefined },
      }) }],
    });
  try {
    await expect(f.runtime.images.generate({ protocol, endpoint: f.origin + "/images", model: "image", prompt: "draw", credentialRef: f.credentialRef }))
      .rejects.toMatchObject({ code: "MODEL_REQUEST_INVALID" });
    expect(f.seen).toHaveLength(0);
  } finally { await f.close(); }
});

it("the application receipt size leaves the requested count intact", async () => {
  const f = await fixture((_, response) => json(response, { data: Array(3).fill({ b64_json: png.toString("base64") }) }),
    { model: { images: { maxImages: 1 } } });
  try {
    const result = await f.runtime.images.generate({ protocol: "openai-images", endpoint: f.origin + "/images", n: 3,
      model: "image", prompt: "draw", credentialRef: f.credentialRef });
    expect(f.seen[0]!.body.n).toBe(3);
    expect(result.images).toHaveLength(1);
    expect((await f.runtime.resources.readChunk(result.images[0]!, 0)).bytes).toEqual(new Uint8Array(png));
  } finally { await f.close(); }
});

it("Gemini receives the requested image count in one user message, even when it returns fewer images", async () => {
  const f = await fixture((_, response) => json(response, { candidates: [{ content: { parts: [{
    inlineData: { data: png.toString("base64"), mimeType: "image/png" },
  }] } }] }));
  try {
    const result = await f.runtime.images.generate({ protocol: "gemini", endpoint: f.origin + "/images",
      model: "image", prompt: "  white sails  ", n: 3, size: "800x600", aspectRatio: "4:3", seed: 0, credentialRef: f.credentialRef });
    expect(f.seen).toHaveLength(1);
    expect(f.seen[0]!.body).toEqual({
      contents: [{ role: "user", parts: [{ text: "  white sails  " }, { text: expect.stringContaining("3") }, { text: expect.stringContaining("800x600") }] }],
      generationConfig: { responseModalities: ["TEXT", "IMAGE"], imageConfig: { aspectRatio: "4:3" }, seed: 0 },
    });
    expect(result.images).toHaveLength(1);
    expect((await f.runtime.resources.readChunk(result.images[0]!, 0)).bytes).toEqual(new Uint8Array(png));
  } finally { await f.close(); }
});

it("OpenAI image bytes and Gemini native parts use one Runtime with real Host auth and resource receipts", async () => {
  const f = await fixture((request, response) => request.url === "/openai"
    ? json(response, { data: Array.from({ length: 5 }, (_, i) => i === 4 ? { b64_json: "invalid" } : { b64_json: png.toString("base64") }) })
    : json(response, { candidates: [{ content: { parts: [{ thought: true, inlineData: { data: "invalid" } }, { inline_data: { data: png.toString("base64"), mime_type: "image/png" } }] } }] }), { model: { images: { maxImages: 4 } } });
  try {
    const first = await f.runtime.images.generate({ protocol: "openai-images", endpoint: f.origin + "/openai", model: "image", prompt: "draw", credentialRef: f.credentialRef });
    expect(first.images).toHaveLength(4);
    expect(f.seen[0]!.body).toEqual({ model: "image", prompt: "draw" });
    expect(f.seen[0]!.headers.authorization).toBe("Bearer synthetic-key");
    expect((await f.runtime.resources.readChunk(first.images[0]!, 0)).bytes).toEqual(new Uint8Array(png));
    const second = await f.runtime.images.generate({ protocol: "gemini", endpoint: f.origin + "/gemini", model: "gemini", prompt: "draw", aspectRatio: "16:9", credentialRef: f.credentialRef });
    expect(second.images).toHaveLength(1);
    expect(f.seen[1]!.headers["x-goog-api-key"]).toBe("synthetic-key");
    expect(f.seen[1]!.headers.authorization).toBeUndefined();
    expect(f.seen[1]!.body).toMatchObject({ generationConfig: { responseModalities: ["TEXT", "IMAGE"], imageConfig: { aspectRatio: "16:9" } } });
  } finally { await f.close(); }
});

it("URL results are downloaded by Host without model credentials; local unauthenticated generation is explicit", async () => {
  let origin = "";
  const f = await fixture((request, response) => {
    if (request.url === "/file") { response.writeHead(200, { "content-type": "image/png" }); response.end(png); }
    else json(response, { data: [{ url: origin + "/file" }] });
  }); origin = f.origin;
  try {
    const request = { protocol: "openai-images", endpoint: f.origin + "/generate", model: "image", prompt: "draw" };
    const receipt = await f.runtime.images.generate({ ...request, credentialRef: f.credentialRef });
    expect(receipt.images).toHaveLength(1);
    expect(f.seen[1]!.headers.authorization).toBeUndefined();
    expect(f.runtime.usageEntries({ sinceMs: 1 })).toHaveLength(1);
    expect(f.seen[1]!.headers["x-api-key"]).toBeUndefined();
    expect(f.seen[1]!.body).toEqual({});
    await f.runtime.images.generate({ ...request, auth: "none" });
    expect(f.seen[2]!.headers.authorization).toBeUndefined();
    await expect(f.runtime.images.generate({ ...request, endpoint: "https://example.com/images", auth: "none" })).rejects.toMatchObject({ code: "MODEL_NETWORK_FAILED" });
    expect(f.runtime.usageEntries()).toHaveLength(2);
    expect(f.seen).toHaveLength(4);
  } finally { await f.close(); }
});

it("image URL redirects are re-checked every hop; metadata and another loopback origin never receive downloads", async () => {
  let origin = "", target = "/hop";
  const f = await fixture((request, response) => {
    if (request.url === "/hop") { response.writeHead(302, { location: origin + "/to-metadata" }); response.end(); }
    else if (request.url === "/to-metadata") { response.writeHead(302, { location: "https://169.254.169.254/latest/meta-data" }); response.end(); }
    else if (request.url === "/to-other-loopback") { response.writeHead(302, { location: "http://127.0.0.1:1/file" }); response.end(); }
    else if (request.url === "/to-file") { response.writeHead(302, { location: origin + "/file" }); response.end(); }
    else if (request.url === "/file") { response.writeHead(200, { "content-type": "image/png" }); response.end(png); }
    else json(response, { data: [{ url: target === "other" ? "http://127.0.0.1:1/file" : origin + target }] });
  }); origin = f.origin;
  try {
    const request = { protocol: "openai-images", endpoint: f.origin + "/generate", model: "image", prompt: "draw", credentialRef: f.credentialRef };
    // 第一跳（同一来源）照常跟过去；第二跳把下载引到云元数据地址：在那一跳拒，一个字节都不发过去。
    // 「`/to-metadata` 被请求过」区分新旧行为：本刀之前（main 上）改图下载遇到第一个 3xx 就拒，根本走不到它。
    await expect(f.runtime.images.generate(request)).rejects.toMatchObject({ code: "NETWORK_TARGET_DENIED" });
    expect(f.seen.map(row => row.url)).toEqual(["/generate", "/hop", "/to-metadata"]);
    target = "/to-other-loopback";
    await expect(f.runtime.images.generate(request)).rejects.toMatchObject({ code: "NETWORK_TARGET_DENIED" });
    target = "other";
    await expect(f.runtime.images.generate(request)).rejects.toMatchObject({ code: "NETWORK_TARGET_DENIED" });
    expect(f.runtime.resources.publishedBytes).toBe(0);
    // 同一个来源上的跳转：每一跳过闸后照常下载，仍然不带钥匙。
    target = "/to-file";
    const receipt = await f.runtime.images.generate(request);
    expect(receipt.images).toHaveLength(1);
    const file = f.seen.find(row => row.url === "/file");
    expect(file?.headers.authorization).toBeUndefined();
  } finally { await f.close(); }
});

it("bounded structured TypeSafe retains native question/results and safe HTTP status", async () => {
  const body = { model: "native-reported", answers: { color: { choice: "blue", probabilities: { blue: 0.9 }, confidence: 0.9 } }, usage: { input_tokens: 12, output_tokens: 3 } };
  const f = await fixture((request, response) => { if (request.url === "/fail") { response.writeHead(401); response.end("private credential text"); } else json(response, body); });
  try {
    const input = { protocol: "typesafe" as const, endpoint: f.origin + "/systemone", credentialRef: f.credentialRef, model: "requested", state: "a blue object", questions: { color: { type: "choice", criteria: { blue: "blue" } } } };
    expect(await f.runtime.typesafe.evaluate(input)).toEqual(body);
    expect(f.seen[0]!.body).toEqual({ model: input.model, state: input.state, questions: input.questions });
    expect(f.seen[0]!.body).not.toHaveProperty("messages");
    await expect(f.runtime.typesafe.evaluate({ ...input, endpoint: f.origin + "/fail" })).rejects.toMatchObject({ code: "MODEL_HTTP_ERROR", status: 401 });
    expect(f.runtime.usageEntries({ sinceMs: 1 }).map(e => e.receipt.input.source)).toEqual(["reported", "unknown"]);
    expect(f.seen).toHaveLength(2);
  } finally { await f.close(); }
});

it("declared/streamed response bounds, decoded image bounds and MIME mismatch fail without resources", async () => {
  let mode = "declared";
  const f = await fixture((_request, response) => {
    if (mode === "declared") { response.writeHead(200, { "content-length": "10000" }); response.end("small"); }
    else if (mode === "streamed") { response.writeHead(200); response.write("x".repeat(600)); response.end(); }
    else if (mode === "decoded") json(response, { data: [{ b64_json: Buffer.concat([png, Buffer.alloc(70)]).toString("base64") }] });
    else json(response, { candidates: [{ content: { parts: [{ inlineData: { data: png.toString("base64"), mimeType: "image/jpeg" } }] } }] });
  }, { model: { images: { maxResponseBytes: 512, maxImageBytes: 64 } } });
  try {
    for (const value of ["declared", "streamed", "decoded", "mime"]) {
      mode = value;
      await expect(f.runtime.images.generate({ protocol: value === "mime" ? "gemini" : "openai-images", endpoint: f.origin + "/image", model: "image", prompt: "draw", credentialRef: f.credentialRef })).rejects.toMatchObject({ code: "MODEL_RESPONSE_INVALID" });
      expect(f.runtime.resources.publishedBytes).toBe(0);
    }
  } finally { await f.close(); }
});

it("multi-megabyte image decoding remains bounded without recursive regular-expression overflow", async () => {
  const large = Buffer.concat([png, Buffer.alloc(2 * 1024 * 1024)]);
  const f = await fixture((_request, response) => json(response, { data: [{ b64_json: large.toString("base64") }] }));
  try {
    const result = await f.runtime.images.generate({ protocol: "openai-images", endpoint: f.origin + "/image", model: "image", prompt: "draw", credentialRef: f.credentialRef });
    expect(f.runtime.resources.inspect(result.images[0]!)?.byteLength).toBe(large.length);
  } finally { await f.close(); }
});

it("abort and Runtime shutdown cancel actual pending native requests without publishing late results", async () => {
  let entered = Promise.withResolvers<void>();
  const f = await fixture(() => entered.resolve());
  try {
    const controller = new AbortController();
    const request = { protocol: "openai-images", endpoint: f.origin + "/image", model: "image", prompt: "draw", credentialRef: f.credentialRef };
    const pending = f.runtime.images.generate({ ...request, signal: controller.signal });
    const rejected = expect(pending).rejects.toMatchObject({ name: "AbortError" });
    await entered.promise; controller.abort(); await rejected;
    expect(f.runtime.resources.publishedBytes).toBe(0);
    entered = Promise.withResolvers<void>();
    const judgment = f.runtime.typesafe.evaluate({ protocol: "typesafe", endpoint: f.origin + "/judgment", model: "native", state: "state", questions: { q: {} }, credentialRef: f.credentialRef });
    const closed = expect(judgment).rejects.toMatchObject({ name: "AbortError" });
    expect(f.runtime.usageEntries({ sinceMs: 1 }).map(e => e.receipt.cost.source)).toEqual(["unknown"]);
    await entered.promise; await f.runtime.shutdown(); await closed;
  } finally { await f.close(); }
});

it("final Host dispatch guard runs after preparation and denies without sending model bytes", async () => {
  const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>(); let revoked = false;
  const f = await fixture((_request, response) => json(response, { answers: {} }), undefined, async () => { entered.resolve(); await release.promise; if (revoked) throw new Error("revoked"); });
  try {
    const pending = f.runtime.typesafe.evaluate({ protocol: "typesafe", endpoint: f.origin + "/judgment", model: "native", state: "private source", questions: { q: {} }, credentialRef: f.credentialRef });
    const rejected = expect(pending).rejects.toThrow("revoked");
    await entered.promise; revoked = true; release.resolve(); await rejected;
    expect(f.runtime.usageEntries()).toEqual([]);
    expect(f.seen).toHaveLength(0);
  } finally { release.resolve(); await f.close(); }
});

it("structured and media calls honor the same actual runtime token ceiling, including after a priced call", async () => {
  const f = await fixture((_request, response) => json(response, { answers: {}, usage: { input_tokens: 10, output_tokens: 4 } }),
    { model: { tokenBudget: 14, priceEstimator: ({ protocol }) => protocol === "typesafe" ? { currency: "USD", input: 2, output: 5 } : undefined } }, undefined, true);
  try {
    const request = { endpoint: f.origin + "/paid", credentialRef: f.credentialRef, model: "fixture" };
    const judgment = { ...request, protocol: "typesafe" as const, state: "value", questions: { q: {} } };
    await f.runtime.typesafe.evaluate(judgment);
    expect(f.runtime.usage.spentTokens).toBe(14);
    const audio = f.runtime.resources.stage({ mediaKind: "binary", byteLength: 4, label: "audio" });
    audio.write(Uint8Array.from([0xff, 0xfb, 0x90, 0x00]));
    const ref = audio.publish().ref;
    const results = await Promise.allSettled([
      f.runtime.typesafe.evaluate(judgment),
      f.runtime.images.generate({ ...request, protocol: "openai-images", prompt: "draw" }),
      f.runtime.speech.speak({ ...request, protocol: "openai-speech", text: "speak" }),
      f.runtime.speech.transcribe({ ...request, protocol: "openai-transcriptions", audio: ref }),
      f.runtime.webSearch.search({ ...request, protocol: "tavily", query: "look" }),
    ]);
    expect(f.seen).toHaveLength(1);
    for (const item of results) expect(item).toMatchObject({ status: "rejected", reason: { code: "MODEL_BUDGET_EXCEEDED" } });
    expect(f.runtime.usageEntries({ sinceMs: 1 }).map(e => e.receipt.cost)).toEqual([
      { source: "estimated", currency: "USD", amount: 0.00004 },
    ]);
  } finally { await f.close(); }
});

it("image total tokens count once without fabricating a split", async () => {
  const f = await fixture((_request, response) => json(response, { data: [{ b64_json: png.toString("base64") }],
    usage: { total_tokens: 77 } }), { model: { tokenBudget: 77 } });
  try {
    const request = { protocol: "openai-images", endpoint: f.origin + "/image", credentialRef: f.credentialRef, model: "fixture", prompt: "draw" };
    await f.runtime.images.generate(request);
    expect(f.runtime.usage.spentTokens).toBe(77);
    expect(f.runtime.usageEntries({ sinceMs: 1 })[0]?.receipt).toMatchObject({
      total: { source: "reported", tokens: 77 }, input: { source: "unknown" }, output: { source: "unknown" },
    });
    await expect(f.runtime.images.generate(request)).rejects.toMatchObject({ code: "MODEL_BUDGET_EXCEEDED" });
    expect(f.seen).toHaveLength(1);
  } finally { await f.close(); }
});

it("a parse error after dispatch still counts as a business request", async () => {
  const f = await fixture((_request, response) => json(response, { data: [] }));
  try {
    await expect(f.runtime.images.generate({ protocol: "openai-images", endpoint: f.origin + "/image",
      credentialRef: f.credentialRef, model: "fixture", prompt: "draw" })).rejects.toMatchObject({ code: "MODEL_RESPONSE_INVALID" });
    expect(f.seen).toHaveLength(1);
    expect(f.runtime.usageEntries({ sinceMs: 1 }).map(e => e.receipt.cost.source)).toEqual(["unknown"]);
  } finally { await f.close(); }
});

it("a paid GET is not an image download, and a rejected web call still settles", async () => {
  const f = await fixture((request, response) => {
    if (request.url === "/fail") { response.writeHead(403); response.end("forbidden"); }
    else json(response, { results: [] });
  }, undefined, undefined, true);
  try {
    const query = { protocol: "get-query", endpoint: f.origin + "/search", query: "one" };
    const found = await f.runtime.webSearch.search(query);
    expect(found.hits).toEqual([]);
    await expect(f.runtime.webSearch.search({ protocol: "tavily", endpoint: f.origin + "/fail",
      credentialRef: f.credentialRef, query: "two" })).rejects.toMatchObject({ code: "MODEL_HTTP_ERROR", status: 403 });
    expect(f.seen.map(e => e.url)).toEqual(["/search?q=one", "/fail"]);
    expect(f.runtime.usageEntries({ sinceMs: 1 })).toHaveLength(2);
  } finally { await f.close(); }
});

it("a suspended image dispatch cannot outlive another session spending the last token", async () => {
  const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
  let first = true;
  const f = await fixture((_request, response) => json(response, { answers: {}, usage: { input_tokens: 3, output_tokens: 2 } }),
    { model: { tokenBudget: 5 } }, async () => {
      if (!first) return;
      first = false;
      entered.resolve();
      await release.promise;
    });
  try {
    const target = { model: "image", endpoint: f.origin + "/image", credentialRef: f.credentialRef };
    const image = f.runtime.images.generate({ ...target, protocol: "openai-images", prompt: "draw" });
    const rejected = expect(image).rejects.toMatchObject({ code: "MODEL_BUDGET_EXCEEDED" });
    await entered.promise;
    await f.runtime.typesafe.evaluate({ ...target, protocol: "typesafe", endpoint: f.origin + "/judgment", state: "state", questions: { q: {} } });
    release.resolve();
    await rejected;
    expect(f.seen.map(e => e.url)).toEqual(["/judgment"]);
    expect(f.runtime.usageEntries()).toHaveLength(1);
  } finally { release.resolve(); await f.close(); }
});

async function imageTool(input: { promptTokens: number; hold?: boolean; script?: boolean }) {
  const entered = Promise.withResolvers<void>();
  const closed = Promise.withResolvers<void>();
  const f = await fixture((request, response) => {
    if (request.url === "/image") {
      entered.resolve();
      response.once("close", () => closed.resolve());
      if (!input.hold) json(response, { data: [{ b64_json: png.toString("base64") }], usage: { total_tokens: 19 } });
      return;
    }
    const delta = { tool_calls: [{ index: 0, id: "draw-one", type: "function",
      function: input.script
        ? { name: "run-script", arguments: JSON.stringify({ steps: [{ id: "picture", call: "generate-image", args: { prompt: { literal: "draw" } } }] }) }
        : { name: "generate-image", arguments: JSON.stringify({ prompt: "draw" }) } }] };
    response.writeHead(200, { "content-type": "text/event-stream" });
    response.end(`data: ${JSON.stringify({ usage: { prompt_tokens: input.promptTokens, completion_tokens: 1 },
      choices: [{ delta }] })}\n\ndata: [DONE]\n\n`);
  });
  try {
    f.runtime.images.useDefaults({ protocol: "openai-images", endpoint: f.origin + "/image", credentialRef: f.credentialRef, model: "pic" });
    const session = await f.runtime.sessions.create();
    const { run } = await f.runtime.startAgentRun({
      session, start: { protocol: "openai-compatible", model: "chat", credentialRef: f.credentialRef,
        endpoint: f.origin + "/chat", messages: [{ role: "user", text: "draw" }] },
      agent: { mode: "build", toolNames: input.script ? ["generate-image", "run-script"] : ["generate-image"], budget: { maxTokens: 20, maxTurns: 3 } },
    });
    const events: ModelEvent[] = [];
    const finished = new Promise<void>(resolve => run.subscribe(event => {
      events.push(event);
      if (["completed", "failed", "cancelled"].includes(event.type)) resolve();
    }));
    if (input.hold) {
      await Promise.race([entered.promise, finished]);
      expect(f.seen.map(e => e.url)).toEqual(["/chat", "/image"]);
      await run.cancel();
      await Promise.race([closed.promise, new Promise<void>((_, reject) => {
        const timer = setTimeout(() => reject(new Error("image was not cancelled")), 2000);
        void closed.promise.then(() => clearTimeout(timer));
      })]);
    }
    await finished;
    const charges = events.filter(e => e.type === "usage-recorded");
    expect((await session.replay(run.ref)).filter(e => e.type === "usage-recorded")).toEqual(charges);
    return { last: events.at(-1), charges, entries: f.runtime.usageEntries(), budget: f.runtime.usage,
      urls: f.seen.map(e => e.url), published: f.runtime.resources.publishedBytes };
  } finally { await f.close(); }
}

it("attributes a paid tool to the issuing run and stops before the next model call", async () => {
  const result = await imageTool({ promptTokens: 3 });
  expect(result.urls).toEqual(["/chat", "/image"]);
  expect(result.last).toMatchObject({ type: "failed", error: { code: "AGENT_BUDGET_EXCEEDED" } });
  expect(result.charges).toHaveLength(2);
  expect(result.charges[1]).toMatchObject({ toolCallId: "draw-one", receipt: { total: { tokens: 19 } } });
  expect(result.entries.map(e => e.receipt)).toEqual(result.charges.map(e => e.receipt));
  expect(result.budget.spentTokens).toBe(23);
});

it("the first model call can exhaust the run before it requests a paid tool", async () => {
  const result = await imageTool({ promptTokens: 19 });
  expect(result.urls).toEqual(["/chat"]);
  expect(result.last).toMatchObject({ type: "failed", error: { code: "AGENT_BUDGET_EXCEEDED" } });
  expect(result.charges).toHaveLength(1);
  expect(result.entries).toHaveLength(1);
  expect(result.published).toBe(0);
});

it("run cancellation closes the real image request and never publishes its result", async () => {
  const result = await imageTool({ promptTokens: 3, hold: true });
  expect(result.last?.type).toBe("cancelled");
  expect(result.entries).toHaveLength(2);
  expect(result.entries.at(-1)?.receipt.cost.source).toBe("unknown");
  expect(result.published).toBe(0);
});

it("bills a scripted image to the enclosing call and preserves that link in replay", async () => {
  const result = await imageTool({ promptTokens: 3, script: true });
  expect(result.urls).toEqual(["/chat", "/image"]);
  expect(result.charges[1]).toMatchObject({ toolCallId: "draw-one", receipt: { total: { tokens: 19 } } });
  expect(result.budget.spentTokens).toBe(23);
});

it.each(["run", "runtime", "uncapped", "inspection-error"])("a timed-out search awaiting dispatch inspection respects %s spending limits", async cap => {
  let searchId: string | undefined;
  const holding = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
  let chats = 0;
  const f = await fixture((request, response) => {
    if (request.url?.startsWith("/search")) return;
    if (request.url === "/ok") return json(response, { answers: {} });
    const delta = ++chats === 1 ? { tool_calls: [{ index: 0, id: "search-one", type: "function",
      function: { name: "web-search", arguments: JSON.stringify({ query: "find" }) } }] } : { content: "done" };
    response.writeHead(200, { "content-type": "text/event-stream" });
    response.end(`data: ${JSON.stringify({ usage: { prompt_tokens: 3, completion_tokens: 1, cost: { amount: 0.1, currency: "USD" } },
      choices: [{ delta }] })}\n\ndata: [DONE]\n\n`);
  }, { tool: { maxTimeoutMs: 250, quickTimeoutMs: 250 }, ...(cap === "runtime" && { model: { tokenBudget: 100 } }) },
  undefined, true, host => {
    const prepare = host.prepareModelNetwork.bind(host), inspect = host.inspectModelNetwork.bind(host);
    host.prepareModelNetwork = async input => {
      const handle = await prepare(input);
      if (input.endpoint.endsWith("/search")) searchId = handle.id;
      return handle;
    };
    host.inspectModelNetwork = async handle => {
      if (handle.id === searchId) {
        holding.resolve();
        if (cap === "inspection-error") throw new Error("Host cannot inspect this dispatched search");
        await release.promise;
      }
      return inspect(handle);
    };
  });
  try {
    f.runtime.webSearch.useDefaults({ protocol: "tavily", endpoint: f.origin + "/search", credentialRef: f.credentialRef });
    const session = await f.runtime.sessions.create();
    const { run } = await f.runtime.startAgentRun({
      session, start: { protocol: "openai-compatible", model: "chat", credentialRef: f.credentialRef,
        endpoint: f.origin + "/chat", messages: [{ role: "user", text: "search" }] },
      agent: { mode: "build", toolNames: ["web-search"], budget: { maxTurns: 2,
        ...((cap === "run" || cap === "inspection-error") && { maxCost: { amount: 1, currency: "USD" } }) } },
    });
    const end = new Promise<ModelEvent>(resolve => run.subscribe(e => {
      if (["completed", "failed", "cancelled"].includes(e.type)) resolve(e);
    }));
    expect(await Promise.race([holding.promise, end])).toBeUndefined();
    const last = await end;
    expect(f.seen.map(e => e.url)).toEqual(cap === "uncapped" ? ["/chat", "/search", "/chat"] : ["/chat", "/search"]);
    expect(last).toMatchObject(cap === "uncapped" ? { type: "completed" } : {
      type: "failed", error: { code: cap === "runtime" ? "MODEL_BUDGET_EXCEEDED" : "AGENT_BUDGET_EXCEEDED" },
    });
    release.resolve();
    await expect.poll(() => f.runtime.usageEntries().length).toBe(cap === "uncapped" ? 3 : 2);
    expect(f.runtime.usageEntries().at(-1)?.receipt.cost.source).toBe("unknown");
    if (cap === "runtime") {
      await f.runtime.typesafe.evaluate({ protocol: "typesafe", endpoint: f.origin + "/ok", model: "fixture",
        credentialRef: f.credentialRef, state: "state", questions: { q: {} } });
      expect(f.seen.map(e => e.url)).toEqual(["/chat", "/search", "/ok"]);
    }
  } finally { release.resolve(); await f.close(); }
});

it.each(["image", "judgment", "transcription", "oversize"])("retains reported usage from an invalid %s result", async kind => {
  const f = await fixture((_request, response) => json(response, { data: kind === "oversize" ? [{ b64_json: png.toString("base64") }] : [],
    usage: { total_tokens: 77, type: "tokens" } }), { model: { tokenBudget: 77, images: { maxImageBytes: 4 } } });
  try {
    const request = { endpoint: f.origin + "/infer", model: "fixture", credentialRef: f.credentialRef };
    const audio = f.runtime.resources.stage({ mediaKind: "binary", byteLength: 4, label: "audio" });
    audio.write(Uint8Array.from([0xff, 0xfb, 0x90, 0x00]));
    const ref = audio.publish().ref;
    const call = () => kind === "judgment" ? f.runtime.typesafe.evaluate({ ...request, protocol: "typesafe", state: "a", questions: { q: {} } })
      : kind === "transcription" ? f.runtime.speech.transcribe({ ...request, protocol: "openai-transcriptions", audio: ref })
      : f.runtime.images.generate({ ...request, protocol: "openai-images", prompt: "draw" });
    await expect(call()).rejects.toMatchObject({ code: "MODEL_RESPONSE_INVALID" });
    expect(f.runtime.usage.spentTokens).toBe(77);
    await expect(call()).rejects.toMatchObject({ code: "MODEL_BUDGET_EXCEEDED" });
    expect(f.seen).toHaveLength(1);
    expect(f.runtime.resources.publishedBytes).toBe(4);
  } finally { await f.close(); }
});

it("keeps Gemini image totals and actual token-based transcription figures", async () => {
  const f = await fixture((request, response) => {
    if (request.url === "/gemini") return json(response, { usageMetadata: { totalTokenCount: 17 },
      candidates: [{ content: { parts: [{ inlineData: { data: png.toString("base64"), mimeType: "image/png" } }] } }] });
    json(response, { text: "hello", usage: { type: "tokens", total_tokens: 59, input_tokens: 14, output_tokens: 45 } });
  }, { model: { priceEstimator: ({ protocol }) => protocol === "openai-transcriptions" ? { currency: "USD", input: 1, output: 2 } : undefined } });
  try {
    const request = { model: "fixture", credentialRef: f.credentialRef };
    const image = await f.runtime.images.generate({ ...request, endpoint: f.origin + "/gemini", protocol: "gemini", prompt: "draw" });
    const audio = f.runtime.resources.stage({ mediaKind: "binary", byteLength: 4, label: "audio" });
    audio.write(Uint8Array.from([0xff, 0xfb, 0x90, 0x00]));
    await f.runtime.speech.transcribe({ ...request, endpoint: f.origin + "/transcribe", protocol: "openai-transcriptions", audio: audio.publish().ref });
    expect(f.runtime.usage.spentTokens).toBe(76);
    expect(image.images).toHaveLength(1);
    expect(f.runtime.usageEntries().map(e => e.receipt)).toMatchObject([
      { total: { tokens: 17 }, output: { source: "unknown" } },
      { total: { tokens: 59 }, input: { tokens: 14 }, output: { tokens: 45 }, cost: { amount: 0.000104, source: "estimated" } },
    ]);
  } finally { await f.close(); }
});

it.each(["audio", "image", "mask"])("rechecks the exact %s ref at dispatch and publication", async kind => {
  let interrupt: (() => Promise<void>) | undefined;
  let atDispatch = true;
  const f = await fixture(async (request, response) => {
    if (!atDispatch) await interrupt!();
    const usage = { total_tokens: 13 };
    if (request.url === "/audio") json(response, { text: "hello", usage });
    else json(response, { data: [{ b64_json: png.toString("base64") }], usage });
  }, undefined, async () => { if (atDispatch) await interrupt!(); });
  const stage = (audio = false) => {
    const bytes = audio ? Uint8Array.from([0xff, 0xfb, 0x90, 0x00]) : png;
    const entry = f.runtime.resources.stage({ mediaKind: "binary", byteLength: bytes.length, label: "input" });
    entry.write(bytes);
    return entry.publish().ref;
  };
  try {
    for (const when of ["dispatch", "publication", "expiry"]) {
      atDispatch = when !== "publication";
      const source = stage(kind === "audio"), spare = stage(kind === "audio");
      const request = { endpoint: f.origin + "/" + kind, credentialRef: f.credentialRef, model: "fixture" };
      const transcribe = { ...request, protocol: "openai-transcriptions", audio: source };
      const image = { ...request, protocol: "openai-images", prompt: "paint", from: [kind === "mask" ? spare : source], ...(kind === "mask" && { mask: source }) };
      interrupt = async () => {
        if (when === "expiry") f.runtime.resources.expireAt(source, 1);
        else await f.runtime.resources.revoke(source);
        // Mutating the request object must not retarget the check after the bytes were bound.
        transcribe.audio = spare;
        if (kind === "mask") image.mask = spare;
        else image.from[0] = spare;
      };
      const before = f.runtime.resources.publishedBytes;
      const call = kind === "audio" ? f.runtime.speech.transcribe(transcribe) : f.runtime.images.generate(image);
      await expect(call).rejects.toMatchObject({ code: when === "expiry" ? "RESOURCE_EXPIRED" : "RESOURCE_NOT_PUBLISHED" });
      expect(f.runtime.resources.publishedBytes).toBe(before - (when === "expiry" ? 0 : kind === "audio" ? 4 : png.length));
      expect(f.seen.length).toBe(when === "dispatch" ? 0 : 1);
      expect(f.runtime.usage.spentTokens).toBe(when === "dispatch" ? 0 : 13);
      expect(f.runtime.usageEntries()).toHaveLength(when === "dispatch" ? 0 : 1);
    }
  } finally { await f.close(); }
});

it("does not fetch a generated URL after its original was withdrawn", async () => {
  const f = await fixture(async (request, response) => {
    if (request.url === "/output") { response.end(png); return; }
    await f.runtime.resources.revoke(source);
    json(response, { data: [{ url: f.origin + "/output" }], usage: { total_tokens: 5 } });
  });
  const entry = f.runtime.resources.stage({ mediaKind: "binary", byteLength: png.length, label: "original" });
  entry.write(png);
  const source = entry.publish().ref;
  try {
    await expect(f.runtime.images.generate({ endpoint: f.origin + "/image", credentialRef: f.credentialRef, model: "fixture",
      protocol: "openai-images", prompt: "edit", from: [source] })).rejects.toMatchObject({ code: "RESOURCE_NOT_PUBLISHED" });
    expect(f.seen.map(one => one.url)).toEqual(["/image"]);
    expect(f.runtime.usage.spentTokens).toBe(5);
    expect(f.runtime.resources.publishedBytes).toBe(0);
  } finally { await f.close(); }
});

it("selects a custom native question adapter and a replacement by protocol, without exposing credentials", async () => {
  const seen: string[][] = [];
  const adapter = (protocol: string): import("../src/index.js").TypeSafeAdapter => ({
    protocol,
    buildBody(input) {
      seen.push(Object.keys(input).sort());
      return new TextEncoder().encode(JSON.stringify({ route: protocol, subject: input.state, items: Object.keys(input.questions) }));
    },
    readOutcome(raw) { return { answers: { status: JSON.parse(raw).result } }; },
  });
  const f = await fixture((_req, res, body) => json(res, { result: body.route }), undefined, undefined, false, undefined,
    { typeSafeAdapters: [adapter("survey"), adapter("typesafe")] });
  const input = { endpoint: f.origin + "/form", credentialRef: f.credentialRef, model: "sample", state: "draft", questions: { ready: {} } };
  try {
    for (const protocol of ["survey", "typesafe"]) {
      expect(await f.runtime.typesafe.evaluate({ ...input, protocol })).toEqual({ answers: { status: protocol } });
      expect(f.seen.at(-1)!.body).toEqual({ route: protocol, subject: "draft", items: ["ready"] });
    }
    await expect(f.runtime.typesafe.evaluate({ ...input, protocol: "absent" })).rejects.toMatchObject({ code: "MODEL_PROTOCOL_UNSUPPORTED" });
    expect(f.seen).toHaveLength(2);
    expect(seen).toEqual([["model", "questions", "state"], ["model", "questions", "state"]]);
  } finally { await f.close(); }
  const off = await fixture((_req, res) => json(res, {}), undefined, undefined, false, undefined,
    { typeSafeAdapters: [adapter("survey")], slots: { "model-protocol": { implementation: "off", version: "1", disabled: true } } });
  try {
    for (const protocol of ["survey", "typesafe"]) {
      await expect(off.runtime.typesafe.evaluate({ ...input, protocol, credentialRef: off.credentialRef, endpoint: off.origin + "/form" }))
        .rejects.toMatchObject({ code: "RUNTIME_MODULE_UNAVAILABLE" });
    }
    expect(off.seen).toHaveLength(0);
    expect(seen).toHaveLength(2);
  } finally { await off.close(); }
});
