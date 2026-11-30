import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { createRuntime, type CreateRuntimeInput } from "../src/index.js";
import { createNodeHost } from "../src/node.js";
const png = Buffer.from([137,80,78,71,13,10,26,10]);
const app = { appId: "prologue.bounded-inference", appVersion: "1.0.0" };
type Handler = (request: IncomingMessage, response: ServerResponse, body: Record<string, unknown>) => void;
async function fixture(handler: Handler, config?: CreateRuntimeInput["config"], beforeModelDispatch?: () => Promise<void>) {
  const home = mkdtempSync(join(tmpdir(), "prologue-bounded-"));
  const seen: { url: string; headers: IncomingMessage["headers"]; body: Record<string, unknown> }[] = [];
  const server = createServer(async (request, response) => {
    let raw = ""; for await (const bytes of request) raw += bytes;
    const body = raw ? JSON.parse(raw) : {};
    seen.push({ url: request.url!, headers: request.headers, body }); handler(request, response, body);
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const bound = server.address(); if (!bound || typeof bound === "string") throw new Error("No endpoint");
  const origin = `http://127.0.0.1:${bound.port}`;
  const host = createNodeHost({ storageRoot: home, ...(beforeModelDispatch ? { beforeModelDispatch } : {}) });
  const runtime = await createRuntime({ app, host, network: { model: true, loopback: true }, ...(config ? { config } : {}) });
  const credentialRef = (await runtime.credentials.write({ label: "fixture", secret: { plaintext: new TextEncoder().encode("synthetic-key") } })).ref;
  return { runtime, host, seen, origin, credentialRef, async close() { await runtime.shutdown(); server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); rmSync(home, { recursive: true, force: true }); } };
}
const json = (response: ServerResponse, body: unknown) => { response.writeHead(200, { "content-type": "application/json" }); response.end(JSON.stringify(body)); };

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
    expect(f.seen[1]!.headers["x-api-key"]).toBeUndefined();
    expect(f.seen[1]!.body).toEqual({});
    await f.runtime.images.generate({ ...request, auth: "none" });
    expect(f.seen[2]!.headers.authorization).toBeUndefined();
    await expect(f.runtime.images.generate({ ...request, endpoint: "https://example.com/images", auth: "none" })).rejects.toMatchObject({ code: "MODEL_NETWORK_FAILED" });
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
    expect(f.seen).toHaveLength(0);
  } finally { release.resolve(); await f.close(); }
});
