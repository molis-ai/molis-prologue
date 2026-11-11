import { createServer } from "node:http";
import { describe, expect, it } from "vitest";
import { testNodeHost } from "./support/node-host.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

/** 起一台只记下「对方标了什么类型」的服务器。 */
async function recorder() {
  const seen: { contentType?: string | undefined; body?: string | undefined } = {};
  const server = createServer((request, response) => {
    seen.contentType = request.headers["content-type"];
    let body = "";
    request.on("data", (chunk: Buffer) => {
      body += chunk.toString("utf8");
    });
    request.on("end", () => {
      seen.body = body;
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ ok: true }));
    });
  });
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  const port = typeof address === "object" && address !== null ? address.port : 0;
  return {
    seen,
    origin: `http://127.0.0.1:${String(port)}`,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => {
          resolve();
        });
      }),
  };
}

async function send(
  origin: string,
  extraHeaders: Readonly<Record<string, string>>,
): Promise<void> {
  const host = testNodeHost();
  await host.handshake({ app: APP });
  // 本机回环默认是关的，这一条要显式打开。
  await host.allowNetwork({ model: true, web: false, mcp: false, loopback: true } as never);
  const cred = await host.writeCredential({
    label: "k",
    secret: { plaintext: new TextEncoder().encode("sk-x") },
  });
  const handle = await host.prepareModelNetwork({
    channel: "model",
    endpoint: `${origin}/v1/thing`,
    credentialRef: cred.ref,
    body: new TextEncoder().encode("hello"),
    timeoutMs: 20_000,
    authScheme: "bearer",
    extraHeaders,
  });
  await host.executeModelNetwork({ handle, onFrame: () => undefined });
}

/**
 * **JSON 是默认，不是强制。**
 *
 * 两个 Host 原来都无条件把 `content-type` 盖成 `application/json`，而且
 * 是在 `extraHeaders` **之后**盖——于是调用方明写的类型被**静默丢掉**，
 * 它以为自己声明了 multipart，发出去的仍标着 JSON，对方按标着的那个解。
 *
 * 声明了等于什么也不做，是这套 SDK 一直在挡的那种。
 */
describe("出网那道门的内容类型", () => {
  it("**没人说过就填 JSON**", async () => {
    const server = await recorder();
    try {
      await send(server.origin, {});
      expect(server.seen.contentType).toBe("application/json");
    } finally {
      await server.close();
    }
  }, 30_000);

  it("**调用方明写了就用它的**——不静默盖掉", async () => {
    const server = await recorder();
    try {
      await send(server.origin, { "content-type": "multipart/form-data; boundary=abc123" });
      expect(server.seen.contentType).toBe("multipart/form-data; boundary=abc123");
    } finally {
      await server.close();
    }
  }, 30_000);
});
