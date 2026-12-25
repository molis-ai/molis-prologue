import { afterEach, describe, expect, it } from "vitest";
import { createRuntime, isTerminalEventType, type DynamicTool, type Effect, type ModelEvent, type Runtime } from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";
import { createPrologueError } from "../src/kernel/core/index.js";
import { bound } from "./support/bound.js";

/** A change whose caller stopped waiting: when the one carrying it out learns how it ended, the Runtime settles it itself. */
const open: Runtime[] = [];
afterEach(async () => { await Promise.all(open.splice(0).map(runtime => runtime.shutdown())); });

const call = 'data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"send-order","arguments":"{}"}}]}}]}\n';
const says = 'data: {"choices":[{"index":0,"delta":{"content":"done"}}]}\n';
const until = async (what: () => boolean, label: string) => {
  for (const deadline = Date.now() + 4_000; !what();) {
    if (Date.now() > deadline) throw new Error(`${label} never happened`);
    await new Promise(resolve => setTimeout(resolve, 10));
  }
};

async function send(run: DynamicTool["run"], options: { timeoutMs?: number; cancelOnceRunning?: boolean } = {}) {
  const host = createMemoryHost({ network: { model: true }, script: { turns: [{ frames: [call, "data: [DONE]\n"] }, { frames: [says, "data: [DONE]\n"] }] } });
  const app = { appId: "prologue.late", appVersion: "1.0.0" };
  const runtime = await createRuntime({ app, host, preset: "local-agent", network: { model: true }, posture: { sandbox: "workspace-write" },
    rules: [{ source: "user", effect: "allow", match: { what: "tool" as const } }] });
  open.push(runtime);
  const credentialRef = (await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } })).ref;
  const { run: round } = await runtime.startAgentRun({ ...(await bound(runtime)), agent: { idempotencyKey: "late", mode: "build", toolNames: ["send-order"] },
    start: { protocol: "openai-compatible", endpoint: "https://api.example.com/v1", model: "m", credentialRef, messages: [{ role: "user", text: "send it" }] },
    tools: [{ registration: { name: "send-order", description: "Send the order", effectKind: "external_send", parameters: { type: "object", properties: {} }, timeoutMs: options.timeoutMs ?? 80 }, run }] });
  const ended = new Promise<ModelEvent>(resolve => round.subscribe(event => { if (isTerminalEventType(event.type)) resolve(event); }));
  // The change as the ledger holds it, known by its first unknown outcome.
  let ref: Effect["ref"] | undefined;
  const effect = (): Effect => { ref ??= runtime.effects.openEffects()[0]?.ref; return (ref && runtime.effects.get(ref))!; };
  return { runtime, round, ended, effect };
}

describe("a change that ended after its caller stopped waiting", () => {
  it("the runner returns after its time was up: the change is recorded as done, with the Host's own receipt", async () => {
    const reply = Promise.withResolvers<string>();
    const w = await send(async () => reply.promise);
    await until(() => w.effect()?.state === "reconcile-required", "the change left as not known");
    expect((await w.runtime.effects.inspectDispatch(w.effect().ref)).state).toBe("unknown");
    reply.resolve("sent");
    await until(() => w.effect().state === "completed", "the change settled by itself");
    expect(await w.runtime.effects.inspectDispatch(w.effect().ref)).toMatchObject({ state: "dispatched", ok: true, receiptId: expect.any(String) });
  });

  it.each([["happened", "completed"], ["not-happened", "failed"], ["unknown", "reconcile-required"]] as const)(
    "a runner that stops at once hands over what it will learn: %s → %s", async (outcome, state) => {
      const learned = Promise.withResolvers<typeof outcome>(), running = Promise.withResolvers<void>();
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

  it("a runner that only throws once it is told to stop says nothing about the change: it stays for a person", async () => {
    const w = await send(({ abort }) => new Promise((_, reject) => { abort!.subscribe(() => { setTimeout(() => reject(new Error("aborted")), 150); }); }));
    await until(() => w.effect()?.state === "reconcile-required", "the change left as not known");
    await new Promise(resolve => setTimeout(resolve, 300));
    expect(w.effect().state).toBe("reconcile-required");
  });

  it("a person who settled it first has the last word", async () => {
    const reply = Promise.withResolvers<string>();
    const w = await send(async () => reply.promise);
    await until(() => w.effect()?.state === "reconcile-required", "the change left as not known");
    await w.runtime.effects.reconcile(w.effect().ref, { kind: "known-not-happened", why: "I looked" });
    reply.resolve("sent");
    await new Promise(resolve => setTimeout(resolve, 100));
    expect(w.effect().state).toBe("failed");
  });
});
