import { createPrologueError } from "../../kernel/core/index.js";

/**
 * 出网通道。三类不能互相冒充：放行了模型不等于放行了网页。
 *
 * 现役只有 `model` 有真实出网路径；`web` 是通道名，等网页抓取真的进来
 * 时才有产出方。在那之前网页出网次数天然为零。
 */
export type NetworkChannel = "model" | "web";

/** App 声明它要用哪些通道。默认全关——分册要求「默认拒绝，放行要显式」。 */
export interface NetworkAllowance {
  readonly model?: boolean;
  readonly web?: boolean;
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

function isLoopbackHost(host: string): boolean {
  return (
    host === "localhost" ||
    host === "::1" ||
    host === "[::1]" ||
    host.endsWith(".localhost") ||
    /^127\./.test(host)
  );
}

/**
 * 不该让请求打到的地址段。挡的是「用一个公网名字把流量引到内网」这类事，
 * 所以每一跳都要重新过——第一跳干净不代表重定向之后还干净。
 */
function isPrivateHost(host: string): boolean {
  const bare = host.startsWith("[") && host.endsWith("]") ? host.slice(1, -1) : host;
  if (isLoopbackHost(bare)) {
    return true;
  }
  // IPv4 私网、链路本地、CGNAT，以及云厂商的元数据地址。
  if (/^10\./.test(bare)) return true;
  if (/^192\.168\./.test(bare)) return true;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(bare)) return true;
  if (/^169\.254\./.test(bare)) return true;
  if (/^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(bare)) return true;
  if (bare === "0.0.0.0") return true;
  // IPv6 唯一本地地址与链路本地。
  if (/^f[cd][0-9a-f]{2}:/i.test(bare)) return true;
  if (/^fe[89ab][0-9a-f]:/i.test(bare)) return true;
  return false;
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
export function checkNetworkTarget(rawUrl: string, allowance: NetworkAllowance): CheckedTarget {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw createPrologueError("NETWORK_TARGET_DENIED", "The request target was not a usable URL.");
  }

  const loopback = isLoopbackHost(url.hostname);
  const loopbackAllowed = allowance.loopback === true;

  if (url.protocol !== "https:") {
    // 带着凭证的明文 HTTP 一律不行。唯一例外是显式放行的本机回环——
    // 本地模型服务通常没有证书，而流量不出这台机器。
    if (!(url.protocol === "http:" && loopback && loopbackAllowed)) {
      throw createPrologueError(
        "NETWORK_TARGET_DENIED",
        "Requests must use https; plaintext http is only allowed to explicitly enabled loopback.",
      );
    }
  }

  if (loopback && !loopbackAllowed) {
    throw createPrologueError(
      "NETWORK_TARGET_DENIED",
      "Loopback egress is off by default; turn it on explicitly to reach a local service.",
    );
  }

  if (!loopback && isPrivateHost(url.hostname)) {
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
): CheckedTarget {
  let resolved: string;
  try {
    resolved = new URL(location, previous.url).toString();
  } catch {
    throw createPrologueError("NETWORK_TARGET_DENIED", "The redirect target was not a usable URL.");
  }
  const next = checkNetworkTarget(resolved, allowance);
  if (next.origin !== credentialOrigin) {
    throw createPrologueError(
      "NETWORK_CREDENTIAL_ORIGIN_MISMATCH",
      "The redirect points at a different origin than the one this credential permit was issued for.",
    );
  }
  return next;
}
