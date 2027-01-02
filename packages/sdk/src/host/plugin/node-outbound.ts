import { X509Certificate } from "node:crypto";
import { readFileSync } from "node:fs";
import { request as httpRequest, type IncomingMessage } from "node:http";
import { request as httpsRequest } from "node:https";
import type { LookupFunction, Socket } from "node:net";
import { isIP, connect as connectTcp } from "node:net";
import { Readable } from "node:stream";
import { connect as tlsConnect, getCACertificates } from "node:tls";
import { createPrologueError, type ExactRef } from "../../kernel/core/index.js";
import { isLoopbackHost, type EnterpriseNetworkDeclaration } from "../core/index.js";

/**
 * Node Host 的企业网络选项。**是这台机器的事实，不是场景配置**——所以它
 * 在 `createNodeHost` 上，不在 Runtime 的 `config` 里。
 */
export interface NodeNetworkOptions {
  /** Exact CONNECT hosts, optionally host:port. Read per command and rechecked at connection time.
   * Only applies to separately authorized commands with grants.network. */
  readonly commandHosts?: readonly string[] | ((root: ExactRef<"authorized-root">) => readonly string[]);
  /**
   * Whether an isolated foreground or background command may use this machine's own ports: listen on one, and connect to whatever
   * listens here. Off by default. Asked per command and once more as it starts. The operating system cannot take it back from a running
   * command, so an App that withdraws it cancels the commands whose dispatch context said `localPorts`.
   *
   * It opens every local service to the command, a local proxy that reaches further included. A server the command starts on all
   * addresses can be reached from the local network, as one the person starts can. macOS only: on Linux a command's loopback is always
   * its own, private to it.
   */
  readonly commandLocalPorts?: boolean | ((root: ExactRef<"authorized-root">) => boolean);
  /**
   * 一台 HTTP 代理。只认 `http://`：`https://` 代理和 SOCKS 这里不支持，
   * **建 Host 时就拒**，不静默直连。地址里的用户名口令用作代理的基本认证，
   * 留在 Host 闭包里，不进回执。
   *
   * 给了就只认它；不给才读环境里的 `HTTPS_PROXY` / 小写 `http_proxy` / `ALL_PROXY` / `NO_PROXY`（见 `env`）。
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
   * 给了就只认它；不给才读环境里的 `SSL_CERT_FILE`（与进程启动时不同的 `NODE_EXTRA_CA_CERTS` 也算；启动时那份 Node 已信任），只加在 Node 默认信任库之上。
   */
  readonly extraCaFile?: string;
  /**
   * 代理与 CA 的环境变量从哪儿读。不给就是 `process.env`；给 `{}` 就不认环境。
   * **建 Host 时读一次**，之后改环境变量不影响这台 Host。
   *
   * 环境里的代理不认回环目标与带认证头的明文请求（本机服务经远端代理绕一圈只会连到代理自己），
   * 形态不认（`https://` / SOCKS）或 CA 文件读不到就当没配，不让整台 Host 建不起来——
   * 握手清单照实报 `none` / `bundled`。
   */
  readonly env?: Readonly<Record<string, string | undefined>>;
  /**
   * App 点名的主机（主机名或 IP 字面量，精确匹配，可带端口：`nas.lan`、`[fd00::1]`、`localhost:8888`、
   * `[::1]:8888`）：自建的 Ollama / vLLM / 内网网关（`D-19`），本机的 SearXNG / 文档服务（113-7 R4-01）。
   * 默认空——私网照旧一律拒。点了名的主机解析到 RFC 1918 / CGNAT / IPv6 唯一本地段时放行，也可以走
   * 明文 HTTP。**回环只认连同端口点名的条目**（不带端口的回环条目不算「任何端口」，同一台主机上没点名的端口
   * 照旧拒）；点了名的回环主机在网页通道上也放（网页通道不吃 `allowNetwork({ loopback })`）。
   * **云元数据 `169.254.169.254` 与其它链路本地、未指定、组播地址永远拒**。重定向逐跳照核：跳到没点名的
   * 主机或端口照旧拒。名单只来自这里——模型、工具参数、网页内容里出现的名字一概不算。
   */
  readonly allowedPrivateHosts?: readonly string[];
}

interface OutboundInit {
  readonly method: string;
  readonly authenticated?: boolean;
  readonly headers: Headers;
  /** 没有就是不带正文（GET）。 */
  readonly body?: Uint8Array;
  readonly signal: AbortSignal;
  /** Refresh request authority after a proxy tunnel becomes ready. */
  readonly afterConnect?: () => Promise<void>;
  /** Same-send synchronous denial fence; transport waits cannot outlive its authorization. */
  readonly beforeSend: () => void;
  /** Invoked at most once after the request body finishes writing or an HTTP response starts. */
  readonly onRequestSent?: () => void;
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
  tunnel(host: string, address: string, port: number, signal: AbortSignal): Promise<Socket>;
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
    host: url.hostname.startsWith("[") ? url.hostname.slice(1, -1) : url.hostname,
    port: url.port.length > 0 ? Number(url.port) : 80,
    authorization,
  };
}

/** `NO_PROXY` 的常见写法收成一种：去空白、小写，`*.corp` 当 `.corp`，去掉 `:端口`。 */
function normalizeNoProxy(entries: readonly string[]): string[] {
  return entries
    .map((one) => one.trim().toLowerCase())
    .map((one) => (one.startsWith("*.") ? one.slice(1) : one))
    .map((one) => (one.startsWith("[") && one.includes("]") ? one.slice(1, one.indexOf("]")) : one))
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
  // 明文目标只认小写 `http_proxy`（curl 的做法）：大写 `HTTP_PROXY` 可被 CGI 式的 `Proxy:` 请求头注入（httpoxy）。
  const http = environmentProxy(readEnv(env, "http_proxy") ?? all);
  const https = environmentProxy(readEnv(env, "https_proxy", "HTTPS_PROXY") ?? all);
  if (http === undefined && https === undefined) return undefined;
  return { source: "system", http, https, noProxy: normalizeNoProxy((readEnv(env, "no_proxy", "NO_PROXY") ?? "").split(",")) };
}

/**
 * 环境里 Node 默认信任库**还没有**的 CA：`SSL_CERT_FILE`，以及和进程启动时不同的 `NODE_EXTRA_CA_CERTS`
 * （启动时那份 Node 自己已经装进默认库了，不必为它换掉整张信任表）。读不到的跳过——少信任一个是安全的那一边。
 */
function environmentCas(env: Readonly<Record<string, string | undefined>>): string[] {
  const paths = new Set([readEnv(env, "SSL_CERT_FILE")]);
  const extra = readEnv(env, "NODE_EXTRA_CA_CERTS");
  if (extra !== undefined && extra !== process.env.NODE_EXTRA_CA_CERTS?.trim()) paths.add(extra);
  const cas: string[] = [];
  for (const path of paths) {
    if (path === undefined) continue;
    try {
      cas.push(readExtraCa(path));
    } catch {
      // 跳过。
    }
  }
  return cas;
}

const CREDENTIAL_HEADERS = ["authorization", "x-api-key", "x-goog-api-key", "x-subscription-token"] as const;

/**
 * 这一跳走哪台代理；`undefined` 就是直连。`host` 是去掉方括号的目标名，`pinned` 是地址闸核过、要连的那个地址。
 *
 * 环境（`system`）代理有两条额外的不接：回环目标（名字或钉住的地址是回环——经远端代理只会连到代理自己），
 * 和带认证头的明文请求（钥匙不交给一台环境变量指定的代理明文转手）。App 显式配的代理不受这两条限制。
 */
function proxyFor(route: ProxyRoute | undefined, secure: boolean, host: string, pinned: string | undefined, headers: Headers, authenticated = false): ParsedProxy | undefined {
  if (route === undefined) return undefined;
  if (route.source === "system") {
    if (isLoopbackHost(host) || (pinned !== undefined && isLoopbackHost(pinned))) return undefined;
    if (!secure && (authenticated || CREDENTIAL_HEADERS.some((name) => headers.has(name)))) return undefined;
  }
  if (bypassesProxy(host, route.noProxy)) return undefined;
  return secure ? route.https : route.http;
}

/** 交给代理的目标地址：钉住的地址（IPv6 加方括号），没有就用名字。代理据此连，不再自己解析。 */
function proxyAuthority(host: string, pinned: string | undefined, port: number): string {
  const address = pinned ?? host;
  return `${isIP(address) === 6 ? `[${address}]` : address}:${port}`;
}

function readExtraCa(path: string): string {
  try {
    const bundle = readFileSync(path, "utf8");
    // Match the PEM input accepted by Node TLS. An empty trust extension
    // must not change the network declaration.
    new X509Certificate(bundle);
    return bundle;
  } catch {
    throw createPrologueError(
      "RUNTIME_OPTIONS_INVALID",
      "The extra CA file could not be read as a certificate; nothing will be trusted by accident.",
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
  onRequestSent?: () => void,
): Promise<Response> {
  return new Promise((resolve, reject) => {
    let sent = false;
    const markSent = () => {
      if (sent || onRequestSent === undefined) return;
      sent = true;
      onRequestSent();
    };
    const req = make((res) => {
      markSent();
      try {
        resolve(toResponse(res));
      } catch (error) {
        res.destroy();
        reject(asFetchFailure(error));
      }
    });
    if (onRequestSent !== undefined) req.once("finish", markSent);
    req.once("error", (error) => reject(asFetchFailure(error)));
    // 没有正文（GET）就只收尾，不写空字节。
    if (body === undefined) req.end();
    else req.end(body);
  });
}

function connectTunnel(
  proxy: ParsedProxy,
  authority: string,
  signal: AbortSignal,
): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const req = httpRequest({
      host: proxy.host,
      port: proxy.port,
      method: "CONNECT",
      path: authority,
      headers: {
        host: authority,
        ...(proxy.authorization === undefined ? {} : { "proxy-authorization": proxy.authorization }),
      },
      signal,
    });
    req.once("connect", (res, socket, head) => {
      if (res.statusCode !== 200) {
        socket.destroy();
        reject(asFetchFailure(new Error(`The proxy refused the tunnel (${res.statusCode}).`)));
        return;
      }
      if (head.length > 0) {
        socket.unshift(head);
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
 * 调用方（`node-network.ts`）对目标本身做，走不走代理都一样；交给代理的是地址闸钉住的那个地址，
 * 代理不再自己解析目标名。
 */
export function createOutboundTransport(network: NodeNetworkOptions = {}): OutboundTransport {
  const env = network.env ?? process.env;
  const route = network.proxy !== undefined ? configuredRoute(network.proxy) : environmentRoute(env);
  const extraCas = network.extraCaFile !== undefined ? [readExtraCa(network.extraCaFile)] : environmentCas(env);
  /*
   * 只有 Node 默认信任库里没有的 CA 才需要一张显式的 `ca` 表——传了它就替换默认库，所以底子用
   * 默认库本身（内置根 + 启动时的 `NODE_EXTRA_CA_CERTS` + `--use-system-ca`），「额外」是加在上面，不是换掉。
   */
  const trust = extraCas.length === 0 ? undefined : [...getCACertificates("default"), ...extraCas];

  return {
    declaration: {
      proxy: route?.source ?? "none",
      trust: trust !== undefined || getCACertificates("extra").length > 0 ? "bundled+extra" : "bundled",
    },
    async tunnel(host, address, port, signal) {
      signal.throwIfAborted();
      const proxy = proxyFor(route, true, host, address, new Headers());
      if (proxy) return connectTunnel(proxy, proxyAuthority(host, address, port), signal);
      return new Promise<Socket>((resolve,reject) => {
        const socket = connectTcp({ host: address, port, signal });
        socket.once("connect", () => resolve(socket));
        socket.once("error", reject);
      });
    },
    async send(url, init) {
      const target = new URL(url);
      // `URL.hostname` 给 IPv6 加着方括号；套接字、SNI 和 `NO_PROXY` 比较要的都是裸地址。
      const host = target.hostname.startsWith("[") ? target.hostname.slice(1, -1) : target.hostname;
      const headers = plainHeaders(init.headers);
      const path = `${target.pathname}${target.search}`;
      const secure = target.protocol === "https:";
      const port = target.port.length > 0 ? Number(target.port) : secure ? 443 : 80;
      const pinned = init.resolvedAddresses !== undefined && init.resolvedAddresses.length > 0 ? init.resolvedAddresses[0] : undefined;
      const lookup = pinned === undefined ? undefined : pinnedLookup(init.resolvedAddresses!);
      const proxy = proxyFor(route, secure, host, pinned, init.headers, init.authenticated);
      init.beforeSend();

      if (proxy === undefined) {
        return awaitResponse(
          (onResponse) =>
            secure
              ? httpsRequest(
                  {
                    host,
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
                    host,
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
          init.onRequestSent,
        );
      }
      const authority = proxyAuthority(host, pinned, port);
      if (!secure) {
        // 明文目标：绝对 URL 指向钉住的地址，`Host` 仍是目标名；认证头仍在这里才注入过。
        return awaitResponse(
          (onResponse) =>
            httpRequest(
              {
                host: proxy.host,
                port: proxy.port,
                method: init.method,
                path: `http://${authority}${path}`,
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
          init.onRequestSent,
        );
      }
      // 加密目标：让代理对钉住的地址开隧道，TLS 在隧道里做，SNI 与证书核对按目标名、在我们这边。
      const tunnel = await connectTunnel(proxy, authority, init.signal);
      try {
        // Waiting for CONNECT can cross an input's expiry or a Run's deadline.
        await init.afterConnect?.();
        init.beforeSend();
      }
      catch (error) { tunnel.destroy(); throw error; }
      const tls = tlsConnect({
        socket: tunnel,
        // IP 字面目标不能当 SNI（RFC 6066），按地址核证书。
        ...(isIP(host) === 0 ? { servername: host } : { host }),
        ...(trust === undefined ? {} : { ca: trust }),
      });
      return awaitResponse(
        (onResponse) =>
          httpsRequest(
            {
              host,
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
        init.onRequestSent,
      );
    },
  };
}
