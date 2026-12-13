import { effectOwner, openForInspection } from "./support/storage-inspection.js";
import { describe, expect, it } from "vitest";
import {
  type EffectProposal,
  type PermissionAnswer,
  type PermissionCheck,
  type PermissionGrant,
  type PermissionIdentity,
  type PermissionPort,
  type PolicyRule,
  type PolicySubject,
} from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";
import { bound } from "./support/bound.js";

const APP = { appId: "prologue.permission-port", appVersion: "1.0.0" };
const WHO: PermissionIdentity = { scope: "space-1", principal: "person-1" };

/** A fake App permission service: answers from a function, records every call. */
function fakePort(answer: (check: PermissionCheck) => PermissionAnswer | undefined = () => undefined, record?: (grant: PermissionGrant) => { grantId: string } | Promise<{ grantId: string }>) {
  const checks: PermissionCheck[] = [];
  const grants: PermissionGrant[] = [];
  const port: PermissionPort = {
    check(request) {
      checks.push(request);
      return answer(request);
    },
    recordGrant(grant) {
      grants.push(grant);
      return record?.(grant) ?? { grantId: `grant-${grants.length}` };
    },
    onRevoked: () => () => undefined,
  };
  return { port, checks, grants };
}

async function runtimeWith(port: PermissionPort | undefined, options: { rules?: readonly PolicyRule[]; neverPrompt?: boolean; network?: boolean } = {}) {
  return openForInspection({
    app: APP,
    host: createMemoryHost(),
    posture: { sandbox: "workspace-write", network: options.network ?? false },
    ...(options.rules === undefined ? {} : { rules: options.rules }),
    ...(options.neverPrompt === true ? { approvalPolicy: { neverPrompt: true } } : {}),
    ...(port === undefined ? {} : { permissions: { port, identity: WHO } }),
  });
}

let fingerprints = 0;
function propose(kind: EffectProposal["kind"], subject: PolicySubject, more: Partial<EffectProposal> = {}): EffectProposal {
  fingerprints += 1;
  return { kind, subject, summary: "test", inputFingerprint: `fp-${fingerprints}`, ...more };
}

const RM_ROOT: PolicySubject = { what: "command", executable: "rm", argv: ["-rf", "/"] };
const GIT_PUSH: PolicySubject = { what: "command", executable: "git", argv: ["push"] };
const A_TS: PolicySubject = { what: "path", segments: ["src", "a.ts"] };
const UPLOAD: PolicySubject = { what: "surface", surface: "browser", scope: "https://files.example", action: "upload" };
const allowAll = (via: "action_as_grant" | "scope_default" | "tier_default" = "action_as_grant"): PermissionAnswer => ({ outcome: "allow", via });

describe("App permission port: the App's answer never beats the safety floor", () => {
  it("a hard-denied command stays denied and the App is not even asked", async () => {
    const { port, checks } = fakePort(() => allowAll());
    const runtime = await runtimeWith(port);
    const effect = await effectOwner(runtime).prepare(propose("exec", RM_ROOT), await runtime.readClock());
    expect(effect.decision).toMatchObject({ outcome: "deny", reason: "hard-deny" });
    expect(checks).toHaveLength(0);
  });

  it("an org floor deny beats a covering App candidate", async () => {
    const { port } = fakePort(() => ({ outcome: "candidates", candidates: [{ grantId: "g-1", via: "persistent_grant", coverage: { match: { what: "command", executable: "git" } } }] }));
    const runtime = await runtimeWith(port, { rules: [{ source: "org", effect: "deny", match: { what: "command", executable: "git" } }] });
    const effect = await effectOwner(runtime).prepare(propose("exec", GIT_PUSH), await runtime.readClock());
    expect(effect.decision).toMatchObject({ outcome: "deny", reason: "floor-deny" });
  });

  it("a project floor ask is not waived by a covering App candidate", async () => {
    const { port } = fakePort(() => ({ outcome: "candidates", candidates: [{ grantId: "g-1", via: "persistent_grant", coverage: { match: { what: "command", executable: "git" } } }] }));
    const runtime = await runtimeWith(port, { rules: [{ source: "project", effect: "ask", match: { what: "command", executable: "git" } }] });
    const effect = await effectOwner(runtime).prepare(propose("exec", GIT_PUSH), await runtime.readClock());
    expect(effect.decision).toMatchObject({ outcome: "ask", reason: "rule-ask" });
  });
});

describe("App permission port: a direct allow covers only what an allow rule covers", () => {
  it("does not cover a sandbox escalation; a candidate approved for escalation does", async () => {
    const direct = await runtimeWith(fakePort(() => allowAll()).port);
    const escaping = propose("exec", GIT_PUSH, { escalation: true });
    expect((await effectOwner(direct).prepare(escaping, await direct.readClock())).decision).toMatchObject({ outcome: "ask", reason: "sandbox-escalation" });

    const sandboxOnly = await runtimeWith(fakePort(() => ({ outcome: "candidates", candidates: [{ grantId: "g-in", via: "persistent_grant", coverage: { match: { what: "command", executable: "git" } } }] })).port);
    expect((await effectOwner(sandboxOnly).prepare(propose("exec", GIT_PUSH, { escalation: true }), await sandboxOnly.readClock())).decision.reason).toBe("sandbox-escalation");

    const escalated = await runtimeWith(fakePort(() => ({ outcome: "candidates", candidates: [{ grantId: "g-out", via: "persistent_grant", coverage: { match: { what: "command", executable: "git" }, escalation: true } }] })).port);
    const effect = await effectOwner(escalated).prepare(propose("exec", GIT_PUSH, { escalation: true }), await escalated.readClock());
    expect(effect.decision).toMatchObject({ outcome: "allow", reason: "standing-approval", via: "persistent_grant", grantId: "g-out" });
    expect(effect.grantId).toBe("g-out");
  });

  it("does not cover sandbox grants beyond the posture; a candidate holding those grants does", async () => {
    const wantsNetwork = (): EffectProposal => propose("exec", GIT_PUSH, { grants: { network: true } });
    const direct = await runtimeWith(fakePort(() => allowAll()).port);
    expect((await effectOwner(direct).prepare(wantsNetwork(), await direct.readClock())).decision).toMatchObject({ outcome: "ask", reason: "sandbox-grant" });

    const covering = await runtimeWith(fakePort(() => ({ outcome: "candidates", candidates: [{ grantId: "g-net", via: "persistent_grant", coverage: { match: { what: "command", executable: "git" }, grants: { network: true } } }] })).port);
    expect((await effectOwner(covering).prepare(wantsNetwork(), await covering.readClock())).decision).toMatchObject({ outcome: "allow", grantId: "g-net" });
  });

  it("does not cover an upload; only a candidate naming the upload does", async () => {
    const direct = await runtimeWith(fakePort(() => allowAll()).port);
    expect((await effectOwner(direct).prepare(propose("external_send", UPLOAD), await direct.readClock())).decision).toMatchObject({ outcome: "ask", reason: "external-default" });

    const wholeSite = await runtimeWith(fakePort(() => ({ outcome: "candidates", candidates: [{ grantId: "g-site", via: "persistent_grant", coverage: { match: { what: "surface", surface: "browser", scope: "https://files.example" } } }] })).port);
    expect((await effectOwner(wholeSite).prepare(propose("external_send", UPLOAD), await wholeSite.readClock())).decision).toMatchObject({ outcome: "ask", reason: "external-default" });

    const named = await runtimeWith(fakePort(() => ({ outcome: "candidates", candidates: [{ grantId: "g-up", via: "persistent_grant", coverage: { match: { what: "surface", surface: "browser", scope: "https://files.example", action: "upload" } } }] })).port);
    expect((await effectOwner(named).prepare(propose("external_send", UPLOAD), await named.readClock())).decision).toMatchObject({ outcome: "allow", grantId: "g-up" });
  });

  it("a direct allow otherwise lands with its own via", async () => {
    const runtime = await runtimeWith(fakePort(() => allowAll("action_as_grant")).port);
    const effect = await effectOwner(runtime).prepare(propose("external_send", GIT_PUSH), await runtime.readClock());
    expect(effect.decision).toMatchObject({ outcome: "allow", reason: "rule-allow", via: "action_as_grant" });
  });
});

describe("App permission port: asks, failures and defaults", () => {
  it("neverPrompt turns the App's ask into a refusal", async () => {
    const runtime = await runtimeWith(fakePort(() => ({ outcome: "ask", why: "the App wants a person" })).port, { neverPrompt: true });
    const effect = await effectOwner(runtime).prepare(propose("read", A_TS), await runtime.readClock());
    expect(effect.decision).toMatchObject({ outcome: "deny", reason: "rule-ask", why: "the App wants a person" });
  });

  it("a throwing check is an ask (never an allow) and leaves a permission-check-failed diagnostic", async () => {
    const throwing = (): PermissionAnswer => { throw new Error("cache offline"); };
    const runtime = await runtimeWith(fakePort(throwing).port);
    // A read would be allowed by default: a failed check still does not let it through unasked.
    const effect = await effectOwner(runtime).prepare(propose("read", A_TS), await runtime.readClock());
    expect(effect.decision).toMatchObject({ outcome: "ask", reason: "rule-ask" });
    expect(runtime.ledgerFailures.some((one) => one.kind === "permission-check-failed")).toBe(true);

    const strict = await runtimeWith(fakePort(throwing).port, { neverPrompt: true });
    expect((await effectOwner(strict).prepare(propose("read", A_TS), await strict.readClock())).decision.outcome).toBe("deny");
  });

  it("candidates that cover nothing fall to the default; the first covering one wins", async () => {
    const none = await runtimeWith(fakePort(() => ({ outcome: "candidates", candidates: [{ grantId: "g-other", via: "persistent_grant", coverage: { match: { what: "command", executable: "npm" } } }] })).port);
    expect((await effectOwner(none).prepare(propose("exec", GIT_PUSH), await none.readClock())).decision).toMatchObject({ outcome: "ask", reason: "tier-default" });

    const two = await runtimeWith(fakePort(() => ({ outcome: "candidates", candidates: [
      { grantId: "g-miss", via: "persistent_grant", coverage: { match: { what: "command", executable: "npm" } } },
      { grantId: "g-first", via: "action_as_grant", coverage: { match: { what: "command", executable: "git" } } },
      { grantId: "g-second", via: "persistent_grant", coverage: { match: { what: "command" } } },
    ] })).port);
    const effect = await effectOwner(two).prepare(propose("exec", GIT_PUSH), await two.readClock());
    expect(effect.decision).toMatchObject({ outcome: "allow", via: "action_as_grant", grantId: "g-first" });
  });

  it("an App deny brings its why and detail back unchanged", async () => {
    const detail = { code: "OUTSIDE_PROJECT", folders: ["a"] };
    const runtime = await runtimeWith(fakePort(() => ({ outcome: "deny", why: "not this folder", detail })).port);
    const effect = await effectOwner(runtime).prepare(propose("local_write", A_TS), await runtime.readClock());
    expect(effect.decision).toMatchObject({ outcome: "deny", reason: "rule-deny", why: "not this folder" });
    expect(effect.decision.detail).toBe(detail);
  });

  it("an undefined answer behaves exactly like no port", async () => {
    const subjects: [EffectProposal["kind"], PolicySubject][] = [
      ["read", A_TS], ["local_write", A_TS], ["exec", GIT_PUSH], ["external_send", UPLOAD], ["exec", RM_ROOT],
    ];
    const rules: PolicyRule[] = [{ source: "user", effect: "ask", match: { what: "path", under: ["src"] }, kinds: ["local_write"] }];
    const withPort = await runtimeWith(fakePort().port, { rules });
    const without = await runtimeWith(undefined, { rules });
    for (const [kind, subject] of subjects) {
      const a = await effectOwner(withPort).prepare(propose(kind, subject), await withPort.readClock());
      const b = await effectOwner(without).prepare(propose(kind, subject), await without.readClock());
      expect(a.decision).toEqual(b.decision);
    }
  });

  it("a proposal outside any run is checked as the Runtime identity, with only structured target fields", async () => {
    const { port, checks } = fakePort();
    const runtime = await runtimeWith(port);
    const now = await runtime.readClock();
    await effectOwner(runtime).prepare(propose("external_send", { what: "tool", name: "mcp:conn-1/search", input: "{}" }), now);
    await effectOwner(runtime).prepare(propose("exec", GIT_PUSH), now);
    await effectOwner(runtime).prepare(propose("external_send", { what: "network", origin: "https://api.example:8443" }), now);
    await effectOwner(runtime).prepare(propose("local_write", A_TS), now);
    await effectOwner(runtime).prepare(propose("external_send", { what: "surface", surface: "browser", scope: "https://a.example", action: "click" }), now);
    await effectOwner(runtime).prepare(propose("destructive", { what: "surface", surface: "desktop", scope: "com.example.Mail", action: "send" }), now);
    expect(checks.every((one) => one.identity.scope === WHO.scope && one.identity.principal === WHO.principal)).toBe(true);
    expect(checks.map((one) => one.target)).toEqual([
      { what: "mcp-tool", serverId: "conn-1", toolName: "search" },
      { what: "command", argv: ["git", "push"] },
      { what: "network", origin: { scheme: "https", host: "api.example", port: 8443 } },
      { what: "path", segments: ["src", "a.ts"] },
      { what: "surface", surface: "browser", site: "https://a.example" },
      { what: "surface", surface: "desktop", site: "com.example.Mail", action: "send" },
    ]);
  });

  it("a proposal of a run this Runtime does not know is not checked as the Runtime identity: it is asked about", async () => {
    const { port, checks } = fakePort(() => allowAll());
    const runtime = await runtimeWith(port);
    const effect = await effectOwner(runtime).prepare(propose("read", A_TS, { origin: { session: "s-1", run: "r-unknown" } }), await runtime.readClock());
    expect(effect.decision).toMatchObject({ outcome: "ask", reason: "rule-ask" });
    expect(checks).toHaveLength(0);
  });
});

describe("App permission port: remembering lives in the App", () => {
  const asking: PolicyRule[] = [{ source: "user", effect: "ask", match: { what: "command", executable: "git" } }];

  it("approve and remember records the same coverage the SDK would have kept, and keeps nothing itself", async () => {
    const reference = await runtimeWith(undefined, { rules: asking });
    const first = await effectOwner(reference).prepare(propose("exec", GIT_PUSH, { escalation: true }), await reference.readClock());
    await reference.effects.answer(first.pending!.ref, { kind: "effect-approval", answer: "allow", remember: { scope: "user" } });
    const kept = reference.effects.remembered()[0]!;

    const { port, grants } = fakePort();
    const runtime = await runtimeWith(port, { rules: asking });
    const now = await runtime.readClock();
    const effect = await effectOwner(runtime).prepare(propose("exec", GIT_PUSH, { escalation: true }), now);
    const outcome = await runtime.effects.answer(effect.pending!.ref, { kind: "effect-approval", answer: "allow", remember: { scope: "user" } });
    expect(outcome.lifespan).toBe("permanent");
    expect(grants).toHaveLength(1);
    expect(grants[0]).toMatchObject({
      identity: WHO,
      target: { what: "command", argv: ["git", "push"] },
      kind: "exec",
      origin: "explicit_grant",
      coverage: { match: kept.match, kinds: kept.kinds, escalation: true },
      at: now.wallTimeMs,
    });
    expect(runtime.effects.remembered()).toEqual([]);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(runtime.effects.get(effect.ref)?.grantId).toBe("grant-1");
  });

  it("approve once does not reach the port", async () => {
    const { port, grants } = fakePort();
    const runtime = await runtimeWith(port, { rules: asking });
    const now = await runtime.readClock();
    const effect = await effectOwner(runtime).prepare(propose("exec", GIT_PUSH), now);
    const outcome = await runtime.effects.answer(effect.pending!.ref, { kind: "effect-approval", answer: "allow" });
    expect(outcome).toMatchObject({ authorized: true, lifespan: "once" });
    expect(grants).toHaveLength(0);
    expect(runtime.effects.get(effect.ref)?.grantId).toBeUndefined();
  });

  it("a run-bound approval stays in SDK memory", async () => {
    const { port, grants } = fakePort();
    const runtime = await runtimeWith(port, { rules: asking });
    runtime.effects.remember({ source: "runtime", effect: "allow", standing: true, match: { what: "path", under: ["src"] } }, { run: { kind: "run", id: "run-1", revision: 1 } });
    const effect = await effectOwner(runtime).prepare(propose("local_write", A_TS, { origin: { session: "s-1", run: "run-1" } }), await runtime.readClock());
    expect(effect.decision).toMatchObject({ outcome: "allow", reason: "standing-approval" });
    expect(grants).toHaveLength(0);
    expect(runtime.effects.remembered()).toEqual([]);
  });

  it("a failed recordGrant still lets the effect run, leaves a diagnostic, and is not retried", async () => {
    const { port, grants } = fakePort(undefined, () => Promise.reject(new Error("service down")));
    const runtime = await runtimeWith(port, { rules: asking });
    const now = await runtime.readClock();
    const effect = await effectOwner(runtime).prepare(propose("exec", GIT_PUSH), now);
    const outcome = await runtime.effects.answer(effect.pending!.ref, { kind: "effect-approval", answer: "allow", remember: { scope: "user" } });
    expect(outcome.authorized).toBe(true);
    expect(runtime.effects.get(effect.ref)?.state).toBe("authorized");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(runtime.ledgerFailures.filter((one) => one.kind === "permission-record-failed")).toHaveLength(1);
    expect(grants).toHaveLength(1);
    expect(runtime.effects.get(effect.ref)?.grantId).toBeUndefined();
  });
});

const tool = (name: string, input: unknown) => ({ frames: [
  `data: ${JSON.stringify({ type: "content_block_start", content_block: { type: "tool_use", id: name, name, input } })}\n`,
  'data: {"type":"message_stop"}\n',
] });
const say = (text: string) => ({ frames: [
  `data: ${JSON.stringify({ type: "content_block_delta", delta: { type: "text_delta", text } })}\n`,
  'data: {"type":"message_stop"}\n',
] });

describe("App permission port: identities of runs and their children", () => {
  for (const derive of [true, false]) it(`a child is checked as ${derive ? "deriveIdentity(parent, …)" : "its parent, unchanged"}`, async () => {
    const host = createMemoryHost({ network: { model: true }, files: { "note.txt": "hello\n" }, script: { turns: [
      tool("dispatch-subagent", { instruction: "update note.txt", tools: ["read", "write"], idempotencyKey: "child" }),
      tool("read", { path: "note.txt" }), tool("write", { path: "note.txt", text: "updated\n" }), say("child result"), say("parent result"),
    ] } });
    const { port, checks } = fakePort();
    const parent: PermissionIdentity = { scope: "space-1", principal: "agent-parent" };
    const runtime = await openForInspection({ app: APP, host, preset: "local-agent", network: { model: true }, posture: { sandbox: "workspace-write" },
      permissions: { port, identity: WHO, ...(derive ? { deriveIdentity: (from, child) => ({ scope: from.scope, principal: `${from.principal}/${child.kind}:${child.session}` }) } : {}) } });
    try {
      const credential = await runtime.credentials.write({ label: "fixture", secret: { plaintext: new TextEncoder().encode("test-only") } });
      const root = await runtime.workspace.authorize({ path: "/project" });
      const started = await runtime.startAgentRun({ ...(await bound(runtime)), rootRef: root.ref, identity: parent,
        start: { protocol: "anthropic-compatible", endpoint: "https://api.anthropic.com/v1/messages", model: "fixture", credentialRef: credential.ref,
          messages: [{ role: "user", text: "delegate" }] }, agent: { mode: "build", idempotencyKey: `identity-${derive}` } });
      await new Promise<void>((resolve) => started.run.subscribe((event) => { if (["completed", "failed", "cancelled"].includes(event.type)) resolve(); }));
      const child = runtime.subagents.list()[0]!;
      const ofParent = checks.filter((one) => one.origin?.run === started.run.ref.id);
      const ofChild = checks.filter((one) => one.origin?.run === child.run.id);
      expect(ofParent.length).toBeGreaterThan(0);
      expect(ofChild.length).toBeGreaterThan(0);
      expect(ofParent.every((one) => one.identity.principal === "agent-parent")).toBe(true);
      const expected = derive ? `agent-parent/subagent:${child.session.id}` : "agent-parent";
      expect(ofChild.every((one) => one.identity.principal === expected)).toBe(true);
      expect(ofChild.find((one) => one.target.what === "path")?.target).toEqual({ what: "path", rootId: root.durableKey, segments: ["note.txt"] });
    } finally { await runtime.shutdown(); }
  }, 30_000);
});
