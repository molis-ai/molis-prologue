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

describe("派出等待与取消：真实 Node 文件", () => {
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
      app: { appId: "flyleaf.dispatch.cancel.public", appVersion: "0.1.0" },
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
        await runtime.effects.pendings.answer(
          waiting.pending!.ref,
          { kind: "effect-approval", answer: "allow" },
          await runtime.readClock(),
        );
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
    const effect = await runtime.effects.prepare(
      {
        kind: "mutate-local",
        subject: { what: "path", segments: ["draft.txt"] },
        summary: "write draft",
        inputFingerprint: "fp-live-recheck-cancel",
      },
      now,
    );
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
    const effect = await runtime.effects.prepare(
      {
        kind: "mutate-local",
        subject: { what: "path", segments: ["draft.txt"] },
        summary: "write draft",
        inputFingerprint: "fp-live-compete",
      },
      now,
    );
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
        if (input.fingerprint === "fp-live-open-unknown") {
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
    const known = await runtime.effects.prepare(
      {
        kind: "mutate-local",
        subject: { what: "path", segments: ["known.txt"] },
        summary: "write known",
        inputFingerprint: "fp-live-open-none",
      },
      now,
    );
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
    const unknown = await runtime.effects.prepare(
      {
        kind: "mutate-local",
        subject: { what: "path", segments: ["unknown.txt"] },
        summary: "write unknown",
        inputFingerprint: "fp-live-open-unknown",
      },
      now,
    );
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
    const hidden = await runtime.effects.prepare(
      {
        kind: "mutate-local",
        subject: { what: "path", segments: ["hidden.txt"] },
        summary: "write hidden",
        inputFingerprint: "fp-live-open-inspect-down",
      },
      now,
    );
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
    const done = await runtime.effects.prepare(
      {
        kind: "mutate-local",
        subject: { what: "path", segments: ["done.txt"] },
        summary: "complete write",
        inputFingerprint: "fp-live-completed",
      },
      now,
    );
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
    const failedEffect = await runtime.effects.prepare(
      {
        kind: "mutate-local",
        subject: { what: "path", segments: ["fail.txt"] },
        summary: "fail after write",
        inputFingerprint: "fp-live-failed",
      },
      now,
    );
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
    const unknownEffect = await runtime.effects.prepare(
      {
        kind: "mutate-local",
        subject: { what: "path", segments: ["unknown.txt"] },
        summary: "unknown after write",
        inputFingerprint: "fp-live-reconcile",
      },
      now,
    );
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
