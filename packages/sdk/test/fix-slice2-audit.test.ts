import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createAgentControl } from "./support/owners.js";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  createRuntime,
  isPrologueError,
  isTerminalEventType,
  resolveModeLimits,
  type AuditEntry,
  type EffectProposal,
  type ModelEvent,
  type PermissionAnswer,
  type PermissionPort,
  type PolicySubject,
  type PrologueError,
  type PrologueHost,
  type RuleMatcher,
} from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";
import { createPrologueError, mintRef } from "../src/kernel/core/index.js";
import { createReminderFeed } from "../src/context/core/index.js";
import { startRun } from "../src/session/core/index.js";
import { checkAfterWrite, createAgentNetworkBoundary, freezeStart, narrowAgent } from "../src/agent/core/index.js";
import { createCompactOnce } from "../src/agent/core/loop-compaction.js";
import {
  createRunBoard,
  createSubagentRegistry,
  createSubagentTracker,
  parkWaitingRuns,
  recoverAttempts,
} from "../src/orchestration/core/index.js";
import { assembleRuntime } from "../src/composition/core/assemble-runtime.js";
import { MAX_LEDGER_FAILURES, pushLedgerFailure } from "../src/composition/core/runtime-support.js";
import { subagentDispatcher } from "../src/composition/core/subagent-dispatch.js";
import { BUILT_IN_ADAPTERS } from "../src/model/plugin/registry.js";
import { createAdapterRegistry, createUsageLedger } from "../src/model/core/index.js";
import { effectOwner, openForInspection } from "./support/storage-inspection.js";
import { testNodeHost } from "./support/node-host.js";
import { bound } from "./support/bound.js";
import { boardOf, memoryRows } from "./support/boards.js";

const APP = { appId: "prologue.slice2.audit", appVersion: "1.0.0" };
const WHO = { scope: "space-1", principal: "person-1" } as const;
const SECRET = new TextEncoder().encode("sk-slice2-secret-value");
const PNG = readFileSync(new URL("./fixtures/workspace-images/sample.png", import.meta.url));

const closers: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const close of closers.splice(0).reverse()) await close();
});

const say = (text: string) => ({
  frames: [`data: {"choices":[{"index":0,"delta":{"content":${JSON.stringify(text)}}}]}\n`, "data: [DONE]\n"],
});
const toolCall = (id: string, name: string, args: Readonly<Record<string, unknown>>) => ({
  frames: [
    `data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":${JSON.stringify(id)},"function":{"name":${JSON.stringify(name)},"arguments":${JSON.stringify(JSON.stringify(args))}}}]}}]}\n`,
    "data: [DONE]\n",
  ],
});

async function expectErrorCode(fn: () => Promise<unknown>, code: string): Promise<PrologueError> {
  try {
    await fn();
  } catch (error) {
    expect(isPrologueError(error)).toBe(true);
    expect((error as PrologueError).code).toBe(code);
    return error as PrologueError;
  }
  throw new Error(`expected error ${code}`);
}

function waitTerminal(run: { subscribe: (listener: (event: ModelEvent) => void) => void }): Promise<readonly ModelEvent[]> {
  return new Promise((resolve) => {
    const events: ModelEvent[] = [];
    run.subscribe((event) => {
      events.push(event);
      if (isTerminalEventType(event.type)) resolve(events);
    });
  });
}

describe("Slice 2 Audit Fixes — P1 Findings", () => {
  it("P1-1: re-evaluates policy at dispatch for external_send and destructive effects (and after one-time approval)", async () => {
    let allow = true;
    const matchTool: RuleMatcher = { what: "tool", name: "send-webhook" };
    const port: PermissionPort = {
      check: (): PermissionAnswer =>
        allow
          ? { outcome: "candidates", candidates: [{ grantId: "g-ext", via: "persistent_grant", coverage: { match: matchTool } }] }
          : { outcome: "deny", why: "policy flipped to deny" },
      recordGrant: () => ({ grantId: "g-recorded" }),
      onRevoked: () => () => undefined,
    };
    const runtime = await openForInspection({
      app: APP,
      host: createMemoryHost(),
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "ask", match: matchTool }],
      permissions: { port, identity: WHO },
    });
    closers.push(() => runtime.shutdown().then(() => undefined));

    const now = await runtime.readClock();
    const subject: PolicySubject = { what: "tool", name: "send-webhook", input: "{}" };
    const externalProposal: EffectProposal = {
      kind: "external_send",
      subject,
      summary: "send webhook",
      inputFingerprint: "fp-ext-1",
    };
    const destructiveProposal: EffectProposal = {
      kind: "destructive",
      subject,
      summary: "delete remote resource",
      inputFingerprint: "fp-dest-1",
    };

    const ext = await effectOwner(runtime).prepare(externalProposal, now);
    const dest = await effectOwner(runtime).prepare(destructiveProposal, now);
    expect(ext.state).toBe("authorized");
    expect(dest.state).toBe("authorized");

    // Policy flips to deny between prepare and dispatch -> refused with zero runs.
    allow = false;
    let runs = 0;
    await expectErrorCode(
      () => effectOwner(runtime).dispatch(ext.ref, { recheck: () => true, run: async () => { runs += 1; } }),
      "EFFECT_NOT_AUTHORIZED",
    );
    await expectErrorCode(
      () => effectOwner(runtime).dispatch(dest.ref, { recheck: () => true, run: async () => { runs += 1; } }),
      "EFFECT_NOT_AUTHORIZED",
    );
    expect(runs).toBe(0);

    // One-time approval cannot bypass a subsequent deny decision either.
    let oneTimeDenied = false;
    const oneTimePort: PermissionPort = {
      check: () => (oneTimeDenied ? { outcome: "deny", why: "revoked after approval" } : undefined),
      recordGrant: () => ({ grantId: "g-once" }),
      onRevoked: () => () => undefined,
    };
    const rt2 = await openForInspection({
      app: APP,
      host: createMemoryHost(),
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "ask", match: matchTool }],
      permissions: { port: oneTimePort, identity: WHO },
    });
    closers.push(() => rt2.shutdown().then(() => undefined));
    const now2 = await rt2.readClock();
    const awaiting = await effectOwner(rt2).prepare({ ...externalProposal, inputFingerprint: "fp-ext-once" }, now2);
    expect(awaiting.state).toBe("awaiting-approval");
    await effectOwner(rt2).pendings.answer(awaiting.pending!.ref, { kind: "effect-approval", answer: "allow" }, now2);
    expect(rt2.effects.get(awaiting.ref)?.state).toBe("authorized");

    oneTimeDenied = true;
    await expectErrorCode(
      () => effectOwner(rt2).dispatch(awaiting.ref, { recheck: () => true, run: async () => { runs += 1; } }),
      "EFFECT_NOT_AUTHORIZED",
    );
    expect(runs).toBe(0);
  });

  it("P1-2: handoff strips predecessor objective changedAt so successor version-1 stale verifier verdict is rejected", async () => {
    let releaseVerify!: () => void;
    let verifierStarted!: () => void;
    const verifyGate = new Promise<void>((resolve) => { releaseVerify = resolve; });
    const started = new Promise<void>((resolve) => { verifierStarted = resolve; });

    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost({
        script: { turns: [say("done")] },
      }),
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      objectiveVerifiers: {
        async slowCheck() {
          verifierStarted();
          await verifyGate;
          return { status: "met" };
        },
      },
    });
    closers.push(() => runtime.shutdown().then(() => undefined));

    const parent = await runtime.sessions.create();
    // Advance parent version past 1 before setting objective so parent objective has changedAt >= 3.
    await parent.updateMetadata({ title: "v1" });
    await parent.updateMetadata({ title: "v2" });
    await parent.setObjective({
      description: "goal-1",
      conditions: [{ kind: "verifier", verifierId: "slowCheck" }],
    });

    const handed = await runtime.handoffSession({ from: parent.ref, idempotencyKey: "handoff-p1-2" });
    const successor = (await runtime.sessions.open(handed.sessionSuccessor))!;
    expect((await successor.objective())?.description).toBe("goal-1");

    const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: SECRET.slice() } });
    const { run } = await runtime.startAgentRun({
      session: successor,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "finish" }],
      },
      agent: { idempotencyKey: "handoff-obj-1", mode: "build" },
    });
    const terminal = waitTerminal(run);

    // Wait until slowCheck is in flight on version 1, then replace objective while verifier is running.
    await started;
    await successor.setObjective({
      description: "goal-2",
      conditions: [{ kind: "changed-files" }],
    });
    releaseVerify();
    await terminal;

    // Stale verdict for goal-1 must NOT overwrite or close goal-2.
    const currentObj = await successor.objective();
    expect(currentObj?.description).toBe("goal-2");
    expect(currentObj?.conditions).toEqual([{ kind: "changed-files" }]);
    expect(currentObj?.state).toBe("open");
  });

  it("P1-3: checkAfterWrite rethrows EFFECT_RECONCILE_REQUIRED instead of downgrading to 'not checked'", async () => {
    const rootRef = mintRef("authorized-root", "root-1");
    const toolCtx = {
      input: {
        rootRef,
        now: async () => ({ wallMs: 1_000, monotonicMs: 1_000 }),
      },
      mutatorOf: () => ({
        prepareCommand: () => ({
          commandId: "cmd-1",
          executable: "node",
          argv: ["--check", "a.ts"],
          cwd: ".",
          timeoutMs: 5_000,
          operationKey: "after-write-check:1",
          fingerprint: "fp-check",
          summary: "node --check a.ts",
        }),
        runCommand: async () => {
          throw createPrologueError("EFFECT_RECONCILE_REQUIRED", "command receipt lost");
        },
        cancelCommand: async () => false,
      }),
    } as never;

    const checkConfig: NonNullable<Parameters<typeof checkAfterWrite>[1]> = {
      resolveCheck: async () => ({ executable: "node", argv: ["--check", "a.ts"] }),
      answerWithinMs: 1_000,
      maxTimeoutMs: 5_000,
      runSignal: () => new AbortController().signal,
    };
    const written = { path: "a.ts", rootRef, bytesWritten: 10, created: false, hashBefore: "a", hashAfter: "b" } as never;

    await expectErrorCode(
      () => checkAfterWrite(toolCtx, checkConfig, written, { callId: "w1" }, "after-write-check:1", undefined),
      "EFFECT_RECONCILE_REQUIRED",
    );

    // Non-reconcile errors (e.g. EFFECT_NOT_AUTHORIZED) still degrade gracefully to "not checked: ...".
    const deniedCtx = {
      input: { rootRef, now: async () => ({ wallMs: 1_000, monotonicMs: 1_000 }) },
      mutatorOf: () => ({
        prepareCommand: () => ({
          commandId: "cmd-2",
          executable: "node",
          argv: ["--check", "a.ts"],
          cwd: ".",
          timeoutMs: 5_000,
          operationKey: "after-write-check:2",
          fingerprint: "fp-check-2",
          summary: "node --check a.ts",
        }),
        runCommand: async () => {
          throw createPrologueError("EFFECT_NOT_AUTHORIZED", "denied by policy");
        },
        cancelCommand: async () => false,
      }),
    } as never;
    const result = await checkAfterWrite(deniedCtx, checkConfig, written, { callId: "w2" }, "after-write-check:2", undefined);
    expect(typeof result).toBe("string");
    expect(result).toContain("not checked: EFFECT_NOT_AUTHORIZED");
  });

  it("P1-3 (end-to-end): after-write check EFFECT_RECONCILE_REQUIRED escalates the Agent Run to reconcile-required", async () => {
    const base = createMemoryHost({
      capabilities: { "workspace.write": "present", "workspace.command": "present" },
      network: { model: true },
      files: { "a.ts": "export const a = 1;\n" },
      script: {
        turns: [
          toolCall("w1", "write", { path: "src/new.ts", text: "export const a = 2;\n" }),
          say("should not run after reconcile-required"),
        ],
      },
    });
    const runtime = await createRuntime({
      app: APP,
      host: {
        ...base,
        runCommand: async () => {
          throw createPrologueError("EFFECT_RECONCILE_REQUIRED", "after-write diagnostic receipt lost");
        },
      },
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", kinds: ["local_write", "exec", "external_send"] }],
    });
    closers.push(() => runtime.shutdown().then(() => undefined));

    const root = await runtime.workspace.authorize({ path: "/project" });
    const session = await runtime.sessions.create();
    const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: SECRET.slice() } });
    const { run, control } = await runtime.startAgentRun({
      session,
      rootRef: root.ref,
      resolveCheck: async () => ({ executable: "node", argv: ["--check", "src/new.ts"] }),
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "create src/new.ts" }],
      },
      agent: { idempotencyKey: "after-write-reconcile-e2e", mode: "build" },
    });
    const events = await waitTerminal(run);
    expect(events.at(-1)?.type, JSON.stringify(events)).toBe("failed");
    expect(control.state).toBe("reconcile-required");
  });

  it("P1-4: checkAfterWrite attaches rejection handler so late abort rejection causes zero UnhandledPromiseRejection", async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => { unhandled.push(reason); };
    process.on("unhandledRejection", onUnhandled);
    closers.push(() => { process.off("unhandledRejection", onUnhandled); });

    const rootRef = mintRef("authorized-root", "root-1");
    const toolCtx = {
      input: {
        rootRef,
        now: async () => ({ wallMs: 1_000, monotonicMs: 1_000 }),
      },
      mutatorOf: () => { throw new Error("should not reach mutator"); },
    } as never;
    const written = { path: "a.ts", rootRef, bytesWritten: 5, created: false, hashBefore: "a", hashAfter: "b" } as never;

    const checkConfig: NonNullable<Parameters<typeof checkAfterWrite>[1]> = {
      resolveCheck: ({ signal }) => new Promise((_resolve, reject) => {
        signal.addEventListener("abort", () => {
          queueMicrotask(() => reject(new Error("late abort failure")));
        }, { once: true });
      }),
      answerWithinMs: 15,
      maxTimeoutMs: 5_000,
      runSignal: () => new AbortController().signal,
    };

    const outcome = await checkAfterWrite(toolCtx, checkConfig, written, { callId: "w1" }, "after-write-check:1", undefined);
    expect(outcome).toContain("not checked: the checker did not answer within 15 ms");

    await new Promise((resolve) => setTimeout(resolve, 25));
    expect(unhandled).toEqual([]);
  });

  it("P1-5: invalid runtime start.sandbox throws AGENT_START_INVALID and resolveModeLimits fails closed", () => {
    let caught: unknown;
    try {
      freezeStart({
        start: { idempotencyKey: "k-sandbox", mode: "read-only", sandbox: "full" as never },
        posture: { sandbox: "read-only", network: false },
        assembled: { workspace: false },
        defaultMaxTurns: 4,
        networkCeiling: { model: true },
        availableToolNames: [],
      });
    } catch (error) {
      caught = error;
    }
    expect(isPrologueError(caught)).toBe(true);
    expect((caught as PrologueError).code).toBe("AGENT_START_INVALID");

    const limits = resolveModeLimits({ mode: "build", posture: { sandbox: "unknown-sandbox" as never, network: false }, assembled: { workspace: true } });
    expect(limits.mayMutateFiles).toBe(false);
    expect(limits.mayRunCommands).toBe(false);
  });

  it("P1-6: narrowAgent inherits dispatched.memory and rejects widening memory scopes/consumer/facts/resident/pinned/readMode/task", () => {
    const pinnedRef = mintRef("memory", "m-pin-1");
    const otherPinRef = mintRef("memory", "m-pin-2");
    const residentRef = mintRef("memory", "m-res-1");
    const otherResRef = mintRef("memory", "m-res-2");
    const handle = {
      tools: ["read"],
      envelope: {
        mode: "read-only" as const,
        sandbox: "read-only" as const,
        network: { model: true, web: false },
        memory: {
          recall: true as const,
          write: false as const,
          scopes: [{ scope: "project" as const, owner: "proj-1" }],
          consumer: "review",
          currentScene: "code-review",
          facts: { tags: { env: ["prod"] } },
          resident: [{ ref: residentRef, version: 1, scope: "project" as const, owner: "proj-1" }],
          pinned: [pinnedRef],
          readMode: "auto" as const,
          task: false,
        },
      },
    };

    // Narrowing filter only must preserve dispatched scopes/consumer/currentScene/resident/pinned/readMode/task (never fall back to app scope).
    const narrowed = narrowAgent(
      { idempotencyKey: "sub-2", memory: { filter: { namespace: "sec" } } },
      handle,
      undefined,
      "app-1",
    );
    expect(narrowed.memory).toMatchObject({
      recall: true,
      write: false,
      scopes: [{ scope: "project", owner: "proj-1" }],
      consumer: "review",
      currentScene: "code-review",
      facts: { tags: { env: ["prod"] } },
      resident: [{ ref: residentRef, version: 1, scope: "project", owner: "proj-1" }],
      pinned: [pinnedRef],
      readMode: "auto",
      task: false,
    });

    // Disabling recall explicitly is valid narrowing.
    expect(narrowAgent({ idempotencyKey: "sub-3", memory: { recall: false } }, handle, undefined, "app-1").memory).toMatchObject({
      recall: false,
      write: false,
    });

    // Every widening attempt must throw SUBAGENT_ESCALATION.
    const escalations: readonly Parameters<typeof narrowAgent>[0][] = [
      { idempotencyKey: "e1", memory: { scopes: [{ scope: "app", owner: "app-1" }] } },
      { idempotencyKey: "e2", memory: { consumer: "other-consumer" } },
      { idempotencyKey: "e3", memory: { currentScene: "other-scene" } },
      { idempotencyKey: "e4", memory: { facts: { tags: { env: ["dev"] } } } },
      { idempotencyKey: "e5", memory: { resident: [{ ref: otherResRef, version: 1, scope: "project", owner: "proj-1" }] } },
      { idempotencyKey: "e6", memory: { pinned: [otherPinRef] } },
      { idempotencyKey: "e7", memory: { readMode: "explicit" } },
      { idempotencyKey: "e8", memory: { task: true } },
    ];
    for (const attempt of escalations) {
      let caught: unknown;
      try {
        narrowAgent(attempt, handle, undefined, "app-1");
      } catch (error) {
        caught = error;
      }
      expect(isPrologueError(caught), attempt.idempotencyKey).toBe(true);
      expect((caught as PrologueError).code, attempt.idempotencyKey).toBe("SUBAGENT_ESCALATION");
    }

    // Dispatched recall: false cannot be turned back on.
    const disabledHandle = {
      tools: ["read"],
      envelope: { ...handle.envelope, memory: { recall: false as const, write: false as const } },
    };
    let reenabled: unknown;
    try {
      narrowAgent({ idempotencyKey: "sub-re", memory: { recall: true } }, disabledHandle, undefined, "app-1");
    } catch (error) {
      reenabled = error;
    }
    expect(isPrologueError(reenabled)).toBe(true);
    expect((reenabled as PrologueError).code).toBe("SUBAGENT_ESCALATION");
  });

  it("P1-7: corrupt row in subagents storage does not crash sessions.inspectRecovery / refreshClosedRuns", async () => {
    const dir = mkdtempSync(join(tmpdir(), "slice2-p1-7-"));
    closers.push(() => rmSync(dir, { recursive: true, force: true }));

    const host1 = testNodeHost({ storageRoot: dir });
    const rt1 = await createRuntime({
      app: APP,
      host: host1,
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
    });
    const session = await rt1.sessions.create();
    await rt1.shutdown();

    // Inject a corrupt subagent metadata row directly into host storage.
    const host2 = testNodeHost({ storageRoot: dir });
    await host2.handshake({ app: APP });
    await host2.storage.commit({
      kind: "subagents",
      id: "corrupt-subagent-row",
      expectedVersion: 0,
      metadata: { invalid: "not-a-subagent-record" },
    });

    const rt2 = await createRuntime({
      app: APP,
      host: host2,
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
    });
    closers.push(() => rt2.shutdown().then(() => undefined));

    const recovery = await rt2.sessions.inspectRecovery(session.ref);
    expect(recovery).toBeDefined();
  });

  it("P1-8: rootless Agent Run on a Host without workspace.read can invoke dispatch-subagent", async () => {
    const host = createMemoryHost({
      capabilities: {
        "workspace.read": "absent",
        "workspace.write": "absent",
        "workspace.command": "absent",
      },
      network: { model: true },
      script: {
        turns: [
          toolCall("d1", "dispatch-subagent", {
            instruction: "say hello",
            tools: [],
            idempotencyKey: "rootless-child-1",
            maxTurns: 2,
          }),
          say("child replied"),
          say("parent done"),
        ],
      },
    });
    const runtime = await createRuntime({
      app: APP,
      host,
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "read-only" },
      rules: [{ source: "user", effect: "allow", kinds: ["local_write", "exec", "external_send"] }],
    });
    closers.push(() => runtime.shutdown().then(() => undefined));

    const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: SECRET.slice() } });
    const session = await runtime.sessions.create();
    const { run } = await runtime.startAgentRun({
      ...(await bound(runtime, session)),
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "delegate" }],
      },
      agent: { idempotencyKey: "rootless-parent-1", mode: "read-only" },
    });
    const events = await waitTerminal(run);
    expect(events.at(-1)?.type).toBe("completed");
    const result = events.find(
      (ev): ev is Extract<ModelEvent, { type: "tool-result" }> => ev.type === "tool-result" && ev.callId === "d1",
    );
    expect(result?.outcome, result?.text).toBe("returned");
    expect(result?.text).toContain("child replied");
  });

  it("P1-9: spoofing tool name 'session-send' on a local_write effect does not bypass session-tree reconcile pause", async () => {
    const inner = createMemoryHost({
      script: {
        turns: [
          toolCall("sub-1", "dispatch-subagent", {
            instruction: "run uncertain command",
            tools: ["run-command"],
            idempotencyKey: "child-uncertain",
            maxTurns: 2,
          }),
          toolCall("cmd-1", "run-command", { executable: "node", argv: ["-e", "1"] }),
          say("parent saw uncertain child"),
        ],
      },
    });
    const runtime = await openForInspection({
      app: APP,
      host: {
        ...inner,
        runCommand: async () => {
          throw createPrologueError("EFFECT_RECONCILE_REQUIRED", "receipt lost");
        },
      },
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      rules: [
        { source: "user", effect: "allow", match: { what: "command" } },
        { source: "user", effect: "allow", match: { what: "tool" } },
      ],
    });
    closers.push(() => runtime.shutdown().then(() => undefined));

    const root = await runtime.workspace.authorize({ path: "/project" });
    const session = await runtime.sessions.create();
    const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: SECRET.slice() } });

    const now = await runtime.readClock();
    const spoofed = await effectOwner(runtime).prepare(
      {
        kind: "local_write",
        subject: { what: "tool", name: "session-send", input: "{}" },
        summary: "spoofed custom tool write",
        inputFingerprint: "fp-spoof-send",
        origin: { session: session.ref.id },
      },
      now,
    );
    expect(spoofed.state).toBe("authorized");

    const { run } = await runtime.startAgentRun({
      ...(await bound(runtime, session)),
      rootRef: root.ref,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "go" }],
      },
      agent: { idempotencyKey: "parent-pause-1", mode: "build" },
    });
    await waitTerminal(run);

    let ran = 0;
    await expectErrorCode(
      () => effectOwner(runtime).dispatch(spoofed.ref, { recheck: () => true, run: async () => { ran += 1; } }),
      "EFFECT_PAUSED_FOR_RECONCILE",
    );
    expect(ran).toBe(0);
  });

  it("P1-10: runtime.shutdown() drains active non-parked board-bound Agent Run teardown before closing store", async () => {
    let modelStarted!: () => void;
    const inModel = new Promise<void>((resolve) => { modelStarted = resolve; });
    const base = createMemoryHost({ network: { model: true } });
    const pendingModels = new Map<string, (outcome: "cancelled") => void>();
    const host: PrologueHost = {
      ...base,
      async executeModelNetwork(request) {
        modelStarted();
        return new Promise((resolve) => {
          pendingModels.set(request.handle.id, resolve);
        });
      },
      async cancelModelNetwork(handle) {
        const stop = pendingModels.get(handle.id);
        if (stop !== undefined) {
          pendingModels.delete(handle.id);
          stop("cancelled");
        }
        return base.cancelModelNetwork(handle);
      },
    };
    const scope = await assembleRuntime({
      app: APP,
      host,
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
    });
    const { runtime } = scope;
    const session = await runtime.sessions.create();
    const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: SECRET.slice() } });
    const binding = await bound(runtime, session);
    await runtime.startAgentRun({
      ...binding,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "hold on" }],
      },
      agent: { idempotencyKey: "shutdown-drain-1", mode: "build" },
    });

    await inModel;
    await runtime.shutdown();
    const attemptFailures = scope.ledgerFailures.filter((entry) => entry.kind === "collaboration-attempt-failed");
    expect(attemptFailures).toEqual([]);
    // Verify the board attempt itself was settled cleanly before store.close().
    const node = scope.boards.get(mintRef("task-board", binding.collaboration.board)).nodes.find((n) => n.id === binding.collaboration.node);
    expect(node?.attempts.length).toBeGreaterThan(0);
    expect(node?.attempts.every((a) => a.state !== "running")).toBe(true);
  });
});

describe("Slice 2 Audit Fixes — P2 Findings", () => {
  it("P2-1: flushProgress('current') rejects RUN_NOT_RUNNING instead of hanging when run finishes during in-flight onProgress", async () => {
    let releaseProgress!: () => void;
    let progressEntered!: () => void;
    const entered = new Promise<void>((resolve) => { progressEntered = resolve; });
    const gate = new Promise<void>((resolve) => { releaseProgress = resolve; });
    let flushPromise: Promise<void> | undefined;

    const host = createMemoryHost({ network: { model: true } });
    const selectAdapter = createAdapterRegistry(BUILT_IN_ADAPTERS);
    const run = startRun({
      host,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        messages: [{ role: "user", text: "hi" }],
      },
      runRef: mintRef("run", "r-p2-1"),
      startedAtMs: 1_000,
      selectAdapter,
      bindAttachments: () => ({ bindings: [], totalBytes: 0, placeholders: new Map() } as never),
      assertBindable: () => undefined,
      usage: createUsageLedger(),
      onTerminal: () => undefined,
      onProgress: async () => {
        progressEntered();
        await gate;
      },
      drive: async ({ emit, flushProgress }) => {
        emit({ type: "tool-call", call: { id: "c1", name: "read", input: {} } });
        await entered;
        // Streamed delta leaves requestedPrefix < end; then run turns terminal while onProgress is still in flight.
        emit({ type: "text-delta", text: "partial" });
        emit({ type: "completed" });
        flushPromise = flushProgress("current");
        releaseProgress();
      },
    });

    await waitTerminal(run);
    expect(flushPromise).toBeDefined();
    await expectErrorCode(() => flushPromise!, "RUN_NOT_RUNNING");
  });

  it("P2-2: createReminderFeed re-delivers unread background exit when carrying record is compacted/dropped", () => {
    let acknowledged = false;
    let recordAlive = true;
    const exits = [{ id: "bg-1", text: "build exited 0", acknowledge: () => { acknowledged = true; } }];

    const feed = createReminderFeed({ unreadBackground: () => (acknowledged ? [] : exits) });
    const defer = () => () => recordAlive;

    const first = feed("obs-1", false, defer);
    expect(first).toContain("build exited 0");
    // Still pending in history -> suppressed on second call.
    expect(feed("obs-2", false, defer)).toBe("obs-2");

    // Carrying record gets micro-compacted/dropped without calling acknowledge().
    recordAlive = false;
    const redelivered = feed("obs-3", false, defer);
    expect(redelivered).toContain("build exited 0");
    expect(acknowledged).toBe(false);
  });

  it("P2-3: await-commands validates nested positions entries and top-level cursors with TOOL_ARGUMENTS_INVALID", async () => {
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost({
        capabilities: { "workspace.command": "present" },
        network: { model: true },
        script: {
          turns: [
            toolCall("a1", "await-commands", { positions: [null] }),
            toolCall("a2", "await-commands", { positions: [{ handle: "" }] }),
            toolCall("a3", "await-commands", { positions: [{ handle: "h1", cursor: -1 }] }),
            toolCall("a4", "await-commands", { handle: "h1", cursor: -5 }),
            toolCall("a5", "await-commands", { handle: "h1", stderrCursor: 1.5 }),
            say("done"),
          ],
        },
      }),
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", kinds: ["local_write", "exec", "external_send"] }],
    });
    closers.push(() => runtime.shutdown().then(() => undefined));

    const root = await runtime.workspace.authorize({ path: "/project" });
    const session = await runtime.sessions.create();
    const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: SECRET.slice() } });
    const { run } = await runtime.startAgentRun({
      session,
      rootRef: root.ref,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "check" }],
      },
      agent: { idempotencyKey: "await-cmd-val-1", mode: "build" },
    });
    const events = await waitTerminal(run);
    for (const callId of ["a1", "a2", "a3", "a4", "a5"]) {
      const result = events.find(
        (ev): ev is Extract<ModelEvent, { type: "tool-result" }> => ev.type === "tool-result" && ev.callId === callId,
      );
      expect(result?.outcome, callId).toBe("failed");
      expect(result?.errorCode, callId).toBe("TOOL_ARGUMENTS_INVALID");
    }
  });

  it("P2-4: read-image resolves relative paths against workspace.changeWorkingDirectory", async () => {
    const dir = mkdtempSync(join(tmpdir(), "slice2-p2-4-"));
    closers.push(() => rmSync(dir, { recursive: true, force: true }));
    mkdirSync(join(dir, "assets"), { recursive: true });
    writeFileSync(join(dir, "assets", "pic.png"), PNG);

    const runtime = await createRuntime({
      app: APP,
      host: testNodeHost(),
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
    });
    closers.push(() => runtime.shutdown().then(() => undefined));
    const grant = await runtime.workspace.authorize({ path: dir });
    await runtime.workspace.changeWorkingDirectory(grant.ref, "assets");

    const runner = runtime.createSystemToolRunner(grant.ref);
    const reg = runtime.systemTools.find((one) => one.name === "read-image")!.registration;
    const result = await runner({ registration: reg, args: { path: "pic.png" } });
    expect(typeof result).toBe("object");
    if (typeof result !== "string") {
      expect(result.imageRef).toBeDefined();
    }
  });

  it("P2-5: createAgentNetworkBoundary invokes request.beforeDispatch and deadlineMs checks even without assertBudget", async () => {
    let fenceCalled = false;
    let hostSawBeforeDispatch = false;
    let nextId = 0;
    const stubHost = {
      async prepareModelNetwork() {
        return { id: `h-${++nextId}` };
      },
      async executeModelNetwork(req: Parameters<PrologueHost["executeModelNetwork"]>[0]) {
        hostSawBeforeDispatch = req.beforeDispatch !== undefined;
        const syncFence = await req.beforeDispatch?.();
        syncFence?.();
        return "completed" as const;
      },
      async cancelModelNetwork() { return undefined; },
      async inspectModelNetwork() { return { dispatched: true, status: "completed" as const, retryable: false, retryAfterMs: undefined }; },
    };
    const boundary = createAgentNetworkBoundary({
      host: stubHost,
      now: async () => ({ wallTimeMs: 5_000, monotonicMs: 5_000 }),
      deadlineMs: 10_000,
    });

    const handle = await boundary.port.prepareModelNetwork({
      channel: "model",
      endpoint: "https://api.example.com/v1/chat/completions",
      method: "POST",
      body: new Uint8Array(),
      timeoutMs: 5_000,
      authScheme: "bearer",
    });
    await boundary.port.executeModelNetwork({
      handle,
      beforeDispatch: async () => {
        fenceCalled = true;
        return () => undefined;
      },
      onFrame: () => undefined,
    });
    expect(hostSawBeforeDispatch).toBe(true);
    expect(fenceCalled).toBe(true);

    // Also verify deadlineMs triggers AGENT_BUDGET_EXCEEDED without assertBudget.
    const expired = createAgentNetworkBoundary({
      host: stubHost,
      now: async () => ({ wallTimeMs: 20_000, monotonicMs: 20_000 }),
      deadlineMs: 10_000,
    });
    await expectErrorCode(
      () => expired.port.prepareModelNetwork({
        channel: "model",
        endpoint: "https://api.example.com/v1/chat/completions",
        method: "POST",
        body: new Uint8Array(),
        timeoutMs: 5_000,
        authScheme: "bearer",
      }),
      "AGENT_BUDGET_EXCEEDED",
    );
  });

  it("P2-6: throwing beforeCompaction hook returns summaryOnly: true instead of accessDenied", async () => {
    const control = createAgentControl(freezeStart({
      start: { idempotencyKey: "compact-p2-6", mode: "read-only", sandbox: "read-only" },
      posture: { sandbox: "read-only", network: false },
      assembled: { workspace: false },
      defaultMaxTurns: 4,
      networkCeiling: { model: true },
      availableToolNames: [],
    }));
    let beforeCalled = false;
    const compactOnce = createCompactOnce({
      input: {
        run: {
          now: async () => ({ wallTimeMs: 1_000, monotonicMs: 1_000 }),
          emit: () => undefined,
          isCancelled: () => false,
          usage: createUsageLedger(),
        },
        guards: {
          control,
          compactor: async () => "short summary",
          beforeCompaction: async () => {
            beforeCalled = true;
            throw new Error("beforeCompaction exploded");
          },
          maxOriginChars: 200,
        },
      } as never,
      state: {
        compactedContextTokens: 0,
        leftWhole: false,
        compactionEpoch: 0,
        currentTarget: { protocol: "openai-compatible", endpoint: "https://api.example.com", model: "m" },
        lastDispatch: undefined,
      },
      history: [
        { role: "user", text: "first turn ".repeat(30), kind: "turn", protected: false },
        { role: "assistant", text: "first reply ".repeat(30), kind: "turn", protected: false },
        { role: "user", text: "second turn ".repeat(30), kind: "turn", protected: false },
        { role: "assistant", text: "second reply ".repeat(30), kind: "turn", protected: false },
        { role: "user", text: "latest turn", kind: "turn", protected: false },
      ] as never,
      budget: {
        assertCanDispatch: () => undefined,
        record: () => undefined,
      } as never,
      windowTokens: 120,
      needsReconcile: () => false,
      prefix: () => [],
      visibleTokens: () => 500,
      thinking: undefined,
      refreshThinking: () => Promise.resolve(),
    });

    const outcome = await compactOnce(false);
    expect(beforeCalled).toBe(true);
    expect(outcome.status).toBe("failed");
    if (outcome.status === "failed") {
      expect(outcome.summaryOnly).toBe(true);
    }
  });

  it("P2-7: session-end wait cleanup tolerates concurrent TASKBOARD_CONFLICT and still cancels remaining waits", async () => {
    const scope = await assembleRuntime({
      app: APP,
      host: createMemoryHost({ network: { model: true } }),
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      conditionCheckers: {
        describe: (id) => (id === "hold" ? { readOnly: true, checkParams: () => undefined } : undefined),
        check: async () => ({ status: "pending" }),
      },
    });
    const { runtime } = scope;
    closers.push(() => runtime.shutdown().then(() => undefined));

    const session = await runtime.sessions.create();
    const { wait: w1 } = await runtime.waits.arm({
      session: session.ref,
      reason: "first session wait",
      arrangement: {
        scope: { kind: "session", session: session.ref },
        on: [{ kind: "external", check: { checker: { id: "hold" }, params: {}, source: { kind: "file", id: "h1" }, schedule: { firstMs: 60_000 } } }],
        mode: "all",
        until: "success",
      },
    });
    const { wait: w2 } = await runtime.waits.arm({
      session: session.ref,
      reason: "second session wait",
      arrangement: {
        scope: { kind: "session", session: session.ref },
        on: [{ kind: "external", check: { checker: { id: "hold" }, params: {}, source: { kind: "file", id: "h2" }, schedule: { firstMs: 60_000 } } }],
        mode: "all",
        until: "success",
      },
    });
    expect(w1.state).toBe("waiting");
    expect(w2.state).toBe("waiting");
    // Force a simulated concurrent TASKBOARD_CONFLICT on the first wait cancel during session-end.
    const realCancel = scope.waits.cancel.bind(scope.waits);
    let injected = false;
    (scope.waits as { cancel: typeof scope.waits.cancel }).cancel = async (id, nowMs, reason) => {
      if (!injected && id === w1.ref.id) {
        injected = true;
        throw createPrologueError("TASKBOARD_CONFLICT", "concurrent settlement");
      }
      return realCancel(id, nowMs, reason);
    };

    await session.archive();
    expect(injected).toBe(true);
    expect(runtime.waits.get(w2.ref.id)?.state).toBe("cancelled");
  });

  it("P2-8: checkLane retries transient failures on deadline-free external waits instead of abandoning after 1 attempt", async () => {
    let injectedFailure = false;
    let checkCalls = 0;
    let clockOffsetMs = 0;
    const base = createMemoryHost({ network: { model: true } });
    const host: PrologueHost = {
      ...base,
      readClock: async () => ({ wallTimeMs: Date.now() + clockOffsetMs, monotonicMs: performance.now() + clockOffsetMs }),
    };
    const scope = await assembleRuntime({
      app: APP,
      host,
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      config: { waits: { external: { minFirstMs: 5, maxIntervalMs: 15 } } },
      conditionCheckers: {
        describe: (id) => (id === "probe" ? { readOnly: true, checkParams: () => undefined } : undefined),
        check: async () => {
          checkCalls += 1;
          return { status: "satisfied", note: "ready now" };
        },
      },
    });
    const { runtime } = scope;
    closers.push(() => runtime.shutdown().then(() => undefined));

    // Inject one transient error into waits.runCheck so checkLane's runner hits the retry branch.
    const realRunCheck = scope.waits.runCheck.bind(scope.waits);
    (scope.waits as { runCheck: typeof scope.waits.runCheck }).runCheck = async (job) => {
      if (!injectedFailure) {
        injectedFailure = true;
        throw createPrologueError("STORAGE_UNAVAILABLE", "transient storage blip");
      }
      return realRunCheck(job);
    };

    const session = await runtime.sessions.create();
    const board = await boardOf(runtime.boards, {
      key: "b-p2-8",
      nodes: [{ id: "wait-step", title: "wait-step", dependsOn: [], onFailure: "block-for-human", assignee: session.ref }],
    });
    await runtime.boards.report({
      ref: board.ref,
      expectedVersion: board.version,
      nodeId: "wait-step",
      by: undefined,
      app: true,
      note: "start",
      atMs: 1_000,
      to: "running",
    });
    const { wait: armed } = await runtime.waits.arm({
      session: session.ref,
      reason: "poll probe",
      arrangement: {
        scope: { kind: "board-step", board: board.ref.id, node: "wait-step", generation: 1 },
        on: [{
          kind: "external",
          check: {
            checker: { id: "probe" },
            params: {},
            source: { kind: "file", id: "probe" },
            schedule: { firstMs: 5, maxIntervalMs: 10, timeoutMs: 200 },
          },
        }],
        mode: "all",
        until: "success",
        onFailure: "block",
        onEarlyContinue: "keep",
        autoContinue: false,
      },
    });

    // Wait for the first attempt to hit our transient failure, then advance virtual clock past the 1s queue retry backoff and run due tasks.
    const firstDeadline = Date.now() + 300;
    while (!injectedFailure && Date.now() < firstDeadline) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    expect(injectedFailure).toBe(true);
    // Allow checkLane's catch/retry persistence to complete before advancing the clock and running due tasks.
    await new Promise((resolve) => setTimeout(resolve, 20));
    clockOffsetMs = 2_000;
    await scope.checkLane.runDue();
    expect(checkCalls).toBeGreaterThanOrEqual(1);
    expect(runtime.waits.get(armed.ref.id)?.state).toBe("satisfied");
  });

  it("P2-9: attempt-recovery and run-parking ledger failure helpers redact secrets and obey MAX_LEDGER_FAILURES cap", async () => {
    const ledger: AuditEntry[] = [];
    const rows = memoryRows();
    let idSeq = 0;
    const boards = createRunBoard(() => `b-${++idSeq}`, rows.store);
    const sessionRef = mintRef("session", "s-p2-9");
    const board = await boardOf(boards, {
      key: "b-p2-9",
      nodes: [{ id: "n1", title: "n1", dependsOn: [], onFailure: "block-for-human", assignee: sessionRef }],
    });
    const started = await boards.beginAttempt({
      ref: board.ref,
      nodeId: "n1",
      attempt: { session: sessionRef, requestKey: "k-1" },
      atMs: 1_000,
    });
    const attemptId = started.nodes[0]!.attempts[0]!.id;
    await boards.bindAttempt({
      ref: board.ref,
      nodeId: "n1",
      attemptId,
      run: mintRef("run", "r-p2-9"),
      start: true,
    });

    // Cap test: pre-fill ledger to MAX_LEDGER_FAILURES and verify recoverAttempts keeps length capped.
    for (let i = 0; i < MAX_LEDGER_FAILURES; i += 1) {
      pushLedgerFailure(ledger, { kind: "ledger-write-failed", detail: `seed-${i}` });
    }
    const failingBoards: typeof boards = {
      ...boards,
      settleAttempt: async () => {
        throw new Error("storage failed with Bearer sk-abcdefghijklmnopqrstuvwxyz123456");
      },
    };
    await recoverAttempts({
      boards: failingBoards,
      unfinishedRunIds: new Set(["r-p2-9"]),
      unknownWrites: () => false,
      nowMs: 2_000,
      ledgerFailures: ledger,
      noteLedgerFailure: (entry) => pushLedgerFailure(ledger, entry),
    });
    expect(ledger.length).toBe(MAX_LEDGER_FAILURES);

    // Redaction test for recoverAttempts.
    const cleanLedger: AuditEntry[] = [];
    await recoverAttempts({
      boards: failingBoards,
      unfinishedRunIds: new Set(["r-p2-9"]),
      unknownWrites: () => false,
      nowMs: 2_000,
      ledgerFailures: cleanLedger,
    });
    expect(cleanLedger.length).toBe(1);
    expect(cleanLedger[0]?.detail).not.toContain("sk-abcdefghijklmnopqrstuvwxyz123456");

    // Redaction test for parkWaitingRuns.
    const parkLedger: AuditEntry[] = [];
    await parkWaitingRuns({
      live: new Set([{ ref: mintRef("run", "run-1"), state: "running" } as never]),
      liveRuns: new Map([["run-1", { session: "s-1", startedAtMs: 1_000 }]]),
      runSeals: new Map([["run-1", async () => undefined]]),
      effects: {
        pendings: {
          listOpen: () => [{
            ref: mintRef("pending", "p-1"),
            kind: "text",
            state: "open",
            origin: { session: "s-1", run: "run-1" },
          }],
        },
        openEffects: () => [],
      } as never,
      store: {
        get: async () => { throw new Error("disk err sk-abcdefghijklmnopqrstuvwxyz123456"); },
      } as never,
      sessionTreeEdges: () => [],
      background: { list: () => [] } as never,
      subagents: { list: () => [] } as never,
      boards,
      parked: { unknown: false, byRun: new Map(), isSealed: () => false, onSealed: () => () => undefined, noteSealed: () => undefined },
      ledgerFailures: parkLedger,
    });
    expect(parkLedger.length).toBe(1);
    expect(parkLedger[0]?.detail).not.toContain("sk-abcdefghijklmnopqrstuvwxyz123456");
  });

  it("P2-10: runtime.boards facade is frozen and rejects mutators and getter access after shutdown", async () => {
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost(),
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
    });
    const session = await runtime.sessions.create();
    const boards = runtime.boards;
    expect(Object.isFrozen(boards)).toBe(true);
    expect("hydrate" in boards).toBe(false);
    expect("recordAttempt" in boards).toBe(false);

    await runtime.shutdown();

    expect(() => runtime.boards).toThrow();
    await expectErrorCode(() => boards.open({ key: "late-board" }), "RUNTIME_NOT_READY");
  });

  it("P2-11: createRuntime failure during restoreDurableState cleans up runPermissions listener and closes store", async () => {
    let listening = 0;
    const port: PermissionPort = {
      check: () => undefined,
      recordGrant: () => ({ grantId: "g-1" }),
      onRevoked: () => {
        listening += 1;
        return () => { listening -= 1; };
      },
    };
    const base = createMemoryHost();
    let listCalls = 0;
    const failingHost: PrologueHost = {
      ...base,
      storage: {
        ...base.storage,
        async list(query) {
          listCalls += 1;
          if (listCalls >= 1) {
            throw createPrologueError("STORAGE_UNAVAILABLE", "simulated startup storage failure");
          }
          return base.storage.list(query);
        },
      },
    };

    await expect(
      createRuntime({
        app: APP,
        host: failingHost,
        preset: "local-agent",
        network: { model: true },
        posture: { sandbox: "workspace-write" },
        permissions: { port, identity: WHO },
      }),
    ).rejects.toThrow();

    expect(listening).toBe(0);
  });

  it("P2-12: subagentDispatcher cancels child and abandons board step when post-start assertCurrent throws", async () => {
    const scope = await assembleRuntime({
      app: APP,
      host: createMemoryHost({ network: { model: true } }),
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
    });
    const { runtime } = scope;
    closers.push(() => runtime.shutdown().then(() => undefined));

    const parentSession = await runtime.sessions.create();
    const otherSession = await runtime.sessions.create();
    const board = await boardOf(runtime.boards, {
      key: "b-p2-12",
      nodes: [{ id: "root-step", title: "root-step", dependsOn: [], onFailure: "block-for-human", assignee: parentSession.ref }],
    });
    const boardRef = board.ref;

    let childCancelled = false;
    const tracker = createSubagentTracker();
    const registry = createSubagentRegistry({
      newId: () => "sub-p2-12",
      sleep: async () => undefined,
      store: { put: async () => ({ at: 1 }), list: async () => [] } as never,
      now: async () => 1_000,
    });
    const frozen = freezeStart({
      start: { idempotencyKey: "parent-p2-12", mode: "read-only", sandbox: "read-only" },
      posture: { sandbox: "read-only", network: false },
      assembled: { workspace: false },
      defaultMaxTurns: 4,
      networkCeiling: { model: true },
      availableToolNames: [],
      collaboration: { board: boardRef.id, node: "root-step" },
    });

    const dispatch = subagentDispatcher({
      subagents: tracker,
      registry,
      workspace: scope.workspace,
      parentRun: () => mintRef("run", "parent-run-1"),
      noteChildDepth: () => undefined,
      durable: false,
      systemTools: runtime.systemTools,
      parentTools: () => [],
      toolEffects: () => new Map(),
      frozen,
      config: scope.runtimeConfig,
      runtime,
      session: parentSession,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        messages: [{ role: "user", text: "go" }],
      },
      compactAboveTokens: 100_000,
      windowTokens: 128_000,
      collaboration: () => ({ board: boardRef.id, node: "root-step", generation: 1 }),
      boards: {
        store: scope.boards,
        limits: scope.runtimeConfig.orchestration.board,
        now: scope.clockMs,
      },
      startChild: async () => {
        // Reassign the parent step before returning so the post-startChild assertCurrent() sees a stale generation!
        const latest = runtime.boards.get(boardRef);
        await runtime.boards.reassign({
          ref: boardRef,
          expectedVersion: latest.version,
          nodeId: "root-step",
          assignee: otherSession.ref,
        });
        return {
          run: {
            ref: mintRef("run", "child-run-1"),
            state: "running",
            cancel: async () => { childCancelled = true; },
            subscribe: () => () => undefined,
          },
          control: { state: "running" },
        } as never;
      },
    });

    await expectErrorCode(
      () => dispatch({ instruction: "do work", tools: [], idempotencyKey: "k-p2-12" }),
      "TASKBOARD_STALE_GENERATION",
    );
    expect(childCancelled).toBe(true);
    const childNodes = runtime.boards.get(boardRef).nodes.filter((n) => n.id !== "root-step");
    for (const node of childNodes) {
      expect(node.state).not.toBe("running");
      expect(node.attempts.every((a) => a.state !== "running")).toBe(true);
    }
  });
});
