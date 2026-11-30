import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { createRuntime, type PrologueHost, type Run, type SubagentStartedObserver } from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import { withoutObservations } from "./support/node-host.js";
import { bound } from "./support/bound.js";

const cleanups: (() => Promise<unknown> | void)[] = [];
afterEach(async () => { for (const close of cleanups.splice(0).reverse()) await close(); });
const app = { appId: "prologue.child-parked-answer", appVersion: "1.0.0" };
const frame = (delta: unknown) => `data: ${JSON.stringify({ choices: [{ index: 0, delta }] })}\n\ndata: [DONE]\n\n`;
const say = (content: string) => frame({ content });
const tool = (name: string, args: unknown) => frame({ tool_calls: [{ index: 0, id: name, function: { name, arguments: JSON.stringify(args) } }] });
const ended = async (run: Run) => vi.waitFor(() => expect(run.state).toBe("completed"), { timeout: 15_000, interval: 20 });

// SAI-06/10: actual Node storage and loopback HTTP model; reopening creates a new Runtime, not a registry mock.
for (const failure of ["none", "delivery", "projection", "projection-held", "parent-waiting", "park-write", "workspace"] as const) it(`parked SDK child recovery: ${failure}`, async () => {
  const home = mkdtempSync(join(tmpdir(), "prologue-child-parked-")); cleanups.push(() => rmSync(home, { recursive: true, force: true }));
  const workspace = failure === "workspace" ? join(home, "dir") : undefined;
  if (workspace !== undefined) { mkdirSync(workspace); writeFileSync(join(workspace, "current.txt"), "ORIGINAL_WORKSPACE_59"); }
  const requests: string[] = []; let parentCalls = 0, childCalls = 0;
  const server = createServer(async (request, response) => {
    let body = ""; for await (const chunk of request) body += chunk; requests.push(body);
    const child = JSON.parse(body).messages.some((row: { role: string; content: unknown }) => row.role === "user" && JSON.stringify(row.content).includes("CHILD_PARKED_59"));
    response.writeHead(200, { "content-type": "text/event-stream" });
    response.end(child ? ++childCalls === 1 ? tool("ask-user", { why: "Which environment?" })
      : workspace !== undefined && childCalls === 2 ? tool("read", { path: "current.txt" }) : say("Child received answer.")
      : ++parentCalls === 1 ? tool("dispatch-subagent", { instruction: "CHILD_PARKED_59", tools: ["ask-user", ...(workspace === undefined ? [] : ["read"])], idempotencyKey: "kid", background: ! ["parent-waiting", "park-write"].includes(failure) }) : say("Parent done."));
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  cleanups.push(async () => { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); });
  const address = server.address(); if (!address || typeof address === "string") throw new Error("No loopback server");
  let fail: typeof failure | undefined, entered!: () => void, release!: () => void;
  let listGuard: ((root: string) => Promise<void>) | undefined;
  let prepareGuardedWrite: (() => Promise<void>) | undefined;
  const refreshing = new Promise<void>(resolve => { entered = resolve; }), held = new Promise<void>(resolve => { release = resolve; });
  const open = async () => {
    const host = withoutObservations(createNodeHost({ storageRoot: home }));
    const commitBatch = host.storage.commitBatch.bind(host.storage), commit = host.storage.commit.bind(host.storage), list = host.storage.list.bind(host.storage);
    const storage: PrologueHost["storage"] = new Proxy(host.storage, { get(target, name) {
      if (name === "commitGuarded") return async (inputs: Parameters<NonNullable<PrologueHost["storage"]["commitGuarded"]>>[0], check: () => void) => {
        await prepareGuardedWrite?.();
        return target.commitGuarded!(inputs, check);
      };
      if (name === "commit") return async (input: Parameters<typeof commit>[0]) => { if (fail === "park-write" && input.metadata?.parked) { fail = undefined; throw new Error("injected parked marker failure"); } return commit(input); };
      if (name === "commitBatch") return async (batch: Parameters<typeof commitBatch>[0]) => { if (fail === "delivery" && batch.length > 1) { fail = undefined; throw new Error("injected answer handover failure"); } return commitBatch(batch); };
      if (name === "list") return async (input: Parameters<typeof list>[0]) => { if (fail === "projection-held" && input.kind.includes("subagents")) { fail = undefined; entered(); await held; } if (fail === "projection" && input.kind.includes("subagents")) { fail = undefined; throw new Error("injected projection read failure"); } return list(input); };
      const value = Reflect.get(target, name, target); return typeof value === "function" ? value.bind(target) : value;
    } });
    const runtime = await createRuntime({ app, host: { ...host, storage, async listDir(input) {
      await listGuard?.(input.rootRef.id);
      return host.listDir(input);
    } }, preset: "local-agent", network: { model: true, loopback: true }, rules: [{ source: "user", effect: "allow", match: { what: "tool" } }] });
    cleanups.push(() => runtime.shutdown()); return runtime;
  };
  const first = await open();
  const credentialRef = (await first.credentials.write({ label: "synthetic", secret: { plaintext: new TextEncoder().encode("test-only") } })).ref;
  const start = { protocol: "openai-compatible" as const, endpoint: `http://127.0.0.1:${address.port}/chat`, model: "scripted", credentialRef };
  const parent = await bound(first); let observed!: Parameters<SubagentStartedObserver>[0];
  const originalRoot = workspace === undefined ? undefined : await first.workspace.authorize({ path: workspace, posture: "read-only" });
  if (originalRoot !== undefined) {
    await first.workspace.reader(originalRoot.ref, first.workspace.ignoreFor(originalRoot.ref)).read({ path: "current.txt" });
    expect(first.workspace.observedOn(originalRoot.ref).seen("current.txt")).toBeDefined();
  }
  const launched = await first.startAgentRun({ ...parent, ...(originalRoot === undefined ? { workspace: "app" as const } : { rootRef: originalRoot.ref }),
    start: { ...start, messages: [{ role: "user", text: "Parent task" }] },
    agent: { idempotencyKey: "parent", mode: "build", toolNames: ["dispatch-subagent", "ask-user", ...(workspace === undefined ? [] : ["read"])] }, subagents: { onStarted: value => { observed = value; } } });
  if (! ["parent-waiting", "park-write"].includes(failure)) await ended(launched.run);
  // 等孩子那一笔停泊真的落盘再往下走；忙的机器上默认 1 秒不够。
  await vi.waitFor(async () => expect((await first.restorePendings()).some(one => one.origin?.run === observed?.run.ref.id)).toBe(true), { timeout: 15_000, interval: 20 });
  const child = first.subagents.list()[0]!, pending = (await first.restorePendings()).find(one => one.origin?.run === child.run.id)!;
  if (failure === "park-write") fail = failure;
  await first.shutdown();
  const runtime = await open(), before = (await runtime.sessions.inspectRecovery(child.session)).runs.find(one => one.ref.id === child.run.id)!;
  if (failure === "park-write") {
    expect(before?.parked).toBeUndefined(); expect(before?.canAnswer).toBe(false);
    expect(runtime.subagents.get(child.ref)?.state).toBe("reconcile-required");
    await expect(runtime.sessions.answerInterrupted(child.session, child.run, before.version, pending.ref, { kind: "text", text: "must not accept" })).rejects.toMatchObject({ code: "PENDING_ALREADY_SETTLED" });
    expect((await (await runtime.sessions.open(child.session))!.inputQueue()).queued).toHaveLength(0);
    expect(childCalls).toBe(1); expect(parentCalls).toBe(1); return;
  }
  const expected = { parent: { session: parent.session.ref, run: launched.run.ref }, expectedRun: child.run };
  const nextCredential = (await runtime.credentials.write({ label: "synthetic reopened", secret: { plaintext: new TextEncoder().encode("test-only") } })).ref;
  const continuation = { child: child.ref, expected, history: "session" as const,
    start: { ...start, credentialRef: nextCredential, messages: [] }, agent: { idempotencyKey: "continued", mode: "build" as const } };
  const newRoot = workspace === undefined ? undefined : await runtime.workspace.authorize({ path: workspace, posture: "read-only" });
  const renewedRoot = originalRoot && newRoot ? { previous: originalRoot.ref, current: newRoot.ref } : undefined;
  if (renewedRoot !== undefined) {
    expect(runtime.workspace.get(renewedRoot.previous)).toBeUndefined();
    expect(runtime.subagents.get(child.ref)?.root).toEqual(renewedRoot.previous);
    expect(child.envelope?.sandbox).toBe("read-only");
    await expect(runtime.subagents.continue({ ...continuation, queued: ["not-accepted-yet"], renewedRoot })).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
  }
  expect(before, JSON.stringify({ pending, child, current: runtime.subagents.get(child.ref), events: await (await runtime.sessions.open(child.session))!.replay(child.run).catch(() => []) })).toBeDefined(); expect(before.canAnswer).toBe(true); expect(runtime.subagents.get(child.ref)?.state).toBe("reconcile-required");
  const callsBefore = requests.length; fail = failure;
  const answer = runtime.sessions.answerInterrupted(child.session, child.run, before.version, pending.ref, { kind: "text", text: "STAGING_ONLY_59" });
  if (failure === "projection-held") {
    await refreshing;
    const waitingSession = (await runtime.sessions.open(child.session))!;
    try {
      await expect(runtime.startAgentRun({ session: waitingSession, workspace: "app", start: { ...start, messages: [{ role: "user", text: "Must not start during recovery" }] },
        agent: { idempotencyKey: "blocked-during-recovery", mode: "build", toolNames: [] } })).rejects.toMatchObject({ code: "SESSION_RECOVERY_BUSY" });
      expect(requests).toHaveLength(callsBefore);
    } finally { release(); }
  }
  if (failure === "projection") await expect(answer).rejects.toThrow("injected projection"); else await answer;
  await runtime.sessions.inspectRecovery(child.session);
  expect(runtime.subagents.get(child.ref)?.state).toBe("failed");
  expect(requests).toHaveLength(callsBefore);
  const opened = (await runtime.sessions.open(child.session))!;
  const waiting = (await opened.inputQueue()).queued;
  expect(waiting).toHaveLength(1);
  const resume = { ...continuation, queued: [waiting[0]!.inputId] };
  await expect(runtime.sessions.answerInterrupted(child.session, child.run, before.version, pending.ref, { kind: "text", text: "duplicate" })).rejects.toMatchObject({ code: "PENDING_ALREADY_SETTLED" });
  if (renewedRoot !== undefined && workspace !== undefined) {
    const broader = await runtime.workspace.authorize({ path: workspace, posture: "workspace-write" });
    const used = await runtime.workspace.authorize({ path: workspace, posture: "read-only" });
    await runtime.workspace.reader(used.ref, runtime.workspace.ignoreFor(used.ref)).read({ path: "current.txt" });
    await expect(runtime.subagents.continue(resume)).rejects.toMatchObject({ code: "ROOT_NOT_FOUND" });
    await expect(runtime.subagents.continue({ ...resume, renewedRoot: { ...renewedRoot, current: renewedRoot.previous } })).rejects.toMatchObject({ code: "SUBAGENT_ESCALATION" });
    await expect(runtime.subagents.continue({ ...resume, renewedRoot: { ...renewedRoot, current: { ...renewedRoot.current, revision: 2 } } })).rejects.toMatchObject({ code: "ROOT_NOT_FOUND" });
    await expect(runtime.subagents.continue({ ...resume, renewedRoot: { ...renewedRoot, current: broader.ref } })).rejects.toMatchObject({ code: "SUBAGENT_ESCALATION" });
    await expect(runtime.subagents.continue({ ...resume, renewedRoot: { ...renewedRoot, current: used.ref } })).rejects.toMatchObject({ code: "SUBAGENT_ESCALATION" });
    await expect(runtime.subagents.continue({ ...resume, agent: { ...resume.agent, toolNames: ["write"] }, renewedRoot })).rejects.toMatchObject({ code: "SUBAGENT_ESCALATION" });
    await expect(runtime.subagents.continue({ ...resume, expected: { ...expected, parent: { ...expected.parent, run: { ...expected.parent.run, revision: 2 } } }, renewedRoot })).rejects.toMatchObject({ code: "SUBAGENT_NOT_FOUND" });
    const { expected: _expected, ...unbound } = resume;
    await expect(runtime.subagents.continue({ ...unbound, renewedRoot })).rejects.toMatchObject({ code: "SUBAGENT_ESCALATION" });
    const changed = await runtime.workspace.authorize({ path: workspace, posture: "read-only" });
    const probing = Promise.withResolvers<void>(), releaseProbe = Promise.withResolvers<void>();
    listGuard = async root => { if (root === changed.ref.id) { probing.resolve(); await releaseProbe.promise; } };
    const prepare = runtime.subagents.continue({ ...resume, renewedRoot: { ...renewedRoot, current: changed.ref } });
    try {
      await probing.promise;
      runtime.workspace.setTrusted(changed.ref, false);
      await runtime.workspace.reader(changed.ref, runtime.workspace.ignoreFor(changed.ref)).read({ path: "current.txt" });
    } finally { releaseProbe.resolve(); listGuard = undefined; }
    await expect(prepare).rejects.toMatchObject({ code: "SUBAGENT_ESCALATION" });
    expect((await opened.inputQueue()).queued).toHaveLength(1);
    expect(requests).toHaveLength(callsBefore);
    writeFileSync(join(workspace, "current.txt"), "CURRENT_WORKSPACE_59");
  }
  if (failure === "none") {
    const pendingRunsBefore = (await runtime.sessions.inspectRecovery(child.session)).runs;
    for (const hasCarry of [true, false]) {
      const atWrite = Promise.withResolvers<void>(), releaseWrite = Promise.withResolvers<void>();
      let writes = 0, granted = true;
      prepareGuardedWrite = async () => {
        if (++writes === (hasCarry ? 2 : 1)) { atWrite.resolve(); await releaseWrite.promise; }
      };
      const request = hasCarry ? resume : { ...continuation, queued: "leave" as const, start: { ...continuation.start, messages: [{ role: "user" as const, text: "Continue explicitly." }] } };
      const refusal = expect(runtime.subagents.continue({ ...request, assertBeforeAccept: () => {
        if (!granted) throw new Error("original grant withdrawn before acceptance");
      } })).rejects.toThrow("original grant withdrawn before acceptance");
      try {
        await Promise.race([atWrite.promise, refusal.then(() => { throw new Error("settled before reaching the guarded write"); })]);
        granted = false;
      } finally { releaseWrite.resolve(); }
      try { await refusal; } finally { prepareGuardedWrite = undefined; }
      expect((await opened.inputQueue()).queued).toEqual(waiting);
      expect(runtime.subagents.get(child.ref)?.run).toEqual(child.run);
      expect((await runtime.sessions.inspectRecovery(child.session)).runs).toEqual(pendingRunsBefore);
      expect(requests).toHaveLength(callsBefore);
    }
    await expect(opened.startRun(continuation.start, undefined, { carry: resume.queued })).rejects.toMatchObject({ code: "RUNTIME_OPTIONS_INVALID" });
    await expect(runtime.subagents.continue({ ...resume, queued: ["foreign-input-id"] })).rejects.toMatchObject({ code: "AGENT_START_INVALID" });
    await expect(runtime.subagents.continue({ ...resume, queued: "carry" })).rejects.toMatchObject({ code: "AGENT_START_INVALID" });
    await expect(runtime.subagents.continue({ ...resume, queued: [] })).rejects.toMatchObject({ code: "AGENT_START_INVALID" });
    await expect(runtime.subagents.continue({ ...resume, assertBeforeAccept: async () => {} })).rejects.toMatchObject({ code: "RUNTIME_OPTIONS_INVALID" });
  }
  const starting = runtime.subagents.continue({ ...resume, ...(renewedRoot === undefined ? {} : { renewedRoot }) });
  if (renewedRoot !== undefined) await expect(runtime.subagents.continue({ ...resume, renewedRoot })).rejects.toMatchObject({ code: "SUBAGENT_STILL_RUNNING" });
  const next = await starting;
  // SAI-06/08: read the original continuation policy from the reopened Node Host.
  expect(await runtime.loadPolicySnapshot(next.policy.ref.id)).toMatchObject({ ref: next.policy.ref, fingerprint: next.policy.fingerprint, rules: next.policy.rules, posture: next.policy.posture });
  expect(next.policy.takenAtMs).toBeGreaterThan(launched.policy.takenAtMs);
  try { await ended(next.run); } catch (error) { throw new Error(JSON.stringify({ state: next.run.state, parentCalls, childCalls, pendings: await runtime.restorePendings(), events: await opened.replay(next.run.ref).catch(() => opened.readRunProgress(next.run.ref)).catch(error => String(error)) }), { cause: error }); }
  expect(childCalls).toBe(workspace === undefined ? 2 : 3); expect(parentCalls).toBe(failure === "parent-waiting" ? 1 : 2);
  expect(requests.at(-1)).toContain("STAGING_ONLY_59");
  expect((await opened.inputQueue()).queued).toHaveLength(0);
  const opening = (await opened.replay(next.run.ref)).filter(event => event.type === "prompt" && event.role === "user");
  expect(opening).toHaveLength(1);
  expect(opening[0]).toMatchObject({ steerId: waiting[0]!.inputId, carried: { from: child.run.id } });
  if (renewedRoot !== undefined) {
    expect(requests.at(-1)).toContain("CURRENT_WORKSPACE_59");
    expect(next.policy.posture.sandbox).toBe("read-only");
    expect(next.run.ref).not.toEqual(child.run);
    expect(runtime.subagents.get(child.ref)).toMatchObject({ session: child.session, run: next.run.ref, root: renewedRoot.current, ...(child.workspace === undefined ? {} : { workspace: child.workspace }), attempts: [child.run, next.run.ref] });
    await expect(runtime.subagents.continue({ ...resume, renewedRoot })).rejects.toMatchObject({ code: "SUBAGENT_NOT_RUNNING" });
    await runtime.shutdown();
    const reopened = await open();
    expect(reopened.subagents.get(child.ref)).toMatchObject({ session: child.session, run: next.run.ref, root: renewedRoot.current, ...(child.workspace === undefined ? {} : { workspace: child.workspace }), parentRun: launched.run.ref });
    expect(reopened.delivery.list({ to: parent.session.ref }).some(envelope => envelope.attachments.some(one => one.kind === "subagent-result" && one.id === next.run.ref.id))).toBe(true);
  }
}, 60_000);
