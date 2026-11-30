import { describe, expect, it, vi } from "vitest";
import {
  createRuntime,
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
  return createRuntime({ app: APP, host, posture: { sandbox: "workspace-write" }, rules, permissions: { port, identity: WHO } });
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
  const error = await runtime.effects.dispatch(ref, { recheck: () => true, run: async () => { runs += 1; } })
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
    const revoked = await runtime.effects.prepare(propose("exec", GIT_PUSH), now);
    const other = await runtime.effects.prepare(propose("exec", { what: "command", executable: "git", argv: ["fetch"] }), now);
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
      `data: ${JSON.stringify({ type: "content_block_start", content_block: { type: "tool_use", id: "c1", name: "slow", input: {} } })}\n`,
      'data: {"type":"message_stop"}\n',
    ] };
    const done = { frames: [`data: ${JSON.stringify({ type: "content_block_delta", delta: { type: "text_delta", text: "done" } })}\n`, 'data: {"type":"message_stop"}\n'] };
    const host = createMemoryHost({ network: { model: true }, script: { turns: [tool, done] } });
    const app = fakePort((check) => check.target.what === "tool" ? covering("g-tool", { what: "tool", name: "slow" }) : undefined);
    const runtime = await createRuntime({ app: APP, host, preset: "local-agent", network: { model: true }, posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "ask", match: { what: "tool" } }], permissions: { port: app.port, identity: WHO } });
    runtime.tools.register({ name: "slow", description: "takes a while", parameters: { type: "object", properties: {}, additionalProperties: true },
      effectKind: "local_write", timeoutMs: 30_000, idempotent: true });
    let entered!: () => void;
    let release!: () => void;
    const running = new Promise<void>((resolve) => { entered = resolve; });
    const held = new Promise<void>((resolve) => { release = resolve; });
    const runTool: ToolRunner = async () => { entered(); await held; return "LATE_RESULT"; };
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

  it("after a restart, a revocation still finds the grantId the App returned for 'allow and remember'", async () => {
    const host = createMemoryHost();
    const before = fakePort();
    const first = await runtimeWith(host, before.port, ASK_GIT);
    const now = await first.readClock();
    const effect = await first.effects.prepare(propose("exec", GIT_PUSH), now);
    await first.effects.pendings.answer(effect.pending!.ref, { kind: "effect-approval", answer: "allow", remember: { scope: "user" } }, now);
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
    const one = await first.effects.prepare(propose("exec", GIT_PUSH), now);
    const two = await first.effects.prepare(propose("exec", GIT_PUSH), now);
    expect([one.grantId, two.grantId]).toEqual(["g-1", "g-1"]);

    // Restart, with an App that now answers more widely (a direct allow).
    const after = fakePort(() => ({ outcome: "allow", via: "scope_default" }));
    const second = await runtimeWith(host, after.port);
    await second.restorePendings();
    expect((await second.effects.prepare(propose("exec", GIT_PUSH), await second.readClock())).decision).toMatchObject({ outcome: "allow", via: "scope_default" });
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

describe("App permission port: a path with no stable root is not granted for the long term", () => {
  const askSrc: PolicyRule[] = [{ source: "user", effect: "ask", match: { what: "path", under: ["src"] } }];

  it("candidates do not cover it, 'remember' degrades to once with a diagnostic and never reaches recordGrant; a deny or ask still applies", async () => {
    const app = fakePort(() => covering("g-path", { what: "path", under: ["src"] }));
    const runtime = await runtimeWith(createMemoryHost(), app.port, askSrc);
    const now = await runtime.readClock();
    const effect = await runtime.effects.prepare(propose("local_write", A_TS), now);
    expect(app.checks.at(-1)?.target).toEqual({ what: "path", segments: ["src", "a.ts"] });
    expect(effect.decision).toMatchObject({ outcome: "ask", reason: "rule-ask" });
    expect(effect.grantId).toBeUndefined();

    const outcome = await runtime.effects.pendings.answer(effect.pending!.ref, { kind: "effect-approval", answer: "allow", remember: { scope: "user" } }, now);
    expect(outcome).toMatchObject({ authorized: true, lifespan: "once" });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(app.grants).toHaveLength(0);
    expect(runtime.ledgerFailures.some((one) => one.kind === "permission-record-failed")).toBe(true);
    await runtime.shutdown();

    const denying = await runtimeWith(createMemoryHost(), fakePort(() => ({ outcome: "deny", why: "not there" })).port);
    expect((await denying.effects.prepare(propose("local_write", A_TS), await denying.readClock())).decision).toMatchObject({ outcome: "deny", reason: "rule-deny" });
    const asking = await runtimeWith(createMemoryHost(), fakePort(() => ({ outcome: "ask" })).port);
    expect((await asking.effects.prepare(propose("read", A_TS), await asking.readClock())).decision).toMatchObject({ outcome: "ask", reason: "rule-ask" });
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
    const host = createMemoryHost({ network: { model: true }, files: { "note.txt": "hello\n" }, script: { turns: [
      toolUse("dispatch-subagent", { instruction: "update note.txt", tools: ["read", "write"], idempotencyKey: "child" }), toolUse("read", { path: "note.txt" }),
      toolUse("write", { path: "note.txt", text: "updated\n" }),
    ] } });
    const parent: PermissionIdentity = { scope: "space-1", principal: "agent-parent" };
    const deriveIdentity = (from: PermissionIdentity, child: { readonly kind: string; readonly session: string }) =>
      ({ scope: from.scope, principal: `${from.principal}/${child.kind}:${child.session}` });
    const options = { app: APP, host, preset: "local-agent" as const, network: { model: true }, posture: { sandbox: "workspace-write" as const },
      rules: [{ source: "user" as const, effect: "ask" as const, match: { what: "path" as const, under: ["note.txt"] } }] };
    const first = await createRuntime({ ...options, permissions: { port: fakePort().port, identity: WHO, deriveIdentity } });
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

    // The process is gone (no shutdown): a new Runtime on the same Host answers the child's question first.
    const app = fakePort();
    const second = await createRuntime({ ...options, permissions: { port: app.port, identity: WHO, deriveIdentity } });
    const back = (await second.restorePendings()).find((one) => one.ref.id === waiting.ref.id)!;
    const outcome = await second.effects.pendings.answer(back.ref, { kind: "effect-approval", answer: "allow", remember: { scope: "user" } }, await second.readClock());
    expect(outcome.lifespan).toBe("permanent");
    expect(app.grants).toHaveLength(1);
    expect(app.grants[0]!.identity).toEqual({ scope: "space-1", principal: `agent-parent/subagent:${child.session.id}` });
    expect(app.grants[0]!.target).toEqual({ what: "path", rootId: root.ref.id, segments: ["note.txt"] });
    await vi.waitFor(() => expect(second.effects.get(back.effectRef!)?.grantId).toBe("grant-1"));
    await second.shutdown();
    await first.shutdown();
  }, 30_000);
});
