import { effectOwner, openForInspection } from "./support/storage-inspection.js";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createNodeHost } from "../src/node.js";
import { onTestFinished } from "vitest";
import { describe, expect, it, vi } from "vitest";
import {
  type EffectProposal,
  type ModelEvent,
  type PermissionAnswer,
  type PermissionCheck,
  type PermissionGrant,
  type PermissionIdentity,
  type PermissionPort,
  type PolicyRule,
  type PolicySubject,
  type RuleMatcher,
  type ToolRunner,
} from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";
import { bound } from "./support/bound.js";

const APP = { appId: "prologue.permission-revocation", appVersion: "1.0.0" };
const WHO: PermissionIdentity = { scope: "space-1", principal: "person-1" };
const START = { protocol: "anthropic-compatible" as const, endpoint: "https://api.anthropic.com/v1/messages", model: "fixture" };

/** A fake App permission service: answers from a function, records every grant, and can revoke one. */
function fakePort(answer: (check: PermissionCheck) => PermissionAnswer | undefined = () => undefined) {
  const checks: PermissionCheck[] = [];
  const grants: PermissionGrant[] = [];
  const listeners = new Set<(revoked: { readonly grantId: string }) => void>();
  let subscriptions = 0;
  const port: PermissionPort = {
    check(request) {
      checks.push(request);
      return answer(request);
    },
    recordGrant(grant) {
      grants.push(grant);
      return { grantId: `grant-${grants.length}` };
    },
    onRevoked(listener) {
      subscriptions += 1;
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
  return {
    port, checks, grants,
    revoke: (grantId: string) => { for (const listener of [...listeners]) listener({ grantId }); },
    get listening() { return listeners.size; },
    get subscriptions() { return subscriptions; },
  };
}

const covering = (grantId: string, match: RuleMatcher): PermissionAnswer =>
  ({ outcome: "candidates", candidates: [{ grantId, via: "persistent_grant", coverage: { match } }] });

async function runtimeWith(host: ReturnType<typeof createMemoryHost>, port: PermissionPort, rules: readonly PolicyRule[] = []) {
  return openForInspection({ app: APP, host, posture: { sandbox: "workspace-write" }, rules, permissions: { port, identity: WHO } });
}

let fingerprints = 0;
function propose(kind: EffectProposal["kind"], subject: PolicySubject): EffectProposal {
  fingerprints += 1;
  return { kind, subject, summary: "test", inputFingerprint: `revocation-fp-${fingerprints}` };
}

const GIT_PUSH: PolicySubject = { what: "command", executable: "git", argv: ["push"] };
const GIT: RuleMatcher = { what: "command", executable: "git" };
const A_TS: PolicySubject = { what: "path", segments: ["src", "a.ts"] };
const ASK_GIT: PolicyRule[] = [{ source: "user", effect: "ask", match: GIT }];

/** Dispatch with a target that counts how often it really ran; the refusal (if any) comes back instead of throwing. */
async function dispatchCounting(runtime: Awaited<ReturnType<typeof runtimeWith>>, ref: Parameters<typeof runtime.effects.dispatch>[0]) {
  let runs = 0;
  const error = await effectOwner(runtime).dispatch(ref, { recheck: () => true, run: async () => { runs += 1; } })
    .then(() => undefined, (failure: { readonly code?: string }) => failure);
  return { runs, code: error?.code };
}

describe("App permission port: revocation", () => {
  it("is subscribed once when the Runtime is created and unsubscribed at shutdown", async () => {
    const app = fakePort();
    const runtime = await runtimeWith(createMemoryHost(), app.port);
    expect(app.subscriptions).toBe(1);
    expect(app.listening).toBe(1);
    await runtime.shutdown();
    expect(app.listening).toBe(0);
  });

  it("an effect not yet dispatched is refused before dispatch: zero runs; an effect on another grant is untouched", async () => {
    const app = fakePort((check) => check.target.what === "command" && check.target.argv[1] === "push" ? covering("g-1", GIT) : covering("g-2", GIT));
    const runtime = await runtimeWith(createMemoryHost(), app.port);
    const now = await runtime.readClock();
    const revoked = await effectOwner(runtime).prepare(propose("exec", GIT_PUSH), now);
    const other = await effectOwner(runtime).prepare(propose("exec", { what: "command", executable: "git", argv: ["fetch"] }), now);
    expect(revoked).toMatchObject({ state: "authorized", grantId: "g-1" });
    expect(other).toMatchObject({ state: "authorized", grantId: "g-2" });

    app.revoke("g-1");
    expect(await dispatchCounting(runtime, revoked.ref)).toEqual({ runs: 0, code: "EFFECT_NOT_AUTHORIZED" });
    expect(runtime.effects.get(revoked.ref)?.state).toBe("denied");
    expect(await dispatchCounting(runtime, other.ref)).toEqual({ runs: 1, code: undefined });
    await runtime.shutdown();
  });

  it("an executing effect is aborted through its run's cancel path; its late result does not move the run on", async () => {
    const tool = { frames: [
      'data: {"type":"content_block_start","index":0,"content_block":{"type":"tool_use","id":"c1","name":"slow","input":{}}}\n',
      'data: {"type":"content_block_stop","index":0}\n',
      'data: {"type":"content_block_start","index":1,"content_block":{"type":"tool_use","id":"c2","name":"read","input":{"path":"a.ts"}}}\n',
      'data: {"type":"content_block_stop","index":1}\n',
      'data: {"type":"message_stop"}\n',
    ] };
    const done = { frames: [`data: ${JSON.stringify({ type: "content_block_delta", delta: { type: "text_delta", text: "done" } })}\n`, 'data: {"type":"message_stop"}\n'] };
    const host = createMemoryHost({ network: { model: true }, script: { turns: [tool, done] } });
    const app = fakePort((check) => check.target.what === "tool" ? covering("g-tool", { what: "tool", name: "slow" }) : undefined);
    const runtime = await openForInspection({ app: APP, host, preset: "local-agent", network: { model: true }, posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "ask", match: { what: "tool" } }], permissions: { port: app.port, identity: WHO } });
    runtime.tools.register({ name: "slow", description: "takes a while", parameters: { type: "object", properties: {}, additionalProperties: true },
      effectKind: "local_write", timeoutMs: 30_000, idempotent: true });
    let entered!: () => void;
    let release!: () => void;
    const running = new Promise<void>((resolve) => { entered = resolve; });
    const held = new Promise<void>((resolve) => { release = resolve; });
    const executed: string[] = [];
    const runTool: ToolRunner = async ({ registration }) => { executed.push(registration.name); entered(); await held; return "LATE_RESULT"; };
    try {
      const credential = await runtime.credentials.write({ label: "fixture", secret: { plaintext: new TextEncoder().encode("test-only") } });
      const root = await runtime.workspace.authorize({ path: "/project" });
      const seen: ModelEvent[] = [];
      const { run } = await runtime.startAgentRun({ session: await runtime.sessions.create(), rootRef: root.ref, runTool,
        start: { ...START, credentialRef: credential.ref, messages: [{ role: "user", text: "go" }] },
        agent: { mode: "build", idempotencyKey: `revoke-running-${Math.random()}` } });
      run.subscribe((event) => { seen.push(event); });
      await running;

      // The App's executor does not listen for a stop; the run's cancel path still keeps whatever it returns late out of the run.
      app.revoke("g-tool");
      await new Promise((resolve) => setTimeout(resolve, 20));
      release();
      await vi.waitFor(() => expect(run.state).toBe("cancelled"), { timeout: 5_000, interval: 10 });
      // The late result is never handed back to the model (no second model call), and nothing lands after the terminal event.
      expect(executed).toEqual(["slow"]);
      expect(seen.filter(e => e.type === "tool-call").map(e => e.call.id)).toEqual(["c1", "c2"]);
      expect(seen.filter(e => e.type === "tool-result" && e.callId === "c2")).toMatchObject([
        { outcome: "failed", errorCode: "TOOL_INTERRUPTED", text: expect.stringContaining("Nothing ran") },
      ]);
      expect(seen.filter((event) => event.type === "usage-recorded")).toHaveLength(1);
      const ended = seen.length;
      expect(seen[ended - 1]?.type).toBe("cancelled");
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(seen).toHaveLength(ended);
      expect(run.state).toBe("cancelled");
    } finally {
      release();
      await runtime.shutdown();
    }
  }, 20_000);

  it("an offline change to a remembered App grant cannot be skipped by dispatching the original ref", async () => {
    const host = createMemoryHost();
    const first = await runtimeWith(host, fakePort().port, ASK_GIT);
    const request = propose("exec", GIT_PUSH);
    const approved = await first.effects.submit(request);
    await first.effects.answer(approved.pending!.ref, { kind: "effect-approval", answer: "allow", remember: { scope: "user" } });
    expect(first.effects.get(approved.ref)).toMatchObject({ state: "authorized", grantId: "grant-1" });
    await first.shutdown();
    const second = await runtimeWith(host, fakePort().port, ASK_GIT);
    try {
      let count = 0;
      await expect(second.effects.dispatch(approved.ref, { recheck: () => true, run: async () => { count++; } }))
        .rejects.toMatchObject({ code: "EFFECT_NOT_AUTHORIZED" });
      expect(count).toBe(0);
      expect((await second.effects.submit(approved.proposal)).state).toBe("awaiting-approval");
    } finally { await second.shutdown(); }
  });

  it("after a restart, a revocation still finds the grantId the App returned for 'allow and remember'", async () => {
    const host = createMemoryHost();
    const before = fakePort();
    const first = await runtimeWith(host, before.port, ASK_GIT);
    const now = await first.readClock();
    const effect = await effectOwner(first).prepare(propose("exec", GIT_PUSH), now);
    await first.effects.answer(effect.pending!.ref, { kind: "effect-approval", answer: "allow", remember: { scope: "user" } });
    await vi.waitFor(() => expect(first.effects.get(effect.ref)?.grantId).toBe("grant-1"));

    // A new Runtime on the same Host: the grantId came back from storage with the effect.
    const after = fakePort();
    const second = await runtimeWith(host, after.port, ASK_GIT);
    await second.restorePendings();
    expect(second.effects.get(effect.ref)).toMatchObject({ state: "authorized", grantId: "grant-1" });
    after.revoke("grant-1");
    expect(await dispatchCounting(second, effect.ref)).toEqual({ runs: 0, code: "EFFECT_NOT_AUTHORIZED" });
    await second.shutdown();
    await first.shutdown();
  });

  it("relaxing the App's answers, restarting, or revoking another grant interrupts nothing; only onRevoked for that grant does", async () => {
    const host = createMemoryHost();
    const before = fakePort(() => covering("g-1", GIT));
    const first = await runtimeWith(host, before.port);
    const now = await first.readClock();
    const one = await effectOwner(first).prepare(propose("exec", GIT_PUSH), now);
    const two = await effectOwner(first).prepare(propose("exec", GIT_PUSH), now);
    expect([one.grantId, two.grantId]).toEqual(["g-1", "g-1"]);

    // Restart, with an App that now answers more widely (a direct allow).
    const after = fakePort(() => ({ outcome: "allow", via: "scope_default" }));
    const second = await runtimeWith(host, after.port);
    await second.restorePendings();
    expect((await effectOwner(second).prepare(propose("exec", GIT_PUSH), await second.readClock())).decision).toMatchObject({ outcome: "allow", via: "scope_default" });
    after.revoke("g-other");
    expect(second.effects.get(one.ref)?.state).toBe("authorized");
    expect(second.effects.get(two.ref)?.state).toBe("authorized");
    expect(await dispatchCounting(second, one.ref)).toEqual({ runs: 1, code: undefined });

    after.revoke("g-1");
    expect(await dispatchCounting(second, two.ref)).toEqual({ runs: 0, code: "EFFECT_NOT_AUTHORIZED" });
    expect(second.effects.get(one.ref)?.state).toBe("completed");
    await second.shutdown();
    await first.shutdown();
  });
});

describe("App permission port: a revoked grant authorises nothing afterwards", () => {
  it("a revoked candidate the App's cache still returns does not cover a new effect", async () => {
    const app = fakePort(() => covering("g-1", GIT));
    const runtime = await runtimeWith(createMemoryHost(), app.port, ASK_GIT);
    app.revoke("g-1");
    await effectOwner(runtime).pendings.sweep(await runtime.readClock()); // the revocation is applied in the write lane
    const effect = await effectOwner(runtime).prepare(propose("exec", GIT_PUSH), await runtime.readClock());
    expect(effect.state).toBe("awaiting-approval");
    expect(effect.grantId).toBeUndefined();
    await runtime.shutdown();
  });

  it("after a restart, re-preparing an effect whose grant the App revoked while nothing was listening re-gates it", async () => {
    const host = createMemoryHost();
    const first = await runtimeWith(host, fakePort(() => covering("g-1", GIT)).port, ASK_GIT);
    const proposal = propose("exec", GIT_PUSH);
    const effect = await effectOwner(first).prepare(proposal, await first.readClock());
    expect(effect).toMatchObject({ state: "authorized", grantId: "g-1" });

    // The App revoked g-1 while no Runtime was subscribed: it simply stops returning it.
    const second = await runtimeWith(host, fakePort().port, ASK_GIT);
    await second.restorePendings();
    const again = await effectOwner(second).prepare(proposal, await second.readClock());
    expect(again.ref.id).toBe(effect.ref.id);
    expect(again.state).toBe("awaiting-approval");
    expect(again.grantId).toBeUndefined();
    expect(await dispatchCounting(second, effect.ref)).toEqual({ runs: 0, code: "EFFECT_NOT_AUTHORIZED" });
    await second.shutdown();
    await first.shutdown();
  });

  it("a revocation landing while the Host opens the dispatch is refused right before running: zero runs", async () => {
    const memory = createMemoryHost();
    let opening!: () => void;
    let open!: () => void;
    const opened = new Promise<void>((resolve) => { opening = resolve; });
    const gate = new Promise<void>((resolve) => { open = resolve; });
    const host = { ...memory, openDispatch: async (input: Parameters<typeof memory.openDispatch>[0]) => {
      opening();
      await gate;
      return memory.openDispatch(input);
    } };
    const app = fakePort(() => covering("g-1", GIT));
    const runtime = await openForInspection({ app: APP, host, posture: { sandbox: "workspace-write" }, permissions: { port: app.port, identity: WHO } });
    const effect = await effectOwner(runtime).prepare(propose("exec", GIT_PUSH), await runtime.readClock());
    let runs = 0;
    const dispatched = effectOwner(runtime).dispatch(effect.ref, { recheck: () => true, run: async () => { runs += 1; } })
      .then(() => undefined, (failure: { readonly code?: string }) => failure.code);
    await opened;
    app.revoke("g-1");
    await new Promise((resolve) => setTimeout(resolve, 0));
    open();
    expect(await dispatched).toBe("EFFECT_NOT_AUTHORIZED");
    expect(runs).toBe(0);
    await runtime.shutdown();
  });

  it("an executing effect the App dispatched outside any run cannot be stopped: that is recorded", async () => {
    const app = fakePort(() => covering("g-1", GIT));
    const runtime = await runtimeWith(createMemoryHost(), app.port);
    const effect = await effectOwner(runtime).prepare(propose("exec", GIT_PUSH), await runtime.readClock());
    let entered!: () => void;
    let release!: () => void;
    const running = new Promise<void>((resolve) => { entered = resolve; });
    const held = new Promise<void>((resolve) => { release = resolve; });
    const dispatched = effectOwner(runtime).dispatch(effect.ref, { recheck: () => true, run: async () => { entered(); await held; } });
    await running;
    app.revoke("g-1");
    await vi.waitFor(() => expect(runtime.ledgerFailures.some((one) => one.kind === "permission-revoke-failed")).toBe(true));
    release();
    await dispatched;
    await runtime.shutdown();
  });

  it("an effect stored before the App's port was attached carries no identity: 'remember' is approve-once", async () => {
    const host = createMemoryHost();
    const before = await openForInspection({ app: APP, host, posture: { sandbox: "workspace-write" }, rules: ASK_GIT });
    const effect = await effectOwner(before).prepare(propose("exec", GIT_PUSH), await before.readClock());
    const app = fakePort();
    const after = await runtimeWith(host, app.port, ASK_GIT);
    await after.restorePendings();
    const outcome = await after.effects.answer(effect.pending!.ref, { kind: "effect-approval", answer: "allow", remember: { scope: "user" } });
    expect(outcome).toMatchObject({ authorized: true, lifespan: "once" });
    expect(app.grants).toHaveLength(0);
    expect(after.ledgerFailures.some((one) => one.kind === "permission-record-failed")).toBe(true);
    await after.shutdown();
    await before.shutdown();
  });
});

describe("App permission port: a path with no stable root is not granted for the long term", () => {
  const askSrc: PolicyRule[] = [{ source: "user", effect: "ask", match: { what: "path", under: ["src"] } }];

  it("candidates do not cover it, 'remember' degrades to once with a diagnostic and never reaches recordGrant; a deny or ask still applies", async () => {
    const app = fakePort(() => covering("g-path", { what: "path", under: ["src"] }));
    const runtime = await runtimeWith(createMemoryHost(), app.port, askSrc);
    const now = await runtime.readClock();
    const effect = await effectOwner(runtime).prepare(propose("local_write", A_TS), now);
    expect(app.checks.at(-1)?.target).toEqual({ what: "path", segments: ["src", "a.ts"] });
    expect(effect.decision).toMatchObject({ outcome: "ask", reason: "rule-ask" });
    expect(effect.grantId).toBeUndefined();

    const outcome = await runtime.effects.answer(effect.pending!.ref, { kind: "effect-approval", answer: "allow", remember: { scope: "user" } });
    expect(outcome).toMatchObject({ authorized: true, lifespan: "once" });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(app.grants).toHaveLength(0);
    expect(runtime.ledgerFailures.some((one) => one.kind === "permission-record-failed")).toBe(true);
    await runtime.shutdown();

    const denying = await runtimeWith(createMemoryHost(), fakePort(() => ({ outcome: "deny", why: "not there" })).port);
    expect((await effectOwner(denying).prepare(propose("local_write", A_TS), await denying.readClock())).decision).toMatchObject({ outcome: "deny", reason: "rule-deny" });
    const asking = await runtimeWith(createMemoryHost(), fakePort(() => ({ outcome: "ask" })).port);
    expect((await effectOwner(asking).prepare(propose("read", A_TS), await asking.readClock())).decision).toMatchObject({ outcome: "ask", reason: "rule-ask" });
    await denying.shutdown();
    await asking.shutdown();
  });
});

const toolUse = (name: string, input: unknown) => ({ frames: [
  `data: ${JSON.stringify({ type: "content_block_start", content_block: { type: "tool_use", id: name, name, input } })}\n`,
  'data: {"type":"message_stop"}\n',
] });

describe("App permission port: a proposal of a run keeps that run's identity and root", () => {
  it("a subagent's approval answered with 'remember' after a restart is recorded as the derived identity, on the child's root", async () => {
    const dir = mkdtempSync(join(tmpdir(), "subagent-approval-"));
    onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
    const active = join(dir, "active"), snapshot = join(dir, "snapshot");
    const host = { ...createMemoryHost({ network: { model: true }, files: { "note.txt": "hello\n" }, script: { turns: [
      toolUse("dispatch-subagent", { instruction: "update note.txt", tools: ["read", "write"], idempotencyKey: "child" }), toolUse("read", { path: "note.txt" }),
      toolUse("write", { path: "note.txt", text: "updated\n" }),
    ] } }), storage: createNodeHost({ storageRoot: active }).storage };
    const parent: PermissionIdentity = { scope: "space-1", principal: "agent-parent" };
    const deriveIdentity = (from: PermissionIdentity, child: { readonly kind: string; readonly session: string }) =>
      ({ scope: from.scope, principal: `${from.principal}/${child.kind}:${child.session}` });
    const options = { app: APP, host, preset: "local-agent" as const, network: { model: true }, posture: { sandbox: "workspace-write" as const },
      rules: [{ source: "user" as const, effect: "ask" as const, match: { what: "path" as const, under: ["note.txt"] } }] };
    const first = await openForInspection({ ...options, permissions: { port: fakePort().port, identity: WHO, deriveIdentity } });
    const credential = await first.credentials.write({ label: "fixture", secret: { plaintext: new TextEncoder().encode("test-only") } });
    const root = await first.workspace.authorize({ path: "/project" });
    const started = await first.startAgentRun({ ...(await bound(first)), rootRef: root.ref, identity: parent,
      start: { ...START, credentialRef: credential.ref, messages: [{ role: "user", text: "delegate" }] },
      agent: { mode: "build", idempotencyKey: `revocation-identity-${Math.random()}` } });
    const waiting = await vi.waitFor(async () => {
      const open = (await first.restorePendings()).find((one) => one.origin?.run !== undefined && one.origin.run !== started.run.ref.id);
      expect(open).toBeDefined();
      return open!;
    }, { timeout: 10_000, interval: 20 });
    const child = first.subagents.list()[0]!;

    // Capture the interrupted state before cleanup. The old process cannot write into the reopened snapshot.
    cpSync(active, snapshot, { recursive: true });
    await first.shutdown();
    const app = fakePort();
    const second = await openForInspection({ ...options, host: { ...host, storage: createNodeHost({ storageRoot: snapshot }).storage }, permissions: { port: app.port, identity: WHO, deriveIdentity } });
    const back = (await second.restorePendings()).find((one) => one.ref.id === waiting.ref.id)!;
    const outcome = await second.effects.answer(back.ref, { kind: "effect-approval", answer: "allow", remember: { scope: "user" } });
    expect(outcome.lifespan).toBe("permanent");
    expect(app.grants).toHaveLength(1);
    expect(app.grants[0]!.identity).toEqual({ scope: "space-1", principal: `agent-parent/subagent:${child.session.id}` });
    expect(app.grants[0]!.target).toEqual({ what: "path", rootId: root.durableKey, segments: ["note.txt"] });
    await vi.waitFor(() => expect(second.effects.get(back.effectRef!)?.grantId).toBe("grant-1"));
    await second.shutdown();
  }, 30_000);

  it("a subagent continued after its parent ended and the Runtime restarted keeps the identity it was dispatched with", async () => {
    const say = (text: string) => ({ frames: [`data: ${JSON.stringify({ type: "content_block_delta", delta: { type: "text_delta", text } })}\n`, 'data: {"type":"message_stop"}\n'] });
    const host = createMemoryHost({ network: { model: true }, files: { "note.txt": "hello\n" }, script: { turns: [
      toolUse("dispatch-subagent", { instruction: "read note.txt", tools: ["read"], idempotencyKey: "child" }),
      toolUse("read", { path: "note.txt" }), say("child read it"), say("parent done"),
      toolUse("read", { path: "note.txt" }), say("child read it again"),
    ] } });
    const parent: PermissionIdentity = { scope: "space-1", principal: "agent-parent" };
    const deriveIdentity = (from: PermissionIdentity, child: { readonly kind: string; readonly session: string }) =>
      ({ scope: from.scope, principal: `${from.principal}/${child.kind}:${child.session}` });
    const options = { app: APP, host, preset: "local-agent" as const, network: { model: true }, posture: { sandbox: "workspace-write" as const } };
    const first = await openForInspection({ ...options, permissions: { port: fakePort().port, identity: WHO, deriveIdentity } });
    const credential = await first.credentials.write({ label: "fixture", secret: { plaintext: new TextEncoder().encode("test-only") } });
    const root = await first.workspace.authorize({ path: "/project" });
    const started = await first.startAgentRun({ ...(await bound(first)), rootRef: root.ref, identity: parent,
      start: { ...START, credentialRef: credential.ref, messages: [{ role: "user", text: "delegate" }] },
      agent: { mode: "build", idempotencyKey: `revocation-continue-${Math.random()}` } });
    await vi.waitFor(() => expect(started.run.state).toBe("completed"), { timeout: 10_000, interval: 20 });
    const child = first.subagents.list()[0]!;
    await first.shutdown();

    const app = fakePort();
    const second = await openForInspection({ ...options, permissions: { port: app.port, identity: WHO, deriveIdentity } });
    // The App hands the same Host-issued root grant to the new Runtime.
    await second.workspace.adopt(root);
    const continued = await second.subagents.continue({ child: child.ref,
      start: { ...START, credentialRef: credential.ref, messages: [{ role: "user", text: "read it again" }] },
      agent: { idempotencyKey: `revocation-continue-again-${Math.random()}`, mode: "build", toolNames: ["read"] } });
    await vi.waitFor(() => expect(continued.run.state).toBe("completed"), { timeout: 10_000, interval: 20 });
    const ofChild = app.checks.filter((one) => one.origin?.run === continued.run.ref.id);
    expect(ofChild.length).toBeGreaterThan(0);
    expect(ofChild.every((one) => one.identity.principal === `agent-parent/subagent:${child.session.id}`)).toBe(true);
    await second.shutdown();
  }, 30_000);
});
