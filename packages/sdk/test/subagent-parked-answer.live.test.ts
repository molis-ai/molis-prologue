import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { createRuntime, type PrologueHost, type Run, type SubagentStartedObserver } from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import { bound } from "./support/bound.js";

const cleanups: (() => Promise<unknown> | void)[] = [];
afterEach(async () => { for (const close of cleanups.splice(0).reverse()) await close(); });
const app = { appId: "prologue.child-parked-answer", appVersion: "1.0.0" };
const frame = (delta: unknown) => `data: ${JSON.stringify({ choices: [{ index: 0, delta }] })}\n\ndata: [DONE]\n\n`;
const say = (content: string) => frame({ content });
const tool = (name: string, args: unknown) => frame({ tool_calls: [{ index: 0, id: name, function: { name, arguments: JSON.stringify(args) } }] });
const ended = async (run: Run) => vi.waitFor(() => expect(run.state).toBe("completed"), { timeout: 5000 });

// SAI-06/10: actual Node storage and loopback HTTP model; reopening creates a new Runtime, not a registry mock.
for (const failure of ["none", "delivery", "projection", "projection-held", "parent-waiting", "park-write"] as const) it(`parked SDK child recovery: ${failure}`, async () => {
  const home = mkdtempSync(join(tmpdir(), "prologue-child-parked-")); cleanups.push(() => rmSync(home, { recursive: true, force: true }));
  const requests: string[] = []; let parentCalls = 0, childCalls = 0;
  const server = createServer(async (request, response) => {
    let body = ""; for await (const chunk of request) body += chunk; requests.push(body);
    const child = JSON.parse(body).messages.some((row: { role: string; content: unknown }) => row.role === "user" && JSON.stringify(row.content).includes("CHILD_PARKED_59"));
    response.writeHead(200, { "content-type": "text/event-stream" });
    response.end(child ? ++childCalls === 1 ? tool("ask-user", { why: "Which environment?" }) : say("Child received answer.")
      : ++parentCalls === 1 ? tool("dispatch-subagent", { instruction: "CHILD_PARKED_59", tools: ["ask-user"], idempotencyKey: "kid", background: ! ["parent-waiting", "park-write"].includes(failure) }) : say("Parent done."));
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  cleanups.push(async () => { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); });
  const address = server.address(); if (!address || typeof address === "string") throw new Error("No loopback server");
  let fail: typeof failure | undefined, entered!: () => void, release!: () => void;
  const refreshing = new Promise<void>(resolve => { entered = resolve; }), held = new Promise<void>(resolve => { release = resolve; });
  const open = async () => {
    const host = createNodeHost({ storageRoot: home });
    const commitBatch = host.storage.commitBatch.bind(host.storage), commit = host.storage.commit.bind(host.storage), list = host.storage.list.bind(host.storage);
    const storage: PrologueHost["storage"] = new Proxy(host.storage, { get(target, name) {
      if (name === "commit") return async (input: Parameters<typeof commit>[0]) => { if (fail === "park-write" && input.metadata?.parked) { fail = undefined; throw new Error("injected parked marker failure"); } return commit(input); };
      if (name === "commitBatch") return async (batch: Parameters<typeof commitBatch>[0]) => { if (fail === "delivery" && batch.length > 1) { fail = undefined; throw new Error("injected answer handover failure"); } return commitBatch(batch); };
      if (name === "list") return async (input: Parameters<typeof list>[0]) => { if (fail === "projection-held" && input.kind.includes("subagents")) { fail = undefined; entered(); await held; } if (fail === "projection" && input.kind.includes("subagents")) { fail = undefined; throw new Error("injected projection read failure"); } return list(input); };
      const value = Reflect.get(target, name, target); return typeof value === "function" ? value.bind(target) : value;
    } });
    const runtime = await createRuntime({ app, host: { ...host, storage }, preset: "local-agent", network: { model: true, loopback: true }, rules: [{ source: "user", effect: "allow", match: { what: "tool" } }] });
    cleanups.push(() => runtime.shutdown()); return runtime;
  };
  const first = await open();
  const credentialRef = (await first.credentials.write({ label: "synthetic", secret: { plaintext: new TextEncoder().encode("test-only") } })).ref;
  const start = { protocol: "openai-compatible" as const, endpoint: `http://127.0.0.1:${address.port}/chat`, model: "scripted", credentialRef };
  const parent = await bound(first); let observed!: Parameters<SubagentStartedObserver>[0];
  const launched = await first.startAgentRun({ ...parent, workspace: "app", start: { ...start, messages: [{ role: "user", text: "Parent task" }] },
    agent: { idempotencyKey: "parent", mode: "build", toolNames: ["dispatch-subagent", "ask-user"] }, subagents: { onStarted: value => { observed = value; } } });
  if (! ["parent-waiting", "park-write"].includes(failure)) await ended(launched.run);
  await vi.waitFor(async () => expect((await first.restorePendings()).some(one => one.origin?.run === observed?.run.ref.id)).toBe(true));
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
  expect((await opened.inputQueue()).queued).toHaveLength(1);
  await expect(runtime.sessions.answerInterrupted(child.session, child.run, before.version, pending.ref, { kind: "text", text: "duplicate" })).rejects.toMatchObject({ code: "PENDING_ALREADY_SETTLED" });
  const nextCredential = (await runtime.credentials.write({ label: "synthetic reopened", secret: { plaintext: new TextEncoder().encode("test-only") } })).ref;
  const next = await runtime.subagents.continue({ child: child.ref, expected: { parent: { session: parent.session.ref, run: launched.run.ref }, expectedRun: child.run }, history: "session", queued: "carry",
    start: { ...start, credentialRef: nextCredential, messages: [{ role: "user", text: "Continue after the answer." }] }, agent: { idempotencyKey: "continued", mode: "build" } });
  // SAI-06/08: read the original continuation policy from the reopened Node Host.
  expect(await runtime.loadPolicySnapshot(next.policy.ref.id)).toMatchObject({ ref: next.policy.ref, fingerprint: next.policy.fingerprint, rules: next.policy.rules, posture: next.policy.posture });
  expect(next.policy.takenAtMs).toBeGreaterThan(launched.policy.takenAtMs);
  try { await ended(next.run); } catch (error) { throw new Error(JSON.stringify({ state: next.run.state, parentCalls, childCalls, pendings: await runtime.restorePendings(), events: await opened.replay(next.run.ref).catch(() => opened.readRunProgress(next.run.ref)).catch(error => String(error)) }), { cause: error }); }
  expect(childCalls).toBe(2); expect(parentCalls).toBe(failure === "parent-waiting" ? 1 : 2);
  expect(requests.at(-1)).toContain("STAGING_ONLY_59");
  expect((await opened.inputQueue()).queued).toHaveLength(0);
}, 20_000);
