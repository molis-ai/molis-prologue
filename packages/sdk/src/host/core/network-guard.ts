import type { ModelNetworkPrepareInput } from "./contract.js";
import { createPrologueError, type ProviderReason } from "../../kernel/core/index.js";

/**
 * 出网通道。三类不能互相冒充：放行了模型不等于放行了网页。
 *
 * 现役只有 `model` 有真实出网路径；`web` 是通道名，等网页抓取真的进来
 * 时才有产出方。在那之前网页出网次数天然为零。
 */
export type NetworkChannel = "model" | "web" | "mcp" | "hook";

/**
 * 哪几条通道**必须带钥匙**。
 *
 * `model` 在里面：一次没有钥匙的模型调用是 bug 不是功能，放过去只会
 * 在对方那边变成一个 401。`web` 和 `mcp` 不在：公开网页没有钥匙，而
 * 本机起的 MCP 服务同样多半没有。
 */
export const CHANNELS_NEEDING_CREDENTIAL: readonly NetworkChannel[] = ["model"];

/** App 声明它要用哪些通道。默认全关——分册要求「默认拒绝，放行要显式」。 */
export interface NetworkAllowance {
  readonly model?: boolean;
  readonly web?: boolean;
  /**
   * 连外部 MCP 服务。**默认关，而且和 `web` 分开。**
   *
   * 放行了网页不等于放行了 MCP：前者是读一页公开内容，后者是让一个
   * 外部服务往这台机器上挂一批能被模型点名的工具。
   */
  readonly mcp?: boolean;
  /**
   * 让钩子往外发。**默认关，而且和上面几条都分开。**
   *
   * 放行了网页也不等于放行了钩子：前者是读一页公开内容，后者是把
   * 这台机器上正在发生的事（哪个工具、什么输入）送出去。
   */
  readonly hook?: boolean;
  /**
   * 本机回环要显式打开，默认关。开了才允许 `localhost` / `127.0.0.1`
   * 这类地址，也才允许对回环用明文 HTTP（本地模型服务常见）。
   */
  readonly loopback?: boolean;
}

export const DENY_ALL: NetworkAllowance = {};

export function isChannelAllowed(allowance: NetworkAllowance, channel: NetworkChannel): boolean {
  return allowance[channel] === true;
}

/**
 * 这一条通道的地址闸按哪份放行算。**网页通道不吃回环开关**：App 为本机模型 / MCP 服务开的 `loopback` 是整台
 * Runtime 的，网页抓取（`fetch-page`、网页摄入、网页搜索）是模型能点名任意网址的那条路——吃了这个开关，一页被
 * 注入的网页就能让模型去 GET 本机服务。网页通道上回环、私网、链路本地、云元数据一律拒，http 与 https 同一道闸；
 * 唯一例外是 App 点了名的主机（`allowedPrivateHosts`：局域网主机，或连同端口点名的回环主机）。
 */
export function channelAllowance(allowance: NetworkAllowance, channel: string): NetworkAllowance {
  // 点名的回环主机（带端口）不吃这个开关，由 `checkNetworkTarget` 按 App 的名单单独放。
  return channel === "web" ? { ...allowance, loopback: false } : allowance;
}

/** 去掉 URL 给 IPv6 加的那对方括号，统一小写。 */
function bareHost(host: string): string {
  const lower = host.toLowerCase();
  return lower.startsWith("[") && lower.endsWith("]") ? lower.slice(1, -1) : lower;
}

/**
 * IPv4-mapped IPv6 的两种写法。
 *
 * `::ffff:127.0.0.1` 和 `[::ffff:7f00:1]` 指的是同一个地址；URL 解析
 * 常把前者写成后者。不归一的话，`127.0.0.1` 被拒、映射写法却放行。
 */
function mappedIpv4(host: string): string | undefined {
  const bare = bareHost(host);
  const match = /^(?:::|(?:0{1,4}:){5})ffff:(.+)$/.exec(bare);
  if (match === null) {
    return undefined;
  }
  const tail = match[1] as string;
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(tail)) {
    return tail;
  }
  const parts = tail.split(":");
  if (parts.length !== 2) {
    return undefined;
  }
  const high = Number.parseInt(parts[0] as string, 16);
  const low = Number.parseInt(parts[1] as string, 16);
  if (!Number.isInteger(high) || !Number.isInteger(low) || high < 0 || high > 0xffff || low < 0 || low > 0xffff) {
    return undefined;
  }
  return `${String((high >> 8) & 0xff)}.${String(high & 0xff)}.${String((low >> 8) & 0xff)}.${String(low & 0xff)}`;
}

/** Pure target classification; this never grants network permission. */
export function isLoopbackHost(host: string): boolean {
  const bare = bareHost(host);
  const mapped = mappedIpv4(bare);
  if (mapped !== undefined) {
    return isLoopbackHost(mapped);
  }
  return (
    bare === "localhost" ||
    bare === "::1" ||
    bare === "0:0:0:0:0:0:0:1" ||
    bare.endsWith(".localhost") ||
    /^127(?:\.(?:\d|[1-9]\d|1\d\d|2[0-4]\d|25[0-5])){3}$/.test(bare)
  );
}

/**
 * 不该让请求打到的地址段。挡的是「用一个公网名字把流量引到内网」这类事，
 * 所以每一跳都要重新过——第一跳干净不代表重定向之后还干净。
 *
 * **只有公网单播地址算数**：IPv4 拒私网、共享、回环、链路本地、协议保留、文档示例、6to4 中继、组播和保留段；IPv6 只认
 * `2000::/3`，再去掉文档示例和能把一个 IPv4 地址写在里面的几段（6to4 `2002::/16`、Teredo 所在的 `2001::/23`）——
 * `2002:7f00:1::` 里装的就是 `127.0.0.1`。Rust Host 的 `network_guard.rs` 是同一条规则，两边读同一份判定样例。
 *
 * **`198.18.0.0/15` 故意不拒。** 它是 RFC 2544 的基准测试段，看起来该拒。但常见的 VPN（Clash、Surge 一类）
 * 拿它当 fake-IP 段：把真实公网域名映射进 `198.18.x.x` 再按域名路由。加过这一条，结果本机上 `api.minimaxi.com`
 * 正好解析成 `198.18.0.58`，**所有真实 Provider 调用当场全挂**。挡它等于挡掉一整类正常用户。
 */
function isPrivateHost(host: string): boolean {
  const bare = bareHost(host);
  const mapped = mappedIpv4(bare);
  if (mapped !== undefined) return isPrivateHost(mapped);
  if (isLoopbackHost(bare)) return true;
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(bare)) return !isPublicIpv4(bare);
  return bare.includes(":") && !isPublicIpv6(canonicalAddress(bare));
}

function isPublicIpv4(address: string): boolean {
  const [a, b, c] = address.split(".").map(Number) as [number, number, number];
  if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
  if (a === 100) return b < 64 || b > 127;
  if (a === 169) return b !== 254;
  if (a === 172) return b < 16 || b > 31;
  if (a === 192) return b !== 168 && !(b === 0 && (c === 0 || c === 2)) && !(b === 88 && c === 99);
  if (a === 198) return !(b === 51 && c === 100);
  return !(a === 203 && b === 0 && c === 113);
}

/** `address` 是 URL 规范写法；读不出头一段的（带 zone 的 `fe80::1%en0`）不算公网。 */
function isPublicIpv6(address: string): boolean {
  const [first = "", second = ""] = address.split(":");
  const head = Number.parseInt(first, 16);
  const next = Number.parseInt(second || "0", 16);
  if (!(head >= 0x2000 && head <= 0x3fff) || head === 0x2002 || head === 0x3fff) return false;
  return !(head === 0x2001 && (next < 0x200 || next === 0xdb8));
}

/** 已知的云元数据地址。链路本地那一个本来就永远拒；另两个落在 CGNAT / IPv6 唯一本地段，要单独点出来。 */
const CLOUD_METADATA_ADDRESSES: ReadonlySet<string> = new Set(["169.254.169.254", "100.100.100.200", "fd00:ec2::254"]);

/** IPv6 字面量换成 URL 规范写法（`fd00:ec2:0:0:0:0:0:254` 与 `fd00:ec2::254` 是同一个），IPv4 原样。 */
function canonicalAddress(bare: string): string {
  if (!bare.includes(":")) return bare;
  try {
    return bareHost(new URL(`http://[${bare}]/`).hostname);
  } catch {
    return bare;
  }
}

function isCloudMetadataAddress(host: string): boolean {
  return CLOUD_METADATA_ADDRESSES.has(canonicalAddress(bareHost(host)));
}

/**
 * 局域网段：RFC 1918 私网、CGNAT、IPv6 唯一本地。**只有这几段**能被 App 点名的主机放开（`D-19`）——
 * 回环归回环开关，链路本地（含云元数据 `169.254.169.254`）、未指定、组播、NAT64 永远不放。
 */
function isLanAddress(host: string): boolean {
  const bare = bareHost(host);
  const mapped = mappedIpv4(bare);
  if (mapped !== undefined) return isLanAddress(mapped);
  // 落在局域网段里的云元数据地址（阿里云 `100.100.100.200`、AWS IPv6 `fd00:ec2::254`）点了名也不放。
  if (isCloudMetadataAddress(bare)) return false;
  return (
    /^10\./.test(bare) ||
    /^192\.168\./.test(bare) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(bare) ||
    /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(bare) ||
    /^f[cd][0-9a-f]{2}:/i.test(bare)
  );
}

/**
 * App 点名的一条：主机名或 IP 字面量，可以带端口（`127.0.0.1:8888`、`localhost:8888`、`[::1]:8888`、`nas.lan`、
 * `[fd00::1]`）。只认 App 配置里写的（`createNodeHost({ network: { allowedPrivateHosts } })`），不认模型、工具参数
 * 或网页内容里出现的任何名字。不支持通配。
 */
function parseNamedHost(entry: string): { readonly host: string; readonly port?: string } {
  const text = entry.trim().toLowerCase();
  const bracketed = /^\[([^\]]+)\](?::(\d+))?$/.exec(text);
  if (bracketed !== null) return bracketed[2] === undefined ? { host: bracketed[1]! } : { host: bracketed[1]!, port: bracketed[2] };
  const hostPort = /^([^:]+):(\d+)$/.exec(text);
  if (hostPort !== null) return { host: hostPort[1]!, port: hostPort[2]! };
  return { host: text };
}

/**
 * App 点名的主机里有没有它（主机名小写、IPv6 去方括号后精确比）。`port` 给了就连端口一起比：带端口的条目只认那一个
 * 端口；不带端口的条目认这台主机的任何端口——**回环除外**：回环只认带端口、端口也对上的条目（`requirePort`），
 * 「`localhost` 的任何端口」不是一条能写的名字。
 */
function isListedPrivateHost(host: string, privateHosts: readonly string[], port?: string, requirePort = false): boolean {
  if (privateHosts.length === 0) return false;
  const bare = bareHost(host);
  return privateHosts.some((entry) => {
    const named = parseNamedHost(entry);
    if (named.host !== bare) return false;
    if (named.port === undefined) return !requirePort;
    return port !== undefined && named.port === port;
  });
}

/** URL 上真正要连的端口：没写就是协议默认。 */
function effectivePort(url: URL): string {
  return url.port !== "" ? url.port : url.protocol === "https:" ? "443" : "80";
}

/**
 * 这台主机连同端口是不是 App 点了名的（局域网主机或带端口的回环主机）。模型通道不带钥匙连自建服务时用它判。
 */
export function isNamedHost(rawUrl: string, privateHosts: readonly string[]): boolean {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return false;
  }
  return isListedPrivateHost(url.hostname, privateHosts, effectivePort(url), isLoopbackHost(url.hostname));
}

/** Per-call address restrictions. Host policy still applies independently to every connection. */
export interface NetworkAddressPolicy {
  readonly loopback: boolean;
  readonly privateNetwork: boolean;
}

function assertAddressPolicy(address: string, policy: NetworkAddressPolicy | undefined): void {
  if (policy === undefined) return;
  if ((!policy.loopback && isLoopbackHost(address)) || (!policy.privateNetwork && isLanAddress(address))) {
    throw createPrologueError("NETWORK_TARGET_DENIED", "This request does not allow that network address.");
  }
}

export function assertResolvedAddressesArePublic(
  hostname: string,
  addresses: readonly string[],
  allowance: NetworkAllowance,
  plaintextHttp = false,
  /** App 显式点名、允许落在局域网段的主机（`createNodeHost({ network: { allowedPrivateHosts } })`）。 */
  privateHosts: readonly string[] = [],
  /** 要连的端口。点名的回环条目只认带端口、端口对上的那一条。 */
  port?: string,
  addressPolicy?: NetworkAddressPolicy,
): void {
  if (addresses.length === 0) {
    throw createPrologueError(
      "NETWORK_TARGET_DENIED",
      "That host did not resolve to any address; nothing was sent.",
    );
  }
  const loopbackAllowed = allowance.loopback === true;
  for (const address of addresses) {
    assertAddressPolicy(address, addressPolicy);
    if (isLoopbackHost(address)) {
      /*
       * 解析到回环：回环开关开着，或 App 连同端口点名的条目**本身就是回环主机**（`localhost`）。一个不是回环名的
       * 名字（`nas.lan:8080`）解析到回环一律拒——不让 DNS 把一个点了名的局域网主机改指到本机端口上。
       */
      if (!loopbackAllowed && !(isLoopbackHost(hostname) && isListedPrivateHost(hostname, privateHosts, port, true))) {
        throw createPrologueError(
          "NETWORK_TARGET_DENIED",
          "That host resolves to loopback, which is off by default.",
        );
      }
      continue;
    }
    const listed = isListedPrivateHost(hostname, privateHosts, port);
    // 点了名的主机也只有**每个地址都在局域网段**时才走明文：解析到公网的，明文（连同钥匙）不出这台机器的网段。
    if (plaintextHttp && !(listed && isLanAddress(address))) {
      throw createPrologueError(
        "NETWORK_TARGET_DENIED",
        "Plaintext http targets must resolve exclusively to loopback addresses.",
      );
    }
    if (isPrivateHost(address) && !(listed && isLanAddress(address))) {
      throw createPrologueError(
        "NETWORK_TARGET_DENIED",
        `That host resolves into a private or link-local range; nothing was sent.`,
      );
    }
  }
}

/** Scheme, host and path only: no user name or password, query or fragment. */
export function bareEndpoint(endpoint: string): string {
  try {
    const url = new URL(endpoint);
    return url.origin + url.pathname;
  } catch {
    const cut = endpoint.search(/[?#]/u);
    return (cut < 0 ? endpoint : endpoint.slice(0, cut)).replace(/^([a-z][a-z0-9+.-]*:\/\/)[^/@]*@/iu, "$1");
  }
}

export interface CheckedTarget {
  readonly url: string;
  /** `https://host:port`。密钥只能注给签发许可时的那个来源。 */
  readonly origin: string;
}

/**
 * 一跳的地址闸。默认拒绝：明文 HTTP、私网、回环都过不去，
 * 除非调用方显式打开了回环。
 */
export function checkNetworkTarget(
  rawUrl: string,
  allowance: NetworkAllowance,
  /** App 显式点名的局域网主机：只有它们能落在局域网段、也能走明文 HTTP（自建 Ollama / vLLM）。 */
  privateHosts: readonly string[] = [],
  addressPolicy?: NetworkAddressPolicy,
): CheckedTarget {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw createPrologueError("NETWORK_TARGET_DENIED", "The request target was not a usable URL.");
  }
  if (url.username.length > 0 || url.password.length > 0) {
    throw createPrologueError("NETWORK_TARGET_DENIED", "Credentials cannot be embedded in a request URL.");
  }

  assertAddressPolicy(url.hostname, addressPolicy);
  const loopback = isLoopbackHost(url.hostname);
  /*
   * 回环放不放：回环开关（网页通道永远关着，见 `channelAllowance`），或 App 点名了这台回环主机**连同这个端口**
   * （自建 SearXNG、本机文档服务）。名字只来自 App 配置；同一台主机上没点名的端口照旧拒。
   */
  const loopbackAllowed = allowance.loopback === true || (loopback && isListedPrivateHost(url.hostname, privateHosts, effectivePort(url), true));
  const listed = isListedPrivateHost(url.hostname, privateHosts, effectivePort(url));

  if (url.protocol !== "https:") {
    // 带着凭证的明文 HTTP 一律不行。例外是显式放行的本机回环——本地模型服务通常没有证书，
    // 而流量不出这台机器——和 App 显式点名的局域网主机。
    // 点了名的是 IP 字面量时它自己就得在局域网段；是名字时，解析出来的每个地址再逐个核（见上）。
    const bareTarget = bareHost(url.hostname);
    const literal = /^\d{1,3}(?:\.\d{1,3}){3}$/.test(bareTarget) || bareTarget.includes(":");
    const listedPlaintext = listed && (!literal || isLanAddress(bareTarget));
    if (!(url.protocol === "http:" && ((loopback && loopbackAllowed) || listedPlaintext))) {
      throw createPrologueError(
        "NETWORK_TARGET_DENIED",
        "Requests must use https; plaintext http is only allowed to explicitly enabled loopback or a host the App named.",
      );
    }
  }

  if (loopback && !loopbackAllowed) {
    throw createPrologueError(
      "NETWORK_TARGET_DENIED",
      "Loopback egress is off by default; turn it on explicitly to reach a local service.",
    );
  }

  if (!loopback && isPrivateHost(url.hostname) && !(listed && isLanAddress(url.hostname))) {
    throw createPrologueError(
      "NETWORK_TARGET_DENIED",
      "The request target resolves into a private or link-local range.",
    );
  }

  return { url: url.toString(), origin: url.origin };
}

/** 重定向最多跟这么多跳。跟不完就失败，不无限跟。 */
export const MAX_REDIRECTS = 5;

/**
 * 重定向之后的目标要重新过闸，而且**来源必须和签发许可时一致**。
 * 换了来源就不能把认证头带过去——那等于把密钥送给另一个主机。
 */
export function checkRedirectTarget(
  location: string,
  previous: CheckedTarget,
  credentialOrigin: string,
  allowance: NetworkAllowance,
  privateHosts: readonly string[] = [],
  addressPolicy?: NetworkAddressPolicy,
): CheckedTarget {
  let resolved: string;
  try {
    resolved = new URL(location, previous.url).toString();
  } catch {
    throw createPrologueError("NETWORK_TARGET_DENIED", "The redirect target was not a usable URL.");
  }
  const next = checkNetworkTarget(resolved, allowance, privateHosts, addressPolicy);
  if (next.origin !== credentialOrigin) {
    throw createPrologueError(
      "NETWORK_CREDENTIAL_ORIGIN_MISMATCH",
      "The redirect points at a different origin than the one this credential permit was issued for.",
    );
  }
  return next;
}

/**
 * 读对方拒绝正文的上限：只够归类，不够搬运。读满就停，剩下的直接 `cancel()`。
 */
export const PROVIDER_REJECTION_READ_BYTES = 4096;

/** 先排的先判：溢出最具体，`is not supported` 这类最泛，放在最后。 */
const PROVIDER_REASON_PHRASES: readonly (readonly [ProviderReason, readonly string[]])[] = [
  ["context-overflow", [
    "context_length_exceeded", "context length", "context window", "maximum context",
    "prompt is too long", "input is too long", "too many tokens", "maximum number of tokens",
  ]],
  ["model-not-found", ["model_not_found", "model not found", "unknown model", "no such model", "invalid model"]],
  ["quota-exceeded", [
    "insufficient_quota", "exceeded your current quota", "quota exceeded", "credit balance",
    "billing_hard_limit", "billing hard limit", "billing_not_active", "billing_disabled", "billing limit",
  ]],
  ["auth-invalid", ["invalid_api_key", "invalid api key", "incorrect api key", "api key not valid", "authentication_error", "permission_denied", "unauthorized"]],
  ["param-unsupported", [
    "unsupported_parameter", "unsupported parameter", "unsupported_value", "unknown parameter",
    "unrecognized request argument", "extra inputs are not permitted", "is not supported",
  ]],
];

/**
 * 把对方一小截拒绝文字归进闭集 `ProviderReason`。**只在本机判**，交出去的只有标签；
 * 归不进来就是 `undefined`——不把一次普通的 400 猜成溢出，否则一次抖动就会压掉半段历史。
 */
export function classifyProviderRejection(text: string): ProviderReason | undefined {
  const said = text.slice(0, PROVIDER_REJECTION_READ_BYTES).toLowerCase();
  for (const [reason, phrases] of PROVIDER_REASON_PHRASES) {
    if (phrases.some((phrase) => said.includes(phrase))) return reason;
  }
  // OpenAI 那句「The model `x` does not exist」：模型名夹在中间，单靠短语对不上。
  return /\bmodel\b[^.]{0,120}\bdoes not exist\b/.test(said) ? "model-not-found" : undefined;
}

/** Only MCP credential references can select a raw login header. */
export function checkedScheme(input: ModelNetworkPrepareInput): ModelNetworkPrepareInput["authScheme"] {
  if (input.authScheme === "x-subscription-token" && (input.channel !== "web" || !input.credentialRef)) {
    throw createPrologueError("RUNTIME_OPTIONS_INVALID", "A subscription token requires a web credential.");
  }
  if (typeof input.authScheme === "string") return input.authScheme;
  const name = input.authScheme?.mcpHeader;
  if (input.channel !== "mcp" || !input.credentialRef || typeof name !== "string" ||
      !/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(name) ||
      /^(?:proxy-|mcp-session-id$|mcp-protocol-version$|content-|host$|accept$|connection$|cookie$|transfer-encoding$|upgrade$|te$|trailer$|expect$|keep-alive$)/i.test(name) ||
      Object.keys(input.extraHeaders ?? {}).some(other => name.toLowerCase() === other.toLowerCase())) {
    throw createPrologueError("RUNTIME_OPTIONS_INVALID", "Invalid MCP credential header.");
  }
  return { mcpHeader: name.toLowerCase() };
}
