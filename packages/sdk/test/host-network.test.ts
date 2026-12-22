import { describe, expect, it } from "vitest";
import { createRuntime, type PrologueError } from "../src/index.js";
import { assertResolvedAddressesArePublic, channelAllowance, checkNetworkTarget, checkRedirectTarget } from "../src/host/core/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";
import { createNodeHost } from "../src/node.js";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// 同一份判定样例，Rust Host 的 `network_guard.rs` 与 `wave1_security_host.rs` 也读它：两边答得不一样，其中一边就红。
const VERDICTS = JSON.parse(readFileSync(new URL("../../../crates/prologue-host-tauri/tests/fixtures/host-floor-verdicts.json", import.meta.url), "utf8")) as {
  addresses: { refused: string[]; accepted: string[] };
};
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

it("MemoryHost applies the final fence before emitting any scripted response", async () => {
  const host = createMemoryHost({ network: MODEL });
  const handle = await prepare(host, "https://api.example.com/v1"), frames: string[] = [];
  await expect(host.executeModelNetwork({ handle, onFrame: (frame) => frames.push(frame), beforeDispatch: async () => () => {
    throw new Error("revoked at final fence");
  } })).rejects.toThrow("revoked at final fence");
  expect(frames).toEqual([]); expect(await host.inspectModelNetwork(handle)).toMatchObject({ status: "failed", dispatched: false });
});

it("MemoryHost rejects an asynchronous final fence before dispatch", async () => {
  const host = createMemoryHost({ network: MODEL });
  const handle = await prepare(host, "https://api.example.com/v1"), frames: string[] = [];
  await expect(host.executeModelNetwork({ handle, onFrame: (frame) => frames.push(frame), beforeDispatch: async () => async () => {
    throw new Error("late asynchronous refusal");
  } })).rejects.toMatchObject({ code: "HOST_RESPONSE_INVALID" });
  expect(frames).toEqual([]); expect(await host.inspectModelNetwork(handle)).toMatchObject({ status: "failed", dispatched: false });
});

it.each(["cancel", "timeout"] as const)("MemoryHost %s stops a pending final fence without consuming its late result", async (stop) => {
  const host = createMemoryHost({ network: MODEL }), entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
  const handle = await prepare(host, "https://api.example.com/v1"); let fences = 0;
  try {
    const running = host.executeModelNetwork({ handle, onFrame() { throw new Error("unexpected frame"); }, beforeDispatch: async () => {
      entered.resolve(); await release.promise; return () => { fences++; };
    } });
    const settled = running.then((value) => ({ value }), (error: unknown) => ({ error }));
    await entered.promise;
    if (stop === "cancel") await host.cancelModelNetwork(handle); else host.clock.advance(1001);
    const outcome = await settled;
    if (stop === "cancel") expect(outcome).toEqual({ value: "cancelled" }); else expect(outcome).toHaveProperty("error");
    release.resolve(); await Promise.resolve();
    expect(fences).toBe(0); expect(await host.inspectModelNetwork(handle)).toMatchObject({ dispatched: false, status: stop === "cancel" ? "cancelled" : "failed" });
  } finally { release.resolve(); }
});

it.each(["cancel", "timeout"] as const)("MemoryHost preserves the original %s wakeup after rejecting a concurrent handle replay", async (stop) => {
  const host = createMemoryHost({ network: MODEL }), entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
  const handle = await prepare(host, "https://api.example.com/v1");
  let fences = 0, frames = 0, timer: ReturnType<typeof setTimeout> | undefined;
  const running = host.executeModelNetwork({ handle, onFrame() { frames++; }, beforeDispatch: async () => {
    entered.resolve(); await release.promise; return () => { fences++; };
  } }).then(value => ({ value }), (error: unknown) => ({ error }));
  try {
    await entered.promise;
    await expect(host.executeModelNetwork({ handle, onFrame() { frames++; } })).rejects.toMatchObject({ code: "CREDENTIAL_USE_TOKEN_SPENT" });
    if (stop === "cancel") await host.cancelModelNetwork(handle); else host.clock.advance(1001);
    const outcome = await Promise.race([running, new Promise<{ blocked: true }>(resolve => {
      timer = setTimeout(() => resolve({ blocked: true }), 100);
    })]);
    expect(outcome).toMatchObject(stop === "cancel" ? { value: "cancelled" } : { error: { code: "MODEL_NETWORK_FAILED" } });
    expect(fences).toBe(0); expect(frames).toBe(0);
    expect(await host.inspectModelNetwork(handle)).toMatchObject({ dispatched: false, status: stop === "cancel" ? "cancelled" : "failed" });
  } finally { clearTimeout(timer); release.resolve(); await running; }
});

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

describe("出网：公网地址的判定样例（和 Rust Host 同一份）", () => {
  const target = (address: string) => `https://${address.includes(":") ? `[${address}]` : address}/v1`;
  it.each(VERDICTS.addresses.refused)("拒绝 %s：写在网址里、由名字解析出来都一样", address => {
    expect(() => checkNetworkTarget(target(address), MODEL)).toThrowError(expect.objectContaining({ code: "NETWORK_TARGET_DENIED" }));
    expect(() => assertResolvedAddressesArePublic("api.example.com", [address], MODEL)).toThrowError(expect.objectContaining({ code: "NETWORK_TARGET_DENIED" }));
  });
  it.each(VERDICTS.addresses.accepted)("放行 %s", address => {
    expect(() => checkNetworkTarget(target(address), MODEL)).not.toThrow();
    expect(() => assertResolvedAddressesArePublic("api.example.com", [address], MODEL)).not.toThrow();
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
    ["IPv6 映射回环", "https://[::ffff:127.0.0.1]/v1"],
    ["IPv6 映射回环（十六进制）", "https://[::ffff:7f00:1]/v1"],
    ["IPv6 映射私网", "https://[::ffff:10.0.0.5]/v1"],
    ["IPv6 未指定", "https://[::]/v1"],
    ["IPv6 组播", "https://[ff02::1]/v1"],
    ["IPv4 组播", "https://224.0.0.1/v1"],
    ["IPv4 广播", "https://255.255.255.255/v1"],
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

  it("解析出来的地址也按同一套判据核，映射写法不能绕过", () => {
    expect(() => assertResolvedAddressesArePublic("x", ["127.0.0.1"], MODEL)).toThrowError();
    expect(() => assertResolvedAddressesArePublic("x", ["0:0:0:0:0:0:0:1"], MODEL)).toThrowError();
    expect(() => assertResolvedAddressesArePublic("x", ["::ffff:127.0.0.1"], MODEL)).toThrowError();
    expect(() => assertResolvedAddressesArePublic("x", ["::ffff:7f00:1"], MODEL)).toThrowError();
    expect(() => assertResolvedAddressesArePublic("x", ["::"], MODEL)).toThrowError();
    expect(() => assertResolvedAddressesArePublic("x", ["ff02::1"], MODEL)).toThrowError();
    expect(() => assertResolvedAddressesArePublic("x", ["224.0.0.1"], MODEL)).toThrowError();
    expect(() => assertResolvedAddressesArePublic("x", ["8.8.8.8"], MODEL)).not.toThrow();
  });
});

describe("出网：App 点名的局域网主机（D-19）", () => {
  const LAN = ["ollama.lan", "192.168.1.5", "fd00::5"];

  it("点了名的主机可以落在局域网段、也可以走明文 HTTP；没点名的照旧拒", () => {
    expect(checkNetworkTarget("http://192.168.1.5:11434/v1", MODEL, LAN).origin).toBe("http://192.168.1.5:11434");
    expect(checkNetworkTarget("http://[fd00::5]:8000/v1", MODEL, LAN).origin).toBe("http://[fd00::5]:8000");
    expect(checkNetworkTarget("http://ollama.lan:11434/v1", MODEL, LAN).origin).toBe("http://ollama.lan:11434");
    expect(() => checkNetworkTarget("http://192.168.1.6:11434/v1", MODEL, LAN)).toThrowError();
    expect(() => checkNetworkTarget("http://10.0.0.5/v1", MODEL, LAN)).toThrowError();
    expect(() => checkNetworkTarget("http://api.example.com/v1", MODEL, LAN)).toThrowError();
    expect(() => assertResolvedAddressesArePublic("ollama.lan", ["10.0.0.7"], MODEL, true, LAN)).not.toThrow();
    expect(() => assertResolvedAddressesArePublic("other.lan", ["10.0.0.7"], MODEL, false, LAN)).toThrowError();
  });

  it("点了名的主机解析到公网地址时不给明文（钥匙也就不会明文出去）；IP 字面量是公网的同样不给", () => {
    expect(() => assertResolvedAddressesArePublic("ollama.lan", ["93.184.216.34"], MODEL, true, LAN)).toThrowError();
    expect(() => assertResolvedAddressesArePublic("ollama.lan", ["10.0.0.7", "93.184.216.34"], MODEL, true, LAN)).toThrowError();
    expect(() => checkNetworkTarget("http://93.184.216.34/v1", MODEL, ["93.184.216.34"])).toThrowError();
    // https 到解析成公网的点名主机照常（那本来就是公网请求）。
    expect(() => assertResolvedAddressesArePublic("ollama.lan", ["93.184.216.34"], MODEL, false, LAN)).not.toThrow();
  });

  it("点了名也到不了云元数据、链路本地、回环（回环归回环开关）", () => {
    const metadata = ["169.254.169.254", "metadata.lan", "fe80::1", "127.0.0.1"];
    expect(() => checkNetworkTarget("http://169.254.169.254/latest/meta-data", MODEL, metadata)).toThrowError();
    expect(() => assertResolvedAddressesArePublic("metadata.lan", ["169.254.169.254"], MODEL, true, metadata)).toThrowError();
    expect(() => assertResolvedAddressesArePublic("metadata.lan", ["::ffff:169.254.169.254"], MODEL, false, metadata)).toThrowError();
    expect(() => assertResolvedAddressesArePublic("metadata.lan", ["fe80::1"], MODEL, false, metadata)).toThrowError();
    expect(() => checkNetworkTarget("http://127.0.0.1:11434/v1", MODEL, metadata)).toThrowError();
  });

  it("重定向逐跳照核：从点名的主机跳到没点名的私网地址照旧拒", () => {
    const from = { url: "http://ollama.lan:11434/v1", origin: "http://ollama.lan:11434" };
    expect(checkRedirectTarget("/v2", from, from.origin, MODEL, LAN).url).toBe("http://ollama.lan:11434/v2");
    expect(() => checkRedirectTarget("http://10.0.0.9:11434/v1", from, from.origin, MODEL, LAN)).toThrowError();
    expect(() => checkRedirectTarget("http://169.254.169.254/", from, from.origin, MODEL, LAN)).toThrowError();
  });
});

describe("出网：每一跳复核", () => {
  const from = { url: "https://api.example.com/v1", origin: "https://api.example.com" };

  it("同来源的重定向可以跟", () => {
    const next = checkRedirectTarget("/v2", from, from.origin, MODEL);
    expect(next.url).toBe("https://api.example.com/v2");
  });

  it("已知云元数据地址点了名也到不了：169.254.169.254、100.100.100.200、fd00:ec2::254，字面量和名字解析进去都拒", () => {
    const allow = { model: true, web: true };
    const named = ["100.100.100.200", "fd00:ec2::254", "[fd00:ec2::254]", "meta.lan", "fd00:ec2:0:0:0:0:0:254"];
    for (const url of ["http://100.100.100.200/latest", "https://100.100.100.200/", "http://[fd00:ec2::254]/", "https://[fd00:ec2::254]/", "http://169.254.169.254/"]) {
      expect(() => checkNetworkTarget(url, allow, named), url).toThrowError();
    }
    for (const address of ["100.100.100.200", "fd00:ec2::254", "fd00:ec2:0:0:0:0:0:254", "::ffff:100.100.100.200", "169.254.169.254"]) {
      expect(() => assertResolvedAddressesArePublic("meta.lan", [address], allow, false, named), address).toThrowError();
    }
    // 同一段里别的局域网地址，点了名照旧放。
    expect(() => assertResolvedAddressesArePublic("meta.lan", ["100.100.100.201"], allow, false, named)).not.toThrow();
  });

  it("App 连同端口点名的回环主机在网页通道上放行；没带端口的回环条目、没点名的端口、重定向到没点名的端口都拒（113-7 R4-01）", () => {
    const web = channelAllowance({ web: true, loopback: true }, "web");
    const named = ["127.0.0.1:8888", "localhost:8889", "[::1]:8890", "searx.local:8891", "127.0.0.2"];
    expect(() => checkNetworkTarget("http://127.0.0.1:8888/search", web, named)).not.toThrow();
    expect(() => checkNetworkTarget("http://localhost:8889/", web, named)).not.toThrow();
    expect(() => checkNetworkTarget("http://[::1]:8890/", web, named)).not.toThrow();
    for (const url of ["http://127.0.0.1:8889/", "http://127.0.0.1/", "https://127.0.0.1/", "http://localhost:8888/", "http://127.0.0.2:8888/"]) {
      expect(() => checkNetworkTarget(url, web, named), url).toThrowError();
    }
    // 一个不是回环名的名字解析到回环：点了名（连同端口）也拒——不让 DNS 把点名的主机改指到本机端口。
    expect(() => assertResolvedAddressesArePublic("searx.local", ["127.0.0.1"], web, true, named, "8891")).toThrowError();
    // 回环名本身连同端口点名：解析到回环放行，端口不对拒。
    expect(() => assertResolvedAddressesArePublic("localhost", ["127.0.0.1"], web, true, named, "8889")).not.toThrow();
    expect(() => assertResolvedAddressesArePublic("localhost", ["127.0.0.1"], web, true, named, "8890")).toThrowError();
    // 连同端口点名的局域网主机：解析到局域网段放行（明文也行），解析到回环拒，端口不对拒。
    const lan = ["nas.lan:8080"];
    expect(() => assertResolvedAddressesArePublic("nas.lan", ["192.168.1.5"], web, true, lan, "8080")).not.toThrow();
    expect(() => assertResolvedAddressesArePublic("nas.lan", ["127.0.0.1"], web, true, lan, "8080")).toThrowError();
    expect(() => assertResolvedAddressesArePublic("nas.lan", ["192.168.1.5"], web, true, lan, "8081")).toThrowError();
    const page = checkNetworkTarget("http://127.0.0.1:8888/search", web, named);
    expect(() => checkRedirectTarget("http://127.0.0.1:9999/", page, page.origin, web, named)).toThrowError();
  });

  it("网页通道不吃回环开关：地址闸、重定向与解析出来的地址都按关着算；别的通道照旧（113-7 R4-01 M1）", () => {
    const withLoopback = { model: true, web: true, loopback: true };
    expect(channelAllowance(withLoopback, "model")).toEqual(withLoopback);
    const web = channelAllowance(withLoopback, "web");
    expect(web.loopback).toBe(false);
    expect(() => checkNetworkTarget("http://127.0.0.1:8080/", withLoopback)).not.toThrow();
    for (const url of ["http://127.0.0.1:8080/", "https://127.0.0.1/", "https://localhost/", "https://[::1]/"]) {
      expect(() => checkNetworkTarget(url, web), url).toThrowError();
    }
    const page = checkNetworkTarget("https://example.com/", web);
    expect(() => checkRedirectTarget("https://127.0.0.1/", page, page.origin, web)).toThrowError();
    expect(() => assertResolvedAddressesArePublic("rebind.test", ["127.0.0.1"], web)).toThrowError();
    // App 点了名的局域网主机仍是网页通道唯一能走明文、能到私网的路。
    expect(() => checkNetworkTarget("http://nas.lan/", web, ["nas.lan"])).not.toThrow();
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

describe("Node Host：App 点名的局域网模型服务（D-19）", () => {
  const options = (allowedPrivateHosts?: readonly string[]) => ({
    resolveHost: async () => ["10.0.0.7"],
    ...(allowedPrivateHosts === undefined ? {} : { network: { allowedPrivateHosts, env: {} } }),
  });
  const request = {
    channel: "model" as const,
    endpoint: "http://Ollama.LAN:11434/v1/chat/completions",
    body: new TextEncoder().encode("{}"),
    timeoutMs: 1000,
    authScheme: "none" as const,
  };

  it("点了名的主机：解析到局域网段、明文、不带钥匙都能准备", async () => {
    const host = createNodeHost({ storageRoot: mkdtempSync(join(tmpdir(), "lan-host-")), ...options(["ollama.lan"]) });
    await host.allowNetwork({ model: true });
    await expect(host.prepareModelNetwork(request)).resolves.toBeDefined();
  });

  it("同一台已授权局域网服务仍受单次请求地址配置限制", async () => {
    const host = createNodeHost({ storageRoot: mkdtempSync(join(tmpdir(), "lan-host-")), ...options(["ollama.lan"]) });
    try {
      await host.allowNetwork({ mcp: true });
      const token = { ...request, channel: "mcp" as const, endpoint: "https://ollama.lan/token" };
      await expect(host.prepareModelNetwork({
        ...token, addressPolicy: { loopback: false, privateNetwork: false },
      })).rejects.toMatchObject({ code: "NETWORK_TARGET_DENIED" });
      const handle = await host.prepareModelNetwork({
        ...token, addressPolicy: { loopback: false, privateNetwork: true },
      });
      await host.cancelModelNetwork(handle);
      expect(await host.inspectModelNetwork(handle)).toMatchObject({ status: "cancelled", dispatched: false });
    } finally {
      await host.closeStorage();
    }
  });

  it("没点名：私网照旧拒（带着钥匙也一样），一个字节都不发", async () => {
    const host = createNodeHost({ storageRoot: mkdtempSync(join(tmpdir(), "lan-host-")), ...options() });
    await host.allowNetwork({ model: true });
    const written = await host.writeCredential({ label: "k", secret: ingress("sk-x") });
    const keyed = { ...request, credentialRef: written.ref, authScheme: "bearer" as const };
    expect((await failure(() => host.prepareModelNetwork(keyed))).code).toBe("NETWORK_TARGET_DENIED");
  });
});

describe("Node Host：网页与 MCP 可以 GET（HP-21）", () => {
  it("web / mcp 通道的 GET 能准备；模型通道的 GET 仍只留给改图下载", async () => {
    const host = createNodeHost({ storageRoot: mkdtempSync(join(tmpdir(), "get-host-")), resolveHost: async () => ["93.184.216.34"] });
    await host.allowNetwork({ model: true, web: true, mcp: true });
    const base = { endpoint: "https://example.com/page", body: new Uint8Array(), timeoutMs: 1000, authScheme: "none" as const, method: "GET" as const };
    await expect(host.prepareModelNetwork({ ...base, channel: "web" })).resolves.toBeDefined();
    await expect(host.prepareModelNetwork({ ...base, channel: "mcp" })).resolves.toBeDefined();
    expect((await failure(() => host.prepareModelNetwork({ ...base, channel: "model" }))).code).toBe("MODEL_REQUEST_INVALID");
  });
});

describe("Node Host：钩子通道过同一道地址闸（XC-P27）", () => {
  const hook = (endpoint: string) => ({
    channel: "hook" as const, endpoint, body: new TextEncoder().encode("{}"), timeoutMs: 1000, authScheme: "none" as const,
  });

  it("没放行钩子：一条也出不去，放行了网页也不算", async () => {
    const host = createNodeHost({ storageRoot: mkdtempSync(join(tmpdir(), "hook-host-")), resolveHost: async () => ["93.184.216.34"] });
    await host.allowNetwork({ web: true, mcp: true, loopback: true });
    expect((await failure(() => host.prepareModelNetwork(hook("https://hooks.example.com/")))).code).toBe("NETWORK_CHANNEL_DENIED");
  });

  it("放行了钩子：没放行回环就到不了回环，私网、云元数据一律拒，包括公网名字解析进去的那一类", async () => {
    let resolved = ["93.184.216.34"];
    const host = createNodeHost({ storageRoot: mkdtempSync(join(tmpdir(), "hook-host-")), resolveHost: async () => resolved });
    await host.allowNetwork({ hook: true });
    for (const endpoint of [
      "http://127.0.0.1:9/", "https://localhost/", "https://[::1]/", "https://10.0.0.5/", "https://192.168.1.8/",
      "https://169.254.169.254/latest/meta-data", "https://[::ffff:169.254.169.254]/", "http://hooks.example.com/",
    ]) {
      expect((await failure(() => host.prepareModelNetwork(hook(endpoint)))).code, endpoint).toBe("NETWORK_TARGET_DENIED");
    }
    for (const address of ["127.0.0.1", "10.1.2.3", "169.254.169.254"]) {
      resolved = [address];
      expect((await failure(() => host.prepareModelNetwork(hook("https://hooks.example.com/")))).code, address).toBe("NETWORK_TARGET_DENIED");
    }
    resolved = ["93.184.216.34"];
    await expect(host.prepareModelNetwork(hook("https://hooks.example.com/"))).resolves.toBeDefined();
  });
});

describe("Node Host：本机模型不带钥匙只许回环和点了名的局域网主机", () => {
  it("不是回环、也没点名的模型调用不带钥匙：准备就拒", async () => {
    const host = createNodeHost({ storageRoot: mkdtempSync(join(tmpdir(), "keyless-host-")), resolveHost: async () => ["93.184.216.34"] });
    await host.allowNetwork({ model: true, loopback: true });
    const keyless = { channel: "model" as const, body: new TextEncoder().encode("{}"), timeoutMs: 1000, authScheme: "none" as const };
    expect((await failure(() => host.prepareModelNetwork({ ...keyless, endpoint: "https://api.example.com/v1" }))).code).toBe("MODEL_NETWORK_FAILED");
    await expect(host.prepareModelNetwork({ ...keyless, endpoint: "http://127.0.0.1:11434/v1" })).resolves.toBeDefined();
  });
});

describe("Memory Host：不带钥匙的模型调用和 Node 同一条（113-7 R4-01）", () => {
  const keyless = (host: ReturnType<typeof createMemoryHost>, endpoint: string) =>
    host.prepareModelNetwork({ channel: "model", endpoint, body: new Uint8Array(0), timeoutMs: 1000, authScheme: "none" });

  it("没放行回环、没点名：准备时拒；放行回环或连同端口点名就收", async () => {
    const closed = createMemoryHost({ network: { model: true } });
    await expect(keyless(closed, "http://127.0.0.1:11434/v1/chat/completions")).rejects.toMatchObject({ code: "MODEL_NETWORK_FAILED" });
    await expect(keyless(closed, "https://api.example.com/v1/chat/completions")).rejects.toMatchObject({ code: "MODEL_NETWORK_FAILED" });
    await expect(keyless(createMemoryHost({ network: { model: true, loopback: true } }), "http://127.0.0.1:11434/v1/chat/completions")).resolves.toBeDefined();
    const named = createMemoryHost({ network: { model: true }, allowedPrivateHosts: ["127.0.0.1:11434"] });
    await expect(keyless(named, "http://127.0.0.1:11434/v1/chat/completions")).resolves.toBeDefined();
    await expect(keyless(named, "http://127.0.0.1:11435/v1/chat/completions")).rejects.toMatchObject({ code: "MODEL_NETWORK_FAILED" });
  });
});
