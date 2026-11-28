import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import { NodeNetwork } from "../src/host/plugin/node-network.js";
import { createOutboundTransport } from "../src/host/plugin/node-outbound.js";
import { NodeCredentials } from "../src/host/plugin/node-credentials.js";
import { NodeIntake } from "../src/host/plugin/node-intake.js";
import { NodeWorkspace } from "../src/host/plugin/node-workspace.js";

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
      if (request.url === "/error-500") {
        response.writeHead(500, { "content-type": "application/json" });
        response.end("{\"error\":\"boom\"}");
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

  it("已完成或已失败的调用，事后 cancelModelNetwork 绝不改写终态且不破坏改图父调用检查", async () => {
    // 1) completed 后迟到 cancel：inspect 保持 completed，且仍可作为 imageDownloadOf 父调用。
    const parent = await callOnce(16);
    await host.cancelModelNetwork(parent.handle);
    expect(await host.inspectModelNetwork(parent.handle)).toEqual({
      status: "completed", dispatched: true, retryable: false, retryAfterMs: undefined,
    });
    const download = await host.prepareModelNetwork({
      channel: "model", endpoint: `${origin}/image`, method: "GET", body: new Uint8Array(0), timeoutMs: 10_000,
      authScheme: "none", imageDownloadOf: parent.handle, maxResponseBytes: 1024,
    });
    expect(await host.executeModelNetwork({ handle: download, onFrame: () => undefined, onBytes: () => undefined })).toBe("completed");

    // 2) execute 失败（HTTP 500 或响应体超限）：终态归一为 failed（绝非 running/prepared），事后 cancel 不改写为 cancelled。
    const errHandle = await host.prepareModelNetwork({
      channel: "model", endpoint: `${origin}/error-500`, body: new Uint8Array(8), timeoutMs: 10_000, authScheme: "none",
    });
    await expect(host.executeModelNetwork({ handle: errHandle, onFrame: () => undefined })).rejects.toMatchObject({ code: "MODEL_HTTP_ERROR" });
    expect(await host.inspectModelNetwork(errHandle)).toMatchObject({ status: "failed", dispatched: true });
    await host.cancelModelNetwork(errHandle);
    expect(await host.inspectModelNetwork(errHandle)).toMatchObject({ status: "failed", dispatched: true });

    const capHandle = await host.prepareModelNetwork({
      channel: "model", endpoint: `${origin}/image`, method: "GET", body: new Uint8Array(0), timeoutMs: 10_000,
      authScheme: "none", imageDownloadOf: parent.handle, maxResponseBytes: 1,
    });
    await expect(host.executeModelNetwork({ handle: capHandle, onFrame: () => undefined, onBytes: () => undefined })).rejects.toMatchObject({ code: "MODEL_RESPONSE_INVALID" });
    expect(await host.inspectModelNetwork(capHandle)).toMatchObject({ status: "failed", dispatched: true });
  });

  it("只 prepare 不 execute 的孤儿调用在许可过期后由下次 prepare 扫除，释放请求体并报 CREDENTIAL_USE_TOKEN_EXPIRED", async () => {
    let nowMs = 1_000;
    const net = new NodeNetwork({
      outbound: createOutboundTransport(undefined),
      resolveHost: async () => ["127.0.0.1"],
      credentials: new NodeCredentials(),
      intake: new NodeIntake(new NodeWorkspace(), storageRoot),
      clock: () => ({ wallTimeMs: nowMs, monotonicMs: nowMs }),
    }, {});
    net.allow({ model: true, web: false, mcp: false, loopback: true } as never);
    const prepareOrphan = async () => {
      const body = new Uint8Array(1 << 20).fill(0x41);
      const handle = await net.prepare({
        channel: "model", endpoint: `${origin}/v1/chat/completions`, body, timeoutMs: 10_000, authScheme: "none",
      });
      return { handle, body: new WeakRef(body) };
    };
    const orphan = await prepareOrphan();
    // 推进时钟越过 60s 许可 TTL 后再准备一次新调用：扫除过期孤儿并放掉大 body。
    nowMs += 60_001;
    const fresh = await net.prepare({
      channel: "model", endpoint: `${origin}/v1/chat/completions`, body: new Uint8Array(8), timeoutMs: 10_000, authScheme: "none",
    });
    net.cancel(fresh);
    for (let round = 0; round < 6; round++) { gc(); await new Promise((resolve) => setTimeout(resolve, 0)); }
    expect(orphan.body.deref()).toBeUndefined();
    expect(await net.inspect(orphan.handle)).toEqual({ status: "failed", dispatched: false, retryable: false, retryAfterMs: undefined });
    await expect(net.execute({ handle: orphan.handle, onFrame: () => undefined })).rejects.toMatchObject({ code: "CREDENTIAL_USE_TOKEN_EXPIRED" });
  });
});
