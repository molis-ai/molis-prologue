import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import {
  createRuntime,
  isPrologueError,
  type ModelEvent,
  type PrologueHost,
  type ProtocolAdapter,
  type Run,
  type Runtime,
  type SlotInput,
} from "../src/index.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const SERVER = join(HERE, "fixtures", "mcp-model-wire-server.mjs");
const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const WIRE_NAME = /^[A-Za-z0-9_-]{1,64}$/;

const dirs: string[] = [];
const runtimes: Runtime[] = [];

afterEach(async () => {
  while (runtimes.length > 0) {
    await runtimes.pop()?.shutdown().catch(() => undefined);
  }
  while (dirs.length > 0) {
    const dir = dirs.pop();
    if (dir !== undefined) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

function temp(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
}

type LogEvent = {
  readonly event: string;
  readonly label?: string;
  readonly name?: string;
  readonly argument?: Readonly<Record<string, unknown>>;
};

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

async function waitFor(
  path: string,
  match: (events: readonly LogEvent[]) => boolean,
  ms = 8_000,
): Promise<LogEvent[]> {
  const started = Date.now();
  for (;;) {
    const events = readLog(path);
    if (match(events)) {
      return events;
    }
    if (Date.now() - started > ms) {
      throw new Error(`timed out waiting for log events in ${path}: ${JSON.stringify(events)}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 15));
  }
}

function terminal(run: Run): Promise<ModelEvent> {
  return new Promise((resolve) => {
    run.subscribe((event) => {
      if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
        resolve(event);
      }
    });
  });
}

function advertisedFromBody(body: string): { name: string; description: string }[] {
  const parsed = JSON.parse(body) as {
    tools?: readonly {
      name?: unknown;
      description?: unknown;
      function?: { name?: unknown; description?: unknown };
    }[];
  };
  const out: { name: string; description: string }[] = [];
  for (const tool of parsed.tools ?? []) {
    const name =
      typeof tool.function?.name === "string"
        ? tool.function.name
        : typeof tool.name === "string"
          ? tool.name
          : "";
    const description =
      typeof tool.function?.description === "string"
        ? tool.function.description
        : typeof tool.description === "string"
          ? tool.description
          : "";
    if (name.length > 0) {
      out.push({ name, description });
    }
  }
  return out;
}

function pickAdvertised(body: string, needle: string): string {
  const name = advertisedFromBody(body).find((one) => one.description.includes(needle))?.name;
  if (name === undefined) {
    throw new Error(`no advertised tool described as ${needle} in ${body}`);
  }
  return name;
}

function openaiCall(name: string, args: Record<string, unknown>, id: string): readonly string[] {
  return [
    `data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"${id}","function":{"name":${JSON.stringify(
      name,
    )},"arguments":${JSON.stringify(JSON.stringify(args))}}}]}}]}\n`,
    "data: [DONE]\n",
  ];
}

function openaiText(text: string): readonly string[] {
  return [
    `data: {"choices":[{"index":0,"delta":{"content":${JSON.stringify(text)}}}]}\n`,
    "data: [DONE]\n",
  ];
}

function anthropicCall(name: string, args: Record<string, unknown>, id: string): readonly string[] {
  return [
    `data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"${id}","name":${JSON.stringify(
      name,
    )},"input":${JSON.stringify(args)}}}\n`,
    'data: {"type":"message_delta","delta":{"stop_reason":"tool_use"}}\n',
    'data: {"type":"message_stop"}\n',
  ];
}

function anthropicText(text: string): readonly string[] {
  return [
    `data: {"type":"content_block_delta","delta":{"type":"text_delta","text":${JSON.stringify(text)}}}\n`,
    'data: {"type":"message_stop"}\n',
  ];
}

type ScriptTurn = (body: string) => readonly string[];

function scriptedNodeHost(
  storageRoot: string,
  turns: readonly ScriptTurn[],
  probe: { bodies: string[] },
): PrologueHost {
  const node = createNodeHost({ storageRoot });
  let next = 1;
  const bodyOf = new Map<string, string>();
  let turn = 0;
  return {
    ...node,
    async prepareModelNetwork(input) {
      if (input.channel === "mcp") {
        return node.prepareModelNetwork(input);
      }
      const body = new TextDecoder().decode(input.body);
      probe.bodies.push(body);
      const id = `scripted-${next}`;
      next += 1;
      bodyOf.set(id, body);
      return { id };
    },
    async executeModelNetwork(input) {
      if (!input.handle.id.startsWith("scripted-")) {
        return node.executeModelNetwork(input);
      }
      const body = bodyOf.get(input.handle.id) ?? "";
      const frames = turns[turn]?.(body) ?? [];
      turn += 1;
      for (const frame of frames) {
        input.onFrame(frame);
      }
      return "completed";
    },
    async cancelModelNetwork(handle) {
      if (handle.id.startsWith("scripted-")) {
        return;
      }
      return node.cancelModelNetwork(handle);
    },
  };
}

async function readyRuntime(
  host: PrologueHost,
  slots?: SlotInput,
): Promise<{
  readonly runtime: Runtime;
  readonly rootRef: Awaited<ReturnType<Runtime["workspace"]["authorize"]>>["ref"];
  readonly project: string;
}> {
  const project = temp("mcp-wire-proj-");
  copyFileSync(SERVER, join(project, "server.mjs"));
  const runtime = await createRuntime({
    app: APP,
    host,
    preset: "local-agent",
    network: { model: true, mcp: true, loopback: true },
    posture: { sandbox: "workspace-write" },
    rules: [{ source: "user" as const, effect: "allow" as const, kinds: ["exec" as const, "external_send" as const] }],
    ...(slots === undefined ? {} : { slots }),
  });
  runtimes.push(runtime);
  const grant = await runtime.workspace.authorize({ path: project });
  return { runtime, rootRef: grant.ref, project };
}

async function connectWire(
  runtime: Runtime,
  rootRef: Awaited<ReturnType<Runtime["workspace"]["authorize"]>>["ref"],
  options: { readonly id: string; readonly log: string },
) {
  writeFileSync(options.log, "");
  const connection = runtime.mcp.add({
    id: options.id,
    transport: "stdio",
    label: options.id,
    protocolMajor: 1,
  });
  const snapshot = await runtime.connectMcp({
    ref: connection.ref,
    transport: {
      kind: "stdio",
      rootRef,
      executable: "node",
      argv: ["server.mjs", "--log", options.log, "--label", options.id],
    },
  });
  const adopted = runtime.adoptMcpTools(connection.ref);
  return { connection, snapshot, adopted };
}

function assertLegalTools(body: string): { name: string; description: string }[] {
  const tools = advertisedFromBody(body);
  expect(tools.length).toBeGreaterThan(0);
  for (const tool of tools) {
    expect(tool.name).toMatch(WIRE_NAME);
    expect(tool.name).not.toContain(":");
    expect(tool.name).not.toContain("/");
  }
  expect(tools.some((one) => one.name === "read")).toBe(true);
  return tools;
}

function dialogue(body: string): { role: string; content: string }[] {
  const parsed = JSON.parse(body) as {
    messages?: readonly { role?: unknown; content?: unknown }[];
  };
  const out: { role: string; content: string }[] = [];
  for (const message of parsed.messages ?? []) {
    if (message.role === "user" || message.role === "assistant") {
      out.push({
        role: message.role,
        content: typeof message.content === "string" ? message.content : "",
      });
    }
  }
  return out;
}

function spoken(body: string): { role: string; content: string }[] {
  return dialogue(body).filter((row) => !row.content.startsWith("[historical "));
}

function historicalFacts(body: string): {
  readonly source: string;
  readonly origin: string;
  readonly fact: Record<string, unknown>;
}[] {
  const out: { source: string; origin: string; fact: Record<string, unknown> }[] = [];
  for (const row of dialogue(body)) {
    const match = /^\[historical (\S+) (\S+)\]\n([\s\S]*)$/.exec(row.content);
    if (match === null || match[1] === undefined || match[2] === undefined || match[3] === undefined) {
      continue;
    }
    out.push({
      source: match[1],
      origin: match[2],
      fact: JSON.parse(match[3]) as Record<string, unknown>,
    });
  }
  return out;
}

function historyToolNames(body: string): string[] {
  const parsed = JSON.parse(body) as {
    messages?: readonly {
      tool_calls?: readonly { function?: { name?: unknown }; name?: unknown }[];
      content?: unknown;
    }[];
  };
  const names: string[] = [];
  for (const message of parsed.messages ?? []) {
    for (const call of message.tool_calls ?? []) {
      if (typeof call.function?.name === "string") {
        names.push(call.function.name);
      } else if (typeof call.name === "string") {
        names.push(call.name);
      }
    }
    if (Array.isArray(message.content)) {
      for (const block of message.content) {
        if (
          typeof block === "object" &&
          block !== null &&
          (block as { type?: unknown }).type === "tool_use" &&
          typeof (block as { name?: unknown }).name === "string"
        ) {
          names.push((block as { name: string }).name);
        }
      }
    }
  }
  return names;
}

describe("MCP 工具名经内置协议往返", () => {
  it("openai 线：声明合法、两台 stdio 各执行一次、账上是规范名、第二轮带历史", async () => {
    const store = temp("mcp-wire-store-");
    const probe = { bodies: [] as string[] };
    const host = scriptedNodeHost(
      store,
      [
        (body) => openaiCall(pickAdvertised(body, "mcp wait on wire"), { text: "alpha" }, "c1"),
        (body) => openaiCall(pickAdvertised(body, "mcp wait on other"), { text: "beta" }, "c2"),
        () => openaiText("done"),
      ],
      probe,
    );
    const { runtime, rootRef, project } = await readyRuntime(host);
    const logWire = join(project, "wire.jsonl");
    const logOther = join(project, "other.jsonl");
    const wireConn = await connectWire(runtime, rootRef, { id: "wire", log: logWire });
    const otherConn = await connectWire(runtime, rootRef, { id: "other", log: logOther });
    expect(wireConn.adopted).toContain("mcp:wire/wait");
    expect(otherConn.adopted).toContain("mcp:other/wait");
    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const session = await runtime.sessions.create();
    const seen: ModelEvent[] = [];
    const started = await runtime.startAgentRun({
      session,
      rootRef,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "use both waits" }],
      },
      agent: { idempotencyKey: "wire-openai-1", mode: "build" },
    });
    started.run.subscribe((event) => {
      seen.push(event);
    });
    expect((await terminal(started.run)).type).toBe("completed");
    expect(probe.bodies.length).toBeGreaterThanOrEqual(3);
    const firstTools = assertLegalTools(probe.bodies[0] ?? "{}");
    expect(firstTools.some((one) => one.description.includes("mcp wait on wire"))).toBe(true);
    expect(firstTools.some((one) => one.description.includes("mcp wait on other"))).toBe(true);
    expect(firstTools.map((one) => one.name)).not.toContain("mcp:wire/wait");
    expect(new Set(firstTools.map((one) => one.name)).size).toBe(firstTools.length);
    const received = JSON.parse(probe.bodies[1]!) as { messages: { role: string; content: unknown; tool_call_id?: string }[] };
    expect(received.messages.filter(message => JSON.stringify(message.content ?? "").includes("wire:wait:alpha")))
      .toMatchObject([{ role: "tool", tool_call_id: "c1" }]);
    const secondHistory = historyToolNames(probe.bodies[1] ?? "{}");
    expect(secondHistory.length).toBeGreaterThan(0);
    expect(secondHistory.every((name) => WIRE_NAME.test(name))).toBe(true);
    expect(secondHistory).not.toContain("mcp:wire/wait");
    await waitFor(logWire, (events) => events.some((one) => one.event === "call"));
    await waitFor(logOther, (events) => events.some((one) => one.event === "call"));
    expect(readLog(logWire).filter((one) => one.event === "call")).toHaveLength(1);
    expect(readLog(logOther).filter((one) => one.event === "call")).toHaveLength(1);
    expect(readLog(logWire).some((one) => one.argument?.text === "alpha")).toBe(true);
    expect(readLog(logOther).some((one) => one.argument?.text === "beta")).toBe(true);
    const calls = seen.filter((one) => one.type === "tool-call");
    expect(calls.map((one) => (one.type === "tool-call" ? one.call.name : ""))).toEqual([
      "mcp:wire/wait",
      "mcp:other/wait",
    ]);
    const results = seen.filter((one) => one.type === "tool-result");
    expect(results.map((one) => (one.type === "tool-result" ? one.name : ""))).toEqual([
      "mcp:wire/wait",
      "mcp:other/wait",
    ]);
    expect(JSON.stringify(results)).toContain("wire:wait:alpha");
    expect(JSON.stringify(results)).toContain("other:wait:beta");
    const ledger = await session.replay(started.run.ref);
    expect(
      ledger
        .filter((one) => one.type === "tool-call")
        .map((one) => (one.type === "tool-call" ? one.call.name : "")),
    ).toEqual(["mcp:wire/wait", "mcp:other/wait"]);
    expect(JSON.stringify(ledger)).not.toContain(pickAdvertised(probe.bodies[0] ?? "{}", "mcp wait on wire"));
  }, 40_000);

  it("anthropic 线：实际声明合法，回名后真服务执行一次", async () => {
    const store = temp("mcp-wire-store-");
    const probe = { bodies: [] as string[] };
    const host = scriptedNodeHost(
      store,
      [
        (body) => anthropicCall(pickAdvertised(body, "mcp wait on wire"), { text: "claude" }, "c1"),
        () => anthropicText("done"),
      ],
      probe,
    );
    const { runtime, rootRef, project } = await readyRuntime(host);
    const log = join(project, "anth.jsonl");
    await connectWire(runtime, rootRef, { id: "wire", log });
    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const seen: ModelEvent[] = [];
    const started = await runtime.startAgentRun({
      session: await runtime.sessions.create(),
      rootRef,
      start: {
        protocol: "anthropic-compatible",
        endpoint: "https://api.anthropic.com/v1/messages",
        model: "m",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "wait" }],
      },
      agent: { idempotencyKey: "wire-anth-1", mode: "build" },
    });
    started.run.subscribe((event) => {
      seen.push(event);
    });
    expect((await terminal(started.run)).type).toBe("completed");
    assertLegalTools(probe.bodies[0] ?? "{}");
    const received = JSON.parse(probe.bodies[1]!) as { system?: unknown; messages: { role: string; content: unknown }[] };
    expect(JSON.stringify(received.system ?? "")).not.toContain("wire:wait:claude");
    const reply = received.messages.filter(message => JSON.stringify(message.content).includes("wire:wait:claude"));
    expect(reply).toMatchObject([{ role: "user", content: expect.arrayContaining([
      expect.objectContaining({ type: "tool_result", tool_use_id: "c1" }),
    ]) }]);
    const history = historyToolNames(probe.bodies[1] ?? "{}");
    expect(history.every((name) => WIRE_NAME.test(name))).toBe(true);
    await waitFor(log, (events) => events.some((one) => one.event === "call" && one.argument?.text === "claude"));
    expect(seen.filter((one) => one.type === "tool-call")).toMatchObject([
      { call: { name: "mcp:wire/wait" } },
    ]);
  }, 40_000);

  it("关 Runtime 再打开：规范历史还在，已完成工具不重放", async () => {
    const store = temp("mcp-wire-store-");
    const project = temp("mcp-wire-proj-");
    copyFileSync(SERVER, join(project, "server.mjs"));
    const log = join(project, "restart.jsonl");
    const firstProbe = { bodies: [] as string[] };
    const firstHost = scriptedNodeHost(
      store,
      [
        (body) => openaiCall(pickAdvertised(body, "mcp wait on wire"), { text: "once" }, "c1"),
        () => openaiText("first-done"),
      ],
      firstProbe,
    );
    const first = await createRuntime({
      app: APP,
      host: firstHost,
      preset: "local-agent",
      network: { model: true, mcp: true, loopback: true },
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user" as const, effect: "allow" as const, kinds: ["exec" as const, "external_send" as const] }],
    });
    runtimes.push(first);
    const grant = await first.workspace.authorize({ path: project });
    await connectWire(first, grant.ref, { id: "wire", log });
    const cred = await first.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const session = await first.sessions.create();
    const started = await first.startAgentRun({
      session,
      rootRef: grant.ref,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "wait once" }],
      },
      agent: { idempotencyKey: "wire-restart-1", mode: "build" },
    });
    expect((await terminal(started.run)).type).toBe("completed");
    await waitFor(log, (events) => events.filter((one) => one.event === "call").length === 1);
    const sessionRef = session.ref;
    const runRef = started.run.ref;
    await first.shutdown();
    runtimes.pop();

    const secondProbe = { bodies: [] as string[] };
    const secondHost = scriptedNodeHost(store, [() => openaiText("continued")], secondProbe);
    const second = await createRuntime({
      app: APP,
      host: secondHost,
      preset: "local-agent",
      network: { model: true, mcp: true, loopback: true },
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user" as const, effect: "allow" as const, kinds: ["exec" as const, "external_send" as const] }],
    });
    runtimes.push(second);
    const reopened = await second.sessions.open(sessionRef);
    expect(reopened).toBeDefined();
    const ledger = await reopened!.replay(runRef);
    expect(
      ledger
        .filter((one) => one.type === "tool-call")
        .map((one) => (one.type === "tool-call" ? one.call.name : "")),
    ).toEqual(["mcp:wire/wait"]);
    const root = await second.workspace.authorize({ path: project });
    const log2 = join(project, "restart-2.jsonl");
    await connectWire(second, root.ref, { id: "wire", log: log2 });
    const againCred = await second.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const continued = await second.startAgentRun({
      session: reopened!,
      rootRef: root.ref,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: againCred.ref,
        messages: [{ role: "user", text: "just talk" }],
      },
      agent: { idempotencyKey: "wire-restart-2", mode: "build" },
      history: "session",
    });
    expect((await terminal(continued.run)).type).toBe("completed");
    expect(secondProbe.bodies).toHaveLength(1);
    const continuedBody = secondProbe.bodies[0] ?? "{}";
    expect(spoken(continuedBody)).toEqual([
      { role: "user", content: "wait once" },
      { role: "assistant", content: "first-done" },
      { role: "user", content: "just talk" },
    ]);
    const facts = historicalFacts(continuedBody);
    expect(facts.map((one) => one.source)).toEqual(["context-data", "tool-result", "runtime"]);
    expect(facts.every((one) => one.origin.startsWith("run:"))).toBe(true);
    expect(facts.map((one) => one.fact)).toEqual([
      { kind: "tool-call", name: "mcp:wire/wait", callId: "c1", input: { text: "once" } },
      { kind: "tool-result", name: "mcp:wire/wait", callId: "c1", text: "wire:wait:once" },
      { kind: "run-terminal", state: "completed" },
    ]);
    expect(dialogue(continuedBody).map((row) =>
      row.content.startsWith("[historical ") ? "fact" : `${row.role}:${row.content}`,
    )).toEqual([
      "user:wait once",
      "fact",
      "fact",
      "assistant:first-done",
      "fact",
      "user:just talk",
    ]);
    expect(historyToolNames(continuedBody)).toEqual([]);
    expect(readLog(log).filter((one) => one.event === "call")).toHaveLength(1);
    expect(readLog(log2).filter((one) => one.event === "call")).toHaveLength(0);
  }, 40_000);

  it("没摆出来的线上名：每一条只回一条失败的工具结果（AGENT_TOOL_NOT_ALLOWED），下一轮照常收工，目标服务始终零调用（113-7 HP-03）", async () => {
    const store = temp("mcp-wire-store-");
    const probe = { bodies: [] as string[] };
    const host = scriptedNodeHost(
      store,
      [() => openaiCall("not_advertised_tool", { text: "nope" }, "c1"), () => openaiCall("not_advertised_tool", { text: "nope" }, "c2"), () => openaiText("gave up on it")],
      probe,
    );
    const { runtime, rootRef, project } = await readyRuntime(host);
    const log = join(project, "unknown.jsonl");
    await connectWire(runtime, rootRef, { id: "wire", log });
    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const seen: ModelEvent[] = [];
    const session = await runtime.sessions.create();
    const started = await runtime.startAgentRun({
      session,
      rootRef,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "bad name" }],
      },
      agent: { idempotencyKey: "wire-unknown-1", mode: "build" },
    });
    started.run.subscribe((event) => {
      seen.push(event);
    });
    const ended = await terminal(started.run);
    expect(ended.type).toBe("completed");
    const refused = seen.filter((one): one is Extract<ModelEvent, { type: "tool-result" }> => one.type === "tool-result");
    expect(refused.map((one) => [one.callId, one.outcome, one.errorCode])).toEqual([
      ["c1", "failed", "AGENT_TOOL_NOT_ALLOWED"],
      ["c2", "failed", "AGENT_TOOL_NOT_ALLOWED"],
    ]);
    expect(readLog(log).some((one) => one.event === "call")).toBe(false);
    const sessionRef = session.ref;
    const runRef = started.run.ref;
    await runtime.shutdown();
    runtimes.pop();

    const second = await createRuntime({
      app: APP,
      host: createNodeHost({ storageRoot: store }),
      preset: "local-agent",
      network: { model: true, mcp: true, loopback: true },
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user" as const, effect: "allow" as const, kinds: ["exec" as const, "external_send" as const] }],
    });
    runtimes.push(second);
    const reopened = await second.sessions.open(sessionRef);
    expect(reopened).toBeDefined();
    const ledger = await reopened!.replay(runRef);
    expect(ledger.filter(one => one.type === "model-response-repair")).toEqual([]);
    expect(ledger.filter((one) => one.type === "tool-result").map((one) => one.type === "tool-result" ? one.errorCode : undefined))
      .toEqual(["AGENT_TOOL_NOT_ALLOWED", "AGENT_TOOL_NOT_ALLOWED"]);
    expect(ledger.at(-1)?.type).toBe("completed");
  }, 40_000);

  it("同名自定义适配器保持自己的格式", async () => {
    const store = temp("mcp-wire-store-");
    const seen: { names?: string[] } = {};
    const custom: ProtocolAdapter = {
      protocol: "openai-compatible",
      authScheme: "bearer",
      supports: ["temperature", "maxOutputTokens", "toolChoice", "parallelToolCalls"],
      supportsPromptCache: false,
      extraHeaders: () => ({}),
      buildBody: (input) => {
        seen.names = (input.tools ?? []).map((tool) => tool.name);
        return new TextEncoder().encode(JSON.stringify({ model: input.model, tools: seen.names }));
      },
      createParser: (emit) => ({
        push: () => undefined,
        finish: () => {
          emit({ type: "text-delta", text: "custom-ok" });
          emit({ type: "completed", stopReason: "end" });
        },
        fail: (error) => emit({ type: "failed", error }),
      }),
    };
    const host = createNodeHost({ storageRoot: store });
    const { runtime, rootRef, project } = await readyRuntime(
      {
        ...host,
        async prepareModelNetwork(input) {
          if (input.channel === "mcp") {
            return host.prepareModelNetwork(input);
          }
          return { id: "custom-1" };
        },
        async executeModelNetwork(input) {
          if (input.handle.id === "custom-1") {
            return "completed";
          }
          return host.executeModelNetwork(input);
        },
        async cancelModelNetwork(handle) {
          if (handle.id === "custom-1") {
            return;
          }
          return host.cancelModelNetwork(handle);
        },
      },
      { "model-protocol": { implementation: "custom", version: "1", impl: [custom] } },
    );
    const log = join(project, "custom.jsonl");
    await connectWire(runtime, rootRef, { id: "wire", log });
    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const started = await runtime.startAgentRun({
      session: await runtime.sessions.create(),
      rootRef,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "custom" }],
      },
      agent: { idempotencyKey: "wire-custom-1", mode: "build" },
    });
    expect((await terminal(started.run)).type).toBe("completed");
    expect(seen.names).toContain("mcp:wire/wait");
    expect(readLog(log).some((one) => one.event === "call")).toBe(false);
  }, 40_000);
});
