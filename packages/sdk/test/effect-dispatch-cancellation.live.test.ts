import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import { createRuntime, type Effect, type PrologueError } from "../src/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const ALLOW = [{ source: "user" as const, effect: "allow" as const, match: { what: "path" as const, under: [] } }];
const ASK = [{ source: "user" as const, effect: "ask" as const, match: { what: "path" as const, under: [] } }];

const temps: string[] = [];

afterEach(() => {
  for (const dir of temps.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  temps.push(dir);
  return dir;
}

function latch() {
  let notifyEntered!: () => void;
  let notifyRelease!: () => void;
  const entered = new Promise<void>((resolve) => {
    notifyEntered = resolve;
  });
  const hold = new Promise<void>((resolve) => {
    notifyRelease = resolve;
  });
  return {
    entered,
    hold,
    arrive: () => notifyEntered(),
    release: () => notifyRelease(),
  };
}

async function failure(run: () => Promise<unknown>): Promise<PrologueError> {
  try {
    await run();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("Expected this to fail.");
}

function caught(error: unknown): PrologueError {
  return error as PrologueError;
}

async function ready(host: ReturnType<typeof createNodeHost>, rules: typeof ALLOW | typeof ASK = ALLOW) {
  const runtime = await createRuntime({
    app: APP,
    host,
    preset: "local-agent",
    posture: { sandbox: "workspace-write" },
    rules,
  });
  return { runtime, now: await runtime.readClock() };
}

function writeTarget(path: string, text: string, runs: { count: number }) {
  return async () => {
    runs.count += 1;
    writeFileSync(path, text);
  };
}

describe("应用提交和确认", () => {
  const ask = { kind: "local_write" as const, subject: { what: "path" as const, segments: ["report"] },
    summary: "Save report", inputFingerprint: "app-operation" };

  it("按原始意图等人，不接收伪造归属、不同版本或改变了内容的旧键", async () => {
    const home = tempDir("app-decision-");
    const { runtime } = await ready(createNodeHost({ storageRoot: home }), ASK);
    const ops = runtime.effects;
    try {
      const other = { ...ask, origin: { session: "made-up" } };
      await expect(ops.submit(other)).rejects.toMatchObject({ code: "EFFECT_NOT_AUTHORIZED" });
      expect(ops.find(ask.inputFingerprint)).toBeUndefined();
      const original = structuredClone(ask);
      const pending = ops.submit(original);
      original.subject.segments[0] = "another";
      const one = await pending;
      expect(one.proposal.subject).toEqual(ask.subject);
      expect((await ops.submit(ask)).ref).toEqual(one.ref);
      const key = one.pending!.ref;
      await expect(ops.submit({ ...ask, summary: "Other" })).rejects.toMatchObject({ code: "EFFECT_NOT_AUTHORIZED" });
      await expect(ops.submit({ ...ask, approvalTtlMs: 1 })).rejects.toMatchObject({ code: "EFFECT_NOT_AUTHORIZED" });
      const decision = { kind: "effect-approval", answer: "allow" } as const;
      await expect(ops.answer({ ...key, revision: 2 }, decision)).rejects.toMatchObject({ code: "PENDING_KIND_MISMATCH" });
      await expect(ops.answer(key, decision, { assertBeforeAnswer: () => { throw new Error("Changed"); } })).rejects.toThrow("Changed");
      expect((await ops.pendings.read(key))?.state).toBe("open");
      const waiting = ops.waitForDecision(one.ref);
      await ops.answer(key, decision);
      expect((await waiting).state).toBe("authorized");
      const target = join(home, "report");
      const runs = { count: 0 }, request = { run: writeTarget(target, "yes", runs), recheck: () => true };
      await expect(ops.dispatch({ ...one.ref, revision: 2 }, request)).rejects.toMatchObject({ code: "EFFECT_NOT_AUTHORIZED" });
      expect(runs.count).toBe(0);
      await ops.dispatch(one.ref, request);
      expect(readFileSync(target, "utf8")).toBe("yes");
      expect(runs.count).toBe(1);
    } finally { await runtime.shutdown(); }
    await expect(ops.submit({ ...ask, inputFingerprint: "late" })).rejects.toMatchObject({ code: "RUNTIME_NOT_READY" });
    const restarted = await ready(createNodeHost({ storageRoot: home }), ASK);
    try {
      const prior = await restarted.runtime.effects.submit(ask);
      expect(prior.state).toBe("completed");
      await expect(restarted.runtime.effects.dispatch(prior.ref, { recheck: () => true, run: async () => { throw new Error("unexpected repeat"); } }))
        .rejects.toMatchObject({ code: "EFFECT_ALREADY_DISPATCHED" });
      expect(restarted.runtime.effects.find("late")).toBeUndefined();
    } finally { await restarted.runtime.shutdown(); }
  });

  it("同一目录两个应用分别派出同键操作，重启后各自只核对自己的结果", async () => {
    const home = tempDir("app-sharing-");
    const start = (appId: string) => createRuntime({
      app: { ...APP, appId }, host: createNodeHost({ storageRoot: home }), preset: "local-agent",
      posture: { sandbox: "workspace-write" }, rules: ALLOW,
    });
    const runs = { count: 0 };
    let a = await start("documents.a"), b = await start("documents.b");
    try {
      const one = await a.effects.submit(ask);
      const two = await b.effects.submit(ask);
      await a.effects.dispatch(one.ref, { recheck: () => true, run: writeTarget(join(home, "a"), "saved", runs) });
      expect(await b.effects.inspectDispatch(two.ref)).toMatchObject({ fingerprint: ask.inputFingerprint, state: "not-dispatched" });
      expect(two.ref).not.toEqual(one.ref);
      await expect(b.effects.inspectDispatch(one.ref)).rejects.toBeDefined();
      await expect(b.effects.dispatch(two.ref, { recheck: () => true, run: async () => {
        runs.count++;
        throw Object.assign(new Error("Check first"), { code: "EFFECT_RECONCILE_REQUIRED" });
      } })).rejects.toMatchObject({ code: "EFFECT_RECONCILE_REQUIRED" });
      await a.shutdown();
      await b.shutdown();
      a = await start("documents.a");
      b = await start("documents.b");
      expect((await b.effects.submit(ask)).state).toBe("reconcile-required");
      expect((await b.effects.reconcile(two.ref, { kind: "known-not-happened" })).state).toBe("failed");
      expect(await a.effects.inspectDispatch(one.ref)).toMatchObject({ fingerprint: ask.inputFingerprint, state: "dispatched", ok: true });
      expect((await a.effects.submit(ask)).state).toBe("completed");
      expect(runs.count).toBe(2);
    } finally { await a.shutdown(); await b.shutdown(); }
  });

  it("同键首次提交在两台已启动的 Runtime 间只落一笔审批", async () => {
    const home = tempDir("app-admission-");
    const start = async () => (await ready(createNodeHost({ storageRoot: home }), ASK)).runtime;
    const a = await start(), b = await start();
    try {
      const outcomes = await Promise.allSettled([a.effects.submit(ask), b.effects.submit(ask)]);
      expect(outcomes.filter(o => o.status === "fulfilled")).toHaveLength(1);
      expect(outcomes.find(o => o.status === "rejected")?.reason).toMatchObject({ code: "STORAGE_CONFLICT" });
    } finally { await a.shutdown(); await b.shutdown(); }
    const c = await start();
    try {
      expect(await c.restorePendings()).toHaveLength(1);
      expect((await c.effects.readRecovery()).effects).toHaveLength(1);
    } finally { await c.shutdown(); }
  });

  it("同键首次提交已经写入但确认丢失，排队重试和重启只认一份审批", async () => {
    const home = tempDir("app-lost-"), host = createNodeHost({ storageRoot: home });
    const { runtime } = await ready(host, ASK);
    const commit = host.storage.commitBatch.bind(host.storage);
    let writes = 0;
    host.storage.commitBatch = async requests => {
      const receipt = await commit(requests);
      if (requests.some(r => r.kind.endsWith("~effects")) && ++writes === 1) throw new Error("No response");
      return receipt;
    };
    try {
      const [a, b] = await Promise.all([runtime.effects.submit(ask), runtime.effects.submit(ask)]);
      expect(a.pending!.ref).toEqual(b.pending!.ref);
      expect(writes).toBe(1);
      expect((await runtime.restorePendings()).map(p => p.ref)).toEqual([a.pending!.ref]);
    } finally { await runtime.shutdown(); }
    const other = await ready(createNodeHost({ storageRoot: home }), ASK);
    try {
      expect(await other.runtime.restorePendings()).toHaveLength(1);
      expect((await other.runtime.effects.readRecovery()).effects).toHaveLength(1);
    } finally { await other.runtime.shutdown(); }
  });

  it("查询恢复不会把另一个 Runtime 的拒绝变成旧待批视图的写入依据", async () => {
    const home = tempDir("app-cas-");
    const start = async () => (await ready(createNodeHost({ storageRoot: home }), ASK)).runtime;
    const a = await start(), action = await a.effects.submit(ask), ref = action.pending!.ref;
    const b = await start();
    try {
      await a.effects.answer(ref, { kind: "effect-approval", answer: "deny" });
      await b.effects.readRecovery();
      await expect(b.effects.answer(ref, { kind: "effect-approval", answer: "allow" })).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
    } finally { await a.shutdown(); await b.shutdown(); }
    const c = await start();
    try { expect(c.effects.get(action.ref)?.state).toBe("denied"); } finally { await c.shutdown(); }
  });

  it("重开不能凭旧引用直接派发当前已禁止的操作", async () => {
    const home = tempDir("app-deny-");
    const { runtime } = await ready(createNodeHost({ storageRoot: home }));
    const approved = await runtime.effects.submit(ask);
    expect(approved.state).toBe("authorized");
    await runtime.shutdown();
    const after = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: home }), preset: "local-agent",
      posture: { sandbox: "workspace-write" }, rules: [{ ...ALLOW[0]!, effect: "deny" }] });
    const runs = { count: 0 };
    try {
      await expect(after.effects.dispatch(approved.ref, { recheck: () => true, run: writeTarget(join(home, "report"), "unexpected", runs) }))
        .rejects.toMatchObject({ code: "EFFECT_NOT_AUTHORIZED" });
      expect(runs.count).toBe(0);
      expect((await after.effects.inspectDispatch(approved.ref)).state).toBe("not-dispatched");
    } finally { await after.shutdown(); }
  });

  it("关机结束所有无期限等待，不取消应用未答的原审批", async () => {
    const home = tempDir("app-detach-");
    const { runtime } = await ready(createNodeHost({ storageRoot: home }), ASK);
    const action = await runtime.effects.submit(ask);
    const pending = Promise.allSettled([runtime.effects.waitForDecision(action.ref), runtime.effects.waitForDecision(action.ref)]);
    await new Promise<void>(resolve => setImmediate(resolve));
    await runtime.shutdown();
    const result = await pending;
    expect(result.map(r => r.status === "rejected" && r.reason.code)).toEqual(["RUNTIME_NOT_READY", "RUNTIME_NOT_READY"]);
    const reopened = (await ready(createNodeHost({ storageRoot: home }), ASK)).runtime;
    try {
      expect((await reopened.restorePendings()).map(p => p.ref)).toEqual([action.pending!.ref]);
      await reopened.effects.answer(action.pending!.ref, { kind: "effect-approval", answer: "allow" });
      expect(reopened.effects.get(action.ref)?.state).toBe("authorized");
    } finally { await reopened.shutdown(); }
  });

  it("同键提交保留读不出的原操作，不能覆盖既有的未知写", async () => {
    const home = tempDir("app-unreadable-"), host = createNodeHost({ storageRoot: home });
    let runtime = (await ready(host)).runtime;
    const action = await runtime.effects.submit(ask);
    await expect(runtime.effects.dispatch(action.ref, { recheck: () => true, run: async () => {
      throw Object.assign(new Error("Missing acknowledgement"), { code: "EFFECT_RECONCILE_REQUIRED" });
    } })).rejects.toMatchObject({ code: "EFFECT_RECONCILE_REQUIRED" });
    await runtime.shutdown();
    const key = { kind: APP.appId + "~effects", id: action.ref.id };
    const row = (await host.storage.get(key))!;
    const damaged = await host.storage.commit({ ...key, metadata: row.metadata, expectedVersion: row.version,
      secureBody: new TextEncoder().encode("incomplete") });
    runtime = (await ready(createNodeHost({ storageRoot: home }))).runtime;
    try {
      expect(runtime.effects.unreadableRecords()).toContainEqual(expect.objectContaining({ id: key.id, unknownOutcome: true }));
      await expect(runtime.effects.submit(ask)).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
      expect((await host.storage.get(key))?.version).toBe(damaged.version);
      await runtime.shutdown();
      runtime = (await ready(createNodeHost({ storageRoot: home }))).runtime;
      await expect(runtime.effects.resolveUnreadable(action.ref)).rejects.toMatchObject({ code: "EFFECT_RECONCILE_REQUIRED" });
      await runtime.effects.resolveUnreadable(action.ref, { kind: "known-not-happened", why: "Checked the report location" });
      expect(runtime.effects.unreadableRecords()).toEqual([]);
    } finally { await runtime.shutdown(); }
  });

  it("旧地址的在途写不能因为新地址为空被收成未发生", async () => {
    const home = tempDir("old-address-"), host = createNodeHost({ storageRoot: home });
    let runtime = (await ready(host)).runtime;
    const action = await runtime.effects.submit(ask);
    await runtime.shutdown();
    const key = { kind: APP.appId + "~effects", id: action.ref.id };
    const row = (await host.storage.get(key))!;
    const secureBody = await host.storage.readSecure(key);
    // Format 1 persisted the operation before sending and used the bare key at the Host.
    await host.storage.remove({ ...key, expectedVersion: row.version });
    const old = { kind: key.kind, id: "previous-owner-operation" };
    await host.storage.commit({ ...old, expectedVersion: 0,
      metadata: { ...row.metadata, format: 1, dispatches: 1, state: "dispatching" }, secureBody });
    await host.openDispatch({ fingerprint: ask.inputFingerprint, policyReceipt: old.id, ttlMs: 60_000 });
    runtime = (await ready(createNodeHost({ storageRoot: home }))).runtime;
    try {
      expect(runtime.effects.unreadableRecords()).toContainEqual(expect.objectContaining({ id: old.id, unknownOutcome: true }));
      await expect(runtime.effects.submit(ask)).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
      expect((await host.inspectDispatch({ fingerprint: ask.inputFingerprint })).state).toBe("unknown");
      expect((await host.storage.get(old))?.metadata.state).toBe("dispatching");
    } finally { await runtime.shutdown(); }
  });

  it("只核销已写入但未收到确认的结果，重启和人工确认均不重派", async () => {
    const home = tempDir("app-ack-"), target = join(home, "report"), runs = { count: 0 };
    const start = async () => (await ready(createNodeHost({ storageRoot: home }))).runtime;
    let runtime = await start();
    try {
      const request = { recheck: () => true, run: async () => {
        await writeTarget(target, "final", runs)();
        throw Object.assign(new Error("No final confirmation"), { code: "EFFECT_RECONCILE_REQUIRED" });
      } };
      const one = await runtime.effects.submit(ask);
      await expect(runtime.effects.dispatch(one.ref, request)).rejects.toMatchObject({ code: "EFFECT_RECONCILE_REQUIRED" });
      await runtime.shutdown();
      runtime = await start();
      const { effects } = runtime;
      expect((await effects.submit(ask)).state).toBe("reconcile-required");
      expect((await effects.inspectDispatch(one.ref)).state).toBe("unknown");
      expect(readFileSync(target, "utf8")).toBe("final");
      expect((await effects.reconcile(one.ref, { kind: "person-confirmed-happened", why: "Checked the saved file" })).state).toBe("completed");
      expect((await effects.submit(ask)).state).toBe("completed");
      expect(runs.count).toBe(1);
    } finally { await runtime.shutdown(); }
  });
});

describe("派出等待与取消：真实 Node 文件", () => {
  it.each(["tool", "close", "patch", "rewind"])("refuses a first %s write if stopped while opening the Host permit", async kind => {
    const temp = tempDir("cancel-while-opening-"), project = join(temp, "project");
    const target = join(project, "draft.txt");
    mkdirSync(project);
    writeFileSync(target, "original");
    const actual = createNodeHost({ storageRoot: join(temp, "store") });
    const gate = latch();
    let armed = false, calls = 0, leases = 0;
    const closed: boolean[] = [];
    const runtime = await createRuntime({
      app: APP, preset: "local-agent", posture: { sandbox: "workspace-write" },
      rules: [...ALLOW, { source: "user", effect: "allow", match: { what: "tool" } }],
      host: {
        ...actual,
        openDispatch: async input => {
          if (armed) { gate.arrive(); await gate.hold; }
          return actual.openDispatch(input);
        },
        closeDispatch: async input => {
          if (armed) closed.push(input.ok);
          return actual.closeDispatch(input);
        },
        releaseLease: async id => { if (armed) leases++; return actual.releaseLease(id); },
        applyPatch: async input => { if (armed) calls++; return actual.applyPatch(input); },
        rewindToCheckpoint: async input => { if (armed) calls++; return actual.rewindToCheckpoint(input); },
      },
    });
    try {
      const session = await runtime.sessions.create();
      const root = await runtime.workspace.authorize({ path: project });
      const mutator = runtime.createMutator({ rootRef: root.ref, sessionId: session.ref.id, mode: "build" });
      const plan = await mutator.preparePatch({ path: "draft.txt", nextText: "edited" });
      const checkpoint = kind === "rewind" ? (await mutator.applyPatch(plan, await runtime.readClock())).checkpointId : undefined;
      runtime.tools.register({ name: "save", description: "write a note", effectKind: "local_write", parameters: { type: "object" }, timeoutMs: 1000 });
      const invoker = runtime.createToolInvoker();
      const controller = new AbortController(), now = await runtime.readClock();
      armed = true;
      const work = kind === "patch" ? mutator.applyPatch(plan, now)
        : checkpoint !== undefined ? mutator.rewind(checkpoint, now)
        : invoker.invoke({
          request: { name: "save", args: {} }, signal: controller.signal, now, recheck: () => true,
          run: async () => { calls++; writeFileSync(target, "tool"); return "saved"; },
        });
      await gate.entered;
      if (kind === "tool") controller.abort();
      else if (kind === "close") invoker.close();
      else await mutator.abortForeground();
      gate.release();
      const result = await Promise.allSettled([work]);
      expect(calls).toBe(0);
      expect(readFileSync(target, "utf8")).toBe(kind === "rewind" ? "edited" : "original");
      expect(result[0]).toMatchObject({ status: "rejected", reason: { code: kind === "close" ? "TOOL_OBSERVATION_LATE" : "CANCELLED" } });
      expect(closed).toEqual([false]);
      if (kind === "patch") expect(leases).toBe(1);
      expect(runtime.effects.openEffects()).toHaveLength(0);
    } finally {
      gate.release();
      await runtime.shutdown();
    }
  });

  it("Host 登记在途时，cancelled 不得随后把磁盘恢复成取消前的内容", async () => {
    const temp = tempDir("effect-rewind-dispatch-cancel-");
    const project = join(temp, "project");
    mkdirSync(project);
    writeFileSync(join(project, "draft.txt"), "Original\n");
    const actual = createNodeHost({ storageRoot: join(temp, "store") });
    let gate = false;
    const entry = latch();
    let writes = 0;
    let effect: Effect | undefined;
    const host = {
      ...actual,
      openDispatch: async (input: Parameters<typeof actual.openDispatch>[0]) => {
        if (gate) {
          entry.arrive();
          await entry.hold;
        }
        return actual.openDispatch(input);
      },
      rewindToCheckpoint: async (input: Parameters<typeof actual.rewindToCheckpoint>[0]) => {
        writes += 1;
        return actual.rewindToCheckpoint(input);
      },
    };
    const runtime = await createRuntime({
      app: { appId: "notes.dispatch.cancel.public", appVersion: "0.1.0" },
      host,
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
      rules: ASK,
    });
    let work: Promise<unknown> | undefined;
    try {
      const session = await runtime.sessions.create();
      const root = (await runtime.workspace.authorize({ path: project })).ref;
      const mutator = runtime.createMutator({ rootRef: root, sessionId: session.ref.id, mode: "build" });
      const approve = async (waiting: Effect) => {
        await runtime.effects.answer(waiting.pending!.ref, { kind: "effect-approval", answer: "allow" });
        let foreignRuns = 0;
        await expect(runtime.effects.dispatch(waiting.ref, { recheck: () => true, run: async () => { foreignRuns++; } }))
          .rejects.toMatchObject({ code: "EFFECT_NOT_AUTHORIZED" });
        expect(foreignRuns).toBe(0);
        return runtime.effects.get(waiting.ref)!;
      };
      const plan = await mutator.preparePatch({ path: "draft.txt", nextText: "Edited\n" });
      const checkpointId = (await mutator.applyPatch(plan, await runtime.readClock(), { awaitApproval: approve }))
        .checkpointId;
      gate = true;
      work = mutator.rewind(
        checkpointId,
        await runtime.readClock(),
        undefined,
        {
          awaitApproval: async (waiting) => {
            effect = waiting;
            return approve(waiting);
          },
        },
        "cancel-at-dispatch-boundary",
      );
      await entry.entered;
      expect(writes).toBe(0);
      let cancellation: Effect | PrologueError;
      try {
        cancellation = await runtime.effects.cancel(effect!.ref);
      } catch (error) {
        cancellation = caught(error);
      }
      entry.release();
      const result = await Promise.allSettled([work]);
      if ("state" in cancellation && cancellation.state === "cancelled") {
        expect(readFileSync(join(project, "draft.txt"), "utf8")).toBe("Edited\n");
        expect(writes).toBe(0);
        expect(result[0]?.status).toBe("rejected");
        expect(runtime.effects.get(effect!.ref)?.state).toBe("cancelled");
      } else {
        expect(cancellation).toMatchObject({ code: "EFFECT_ALREADY_DISPATCHED" });
        expect(result[0]?.status).toBe("fulfilled");
        expect(writes).toBe(1);
        expect(readFileSync(join(project, "draft.txt"), "utf8")).toBe("Original\n");
      }
    } finally {
      entry.release();
      await work?.catch(() => undefined);
      await runtime.shutdown();
    }
  });

  it("复核等待期间取消：零登记、零写入，状态仍是 cancelled", async () => {
    const temp = tempDir("effect-recheck-cancel-");
    const target = join(temp, "draft.txt");
    writeFileSync(target, "keep\n");
    const actual = createNodeHost({ storageRoot: join(temp, "store") });
    let opens = 0;
    const host = {
      ...actual,
      openDispatch: async (input: Parameters<typeof actual.openDispatch>[0]) => {
        opens += 1;
        return actual.openDispatch(input);
      },
    };
    const { runtime, now } = await ready(host);
    const gate = latch();
    const runs = { count: 0 };
    const effect = await runtime.effects.submit({
        kind: "local_write",
        subject: { what: "path", segments: ["draft.txt"] },
        summary: "write draft",
        inputFingerprint: "fp-live-recheck-cancel",
      });
    const work = runtime.effects.dispatch(effect.ref, {
      recheck: async () => {
        gate.arrive();
        await gate.hold;
        return true;
      },
      run: writeTarget(target, "changed\n", runs),
    });
    await gate.entered;
    expect((await runtime.effects.cancel(effect.ref)).state).toBe("cancelled");
    gate.release();
    expect((await failure(() => work)).code).toBe("EFFECT_NOT_AUTHORIZED");
    expect(opens).toBe(0);
    expect(runs.count).toBe(0);
    expect(readFileSync(target, "utf8")).toBe("keep\n");
    expect(runtime.effects.get(effect.ref)?.state).toBe("cancelled");
    await runtime.shutdown();
  });

  it("两次同 Effect 派出交错：只有一次 Host 登记和一次实际写入", async () => {
    const temp = tempDir("effect-compete-dispatch-");
    const target = join(temp, "draft.txt");
    writeFileSync(target, "start\n");
    const actual = createNodeHost({ storageRoot: join(temp, "store") });
    const gate = latch();
    let opens = 0;
    const host = {
      ...actual,
      openDispatch: async (input: Parameters<typeof actual.openDispatch>[0]) => {
        opens += 1;
        gate.arrive();
        await gate.hold;
        return actual.openDispatch(input);
      },
    };
    const { runtime, now } = await ready(host);
    const runs = { count: 0 };
    const effect = await runtime.effects.submit({
        kind: "local_write",
        subject: { what: "path", segments: ["draft.txt"] },
        summary: "write draft",
        inputFingerprint: "fp-live-compete",
      });
    const first = runtime.effects.dispatch(effect.ref, {
      recheck: () => true,
      run: writeTarget(target, "once\n", runs),
    });
    await gate.entered;
    const second = await failure(() =>
      runtime.effects.dispatch(effect.ref, {
        recheck: () => true,
        run: writeTarget(target, "twice\n", runs),
      }),
    );
    expect(second.code).toBe("EFFECT_ALREADY_DISPATCHED");
    expect(opens).toBe(1);
    expect(runs.count).toBe(0);
    expect(readFileSync(target, "utf8")).toBe("start\n");
    gate.release();
    const receipt = await first;
    expect(receipt.state).toBe("completed");
    expect(opens).toBe(1);
    expect(runs.count).toBe(1);
    expect(readFileSync(target, "utf8")).toBe("once\n");
    expect(runtime.effects.get(effect.ref)?.state).toBe("completed");
    await runtime.shutdown();
  });

  it("Host 登记失败：确定未派出则失败，未知或不可查则对账，目标都是零写", async () => {
    const temp = tempDir("effect-open-fail-");
    const knownPath = join(temp, "known.txt");
    const unknownPath = join(temp, "unknown.txt");
    const hiddenPath = join(temp, "hidden.txt");
    writeFileSync(knownPath, "known-original\n");
    writeFileSync(unknownPath, "unknown-original\n");
    writeFileSync(hiddenPath, "hidden-original\n");
    const actual = createNodeHost({ storageRoot: join(temp, "store") });
    let inspectBroken = false;
    const host = {
      ...actual,
      openDispatch: async (input: Parameters<typeof actual.openDispatch>[0]) => {
        if (input.fingerprint === APP.appId + "~fp-live-open-unknown") {
          await actual.openDispatch(input);
        }
        throw Object.assign(new Error("openDispatch failed"), { code: "STORAGE_UNAVAILABLE" });
      },
      inspectDispatch: async (input: Parameters<typeof actual.inspectDispatch>[0]) => {
        if (inspectBroken) {
          throw Object.assign(new Error("inspectDispatch failed"), { code: "STORAGE_UNAVAILABLE" });
        }
        return actual.inspectDispatch(input);
      },
    };
    const { runtime, now } = await ready(host);

    const knownRuns = { count: 0 };
    const known = await runtime.effects.submit({
        kind: "local_write",
        subject: { what: "path", segments: ["known.txt"] },
        summary: "write known",
        inputFingerprint: "fp-live-open-none",
      });
    const knownError = await failure(() =>
      runtime.effects.dispatch(known.ref, { recheck: () => true, run: writeTarget(knownPath, "known-written\n", knownRuns) }),
    );
    expect(knownError.code).toBe("STORAGE_UNAVAILABLE");
    expect(knownRuns.count).toBe(0);
    expect(readFileSync(knownPath, "utf8")).toBe("known-original\n");
    expect(runtime.effects.get(known.ref)?.state).toBe("failed");
    expect(runtime.effects.openEffects().some((one) => one.ref.id === known.ref.id)).toBe(false);
    expect(
      (await failure(() =>
        runtime.effects.dispatch(known.ref, { recheck: () => true, run: writeTarget(knownPath, "known-retry\n", knownRuns) }),
      )).code,
    ).toBe("EFFECT_ALREADY_DISPATCHED");
    expect(knownRuns.count).toBe(0);
    expect(readFileSync(knownPath, "utf8")).toBe("known-original\n");

    const unknownRuns = { count: 0 };
    const unknown = await runtime.effects.submit({
        kind: "local_write",
        subject: { what: "path", segments: ["unknown.txt"] },
        summary: "write unknown",
        inputFingerprint: "fp-live-open-unknown",
      });
    const unknownError = await failure(() =>
      runtime.effects.dispatch(unknown.ref, {
        recheck: () => true,
        run: writeTarget(unknownPath, "unknown-written\n", unknownRuns),
      }),
    );
    expect(unknownError.code).toBe("STORAGE_UNAVAILABLE");
    expect(unknownRuns.count).toBe(0);
    expect(readFileSync(unknownPath, "utf8")).toBe("unknown-original\n");
    expect(runtime.effects.get(unknown.ref)?.state).toBe("reconcile-required");
    expect(runtime.effects.openEffects().some((one) => one.ref.id === unknown.ref.id)).toBe(true);
    expect(
      (await runtime.effects.reconcile(unknown.ref, { kind: "host-receipt", receiptId: "not-this-effect" })).state,
    ).toBe("reconcile-required");
    expect(
      (await failure(() =>
        runtime.effects.dispatch(unknown.ref, {
          recheck: () => true,
          run: writeTarget(unknownPath, "unknown-retry\n", unknownRuns),
        }),
      )).code,
    ).toBe("EFFECT_ALREADY_DISPATCHED");
    expect(unknownRuns.count).toBe(0);
    expect(readFileSync(unknownPath, "utf8")).toBe("unknown-original\n");

    inspectBroken = true;
    const hiddenRuns = { count: 0 };
    const hidden = await runtime.effects.submit({
        kind: "local_write",
        subject: { what: "path", segments: ["hidden.txt"] },
        summary: "write hidden",
        inputFingerprint: "fp-live-open-inspect-down",
      });
    const hiddenError = await failure(() =>
      runtime.effects.dispatch(hidden.ref, {
        recheck: () => true,
        run: writeTarget(hiddenPath, "hidden-written\n", hiddenRuns),
      }),
    );
    expect(hiddenError.code).toBe("STORAGE_UNAVAILABLE");
    expect(hiddenRuns.count).toBe(0);
    expect(readFileSync(hiddenPath, "utf8")).toBe("hidden-original\n");
    expect(runtime.effects.get(hidden.ref)?.state).toBe("reconcile-required");
    await runtime.shutdown();
  });

  it("目标已经执行后，完成、失败、对账回执都保留，取消不能装成没发生", async () => {
    const temp = tempDir("effect-receipts-");
    const donePath = join(temp, "done.txt");
    const failPath = join(temp, "fail.txt");
    const unknownPath = join(temp, "unknown.txt");
    writeFileSync(donePath, "before-done\n");
    writeFileSync(failPath, "before-fail\n");
    writeFileSync(unknownPath, "before-unknown\n");
    const host = createNodeHost({ storageRoot: join(temp, "store") });
    const { runtime, now } = await ready(host);

    const doneRuns = { count: 0 };
    const done = await runtime.effects.submit({
        kind: "local_write",
        subject: { what: "path", segments: ["done.txt"] },
        summary: "complete write",
        inputFingerprint: "fp-live-completed",
      });
    const completed = await runtime.effects.dispatch(done.ref, {
      recheck: () => true,
      run: writeTarget(donePath, "after-done\n", doneRuns),
    });
    expect(completed.state).toBe("completed");
    expect(readFileSync(donePath, "utf8")).toBe("after-done\n");
    expect((await failure(() => runtime.effects.cancel(done.ref))).code).toBe("EFFECT_ALREADY_DISPATCHED");
    expect(runtime.effects.get(done.ref)?.state).toBe("completed");
    expect(readFileSync(donePath, "utf8")).toBe("after-done\n");

    const failRuns = { count: 0 };
    const failedEffect = await runtime.effects.submit({
        kind: "local_write",
        subject: { what: "path", segments: ["fail.txt"] },
        summary: "fail after write",
        inputFingerprint: "fp-live-failed",
      });
    const failed = await failure(() =>
      runtime.effects.dispatch(failedEffect.ref, {
        recheck: () => true,
        run: async () => {
          await writeTarget(failPath, "after-fail\n", failRuns)();
          throw Object.assign(new Error("target failed"), { code: "TOOL_FAILED" });
        },
      }),
    );
    expect(failed.code).toBe("TOOL_FAILED");
    expect(failRuns.count).toBe(1);
    expect(readFileSync(failPath, "utf8")).toBe("after-fail\n");
    expect(runtime.effects.get(failedEffect.ref)?.state).toBe("failed");
    expect((await failure(() => runtime.effects.cancel(failedEffect.ref))).code).toBe("EFFECT_ALREADY_DISPATCHED");
    expect(runtime.effects.get(failedEffect.ref)?.state).toBe("failed");
    expect(readFileSync(failPath, "utf8")).toBe("after-fail\n");

    const unknownRuns = { count: 0 };
    const unknownEffect = await runtime.effects.submit({
        kind: "local_write",
        subject: { what: "path", segments: ["unknown.txt"] },
        summary: "unknown after write",
        inputFingerprint: "fp-live-reconcile",
      });
    const unknown = await failure(() =>
      runtime.effects.dispatch(unknownEffect.ref, {
        recheck: () => true,
        run: async () => {
          await writeTarget(unknownPath, "after-unknown\n", unknownRuns)();
          throw Object.assign(new Error("maybe landed"), { code: "EFFECT_RECONCILE_REQUIRED" });
        },
      }),
    );
    expect(unknown.code).toBe("EFFECT_RECONCILE_REQUIRED");
    expect(unknownRuns.count).toBe(1);
    expect(readFileSync(unknownPath, "utf8")).toBe("after-unknown\n");
    expect(runtime.effects.get(unknownEffect.ref)?.state).toBe("reconcile-required");
    expect((await failure(() => runtime.effects.cancel(unknownEffect.ref))).code).toBe("EFFECT_ALREADY_DISPATCHED");
    expect(runtime.effects.get(unknownEffect.ref)?.state).toBe("reconcile-required");
    expect(readFileSync(unknownPath, "utf8")).toBe("after-unknown\n");
    await runtime.shutdown();
  });
});

function syncFailure(run: () => unknown): unknown {
  try {
    return run();
  } catch (error) {
    return error;
  }
}
