import { hostRows, openForInspection } from "./support/storage-inspection.js";
import { copyFileSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { collectRun, createPrologueError, isSupportedProtocol, listBuiltInProtocols, openMcpHttp, openMcpStdio, type DynamicTool, type McpHttpPort, type McpOutboundRequest, type McpProcessPort, type McpRequestGuard, type ProtocolAdapter, type Runtime, type StorageGuard, type StorageWriteContext, type SubagentEvent } from "../src/index.js";
import { callOverStdio } from "../src/experimental.js";
import { createNodeHost, type CommandDispatchContext } from "../src/node.js";
import { createMemoryHost } from "../src/testing/api/index.js";
import { startMcpHttpServer } from "./fixtures/mcp-http-server.mjs";
import { bound } from "./support/bound.js";

const APP = { appId: "prologue.phase-c-ports", appVersion: "0.1.0" };
const HERE = dirname(fileURLToPath(import.meta.url));
const STDIO_SERVER = join(HERE, "fixtures", "mcp-server.mjs");

const dirs: string[] = [];
const runtimes: Runtime[] = [];
const servers: { close: () => void }[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (runtimes.length > 0) {
    await runtimes.pop()?.shutdown().catch(() => undefined);
  }
  while (servers.length > 0) {
    servers.pop()?.close();
  }
  while (dirs.length > 0) {
    const dir = dirs.pop();
    if (dir !== undefined) rmSync(dir, { recursive: true, force: true });
  }
});

const toolUseTurn = (id: string, name: string, args: Record<string, unknown>) => ({
  frames: [
    `data: {"type":"content_block_start","content_block":{"type":"tool_use","id":${JSON.stringify(id)},"name":${JSON.stringify(name)},"input":${JSON.stringify(args)}}}\n`,
    'data: {"type":"message_stop"}\n',
  ],
});

const textTurn = (text: string) => ({
  frames: [
    `data: {"type":"content_block_delta","delta":{"type":"text_delta","text":${JSON.stringify(text)}}}\n`,
    'data: {"type":"message_stop"}\n',
  ],
});

describe("Port 1a: StorageGuard on ScopedStorage / createRuntime", () => {
  it("observes logical unprefixed kinds, wraps writes with onWriteStart cleanup, and enforces sync commit fence", async () => {
    const store = makeTempDir("phase-c-store-");
    const observed: StorageWriteContext[] = [];
    const lifecycle: string[] = [];
    let denyCommit = false;

    const storageGuard: StorageGuard = {
      async beforeWrite(ctx) {
        observed.push(ctx);
        lifecycle.push(`before:${ctx.operation}:${ctx.entries.map((e) => e.kind).join(",")}`);
        return () => {
          if (denyCommit) {
            throw createPrologueError("POLICY_DENIED", "Revoked before storage commit.");
          }
          lifecycle.push(`fence:${ctx.operation}`);
        };
      },
      onWriteStart(ctx) {
        lifecycle.push(`start:${ctx.operation}`);
        return () => {
          lifecycle.push(`end:${ctx.operation}`);
        };
      },
    };

    const host = createNodeHost({ storageRoot: store });
    const runtime = await openForInspection({ app: APP, host, storageGuard });
    runtimes.push(runtime);

    const session = await runtime.sessions.create();
    expect(observed.length).toBeGreaterThan(0);
    // All observed entry kinds must be logical (no appId~ prefix leakage).
    for (const ctx of observed) {
      for (const entry of ctx.entries) {
        expect(entry.kind.includes("~")).toBe(false);
        expect(entry.kind.startsWith(APP.appId)).toBe(false);
      }
    }
    expect(observed.some((ctx) => ctx.entries.some((e) => e.kind === "sessions"))).toBe(true);
    expect(lifecycle).toContain("start:commit");
    expect(lifecycle).toContain("end:commit");
    expect(lifecycle).toContain("fence:commit");

    // Denial in the synchronous commit fence aborts the write without mutating storage.
    denyCommit = true;
    await expect(runtime.sessions.create()).rejects.toMatchObject({ code: "POLICY_DENIED" });
    denyCommit = false;
    const listed = await runtime.sessions.list();
    expect(listed.sessions.map((item) => item.ref.id)).toEqual([session.ref.id]);
  });

  it("rejects an async fence returned by storageGuard.beforeWrite fail-closed", async () => {
    const store = makeTempDir("phase-c-async-fence-");
    const storageGuard: StorageGuard = {
      beforeWrite() {
        return (async () => undefined) as unknown as () => void;
      },
    };
    const host = createNodeHost({ storageRoot: store });
    const runtime = await openForInspection({ app: APP, host, storageGuard });
    runtimes.push(runtime);

    await expect(runtime.sessions.create()).rejects.toMatchObject({ code: "EFFECT_NOT_AUTHORIZED" });
  });

  it("supports synchronous storageGuard.beforeWrite fast-path and optional onWriteStart cleanup", async () => {
    const store = makeTempDir("phase-c-sync-guard-");
    const fenced: string[] = [];
    const storageGuard: StorageGuard = {
      onWriteStart() {
        return undefined;
      },
      beforeWrite(ctx) {
        return () => {
          fenced.push(`${ctx.operation}:${ctx.entries.map((entry) => entry.kind).join(",")}`);
        };
      },
    };
    const host = createNodeHost({ storageRoot: store });
    const runtime = await openForInspection({ app: APP, host, storageGuard });
    runtimes.push(runtime);

    const session = await runtime.sessions.create();
    expect(session.ref.id.length).toBeGreaterThan(0);
    expect(fenced.some((entry) => entry.includes("sessions"))).toBe(true);
  });

  it("routes commit and commitBatch through commitGuarded without assertCurrent and invokes sync fence exactly once", async () => {
    const storeDir = makeTempDir("phase-c-guarded-fence-");
    const baseHost = createNodeHost({ storageRoot: storeDir });
    let delayGuarded = true;
    let revoked = false;
    let fenceCalls = 0;
    let guardedCalls = 0;
    const events: string[] = [];

    const wrappedStorage: typeof baseHost.storage = {
      ...baseHost.storage,
      get: (input) => baseHost.storage.get(input),
      list: (input) => baseHost.storage.list(input),
      commit: (input) => baseHost.storage.commit(input),
      commitBatch: (inputs) => baseHost.storage.commitBatch(inputs),
      commitGuarded: async (inputs, assertCurrent) => {
        guardedCalls += 1;
        events.push("commitGuarded:enter");
        if (delayGuarded) {
          await Promise.resolve();
          revoked = true;
        }
        assertCurrent();
        events.push("commitGuarded:write");
        return baseHost.storage.commitGuarded!(inputs, () => undefined);
      },
      remove: (input) => baseHost.storage.remove(input),
      purge: (input) => baseHost.storage.purge(input),
      discard: (input) => baseHost.storage.discard(input),
      readSecure: (input) => baseHost.storage.readSecure(input),
    };

    const runtime = await openForInspection({
      app: APP,
      host: { ...baseHost, storage: wrappedStorage },
      storageGuard: {
        beforeWrite() {
          return () => {
            fenceCalls += 1;
            events.push("fence");
            if (revoked) throw createPrologueError("POLICY_DENIED", "Revoked during async commitGuarded preparation.");
          };
        },
      },
    });
    runtimes.push(runtime);

    runtime.collections.register({ id: "notes", shapeVersion: 1, sensitivity: "header-only" });
    const notes = runtime.collections.open("notes");
    // 1) commit() without assertCurrent: must route through commitGuarded, NOT invoke fence early, and catch revocation during async prep.
    await expect(
      notes.update({ id: "n1", expectedVersion: 0, header: { v: 1 } }),
    ).rejects.toMatchObject({ code: "POLICY_DENIED" });
    expect(guardedCalls).toBe(1);
    expect(fenceCalls).toBe(1);
    expect(events).toEqual(["commitGuarded:enter", "fence"]);
    expect(await notes.get("n1")).toBeUndefined();

    // 2) commitBatch() without assertCurrent: same critical-point fence semantics.
    revoked = false;
    fenceCalls = 0;
    guardedCalls = 0;
    events.length = 0;
    await expect(
      notes.writeBatch([{ id: "n2", expectedVersion: 0, header: { v: 1 } }]),
    ).rejects.toMatchObject({ code: "POLICY_DENIED" });
    expect(guardedCalls).toBe(1);
    expect(fenceCalls).toBe(1);
    expect(events).toEqual(["commitGuarded:enter", "fence"]);
    expect(await notes.get("n2")).toBeUndefined();

    // 3) With assertCurrent: fence must still be invoked ONCE (not twice), inside commitGuarded before assertCurrent.
    delayGuarded = false;
    revoked = false;
    fenceCalls = 0;
    guardedCalls = 0;
    events.length = 0;
    let callerFenceCalls = 0;
    await hostRows(runtime).commit(
      { kind: "notes", id: "n3", expectedVersion: 0, metadata: { v: 1 } },
      () => { callerFenceCalls += 1; events.push("assertCurrent"); },
    );
    expect(guardedCalls).toBe(1);
    expect(fenceCalls).toBe(1);
    expect(callerFenceCalls).toBe(1);
    expect(events).toEqual(["commitGuarded:enter", "fence", "assertCurrent", "commitGuarded:write"]);

    fenceCalls = 0;
    callerFenceCalls = 0;
    guardedCalls = 0;
    events.length = 0;
    await hostRows(runtime).commitBatch(
      [{ kind: "notes", id: "n4", expectedVersion: 0, metadata: { v: 1 } }],
      () => { callerFenceCalls += 1; events.push("assertCurrent"); },
    );
    expect(guardedCalls).toBe(1);
    expect(fenceCalls).toBe(1);
    expect(callerFenceCalls).toBe(1);
    expect(events).toEqual(["commitGuarded:enter", "fence", "assertCurrent", "commitGuarded:write"]);
  });
});

describe("Port 1b: beforeCommandDispatch on NodeHost", () => {
  it("gates runCommand and startBackgroundCommand, aborts before spawn on deny or cancel, and preserves posture hard boundaries", async () => {
    const project = makeTempDir("phase-c-cmd-proj-");
    const store = makeTempDir("phase-c-cmd-store-");
    const seen: CommandDispatchContext[] = [];
    let allow = false;

    const host = createNodeHost({
      storageRoot: store,
      beforeCommandDispatch(ctx) {
        seen.push(ctx);
        if (!allow) {
          throw createPrologueError("POLICY_DENIED", "Command blocked by consumer dispatch guard.");
        }
        return () => {
          if (!allow) {
            throw createPrologueError("POLICY_DENIED", "Command revoked at spawn fence.");
          }
        };
      },
    });
    await host.declareSandbox({ posture: "workspace-write" });
    const grant = await host.authorizeRoot({ path: project });

    // Denied by guard before spawn.
    await expect(
      host.runCommand({
        rootRef: grant.ref,
        executable: "node",
        argv: ["-e", "process.stdout.write('ok')"],
        cwd: ".",
        envAllowlist: [],
        timeoutMs: 5_000,
      }),
    ).rejects.toMatchObject({ code: "POLICY_DENIED" });
    expect(seen).toHaveLength(1);
    expect(seen[0]?.kind).toBe("run");
    expect(seen[0]?.executable).toBe("node");

    // Allowed by guard executes normally.
    allow = true;
    const receipt = await host.runCommand({
      rootRef: grant.ref,
      executable: "node",
      argv: ["-e", "process.stdout.write('hello-port')"],
      cwd: ".",
      envAllowlist: ["PATH"],
      timeoutMs: 5_000,
    });
    expect(receipt.exitCode).toBe(0);
    expect(receipt.stdout).toBe("hello-port");

    // Hard boundary: a read-only posture cannot be bypassed even when beforeCommandDispatch allows.
    await host.declareSandbox({ posture: "read-only" });
    await expect(
      host.runCommand({
        rootRef: grant.ref,
        executable: "node",
        argv: ["-e", "process.stdout.write('nope')"],
        cwd: ".",
        envAllowlist: ["PATH"],
        timeoutMs: 5_000,
      }),
    ).rejects.toMatchObject({ code: "COMMAND_DENIED" });

    // Pre-spawn cancel during async beforeCommandDispatch aborts cleanly without spawning.
    const gate = Promise.withResolvers<void>();
    const entered = Promise.withResolvers<void>();
    let guards = 0;
    const cancelHost = createNodeHost({
      storageRoot: makeTempDir("phase-c-cmd-cancel-"),
      async beforeCommandDispatch() {
        if (++guards !== 1) return;
        entered.resolve();
        await gate.promise;
      },
    });
    await cancelHost.declareSandbox({ posture: "workspace-write" });
    const cancelGrant = await cancelHost.authorizeRoot({ path: project });
    const command = {
      commandId: "cancel-before-spawn", rootRef: cancelGrant.ref, executable: "node",
      cwd: ".", envAllowlist: ["PATH"], timeoutMs: 5_000,
    };
    const first = cancelHost.runCommand({ ...command, argv: ["-e", "require('node:fs').writeFileSync('late','old')"] });
    await entered.promise;
    expect(await cancelHost.cancelCommand(command.commandId)).toBe(true);
    const cancelled = await Promise.race([
      first.then(() => "ran", (error: { code: string }) => error.code),
      new Promise<string>((resolve) => setImmediate(() => resolve("pending"))),
    ]);
    const replacement = cancelHost.runCommand({ ...command, argv: ["-e", "process.stdout.write('fresh')"] });
    gate.reject(new Error("late refusal"));
    const result = await replacement.catch(() => undefined);
    expect(cancelled).toBe("CANCELLED");
    expect(result?.stdout).toBe("fresh");
    expect(guards).toBe(2);
    expect(existsSync(join(project, "late"))).toBe(false);
  });
});

describe("Port 1c: McpRequestGuard on HTTP and stdio MCP transports", () => {
  it("HTTP: exposes structured tool metadata, blocks pre-dispatch with zero bytes sent, calls onDispatched once, and reconciles on post-response revoke", async () => {
    const store = makeTempDir("phase-c-mcph-");
    const host = createNodeHost({ storageRoot: store });
    const runtime = await openForInspection({ app: APP, host, network: { mcp: true, loopback: true } });
    runtimes.push(runtime);
    const port: McpHttpPort = {
      prepareModelNetwork: (req) => host.prepareModelNetwork(req),
      executeModelNetwork: (req) => host.executeModelNetwork(req),
      cancelModelNetwork: (handle) => host.cancelModelNetwork(handle),
      inspectModelNetwork: (handle) => host.inspectModelNetwork(handle),
    };
    const started = await startMcpHttpServer({});
    servers.push(started.server);

    const seen: McpOutboundRequest[] = [];
    let blockCalls = false;
    let revokeResult = false;
    let dispatchedCount = 0;

    const guard: McpRequestGuard = {
      authorizeRequest(req) {
        seen.push(req);
        if (blockCalls && req.method === "tools/call") {
          throw createPrologueError("POLICY_DENIED", "MCP tool call denied before dispatch.");
        }
        return {
          assertResultCurrent() {
            if (revokeResult && req.method === "tools/call") {
              throw createPrologueError("POLICY_DENIED", "Revoked while MCP call was in flight.");
            }
          },
          onDispatched() {
            if (req.method === "tools/call") dispatchedCount += 1;
          },
        };
      },
    };

    const session = await openMcpHttp({
      port,
      spec: { endpoint: `http://127.0.0.1:${started.port}/mcp`, guard },
      clientName: "phase-c-test",
    });
    try {
      // Pre-dispatch deny sends zero bytes to the server.
      blockCalls = true;
      const beforeCount = started.seen.methods.filter((m: string) => m === "tools/call").length;
      await expect(
        session.request((id) => ({
          jsonrpc: "2.0",
          id,
          method: "tools/call",
          params: { name: "echo", arguments: { text: "blocked" } },
        })),
      ).rejects.toMatchObject({ code: "POLICY_DENIED" });
      expect(started.seen.methods.filter((m: string) => m === "tools/call")).toHaveLength(beforeCount);
      expect(dispatchedCount).toBe(0);

      // Verify structured tool metadata was provided without JSON-RPC re-parsing.
      const lastReq = seen.at(-1);
      expect(lastReq?.transport).toBe("http");
      expect(lastReq?.method).toBe("tools/call");
      expect(lastReq?.tool).toEqual({ name: "echo", arguments: { text: "blocked" } });

      // Allowed call runs normally and triggers onDispatched once.
      blockCalls = false;
      const ok = await session.request((id) => ({
        jsonrpc: "2.0",
        id,
        method: "tools/call",
        params: { name: "echo", arguments: { text: "hello" } },
      }));
      expect(JSON.stringify(ok)).toContain("found it");
      expect(dispatchedCount).toBe(1);

      // Revocation after dispatch surfaces EFFECT_RECONCILE_REQUIRED and fires onDispatched once.
      revokeResult = true;
      await expect(
        session.request((id) => ({
          jsonrpc: "2.0",
          id,
          method: "tools/call",
          params: { name: "echo", arguments: { text: "reconcile-me" } },
        })),
      ).rejects.toMatchObject({ code: "EFFECT_RECONCILE_REQUIRED" });
      expect(dispatchedCount).toBe(2);
    } finally {
      await session.close();
    }
  }, 30_000);

  it("HTTP: fires onDispatched while a slow request is still in flight (before response arrives)", async () => {
    const store = makeTempDir("phase-c-mcph-inflight-");
    const host = createNodeHost({ storageRoot: store });
    const runtime = await openForInspection({ app: APP, host, network: { mcp: true, loopback: true } });
    runtimes.push(runtime);
    const port: McpHttpPort = {
      prepareModelNetwork: (req) => host.prepareModelNetwork(req),
      executeModelNetwork: (req) => host.executeModelNetwork(req),
      cancelModelNetwork: (handle) => host.cancelModelNetwork(handle),
      inspectModelNetwork: (handle) => host.inspectModelNetwork(handle),
    };
    const started = await startMcpHttpServer({ slowMs: 300 });
    servers.push(started.server);

    let markDispatched: (() => void) | undefined;
    const dispatchedWhileInFlight = new Promise<void>((resolve) => {
      markDispatched = resolve;
    });
    let dispatchedCount = 0;
    let settled = false;
    let observedBeforeSettled = false;

    const guard: McpRequestGuard = {
      authorizeRequest(req) {
        if (req.method !== "tools/call") return undefined;
        return {
          onDispatched() {
            dispatchedCount += 1;
            observedBeforeSettled = !settled;
            markDispatched?.();
          },
        };
      },
    };

    const session = await openMcpHttp({
      port,
      spec: { endpoint: `http://127.0.0.1:${started.port}/mcp`, guard },
      clientName: "phase-c-inflight-test",
    });
    try {
      const pending = session
        .request((id) => ({
          jsonrpc: "2.0",
          id,
          method: "tools/call",
          params: { name: "slow", arguments: { text: "wait" } },
        }))
        .finally(() => {
          settled = true;
        });
      await dispatchedWhileInFlight;
      expect(observedBeforeSettled).toBe(true);
      expect(dispatchedCount).toBe(1);
      await pending;
      expect(dispatchedCount).toBe(1);
    } finally {
      await session.close();
    }
  }, 30_000);

  it("NodeHost network: does not invoke beforeNetworkDispatch or leak unhandled rejection when cancelled during DNS resolution", async () => {
    const store = makeTempDir("phase-c-net-cancel-");
    let resolveCount = 0;
    let releaseDns: (() => void) | undefined;
    let dnsEntered: (() => void) | undefined;
    const dnsReady = new Promise<void>((resolve) => {
      dnsEntered = resolve;
    });
    let dispatchGuardCalls = 0;
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => {
      unhandled.push(reason);
    };
    process.on("unhandledRejection", onUnhandled);
    try {
      const host = createNodeHost({
        storageRoot: store,
        async resolveHost() {
          resolveCount += 1;
          if (resolveCount === 1) return ["93.184.216.34"];
          dnsEntered?.();
          await new Promise<void>((resolve) => {
            releaseDns = resolve;
          });
          return ["93.184.216.34"];
        },
        async beforeNetworkDispatch() {
          dispatchGuardCalls += 1;
          throw createPrologueError("POLICY_DENIED", "Should never be invoked after abort.");
        },
      });
      await host.allowNetwork({ model: true });
      const cred = await host.writeCredential({ label: "c", secret: { plaintext: new TextEncoder().encode("sk-test-secret") } });
      const handle = await host.prepareModelNetwork({
        channel: "model",
        endpoint: "https://api.example.com/v1/messages",
        credentialRef: cred.ref,
        authScheme: "bearer",
        body: new TextEncoder().encode("{}"),
        timeoutMs: 5_000,
      });
      const executing = host.executeModelNetwork({ handle, onFrame: () => undefined });
      await dnsReady;
      await host.cancelModelNetwork(handle);
      releaseDns?.();
      expect(await executing).toBe("cancelled");
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(dispatchGuardCalls).toBe(0);
      expect(unhandled).toEqual([]);
    } finally {
      process.off("unhandledRejection", onUnhandled);
    }
  }, 15_000);

  it("stdio: gates tools/call with structured metadata, emits onDispatched, and surfaces EFFECT_RECONCILE_REQUIRED without killing the shared pipe", async () => {
    const project = makeTempDir("phase-c-mcps-proj-");
    copyFileSync(STDIO_SERVER, join(project, "server.mjs"));
    const store = makeTempDir("phase-c-mcps-store-");
    const runtime = await openForInspection({
      app: APP,
      host: createNodeHost({ storageRoot: store }),
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", kinds: ["exec", "external_send"] }],
    });
    runtimes.push(runtime);
    const grant = await runtime.workspace.authorize({ path: project });
    const mutator = runtime.createMutator({ rootRef: grant.ref, mode: "build" });
    const now = await runtime.readClock();
    const port: McpProcessPort = {
      openInteractive: (request) =>
        mutator.openInteractive(
          mutator.prepareCommand({
            executable: request.executable,
            argv: [...request.argv],
            cwd: request.cwd,
            envAllowlist: [...request.envAllowlist],
            timeoutMs: request.timeoutMs,
          }),
          now,
        ),
      writeInteractive: (input) => mutator.writeInteractive(input, now),
      readInteractive: (input) => mutator.readInteractive(input.sessionId, input.cursor),
      closeInteractive: (sessionId) => mutator.closeInteractive(sessionId),
    };

    const seen: McpOutboundRequest[] = [];
    let deny = false;
    let revoke = false;
    let dispatched = 0;

    const guard: McpRequestGuard = {
      authorizeRequest(req) {
        seen.push(req);
        if (deny && req.method === "tools/call") {
          throw createPrologueError("POLICY_DENIED", "Stdio MCP call denied.");
        }
        return {
          assertResultCurrent() {
            if (revoke && req.method === "tools/call") {
              throw createPrologueError("POLICY_DENIED", "Stdio MCP revoked mid-flight.");
            }
          },
          onDispatched() {
            if (req.method === "tools/call") dispatched += 1;
          },
        };
      },
    };

    const session = await openMcpStdio({
      port,
      spec: {
        rootRef: grant.ref,
        executable: "node",
        argv: ["server.mjs"],
        requestTimeoutMs: 8_000,
        guard,
      },
      clientName: "phase-c-stdio",
      now: async () => Date.now(),
    });
    try {
      deny = true;
      await expect(callOverStdio(session, "echo", { text: "blocked" })).rejects.toMatchObject({ code: "POLICY_DENIED" });
      expect(dispatched).toBe(0);
      expect(seen.at(-1)?.transport).toBe("stdio");
      expect(seen.at(-1)?.tool).toEqual({ name: "echo", arguments: { text: "blocked" } });

      // Post-dispatch revocation reports EFFECT_RECONCILE_REQUIRED and keeps the stdio session alive.
      deny = false;
      revoke = true;
      await expect(callOverStdio(session, "echo", { text: "in-flight" })).rejects.toMatchObject({
        code: "EFFECT_RECONCILE_REQUIRED",
      });
      expect(dispatched).toBe(1);

      // Subsequent call on the same live stdio pipe still succeeds!
      revoke = false;
      const reply = await callOverStdio(session, "echo", { text: "still-alive" });
      expect(JSON.stringify(reply)).toContain("still-alive");
      expect(dispatched).toBe(2);
    } finally {
      await session.close();
    }
  }, 30_000);
});

describe("Port 2: Session/Run-scoped DynamicTool set", () => {
  function makeTool(name: string, tag: string, seen: unknown[]): DynamicTool {
    return {
      registration: {
        name,
        description: `dynamic tool ${name} (${tag})`,
        parameters: {
          type: "object",
          properties: { value: { type: "string" } },
          required: ["value"],
          additionalProperties: false,
        },
        effectKind: "read",
        timeoutMs: 5_000,
      },
      run: async (input) => {
        seen.push({ tag, args: input.args });
        return `${tag}:${String(input.args.value)}`;
      },
    };
  }

  it("isolates dynamic tools per Session and Run, keeps global ToolCatalog untouched, supports workspace: app, and runs through HookBus/EffectChain", async () => {
    const calls: unknown[] = [];
    const hookSaw: string[] = [];
    const runtime = await openForInspection({
      app: APP,
      host: createMemoryHost({
        network: { model: true },
        script: {
          turns: [
            toolUseTurn("t1", "biz-action", { value: "from-a" }),
            textTurn("done-a"),
            toolUseTurn("t2", "biz-action", { value: "from-b-override" }),
            textTurn("done-b"),
          ],
        },
      }),
      network: { model: true },
      preset: "local-agent",
      rules: [{ source: "user", effect: "allow", match: { what: "tool" } }],
    });
    runtimes.push(runtime);
    runtime.hooks.register({
      id: "observe-dyn",
      event: "tool-before",
      handler: (ctx) => {
        if (ctx.toolName !== undefined) hookSaw.push(ctx.toolName);
        return { kind: "allow" };
      },
    });

    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-test") },
    });

    const sessionA = await runtime.sessions.create({ tools: [makeTool("biz-action", "session-A", calls)] });
    const sessionB = await runtime.sessions.create({ tools: [makeTool("biz-action", "session-B", calls)] });

    // Global tool catalog must remain completely clean!
    expect(runtime.tools.list().some((t) => t.name === "biz-action")).toBe(false);

    const startBase = {
      protocol: "anthropic-compatible" as const,
      endpoint: "https://api.example.test/v1/messages",
      model: "claude-test",
      credentialRef: cred.ref,
      messages: [{ role: "user" as const, text: "run biz-action" }],
    };

    const runA = await runtime.startAgentRun({
      session: sessionA,
      start: startBase,
      agent: { idempotencyKey: "dyn-a", mode: "build", toolNames: ["biz-action"] },
    });
    const outA = await collectRun(runA.run, { signal: new AbortController().signal, maxTextChars: 10_000, maxEvents: 100 });
    expect(outA.state).toBe("completed");
    expect(calls[0]).toEqual({ tag: "session-A", args: { value: "from-a" } });

    // Run-level dynamic tool overrides Session B's same-named tool cleanly.
    const runB = await runtime.startAgentRun({
      session: sessionB,
      tools: [makeTool("biz-action", "run-B-override", calls)],
      start: startBase,
      agent: { idempotencyKey: "dyn-b", mode: "build", toolNames: ["biz-action"] },
    });
    const outB = await collectRun(runB.run, { signal: new AbortController().signal, maxTextChars: 10_000, maxEvents: 100 });
    expect(outB.state).toBe("completed");
    expect(calls[1]).toEqual({ tag: "run-B-override", args: { value: "from-b-override" } });
    expect(hookSaw).toEqual(["biz-action", "biz-action"]);
  });

  it("rejects system tool shadowing and global catalog collisions", async () => {
    const runtime = await openForInspection({
      app: APP,
      host: createMemoryHost({ network: { model: true } }),
      network: { model: true },
      preset: "local-agent",
    });
    runtimes.push(runtime);
    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-test") },
    });

    runtime.tools.register({
      name: "global-tool",
      description: "global",
      parameters: { type: "object", properties: {}, additionalProperties: false },
      effectKind: "read",
      timeoutMs: 5_000,
    });

    const shadowTool = makeTool("read", "shadow", []);
    await expect(runtime.sessions.create({ tools: [shadowTool] })).rejects.toMatchObject({
      code: "TOOL_REGISTRATION_INVALID",
    });

    const dupTool = makeTool("global-tool", "dup", []);
    const session = await runtime.sessions.create();
    await expect(
      runtime.startAgentRun({
        session,
        tools: [dupTool],
        start: {
          protocol: "anthropic-compatible",
          endpoint: "https://api.example.test/v1/messages",
          model: "claude-test",
          credentialRef: cred.ref,
          messages: [{ role: "user", text: "hi" }],
        },
        agent: { idempotencyKey: "dyn-dup", mode: "build", toolNames: ["global-tool"] },
      }),
    ).rejects.toMatchObject({ code: "TOOL_REGISTRATION_INVALID" });
  });
});

describe("Port 3: runtime.subagents.subscribe() & protocol capability query", () => {
  it("emits started, settled, and continued subagent lifecycle events with fail-isolated listeners", async () => {
    const runtime = await openForInspection({
      app: APP,
      host: createMemoryHost({
        network: { model: true },
        script: {
          turns: [
            toolUseTurn("d1", "dispatch-subagent", {
              idempotencyKey: "worker-1",
              instruction: "summarize",
              tools: [],
            }),
            textTurn("child-done"),
            textTurn("parent-done"),
            textTurn("child-continued-done"),
          ],
        },
      }),
      network: { model: true },
      preset: "local-agent",
      rules: [{ source: "user", effect: "allow", match: { what: "tool" } }],
    });
    runtimes.push(runtime);
    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-test") },
    });

    const events: SubagentEvent[] = [];
    const unsubGood = runtime.subagents.subscribe((event) => events.push(event));
    const unsubBad = runtime.subagents.subscribe(() => {
      throw new Error("listener exploded");
    });

    const session = await runtime.sessions.create();
    const { collaboration } = await bound(runtime, session);
    const start = {
      protocol: "anthropic-compatible" as const,
      endpoint: "https://api.example.test/v1/messages",
      model: "claude-test",
      credentialRef: cred.ref,
      messages: [{ role: "user" as const, text: "dispatch" }],
    };
    const { run } = await runtime.startAgentRun({
      session,
      collaboration,
      start,
      agent: { idempotencyKey: "sub-sub-1", mode: "build", toolNames: ["dispatch-subagent"] },
    });
    await collectRun(run, { signal: new AbortController().signal, maxTextChars: 10_000, maxEvents: 100 });

    expect(events.map((e) => e.type)).toEqual(["started", "settled"]);
    const childHandle = events[0]!.handle;

    // Continue the settled child and verify `continued` + second `settled` fire.
    const continued = await runtime.subagents.continue({
      child: childHandle.ref,
      start: { ...start, messages: [{ role: "user", text: "follow up" }] },
      agent: { idempotencyKey: "sub-cont-1", mode: "plan", toolNames: [] },
    });
    await collectRun(continued.run, { signal: new AbortController().signal, maxTextChars: 10_000, maxEvents: 100 });
    // The continuation's `settled` lands once its step is handed back on the board (113-7 G2), as the dispatch's does.
    await vi.waitFor(() => expect(events.map((e) => e.type)).toEqual(["started", "settled", "continued", "settled"]));

    // Unsubscribe stops further delivery cleanly.
    unsubGood();
    unsubBad();
    expect(events).toHaveLength(4);
  });

  it("queries built-in and runtime-assembled protocol capabilities without probe registries", async () => {
    const builtIn = listBuiltInProtocols();
    expect(builtIn.map((p) => p.protocol)).toEqual(["anthropic-compatible", "openai-compatible", "openai-responses"]);
    expect(builtIn.find((p) => p.protocol === "anthropic-compatible")?.supportsPromptCache).toBe(true);
    expect(builtIn.find((p) => p.protocol === "anthropic-compatible")?.promptIncludesCache).toBe(false);
    expect(builtIn.find((p) => p.protocol === "openai-compatible")?.supportsPromptCache).toBe(false);
    expect(builtIn.find((p) => p.protocol === "openai-compatible")?.promptIncludesCache).toBe(true);
    expect(isSupportedProtocol("anthropic-compatible")).toBe(true);
    expect(isSupportedProtocol("openai-compatible")).toBe(true);
    expect(isSupportedProtocol("nonexistent-protocol")).toBe(false);

    const customAdapter: ProtocolAdapter = {
      protocol: "custom-wire",
      authScheme: "bearer",
      supports: ["temperature"],
      supportsPromptCache: true,
      supportsNativeContent: false,
      extraHeaders: () => ({}),
      buildBody: () => new Uint8Array(),
      createParser: () => ({ push: () => undefined, finish: () => undefined, fail: () => undefined }),
    };

    const runtime = await openForInspection({
      app: APP,
      host: createMemoryHost(),
      slots: { "model-protocol": { impl: [customAdapter] } },
    });
    runtimes.push(runtime);

    expect(runtime.models.isSupportedProtocol("custom-wire")).toBe(true);
    expect(runtime.models.isSupportedProtocol("anthropic-compatible")).toBe(true);
    expect(runtime.models.isSupportedProtocol("nope")).toBe(false);
    expect(runtime.models.protocols().find((p) => p.protocol === "custom-wire")).toEqual({
      protocol: "custom-wire",
      supports: ["temperature"],
      supportsPromptCache: true,
      supportsNativeContent: false,
      promptIncludesCache: false,
    });
  });
});

it("storage observer cleanup cannot replace a successful Host write, conflict, or pre-dispatch refusal", async () => {
  let denied = false;
  const runtime = await openForInspection({ app: APP, host: createMemoryHost(), storageGuard: {
    onWriteStart: () => () => { throw createPrologueError("CANCELLED", "discard-example"); },
    beforeWrite: () => () => { if (denied) throw createPrologueError("POLICY_DENIED", "Revoked."); },
  } });
  try {
    runtime.collections.register({ id: "devices", sensitivity: "header-only", shapeVersion: 1 });
    const records = runtime.collections.open("devices");
    const request = { id: "d", header: { name: "device" } };
    const before = runtime.ledgerFailures.length;
    expect((await records.create(request)).version).toBe(1);
    await expect(records.create(request)).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
    denied = true;
    await expect(records.update({ ...request, expectedVersion: 1 })).rejects.toMatchObject({ code: "POLICY_DENIED" });
    expect((await records.get("d"))?.version).toBe(1);
    const failures = runtime.ledgerFailures.slice(before);
    expect(failures.filter(f => f.kind === "storage-guard-cleanup-failed")).toHaveLength(3);
    expect(JSON.stringify(failures)).not.toContain("discard-example");
  } finally { await runtime.shutdown(); }
});
