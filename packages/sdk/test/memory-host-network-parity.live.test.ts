import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createRuntime, OPENAI_IMAGES } from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import type { PrologueHost } from "../src/host/core/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";

/*
 * 113-7 PL-35：内存 Host 的 GET 与改图下载和真 Node Host 同一份合同。原来内存 Host 见到 GET 或 `imageDownloadOf`
 * 一律报 `HOST_CAPABILITY_MISSING`，于是「回图片地址、再下载」那条路只能在真 Host 上测。下面同一组断言在两台上各跑一遍：
 * 真 Host 打本机回环服务，内存 Host 照脚本回帧。
 */

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const PIXEL = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

let server: Server, origin: string, storageRoot: string;

beforeAll(async () => {
  server = createServer((request, response) => {
    request.resume();
    request.on("end", () => {
      if (request.url === "/image") {
        response.writeHead(200, { "content-type": "image/png", "content-length": String(PIXEL.byteLength) });
        response.end(PIXEL);
        return;
      }
      response.writeHead(200, { "content-type": "application/json" });
      response.end("{\"ok\":true}");
    });
  });
  await new Promise<void>((resolve) => { server.listen(0, "127.0.0.1", resolve); });
  const address = server.address();
  origin = `http://127.0.0.1:${String(typeof address === "object" && address !== null ? address.port : 0)}`;
  storageRoot = mkdtempSync(join(tmpdir(), "memory-host-parity-"));
});

afterAll(async () => {
  await new Promise<void>((resolve) => { server.close(() => resolve()); });
  rmSync(storageRoot, { recursive: true, force: true });
});

async function hostOf(kind: "memory" | "node"): Promise<PrologueHost> {
  const host = kind === "node"
    ? createNodeHost({ storageRoot: join(storageRoot, String(Math.random())) })
    : createMemoryHost({ script: { turns: [{ frames: ["{\"ok\":true}"] }, { frames: [PIXEL] }, { frames: ["{\"ok\":true}"] }] } });
  await host.handshake({ app: APP });
  await host.allowNetwork({ model: true, web: true, mcp: true, loopback: true });
  return host;
}

const modelCall = (host: PrologueHost) => host.prepareModelNetwork({
  channel: "model", endpoint: `${origin}/v1/chat/completions`, body: new Uint8Array(8), timeoutMs: 10_000, authScheme: "none",
});

const download = (host: PrologueHost, parent: { id: string }, over: Record<string, unknown> = {}) => host.prepareModelNetwork({
  channel: "model", endpoint: `${origin}/image`, method: "GET", body: new Uint8Array(0), timeoutMs: 10_000,
  authScheme: "none", imageDownloadOf: parent, maxResponseBytes: 1024, ...over,
});

describe.each(["memory", "node"] as const)("%s Host：GET 与改图下载同一份合同", (kind) => {
  it("**改图下载认已完成的父调用，字节原样回来**（内存 Host 原来 `HOST_CAPABILITY_MISSING`）", async () => {
    const host = await hostOf(kind);
    const parent = await modelCall(host);
    expect(await host.executeModelNetwork({ handle: parent, onFrame: () => undefined })).toBe("completed");
    const handle = await download(host, parent);
    const received: Uint8Array[] = [];
    expect(await host.executeModelNetwork({ handle, onFrame: () => undefined, onBytes: (chunk) => received.push(chunk) })).toBe("completed");
    expect(Buffer.concat(received)).toEqual(Buffer.from(PIXEL));
    // 下载本身不能再当父调用。
    await expect(download(host, handle)).rejects.toMatchObject({ code: "MODEL_REQUEST_INVALID" });
  });

  it("**父调用还没完成、带了正文或钥匙、没给回包上限：当场拒，零出网**", async () => {
    const host = await hostOf(kind);
    const parent = await modelCall(host);
    await expect(download(host, parent)).rejects.toMatchObject({ code: "MODEL_REQUEST_INVALID" });
    expect(await host.executeModelNetwork({ handle: parent, onFrame: () => undefined })).toBe("completed");
    await expect(download(host, parent, { body: new Uint8Array(1) })).rejects.toMatchObject({ code: "MODEL_REQUEST_INVALID" });
    await expect(download(host, parent, { maxResponseBytes: undefined })).rejects.toMatchObject({ code: "MODEL_REQUEST_INVALID" });
    await expect(download(host, parent, { authScheme: "bearer" })).rejects.toMatchObject({ code: "MODEL_REQUEST_INVALID" });
  });

  it("**改图下载只打公网 HTTPS 或原来那个回环模型源**", async () => {
    const host = await hostOf(kind);
    const parent = await modelCall(host);
    expect(await host.executeModelNetwork({ handle: parent, onFrame: () => undefined })).toBe("completed");
    await expect(download(host, parent, { endpoint: "http://127.0.0.2:9/image" })).rejects.toMatchObject({ code: "NETWORK_TARGET_DENIED" });
    await expect(download(host, parent, { endpoint: "http://images.example/x.png" })).rejects.toMatchObject({ code: "NETWORK_TARGET_DENIED" });
  });

  it("**认不出的方法（PUT）当场拒，零出网**", async () => {
    const host = await hostOf(kind);
    for (const channel of ["model", "web", "mcp"] as const) {
      await expect(host.prepareModelNetwork({
        channel, endpoint: `${origin}/x`, method: "PUT" as never, body: new Uint8Array(0), timeoutMs: 10_000, authScheme: "none",
      })).rejects.toMatchObject({ code: "MODEL_NETWORK_FAILED" });
    }
  });

  it("**模型通道的 GET 只给改图下载；DELETE 只给 MCP**", async () => {
    const host = await hostOf(kind);
    await expect(host.prepareModelNetwork({
      channel: "model", endpoint: `${origin}/image`, method: "GET", body: new Uint8Array(0), timeoutMs: 10_000, authScheme: "none",
    })).rejects.toMatchObject({ code: "MODEL_REQUEST_INVALID" });
    await expect(host.prepareModelNetwork({
      channel: "model", endpoint: `${origin}/x`, method: "DELETE", body: new Uint8Array(0), timeoutMs: 10_000, authScheme: "none",
    })).rejects.toMatchObject({ code: "MODEL_NETWORK_FAILED" });
  });

  it("**MCP 通道读一页是 GET**（内存 Host 原来一律拒；网页通道同一条，只是不吃回环）", async () => {
    const host = await hostOf(kind);
    const handle = await host.prepareModelNetwork({
      channel: "mcp", endpoint: `${origin}/page`, method: "GET", body: new Uint8Array(0), timeoutMs: 10_000, authScheme: "none",
    });
    const text: string[] = [];
    expect(await host.executeModelNetwork({ handle, onFrame: (chunk) => text.push(chunk) })).toBe("completed");
    expect(text.join("")).toContain("ok");
  });
});

describe("内存 Host 上 App 拿得到回图片地址的那张图", () => {
  it("**出图回的是地址：照合同再下载一次，引用读得回那几个字节**", async () => {
    const host = createMemoryHost({ network: { model: true }, script: { turns: [
      { frames: [JSON.stringify({ data: [{ url: "https://images.example/a.png" }] })] },
      { frames: [PIXEL] },
    ] } });
    const runtime = await createRuntime({ app: APP, host, network: { model: true }, imageAdapters: [OPENAI_IMAGES] });
    const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
    const made = await runtime.images.generate({ protocol: "openai-images", endpoint: "https://api.openai.com/v1/images/generations",
      model: "gpt-image-1", prompt: "a harbour", credentialRef: cred.ref });
    expect(made.images).toHaveLength(1);
    expect([...(await runtime.resources.readChunk(made.images[0]!, 0)).bytes]).toEqual([...PIXEL]);
    await runtime.shutdown();
  });
});
