import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer as createHttpsServer } from "node:https";
import { connect, createServer, type AddressInfo, type Server } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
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

async function callOnce(origin: string, retryUnansweredModelCalls?: boolean, extraCaFile?: string) {
  const storageRoot = mkdtempSync(join(tmpdir(), "host-unanswered-retry-"));
  try {
    const host = createNodeHost({ storageRoot, ...(retryUnansweredModelCalls === undefined ? {} : { retryUnansweredModelCalls }),
      ...(extraCaFile === undefined ? {} : { network: { extraCaFile } }) });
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

describe("没有任何回应前，加密记录在路上损坏", () => {
  let directory: string;
  const file = (name: string) => join(directory, name);
  beforeAll(() => {
    directory = mkdtempSync(join(tmpdir(), "host-damaged-tls-"));
    execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", file("key.pem"), "-out", file("cert.pem"), "-days", "1",
      "-subj", "/CN=localhost", "-addext", "subjectAltName=IP:127.0.0.1"], { stdio: "ignore" });
  });
  afterAll(() => rmSync(directory, { recursive: true, force: true }));

  const listen = async (server: Server) => {
    await new Promise<void>((resolve) => { server.listen(0, "127.0.0.1", resolve); });
    return (server.address() as AddressInfo).port;
  };
  const flip = (bytes: Buffer, at: number) => { const copy = Buffer.from(bytes); copy.writeUInt8(copy.readUInt8(at) ^ 0xff, at); return copy; };

  /** 真 TLS 服务，前面隔一个转发，把一个方向上的密文改坏一个字节。 */
  async function damaged(way: "there" | "back" | "nowhere", maxVersion: "TLSv1.2" | "TLSv1.3") {
    let spoilAnswer = false;
    const service = createHttpsServer({ key: readFileSync(file("key.pem")), cert: readFileSync(file("cert.pem")), maxVersion }, (request, response) => {
      request.resume().once("end", () => { spoilAnswer = way === "back"; response.setHeader("connection", "close"); response.end("ok"); });
    });
    const port = await listen(service);
    const relay = createServer((client) => {
      const upstream = connect(port, "127.0.0.1");
      let opened = false;
      for (const [socket, other] of [[client, upstream], [upstream, client]] as const) {
        socket.on("error", () => undefined);
        socket.on("close", () => other.destroy());
      }
      client.on("data", (bytes: Buffer) => {
        // 一段密文以请求收尾时才动手：应用数据（0x17）或 TLS 1.3 里和握手收尾并在一起的那一段（0x14）。
        const spoil = way === "there" && opened && (maxVersion === "TLSv1.3" || bytes.readUInt8(0) === 0x17);
        opened = true;
        upstream.write(spoil ? flip(bytes, bytes.length - 1) : bytes);
      });
      upstream.on("data", (bytes: Buffer) => {
        // 第 5 个字节是第一条记录头后面的第一个字节，回答的任何一部分都读不出来。
        const spoil = spoilAnswer;
        spoilAnswer = false;
        client.write(spoil ? flip(bytes, 5) : bytes);
      });
    });
    return {
      origin: `https://127.0.0.1:${String(await listen(relay))}`,
      close: async () => {
        service.closeAllConnections();
        await Promise.all([relay, service].map((server) => new Promise<void>((resolve) => { server.close(() => resolve()); })));
      },
    };
  }

  for (const version of ["TLSv1.3", "TLSv1.2"] as const) {
    for (const [way, code] of [
      ["back", version === "TLSv1.3" ? "ERR_SSL_DECRYPTION_FAILED_OR_BAD_RECORD_MAC" : "ERR_SSL_CIPHER_OPERATION_FAILED"],
      ["there", "ERR_SSL_SSL/TLS_ALERT_BAD_RECORD_MAC"],
    ] as const) {
      it(`${version}，${way === "back" ? "回程" : "去程"}损坏：和连接重置一样，App 选择了才可以再发一次`, async () => {
        const server = await damaged(way, version);
        try {
          const chosen = await callOnce(server.origin, true, file("cert.pem"));
          expect(chosen.error).toMatchObject({ code: "MODEL_NETWORK_FAILED", retryable: true });
          expect(chosen.error?.message).toBe(`fetch failed (${code})`);
          expect([chosen.inspected.dispatched, chosen.inspected.retryable, chosen.inspected.unanswered]).toEqual([true, true, true]);
          const byDefault = await callOnce(server.origin, undefined, file("cert.pem"));
          expect([byDefault.inspected.dispatched, byDefault.inspected.retryable, byDefault.inspected.unanswered]).toEqual([true, false, undefined]);
        } finally { await server.close(); }
      });
    }
  }

  it("证书不受信不是断线：选择了重发也不再发", async () => {
    const server = await damaged("nowhere", "TLSv1.3");
    try {
      const { error, inspected } = await callOnce(server.origin, true);
      expect(error?.message).toBe("fetch failed (DEPTH_ZERO_SELF_SIGNED_CERT)");
      expect([inspected.retryable, inspected.unanswered]).toEqual([false, undefined]);
    } finally { await server.close(); }
  });
});
