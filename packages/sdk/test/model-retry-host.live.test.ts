import { readFileSync } from "node:fs";
import { testNodeHost } from "./support/node-host.js";
import { createServer, type Server } from "node:http";
import { describe, expect, it } from "vitest";
import { createRuntime } from "../src/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const ingress = (text: string) => ({ plaintext: new TextEncoder().encode(text) });

/**
 * 真的起一个本机服务并**真的发出去**。
 *
 * 「派出了没有」「对方说不说可以重发」这两件事只有 Host 答得出来，
 * 而内存 Host 是照脚本演的——照脚本演的答案证明不了真实 HTTP 上的行为。
 */
function replying(
  status: number,
  headers: Record<string, string> = {},
): Promise<{ server: Server; port: number }> {
  const server = createServer((_request, response) => {
    response.writeHead(status, { "content-type": "application/json", ...headers });
    response.end("{}");
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      resolve({ server, port: (server.address() as { port: number }).port });
    });
  });
}

async function send(url: string) {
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
    endpoint: url,
    credentialRef: cred.ref,
    body: new TextEncoder().encode("{}"),
    authScheme: "x-api-key",
    timeoutMs: 5000,
  });
  await host.executeModelNetwork({ handle, onFrame: () => {} }).catch(() => undefined);
  return host.inspectModelNetwork(handle);
}

describe("Node Host 报回来的重试信号", () => {
  const retryAfter: [string, number | null][] = JSON.parse(readFileSync(
    new URL("../../../crates/prologue-host-tauri/tests/fixtures/retry-after.json", import.meta.url), "utf8",
  ));
  it.each(retryAfter)("和原生 Host 用相同的等待时间：%j", async (header, expected) => {
    const { server, port } = await replying(429, { "retry-after": header });
    try {
      const inspected = await send(`http://127.0.0.1:${port}/v1`);
      expect(inspected.retryable).toBe(true);
      expect(inspected.retryAfterMs).toBe(expected ?? undefined);
    } finally {
      server.close();
    }
  });

  it("429 带 `Retry-After` 时，报可重试并带上对方给的秒数", async () => {
    const { server, port } = await replying(429, { "retry-after": "2" });
    try {
      const inspected = await send(`http://127.0.0.1:${port}/v1`);
      expect(inspected.status).toBe("failed");
      expect(inspected.dispatched).toBe(true);
      expect(inspected.retryable).toBe(true);
      // 秒 → 毫秒。读成 2ms 会让引擎几乎不等就再撞一次限流。
      expect(inspected.retryAfterMs).toBe(2000);
    } finally {
      server.close();
    }
  });

  it("400 是请求本身不对，重发一百次也一样——不报可重试", async () => {
    const { server, port } = await replying(400);
    try {
      const inspected = await send(`http://127.0.0.1:${port}/v1`);
      expect(inspected.dispatched).toBe(true);
      expect(inspected.retryable).toBe(false);
      expect(inspected.retryAfterMs).toBeUndefined();
    } finally {
      server.close();
    }
  });

  it("503 没给 `Retry-After` 时，可重试但没有对方的数", async () => {
    const { server, port } = await replying(503);
    try {
      const inspected = await send(`http://127.0.0.1:${port}/v1`);
      expect(inspected.retryable).toBe(true);
      expect(inspected.retryAfterMs).toBeUndefined();
    } finally {
      server.close();
    }
  });

  it("`Retry-After` 读不动就当没给，不凭空编一个时长", async () => {
    const { server, port } = await replying(429, { "retry-after": "soon-ish" });
    try {
      const inspected = await send(`http://127.0.0.1:${port}/v1`);
      expect(inspected.retryable).toBe(true);
      // 编一个数出来，引擎就会按一个对方从没说过的时长等。
      expect(inspected.retryAfterMs).toBeUndefined();
    } finally {
      server.close();
    }
  });

  it("`Retry-After` 是 HTTP 日期时也读得出来", async () => {
    const at = new Date(Date.now() + 30_000).toUTCString();
    const { server, port } = await replying(429, { "retry-after": at });
    try {
      const inspected = await send(`http://127.0.0.1:${port}/v1`);
      expect(inspected.retryAfterMs).toBeGreaterThan(25_000);
      expect(inspected.retryAfterMs).toBeLessThanOrEqual(30_000);
    } finally {
      server.close();
    }
  });

  it("连接被拒时，报「没派出」——那一次一个字节都没上线", async () => {
    // 先起再关，拿一个**确定没人听**的端口。
    const { server, port } = await replying(200);
    await new Promise<void>((resolve) => server.close(() => resolve()));

    const inspected = await send(`http://127.0.0.1:${port}/v1`);
    expect(inspected.status).not.toBe("completed");
    expect(inspected.dispatched).toBe(false);
    expect(inspected.retryable).toBe(true);
  });
});
