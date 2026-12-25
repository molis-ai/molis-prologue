import { afterEach, describe, expect, it } from "vitest";
import { createRuntime, isTerminalEventType, type DynamicTool, type Effect, type LateOutcome, type ModelEvent, type Runtime } from "../src/index.js";
import { createMemoryHost, type MemoryHostPrepareProbe } from "../src/testing/api/index.js";
import { createPrologueError } from "../src/kernel/core/index.js";
import { bound } from "./support/bound.js";

/** A change whose caller stopped waiting: when the one carrying it out learns how it ended, the Runtime settles it itself. */
const open: Runtime[] = [];
afterEach(async () => { await Promise.all(open.splice(0).map(runtime => runtime.shutdown())); });

const call = 'data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"send-order","arguments":"{}"}}]}}]}\n';
const look = 'data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"c2","function":{"name":"look","arguments":"{}"}}]}}]}\n';
const says = 'data: {"choices":[{"index":0,"delta":{"content":"done"}}]}\n';
const until = async (what: () => boolean, label: string) => {
  for (const deadline = Date.now() + 4_000; !what();) {
    if (Date.now() > deadline) throw new Error(`${label} never happened`);
    await new Promise(resolve => setTimeout(resolve, 10));
  }
};

type Tool = DynamicTool["run"];
async function send(run: Tool, options: { timeoutMs?: number; look?: Tool } = {}) {
  const prepareProbe: MemoryHostPrepareProbe = {}, turn = (frame: string) => ({ frames: [frame, "data: [DONE]\n"] });
  // Leaving the change as not known ends the first round; `look` is a read a second round of the conversation makes.
  const host = createMemoryHost({ network: { model: true }, script: { turns: [turn(call), turn(options.look ? look : says), turn(says)] } }, prepareProbe);
  const app = { appId: "prologue.late", appVersion: "1.0.0" };
  const runtime = await createRuntime({ app, host, preset: "local-agent", network: { model: true }, posture: { sandbox: "workspace-write" },
    rules: [{ source: "user", effect: "allow", match: { what: "tool" as const } }] });
  open.push(runtime);
  const credentialRef = (await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } })).ref;
  const where = await bound(runtime), parameters = { type: "object", properties: {} };
  const round = async (key: string, name: string, effectKind: "external_send" | "read", timeoutMs: number, carry: Tool) => {
    const { run: started } = await runtime.startAgentRun({ ...(key === "late" ? where : { session: where.session }), agent: { idempotencyKey: key, mode: "build", toolNames: [name] },
      start: { protocol: "openai-compatible", endpoint: "https://api.example.com/v1", model: "m", credentialRef, messages: [{ role: "user", text: "go on" }] },
      tools: [{ registration: { name, description: name, effectKind, parameters, timeoutMs }, run: carry }] });
    return { run: started, ended: new Promise<ModelEvent>(resolve => started.subscribe(event => { if (isTerminalEventType(event.type)) resolve(event); })) };
  };
  const first = await round("late", "send-order", "external_send", options.timeoutMs ?? 80, run);
  // The change as the ledger holds it, known by its first unknown outcome.
  let ref: Effect["ref"] | undefined;
  const effect = (): Effect => { ref ??= runtime.effects.openEffects()[0]?.ref; return (ref && runtime.effects.get(ref))!; };
  return { runtime, round: first.run, ended: first.ended, effect, bodies: () => prepareProbe.bodies ?? [], lookAgain: () => round("next", "look", "read", 60_000, options.look!) };
}

describe("a change that ended after its caller stopped waiting", () => {
  it("what it learned after its time was up settles the change, with the Host's own receipt, and the App hears of it", async () => {
    const reply = Promise.withResolvers<LateOutcome>();
    const w = await send(({ abort, lateOutcome }) => new Promise((_, reject) => { abort!.subscribe(() => {
      // Telling the other side to stop takes a moment; the wait for this runner is already over by then.
      setTimeout(() => { lateOutcome!(reply.promise); reject(new Error("aborted")); }, 100);
    }); }));
    const heard: string[] = [];
    w.runtime.effects.subscribeSettled(effect => heard.push(effect.state));
    await until(() => w.effect()?.state === "reconcile-required", "the change left as not known");
    expect((await w.runtime.effects.inspectDispatch(w.effect().ref)).state).toBe("unknown");
    await new Promise(resolve => setTimeout(resolve, 150));
    reply.resolve("happened");
    await until(() => w.effect().state === "completed", "the change settled by itself");
    expect(await w.runtime.effects.inspectDispatch(w.effect().ref)).toMatchObject({ state: "dispatched", ok: true, receiptId: expect.any(String) });
    expect(heard).toEqual(["completed"]);
  });

  it.each([["happened", "completed"], ["not-happened", "failed"], ["unknown", "reconcile-required"]] as const)(
    "a runner that stops at once hands over what it will learn: %s → %s", async (outcome, state) => {
      const learned = Promise.withResolvers<LateOutcome>(), running = Promise.withResolvers<void>();
      const w = await send(async ({ abort, lateOutcome }) => {
        running.resolve();
        await new Promise<void>(resolve => { abort!.subscribe(resolve); });
        lateOutcome!(learned.promise);
        throw createPrologueError("EFFECT_RECONCILE_REQUIRED", "It was sent; whether it arrived is not known.");
      }, { timeoutMs: 60_000 });
      await running.promise;
      await w.round.cancel();
      await until(() => w.effect().state === "reconcile-required", "the change left as not known");
      learned.resolve(outcome);
      if (outcome === "unknown") await new Promise(resolve => setTimeout(resolve, 100));
      else await until(() => w.effect().state === state, "the change settled by itself");
      expect(w.effect().state).toBe(state);
    });

  it.each([["throws its own abort", "happened", "completed"], ["throws CANCELLED", "happened", "completed"], ["comes back with words", "not-happened", "failed"]] as const)(
    "once it is handed over, how the runner itself stops says nothing: it %s, %s → %s", async (how, outcome, state) => {
      const learned = Promise.withResolvers<LateOutcome>(), running = Promise.withResolvers<void>();
      const w = await send(async ({ abort, lateOutcome }) => {
        running.resolve();
        await new Promise<void>(resolve => { abort!.subscribe(resolve); });
        lateOutcome!(learned.promise);
        if (how === "comes back with words") return "stopped part-way";
        throw how === "throws CANCELLED" ? createPrologueError("CANCELLED", "stopped") : new DOMException("stopped", "AbortError");
      }, { timeoutMs: 60_000 });
      await running.promise;
      await w.round.cancel();
      await until(() => w.effect()?.state === "reconcile-required", "the change left as not known");
      learned.resolve(outcome);
      await until(() => w.effect().state === state, "the change settled by itself");
      expect(await w.runtime.effects.inspectDispatch(w.effect().ref)).toMatchObject({ ok: outcome === "happened" });
    });

  it("a runner that is told to stop and says so in words has not said that the change was made", async () => {
    const w = await send(({ abort }) => new Promise(resolve => { abort!.subscribe(() => { setTimeout(() => resolve("Cancelled; nothing was sent."), 60); }); }));
    await until(() => w.effect()?.state === "reconcile-required", "the change left as not known");
    await new Promise(resolve => setTimeout(resolve, 200));
    expect(w.effect().state).toBe("reconcile-required");
  });

  it.each(["throws plainly", "is out of time"] as const)("handing over something that itself fails breaks nothing: the runner %s", async how => {
    const lost: unknown[] = [], note = (reason: unknown) => { lost.push(reason); };
    process.on("unhandledRejection", note);
    try {
      const w = await send(async ({ abort, lateOutcome }) => {
        if (how === "is out of time") await new Promise<void>(resolve => { abort!.subscribe(resolve); });
        lateOutcome!(Promise.reject(new Error("the line dropped")));
        throw new Error("could not send");
      });
      await w.ended;
      await new Promise(resolve => setTimeout(resolve, 100));
      expect(w.runtime.effects.openEffects().map(one => one.state)).toEqual(["reconcile-required"]);
      expect(lost).toEqual([]);
    } finally { process.off("unhandledRejection", note); }
  });

  it("a round of the same conversation that is already running is told that it was done, and not to do it again", async () => {
    const reply = Promise.withResolvers<LateOutcome>(), reading = Promise.withResolvers<void>(), go = Promise.withResolvers<void>();
    const w = await send(({ abort, lateOutcome }) => new Promise((_, reject) => { abort!.subscribe(() => { lateOutcome!(reply.promise); reject(new Error("aborted")); }); }),
      { look: async () => { reading.resolve(); await go.promise; return "read"; } });
    await until(() => w.effect()?.state === "reconcile-required", "the change left as not known");
    await w.ended;
    const next = await w.lookAgain();
    await reading.promise;
    reply.resolve("happened");
    await until(() => w.effect().state === "completed", "the change settled by itself");
    go.resolve();
    expect((await next.ended).type).toBe("completed");
    expect(w.bodies().at(-1)).toContain("did complete: its result arrived later; do not redo it");
  });

  it("a runner that only throws once it is told to stop says nothing about the change: it stays for a person", async () => {
    const w = await send(({ abort }) => new Promise((_, reject) => { abort!.subscribe(() => { setTimeout(() => reject(new Error("aborted")), 150); }); }));
    await until(() => w.effect()?.state === "reconcile-required", "the change left as not known");
    await new Promise(resolve => setTimeout(resolve, 300));
    expect(w.effect().state).toBe("reconcile-required");
  });

  it("a person who settled it first has the last word", async () => {
    const reply = Promise.withResolvers<LateOutcome>();
    const w = await send(({ abort, lateOutcome }) => new Promise((_, reject) => { abort!.subscribe(() => { lateOutcome!(reply.promise); reject(new Error("aborted")); }); }));
    await until(() => w.effect()?.state === "reconcile-required", "the change left as not known");
    await w.runtime.effects.reconcile(w.effect().ref, { kind: "known-not-happened", why: "I looked" });
    reply.resolve("happened");
    await new Promise(resolve => setTimeout(resolve, 100));
    expect(w.effect().state).toBe("failed");
  });
});
