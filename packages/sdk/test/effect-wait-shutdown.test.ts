import { describe, expect, it } from "vitest";
import { effectOwner, openForInspection } from "./support/storage-inspection.js";
import { type ModelEvent } from "../src/index.js";
import { createMemoryHost, type MemoryHostPrepareProbe } from "../src/testing/api/index.js";

describe("Run cancellation settles the original un-dispatched Effect", () => {
  it.each(["cancel", "shutdown", "approve-stop"] as const)("%s before a reviewed file reaches dispatch", async (action) => {
    const probe: MemoryHostPrepareProbe = {};
    const host = createMemoryHost({ script: { turns: [{ frames: [
      'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"write-1","function":{"name":"write","arguments":"{\\"path\\":\\"new.txt\\",\\"text\\":\\"approved content\\"}"}}]}}]}\n',
      "data: [DONE]\n",
    ] }] } }, probe);
    let writes = 0;
    let releaseLease!: () => void;
    let leaseReached!: () => void;
    const leaseRelease = new Promise<void>(resolve => { releaseLease = resolve; });
    const leaseWaiting = new Promise<void>(resolve => { leaseReached = resolve; });
    const runtime = await openForInspection({
      app: { appId: "prologue.shutdown-review", appVersion: "0.1.0" },
      host: {
        ...host,
        applyPatch: async request => { writes += 1; return host.applyPatch(request); },
        acquireLease: async request => {
          const lease = await host.acquireLease(request);
          if (action === "approve-stop") { leaseReached(); await leaseRelease; }
          return lease;
        },
      },
      preset: "local-agent", network: { model: true }, posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "ask", match: { what: "tool" } }],
    });
    const credential = await runtime.credentials.write({ label: "fixture", secret: { plaintext: new TextEncoder().encode("fixture") } });
    const root = await runtime.workspace.authorize({ path: "/project" });
    const session = await runtime.sessions.create();
    const { run } = await runtime.startAgentRun({
      session, rootRef: root.ref,
      start: { protocol: "openai-compatible", endpoint: "https://example.com/chat", model: "fixture", credentialRef: credential.ref, messages: [{ role: "user", text: "create a file" }] },
      agent: { idempotencyKey: action, mode: "build" },
    });
    const seen: ModelEvent[] = [];
    const waiting = new Promise<Extract<ModelEvent, { type: "awaiting-approval" }>>((resolve) => {
      run.subscribe(event => { seen.push(event); if (event.type === "awaiting-approval") resolve(event); });
    });
    const original = await waiting;
    const effects = runtime.effects;
    const pendingClock = await runtime.readClock();
    if (action === "approve-stop") {
      await effects.answer(original.pendingRef, { kind: "effect-approval", answer: "allow" });
      await leaseWaiting;
    }
    const stop = action === "shutdown" ? runtime.shutdown() : run.cancel();
    releaseLease();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([stop, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("waiting file review did not stop")), 300); })]);
      // Lease acquisition now precedes dispatch. Approval settled the Pending only.
      expect(effects.get(original.effectRef)?.state).toBe("cancelled");
      if (action === "approve-stop") {
        expect((await effects.inspectDispatch(original.effectRef)).state).toBe("not-dispatched");
      }
      expect(effects.pendings.get(original.pendingRef)?.state).toBe(action === "approve-stop" ? "settled" : "cancelled");
      expect(writes).toBe(0);
      expect(seen.filter(event => event.type === "cancelled")).toHaveLength(1);
      expect(probe.prepareCount).toBe(1);
      await expect(effectOwner(runtime).pendings.answer(original.pendingRef, { kind: "effect-approval", answer: "allow" }, pendingClock))
        .rejects.toMatchObject({ code: "PENDING_ALREADY_SETTLED" });
      await expect(effects.answer(original.pendingRef, { kind: "effect-approval", answer: "allow" }))
        .rejects.toMatchObject({ code: action === "shutdown" ? "RUNTIME_NOT_READY" : "PENDING_ALREADY_SETTLED" });
    } finally {
      clearTimeout(timer);
      // A failing regression must release the old waiter without leaving the test process hung.
      await effectOwner(runtime).cancel(original.effectRef);
      await stop;
      await runtime.shutdown();
    }
  });
});
