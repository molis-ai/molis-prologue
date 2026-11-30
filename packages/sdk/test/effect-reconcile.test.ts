import { describe, expect, it, vi } from "vitest";
import { createRuntime, type PolicySubject, type PrologueError } from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const SUBJECT: PolicySubject = { what: "path", segments: ["src", "a.ts"] };

async function ready() {
  const host = createMemoryHost();
  const runtime = await createRuntime({
    app: APP,
    host,
    rules: [{ source: "user", effect: "allow", match: { what: "path", under: ["src"] } }],
    posture: { sandbox: "workspace-write" },
  });
  return { host, runtime, now: await runtime.readClock() };
}

function propose(fingerprint: string) {
  return {
    kind: "local_write" as const,
    subject: SUBJECT,
    summary: "write a.ts",
    inputFingerprint: fingerprint,
  };
}

/** 一次「结果未知」的失败。 */
const uncertain = () => {
  const error = new Error("the write may or may not have landed") as Error & { code: string };
  error.code = "EFFECT_RECONCILE_REQUIRED";
  return error;
};

/**
 * 结果未知的那一笔**只能凭证明收口**，而真值来源是 Host。
 *
 * JS 侧那个计数器是本进程的记忆——崩溃就没了，所以它答不出
 * 「字节到底上路没有」。
 */
describe("对账凭证明收口", () => {
  it("结果未知就进对账，不自动再做", async () => {
    const { runtime, now } = await ready();
    const effect = await runtime.effects.prepare(propose("fp-unknown"), now);
    let ran = 0;
    let failure: PrologueError | undefined;
    try {
      await runtime.effects.dispatch(effect.ref, {
        recheck: () => true,
        run: async () => {
          ran += 1;
          throw uncertain();
        },
      });
    } catch (caught) {
      failure = caught as PrologueError;
    }
    expect(failure?.code).toBe("EFFECT_RECONCILE_REQUIRED");
    expect(runtime.effects.get(effect.ref)?.state).toBe("reconcile-required");
    // **只跑过一次。** 未知不等于可以再来一次。
    expect(ran).toBe(1);
  });

  it("问 Host 得到 `unknown`——不是「我这边没记录所以大概没发出」", async () => {
    const { runtime, now } = await ready();
    const effect = await runtime.effects.prepare(propose("fp-ask"), now);
    await runtime.effects
      .dispatch(effect.ref, { recheck: () => true, run: async () => void (() => { throw uncertain(); })() })
      .catch(() => undefined);
    const asked = await runtime.effects.inspectDispatch(effect.ref);
    // Host 开了这一笔但没等到收口 —— 就是 `unknown`。
    expect(asked.state).toBe("unknown");
    expect(asked.ok).toBeUndefined();
  });

  it("无效证明收不了口——继续对账", async () => {
    const { runtime, now } = await ready();
    const effect = await runtime.effects.prepare(propose("fp-bogus"), now);
    await runtime.effects
      .dispatch(effect.ref, { recheck: () => true, run: async () => { throw uncertain(); } })
      .catch(() => undefined);

    const still = await runtime.effects.reconcile(effect.ref, {
      kind: "host-receipt",
      receiptId: "receipt-from-somewhere-else",
    });
    // **交了个东西过来不等于收了口。**
    expect(still.state).toBe("reconcile-required");

  });

  it("「已知没发生」不带理由也收成失败", async () => {
    const { runtime, now } = await ready();
    const effect = await runtime.effects.prepare(propose("fp-bare-not"), now);
    await runtime.effects
      .dispatch(effect.ref, { recheck: () => true, run: async () => { throw uncertain(); } })
      .catch(() => undefined);
    expect((await runtime.effects.reconcile(effect.ref, { kind: "known-not-happened" })).state).toBe("failed");
  });

  it("「已知没发生」的证明把它收成失败", async () => {
    const { runtime, now } = await ready();
    const effect = await runtime.effects.prepare(propose("fp-not"), now);
    await runtime.effects
      .dispatch(effect.ref, { recheck: () => true, run: async () => { throw uncertain(); } })
      .catch(() => undefined);

    const settled = await runtime.effects.reconcile(effect.ref, {
      kind: "known-not-happened",
      why: "the target file still holds the old bytes",
    });
    expect(settled.state).toBe("failed");
  });

  it("只有对账中的那一笔能收口", async () => {
    const { runtime, now } = await ready();
    const effect = await runtime.effects.prepare(propose("fp-fine"), now);
    await runtime.effects.dispatch(effect.ref, { recheck: () => true, run: async () => {} });
    expect(runtime.effects.get(effect.ref)?.state).toBe("completed");

    let failure: PrologueError | undefined;
    try {
      await runtime.effects.reconcile(effect.ref, { kind: "known-not-happened", why: "nope" });
    } catch (caught) {
      failure = caught as PrologueError;
    }
    // 一笔已经成了的动作不许被一份「没发生」的证明改写。
    expect(failure?.code).toBe("EFFECT_RECONCILE_REQUIRED");
  });

  it("对账结果写入失败时保留待对账项，重试后能重新打开已写入的状态", async () => {
    const { host, runtime, now } = await ready();
    const effect = await runtime.effects.prepare(propose("fp-reconcile-storage"), now);
    const run = vi.fn(async () => { throw uncertain(); });
    await expect(runtime.effects.dispatch(effect.ref, { recheck: () => true, run }))
      .rejects.toMatchObject({ code: "EFFECT_RECONCILE_REQUIRED" });
    const writing = Promise.withResolvers<void>();
    const allowFailure = Promise.withResolvers<void>();
    const commit = vi.spyOn(host.storage, "commitBatch").mockImplementationOnce(async () => {
      writing.resolve();
      await allowFailure.promise;
      throw Object.assign(new Error("effect state write failed"), { code: "STORAGE_UNAVAILABLE" });
    });
    const proof = { kind: "known-not-happened", why: "the durable target still holds the old bytes" } as const;
    try {
      const attempt = runtime.effects.reconcile(effect.ref, proof);
      const rejected = expect(attempt).rejects.toMatchObject({ code: "STORAGE_UNAVAILABLE" });
      await writing.promise;
      const duringWrite = runtime.effects.get(effect.ref)?.state;
      allowFailure.resolve();
      await rejected;
      expect(duringWrite).toBe("reconcile-required");
      expect(runtime.effects.get(effect.ref)?.state).toBe("reconcile-required");
      expect(runtime.effects.openEffects().map(item => item.ref.id)).toContain(effect.ref.id);
      expect((await runtime.effects.inspectDispatch(effect.ref)).state).toBe("not-dispatched");

      expect((await runtime.effects.reconcile(effect.ref, proof)).state).toBe("failed");
      expect(runtime.effects.openEffects().map(item => item.ref.id)).not.toContain(effect.ref.id);
      expect(run).toHaveBeenCalledTimes(1);
    } finally {
      commit.mockRestore();
      await runtime.shutdown();
    }

    const reopened = await createRuntime({ app: APP, host });
    try {
      expect(reopened.effects.get(effect.ref)?.state).toBe("failed");
    } finally {
      await reopened.shutdown();
    }
  });

  it("较早开始但迟到的对账未确认时，返回同一动作已经写入的终态", async () => {
    const { host, runtime, now } = await ready();
    const effect = await runtime.effects.prepare(propose("fp-reconcile-race"), now);
    await expect(runtime.effects.dispatch(effect.ref, { recheck: () => true, run: async () => { throw uncertain(); } }))
      .rejects.toMatchObject({ code: "EFFECT_RECONCILE_REQUIRED" });
    const sampled = Promise.withResolvers<void>();
    const allowReply = Promise.withResolvers<void>();
    const settle = host.settleDispatch.bind(host);
    const observed = vi.spyOn(host, "settleDispatch").mockImplementationOnce(async input => {
      const result = await settle(input);
      sampled.resolve();
      await allowReply.promise;
      return result;
    });
    try {
      const earlier = runtime.effects.reconcile(effect.ref, { kind: "host-receipt", receiptId: "unrelated-receipt" });
      await sampled.promise;
      const later = runtime.effects.reconcile(effect.ref, { kind: "known-not-happened", why: "the target holds the old bytes" });
      expect((await later).state).toBe("failed");
      allowReply.resolve();
      expect((await earlier).state).toBe("failed");
    } finally {
      allowReply.resolve();
      observed.mockRestore();
      await runtime.shutdown();
    }
  });

  it("栅栏的真值在 Host：同一指纹换一笔动作也过不去", async () => {
    const { runtime, now } = await ready();
    const first = await runtime.effects.prepare(propose("fp-shared"), now);
    await runtime.effects.dispatch(first.ref, { recheck: () => true, run: async () => {} });

    // 换一个 Effect，但**同一个内容指纹**——Host 那道栅栏认指纹。
    const again = await runtime.effects.prepare(propose("fp-shared"), now);
    let failure: PrologueError | undefined;
    try {
      await runtime.effects.dispatch(again.ref, { recheck: () => true, run: async () => {} });
    } catch (caught) {
      failure = caught as PrologueError;
    }
    // 同一键同内容会回原来那一笔，所以这里是「已经用掉了名额」。
    expect(failure?.code).toBe("EFFECT_ALREADY_DISPATCHED");
  });

  it("Host 登记失败时按同一 Host 的事实失败或对账，不自动再做", async () => {
    const inner = createMemoryHost();
    let inspectBroken = false;
    const host = {
      ...inner,
      openDispatch: async (input: Parameters<typeof inner.openDispatch>[0]) => {
        if (input.fingerprint === "fp-open-unknown") {
          await inner.openDispatch(input);
        }
        throw Object.assign(new Error("openDispatch failed"), { code: "STORAGE_UNAVAILABLE" });
      },
      inspectDispatch: async (input: Parameters<typeof inner.inspectDispatch>[0]) => {
        if (inspectBroken) {
          throw Object.assign(new Error("inspectDispatch failed"), { code: "STORAGE_UNAVAILABLE" });
        }
        return inner.inspectDispatch(input);
      },
    };
    const runtime = await createRuntime({
      app: APP,
      host,
      rules: [{ source: "user", effect: "allow", match: { what: "path" as const, under: ["src"] } }],
      posture: { sandbox: "workspace-write" },
    });
    const now = await runtime.readClock();

    let knownRuns = 0;
    const known = await runtime.effects.prepare(propose("fp-open-none"), now);
    let knownError: PrologueError | undefined;
    try {
      await runtime.effects.dispatch(known.ref, {
        recheck: () => true,
        run: async () => {
          knownRuns += 1;
        },
      });
    } catch (caught) {
      knownError = caught as PrologueError;
    }
    expect(knownError?.code).toBe("STORAGE_UNAVAILABLE");
    expect(knownRuns).toBe(0);
    expect(runtime.effects.get(known.ref)?.state).toBe("failed");
    expect(runtime.effects.openEffects().some((one) => one.ref.id === known.ref.id)).toBe(false);
    let knownRetry: PrologueError | undefined;
    try {
      await runtime.effects.dispatch(known.ref, { recheck: () => true, run: async () => void (knownRuns += 1) });
    } catch (caught) {
      knownRetry = caught as PrologueError;
    }
    expect(knownRetry?.code).toBe("EFFECT_ALREADY_DISPATCHED");
    expect(knownRuns).toBe(0);

    let unknownRuns = 0;
    const unknown = await runtime.effects.prepare(propose("fp-open-unknown"), now);
    let unknownError: PrologueError | undefined;
    try {
      await runtime.effects.dispatch(unknown.ref, {
        recheck: () => true,
        run: async () => {
          unknownRuns += 1;
        },
      });
    } catch (caught) {
      unknownError = caught as PrologueError;
    }
    expect(unknownError?.code).toBe("STORAGE_UNAVAILABLE");
    expect(unknownRuns).toBe(0);
    expect(runtime.effects.get(unknown.ref)?.state).toBe("reconcile-required");
    expect(runtime.effects.openEffects().some((one) => one.ref.id === unknown.ref.id)).toBe(true);
    const stillUnknown = await runtime.effects.reconcile(unknown.ref, {
      kind: "host-receipt",
      receiptId: "not-this-effect",
    });
    expect(stillUnknown.state).toBe("reconcile-required");
    let unknownRetry: PrologueError | undefined;
    try {
      await runtime.effects.dispatch(unknown.ref, { recheck: () => true, run: async () => void (unknownRuns += 1) });
    } catch (caught) {
      unknownRetry = caught as PrologueError;
    }
    expect(unknownRetry?.code).toBe("EFFECT_ALREADY_DISPATCHED");
    expect(unknownRuns).toBe(0);

    inspectBroken = true;
    let hiddenRuns = 0;
    const hidden = await runtime.effects.prepare(propose("fp-open-inspect-down"), now);
    let hiddenError: PrologueError | undefined;
    try {
      await runtime.effects.dispatch(hidden.ref, {
        recheck: () => true,
        run: async () => {
          hiddenRuns += 1;
        },
      });
    } catch (caught) {
      hiddenError = caught as PrologueError;
    }
    expect(hiddenError?.code).toBe("STORAGE_UNAVAILABLE");
    expect(hiddenRuns).toBe(0);
    expect(runtime.effects.get(hidden.ref)?.state).toBe("reconcile-required");
    await runtime.shutdown();
  });
});

describe("人确认已经发生（person-confirmed-happened）", () => {
  it("只收口不再做：收成 completed，记下人确认的来源；重启之后照样读得回，Host 栅栏也认它做完了", async () => {
    const recorded: { kind: string; detail?: string }[] = [];
    const host = createMemoryHost();
    const boot = () => createRuntime({ app: APP, host, posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", match: { what: "path", under: ["src"] } }], audit: { record: (entry) => { recorded.push(entry); } } });
    const first = await boot();
    const effect = await first.effects.prepare(propose("fp-person"), await first.readClock());
    let ran = 0;
    await first.effects.dispatch(effect.ref, { recheck: () => true, run: async () => { ran += 1; throw uncertain(); } }).catch(() => undefined);
    const settled = await first.effects.reconcile(effect.ref, { kind: "person-confirmed-happened", why: " I saw the file change " });
    expect(settled).toMatchObject({ state: "completed", confirmedBy: { by: "person", why: "I saw the file change" } });
    expect(ran).toBe(1);
    // The audit says which proof closed it.
    expect(recorded.find((one) => one.kind === "effect-reconciled")?.detail).toBe(`effect ${effect.ref.id}: person-confirmed-happened -> completed (confirmed by person)`);
    await first.shutdown();
    const second = await boot();
    expect(second.effects.get(effect.ref)).toMatchObject({ state: "completed", confirmedBy: { by: "person", why: "I saw the file change" } });
    expect((await second.effects.inspectDispatch(effect.ref)).state).toBe("dispatched");
    expect(second.effects.openEffects()).toEqual([]);
    await second.shutdown();
  });

  it("Host 那边没有这一行时照人说的收成 completed，不悄悄记成失败；另两种证明不盖人确认的章", async () => {
    const host = createMemoryHost();
    const runtime = await createRuntime({ app: APP, host, posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", match: { what: "path", under: ["src"] } }] });
    const lost = await runtime.effects.prepare(propose("fp-no-row"), await runtime.readClock());
    await runtime.effects.dispatch(lost.ref, { recheck: () => true, run: async () => { throw uncertain(); } }).catch(() => undefined);
    expect(runtime.effects.get(lost.ref)?.state).toBe("reconcile-required");
    // The Host's fence row is gone (a wiped Host store): it answers as a Host that never saw this fingerprint.
    const realSettle = host.settleDispatch.bind(host);
    host.settleDispatch = async (input) => ({ fingerprint: input.fingerprint, state: "not-dispatched", receiptId: undefined, ok: undefined });
    expect(await runtime.effects.reconcile(lost.ref, { kind: "person-confirmed-happened" })).toMatchObject({ state: "completed", confirmedBy: { by: "person" } });
    host.settleDispatch = realSettle;
    const other = await runtime.effects.prepare(propose("fp-not-happened"), await runtime.readClock());
    await runtime.effects.dispatch(other.ref, { recheck: () => true, run: async () => { throw uncertain(); } }).catch(() => undefined);
    const failed = await runtime.effects.reconcile(other.ref, { kind: "known-not-happened", why: "old bytes are still there" });
    expect(failed.state).toBe("failed");
    expect(failed.confirmedBy).toBeUndefined();
    await runtime.shutdown();
  });
});

describe("对账审计", () => {
  it("收口被拒（这一笔不在对账上）也记一笔 effect-reconciled，带码", async () => {
    const recorded: { kind: string; detail?: string; code?: string }[] = [];
    const runtime = await createRuntime({ app: APP, host: createMemoryHost(), posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", match: { what: "path", under: ["src"] } }], audit: { record: (entry) => { recorded.push(entry); } } });
    const done = await runtime.effects.prepare(propose("fp-done"), await runtime.readClock());
    await runtime.effects.dispatch(done.ref, { recheck: () => true, run: async () => undefined });
    await expect(runtime.effects.reconcile(done.ref, { kind: "person-confirmed-happened" })).rejects.toMatchObject({ code: "EFFECT_RECONCILE_REQUIRED" });
    expect(recorded.filter((one) => one.kind === "effect-reconciled")).toEqual([
      { kind: "effect-reconciled", seq: 0, detail: `effect ${done.ref.id}: person-confirmed-happened -> refused`, code: "EFFECT_RECONCILE_REQUIRED" },
    ]);
    await runtime.shutdown();
  });
});
