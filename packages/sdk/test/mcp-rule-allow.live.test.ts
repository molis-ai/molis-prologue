import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import {
  createRuntime,
  type ModelEvent,
  type PolicyRule,
  type PrologueHost,
  type Run,
  type Runtime,
} from "../src/index.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const SERVER = join(HERE, "fixtures", "mcp-model-wire-server.mjs");
const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

const dirs: string[] = [];
const runtimes: Runtime[] = [];

afterEach(async () => {
  while (runtimes.length > 0) {
    await runtimes.pop()?.shutdown().catch(() => undefined);
  }
  while (dirs.length > 0) {
    const dir = dirs.pop();
    if (dir !== undefined) rmSync(dir, { recursive: true, force: true });
  }
});

function temp(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
}

type LogEvent = { readonly event: string; readonly name?: string };
function readLog(path: string): LogEvent[] {
  try {
    return readFileSync(path, "utf8")
      .split("\n")
      .filter((line) => line.length > 0)
      .map((line) => JSON.parse(line) as LogEvent);
  } catch {
    return [];
  }
}
const callsIn = (path: string) => readLog(path).filter((one) => one.event === "call");

function terminal(run: Run, seen: ModelEvent[]): Promise<ModelEvent> {
  return new Promise((resolve) => {
    run.subscribe((event) => {
      seen.push(event);
      if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") resolve(event);
    });
  });
}

/** 从请求体里挑出对方公布的那个线上名——规范名在 SDK 这边是 `mcp:<连接>/wait`。 */
function advertisedWait(body: string): string {
  const parsed = JSON.parse(body) as { tools?: { function?: { name?: string; description?: string } }[] };
  const found = (parsed.tools ?? []).find((one) => one.function?.description?.includes("mcp wait on wire"));
  if (found?.function?.name === undefined) throw new Error(`no wait tool advertised in ${body}`);
  return found.function.name;
}

const openaiCall = (name: string, id: string) => [
  `data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"${id}","function":{"name":${JSON.stringify(name)},"arguments":"{\\"text\\":\\"go\\"}"}}]}}]}\n`,
  "data: [DONE]\n",
];
const openaiText = (text: string) => [
  `data: {"choices":[{"index":0,"delta":{"content":${JSON.stringify(text)}}}]}\n`,
  "data: [DONE]\n",
];

/** 模型那条路脚本化；MCP 那条路是真的 stdio 进程。 */
function scriptedNodeHost(storageRoot: string, turns: readonly ((body: string) => readonly string[])[]): PrologueHost {
  const node = createNodeHost({ storageRoot });
  let next = 1;
  const bodyOf = new Map<string, string>();
  let turn = 0;
  return {
    ...node,
    async prepareModelNetwork(input) {
      if (input.channel === "mcp") return node.prepareModelNetwork(input);
      const id = `scripted-${(next += 1)}`;
      bodyOf.set(id, new TextDecoder().decode(input.body));
      return { id };
    },
    async executeModelNetwork(input) {
      if (!input.handle.id.startsWith("scripted-")) return node.executeModelNetwork(input);
      const frames = turns[turn]?.(bodyOf.get(input.handle.id) ?? "") ?? [];
      turn += 1;
      for (const frame of frames) input.onFrame(frame);
      return "completed";
    },
    async cancelModelNetwork(handle) {
      if (handle.id.startsWith("scripted-")) return;
      return node.cancelModelNetwork(handle);
    },
  };
}

async function runWith(rules: readonly PolicyRule[]) {
  const store = temp("mcp-rule-store-");
  const project = temp("mcp-rule-proj-");
  copyFileSync(SERVER, join(project, "server.mjs"));
  const log = join(project, "wire.jsonl");
  writeFileSync(log, "");
  const host = scriptedNodeHost(store, [
    (body) => openaiCall(advertisedWait(body), "c1"),
    () => openaiText("done"),
  ]);
  const runtime = await createRuntime({
    app: APP,
    host,
    preset: "local-agent",
    network: { model: true, mcp: true, loopback: true },
    posture: { sandbox: "workspace-write" },
    rules,
  });
  runtimes.push(runtime);
  const grant = await runtime.workspace.authorize({ path: project });
  const connection = runtime.mcp.add({ id: "wire", transport: "stdio", label: "wire", protocolMajor: 1 });
  await runtime.connectMcp({
    ref: connection.ref,
    transport: { kind: "stdio", rootRef: grant.ref, executable: "node", argv: ["server.mjs", "--log", log, "--label", "wire"] },
  });
  runtime.adoptMcpTools(connection.ref);
  const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
  const seen: ModelEvent[] = [];
  const { run } = await runtime.startAgentRun({
    session: await runtime.sessions.create(),
    rootRef: grant.ref,
    start: {
      protocol: "openai-compatible",
      endpoint: "https://api.example.com/v1/chat/completions",
      model: "m",
      credentialRef: cred.ref,
      messages: [{ role: "user", text: "wait once" }],
    },
    agent: { idempotencyKey: `mcp-rule-${Math.random()}`.replace(".", "-"), mode: "build" },
  });
  return { run, seen, log };
}

const allowWire: PolicyRule = { source: "user", effect: "allow", match: { what: "tool", namePrefix: "mcp:wire/" } };
const denyWait: PolicyRule = { source: "user", effect: "deny", match: { what: "tool", name: "mcp:wire/wait" } };
const allowOther: PolicyRule = { source: "user", effect: "allow", match: { what: "tool", namePrefix: "mcp:other/" } };
const askAllMcp: PolicyRule = { source: "user", effect: "ask", match: { what: "tool", namePrefix: "mcp:" } };

describe("MCP 工具按规则放行（真实 Node Host、真实 stdio MCP 服务）", () => {
  it("按连接前缀放行：零询问，服务收到那一次调用，结果回到模型", async () => {
    const { run, seen, log } = await runWith([allowWire]);
    expect((await terminal(run, seen)).type).toBe("completed");
    expect(seen.some((one) => one.type === "awaiting-approval")).toBe(false);
    const result = seen.find((one) => one.type === "tool-result") as Extract<ModelEvent, { type: "tool-result" }>;
    expect(result.outcome).toBe("returned");
    expect(result.text).toContain("wire:wait:go");
    expect(callsIn(log)).toHaveLength(1);
  }, 40_000);

  it("精确拒绝压过前缀放行：零派出，账上是拒绝，不问人", async () => {
    const { run, seen, log } = await runWith([allowWire, denyWait]);
    expect((await terminal(run, seen)).type).toBe("completed");
    expect(seen.some((one) => one.type === "awaiting-approval")).toBe(false);
    const result = seen.find((one) => one.type === "tool-result") as Extract<ModelEvent, { type: "tool-result" }>;
    expect(result.outcome).toBe("failed");
    expect(result.errorCode).toBe("EFFECT_NOT_AUTHORIZED");
    expect(callsIn(log)).toHaveLength(0);
  }, 40_000);

  it("放行的是另一条连接、其余 MCP 一律问：本连接的工具问人，答之前零派出", async () => {
    const { run, seen, log } = await runWith([allowOther, askAllMcp]);
    const asked = new Promise<void>((resolve) => {
      run.subscribe((event) => {
        if (event.type === "awaiting-approval") resolve();
      });
    });
    const ended = terminal(run, seen);
    await asked;
    expect(callsIn(log)).toHaveLength(0);
    await run.cancel();
    expect((await ended).type).toBe("cancelled");
    expect(callsIn(log)).toHaveLength(0);
  }, 40_000);

  it("一条规则都没写：MCP 工具按往外送默认问人，答之前、取消之后都零派出", async () => {
    const { run, seen, log } = await runWith([]);
    const asked = new Promise<void>((resolve) => {
      run.subscribe((event) => {
        if (event.type === "awaiting-approval") resolve();
      });
    });
    const ended = terminal(run, seen);
    await asked;
    expect(callsIn(log)).toHaveLength(0);
    await run.cancel();
    expect((await ended).type).toBe("cancelled");
    expect(callsIn(log)).toHaveLength(0);
  }, 40_000);
});
