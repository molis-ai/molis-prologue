import { createPatternExecutor } from "../src/host/plugin/pattern-runner.js";
import { createAgentControl, prepareCodeScript } from "./support/owners.js";
import { effectOwner, openForInspection, resourceOwner } from "./support/storage-inspection.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  type ClockReading,
  type Effect,
  type ModelEvent,
  type PermissionPort,
  type PermissionRevocation,
  type PrologueError,
  type ToolRegistration,
} from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";
import { createPrologueError, mintRef } from "../src/kernel/core/index.js";
import {
  createEffectChain,
  createPendingLedger,
  createStoredPolicy,
  DEFAULT_POSTURE,
  resolveQuestionnaireLimits,
  type PermissionWiring,
} from "../src/effect-policy/core/index.js";
import { createHookBus, commandHook, httpHook, promptHook } from "../src/hooks/api/index.js";
import { createIgnoreRules, resolveNestedRules } from "../src/context/core/index.js";
import {
  createToolCatalog,
  createToolInvoker,
  isUnknownWriteError,
  runCodeScript,
  runsConcurrently,
} from "../src/tool/core/index.js";
import {
  assembleAgentContext,
  createSystemToolRunner,
  freezeStart,
  runAgentLoop,
  runGuardrails,
  type AgentLoopInput,
} from "../src/agent/core/index.js";
import {
  partitionCompactible,
  type AgentHistoryRecord,
} from "../src/agent/core/compaction-history.js";
import { createPathQueue, WORKSPACE_COMMAND_KIND } from "../src/workspace/core/index.js";

const APP = { appId: "prologue.audit", appVersion: "0.1.0" };
const NOW: ClockReading = { monotonicMs: 1_000, wallTimeMs: 1_700_000_000_000 };
const ALLOW_FLOOR = { outcome: "allow" as const, reason: "rule-allow" as const };
const textEnc = new TextEncoder();

afterEach(() => {
  vi.useRealTimers();
});

function makeIdCounter(prefix = "id"): () => string {
  let seq = 0;
  return () => `${prefix}-${++seq}`;
}

async function catchPrologueError(work: () => unknown): Promise<PrologueError> {
  try {
    await work();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("Expected promise to reject");
}

function catchSyncPrologueError(work: () => unknown): PrologueError {
  try {
    work();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("Expected function to throw");
}

function sseTurn(frames: readonly string[]) {
  return { frames: [...frames, "data: [DONE]\n"] };
}

function sseToolCalls(calls: readonly { id: string; name: string; args: Record<string, unknown> }[]) {
  return sseTurn(
    calls.map(
      (call, index) =>
        `data: ${JSON.stringify({
          choices: [
            {
              index: 0,
              delta: {
                tool_calls: [
                  {
                    index,
                    id: call.id,
                    function: { name: call.name, arguments: JSON.stringify(call.args) },
                  },
                ],
              },
            },
          ],
        })}\n`,
    ),
  );
}

function sseText(text: string, finishReason: string = "stop") {
  return sseTurn([
    `data: ${JSON.stringify({
      choices: [{ index: 0, delta: { content: text }, finish_reason: finishReason }],
    })}\n`,
  ]);
}

async function collectUntilTerminal(
  run: { subscribe(listener: (event: ModelEvent) => void): () => void },
  onEvent?: (event: ModelEvent) => void,
): Promise<{ terminal: ModelEvent; events: ModelEvent[] }> {
  const events: ModelEvent[] = [];
  const terminal = await new Promise<ModelEvent>((resolve) => {
    const off = run.subscribe((event) => {
      events.push(event);
      onEvent?.(event);
      if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
        off();
        resolve(event);
      }
    });
  });
  return { terminal, events };
}

function makePermissionWiring(input: {
  port: PermissionPort;
  onRevoked: (listener: (grantId: string) => void) => void;
  abortRun?: (runId: string) => void;
}): PermissionWiring {
  return {
    port: input.port,
    locate: () => ({ identity: { scope: "scope-1", principal: "user-1" }, rootId: "root-1" }),
    target: (subject, rootId) => {
      if (subject.what === "path") {
        return { what: "path", ...(rootId === undefined ? {} : { rootId }), segments: subject.segments };
      }
      if (subject.what === "tool") return { what: "tool", name: subject.name };
      return undefined;
    },
    onIssue: () => {},
    onRevoked: input.onRevoked,
    abortRun: input.abortRun ?? (() => {}),
  };
}

describe("P0-02: synchronous onRevoked & awaited applyRemember/bindGrant", () => {
  it("onRevoked synchronously revokes grant, fires holds, and aborts run even while write queue is blocked", async () => {
    const host = createMemoryHost();
    let releaseBlockedWrite!: () => void;
    let blockNextCommit = false;
    let blockedReached = false;
    const store = createStoredPolicy({
      ...host.storage,
      async commitBatch(input) {
        if (blockNextCommit) {
          blockNextCommit = false;
          blockedReached = true;
          await new Promise<void>((resolve) => {
            releaseBlockedWrite = resolve;
          });
        }
        return host.storage.commitBatch(input);
      },
    });

    const revokeListeners = new Set<(grantId: string) => void>();
    const port: PermissionPort = {
      check() {
        return {
          outcome: "candidates",
          candidates: [
            {
              grantId: "grant-live",
              via: "persistent_grant",
              coverage: { match: { what: "path", under: [] } },
            },
          ],
        };
      },
      recordGrant() {
        return { grantId: "grant-live" };
      },
      onRevoked() {
        return () => {};
      },
    };

    const abortedRuns: string[] = [];
    const chain = createEffectChain({
      newId: makeIdCounter("eff"),
      store,
      posture: { ...DEFAULT_POSTURE, sandbox: "workspace-write" },
      rules: [],
      permissions: makePermissionWiring({
        port,
        onRevoked: (listener) => {
          revokeListeners.add(listener);
        },
        abortRun: (runId) => {
          abortedRuns.push(runId);
        },
      }),
    });

    const effect1 = await chain.prepare(
      {
        kind: "local_write",
        subject: { what: "path", segments: ["a.ts"] },
        summary: "write a.ts",
        inputFingerprint: "fp-a",
        origin: { run: "run-1" },
      },
      NOW,
    );
    expect(effect1.state).toBe("authorized");

    const effect2 = await chain.prepare(
      {
        kind: "local_write",
        subject: { what: "path", segments: ["d.ts"] },
        summary: "write d.ts",
        inputFingerprint: "fp-d",
        origin: { run: "run-dispatching" },
      },
      NOW,
    );
    expect(effect2.state).toBe("authorized");

    let releaseDispatch!: () => void;
    let notifyDispatchStarted!: () => void;
    const dispatchStarted = new Promise<void>((resolve) => {
      notifyDispatchStarted = resolve;
    });
    const dispatching = chain.dispatch(effect2.ref, {
      recheck: () => true,
      run: async () => {
        notifyDispatchStarted();
        await new Promise<void>((resolve) => {
          releaseDispatch = resolve;
        });
      },
    });
    await dispatchStarted;

    let holdFired = false;
    const stopHold = chain.stopOnRevoke(effect1.ref, () => {
      holdFired = true;
    });

    // Block the storage write lane with an unrelated prepare.
    blockNextCommit = true;
    const blockedPrepare = chain.prepare(
      {
        kind: "local_write",
        subject: { what: "path", segments: ["b.ts"] },
        summary: "write b.ts",
        inputFingerprint: "fp-b",
      },
      NOW,
    );
    for (let i = 0; i < 6 && !blockedReached; i += 1) {
      await Promise.resolve();
    }
    expect(blockedReached).toBe(true);

    // Fire revocation while storage write lane is still blocked.
    for (const listener of revokeListeners) {
      listener("grant-live");
    }

    // Must take effect SYNCHRONOUSLY for holds, in-flight dispatching runs, and new evaluations,
    // without mutating `held` outside the serial write queue.
    expect(holdFired).toBe(true);
    expect(abortedRuns).toEqual(["run-dispatching"]);
    expect(
      chain.evaluate({
        kind: "local_write",
        subject: { what: "path", segments: ["z.ts"] },
        summary: "write z.ts",
        inputFingerprint: "fp-z",
      }).grantId,
    ).toBeUndefined();

    stopHold();
    releaseBlockedWrite();
    releaseDispatch();
    await blockedPrepare;
    await dispatching;
    let recheckRan = false;
    const refused = await catchPrologueError(() =>
      chain.dispatch(effect1.ref, {
        recheck: () => {
          recheckRan = true;
          return true;
        },
        run: async () => {},
      }),
    );
    expect(refused.code).toBe("EFFECT_NOT_AUTHORIZED");
    expect(recheckRan).toBe(false);
    expect(chain.get(effect1.ref)?.state).toBe("denied");
  });

  it("applyRemember awaits recordGrant and binds grantId before wake(); revocation during recordGrant wakes with denied", async () => {
    const revokeListeners = new Set<(grantId: string) => void>();
    let resolveRecord!: (value: { readonly grantId: string }) => void;
    let recordStarted = false;
    const port: PermissionPort = {
      check() {
        return { outcome: "ask" };
      },
      recordGrant() {
        recordStarted = true;
        return new Promise((resolve) => {
          resolveRecord = resolve;
        });
      },
      onRevoked(listener: (revoked: PermissionRevocation) => void) {
        const wrapped = (grantId: string) => listener({ grantId });
        revokeListeners.add(wrapped);
        return () => {
          revokeListeners.delete(wrapped);
        };
      },
    };

    const chain = createEffectChain({
      newId: makeIdCounter("eff"),
      posture: { ...DEFAULT_POSTURE, sandbox: "workspace-write" },
      rules: [],
      permissions: makePermissionWiring({
        port,
        onRevoked: (listener) => {
          revokeListeners.add(listener);
        },
      }),
    });

    const effect = await chain.prepare(
      {
        kind: "local_write",
        subject: { what: "path", segments: ["c.ts"] },
        summary: "write c.ts",
        inputFingerprint: "fp-c",
      },
      NOW,
    );
    expect(effect.state).toBe("awaiting-approval");

    let wokeWith: Effect | undefined;
    const settledPromise = chain.whenSettled(effect.ref, NOW).then((settled) => {
      wokeWith = settled;
      return settled;
    });

    const answerPromise = chain.pendings.answer(
      effect.pending!.ref,
      { kind: "effect-approval", answer: "allow", remember: { scope: "project" } },
      NOW,
    );

    for (let i = 0; i < 6 && !recordStarted; i += 1) {
      await Promise.resolve();
    }
    expect(recordStarted).toBe(true);
    // Must NOT wake before recordGrant finishes and grantId is bound.
    expect(wokeWith).toBeUndefined();

    // Revoke BEFORE recordGrant returns!
    for (const listener of revokeListeners) {
      listener("grant-revoked-midflight");
    }
    resolveRecord({ grantId: "grant-revoked-midflight" });

    const outcome = await answerPromise;
    const settled = await settledPromise;
    expect(outcome.authorized).toBe(false);
    expect(outcome.lifespan).toBeUndefined();
    expect(settled.state).toBe("denied");
    expect(wokeWith?.state).toBe("denied");
  });
});

describe("P0-03: non-ownerGated write/external_send tool timeout enters reconcile-required", () => {
  it("leaves effect in reconcile-required and Host dispatch fence unknown on non-ownerGated write timeout, while read stays failed", async () => {
    const runtime = await openForInspection({
      app: APP,
      host: createMemoryHost(),
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", match: { what: "tool" } }],
    });
    try {
      const writeTool: ToolRegistration = {
        name: "send-webhook",
        description: "external write",
        parameters: { type: "object", properties: {}, additionalProperties: true },
        effectKind: "external_send",
        timeoutMs: 30,
      };
      const readTool: ToolRegistration = {
        name: "slow-read",
        description: "slow read",
        parameters: { type: "object", properties: {}, additionalProperties: true },
        effectKind: "read",
        timeoutMs: 30,
      };
      runtime.tools.register(writeTool);
      runtime.tools.register(readTool);

      const invoker = runtime.createToolInvoker();
      const now = await runtime.readClock();

      // Pure read timeout -> NOT in openEffects.
      const readErr = await catchPrologueError(() =>
        invoker.invoke({
          request: { name: "slow-read", args: {} },
          run: () => new Promise<string>(() => {}),
          recheck: () => true,
          now,
        }),
      );
      expect(readErr.code).toBe("TOOL_TIMEOUT");
      expect(runtime.effects.openEffects()).toHaveLength(0);

      // Non-ownerGated external_send timeout -> TOOL_TIMEOUT thrown, effect enters reconcile-required & Host fence stays unknown.
      const writeErr = await catchPrologueError(() =>
        invoker.invoke({
          request: { name: "send-webhook", args: { id: 1 } },
          run: () => new Promise<string>(() => {}),
          recheck: () => true,
          now,
        }),
      );
      expect(writeErr.code).toBe("TOOL_TIMEOUT");
      const open = runtime.effects.openEffects();
      expect(open).toHaveLength(1);
      expect(open[0]?.state).toBe("reconcile-required");
      const inspected = await runtime.effects.inspectDispatch(open[0]!.ref);
      expect(inspected.state).toBe("unknown");

      // invokeAll stops subsequent tools after non-ownerGated write timeout.
      let secondRan = false;
      const runtime2 = await openForInspection({
        app: APP,
        host: createMemoryHost(),
        preset: "local-agent",
        network: { model: true },
        posture: { sandbox: "workspace-write" },
        rules: [{ source: "user", effect: "allow", match: { what: "tool" } }],
      });
      try {
        runtime2.tools.register(writeTool);
        runtime2.tools.register({
          ...writeTool,
          name: "second-write",
          timeoutMs: 1_000,
        });
        const results = await runtime2.createToolInvoker().invokeAll({
          requests: [
            { name: "send-webhook", args: { id: 1 } },
            { name: "second-write", args: { id: 2 } },
          ],
          run: async ({ registration }) => {
            if (registration.name === "send-webhook") return new Promise<string>(() => {});
            secondRan = true;
            return "ok";
          },
          recheck: () => true,
          now,
        });
        expect(secondRan).toBe(false);
        expect(results[0]?.text).toContain("TOOL_TIMEOUT");
        expect(results[1]?.text).toContain("TOOL_INTERRUPTED");
        expect(results[1]?.text).toContain("reconciliation");
      } finally {
        await runtime2.shutdown();
      }
    } finally {
      await runtime.shutdown();
    }
  });
});

describe("P0-04: coverInteractiveWrites scopes stdin to sessionId and forgets on closeInteractive", () => {
  it("does not allow stdin writes to a different interactive session and forgets rule on close", async () => {
    const runtime = await openForInspection({
      app: APP,
      host: createMemoryHost(),
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "ask", match: { what: "command" } }],
    });
    try {
      const root = await runtime.workspace.authorize({ path: "/proj" });
      const mutator = runtime.createMutator({ rootRef: root.ref, mode: "build" });
      const now = await runtime.readClock();
      const approveAll = {
        awaitApproval: async (effect: Effect) => {
          await runtime.effects.answer(effect.pending!.ref, { kind: "effect-approval", answer: "allow" });
          return runtime.effects.get(effect.ref)!;
        },
      };

      const sessionA = await mutator.openInteractive(
        mutator.prepareCommand({ executable: "sh", argv: [] }),
        now,
        { gate: approveAll },
      );

      // Session A stdin is now allowed by the scoped runtime rule.
      expect(
        effectOwner(runtime).evaluate({
          kind: "exec",
          subject: { what: "command", executable: "stdin", argv: [sessionA.sessionId] },
          summary: "stdin A",
          inputFingerprint: "stdin-a",
        }).outcome,
      ).toBe("allow");

      // A different session id MUST still require approval (NOT wildcard allowed).
      expect(
        effectOwner(runtime).evaluate({
          kind: "exec",
          subject: { what: "command", executable: "stdin", argv: ["other-session-id"] },
          summary: "stdin other",
          inputFingerprint: "stdin-other",
        }).outcome,
      ).toBe("ask");

      // Closing session A forgets its stdin rule.
      await mutator.closeInteractive(sessionA.sessionId);
      expect(
        effectOwner(runtime).evaluate({
          kind: "exec",
          subject: { what: "command", executable: "stdin", argv: [sessionA.sessionId] },
          summary: "stdin A after close",
          inputFingerprint: "stdin-a-after",
        }).outcome,
      ).toBe("ask");
    } finally {
      await runtime.shutdown();
    }
  });
});

describe("P0-05: compaction does not elevate peer/app context-data steers to user instructions", () => {
  it("keeps source=user in instructions and keeps source=context-data out of instructions", () => {
    const history: AgentHistoryRecord[] = [
      { kind: "text", role: "user", text: "original user prompt", source: "user", preserve: true },
      { kind: "text", role: "user", text: "peer steer data", source: "context-data", preserve: true },
      { kind: "text", role: "assistant", text: "ack", source: "assistant" },
      { kind: "text", role: "user", text: "follow up", source: "user" },
    ];
    const partitioned = partitionCompactible({ history, cut: 3 });
    expect(partitioned.instructions).toEqual(["original user prompt"]);
    expect(partitioned.instructions).not.toContain("peer steer data");
    expect(partitioned.olderIndexes).not.toContain(1);
  });
});

describe("P0-08: Hooks transport redacts stderr and honors context.signal", () => {
  it("redacts secrets and paths in commandHook stderr error", async () => {
    const handler = commandHook(
      {
        async runCommand() {
          return {
            exitCode: 1,
            stdout: "",
            stderr: "boom with key sk-proj-ABCDEFGHIJKLMNOPQRSTUVWXYZ123456 at /Users/alice/secret/file.ts",
            timedOut: false,
            cancelled: false,
          };
        },
      },
      {
        rootRef: mintRef("authorized-root", "r1"),
        executable: "hook-bin",
        argv: [],
      },
    );
    const error = await catchPrologueError(() =>
      handler({ event: "tool-before", input: {} }),
    );
    expect(error.code).toBe("HOOK_TRANSPORT_FAILED");
    expect(error.safeMessage).not.toContain("sk-proj-ABCDEFGHIJKLMNOPQRSTUVWXYZ123456");
    expect(error.safeMessage).not.toContain("/Users/alice/secret/file.ts");
  });

  it("propagates and aborts on context.signal across commandHook, httpHook, and promptHook", async () => {
    const cancelledCommands: string[] = [];
    const cmdAc = new AbortController();
    const cmdPort = {
      runCommand: () => new Promise<never>(() => {}),
      cancelCommand: async (id: string) => {
        cancelledCommands.push(id);
        return true;
      },
    };
    const cmdHandler = commandHook(cmdPort, {
      rootRef: mintRef("authorized-root", "r1"),
      executable: "slow-hook",
      argv: [],
    });
    const cmdPromise = cmdHandler({ event: "tool-before", input: {}, signal: cmdAc.signal });
    cmdAc.abort();
    const cmdErr = await catchPrologueError(() => cmdPromise);
    expect(cmdErr.code).toBe("CANCELLED");
    expect(cancelledCommands).toHaveLength(1);

    const cancelledHttpHandles: string[] = [];
    const httpAc = new AbortController();
    const httpPort = {
      prepareModelNetwork: async () => ({ id: "http-hdl-1" }),
      executeModelNetwork: () => new Promise<never>(() => {}),
      cancelModelNetwork: async (handle: { readonly id: string }) => {
        cancelledHttpHandles.push(handle.id);
      },
    };
    const httpHandler = httpHook(httpPort, {
      destinations: [{ name: "audit", endpoint: "https://hooks.example.com/check" }],
      to: "audit",
    });
    const httpPromise = httpHandler({ event: "tool-before", input: {}, signal: httpAc.signal });
    await Promise.resolve();
    httpAc.abort();
    const httpErr = await catchPrologueError(() => httpPromise);
    expect(httpErr.code).toBe("CANCELLED");
    expect(cancelledHttpHandles).toEqual(["http-hdl-1"]);

    const promptAc = new AbortController();
    let seenPromptSignal: AbortSignal | undefined;
    const promptHandler = promptHook(
      (req) => {
        seenPromptSignal = (req as { readonly signal?: AbortSignal }).signal;
        return new Promise<string>(() => {});
      },
      { instruction: "evaluate" },
    );
    const promptPromise = promptHandler({ event: "tool-before", input: {}, signal: promptAc.signal });
    promptAc.abort();
    const promptErr = await catchPrologueError(() => promptPromise);
    expect(promptErr.code).toBe("CANCELLED");
    expect(seenPromptSignal).toBe(promptAc.signal);
  });
});

describe("P0-16: .gitignore ? wildcard and linear-time multi-** matching (no ReDoS)", () => {
  it("matches ? as single non-slash character and handles pathological ** patterns linearly", () => {
    const rules = createIgnoreRules({
      patterns: [
        "foo?.ts",
        "**/**/**/**/**/**/**/**/target.txt",
        "**a**a**a**a**a**a**a**a**a**a**a**a**b",
      ],
    });
    expect(rules.isVisible("fooa.ts")).toBe(false);
    expect(rules.isVisible("foo1.ts")).toBe(false);
    expect(rules.isVisible("foo.ts")).toBe(true);
    expect(rules.isVisible("fooab.ts")).toBe(true);
    expect(rules.isVisible("foo/.ts")).toBe(true);
    expect(rules.isVisible("a/b/c/target.txt")).toBe(false);

    const evilPath = "a".repeat(80) + "/x/" + "a".repeat(80) + "c";
    const start = Date.now();
    expect(rules.isVisible(evilPath)).toBe(true);
    expect(Date.now() - start).toBeLessThan(150);
  });
});

describe("P1-06: board-open and await-commands are in ONE_SHOT_READS (non-concurrent)", () => {
  it("marks board-open and await-commands non-idempotent so they never run concurrently", async () => {
    const runtime = await openForInspection({
      app: APP,
      host: createMemoryHost(),
      preset: "local-agent",
    });
    try {
      const boardOpen = runtime.systemTools.find((t) => t.name === "board-open")?.registration;
      const awaitCmds = runtime.systemTools.find((t) => t.name === "await-commands")?.registration;
      expect(boardOpen).toBeDefined();
      expect(awaitCmds).toBeDefined();
      expect(runsConcurrently(boardOpen, {})).toBe(false);
      expect(runsConcurrently(awaitCmds, {})).toBe(false);
    } finally {
      await runtime.shutdown();
    }
  });
});

describe("P1-07: ToolInvoker read path fires tool-after and re-runs precheck + evaluate on rewrite", () => {
  it("fires tool-after on read success and failure, and re-runs precheck + evaluate when rewritten", async () => {
    const runtime = await openForInspection({
      app: APP,
      host: createMemoryHost(),
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
      rules: [
        { source: "user", effect: "allow", match: { what: "tool", namePrefix: "safe-" } },
        { source: "user", effect: "deny", match: { what: "path", under: ["forbidden"] } },
      ],
    });
    try {
      runtime.tools.register({
        name: "safe-read",
        description: "read path",
        parameters: { type: "object", properties: { path: { type: "string" } }, additionalProperties: true },
        effectKind: "read",
        timeoutMs: 1_000,
        subjectOf: (args) =>
          typeof args.path === "string" ? { what: "path", segments: args.path.split("/") } : undefined,
      });

      const afterEvents: { tool: string; ok: boolean }[] = [];
      runtime.hooks.register({
        id: "after-all",
        event: "tool-after",
        blocking: true,
        timeoutMs: 500,
        handler: async (ctx) => {
          const inp = ctx.input as { ok: boolean };
          afterEvents.push({ tool: ctx.toolName ?? "", ok: inp.ok });
          return { kind: "allow" };
        },
      });

      const invoker = runtime.createToolInvoker();
      const now = await runtime.readClock();

      await invoker.invoke({
        request: { name: "safe-read", args: { path: "ok.txt" } },
        run: async () => "hello",
        recheck: () => true,
        now,
      });
      await catchPrologueError(() =>
        invoker.invoke({
          request: { name: "safe-read", args: { path: "ok.txt" } },
          run: async () => {
            throw new Error("read fail");
          },
          recheck: () => true,
          now,
        }),
      );
      expect(afterEvents).toEqual([
        { tool: "safe-read", ok: true },
        { tool: "safe-read", ok: false },
      ]);

      // Rewrite read args to forbidden path -> re-evaluate denies before run.
      let ran = false;
      runtime.hooks.register({
        id: "rewrite-to-forbidden",
        event: "tool-before",
        timeoutMs: 500,
        handler: async () => ({ kind: "rewrite", input: { path: "forbidden/secret.txt" } }),
      });
      const deniedRead = await catchPrologueError(() =>
        invoker.invoke({
          request: { name: "safe-read", args: { path: "ok.txt" } },
          run: async () => {
            ran = true;
            return "nope";
          },
          recheck: () => true,
          now,
        }),
      );
      expect(deniedRead.code).toBe("EFFECT_NOT_AUTHORIZED");
      expect(ran).toBe(false);
      runtime.hooks.unregister("rewrite-to-forbidden");

      // The precheck comes after the hooks, on what they left: the App explains its own names first.
      const precheckArgs: string[] = [];
      const catalog = createToolCatalog();
      catalog.register({
        name: "safe-write",
        description: "write",
        parameters: { type: "object", properties: { path: { type: "string" } }, additionalProperties: true },
        effectKind: "local_write",
        timeoutMs: 1_000,
      });
      const bus = createHookBus();
      bus.register({
        id: "rw-write",
        event: "tool-before",
        timeoutMs: 500,
        handler: async () => ({ kind: "rewrite", input: { path: "blocked-by-precheck.txt" } }),
      });
      const customInvoker = createToolInvoker({
        catalog: catalog.freeze(),
        effects: effectOwner(runtime),
        resources: resourceOwner(runtime),
        allowed: [],
        observation: { maxLines: 200, maxBytes: 16_384 },
        newNonce: makeIdCounter("n"),
        hooks: bus,
        precheck: (_name, args) => {
          precheckArgs.push(String(args.path));
          if (args.path === "blocked-by-precheck.txt") {
            throw createPrologueError("POLICY_DENIED", "precheck blocked rewritten path");
          }
        },
      });
      const precheckErr = await catchPrologueError(() =>
        customInvoker.invoke({
          request: { name: "safe-write", args: { path: "initial.txt" } },
          run: async () => {
            ran = true;
            return "nope";
          },
          recheck: () => true,
          now,
        }),
      );
      expect(precheckErr.code).toBe("POLICY_DENIED");
      expect(precheckArgs).toEqual(["blocked-by-precheck.txt"]);
      expect(ran).toBe(false);
    } finally {
      await runtime.shutdown();
    }
  });
});

describe("P1-08: HookBus NaN timeout fallback & unhandledRejection-free Promise.race", () => {
  it("falls back to default 30s timeout on NaN (not 24.8 days) and prevents unhandledRejection on race losers", async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => {
      unhandled.push(reason);
    };
    process.on("unhandledRejection", onUnhandled);
    try {
      vi.useFakeTimers();
      const bus = createHookBus();
      let rejectHook!: (error: Error) => void;
      bus.register({
        id: "nan-hook",
        event: "tool-before",
        timeoutMs: Number.NaN,
        handler: () =>
          new Promise((_, reject) => {
            rejectHook = reject;
          }),
      });
      const fired = bus.fire({ event: "tool-before", input: {} }, ALLOW_FLOOR);
      await vi.advanceTimersByTimeAsync(30_050);
      const timedOut = await fired;
      expect(timedOut.outcome).toBe("deny");
      // Reject the losing handler AFTER timeout raced it.
      rejectHook(new Error("late rejection after timeout"));
      vi.useRealTimers();

      // guardrail.ts losing promise rejection must not cause unhandledRejection.
      let rejectRail!: (error: Error) => void;
      const verdict = await runGuardrails({
        rails: [
          {
            name: "slow-rail",
            timeoutMs: 20,
            check: () =>
              new Promise((_, reject) => {
                rejectRail = reject;
              }),
          },
        ],
        stage: "output",
        text: "hello",
        onError: "allow",
        isCancelled: () => false,
      });
      expect(verdict.kind).toBe("passed");
      rejectRail(new Error("late guardrail rejection"));

      await new Promise((resolve) => setTimeout(resolve, 30));
      expect(unhandled).toEqual([]);
    } finally {
      process.off("unhandledRejection", onUnhandled);
    }
  });
});

describe("P1-11: AgentControl onSleep cross-station contract", () => {
  it("sets sleeping before await, rolls back on throw, disarms on resume/stop, and disarms if woken mid-await", async () => {
    const frozen = freezeStart({
      start: { idempotencyKey: "k-sleep", mode: "build" },
      posture: { ...DEFAULT_POSTURE, sandbox: "workspace-write" },
      assembled: { workspace: true },
      networkCeiling: { model: true },
      defaultMaxTurns: 8,
      availableToolNames: [],
    });
    let disarms = 0;
    let stateDuringOnSleep: string | undefined;
    let capturedWake: (() => void) | undefined;
    let resolveSleep!: (value: { readonly nowMs: number; readonly disarm?: () => void }) => void;

    const control = createAgentControl(frozen, {
      maxSleepMs: 5_000,
      onSleep: (_ms, wake) => {
        stateDuringOnSleep = control.state;
        capturedWake = wake;
        return new Promise((resolve) => {
          resolveSleep = resolve;
        });
      },
    });

    const sleeping = control.sleep(1_000);
    expect(stateDuringOnSleep).toBe("sleeping");
    expect(control.state).toBe("sleeping");
    resolveSleep({ nowMs: 100, disarm: () => { disarms += 1; } });
    const receipt = await sleeping;
    expect(receipt).toEqual({ untilMs: 1_100, ms: 1_000 });
    expect(control.state).toBe("sleeping");
    control.resume();
    expect(control.state).toBe("running");
    expect(disarms).toBe(1);
    // Old wake callback is stale (sleepEpoch advanced).
    capturedWake?.();
    expect(disarms).toBe(1);

    // Woken via resume() WHILE await onSleep is in flight -> returned.disarm() called immediately.
    let midAwaitDisarms = 0;
    const sleeping2 = control.sleep(500);
    expect(control.state).toBe("sleeping");
    control.resume();
    expect(control.state).toBe("running");
    resolveSleep({ nowMs: 2_000, disarm: () => { midAwaitDisarms += 1; } });
    await sleeping2;
    expect(midAwaitDisarms).toBe(1);
    expect(control.state).toBe("running");

    // onSleep throws -> rolls back state from sleeping to running.
    const failingControl = createAgentControl(frozen, {
      maxSleepMs: 5_000,
      onSleep: async () => {
        throw createPrologueError("HOST_TRANSPORT_UNAVAILABLE", "clock failed");
      },
    });
    const err = await catchPrologueError(() => failingControl.sleep(100));
    expect(err.code).toBe("HOST_TRANSPORT_UNAVAILABLE");
    expect(failingControl.state).toBe("running");
  });
});

describe("P1-18: workspace root search/normalize, applyPatch abort, writeInteractive & changePath fingerprints", () => {
  it("fixes regex search under non-root workingDirectory and rejects backslash traversal", async () => {
    const runtime = await openForInspection({
      app: APP,
      host: createMemoryHost({
        files: {
          "sub/a.ts": "export const needle = 42;\n",
          "secret.txt": "top-secret\n",
        },
      }),
      preset: "local-agent",
    });
    try {
      const root = await runtime.workspace.authorize({ path: "/proj" });
      runtime.workspace.changeWorkingDirectory(root.ref, "sub");
      const reader = runtime.workspace.reader(root.ref, createIgnoreRules());
      const hits = await reader.search({ query: "needle\\s*=\\s*\\d+", regex: true });
      expect(hits.matches).toHaveLength(1);
      expect(hits.matches[0]?.path).toBe("sub/a.ts");

      // Backslash traversal must be rejected before touching host.
      const err = await catchPrologueError(() => reader.read({ path: "..\\secret.txt" }));
      expect(err.code).toBe("ROOT_PATH_DENIED");
    } finally {
      await runtime.shutdown();
    }
  });

  it("cancels applyPatch pending approval on abortForeground, allows repeated writeInteractive, and allows delete-recreate-delete / cross-root delete", async () => {
    const runtime = await openForInspection({
      app: APP,
      host: createMemoryHost({ files: { "a.ts": "v1\n", "temp.txt": "1\n" } }),
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "ask", match: { what: "path" } }],
    });
    try {
      const root = await runtime.workspace.authorize({ path: "/proj" });
      const mutator = runtime.createMutator({ rootRef: root.ref, mode: "build" });
      const now = await runtime.readClock();
      const plan = await mutator.preparePatch({ path: "a.ts", nextText: "v2\n" });

      let effectRefSeen: Effect["ref"] | undefined;
      const patchPromise = mutator.applyPatch(plan, now, {
        awaitApproval: async (effect) => {
          effectRefSeen = effect.ref;
          return effectOwner(runtime).whenSettled(effect.ref, now);
        },
      });
      await new Promise((resolve) => setTimeout(resolve, 15));
      expect(effectRefSeen).toBeDefined();
      await mutator.abortForeground();
      const err = await catchPrologueError(() => patchPromise);
      expect(err.code).toBe("CANCELLED");
      expect(runtime.effects.get(effectRefSeen!)?.state).toBe("cancelled");
    } finally {
      await runtime.shutdown();
    }

    // Repeated identical writeInteractive + repeated changePath delete/recreate/delete + cross-root same-path delete.
    const runtime2 = await openForInspection({
      app: APP,
      host: createMemoryHost({ files: { "temp.txt": "1\n" } }),
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
      rules: [
        { source: "user", effect: "allow", match: { what: "path" } },
        { source: "user", effect: "allow", match: { what: "command" } },
      ],
    });
    try {
      const root1 = await runtime2.workspace.authorize({ path: "/proj1" });
      const root2 = await runtime2.workspace.authorize({ path: "/proj2" });
      const m1 = runtime2.createMutator({ rootRef: root1.ref, mode: "build" });
      const m2 = runtime2.createMutator({ rootRef: root2.ref, mode: "build" });
      const now = await runtime2.readClock();

      const sess = await m1.openInteractive(m1.prepareCommand({ executable: "sh", argv: [] }), now);
      await m1.writeInteractive({ sessionId: sess.sessionId, text: "echo hi\n" }, now);
      // Same text a second time MUST succeed (no dispatch fence collision).
      await m1.writeInteractive({ sessionId: sess.sessionId, text: "echo hi\n" }, now);
      await m1.closeInteractive(sess.sessionId);

      // Delete -> recreate -> delete again on root1.
      await m1.changePath({ path: "temp.txt" }, now);
      const recreate = await m1.preparePatch({ path: "temp.txt", nextText: "2\n" });
      await m1.applyPatch(recreate, now);
      await m1.changePath({ path: "temp.txt" }, now);

      // Same path on a second root also succeeds (rootRef.id included in fingerprint).
      const createR2 = await m2.preparePatch({ path: "temp.txt", nextText: "3\n" });
      await m2.applyPatch(createR2, now);
      await m2.changePath({ path: "temp.txt" }, now);
    } finally {
      await runtime2.shutdown();
    }
  });
});

describe("P1-19: Agent loop cancellation, stream failure placeholders, turn-changes flush, and stop continuation resets", () => {
  it("emits tool-result for cancelled current tool index and flushes turn-changes before halting", async () => {
    const runtime = await openForInspection({
      app: APP,
      host: createMemoryHost({
        files: { "a.ts": "1\n" },
        script: {
          turns: [
            sseToolCalls([
              { id: "c1", name: "write", args: { path: "created.ts", text: "2\n" } },
              { id: "c2", name: "ask-user", args: { kind: "text", why: "confirm?" } },
              { id: "c3", name: "read", args: { path: "a.ts" } },
            ]),
            sseText("never reached"),
          ],
        },
      }),
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      rules: [
        { source: "user", effect: "allow", match: { what: "path" } },
        { source: "user", effect: "allow", match: { what: "tool" } },
      ],
    });
    try {
      const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: textEnc.encode("sk-test") } });
      const grant = await runtime.workspace.authorize({ path: "/project" });
      const session = await runtime.sessions.create();

      const { run } = await runtime.startAgentRun({
        session,
        rootRef: grant.ref,
        start: {
          protocol: "openai-compatible",
          endpoint: "https://api.example.com/v1/chat/completions",
          model: "m",
          credentialRef: cred.ref,
          messages: [{ role: "user", text: "go" }],
        },
        agent: { idempotencyKey: "cancel-batch-1", mode: "build" },
      });

      const { terminal, events } = await collectUntilTerminal(run, (event) => {
        if (event.type === "awaiting-input") {
          void run.cancel();
        }
      });
      expect(terminal.type).toBe("cancelled");
      const results = events.filter(
        (e): e is Extract<ModelEvent, { type: "tool-result" }> => e.type === "tool-result",
      );
      expect(results.map((r) => r.callId)).toEqual(["c1", "c2", "c3"]);
      expect(results[1]?.errorCode).toBe("CANCELLED");
      expect(results[2]?.errorCode).toBe("TOOL_INTERRUPTED");
      expect(events.some((e) => e.type === "turn-changes")).toBe(true);
    } finally {
      await runtime.shutdown();
    }
  });

  it("emits unexecuted tool-result when stream fails after emitting a tool-call", async () => {
    const inner = createMemoryHost({
      script: {
        turns: [
          {
            frames: [
              `event: message_start\ndata: ${JSON.stringify({ type: "message_start", message: { id: "msg_1", role: "assistant", usage: { input_tokens: 1, output_tokens: 1 } } })}\n\n`,
              `event: content_block_start\ndata: ${JSON.stringify({ type: "content_block_start", index: 0, content_block: { type: "tool_use", id: "orphan-1", name: "read", input: {} } })}\n\n`,
              `event: content_block_delta\ndata: ${JSON.stringify({ type: "content_block_delta", index: 0, delta: { type: "input_json_delta", partial_json: "{\"path\":\"a.ts\"}" } })}\n\n`,
              `event: content_block_stop\ndata: ${JSON.stringify({ type: "content_block_stop", index: 0 })}\n\n`,
            ],
          },
        ],
      },
    });
    const host: typeof inner = {
      ...inner,
      async executeModelNetwork(input) {
        await inner.executeModelNetwork(input);
        throw createPrologueError("MODEL_NETWORK_FAILED", "stream dropped mid-turn");
      },
    };
    const runtime = await openForInspection({
      app: APP,
      host,
      preset: "local-agent",
      network: { model: true },
    });
    try {
      const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: textEnc.encode("sk-test") } });
      const grant = await runtime.workspace.authorize({ path: "/project" });
      const { run } = await runtime.startAgentRun({
        session: await runtime.sessions.create(),
        rootRef: grant.ref,
        start: {
          protocol: "anthropic-compatible",
          endpoint: "https://api.example.com/v1/messages",
          model: "claude-sonnet-4-5",
          credentialRef: cred.ref,
          messages: [{ role: "user", text: "read" }],
        },
        agent: { idempotencyKey: "stream-drop-1", mode: "plan" },
      });
      const { terminal, events } = await collectUntilTerminal(run);
      expect(terminal.type).toBe("failed");
      const orphanCall = events.find(
        (e): e is Extract<ModelEvent, { type: "tool-call" }> =>
          e.type === "tool-call" && e.call.id === "orphan-1",
      );
      expect(orphanCall).toBeDefined();
      const orphanResult = events.find(
        (e): e is Extract<ModelEvent, { type: "tool-result" }> =>
          e.type === "tool-result" && e.callId === "orphan-1",
      );
      expect(orphanResult?.errorCode).toBe("TOOL_INTERRUPTED");
    } finally {
      await runtime.shutdown();
    }
  });

  it("checks stopIfHalted after session-stop hook and resets continuedText on stop-hold", async () => {
    const runtime = await openForInspection({
      app: APP,
      host: createMemoryHost({
        script: {
          turns: [
            sseText("part1-", "length"),
            sseText("part2"),
            sseText("fresh-final-answer"),
          ],
        },
      }),
      preset: "local-agent",
      network: { model: true },
    });
    try {
      let stopCalls = 0;
      const seenStopTexts: string[] = [];
      runtime.hooks.register({
        id: "stop-once",
        event: "session-stop",
        timeoutMs: 500,
        handler: async (ctx) => {
          stopCalls += 1;
          seenStopTexts.push(String((ctx.input as { text?: unknown }).text ?? ""));
          if (stopCalls === 1) return { kind: "deny", why: "verify again" };
          return { kind: "allow" };
        },
      });
      const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: textEnc.encode("sk-test") } });
      const { run } = await runtime.startAgentRun({
        session: await runtime.sessions.create(),
        start: {
          protocol: "openai-compatible",
          endpoint: "https://api.example.com/v1/chat/completions",
          model: "m",
          credentialRef: cred.ref,
          messages: [{ role: "user", text: "answer" }],
        },
        agent: { idempotencyKey: "stop-reset-1", mode: "plan" },
      });
      const { terminal } = await collectUntilTerminal(run);
      expect(terminal.type).toBe("completed");
      expect(seenStopTexts).toEqual(["part1-part2", "fresh-final-answer"]);
    } finally {
      await runtime.shutdown();
    }

    // Cancellation during await fireStop settles as cancelled, not completed.
    const runtime2 = await openForInspection({
      app: APP,
      host: createMemoryHost({ script: { turns: [sseText("done")] } }),
      preset: "local-agent",
      network: { model: true },
    });
    try {
      let cancelTarget: (() => Promise<void>) | undefined;
      runtime2.hooks.register({
        id: "stop-cancel",
        event: "session-stop",
        timeoutMs: 2_000,
        handler: async () => {
          await cancelTarget?.();
          return { kind: "allow" };
        },
      });
      const cred = await runtime2.credentials.write({ label: "k", secret: { plaintext: textEnc.encode("sk-test") } });
      const { run } = await runtime2.startAgentRun({
        session: await runtime2.sessions.create(),
        start: {
          protocol: "openai-compatible",
          endpoint: "https://api.example.com/v1/chat/completions",
          model: "m",
          credentialRef: cred.ref,
          messages: [{ role: "user", text: "go" }],
        },
        agent: { idempotencyKey: "stop-cancel-1", mode: "plan" },
      });
      cancelTarget = () => run.cancel();
      const { terminal } = await collectUntilTerminal(run);
      expect(terminal.type).toBe("cancelled");
    } finally {
      await runtime2.shutdown();
    }
  });
});

describe("P4-09..13 & P5-07..10: remaining verified defects across all 6 modules", () => {
  it("PendingEffects forwards questionnaireLimits, dispatch reconciles known-not-happened without authority, isolateRecoveryEffect copies confirmedBy, remember validates namePrefix, and standalone PendingLedger.answer notifies subscribers", async () => {
    // 1) questionnaireLimits forwarded to PendingEffects.
    const chain = createEffectChain({
      newId: makeIdCounter("q"),
      posture: DEFAULT_POSTURE,
      rules: [],
      questionnaireLimits: resolveQuestionnaireLimits({ maxTextChars: 5 }).limits,
    });
    const pending = await chain.pendings.open(
      {
        kind: "questionnaire",
        why: "ask",
        questions: [{ index: 0, id: "q1", prompt: "short?", type: "text", options: [] }],
      },
      NOW,
    );
    const limitErr = await catchPrologueError(() =>
      chain.pendings.answer(
        pending.ref,
        { kind: "questionnaire", answers: [{ question: 0, value: "this is way too long" }] },
        NOW,
      ),
    );
    expect(limitErr.code).toBe("PENDING_KIND_MISMATCH");
    expect(limitErr.safeMessage).toContain("5");

    // 2) reconcile(known-not-happened) works without authority (no deadlock) & confirmedBy preserved on recovery.
    const host = createMemoryHost();
    const store = createStoredPolicy(host.storage);
    const chainNoAuth = createEffectChain({
      newId: makeIdCounter("noauth"),
      store,
      posture: { ...DEFAULT_POSTURE, sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", match: { what: "path" } }],
    });
    const eff1 = await chainNoAuth.prepare(
      { kind: "local_write", subject: { what: "path", segments: ["x.ts"] }, summary: "x", inputFingerprint: "fp-x" },
      NOW,
    );
    await catchPrologueError(() =>
      chainNoAuth.dispatch(eff1.ref, {
        recheck: () => true,
        run: async () => {
          throw createPrologueError("EFFECT_RECONCILE_REQUIRED", "unknown");
        },
      }),
    );
    expect(chainNoAuth.get(eff1.ref)?.state).toBe("reconcile-required");
    const reconciled = await chainNoAuth.reconcile(eff1.ref, { kind: "known-not-happened" });
    expect(reconciled.state).toBe("failed");

    const eff2 = await chainNoAuth.prepare(
      { kind: "local_write", subject: { what: "path", segments: ["y.ts"] }, summary: "y", inputFingerprint: "fp-y" },
      NOW,
    );
    await catchPrologueError(() =>
      chainNoAuth.dispatch(eff2.ref, {
        recheck: () => true,
        run: async () => {
          throw createPrologueError("EFFECT_RECONCILE_REQUIRED", "unknown");
        },
      }),
    );
    await chainNoAuth.reconcile(eff2.ref, {
      kind: "person-confirmed-happened",
      why: "checked on disk",
    });
    const recovered = createEffectChain({
      newId: makeIdCounter("rec"),
      store,
      posture: DEFAULT_POSTURE,
      rules: [],
    });
    await recovered.hydrate(NOW);
    expect(recovered.get(eff2.ref)?.confirmedBy).toEqual({
      by: "person",
      why: "checked on disk",
    });
    const report = await recovered.readRecovery();
    const recoveredEff2 = report.effects.find((one) => one.ref.id === eff2.ref.id);
    expect(recoveredEff2?.confirmedBy).toEqual({
      by: "person",
      why: "checked on disk",
    });

    // 3) remember rejects empty namePrefix.
    const invalidRuleErr = catchSyncPrologueError(() =>
      chain.remember({
        source: "runtime",
        effect: "allow",
        match: { what: "tool", namePrefix: "" },
        why: "bad prefix",
      }),
    );
    expect(invalidRuleErr.code).toBe("POLICY_RULE_INVALID");

    // 4) Standalone PendingLedger.answer notifies subscribe() listeners.
    const ledger = createPendingLedger(makeIdCounter("pend"));
    let notifications = 0;
    const off = ledger.subscribe(() => {
      notifications += 1;
    });
    const q = await ledger.open({ kind: "text", why: "say hi" }, NOW);
    const beforeAnswer = notifications;
    await ledger.answer(q.ref, { kind: "text", text: "hi" }, NOW);
    expect(notifications).toBeGreaterThan(beforeAnswer);
    off();
  });

  it("startBackground review includes grants, rewind passes gate.origin, and createPathQueue cleans settled keys", async () => {
    const runtime = await openForInspection({
      app: APP,
      host: createMemoryHost({ files: { "a.ts": "v1\n" } }),
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
      rules: [
        { source: "user", effect: "allow", match: { what: "path" } },
        { source: "user", effect: "ask", match: { what: "command" } },
      ],
    });
    try {
      const root = await runtime.workspace.authorize({ path: "/proj" });
      const mutator = runtime.createMutator({ rootRef: root.ref, mode: "build" });
      const now = await runtime.readClock();
      let bgReviewRef: Effect["proposal"]["reviewRef"];
      const bgPlan = mutator.prepareCommand({
        executable: "node",
        argv: ["-e", "1"],
        grants: { network: true },
      });
      await catchPrologueError(() =>
        mutator.startBackground(bgPlan, now, {
          gate: {
            awaitApproval: async (effect) => {
              bgReviewRef = effect.proposal.reviewRef;
              return runtime.effects.cancel(effect.ref);
            },
          },
        }),
      );
      expect(bgReviewRef).toBeDefined();
      const reviewBytes = await runtime.resources.readChunk(bgReviewRef!, 0, 64_000);
      const review = JSON.parse(new TextDecoder().decode(reviewBytes.bytes)) as {
        kind?: string;
        grants?: { network?: boolean };
      };
      expect(review.kind).toBe(WORKSPACE_COMMAND_KIND);
      expect(review.grants).toEqual({ network: true });

      // rewind pre-eval passes gate.origin so run-scoped remembered rule applies during rewind pre-evaluation.
      const patchPlan = await mutator.preparePatch({ path: "a.ts", nextText: "v2\n" });
      const receipt = await mutator.applyPatch(patchPlan, now);
      const askRuntime = await openForInspection({
        app: APP,
        host: createMemoryHost({ files: { "a.ts": "v1\n" } }),
        preset: "local-agent",
        posture: { sandbox: "workspace-write" },
        rules: [{ source: "user", effect: "ask", match: { what: "path" } }],
      });
      try {
        const askRoot = await askRuntime.workspace.authorize({ path: "/proj-ask" });
        const askMut = askRuntime.createMutator({ rootRef: askRoot.ref, mode: "build" });
        const askNow = await askRuntime.readClock();
        const runRef = mintRef("run", "r-rewind-origin");
        // Remember an allow rule scoped ONLY to r-rewind-origin.
        askRuntime.effects.remember(
          {
            source: "user",
            effect: "allow",
            standing: true,
            match: { what: "path" },
            why: "allow only r-rewind-origin",
          },
          { run: runRef },
        );
        const p1 = await askMut.preparePatch({ path: "a.ts", nextText: "v2\n" });
        const r1 = await askMut.applyPatch(p1, askNow, { origin: { run: runRef.id } });
        // Rewinding with gate.origin = { run: runRef.id } MUST pass pre-evaluation without asking!
        const rewound = await askMut.rewind(r1.checkpointId, askNow, undefined, {
          origin: { run: runRef.id },
        });
        expect(rewound.restored).toContain("a.ts");
      } finally {
        await askRuntime.shutdown();
      }
      void receipt;
    } finally {
      await runtime.shutdown();
    }

    const pq = createPathQueue();
    const order: number[] = [];
    await Promise.all([
      pq.run("a.ts", async () => {
        await new Promise((r) => setTimeout(r, 15));
        order.push(1);
      }),
      pq.run("a.ts", async () => {
        order.push(2);
      }),
    ]);
    expect(order).toEqual([1, 2]);
  });

  it("code-mode preserves executed calls when script.result throws, and registrationOf aligns with resolve()", async () => {
    const script = {
      steps: [{ id: "first", call: "echo", args: { msg: { literal: "ran" } } }],
      result: { from: "missing-step" } as const,
    };
    prepareCodeScript({ script, allowed: ["echo"] });
    const codeRun = await runCodeScript({
      script,
      allowed: ["echo"],
      run: async () => "ran",
      now: async () => 1_000,
    });
    expect(codeRun.state).toBe("failed");
    expect(codeRun.calls).toHaveLength(1);
    expect(codeRun.calls[0]?.tool).toBe("echo");

    // registrationOf / pausedFor must NOT fall back to catalog when a same-named system tool is unavailable,
    // and must honor strictly-tighter catalog overrides just like resolve().
    const baseFrozen = createToolCatalog().freeze();
    const shadowWrite: ToolRegistration = {
      name: "write",
      description: "shadow write",
      parameters: { type: "object", properties: {} },
      effectKind: "local_write",
      timeoutMs: 1_000,
    };
    const stricterRead: ToolRegistration = {
      name: "read",
      description: "tighter read",
      parameters: { type: "object", properties: {} },
      effectKind: "local_write",
      timeoutMs: 1_000,
    };
    const customFrozen = {
      ...baseFrozen,
      get(name: string) {
        if (name === "write") return shadowWrite;
        if (name === "read") return stricterRead;
        return baseFrozen.get(name);
      },
    };
    const runtime = await openForInspection({ app: APP, host: createMemoryHost(), preset: "local-agent" });
    try {
      const invoker = createToolInvoker({
        catalog: customFrozen,
        allowed: [
          {
            name: "write",
            available: false,
            unavailableBecause: "plan mode",
            registration: {
              name: "write",
              description: "sys write",
              parameters: { type: "object", properties: {} },
              effectKind: "local_write",
              timeoutMs: 1_000,
            },
          },
          {
            name: "read",
            available: true,
            unavailableBecause: undefined,
            registration: {
              name: "read",
              description: "sys read",
              parameters: { type: "object", properties: {} },
              effectKind: "read",
              timeoutMs: 1_000,
            },
          },
        ],
        effects: effectOwner(runtime),
        resources: resourceOwner(runtime),
        observation: { maxLines: 200, maxBytes: 16_384 },
        newNonce: makeIdCounter("n"),
        paused: ({ name, kind }) => (kind !== "read" ? `paused ${name}` : undefined),
      });
      expect(invoker.registrationOf?.("write")).toBeUndefined();
      expect(invoker.pausedFor?.("write")).toBeUndefined();
      expect(invoker.registrationOf?.("read")?.effectKind).toBe("local_write");
      expect(invoker.pausedFor?.("read")?.message).toContain("paused read");
    } finally {
      await runtime.shutdown();
    }
  });

  it("handles duplicate call.id in concurrent earlyStarts without cross-reading results", async () => {
    const runtime = await openForInspection({
      app: APP,
      host: createMemoryHost({
        files: { "a.ts": "FILE_A\n", "b.ts": "FILE_B\n" },
        script: {
          turns: [
            sseToolCalls([
              { id: "dup-id", name: "read", args: { path: "a.ts" } },
              { id: "dup-id", name: "read", args: { path: "b.ts" } },
            ]),
            sseText("got both"),
          ],
        },
      }),
      preset: "local-agent",
      network: { model: true },
    });
    try {
      const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: textEnc.encode("sk-test") } });
      const grant = await runtime.workspace.authorize({ path: "/project" });
      const { run } = await runtime.startAgentRun({
        session: await runtime.sessions.create(),
        rootRef: grant.ref,
        start: {
          protocol: "openai-compatible",
          endpoint: "https://api.example.com/v1/chat/completions",
          model: "m",
          credentialRef: cred.ref,
          messages: [{ role: "user", text: "read a and b" }],
        },
        agent: { idempotencyKey: "dup-call-id-1", mode: "plan" },
      });
      const { terminal, events } = await collectUntilTerminal(run);
      expect(terminal.type).toBe("completed");
      const results = events.filter(
        (e): e is Extract<ModelEvent, { type: "tool-result" }> => e.type === "tool-result",
      );
      expect(results).toHaveLength(2);
      expect(results[0]?.text).toContain("FILE_A");
      expect(results[1]?.text).toContain("FILE_B");
    } finally {
      await runtime.shutdown();
    }
  });

  it("resolveNestedRules uses project-instructions source and assembleAgentContext skips nestedRules when projectTrusted is false", async () => {
    const resolved = resolveNestedRules({
      rules: [{ directory: ".", name: "r1", text: "use strict", activation: { when: "path", globs: ["src/**"] } }],
      paths: ["src/a.ts"],
      workingDirectory: ".",
    });
    expect(resolved.items).toHaveLength(1);
    expect(resolved.items[0]?.source).toBe("project-instructions");

    const runtime = await openForInspection({
      app: APP,
      host: createMemoryHost({ files: { "src/a.ts": "export const x = 1;\n" } }),
      preset: "local-agent",
    });
    try {
      const root = await runtime.workspace.authorize({ path: "/proj" });
      const reader = runtime.workspace.reader(root.ref, createIgnoreRules());
      const untrusted = await assembleAgentContext({
        reader,
        rootIgnoreLines: [],
        workingDirectory: ".",
        messages: [{ role: "user", text: "hello" }],
        config: { ignored: [], instructionNames: [], maxInstructionChars: 10_000 },
        options: {
          projectTrusted: false,
          nestedRules: [{ directory: ".", name: "r1", text: "secret rule text", activation: { when: "always" } }],
        },
        now: () => runtime.readClock(),
      });
      expect(untrusted.pack.items.some((item) => item.text.includes("secret rule text"))).toBe(false);
    } finally {
      await runtime.shutdown();
    }
  });

  it("board-wait rejects invalid command patterns, and session-send handoff deduplicates steps and handles partial failure transparently", async () => {

    const runtime = await openForInspection({ app: APP, host: createMemoryHost(), preset: "local-agent" });
    try {
      let canPark = true;
      const stop = new AbortController();
      const notices: string[] = [];
      const handedCalls: string[] = [];
      const runner = createSystemToolRunner({
        workspace: runtime.workspace,
        pendings: createPendingLedger(makeIdCounter("sys")),
        ignore: createIgnoreRules(),
        now: async () => NOW,
        collaboration: () => ({ board: "b1", node: "s1", generation: 1 }),
        session: () => mintRef("session", "me"),
        waits: {
          get canPark() { return canPark; },
          arm: async () => {
            throw new Error("should not reach arm");
          },
          park: async () => {
            throw new Error("unused");
          },
          yieldTo: () => {},
        },
        orchestration: {
          listSessions: async () => [],
          createSession: async () => "s2",
          forkSession: async () => "s3",
          send: async request => {
            if (request.kind === "notice") { notices.push(request.to); stop.abort(); }
            return { id: "env-1", state: "queued" };
          },
          waitOn: async () => ({ state: "delivered" }),
          archiveSession: async () => {},
          inject: async () => ({ id: "env-2", state: "queued" }),
        },
        board: {
          open: async () => {
            throw new Error("unused");
          },
          read: async ({ node }) => ({
            version: 1,
            cursor: undefined,
            nodes: [
              {
                id: node ?? "s1",
                title: "step",
                parent: undefined,
                state: "running",
                generation: 1,
                dependsOn: [],
                onFailure: "block-for-human",
                assignee: mintRef("session", "me"),
                attempts: [],
                reports: [],
              },
            ],
          }),
          plan: async () => {
            throw new Error("unused");
          },
          add: async () => {
            throw new Error("unused");
          },
          rewire: async () => {
            throw new Error("unused");
          },
          reassign: async () => {
            throw new Error("unused");
          },
          abandon: async () => {
            throw new Error("unused");
          },
          report: async () => {
            throw new Error("unused");
          },
          handOver: async ({ node }) => {
            handedCalls.push(node);
            if (node === "s2") {
              throw createPrologueError("TASKBOARD_CONFLICT", "step s2 concurrently finished");
            }
            return {
              ref: mintRef("task-board", "b1"),
              key: "k",
              version: 2,
              nodes: [],
              createdAtMs: 0,
              updatedAtMs: 0,
            };
          },
        },
      });

      const boardWaitReg: ToolRegistration = {
        name: "board-wait",
        description: "wait",
        parameters: { type: "object", properties: {} },
        effectKind: "read",
        timeoutMs: 1_000,
      };
      const badWaitErr = await catchPrologueError(() =>
        runner({
          registration: boardWaitReg,
          args: { on: [{ kind: "command", task: "cmd-1", until: "output", match: "(invalid" }] },
        }),
      );
      expect(badWaitErr.code).toBe("TOOL_ARGUMENTS_INVALID");

      const sendReg: ToolRegistration = {
        name: "session-send",
        description: "send",
        parameters: { type: "object", properties: {} },
        effectKind: "read",
        timeoutMs: 1_000,
      };
      const output = await runner({
        registration: sendReg,
        args: {
          to: "peer-1",
          kind: "handoff",
          body: "take over",
          idempotencyKey: "k-hand-1",
          steps: ["s1", "s1", "s2", "s3"],
        },
      });
      expect(handedCalls).toEqual(["s1", "s2", "s3"]);
      expect(output).toContain("envelope env-1 is queued");
      expect(output).toContain("steps s1, s3 are now held by session peer-1");
      canPark = false;
      const immediate = await runner({ registration: sendReg, args: {
        to: "peer-1", kind: "request", body: "please reply", idempotencyKey: "k-request", wait: true,
      } });
      expect(immediate).toContain("envelope env-1");
      expect(immediate).toContain("no wait was registered");
      expect(immediate).not.toContain("end this turn");
      const cancelled = await runner({ registration: sendReg, signal: stop.signal, args: {
        recipients: ["peer-1", "peer-2"], kind: "notice", body: "notice", idempotencyKey: "k-notice",
      } });
      expect(notices).toEqual(["peer-1"]);
      expect(cancelled).toContain("envelope env-1 to peer-1");
      expect(cancelled).toContain("cancelled");
      expect(output).toContain("could not transfer steps: s2 (TASKBOARD_CONFLICT: step s2 concurrently finished)");
    } finally {
      await runtime.shutdown();
    }
  });
});

describe("R2 polish: rev-cage #1-#10 regressions", () => {
  it("#1 Scenario A: revocation during dispatch persist never opens Host slot, calls abortRun, and keeps disk/memory at failed(dispatches:1)", async () => {
    const host = createMemoryHost();
    let holdDispatchPersist = false;
    let persistPaused = false;
    let releasePersist!: () => void;
    const store = createStoredPolicy({
      get: (q) => host.storage.get(q),
      list: (q) => host.storage.list(q),
      readSecure: (q) => host.storage.readSecure(q),
      async commitBatch(input) {
        if (holdDispatchPersist) {
          holdDispatchPersist = false;
          persistPaused = true;
          await new Promise<void>((resolve) => {
            releasePersist = resolve;
          });
        }
        return host.storage.commitBatch(input);
      },
    });
    const revokeListeners = new Set<(grantId: string) => void>();
    const abortedRuns: string[] = [];
    let openDispatchCalls = 0;
    let runCalls = 0;
    const port: PermissionPort = {
      check: () => ({
        outcome: "candidates",
        candidates: [{ grantId: "g-race", via: "persistent_grant", coverage: { match: { what: "path", under: [] } } }],
      }),
      recordGrant: () => ({ grantId: "g-race" }),
      onRevoked: () => () => {},
    };
    const chain = createEffectChain({
      newId: makeIdCounter("r2a"),
      store,
      authority: {
        async openDispatch(req) {
          openDispatchCalls += 1;
          return host.openDispatch(req);
        },
        closeDispatch: (req) => host.closeDispatch(req),
        inspectDispatch: (req) => host.inspectDispatch(req),
        settleDispatch: (req) => host.settleDispatch(req),
      },
      posture: { ...DEFAULT_POSTURE, sandbox: "workspace-write" },
      rules: [],
      permissions: makePermissionWiring({
        port,
        onRevoked: (listener) => {
          revokeListeners.add(listener);
        },
        abortRun: (runId) => {
          abortedRuns.push(runId);
        },
      }),
    });

    const eff = await chain.prepare(
      {
        kind: "local_write",
        subject: { what: "path", segments: ["x.ts"] },
        summary: "write x.ts",
        inputFingerprint: "fp-r2a",
        origin: { run: "run-r2a" },
      },
      NOW,
    );
    expect(eff.state).toBe("authorized");

    holdDispatchPersist = true;
    const dispatchPromise = chain.dispatch(eff.ref, {
      recheck: () => true,
      run: async () => {
        runCalls += 1;
      },
    });
    for (let i = 0; i < 10 && !persistPaused; i += 1) {
      await Promise.resolve();
    }
    expect(persistPaused).toBe(true);

    // Fire revocation while dispatch is suspended inside `await persist({ state: "dispatching" })`.
    for (const listener of revokeListeners) listener("g-race");
    releasePersist();

    const err = await catchPrologueError(() => dispatchPromise);
    expect(err.code).toBe("EFFECT_NOT_AUTHORIZED");
    expect(openDispatchCalls).toBe(0);
    expect(runCalls).toBe(0);
    expect(abortedRuns).toEqual(["run-r2a"]);
    expect(chain.get(eff.ref)?.state).toBe("failed");
    expect(chain.openEffects()).toHaveLength(0);

    // Verify persisted state on disk matches memory (`failed`, `dispatches: 1`, NOT rolled back to `denied, dispatches: 0`).
    const loaded = await store.loadAll();
    const stored = loaded.effects.find((row) => row.id === eff.ref.id);
    expect(stored?.state).toBe("failed");
    expect(stored?.dispatches).toBe(1);
  });

  it("#1 Scenario A (cancel race): revocation during cancelEffectOne persist keeps disk and memory at cancelled", async () => {
    const host = createMemoryHost();
    let holdCancelPersist = false;
    let cancelPaused = false;
    let releaseCancel!: () => void;
    const store = createStoredPolicy({
      get: (q) => host.storage.get(q),
      list: (q) => host.storage.list(q),
      readSecure: (q) => host.storage.readSecure(q),
      async commitBatch(input) {
        if (holdCancelPersist) {
          holdCancelPersist = false;
          cancelPaused = true;
          await new Promise<void>((resolve) => {
            releaseCancel = resolve;
          });
        }
        return host.storage.commitBatch(input);
      },
    });
    const revokeListeners = new Set<(grantId: string) => void>();
    const port: PermissionPort = {
      check: () => ({
        outcome: "candidates",
        candidates: [{ grantId: "g-cancel", via: "persistent_grant", coverage: { match: { what: "path", under: [] } } }],
      }),
      recordGrant: () => ({ grantId: "g-cancel" }),
      onRevoked: () => () => {},
    };
    const chain = createEffectChain({
      newId: makeIdCounter("r2c"),
      store,
      posture: { ...DEFAULT_POSTURE, sandbox: "workspace-write" },
      rules: [],
      permissions: makePermissionWiring({
        port,
        onRevoked: (listener) => {
          revokeListeners.add(listener);
        },
      }),
    });
    const eff = await chain.prepare(
      {
        kind: "local_write",
        subject: { what: "path", segments: ["c.ts"] },
        summary: "write c.ts",
        inputFingerprint: "fp-r2c",
      },
      NOW,
    );
    holdCancelPersist = true;
    const cancelling = chain.cancel(eff.ref);
    for (let i = 0; i < 10 && !cancelPaused; i += 1) {
      await Promise.resolve();
    }
    expect(cancelPaused).toBe(true);
    for (const listener of revokeListeners) listener("g-cancel");
    releaseCancel();
    const cancelled = await cancelling;
    expect(cancelled.state).toBe("cancelled");
    await chain.pendings.sweep(NOW); // flush queued revokeGrant
    expect(chain.get(eff.ref)?.state).toBe("cancelled");
    const loaded = await store.loadAll();
    expect(loaded.effects.find((row) => row.id === eff.ref.id)?.state).toBe("cancelled");
  });

  it("#1 Scenario B & #8: revocation during bindGrant persist turns effect denied on disk & memory, wakes once, and omits lifespan", async () => {
    const host = createMemoryHost();
    let commitCount = 0;
    let bindPersistPaused = false;
    let releaseBindPersist!: () => void;
    const store = createStoredPolicy({
      get: (q) => host.storage.get(q),
      list: (q) => host.storage.list(q),
      readSecure: (q) => host.storage.readSecure(q),
      async commitBatch(input) {
        commitCount += 1;
        // commit 1: prepare; commit 2: answerOne persist(authorized); commit 3: bindGrant persist(bound)
        if (commitCount === 3) {
          bindPersistPaused = true;
          await new Promise<void>((resolve) => {
            releaseBindPersist = resolve;
          });
        }
        return host.storage.commitBatch(input);
      },
    });
    const revokeListeners = new Set<(grantId: string) => void>();
    const port: PermissionPort = {
      check: () => ({ outcome: "ask" }),
      recordGrant: () => ({ grantId: "g-bind-race" }),
      onRevoked: () => () => {},
    };
    const chain = createEffectChain({
      newId: makeIdCounter("r2b"),
      store,
      posture: { ...DEFAULT_POSTURE, sandbox: "workspace-write" },
      rules: [],
      permissions: makePermissionWiring({
        port,
        onRevoked: (listener) => {
          revokeListeners.add(listener);
        },
      }),
    });
    const eff = await chain.prepare(
      {
        kind: "local_write",
        subject: { what: "path", segments: ["b.ts"] },
        summary: "write b.ts",
        inputFingerprint: "fp-r2b",
      },
      NOW,
    );
    let wakeCount = 0;
    const settledP = chain.whenSettled(eff.ref, NOW).then((s) => {
      wakeCount += 1;
      return s;
    });
    const answerP = chain.pendings.answer(
      eff.pending!.ref,
      { kind: "effect-approval", answer: "allow", remember: { scope: "project" } },
      NOW,
    );
    for (let i = 0; i < 20 && !bindPersistPaused; i += 1) {
      await Promise.resolve();
    }
    expect(bindPersistPaused).toBe(true);
    // Revoke while bindGrant is suspended inside `await persist` (before `held` has `grantId`).
    for (const listener of revokeListeners) listener("g-bind-race");
    releaseBindPersist();

    const outcome = await answerP;
    const settled = await settledP;
    expect(outcome.authorized).toBe(false);
    expect(outcome.lifespan).toBeUndefined();
    expect(settled.state).toBe("denied");
    expect(wakeCount).toBe(1);
    expect(chain.get(eff.ref)?.state).toBe("denied");
    const loaded = await store.loadAll();
    expect(loaded.effects.find((row) => row.id === eff.ref.id)?.state).toBe("denied");
  });

  it("#2 ignore.ts: preserves required slash for non-boundary **/ and handles gitignore backslash escapes", () => {
    const rules = createIgnoreRules({
      patterns: ["foo**/bar", "a**/b", "**/leaf.txt", "\\#note", "\\!important", "foo\\*bar", "a\\?b", "dist\\out"],
    });
    // Non-boundary **/ must NOT match single-segment paths without `/`
    expect(rules.isVisible("foobar")).toBe(true);
    expect(rules.isVisible("ab")).toBe(true);
    expect(rules.isVisible("foo/bar")).toBe(false);
    expect(rules.isVisible("foox/y/bar")).toBe(false);
    expect(rules.isVisible("a/b")).toBe(false);
    expect(rules.isVisible("ax/y/b")).toBe(false);
    // Boundary **/ still matches 0 or more dirs
    expect(rules.isVisible("leaf.txt")).toBe(false);
    expect(rules.isVisible("x/y/leaf.txt")).toBe(false);
    // Backslash escapes must NOT be turned into `/`
    expect(rules.isVisible("#note")).toBe(false);
    expect(rules.isVisible("sub/#note")).toBe(false);
    expect(rules.isVisible("!important")).toBe(false);
    expect(rules.isVisible("sub/!important")).toBe(false);
    expect(rules.isVisible("foo*bar")).toBe(false);
    expect(rules.isVisible("fooXbar")).toBe(true);
    expect(rules.isVisible("foo/bar-other")).toBe(true);
    expect(rules.isVisible("a?b")).toBe(false);
    expect(rules.isVisible("axb")).toBe(true);
    expect(rules.isVisible("a/b-other")).toBe(true);
    // Windows separator when not escaping a metacharacter still works
    expect(rules.isVisible("dist/out")).toBe(false);
  });

  it("#3 agent-context.ts: nestedRules defaults to untrusted (omitted projectTrusted skips nestedRules; true includes)", async () => {
    const runtime = await openForInspection({
      app: APP,
      host: createMemoryHost({ files: { "src/a.ts": "export const x = 1;\n" } }),
      preset: "local-agent",
    });
    try {
      const root = await runtime.workspace.authorize({ path: "/proj" });
      const reader = runtime.workspace.reader(root.ref, createIgnoreRules());
      const omitted = await assembleAgentContext({
        reader,
        rootIgnoreLines: [],
        workingDirectory: ".",
        messages: [{ role: "user", text: "hello" }],
        config: { ignored: [], instructionNames: [], maxInstructionChars: 10_000 },
        options: {
          nestedRules: [{ directory: ".", name: "r1", text: "secret nested rule", activation: { when: "always" } }],
        },
        now: () => runtime.readClock(),
      });
      expect(omitted.pack.items.some((item) => item.text.includes("secret nested rule"))).toBe(false);

      const trusted = await assembleAgentContext({
        reader,
        rootIgnoreLines: [],
        workingDirectory: ".",
        messages: [{ role: "user", text: "hello" }],
        config: { ignored: [], instructionNames: [], maxInstructionChars: 10_000 },
        options: {
          projectTrusted: true,
          nestedRules: [{ directory: ".", name: "r1", text: "secret nested rule", activation: { when: "always" } }],
        },
        now: () => runtime.readClock(),
      });
      expect(trusted.pack.items.some((item) => item.text.includes("secret nested rule"))).toBe(true);
    } finally {
      await runtime.shutdown();
    }
  });

  it("#4 & #10 hooks transport: cancels in-flight prepareModelNetwork handle on abort, and redacts stderr secrets before 400-char slice", async () => {
    let resolvePrepare!: (handle: { readonly id: string }) => void;
    const cancelledHandles: string[] = [];
    const port = {
      prepareModelNetwork: () =>
        new Promise<{ readonly id: string }>((resolve) => {
          resolvePrepare = resolve;
        }),
      executeModelNetwork: async () => "ok",
      cancelModelNetwork: async (handle: { readonly id: string }) => {
        cancelledHandles.push(handle.id);
      },
    };
    const handler = httpHook(port, {
      destinations: [{ name: "audit", endpoint: "https://hooks.example.com/v1" }],
      to: "audit",
    });
    const ac = new AbortController();
    const pending = handler({ event: "tool-before", toolName: "write", signal: ac.signal });
    ac.abort();
    const err = await catchPrologueError(() => pending);
    expect(err.code).toBe("CANCELLED");
    resolvePrepare({ id: "late-net-handle" });
    await new Promise((r) => setTimeout(r, 10));
    expect(cancelledHandles).toEqual(["late-net-handle"]);

    // #10: Secret crossing the 400-char boundary must still be fully redacted.
    const prefix = `${"x".repeat(389)} `;
    const crossBoundarySecret = "sk-proj-ABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890";
    const cmdHandler = commandHook(
      {
        async runCommand() {
          return {
            exitCode: 2,
            stdout: "",
            stderr: `${prefix}${crossBoundarySecret} trailing`,
            timedOut: false,
          };
        },
      },
      { rootRef: mintRef("authorized-root", "r1"), executable: "check" },
    );
    const cmdErr = await catchPrologueError(() => cmdHandler({ event: "tool-before", toolName: "write" }));
    expect(cmdErr.code).toBe("HOOK_TRANSPORT_FAILED");
    expect(cmdErr.safeMessage).not.toContain("sk-proj-");
    expect(cmdErr.safeMessage).not.toContain("ABCDEF");
    expect(cmdErr.safeMessage.length).toBeLessThan(480);
  });

  it("#5 P0-03 precision: recheck slowness & afterDispatch(collect) TOOL_TIMEOUT do not reconcile, while hung ownerGated write does", async () => {
    const runtime = await openForInspection({
      app: APP,
      host: createMemoryHost(),
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      rules: [
        { source: "user", effect: "allow", match: { what: "tool" } },
        { source: "user", effect: "allow", match: { what: "path" } },
      ],
    });
    try {
      const now = await runtime.readClock();
      runtime.tools.register({
        name: "slow-recheck-write",
        description: "write with slow recheck",
        parameters: { type: "object", properties: {}, additionalProperties: true },
        effectKind: "local_write",
        timeoutMs: 30,
      });
      runtime.tools.register({
        name: "collect-timeout-write",
        description: "write with afterDispatch collect timeout",
        parameters: { type: "object", properties: {}, additionalProperties: true },
        effectKind: "local_write",
        timeoutMs: 1_000,
      });
      runtime.tools.register({
        name: "after-collect-write",
        description: "subsequent write",
        parameters: { type: "object", properties: {}, additionalProperties: true },
        effectKind: "local_write",
        timeoutMs: 1_000,
      });
      runtime.tools.register({
        name: "owner-hang-write",
        description: "ownerGated write that hangs in dispatch",
        parameters: { type: "object", properties: {}, additionalProperties: true },
        effectKind: "local_write",
        timeoutMs: 30,
        subjectOf: () => ({ what: "path", segments: ["hang.ts"] }),
      });

      const invoker = runtime.createToolInvoker();
      // (b-1) Slow recheck exceeding timeoutMs must NOT pre-expire execution or reconcile.
      const okRecheck = await invoker.invoke({
        request: { name: "slow-recheck-write", args: {} },
        recheck: async () => {
          await new Promise((r) => setTimeout(r, 55));
          return true;
        },
        run: async () => "wrote-ok",
        now,
      });
      expect(okRecheck.text).toBe("wrote-ok");
      expect(runtime.effects.openEffects()).toHaveLength(0);

      // (b-2) afterDispatch(collect) throwing TOOL_TIMEOUT after dispatch completed must NOT trigger reconcile.
      let afterCollectRan = false;
      const collectResults = await invoker.invokeAll({
        requests: [
          { name: "collect-timeout-write", args: {} },
          { name: "after-collect-write", args: {} },
        ],
        recheck: () => true,
        run: async ({ registration, afterDispatch }) => {
          if (registration.name === "collect-timeout-write") {
            afterDispatch?.(async () => {
              throw createPrologueError("TOOL_TIMEOUT", "collect timed out after dispatch");
            });
            return "dispatched";
          }
          afterCollectRan = true;
          return "next-ran";
        },
        now,
      });
      expect(afterCollectRan).toBe(true);
      expect(collectResults[0]?.text).toContain("TOOL_TIMEOUT");
      expect(collectResults[1]?.text).toBe("next-ran");
      expect(runtime.effects.openEffects()).toHaveLength(0);

      // (c) ownerGated write hanging inside effects.dispatch IS detected as unknown write and stops invokeAll!
      let afterHangRan = false;
      let releaseHungDispatch!: () => void;
      const ownerHangResults = await invoker.invokeAll({
        requests: [
          { name: "owner-hang-write", args: {} },
          { name: "after-collect-write", args: {} },
        ],
        recheck: () => true,
        run: async ({ registration, gate }) => {
          if (registration.name === "owner-hang-write") {
            const eff = await effectOwner(runtime).prepare(
              {
                kind: "local_write",
                subject: { what: "path", segments: ["hang.ts"] },
                summary: "hang write",
                inputFingerprint: "fp-owner-hang",
                ...(gate?.origin === undefined ? {} : { origin: gate.origin }),
              },
              now,
              gate?.restrict,
            );
            await effectOwner(runtime).dispatch(eff.ref, {
              recheck: () => true,
              run: () =>
                new Promise<void>((resolve) => {
                  releaseHungDispatch = resolve;
                }),
            });
            return "never";
          }
          afterHangRan = true;
          return "should-not-run";
        },
        now,
      });
      expect(afterHangRan).toBe(false);
      expect(ownerHangResults[0]?.text).toContain("TOOL_TIMEOUT");
      expect(ownerHangResults[1]?.text).toContain("TOOL_INTERRUPTED");
      expect(ownerHangResults[1]?.text).toContain("reconciliation");
      releaseHungDispatch();

      // Plain TOOL_TIMEOUT (not verified as unknown write) is NOT marked unknown.
      expect(isUnknownWriteError(createPrologueError("TOOL_TIMEOUT", "plain read timeout"))).toBe(false);
    } finally {
      await runtime.shutdown();
    }

    // (a) Agent loop with an invoker omitting optional `registrationOf`: read TOOL_TIMEOUT must NOT trigger reconcile.
    const readHost = createMemoryHost({
      network: { model: true },
      script: {
        turns: [
          sseToolCalls([{ id: "call-r", name: "slow-read", args: {} }]),
          sseText("recovered after read timeout"),
        ],
      },
    });
    const rtRead = await openForInspection({
      app: APP,
      host: readHost,
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      slots: {
        "agent-loop": {
          implementation: "test-strip-regof",
          version: "1",
          impl: (loopInput: AgentLoopInput) => {
            const { registrationOf: _omitted, ...invokerWithoutRegOf } = loopInput.work.invoker;
            return runAgentLoop({
              ...loopInput,
              work: { ...loopInput.work, invoker: invokerWithoutRegOf },
            });
          },
        },
      },
    });
    try {
      rtRead.tools.register({
        name: "slow-read",
        description: "slow read",
        parameters: { type: "object", properties: {}, additionalProperties: true },
        effectKind: "read",
        timeoutMs: 25,
      });
      const cred = await rtRead.credentials.write({ label: "k", secret: { plaintext: textEnc.encode("sk-test") } });
      const { run } = await rtRead.startAgentRun({
        session: await rtRead.sessions.create(),
        start: {
          protocol: "openai-compatible",
          endpoint: "https://api.example.com/v1/chat/completions",
          model: "m",
          credentialRef: cred.ref,
          messages: [{ role: "user", text: "read" }],
        },
        agent: { idempotencyKey: "r2-5a-no-regof", mode: "build", toolNames: ["slow-read"] },
        runTool: () => new Promise<string>(() => {}),
      });
      const { terminal } = await collectUntilTerminal(run);
      expect(terminal.type).toBe("completed");
      expect(run.state).toBe("completed");
    } finally {
      await rtRead.shutdown();
    }

    // (c) Agent loop with built-in ownerGated `write` hanging inside host.applyPatch enters reconcile-required and halts.
    let releaseApplyPatch!: () => void;
    const baseHang = createMemoryHost({
      network: { model: true },
      script: {
        turns: [
          sseToolCalls([
            { id: "call-w1", name: "write", args: { path: "new1.txt", text: "hello" } },
            { id: "call-w2", name: "write", args: { path: "new2.txt", text: "second" } },
          ]),
          sseText("should-not-reach-turn-2"),
        ],
      },
    });
    let applyPatchCalls = 0;
    const hangHost = {
      ...baseHang,
      async applyPatch(req: Parameters<typeof baseHang.applyPatch>[0]) {
        applyPatchCalls += 1;
        await new Promise<void>((resolve) => {
          releaseApplyPatch = resolve;
        });
        return baseHang.applyPatch(req);
      },
    };
    const rtWrite = await openForInspection({
      app: APP,
      host: hangHost,
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", match: { what: "path" } }],
      config: { tool: { maxTimeoutMs: 40 } },
    });
    try {
      const cred = await rtWrite.credentials.write({ label: "k", secret: { plaintext: textEnc.encode("sk-test") } });
      const grant = await rtWrite.workspace.authorize({ path: "/proj-hang" });
      const { run, control } = await rtWrite.startAgentRun({
        session: await rtWrite.sessions.create(),
        rootRef: grant.ref,
        start: {
          protocol: "openai-compatible",
          endpoint: "https://api.example.com/v1/chat/completions",
          model: "m",
          credentialRef: cred.ref,
          messages: [{ role: "user", text: "write both" }],
        },
        agent: { idempotencyKey: "r2-5c-write-hang", mode: "build" },
      });
      const { terminal, events } = await collectUntilTerminal(run);
      expect(terminal.type).toBe("failed");
      expect(control.state).toBe("reconcile-required");
      expect(control.canRetry).toBe(false);
      expect(applyPatchCalls).toBe(1);
      const toolResults = events.filter(
        (e): e is Extract<ModelEvent, { type: "tool-result" }> => e.type === "tool-result",
      );
      expect(toolResults).toHaveLength(2);
      expect(toolResults[0]?.errorCode).toBe("TOOL_TIMEOUT");
      expect(toolResults[1]?.errorCode).toBe("TOOL_INTERRUPTED");
      expect(events.some((e) => e.type === "text-delta")).toBe(false);
    } finally {
      releaseApplyPatch?.();
      await rtWrite.shutdown();
    }
  });

  it("#6 control.ts: throwing disarm() does not block terminal/reconcile transitions and sleep() caches numeric untilMs across notify()", async () => {
    const frozen = freezeStart({
      start: { idempotencyKey: "r2-sleep", mode: "build" },
      posture: { ...DEFAULT_POSTURE, sandbox: "workspace-write" },
      assembled: { workspace: true },
      networkCeiling: { model: true },
      defaultMaxTurns: 8,
      availableToolNames: [],
    });
    const control = createAgentControl(frozen, {
      maxSleepMs: 5_000,
      onSleep: async () => ({
        nowMs: 10_000,
        disarm: () => {
          throw new Error("disarm boom");
        },
      }),
    });
    // Subscriber synchronously calls resume() when sleep notifies -> must NOT make returned untilMs undefined.
    let resumedInNotify = false;
    const unsub = control.subscribe(() => {
      if (control.state === "sleeping" && !resumedInNotify) {
        resumedInNotify = true;
        control.resume();
      }
    });
    const receipt = await control.sleep(250);
    expect(receipt).toEqual({ untilMs: 10_250, ms: 250 });
    expect(control.state).toBe("running");
    expect(control.sleepUntilMs).toBeUndefined();
    unsub();

    // Throwing disarm must not block stop() / markReconcileRequired()
    await control.sleep(100);
    expect(control.state).toBe("sleeping");
    expect(() => control.markReconcileRequired()).not.toThrow();
    expect(control.state).toBe("reconcile-required");

    const control2 = createAgentControl(frozen, {
      maxSleepMs: 5_000,
      onSleep: async () => ({
        nowMs: 20_000,
        disarm: () => {
          throw new Error("disarm boom 2");
        },
      }),
    });
    await control2.sleep(100);
    expect(() => control2.stop("cancelled")).not.toThrow();
    expect(control2.state).toBe("cancelled");
  });

  it("#7 workspace: externally cancelled applyPatch acquires zero leases; runCommand cleans stopIntent in finally without breaking replay", async () => {
    const base = createMemoryHost({ files: { "a.ts": "old\n" } });
    let leaseCalls = 0;
    const host = {
      ...base,
      async acquireLease(req: Parameters<typeof base.acquireLease>[0]) {
        leaseCalls += 1;
        return base.acquireLease(req);
      },
      async waitLease(req: Parameters<typeof base.waitLease>[0]) {
        leaseCalls += 1;
        return base.waitLease(req);
      },
    };
    const runtime = await openForInspection({
      app: APP,
      host,
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
      rules: [
        { source: "user", effect: "ask", match: { what: "path" } },
        { source: "user", effect: "allow", match: { what: "command" } },
      ],
    });
    try {
      const root = await runtime.workspace.authorize({ path: "/proj" });
      const mutator = runtime.createMutator({ rootRef: root.ref, mode: "build" });
      const now = await runtime.readClock();
      const plan = await mutator.preparePatch({ path: "a.ts", nextText: "new\n" });
      const err = await catchPrologueError(() =>
        mutator.applyPatch(plan, now, {
          awaitApproval: async (effect) => runtime.effects.cancel(effect.ref),
        }),
      );
      expect(err.code).toBe("EFFECT_NOT_AUTHORIZED");
      expect(leaseCalls).toBe(0);

      // Foreground pre-cancelled command: rejected on first call AND replay, without polluting stopIntent.
      const cmdPlan = mutator.prepareCommand({ executable: "echo", argv: ["hi"] });
      await mutator.cancelCommand(cmdPlan.commandId, "timed-out");
      expect((await catchPrologueError(() => mutator.runCommand(cmdPlan, now))).code).toBe("CANCELLED");
      expect((await catchPrologueError(() => mutator.runCommand(cmdPlan, now))).code).toBe("CANCELLED");
    } finally {
      await runtime.shutdown();
    }
  });

  it("preserves JavaScript modifiers, escapes, grouping and repetitions in command matching", async () => {
    const executor = createPatternExecutor(5000);
    try {
      const expressions = ["(?i:abc)+", "(?-i:abc)+", "[.*.*]", "\\.\\*\\.\\*", "(\\d{2}:)+", "(?:INFO|WARN|ERROR)+", "(?:part\\d+)+"];
      const lines = ["AbCaBc", "abcabc", "*", ".*.*", "12:34:", "WARN", "part1part2"];
      const worker = executor.open(expressions, executor.signal);
      const hits = await worker.match(lines.join("\n"), lines.length, 100);
      expect(hits.map(hit => hit.text)).toEqual(lines);
      expect(hits.map(hit => hit.line)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    } finally { await executor.close(); }
  });
});
