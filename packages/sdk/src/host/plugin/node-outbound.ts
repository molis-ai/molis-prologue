import { readFileSync } from "node:fs";
import { request as httpRequest, type IncomingMessage } from "node:http";
import { request as httpsRequest } from "node:https";
import type { LookupFunction, Socket } from "node:net";
import { isIP } from "node:net";
import { Readable } from "node:stream";
import { connect as tlsConnect, rootCertificates } from "node:tls";
import { createPrologueError } from "../../kernel/core/index.js";
import { isLoopbackHost, type EnterpriseNetworkDeclaration } from "../core/index.js";

/**
 * Node Host 的企业网络选项。**是这台机器的事实，不是场景配置**——所以它
 * 在 `createNodeHost` 上，不在 Runtime 的 `config` 里。
 */
export interface NodeNetworkOptions {
  /**
   * 一台 HTTP 代理。只认 `http://`：`https://` 代理和 SOCKS 这里不支持，
   * **建 Host 时就拒**，不静默直连。地址里的用户名口令用作代理的基本认证，
   * 留在 Host 闭包里，不进回执。
   *
   * 给了就只认它；不给才读环境里的 `HTTPS_PROXY` / `HTTP_PROXY` / `ALL_PROXY` / `NO_PROXY`（见 `env`）。
   */
  readonly proxy?: Readonly<{
    readonly url: string;
    /** 这些主机直连：精确匹配，或以 `.` 开头的后缀匹配；`*` 全部直连。 */
    readonly noProxy?: readonly string[];
  }>;
  /**
   * 额外信任的 CA（PEM 文件路径）。Host 建的时候自己读，**字节不经过 JS
   * 域代码**，也不进任何回执。加在内置根之上，不替换。
   *
   * 给了就只认它；不给才读环境里的 `NODE_EXTRA_CA_CERTS` / `SSL_CERT_FILE`（同样加在内置根之上）。
   */
  readonly extraCaFile?: string;
  /**
   * 代理与 CA 的环境变量从哪儿读。不给就是 `process.env`；给 `{}` 就不认环境。
   * **建 Host 时读一次**，之后改环境变量不影响这台 Host。
   *
   * 环境里的代理不认回环目标（本机服务经远端代理绕一圈只会连到代理自己），
   * 形态不认（`https://` / SOCKS）或 CA 文件读不到就当没配，不让整台 Host 建不起来——
   * 握手清单照实报 `none` / `bundled`。
   */
  readonly env?: Readonly<Record<string, string | undefined>>;
}

interface OutboundInit {
  readonly method: string;
  readonly headers: Headers;
  /** 没有就是不带正文（GET）。 */
  readonly body?: Uint8Array;
  readonly signal: AbortSignal;
  /** Same-send synchronous denial fence; transport waits cannot outlive its authorization. */
  readonly beforeSend: () => void;
  /** Pre-validated DNS addresses pinned to this exact hop so socket connect never re-resolves. */
  readonly resolvedAddresses?: readonly string[];
}

function pinnedLookup(addresses: readonly string[]): LookupFunction {
  const entries = addresses.map((address) => ({ address, family: isIP(address) || 4 }));
  const first = entries[0]!;
  return (_hostname, options, callback) => {
    if (typeof options === "object" && options !== null && options.all === true) {
      callback(null, entries);
      return;
    }
    callback(null, first.address, first.family);
  };
}

/** 出网传输：直连或经代理，信任内置根（加上额外 CA）。地址闸在这之前已经核过目标。 */
export interface OutboundTransport {
  readonly declaration: EnterpriseNetworkDeclaration;
  send(url: string, init: OutboundInit): Promise<Response>;
}

interface ParsedProxy {
  readonly host: string;
  readonly port: number;
  readonly authorization: string | undefined;
}

/** 哪类目标走哪台代理。`configured` 是 App 显式给的；`system` 是从环境变量读的。 */
interface ProxyRoute {
  readonly source: "configured" | "system";
  readonly http: ParsedProxy | undefined;
  readonly https: ParsedProxy | undefined;
  readonly noProxy: readonly string[];
}

function parseProxy(raw: string): ParsedProxy {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw createPrologueError("RUNTIME_OPTIONS_INVALID", "The proxy address is not a valid URL.");
  }
  if (url.protocol !== "http:") {
    // 不支持的形态不静默降级成直连——那会让人以为流量走了代理。
    throw createPrologueError(
      "RUNTIME_OPTIONS_INVALID",
      `Only an http:// proxy is supported; "${url.protocol}" is not.`,
    );
  }
  const authorization =
    url.username.length > 0
      ? `Basic ${Buffer.from(
          `${decodeURIComponent(url.username)}:${decodeURIComponent(url.password)}`,
        ).toString("base64")}`
      : undefined;
  return {
    host: url.hostname,
    port: url.port.length > 0 ? Number(url.port) : 80,
    authorization,
  };
}

/** `NO_PROXY` 的常见写法收成一种：去空白、小写，`*.corp` 当 `.corp`，去掉 `:端口`。 */
function normalizeNoProxy(entries: readonly string[]): string[] {
  return entries
    .map((one) => one.trim().toLowerCase())
    .map((one) => (one.startsWith("*.") ? one.slice(1) : one))
    .map((one) => (one.includes("[") || (one.match(/:/g) ?? []).length !== 1 ? one : one.slice(0, one.indexOf(":"))))
    .filter((one) => one.length > 0);
}

function configuredRoute(input: NonNullable<NodeNetworkOptions["proxy"]>): ProxyRoute {
  const proxy = parseProxy(input.url);
  return { source: "configured", http: proxy, https: proxy, noProxy: normalizeNoProxy(input.noProxy ?? []) };
}

/** 小写优先（curl 的约定），空串当没给。 */
function readEnv(env: Readonly<Record<string, string | undefined>>, ...names: readonly string[]): string | undefined {
  for (const name of names) {
    const value = env[name]?.trim();
    if (value !== undefined && value.length > 0) return value;
  }
  return undefined;
}

function environmentProxy(raw: string | undefined): ParsedProxy | undefined {
  if (raw === undefined) return undefined;
  try {
    // `proxy.corp:3128` 这种不带协议的写法按 http 读，和 curl 一样。
    return parseProxy(raw.includes("://") ? raw : `http://${raw}`);
  } catch {
    return undefined;
  }
}

function environmentRoute(env: Readonly<Record<string, string | undefined>>): ProxyRoute | undefined {
  const all = readEnv(env, "all_proxy", "ALL_PROXY");
  const http = environmentProxy(readEnv(env, "http_proxy", "HTTP_PROXY") ?? all);
  const https = environmentProxy(readEnv(env, "https_proxy", "HTTPS_PROXY") ?? all);
  if (http === undefined && https === undefined) return undefined;
  return { source: "system", http, https, noProxy: normalizeNoProxy((readEnv(env, "no_proxy", "NO_PROXY") ?? "").split(",")) };
}

/** 环境里的 CA 文件：读得到的加进来，读不到的跳过——少信任一个是安全的那一边。 */
function environmentCas(env: Readonly<Record<string, string | undefined>>): string[] {
  const paths = new Set([readEnv(env, "NODE_EXTRA_CA_CERTS"), readEnv(env, "SSL_CERT_FILE")]);
  const cas: string[] = [];
  for (const path of paths) {
    if (path === undefined) continue;
    try {
      cas.push(readFileSync(path, "utf8"));
    } catch {
      // 跳过。
    }
  }
  return cas;
}

/** 这一跳走哪台代理；`undefined` 就是直连。 */
function proxyFor(route: ProxyRoute | undefined, target: URL): ParsedProxy | undefined {
  if (route === undefined) return undefined;
  if (route.source === "system" && isLoopbackHost(target.hostname)) return undefined;
  if (bypassesProxy(target.hostname, route.noProxy)) return undefined;
  return target.protocol === "https:" ? route.https : route.http;
}

function readExtraCa(path: string): string {
  try {
    return readFileSync(path, "utf8");
  } catch {
    throw createPrologueError(
      "RUNTIME_OPTIONS_INVALID",
      "The extra CA file could not be read; nothing will be trusted by accident.",
    );
  }
}

/** 这台主机要不要绕开代理。 */
function bypassesProxy(hostname: string, noProxy: readonly string[]): boolean {
  const host = hostname.toLowerCase();
  return noProxy.some((entry) => {
    if (entry === "*") return true;
    const suffix = entry.startsWith(".") ? entry : `.${entry}`;
    return host === entry || host.endsWith(suffix);
  });
}

function plainHeaders(headers: Headers): Record<string, string> {
  const out: Record<string, string> = {};
  headers.forEach((value, key) => {
    out[key] = value;
  });
  return out;
}

/** 把 Node 的响应包成 `Response`，后面那段流式 / 超时 / 重定向处理一个字不改。 */
function toResponse(res: IncomingMessage): Response {
  const headers = new Headers();
  for (const [key, value] of Object.entries(res.headers)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) {
      for (const one of value) headers.append(key, one);
    } else {
      headers.set(key, value);
    }
  }
  const status = res.statusCode ?? 0;
  const bodyless = status === 204 || status === 205 || status === 304;
  return new Response(
    bodyless ? null : (Readable.toWeb(res) as unknown as ReadableStream),
    { status, headers },
  );
}

/** 和 `fetch` 失败时同一个形状：`cause.code` 才是判「字节有没有上线」的依据。 */
function asFetchFailure(error: unknown): TypeError {
  return new TypeError("fetch failed", { cause: error });
}

function awaitResponse(
  make: (onResponse: (res: IncomingMessage) => void) => import("node:http").ClientRequest,
  body: Uint8Array | undefined,
): Promise<Response> {
  return new Promise((resolve, reject) => {
    const req = make((res) => resolve(toResponse(res)));
    req.once("error", (error) => reject(asFetchFailure(error)));
    // 没有正文（GET）就只收尾，不写空字节。
    if (body === undefined) req.end();
    else req.end(body);
  });
}

function connectTunnel(
  proxy: ParsedProxy,
  targetHost: string,
  targetPort: number,
  signal: AbortSignal,
): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const req = httpRequest({
      host: proxy.host,
      port: proxy.port,
      method: "CONNECT",
      path: `${targetHost}:${targetPort}`,
      headers: {
        host: `${targetHost}:${targetPort}`,
        ...(proxy.authorization === undefined ? {} : { "proxy-authorization": proxy.authorization }),
      },
      signal,
    });
    req.once("connect", (res, socket) => {
      if (res.statusCode !== 200) {
        socket.destroy();
        reject(asFetchFailure(new Error(`The proxy refused the tunnel (${res.statusCode}).`)));
        return;
      }
      signal.addEventListener("abort", () => socket.destroy(), { once: true });
      resolve(socket);
    });
    req.once("error", (error) => reject(asFetchFailure(error)));
    req.end();
  });
}

/**
 * 建 Host 时定下这条出网传输。显式的 `proxy` / `extraCaFile` 各自盖过环境变量；
 * 环境只在这里读一次。**代理只是一条线路**：目标的地址闸、逐跳重定向复核和跨源剥认证头都在
 * 调用方（`node-network.ts`）对目标本身做，走不走代理都一样。
 */
export function createOutboundTransport(network: NodeNetworkOptions = {}): OutboundTransport {
  const env = network.env ?? process.env;
  const route = network.proxy !== undefined ? configuredRoute(network.proxy) : environmentRoute(env);
  const extraCas = network.extraCaFile !== undefined ? [readExtraCa(network.extraCaFile)] : environmentCas(env);
  // 传了 `ca` 就替换默认信任库，所以内置根要一起带上——「额外」是加在上面，不是换掉。
  const trust = extraCas.length === 0 ? undefined : [...rootCertificates, ...extraCas];

  return {
    declaration: {
      proxy: route?.source ?? "none",
      trust: trust === undefined ? "bundled" : "bundled+extra",
    },
    async send(url, init) {
      const target = new URL(url);
      // `URL.hostname` 给 IPv6 加着方括号；套接字要的是裸地址。
      const bareHostname = target.hostname.startsWith("[") ? target.hostname.slice(1, -1) : target.hostname;
      const headers = plainHeaders(init.headers);
      const path = `${target.pathname}${target.search}`;
      const proxy = proxyFor(route, target);
      const secure = target.protocol === "https:";
      const port = target.port.length > 0 ? Number(target.port) : secure ? 443 : 80;
      const lookup =
        init.resolvedAddresses !== undefined && init.resolvedAddresses.length > 0
          ? pinnedLookup(init.resolvedAddresses)
          : undefined;
      init.beforeSend();

      if (proxy === undefined) {
        return awaitResponse(
          (onResponse) =>
            secure
              ? httpsRequest(
                  {
                    host: bareHostname,
                    port,
                    method: init.method,
                    path,
                    headers,
                    signal: init.signal,
                    ...(lookup === undefined ? {} : { lookup }),
                    ...(trust === undefined ? {} : { ca: trust }),
                  },
                  onResponse,
                )
              : httpRequest(
                  {
                    host: bareHostname,
                    port,
                    method: init.method,
                    path,
                    headers,
                    signal: init.signal,
                    ...(lookup === undefined ? {} : { lookup }),
                  },
                  onResponse,
                ),
          init.body,
        );
      }
      if (!secure) {
        // 明文目标：把绝对 URL 交给代理，认证头仍在这里才注入过。
        return awaitResponse(
          (onResponse) =>
            httpRequest(
              {
                host: proxy.host,
                port: proxy.port,
                method: init.method,
                path: target.href,
                headers: {
                  ...headers,
                  host: target.host,
                  ...(proxy.authorization === undefined ? {} : { "proxy-authorization": proxy.authorization }),
                },
                signal: init.signal,
              },
              onResponse,
            ),
          init.body,
        );
      }
      // 加密目标：先让代理开隧道，TLS 在隧道里做，证书核对仍是我们这边。
      const tunnel = await connectTunnel(proxy, target.hostname, port, init.signal);
      try { init.beforeSend(); }
      catch (error) { tunnel.destroy(); throw error; }
      const tls = tlsConnect({
        socket: tunnel,
        servername: target.hostname,
        ...(trust === undefined ? {} : { ca: trust }),
      });
      return awaitResponse(
        (onResponse) =>
          httpsRequest(
            {
              host: target.hostname,
              port,
              method: init.method,
              path,
              headers,
              signal: init.signal,
              // **不给 agent。** 给 `false` 会让 Node 新建一个 Agent 并无视
              // `createConnection`——请求会绕开隧道直连目标，代理白开了。
              createConnection: () => tls,
            },
            onResponse,
          ),
        init.body,
      );
    },
  };
}
