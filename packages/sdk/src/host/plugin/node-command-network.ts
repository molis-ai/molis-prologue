import { randomBytes, timingSafeEqual } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createServer } from "node:http";
import { isIP, type Socket } from "node:net";
import { createPrologueError, type ExactRef } from "../../kernel/core/index.js";
import { assertResolvedAddressesArePublic, checkNetworkTarget } from "../core/index.js";
import type { NodeNetworkOptions, OutboundTransport } from "./node-outbound.js";

/** Optional examples. Inclusion is always a decision by the embedding Host. */
export const DEVELOPMENT_PACKAGE_HOSTS = Object.freeze([
  "registry.npmjs.org", "registry.yarnpkg.com", "pypi.org", "files.pythonhosted.org", "index.crates.io",
  "static.crates.io", "crates.io", "proxy.golang.org", "sum.golang.org",
  "github.com", "codeload.github.com", "objects.githubusercontent.com",
] as const);

type Root = ExactRef<"authorized-root">;
type ResolveHost = (name: string) => Promise<readonly string[]>;

function authority(raw: string, withPort: boolean): URL {
  // CONNECT authority form only. Neither a URL nor request headers are a grant.
  if (!raw || /[\s/@?#\\%]/.test(raw) || raw.endsWith(":") || (withPort && !/:\d+$/.test(raw))) throw invalid();
  const url = new URL("https://" + raw);
  if (url.port === "0") throw invalid();
  return url;
}

const invalid = () => createPrologueError("COMMAND_DENIED", "No usable outbound command network is configured.");
const key = (url: URL) => url.hostname + ":" + (url.port || "443");

function grants(entries: readonly string[]): Set<string> {
  const result = new Set<string>();
  try {
    for (const item of entries) {
      const url = authority(item.trim(), false);
      result.add(/:\d+$/.test(item.trim()) ? key(url) : url.hostname);
    }
  } catch { throw invalid(); }
  return result;
}

const RELAY_USER = "command";

function carries(header: string | undefined, credential: string): boolean {
  const sent = Buffer.from(header ?? ""), wanted = Buffer.from("Basic " + Buffer.from(credential).toString("base64"));
  return sent.length === wanted.length && timingSafeEqual(sent, wanted);
}

export interface CommandEndpoint {
  readonly address: number | string;
  /** What the child sends as `Proxy-Authorization`. A port on this machine can be reached by others; the Linux socket is mounted for one child only. */
  readonly credential?: string;
  readonly close: () => void;
  readonly activate: () => void;
}

/** One short-lived HTTP CONNECT listener per explicitly networked child.
 * The capability lives with that child: on a port, only a request carrying the child's own credential is served. No global listener or ambient DNS.
 */
export class CommandNetwork {
  constructor(
    private readonly policy: NodeNetworkOptions["commandHosts"],
    private readonly privateHosts: readonly string[],
    private readonly resolveHost: ResolveHost,
    private readonly outbound: OutboundTransport,
  ) {}

  async open(root: Root, signal: AbortSignal): Promise<CommandEndpoint> {
    const current = () => grants((typeof this.policy === "function" ? this.policy(root) : this.policy) ?? []);
    const initial = current();
    if (initial.size === 0) throw invalid();
    signal.throwIfAborted();
    const sockets = new Set<Socket>();
    const server = createServer((_request, reply) => reply.writeHead(405, {Connection:"close"}).end());
    const directory = process.platform === "linux" ? mkdtempSync(join(tmpdir(), "prologue-connect-")) : undefined;
    const credential = directory ? undefined : `${RELAY_USER}:${randomBytes(24).toString("base64url")}`;
    let active = false;
    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      active = false;
      signal.removeEventListener("abort", close);
      server.close();
      for (const socket of sockets) socket.destroy();
      if (directory) rmSync(directory, {recursive:true,force:true});
      sockets.clear();
    };
    const watch = (socket: Socket) => {
      sockets.add(socket);
      socket.once("close", () => sockets.delete(socket));
      socket.on("error", () => socket.destroy());
    };
    server.on("connection", watch);
    server.on("connect", (request, client, head) => {
      if (credential !== undefined && !carries(request.headers["proxy-authorization"], credential)) {
        client.end("HTTP/1.1 407 Proxy Authentication Required\r\nProxy-Authenticate: Basic realm=\"prologue\"\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
        return;
      }
      const stop = new AbortController();
      client.once("close", () => stop.abort());
      const accept = async () => {
        const target = authority(request.url ?? "", true);
        const allowed = (list: Set<string>) => list.has(target.hostname) || list.has(key(target));
        const check = () => {
          if (!active || client.destroyed || !allowed(initial) || !allowed(current())) throw invalid();
        };
        check();
        const host = target.hostname.replace(/^\[|\]$/g, "");
        const port = target.port || "443";
        checkNetworkTarget(target.href, {}, this.privateHosts);
        const addresses = isIP(host) ? [host] : await this.resolveHost(host);
        if (addresses.some(address => !isIP(address))) throw invalid();
        assertResolvedAddressesArePublic(host, addresses, {}, false, this.privateHosts, port);
        check();
        const remote = await this.outbound.tunnel(host, addresses[0]!, Number(port), stop.signal);
        try {
          check();
          watch(remote);
          remote.once("close", () => client.destroy());
          client.once("close", () => remote.destroy());
          client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
          if (head.length) remote.write(head);
          remote.pipe(client);
          client.pipe(remote);
        } catch (error) { remote.destroy(); throw error; }
      };
      void accept().catch(() => {
        if (!client.destroyed) client.end("HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
      });
    });
    try {
      await new Promise<void>((resolve, reject) => {
        server.once("error", reject);
        const listening = () => { server.off("error", reject); resolve(); };
        if (directory) server.listen(join(directory, "command.sock"), listening);
        else server.listen(0, "127.0.0.1", listening);
      });
      server.on("error", close);
      signal.throwIfAborted();
      signal.addEventListener("abort", close, {once: true});
      const address = server.address();
      if (!address) throw invalid();
      return {
        address: typeof address === "string" ? address : address.port,
        ...(credential === undefined ? {} : { credential }),
        close,
        activate: () => { if (closed || current().size === 0) throw invalid(); active = true; },
      };
    } catch { close(); signal.throwIfAborted(); throw invalid(); }
  }
}
