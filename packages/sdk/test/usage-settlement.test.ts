import { describe, expect, it } from "vitest";
import { createRuntime, readReportedUsage, type PriceEstimator, type ModelEvent, type Run, type StartRunInput } from "../src/index.js";
import { createMemoryHost, type MemoryHostScript, type MemoryHostPrepareProbe } from "../src/testing/api/index.js";

const APP = { appId: "prologue.usage-settlement", appVersion: "0.1.0" };
const frame = (value: object): string => `data: ${JSON.stringify(value)}\n\n`;
const START = frame({ type: "message_start", message: { usage: {
  input_tokens: 100, output_tokens: 0, cache_read_input_tokens: 20, cache_creation_input_tokens: 5,
} } });
const TEXT = frame({ type: "content_block_delta", delta: { type: "text_delta", text: "Done." } });
const DELTA = frame({ type: "message_delta", usage: { output_tokens: 3 } });
const END = frame({ type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 7 } });
const STOP = frame({ type: "message_stop" });
const FRAMES = [START, TEXT, DELTA, END, STOP];
const finals = (events: readonly ModelEvent[]) => events.filter(event => event.type === "usage-recorded");

function observe(run: Run, onEvent?: (event: ModelEvent) => void): Promise<ModelEvent[]> {
  return new Promise(resolve => {
    const events: ModelEvent[] = [];
    run.subscribe(event => {
      events.push(event);
      onEvent?.(event);
      if (["completed", "failed", "cancelled", "tripped"].includes(event.type)) resolve(events);
    });
  });
}

async function setup(path: "model" | "agent", script: MemoryHostScript = { frames: FRAMES }, limit?: number, dispatchGate?: Promise<void>, priceEstimator?: PriceEstimator) {
  const probe: MemoryHostPrepareProbe = {};
  const baseHost = createMemoryHost({ script, files: { "a.ts": "const a = 1;\n" } }, probe);
  const host = dispatchGate === undefined ? baseHost : {
    ...baseHost,
    executeModelNetwork: async (input: Parameters<typeof baseHost.executeModelNetwork>[0]) => {
      await dispatchGate;
      const running = baseHost.executeModelNetwork(input);
      // The hanging MemoryHost dispatches but emits no frames itself. Feed the
      // chosen prefix after dispatch; cancellation releases its actual waiter.
      if (script.hang) for (const frame of script.frames ?? []) {
        input.onFrame(typeof frame === "string" ? frame : new TextDecoder().decode(frame));
      }
      return running;
    },
  };
  const runtime = await createRuntime({
    app: APP, host, preset: "local-agent", network: { model: true }, posture: { sandbox: "read-only" },
    defaults: { retry: { maxAttempts: 1, baseDelayMs: 1, maxDelayMs: 2 } },
    config: { model: { ...(limit === undefined ? {} : { tokenBudget: limit }), ...(priceEstimator && { priceEstimator }) } },
  });
  const credential = await runtime.credentials.write({ label: "fixture", secret: { plaintext: new Uint8Array([1]) } });
  const grant = await runtime.workspace.authorize({ path: "/project" });
  const session = await runtime.sessions.create();
  const start: StartRunInput = {
    protocol: "anthropic-compatible", endpoint: "https://model.example/messages", model: "fixture",
    credentialRef: credential.ref, messages: [{ role: "user", text: "Do the task." }],
  };
  let number = 0;
  const execute = async (over: Partial<StartRunInput> = {}) => path === "model"
    ? session.startRun({ ...start, ...over })
    : (await runtime.startAgentRun({ session, rootRef: grant.ref, start: { ...start, ...over },
      agent: { idempotencyKey: `usage-${++number}`, mode: "plan" } })).run;
  return { runtime, host, session, execute, probe, credentialRef: credential.ref };
}

describe.each(["model", "agent"] as const)("%s actual usage settlement", path => {
  it("keeps the input already reported when a closing frame reports none of it", async () => {
    // Some Anthropic-compatible services (MiniMax) close with `input_tokens: 0` beside the output; the count is cumulative, so it stands.
    const CLOSING_ZERO = frame({ type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { input_tokens: 0, output_tokens: 7 } });
    const { runtime, execute } = await setup(path, { frames: [START, TEXT, CLOSING_ZERO, STOP] });
    try {
      const seen = await observe(await execute());
      const previews = seen.filter(event => event.type === "usage");
      expect(previews.map(event => event.receipt.input.tokens)).toEqual([100, 100]);
      for (const preview of previews) expect(preview).toMatchObject({ callId: finals(seen)[0]!.callId });
      expect(previews.at(-1)?.receipt).toMatchObject({ output: { tokens: 7 }, cacheRead: { tokens: 20 }, cacheWrite: { tokens: 5 } });
      const [recorded] = finals(seen);
      expect(recorded?.receipt).toMatchObject({ input: { source: "reported", tokens: 100 }, output: { source: "reported", tokens: 7 },
        cacheRead: { source: "reported", tokens: 20 }, cacheWrite: { source: "reported", tokens: 5 } });
      expect(runtime.usage.spentTokens).toBe(132);
    } finally { await runtime.shutdown(); }
  });

  it("settles cache reads and writes once, then replays the price actually used", async () => {
    const quoted: unknown[] = [];
    const { runtime, session, execute } = await setup(path, { frames: FRAMES }, undefined, undefined, target => {
      quoted.push(target);
      return { currency: "USD", input: 2, output: 10, cacheRead: 0.5, cacheWrite: 4 };
    });
    try {
      const run = await execute();
      const recorded = finals(await observe(run));
      expect(recorded.map(e => e.receipt.cost)).toEqual([{ source: "estimated", currency: "USD", amount: 300 / 1_000_000 }]);
      expect(runtime.usageEntries()[0]?.receipt).toEqual(recorded[0]?.receipt);
      expect(runtime.usage.spentTokens).toBe(132);
      expect(finals(await session.replay(run.ref))).toEqual(recorded);
      expect(quoted).toEqual([{ protocol: "anthropic-compatible", model: "fixture", origin: "https://model.example" }]);
    } finally { await runtime.shutdown(); }
  });

  it("uses explicit reported money ahead of the app quote", async () => {
    let quotes = 0;
    const last = frame({ type: "message_delta", delta: { stop_reason: "end_turn" },
      usage: { output_tokens: 7, cost: { currency: "EUR", amount: 0.3 } } });
    const { runtime, execute } = await setup(path, { frames: [START, TEXT, last, STOP] }, undefined, undefined,
      () => { quotes++; return { currency: "USD", input: 2, output: 4 }; });
    try {
      const events = await observe(await execute());
      expect(finals(events)[0]?.receipt.cost).toEqual({ source: "reported", currency: "EUR", amount: 0.3 });
      expect(quotes).toBe(0);
    } finally { await runtime.shutdown(); }
  });

  it("merges cumulative snapshots and caches, records before terminal, and replays without recording", async () => {
    const { runtime, session, execute, probe } = await setup(path);
    try {
      const run = await execute();
      const seen = await observe(run);
      expect(seen.at(-1)?.type).toBe("completed");
      expect(seen.filter(e => e.type === "usage")).toHaveLength(3);
      const recorded = finals(seen);
      expect(recorded).toHaveLength(1);
      expect(recorded[0]?.receipt).toEqual({
        input: { source: "reported", tokens: 100 }, output: { source: "reported", tokens: 7 },
        cacheRead: { source: "reported", tokens: 20 }, cacheWrite: { source: "reported", tokens: 5 },
        cost: { source: "unknown", amount: undefined, currency: undefined },
      });
      expect(runtime.usage).toMatchObject({ spentTokens: 132, unknownCalls: 0 });
      expect(runtime.usageEntries()).toHaveLength(1);
      expect(runtime.usageEntries()[0]?.receipt).toEqual(recorded[0]?.receipt);
      expect(runtime.usageEntries()[0]?.atMs).toBeGreaterThan(0);
      expect(seen.indexOf(recorded[0]!)).toBeLessThan(seen.length - 1);
      const replay = await session.replay(run.ref);
      expect(finals(replay)).toEqual(recorded);
      expect(replay.filter(event => event.type === "usage")).toEqual(seen.filter(event => event.type === "usage"));
      expect(runtime.usageEntries()).toHaveLength(1);
      expect(probe.prepareCount).toBe(1);
    } finally { await runtime.shutdown(); }
  });

  it("settles once if dispatch cleared and Host inspection fails, without treating it as permission to retry", async () => {
    const { runtime, execute, host, session } = await setup(path, {
      fail: { code: "MODEL_NETWORK_FAILED", message: "connection lost" }, failSignal: { dispatched: true },
    });
    try {
      host.inspectModelNetwork = async () => { throw new Error("status unavailable"); };
      const run = await execute();
      const seen = await observe(run);
      expect(seen.at(-1)?.type).toBe("failed");
      expect(finals(seen)).toHaveLength(1);
      expect(finals(seen)[0]?.receipt.cost.source).toBe("unknown");
      expect(runtime.usageEntries()).toHaveLength(1);
      expect(finals(await session.replay(run.ref))).toEqual(finals(seen));
    } finally { await runtime.shutdown(); }
  });

  it("retains unknown fields in partial reports and estimates only wholly unreported calls", async () => {
    for (const reported of [true, false]) {
      const { runtime, execute } = await setup(path, { frames: [TEXT, ...(reported ? [END] : []), STOP] });
      try {
        const seen = await observe(await execute());
        const receipt = finals(seen)[0]?.receipt;
        expect(receipt?.input.source).toBe(reported ? "unknown" : "estimated");
        expect(receipt?.output.source).toBe(reported ? "reported" : "estimated");
        if (reported) {
          expect(receipt?.input.tokens).toBeUndefined();
          expect(receipt?.output.tokens).toBe(7);
          expect(runtime.usage).toMatchObject({ spentTokens: 7, unknownCalls: 1 });
        } else expect(runtime.usage.spentTokens).toBeGreaterThan(0);
      } finally { await runtime.shutdown(); }
    }
  });

  it("records refusal and a broken dispatched stream before failure and preserves them on replay", async () => {
    for (const broken of [false, true]) {
      const { runtime, session, execute } = await setup(path, broken ? {
        frames: FRAMES, fail: { code: "MODEL_NETWORK_FAILED", message: "stream broke" }, failAfterFrames: 3,
      } : { frames: [START, TEXT, frame({ type: "message_delta", delta: { stop_reason: "refusal" }, usage: { output_tokens: 3 } }), STOP] });
      try {
        const run = await execute();
        const seen = await observe(run);
        expect(seen.at(-1)?.type).toBe("failed");
        expect(finals(seen)).toHaveLength(1);
        expect(finals(seen)[0]?.receipt.input.tokens).toBe(100);
        expect(finals(seen)[0]?.receipt.output.tokens).toBe(3);
        expect(runtime.usage.spentTokens).toBe(128);
        expect(finals(await session.replay(run.ref))).toEqual(finals(seen));
      } finally { await runtime.shutdown(); }
    }
  });

  it("keeps streamed usage on cancellation and never records a zero-dispatch failure", async () => {
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    // Keep the provider active after its first usage receipt. Publication now
    // waits for durable storage; a fully synchronous completed response could
    // legitimately finish before that receipt reaches the observer.
    const { runtime, execute, session } = await setup(path, { frames: [START], hang: true }, undefined, gate,
      () => ({ currency: "USD", input: 2, output: 10, cacheRead: 0.5, cacheWrite: 4 }));
    try {
      const run = await execute();
      const observed = observe(run, event => { if (event.type === "usage") void run.cancel(); });
      release();
      const seen = await observed;
      expect(seen.at(-1)?.type).toBe("cancelled");
      expect(finals(seen)).toHaveLength(1);
      expect(finals(seen)[0]?.receipt.cost).toEqual({ source: "estimated", currency: "USD", amount: 230 / 1_000_000 });
      expect(runtime.usage.spentTokens).toBe(125);
      expect(finals(await session.replay(run.ref))).toEqual(finals(seen));
    } finally { await runtime.shutdown(); }
    const never = await setup(path, { fail: { code: "MODEL_NETWORK_FAILED", message: "not dispatched" }, failSignal: { dispatched: false } });
    try {
      const events = await observe(await never.execute());
      expect(events.at(-1)?.type).toBe("failed");
      expect(finals(events)).toEqual([]);
      expect(never.runtime.usageEntries()).toEqual([]);
    } finally { await never.runtime.shutdown(); }
  });

  it("counts UTF-8 bytes even when a surrogate pair spans frames", async () => {
    const text = frame({ type: "content_block_delta", delta: { type: "text_delta", text: "多字节🎇".repeat(9) } });
    const last = frame({ type: "message_delta", delta: { stop_reason: "end_turn" } });
    const frames = text.split("").concat(last, STOP);
    const estimated = Math.ceil(Buffer.byteLength(text + last + STOP, "utf8") / 3);
    const { runtime, execute } = await setup(path, { frames });
    try {
      const events = await observe(await execute());
      expect(events.at(-1)?.type).toBe("completed");
      expect(finals(events)[0]?.receipt.output).toEqual({ source: "estimated", tokens: estimated });
    } finally { await runtime.shutdown(); }
  });

  it("a cost-only frame preserves byte estimates and cannot bypass the token ceiling", async () => {
    const last = frame({ type: "message_delta", delta: { stop_reason: "end_turn" },
      usage: { cost: { amount: 1, currency: "USD" } } });
    const { runtime, execute, probe } = await setup(path, { frames: [TEXT, last, STOP] }, 1);
    try {
      const seen = await observe(await execute());
      expect(seen.at(-1)?.type).toBe("completed");
      expect(finals(seen)[0]?.receipt).toMatchObject({
        input: { source: "estimated" }, output: { source: "estimated" },
        cost: { source: "reported", amount: 1, currency: "USD" },
      });
      expect(runtime.usage.spentTokens).toBeGreaterThan(1);
      try {
        expect((await observe(await execute())).at(-1)).toMatchObject({ type: "failed", error: { code: "MODEL_BUDGET_EXCEEDED" } });
      } catch (error) { expect(error).toMatchObject({ code: "MODEL_BUDGET_EXCEEDED" }); }
      expect(probe.prepareCount).toBe(1);
    } finally { await runtime.shutdown(); }
  });

  it("uses the settled total to prevent the next dispatch", async () => {
    const { runtime, execute, probe } = await setup(path, { frames: FRAMES }, 132);
    try {
      expect((await observe(await execute())).at(-1)?.type).toBe("completed");
      let failed = false;
      try {
        const events = await observe(await execute());
        failed = events.at(-1)?.type === "failed";
        expect(finals(events)).toEqual([]);
      } catch (error) { expect(error).toMatchObject({ code: "MODEL_BUDGET_EXCEEDED" }); failed = true; }
      expect(failed).toBe(true);
      expect(probe.prepareCount).toBe(1);
      expect(runtime.usageEntries()).toHaveLength(1);
    } finally { await runtime.shutdown(); }
  });
});

it("ignores invalid token counts and accepts independent cache-only reports", () => {
  for (const invalid of [-1, 0.5, Infinity, NaN, "3"]) {
    expect(readReportedUsage({ input_tokens: invalid })).toBeUndefined();
    expect(readReportedUsage({ input_tokens: 2, output_tokens: invalid })?.output.source).toBe("unknown");
  }
  expect(readReportedUsage({ cache_read_input_tokens: 12 })?.cacheRead).toEqual({ source: "reported", tokens: 12 });
  expect(readReportedUsage({ output_tokens: 0 })?.output).toEqual({ source: "reported", tokens: 0 });
});

it("Agent starts a fresh usage snapshot for each model call and records each once", async () => {
  const tool = frame({ type: "content_block_start", index: 0, content_block: { type: "tool_use", id: "read-1", name: "read", input: { path: "a.ts" } } });
  const { runtime, execute } = await setup("agent", { turns: [
    { frames: [START, tool, frame({ type: "content_block_stop", index: 0 }), END, STOP] },
    { frames: [TEXT, frame({ type: "message_delta", usage: { output_tokens: 2 }, delta: { stop_reason: "end_turn" } }), STOP] },
  ] });
  try {
    const seen = await observe(await execute());
    expect(seen.at(-1)?.type).toBe("completed");
    expect(finals(seen)).toHaveLength(2);
    const next = seen.filter(event => event.type === "usage").at(-1)?.receipt;
    expect(next).toMatchObject({ input: { source: "unknown" }, cacheRead: { source: "unknown" }, output: { tokens: 2 } });
    expect(finals(seen)[1]?.receipt.input.source).toBe("unknown");
    expect(finals(seen)[1]?.receipt.cacheRead.source).toBe("unknown");
    const ids = finals(seen).map(e => e.callId);
    expect(new Set(ids).size).toBe(2);
    expect(seen.filter(e => e.type === "usage")).toMatchObject([{ callId: ids[0] }, { callId: ids[0] }, { callId: ids[1] }]);
    expect(runtime.usage).toMatchObject({ spentTokens: 134, unknownCalls: 1 });
    expect(runtime.usageEntries()).toHaveLength(2);
  } finally { await runtime.shutdown(); }
});

it("a dispatched fallback attempt is recorded before the target switches and obeys the budget", async () => {
  const { runtime, execute, probe } = await setup("agent", {
    frames: FRAMES, fail: { code: "MODEL_HTTP_ERROR", message: "503" }, failTimes: 1,
    failSignal: { dispatched: true, retryable: true },
  }, 1);
  try {
    const seen = await observe(await execute({ fallback: [{ protocol: "anthropic-compatible", model: "backup", endpoint: "https://backup.example/messages" }] }));
    expect(seen.at(-1)?.type).toBe("failed");
    expect(finals(seen)).toHaveLength(1);
    expect(seen.indexOf(finals(seen)[0]!)).toBeLessThan(seen.findIndex(e => e.type === "fallback"));
    expect(probe.prepareCount).toBe(1);
    expect(runtime.usageEntries()).toHaveLength(1);
  } finally { await runtime.shutdown(); }
});

it("uses the model that actually answered, and never prices a non-dispatched attempt", async () => {
  const calls: unknown[] = [];
  const { runtime, execute, credentialRef } = await setup("agent", {
    frames: FRAMES, fail: { code: "MODEL_NETWORK_FAILED", message: "not sent" }, failTimes: 1,
    failSignal: { dispatched: false, retryable: true },
  }, undefined, undefined, (target) => {
    calls.push(target);
    return { input: 1, output: 5, currency: "USD" };
  });
  try {
    const seen = await observe(await execute({ fallback: [{ protocol: "anthropic-compatible", credentialRef, model: "backup", endpoint: "https://backup.example/messages" }] }));
    expect(seen.at(-1)?.type).toBe("completed");
    expect(calls).toEqual([{ model: "backup", origin: "https://backup.example", protocol: "anthropic-compatible" }]);
    expect(finals(seen).map(e => e.receipt.cost.amount)).toEqual([160 / 1_000_000]);
  } finally { await runtime.shutdown(); }
});
