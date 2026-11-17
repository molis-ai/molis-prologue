import { afterEach, expect, it, vi } from "vitest";
import { createRuntime, type Runtime, type Run, type SubagentStartedObserver, type PrologueHost } from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";
import { bound } from "./support/bound.js";

const runtimes: Runtime[] = [];
afterEach(async () => { for (const runtime of runtimes.splice(0)) await runtime.shutdown(); });
const say = (text: string) => ({ frames: [
  `data: {"type":"content_block_delta","delta":{"type":"text_delta","text":${JSON.stringify(text)}}}\n`,
  'data: {"type":"message_stop"}\n',
] });
const finished = async (run: Run) => vi.waitFor(() => expect(["completed", "failed", "cancelled", "tripped", "circuit-tripped"]).toContain(run.state));

async function pausedChild(ephemeral = false, atInitialClaim?: (runtime: Runtime) => Promise<void>) {
  const inner = createMemoryHost({ network: { model: true }, script: { turns: [
    { frames: ['data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"dispatch","name":"dispatch-subagent","input":{"instruction":"child task","idempotencyKey":"child","tools":[],"background":true}}}\n', 'data: {"type":"message_stop"}\n'] },
    say("parent done"), say("child answer"), say("continued answer"),
  ] } });
  let clockBarrier: (() => Promise<void>) | undefined;
  let commitBarrier: ((request: Parameters<PrologueHost["storage"]["commit"]>[0]) => Promise<void>) | undefined;
  let prepares = 0;
  const commit = inner.storage.commit.bind(inner.storage);
  inner.storage.commit = async request => { await commitBarrier?.(request); return commit(request); };
  const requests: { sessionId: string; body: string }[] = [];
  const runtime = await createRuntime({ app: { appId: "prologue.subagent-input", appVersion: "0.1.0" },
    host: { ...inner, readClock: async () => { await clockBarrier?.(); return inner.readClock(); },
      prepareModelNetwork: async input => { prepares++; return inner.prepareModelNetwork(input); },
    },
    preset: "local-agent", network: { model: true },
    rules: [{ source: "user", effect: "allow", match: { what: "tool" } }],
    onModelRequest: event => requests.push({ sessionId: event.sessionId, body: new TextDecoder().decode(event.body) }),
  });
  runtimes.push(runtime);
  commitBarrier = async request => {
    if (request.kind.includes("subagents") && request.secureBody && JSON.parse(new TextDecoder().decode(request.secureBody)).state === "running") {
      await atInitialClaim?.(runtime);
    }
  };
  const credential = await runtime.credentials.write({ label: "test", secret: { plaintext: new TextEncoder().encode("test-only") } });
  const model = { protocol: "anthropic-compatible" as const, endpoint: "https://api.anthropic.com/v1/messages", model: "test", credentialRef: credential.ref };
  const parent = await bound(runtime, { ephemeral });
  let observed!: Parameters<SubagentStartedObserver>[0];
  const start = await runtime.startAgentRun({ ...parent, workspace: "app", start: { ...model, messages: [{ role: "user", text: "parent task" }] },
    agent: { idempotencyKey: "parent", mode: "build", toolNames: ["dispatch-subagent"] },
    subagents: { onStarted: child => { observed = child; child.control.pause(); } },
  });
  await finished(start.run);
  await vi.waitFor(() => expect(observed?.control.state).toBe("paused"));
  const child = runtime.subagents.list()[0]!;
  const target = { child: child.ref, parent: { session: parent.session.ref, run: start.run.ref }, expectedRun: child.run };
  return { runtime, child, target, observed, model, parent, requests, get prepares() { return prepares; },
    clock: (barrier?: () => Promise<void>) => { clockBarrier = barrier; },
    commit: (barrier?: (request: Parameters<PrologueHost["storage"]["commit"]>[0]) => Promise<void>) => { commitBarrier = barrier; },
  };
}

it("SAI-03/04/08: direct user input reaches only the exact child once; stale attempts and parents deliver nothing", async () => {
  const ctx = await pausedChild();
  const input = { ...ctx.target, key: "user-one", text: "Please compare the two drafts verbatim." };
  const first = await ctx.runtime.subagents.send(input);
  expect(await ctx.runtime.subagents.send(input)).toEqual({ ...first, replayed: true });
  await expect(ctx.runtime.subagents.send({ ...input, text: "different" })).rejects.toMatchObject({ code: "RUNTIME_IDEMPOTENCY_CONFLICT" });
  await expect(ctx.runtime.subagents.send({ ...input, key: "wrong-run", expectedRun: { ...input.expectedRun, id: "old" } })).rejects.toMatchObject({ code: "SUBAGENT_NOT_RUNNING" });
  await expect(ctx.runtime.subagents.send({ ...input, key: "wrong-parent", parent: { ...input.parent, session: { ...input.parent.session, id: "other" } } })).rejects.toMatchObject({ code: "SUBAGENT_NOT_FOUND" });
  ctx.observed.control.resume();
  await finished(ctx.observed.run);
  const events = await ctx.observed.childSession.replay(ctx.child.run);
  const prompts = events.filter(event => event.type === "prompt" && event.steerId !== undefined);
  expect(prompts).toEqual([expect.objectContaining({ role: "user", text: input.text, key: input.key, steerId: first.inputId })]);
  expect(prompts[0]).not.toHaveProperty("source");
  expect(ctx.requests.filter(request => request.sessionId === ctx.child.session.id).some(request => request.body.includes(input.text))).toBe(true);
  expect(ctx.requests.filter(request => request.sessionId === ctx.parent.session.ref.id).some(request => request.body.includes(input.text))).toBe(false);
});

it("SAI-04/08: a listed child cannot receive input before its original relationship commits", async () => {
  let checked = false;
  const ctx = await pausedChild(false, async runtime => {
    const child = runtime.subagents.list()[0]!;
    expect(child.state).toBe("running");
    await expect(runtime.subagents.send({ child: child.ref, parent: { session: child.parentSession, run: child.parentRun },
      expectedRun: child.run, key: "before-claim", text: "must not be accepted" })).rejects.toMatchObject({ code: "SUBAGENT_NOT_RUNNING" });
    const session = (await runtime.sessions.open(child.session))!;
    expect((await session.readRunProgress(child.run)).some(event => event.type === "prompt" && event.steerId)).toBe(false);
    checked = true;
  });
  expect(checked).toBe(true);
  ctx.commit();
  const receipt = await ctx.runtime.subagents.send({ ...ctx.target, key: "after-claim", text: "now accepted" });
  expect((await ctx.parent.session.pendingInjections()).map(one => one.text).join("\n")).toContain(receipt.inputId);
});

it("SAI-07: ephemeral parents receive child input and completion through their original Session", async () => {
  const ctx = await pausedChild(true);
  const receipt = await ctx.runtime.subagents.send({ ...ctx.target, key: "ephemeral-input", text: "child-only instruction" });
  expect((await ctx.parent.session.pendingInjections()).map(one => one.text).join("\n")).toContain(receipt.inputId);
  ctx.observed.control.resume();
  await finished(ctx.observed.run);
  await vi.waitFor(async () => expect(await ctx.parent.session.pendingInjections()).toHaveLength(2));
  const next = await ctx.runtime.startAgentRun({ ...ctx.parent, workspace: "app", history: "session",
    start: { ...ctx.model, messages: [{ role: "user", text: "read the child update" }] },
    agent: { idempotencyKey: "ephemeral-parent-next", mode: "build", toolNames: [] },
  });
  await finished(next.run);
  expect(next.run.state).toBe("completed");
  const body = ctx.requests.filter(one => one.sessionId === ctx.parent.session.ref.id).at(-1)!.body;
  expect(body).toContain(receipt.inputId);
  expect(body).toContain("child answer");
  expect(body).not.toContain("child-only instruction");
  expect(await ctx.parent.session.pendingInjections()).toHaveLength(0);
  expect(ctx.runtime.ledgerFailures.filter(one => one.kind === "subagent-writeback-failed")).toHaveLength(0);
});

it("SAI-08/09: handover during input receipt preparation rejects before the prompt is recorded", async () => {
  const ctx = await pausedChild();
  let entered!: () => void;
  let release!: () => void;
  const waiting = new Promise<void>(resolve => { entered = resolve; });
  const barrier = new Promise<void>(resolve => { release = resolve; });
  ctx.clock(() => { entered(); return barrier; });
  const sent = ctx.runtime.subagents.send({ ...ctx.target, key: "late", text: "must not arrive" });
  const outcome = sent.catch(error => error);
  await waiting;
  const authority = ctx.child.authority!;
  await ctx.runtime.boards.handOver({ ref: authority.board, nodeId: authority.node, from: ctx.child.session, to: ctx.parent.session.ref, note: "person took this task back", atMs: 1 });
  ctx.clock(); release();
  expect(await outcome).toMatchObject({ code: "TASKBOARD_STALE_GENERATION" });
  const events = await ctx.observed.childSession.readRunProgress(ctx.child.run);
  expect(events.some(event => event.type === "prompt" && event.text === "must not arrive")).toBe(false);
});

it("SAI-05/07/10: natural handback permits one request-bound continuation and delivers the new attempt's result", async () => {
  const ctx = await pausedChild();
  ctx.observed.control.resume();
  await finished(ctx.observed.run);
  await vi.waitFor(() => expect(ctx.runtime.subagents.get(ctx.child.ref)?.state).toBe("completed"));
  const child = ctx.runtime.subagents.get(ctx.child.ref)!;
  expect(child.authority!.generation).toBeGreaterThan(ctx.child.authority!.generation);
  const command = { command: "subagent-continue", key: "request-one", fingerprint: "same user request" };
  let newRun: Run | undefined;
  const start = async () => {
    const continued = await ctx.runtime.subagents.continue({ child: child.ref, expected: ctx.target,
      history: "session", start: { ...ctx.model, messages: [{ role: "user", text: "Follow up in this child." }] },
      agent: { idempotencyKey: "continue-one", mode: "build" },
    });
    newRun = continued.run;
    return { child: child.ref, run: continued.run.ref };
  };
  const one = await ctx.runtime.idempotent(command, start);
  expect(await ctx.runtime.idempotent(command, start)).toEqual({ ...one, replayed: true });
  expect(await ctx.runtime.inspectIdempotent(command)).toEqual({ state: "completed", value: one.value });
  await finished(newRun!);
  expect(ctx.runtime.subagents.get(child.ref)?.attempts).toHaveLength(2);
  await vi.waitFor(async () => {
    const injections = await ctx.parent.session.pendingInjections();
    expect(injections.filter(one => one.text.includes(`run ${newRun!.ref.id}`))).toHaveLength(1);
  });
  expect(await ctx.parent.session.terminalRuns()).toHaveLength(1);
});

it("SAI-08/09: continuation preparation cannot authorize a task handed away and back", async () => {
  const ctx = await pausedChild();
  ctx.observed.control.resume();
  await finished(ctx.observed.run);
  await vi.waitFor(() => expect(ctx.runtime.subagents.get(ctx.child.ref)?.state).toBe("completed"));
  const authority = ctx.runtime.subagents.get(ctx.child.ref)!.authority!;
  let entered!: () => void;
  let release!: () => void;
  const waiting = new Promise<void>(resolve => { entered = resolve; });
  const barrier = new Promise<void>(resolve => { release = resolve; });
  const requestsBefore = ctx.requests.filter(one => one.sessionId === ctx.child.session.id).length;
  const continued = ctx.runtime.subagents.continue({ child: ctx.child.ref, expected: ctx.target,
    history: "session", readOpening: async () => { entered(); await barrier; return { status: "not-applicable" }; },
    start: { ...ctx.model, messages: [{ role: "user", text: "must not start" }] },
    agent: { idempotencyKey: "stale-start", mode: "build" },
  }).catch(error => error);
  await waiting;
  await ctx.runtime.boards.handOver({ ref: authority.board, nodeId: authority.node, from: ctx.parent.session.ref, to: ctx.child.session, note: "reassign", atMs: 2 });
  await ctx.runtime.boards.handOver({ ref: authority.board, nodeId: authority.node, from: ctx.child.session, to: ctx.parent.session.ref, note: "take back", atMs: 3 });
  release();
  expect(await continued).toMatchObject({ code: "TASKBOARD_STALE_GENERATION" });
  expect(ctx.runtime.subagents.get(ctx.child.ref)?.attempts).toHaveLength(1);
  expect(ctx.requests.filter(one => one.sessionId === ctx.child.session.id)).toHaveLength(requestsBefore);
});

it("SAI-04/08: a continuation snapshots the caller's mutable target and input before awaiting history", async () => {
  const ctx = await pausedChild();
  ctx.observed.control.resume(); await finished(ctx.observed.run);
  await vi.waitFor(() => expect(ctx.runtime.subagents.get(ctx.child.ref)?.state).toBe("completed"));
  let entered!: () => void;
  let release!: () => void;
  const waiting = new Promise<void>(resolve => { entered = resolve; });
  const barrier = new Promise<void>(resolve => { release = resolve; });
  const childRef = { ...ctx.child.ref };
  const messages = [{ role: "user" as const, text: "original follow-up" }];
  const continued = ctx.runtime.subagents.continue({ child: childRef, expected: ctx.target, history: "session",
    readOpening: async () => { entered(); await barrier; return { status: "not-applicable" }; },
    start: { ...ctx.model, messages }, agent: { idempotencyKey: "snapshot-start", mode: "build" },
  });
  await waiting;
  childRef.id = "different-child"; messages[0]!.text = "MUTATED after submission";
  release();
  const result = await continued; await finished(result.run);
  expect(ctx.runtime.subagents.get(ctx.child.ref)?.run).toEqual(result.run.ref);
  const last = ctx.requests.filter(one => one.sessionId === ctx.child.session.id).at(-1)!;
  expect(last.body).toContain("original follow-up"); expect(last.body).not.toContain("MUTATED");
});

it("SAI-05/10: a failed attempt commit releases no Provider work and never completes the original command", async () => {
  const ctx = await pausedChild();
  ctx.observed.control.resume(); await finished(ctx.observed.run);
  await vi.waitFor(() => expect(ctx.runtime.subagents.get(ctx.child.ref)?.state).toBe("completed"));
  let entered!: () => void;
  let release!: () => void;
  const waiting = new Promise<void>(resolve => { entered = resolve; });
  const barrier = new Promise<void>(resolve => { release = resolve; });
  ctx.commit(async request => {
    if (!request.kind.includes("subagents") || request.secureBody === undefined) return;
    const value = JSON.parse(new TextDecoder().decode(request.secureBody));
    if (value.state !== "running" || value.attempts?.length !== 2) return;
    entered(); await barrier;
    throw Object.assign(new Error("injected attempt commit failure"), { code: "STORAGE_UNAVAILABLE" });
  });
  const before = ctx.prepares;
  const command = { command: "continue", key: "commit-failure", fingerprint: "same" };
  const outcome = ctx.runtime.idempotent(command, async () => {
    const result = await ctx.runtime.subagents.continue({ child: ctx.child.ref, expected: ctx.target,
      start: { ...ctx.model, messages: [{ role: "user", text: "no model until the relationship commits" }] },
      agent: { idempotencyKey: "failed-commit", mode: "build" },
    });
    return result.run.ref;
  }).catch(error => error);
  await waiting;
  await new Promise(resolve => setTimeout(resolve, 25));
  expect(ctx.prepares).toBe(before);
  expect(await ctx.runtime.inspectIdempotent(command)).toEqual({ state: "pending" });
  release();
  expect(await outcome).toMatchObject({ code: "STORAGE_UNAVAILABLE" });
  ctx.commit();
  expect(ctx.prepares).toBe(before);
  expect(await ctx.runtime.inspectIdempotent(command)).toEqual({ state: "pending" });
});

it("SAI-08/09: a handback racing with manual reassignment cannot renew the old child's authority", async () => {
  const ctx = await pausedChild();
  const authority = ctx.child.authority!;
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const handOver = ctx.runtime.boards.handOver.bind(ctx.runtime.boards);
  ctx.runtime.boards.handOver = async input => {
    if (input.nodeId === authority.node && input.scope !== undefined) { entered.resolve(); await release.promise; }
    return handOver(input);
  };
  ctx.observed.control.resume();
  await entered.promise;
  await handOver({ ref: authority.board, nodeId: authority.node, from: ctx.child.session, to: ctx.parent.session.ref, note: "manual takeback", atMs: 4 });
  await handOver({ ref: authority.board, nodeId: authority.node, from: ctx.parent.session.ref, to: ctx.child.session, note: "different assignment", atMs: 5 });
  release.resolve();
  await vi.waitFor(() => expect(ctx.runtime.subagents.get(ctx.child.ref)?.state).toBe("completed"));
  expect(ctx.runtime.subagents.get(ctx.child.ref)?.authority).toEqual(authority);
  const before = ctx.prepares;
  await expect(ctx.runtime.subagents.continue({ child: ctx.child.ref, expected: ctx.target,
    start: { ...ctx.model, messages: [{ role: "user", text: "old task" }] }, agent: { idempotencyKey: "stale-handback", mode: "build" },
  })).rejects.toMatchObject({ code: "TASKBOARD_STALE_GENERATION" });
  expect(ctx.prepares).toBe(before);
});

it("SAI-08/09: a parent task taken away and returned does not revive its child's old input authority", async () => {
  const ctx = await pausedChild();
  const binding = ctx.runtime.boards.attemptOf(ctx.target.parent.run)!;
  await ctx.runtime.boards.handOver({ ref: binding.board, nodeId: binding.node, from: ctx.parent.session.ref, to: ctx.child.session, note: "parent taken back", atMs: 6 });
  await ctx.runtime.boards.handOver({ ref: binding.board, nodeId: binding.node, from: ctx.child.session, to: ctx.parent.session.ref, note: "new assignment", atMs: 7 });
  await expect(ctx.runtime.subagents.send({ ...ctx.target, key: "stale-parent", text: "must not arrive" })).rejects.toMatchObject({ code: "TASKBOARD_STALE_GENERATION" });
  expect((await ctx.observed.childSession.readRunProgress(ctx.child.run)).some(event => event.type === "prompt" && event.steerId !== undefined)).toBe(false);
});
