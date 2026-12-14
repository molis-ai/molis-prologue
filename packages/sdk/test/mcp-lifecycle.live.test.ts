import { createServer, type Server } from "node:http";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { fixtureIsAlive } from "./support/process-lifetime.js";
import { createNodeHost } from "../src/node.js";
import {
  createRuntime,
  type ModelEvent,
  type PrologueError,
  type PrologueHost,
  type Runtime,
} from "../src/index.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const SERVER = join(HERE, "fixtures", "mcp-lifecycle-server.mjs");
const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

const dirs: string[] = [];
const runtimes: Runtime[] = [];
const httpServers: Server[] = [];

afterEach(async () => {
  while (runtimes.length > 0) {
    const runtime = runtimes.pop();
    await runtime?.shutdown().catch(() => undefined);
  }
  while (httpServers.length > 0) {
    const server = httpServers.pop();
    await new Promise<void>((resolve) => {
      server?.close(() => resolve());
    });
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
  readonly pid?: number;
  readonly instance?: string;
  readonly id?: number;
  readonly name?: string;
  readonly requestId?: number;
  readonly initialized?: boolean;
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

async function waitUntilDead(pid: number, log: string, ms = 5_000): Promise<void> {
  const started = Date.now();
  for (;;) {
    if (!fixtureIsAlive(pid, log)) return;
    if (Date.now() - started > ms) {
      throw new Error(`pid ${pid} is still alive`);
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

const failure = (go: () => Promise<unknown>): Promise<PrologueError> =>
  go().then(
    () => {
      throw new Error("expected a failure");
    },
    (error: unknown) => error as PrologueError,
  );

async function readyRuntime(host?: PrologueHost): Promise<{
  readonly runtime: Runtime;
  readonly rootRef: Awaited<ReturnType<Runtime["workspace"]["authorize"]>>["ref"];
  readonly project: string;
}> {
  const project = temp("mcp-life-proj-");
  copyFileSync(SERVER, join(project, "server.mjs"));
  const store = temp("mcp-life-store-");
  const runtime = await createRuntime({
    app: APP,
    host: host ?? createNodeHost({ storageRoot: store }),
    preset: "local-agent",
    network: { model: true, mcp: true, loopback: true },
    posture: { sandbox: "workspace-write" },
    rules: [
      { source: "user" as const, effect: "allow" as const, kinds: ["exec" as const, "external_send" as const] },
    ],
  });
  runtimes.push(runtime);
  const grant = await runtime.workspace.authorize({ path: project });
  return { runtime, rootRef: grant.ref, project };
}

async function connectStdio(
  runtime: Runtime,
  rootRef: Awaited<ReturnType<Runtime["workspace"]["authorize"]>>["ref"],
  options: {
    readonly id: string;
    readonly log: string;
    readonly extra?: readonly string[];
    readonly requestTimeoutMs?: number;
  },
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
      argv: ["server.mjs", "--log", options.log, ...(options.extra ?? [])],
      ...(options.requestTimeoutMs === undefined
        ? {}
        : { requestTimeoutMs: options.requestTimeoutMs }),
    },
  });
  return { connection, snapshot };
}

function hostWithInteractiveGates(
  storageRoot: string,
  gates: {
    afterOpen?: (opened: { readonly sessionId: string }) => Promise<void>;
    beforeClose?: () => Promise<void>;
    beforeWrite?: (input: { readonly sessionId: string; readonly text: string }) => Promise<void>;
  },
): { readonly host: PrologueHost; readonly node: PrologueHost } {
  const node = createNodeHost({ storageRoot });
  return {
    node,
    host: {
      ...node,
      async openInteractive(request) {
        const opened = await node.openInteractive(request);
        await gates.afterOpen?.(opened);
        return opened;
      },
      async writeInteractive(input) {
        await gates.beforeWrite?.(input);
        return node.writeInteractive(input);
      },
      async closeInteractive(sessionId) {
        await gates.beforeClose?.();
        return node.closeInteractive(sessionId);
      },
    },
  };
}

/** Track both outcomes from the start, including rejection before the gate opens. */
function trackPending(promise: Promise<unknown>): () => boolean {
  let pending = true;
  const settled = () => { pending = false; };
  void promise.then(settled, settled);
  return () => pending;
}

const calls = (name: string, args: unknown, id = "c1") => [
  `data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"${id}","function":{"name":"${name}","arguments":${JSON.stringify(
    JSON.stringify(args),
  )}}}]}}]}\n`,
  "data: [DONE]\n",
];

const says = (text: string) => [
  `data: {"choices":[{"index":0,"delta":{"content":${JSON.stringify(text)}}}]}\n`,
  "data: [DONE]\n",
];

function advertisedToolName(body: string, descriptionNeedle: string): string {
  const parsed = JSON.parse(body) as {
    tools?: readonly {
      name?: unknown;
      description?: unknown;
      function?: { name?: unknown; description?: unknown };
    }[];
  };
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
    if (name.length > 0 && description.includes(descriptionNeedle)) {
      return name;
    }
  }
  throw new Error(`no advertised tool described as ${descriptionNeedle}`);
}

type ScriptFrames = readonly string[] | ((body: string) => readonly string[]);

function scriptedNodeHost(
  storageRoot: string,
  scripts: Readonly<Record<string, readonly ScriptFrames[]>>,
): PrologueHost {
  const node = createNodeHost({ storageRoot });
  let next = 1;
  const handleKey = new Map<string, string>();
  const handleBody = new Map<string, string>();
  const turnOf = new Map<string, number>();
  return {
    ...node,
    async prepareModelNetwork(input) {
      if (input.channel === "mcp") {
        return node.prepareModelNetwork(input);
      }
      const body = new TextDecoder().decode(input.body);
      const id = `scripted-${next}`;
      next += 1;
      handleBody.set(id, body);
      for (const key of Object.keys(scripts)) {
        if (body.includes(key)) {
          handleKey.set(id, key);
          break;
        }
      }
      return { id };
    },
    async executeModelNetwork(input) {
      const key = handleKey.get(input.handle.id);
      if (key === undefined) {
        return node.executeModelNetwork(input);
      }
      const turn = turnOf.get(key) ?? 0;
      turnOf.set(key, turn + 1);
      const body = handleBody.get(input.handle.id) ?? "";
      const scripted = scripts[key]?.[turn];
      const frames = typeof scripted === "function" ? scripted(body) : (scripted ?? []);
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

describe("MCP 连接与请求生命周期", () => {
  it("断开后旧 invoker 外发为零，进程被收回", async () => {
    const { runtime, rootRef, project } = await readyRuntime();
    const log = join(project, "a.jsonl");
    const { connection, snapshot } = await connectStdio(runtime, rootRef, { id: "life", log });
    runtime.adoptMcpTools(connection.ref);
    const invoker = runtime.createToolInvoker();
    const events = await waitFor(log, (held) => held.some((one) => one.event === "start"));
    const pid = events[0]?.pid;
    expect(pid).toBeTypeOf("number");
    expect(fixtureIsAlive(pid as number, log)).toBe(true);
    await runtime.disconnectMcp(connection.ref);
    expect(runtime.mcp.list().find((one) => one.id === "life")?.health).toBe("disconnected");
    await waitUntilDead(pid as number, log);

    const failed = await failure(async () =>
      invoker.invoke({
        request: { name: "mcp:life/echo", args: { text: "after-disconnect" } },
        run: runtime.createSystemToolRunner(rootRef),
        recheck: () => true,
        now: await runtime.readClock(),
      }),
    );
    expect(failed.code).toBe("MCP_NOT_CONNECTED");
    expect(readLog(log).some((one) => one.event === "call")).toBe(false);
    expect(snapshot.tools.map((one) => one.name)).toContain("echo");
  }, 40_000);

  it("停用和删除同样封新外发并收回进程", async () => {
    const { runtime, rootRef, project } = await readyRuntime();
    const logA = join(project, "disable.jsonl");
    const logB = join(project, "remove.jsonl");
    const a = await connectStdio(runtime, rootRef, { id: "alpha", log: logA });
    const b = await connectStdio(runtime, rootRef, { id: "beta", log: logB });
    runtime.adoptMcpTools(a.connection.ref);
    runtime.adoptMcpTools(b.connection.ref);
    const startedA = await waitFor(logA, (held) => held.some((one) => one.event === "start"));
    const startedB = await waitFor(logB, (held) => held.some((one) => one.event === "start"));
    expect(fixtureIsAlive(startedA[0]!.pid as number, logA)).toBe(true);
    expect(fixtureIsAlive(startedB[0]!.pid as number, logB)).toBe(true);
    runtime.mcp.setEnabled(a.connection.ref, false);
    runtime.mcp.remove(b.connection.ref);
    await waitUntilDead(startedA[0]!.pid as number, logA);
    await waitUntilDead(startedB[0]!.pid as number, logB);

    const invoker = runtime.createToolInvoker();
    expect(
      (
        await failure(async () =>
          invoker.invoke({
            request: { name: "mcp:alpha/echo", args: { text: "no" } },
            run: runtime.createSystemToolRunner(rootRef),
            recheck: () => true,
            now: await runtime.readClock(),
          }),
        )
      ).code,
    ).toBe("MCP_NOT_CONNECTED");
    expect(
      (
        await failure(async () =>
          invoker.invoke({
            request: { name: "mcp:beta/echo", args: { text: "no" } },
            run: runtime.createSystemToolRunner(rootRef),
            recheck: () => true,
            now: await runtime.readClock(),
          }),
        )
      ).code,
    ).toBe("MCP_NOT_CONNECTED");
  }, 40_000);

  it("两个连接互不牵连", async () => {
    const { runtime, rootRef, project } = await readyRuntime();
    const logA = join(project, "one.jsonl");
    const logB = join(project, "two.jsonl");
    const a = await connectStdio(runtime, rootRef, { id: "one", log: logA });
    const b = await connectStdio(runtime, rootRef, { id: "two", log: logB });
    runtime.adoptMcpTools(a.connection.ref);
    runtime.adoptMcpTools(b.connection.ref);
    const invoker = runtime.createToolInvoker();
    await runtime.disconnectMcp(a.connection.ref);
    const text = await invoker.invoke({
      request: { name: "mcp:two/echo", args: { text: "still-here" } },
      run: runtime.createSystemToolRunner(rootRef),
      recheck: () => true,
      now: await runtime.readClock(),
    });
    expect(JSON.stringify(text)).toContain("echo:still-here");
    expect(readLog(logA).some((one) => one.event === "call")).toBe(false);
  }, 40_000);

  it("迟到握手不能把已撤销的连接改回 connected，进程被收回", async () => {
    const { runtime, rootRef, project } = await readyRuntime();
    const log = join(project, "late.jsonl");
    writeFileSync(log, "");
    const connection = runtime.mcp.add({
      id: "late",
      transport: "stdio",
      label: "late",
      protocolMajor: 1,
    });
    const connecting = runtime.connectMcp({
      ref: connection.ref,
      transport: {
        kind: "stdio",
        rootRef,
        executable: "node",
        argv: ["server.mjs", "--log", log, "--delay-init", "400"],
      },
    });
    const started = await waitFor(log, (held) => held.some((one) => one.event === "start"));
    runtime.mcp.disconnect(connection.ref);
    const failed = await failure(() => connecting);
    expect(["MCP_NOT_CONNECTED", "CANCELLED"]).toContain(failed.code);
    expect(runtime.mcp.list().find((one) => one.id === "late")?.health).not.toBe("connected");
    await waitUntilDead(started[0]!.pid as number, log);
  }, 40_000);

  it("connectMcp 的 signal 取消握手并收回进程", async () => {
    const { runtime, rootRef, project } = await readyRuntime();
    const log = join(project, "sig.jsonl");
    writeFileSync(log, "");
    const connection = runtime.mcp.add({
      id: "sig",
      transport: "stdio",
      label: "sig",
      protocolMajor: 1,
    });
    const abort = new AbortController();
    const connecting = runtime.connectMcp({
      ref: connection.ref,
      transport: {
        kind: "stdio",
        rootRef,
        executable: "node",
        argv: ["server.mjs", "--log", log, "--delay-init", "400"],
      },
      signal: abort.signal,
    });
    const started = await waitFor(log, (held) => held.some((one) => one.event === "start"));
    abort.abort();
    const failed = await failure(() => connecting);
    expect(failed.code).toBe("CANCELLED");
    await waitUntilDead(started[0]!.pid as number, log);
  }, 40_000);

  it("shutdown 收回已连接和握手在途的进程", async () => {
    const store = temp("mcp-life-store-");
    const project = temp("mcp-life-proj-");
    copyFileSync(SERVER, join(project, "server.mjs"));
    const runtime = await createRuntime({
      app: APP,
      host: createNodeHost({ storageRoot: store }),
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
    });
    const grant = await runtime.workspace.authorize({ path: project });
    const liveLog = join(project, "live.jsonl");
    const pendingLog = join(project, "pending.jsonl");
    const live = await connectStdio(runtime, grant.ref, { id: "live", log: liveLog });
    writeFileSync(pendingLog, "");
    const pending = runtime.mcp.add({
      id: "pending",
      transport: "stdio",
      label: "pending",
      protocolMajor: 1,
    });
    const connecting = runtime.connectMcp({
      ref: pending.ref,
      transport: {
        kind: "stdio",
        rootRef: grant.ref,
        executable: "node",
        argv: ["server.mjs", "--log", pendingLog, "--delay-init", "500"],
      },
    });
    const ignored = connecting.catch(() => undefined);
    const livePid = (await waitFor(liveLog, (held) => held.some((one) => one.event === "start")))[0]!
      .pid as number;
    const pendingPid = (
      await waitFor(pendingLog, (held) => held.some((one) => one.event === "start"))
    )[0]!.pid as number;
    await runtime.shutdown();
    await waitUntilDead(livePid, liveLog);
    await waitUntilDead(pendingPid, pendingLog);
    await ignored;
    expect(live.connection.id).toBe("live");
  }, 40_000);

  it("跨重连保持旧 invoker，对方改了形状也照常透传，由对方判参数", async () => {
    const { runtime, rootRef, project } = await readyRuntime();
    const log1 = join(project, "v1.jsonl");
    const log2 = join(project, "v2.jsonl");
    const first = await connectStdio(runtime, rootRef, { id: "shape", log: log1 });
    runtime.adoptMcpTools(first.connection.ref);
    const oldInvoker = runtime.createToolInvoker();
    await runtime.disconnectMcp(first.connection.ref);

    writeFileSync(log2, "");
    await runtime.connectMcp({
      ref: first.connection.ref,
      transport: {
        kind: "stdio",
        rootRef,
        executable: "node",
        argv: ["server.mjs", "--log", log2, "--shape", "v2"],
      },
    });
    const observed = await oldInvoker.invoke({
      request: { name: "mcp:shape/echo", args: { text: "old-shape" } },
      run: runtime.createSystemToolRunner(rootRef),
      recheck: () => true,
      now: await runtime.readClock(),
    });
    expect(observed.text).toContain("echo:");
    expect(readLog(log2).some((one) => one.event === "call")).toBe(true);
  }, 40_000);

  it("握手先发 initialized，再 list", async () => {
    const { runtime, rootRef, project } = await readyRuntime();
    const log = join(project, "init.jsonl");
    await connectStdio(runtime, rootRef, { id: "init", log });
    const events = await waitFor(
      log,
      (held) => held.some((one) => one.event === "initialized") && held.some((one) => one.event === "list"),
    );
    const initializedAt = events.findIndex((one) => one.event === "initialized");
    const listAt = events.findIndex((one) => one.event === "list");
    expect(initializedAt).toBeGreaterThanOrEqual(0);
    expect(listAt).toBeGreaterThan(initializedAt);
    expect(events[listAt]?.initialized).toBe(true);
  }, 40_000);

  it("Run 取消按请求 id 到达 stdio，不接迟到成功，Effect 保持未知", async () => {
    const store = temp("mcp-life-store-");
    const host = scriptedNodeHost(store, {
      "run-cancel": [
        (body) => calls(advertisedToolName(body, "Wait, then echo"), { text: "run-a" }),
        says("should-not-need-this"),
      ],
    });
    const { runtime, rootRef, project } = await readyRuntime(host);
    const log = join(project, "run.jsonl");
    const { connection, snapshot } = await connectStdio(runtime, rootRef, {
      id: "life",
      log,
      extra: ["--slow-ms", "1200"],
    });
    const spec = snapshot.tools.find((one) => one.name === "slow");
    expect(spec).toBeDefined();
    runtime.tools.register({
      name: "mcp:life/slow",
      description: spec!.description,
      parameters: spec!.inputShape,
      effectKind: "external_send",
      timeoutMs: 8_000,
    });
    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const seen: ModelEvent[] = [];
    const { run, control } = await runtime.startAgentRun({
      session: await runtime.sessions.create(),
      rootRef,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "run-cancel" }],
      },
      agent: { idempotencyKey: "run-cancel-1", mode: "build" },
    });
    run.subscribe((event) => {
      seen.push(event);
    });
    await waitFor(log, (held) => held.some((one) => one.event === "call" && one.name === "slow"));
    await run.cancel();
    const terminal = await new Promise<ModelEvent>((resolve) => {
      if (run.state === "cancelled" || run.state === "failed" || run.state === "completed") {
        resolve(seen.find((one) => one.type === run.state) ?? { type: run.state } as ModelEvent);
        return;
      }
      run.subscribe((event) => {
        if (event.type === "cancelled" || event.type === "failed" || event.type === "completed") {
          resolve(event);
        }
      });
    });
    expect(terminal.type).toBe("failed");
    expect((terminal as Extract<ModelEvent, { type: "failed" }>).error.code).toBe(
      "EFFECT_RECONCILE_REQUIRED",
    );
    expect(run.state).toBe("failed");
    expect(control.state).toBe("reconcile-required");
    expect(control.canRetry).toBe(false);
    const cancelled = await waitFor(log, (held) => held.some((one) => one.event === "cancelled"));
    const call = cancelled.find((one) => one.event === "call" && one.name === "slow");
    const notice = cancelled.find((one) => one.event === "cancelled");
    expect(notice?.requestId).toBe(call?.id);
    const results = seen.filter((one) => one.type === "tool-result");
    expect(JSON.stringify(results)).not.toContain("slow:run-a");
    const recovery = await runtime.effects.readRecovery();
    const unknown = recovery.effects.filter((one) => one.state === "reconcile-required");
    expect(unknown.length).toBeGreaterThan(0);
    expect(unknown[0]?.proposal.kind).toBe("external_send");
  }, 40_000);

  it("同一连接上取消一个请求不取消另一个", async () => {
    const { runtime, rootRef, project } = await readyRuntime();
    const log = join(project, "pair.jsonl");
    const { snapshot } = await connectStdio(runtime, rootRef, {
      id: "pair",
      log,
      extra: ["--slow-ms", "700"],
    });
    const slow = snapshot.tools.find((one) => one.name === "slow")!;
    runtime.tools.register({
      name: "mcp:pair/slow",
      description: slow.description,
      parameters: slow.inputShape,
      effectKind: "external_send",
      timeoutMs: 8_000,
    });
    const invoker = runtime.createToolInvoker();
    const inner = runtime.createSystemToolRunner(rootRef);
    const extra = new AbortController();
    const cancelOne: typeof inner = async (input) =>
      inner({
        ...input,
        abort: {
          requested: () => extra.signal.aborted || input.abort?.requested() === true,
          subscribe(listener) {
            const stop = input.abort?.subscribe(listener);
            const onAbort = (): void => {
              void listener();
            };
            extra.signal.addEventListener("abort", onAbort);
            return () => {
              stop?.();
              extra.signal.removeEventListener("abort", onAbort);
            };
          },
        },
      });
    const first = invoker.invoke({
      request: { name: "mcp:pair/slow", args: { text: "first" } },
      run: cancelOne,
      recheck: () => true,
      now: await runtime.readClock(),
    });
    const second = invoker.invoke({
      request: { name: "mcp:pair/slow", args: { text: "second" } },
      run: inner,
      recheck: () => true,
      now: await runtime.readClock(),
    });
    await waitFor(
      log,
      (held) => held.filter((one) => one.event === "call" && one.name === "slow").length >= 2,
    );
    extra.abort();
    const cancelled = await failure(() => first);
    expect(["EFFECT_RECONCILE_REQUIRED", "CANCELLED"]).toContain(cancelled.code);
    const kept = await second;
    expect(JSON.stringify(kept)).toContain("slow:second");
    const events = await waitFor(log, (held) => held.some((one) => one.event === "cancelled"));
    const callsSeen = events.filter((one) => one.event === "call" && one.name === "slow");
    const notice = events.find((one) => one.event === "cancelled");
    expect(callsSeen).toHaveLength(2);
    expect(callsSeen.map((one) => one.id)).toContain(notice?.requestId);
    expect(events.filter((one) => one.event === "call-done").length).toBeGreaterThanOrEqual(1);
  }, 40_000);

  it("工具期限到达实际请求；已派出的未知不被写成确定失败，连接仍可再用", async () => {
    const { runtime, rootRef, project } = await readyRuntime();
    const log = join(project, "timeout.jsonl");
    const { snapshot } = await connectStdio(runtime, rootRef, {
      id: "time",
      log,
      extra: ["--slow-ms", "800", "--ignore-cancel"],
    });
    const slow = snapshot.tools.find((one) => one.name === "slow")!;
    const echo = snapshot.tools.find((one) => one.name === "echo")!;
    runtime.tools.register({
      name: "mcp:time/slow",
      description: slow.description,
      parameters: slow.inputShape,
      effectKind: "external_send",
      timeoutMs: 50,
    });
    runtime.tools.register({
      name: "mcp:time/echo",
      description: echo.description,
      parameters: echo.inputShape,
      effectKind: "external_send",
      timeoutMs: 8_000,
    });
    const invoker = runtime.createToolInvoker();
    const runner = runtime.createSystemToolRunner(rootRef);
    const invoked = invoker.invoke({
      request: { name: "mcp:time/slow", args: { text: "deadline" } },
      run: runner,
      recheck: () => true,
      now: await runtime.readClock(),
    });
    const failed = failure(() => invoked);
    await waitFor(log, (held) => held.some((one) => one.event === "call" && one.name === "slow"));
    const err = await failed;
    expect(err.code).toBe("EFFECT_RECONCILE_REQUIRED");
    expect(err.safeMessage).toContain("50ms");
    await waitFor(log, (held) => held.some((one) => one.event === "call-done"));
    const recovery = await runtime.effects.readRecovery();
    const unknown = recovery.effects.filter((one) => one.state === "reconcile-required");
    expect(unknown).toHaveLength(1);
    expect(unknown[0]?.state).toBe("reconcile-required");
    expect(unknown[0]?.proposal.kind).toBe("external_send");
    const later = await invoker.invoke({
      request: { name: "mcp:time/echo", args: { text: "still-ok" } },
      run: runner,
      recheck: () => true,
      now: await runtime.readClock(),
    });
    expect(JSON.stringify(later)).toContain("echo:still-ok");
  }, 40_000);

  it("HTTP 取消走已有 Host cancel，不接迟到结果", async () => {
    const seen: { cancelled: boolean } = { cancelled: false };
    const server = createServer((request, response) => {
      let body = "";
      request.on("data", (chunk) => {
        body += chunk;
      });
      request.on("close", () => {
        if (!response.writableEnded) {
          seen.cancelled = true;
        }
      });
      request.on("end", () => {
        let held: { id?: number; method?: string; params?: { name?: string } } = {};
        try {
          held = JSON.parse(body.trim()) as typeof held;
        } catch {
          held = {};
        }
        const say = (value: unknown, delay = 0): void => {
          const write = (): void => {
            if (response.writableEnded) {
              return;
            }
            response.writeHead(200, { "content-type": "application/json" });
            response.end(`${JSON.stringify(value)}\n`);
          };
          if (delay > 0) {
            setTimeout(write, delay);
          } else {
            write();
          }
        };
        if (typeof held.method === "string" && held.method.startsWith("notifications/")) {
          response.writeHead(202);
          response.end();
          return;
        }
        if (held.method === "initialize") {
          say({
            jsonrpc: "2.0",
            id: held.id,
            result: {
              protocolVersion: "2025-11-25",
              serverInfo: { name: "http-life", version: "1" },
              capabilities: { tools: {} },
            },
          });
          return;
        }
        if (held.method === "tools/list") {
          say({
            jsonrpc: "2.0",
            id: held.id,
            result: {
              tools: [
                {
                  name: "slow",
                  description: "slow",
                  inputSchema: {
                    type: "object",
                    properties: { text: { type: "string" } },
                    required: ["text"],
                  },
                },
              ],
            },
          });
          return;
        }
        say(
          {
            jsonrpc: "2.0",
            id: held.id,
            result: { content: [{ type: "text", text: "too-late" }] },
          },
          800,
        );
      });
    });
    httpServers.push(server);
    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", () => resolve());
    });
    const port = (server.address() as { port: number }).port;
    const { runtime, rootRef } = await readyRuntime();
    const connection = runtime.mcp.add({
      id: "http-life",
      transport: "http",
      label: "http-life",
      protocolMajor: 1,
    });
    const snapshot = await runtime.connectMcp({
      ref: connection.ref,
      transport: { kind: "http", endpoint: `http://127.0.0.1:${port}/mcp` },
    });
    const spec = snapshot.tools.find((one) => one.name === "slow")!;
    runtime.tools.register({
      name: "mcp:http-life/slow",
      description: spec.description,
      parameters: spec.inputShape,
      effectKind: "external_send",
      timeoutMs: 60,
    });
    const failed = await failure(async () =>
      runtime.createToolInvoker().invoke({
        request: { name: "mcp:http-life/slow", args: { text: "n" } },
        run: runtime.createSystemToolRunner(rootRef),
        recheck: () => true,
        now: await runtime.readClock(),
      }),
    );
    expect(failed.code).toBe("EFFECT_RECONCILE_REQUIRED");
    const recovery = await runtime.effects.readRecovery();
    expect(recovery.effects.some((one) => one.state === "reconcile-required")).toBe(true);
    expect(JSON.stringify(failed)).not.toContain("too-late");
    expect(seen.cancelled).toBe(true);
  }, 40_000);

  it("同一 id 重连等旧进程收回，旧关闭不能撤销新连接", async () => {
    const store = temp("mcp-life-store-");
    let releaseClose!: () => void;
    const closeHeld = new Promise<void>((resolve) => {
      releaseClose = resolve;
    });
    let enteredClose!: () => void;
    const sawClose = new Promise<void>((resolve) => {
      enteredClose = resolve;
    });
    let gateClose = false;
    const { host } = hostWithInteractiveGates(store, {
      beforeClose: async () => {
        if (!gateClose) {
          return;
        }
        gateClose = false;
        enteredClose();
        await closeHeld;
      },
    });
    const { runtime, rootRef, project } = await readyRuntime(host);
    const log1 = join(project, "old.jsonl");
    const log2 = join(project, "new.jsonl");
    const first = await connectStdio(runtime, rootRef, { id: "again", log: log1 });
    const started = await waitFor(log1, (held) => held.some((one) => one.event === "start"));
    const pid1 = started[0]!.pid as number;

    writeFileSync(log2, "");
    gateClose = true;
    const reconnecting = runtime.connectMcp({
      ref: first.connection.ref,
      transport: {
        kind: "stdio",
        rootRef,
        executable: "node",
        argv: ["server.mjs", "--log", log2],
      },
    });
    const reconnectPending = trackPending(reconnecting);
    try {
      await Promise.race([sawClose, reconnecting]);
      const heldUntil = Date.now() + 150;
      while (Date.now() < heldUntil) {
        expect(reconnectPending()).toBe(true);
        expect(readLog(log2).some((one) => one.event === "start")).toBe(false);
        expect(runtime.mcp.list().find((one) => one.id === "again")?.health).not.toBe("connected");
        expect(fixtureIsAlive(pid1, log1)).toBe(true);
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
    } finally {
      gateClose = false;
      releaseClose();
    }
    const snapshot = await reconnecting;
    expect(reconnectPending()).toBe(false);
    expect(runtime.mcp.list().find((one) => one.id === "again")?.health).toBe("connected");
    const started2 = await waitFor(log2, (held) => held.some((one) => one.event === "start"));
    const pid2 = started2[0]!.pid as number;
    expect(started[0]!.instance).toBeTypeOf("string");
    expect(started2[0]!.instance).toBeTypeOf("string");
    expect(started2[0]!.instance).not.toBe(started[0]!.instance);
    if (process.platform !== "linux") expect(pid2).not.toBe(pid1);
    expect(fixtureIsAlive(pid2, log2)).toBe(true);
    await waitUntilDead(pid1, log1);
    runtime.adoptMcpTools(first.connection.ref);
    const later = await runtime.createToolInvoker().invoke({
      request: { name: "mcp:again/echo", args: { text: "after-reconnect" } },
      run: runtime.createSystemToolRunner(rootRef),
      recheck: () => true,
      now: await runtime.readClock(),
    });
    expect(snapshot.tools.map((one) => one.name)).toContain("echo");
    expect(JSON.stringify(later)).toContain("echo:after-reconnect");
    expect(runtime.mcp.list().find((one) => one.id === "again")?.health).toBe("connected");
  }, 40_000);

  it("shutdown 等待尚未返回的 Host open，进程在关机完成前收回", async () => {
    const store = temp("mcp-life-store-");
    const project = temp("mcp-life-proj-");
    copyFileSync(SERVER, join(project, "server.mjs"));
    let releaseOpen!: () => void;
    const openHeld = new Promise<void>((resolve) => {
      releaseOpen = resolve;
    });
    let openedSession!: (sessionId: string) => void;
    const sawOpen = new Promise<string>((resolve) => {
      openedSession = resolve;
    });
    const { host, node } = hostWithInteractiveGates(store, {
      afterOpen: async (opened) => {
        openedSession(opened.sessionId);
        await openHeld;
      },
    });
    const runtime = await createRuntime({
      app: APP,
      host,
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
    });
    runtimes.push(runtime);
    const grant = await runtime.workspace.authorize({ path: project });
    const log = join(project, "open-wait.jsonl");
    writeFileSync(log, "");
    const connection = runtime.mcp.add({
      id: "open-wait",
      transport: "stdio",
      label: "open-wait",
      protocolMajor: 1,
    });
    const connecting = runtime.connectMcp({
      ref: connection.ref,
      transport: {
        kind: "stdio",
        rootRef: grant.ref,
        executable: "node",
        argv: ["server.mjs", "--log", log],
      },
    });
    const ignored = connecting.catch(() => undefined);
    const sessionId = await sawOpen;
    let pid: number;
    let shutting: ReturnType<Runtime["shutdown"]>;
    try {
      pid = (await waitFor(log, (held) => held.some((one) => one.event === "start")))[0]!
        .pid as number;
      shutting = runtime.shutdown();
      const shutdownPending = trackPending(shutting);
      const heldUntil = Date.now() + 150;
      while (Date.now() < heldUntil) {
        expect(shutdownPending()).toBe(true);
        const slice = await node.readInteractive({ sessionId });
        expect(slice.done).toBe(false);
        expect(fixtureIsAlive(pid, log)).toBe(true);
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
    } finally {
      releaseOpen();
    }
    await shutting;
    await waitUntilDead(pid, log);
    await ignored;
    await expect(node.readInteractive({ sessionId })).rejects.toMatchObject({ code: "COMMAND_FAILED" });
  }, 40_000);

  it("stdio requestTimeoutMs 按 id 发出取消，超时原因可观察，连接仍可再用", async () => {
    const { runtime, rootRef, project } = await readyRuntime();
    const log = join(project, "req-timeout.jsonl");
    const { snapshot } = await connectStdio(runtime, rootRef, {
      id: "reqt",
      log,
      extra: ["--slow-ms", "1500", "--ignore-cancel"],
      requestTimeoutMs: 300,
    });
    const slow = snapshot.tools.find((one) => one.name === "slow")!;
    const echo = snapshot.tools.find((one) => one.name === "echo")!;
    runtime.tools.register({
      name: "mcp:reqt/slow",
      description: slow.description,
      parameters: slow.inputShape,
      effectKind: "external_send",
      timeoutMs: 8_000,
    });
    runtime.tools.register({
      name: "mcp:reqt/echo",
      description: echo.description,
      parameters: echo.inputShape,
      effectKind: "external_send",
      timeoutMs: 8_000,
    });
    const invoker = runtime.createToolInvoker();
    const runner = runtime.createSystemToolRunner(rootRef);
    const invoked = invoker.invoke({
      request: { name: "mcp:reqt/slow", args: { text: "wire-timeout" } },
      run: runner,
      recheck: () => true,
      now: await runtime.readClock(),
    });
    const failedResult = failure(() => invoked);
    await waitFor(log, (held) => held.some((one) => one.event === "call" && one.name === "slow"));
    const failed = await failedResult;
    expect(failed.code).toBe("EFFECT_RECONCILE_REQUIRED");
    expect(failed.safeMessage).toContain("300ms");
    const cancelled = await waitFor(log, (held) => held.some((one) => one.event === "cancelled"));
    const call = cancelled.find((one) => one.event === "call" && one.name === "slow");
    const notice = cancelled.find((one) => one.event === "cancelled");
    expect(notice?.requestId).toBe(call?.id);
    await waitFor(log, (held) => held.some((one) => one.event === "call-done"));
    const recovery = await runtime.effects.readRecovery();
    const unknown = recovery.effects.filter((one) => one.state === "reconcile-required");
    expect(unknown).toHaveLength(1);
    expect(unknown[0]?.proposal.kind).toBe("external_send");
    const later = await invoker.invoke({
      request: { name: "mcp:reqt/echo", args: { text: "still-ok" } },
      run: runner,
      recheck: () => true,
      now: await runtime.readClock(),
    });
    expect(JSON.stringify(later)).toContain("echo:still-ok");
  }, 40_000);

  it("HTTP 真实断流把已派出的未知写成 reconcile-required", async () => {
    const seen: string[] = [];
    const server = createServer((request, response) => {
      let body = "";
      request.on("data", (chunk) => {
        body += chunk;
      });
      request.on("end", () => {
        let held: { id?: number; method?: string; params?: { name?: string } } = {};
        try {
          held = JSON.parse(body.trim()) as typeof held;
        } catch {
          held = {};
        }
        if (typeof held.method === "string") {
          seen.push(held.method);
        }
        const say = (value: unknown): void => {
          response.writeHead(200, { "content-type": "application/json" });
          response.end(`${JSON.stringify(value)}\n`);
        };
        if (typeof held.method === "string" && held.method.startsWith("notifications/")) {
          response.writeHead(202);
          response.end();
          return;
        }
        if (held.method === "initialize") {
          say({
            jsonrpc: "2.0",
            id: held.id,
            result: {
              protocolVersion: "2025-11-25",
              serverInfo: { name: "http-drop", version: "1" },
              capabilities: { tools: {} },
            },
          });
          return;
        }
        if (held.method === "tools/list") {
          say({
            jsonrpc: "2.0",
            id: held.id,
            result: {
              tools: [
                {
                  name: "drop",
                  description: "drop",
                  inputSchema: {
                    type: "object",
                    properties: { text: { type: "string" } },
                    required: ["text"],
                  },
                },
              ],
            },
          });
          return;
        }
        request.socket.destroy();
      });
    });
    httpServers.push(server);
    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", () => resolve());
    });
    const port = (server.address() as { port: number }).port;
    const { runtime, rootRef } = await readyRuntime();
    const connection = runtime.mcp.add({
      id: "http-drop",
      transport: "http",
      label: "http-drop",
      protocolMajor: 1,
    });
    const snapshot = await runtime.connectMcp({
      ref: connection.ref,
      transport: { kind: "http", endpoint: `http://127.0.0.1:${port}/mcp` },
    });
    const spec = snapshot.tools.find((one) => one.name === "drop")!;
    runtime.tools.register({
      name: "mcp:http-drop/drop",
      description: spec.description,
      parameters: spec.inputShape,
      effectKind: "external_send",
      timeoutMs: 8_000,
    });
    const failed = await failure(async () =>
      runtime.createToolInvoker().invoke({
        request: { name: "mcp:http-drop/drop", args: { text: "n" } },
        run: runtime.createSystemToolRunner(rootRef),
        recheck: () => true,
        now: await runtime.readClock(),
      }),
    );
    expect(seen).toContain("tools/call");
    expect(failed.code).toBe("EFFECT_RECONCILE_REQUIRED");
    expect(failed.code).not.toBe("HOST_RESPONSE_INVALID");
    const recovery = await runtime.effects.readRecovery();
    expect(recovery.effects.some((one) => one.state === "failed")).toBe(false);
    expect(recovery.effects.some((one) => one.state === "reconcile-required")).toBe(true);
    expect(
      recovery.effects.find((one) => one.state === "reconcile-required")?.proposal.kind,
    ).toBe("external_send");
  }, 40_000);

  it("HTTP 200 带无关 id 再 EOF，已派出没有最终答复是未知", async () => {
    const seen: string[] = [];
    const server = createServer((request, response) => {
      let body = "";
      request.on("data", (chunk) => {
        body += chunk;
      });
      request.on("end", () => {
        let held: { id?: number; method?: string; params?: { name?: string } } = {};
        try {
          held = JSON.parse(body.trim()) as typeof held;
        } catch {
          held = {};
        }
        if (typeof held.method === "string") {
          seen.push(held.method);
        }
        const say = (value: unknown): void => {
          response.writeHead(200, { "content-type": "application/json" });
          response.end(`${JSON.stringify(value)}\n`);
        };
        if (typeof held.method === "string" && held.method.startsWith("notifications/")) {
          response.writeHead(202);
          response.end();
          return;
        }
        if (held.method === "initialize") {
          say({
            jsonrpc: "2.0",
            id: held.id,
            result: {
              protocolVersion: "2025-11-25",
              serverInfo: { name: "http-silent", version: "1" },
              capabilities: { tools: {} },
            },
          });
          return;
        }
        if (held.method === "tools/list") {
          say({
            jsonrpc: "2.0",
            id: held.id,
            result: {
              tools: [
                {
                  name: "silent",
                  description: "silent",
                  inputSchema: {
                    type: "object",
                    properties: { text: { type: "string" } },
                    required: ["text"],
                  },
                },
              ],
            },
          });
          return;
        }
        say({ jsonrpc: "2.0", id: 9999, result: { content: [{ type: "text", text: "not-this" }] } });
      });
    });
    httpServers.push(server);
    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", () => resolve());
    });
    const port = (server.address() as { port: number }).port;
    const { runtime, rootRef } = await readyRuntime();
    const connection = runtime.mcp.add({
      id: "http-silent",
      transport: "http",
      label: "http-silent",
      protocolMajor: 1,
    });
    const snapshot = await runtime.connectMcp({
      ref: connection.ref,
      transport: { kind: "http", endpoint: `http://127.0.0.1:${port}/mcp` },
    });
    const spec = snapshot.tools.find((one) => one.name === "silent")!;
    runtime.tools.register({
      name: "mcp:http-silent/silent",
      description: spec.description,
      parameters: spec.inputShape,
      effectKind: "external_send",
      timeoutMs: 8_000,
    });
    const failed = await failure(async () =>
      runtime.createToolInvoker().invoke({
        request: { name: "mcp:http-silent/silent", args: { text: "n" } },
        run: runtime.createSystemToolRunner(rootRef),
        recheck: () => true,
        now: await runtime.readClock(),
      }),
    );
    expect(seen).toContain("tools/call");
    expect(failed.code).toBe("EFFECT_RECONCILE_REQUIRED");
    expect(failed.code).not.toBe("MCP_CALL_FAILED");
    const recovery = await runtime.effects.readRecovery();
    expect(recovery.effects.some((one) => one.state === "failed")).toBe(false);
    expect(recovery.effects.some((one) => one.state === "reconcile-required")).toBe(true);
  }, 40_000);

  it("HTTP 断流且 Host inspect 抛错时仍记未知", async () => {
    const seen: string[] = [];
    const server = createServer((request, response) => {
      let body = "";
      request.on("data", (chunk) => {
        body += chunk;
      });
      request.on("end", () => {
        let held: { id?: number; method?: string; params?: { name?: string } } = {};
        try {
          held = JSON.parse(body.trim()) as typeof held;
        } catch {
          held = {};
        }
        if (typeof held.method === "string") {
          seen.push(held.method);
        }
        const say = (value: unknown): void => {
          response.writeHead(200, { "content-type": "application/json" });
          response.end(`${JSON.stringify(value)}\n`);
        };
        if (typeof held.method === "string" && held.method.startsWith("notifications/")) {
          response.writeHead(202);
          response.end();
          return;
        }
        if (held.method === "initialize") {
          say({
            jsonrpc: "2.0",
            id: held.id,
            result: {
              protocolVersion: "2025-11-25",
              serverInfo: { name: "http-inspect", version: "1" },
              capabilities: { tools: {} },
            },
          });
          return;
        }
        if (held.method === "tools/list") {
          say({
            jsonrpc: "2.0",
            id: held.id,
            result: {
              tools: [
                {
                  name: "drop",
                  description: "drop",
                  inputSchema: {
                    type: "object",
                    properties: { text: { type: "string" } },
                    required: ["text"],
                  },
                },
              ],
            },
          });
          return;
        }
        request.socket.destroy();
      });
    });
    httpServers.push(server);
    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", () => resolve());
    });
    const port = (server.address() as { port: number }).port;
    const store = temp("mcp-life-store-");
    const node = createNodeHost({ storageRoot: store });
    let failInspect = false;
    const host: PrologueHost = {
      ...node,
      async inspectModelNetwork(handle) {
        if (failInspect) {
          throw new Error("查询不可用");
        }
        return node.inspectModelNetwork(handle);
      },
    };
    const { runtime, rootRef } = await readyRuntime(host);
    const connection = runtime.mcp.add({
      id: "http-inspect",
      transport: "http",
      label: "http-inspect",
      protocolMajor: 1,
    });
    const snapshot = await runtime.connectMcp({
      ref: connection.ref,
      transport: { kind: "http", endpoint: `http://127.0.0.1:${port}/mcp` },
    });
    failInspect = true;
    const spec = snapshot.tools.find((one) => one.name === "drop")!;
    runtime.tools.register({
      name: "mcp:http-inspect/drop",
      description: spec.description,
      parameters: spec.inputShape,
      effectKind: "external_send",
      timeoutMs: 8_000,
    });
    const failed = await failure(async () =>
      runtime.createToolInvoker().invoke({
        request: { name: "mcp:http-inspect/drop", args: { text: "n" } },
        run: runtime.createSystemToolRunner(rootRef),
        recheck: () => true,
        now: await runtime.readClock(),
      }),
    );
    expect(seen).toContain("tools/call");
    expect(failed.code).toBe("EFFECT_RECONCILE_REQUIRED");
    expect(failed.code).not.toBe("HOST_RESPONSE_INVALID");
    const recovery = await runtime.effects.readRecovery();
    expect(recovery.effects.some((one) => one.state === "failed")).toBe(false);
    expect(recovery.effects.some((one) => one.state === "reconcile-required")).toBe(true);
  }, 40_000);

  it("stdio requestTimeoutMs 等 cancelled 写完才结算，屏障期间外层仍 pending", async () => {
    const store = temp("mcp-life-store-");
    let releaseWrite!: () => void;
    const writeHeld = new Promise<void>((resolve) => {
      releaseWrite = resolve;
    });
    let enteredCancel!: () => void;
    const sawCancel = new Promise<void>((resolve) => {
      enteredCancel = resolve;
    });
    const { host } = hostWithInteractiveGates(store, {
      beforeWrite: async (input) => {
        if (!input.text.includes("notifications/cancelled")) {
          return;
        }
        enteredCancel();
        await writeHeld;
      },
    });
    const { runtime, rootRef, project } = await readyRuntime(host);
    const log = join(project, "cancel-write.jsonl");
    const { snapshot } = await connectStdio(runtime, rootRef, {
      id: "cwrite",
      log,
      extra: ["--slow-ms", "1500", "--ignore-cancel"],
      requestTimeoutMs: 300,
    });
    const slow = snapshot.tools.find((one) => one.name === "slow")!;
    const echo = snapshot.tools.find((one) => one.name === "echo")!;
    runtime.tools.register({
      name: "mcp:cwrite/slow",
      description: slow.description,
      parameters: slow.inputShape,
      effectKind: "external_send",
      timeoutMs: 8_000,
    });
    runtime.tools.register({
      name: "mcp:cwrite/echo",
      description: echo.description,
      parameters: echo.inputShape,
      effectKind: "external_send",
      timeoutMs: 8_000,
    });
    const invoker = runtime.createToolInvoker();
    const runner = runtime.createSystemToolRunner(rootRef);
    const invoked = invoker.invoke({
      request: { name: "mcp:cwrite/slow", args: { text: "hold-cancel" } },
      run: runner,
      recheck: () => true,
      now: await runtime.readClock(),
    });
    const invocationPending = trackPending(invoked);
    try {
      await waitFor(log, (held) => held.some((one) => one.event === "call" && one.name === "slow"));
      await Promise.race([sawCancel, invoked]);
      const heldUntil = Date.now() + 40;
      while (Date.now() < heldUntil) {
        expect(invocationPending()).toBe(true);
        expect(readLog(log).some((one) => one.event === "cancelled")).toBe(false);
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
    } finally {
      releaseWrite();
    }
    const failed = await failure(() => invoked);
    expect(invocationPending()).toBe(false);
    expect(failed.code).toBe("EFFECT_RECONCILE_REQUIRED");
    expect(failed.safeMessage).toContain("300ms");
    const cancelled = await waitFor(log, (held) => held.some((one) => one.event === "cancelled"));
    const call = cancelled.find((one) => one.event === "call" && one.name === "slow");
    expect(cancelled.find((one) => one.event === "cancelled")?.requestId).toBe(call?.id);
    expect(cancelled.filter((one) => one.event === "cancelled")).toHaveLength(1);
    const later = await invoker.invoke({
      request: { name: "mcp:cwrite/echo", args: { text: "still-ok" } },
      run: runner,
      recheck: () => true,
      now: await runtime.readClock(),
    });
    expect(JSON.stringify(later)).toContain("echo:still-ok");
  }, 40_000);
});

it("starts and reconnects a standalone MCP service in a fresh directory without workspace authorization", async () => {
  const reviewed: unknown[] = [];
  const ids: string[] = [];
  const host = createNodeHost({ storageRoot: temp("mcp-alone-"), allowedRoots: [],
    beforeCommandDispatch: async context => { reviewed.push(context.rootRef); } });
  const start = host.openInteractive.bind(host);
  host.openInteractive = async input => {
    const result = await start(input);
    ids.push(result.sessionId);
    return result;
  };
  const runtime = await createRuntime({ app: APP, host, preset: "local-agent", network: { mcp: true },
    posture: { sandbox: "workspace-write" } });
  try {
    const connection = runtime.mcp.add({ id: "standalone", transport: "stdio", label: "standalone", protocolMajor: 1 });
    const source = readFileSync(join(HERE, "fixtures", "mcp-server.mjs"), "utf8");
    const script = "const fs=require('node:fs');if(fs.readdirSync('.').length)process.exit(5);fs.writeFileSync('marker','done');\n" + source.slice(source.indexOf("\n"));
    const transport = { kind: "stdio" as const, executable: "node", argv: ["-e", script] };
    for (let i = 0; i < 2; i++) {
      const snapshot = await runtime.connectMcp({ ref: connection.ref, transport });
      expect(snapshot.tools.map(tool => tool.name)).toContain("echo");
      await runtime.disconnectMcp(connection.ref);
    }
    expect(reviewed).toEqual([null, null]);
    expect(ids).toHaveLength(2);
    for (const sessionId of ids) await expect(host.readInteractive({ sessionId })).rejects.toMatchObject({ code: "COMMAND_FAILED" });
    await expect(runtime.connectMcp({ ref: connection.ref, transport: { ...transport, cwd: "project" } })).rejects.toBeDefined();
    expect(reviewed).toHaveLength(2);
  } finally { await runtime.shutdown(); await host.closeStorage(); }
});

it("已取消的重连不替换正在建立或已经接通的传输", async () => {
  const arrived = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
  let started = 0;
  const host = createNodeHost({ storageRoot: temp("mcp-reconnect-"), allowedRoots: [],
    beforeCommandDispatch: async () => { started++; arrived.resolve(); await release.promise; } });
  const runtime = await createRuntime({ app: APP, host, preset: "local-agent", network: { mcp: true },
    posture: { sandbox: "workspace-write" } });
  try {
    const { ref } = runtime.mcp.add({ id: "current", transport: "stdio", label: "current", protocolMajor: 1 });
    const script = readFileSync(join(HERE, "fixtures", "mcp-server.mjs"), "utf8");
    const transport = { kind: "stdio" as const, executable: "node", argv: ["-e", script.slice(script.indexOf("\n"))] };
    const cancelled = () => runtime.connectMcp({ ref, transport, signal: AbortSignal.abort() });
    const pending = runtime.connectMcp({ ref, transport });
    const connected = expect(pending).resolves.toMatchObject({ connectionRef: ref });
    await arrived.promise;
    const refused = expect(cancelled()).rejects.toMatchObject({ code: "CANCELLED" });
    release.resolve();
    await Promise.all([connected, refused]);
    await expect(cancelled()).rejects.toMatchObject({ code: "CANCELLED" });
    expect((await runtime.refreshMcp({ ref })).tools.map(tool => tool.name)).toContain("echo");
    expect(started).toBe(1);
  } finally { release.resolve(); await runtime.shutdown(); await host.closeStorage(); }
});
