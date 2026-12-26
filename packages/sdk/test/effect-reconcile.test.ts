import { effectOwner, openForInspection } from "./support/storage-inspection.js";
import { describe, expect, it, vi } from "vitest";
import { type PolicySubject, type PrologueError } from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";
import { createEffectTreePause } from "../src/composition/core/effect-tree-pause.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const SUBJECT: PolicySubject = { what: "path", segments: ["src", "a.ts"] };

async function ready() {
  const host = createMemoryHost();
  const runtime = await openForInspection({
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
    const effect = await effectOwner(runtime).prepare(propose("fp-unknown"), now);
    let ran = 0;
    let failure: PrologueError | undefined;
    try {
      await effectOwner(runtime).dispatch(effect.ref, {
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
    const effect = await effectOwner(runtime).prepare(propose("fp-ask"), now);
    await effectOwner(runtime)
      .dispatch(effect.ref, { recheck: () => true, run: async () => void (() => { throw uncertain(); })() })
      .catch(() => undefined);
    const asked = await runtime.effects.inspectDispatch(effect.ref);
    // Host 开了这一笔但没等到收口 —— 就是 `unknown`。
    expect(asked.state).toBe("unknown");
    expect(asked.ok).toBeUndefined();
  });

  it("无效证明收不了口——继续对账", async () => {
    const { runtime, now } = await ready();
    const effect = await effectOwner(runtime).prepare(propose("fp-bogus"), now);
    await effectOwner(runtime)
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
    const effect = await effectOwner(runtime).prepare(propose("fp-bare-not"), now);
    await effectOwner(runtime)
      .dispatch(effect.ref, { recheck: () => true, run: async () => { throw uncertain(); } })
      .catch(() => undefined);
    expect((await runtime.effects.reconcile(effect.ref, { kind: "known-not-happened" })).state).toBe("failed");
  });

  it("「已知没发生」的证明把它收成失败", async () => {
    const { runtime, now } = await ready();
    const effect = await effectOwner(runtime).prepare(propose("fp-not"), now);
    await effectOwner(runtime)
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
    const effect = await effectOwner(runtime).prepare(propose("fp-fine"), now);
    await effectOwner(runtime).dispatch(effect.ref, { recheck: () => true, run: async () => {} });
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
    const effect = await effectOwner(runtime).prepare(propose("fp-reconcile-storage"), now);
    const run = vi.fn(async () => { throw uncertain(); });
    await expect(effectOwner(runtime).dispatch(effect.ref, { recheck: () => true, run }))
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

    const reopened = await openForInspection({ app: APP, host });
    try {
      expect(reopened.effects.get(effect.ref)?.state).toBe("failed");
    } finally {
      await reopened.shutdown();
    }
  });

  it("较早开始但迟到的对账未确认时，返回同一动作已经写入的终态", async () => {
    const { host, runtime, now } = await ready();
    const effect = await effectOwner(runtime).prepare(propose("fp-reconcile-race"), now);
    await expect(effectOwner(runtime).dispatch(effect.ref, { recheck: () => true, run: async () => { throw uncertain(); } }))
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
    const first = await effectOwner(runtime).prepare(propose("fp-shared"), now);
    await effectOwner(runtime).dispatch(first.ref, { recheck: () => true, run: async () => {} });

    // 换一个 Effect，但**同一个内容指纹**——Host 那道栅栏认指纹。
    const again = await effectOwner(runtime).prepare(propose("fp-shared"), now);
    let failure: PrologueError | undefined;
    try {
      await effectOwner(runtime).dispatch(again.ref, { recheck: () => true, run: async () => {} });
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
        if (input.fingerprint === APP.appId + "~fp-open-unknown") {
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
    const runtime = await openForInspection({
      app: APP,
      host,
      rules: [{ source: "user", effect: "allow", match: { what: "path" as const, under: ["src"] } }],
      posture: { sandbox: "workspace-write" },
    });
    const now = await runtime.readClock();

    let knownRuns = 0;
    const known = await effectOwner(runtime).prepare(propose("fp-open-none"), now);
    let knownError: PrologueError | undefined;
    try {
      await effectOwner(runtime).dispatch(known.ref, {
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
      await effectOwner(runtime).dispatch(known.ref, { recheck: () => true, run: async () => void (knownRuns += 1) });
    } catch (caught) {
      knownRetry = caught as PrologueError;
    }
    expect(knownRetry?.code).toBe("EFFECT_ALREADY_DISPATCHED");
    expect(knownRuns).toBe(0);

    let unknownRuns = 0;
    const unknown = await effectOwner(runtime).prepare(propose("fp-open-unknown"), now);
    let unknownError: PrologueError | undefined;
    try {
      await effectOwner(runtime).dispatch(unknown.ref, {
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
      await effectOwner(runtime).dispatch(unknown.ref, { recheck: () => true, run: async () => void (unknownRuns += 1) });
    } catch (caught) {
      unknownRetry = caught as PrologueError;
    }
    expect(unknownRetry?.code).toBe("EFFECT_ALREADY_DISPATCHED");
    expect(unknownRuns).toBe(0);

    inspectBroken = true;
    let hiddenRuns = 0;
    const hidden = await effectOwner(runtime).prepare(propose("fp-open-inspect-down"), now);
    let hiddenError: PrologueError | undefined;
    try {
      await effectOwner(runtime).dispatch(hidden.ref, {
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

describe("确认已经发生（person-confirmed-happened、app-confirmed-happened）", () => {
  it.each(["person", "app"] as const)("只收口不再做：收成 completed，记下是谁说的（%s）；重启之后照样读得回，Host 栅栏也认它做完了", async (by) => {
    const recorded: { kind: string; detail?: string }[] = [];
    const host = createMemoryHost();
    const boot = () => openForInspection({ app: APP, host, posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", match: { what: "path", under: ["src"] } }], audit: { record: (entry) => { recorded.push(entry); } } });
    const first = await boot();
    const effect = await effectOwner(first).prepare(propose("fp-person"), await first.readClock());
    let ran = 0;
    await effectOwner(first).dispatch(effect.ref, { recheck: () => true, run: async () => { ran += 1; throw uncertain(); } }).catch(() => undefined);
    const kind = `${by}-confirmed-happened` as const;
    const settled = await first.effects.reconcile(effect.ref, { kind, why: " I saw the file change " });
    expect(settled).toMatchObject({ state: "completed", confirmedBy: { by, why: "I saw the file change" } });
    expect(ran).toBe(1);
    // The audit says which proof closed it.
    expect(recorded.find((one) => one.kind === "effect-reconciled")?.detail).toBe(`effect ${effect.ref.id}: ${kind} -> completed (confirmed by ${by})`);
    await first.shutdown();
    const second = await boot();
    expect(second.effects.get(effect.ref)).toMatchObject({ state: "completed", confirmedBy: { by, why: "I saw the file change" } });
    expect((await second.effects.inspectDispatch(effect.ref)).state).toBe("dispatched");
    expect(second.effects.openEffects()).toEqual([]);
    await second.shutdown();
  });

  it("Host 那边没有这一行时照人说的收成 completed，不悄悄记成失败；另两种证明不盖人确认的章", async () => {
    const host = createMemoryHost();
    const runtime = await openForInspection({ app: APP, host, posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", match: { what: "path", under: ["src"] } }] });
    const lost = await effectOwner(runtime).prepare(propose("fp-no-row"), await runtime.readClock());
    await effectOwner(runtime).dispatch(lost.ref, { recheck: () => true, run: async () => { throw uncertain(); } }).catch(() => undefined);
    expect(runtime.effects.get(lost.ref)?.state).toBe("reconcile-required");
    // The Host's fence row is gone (a wiped Host store): it answers as a Host that never saw this fingerprint.
    const realSettle = host.settleDispatch.bind(host);
    host.settleDispatch = async (input) => ({ fingerprint: input.fingerprint, state: "not-dispatched", receiptId: undefined, ok: undefined });
    expect(await runtime.effects.reconcile(lost.ref, { kind: "person-confirmed-happened" })).toMatchObject({ state: "completed", confirmedBy: { by: "person" } });
    host.settleDispatch = realSettle;
    const other = await effectOwner(runtime).prepare(propose("fp-not-happened"), await runtime.readClock());
    await effectOwner(runtime).dispatch(other.ref, { recheck: () => true, run: async () => { throw uncertain(); } }).catch(() => undefined);
    const failed = await runtime.effects.reconcile(other.ref, { kind: "known-not-happened", why: "old bytes are still there" });
    expect(failed.state).toBe("failed");
    expect(failed.confirmedBy).toBeUndefined();
    await runtime.shutdown();
  });
});

describe("对账审计", () => {
  it("收口被拒（这一笔不在对账上）也记一笔 effect-reconciled，带码", async () => {
    const recorded: { kind: string; detail?: string; code?: string }[] = [];
    const runtime = await openForInspection({ app: APP, host: createMemoryHost(), posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", match: { what: "path", under: ["src"] } }], audit: { record: (entry) => { recorded.push(entry); } } });
    const done = await effectOwner(runtime).prepare(propose("fp-done"), await runtime.readClock());
    await effectOwner(runtime).dispatch(done.ref, { recheck: () => true, run: async () => undefined });
    await expect(runtime.effects.reconcile(done.ref, { kind: "person-confirmed-happened" })).rejects.toMatchObject({ code: "EFFECT_RECONCILE_REQUIRED" });
    expect(recorded.filter((one) => one.kind === "effect-reconciled")).toEqual([
      { kind: "effect-reconciled", seq: 0, detail: `effect ${done.ref.id}: person-confirmed-happened -> refused`, code: "EFFECT_RECONCILE_REQUIRED" },
    ]);
    await runtime.shutdown();
  });
});

/**
 * E-03：派出许可跟着这一下的期限走；结果已经明确时，落盘失败不伪造成「结果未知」。
 */
describe("派出租约与已知结果的落盘（E-03）", () => {
  const storageDown = () => Object.assign(new Error("effect state write failed"), { code: "STORAGE_UNAVAILABLE" });

  /** 让 Host 存储从某一刻起写不下去（`failing`），或只失败下一次（`failOnce`）。 */
  function flakyStorage(host: ReturnType<typeof createMemoryHost>) {
    const commit = host.storage.commitBatch.bind(host.storage);
    const state = { failing: false, failOnce: false };
    const spy = vi.spyOn(host.storage, "commitBatch").mockImplementation(async (input) => {
      if (state.failOnce) {
        state.failOnce = false;
        throw storageDown();
      }
      if (state.failing) throw storageDown();
      return commit(input);
    });
    return { state, restore: () => spy.mockRestore() };
  }

  it("派出许可的有效期跟着 timeoutMs 走（再加缓冲）；不给按一分钟", async () => {
    const inner = createMemoryHost();
    const asked: number[] = [];
    const host = {
      ...inner,
      openDispatch: (input: Parameters<typeof inner.openDispatch>[0]) => {
        asked.push(input.ttlMs);
        return inner.openDispatch(input);
      },
    };
    const runtime = await openForInspection({
      app: APP,
      host,
      rules: [{ source: "user", effect: "allow", match: { what: "path" as const, under: ["src"] } }],
      posture: { sandbox: "workspace-write" },
    });
    const now = await runtime.readClock();
    const slow = await effectOwner(runtime).prepare(propose("fp-lease-slow"), now);
    await effectOwner(runtime).dispatch(slow.ref, { recheck: () => true, timeoutMs: 600_000, run: async () => undefined });
    const plain = await effectOwner(runtime).prepare(propose("fp-lease-plain"), now);
    await effectOwner(runtime).dispatch(plain.ref, { recheck: () => true, run: async () => undefined });
    expect(asked[0]).toBeGreaterThan(600_000);
    expect(asked[1]).toBe(60_000);
    await runtime.shutdown();
  });

  it("做完了、落盘却两次写不下去：记成 completed、不进对账、不抛存储错，记一笔 ledger-write-failed；重启按 Host 栅栏收成 completed", async () => {
    const { host, runtime, now } = await ready();
    const effect = await effectOwner(runtime).prepare(propose("fp-done-unstored"), now);
    let ran = 0;
    const storage = flakyStorage(host);
    try {
      const receipt = await effectOwner(runtime).dispatch(effect.ref, {
        recheck: () => true,
        run: async () => {
          ran += 1;
          storage.state.failing = true;
        },
      });
      expect(receipt.state).toBe("completed");
      expect(runtime.effects.get(effect.ref)?.state).toBe("completed");
      expect(runtime.effects.openEffects().some((one) => one.ref.id === effect.ref.id)).toBe(false);
      expect(runtime.ledgerFailures.filter((one) => one.kind === "ledger-write-failed").map((one) => one.detail))
        .toEqual([expect.stringContaining(`effect ${effect.ref.id}`)]);
    } finally {
      storage.restore();
      await runtime.shutdown();
    }
    expect(ran).toBe(1);
    const reopened = await openForInspection({ app: APP, host });
    try {
      expect(reopened.effects.get(effect.ref)?.state).toBe("completed");
    } finally {
      await reopened.shutdown();
    }
  });

  it("落盘第一次失败、重试写下去了：照常 completed，不记失败", async () => {
    const { host, runtime, now } = await ready();
    const effect = await effectOwner(runtime).prepare(propose("fp-done-retry"), now);
    const storage = flakyStorage(host);
    try {
      const receipt = await effectOwner(runtime).dispatch(effect.ref, { recheck: () => true, run: async () => void (storage.state.failOnce = true) });
      expect(receipt.state).toBe("completed");
      expect(runtime.ledgerFailures.some((one) => one.kind === "ledger-write-failed")).toBe(false);
    } finally {
      storage.restore();
      await runtime.shutdown();
    }
    const reopened = await openForInspection({ app: APP, host });
    try {
      expect(reopened.effects.get(effect.ref)?.state).toBe("completed");
    } finally {
      await reopened.shutdown();
    }
  });

  it("明确失败、落盘写不下去：记成 failed，抛的是这一下自己的错，不是存储的错，也不进对账", async () => {
    const { host, runtime, now } = await ready();
    const effect = await effectOwner(runtime).prepare(propose("fp-failed-unstored"), now);
    const storage = flakyStorage(host);
    try {
      await expect(effectOwner(runtime).dispatch(effect.ref, {
        recheck: () => true,
        run: async () => {
          storage.state.failing = true;
          throw Object.assign(new Error("the write was refused"), { code: "COMMAND_FAILED" });
        },
      })).rejects.toMatchObject({ code: "COMMAND_FAILED" });
      expect(runtime.effects.get(effect.ref)?.state).toBe("failed");
      expect(runtime.effects.openEffects().some((one) => one.ref.id === effect.ref.id)).toBe(false);
    } finally {
      storage.restore();
      await runtime.shutdown();
    }
  });

  it("结果真未知、落盘也写不下去：照旧进对账、不自动重放（底线 #3）；重启后仍在对账", async () => {
    const { host, runtime, now } = await ready();
    const effect = await effectOwner(runtime).prepare(propose("fp-unknown-unstored"), now);
    let ran = 0;
    const storage = flakyStorage(host);
    try {
      await expect(effectOwner(runtime).dispatch(effect.ref, {
        recheck: () => true,
        run: async () => {
          ran += 1;
          storage.state.failing = true;
          throw uncertain();
        },
      })).rejects.toMatchObject({ code: "EFFECT_RECONCILE_REQUIRED" });
      expect(runtime.effects.get(effect.ref)?.state).toBe("reconcile-required");
      storage.state.failing = false;
      await expect(effectOwner(runtime).dispatch(effect.ref, { recheck: () => true, run: async () => void (ran += 1) }))
        .rejects.toMatchObject({ code: "EFFECT_ALREADY_DISPATCHED" });
      expect(ran).toBe(1);
    } finally {
      storage.restore();
      await runtime.shutdown();
    }
    const reopened = await openForInspection({ app: APP, host });
    try {
      expect(reopened.effects.get(effect.ref)?.state).toBe("reconcile-required");
    } finally {
      await reopened.shutdown();
    }
  });
});

describe("派出之后的落盘：版本冲突重读一次再写（R4-06 L1）", () => {
  it("别的 Runtime 已经收了口（盘上不再是 dispatching）：不覆盖，记一笔 ledger-write-failed", async () => {
    const { host, runtime, now } = await ready();
    const effect = await effectOwner(runtime).prepare(propose("fp-done-closed-elsewhere"), now);
    const kind = `${APP.appId}~effects`;
    const receipt = await effectOwner(runtime).dispatch(effect.ref, {
      recheck: () => true,
      run: async () => {
        const record = await host.storage.get({ kind, id: effect.ref.id });
        await host.storage.commit({
          kind,
          id: effect.ref.id,
          expectedVersion: record!.version,
          metadata: { ...record!.metadata, state: "failed" },
          secureBody: await host.storage.readSecure({ kind, id: effect.ref.id }),
        });
      },
    });
    expect(receipt.state).toBe("completed");
    expect((await host.storage.get({ kind, id: effect.ref.id }))?.metadata.state).toBe("failed");
    expect(runtime.ledgerFailures.filter((one) => one.kind === "ledger-write-failed").map((one) => one.detail))
      .toEqual([expect.stringContaining(`effect ${effect.ref.id}`)]);
    await runtime.shutdown();
  });

  it("盘上的记录已经删了：不归零重建，记一笔 ledger-write-failed", async () => {
    const { host, runtime, now } = await ready();
    const effect = await effectOwner(runtime).prepare(propose("fp-done-removed"), now);
    const kind = `${APP.appId}~effects`;
    await effectOwner(runtime).dispatch(effect.ref, {
      recheck: () => true,
      run: async () => {
        const record = await host.storage.get({ kind, id: effect.ref.id });
        await host.storage.remove({ kind, id: effect.ref.id, expectedVersion: record!.version });
      },
    });
    expect((await host.storage.get({ kind, id: effect.ref.id }))?.tombstoned).toBe(true);
    expect(runtime.ledgerFailures.some((one) => one.kind === "ledger-write-failed")).toBe(true);
    await runtime.shutdown();
  });

  it("别处把这一笔的版本写新了：第一次写撞 STORAGE_CONFLICT，重读版本再写成功，不记失败；重启读回 completed", async () => {
    const { host, runtime, now } = await ready();
    const effect = await effectOwner(runtime).prepare(propose("fp-done-conflict"), now);
    const kind = `${APP.appId}~effects`;
    const receipt = await effectOwner(runtime).dispatch(effect.ref, {
      recheck: () => true,
      run: async () => {
        // 盘上这一笔被别处原样重写一次：版本往前走了，链记着的那个版本过时了。
        const record = await host.storage.get({ kind, id: effect.ref.id });
        expect(record).toBeDefined();
        await host.storage.commit({
          kind,
          id: effect.ref.id,
          expectedVersion: record!.version,
          metadata: record!.metadata,
          secureBody: await host.storage.readSecure({ kind, id: effect.ref.id }),
        });
      },
    });
    expect(receipt.state).toBe("completed");
    expect(runtime.ledgerFailures.some((one) => one.kind === "ledger-write-failed")).toBe(false);
    await runtime.shutdown();
    const reopened = await openForInspection({ app: APP, host });
    try {
      expect(reopened.effects.get(effect.ref)?.state).toBe("completed");
    } finally {
      await reopened.shutdown();
    }
  });
});

/**
 * 底线 #3：纯只读绝不推进对账态。一笔读的基础设施失败（收口失败、开派出失败且问不出、重启后停在 dispatching）收成
 * `failed`，不进对账；写在同样的场景照旧 `reconcile-required`。
 */
describe("读不进对账（R4-06 追加）", () => {
  function readOf(fingerprint: string) {
    return { kind: "read" as const, subject: SUBJECT, summary: "read a.ts", inputFingerprint: fingerprint };
  }

  async function withHost(override: (inner: ReturnType<typeof createMemoryHost>) => Partial<ReturnType<typeof createMemoryHost>>, inner = createMemoryHost()) {
    const host = { ...inner, ...override(inner) };
    const runtime = await openForInspection({
      app: APP,
      host,
      rules: [{ source: "user", effect: "allow", match: { what: "path" as const, under: ["src"] } }],
      posture: { sandbox: "workspace-write" },
    });
    return { inner, runtime, now: await runtime.readClock() };
  }

  const closeFails = (inner: ReturnType<typeof createMemoryHost>) => ({
    closeDispatch: async (input: Parameters<typeof inner.closeDispatch>[0]) => {
      void input;
      throw Object.assign(new Error("closeDispatch failed"), { code: "STORAGE_UNAVAILABLE" });
    },
  });

  it("收口失败：读收成 failed、不在 openEffects 里；写照旧 reconcile-required", async () => {
    const { runtime, now } = await withHost(closeFails);
    try {
      const read = await effectOwner(runtime).prepare(readOf("fp-read-close"), now);
      await expect(effectOwner(runtime).dispatch(read.ref, { recheck: () => true, run: async () => undefined }))
        .rejects.toMatchObject({ code: "STORAGE_UNAVAILABLE" });
      expect(runtime.effects.get(read.ref)?.state).toBe("failed");
      expect(runtime.effects.openEffects().map((one) => one.ref.id)).not.toContain(read.ref.id);

      const write = await effectOwner(runtime).prepare(propose("fp-write-close"), now);
      await expect(effectOwner(runtime).dispatch(write.ref, { recheck: () => true, run: async () => undefined }))
        .rejects.toMatchObject({ code: "STORAGE_UNAVAILABLE" });
      expect(runtime.effects.get(write.ref)?.state).toBe("reconcile-required");
      expect(runtime.effects.openEffects().map((one) => one.ref.id)).toEqual([write.ref.id]);
    } finally {
      await runtime.shutdown();
    }
  });

  it("开派出失败、Host 也问不出：读收成 failed，写照旧 reconcile-required", async () => {
    const { runtime, now } = await withHost((inner) => ({
      openDispatch: async (input: Parameters<typeof inner.openDispatch>[0]) => {
        await inner.openDispatch(input);
        throw Object.assign(new Error("openDispatch failed"), { code: "STORAGE_UNAVAILABLE" });
      },
      inspectDispatch: async () => {
        throw Object.assign(new Error("inspectDispatch failed"), { code: "STORAGE_UNAVAILABLE" });
      },
    }));
    try {
      const read = await effectOwner(runtime).prepare(readOf("fp-read-open"), now);
      await expect(effectOwner(runtime).dispatch(read.ref, { recheck: () => true, run: async () => undefined })).rejects.toBeDefined();
      expect(runtime.effects.get(read.ref)?.state).toBe("failed");
      const write = await effectOwner(runtime).prepare(propose("fp-write-open"), now);
      await expect(effectOwner(runtime).dispatch(write.ref, { recheck: () => true, run: async () => undefined })).rejects.toBeDefined();
      expect(runtime.effects.get(write.ref)?.state).toBe("reconcile-required");
    } finally {
      await runtime.shutdown();
    }
  });

  it("读的执行器抛 EFFECT_RECONCILE_REQUIRED：状态 failed、原码照抛、不在 openEffects、不用 reconcile、会话树不停写；写同样抛时停写", async () => {
    const { runtime, now } = await ready();
    try {
      const pause = createEffectTreePause({ effects: effectOwner(runtime), edges: () => [] });
      const origin = { session: "s-read", run: "r-read" };
      const read = await effectOwner(runtime).prepare({ ...readOf("fp-read-uncertain"), origin }, now);
      let ran = 0;
      await expect(effectOwner(runtime).dispatch(read.ref, {
        recheck: () => true,
        run: async () => {
          ran += 1;
          throw uncertain();
        },
      })).rejects.toMatchObject({ code: "EFFECT_RECONCILE_REQUIRED" });
      expect(ran).toBe(1);
      expect(runtime.effects.get(read.ref)?.state).toBe("failed");
      expect(runtime.effects.openEffects()).toEqual([]);
      // Host 那一行也收成失败，不停在 unknown（R4-06 L2）。
      expect(await runtime.effects.inspectDispatch(read.ref)).toMatchObject({ state: "dispatched", ok: false });
      // 没有要收口的：对它 reconcile 是「不在对账上」。
      await expect(runtime.effects.reconcile(read.ref, { kind: "known-not-happened" }))
        .rejects.toMatchObject({ code: "EFFECT_RECONCILE_REQUIRED" });
      expect(runtime.effects.get(read.ref)?.state).toBe("failed");
      // 这条会话的写照常过门。
      expect(pause.pausedNotice("s-read", { name: "write", kind: "local_write" })).toBeUndefined();
      expect(pause.pausedNotice("s-read", { name: "run-command", kind: "exec" })).toBeUndefined();

      // 对照：写在同样的场景进对账、让树停写。
      const write = await effectOwner(runtime).prepare({ ...propose("fp-write-uncertain"), origin }, now);
      await expect(effectOwner(runtime).dispatch(write.ref, { recheck: () => true, run: async () => { throw uncertain(); } }))
        .rejects.toMatchObject({ code: "EFFECT_RECONCILE_REQUIRED" });
      expect(runtime.effects.get(write.ref)?.state).toBe("reconcile-required");
      expect((await runtime.effects.inspectDispatch(write.ref)).state).toBe("unknown");
      expect(pause.pausedNotice("s-read", { name: "write", kind: "local_write" })).toContain(write.ref.id);
    } finally {
      await runtime.shutdown();
    }
  });

  it("重启后停在 dispatching、Host 那一行仍是 unknown：读收成 failed，写收成 reconcile-required", async () => {
    const inner = createMemoryHost();
    const first = await withHost(closeFails, inner);
    const commit = inner.storage.commitBatch.bind(inner.storage);
    let failing = false;
    const spy = vi.spyOn(inner.storage, "commitBatch").mockImplementation(async (input) => {
      if (failing) throw Object.assign(new Error("effect state write failed"), { code: "STORAGE_UNAVAILABLE" });
      return commit(input);
    });
    const read = await effectOwner(first.runtime).prepare(readOf("fp-read-crash"), first.now);
    const write = await effectOwner(first.runtime).prepare(propose("fp-write-crash"), first.now);
    try {
      // 收口失败、结果也落不上盘：盘上两笔都停在 dispatching，Host 那一行停在 unknown。
      for (const ref of [read.ref, write.ref]) {
        await expect(effectOwner(first.runtime).dispatch(ref, { recheck: () => true, run: async () => void (failing = true) })).rejects.toBeDefined();
        failing = false;
      }
    } finally {
      spy.mockRestore();
      await first.runtime.shutdown();
    }
    expect((await inner.inspectDispatch({ fingerprint: APP.appId + "~" + "fp-read-crash" })).state).toBe("unknown");
    const second = await openForInspection({ app: APP, host: inner });
    try {
      expect(second.effects.get(read.ref)?.state).toBe("failed");
      expect(second.effects.get(write.ref)?.state).toBe("reconcile-required");
      expect(second.effects.openEffects().map((one) => one.ref.id)).toEqual([write.ref.id]);
    } finally {
      await second.shutdown();
    }
  });
});

it("holds only related writes for an App operation identified by Run alone", async () => {
  const { runtime, now } = await ready();
  const chain = effectOwner(runtime);
  const start = (run: string, key: string) => chain.prepare({ ...propose(key), origin: { run } }, now);
  let writes = 0;
  const apply = { recheck: () => true, run: async () => { writes++; } };
  try {
    const first = await start("one", "first");
    await expect(chain.dispatch(first.ref, { recheck: () => true, run: async () => { throw uncertain(); } })).rejects.toBeDefined();
    const next = await start("one", "next");
    await expect(chain.dispatch(next.ref, apply)).rejects.toMatchObject({ code: "EFFECT_PAUSED_FOR_RECONCILE" });
    expect(writes).toBe(0);
    await chain.dispatch((await start("other", "separate")).ref, apply);
    await runtime.effects.reconcile(first.ref, { kind: "known-not-happened", why: "verified" });
    await chain.dispatch((await start("one", "next")).ref, apply);
    expect(writes).toBe(2);
  } finally { await runtime.shutdown(); }
});
