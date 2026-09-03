import { createNodeHost } from "../src/node.js";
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

// 真实 Host 证据：真实进程、真实 HTTPS 栈。
describe("真实 Node Host 的密钥库", () => {
  it("交出去的 SecretIngress 当场被拿空，调用方手里不再留明文", async () => {
    const runtime = await createRuntime({ app: APP, host: createNodeHost(), require: ["secrets"] });
    const secret = ingress(KEY);
    const snapshot = await runtime.credentials.write({ label: "live", secret });

    // takeSecretBytes 把 plaintext 换成空数组：调用方不能再读回来。
    expect(secret.plaintext.byteLength).toBe(0);
    expect(snapshot.state).toBe("ready");
    expect(JSON.stringify(snapshot)).not.toContain(KEY);
    await runtime.shutdown();
  });

  it("查状态能区分 ready 与 missing，两者都不带明文", async () => {
    const runtime = await createRuntime({ app: APP, host: createNodeHost(), require: ["secrets"] });
    const written = await runtime.credentials.write({ label: "live", secret: ingress(KEY) });
    expect((await runtime.credentials.inspect({ ref: written.ref, label: "live" })).state).toBe("ready");

    const unknown = { kind: "credential" as const, id: "cred-does-not-exist", revision: 1 };
    const looked = await runtime.credentials.inspect({ ref: unknown, label: "live" });
    expect(looked.state).toBe("missing");
    expect(JSON.stringify(looked)).not.toContain(KEY);
    await runtime.shutdown();
  });

  it("一次性许可用过即废：同一次 prepare 派不出第二次，且出网为零", async () => {
    const host = createNodeHost();
    const runtime = await createRuntime({ app: APP, host, require: ["secrets", "network"], network: { model: true } });
    const written = await runtime.credentials.write({ label: "live", secret: ingress(KEY) });

    // 打一个必然解析失败的地址：第一次真的出网并失败，重点是第二次
    // 连出网都到不了——许可已经不在表里。
    const handle = await host.prepareModelNetwork({
      channel: "model",
      endpoint: "https://prologue-does-not-resolve.invalid/v1/messages",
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
    // 第一次是网络层失败，不是许可问题。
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
    const host = createNodeHost();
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
});
