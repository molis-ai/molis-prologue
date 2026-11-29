import { createPrologueError, isPrologueError } from "../../kernel/core/index.js";
import { assertResolvedAddressesArePublic, isLoopbackHost } from "../../host/core/index.js";

/**
 * git 取包要连的那台主机过不过出网地址闸。
 *
 * git 是自己连网的，不经过 Host 的出网通道——所以连之前在这里用**同一把**
 * 地址判断（`host/core` 的 `assertResolvedAddressesArePublic`）核一遍：
 * 私网、链路本地、云元数据一律不连；回环跟 App 给 Host 的回环开关走。
 * 这里不另写一份黑名单。
 *
 * **DNS 重绑定在这条路上钉不住。** 这里解析一次、核全部地址，但 git 连
 * 的时候会自己再解析一次——两次之间换了答案，这里看不见。它挡的是「来源
 * 写的就是内网 / 元数据地址」和「名字当下就解析到内网」这两类，不假装更多。
 * 重定向由 `http.followRedirects=false` 关掉，跳不进内网。
 */
export interface GitEgress {
  /** 和 App 交给 Host 的 `network.loopback` 同一个开关。默认关。 */
  readonly loopback?: boolean;
  /** 主机名解析成地址。App 接 Host 用的那一份（Node 上就是系统 DNS）。 */
  readonly resolveHost: (hostname: string) => Promise<readonly string[]>;
}

/**
 * 从 git 来源说明符里取主机名。本机路径（`file://`、绝对或相对路径）回
 * `undefined`：那不出网，也只有 App / 人点得到。
 *
 * 认 `scheme://[user@]host[:port]/…` 与 scp 写法 `[user@]host:path`。
 */
export function gitRemoteHost(repository: string): string | undefined {
  const spec = repository.trim();
  const scheme = /^([a-z][a-z0-9+.-]*):\/\//i.exec(spec);
  if (scheme !== null) {
    if (scheme[1]!.toLowerCase() === "file") return undefined;
    try {
      return new URL(spec).hostname;
    } catch {
      // `ssh://host:path` 这类 URL 解析不了的，按「scheme://[user@]host」手取。
      const rest = spec.slice(scheme[0].length);
      const authority = rest.split("/")[0] ?? "";
      const host = authority.slice(authority.lastIndexOf("@") + 1);
      return host.startsWith("[") ? host.slice(0, host.indexOf("]") + 1) : host.split(":")[0];
    }
  }
  // scp 写法里的 IPv6：`[user@][addr]:path`。
  const bracketed = /^(?:[^@/]*@)?\[([^\]]+)\]:/.exec(spec);
  if (bracketed !== null) return `[${bracketed[1]!}]`;
  // scp 写法：冒号在第一个斜杠之前，而且不是 Windows 盘符。
  const colon = spec.indexOf(":");
  const slash = spec.indexOf("/");
  if (colon > 1 && (slash === -1 || colon < slash) && !spec.includes("::")) {
    const authority = spec.slice(0, colon);
    return authority.slice(authority.lastIndexOf("@") + 1);
  }
  return undefined;
}

/** 连之前核地址。不过就抛 `NETWORK_TARGET_DENIED`，git 一次都不起。 */
export async function assertGitTargetPublic(repository: string, egress: GitEgress): Promise<void> {
  const host = gitRemoteHost(repository);
  if (host === undefined) return;
  const bare = host.startsWith("[") && host.endsWith("]") ? host.slice(1, -1) : host;
  const literal = /^\d{1,3}(?:\.\d{1,3}){3}$/.test(bare) || bare.includes(":");
  let addresses: readonly string[];
  if (literal || isLoopbackHost(bare)) {
    addresses = [bare];
  } else {
    try {
      addresses = await egress.resolveHost(bare);
    } catch {
      throw createPrologueError(
        "NETWORK_TARGET_DENIED",
        `The skill source host "${bare}" could not be resolved; nothing was fetched.`,
      );
    }
  }
  try {
    assertResolvedAddressesArePublic(bare, addresses, { loopback: egress.loopback === true });
  } catch (error) {
    if (!isPrologueError(error)) throw error;
    throw createPrologueError(
      "NETWORK_TARGET_DENIED",
      `The skill source host "${bare}" is a private, link-local, metadata or (disabled) loopback address; ` +
        "skill repositories must be on a public host. Nothing was fetched.",
    );
  }
}
