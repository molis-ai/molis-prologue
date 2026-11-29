import { createServer } from "node:http";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { assertSchemaSupported, createRuntime, type Runtime } from "../src/index.js";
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
    rules: [{ source: "user", effect: "allow", kinds: ["mutate-external"] }] });
  const root = await runtime.workspace.authorize({ path: home });
  const invoke = (invoker: ReturnType<Runtime["createToolInvoker"]>, args: Record<string, unknown>) =>
    runtime.readClock().then(now => invoker.invoke({ request: { name: "mcp:live/issue", args },
      run: runtime.createSystemToolRunner(root.ref), recheck: () => true, now }));
  return { home, runtime, root, invoke };
}

it("MSA-01 MSA-02 MSA-03: HTTP annotations preserve raw shape, strict rejection, exact dispatch and refresh validates against the live shape", async () => {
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
    expect(() => assertSchemaSupported(shape())).toThrow();
    const old = runtime.createToolInvoker();
    for (const args of [{ ...valid, owner: "other" }, { ...valid, issue: 0 }, { ...valid, issue: 101 },
      { ...valid, issue: "1" }, { owner: "molis-ai" }, { ...valid, unexpected: true },
      { ...valid, label: "x" }, { ...valid, tags: [""] }, { ...valid, tags: ["a", "b", "c"] }]) {
      await expect(invoke(old, args)).rejects.toMatchObject({ code: "TOOL_ARGUMENTS_INVALID" });
    }
    expect(calls).toEqual([]);
    expect(JSON.stringify(await invoke(old, valid))).toContain("read");
    expect(calls).toEqual([valid]);
    const before = JSON.stringify(runtime.mcp.snapshotOf(connection.ref).tools[0]!.inputShape);
    schema = shape("repository-owner");
    await runtime.refreshMcp({ ref: connection.ref });
    expect(JSON.stringify(runtime.mcp.snapshotOf(connection.ref).tools[0]!.inputShape)).not.toBe(before);
    // 形状变了不再整条硬拒：按活会话里这一刻的形状核参数，对得上就照常调。
    expect(JSON.stringify(await invoke(old, valid))).toContain("read");
    expect(calls).toEqual([valid, valid]);
    runtime.adoptMcpTools(connection.ref);
    await invoke(runtime.createToolInvoker(), valid);
    expect(calls).toEqual([valid, valid, valid]);
    runtime.mcp.setEnabled(connection.ref, false);
    await expect(invoke(runtime.createToolInvoker(), valid)).rejects.toBeDefined();
    expect(calls).toHaveLength(3);
  } finally { await runtime.shutdown(); server.closeAllConnections(); server.close(); rmSync(home, { recursive: true, force: true }); }
}, 30_000);

it("MSA-01 MSA-02: stdio accepts known annotations and drops unknown constraints and invalid header declarations", async () => {
  const { home, runtime, root, invoke } = await setup();
  const invalid = [
    JSON.parse('{"type":"object","__proto__":{"type":"string"}}'),
    { type: "object", properties: { value: { type: "string", pattern: "^a", default: "a" } } },
    { type: "object", properties: { value: { type: "string", "x-mcp-header": "bad\r\nheader" } } },
    { type: "object", properties: { value: { type: "object", "x-mcp-header": "value" } } },
    { type: "object", properties: { a: { type: "string", "x-mcp-header": "Owner" }, b: { type: "string", "x-mcp-header": "owner" } } },
    { type: "object", properties: { nested: { type: "object", properties: { value: { type: "string", "x-mcp-header": "value" } } } } },
  ];
  const state = join(home, "state.json"), log = join(home, "log.jsonl");
  writeFileSync(state, JSON.stringify({ tools: [tool(shape()), ...invalid.map((inputSchema, i) => ({ ...tool(inputSchema), name: `invalid${i}` }))], resource: "fixture://schema", prompt: "schema" }));
  writeFileSync(log, "");
  const fixture = join(dirname(fileURLToPath(import.meta.url)), "fixtures/mcp-refresh-server.mjs");
  try {
    const connection = runtime.mcp.add({ id: "live", transport: "stdio", label: "Live", protocolMajor: 1 });
    await runtime.connectMcp({ ref: connection.ref, transport: { kind: "stdio", rootRef: root.ref,
      executable: "node", argv: [fixture, state, log, join(home, "hold")] } });
    expect(runtime.mcp.snapshotOf(connection.ref).tools.map(entry => entry.name)).toEqual(["issue"]);
    runtime.adoptMcpTools(connection.ref);
    expect(JSON.stringify(await invoke(runtime.createToolInvoker(), valid))).toContain("literal");
    expect(readFileSync(log, "utf8").split("\n").filter(line => line.includes('"method":"tools/call"'))).toHaveLength(1);
  } finally { await runtime.shutdown(); rmSync(home, { recursive: true, force: true }); }
}, 30_000);
