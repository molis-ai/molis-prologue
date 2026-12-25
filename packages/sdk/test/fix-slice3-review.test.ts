import { describe, expect, it } from "vitest";
import { createMemoryStore } from "./support/owners.js";
import {
  createHookBus,
  createPrologueError,
  createRuntime,
  isPrologueError,
  type HookVerdict,
  type MemoryAuthority,
  type MemoryRecaller,
} from "../src/index.js";
import { isPublicErrorClean } from "../src/experimental.js";
import { mintRef, validateAppIdentity, validateExactRef } from "../src/kernel/core/index.js";
import { createEffectChain, resolvePosture } from "../src/effect-policy/core/index.js";
import { createResourceStore } from "../src/resource/core/index.js";
import {
  
  prepareCompactionMemory,
  type MemoryRowStore,
  type MemoryScopeDecisions,
  type ScopeSelection,
  type StoredMemory,
} from "../src/memory/core/index.js";
import { createRegistryStore, resolvePreset, ScopedStorage } from "../src/runtime/core/index.js";
import {
  createToolCatalog,
  createToolInvoker,
  isUnknownWriteError,
  resolveSystemTools,
} from "../src/tool/core/index.js";
import { createMemoryHost, MemoryStorage } from "../src/testing/api/index.js";

const APP = { appId: "prologue.slice3.review", appVersion: "1.0.0" };
const NOW = { wallTimeMs: 1_700_000_000_000, monotonicMs: 1_000 };

async function catchError(work: () => Promise<unknown>): Promise<unknown> {
  try {
    await work();
  } catch (error) {
    return error;
  }
  throw new Error("Expected promise to reject");
}

function catchSync(work: () => unknown): unknown {
  try {
    work();
  } catch (error) {
    return error;
  }
  throw new Error("Expected function to throw");
}

describe("Slice 3 review remediation regressions", () => {
  it("P1-1: identity validators throw real PrologueErrors and memory.recall rethrows RUNTIME_OPTIONS_INVALID", async () => {
    for (const err of [
      catchSync(() => validateAppIdentity(null)),
      catchSync(() => validateAppIdentity({ appId: "BAD ID", appVersion: "1.0.0" })),
      catchSync(() => validateExactRef({ kind: "memory", id: "../bad", revision: 1 }, "memory")),
      catchSync(() => mintRef("memory", "bad id")),
    ]) {
      expect(isPrologueError(err)).toBe(true);
      if (isPrologueError(err)) {
        expect(err.code).toBe("RUNTIME_OPTIONS_INVALID");
        expect(err.name).toBe("PrologueError");
        expect(err.safeMessage.length).toBeGreaterThan(0);
        expect(isPublicErrorClean(err)).toBe(true);
      }
    }

    const badCreate = await catchError(() =>
      createRuntime({ app: { appId: "BAD ID", appVersion: "1.0.0" }, host: createMemoryHost() }),
    );
    expect(isPrologueError(badCreate)).toBe(true);
    if (isPrologueError(badCreate)) expect(badCreate.code).toBe("RUNTIME_OPTIONS_INVALID");

    const host = createMemoryHost();
    const memoryAuthority: MemoryAuthority = {
      defaultContext: { consumer: "person", currentScene: "coding", purpose: "management" },
      authorize: async () => ({ allowed: true }),
    };
    const badRecaller: MemoryRecaller = {
      algorithm: "bad-ref",
      async recall() {
        // Trigger identity.ts validateExactRef inside recaller so memory-recall.ts:256 must rethrow via isPrologueError()
        validateExactRef({ kind: "memory", id: "bad ref id", revision: 1 }, "memory");
        return { hits: [] };
      },
    };
    const runtime = await createRuntime({
      app: APP,
      host,
      preset: "local-agent",
      memoryAuthority,
      config: {
        memory: {
          preset: "manual",
          taxonomy: {
            scenes: { values: [{ id: "coding", label: "Coding" }], default: ["coding"] },
            kinds: { values: [{ id: "fact", label: "Fact" }], default: "fact" },
            lifecycles: { values: [{ id: "lasting", label: "Lasting", retention: "persistent" }], default: "lasting" },
          },
          budgets: { maxCandidates: 8, maxScanned: 20, maxItems: 8, maxChars: 10_000, timeoutMs: 5_000 },
          matrix: {
            default: {
              actions: ["write", "read"],
              formation: [],
              read: { modes: ["task", "explicit"], algorithm: "bad-ref" },
            },
          },
        },
      },
      slots: { "memory-recaller": { impl: badRecaller } },
    });
    try {
      await runtime.memory.write({ scope: "user", owner: "alice", text: "pref", origin: "chat" });
      const err = await catchError(() =>
        runtime.memory.recall({
          receiptId: "r-bad-ref",
          scopes: [{ scope: "user", owner: "alice" }],
          text: "pref",
          readMode: "explicit",
        }),
      );
      expect(isPrologueError(err)).toBe(true);
      if (isPrologueError(err)) expect(err.code).toBe("RUNTIME_OPTIONS_INVALID");

      const refErr = await catchError(() =>
        runtime.memory.recall({
          receiptId: "r-bad-ref-2",
          scopes: [{ scope: "user", owner: "alice" }],
          references: [{ scope: "user", owner: "alice", ref: { kind: "memory", id: "bad ref id", revision: 1 } }],
          readMode: "explicit",
        }),
      );
      expect(isPrologueError(refErr)).toBe(true);
      if (isPrologueError(refErr)) expect(refErr.code).toBe("RUNTIME_OPTIONS_INVALID");
    } finally {
      await runtime.shutdown();
    }
  });

  it("Slice 2 P1-3 partner: ToolInvoker keeps writeTracker alive across afterDispatch collectResult", async () => {
    let effCount = 0;
    const effects = createEffectChain({
      newId: () => `eff-${++effCount}`,
      posture: resolvePosture({ sandbox: "workspace-write" }),
      rules: [{ source: "user", effect: "allow", kinds: ["local_write", "exec"] }],
    });
    const catalog = createToolCatalog();
    catalog.register({
      name: "owner-write",
      description: "Owner-gated write with deferred exec check",
      parameters: { type: "object", properties: {} },
      effectKind: "local_write",
      timeoutMs: 5_000,
      subjectOf: () => ({ what: "path", segments: ["a.ts"] }),
    });
    const resources = createResourceStore(() => "res-1");
    let nonce = 0;
    const invoker = createToolInvoker({
      catalog: catalog.freeze(),
      effects,
      resources,
      allowed: [],
      observation: { maxLines: 50, maxBytes: 4_000 },
      newNonce: () => `n-${++nonce}`,
      origin: () => ({ session: "s-1", run: "r-1" }),
    });

    const err = await catchError(() =>
      invoker.invoke({
        request: { name: "owner-write", args: {}, callId: "tc-1", idempotencyKey: "k-1" },
        now: NOW,
        recheck: () => true,
        run: async (call) => {
          const writeEff = await effects.prepare(
            {
              kind: "local_write",
              subject: { what: "path", segments: ["a.ts"] },
              summary: "write a.ts",
              inputFingerprint: "write-a",
              origin: { session: "s-1", run: "r-1", ...(call.callId === undefined ? {} : { toolCall: call.callId }) },
            },
            NOW,
          );
          await effects.dispatch(writeEff.ref, { recheck: () => true, run: async () => undefined });
          call.afterDispatch?.(async () => {
            const checkEff = await effects.prepare(
              {
                kind: "exec",
                subject: { what: "command", executable: "node", argv: ["-v"], executionMode: "foreground" },
                summary: "after-write check",
                inputFingerprint: "check-a",
                origin: { session: "s-1", run: "r-1" },
              },
              NOW,
            );
            await effects.dispatch(checkEff.ref, {
              recheck: () => true,
              run: async () => {
                throw createPrologueError("EFFECT_RECONCILE_REQUIRED", "Check receipt lost.");
              },
            });
            return "checked";
          });
          return "written";
        },
      }),
    );
    expect(isPrologueError(err)).toBe(true);
    expect(isUnknownWriteError(err)).toBe(true);
  });

  it("Slice 2 P1-4 sibling: prepareCompactionMemory suppresses UnhandledPromiseRejection on losing work()", async () => {
    const rejections: unknown[] = [];
    const onUnhandled = (reason: unknown) => rejections.push(reason);
    process.on("unhandledRejection", onUnhandled);
    try {
      let rejectLate!: (error: Error) => void;
      const late = new Promise<void>((_, reject) => {
        rejectLate = reject;
      });
      const controller = new AbortController();
      const outcomePromise = prepareCompactionMemory(
        {
          timeoutMs: 10_000,
          session: mintRef("session", "s-1"),
          run: mintRef("run", "r-1"),
          select: async () => late,
          form: async () => ({ operationId: "op", outcome: "skipped", items: [], extraction: { calls: 0 } }),
        },
        controller.signal,
      );
      controller.abort();
      expect(await outcomePromise).toBe("cancelled");
      rejectLate(new Error("late abort rejection"));
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(rejections).toEqual([]);
    } finally {
      process.off("unhandledRejection", onUnhandled);
    }
  });

  it("P2-1: hook errorWhy & ToolInvoker redact raw paths/secrets and invalid verdicts carry HOOK_VERDICT_UNREADABLE", async () => {
    const troubles: { readonly id: string; readonly outcome: string; readonly code?: string }[] = [];
    const bus = createHookBus({
      onDetachedTrouble: (item) =>
        troubles.push({ id: item.id, outcome: item.outcome, ...(item.code ? { code: item.code } : {}) }),
    });
    const secretText = "ENOENT: open '/Users/alice/repo/.env' with Bearer sk-live123456789012345678901234";
    bus.register({
      id: "leaky-guard",
      event: "tool-before",
      handler: () => {
        throw new Error(secretText);
      },
    });
    bus.register({
      id: "bad-detached",
      event: "tool-after",
      handler: () => JSON.parse('{"kind":"bogus"}') as HookVerdict,
    });

    const fired = await bus.fire(
      { event: "tool-before", toolName: "read", input: {} },
      { outcome: "allow", reason: "rule-allow" },
    );
    expect(fired.outcome).toBe("deny");
    expect(fired.notes[0]?.why).toBeDefined();
    expect(fired.notes[0]?.why).not.toContain("/Users/alice");
    expect(fired.notes[0]?.why).not.toContain("sk-live123456789012345678901234");

    await bus.fire(
      { event: "tool-after", toolName: "read", input: {} },
      { outcome: "allow", reason: "rule-allow" },
    );
    // Let the detached drain finish reporting before close() aborts reporting.
    await new Promise((resolve) => setTimeout(resolve, 10));
    await bus.close?.();
    expect(troubles).toEqual([{ id: "bad-detached", outcome: "failed", code: "HOOK_VERDICT_UNREADABLE" }]);

    let effCount = 0;
    const effects = createEffectChain({
      newId: () => `eff-h-${++effCount}`,
      posture: resolvePosture({ sandbox: "workspace-write" }),
      rules: [{ source: "user", effect: "allow" }],
    });
    const catalog = createToolCatalog();
    catalog.register({
      name: "r-tool",
      description: "read tool",
      parameters: { type: "object", properties: {} },
      effectKind: "read",
      timeoutMs: 5_000,
    });
    catalog.register({
      name: "w-tool",
      description: "write tool",
      parameters: { type: "object", properties: {} },
      effectKind: "local_write",
      timeoutMs: 5_000,
    });
    let nonce = 0;
    const invoker = createToolInvoker({
      catalog: catalog.freeze(),
      effects,
      resources: createResourceStore(() => "res-h"),
      allowed: [],
      observation: { maxLines: 50, maxBytes: 4_000 },
      newNonce: () => `nh-${++nonce}`,
      hooks: bus,
    });

    for (const name of ["r-tool", "w-tool"] as const) {
      const err = await catchError(() =>
        invoker.invoke({
          request: { name, args: {}, idempotencyKey: `k-${name}` },
          now: NOW,
          recheck: () => true,
          run: async () => "ok",
        }),
      );
      expect(isPrologueError(err)).toBe(true);
      if (isPrologueError(err)) {
        expect(err.code).toBe("EFFECT_NOT_AUTHORIZED");
        expect(isPublicErrorClean(err)).toBe(true);
        expect(err.safeMessage).not.toContain("/Users/alice");
        expect(err.safeMessage).not.toContain("sk-live123456789012345678901234");
      }
    }
  });

  it("P2-2: concurrent removeScope replay confirms tombstones instead of throwing MEMORY_NOT_FOUND", async () => {
    const rawStorage = new MemoryStorage(() => NOW.wallTimeMs);
    const scoped = new ScopedStorage(rawStorage, {
      app: APP,
      ownerSubjectId: "owner-1",
      runtimeInstanceId: "rt-1",
    });
    const registry = createRegistryStore<StoredMemory>({ store: scoped, kind: "memory" });

    const saved = new Map<string, { fingerprint: string; value: ScopeSelection }>();
    let getCalls = 0;
    const bothMissedPrior = Promise.withResolvers<void>();
    const releaseLoser = Promise.withResolvers<void>();
    let recordCalls = 0;

    const scopeDecisions: MemoryScopeDecisions = {
      async get(scope, operation) {
        const current = saved.get(`${scope}\0${operation}`);
        getCalls += 1;
        if (getCalls === 2) bothMissedPrior.resolve();
        if (getCalls <= 2) await bothMissedPrior.promise;
        return current;
      },
      async record(scope, operation, fingerprint, value, guard) {
        guard.beforeDispatch();
        recordCalls += 1;
        const k = `${scope}\0${operation}`;
        if (recordCalls === 1) {
          saved.set(k, { fingerprint, value });
          return { value, replayed: false };
        }
        await releaseLoser.promise;
        const existing = saved.get(k)!;
        return { value: existing.value, replayed: true };
      },
    };

    const rowStore: MemoryRowStore = {
      ...registry,
      scopeDecisions,
    };

    let nextId = 0;
    const memory = createMemoryStore({
      newId: () => `mem-${++nextId}`,
      now: async () => NOW.wallTimeMs,
      store: rowStore,
      binding: {
        appId: APP.appId,
        context: { consumer: "person", currentScene: "coding", purpose: "management" },
        authority: {
          defaultContext: { consumer: "person", currentScene: "coding", purpose: "management" },
          authorize: async () => ({ allowed: true }),
        },
        policy: {
          preset: "manual",
          taxonomy: {
            scenes: { values: [{ id: "coding", label: "Coding" }], default: ["coding"] },
            kinds: { values: [{ id: "fact", label: "Fact" }], default: "fact" },
            lifecycles: { values: [{ id: "lasting", label: "Lasting", retention: "persistent" }], default: "lasting" },
          },
          budgets: { maxCandidates: 8, maxScanned: 20, maxItems: 8, maxChars: 10_000, timeoutMs: 5_000 },
          matrix: {
            default: {
              actions: ["write", "read"],
              formation: [],
              read: { modes: ["task", "explicit"], algorithm: "keyword" },
            },
          },
        },
      },
    });

    const address = { scope: "user" as const, owner: "alice" };
    const entry = await memory.write({ ...address, text: "to remove", origin: "chat" });
    const preview = await memory.previewScope(address);

    const req = { ...address, operationId: "op-race", fingerprint: preview.fingerprint };
    const winnerPromise = memory.removeScope(req);
    const loserPromise = memory.removeScope(req);

    const winnerRemoved = await winnerPromise;
    expect(winnerRemoved).toEqual([entry.ref]);
    // Purge to Host tombstone so readScoped returns undefined -> MEMORY_NOT_FOUND while identity().tombstoned === true
    await memory.purge(entry.ref, { expectedVersion: 2, operationId: "purge-after-remove" });
    releaseLoser.resolve();

    const loserRemoved = await loserPromise;
    expect(loserRemoved).toEqual([entry.ref]);
  });

  it("P2-3: changePath rejects denied and unawaited awaiting-approval effects before acquiring Host leases", async () => {
    for (const effect of ["deny", "ask"] as const) {
      const baseHost = createMemoryHost({ files: { "a.txt": "hello\n" } });
      let leaseAttempts = 0;
      const host: typeof baseHost = {
        ...baseHost,
        async acquireLease(input) {
          leaseAttempts += 1;
          return baseHost.acquireLease(input);
        },
        async waitLease(input) {
          leaseAttempts += 1;
          return baseHost.waitLease(input);
        },
      };
      const runtime = await createRuntime({
        app: APP,
        host,
        preset: "local-agent",
        posture: { sandbox: "workspace-write" },
        rules: [{ source: "user", effect, match: { what: "path" } }],
      });
      try {
        const root = await runtime.workspace.authorize({ path: "/proj" });
        // Hold a competing lease on the target path; a denied/unapproved changePath must not wait or touch leases.
        const held = await baseHost.acquireLease({ resource: `path:${root.leaseKey}:a.txt`, ttlMs: 30_000 });
        leaseAttempts = 0;
        const mutator = runtime.createMutator({ rootRef: root.ref, mode: "build" });
        const err = await catchError(() => mutator.changePath({ path: "a.txt" }, NOW));
        expect(isPrologueError(err)).toBe(true);
        if (isPrologueError(err)) expect(err.code).toBe("EFFECT_NOT_AUTHORIZED");
        expect(leaseAttempts).toBe(0);
        await baseHost.releaseLease(held.id);
      } finally {
        await runtime.shutdown();
      }
    }
  });

  it("P2-4: runCommand cancelled during onProgress('authorized') leaves Host dispatch fence not-dispatched", async () => {
    const baseHost = createMemoryHost({
      files: { "a.txt": "ok\n" },
      commands: { echo: { exitCode: 0, stdout: "hi\n" } },
      capabilities: { "workspace.command": "present" },
    });
    let ranCommands = 0;
    let openDispatches = 0;
    const host: typeof baseHost = {
      ...baseHost,
      async openDispatch(input) {
        openDispatches += 1;
        return baseHost.openDispatch(input);
      },
      async runCommand(request, onOutput) {
        ranCommands += 1;
        return baseHost.runCommand(request, onOutput);
      },
    };
    const runtime = await createRuntime({
      app: APP,
      host,
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", kinds: ["exec"] }],
    });
    try {
      const root = await runtime.workspace.authorize({ path: "/proj" });
      const mutator = runtime.createMutator({ rootRef: root.ref, mode: "build" });
      const plan = mutator.prepareCommand({ executable: "echo", argv: ["hi"] });
      const phases: string[] = [];
      const err = await catchError(() =>
        mutator.runCommand(plan, NOW, undefined, (progress) => {
          phases.push(progress.phase);
          if (progress.phase === "authorized") {
            void mutator.abortForeground();
          }
        }),
      );
      expect(isPrologueError(err)).toBe(true);
      if (isPrologueError(err)) expect(err.code).toBe("CANCELLED");
      expect(phases).toContain("authorized");
      expect(phases).not.toContain("dispatched");
      expect(ranCommands).toBe(0);
      expect(openDispatches).toBe(0);
      const effects = (await runtime.effects.readRecovery()).effects;
      expect(effects).toHaveLength(1);
      expect(effects[0]?.state).toBe("cancelled");
      expect(runtime.effects.get(effects[0]!.ref)?.state).toBe("cancelled");
      const inspected = await runtime.effects.inspectDispatch(effects[0]!.ref);
      expect(inspected.state).toBe("not-dispatched");
    } finally {
      await runtime.shutdown();
    }
  });

  it("P2-5: no system tool blueprint (including apply_patch nested items) carries additionalProperties: false", () => {
    const tools = resolveSystemTools({ assembled: resolvePreset("local-agent") });
    const found: string[] = [];
    const walk = (value: unknown, path: string): void => {
      if (value === null || typeof value !== "object") return;
      if (Array.isArray(value)) {
        value.forEach((item, index) => walk(item, `${path}[${index}]`));
        return;
      }
      for (const [key, child] of Object.entries(value)) {
        if (key === "additionalProperties" && child === false) {
          found.push(`${path}.${key}`);
        }
        walk(child, `${path}.${key}`);
      }
    };
    for (const tool of tools) walk(tool.registration.parameters, tool.name);
    expect(found).toEqual([]);
  });

  it("Hygiene: workspace.canWrite returns false without throwing on traversal/drive paths while assertWorkspaceWritable throws ROOT_PATH_DENIED", async () => {
    const host = createMemoryHost({ files: { "src/a.ts": "1\n" } });
    const runtime = await createRuntime({
      app: APP,
      host,
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", match: { what: "path" } }],
    });
    try {
      const root = await runtime.workspace.authorize({ path: "/proj" });
      expect(runtime.workspace.canWrite(root.ref, "src/a.ts")).toBe(true);
      expect(runtime.workspace.canWrite(root.ref, "../escape.ts")).toBe(false);
      expect(runtime.workspace.canWrite(root.ref, "/etc/passwd")).toBe(false);
      expect(runtime.workspace.canWrite(root.ref, "C:/Windows/System32")).toBe(false);
      expect(runtime.workspace.canWrite(root.ref, "C:\\Windows\\win.ini")).toBe(false);
      expect(runtime.workspace.canWrite(root.ref, ".env")).toBe(false);

      const mutator = runtime.createMutator({ rootRef: root.ref, mode: "build" });
      for (const bad of ["../escape.ts", "C:/Windows/System32", "C:\\Windows\\win.ini"]) {
        const err = await catchError(() => mutator.changePath({ path: bad }, NOW));
        expect(isPrologueError(err)).toBe(true);
        if (isPrologueError(err)) expect(err.code).toBe("ROOT_PATH_DENIED");
      }
      const envErr = await catchError(() => mutator.changePath({ path: ".env" }, NOW));
      expect(isPrologueError(envErr)).toBe(true);
      if (isPrologueError(envErr)) expect(envErr.code).toBe("ROOT_PATH_PROTECTED");
    } finally {
      await runtime.shutdown();
    }
  });
});
