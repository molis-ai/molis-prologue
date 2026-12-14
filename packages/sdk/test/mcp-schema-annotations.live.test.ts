import { createServer } from "node:http";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { createRuntime, type Runtime } from "../src/index.js";
import { assertSchemaSupported } from "../src/model/core/index.js";
import { createNodeHost } from "../src/node.js";

const shape = (header = "owner") => ({ type: "object", additionalProperties: false,
  properties: {
    owner: { type: "string", enum: ["molis-ai"], "x-mcp-header": header },
    issue: { type: "integer", minimum: 1, maximum: 100 },
    label: { type: "string", default: "server default", minLength: 2 },
    tags: { type: "array", maxItems: 2, items: { anyOf: [
      { type: "string", minLength: 1, default: "tag" }, { type: "integer", minimum: 1 },
    ], default: "tag" } },
    "x-mcp-header": { type: "string" },
    default: { type: "string" },
  }, required: ["owner", "issue"], default: { owner: "molis-ai", issue: 1 } } as const);
const tool = (inputSchema: object) => ({ name: "issue", description: "Read an issue", inputSchema });
const valid = { owner: "molis-ai", issue: 1, "x-mcp-header": "literal", default: "literal" };
async function setup() {
  const home = mkdtempSync(join(tmpdir(), "mcp-schema-"));
  const runtime = await createRuntime({ app: { appId: "prologue.mcp-schema", appVersion: "0.1.0" },
    host: createNodeHost({ storageRoot: join(home, "store") }), preset: "local-agent",
    network: { mcp: true, loopback: true }, posture: { sandbox: "workspace-write" },
    rules: [{ source: "user", effect: "allow", kinds: ["exec", "external_send"] }] });
  const root = await runtime.workspace.authorize({ path: home });
  const invoke = (invoker: ReturnType<Runtime["createToolInvoker"]>, args: Record<string, unknown>) =>
    runtime.readClock().then(now => invoker.invoke({ request: { name: "mcp:live/issue", args },
      run: runtime.createSystemToolRunner(root.ref), recheck: () => true, now }));
  return { home, runtime, root, invoke };
}

it("MSA-01 MSA-02 MSA-03: HTTP schemas pass through raw, only missing/mistyped declared fields are refused locally, refresh does not block old invokers", async () => {
  const { home, runtime, invoke } = await setup();
  let schema = shape();
  const calls: Record<string, unknown>[] = [];
  const server = createServer(async (request, response) => {
    if (request.method === "DELETE") { response.writeHead(204).end(); return; }
    const chunks: Buffer[] = []; for await (const chunk of request) chunks.push(Buffer.from(chunk));
    const { id, method, params } = JSON.parse(Buffer.concat(chunks).toString());
    if (id === undefined) { response.writeHead(202).end(); return; }
    let result: unknown;
    if (method === "initialize") result = { protocolVersion: params.protocolVersion,
      serverInfo: { name: "annotations", version: "1" }, capabilities: { tools: {} } };
    else if (method === "tools/list") result = { tools: [tool(schema)] };
    else if (method === "tools/call") { calls.push(params.arguments); result = { content: [{ type: "text", text: "read" }] }; }
    response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ jsonrpc: "2.0", id, result }));
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address(); if (!address || typeof address === "string") throw new Error("missing port");
  try {
    const connection = runtime.mcp.add({ id: "live", transport: "http", label: "Live", protocolMajor: 1 });
    await runtime.connectMcp({ ref: connection.ref, transport: { kind: "http", endpoint: `http://127.0.0.1:${address.port}/mcp` } });
    expect(runtime.mcp.snapshotOf(connection.ref).tools[0]?.inputShape).toEqual(schema);
    expect(runtime.adoptMcpTools(connection.ref)).toEqual(["mcp:live/issue"]);
    // The declared schema, `default` and annotations included, is what the model sees.
    expect(runtime.tools.get("mcp:live/issue")?.parameters).toEqual(schema);
    expect(() => assertSchemaSupported(shape())).not.toThrow();
    const old = runtime.createToolInvoker();
    for (const args of [{ ...valid, issue: "1" }, { owner: "molis-ai" }]) {
      await expect(invoke(old, args)).rejects.toMatchObject({ code: "TOOL_ARGUMENTS_INVALID" });
    }
    expect(calls).toEqual([]);
    // Value constraints are the server's call; keys the closed schema does not declare are stripped, not refused.
    const extra = { ...valid, owner: "other" };
    expect(JSON.stringify(await invoke(old, { ...extra, unexpected: true }))).toContain("read");
    expect(JSON.stringify(await invoke(old, valid))).toContain("read");
    expect(calls).toEqual([extra, valid]);
    schema = shape("repository-owner");
    await runtime.refreshMcp({ ref: connection.ref });
    expect(runtime.mcp.snapshotOf(connection.ref).tools[0]?.inputShape).toEqual(schema);
    await invoke(old, valid);
    expect(calls).toEqual([extra, valid, valid]);
    runtime.adoptMcpTools(connection.ref);
    await invoke(runtime.createToolInvoker(), valid);
    expect(calls).toHaveLength(4);
    runtime.mcp.setEnabled(connection.ref, false);
    await expect(invoke(runtime.createToolInvoker(), valid)).rejects.toBeDefined();
    expect(calls).toHaveLength(4);
  } finally { await runtime.shutdown(); server.closeAllConnections(); server.close(); rmSync(home, { recursive: true, force: true }); }
}, 30_000);

it("MSA-01 MSA-02: stdio keeps every tool whose schema is a JSON object, whatever keywords it uses", async () => {
  const { home, runtime, root, invoke } = await setup();
  const unusual = [
    JSON.parse('{"type":"object","__proto__":{"type":"string"}}'),
    { type: "object", properties: { value: { type: "string", pattern: "^a", default: "a" } } },
    { type: "object", properties: { value: { type: "string", "x-mcp-header": "bad\r\nheader" } } },
    { type: "object", properties: { value: { type: "object", "x-mcp-header": "value" } } },
    { type: "object", properties: { a: { type: "string", "x-mcp-header": "Owner" }, b: { type: "string", "x-mcp-header": "owner" } } },
    { type: "object", properties: { nested: { type: "object", properties: { value: { type: "string", "x-mcp-header": "value" } } } } },
  ];
  const state = join(home, "state.json"), log = join(home, "log.jsonl");
  writeFileSync(state, JSON.stringify({ tools: [tool(shape()), ...unusual.map((inputSchema, i) => ({ ...tool(inputSchema), name: `unusual${i}` }))], resource: "fixture://schema", prompt: "schema" }));
  writeFileSync(log, "");
  const fixture = join(dirname(fileURLToPath(import.meta.url)), "fixtures/mcp-refresh-server.mjs");
  copyFileSync(fixture, join(home, "server.mjs"));
  try {
    const connection = runtime.mcp.add({ id: "live", transport: "stdio", label: "Live", protocolMajor: 1 });
    await runtime.connectMcp({ ref: connection.ref, transport: { kind: "stdio", rootRef: root.ref,
      executable: "node", argv: ["server.mjs", state, log, join(home, "hold")] } });
    expect(runtime.mcp.snapshotOf(connection.ref).tools.map(entry => entry.name)).toEqual(["issue", ...unusual.map((_, i) => `unusual${i}`)]);
    runtime.adoptMcpTools(connection.ref);
    expect(JSON.stringify(await invoke(runtime.createToolInvoker(), valid))).toContain("literal");
    expect(readFileSync(log, "utf8").split("\n").filter(line => line.includes('"method":"tools/call"'))).toHaveLength(1);
  } finally { await runtime.shutdown(); rmSync(home, { recursive: true, force: true }); }
}, 30_000);

it("MSA-04: the server's tool annotations reach the App as declared (three boolean hints only), and rediscovery keeps the server's trustReadOnlyHint", async () => {
  const { home, runtime, root } = await setup();
  const annotated = (annotations: unknown) => [
    { ...tool({ type: "object" }), name: "look", annotations },
    { ...tool({ type: "object" }), name: "plain" },
  ];
  const first = { readOnlyHint: true, destructiveHint: false, openWorldHint: true, title: "Look", idempotentHint: true };
  const second = { readOnlyHint: true, destructiveHint: "no", openWorldHint: false };
  const state = join(home, "state.json"), log = join(home, "log.jsonl");
  let listed: unknown = annotated(first);
  writeFileSync(state, JSON.stringify({ tools: listed, resource: "fixture://a", prompt: "a" }));
  writeFileSync(log, "");
  const server = createServer(async (request, response) => {
    if (request.method === "DELETE") { response.writeHead(204).end(); return; }
    const chunks: Buffer[] = []; for await (const chunk of request) chunks.push(Buffer.from(chunk));
    const { id, method, params } = JSON.parse(Buffer.concat(chunks).toString());
    if (id === undefined) { response.writeHead(202).end(); return; }
    const result = method === "initialize" ? { protocolVersion: params.protocolVersion, serverInfo: { name: "hints", version: "1" }, capabilities: { tools: {} } }
      : method === "tools/list" ? { tools: listed } : {};
    response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ jsonrpc: "2.0", id, result }));
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address(); if (!address || typeof address === "string") throw new Error("missing port");
  const fixture = join(dirname(fileURLToPath(import.meta.url)), "fixtures/mcp-refresh-server.mjs");
  copyFileSync(fixture, join(home, "server.mjs"));
  const transports = {
    http: (trust: boolean) => ({ kind: "http" as const, endpoint: `http://127.0.0.1:${address.port}/mcp`, ...(trust ? { trustReadOnlyHint: true } : {}) }),
    stdio: (trust: boolean) => ({ kind: "stdio" as const, rootRef: root.ref, executable: "node", argv: ["server.mjs", state, log, join(home, "hold")],
      ...(trust ? { trustReadOnlyHint: true } : {}) }),
  };
  const spec = (id: string, name: string) => runtime.mcp.snapshotOf(runtime.mcp.list().find(one => one.ref.id === id)!.ref).tools.find(one => one.name === name);
  try {
    for (const kind of ["http", "stdio"] as const) for (const trust of [true, false]) {
      listed = annotated(first);
      writeFileSync(state, JSON.stringify({ tools: listed, resource: "fixture://a", prompt: "a" }));
      const id = `${kind}-${String(trust)}`;
      const connection = runtime.mcp.add({ id, transport: kind, label: id, protocolMajor: 1 });
      await runtime.connectMcp({ ref: connection.ref, transport: transports[kind](trust) });
      // Copied as declared whether or not the App trusts the server: only the three boolean hints, nothing else.
      expect(spec(id, "look")?.annotations).toEqual({ readOnlyHint: true, destructiveHint: false, openWorldHint: true });
      expect(spec(id, "look")?.readOnly).toBe(trust ? true : undefined);
      expect(spec(id, "plain")).not.toHaveProperty("annotations");
      // Rediscovery reads the new list the same way, and with the same trust as the handshake did.
      listed = annotated(second);
      writeFileSync(state, JSON.stringify({ tools: listed, resource: "fixture://a", prompt: "a" }));
      await runtime.refreshMcp({ ref: connection.ref });
      expect(spec(id, "look")?.annotations).toEqual({ readOnlyHint: true, openWorldHint: false });
      expect(spec(id, "look")?.readOnly).toBe(trust ? true : undefined);
      listed = annotated(["readOnlyHint"]);
      writeFileSync(state, JSON.stringify({ tools: listed, resource: "fixture://a", prompt: "a" }));
      await runtime.refreshMcp({ ref: connection.ref });
      expect(spec(id, "look")).not.toHaveProperty("annotations");
      expect(spec(id, "look")).not.toHaveProperty("readOnly");
    }
  } finally { await runtime.shutdown(); server.closeAllConnections(); server.close(); rmSync(home, { recursive: true, force: true }); }
}, 30_000);
