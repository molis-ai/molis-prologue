import { effectOwner, openForInspection, resourceOwner } from "./support/storage-inspection.js";
import { createUiControl } from "./support/owners.js";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createPrologueError, createSystemToolRunner, createIgnoreRules, createSurfaceRefusal, type Effect, type EffectProposal, type UiAction, type UiSurface } from "../src/index.js";
import type { UiControlDeps } from "../src/ui-control/core/index.js";
import { createNodeHost } from "../src/node.js";
import { createMemoryHost } from "../src/testing/api/index.js";

const APP = { appId: "prologue.surface-detach", appVersion: "0.1.0" };
const CLICK: UiAction = { what: "pointer", x: 10, y: 20, button: "left", clicks: 1 };
const BYTES = new TextEncoder().encode("orders");
const shutdowns: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  for (const shutdown of shutdowns.splice(0).reverse()) await shutdown();
});

function latch() {
  let release!: () => void;
  const wait = new Promise<void>((resolve) => { release = resolve; });
  return { wait, release };
}

function surface(over: Partial<UiSurface> = {}): UiSurface {
  return {
    kind: "browser",
    identity: async () => "orders-tab-1",
    scope: async () => "https://example.com",
    observe: async () => BYTES,
    perform: async () => undefined,
    close: async () => undefined,
    ...over,
  };
}

async function rig(options: {
  driver?: UiSurface;
  ask?: boolean;
  host?: ReturnType<typeof createNodeHost>;
  redactScreenshot?: UiControlDeps["redactScreenshot"];
} = {}) {
  const host = options.host ?? createMemoryHost();
  const runtime = await openForInspection({
    app: APP,
    host,
    rules: [
      { source: "user", effect: "allow", match: { what: "surface", action: "observe" } },
      { source: "user", effect: options.ask ? "ask" : "allow", match: { what: "surface", action: "pointer" } },
    ],
  });
  const cleanup = () => runtime.shutdown();
  shutdowns.push(cleanup);
  let ids = 0;
  const control = createUiControl({
    chain: effectOwner(runtime),
    store: runtime.resources,
    newId: () => `ui-${++ids}`,
    ...(options.redactScreenshot === undefined ? {} : { redactScreenshot: options.redactScreenshot }),
  });
  const target = control.attach(options.driver ?? surface());
  const now = await runtime.readClock();
  const observe = () => control.observe({ targetRef: target.ref, kind: "dom", nowMs: 0 });
  const prepare = async () => control.prepare({ observationRef: (await observe()).ref, action: CLICK, now, nowMs: 1 });
  return { host, runtime, control, target, now, observe, prepare, cleanup };
}

describe("UID-01 / UID-02: final Surface lifetime", () => {
  it("rejects already revoked authority before reading identity or assessing a new action", async () => {
    let current = true;
    const identity = vi.fn(async () => "original"), assess = vi.fn(async () => ({ irreversible: false }));
    const kit = await rig({ driver: surface({ kind: "desktop", scope: async () => "com.example.Notes", identity, assess,
      assertCurrent() { if (!current) throw createPrologueError("UI_TARGET_UNAVAILABLE", "Original authority revoked."); },
    }) });
    const seen = await kit.observe(); identity.mockClear(); current = false;
    await expect(kit.observe()).rejects.toMatchObject({ code: "UI_TARGET_UNAVAILABLE" });
    await expect(kit.control.prepare({ observationRef: seen.ref, action: CLICK, now: kit.now, nowMs: 1 })).rejects.toMatchObject({ code: "UI_TARGET_UNAVAILABLE" });
    expect(identity).not.toHaveBeenCalled(); expect(assess).not.toHaveBeenCalled();
    expect((await kit.runtime.effects.readRecovery()).effects).toEqual([]);
  });

  it("stops execution prechecks at revoked authority before reading the next identity", async () => {
    let current = true;
    const identity = vi.fn(async () => "original"), perform = vi.fn(async () => undefined);
    const driver = surface({ identity, perform, assertCurrent() { if (!current) throw createPrologueError("UI_TARGET_UNAVAILABLE", "Original authority revoked."); } });
    const kit = await rig({ driver });
    const proposal = await kit.prepare(); identity.mockClear();
    const entered = latch(), resume = latch();
    driver.readiness = async () => { entered.release(); await resume.wait; return "ready"; };
    const acting = kit.control.perform({ effectRef: proposal.effect.ref, nowMs: 2 });
    await entered.wait; current = false; resume.release();
    expect((await acting).actions).toBe(0);
    expect(identity).not.toHaveBeenCalled(); expect(perform).not.toHaveBeenCalled();
    expect(kit.runtime.effects.get(proposal.effect.ref)?.state).toBe("failed");
  });
  it("keeps close queryable, removes detached indexes immediately, shares one close, then accepts a new target", async () => {
    const closing = latch();
    const close = vi.fn(() => closing.wait);
    const kit = await rig({ driver: surface({ close }) });
    const seen = await kit.observe();
    const proposal = await kit.control.prepare({ observationRef: seen.ref, action: CLICK, now: kit.now, nowMs: 1 });
    const firstClose = kit.control.close(kit.target.ref);
    expect(kit.control.get(kit.target.ref)?.open).toBe(false);
    expect(kit.control.list()).toHaveLength(1);
    const detached = kit.control.detach(kit.target.ref);
    const again = kit.control.detach(kit.target.ref);
    expect(kit.control.get(kit.target.ref)).toBeUndefined();
    expect(kit.control.list()).toEqual([]);
    expect(kit.control.targetOfObservation(seen.ref)).toBeUndefined();
    await expect(kit.control.perform({ effectRef: proposal.effect.ref, nowMs: 2 })).rejects.toMatchObject({ code: "UI_ACTION_INVALID" });
    closing.release();
    expect((await firstClose).open).toBe(false);
    await Promise.all([detached, again, kit.control.detach(kit.target.ref)]);
    expect(close).toHaveBeenCalledTimes(1);
    expect(kit.runtime.effects.get(proposal.effect.ref)?.state).toBe("cancelled");
    const act = vi.fn(async () => undefined);
    const next = kit.control.attach(surface({ perform: act }));
    const nextSeen = await kit.control.observe({ targetRef: next.ref, kind: "dom", nowMs: 3 });
    const nextPlan = await kit.control.prepare({ observationRef: nextSeen.ref, action: CLICK, now: kit.now, nowMs: 4 });
    expect(await kit.control.perform({ effectRef: nextPlan.effect.ref, nowMs: 5 })).toMatchObject({ state: "completed", actions: 1 });
    expect(act).toHaveBeenCalledTimes(1);
    await expect(kit.control.prepare({ observationRef: seen.ref, action: CLICK, now: kit.now, nowMs: 6 })).rejects.toMatchObject({ code: "UI_OBSERVATION_STALE" });
  });

  it.each(["identity", "scope", "readiness", "observe", "redact"] as const)("refuses observation after detach during %s and publishes no resource", async (step) => {
    const entered = latch();
    const resume = latch();
    const pause = async <T>(value: T): Promise<T> => { entered.release(); await resume.wait; return value; };
    const capture = vi.fn(async () => step === "observe" ? pause(BYTES) : BYTES);
    const kit = await rig({
      driver: surface({
        identity: async () => step === "identity" ? pause("orders-tab-1") : "orders-tab-1",
        scope: async () => step === "scope" ? pause("https://example.com") : "https://example.com",
        readiness: async () => step === "readiness" ? pause("ready" as const) : "ready",
        observe: capture,
      }),
      ...(step === "redact" ? { redactScreenshot: () => pause(BYTES) } : {}),
    });
    const publish = vi.spyOn(resourceOwner(kit.runtime), "stage");
    const observing = kit.control.observe({ targetRef: kit.target.ref, kind: step === "redact" ? "screenshot" : "dom", nowMs: 0 });
    const refused = expect(observing).rejects.toMatchObject({ code: "UI_TARGET_UNAVAILABLE" });
    await entered.wait;
    await kit.control.detach(kit.target.ref);
    resume.release();
    await refused;
    expect(publish).not.toHaveBeenCalled();
    expect(capture).toHaveBeenCalledTimes(step === "redact" || step === "observe" ? 1 : 0);
  });

  it.each(["close", "detach"] as const)("does not prepare an Effect after %s during assess", async (end) => {
    const entered = latch();
    const resume = latch();
    const kit = await rig({ driver: surface({ assess: async () => { entered.release(); await resume.wait; return { irreversible: false }; } }) });
    const preparing = kit.prepare();
    const refused = expect(preparing).rejects.toMatchObject({ code: "UI_TARGET_UNAVAILABLE" });
    await entered.wait;
    await kit.control[end](kit.target.ref);
    resume.release();
    await refused;
    expect((await kit.runtime.effects.readRecovery()).effects).toEqual([]);
  });

  it("joins detach-first close and permits an explicit retry after a failed driver close", async () => {
    const resume = latch();
    const close = vi.fn(async (): Promise<void> => { await resume.wait; throw createPrologueError("UI_TARGET_UNAVAILABLE", "Driver cleanup failed."); });
    const kit = await rig({ driver: surface({ close }) });
    const detached = expect(kit.control.detach(kit.target.ref)).rejects.toMatchObject({ code: "UI_TARGET_UNAVAILABLE" });
    const joined = expect(kit.control.close(kit.target.ref)).rejects.toMatchObject({ code: "UI_TARGET_UNAVAILABLE" });
    resume.release();
    await Promise.all([detached, joined]);
    expect(close).toHaveBeenCalledTimes(1);
    close.mockResolvedValue(undefined);
    await kit.control.detach(kit.target.ref);
    await kit.control.detach(kit.target.ref);
    expect(close).toHaveBeenCalledTimes(2);
    expect(kit.control.list()).toEqual([]);
  });

  it.each(["origin", "conflict"] as const)("a known pre-write %s refusal does not poison later preparation or final cleanup", async (reason) => {
    const kit = await rig();
    const seen = await kit.observe();
    const commit = vi.spyOn(kit.host.storage, "commitBatch");
    if (reason === "conflict") commit.mockRejectedValueOnce(createPrologueError("STORAGE_CONFLICT", "Another writer won before this write."));
    await expect(kit.control.prepare({
      observationRef: seen.ref, action: CLICK, now: kit.now, nowMs: 1,
      ...(reason === "origin" ? { gate: { origin: { toolCall: "" } } } : {}),
    })).rejects.toMatchObject({ code: reason === "origin" ? "EFFECT_ORIGIN_INVALID" : "STORAGE_CONFLICT" });
    expect((await kit.runtime.effects.readRecovery()).effects).toEqual([]);
    const valid = await kit.control.prepare({ observationRef: seen.ref, action: CLICK, now: kit.now, nowMs: 2 });
    expect(valid.effect.state).toBe("authorized");
    await kit.control.detach(kit.target.ref);
    expect(kit.runtime.effects.get(valid.effect.ref)?.state).toBe("cancelled");
  });
});

describe("UID-03: original Pending and dispatch settle", () => {
  it("cancels the original approval and wakes its existing waiter", async () => {
    const kit = await rig({ ask: true });
    const awaiting = latch();
    let original: Effect | undefined;
    const preparing = kit.control.prepare({
      observationRef: (await kit.observe()).ref, action: CLICK, now: kit.now, nowMs: 1,
      gate: { awaitApproval: (effect, at) => { original = effect; awaiting.release(); return effectOwner(kit.runtime).whenSettled(effect.ref, at); } },
    });
    const refused = expect(preparing).rejects.toMatchObject({ code: "UI_TARGET_UNAVAILABLE" });
    await awaiting.wait;
    await kit.control.detach(kit.target.ref);
    await refused;
    expect(original?.pending?.state).toBe("open");
    expect(kit.runtime.effects.get(original!.ref)).toMatchObject({ state: "cancelled", pending: { state: "cancelled" } });
    const recovered = await kit.runtime.effects.readRecovery();
    expect(recovered.effects).toEqual([expect.objectContaining({ ref: original!.ref, state: "cancelled" })]);
  });

  it("waits for an already accepted Host prepare, cancels its exact row, and emits no new approval", async () => {
    const kit = await rig({ ask: true });
    const original = kit.host.storage.commitBatch.bind(kit.host.storage);
    const entered = latch();
    const resume = latch();
    let block = true;
    vi.spyOn(kit.host.storage, "commitBatch").mockImplementation(async (records) => {
      if (block && records.some(row => row.kind.endsWith("~effects"))) { block = false; entered.release(); await resume.wait; }
      return original(records);
    });
    const onAwaiting = vi.fn((effect: Effect) => Promise.resolve(effect));
    const preparing = kit.control.prepare({ observationRef: (await kit.observe()).ref, action: CLICK, now: kit.now, nowMs: 1, gate: { awaitApproval: onAwaiting } });
    const refused = expect(preparing).rejects.toMatchObject({ code: "UI_TARGET_UNAVAILABLE" });
    await entered.wait;
    let finished = false;
    const detached = kit.control.detach(kit.target.ref).then(() => { finished = true; });
    await Promise.resolve();
    expect(finished).toBe(false);
    resume.release();
    await Promise.all([refused, detached]);
    expect(onAwaiting).not.toHaveBeenCalled();
    expect((await kit.runtime.effects.readRecovery()).effects.map((effect) => ({ state: effect.state, pending: effect.pending?.state }))).toEqual([{ state: "cancelled", pending: "cancelled" }]);
  });

  it.each(["detach", "shutdown"] as const)("a pending pre-write conflict reaches its caller while concurrent %s completes", async (end) => {
    const kit = await rig({ ask: true });
    const control = kit.runtime.surfaces;
    const target = control.attach(surface());
    const seen = await control.observe({ targetRef: target.ref, kind: "dom", nowMs: 0 });
    const entered = latch();
    const resume = latch();
    vi.spyOn(kit.host.storage, "commitBatch").mockImplementationOnce(async () => {
      entered.release();
      await resume.wait;
      throw createPrologueError("STORAGE_CONFLICT", "This commit was rejected before writing.");
    });
    const refused = expect(control.prepare({ observationRef: seen.ref, action: CLICK, now: kit.now, nowMs: 1 })).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
    await entered.wait;
    const ending = end === "detach" ? control.detach(target.ref) : kit.runtime.shutdown();
    resume.release();
    await Promise.all([refused, ending]);
    const restored = await openForInspection({ app: APP, host: kit.host });
    shutdowns.push(() => restored.shutdown());
    expect((await restored.effects.readRecovery()).effects).toEqual([]);
    expect(await restored.restorePendings()).toEqual([]);
  });

  it("reports a failed cancellation of an in-flight accepted prepare and retries only on a new detach call", async () => {
    const kit = await rig({ ask: true });
    const seen = await kit.observe();
    const commit = kit.host.storage.commitBatch.bind(kit.host.storage);
    const entered = latch();
    const resume = latch();
    const commits = vi.spyOn(kit.host.storage, "commitBatch")
      .mockImplementationOnce(async (records) => { entered.release(); await resume.wait; return commit(records); })
      .mockRejectedValueOnce(createPrologueError("STORAGE_UNAVAILABLE", "Cancellation was not saved."));
    const refused = expect(kit.control.prepare({ observationRef: seen.ref, action: CLICK, now: kit.now, nowMs: 1 })).rejects.toMatchObject({ code: "STORAGE_UNAVAILABLE" });
    await entered.wait;
    const detached = expect(kit.control.detach(kit.target.ref)).rejects.toMatchObject({ code: "STORAGE_UNAVAILABLE" });
    resume.release();
    await Promise.all([refused, detached]);
    expect(commits).toHaveBeenCalledTimes(2);
    await kit.control.detach(kit.target.ref);
    expect(commits).toHaveBeenCalledTimes(3);
    expect((await kit.runtime.effects.readRecovery()).effects.map((effect) => effect.state)).toEqual(["cancelled"]);
  });

  it("retries a failed original cancellation without restoring the target or closing its driver twice", async () => {
    const close = vi.fn(async () => undefined);
    const kit = await rig({ ask: true, driver: surface({ close }) });
    const proposal = await kit.prepare();
    const commit = vi.spyOn(kit.host.storage, "commitBatch");
    commit.mockRejectedValueOnce(createPrologueError("STORAGE_UNAVAILABLE", "Temporary storage outage."));
    await expect(kit.control.detach(kit.target.ref)).rejects.toMatchObject({ code: "STORAGE_UNAVAILABLE" });
    expect(kit.control.list()).toEqual([]);
    expect(kit.runtime.effects.get(proposal.effect.ref)?.state).toBe("awaiting-approval");
    await kit.control.detach(kit.target.ref);
    expect(kit.runtime.effects.get(proposal.effect.ref)?.state).toBe("cancelled");
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("refuses the driver when detach lands while the original dispatch claim is being saved", async () => {
    const perform = vi.fn(async () => undefined);
    const kit = await rig({ driver: surface({ perform }) });
    const proposal = await kit.prepare();
    const original = kit.host.storage.commitBatch.bind(kit.host.storage);
    const entered = latch();
    const resume = latch();
    let block = true;
    vi.spyOn(kit.host.storage, "commitBatch").mockImplementation(async (records) => {
      if (block) { block = false; entered.release(); await resume.wait; }
      return original(records);
    });
    const acting = kit.control.perform({ effectRef: proposal.effect.ref, nowMs: 2 });
    await entered.wait;
    const detached = kit.control.detach(kit.target.ref);
    resume.release();
    expect(await acting).toMatchObject({ state: "failed", actions: 0 });
    await detached;
    expect(perform).not.toHaveBeenCalled();
    expect((await kit.runtime.effects.readRecovery()).effects).toEqual([expect.objectContaining({ ref: proposal.effect.ref, state: "failed" })]);
  });

  it.each([false, true])("keeps an already dispatched result (partial=%s) and never repeats it", async (partial) => {
    const entered = latch();
    const resume = latch();
    const perform = vi.fn(async () => { entered.release(); await resume.wait; if (partial) throw createSurfaceRefusal("driver-unavailable", { partial: true }); });
    const kit = await rig({ driver: surface({ perform }) });
    const proposal = await kit.prepare();
    const acting = kit.control.perform({ effectRef: proposal.effect.ref, nowMs: 2 });
    await entered.wait;
    await kit.control.detach(kit.target.ref);
    resume.release();
    expect(await acting).toMatchObject({ state: partial ? "reconcile-required" : "completed", actions: partial ? 0 : 1 });
    expect(perform).toHaveBeenCalledTimes(1);
    await expect(kit.control.perform({ effectRef: proposal.effect.ref, nowMs: 3 })).rejects.toMatchObject({ code: "UI_ACTION_INVALID" });
  });

  it("runtime shutdown waits for an already detached target's cancellation before closing storage", async () => {
    const kit = await rig({ ask: true });
    const control = kit.runtime.surfaces;
    const target = control.attach(surface());
    const seen = await control.observe({ targetRef: target.ref, kind: "dom", nowMs: 0 });
    const proposal = await control.prepare({ observationRef: seen.ref, action: CLICK, now: kit.now, nowMs: 1 });
    const commit = kit.host.storage.commitBatch.bind(kit.host.storage);
    const entered = latch();
    const resume = latch();
    let block = true;
    vi.spyOn(kit.host.storage, "commitBatch").mockImplementation(async (records) => {
      if (block) { block = false; entered.release(); await resume.wait; }
      return commit(records);
    });
    const detached = control.detach(target.ref);
    await entered.wait;
    let stopped = false;
    const stop = kit.runtime.shutdown().then(() => { stopped = true; });
    await Promise.resolve();
    expect(stopped).toBe(false);
    resume.release();
    await Promise.all([detached, stop]);
    const restored = await openForInspection({ app: APP, host: kit.host });
    shutdowns.push(() => restored.shutdown());
    expect((await restored.effects.readRecovery()).effects.map((effect) => ({ ref: effect.ref, state: effect.state, pending: effect.pending?.state }))).toEqual([{ ref: proposal.effect.ref, state: "cancelled", pending: "cancelled" }]);
  });

  it("runtime shutdown joins a hidden target's driver cleanup and seals new cleanup before storage closes", async () => {
    const kit = await rig();
    const control = kit.runtime.surfaces;
    const entered = latch();
    const resume = latch();
    const driver = surface({ close: async () => { entered.release(); await resume.wait; } });
    const target = control.attach(driver);
    const remaining = control.attach(surface());
    const detached = control.detach(target.ref);
    await entered.wait;
    let stopped = false;
    const stop = kit.runtime.shutdown().then(() => { stopped = true; });
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(stopped).toBe(false);
    expect(() => control.attach(surface())).toThrowError(expect.objectContaining({ code: "UI_TARGET_UNAVAILABLE" }));
    await expect(control.detach(remaining.ref)).rejects.toMatchObject({ code: "UI_TARGET_UNAVAILABLE" });
    const joined = control.detach(target.ref);
    resume.release();
    await Promise.all([detached, joined, stop]);
    expect(control.get(remaining.ref)?.open).toBe(false);
  });

  it("a failed final shutdown attempt remains joinable and cannot start new cleanup after the drain", async () => {
    const kit = await rig();
    const control = kit.runtime.surfaces;
    const entered = latch();
    const resume = latch();
    const close = vi.fn(async () => { entered.release(); await resume.wait; throw createPrologueError("UI_TARGET_UNAVAILABLE", "The original driver cleanup failed."); });
    const target = control.attach(surface({ close }));
    const detached = expect(control.detach(target.ref)).rejects.toMatchObject({ code: "UI_TARGET_UNAVAILABLE" });
    await entered.wait;
    const stopped = expect(kit.runtime.shutdown()).rejects.toMatchObject({ code: "UI_TARGET_UNAVAILABLE" });
    await new Promise<void>((resolve) => setImmediate(resolve));
    resume.release();
    await Promise.all([detached, stopped]);
    shutdowns.splice(shutdowns.indexOf(kit.cleanup), 1);
    await expect(control.detach(target.ref)).rejects.toMatchObject({ code: "UI_TARGET_UNAVAILABLE" });
    await expect(control.close(target.ref)).rejects.toMatchObject({ code: "UI_TARGET_UNAVAILABLE" });
    expect(close).toHaveBeenCalledTimes(1);
  });
});

describe("UID-02 / UID-04: real Node commit fence and recovery", () => {
  async function nodeRig(driver?: UiSurface) {
    const storageRoot = await mkdtemp(join(tmpdir(), "prologue-surface-detach-"));
    shutdowns.push(() => rm(storageRoot, { recursive: true, force: true }));
    return { ...(await rig({ host: createNodeHost({ storageRoot }), ask: true, ...(driver ? { driver } : {}) })), storageRoot };
  }

  it("checks validity after the write lane yields and leaves no Effect or Pending on real disk", async () => {
    const kit = await nodeRig();
    const commit = vi.spyOn(kit.host.storage, "commitBatch");
    let current = true;
    const proposal: EffectProposal = { kind: "local_write", subject: { what: "surface", surface: "browser", scope: "https://example.com", action: "pointer" }, summary: "Click orders", inputFingerprint: "revoked-before-host" };
    await expect(effectOwner(kit.runtime).prepare(proposal, kit.now, undefined, () => {
      if (!current) throw createPrologueError("UI_TARGET_UNAVAILABLE", "The original target ended.");
      queueMicrotask(() => { current = false; });
    })).rejects.toMatchObject({ code: "UI_TARGET_UNAVAILABLE" });
    expect(commit).not.toHaveBeenCalled();
    expect((await kit.runtime.effects.readRecovery()).effects).toEqual([]);
    const restored = await openForInspection({ app: APP, host: createNodeHost({ storageRoot: kit.storageRoot }) });
    shutdowns.push(() => restored.shutdown());
    expect((await restored.effects.readRecovery()).effects).toEqual([]);
    expect(await restored.restorePendings()).toEqual([]);
  });

  it("keeps three-argument prepare's original Host error and opts into uncertain classification only with a guard", async () => {
    const kit = await rig();
    const failure = new Error("Host connection lost.");
    vi.spyOn(kit.host.storage, "commitBatch").mockRejectedValue(failure);
    const proposal: EffectProposal = { kind: "local_write", subject: { what: "surface", surface: "browser", scope: "https://example.com", action: "pointer" }, summary: "Click orders", inputFingerprint: "three-argument-prepare" };
    await expect(effectOwner(kit.runtime).prepare(proposal, kit.now)).rejects.toBe(failure);
    await expect(effectOwner(kit.runtime).prepare({ ...proposal, inputFingerprint: "guarded-prepare" }, kit.now, undefined, () => undefined)).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
    expect(kit.runtime.effects.find(proposal.inputFingerprint)).toBeUndefined();
    expect(kit.runtime.effects.find("guarded-prepare")).toBeUndefined();
  });

  it.each(["detach", "revoke"] as const)("refuses a Surface prepare queued behind an unrelated original write after %s without adding its records", async end => {
    let current = true;
    const kit = await nodeRig(surface({ assertCurrent() { if (!current) throw createPrologueError("UI_TARGET_UNAVAILABLE", "Original authority revoked."); } }));
    const seen = await kit.observe();
    const commit = kit.host.storage.commitBatch.bind(kit.host.storage);
    const entered = latch();
    const resume = latch();
    const commits = vi.spyOn(kit.host.storage, "commitBatch").mockImplementation(async (records) => {
      entered.release();
      await resume.wait;
      return commit(records);
    });
    const original = effectOwner(kit.runtime).prepare({ kind: "local_write", subject: { what: "surface", surface: "browser", scope: "https://example.com", action: "pointer" }, summary: "An independent accepted request", inputFingerprint: "original-unrelated-request" }, kit.now);
    await entered.wait;
    const queued = latch();
    const prepare = effectOwner(kit.runtime).prepare.bind(kit.runtime.effects);
    vi.spyOn(effectOwner(kit.runtime), "prepare").mockImplementation((...args) => { const work = prepare(...args); queued.release(); return work; });
    const preparing = kit.control.prepare({ observationRef: seen.ref, action: CLICK, now: kit.now, nowMs: 1 });
    const refused = expect(preparing).rejects.toMatchObject({ code: "UI_TARGET_UNAVAILABLE" });
    await queued.wait;
    const detached = end === "detach" ? kit.control.detach(kit.target.ref) : Promise.resolve();
    if (end === "revoke") current = false;
    resume.release();
    await Promise.all([original, refused, detached]);
    expect(commits).toHaveBeenCalledTimes(1);
    expect((await kit.runtime.effects.readRecovery()).effects.map((effect) => effect.proposal.inputFingerprint)).toEqual(["original-unrelated-request"]);
    const restored = await openForInspection({ app: APP, host: createNodeHost({ storageRoot: kit.storageRoot }) });
    shutdowns.push(() => restored.shutdown());
    expect((await restored.effects.readRecovery()).effects.map(effect => effect.proposal.inputFingerprint)).toEqual(["original-unrelated-request"]);
    expect(await restored.restorePendings()).toHaveLength(1);
  });

  it.each(["browser", "desktop"] as const)("rechecks original %s authority at the Node commit without a driver call or detach", async kind => {
    let current = true, preparing = false;
    const kit = await nodeRig(surface({ kind, scope: async () => kind === "browser" ? "https://example.com" : "com.example.Notes",
      assertCurrent() {
        if (!current) throw createPrologueError("UI_TARGET_UNAVAILABLE", "Original authority revoked.");
        if (preparing) queueMicrotask(() => { current = false; });
      },
    }));
    const seen = await kit.observe();
    const prepare = effectOwner(kit.runtime).prepare.bind(kit.runtime.effects);
    vi.spyOn(effectOwner(kit.runtime), "prepare").mockImplementation((...args) => { preparing = true; return prepare(...args); });
    const commit = vi.spyOn(kit.host.storage, "commitBatch");
    await expect(kit.control.prepare({ observationRef: seen.ref, action: CLICK, now: kit.now, nowMs: 1 })).rejects.toMatchObject({ code: "UI_TARGET_UNAVAILABLE" });
    expect(kit.control.get(kit.target.ref)?.open).toBe(true);
    expect(commit).not.toHaveBeenCalled();
    expect((await kit.runtime.effects.readRecovery()).effects).toEqual([]);
    const restored = await openForInspection({ app: APP, host: createNodeHost({ storageRoot: kit.storageRoot }) });
    shutdowns.push(() => restored.shutdown());
    expect((await restored.effects.readRecovery()).effects).toEqual([]);
    expect(await restored.restorePendings()).toEqual([]);
  });

  it("refuses a thenable Surface authority without publishing an observation or effect", async () => {
    const kit = await nodeRig(surface({ assertCurrent: async () => undefined }));
    const stage = vi.spyOn(resourceOwner(kit.runtime), "stage");
    await expect(kit.observe()).rejects.toMatchObject({ code: "UI_TARGET_UNAVAILABLE" });
    expect(stage).not.toHaveBeenCalled();
    expect((await kit.runtime.effects.readRecovery()).effects).toEqual([]);
  });

  it("refuses an async guard even for an existing fingerprint and preserves real accepted/cancelled records after restart", async () => {
    const kit = await nodeRig();
    const proposal = await kit.prepare();
    await expect(effectOwner(kit.runtime).prepare(proposal.effect.proposal, kit.now, undefined, async () => undefined)).rejects.toMatchObject({ code: "EFFECT_NOT_AUTHORIZED" });
    await kit.control.detach(kit.target.ref);
    const recovered = await openForInspection({ app: APP, host: createNodeHost({ storageRoot: kit.storageRoot }) });
    shutdowns.push(() => recovered.shutdown());
    expect((await recovered.effects.readRecovery()).effects.map((effect) => ({ ref: effect.ref, state: effect.state, pending: effect.pending?.state }))).toEqual([{ ref: proposal.effect.ref, state: "cancelled", pending: "cancelled" }]);
    expect(await recovered.restorePendings()).toEqual([]);
  });

  it.each(["prepare", "cancel"] as const)("does not turn a real write-then-lost-response during %s into cleanup success", async (phase) => {
    const kit = await nodeRig();
    const proposal = phase === "cancel" ? await kit.prepare() : undefined;
    const commit = kit.host.storage.commitBatch.bind(kit.host.storage);
    const entered = latch();
    const resume = latch();
    let loseResponse = true;
    vi.spyOn(kit.host.storage, "commitBatch").mockImplementation(async (records) => {
      const stored = await commit(records);
      if (loseResponse && records.some(row => row.kind.endsWith("~effects"))) {
        loseResponse = false;
        entered.release();
        await resume.wait;
        throw createPrologueError("STORAGE_RECONCILE_REQUIRED", "The accepted commit response was lost.");
      }
      return stored;
    });
    const preparing = phase === "prepare" ? expect(kit.prepare()).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" }) : undefined;
    const detaching = phase === "cancel" ? expect(kit.control.detach(kit.target.ref)).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" }) : undefined;
    await entered.wait;
    const firstDetach = detaching ?? expect(kit.control.detach(kit.target.ref)).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
    resume.release();
    await Promise.all([preparing, firstDetach]);
    expect(kit.control.get(kit.target.ref)).toBeUndefined();
    await expect(kit.control.detach(kit.target.ref)).rejects.toMatchObject({ code: phase === "prepare" ? "STORAGE_RECONCILE_REQUIRED" : "STORAGE_CONFLICT" });
    const restored = await openForInspection({ app: APP, host: createNodeHost({ storageRoot: kit.storageRoot }) });
    shutdowns.push(() => restored.shutdown());
    const records = (await restored.effects.readRecovery()).effects;
    expect(records).toHaveLength(1);
    expect(records[0]?.state).toBe(phase === "prepare" ? "awaiting-approval" : "cancelled");
    if (phase === "cancel") expect(records[0]?.ref).toEqual(proposal!.effect.ref);
    else {
      // Only the original Runtime recovery path can reconcile an accepted prepare;
      // no target/closure is restored, and its exact original record is cancellable.
      expect(restored.surfaces.list()).toEqual([]);
      await restored.effects.cancel(records[0]!.ref);
      expect(restored.effects.get(records[0]!.ref)?.state).toBe("cancelled");
    }
  });

  it("an unknown accepted prepare blocks queued and later retries of the same original observation without another disk write", async () => {
    const kit = await nodeRig();
    const seen = await kit.observe();
    const commit = kit.host.storage.commitBatch.bind(kit.host.storage);
    const entered = latch();
    const resume = latch();
    const commits = vi.spyOn(kit.host.storage, "commitBatch").mockImplementation(async (records) => {
      await commit(records);
      entered.release();
      await resume.wait;
      throw createPrologueError("STORAGE_RECONCILE_REQUIRED", "The accepted commit response was lost.");
    });
    const request = { observationRef: seen.ref, action: CLICK, now: kit.now, nowMs: 1 };
    const first = expect(kit.control.prepare(request)).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
    await entered.wait;
    const queued = expect(kit.control.prepare(request)).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
    resume.release();
    await Promise.all([first, queued]);
    await expect(kit.control.prepare(request)).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
    expect(commits).toHaveBeenCalledTimes(1);
    await expect(kit.control.detach(kit.target.ref)).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
    const restored = await openForInspection({ app: APP, host: createNodeHost({ storageRoot: kit.storageRoot }) });
    shutdowns.push(() => restored.shutdown());
    expect((await restored.effects.readRecovery()).effects).toHaveLength(1);
  });
});

describe("UID-02: the original system tool fences its own resource publication and delivery", () => {
  async function toolsRig(kind: "browser" | "desktop" = "browser") {
    const storageRoot = await mkdtemp(join(tmpdir(), "prologue-surface-text-"));
    shutdowns.push(() => rm(storageRoot, { recursive: true, force: true }));
    // 存储放在根里的一个子目录：Host 自己的存储经工作区进不去，根本身照常授权。
    const host = createNodeHost({ storageRoot: join(storageRoot, "store") });
    const runtime = await openForInspection({ app: APP, host, preset: "local-agent", posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", match: { what: "surface" } }],
    });
    shutdowns.push(() => runtime.shutdown());
    let current = true;
    const driver = surface({ kind, scope: async () => kind === "browser" ? "https://example.com" : "com.example.Notes",
      assertCurrent() { if (!current) throw createPrologueError("UI_TARGET_UNAVAILABLE", "Original authority revoked."); } });
    const target = runtime.surfaces.attach(driver);
    const grant = await runtime.workspace.authorize({ path: storageRoot });
    const runner = runtime.createSystemToolRunner(grant.ref);
    const tool = (name: string) => {
      const registration = runtime.systemTools.find(entry => entry.name === name)?.registration;
      if (!registration) throw new Error(`Missing real system tool ${name}`);
      return registration;
    };
    return { host, runtime, target, driver, runner, tool, revoke: () => { current = false; } };
  }

  it.each(["surface-observe", "surface-act"] as const)("refuses a thenable public %s guard before staging or reading body", async name => {
    const kit = await toolsRig();
    const seen = await kit.runtime.surfaces.observe({ targetRef: kit.target.ref, kind: "dom", nowMs: (await kit.runtime.readClock()).wallTimeMs });
    const stageText = vi.fn(async () => ({ kind: "resource" as const, id: "not-published", revision: 1 }));
    const readText = vi.fn(async () => ({ text: "not-delivered", truncated: false }));
    for (const rejects of [false, true]) {
      const runner = createSystemToolRunner({ workspace: kit.runtime.workspace, pendings: effectOwner(kit.runtime).pendings,
        ignore: createIgnoreRules(), now: () => kit.runtime.readClock(),
        surfaces: { control: kit.runtime.surfaces, stageText, readText, guard: () => async () => { if (rejects) throw new Error("Async authority rejected."); } },
      });
      await expect(runner({ registration: kit.tool(name), args: name === "surface-observe"
        ? { target: kit.target.ref.id, kind: "dom" } : { observation: seen.ref.id, do: "text", text: "private input" } }))
        .rejects.toMatchObject({ code: "UI_TARGET_UNAVAILABLE" });
    }
    expect(stageText).not.toHaveBeenCalled(); expect(readText).not.toHaveBeenCalled();
    expect((await kit.runtime.effects.readRecovery()).effects).toEqual([]);
  });

  it("does not capture or publish another app after the original observe tool waits for its clock", async () => {
    const kit = await toolsRig("desktop"), now = await kit.runtime.readClock();
    const seen = await kit.runtime.surfaces.observe({ targetRef: kit.target.ref, kind: "window-metadata", nowMs: now.wallTimeMs });
    const proposal = await kit.runtime.surfaces.prepare({ observationRef: seen.ref, action: { what: "app", app: "com.example.Next" }, now, nowMs: now.wallTimeMs });
    const entered = latch(), resume = latch(), clock = kit.host.readClock.bind(kit.host);
    vi.spyOn(kit.host, "readClock").mockImplementationOnce(async () => { entered.release(); await resume.wait; return clock(); });
    const capture = vi.spyOn(kit.driver, "observe"), stage = vi.spyOn(resourceOwner(kit.runtime), "stage");
    const refused = expect(kit.runner({ registration: kit.tool("surface-observe"), args: { target: kit.target.ref.id, kind: "window-metadata" } }))
      .rejects.toMatchObject({ code: "UI_OBSERVATION_STALE" });
    await entered.wait;
    expect((await kit.runtime.surfaces.perform({ effectRef: proposal.effect.ref, nowMs: now.wallTimeMs })).actions).toBe(1);
    resume.release(); await refused;
    expect(capture).not.toHaveBeenCalled(); expect(stage).not.toHaveBeenCalled();
  });

  it("does not publish the typed resource when original authority is lost during the tool clock wait", async () => {
    const kit = await toolsRig();
    const seen = await kit.runtime.surfaces.observe({ targetRef: kit.target.ref, kind: "dom", nowMs: (await kit.runtime.readClock()).wallTimeMs });
    const entered = latch(), resume = latch(), clock = kit.host.readClock.bind(kit.host);
    vi.spyOn(kit.host, "readClock").mockImplementationOnce(async () => { entered.release(); await resume.wait; return clock(); });
    const stage = vi.spyOn(resourceOwner(kit.runtime), "stage"), commit = vi.spyOn(kit.host.storage, "commitBatch");
    const refused = expect(kit.runner({ registration: kit.tool("surface-act"), args: { observation: seen.ref.id, do: "text", text: "original private input" } }))
      .rejects.toMatchObject({ code: "UI_TARGET_UNAVAILABLE" });
    await entered.wait; kit.revoke(); resume.release(); await refused;
    expect(stage).not.toHaveBeenCalled();
    expect(commit).not.toHaveBeenCalled();
    expect((await kit.runtime.effects.readRecovery()).effects).toEqual([]);
    expect(await kit.runtime.restorePendings()).toEqual([]);
  });

  it("does not deliver observed body after original authority is lost during the resource read", async () => {
    const kit = await toolsRig();
    const entered = latch(), resume = latch(), read = resourceOwner(kit.runtime).readChunk.bind(resourceOwner(kit.runtime));
    vi.spyOn(resourceOwner(kit.runtime), "readChunk").mockImplementationOnce(async (...args) => { entered.release(); await resume.wait; return read(...args); });
    const refused = expect(kit.runner({ registration: kit.tool("surface-observe"), args: { target: kit.target.ref.id, kind: "dom" } }))
      .rejects.toMatchObject({ code: "UI_TARGET_UNAVAILABLE" });
    await entered.wait; kit.revoke(); resume.release(); await refused;
    expect((await kit.runtime.effects.readRecovery()).effects).toEqual([]);
  });
});
