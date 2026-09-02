import { describe, expect, it } from "vitest";
import { createRuntime, type PrologueError } from "../src/index.js";
import { checkNetworkTarget, checkRedirectTarget } from "../src/host/core/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const MODEL = { model: true } as const;

function ingress(text: string): { plaintext: Uint8Array } {
  return { plaintext: new TextEncoder().encode(text) };
}

async function failure(run: () => Promise<unknown>): Promise<PrologueError> {
  try {
    await run();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("Expected this to fail.");
}

async function prepare(host: ReturnType<typeof createMemoryHost>, endpoint: string, channel = "model" as const) {
  const written = await host.writeCredential({ label: "k", secret: ingress("sk-x") });
  return host.prepareModelNetwork({
    channel,
    endpoint,
    credentialRef: written.ref,
    body: new TextEncoder().encode("{}"),
    timeoutMs: 1000,
    authScheme: "x-api-key",
  });
}

describe("出网：默认拒绝", () => {
  it("不声明放行，一次也出不去", async () => {
    const host = createMemoryHost();
    await createRuntime({ app: APP, host });
    const error = await failure(() => prepare(host, "https://api.example.com/v1"));
    expect(error.code).toBe("NETWORK_CHANNEL_DENIED");
  });

  it("只放行模型，网页通道仍被拒——两类不能互相冒充", async () => {
    const host = createMemoryHost();
    await createRuntime({ app: APP, host, network: MODEL });
    const error = await failure(() => prepare(host, "https://docs.example.com/page", "web" as never));
    expect(error.code).toBe("NETWORK_CHANNEL_DENIED");
    expect(error.safeMessage).toContain("web");
  });

  it("放行之后同一个地址就能准备了", async () => {
    const host = createMemoryHost();
    await createRuntime({ app: APP, host, network: MODEL });
    await expect(prepare(host, "https://api.example.com/v1")).resolves.toBeDefined();
  });
});

describe("出网：地址闸", () => {
  const denied = [
    ["明文 http", "http://api.example.com/v1"],
    ["IPv4 私网 10/8", "https://10.0.0.5/v1"],
    ["IPv4 私网 192.168/16", "https://192.168.1.1/v1"],
    ["IPv4 私网 172.16/12", "https://172.20.0.1/v1"],
    ["链路本地与云元数据", "https://169.254.169.254/latest/meta-data"],
    ["CGNAT", "https://100.100.0.1/v1"],
    ["全零地址", "https://0.0.0.0/v1"],
    ["IPv6 唯一本地", "https://[fd00::1]/v1"],
    ["回环 IP", "https://127.0.0.1/v1"],
    ["回环名字", "https://localhost/v1"],
  ] as const;

  for (const [name, url] of denied) {
    it(`拒绝${name}`, () => {
      expect(() => checkNetworkTarget(url, MODEL)).toThrowError(/NETWORK_TARGET_DENIED|https|private|Loopback/);
    });
  }

  it("公网 https 放行", () => {
    expect(checkNetworkTarget("https://api.example.com/v1", MODEL).origin).toBe("https://api.example.com");
  });

  it("回环显式打开后可用，且此时才允许对回环用明文", () => {
    const withLoopback = { model: true, loopback: true } as const;
    expect(checkNetworkTarget("https://127.0.0.1:8443/v1", withLoopback).origin).toBe("https://127.0.0.1:8443");
    expect(checkNetworkTarget("http://localhost:11434/v1", withLoopback).origin).toBe("http://localhost:11434");
  });

  it("回环放行不等于私网放行", () => {
    expect(() => checkNetworkTarget("https://10.0.0.5/v1", { model: true, loopback: true })).toThrowError();
  });
});

describe("出网：每一跳复核", () => {
  const from = { url: "https://api.example.com/v1", origin: "https://api.example.com" };

  it("同来源的重定向可以跟", () => {
    const next = checkRedirectTarget("/v2", from, from.origin, MODEL);
    expect(next.url).toBe("https://api.example.com/v2");
  });

  it("重定向到私网失败——不能只看用户填的主机名", () => {
    expect(() => checkRedirectTarget("https://169.254.169.254/", from, from.origin, MODEL)).toThrowError();
  });

  it("换了来源就失败，认证头不会送去新主机", () => {
    let code: string | undefined;
    try {
      checkRedirectTarget("https://evil.example.net/v1", from, from.origin, MODEL);
    } catch (error) {
      code = (error as PrologueError).code;
    }
    expect(code).toBe("NETWORK_CREDENTIAL_ORIGIN_MISMATCH");
  });

  it("同主机换端口也算换来源", () => {
    expect(() => checkRedirectTarget("https://api.example.com:8443/v1", from, from.origin, MODEL)).toThrowError();
  });
});
