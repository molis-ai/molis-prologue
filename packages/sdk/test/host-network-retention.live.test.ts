import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";

setFlagsFromString("--expose-gc");
const gc = runInNewContext("gc") as () => void;

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const PIXEL = new Uint8Array([137, 80, 78, 71]);

let server: Server, origin: string, storageRoot: string, host: ReturnType<typeof createNodeHost>;

beforeAll(async () => {
  // 真实本机服务：模型调用回一行 JSON，`/image` 回几个字节。请求体读完就扔。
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
  storageRoot = mkdtempSync(join(tmpdir(), "host-network-retention-"));
  host = createNodeHost({ storageRoot });
  await host.handshake({ app: APP });
  await host.allowNetwork({ model: true, web: false, mcp: false, loopback: true } as never);
});

afterAll(async () => {
  await new Promise<void>((resolve) => { server.close(() => resolve()); });
  rmSync(storageRoot, { recursive: true, force: true });
});

const prepare = (body: Uint8Array) => host.prepareModelNetwork({
  channel: "model", endpoint: `${origin}/v1/chat/completions`, body, timeoutMs: 10_000, authScheme: "none",
});

/** 一次完整的模型调用。在单独的函数里，免得测试自己的栈帧替请求体续命。 */
async function callOnce(bytes: number): Promise<{ handle: { id: string }; body: WeakRef<Uint8Array> }> {
  const body = new Uint8Array(bytes).fill(0x20);
  const handle = await prepare(body);
  expect(await host.executeModelNetwork({ handle, onFrame: () => undefined })).toBe("completed");
  return { handle, body: new WeakRef(body) };
}

describe("真实 Node Host：到头的模型调用不再握着请求体", () => {
  it("一百次大请求之后，请求体都能被回收；回看答复不变", { timeout: 60_000 }, async () => {
    const calls: Awaited<ReturnType<typeof callOnce>>[] = [];
    for (let at = 0; at < 100; at++) calls.push(await callOnce(1 << 20));
    for (let round = 0; round < 6; round++) { gc(); await new Promise((resolve) => setTimeout(resolve, 0)); }
    expect(calls.filter((call) => call.body.deref() !== undefined).length).toBe(0);
    expect(await host.inspectModelNetwork(calls[0]!.handle)).toEqual({ status: "completed", dispatched: true, retryable: false, retryAfterMs: undefined });
    // 同一个 handle 再派一次：许可早已用掉，出网次数为零。
    await expect(host.executeModelNetwork({ handle: calls[0]!.handle, onFrame: () => undefined })).rejects.toMatchObject({ code: "CREDENTIAL_USE_TOKEN_SPENT" });
  });

  it("小记录有上限：被忘掉的那次按「已派出、不可重发」答", { timeout: 60_000 }, async () => {
    const oldest = await callOnce(16);
    for (let at = 0; at < 1100; at++) await callOnce(16);
    expect(await host.inspectModelNetwork(oldest.handle)).toEqual({ status: "failed", dispatched: true, retryable: false, retryAfterMs: undefined });
  });

  it("派出前取消：当场放掉，第一次 execute 答 cancelled，之后按许可已用算", async () => {
    const handle = await prepare(new Uint8Array(16));
    await host.cancelModelNetwork(handle);
    expect(await host.inspectModelNetwork(handle)).toMatchObject({ status: "cancelled", dispatched: false });
    expect(await host.executeModelNetwork({ handle, onFrame: () => { throw new Error("no frame expected"); } })).toBe("cancelled");
    await expect(host.executeModelNetwork({ handle, onFrame: () => undefined })).rejects.toMatchObject({ code: "CREDENTIAL_USE_TOKEN_SPENT" });
  });

  it("改图下载回看的是已经到头的父调用", async () => {
    const parent = await callOnce(16);
    const download = await host.prepareModelNetwork({
      channel: "model", endpoint: `${origin}/image`, method: "GET", body: new Uint8Array(0), timeoutMs: 10_000,
      authScheme: "none", imageDownloadOf: parent.handle, maxResponseBytes: 1024,
    });
    const received: Uint8Array[] = [];
    expect(await host.executeModelNetwork({ handle: download, onFrame: () => undefined, onBytes: (chunk) => received.push(chunk) })).toBe("completed");
    expect(Buffer.concat(received)).toEqual(Buffer.from(PIXEL));
    // 下载本身不能再当父调用。
    await expect(host.prepareModelNetwork({
      channel: "model", endpoint: `${origin}/image`, method: "GET", body: new Uint8Array(0), timeoutMs: 10_000,
      authScheme: "none", imageDownloadOf: download, maxResponseBytes: 1024,
    })).rejects.toMatchObject({ code: "MODEL_REQUEST_INVALID" });
  });
});
