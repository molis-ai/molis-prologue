import { sessionCommands } from "../src/session/core/index.js";
import { afterEach, expect, it, vi } from "vitest";
import { type Run } from "../src/index.js";
import { deliveryOwner, openForInspection as createRuntime } from "./support/storage-inspection.js";
import { createMemoryHost } from "../src/testing/api/index.js";
import { bound } from "./support/bound.js";

const cleanup: (() => Promise<unknown> | void)[] = [];
afterEach(async () => { for (const close of cleanup.splice(0).reverse()) await close(); });
const say = (text: string) => ({ frames: [`data: {"type":"content_block_delta","delta":{"type":"text_delta","text":${JSON.stringify(text)}}}\n`, 'data: {"type":"message_stop"}\n'] });
const terminal = (run: Run) => vi.waitFor(() => expect(["completed", "failed", "cancelled"]).toContain(run.state));

async function held(ephemeral = false) {
  // A read-only tool gives the active Run another model boundary. No child Agent is involved.
  const read = { frames: ['data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"read","name":"board-read","input":{"board":"missing"}}}\n', 'data: {"type":"message_stop"}\n'] };
  const host = createMemoryHost({ network: { model: true }, script: { turns: [read, say("done"), say("explicit next")] } });
  const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
  const prepare = host.prepareModelNetwork.bind(host); let requests = 0;
  host.prepareModelNetwork = async input => { if (++requests === 1) { entered.resolve(); await release.promise; } return prepare(input); };
  const bodies: string[] = [];
  const runtime = await createRuntime({ app: { appId: "prologue.injections", appVersion: "1.0.0" }, host, preset: "local-agent", network: { model: true },
    rules: [{ source: "user", effect: "allow", match: { what: "tool" } }], onModelRequest: event => bodies.push(new TextDecoder().decode(event.body)) });
  cleanup.push(() => runtime.shutdown(), () => release.resolve());
  const model = { protocol: "anthropic-compatible" as const, endpoint: "https://api.anthropic.com/v1/messages", model: "fixture",
    credentialRef: (await runtime.credentials.write({ label: "test", secret: { plaintext: new TextEncoder().encode("synthetic") } })).ref };
  const target = await bound(runtime, { ephemeral }), from = await runtime.sessions.create();
  const start = (key: string) => runtime.startAgentRun({ ...target, history: "session", start: { ...model, messages: [{ role: "user", text: key }] },
    agent: { idempotencyKey: key, mode: "build", toolNames: ["board-read"] } });
  const active = await start("first"); await entered.promise;
  const receive = async (key: string) => {
    const envelope = deliveryOwner(runtime).receiveInjection({ to: target.session.ref, from: from.ref, body: `Work notice ${key}`, idempotencyKey: key }, (await runtime.readClock()).wallTimeMs);
    await runtime.delivery.flush(); return envelope;
  };
  const accept = async (envelope: Awaited<ReturnType<typeof receive>>) => ephemeral
    ? sessionCommands(target.session).acceptInjected({ envelope: envelope.ref, from: envelope.from, text: envelope.body })
    : runtime.acceptInjection({ envelope: envelope.ref, accepted: true });
  return { runtime, host, target, from, active, bodies, start, receive, accept, release: () => release.resolve(), get requests() { return requests; } };
}

it.each([false, true])("SAI-07: ordinary accepted Work notifications enter an active Run once (ephemeral=%s)", async ephemeral => {
  const ctx = await held(ephemeral);
  const envelopes = await Promise.all([ctx.receive("one"), ctx.receive("two")]);
  await Promise.all(envelopes.map(envelope => ctx.accept(envelope)));
  ctx.release(); await terminal(ctx.active.run);
  expect(ctx.active.run.state).toBe("completed");
  expect(ctx.bodies).toHaveLength(2);
  expect(ctx.bodies[0]).not.toContain("Work notice");
  for (const envelope of envelopes) expect(ctx.bodies[1]).toContain(envelope.body);
  const prompts = (await ctx.target.session.replay(ctx.active.run.ref)).flatMap(event => event.type === "prompt" && event.injection ? [event.injection.id] : []);
  expect(prompts.sort()).toEqual(envelopes.map(one => one.ref.id).sort());
  expect(await sessionCommands(ctx.target.session).pendingInjections()).toEqual([]);
  for (const envelope of envelopes) await ctx.accept(envelope);
  expect(await sessionCommands(ctx.target.session).pendingInjections()).toEqual([]);
  const next = await ctx.start("explicit"); await terminal(next.run);
  expect((await ctx.target.session.replay(next.run.ref)).filter(event => event.type === "prompt" && event.injection)).toEqual([]);
});

it("SAI-07/10: Session acceptance survives incomplete Delivery bookkeeping and the original envelope repairs without redelivery", async () => {
  const ctx = await held(), envelope = await ctx.receive("partial");
  const complete = deliveryOwner(ctx.runtime).complete.bind(deliveryOwner(ctx.runtime));
  deliveryOwner(ctx.runtime).complete = () => { throw new Error("injected completion failure"); };
  await expect(ctx.runtime.acceptInjection({ envelope: envelope.ref, accepted: true })).rejects.toThrow("injected completion failure");
  expect(ctx.runtime.delivery.get(envelope.ref).state).toBe("accepted");
  expect(await sessionCommands(ctx.target.session).pendingInjections()).toHaveLength(1);
  ctx.release(); await terminal(ctx.active.run);
  expect(ctx.bodies[1]).toContain(envelope.body);
  expect(await sessionCommands(ctx.target.session).pendingInjections()).toEqual([]);
  deliveryOwner(ctx.runtime).complete = complete;
  await ctx.runtime.acceptInjection({ envelope: envelope.ref, accepted: true });
  expect(ctx.runtime.delivery.get(envelope.ref).state).toBe("completed");
  expect(await sessionCommands(ctx.target.session).pendingInjections()).toEqual([]);
});

it("SAI-07/09: cancelling the current parent keeps a notification for an explicit later Run and starts nothing", async () => {
  const ctx = await held(), envelope = await ctx.receive("after-cancel");
  await ctx.runtime.acceptInjection({ envelope: envelope.ref, accepted: true });
  const stopping = ctx.active.run.cancel(); ctx.release(); await stopping; await terminal(ctx.active.run);
  expect(ctx.active.run.state).toBe("cancelled");
  expect(ctx.requests).toBe(1);
  expect(await sessionCommands(ctx.target.session).pendingInjections()).toHaveLength(1);
  const next = await ctx.start("explicit-after-cancel"); await terminal(next.run);
  expect(ctx.bodies.at(-1)).toContain(envelope.body);
  expect(await sessionCommands(ctx.target.session).pendingInjections()).toEqual([]);
});

it("SAI-07/10: a failed joint progress/consumption commit dispatches no next model and keeps the accepted notification", async () => {
  const ctx = await held(), envelope = await ctx.receive("commit-failure");
  await ctx.accept(envelope);
  const commitBatch = ctx.host.storage.commitBatch.bind(ctx.host.storage);
  let rejected = false;
  ctx.host.storage.commitBatch = async inputs => {
    if (inputs.some(input => input.kind.endsWith("~sessions") && Array.isArray(input.metadata.injected) && input.metadata.injected.length === 0)) {
      rejected = true; throw Object.assign(new Error("injected progress failure"), { code: "STORAGE_UNAVAILABLE" });
    }
    return commitBatch(inputs);
  };
  ctx.release(); await terminal(ctx.active.run);
  expect(rejected).toBe(true); expect(ctx.active.run.state).toBe("failed"); expect(ctx.requests).toBe(1);
  expect(await sessionCommands(ctx.target.session).pendingInjections()).toHaveLength(1);
  expect((await ctx.target.session.replay(ctx.active.run.ref)).filter(event => event.type === "prompt" && event.injection)).toEqual([]);
  ctx.host.storage.commitBatch = commitBatch;
  const next = await ctx.start("explicit-after-failed-commit"); await terminal(next.run);
  expect(ctx.bodies.at(-1)).toContain(envelope.body);
  expect(await sessionCommands(ctx.target.session).pendingInjections()).toEqual([]);
});

it("开跑不补交另一条尚未确认的注入，最终被拒也不改变 Session", async () => {
  const ctx = await held();
  ctx.release(); await terminal(ctx.active.run);
  const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
  const commit = ctx.host.storage.commit.bind(ctx.host.storage);
  ctx.host.storage.commit = async row => {
    if (row.kind.endsWith("~envelopes")) {
      entered.resolve(); await release.promise; throw new Error("not accepted");
    }
    return commit(row);
  };
  const marker = "never committed to receiver";
  const received = ctx.runtime.delivery.inject({ from: ctx.from.ref, to: ctx.target.session.ref, idempotencyKey: "unconfirmed", body: marker });
  try {
    await entered.promise;
    const next = await ctx.start("parallel-start"); await terminal(next.run);
    expect(next.run.state).toBe("completed");
    expect(ctx.bodies.at(-1)).not.toContain(marker);
    expect(ctx.runtime.delivery.inboxOf(ctx.target.session.ref)).toEqual([]);
  } finally {
    release.resolve();
    await expect(received).rejects.toThrow("not accepted");
  }
  expect(await sessionCommands(ctx.target.session).pendingInjections()).toEqual([]);
});
