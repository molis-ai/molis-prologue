import { createServer } from "node:http";
import { copyFileSync, mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { httpHandshake } from "../src/experimental.js";
import { createMcpRegistry, createRuntime, type Runtime } from "../src/index.js";
import { createNodeHost } from "../src/node.js";

const fixture = join(dirname(fileURLToPath(import.meta.url)), "fixtures/mcp-refresh-server.mjs");
const shape = (name: string, key = "text") => ({ name, description: name,
  inputSchema: { type: "object", properties: { [key]: { type: "string" } }, required: [key] } });
const before = { tools: [shape("echo"), shape("obsolete"), shape("slow")], resource: "fixture://before", prompt: "before" };
const after = { tools: [shape("echo", "message"), shape("added"), shape("slow")], resource: "fixture://after", prompt: "after" };
async function ready(home: string) {
  const host = createNodeHost({ storageRoot: join(home, "store") });
  const runtime = await createRuntime({ app: { appId: "prologue.refresh", appVersion: "0.1.0" }, host,
    preset: "local-agent", network: { mcp: true, loopback: true }, posture: { sandbox: "workspace-write" },
    rules: [{ source: "user", effect: "allow", kinds: ["exec", "external_send"] }] });
  const root = await runtime.workspace.authorize({ path: home });
  return { runtime, root, host };
}
// Polls the real condition; only the test timeout bounds it, so a slow machine waits longer instead of failing.
async function until(predicate: () => boolean) {
  while (!predicate()) await new Promise(resolve => setTimeout(resolve, 10));
}

it("REFRESH-01 REFRESH-02: stdio discovery changes all control planes without restarting or interrupting a dispatched call", async () => {
  const home = mkdtempSync(join(tmpdir(), "mcp-refresh-"));
  copyFileSync(fixture, join(home, "server.mjs"));
  const state = join(home, "state.json"), log = join(home, "log.jsonl"), hold = join(home, "hold");
  writeFileSync(state, JSON.stringify(before)); writeFileSync(log, ""); writeFileSync(hold, "hold");
  const { runtime, root } = await ready(home);
  try {
    const connection = runtime.mcp.add({ id: "live", transport: "stdio", label: "Live", protocolMajor: 1 });
    await runtime.connectMcp({ ref: connection.ref, transport: { kind: "stdio", rootRef: root.ref, executable: "node", argv: ["server.mjs", state, log, hold], requestTimeoutMs: 5000 } });
    runtime.adoptMcpTools(connection.ref);
    const old = runtime.createToolInvoker();
    const invoke = async (invoker: ReturnType<Runtime["createToolInvoker"]>, name: string, args: Record<string, unknown>) => invoker.invoke({
      request: { name: `mcp:live/${name}`, args }, run: runtime.createSystemToolRunner(root.ref), recheck: () => true, now: await runtime.readClock(),
    });
    const events = () => readFileSync(log, "utf8").trim().split("\n").map(line => JSON.parse(line) as { method: string; name?: string });
    const pending = invoke(old, "slow", { text: "in-flight" });
    /*
     * Wait until the server holds the call, not just until it logged it: between the two it reads the state file, and
     * rewriting that file under it (truncate, then write) made it parse an empty file and exit.
     */
    await until(() => events().some(event => event.method === "holding" && event.name === "slow"));
    writeFileSync(state, JSON.stringify(after));
    const discovered = await runtime.refreshMcp({ ref: connection.ref });
    expect(discovered.tools.map(tool => tool.name)).toEqual(["echo", "added", "slow"]);
    expect(discovered.resources).toEqual(["fixture://after"]); expect(discovered.prompts).toEqual(["after"]);
    expect(events().filter(event => event.method === "initialize")).toHaveLength(1);
    expect(events().filter(event => event.method === "process-start")).toHaveLength(1);
    expect(events().filter(event => event.method === "tools/call")).toHaveLength(1);
    // An invoker frozen before the refresh is not refused locally: its arguments pass through and the server decides.
    expect(JSON.stringify(await invoke(old, "echo", { text: "stale" }))).toContain("stale");
    expect(events().filter(event => event.method === "tools/call")).toHaveLength(2);
    // The server no longer offers it: refused locally with nothing sent.
    await expect(invoke(old, "obsolete", { text: "removed" })).rejects.toMatchObject({ code: "TOOL_UNAVAILABLE" });
    expect(events().filter(event => event.method === "tools/call")).toHaveLength(2);
    rmSync(hold); expect(JSON.stringify(await pending)).toContain("in-flight");
    runtime.adoptMcpTools(connection.ref);
    expect(JSON.stringify(await invoke(runtime.createToolInvoker(), "echo", { message: "fresh" }))).toContain("fresh");
    expect(events().filter(event => event.method === "tools/call")).toHaveLength(3);
  } finally { await runtime.shutdown(); rmSync(home, { recursive: true, force: true }); }
}, 30_000);

it("REFRESH-01 REFRESH-03: HTTP refresh is atomic, cancellable and cannot revive a disabled connection", async () => {
  const home = mkdtempSync(join(tmpdir(), "mcp-refresh-http-"));
  const { runtime } = await ready(home);
  let data = before, initializations = 0, calls = 0, resourcesReached = 0;
  let barrier: Promise<void> | undefined, release: (() => void) | undefined;
  const server = createServer(async (request, response) => {
    if (request.method === "DELETE") { response.writeHead(204).end(); return; }
    const chunks: Buffer[] = []; for await (const chunk of request) chunks.push(Buffer.from(chunk));
    const { id, method, params } = JSON.parse(Buffer.concat(chunks).toString());
    if (id === undefined) { response.writeHead(202).end(); return; }
    let result: unknown;
    if (method === "initialize") { initializations++; result = { protocolVersion: params.protocolVersion, serverInfo: { name: "refresh", version: "1" }, capabilities: { tools: {}, resources: {}, prompts: {} } }; }
    else if (method === "tools/list") result = { tools: data.tools };
    else if (method === "resources/list") { resourcesReached++; await barrier; result = { resources: [{ uri: data.resource, name: "resource" }] }; }
    else if (method === "prompts/list") result = { prompts: [{ name: data.prompt }] };
    else if (method === "tools/call") { calls++; result = { content: [{ type: "text", text: "called" }] }; }
    response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ jsonrpc: "2.0", id, result }));
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address(); if (!address || typeof address === "string") throw new Error("missing port");
  try {
    const connection = runtime.mcp.add({ id: "http", transport: "http", label: "HTTP", protocolMajor: 1 });
    await runtime.connectMcp({ ref: connection.ref, transport: { kind: "http", endpoint: `http://127.0.0.1:${address.port}/mcp`, requestTimeoutMs: 5000 } });
    data = after; barrier = new Promise<void>(resolve => { release = resolve; });
    const abort = new AbortController(), pending = runtime.refreshMcp({ ref: connection.ref, signal: abort.signal });
    const cancelled = expect(pending).rejects.toBeDefined();
    await until(() => resourcesReached === 2); abort.abort(); await cancelled;
    expect(runtime.mcp.snapshotOf(connection.ref).tools.map(tool => tool.name)).toContain("obsolete");
    expect(runtime.mcp.snapshotOf(connection.ref).resources).toEqual(["fixture://before"]);
    release!(); barrier = undefined;
    const discovered = await runtime.refreshMcp({ ref: connection.ref });
    expect(discovered.tools.map(tool => tool.name)).toEqual(["echo", "added", "slow"]);
    expect(discovered.resources).toEqual(["fixture://after"]); expect(initializations).toBe(1); expect(calls).toBe(0);
    barrier = new Promise<void>(resolve => { release = resolve; });
    const late = runtime.refreshMcp({ ref: connection.ref }); const rejected = expect(late).rejects.toBeDefined();
    await until(() => resourcesReached === 4); runtime.mcp.setEnabled(connection.ref, false); release!(); await rejected;
    expect(runtime.mcp.list()[0]?.enabled).toBe(false);
    expect(() => runtime.mcp.snapshotOf(connection.ref)).toThrow();
    expect(initializations).toBe(1); expect(calls).toBe(0);
  } finally { release?.(); server.closeAllConnections(); server.close(); await runtime.shutdown(); rmSync(home, { recursive: true, force: true }); }
}, 30_000);

it.each(["cancel", "low", "disable", "one", "all"] as const)("MCP 首连和刷新共享取消与三类清单页数策略 %s", async mode => {
  const home = mkdtempSync(join(tmpdir(), "mcp-pages-"));
  const { runtime, host } = await ready(home);
  const stop = new AbortController();
  const low = mode === "low" || mode === "disable";
  const registry = low ? createMcpRegistry() : runtime.mcp;
  const { ref } = registry.add({ id: "pages", transport: "http", label: "pages", protocolMajor: 1 });
  let opened = false;
  const hold = Promise.withResolvers<void>();
  const counts = { tools: 0, resources: 0, prompts: 0 };
  const server = createServer(async (request, response) => {
    if (request.method === "DELETE") { response.writeHead(204).end(); return; }
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(Buffer.from(chunk));
    const { id, method, params } = JSON.parse(Buffer.concat(chunks).toString());
    if (id === undefined) { response.writeHead(202).end(); return; }
    const n = Number(params?.cursor ?? 1);
    let result: Record<string, unknown>;
    if (method === "initialize") result = { protocolVersion: params.protocolVersion, serverInfo: { name: "pages", version: "1" },
      capabilities: { tools: {}, resources: {}, prompts: {} } };
    else {
      if (method === "tools/list") { counts.tools++; result = { tools: [shape("tool" + n)] }; }
      else if (method === "resources/list") {
        counts.resources++;
        if (mode === "cancel") { stop.abort(); await hold.promise; }
        if (mode === "low") stop.abort();
        if (mode === "disable") registry.setEnabled(ref, false);
        result = { resources: [{ uri: "fixture://resource" + n, name: "r" + n }] };
      } else { counts.prompts++; result = { prompts: [{ name: "prompt" + n }] }; }
      if (mode !== "cancel" && !low && n < 101) result.nextCursor = String(n + 1);
    }
    response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ jsonrpc: "2.0", id, result }));
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  try {
    const address = server.address(); if (!address || typeof address === "string") throw Error("missing port");
    if (low) {
      const session = registry.connect(ref, httpHandshake({
        port: host, spec: { endpoint: "http://127.0.0.1:" + address.port + "/mcp" }, clientName: "test",
        onOpen() { opened = true; },
      }), stop.signal);
      await expect(session).rejects.toMatchObject({ code: mode === "disable" ? "MCP_NOT_CONNECTED" : "CANCELLED" });
      expect(opened).toBe(false);
      expect(counts).toEqual({ tools: 1, resources: 1, prompts: 0 });
      expect(() => registry.snapshotOf(ref)).toThrow();
      return;
    }
    const pending = runtime.connectMcp({ ref, signal: stop.signal, transport: { kind: "http",
      endpoint: "http://127.0.0.1:" + address.port + "/mcp", ...(mode === "one" && { maxListPages: 1 }) } });
    if (mode === "cancel") {
      await expect(pending).rejects.toMatchObject({ code: "CANCELLED" });
      expect(counts).toEqual({ tools: 1, resources: 1, prompts: 0 });
      expect(() => runtime.mcp.snapshotOf(ref)).toThrow();
      expect(runtime.mcp.list()[0]?.health).not.toBe("connected");
      return;
    }
    const length = mode === "one" ? 1 : 101;
    for (const snapshot of [await pending, await runtime.refreshMcp({ ref })]) {
      expect(snapshot.tools.map(item => item.name).at(-1)).toBe("tool" + length);
      expect(snapshot.resources.at(-1)).toBe("fixture://resource" + length);
      expect(snapshot.prompts.at(-1)).toBe("prompt" + length);
      expect(snapshot.truncated).toEqual(mode === "one" ? ["tools", "resources", "prompts"] : undefined);
    }
    expect(counts).toEqual({ tools: length * 2, resources: length * 2, prompts: length * 2 });
  } finally {
    hold.resolve();
    server.closeAllConnections(); server.close();
    await runtime.shutdown(); rmSync(home, { recursive: true, force: true });
  }
}, 30_000);
