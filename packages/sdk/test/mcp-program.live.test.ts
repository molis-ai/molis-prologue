import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNodeHost, type NodeHostOptions } from "../src/node.js";
import { openMcpHttp, openMcpStdio, type McpStdioSession, type StdioServerSpec } from "../src/index.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const SERVER = join(HERE, "fixtures", "mcp-program-server.mjs");
const isolated = process.platform === "darwin" || process.platform === "linux";

let base: string;
let project: string;
let outside: string;
let own: string;
let web: Server;
let address: string;
const open: McpStdioSession[] = [];

beforeEach(async () => {
  base = realpathSync(mkdtempSync(join(tmpdir(), "mcp-program-")));
  [project, outside, own] = ["project", "outside", "own"].map((name) => join(base, name)) as [string, string, string];
  for (const dir of [project, outside, own]) mkdirSync(dir);
  web = createServer((_request, reply) => reply.end("ok")).listen(0, "127.0.0.1");
  await once(web, "listening");
  address = `http://127.0.0.1:${(web.address() as AddressInfo).port}`;
});
afterEach(async () => {
  await Promise.all(open.splice(0).map((session) => session.close()));
  web.close();
  rmSync(base, { recursive: true, force: true });
});

async function hostOf(options: NodeHostOptions = {}) {
  const host = createNodeHost({ storageRoot: join(base, "store"), ...options });
  await host.declareSandbox({ posture: "workspace-write" });
  return host;
}

/** 真 Host、真进程：App 替人起的一个 MCP 服务。 */
async function start(host: Awaited<ReturnType<typeof hostOf>>, spec: Partial<StdioServerSpec> = {}): Promise<McpStdioSession> {
  const { ref } = await host.authorizeRoot({ path: project });
  const session = await openMcpStdio({
    port: host, clientName: "test", now: async () => performance.now(),
    spec: { rootRef: ref, executable: "node", argv: [SERVER, outside, spec.program?.directory ?? "-", address], ...spec },
  });
  open.push(session);
  return session;
}
interface Seen { pid: number; env: Record<string, string>; reached: number; inside: boolean; outside: boolean; own: boolean }
const call = (session: Pick<McpStdioSession, "request">, name: string, args: Record<string, unknown> = {}) =>
  session.request((id) => ({ jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: args } }));
const probe = async (session: McpStdioSession) => await call(session, "probe") as unknown as Seen;

describe.skipIf(!isolated)("App 替人起的程序（`program`）", () => {
  it("不点名就和命令一样：没有网络、没有额外变量、只写得进工作目录", async () => {
    const seen = await probe(await start(await hostOf()));
    expect([seen.reached, seen.inside, seen.outside]).toEqual([0, true, false]);
    expect(existsSync(join(outside, "note.txt"))).toBe(false);
  });

  it("放开网络只放开网络：连得上、起得了，文件照样只有自己那几处", async () => {
    const seen = await probe(await start(await hostOf(), { program: { network: "open", directory: own }, executable: process.execPath }));
    expect([seen.reached, seen.inside, seen.outside, seen.own]).toEqual([200, true, false, true]);
    expect(existsSync(join(own, "node_modules", "pkg", "index.js"))).toBe(true);
  });

  it("变量的值由 App 给或由 Host 从凭据填；守卫只看得到名字，模型的钥匙不给", async () => {
    const seenByGuard: unknown[] = [];
    const host = await hostOf({ beforeCommandDispatch: (context) => { seenByGuard.push(context); } });
    const token = await host.writeCredential({ label: "mcp:notes", secret: { plaintext: new TextEncoder().encode("s3cret-value") } });
    const model = await host.writeCredential({ label: "openai", secret: { plaintext: new TextEncoder().encode("model-value") } });
    const seen = await probe(await start(host, { program: { env: { NOTES_TOKEN: token.ref, NOTES_PLACE: "home" } } }));
    expect([seen.env.NOTES_TOKEN, seen.env.NOTES_PLACE]).toEqual(["s3cret-value", "home"]);
    expect(seenByGuard).toMatchObject([{ kind: "interactive", program: { env: ["NOTES_TOKEN", "NOTES_PLACE"] } }]);
    expect(JSON.stringify(seenByGuard)).not.toContain("s3cret-value");
    await expect(start(host, { program: { env: { NOTES_TOKEN: model.ref } } })).rejects.toMatchObject({ code: "COMMAND_DENIED" });
    for (const name of ["NODE_OPTIONS", "DYLD_INSERT_LIBRARIES", "LD_PRELOAD", "A=B"]) {
      await expect(start(host, { program: { env: { [name]: "x" } } })).rejects.toMatchObject({ code: "COMMAND_DENIED" });
    }
  });

  it("人对这一个程序关掉隔离：它有人自己的权限；别的照旧隔离", async () => {
    const host = await hostOf();
    const free = await probe(await start(host, { program: { isolation: "off" }, executable: process.execPath }));
    expect([free.reached, free.outside]).toEqual([200, true]);
    rmSync(join(outside, "note.txt"));
    expect((await probe(await start(host, { program: {} }))).outside).toBe(false);
  });

  it("程序换不掉自己的目录；目录成了链接就不起", async () => {
    const host = await hostOf();
    const swap = `require("node:fs").rmSync(${JSON.stringify(own)}, { recursive: true, force: true }); require("node:fs").symlinkSync(${JSON.stringify(outside)}, ${JSON.stringify(own)});`;
    await expect(start(host, { program: { directory: own }, argv: ["-e", swap] })).rejects.toBeInstanceOf(Error);
    expect(lstatSync(own).isDirectory()).toBe(true);
    rmSync(own, { recursive: true });
    symlinkSync(outside, own);
    for (const directory of [own, `${own}/`, `${own}/.`]) await expect(start(host, { program: { directory } })).rejects.toMatchObject({ code: "RUNTIME_OPTIONS_INVALID" });
  });

  it("给程序的 PATH 里，相对的那几项不算", async () => {
    const seen = await probe(await start(await hostOf(), { program: { env: { PATH: `.::bin:${process.env.PATH}` } } }));
    expect(seen.env.PATH!.split(":").every((entry) => entry.startsWith("/"))).toBe(true);
    expect(seen.env.PATH).toContain("/usr/bin");
  });

  it("程序自己的目录不能是主目录、Host 的存储或受保护的地方；不在 PATH 上的程序当场说起不来", async () => {
    const host = await hostOf();
    for (const directory of [homedir(), "/", join(base, "store"), "relative", join(base, "missing")]) {
      await expect(start(host, { program: { directory } })).rejects.toMatchObject({ code: "RUNTIME_OPTIONS_INVALID" });
    }
    for (const isolation of [undefined, "off"] as const) {
      await expect(start(host, { executable: "no-such-program", program: isolation ? { isolation } : {} })).rejects.toMatchObject({ code: "COMMAND_FAILED" });
    }
  });

  it("Host 被强行杀掉，它起的程序跟着结束，隔离没隔离都一样", async () => {
    const host = spawn(process.execPath, [join(HERE, "fixtures", "mcp-program-host.mjs"), join(base, "store"), project, SERVER], { stdio: ["ignore", "pipe", "inherit"] });
    const pids: number[] = [];
    for await (const line of createInterface({ input: host.stdout })) {
      if (line === "ready") break;
      pids.push(Number(line));
    }
    const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
    // 在 Linux 的隔离里，程序看到的是它自己那一层的编号。
    const watched = process.platform === "linux" ? pids.slice(1) : pids;
    expect(watched.length).toBeGreaterThan(0);
    expect(watched.every(alive)).toBe(true);
    host.kill("SIGKILL");
    await expect.poll(() => watched.some(alive), { timeout: 10_000 }).toBe(false);
  }, 30_000);
});

describe.skipIf(!isolated)("和程序来往", () => {
  it("关掉时先让它的输入结束：它来得及把东西存好；不肯走的照样结束", async () => {
    const host = await hostOf();
    const heard: string[] = [];
    const saving = await start(host, { program: { env: { LAST_WORDS: "1" } }, onNotification: (method) => heard.push(method) });
    await saving.close();
    expect(heard).toEqual([]);
    expect(readFileSync(join(project, "last-words.txt"), "utf8")).toBe("saved");
    const staying = await start(host, { program: { isolation: "off" }, executable: process.execPath });
    const { pid } = await probe(staying);
    await staying.close();
    expect(() => process.kill(pid, 0)).toThrow();
  });

  it("服务器自己说的话，App 听得到是哪一句", async () => {
    const heard: string[] = [];
    const session = await start(await hostOf(), { onNotification: (method) => { heard.push(method); throw new Error("the App's own failure"); } });
    expect(session.hearing()).toBe(0);
    await call(session, "change");
    expect(heard).toEqual(["notifications/tools/list_changed"]);
    await session.close();
    expect(session.hearing()).toBeUndefined();
  });
});

describe.skipIf(!isolated)("两笔请求之间", () => {
  it("程序说清单变了，当场就听得到，不用等下一笔", async () => {
    const heard: string[] = [];
    const session = await start(await hostOf(), { onNotification: (method) => heard.push(method) });
    await call(session, "later", { then: "change" });
    await expect.poll(() => heard, { timeout: 8_000 }).toEqual(["notifications/tools/list_changed"]);
    expect(session.hearing()).toBe(0);
  });

  it("程序自己退了，App 当场知道", async () => {
    const host = await hostOf(), { ref } = await host.authorizeRoot({ path: project });
    let ended = 0;
    const session = await openMcpStdio({ port: host, clientName: "test", now: async () => performance.now(), onClosed: () => { ended += 1; },
      spec: { rootRef: ref, executable: "node", argv: [SERVER, outside, "-", address] } });
    open.push(session);
    await call(session, "later", { then: "end" });
    await expect.poll(() => ended, { timeout: 8_000 }).toBe(1);
    expect(session.hearing()).toBeUndefined();
    await expect(call(session, "probe")).rejects.toMatchObject({ code: "MCP_NOT_CONNECTED" });
  });

  it("读钟要等一下的 App 里，答复一到就交回，不等到这一笔的期限", async () => {
    const host = await hostOf(), { ref } = await host.authorizeRoot({ path: project });
    const session = await openMcpStdio({ port: host, clientName: "test", now: async () => { await new Promise((resolve) => setTimeout(resolve, 1)); return performance.now(); },
      spec: { rootRef: ref, executable: "node", argv: [SERVER, outside, "-", address], requestTimeoutMs: 3_000 } });
    open.push(session);
    const slowest: number[] = [];
    for (let count = 0; count < 40; count += 1) { const from = performance.now(); await call(session, "answers"); slowest.push(performance.now() - from); }
    expect(Math.max(...slowest)).toBeLessThan(1_500);
  });

  it("程序问还在不在，答它一声", async () => {
    const session = await start(await hostOf());
    await call(session, "later", { then: "ping" });
    await expect.poll(async () => await call(session, "answers"), { timeout: 8_000 }).toEqual({ "are-you-there": {} });
  });
});

describe("HTTP 服务器自己的事件流", () => {
  const changed = `data: ${JSON.stringify({ jsonrpc: "2.0", method: "notifications/tools/list_changed" })}\n\n`;
  /** 一个真的 HTTP 服务器；`listen` 决定它怎么答 GET。 */
  const serve = (listen: (reply: ServerResponse) => void) => {
    const gets: IncomingMessage[] = [];
    web.removeAllListeners("request");
    web.on("request", async (request: IncomingMessage, reply: ServerResponse) => {
      if (request.method === "GET") { gets.push(request); listen(reply); return; }
      if (request.method === "DELETE") { reply.writeHead(200).end(); return; }
      let body = "";
      for await (const chunk of request) body += chunk;
      const { id, method } = JSON.parse(body);
      if (id === undefined) { reply.writeHead(202).end(); return; }
      const result = method === "initialize" ? { protocolVersion: "2025-06-18", capabilities: { tools: { listChanged: true } }, serverInfo: { name: "http", version: "1" } }
        : method === "tools/list" ? { tools: [] } : {};
      const answer = `data: ${JSON.stringify({ jsonrpc: "2.0", id, result })}\n\n`;
      reply.writeHead(200, { "content-type": "text/event-stream", ...(method === "initialize" && { "mcp-session-id": "one" }) }).end(method === "tools/call" ? changed + answer : answer);
    });
    return gets;
  };
  const connect = async (onNotification?: (method: string) => void) => {
    const host = await hostOf();
    await host.handshake({ app: { appId: "prologue.program", appVersion: "0.1.0" } });
    await host.allowNetwork({ mcp: true, loopback: true });
    return openMcpHttp({ port: host, clientName: "test", spec: { endpoint: `${address}/mcp`, ...(onNotification && { onNotification }) } });
  };

  it("开着时听得到改动；断了再开，号码跟着变；关掉连接就停", async () => {
    const streams: ServerResponse[] = [], heard: string[] = [];
    let down = false;
    const gets = serve((reply) => {
      if (down) { reply.writeHead(503).end(); return; }
      reply.writeHead(200, { "content-type": "text/event-stream" }); reply.write(": open\n\n"); streams.push(reply);
    });
    const session = await connect((method) => heard.push(method));
    await expect.poll(() => session.hearing()).toBe(1);
    expect(gets[0]!.headers["mcp-session-id"]).toBe("one");
    streams[0]!.write(changed);
    await expect.poll(() => heard.length).toBe(1);
    await call(session, "any");
    expect(heard.length).toBe(2);
    down = true;
    streams[0]!.end();
    // 重开时它正好答不上来：过一会儿再问，不是就此不听。
    await expect.poll(() => gets.length, { timeout: 5_000 }).toBe(2);
    down = false;
    await expect.poll(() => session.hearing(), { timeout: 8_000 }).toBe(2);
    await session.close();
    expect(session.hearing()).toBeUndefined();
    await expect.poll(() => streams[1]!.destroyed || streams[1]!.closed).toBe(true);
  });

  it("服务器已经不认得这个会话：错误说得出是 404，会话随之作废", async () => {
    serve((reply) => { reply.writeHead(405).end(); });
    const session = await connect();
    web.prependListener("request", (_request: IncomingMessage, reply: ServerResponse) => { reply.writeHead(404, { "content-type": "application/json" }).end("{}"); });
    web.removeListener("request", web.listeners("request")[1] as () => void);
    await expect(call(session, "any")).rejects.toMatchObject({ code: "EFFECT_RECONCILE_REQUIRED", status: 404 });
    await expect(call(session, "any")).rejects.toMatchObject({ code: "MCP_NOT_CONNECTED" });
  });

  it("同时在途的几笔都碰上会话失效：每一笔都说得出是 404，只读的也不说成是取消", async () => {
    serve((reply) => { reply.writeHead(405).end(); });
    const session = await connect(), held: ServerResponse[] = [];
    web.prependListener("request", (_request: IncomingMessage, reply: ServerResponse) => { held.push(reply); });
    web.removeListener("request", web.listeners("request")[1] as () => void);
    const list = () => session.request((id) => ({ jsonrpc: "2.0", id, method: "tools/list" }));
    const asked = Promise.allSettled([list(), list()]);
    await expect.poll(() => held.length).toBe(2);
    for (const reply of held) reply.writeHead(404, { "content-type": "application/json" }).end("{}");
    expect((await asked).map((each) => each.status === "rejected" && (each.reason as { status?: number }).status)).toEqual([404, 404]);
  });

  it("第一次开事件流就没开成、或服务器叫等一等：过一会儿再开；守卫不许就不再问", async () => {
    let answers = [503, 429];
    const gets = serve((reply) => {
      const status = answers.shift();
      if (status) { reply.writeHead(status).end(); return; }
      reply.writeHead(200, { "content-type": "text/event-stream" }); reply.write(": open\n\n");
    });
    const session = await connect(() => undefined);
    await expect.poll(() => session.hearing(), { timeout: 8_000 }).toBe(1);
    expect(gets.length).toBe(3);
    await session.close();
    answers = [];
    const host = await hostOf();
    await host.handshake({ app: { appId: "prologue.program", appVersion: "0.1.0" } });
    await host.allowNetwork({ mcp: true, loopback: true });
    let asked = 0;
    const barred = await openMcpHttp({ port: host, clientName: "test", spec: { endpoint: `${address}/mcp`, onNotification: () => undefined,
      guard: { authorizeRequest: async (request) => { if (request.method === "listen") { asked += 1; throw new Error("not this"); } return undefined; } } } });
    await new Promise((resolve) => setTimeout(resolve, 1_300));
    expect([asked, gets.length, barred.hearing()]).toEqual([1, 3, undefined]);
    await barred.close();
  });

  it("服务器在事件流里问还在不在，答它一声", async () => {
    const answered: unknown[] = [];
    serve((reply) => { reply.writeHead(200, { "content-type": "text/event-stream" }); reply.write(`data: ${JSON.stringify({ jsonrpc: "2.0", id: 7, method: "ping" })}\n\n`); });
    const [serving] = web.listeners("request") as ((request: IncomingMessage, reply: ServerResponse) => void)[];
    web.removeAllListeners("request");
    web.on("request", (request: IncomingMessage, reply: ServerResponse) => {
      let body = "";
      request.on("data", (part) => { body += part; }).on("end", () => { if (body && JSON.parse(body).method === undefined) answered.push(JSON.parse(body)); });
      serving!(request, reply);
    });
    const session = await connect(() => undefined);
    await expect.poll(() => answered).toEqual([{ jsonrpc: "2.0", id: 7, result: {} }]);
    await session.close();
  });

  it("App 自己列工具时，开连接不先列一遍", async () => {
    const methods: string[] = [];
    serve((reply) => { reply.writeHead(405).end(); });
    const host = await hostOf();
    await host.handshake({ app: { appId: "prologue.program", appVersion: "0.1.0" } });
    await host.allowNetwork({ mcp: true, loopback: true });
    const session = await openMcpHttp({ port: host, clientName: "test", spec: { endpoint: `${address}/mcp`, listTools: false,
      guard: { authorizeRequest: async (request) => { methods.push(request.method); return undefined; } } } });
    expect([methods, session.tools, session.capabilities.toolListChanged]).toEqual([["initialize", "notifications/initialized"], [], true]);
    await session.close();
  });

  it("没有事件流的服务器照常用，只问一次；App 不听就不开", async () => {
    const gets = serve((reply) => { reply.writeHead(405).end(); });
    const session = await connect(() => undefined);
    await expect.poll(() => gets.length).toBe(1);
    await call(session, "any");
    await new Promise((resolve) => setTimeout(resolve, 1_200));
    expect([gets.length, session.hearing()]).toEqual([1, undefined]);
    await session.close();
    const quiet = await connect();
    await call(quiet, "any");
    expect(gets.length).toBe(1);
    await quiet.close();
  });
});

describe("一条消息多大、为什么被拒", () => {
  it.skipIf(!isolated)("默认收不下的大答复，App 说收得下就收得下", async () => {
    const chars = 9 * 1024 * 1024, host = await hostOf({ processOutputWindowBytes: 16 * 1024 * 1024 });
    await expect(call(await start(host), "large", { chars })).rejects.toMatchObject({ code: "MCP_PROTOCOL_UNSUPPORTED", reason: "message-too-large" });
    const answer = await call(await start(host, { maxMessageChars: 16 * 1024 * 1024 }), "large", { chars });
    expect((answer.content as { text: string }[])[0]!.text.length).toBe(chars);
  });

  it.skipIf(!isolated)("服务器用 JSON-RPC 拒的，错误带着那个码", async () => {
    await expect(call(await start(await hostOf()), "refuse")).rejects.toMatchObject({ code: "MCP_CALL_FAILED", rpcCode: -32602 });
  });

  it("HTTP 的答复太大：已派出的调用结果不明，错误说得出是太大", async () => {
    web.on("request", async (request, reply) => {
      let body = "";
      for await (const chunk of request) body += chunk;
      const { id, method } = body ? JSON.parse(body) as { id?: number; method: string } : { id: undefined, method: "" };
      const result = method === "initialize" ? { protocolVersion: "2025-06-18", capabilities: {}, serverInfo: { name: "http", version: "1" } } : { content: [{ type: "text", text: "x".repeat(2_000) }] };
      if (id === undefined) reply.writeHead(202).end();
      else reply.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ jsonrpc: "2.0", id, result }));
    });
    web.removeListener("request", web.listeners("request")[0] as () => void);
    const host = await hostOf();
    await host.handshake({ app: { appId: "prologue.program", appVersion: "0.1.0" } });
    await host.allowNetwork({ mcp: true, loopback: true });
    const session = await openMcpHttp({ port: host, clientName: "test", spec: { endpoint: `${address}/mcp`, maxMessageChars: 1_000 } });
    await expect(call(session, "any")).rejects.toMatchObject({ code: "EFFECT_RECONCILE_REQUIRED", reason: "message-too-large" });
    await session.close();
  });

  it("HTTP 上没答成的，错误带着状态码", async () => {
    const host = await hostOf();
    await host.handshake({ app: { appId: "prologue.program", appVersion: "0.1.0" } });
    await host.allowNetwork({ mcp: true, loopback: true });
    for (const [status, type] of [[401, "application/json"], [404, "text/plain"], [405, undefined]] as const) {
      web.removeAllListeners("request");
      web.on("request", (_request, reply) => { reply.writeHead(status, type ? { "content-type": type } : {}).end(type ? "{}" : undefined); });
      await expect(openMcpHttp({ port: host, clientName: "test", spec: { endpoint: `${address}/mcp` } })).rejects.toMatchObject({ status });
    }
  });
});
