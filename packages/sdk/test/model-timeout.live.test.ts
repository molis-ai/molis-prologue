import { testNodeHost } from "./support/node-host.js";
import { createServer, type Server } from "node:http";
import { describe, expect, it } from "vitest";
import { createRuntime, type PrologueError } from "../src/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const ingress = (text: string) => ({ plaintext: new TextEncoder().encode(text) });

/**
 * 一个**先吐一帧、然后就不说话**的本机服务。
 *
 * 这正是空闲超时要抓的形状：连接是通的、响应头也回了，但流卡住了。
 * 用总超时的话，一个跑得久但一直在吐字的流也会被一起掐掉。
 */
function stalling(): Promise<{ server: Server; port: number }> {
  const server = createServer((_request, response) => {
    response.writeHead(200, { "content-type": "text/event-stream" });
    response.write('data: {"choices":[{"delta":{"content":"first"}}]}\n\n');
    // 之后什么也不发，也不关连接。
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      resolve({ server, port: (server.address() as { port: number }).port });
    });
  });
}

/** 一个**慢但一直在说话**的服务：每 60ms 一帧，共 5 帧。 */
function chatty(): Promise<{ server: Server; port: number }> {
  const server = createServer((_request, response) => {
    response.writeHead(200, { "content-type": "text/event-stream" });
    let sent = 0;
    const timer = setInterval(() => {
      sent += 1;
      response.write(`data: {"choices":[{"delta":{"content":"${sent}"}}]}\n\n`);
      if (sent >= 5) {
        clearInterval(timer);
        response.write("data: [DONE]\n\n");
        response.end();
      }
    }, 60);
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      resolve({ server, port: (server.address() as { port: number }).port });
    });
  });
}

async function call(
  port: number,
  timeouts: { timeoutMs: number; idleTimeoutMs?: number; connectTimeoutMs?: number },
) {
  const host = testNodeHost();
  await createRuntime({
    app: APP,
    host,
    require: ["network"],
    network: { model: true, loopback: true },
  });
  const cred = await host.writeCredential({ label: "k", secret: ingress("sk-x") });
  const handle = await host.prepareModelNetwork({
    channel: "model",
    endpoint: `http://127.0.0.1:${port}/v1`,
    credentialRef: cred.ref,
    body: new TextEncoder().encode("{}"),
    authScheme: "x-api-key",
    ...timeouts,
  });
  const frames: string[] = [];
  return { host, handle, frames };
}

describe("连接与空闲分开计时", () => {
  it("流卡住时按**空闲**超时收口，不必等总时长", async () => {
    const { server, port } = await stalling();
    try {
      const { host, handle, frames } = await call(port, { timeoutMs: 60_000, idleTimeoutMs: 300 });
      const started = Date.now();
      let error: PrologueError | undefined;
      try {
        await host.executeModelNetwork({ handle, onFrame: (f) => frames.push(f) });
      } catch (caught) {
        error = caught as PrologueError;
      }
      const spent = Date.now() - started;
      // 第一帧收到了——**连接是通的**，卡的是后面。
      expect(frames.join("")).toContain("first");
      expect(error).toBeDefined();
      // **按 300ms 的空闲表收口，不是等 60 秒的总时长。**
      expect(spent).toBeLessThan(5_000);
    } finally {
      server.close();
    }
  }, 30_000);

  it("慢但一直在说话的流不该被掐——每收到一块就重置空闲表", async () => {
    const { server, port } = await chatty();
    try {
      // 空闲上限 200ms，而帧间隔 60ms：一直在说话就不该超时。
      // 总共要跑 300ms 以上，所以总时长只给 220ms 的话会误杀——这正是
      // 两个表要分开的理由。
      const { host, handle, frames } = await call(port, { timeoutMs: 60_000, idleTimeoutMs: 200 });
      await host.executeModelNetwork({ handle, onFrame: (f) => frames.push(f) });
      expect(frames.join("")).toContain("5");
    } finally {
      server.close();
    }
  }, 30_000);

  it("连接表拿到响应头就撤：connectTimeoutMs 150、20ms 回头、之后流 400ms，不被掐断", async () => {
    const server = createServer((_request, response) => {
      setTimeout(() => {
        response.writeHead(200, { "content-type": "text/event-stream" });
        response.flushHeaders();
        let sent = 0;
        const timer = setInterval(() => {
          sent += 1;
          response.write(`data: {"choices":[{"delta":{"content":"${sent}"}}]}\n\n`);
          if (sent >= 8) {
            clearInterval(timer);
            response.write("data: [DONE]\n\n");
            response.end();
          }
        }, 50);
      }, 20);
    });
    const port = await new Promise<number>((resolve) => {
      server.listen(0, "127.0.0.1", () => resolve((server.address() as { port: number }).port));
    });
    try {
      const { host, handle, frames } = await call(port, { timeoutMs: 60_000, connectTimeoutMs: 150, idleTimeoutMs: 200 });
      const started = Date.now();
      await expect(host.executeModelNetwork({ handle, onFrame: (f) => frames.push(f) })).resolves.toBe("completed");
      // 真的跑过了连接表的时长——这一条流不是在 150ms 之内恰好收完的。
      expect(Date.now() - started).toBeGreaterThan(300);
      expect(frames.join("")).toContain('"8"');
      expect(frames.join("")).toContain("[DONE]");
    } finally {
      server.close();
    }
  }, 30_000);

  it("响应头一直不来：仍按 connectTimeoutMs 收口，报模型网络失败且不许重发", async () => {
    const server = createServer(() => {
      // 收下请求，一个字也不回。
    });
    const port = await new Promise<number>((resolve) => {
      server.listen(0, "127.0.0.1", () => resolve((server.address() as { port: number }).port));
    });
    try {
      const { host, handle } = await call(port, { timeoutMs: 60_000, connectTimeoutMs: 150 });
      const started = Date.now();
      let error: PrologueError | undefined;
      try {
        await host.executeModelNetwork({ handle, onFrame: () => undefined });
      } catch (caught) {
        error = caught as PrologueError;
      }
      expect(Date.now() - started).toBeLessThan(5_000);
      expect(error?.code).toBe("MODEL_NETWORK_FAILED");
      expect(await host.inspectModelNetwork(handle)).toMatchObject({ status: "failed", dispatched: true, retryable: false });
    } finally {
      server.closeAllConnections();
      server.close();
    }
  }, 30_000);
});
