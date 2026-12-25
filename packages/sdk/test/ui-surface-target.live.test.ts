import { effectOwner, openForInspection, resourceOwner } from "./support/storage-inspection.js";
import { createUiControl } from "./support/owners.js";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createResourceStore } from "../src/resource/core/index.js";
import { createSurfaceRefusal, createSystemToolRunner, createIgnoreRules, DEFAULT_RESOURCE_LIMITS, type Effect, type UiAction, type UiControl, type UiExpectedTarget, type UiSurface } from "../src/index.js";
import type { UiControlDeps } from "../src/ui-control/core/index.js";
import { createNodeHost } from "../src/node.js";
import { createMemoryHost } from "../src/testing/api/index.js";

const APP = { appId: "prologue.surface-target", appVersion: "0.1.0" };
const CLICK: UiAction = { what: "pointer", x: 10, y: 20, button: "left", clicks: 1 };
const BYTES = new TextEncoder().encode("original page");
const shutdowns: (() => Promise<unknown>)[] = [];
afterEach(async () => { vi.restoreAllMocks(); for (const close of shutdowns.splice(0).reverse()) await close(); });
function latch() { let release!: () => void; const wait = new Promise<void>(resolve => { release = resolve; }); return { wait, release }; }
function surface(over: Partial<UiSurface> = {}): UiSurface {
  return { kind: "browser", identity: async () => "document-one", scope: async () => "https://example.com",
    observe: async (_kind, expected) => { expected.assertCurrent(); return BYTES; },
    perform: async (_action, expected) => { expected.assertCurrent(); }, close: async () => undefined, ...over };
}
async function rig(options: { driver?: UiSurface; ask?: boolean; host?: ReturnType<typeof createNodeHost>; redact?: UiControlDeps["redactScreenshot"] } = {}) {
  const host = options.host ?? createMemoryHost(), driver = options.driver ?? surface();
  const runtime = await openForInspection({ app: APP, host, preset: "local-agent", posture: { sandbox: "workspace-write" },
    rules: [{ source: "user", effect: "allow", match: { what: "surface", action: "observe" } },
      ...(["navigate", "pointer", "app", "text", "key"] as const).map(action => ({ source: "user" as const, effect: options.ask ? "ask" as const : "allow" as const, match: { what: "surface" as const, action } }))],
    ...(options.redact ? { surfaces: { redactScreenshot: options.redact } } : {}),
  });
  shutdowns.push(() => runtime.shutdown());
  const control = runtime.surfaces, target = control.attach(driver), now = await runtime.readClock();
  const observe = (cancelled?: () => boolean) => control.observe({ targetRef: target.ref, kind: "dom", nowMs: 0, ...(cancelled ? { cancelled } : {}) });
  const prepare = async (cancelled?: () => boolean, action = CLICK) => control.prepare({ observationRef: (await observe()).ref, action, now, nowMs: 1, ...(cancelled ? { cancelled } : {}) });
  const allow = async (ref: Awaited<ReturnType<UiControl["prepare"]>>["effect"]["ref"]) => {
    const effect = runtime.effects.get(ref)!;
    await runtime.effects.answer(effect.pending!.ref, { kind: "effect-approval", answer: "allow" });
  };
  return { host, runtime, driver, control, target, now, observe, prepare, allow };
}
function actual(expected: UiExpectedTarget, identity: string, scope: string) {
  expected.assertCurrent();
  if (expected.identity !== identity || expected.scope !== scope) throw createSurfaceRefusal("outside-target");
}

describe("UID-05: the SDK carries original facts through asynchronous joins", () => {
  it.each(["scope", "readiness"] as const)("never recaptures a replacement document after observe waits for %s", async step => {
    const entered = latch(), resume = latch(); let identity = "document-one", scope = "https://example.com", reads = 0;
    const kit = await rig({ driver: surface({ identity: async () => identity,
      scope: async () => { if (step === "scope") { entered.release(); await resume.wait; } return scope; },
      readiness: async () => { if (step === "readiness") { entered.release(); await resume.wait; } return "ready"; },
      observe: async (_kind, expected) => { expect(Object.isFrozen(expected)).toBe(true); actual(expected, identity, scope); reads++; return BYTES; },
    }) });
    const stage = vi.spyOn(resourceOwner(kit.runtime), "stage"), refusal = expect(kit.observe()).rejects.toMatchObject({ code: "UI_SURFACE_REFUSED" });
    await entered.wait; identity = "document-two"; scope = "https://other.example"; resume.release(); await refusal;
    expect(reads).toBe(0); expect(stage).not.toHaveBeenCalled();
  });

  it.each(["scope", "claim"] as const)("retains original identity and scope when perform waits for %s", async step => {
    let identity = "document-one", scope = "https://example.com", inputs = 0;
    const driver = surface({ identity: async () => identity, scope: async () => scope,
      perform: async (_action, expected) => { actual(expected, identity, scope); inputs++; } });
    const kit = await rig({ driver }), proposal = await kit.prepare(), entered = latch(), resume = latch();
    if (step === "scope") driver.scope = async () => { const original = scope; entered.release(); await resume.wait; return original; };
    else {
      const commit = kit.host.storage.commitBatch.bind(kit.host.storage);
      vi.spyOn(kit.host.storage, "commitBatch").mockImplementationOnce(async records => { entered.release(); await resume.wait; return commit(records); });
    }
    const acting = kit.control.perform({ effectRef: proposal.effect.ref, nowMs: 2 });
    await entered.wait; identity = "document-two"; scope = "https://other.example"; resume.release();
    expect(await acting).toMatchObject({ actions: 0, state: "failed", refused: "outside-target" });
    expect(inputs).toBe(0); expect(kit.runtime.effects.get(proposal.effect.ref)?.state).toBe("failed");
  });

  it("assesses the original observation, and an unreadable replacement remains conservative", async () => {
    let identity = "document-one", reads = 0;
    const kit = await rig({ driver: surface({ kind: "desktop", scope: async () => "com.example.Notes", identity: async () => identity,
      assess: async (_action, expected) => { actual(expected, identity, "com.example.Notes"); reads++; return { irreversible: false }; },
    }) });
    const seen = await kit.observe(); identity = "another-window";
    const proposal = await kit.control.prepare({ observationRef: seen.ref, action: CLICK, now: kit.now, nowMs: 1 });
    expect(reads).toBe(0); expect(proposal.effect.proposal.kind).toBe("destructive");
    expect((await kit.control.perform({ effectRef: proposal.effect.ref, nowMs: 2 })).actions).toBe(0);
  });
});

describe("UID-06: cancellation is per-call and cannot revive a prepared operation", () => {
  it.each(["readiness", "observe", "redact"] as const)("publishes no resource after cancellation during %s", async step => {
    let cancelled = false;
    const entered = latch(), resume = latch(), pause = async () => { entered.release(); await resume.wait; return BYTES; };
    const kit = await rig({ driver: surface({
      readiness: async () => { if (step === "readiness") await pause(); return "ready"; },
      observe: async (_kind, expected) => { expected.assertCurrent(); const bytes = step === "observe" ? await pause() : BYTES; expected.assertCurrent(); return bytes; },
    }), ...(step === "redact" ? { redact: pause } : {}) });
    const stage = vi.spyOn(resourceOwner(kit.runtime), "stage");
    const refused = expect(kit.control.observe({ targetRef: kit.target.ref, kind: step === "redact" ? "screenshot" : "dom", nowMs: 0, cancelled: () => cancelled }))
      .rejects.toMatchObject({ code: "EFFECT_NOT_AUTHORIZED" });
    await entered.wait; cancelled = true; resume.release(); await refused; expect(stage).not.toHaveBeenCalled();
  });

  it("does not transfer a finished observation's cancellation to another action", async () => {
    let cancelled = false, inputs = 0;
    const kit = await rig({ driver: surface({ perform: async (_action, expected) => { expected.assertCurrent(); inputs++; } }) });
    const seen = await kit.observe(() => cancelled); cancelled = true;
    const proposal = await kit.control.prepare({ observationRef: seen.ref, action: CLICK, now: kit.now, nowMs: 1 });
    expect(await kit.control.perform({ effectRef: proposal.effect.ref, nowMs: 2 })).toMatchObject({ actions: 1, state: "completed" }); expect(inputs).toBe(1);
  });

  it("keeps the original prepare cancellation after its predicate changes back and perform omits it", async () => {
    let cancelled = false, inputs = 0;
    const kit = await rig({ ask: true, driver: surface({ perform: async () => { inputs++; } }) });
    const proposal = await kit.prepare(() => cancelled), review = kit.control.reviewTarget(proposal.effect.ref)!;
    cancelled = true; expect(() => review.expected.assertCurrent()).toThrow(); cancelled = false;
    expect(kit.control.reviewTarget(proposal.effect.ref)).toBeUndefined(); await kit.allow(proposal.effect.ref);
    expect((await kit.control.perform({ effectRef: proposal.effect.ref, nowMs: 2 })).actions).toBe(0); expect(inputs).toBe(0);
  });

  it("carries perform's cancellation into a driver that waits for input text", async () => {
    let cancelled = false, inputs = 0; const entered = latch(), resume = latch();
    const kit = await rig({ driver: surface({ perform: async (_action, expected) => {
      entered.release(); await resume.wait; expected.assertCurrent(); inputs++;
    } }) });
    const proposal = await kit.prepare(), acting = kit.control.perform({ effectRef: proposal.effect.ref, nowMs: 2, cancelled: () => cancelled });
    await entered.wait; cancelled = true; resume.release();
    expect(await acting).toMatchObject({ actions: 0, state: "failed" }); expect(inputs).toBe(0);
  });

  it.each(["observe", "prepare", "perform"] as const)("rejects a non-boolean or thenable %s cancellation predicate", async operation => {
    const kit = await rig(), seen = await kit.observe();
    for (const valueOf of [() => undefined, () => "false", () => Promise.resolve(false), () => Promise.reject(new Error("async cancellation"))]) {
      // Reflect models an untyped public consumer; the implementation must not silently treat a thenable as false.
      const cancelled = valueOf;
      if (operation === "observe") await expect(Reflect.apply(kit.control.observe, kit.control, [{ targetRef: kit.target.ref, kind: "dom", nowMs: 0, cancelled }])).rejects.toMatchObject({ code: expect.stringMatching(/UI_TARGET_UNAVAILABLE|EFFECT_NOT_AUTHORIZED/u) });
      else if (operation === "prepare") await expect(Reflect.apply(kit.control.prepare, kit.control, [{ observationRef: seen.ref, action: CLICK, now: kit.now, nowMs: 1, cancelled }])).rejects.toBeDefined();
      else {
        const proposal = await kit.prepare();
        expect((await Reflect.apply(kit.control.perform, kit.control, [{ effectRef: proposal.effect.ref, nowMs: 2, cancelled }])).actions).toBe(0);
      }
    }
    expect((await kit.runtime.effects.readRecovery()).effects.every(effect => effect.state !== "completed")).toBe(true);
  });

  it("cancels a prepare accepted by real Node storage instead of publishing its approval", async () => {
    const storageRoot = await mkdtemp(join(tmpdir(), "prologue-ui-target-")); shutdowns.push(() => rm(storageRoot, { recursive: true, force: true }));
    const kit = await rig({ ask: true, host: createNodeHost({ storageRoot }) }), seen = await kit.observe();
    const entered = latch(), resume = latch(), commit = kit.host.storage.commitBatch.bind(kit.host.storage); let cancelled = false;
    vi.spyOn(kit.host.storage, "commitBatch").mockImplementationOnce(async records => { const receipt = await commit(records); entered.release(); await resume.wait; return receipt; });
    const notify = vi.fn(async (effect: Effect) => effect);
    const refused = expect(kit.control.prepare({ observationRef: seen.ref, action: CLICK, now: kit.now, nowMs: 1,
      cancelled: () => cancelled, gate: { awaitApproval: notify } })).rejects.toMatchObject({ code: "EFFECT_NOT_AUTHORIZED" });
    await entered.wait; cancelled = true; resume.release(); await refused;
    expect(notify).not.toHaveBeenCalled(); expect((await kit.runtime.effects.readRecovery()).effects.map(effect => effect.state)).toEqual(["cancelled"]);
    const restored = await openForInspection({ app: APP, host: createNodeHost({ storageRoot }) }); shutdowns.push(() => restored.shutdown());
    expect((await restored.effects.readRecovery()).effects.map(effect => effect.state)).toEqual(["cancelled"]);
    expect(await restored.restorePendings()).toEqual([]);
  });
});

describe("UID-07/08: review uses the exact original pending plan", () => {
  it("rejects another effect revision or kind and non-pending state, while an accepted guard still checks the original plan", async () => {
    const kit = await rig({ ask: true }), proposal = await kit.prepare(), ref = proposal.effect.ref;
    const review = kit.control.reviewTarget(ref)!; expect(review.targetRef).toEqual(kit.target.ref);
    expect(kit.control.reviewTarget({ ...ref, revision: ref.revision + 1 })).toBeUndefined();
    expect(Reflect.apply(kit.control.reviewTarget, kit.control, [{ ...ref, kind: "resource" }])).toBeUndefined();
    expect(JSON.stringify(proposal)).not.toContain("document-one");
    await kit.allow(ref); expect(kit.control.reviewTarget(ref)).toBeUndefined(); expect(() => review.expected.assertCurrent()).not.toThrow();
    await kit.control.detach(kit.target.ref); expect(() => review.expected.assertCurrent()).toThrow(); expect(kit.control.reviewTarget(ref)).toBeUndefined();
  });

  it("an app switch uses its own new epoch and invalidates prior observations and review guards", async () => {
    let scope = "com.example.Notes", inputs = 0;
    const kit = await rig({ ask: true, driver: surface({ kind: "desktop", scope: async () => scope,
      perform: async (action, expected) => { expected.assertCurrent(); expect(expected.scope).toBe("com.example.Notes"); if (action.what === "app") scope = action.app; inputs++; },
    }) });
    const click = await kit.prepare(), review = kit.control.reviewTarget(click.effect.ref)!;
    const switchApp = await kit.prepare(undefined, { what: "app", app: "com.example.Other" }); await kit.allow(switchApp.effect.ref);
    expect(await kit.control.perform({ effectRef: switchApp.effect.ref, nowMs: 2 })).toMatchObject({ actions: 1, state: "completed" });
    expect(inputs).toBe(1); expect(() => review.expected.assertCurrent()).toThrow(); expect(kit.control.reviewTarget(click.effect.ref)).toBeUndefined();
    await kit.allow(click.effect.ref); expect((await kit.control.perform({ effectRef: click.effect.ref, nowMs: 3 })).actions).toBe(0);
  });

  it("shutdown withdraws review targets and seals previously returned guards", async () => {
    const kit = await rig({ ask: true }), proposal = await kit.prepare(), review = kit.control.reviewTarget(proposal.effect.ref)!;
    await kit.runtime.shutdown(); expect(kit.control.reviewTarget(proposal.effect.ref)).toBeUndefined(); expect(() => review.expected.assertCurrent()).toThrow();
  });

  it("does not turn a known dispatch into failed just because cancellation arrives after it", async () => {
    let cancelled = false, inputs = 0;
    const kit = await rig({ driver: surface({ perform: async (_action, expected) => { expected.assertCurrent(); inputs++; cancelled = true; } }) });
    const proposal = await kit.prepare();
    expect(await kit.control.perform({ effectRef: proposal.effect.ref, nowMs: 2, cancelled: () => cancelled })).toMatchObject({ actions: 1, state: "completed" }); expect(inputs).toBe(1);
  });
});

describe("UID-06: real public system tools pass their own abort", () => {
  it.each(["clock", "body"] as const)("does not deliver observed text after cancellation during %s", async step => {
    const kit = await rig(), entered = latch(), resume = latch(); let cancelled = false;
    const readText = vi.fn(async () => { if (step === "body") { entered.release(); await resume.wait; } return { text: "not delivered", truncated: false }; });
    const runner = createSystemToolRunner({ workspace: kit.runtime.workspace, pendings: effectOwner(kit.runtime).pendings, ignore: createIgnoreRules(),
      now: async () => { if (step === "clock") { entered.release(); await resume.wait; } return kit.now; },
      surfaces: { control: kit.control, stageText: async () => { throw new Error("unused"); }, readText },
    });
    const registration = kit.runtime.systemTools.find(tool => tool.name === "surface-observe")!.registration;
    const capture = vi.spyOn(kit.driver, "observe");
    const refused = expect(runner({ registration, args: { target: kit.target.ref.id, kind: "dom" }, abort: { requested: () => cancelled, subscribe: () => () => {} } })).rejects.toMatchObject({ code: "EFFECT_NOT_AUTHORIZED" });
    await entered.wait; cancelled = true; resume.release(); await refused;
    expect(capture).toHaveBeenCalledTimes(step === "clock" ? 0 : 1); expect(readText).toHaveBeenCalledTimes(step === "clock" ? 0 : 1);
  });
});

describe("UID-06/07: original plan ownership during retries and approval tails", () => {
  it("a duplicate prepare preserves the first plan and cannot replace its original cancellation", async () => {
    let cancelled = false, inputs = 0;
    const kit = await rig({ ask: true, driver: surface({ perform: async () => { inputs++; } }) }), seen = await kit.observe();
    const request = { observationRef: seen.ref, action: CLICK, now: kit.now, nowMs: 1 };
    const original = await kit.control.prepare({ ...request, cancelled: () => cancelled }), review = kit.control.reviewTarget(original.effect.ref)!;
    const duplicate = await kit.control.prepare(request); expect(duplicate.effect.ref).toEqual(original.effect.ref);
    expect(() => review.expected.assertCurrent()).not.toThrow();
    cancelled = true;
    await expect(kit.control.prepare(request)).rejects.toMatchObject({ code: "EFFECT_NOT_AUTHORIZED" });
    expect(kit.runtime.effects.get(original.effect.ref)?.state).toBe("cancelled");
    expect(kit.control.reviewTarget(original.effect.ref)).toBeUndefined();
    await expect(kit.control.perform({ effectRef: original.effect.ref, nowMs: 2 })).rejects.toMatchObject({ code: "UI_ACTION_INVALID" });
    expect(inputs).toBe(0);
  });

  it("a duplicate caller cancelling its own approval wait leaves the first pending plan usable", async () => {
    const kit = await rig({ ask: true }), seen = await kit.observe(), entered = latch(), resume = latch(); let cancelled = false;
    const request = { observationRef: seen.ref, action: CLICK, now: kit.now, nowMs: 1 }, original = await kit.control.prepare(request);
    const review = kit.control.reviewTarget(original.effect.ref)!;
    const refused = expect(kit.control.prepare({ ...request, cancelled: () => cancelled,
      gate: { awaitApproval: async effect => { entered.release(); await resume.wait; return effect; } },
    })).rejects.toMatchObject({ code: "EFFECT_NOT_AUTHORIZED" });
    await entered.wait; cancelled = true; resume.release(); await refused;
    expect(kit.runtime.effects.get(original.effect.ref)?.state).toBe("awaiting-approval"); expect(() => review.expected.assertCurrent()).not.toThrow();
    await kit.allow(original.effect.ref); expect((await kit.control.perform({ effectRef: original.effect.ref, nowMs: 2 })).actions).toBe(1);
  });

  it.each(["pending", "authorized", "clock"] as const)("settles original stored state when cancellation follows the %s approval tail", async step => {
    const kit = await rig({ ask: true }), entered = latch(), resume = latch(); let cancelled = false, effect: Effect | undefined;
    const refused = expect(kit.control.prepare({ observationRef: (await kit.observe()).ref, action: CLICK, now: kit.now, nowMs: 1,
      cancelled: () => cancelled, gate: { awaitApproval: async original => {
        effect = original; if (step !== "pending") await kit.allow(original.ref);
        if (step !== "clock") { entered.release(); await resume.wait; }
        return kit.runtime.effects.get(original.ref)!;
      } }, ...(step === "clock" ? { clockMs: async () => { entered.release(); await resume.wait; return 50; } } : {}),
    })).rejects.toMatchObject({ code: "EFFECT_NOT_AUTHORIZED" });
    await entered.wait; cancelled = true; resume.release(); await refused;
    expect(kit.runtime.effects.get(effect!.ref)?.state).toBe("cancelled");
    expect((await kit.runtime.effects.readRecovery()).effects.map(item => item.state)).toEqual(["cancelled"]);
    expect(kit.control.reviewTarget(effect!.ref)).toBeUndefined();
  });

  it("perform refuses another exact revision without claiming or consuming the original effect", async () => {
    const kit = await rig(), proposal = await kit.prepare();
    await expect(kit.control.perform({ effectRef: { ...proposal.effect.ref, revision: proposal.effect.ref.revision + 1 }, nowMs: 2 })).rejects.toMatchObject({ code: "UI_ACTION_INVALID" });
    expect(kit.runtime.effects.get(proposal.effect.ref)?.state).toBe("authorized");
    expect((await kit.control.perform({ effectRef: proposal.effect.ref, nowMs: 2 })).actions).toBe(1);
  });

  it("a dispatched partial result stays reconcile-required when the call also cancels", async () => {
    let cancelled = false, inputs = 0;
    const kit = await rig({ driver: surface({ perform: async (_action, expected) => {
      expected.assertCurrent(); inputs++; cancelled = true; throw createSurfaceRefusal("person-present", { partial: true });
    } }) });
    const proposal = await kit.prepare();
    expect(await kit.control.perform({ effectRef: proposal.effect.ref, nowMs: 2, cancelled: () => cancelled })).toMatchObject({ state: "reconcile-required", actions: 0, refused: "person-present" });
    expect(inputs).toBe(1); expect(kit.runtime.effects.get(proposal.effect.ref)?.state).toBe("reconcile-required");
  });
});

describe("UID-06: resource boundaries release refused staging", () => {
  it.each(["new-id", "stage", "write"] as const)("publishes nothing after synchronous cancellation from %s and keeps the one-stage capacity free", async step => {
    const kit = await rig(); let id = 0, cancelled = false, cancelAtId = false;
    const store = createResourceStore(() => `resource-${++id}`, { ...DEFAULT_RESOURCE_LIMITS, maxOpenStages: 1 });
    const control = createUiControl({ chain: effectOwner(kit.runtime), store, newId: () => { if (cancelAtId) cancelled = true; return `target-${++id}`; } });
    const target = control.attach(surface()), stage = store.stage.bind(store), published = vi.fn();
    vi.spyOn(store, "stage").mockImplementationOnce(input => {
      const staged = stage(input), write = staged.write.bind(staged), publish = staged.publish.bind(staged);
      vi.spyOn(staged, "write").mockImplementation(bytes => { const result = write(bytes); if (step === "write") cancelled = true; return result; });
      vi.spyOn(staged, "publish").mockImplementation(() => { published(); return publish(); });
      if (step === "stage") cancelled = true;
      return staged;
    });
    cancelAtId = step === "new-id";
    await expect(control.observe({ targetRef: target.ref, kind: "dom", nowMs: 0, cancelled: () => cancelled })).rejects.toMatchObject({ code: "EFFECT_NOT_AUTHORIZED" });
    expect(published).not.toHaveBeenCalled();
    cancelAtId = false; cancelled = false; vi.restoreAllMocks();
    const next = await control.observe({ targetRef: target.ref, kind: "dom", nowMs: 1 });
    expect((await store.readChunk(next.body, 0)).bytes).toEqual(BYTES);
  });
});

describe("UID-06: public surface-act retains its original abort at every owned wait", () => {
  it.each(["stage", "clock", "approval"] as const)("refuses after the %s wait and leaves no authorized effect", async step => {
    const kit = await rig({ ask: step === "approval" }), entered = latch(), resume = latch();
    const seen = await kit.control.observe({ targetRef: kit.target.ref, kind: "dom", nowMs: kit.now.wallTimeMs });
    let cancelled = false, clocks = 0;
    const runner = createSystemToolRunner({ workspace: kit.runtime.workspace, pendings: effectOwner(kit.runtime).pendings, ignore: createIgnoreRules(),
      now: async () => { clocks++; if (step === "clock" && clocks === 2) { entered.release(); await resume.wait; } return kit.now; },
      surfaces: { control: kit.control, stageText: async body => {
        const bytes = new TextEncoder().encode(body), staged = kit.runtime.resources.stage({ mediaKind: "text", label: "typed text", byteLength: bytes.byteLength });
        staged.write(bytes); const ref = staged.publish().ref;
        if (step === "stage") { entered.release(); await resume.wait; } return ref;
      } },
    });
    const registration = kit.runtime.systemTools.find(tool => tool.name === "surface-act")!.registration;
    const prepare = vi.spyOn(kit.control, "prepare"), perform = vi.spyOn(kit.driver, "perform");
    const refused = expect(runner({ registration, args: { observation: seen.ref.id, do: "text", text: "original text" },
      abort: { requested: () => cancelled, subscribe: () => () => {} },
      ...(step === "approval" ? { gate: { awaitApproval: async (effect: Effect) => { entered.release(); await resume.wait; return effect; } } } : {}),
    })).rejects.toMatchObject({ code: "EFFECT_NOT_AUTHORIZED" });
    await entered.wait; cancelled = true; resume.release(); await refused;
    expect(prepare).toHaveBeenCalledTimes(step === "approval" ? 1 : 0); expect(perform).not.toHaveBeenCalled();
    expect((await kit.runtime.effects.readRecovery()).effects.map(effect => effect.state)).toEqual(step === "approval" ? ["cancelled"] : []);
  });
});


it("UID-06: a synchronously throwing approval callback still settles its cancelled original pending", async () => {
  const kit = await rig({ ask: true }); let cancelled = false;
  const failure = new Error("approval callback failed");
  await expect(kit.control.prepare({ observationRef: (await kit.observe()).ref, action: CLICK, now: kit.now, nowMs: 1,
    cancelled: () => cancelled, gate: { awaitApproval: () => { cancelled = true; throw failure; } },
  })).rejects.toBe(failure);
  expect((await kit.runtime.effects.readRecovery()).effects.map(effect => effect.state)).toEqual(["cancelled"]);
});

it("UID-07: mutating a caller's effect reference cannot retarget an already returned review guard", async () => {
  const kit = await rig({ ask: true }), proposal = await kit.prepare(), ref = { ...proposal.effect.ref };
  const review = kit.control.reviewTarget(ref)!; ref.id = "different-effect"; ref.revision++;
  expect(() => review.expected.assertCurrent()).not.toThrow();
  expect(kit.control.reviewTarget(ref)).toBeUndefined();
});

describe("UID-06/07: immutable original effect and cancellation ownership", () => {
  it("keeps A's dispatch and receipt when its caller rewrites the reference to B during readiness", async () => {
    const inputs: UiAction[] = [], entered = latch(), resume = latch();
    const kit = await rig({ driver: surface({ perform: async (action, expected) => { expected.assertCurrent(); inputs.push(action); } }) });
    const a = await kit.prepare(), b = await kit.prepare(undefined, { what: "key", keys: ["ENTER"] }), ref = { ...a.effect.ref };
    kit.driver.readiness = async () => { entered.release(); await resume.wait; return "ready"; };
    const acting = kit.control.perform({ effectRef: ref, nowMs: 2 });
    await entered.wait; Object.assign(ref, b.effect.ref); resume.release();
    expect(await acting).toMatchObject({ effectRef: a.effect.ref, actions: 1, state: "completed" });
    expect(inputs).toEqual([CLICK]);
    expect(kit.runtime.effects.get(a.effect.ref)?.state).toBe("completed");
    expect(kit.runtime.effects.get(b.effect.ref)?.state).toBe("authorized");
  });

  it("cancels only A after the approval callback rewrites its public reference to B", async () => {
    const kit = await rig({ ask: true }), b = await kit.prepare(undefined, { what: "key", keys: ["ENTER"] });
    let cancelled = false, original: Effect["ref"] | undefined;
    await expect(kit.control.prepare({ observationRef: (await kit.observe()).ref, action: CLICK, now: kit.now, nowMs: 1,
      cancelled: () => cancelled, gate: { awaitApproval: async effect => {
        original = { ...effect.ref }; Object.assign(effect.ref, b.effect.ref); cancelled = true; return effect;
      } },
    })).rejects.toMatchObject({ code: "EFFECT_NOT_AUTHORIZED" });
    expect(kit.runtime.effects.get(original!)?.state).toBe("cancelled");
    expect(kit.runtime.effects.get(b.effect.ref)?.state).toBe("awaiting-approval");
    expect(kit.control.reviewTarget(b.effect.ref)).toBeDefined();
    await kit.allow(b.effect.ref); expect((await kit.control.perform({ effectRef: b.effect.ref, nowMs: 2 })).actions).toBe(1);
  });

  it.each(["another-effect", "mutated-reference", "invented-state"] as const)("the approval callback's %s cannot select the effect or state returned to surface-act", async answer => {
    const inputs: UiAction[] = [], kit = await rig({ ask: true, driver: surface({ perform: async (action, expected) => { expected.assertCurrent(); inputs.push(action); } }) });
    const b = await kit.prepare(undefined, { what: "key", keys: ["ENTER"] }); await kit.allow(b.effect.ref);
    let original: Effect["ref"] | undefined;
    const proposal = await kit.control.prepare({ observationRef: (await kit.observe()).ref, action: CLICK, now: kit.now, nowMs: 1,
      gate: { awaitApproval: async effect => {
        original = { ...effect.ref };
        if (answer !== "invented-state") await kit.allow(original);
        if (answer === "another-effect") return kit.runtime.effects.get(b.effect.ref)!;
        if (answer === "mutated-reference") Object.assign(effect.ref, b.effect.ref);
        return { ...effect, state: "authorized" };
      } },
    });
    expect(proposal.effect.ref).toEqual(original);
    expect(proposal.effect.state).toBe(answer === "invented-state" ? "awaiting-approval" : "authorized");
    const dispatch = vi.spyOn(effectOwner(kit.runtime), "dispatch"), receipt = await kit.control.perform({ effectRef: proposal.effect.ref, nowMs: 2 });
    expect(receipt.actions).toBe(answer === "invented-state" ? 0 : 1);
    expect(inputs).toEqual(answer === "invented-state" ? [] : [CLICK]);
    expect(dispatch.mock.calls.map(call => call[0])).toEqual([original]);
    expect(kit.runtime.effects.get(b.effect.ref)?.state).toBe("authorized");
  });

  it("a queued duplicate cannot replace the first plan while its accepted prepare is cancelling", async () => {
    const kit = await rig({ ask: true }), seen = await kit.observe();
    const accepted = latch(), releasePrepare = latch(), cancelling = latch(), releaseCancel = latch(), queued = latch(), returned = latch();
    const commit = kit.host.storage.commitBatch.bind(kit.host.storage), prepare = effectOwner(kit.runtime).prepare.bind(kit.runtime.effects);
    let cancelled = false, commits = 0, original: Effect | undefined;
    vi.spyOn(kit.host.storage, "commitBatch").mockImplementation(async records => {
      commits++;
      if (commits === 1) { const receipt = await commit(records); accepted.release(); await releasePrepare.wait; return receipt; }
      if (commits === 2) { cancelling.release(); await releaseCancel.wait; }
      return commit(records);
    });
    const request = { observationRef: seen.ref, action: CLICK, now: kit.now, nowMs: 1 };
    const first = expect(kit.control.prepare({ ...request, cancelled: () => cancelled })).rejects.toMatchObject({ code: "EFFECT_NOT_AUTHORIZED" });
    await accepted.wait;
    vi.spyOn(effectOwner(kit.runtime), "prepare").mockImplementationOnce((...args) => {
      const result = prepare(...args); queued.release();
      return result.then(effect => { original = effect; returned.release(); return effect; });
    });
    const notify = vi.fn(async (effect: Effect) => effect);
    const second = expect(kit.control.prepare({ ...request, gate: { awaitApproval: notify } })).rejects.toMatchObject({ code: "EFFECT_NOT_AUTHORIZED" });
    await queued.wait; cancelled = true; releasePrepare.release(); await Promise.all([cancelling.wait, returned.wait]);
    expect(kit.control.reviewTarget(original!.ref)).toBeUndefined(); expect(notify).not.toHaveBeenCalled();
    releaseCancel.release(); await Promise.all([first, second]);
    expect((await kit.runtime.effects.readRecovery()).effects.map(effect => effect.state)).toEqual(["cancelled"]);
    await expect(kit.control.perform({ effectRef: original!.ref, nowMs: 2 })).rejects.toMatchObject({ code: "UI_ACTION_INVALID" });
  });

  it("a duplicate cancellation triggered by the original guard does not cancel the original effect", async () => {
    const kit = await rig({ ask: true }), seen = await kit.observe(); let arm = false, duplicateCancelled = false;
    const request = { observationRef: seen.ref, action: CLICK, now: kit.now, nowMs: 1 };
    const original = await kit.control.prepare({ ...request, cancelled: () => { if (arm) duplicateCancelled = true; return false; } });
    const prepare = effectOwner(kit.runtime).prepare.bind(kit.runtime.effects);
    vi.spyOn(effectOwner(kit.runtime), "prepare").mockImplementationOnce(async (...args) => { const effect = await prepare(...args); arm = true; return effect; });
    await expect(kit.control.prepare({ ...request, cancelled: () => duplicateCancelled })).rejects.toMatchObject({ code: "EFFECT_NOT_AUTHORIZED" });
    expect(kit.runtime.effects.get(original.effect.ref)?.state).toBe("awaiting-approval");
    expect(kit.control.reviewTarget(original.effect.ref)).toBeDefined();
    await kit.allow(original.effect.ref); expect((await kit.control.perform({ effectRef: original.effect.ref, nowMs: 2 })).actions).toBe(1);
  });
});

describe("UID-06/08: approval tails respect the original shutdown boundary", () => {
  it.each(["approval", "clock"] as const)("does not start cancellation after shutdown when an external %s callback finally returns", async step => {
    const kit = await rig({ ask: true }), entered = latch(), resume = latch(); let cancelled = false, original: Effect | undefined;
    const refused = expect(kit.control.prepare({ observationRef: (await kit.observe()).ref, action: CLICK, now: kit.now, nowMs: 1,
      cancelled: () => cancelled, gate: { awaitApproval: async effect => {
        original = effect; if (step === "approval") { entered.release(); await resume.wait; } return effect;
      } }, ...(step === "clock" ? { clockMs: async () => { entered.release(); await resume.wait; return 5; } } : {}),
    })).rejects.toMatchObject({ code: "EFFECT_NOT_AUTHORIZED" });
    await entered.wait; const effects = kit.runtime.effects; await kit.runtime.shutdown();
    const writes = vi.spyOn(kit.host.storage, "commitBatch"), state = effects.get(original!.ref)?.state;
    cancelled = true; resume.release(); await refused;
    expect(writes).not.toHaveBeenCalled(); expect(effects.get(original!.ref)?.state).toBe(state);
    expect(kit.control.reviewTarget(original!.ref)).toBeUndefined();
    const restored = await openForInspection({ app: APP, host: kit.host }); shutdowns.push(() => restored.shutdown());
    expect((await restored.effects.readRecovery()).effects.map(effect => effect.ref)).toEqual([original!.ref]);
  });

  it("drains a cancellation already accepted from an approval tail before closing storage", async () => {
    const kit = await rig({ ask: true }), entered = latch(), resume = latch(), cancelling = latch(), releaseCancel = latch();
    let cancelled = false, original: Effect | undefined, stopped = false;
    const refused = expect(kit.control.prepare({ observationRef: (await kit.observe()).ref, action: CLICK, now: kit.now, nowMs: 1,
      cancelled: () => cancelled, gate: { awaitApproval: async effect => { original = effect; entered.release(); await resume.wait; return effect; } },
    })).rejects.toMatchObject({ code: "EFFECT_NOT_AUTHORIZED" });
    await entered.wait;
    const commit = kit.host.storage.commitBatch.bind(kit.host.storage);
    vi.spyOn(kit.host.storage, "commitBatch").mockImplementationOnce(async records => { cancelling.release(); await releaseCancel.wait; return commit(records); });
    cancelled = true; resume.release(); await cancelling.wait;
    const shutdown = kit.runtime.shutdown().then(() => { stopped = true; });
    await new Promise<void>(resolve => setImmediate(resolve)); expect(stopped).toBe(false);
    releaseCancel.release(); await Promise.all([refused, shutdown]);
    const restored = await openForInspection({ app: APP, host: kit.host }); shutdowns.push(() => restored.shutdown());
    expect((await restored.effects.readRecovery()).effects.map(effect => ({ ref: effect.ref, state: effect.state }))).toEqual([{ ref: original!.ref, state: "cancelled" }]);
  });

  it("a prepare accepted before detach cannot re-register a review plan after the target disappears", async () => {
    const kit = await rig({ ask: true }), seen = await kit.observe(), accepted = latch(), resume = latch();
    const commit = kit.host.storage.commitBatch.bind(kit.host.storage), notify = vi.fn(async (effect: Effect) => effect);
    vi.spyOn(kit.host.storage, "commitBatch").mockImplementationOnce(async records => { const receipt = await commit(records); accepted.release(); await resume.wait; return receipt; });
    const refused = expect(kit.control.prepare({ observationRef: seen.ref, action: CLICK, now: kit.now, nowMs: 1,
      gate: { awaitApproval: notify },
    })).rejects.toMatchObject({ code: "UI_TARGET_UNAVAILABLE" });
    await accepted.wait; const detached = kit.control.detach(kit.target.ref); resume.release(); await Promise.all([refused, detached]);
    const records = (await kit.runtime.effects.readRecovery()).effects; expect(records.map(effect => effect.state)).toEqual(["cancelled"]);
    expect(notify).not.toHaveBeenCalled(); expect(kit.control.list()).toEqual([]);
    expect(kit.control.reviewTarget(records[0]!.ref)).toBeUndefined();
    await expect(kit.control.perform({ effectRef: records[0]!.ref, nowMs: 2 })).rejects.toMatchObject({ code: "UI_ACTION_INVALID" });
  });
});

it("同一观察的不同翻页目标有独立动作，相同目标复用且回执不含查询与片段", async () => {
  const urls: string[] = [];
  const kit = await rig({ driver: surface({ async perform(action, expected) {
    expected.assertCurrent();
    if (action.what === "navigate") urls.push(action.url);
  } }) });
  const observed = await kit.observe();
  const prepare = (suffix: string) => kit.control.prepare({ observationRef: observed.ref, now: kit.now, nowMs: 1,
    action: { what: "navigate", url: "https://example.com/orders" + suffix } });
  const one = await prepare("?page=1"), two = await prepare("?page=2"), section = await prepare("?page=2#line");
  expect(new Set([one, two, section].map(p => p.effect.ref.id)).size).toBe(3);
  expect((await prepare("?page=2")).effect.ref).toEqual(two.effect.ref);
  expect(JSON.stringify(section.effect)).not.toMatch(/page=|#line/);
  await kit.control.perform({ effectRef: two.effect.ref, nowMs: 2 });
  expect(urls).toEqual(["https://example.com/orders?page=2"]);
});
