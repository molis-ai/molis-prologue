import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer as createHttpServer, request as httpRequest, type Server } from "node:http";
import { createServer as createHttpsServer } from "node:https";
import { connect as netConnect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createNodeHost, type NodeHostOptions } from "../src/node.js";
import { createRuntime, type PrologueError } from "../src/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const KEY = "sk-live-enterprise-probe-0123456789";
const ingress = (text: string) => ({ plaintext: new TextEncoder().encode(text) });
const dirs: string[] = [];
const servers: Server[] = [];
let certDir: string;
let keyPem: string;
let certPem: string;

beforeAll(() => {
  // 一份现签的自签证书，只认 localhost / 127.0.0.1，两天就过期。
  certDir = mkdtempSync(join(tmpdir(), "ent-cert-"));
  execFileSync("openssl", [
    "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2",
    "-keyout", join(certDir, "key.pem"), "-out", join(certDir, "cert.pem"),
    "-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost,DNS:model.test,IP:127.0.0.1",
  ], { stdio: "ignore" });
  keyPem = join(certDir, "key.pem");
  certPem = join(certDir, "cert.pem");
});
afterAll(() => rmSync(certDir, { recursive: true, force: true }));
afterEach(() => {
  for (const server of servers.splice(0)) server.close();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function listen(server: Server, address = "127.0.0.1"): Promise<number> {
  servers.push(server);
  return new Promise((resolve) => {
    server.listen(0, address, () => resolve((server.address() as { port: number }).port));
  });
}

/** 一台本机 HTTP 代理：明文走绝对 URL 转发，加密走 CONNECT 隧道。两种都记下来。 */
async function proxy(onTunnel?: () => void, address?: string): Promise<{ port: number; absolute: string[]; tunnels: string[]; tunnelPorts: number[] }> {
  const absolute: string[] = [];
  const tunnels: string[] = [];
  /** 每条隧道在代理这一侧对目标开的本地端口——目标看到的对端端口必须是它，请求才算真走了隧道。 */
  const tunnelPorts: number[] = [];
  const server = createHttpServer((request, response) => {
    absolute.push(request.url ?? "");
    const target = new URL(request.url ?? "");
    const upstream = httpRequest(
      { host: target.hostname, port: Number(target.port), method: request.method, path: `${target.pathname}${target.search}`, headers: request.headers },
      (res) => {
        response.writeHead(res.statusCode ?? 502, res.headers);
        res.pipe(response);
      },
    );
    request.pipe(upstream);
  });
  server.on("connect", (request, socket, head) => {
    tunnels.push(request.url ?? "");
    // 隧道的目标名（`localhost` / `model.test`）都落到本机这台目标服务上。
    const url = request.url ?? "";
    const port = url.slice(url.lastIndexOf(":") + 1);
    const upstream = netConnect(Number(port), "127.0.0.1", () => {
      onTunnel?.();
      tunnelPorts.push(upstream.localPort ?? -1);
      socket.write("HTTP/1.1 200 Connection Established\r\n\r\n");
      if (head.length > 0) upstream.write(head);
      upstream.pipe(socket);
      socket.pipe(upstream);
    });
    upstream.on("error", () => socket.destroy());
  });
  return { port: await listen(server,address), absolute, tunnels, tunnelPorts };
}

/** 目标服务：记下每次请求带了什么头，回一帧就收。 */
function target(secure: boolean): Promise<{ port: number; seen: { path: string; hadKey: boolean; from: number; sni?: string | false | undefined; host?: string }[] }> {
  const seen: { path: string; hadKey: boolean; from: number; sni?: string | false | undefined; host?: string }[] = [];
  const handler = (request: import("node:http").IncomingMessage, response: import("node:http").ServerResponse) => {
    seen.push({
      path: request.url ?? "",
      hadKey: request.headers["x-api-key"] === KEY,
      from: request.socket.remotePort ?? -1,
      sni: (request.socket as { servername?: string | false }).servername,
      ...(request.headers.host === undefined ? {} : { host: request.headers.host }),
    });
    response.writeHead(200, { "content-type": "text/event-stream" });
    response.write("data: [DONE]\n\n");
    response.end();
  };
  const server = secure
    ? createHttpsServer({ key: readFileSync(keyPem), cert: readFileSync(certPem) }, handler)
    : createHttpServer(handler);
  return listen(server).then((port) => ({ port, seen }));
}

function nodeHost(network?: NodeHostOptions["network"], extra: Omit<NodeHostOptions, "network" | "storageRoot"> = {}) {
  const storageRoot = mkdtempSync(join(tmpdir(), "ent-"));
  dirs.push(storageRoot);
  return createNodeHost({ storageRoot, ...extra, ...(network === undefined ? {} : { network }) });
}

/** `model.test` 这个名字解析到本机目标服务；它不是回环名，所以环境代理会接手。 */
const resolveToLoopback = { resolveHost: async () => ["127.0.0.1"] as const };

/**
 * 环境代理不接解析到回环的目标，所以要它接手，地址闸那一步得看见一个公网地址。
 * `198.18.0.7`（fake-IP 段，地址闸放行、公网上没有这台机器）只交给代理去连——测试代理把每条隧道都落到本机目标服务上。
 */
const PUBLIC_PIN = "198.18.0.7";
const resolveToPublic = { resolveHost: async () => [PUBLIC_PIN] as const };

async function send(host: ReturnType<typeof createNodeHost>, endpoint: string): Promise<string[]> {
  await createRuntime({ app: APP, host, require: ["network"], network: { model: true, loopback: true } });
  const written = await host.writeCredential({ label: "k", secret: ingress(KEY) });
  const handle = await host.prepareModelNetwork({
    channel: "model",
    endpoint,
    credentialRef: written.ref,
    body: new TextEncoder().encode("{}"),
    timeoutMs: 5_000,
    authScheme: "x-api-key",
  });
  const frames: string[] = [];
  await host.executeModelNetwork({ handle, onFrame: (frame) => frames.push(frame) });
  return frames;
}

const failure = (run: () => Promise<unknown>): Promise<PrologueError> =>
  run().then(
    () => {
      throw new Error("expected a failure");
    },
    (error: unknown) => error as PrologueError,
  );

describe("企业网络只经 Host（真实本机代理、真实 HTTPS、现签证书）", () => {
  it("明文目标走代理：代理看见绝对 URL，目标收到带密钥的原请求", async () => {
    const p = await proxy();
    const t = await target(false);
    const host = nodeHost({ proxy: { url: `http://127.0.0.1:${p.port}` } });
    const frames = await send(host, `http://127.0.0.1:${t.port}/v1/messages`);
    expect(frames.join("")).toContain("[DONE]");
    expect(p.absolute).toEqual([`http://127.0.0.1:${t.port}/v1/messages`]);
    expect(t.seen.map((one) => [one.path, one.hadKey])).toEqual([["/v1/messages", true]]);
  }, 20_000);

  it("加密目标走代理：代理只看见一次 CONNECT，TLS 在隧道里用额外 CA 核过", async () => {
    const p = await proxy();
    const t = await target(true);
    const host = nodeHost({ proxy: { url: `http://127.0.0.1:${p.port}` }, extraCaFile: certPem }, resolveToLoopback);
    const frames = await send(host, `https://localhost:${t.port}/v1/messages`);
    expect(frames.join("")).toContain("[DONE]");
    expect(p.tunnels).toEqual([`127.0.0.1:${t.port}`]);
    expect(p.absolute).toEqual([]);
    expect(t.seen.map((one) => [one.path, one.hadKey])).toEqual([["/v1/messages", true]]);
    // **请求真的在隧道里**：目标看到的对端端口是代理开隧道时那条连接的本地端口，不是客户端直连的。
    expect(t.seen[0]?.from).toBe(p.tunnelPorts[0]);
  }, 20_000);

  it("refreshes the resource clock after CONNECT without a second App permission request", async () => {
    let elapsed = 0, asks = 0;
    const p = await proxy(() => { elapsed = 60_000; });
    const t = await target(true);
    const storageRoot = mkdtempSync(join(tmpdir(), "ent-clock-")); dirs.push(storageRoot);
    const host = createNodeHost({ storageRoot, ...resolveToLoopback,
      network: { proxy: { url: `http://127.0.0.1:${p.port}` }, extraCaFile: certPem },
      beforeNetworkDispatch: async () => { asks++; },
    });
    const readClock = host.readClock.bind(host);
    host.readClock = async () => {
      const now = await readClock();
      return { ...now, wallTimeMs: now.wallTimeMs + elapsed };
    };
    const runtime = await createRuntime({ app: APP, host, network: { model: true, loopback: true } });
    try {
      const credential = await host.writeCredential({ label: "k", secret: ingress(KEY) });
      const entry = runtime.resources.stage({ mediaKind: "binary", byteLength: 4, label: "audio" });
      entry.write(Uint8Array.from([0xff, 0xfb, 0x90, 0x00]));
      const audio = entry.publish().ref;
      runtime.resources.expireAt(audio, (await host.readClock()).wallTimeMs + 30_000);
      await expect(runtime.speech.transcribe({ audio, credentialRef: credential.ref, model: "transcript",
        protocol: "openai-transcriptions", endpoint: `https://localhost:${t.port}/transcribe` }))
        .rejects.toMatchObject({ code: "RESOURCE_EXPIRED" });
      expect(p.tunnels).toHaveLength(1);
      expect(asks).toBe(1);
      expect(t.seen).toEqual([]);
      expect(runtime.usageEntries().map(e => e.receipt.cost.source)).toEqual(["unknown"]);
      expect(runtime.resources.publishedBytes).toBe(4);
    } finally { await runtime.shutdown(); }
  }, 20_000);

  it("CONNECT 等待后的来源变化拒绝目标模型请求，并保留已发生的连接事实", async () => {
    const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
    let current = true, connects = 0, fences = 0;
    const sockets = new Set<import("node:stream").Duplex>();
    const proxyServer = createHttpServer();
    proxyServer.on("connect", (request, socket) => {
      connects++; entered.resolve();
      sockets.add(socket); socket.on("close", () => sockets.delete(socket));
      void release.promise.then(() => {
        if (socket.destroyed) return;
        const url = request.url ?? "";
        const upstream = netConnect(Number(url.slice(url.lastIndexOf(":") + 1)), "127.0.0.1", () => {
          socket.write("HTTP/1.1 200 Connection Established\r\n\r\n");
          upstream.pipe(socket); socket.pipe(upstream);
        });
        sockets.add(upstream); upstream.on("close", () => sockets.delete(upstream));
        upstream.on("error", () => socket.destroy());
      });
    });
    const port = await listen(proxyServer), t = await target(true);
    const storageRoot = mkdtempSync(join(tmpdir(), "ent-source-fence-")); dirs.push(storageRoot);
    const host = createNodeHost({ storageRoot, ...resolveToLoopback, network: { proxy: { url: `http://127.0.0.1:${port}` }, extraCaFile: certPem },
      beforeNetworkDispatch: async () => () => { fences++; if (!current) throw new Error("Source changed while CONNECT waited."); },
    });
    const runtime = await createRuntime({ app: APP, host, network: { model: true, loopback: true } });
    try {
      const written = await host.writeCredential({ label: "k", secret: ingress(KEY) });
      const handle = await host.prepareModelNetwork({ channel: "model", endpoint: `https://localhost:${t.port}/model`,
        credentialRef: written.ref, body: new TextEncoder().encode("{}"), timeoutMs: 5_000, authScheme: "x-api-key" });
      const running = host.executeModelNetwork({ handle, onFrame() {} });
      const rejected = expect(running).rejects.toMatchObject({ code: "EFFECT_NOT_AUTHORIZED" });
      await entered.promise; current = false; release.resolve(); await rejected;
      expect(connects).toBe(1); expect(fences).toBe(3); expect(t.seen).toEqual([]);
      expect(await host.inspectModelNetwork(handle)).toMatchObject({ status: "failed", dispatched: true, retryable: false });
    } finally {
      release.resolve(); for (const socket of sockets) socket.destroy(); await runtime.shutdown();
    }
  }, 20_000);

  it("额外 CA 直连自签的 HTTPS 能连上；不给就连不上", async () => {
    const t = await target(true);
    const trusted = nodeHost({ extraCaFile: certPem });
    expect((await send(trusted, `https://localhost:${t.port}/v1`)).join("")).toContain("[DONE]");
    const untrusted = nodeHost();
    // 没给额外 CA 就是连不上：TLS 在握手就断，目标一次都没看见第二个请求。
    const error = await failure(() => send(untrusted, `https://localhost:${t.port}/v1`));
    expect(error.code).toBeTruthy();
    expect(t.seen).toHaveLength(1);
  }, 20_000);

  it("noProxy 里的主机直连：代理一次都没看见", async () => {
    const p = await proxy();
    const t = await target(false);
    const host = nodeHost({ proxy: { url: `http://127.0.0.1:${p.port}`, noProxy: ["127.0.0.1"] } });
    await send(host, `http://127.0.0.1:${t.port}/direct`);
    expect(p.absolute).toEqual([]);
    expect(p.tunnels).toEqual([]);
    expect(t.seen.map((one) => [one.path, one.hadKey])).toEqual([["/direct", true]]);
  }, 20_000);

  it("地址闸不因代理放松：指向元数据地址的请求在派出前就被拒，代理零请求", async () => {
    const p = await proxy();
    const host = nodeHost({ proxy: { url: `http://127.0.0.1:${p.port}` } });
    const error = await failure(() => send(host, "http://169.254.169.254/latest/meta-data"));
    expect(error.code).toBe("NETWORK_TARGET_DENIED");
    expect(p.absolute).toEqual([]);
  }, 20_000);

  it("握手清单照实报：配了就是 configured / bundled+extra，没配就是 none / bundled", async () => {
    // `env: {}`：不认跑测试这台机器自己的代理环境变量。
    const plain = await nodeHost({ env: {} }).handshake({ app: APP });
    expect(plain.manifest.enterpriseNetwork).toEqual({ proxy: "none", trust: "bundled" });
    const p = await proxy();
    const configured = await nodeHost({ proxy: { url: `http://127.0.0.1:${p.port}` }, extraCaFile: certPem }).handshake({ app: APP });
    expect(configured.manifest.enterpriseNetwork).toEqual({ proxy: "configured", trust: "bundled+extra" });
  });

  it("没显式给 proxy / extraCaFile：走环境里的 HTTPS_PROXY 隧道，用 NODE_EXTRA_CA_CERTS 核证书（加在内置根之上）", async () => {
    const p = await proxy();
    const t = await target(true);
    const host = nodeHost(
      { env: { HTTPS_PROXY: `http://127.0.0.1:${p.port}`, NODE_EXTRA_CA_CERTS: certPem } },
      resolveToPublic,
    );
    const frames = await send(host, `https://model.test:${t.port}/v1/messages`);
    expect(frames.join("")).toContain("[DONE]");
    expect(p.tunnels).toEqual([`${PUBLIC_PIN}:${t.port}`]);
    expect(t.seen.map((one) => [one.path, one.hadKey])).toEqual([["/v1/messages", true]]);
    expect(t.seen[0]?.from).toBe(p.tunnelPorts[0]);
    expect((await host.handshake({ app: APP })).manifest.enterpriseNetwork).toEqual({ proxy: "system", trust: "bundled+extra" });
  }, 20_000);

  it("SSL_CERT_FILE 同样加在内置根之上；小写 https_proxy 也认", async () => {
    const p = await proxy();
    const t = await target(true);
    const host = nodeHost({ env: { https_proxy: `127.0.0.1:${p.port}`, SSL_CERT_FILE: certPem } }, resolveToPublic);
    expect((await send(host, `https://model.test:${t.port}/v1`)).join("")).toContain("[DONE]");
    expect(p.tunnels).toEqual([`${PUBLIC_PIN}:${t.port}`]);
  }, 20_000);

  it("环境 NO_PROXY 里的主机、回环目标（名字或解析到的地址）：都直连，环境代理一次都没看见", async () => {
    const p = await proxy();
    const t = await target(true);
    const env = { HTTPS_PROXY: `http://127.0.0.1:${p.port}`, NO_PROXY: "other.example, .test", NODE_EXTRA_CA_CERTS: certPem };
    await send(nodeHost({ env }, resolveToLoopback), `https://model.test:${t.port}/direct`);
    await send(nodeHost({ env: { HTTPS_PROXY: env.HTTPS_PROXY, NODE_EXTRA_CA_CERTS: certPem } }), `https://localhost:${t.port}/loop`);
    // 名字不是回环、但地址闸解析到回环：同样直连。
    await send(nodeHost({ env: { HTTPS_PROXY: env.HTTPS_PROXY, NODE_EXTRA_CA_CERTS: certPem } }, resolveToLoopback), `https://model.test:${t.port}/resolved`);
    expect(p.tunnels).toEqual([]);
    expect(t.seen.map((one) => one.path)).toEqual(["/direct", "/loop", "/resolved"]);
  }, 20_000);

  it("显式 proxy 盖过环境：环境里那台代理零请求", async () => {
    const fromEnv = await proxy();
    const explicit = await proxy();
    const t = await target(true);
    const host = nodeHost(
      { proxy: { url: `http://127.0.0.1:${explicit.port}` }, env: { HTTPS_PROXY: `http://127.0.0.1:${fromEnv.port}`, NODE_EXTRA_CA_CERTS: certPem } },
      resolveToPublic,
    );
    await send(host, `https://model.test:${t.port}/v1`);
    expect(explicit.tunnels).toEqual([`${PUBLIC_PIN}:${t.port}`]);
    expect(fromEnv.tunnels).toEqual([]);
    expect((await host.handshake({ app: APP })).manifest.enterpriseNetwork).toEqual({ proxy: "configured", trust: "bundled+extra" });
  }, 20_000);

  it("环境代理不放松地址闸：元数据地址与解析进元数据的名字都在派出前被拒，代理零请求", async () => {
    const p = await proxy();
    const env = { HTTPS_PROXY: `http://127.0.0.1:${p.port}`, HTTP_PROXY: `http://127.0.0.1:${p.port}` };
    const literal = await failure(() => send(nodeHost({ env }), "https://169.254.169.254/latest/meta-data"));
    expect(literal.code).toBe("NETWORK_TARGET_DENIED");
    const named = await failure(() =>
      send(nodeHost({ env }, { resolveHost: async () => ["169.254.169.254"] }), "https://metadata.test/latest/meta-data"),
    );
    expect(named.code).toBe("NETWORK_TARGET_DENIED");
    expect(p.tunnels).toEqual([]);
    expect(p.absolute).toEqual([]);
  }, 20_000);

  it("代理拿到的是地址闸钉住的地址，不是名字；SNI 与 Host 头仍是目标名", async () => {
    const p = await proxy();
    const t = await target(true);
    const host = nodeHost({ proxy: { url: `http://127.0.0.1:${p.port}` }, extraCaFile: certPem }, resolveToPublic);
    await send(host, `https://model.test:${t.port}/pinned`);
    expect(p.tunnels).toEqual([`${PUBLIC_PIN}:${t.port}`]);
    expect(p.tunnels.join("")).not.toContain("model.test");
    expect(t.seen.map((one) => [one.path, one.sni, one.host])).toEqual([["/pinned", "model.test", `model.test:${t.port}`]]);
  }, 20_000);

  it("大写 HTTP_PROXY 不认（httpoxy）；环境代理不接带钥匙的明文请求", async () => {
    const p = await proxy();
    const upper = nodeHost({ env: { HTTP_PROXY: `http://127.0.0.1:${p.port}` } });
    expect((await upper.handshake({ app: APP })).manifest.enterpriseNetwork).toMatchObject({ proxy: "none" });
    const t = await target(false);
    const lower = nodeHost({ env: { http_proxy: `http://127.0.0.1:${p.port}` } });
    expect((await lower.handshake({ app: APP })).manifest.enterpriseNetwork).toMatchObject({ proxy: "system" });
    // 明文目标只可能是回环（地址闸），而且带着钥匙：环境代理一次都没看见，钥匙直达目标。
    await send(lower, `http://127.0.0.1:${t.port}/plain`);
    expect(p.absolute).toEqual([]);
    expect(t.seen.map((one) => [one.path, one.hadKey])).toEqual([["/plain", true]]);
  }, 20_000);

  it("IPv6 目标与 noProxy 比的是去掉方括号的地址", async () => {
    const p = await proxy();
    const seen: string[] = [];
    const server = createHttpServer((request, response) => {
      seen.push(request.url ?? "");
      response.writeHead(200, { "content-type": "text/event-stream" });
      response.end("data: [DONE]\n\n");
    });
    servers.push(server);
    const port = await new Promise<number>((resolve) => server.listen(0, "::1", () => resolve((server.address() as { port: number }).port)));
    const host = nodeHost({ proxy: { url: `http://127.0.0.1:${p.port}`, noProxy: ["::1"] } });
    expect((await send(host, `http://[::1]:${port}/v6`)).join("")).toContain("[DONE]");
    expect(p.absolute).toEqual([]);
    expect(seen).toEqual(["/v6"]);
  }, 20_000);

  it("环境里不认的代理形态、读不到的 CA 文件：不拖垮建 Host，照实报 none / bundled", async () => {
    const host = nodeHost({ env: { HTTPS_PROXY: "socks5://127.0.0.1:1080", NODE_EXTRA_CA_CERTS: join(certDir, "missing.pem") } });
    expect((await host.handshake({ app: APP })).manifest.enterpriseNetwork).toEqual({ proxy: "none", trust: "bundled" });
  });

  it("真实 IPv6 代理可访问固定的 IPv4 本机目标",async ()=>{
    const p=await proxy(undefined,"::1");
    const t=await target(false);
    const host=nodeHost({proxy:{url:`http://[::1]:${p.port}`}});
    expect((await send(host,`http://127.0.0.1:${t.port}/exact`)).join("")).toContain("[DONE]");
    expect(p.absolute).toEqual([`http://127.0.0.1:${t.port}/exact`]);
    expect(t.seen[0]?.hadKey).toBe(true);
  });
  it("可读空文件和非证书不能被当作额外信任根",async ()=>{
    for(const text of ["","ordinary non-certificate text"]){
      const file=join(certDir,"empty.pem");
      writeFileSync(file,text);
      expect(()=>nodeHost({extraCaFile:file})).toThrow(/CA/);
      expect((await nodeHost({env:{SSL_CERT_FILE:file}}).handshake({app:APP})).manifest.enterpriseNetwork?.trust).toBe("bundled");
    }
  });

  it("不支持的代理形态、读不到的 CA：建 Host 就失败，不静默直连", () => {
    for (const url of ["socks5://127.0.0.1:1080", "https://proxy.example:3128", "not a url"]) {
      expect(() => nodeHost({ proxy: { url } })).toThrow(/RUNTIME_OPTIONS_INVALID|proxy/);
    }
    expect(() => nodeHost({ extraCaFile: join(certDir, "missing.pem") })).toThrow(/CA/);
  });
});
