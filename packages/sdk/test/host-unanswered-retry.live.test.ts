import { createServer } from "node:net";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

/** A server that takes the connection and drops it before answering: the request got nowhere visible. */
async function dropper() {
  const server = createServer((socket) => { socket.once("data", () => socket.destroy()); });
  await new Promise<void>((resolve) => { server.listen(0, "127.0.0.1", resolve); });
  const address = server.address();
  const port = typeof address === "object" && address !== null ? address.port : 0;
  return { origin: `http://127.0.0.1:${String(port)}`, close: () => new Promise<void>((resolve) => { server.close(() => resolve()); }) };
}

async function callOnce(origin: string, retryUnansweredModelCalls?: boolean) {
  const storageRoot = mkdtempSync(join(tmpdir(), "host-unanswered-retry-"));
  try {
    const host = createNodeHost({ storageRoot, ...(retryUnansweredModelCalls === undefined ? {} : { retryUnansweredModelCalls }) });
    await host.handshake({ app: APP });
    await host.allowNetwork({ model: true, web: false, mcp: false, loopback: true } as never);
    const cred = await host.writeCredential({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
    const handle = await host.prepareModelNetwork({
      channel: "model", endpoint: `${origin}/v1/messages`, credentialRef: cred.ref,
      body: new TextEncoder().encode("{}"), timeoutMs: 10_000, authScheme: "bearer",
    });
    const error = await host.executeModelNetwork({ handle, onFrame: () => undefined }).then(() => undefined, (failed: unknown) => failed as Error);
    return { error, inspected: await host.inspectModelNetwork(handle) };
  } finally { rmSync(storageRoot, { recursive: true, force: true }); }
}

describe("模型调用在没有任何回应前就断了", () => {
  it("默认不重发：可能已经到了对方那里，重发可能被收两次钱", async () => {
    const server = await dropper();
    try {
      const { error, inspected } = await callOnce(server.origin);
      expect(error?.message).toMatch(/fetch failed \(\w+\)/);
      expect([inspected.dispatched, inspected.retryable, inspected.unanswered]).toEqual([true, false, undefined]);
    } finally { await server.close(); }
  });

  it("App 选择了重发：标为可以再发一次，仍记作已派出（用量照记）", async () => {
    const server = await dropper();
    try {
      const { error, inspected } = await callOnce(server.origin, true);
      expect(error?.message).toMatch(/fetch failed \(\w+\)/);
      // 和收头后首字节前断线同属「没回答」那一类：同一个小上限，用完仍带 retryable 交给人手动重试。
      expect([inspected.dispatched, inspected.retryable, inspected.unanswered]).toEqual([true, true, true]);
      expect((error as { retryable?: boolean } | undefined)?.retryable).toBe(true);
    } finally { await server.close(); }
  });
});

describe("收了响应头、一个字节没到就断", () => {
  /** 回一个头（声明 100 字节正文），然后关掉连接。 */
  async function headThenDrop(status: number) {
    const server = createServer((socket) => {
      socket.once("data", () => { socket.end(`HTTP/1.1 ${String(status)} X\r\nContent-Length: 100\r\n\r\n`); });
    });
    await new Promise<void>((resolve) => { server.listen(0, "127.0.0.1", resolve); });
    const address = server.address();
    const port = typeof address === "object" && address !== null ? address.port : 0;
    return { origin: `http://127.0.0.1:${String(port)}`, close: () => new Promise<void>((resolve) => { server.close(() => resolve()); }) };
  }

  async function drop(status: number) {
    const server = await headThenDrop(status);
    const storageRoot = mkdtempSync(join(tmpdir(), "host-unanswered-head-"));
    try {
      const host = createNodeHost({ storageRoot });
      await host.handshake({ app: APP });
      await host.allowNetwork({ model: true, loopback: true });
      const handle = await host.prepareModelNetwork({
        channel: "model", endpoint: `${server.origin}/v1`, body: new TextEncoder().encode("{}"), timeoutMs: 10_000, authScheme: "none",
      });
      await host.executeModelNetwork({ handle, onFrame: () => undefined, onResponse: () => undefined }).catch(() => undefined);
      return await host.inspectModelNetwork(handle);
    } finally { await server.close(); rmSync(storageRoot, { recursive: true, force: true }); }
  }

  it("对方答的是 2xx：回答还没开始，可以再发（归「没回答」那一档）", async () => {
    const inspected = await drop(200);
    expect([inspected.retryable, inspected.unanswered]).toEqual([true, true]);
  });

  it("对方答的是拒绝：拒绝的正文断了不是「没回答」，不许重发", async () => {
    const inspected = await drop(400);
    expect([inspected.retryable, inspected.unanswered]).toEqual([false, undefined]);
  });
});
