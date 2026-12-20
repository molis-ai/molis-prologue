import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createPrologueError } from "../src/kernel/core/index.js";
import { selectInstructions } from "../src/context/core/index.js";
import { alwaysDenies } from "../src/effect-policy/core/rules.js";
import { commandCaches } from "../src/host/plugin/node-isolation.js";
import { createNodeHost } from "../src/node.js";
import { createSurfaceRefusal, surfaceRefusalOf } from "../src/ui-control/core/index.js";
import { sendModelAttempts } from "../src/model/core/attempts.js";
import { createUsageLedger } from "../src/model/core/usage.js";
import type { ModelDispatchAttempt, ModelNetworkPort } from "../src/host/core/index.js";
import { resolveModuleConfig } from "../src/composition/core/config.js";

const dirs: string[] = [];
function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});

describe("work seam convergence contracts", () => {
  it("supports capture-password as a closed-set surface refusal reason", () => {
    const refusal = createSurfaceRefusal("capture-password", { partial: false });
    expect(refusal.code).toBe("UI_SURFACE_REFUSED");
    expect(refusal.reason).toBe("capture-password");
    expect(refusal.partial).toBe(false);
    expect(surfaceRefusalOf(refusal)?.reason).toBe("capture-password");
  });

  it("carries budgetKind, deniedBy, and reason on PrologueError", () => {
    const turns = createPrologueError("AGENT_BUDGET_EXCEEDED", "done", { budgetKind: "turns" });
    const denied = createPrologueError("EFFECT_NOT_AUTHORIZED", "no", { deniedBy: "person" });
    const idle = createPrologueError("MODEL_NETWORK_FAILED", "quiet", { reason: "idle-timeout" });
    expect(turns.budgetKind).toBe("turns");
    expect(denied.deniedBy).toBe("person");
    expect(idle.reason).toBe("idle-timeout");
  });

  it("marks instruction truncation structurally without parsing display markers", () => {
    const result = selectInstructions({
      names: ["AGENTS.md"],
      projectTrusted: true,
      maxChars: 5,
      repository: [
        { path: "AGENTS.md", text: "123456789" },
        { path: "sub/AGENTS.md", text: "ok", truncated: true },
      ],
    });
    expect(result.items[0]?.truncated).toBe(true);
    expect(result.items[0]?.truncatedBy).toBe("max-chars");
    expect(result.items[1]?.truncated).toBe(true);
    expect(result.items[1]?.truncatedBy).toBe("host-read-limit");
  });

  it("hard-denies path effects touching .git segments", () => {
    expect(alwaysDenies({ what: "path", segments: [".git", "hooks", "pre-commit"] })).toBe(true);
    expect(alwaysDenies({ what: "path", segments: ["packages", "app", ".git", "config"] })).toBe(true);
    expect(alwaysDenies({ what: "path", segments: ["src", "index.ts"] })).toBe(false);
  });

  it("rejects commandCaches overlapping store with case-variant paths while keeping PATH caches permitted", () => {
    const root = tempDir("prologue-cache-");
    const store = join(root, "store");
    const clean = join(root, "clean-cache");
    mkdirSync(store, { recursive: true });
    mkdirSync(clean, { recursive: true });

    if (process.platform === "darwin" || process.platform === "win32") {
      expect(() => commandCaches([store.toUpperCase()], store)).toThrow();
    } else {
      expect(() => commandCaches([store], store)).toThrow();
    }
    expect(commandCaches([clean], store)).toHaveLength(1);
  });

  it("resolves optional config.model.idleTimeoutMs without changing default timeoutMs", () => {
    const base = resolveModuleConfig({});
    expect(base.model.idleTimeoutMs).toBeUndefined();
    const custom = resolveModuleConfig({ model: { idleTimeoutMs: 4200.9 } });
    expect(custom.model.idleTimeoutMs).toBe(4200);
  });

  it("preserves route and fallbackIndex across retries of a fallback target", async () => {
    const attempts: ModelDispatchAttempt[] = [];
    let callNum = 0;
    const host: ModelNetworkPort = {
      async prepareModelNetwork() {
        return { id: `h-${++callNum}` };
      },
      async executeModelNetwork(input) {
        if (input.modelAttempt) attempts.push(input.modelAttempt);
        if (callNum <= 3) {
          throw createPrologueError("MODEL_HTTP_ERROR", "retry me", { status: 503, retryable: true });
        }
        input.onFrame('{"ok":true}');
        return "completed";
      },
      async cancelModelNetwork() {},
      async inspectModelNetwork() {
        return { status: "failed", dispatched: false, retryable: true, retryAfterMs: 0 };
      },
    };
    await sendModelAttempts({
      start: {
        protocol: "openai-compatible",
        endpoint: "https://primary.example/v1/chat/completions",
        model: "m-primary",
        messages: [],
        idleTimeoutMs: 1234,
        fallback: [{ protocol: "openai-compatible", endpoint: "https://fb.example/v1/chat/completions", model: "m-fb" }],
      },
      primary: { protocol: "openai-compatible", endpoint: "https://primary.example/v1/chat/completions", model: "m-primary" },
      host,
      usage: createUsageLedger(),
      retry: { policy: { maxAttempts: 2, baseDelayMs: 0, maxDelayMs: 0 }, random: { next: () => 0, nextBelow: () => 0 } },
      now: async () => ({ wallTimeMs: 1000, monotonicMs: 1000 }),
      emit: () => {},
      prepare: (_target, emit) => ({
        attachments: [],
        wired: {
          body: new Uint8Array(),
          authScheme: "none",
          extraHeaders: {},
          parser: {
            push: () => {},
            finish: () => emit({ type: "completed" }),
            fail: (error: unknown) => emit({ type: "failed", error: error as ReturnType<typeof createPrologueError> }),
          },
        },
      }),
      setHandle: () => {},
      cancelled: () => false,
      subscribe: () => () => {},
    });
    expect(attempts.map((a) => ({ kind: a.kind, route: a.route, fallbackIndex: a.fallbackIndex }))).toEqual([
      { kind: "first", route: "primary", fallbackIndex: undefined },
      { kind: "retry", route: "primary", fallbackIndex: undefined },
      { kind: "fallback", route: "fallback", fallbackIndex: 0 },
      { kind: "retry", route: "fallback", fallbackIndex: 0 },
    ]);
  });

  it("reports idle-timeout structurally and never fires onDispatched on ECONNREFUSED", async () => {
    const storageRoot = tempDir("prologue-idle-");
    const host = createNodeHost({ storageRoot });
    host.allowNetwork({ model: true, loopback: true });

    // ECONNREFUSED must NOT fire onDispatched.
    const deadServer = createServer();
    await new Promise<void>((r) => deadServer.listen(0, "127.0.0.1", r));
    const deadPort = (deadServer.address() as { port: number }).port;
    await new Promise<void>((r) => deadServer.close(() => r()));

    let refusedDispatched = 0;
    const h1 = await host.prepareModelNetwork({
      channel: "model",
      endpoint: `http://127.0.0.1:${deadPort}/v1/chat/completions`,
      body: new Uint8Array([123, 125]),
      timeoutMs: 1000,
      authScheme: "none",
    });
    await expect(host.executeModelNetwork({
      handle: h1,
      onDispatched: () => { refusedDispatched++; },
      onFrame: () => {},
    })).rejects.toThrow();
    expect(refusedDispatched).toBe(0);

    // Slow stream must fire onDispatched once and flag idleTimedOut + reason: "idle-timeout".
    const server = createServer((_req, res) => {
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write("data: hi\n\n");
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const port = (server.address() as { port: number }).port;
    try {
      let slowDispatched = 0;
      const h2 = await host.prepareModelNetwork({
        channel: "model",
        endpoint: `http://127.0.0.1:${port}/v1/chat/completions`,
        body: new Uint8Array([123, 125]),
        timeoutMs: 5000,
        idleTimeoutMs: 60,
        authScheme: "none",
      });
      let caught: unknown;
      try {
        await host.executeModelNetwork({
          handle: h2,
          onDispatched: () => { slowDispatched++; },
          onFrame: () => {},
        });
      } catch (err) {
        caught = err;
      }
      expect(slowDispatched).toBe(1);
      expect((caught as { reason?: string })?.reason).toBe("idle-timeout");
      expect((await host.inspectModelNetwork(h2)).idleTimedOut).toBe(true);
    } finally {
      await new Promise<void>((r) => server.close(() => r()));
    }
  });
});
