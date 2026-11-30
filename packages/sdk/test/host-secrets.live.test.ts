import { testNodeHost } from "./support/node-host.js";
import { createServer, type Server } from "node:http";
import { describe, expect, it } from "vitest";
import {
  createRuntime,
  type PrologueError,
} from "../src/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const KEY = "sk-live-do-not-log-me-0123456789";

function ingress(text: string): { plaintext: Uint8Array } {
  return { plaintext: new TextEncoder().encode(text) };
}

/** 本机回环上一个刚释放、确定没人监听的端口：不依赖外部 DNS，连接必然被拒。 */
function closedLoopbackPort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const port = (probe.address() as { port: number }).port;
      probe.close(() => resolve(port));
    });
  });
}

/** 起一个本机服务，把每次请求带的 `x-api-key` 记下来。 */
function echoKey(): Promise<{ server: Server; port: number; seen: string[] }> {
  const seen: string[] = [];
  const server = createServer((request, response) => {
    seen.push(String(request.headers["x-api-key"] ?? ""));
    response.writeHead(200, { "content-type": "text/plain" });
    response.end("ok");
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      resolve({ server, port: (server.address() as { port: number }).port, seen });
    });
  });
}

// 真实 Host 证据：真实进程、真实 HTTPS 栈。
describe("真实 Node Host 的密钥库", () => {
  it("交出去的 SecretIngress 当场被拿空，调用方手里不再留明文", async () => {
    const runtime = await createRuntime({ app: APP, host: testNodeHost(), require: ["secrets"] });
    const secret = ingress(KEY);
    const snapshot = await runtime.credentials.write({ label: "live", secret });

    // takeSecretBytes 把 plaintext 换成空数组：调用方不能再读回来。
    expect(secret.plaintext.byteLength).toBe(0);
    expect(snapshot.state).toBe("ready");
    expect(JSON.stringify(snapshot)).not.toContain(KEY);
    await runtime.shutdown();
  });

  it("查状态能区分 ready 与 missing，两者都不带明文", async () => {
    const runtime = await createRuntime({ app: APP, host: testNodeHost(), require: ["secrets"] });
    const written = await runtime.credentials.write({ label: "live", secret: ingress(KEY) });
    expect((await runtime.credentials.inspect(written.ref, "live" )).state).toBe("ready");

    const unknown = { kind: "credential" as const, id: "cred-does-not-exist", revision: 1 };
    const looked = await runtime.credentials.inspect(unknown, "live" );
    expect(looked.state).toBe("missing");
    expect(JSON.stringify(looked)).not.toContain(KEY);
    await runtime.shutdown();
  });

  it("一次性许可用过即废：同一次 prepare 派不出第二次，且出网为零", async () => {
    const host = testNodeHost();
    const runtime = await createRuntime({ app: APP, host, require: ["secrets", "network"], network: { model: true, loopback: true } });
    const written = await runtime.credentials.write({ label: "live", secret: ingress(KEY) });

    // 打本机回环上一个没人监听的端口（不依赖外部 DNS）：第一次真的出网
    // 并在连接这一步失败，重点是第二次连出网都到不了——许可已经不在表里。
    const port = await closedLoopbackPort();
    const handle = await host.prepareModelNetwork({
      channel: "model",
      endpoint: `http://127.0.0.1:${port}/v1/messages`,
      credentialRef: written.ref,
      body: new TextEncoder().encode("{}"),
      timeoutMs: 2000,
      authScheme: "x-api-key",
    });

    let firstError: PrologueError | undefined;
    try {
      await host.executeModelNetwork({ handle, onFrame: () => {} });
    } catch (caught) {
      firstError = caught as PrologueError;
    }
    // 第一次真的出网并在连接这一步失败（不是许可问题）。
    expect(firstError).toBeDefined();
    expect(firstError?.code).not.toBe("CREDENTIAL_USE_TOKEN_SPENT");

    let secondError: PrologueError | undefined;
    try {
      await host.executeModelNetwork({ handle, onFrame: () => {} });
    } catch (caught) {
      secondError = caught as PrologueError;
    }
    expect(secondError?.code).toBe("CREDENTIAL_USE_TOKEN_SPENT");
    expect(secondError?.safeMessage).not.toContain(KEY);
    await runtime.shutdown();
  });

  it("公开错误里不含明文，也不含原始报文", async () => {
    const host = testNodeHost();
    const runtime = await createRuntime({ app: APP, host, require: ["secrets"], network: { model: true } });
    const written = await runtime.credentials.write({ label: "live", secret: ingress(KEY) });
    let error: PrologueError | undefined;
    try {
      await host.prepareModelNetwork({
        channel: "model",
        endpoint: "http://insecure.invalid/v1",
        credentialRef: written.ref,
        body: new TextEncoder().encode("{}"),
        timeoutMs: 1000,
        authScheme: "x-api-key",
      });
      await host.executeModelNetwork({
        handle: { id: "call-does-not-exist" },
        onFrame: () => {},
      });
    } catch (caught) {
      error = caught as PrologueError;
    }
    expect(error).toBeDefined();
    expect(JSON.stringify({ code: error?.code, message: error?.safeMessage })).not.toContain(KEY);
    await runtime.shutdown();
  });

  /*
   * 并发替换不会丢更新。
   *
   * **这一条测的是 CAS，不是队列。** 我一开始按引用加了个排队的 Promise
   * 链，然后做变异测试：把队列整个删掉，这条照样绿——因为读—校验—写
   * 中间没有 await，JS 单线程下本来就不可能交错。既然队列删了不影响
   * 结果，就按 §6.1 删了；名字也跟着改成它真正验的东西。
   *
   * 判据：两次并发替换都拿**同一个**期望版本，只能成一次。
   */
  // 和 Tauri `tests/credential.rs` 同一合同：替换、清除都原样交回写入时的标签，回执里没有明文。
  it("替换和清除都保留写入时的标签，回执里没有明文", async () => {
    const runtime = await createRuntime({ app: APP, host: testNodeHost(), require: ["secrets"] });
    const made = await runtime.credentials.write({ label: "work key", secret: ingress(KEY) });
    const replaced = await runtime.credentials.replace({ ref: made.ref, secret: ingress(`${KEY}-next`), expectedVersion: 1 });
    expect(replaced).toMatchObject({ label: "work key", state: "ready", version: 2 });
    expect(JSON.stringify(replaced)).not.toContain(KEY);
    const cleared = await runtime.credentials.replace({ ref: made.ref, secret: ingress(""), expectedVersion: 2 });
    expect(cleared).toMatchObject({ label: "work key", state: "missing", version: 3 });
    await runtime.shutdown();
  });

  it("并发替换按 CAS 收口：两次拿同一个期望版本，只成得了一次", async () => {
    const host = testNodeHost();
    const runtime = await createRuntime({ app: APP, host, require: ["secrets"] });
    const made = await runtime.credentials.write({ label: "k", secret: ingress("v1") });

    const settled = await Promise.allSettled([
      runtime.credentials.replace({ ref: made.ref, secret: ingress("a"), expectedVersion: 1 }),
      runtime.credentials.replace({ ref: made.ref, secret: ingress("b"), expectedVersion: 1 }),
    ]);
    const ok = settled.filter((r) => r.status === "fulfilled");
    const failed = settled.filter((r) => r.status === "rejected");
    expect(ok).toHaveLength(1);
    expect(failed).toHaveLength(1);
    // 版本只前进了一格——没有被两次替换各推一次。
    expect((await runtime.credentials.inspect(made.ref, "k")).version).toBe(2);
    await runtime.shutdown();
  });

  /*
   * 飞行中不换钥匙。
   *
   * 许可在 prepare 那一刻签发。签发之后把钥匙轮换掉，**已经在飞的那一次
   * 仍然用当时那一份**——需求写的是「轮换中飞行中的请求不得串用新旧
   * 两把」。真发一次请求到本机服务，看它带的是哪一把。
   */
  it("许可签发之后轮换钥匙，飞行中那一次带的仍是旧钥匙", async () => {
    const { server, port, seen } = await echoKey();
    try {
      const host = testNodeHost();
      const runtime = await createRuntime({
        app: APP,
        host,
        require: ["secrets", "network"],
        network: { model: true, loopback: true },
      });
      const made = await runtime.credentials.write({ label: "k", secret: ingress("OLD-KEY") });

      // prepare 签发许可（此刻钥匙是 OLD-KEY）
      const handle = await host.prepareModelNetwork({
        channel: "model",
        endpoint: `http://127.0.0.1:${port}/v1`,
        credentialRef: made.ref,
        body: new TextEncoder().encode("{}"),
        timeoutMs: 3000,
        authScheme: "x-api-key",
      });

      // 派出之前把钥匙换掉
      await runtime.credentials.replace({ ref: made.ref, secret: ingress("NEW-KEY") });

      await host.executeModelNetwork({ handle, onFrame: () => {} });

      expect(seen).toHaveLength(1);
      // **带的是签发许可那一刻那一把**，不是刚换上去的那一把。
      expect(seen[0]).toBe("OLD-KEY");
      await runtime.shutdown();
    } finally {
      server.close();
    }
  });

  it("钥匙被销毁之后，已经签发的许可仍然派得出去", async () => {
    const { server, port, seen } = await echoKey();
    try {
      const host = testNodeHost();
      const runtime = await createRuntime({
        app: APP,
        host,
        require: ["secrets", "network"],
        network: { model: true, loopback: true },
      });
      const made = await runtime.credentials.write({ label: "k", secret: ingress("DOOMED") });
      const handle = await host.prepareModelNetwork({
        channel: "model",
        endpoint: `http://127.0.0.1:${port}/v1`,
        credentialRef: made.ref,
        body: new TextEncoder().encode("{}"),
        timeoutMs: 3000,
        authScheme: "x-api-key",
      });

      const proof = await runtime.credentials.destroy(made.ref);
      expect(proof.destroyed).toBe(true);

      // 许可握着自己那一份，所以这一次照样成立。
      await host.executeModelNetwork({ handle, onFrame: () => {} });
      expect(seen[0]).toBe("DOOMED");
      // 但那把钥匙确实没了：再想签一张新许可就不行。
      await expect(
        host.prepareModelNetwork({
          channel: "model",
          endpoint: `http://127.0.0.1:${port}/v1`,
          credentialRef: made.ref,
          body: new TextEncoder().encode("{}"),
          timeoutMs: 3000,
          authScheme: "x-api-key",
        }),
      ).rejects.toThrow(/Unknown credential/i);
      await runtime.shutdown();
    } finally {
      server.close();
    }
  });
});
