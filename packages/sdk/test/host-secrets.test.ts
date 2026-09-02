import { describe, expect, it } from "vitest";
import { createRuntime, type PrologueError } from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const KEY = "sk-test-do-not-log-me";

/** 密钥只能以 SecretIngress 交出去：交出即从调用方手里拿走。 */
function ingress(text: string): { plaintext: Uint8Array } {
  return { plaintext: new TextEncoder().encode(text) };
}

function bytes(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

async function ready() {
  const host = createMemoryHost();
  const runtime = await createRuntime({ app: APP, host, require: ["secrets"], network: { model: true } });
  return { host, runtime };
}

async function failure(run: () => Promise<unknown>): Promise<PrologueError> {
  try {
    await run();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("Expected this to fail.");
}

describe("密钥：只进不出", () => {
  it("写入之后只看到引用和状态，回执里没有明文", async () => {
    const { runtime } = await ready();
    const snapshot = await runtime.credentials.write({ label: "minimax", secret: ingress(KEY) });
    expect(snapshot.state).toBe("ready");
    expect(snapshot.ref.kind).toBe("credential");
    // 整个回执序列化后不能出现那串字符——日志和测试输出都靠这条。
    expect(JSON.stringify(snapshot)).not.toContain(KEY);
    expect(Object.values(snapshot)).not.toContain(KEY);
  });

  it("查状态不返回明文", async () => {
    const { runtime } = await ready();
    const written = await runtime.credentials.write({ label: "minimax", secret: ingress(KEY) });
    const looked = await runtime.credentials.inspect({ ref: written.ref, label: "minimax" });
    expect(looked.state).toBe("ready");
    expect(JSON.stringify(looked)).not.toContain(KEY);
  });

  it("空字节是清除，不是错误；清掉之后状态是 missing", async () => {
    const { runtime } = await ready();
    const cleared = await runtime.credentials.write({ label: "minimax", secret: ingress("") });
    expect(cleared.state).toBe("missing");
  });

  it("缺 label 是调用方的错，不是密钥的错", async () => {
    const { runtime } = await ready();
    const error = await failure(() => runtime.credentials.write({ label: "", secret: ingress(KEY) }));
    expect(error.code).toBe("RUNTIME_OPTIONS_INVALID");
  });
});

describe("密钥：一次性许可", () => {
  it("同一次 prepare 不能派出两次——许可用过即废", async () => {
    const { host, runtime } = await ready();
    const written = await runtime.credentials.write({ label: "minimax", secret: ingress(KEY) });
    const handle = await host.prepareModelNetwork({
      channel: "model",
      endpoint: "https://example.invalid/v1/messages",
      credentialRef: written.ref,
      body: bytes("{}"),
      timeoutMs: 1000,
      authScheme: "x-api-key",
    });

    const first = await host.executeModelNetwork({ handle, onFrame: () => {} });
    expect(first).toBe("completed");

    const error = await failure(() => host.executeModelNetwork({ handle, onFrame: () => {} }));
    expect(error.code).toBe("CREDENTIAL_USE_TOKEN_SPENT");
  });

  it("许可过期就不能再用来出网", async () => {
    const { host, runtime } = await ready();
    const written = await runtime.credentials.write({ label: "minimax", secret: ingress(KEY) });
    const handle = await host.prepareModelNetwork({
      channel: "model",
      endpoint: "https://example.invalid/v1/messages",
      credentialRef: written.ref,
      body: bytes("{}"),
      timeoutMs: 1000,
      authScheme: "x-api-key",
    });

    // 拨过存活时间。许可是「这一次请求」的，不是可重放的密钥。
    host.clock.advance(60_001);
    const error = await failure(() => host.executeModelNetwork({ handle, onFrame: () => {} }));
    expect(error.code).toBe("CREDENTIAL_USE_TOKEN_EXPIRED");
  });
});
