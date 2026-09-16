import { describe, expect, it } from "vitest";
import { createRuntime, type PrologueError } from "../src/index.js";
import { createPendingLedger, createStoredPolicy } from "../src/effect-policy/core/index.js";
import { createMemoryHost, MemoryStorage } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const NOW = { wallTimeMs: 1_700_000_000_000, monotonicMs: 1_000 };
const LATER = { wallTimeMs: 1_700_000_600_000, monotonicMs: 601_000 };
const ORIGIN = { session: "session-read", run: "run-read", character: "writer@1" };
const QUESTIONS = [
  {
    index: 0,
    prompt: "Which package?",
    options: [
      { index: 0, label: "model" },
      { index: 1, label: "tool" },
    ],
    multiple: true,
    allowOther: true,
  },
] as const;

async function failure(run: () => unknown): Promise<PrologueError> {
  try {
    await run();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("Expected this to fail.");
}

function leakless(error: PrologueError, leaked: string): void {
  expect(error.safeMessage).not.toContain(leaked);
  expect(error.message).not.toContain(leaked);
  expect(String(error)).not.toContain(leaked);
}

async function boot(host = createMemoryHost()) {
  const runtime = await createRuntime({
    app: APP,
    host,
    rules: [{ source: "user", effect: "allow", match: { what: "tool" as const } }],
    posture: { sandbox: "workspace-write" },
  });
  return { runtime, host };
}

function countingStorage(inner = new MemoryStorage()) {
  let writes = 0;
  const storage = {
    get: inner.get.bind(inner),
    list: inner.list.bind(inner),
    readSecure: inner.readSecure.bind(inner),
    async commitBatch(inputs: Parameters<MemoryStorage["commitBatch"]>[0]) {
      writes += 1;
      return inner.commitBatch(inputs);
    },
  };
  return {
    inner,
    storage,
    store: () => createStoredPolicy(storage),
    writes: () => writes,
  };
}

describe("PendingLedger.read：已结束问题的只读查询", () => {
  it("非法引用在 Host 前被拒绝；读取失败和冻结题损坏分开报告", async () => {
    const host = createMemoryHost();
    const first = (await boot(host)).runtime;
    const pending = await first.effects.pendings.open(
      { kind: "text", why: "recorded question", ttlMs: 60_000 }, await first.readClock(),
    );
    await first.effects.pendings.answer(pending.ref, { kind: "text", text: "saved" }, await first.readClock());
    await first.shutdown();
    const second = (await boot(host)).runtime;
    const actualGet = host.storage.get.bind(host.storage);
    const actualRead = host.storage.readSecure.bind(host.storage);
    let reads = 0;
    let mode: "ok" | "io" | "bad-question" = "ok";
    host.storage.get = async (input) => { reads += 1; return actualGet(input); };
    host.storage.readSecure = async (input) => {
      if (mode === "io") throw new Error("private disk failure");
      const bytes = await actualRead(input);
      if (mode !== "bad-question") return bytes;
      const body = JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;
      return new TextEncoder().encode(JSON.stringify({ ...body, questions: [{
        index: -1, prompt: "bad question", options: [{ index: 0, label: "a" }],
      }] }));
    };
    try {
      const wrongKind = { ...pending.ref, kind: "effect" } as unknown as typeof pending.ref;
      await expect(second.effects.pendings.read(wrongKind)).rejects.toMatchObject({ code: "RUNTIME_OPTIONS_INVALID" });
      await expect(second.effects.pendings.read({ ...pending.ref, id: "../private" })).rejects.toMatchObject({ code: "RUNTIME_OPTIONS_INVALID" });
      expect(reads).toBe(0);
      mode = "io";
      const unavailable = await failure(() => second.effects.pendings.read(pending.ref));
      expect(unavailable.code).toBe("STORAGE_UNAVAILABLE");
      leakless(unavailable, "private disk failure");
      mode = "bad-question";
      await expect(second.effects.pendings.read(pending.ref)).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
      mode = "ok";
      expect((await second.effects.pendings.read(pending.ref))?.state).toBe("settled");
      expect(second.effects.pendings.get(pending.ref)).toBeUndefined();
    } finally { await second.shutdown(); }
  });

  it("引用不存在或版本不是 1 都是 undefined", async () => {
    const { runtime } = await boot();
    const now = await runtime.readClock();
    const pending = await runtime.effects.pendings.open(
      { kind: "text", why: "name?", ttlMs: 60_000, origin: ORIGIN },
      now,
    );
    expect(await runtime.effects.pendings.read({ kind: "pending", id: "no-such-pending", revision: 1 })).toBeUndefined();
    expect(await runtime.effects.pendings.read({ ...pending.ref, revision: 2 })).toBeUndefined();
    expect(await runtime.effects.pendings.read(pending.ref)).toMatchObject({
      ref: pending.ref,
      kind: "text",
      state: "open",
      origin: ORIGIN,
    });
    await runtime.shutdown();
  });

  it("重启后仍能读文本/问卷的终态、冻住题目和来源，且不进入可回答集合", async () => {
    const host = createMemoryHost();
    const first = (await boot(host)).runtime;
    const now = await first.readClock();
    const text = await first.effects.pendings.open(
      { kind: "text", why: "What color?", ttlMs: 60_000, origin: ORIGIN },
      now,
    );
    const questionnaire = await first.effects.pendings.open(
      {
        kind: "questionnaire",
        why: "Need a choice.",
        ttlMs: 60_000,
        origin: ORIGIN,
        questions: QUESTIONS,
      },
      now,
    );
    await first.effects.pendings.answer(text.ref, { kind: "text", text: "blue" }, now);
    await first.effects.pendings.answer(
      questionnaire.ref,
      { kind: "questionnaire", answers: [{ question: 0, indexes: [1], other: "docs" }] },
      now,
    );
    await first.shutdown();

    const second = (await boot(host)).runtime;
    expect(second.effects.pendings.get(text.ref)).toBeUndefined();
    expect(second.effects.pendings.get(questionnaire.ref)).toBeUndefined();
    expect(await second.restorePendings()).toEqual([]);

    const readText = await second.effects.pendings.read(text.ref);
    const readQuestions = await second.effects.pendings.read(questionnaire.ref);
    expect(readText).toMatchObject({
      ref: text.ref,
      kind: "text",
      state: "settled",
      why: "What color?",
      origin: ORIGIN,
    });
    expect(readQuestions).toMatchObject({
      ref: questionnaire.ref,
      kind: "questionnaire",
      state: "settled",
      origin: ORIGIN,
    });
    expect(readQuestions?.questions).toEqual(QUESTIONS);
    expect(second.effects.pendings.get(text.ref)).toBeUndefined();
    expect(second.effects.pendings.hasLiveWaiter(text.ref)).toBe(false);
    const later = await second.readClock();
    expect(
      (await failure(() => second.effects.pendings.answer(text.ref, { kind: "text", text: "late" }, later))).code,
    ).toBe("PENDING_ALREADY_SETTLED");
    expect(
      (
        await failure(() =>
          second.effects.pendings.answer(
            questionnaire.ref,
            { kind: "questionnaire", answers: [{ question: 0, indexes: [0] }] },
            later,
          ),
        )
      ).code,
    ).toBe("PENDING_ALREADY_SETTLED");
    await second.shutdown();
  });

  it("取消和过期的历史记录可读，但仍不能答", async () => {
    const host = createMemoryHost();
    const first = (await boot(host)).runtime;
    const now = await first.readClock();
    const cancelled = await first.effects.pendings.open(
      { kind: "text", why: "stop?", ttlMs: 60_000, origin: ORIGIN },
      now,
    );
    await first.effects.pendings.cancel(cancelled.ref);
    await first.shutdown();

    const second = (await boot(host)).runtime;
    expect(await second.effects.pendings.read(cancelled.ref)).toMatchObject({
      ref: cancelled.ref,
      state: "cancelled",
      origin: ORIGIN,
    });
    expect(second.effects.pendings.get(cancelled.ref)).toBeUndefined();
    const later = await second.readClock();
    expect(
      (await failure(() => second.effects.pendings.answer(cancelled.ref, { kind: "text", text: "no" }, later))).code,
    ).toBe("PENDING_ALREADY_SETTLED");
    await second.shutdown();

    const counted = countingStorage();
    let n = 0;
    const ledger = createPendingLedger(() => `exp-${(n += 1)}`, counted.store());
    const expired = await ledger.open({ kind: "text", why: "too late?", ttlMs: 10, origin: ORIGIN }, NOW);
    await ledger.sweep({ wallTimeMs: NOW.wallTimeMs + 20, monotonicMs: NOW.monotonicMs + 20 });
    expect(ledger.get(expired.ref)?.state).toBe("expired");
    const writesAfterExpiry = counted.writes();
    const historical = createPendingLedger(() => `exp2-${(n += 1)}`, counted.store());
    expect(historical.get(expired.ref)).toBeUndefined();
    expect(await historical.read(expired.ref)).toMatchObject({
      ref: expired.ref,
      state: "expired",
      origin: ORIGIN,
      expiresAtMs: expired.expiresAtMs,
    });
    expect(historical.get(expired.ref)).toBeUndefined();
    expect(counted.writes()).toBe(writesAfterExpiry);
    expect((await failure(() => historical.answer(expired.ref, { kind: "text", text: "no" }, LATER))).code).toBe(
      "PENDING_ALREADY_SETTLED",
    );
  });

  it("未恢复的旧 open 只报最后提交事实，不装回现役，也不按新时钟改期限", async () => {
    const counted = countingStorage();
    let n = 0;
    const first = createPendingLedger(() => `open-${(n += 1)}`, counted.store());
    const pending = await first.open(
      { kind: "text", why: "still open?", ttlMs: 60_000, origin: ORIGIN },
      NOW,
    );
    const writesAfterOpen = counted.writes();
    const second = createPendingLedger(() => `next-${(n += 1)}`, counted.store());
    expect(second.get(pending.ref)).toBeUndefined();
    const read = await second.read(pending.ref);
    expect(read).toMatchObject({
      ref: pending.ref,
      state: "open",
      why: "still open?",
      origin: ORIGIN,
      expiresAtMs: pending.expiresAtMs,
      preparedAtMs: pending.preparedAtMs,
    });
    expect(second.get(pending.ref)).toBeUndefined();
    expect(second.hasLiveWaiter(pending.ref)).toBe(false);
    expect(counted.writes()).toBe(writesAfterOpen);
    expect((await failure(() => second.answer(pending.ref, { kind: "text", text: "no" }, LATER))).code).toBe(
      "PENDING_ALREADY_SETTLED",
    );
    expect((await second.restore(NOW)).map((one) => one.ref.id)).toContain(pending.ref.id);
  });

  it("现役已提交答案优先于后来损坏的历史记录", async () => {
    const host = createMemoryHost();
    const broken = new Set<string>();
    const realSecure = host.storage.readSecure.bind(host.storage);
    host.storage.readSecure = async (input) => {
      if (broken.has(input.id)) {
        return new TextEncoder().encode("not-a-pending");
      }
      return realSecure(input);
    };
    const { runtime } = await boot(host);
    const now = await runtime.readClock();
    const pending = await runtime.effects.pendings.open(
      { kind: "text", why: "live first?", ttlMs: 60_000, origin: ORIGIN },
      now,
    );
    await runtime.effects.pendings.answer(pending.ref, { kind: "text", text: "Ada" }, now);
    broken.add(pending.ref.id);
    expect(await runtime.effects.pendings.read(pending.ref)).toMatchObject({
      ref: pending.ref,
      state: "settled",
      origin: ORIGIN,
    });
    expect(runtime.effects.pendings.get(pending.ref)?.state).toBe("settled");
    await runtime.shutdown();

    const second = (await boot(host)).runtime;
    expect(second.effects.pendings.get(pending.ref)).toBeUndefined();
    const error = await failure(() => second.effects.pendings.read(pending.ref));
    expect(error.code).toBe("STORAGE_RECONCILE_REQUIRED");
    leakless(error, "not-a-pending");
    await second.shutdown();
  });

  it("损坏与读失败分开报，且不把别的坏记录当成这一笔不存在，也不写盘", async () => {
    const inner = new MemoryStorage();
    const broken = new Set<string>();
    let failGetFor: string | undefined;
    const leaked = "/var/secret/host-body";
    let writes = 0;
    const storage = {
      async get(input: { kind: string; id: string }) {
        if (failGetFor !== undefined && input.id === failGetFor) {
          throw new Error(`EIO reading ${leaked}`);
        }
        return inner.get(input);
      },
      async list(_input: Parameters<MemoryStorage["list"]>[0]) {
        throw new Error(`list failed ${leaked}`);
      },
      async readSecure(input: { kind: string; id: string }) {
        if (broken.has(input.id)) {
          return new TextEncoder().encode("{");
        }
        return inner.readSecure(input);
      },
      async commitBatch(inputs: Parameters<MemoryStorage["commitBatch"]>[0]) {
        writes += 1;
        return inner.commitBatch(inputs);
      },
    };
    let n = 0;
    const first = createPendingLedger(() => `hist-${(n += 1)}`, createStoredPolicy(storage));
    const kept = await first.open({ kind: "text", why: "keep me", ttlMs: 60_000, origin: ORIGIN }, NOW);
    const damaged = await first.open({ kind: "text", why: "break me", ttlMs: 60_000, origin: ORIGIN }, NOW);
    await first.answer(kept.ref, { kind: "text", text: "kept" }, NOW);
    await first.answer(damaged.ref, { kind: "text", text: "gone" }, NOW);
    const writesAfterAnswer = writes;
    broken.add(damaged.ref.id);

    const second = createPendingLedger(() => `hist2-${(n += 1)}`, createStoredPolicy(storage));
    expect(await second.read(kept.ref)).toMatchObject({
      ref: kept.ref,
      state: "settled",
      why: "keep me",
      origin: ORIGIN,
    });
    const damagedError = await failure(() => second.read(damaged.ref));
    expect(damagedError.code).toBe("STORAGE_RECONCILE_REQUIRED");
    leakless(damagedError, leaked);
    expect(await second.read({ ...damaged.ref, revision: 2 })).toBeUndefined();

    failGetFor = kept.ref.id;
    const unavailable = await failure(() => second.read(kept.ref));
    expect(unavailable.code).toBe("STORAGE_UNAVAILABLE");
    leakless(unavailable, leaked);
    leakless(unavailable, "EIO");
    expect(writes).toBe(writesAfterAnswer);
    expect(second.get(kept.ref)).toBeUndefined();
  });

  it("墓碑当作不存在，且读与答交错时仍只提交一次答案", async () => {
    const inner = new MemoryStorage();
    let hide = false;
    let hideId = "";
    const storage = {
      async get(input: { kind: string; id: string }) {
        const record = await inner.get(input);
        if (hide && record !== undefined && input.id === hideId) {
          return { ...record, tombstoned: true };
        }
        return record;
      },
      list: inner.list.bind(inner),
      readSecure: inner.readSecure.bind(inner),
      commitBatch: inner.commitBatch.bind(inner),
    };
    let n = 0;
    const first = createPendingLedger(() => `tomb-${(n += 1)}`, createStoredPolicy(storage));
    const pending = await first.open({ kind: "text", why: "gone?", ttlMs: 60_000 }, NOW);
    await first.answer(pending.ref, { kind: "text", text: "Ada" }, NOW);
    hide = true;
    hideId = pending.ref.id;
    const second = createPendingLedger(() => `tomb2-${(n += 1)}`, createStoredPolicy(storage));
    expect(await second.read(pending.ref)).toBeUndefined();

    const live = createPendingLedger(() => `live-${(n += 1)}`, createStoredPolicy(new MemoryStorage()));
    const opened = await live.open({ kind: "text", why: "race?", ttlMs: 60_000 }, NOW);
    const [seen, outcome] = await Promise.all([
      live.read(opened.ref),
      live.answer(opened.ref, { kind: "text", text: "Ada" }, NOW),
    ]);
    expect(outcome.value).toBe("Ada");
    expect(seen?.ref.id).toBe(opened.ref.id);
    expect(["open", "settled"]).toContain(seen?.state);
    expect((await live.read(opened.ref))?.state).toBe("settled");
    expect(live.get(opened.ref)?.state).toBe("settled");
    expect((await failure(() => live.answer(opened.ref, { kind: "text", text: "late" }, NOW))).code).toBe(
      "PENDING_ALREADY_SETTLED",
    );
  });
});
