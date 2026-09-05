import { describe, expect, it } from "vitest";
import { createRuntime, type PrologueError } from "../src/index.js";
import { createPendingLedger } from "../src/effect-policy/core/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

function failure(run: () => unknown): PrologueError {
  try {
    run();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("Expected this to fail.");
}

let n = 0;
function ledger() {
  n = 0;
  return createPendingLedger(() => `p${(n += 1)}`);
}
const NOW = { wallTimeMs: 1_700_000_000_000, monotonicMs: 1000 };
const LATER = { wallTimeMs: 1_700_000_600_000, monotonicMs: 601_000 };
const EFFECT = { kind: "effect" as const, id: "e1", revision: 1 };

describe("等人：全世界只有一种等待", () => {
  it("四种形态共用同一个实体和同一套终态", () => {
    const l = ledger();
    const kinds = [
      l.open({ kind: "text", why: "name it", ttlMs: 1000 }, NOW),
      l.open({ kind: "single-choice", why: "pick", options: [{ index: 0, label: "a" }], ttlMs: 1000 }, NOW),
      l.open({ kind: "confirmation", why: "sure?", ttlMs: 1000 }, NOW),
      l.open({ kind: "effect-approval", why: "write?", ttlMs: 1000, effectRef: EFFECT }, NOW),
    ];
    expect(kinds.map((p) => p.state)).toEqual(["open", "open", "open", "open"]);
    expect(new Set(kinds.map((p) => p.ref.kind))).toEqual(new Set(["pending"]));
  });

  it("确认没有机器选项，文本也不带选项", () => {
    const l = ledger();
    for (const kind of ["text", "confirmation"] as const) {
      const error = failure(() =>
        l.open({ kind, why: "x", options: [{ index: 0, label: "a" }], ttlMs: 1000 }, NOW),
      );
      expect(error.code).toBe("PENDING_KIND_MISMATCH");
    }
  });

  it("单选必须带选项；审批必须点名它挡的那笔动作", () => {
    const l = ledger();
    expect(failure(() => l.open({ kind: "single-choice", why: "x", ttlMs: 1000 }, NOW)).code).toBe(
      "PENDING_KIND_MISMATCH",
    );
    expect(failure(() => l.open({ kind: "effect-approval", why: "x", ttlMs: 1000 }, NOW)).code).toBe(
      "PENDING_KIND_MISMATCH",
    );
  });

  it("种类对不上的回答：等待零变化", () => {
    const l = ledger();
    const pending = l.open({ kind: "confirmation", why: "sure?", ttlMs: 1000 }, NOW);
    const error = failure(() => l.answer(pending.ref, { kind: "text", text: "yes" }, NOW));
    expect(error.code).toBe("PENDING_KIND_MISMATCH");
    expect(l.get(pending.ref)?.state).toBe("open");
  });

  it("选项编号越界：零变化，等待还开着", () => {
    const l = ledger();
    const pending = l.open(
      { kind: "single-choice", why: "pick", options: [{ index: 0, label: "a" }], ttlMs: 1000 },
      NOW,
    );
    expect(failure(() => l.answer(pending.ref, { kind: "single-choice", index: 7 }, NOW)).code).toBe(
      "PENDING_KIND_MISMATCH",
    );
    expect(l.get(pending.ref)?.state).toBe("open");
  });

  it("单选的值从冻住的选项里精确取出", () => {
    const l = ledger();
    const pending = l.open(
      {
        kind: "single-choice",
        why: "pick",
        options: [
          { index: 0, label: "keep" },
          { index: 1, label: "drop" },
        ],
        ttlMs: 1000,
      },
      NOW,
    );
    expect(l.answer(pending.ref, { kind: "single-choice", index: 1 }, NOW).value).toBe("drop");
  });

  it("对已结束的等待再答：零变化", () => {
    const l = ledger();
    const pending = l.open({ kind: "confirmation", why: "sure?", ttlMs: 1000 }, NOW);
    l.answer(pending.ref, { kind: "confirmation", yes: true }, NOW);
    expect(failure(() => l.answer(pending.ref, { kind: "confirmation", yes: false }, NOW)).code).toBe(
      "PENDING_ALREADY_SETTLED",
    );
  });
});

describe("等人：过期走 Host 时钟", () => {
  it("拨过存活时间之后等待就是过期，答不了了", () => {
    const l = ledger();
    const pending = l.open({ kind: "confirmation", why: "sure?", ttlMs: 600_000, }, NOW);
    // 时钟往前 601 秒——过期判定只看 Host 给的单调钟。
    const error = failure(() => l.answer(pending.ref, { kind: "confirmation", yes: true }, LATER));
    expect(error.code).toBe("PENDING_EXPIRED");
    expect(l.get(pending.ref)?.state).toBe("expired");
  });

  it("sweep 按当前时钟把过期的定死", () => {
    const l = ledger();
    l.open({ kind: "confirmation", why: "a", ttlMs: 100 }, NOW);
    l.open({ kind: "confirmation", why: "b", ttlMs: 10_000_000 }, NOW);
    const expired = l.sweep(LATER);
    expect(expired).toHaveLength(1);
    expect(expired[0]?.why).toBe("a");
  });

  it("Runtime 的时钟就是这里用的那个——拨快能让等待过期", async () => {
    const host = createMemoryHost();
    const runtime = await createRuntime({
      app: APP,
      host,
      rules: [{ source: "user", effect: "ask", match: { what: "path" as const, under: ["src"] } }],
      posture: { sandbox: "workspace-write" },
    });
    const effect = runtime.effects.prepare(
      {
        kind: "mutate-local",
        subject: { what: "path" as const, segments: ["src", "a.ts"] },
        summary: "write",
        inputFingerprint: "fp-x",
        approvalTtlMs: 60_000,
      },
      await runtime.readClock(),
    );
    expect(effect.pending?.state).toBe("open");

    // 拨快一分钟——这是时钟分册那条「拨快能使等待过期」。
    host.clock.advance(60_001);
    const now = await runtime.readClock();
    const expired = runtime.effects.pendings.sweep(now);
    expect(expired.map((p) => p.ref.id)).toContain(effect.pending?.ref.id);

    // 过期的批准不能复活。
    const error = failure(() =>
      runtime.effects.pendings.answer(effect.pending!.ref, { kind: "effect-approval", answer: "allow" }, now),
    );
    expect(error.code).toBe("PENDING_EXPIRED");
  });
});

describe("等人：副作用审批四答", () => {
  function approval() {
    const l = ledger();
    return { l, pending: l.open({ kind: "effect-approval", why: "write?", ttlMs: 600_000, effectRef: EFFECT }, NOW) };
  }

  it("允许：等待结束，动作变成已授权", () => {
    const { l, pending } = approval();
    const outcome = l.answer(pending.ref, { kind: "effect-approval", answer: "allow" }, NOW);
    expect(outcome.authorized).toBe(true);
    expect(outcome.pending.state).toBe("settled");
  });

  it("拒绝：等待结束，不授权", () => {
    const { l, pending } = approval();
    const outcome = l.answer(pending.ref, { kind: "effect-approval", answer: "deny" }, NOW);
    expect(outcome.authorized).toBe(false);
    expect(outcome.pending.state).toBe("settled");
  });

  it("调整：旧等待结束、旧批准作废，**这一步不直接授权**", () => {
    const { l, pending } = approval();
    const outcome = l.answer(
      pending.ref,
      { kind: "effect-approval", answer: "adjust", adjusted: { line: 7 } },
      NOW,
    );
    expect(outcome.authorized).toBe(false);
    expect(outcome.adjusted).toEqual({ line: 7 });
    expect(outcome.pending.state).toBe("settled");
    // 旧那笔答不了了。
    expect(failure(() => l.answer(pending.ref, { kind: "effect-approval", answer: "allow" }, NOW)).code).toBe(
      "PENDING_ALREADY_SETTLED",
    );
  });

  it("调整必须和新输入一次提交", () => {
    const { l, pending } = approval();
    expect(failure(() => l.answer(pending.ref, { kind: "effect-approval", answer: "adjust" }, NOW)).code).toBe(
      "PENDING_KIND_MISMATCH",
    );
  });

  it("稍后：只新开一笔仍打开的等待，不授权，也不把过期时间往后推", () => {
    const { l, pending } = approval();
    const outcome = l.answer(pending.ref, { kind: "effect-approval", answer: "later" }, NOW);
    // 稍后不是允许。
    expect(outcome.authorized).toBe(false);
    expect(outcome.reopened?.state).toBe("open");
    // 过期时间和原来那笔一样——没有被顺延。
    expect(outcome.reopened?.expiresAtMs).toBe(pending.expiresAtMs);
  });

  it("没有 UI 时程序代答走同一个实体，选稍后仍不执行", async () => {
    const host = createMemoryHost();
    const runtime = await createRuntime({
      app: APP,
      host,
      rules: [{ source: "user", effect: "ask", match: { what: "path" as const, under: ["src"] } }],
      posture: { sandbox: "workspace-write" },
    });
    const now = await runtime.readClock();
    const effect = runtime.effects.prepare(
      { kind: "mutate-local", subject: { what: "path" as const, segments: ["src", "a.ts"] }, summary: "write", inputFingerprint: "fp-y" },
      now,
    );
    // 程序代答「稍后」。
    const outcome = runtime.effects.pendings.answer(
      effect.pending!.ref,
      { kind: "effect-approval", answer: "later" },
      now,
    );
    runtime.effects.settle(effect.ref, outcome.authorized);

    let ran = 0;
    let error: PrologueError | undefined;
    try {
      await runtime.effects.dispatch(effect.ref, { recheck: () => true, run: async () => void (ran += 1) });
    } catch (caught) {
      error = caught as PrologueError;
    }
    // 把稍后当成允许的话这里就会执行——执行次数必须为零。
    expect(error?.code).toBe("EFFECT_NOT_AUTHORIZED");
    expect(ran).toBe(0);
  });

  it("取消打开中的审批等待，动作不执行", () => {
    const { l, pending } = approval();
    expect(l.cancel(pending.ref).state).toBe("cancelled");
    expect(failure(() => l.cancel(pending.ref)).code).toBe("PENDING_ALREADY_SETTLED");
  });
});
