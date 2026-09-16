import { describe, expect, it } from "vitest";
import { createRuntime, type PrologueError } from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const SUBJECT = { what: "path" as const, segments: ["src", "a.ts"] };

/**
 * **同一台 Host 重开一个 Runtime** 就是这一册要的「重启」。
 *
 * 等待账落在 Host 存储上，所以换一个 Runtime 实例、同一台 Host，
 * 打开中的等待必须还在——否则链上那一笔副作用会等一个永远不来的答案。
 */
async function boot(host: ReturnType<typeof createMemoryHost>) {
  return createRuntime({
    app: APP,
    host,
    rules: [{ source: "user", effect: "ask", match: { what: "path", under: ["src"] } }],
    posture: { sandbox: "workspace-write" },
  });
}

function propose(fingerprint: string) {
  return {
    kind: "mutate-local" as const,
    subject: SUBJECT,
    summary: "write a.ts",
    inputFingerprint: fingerprint,
  };
}

describe("等待跨重启", () => {
  it("打开中的等待重启后还在，而且答得动", async () => {
    const host = createMemoryHost();
    const first = await boot(host);
    const opened = await first.effects.prepare(propose("fp-1"), await first.readClock());
    expect(opened.pending?.state).toBe("open");
    const pendingRef = opened.pending!.ref;
    await first.shutdown();

    // 换一个 Runtime，同一台 Host。
    const second = await boot(host);
    const back = await second.restorePendings();
    expect(back.map((one) => one.ref.id)).toContain(pendingRef.id);
    expect(second.effects.pendings.get(pendingRef)?.state).toBe("open");

    // 读回来的那一笔真的答得动。
    const outcome = await second.effects.pendings.answer(
      pendingRef,
      { kind: "effect-approval", answer: "allow" },
      await second.readClock(),
    );
    expect(outcome.authorized).toBe(true);
  });

  it("已经结束的等待不读回来——不能再答一次结掉的那笔", async () => {
    const host = createMemoryHost();
    const first = await boot(host);
    const now = await first.readClock();
    const opened = await first.effects.prepare(propose("fp-1"), now);
    const pendingRef = opened.pending!.ref;
    await first.effects.pendings.answer(pendingRef, { kind: "effect-approval", answer: "deny" }, now);
    await first.shutdown();

    const second = await boot(host);
    const back = await second.restorePendings();
    // **结掉的不进现役账。** 读回来就等于让人再答一次。
    expect(back.map((one) => one.ref.id)).not.toContain(pendingRef.id);
    expect(second.effects.pendings.get(pendingRef)).toBeUndefined();
    const recovered = await second.effects.readRecovery();
    expect(recovered.effects).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          ref: opened.ref,
          pending: expect.objectContaining({ ref: pendingRef, state: "settled" }),
        }),
      ]),
    );

    let failure: PrologueError | undefined;
    try {
      await second.effects.pendings.answer(
        pendingRef,
        { kind: "effect-approval", answer: "allow" },
        await second.readClock(),
      );
    } catch (caught) {
      failure = caught as PrologueError;
    }
    expect(failure?.code).toBe("PENDING_ALREADY_SETTLED");
  });

  it("过期仍走 Host 时钟：读回来那一刻就按当前读数定死", async () => {
    const host = createMemoryHost();
    const first = await boot(host);
    const opened = await first.effects.prepare(propose("fp-1"), await first.readClock());
    const pendingRef = opened.pending!.ref;
    const expiresAtMs = opened.pending!.expiresAtMs;
    await first.shutdown();

    // 把 Host 的钟推过那笔等待的期限。
    host.clock.advance(expiresAtMs + 1_000);

    const second = await boot(host);
    const back = await second.restorePendings();
    // 过期的不算打开中——**不能因为重启就把它复活。**
    expect(back.map((one) => one.ref.id)).not.toContain(pendingRef.id);
    expect(second.effects.pendings.get(pendingRef)?.state).toBe("expired");
  });

  it("「稍后」新开的那一笔也活过重启", async () => {
    const host = createMemoryHost();
    const first = await boot(host);
    const now = await first.readClock();
    const opened = await first.effects.prepare(propose("fp-1"), now);
    const outcome = await first.effects.pendings.answer(
      opened.pending!.ref,
      { kind: "effect-approval", answer: "later" },
      now,
    );
    const reopened = outcome.reopened!.ref;
    await first.shutdown();

    const second = await boot(host);
    const back = await second.restorePendings();
    // 稍后是挂起，不是放行——那笔挂起的等待重启后还得在。
    expect(back.map((one) => one.ref.id)).toContain(reopened.id);
    expect(back.map((one) => one.ref.id)).not.toContain(opened.pending!.ref.id);
    expect(second.effects.get(opened.ref)).toMatchObject({
      state: "awaiting-approval",
      pending: { ref: reopened, state: "open" },
    });
    expect(second.effects.get(opened.ref)?.pending?.expiresAtMs).toBeDefined();
  });

  it("调整后旧批准跨重启不能再派出", async () => {
    const host = createMemoryHost();
    const first = await boot(host);
    const now = await first.readClock();
    const opened = await first.effects.prepare(propose("fp-adjust"), now);
    const later = await first.effects.pendings.answer(
      opened.pending!.ref,
      { kind: "effect-approval", answer: "later" },
      now,
    );
    await first.effects.pendings.answer(
      later.reopened!.ref,
      { kind: "effect-approval", answer: "adjust", adjusted: { text: "revised" } },
      now,
    );
    await first.shutdown();

    const second = await boot(host);
    expect(second.effects.get(opened.ref)?.state).toBe("denied");
    expect(await second.restorePendings()).toEqual([]);
    let writes = 0;
    let failure: PrologueError | undefined;
    try {
      await second.effects.dispatch(opened.ref, { recheck: () => true, run: async () => void (writes += 1) });
    } catch (caught) {
      failure = caught as PrologueError;
    }
    expect(failure?.code).toBe("EFFECT_NOT_AUTHORIZED");
    expect(writes).toBe(0);
  });
});

/**
 * **界面动作那一笔也要读得回来。**
 *
 * 写的时候主体是原样落盘的，认不认得出来全看读那一侧——少一支，那一
 * 条待批在重启之后**整条消失**，而人以为自己还欠一个点头。
 */
describe("等待跨重启：界面动作", () => {
  const ON_BANK = {
    what: "surface" as const,
    surface: "browser" as const,
    scope: "https://bank.example",
    action: "pointer",
  };

  async function bootUi(host: ReturnType<typeof createMemoryHost>) {
    return createRuntime({
      app: APP,
      host,
      rules: [{ source: "user", effect: "ask", match: { what: "surface", scope: "https://bank.example" } }],
      posture: { sandbox: "workspace-write" },
    });
  }

  it("**在网银上点一下那笔，重启之后还在，而且答得动**", async () => {
    const host = createMemoryHost();
    const first = await bootUi(host);
    const opened = await first.effects.prepare(
      {
        kind: "mutate-local",
        subject: ON_BANK,
        summary: "On this browser: click (1×left) at 10,20.",
        inputFingerprint: "ui-fp-1",
      },
      await first.readClock(),
    );
    expect(opened.pending?.state).toBe("open");
    const pendingRef = opened.pending!.ref;
    await first.shutdown();

    const second = await bootUi(host);
    const back = await second.restorePendings();
    expect(back.map((one) => one.ref.id)).toContain(pendingRef.id);
    // **主体原样读回来**——少一项，人看到的就不是他当初被问的那件事。
    expect(second.effects.get(opened.ref)?.proposal.subject).toEqual(ON_BANK);
    const outcome = await second.effects.pendings.answer(
      pendingRef,
      { kind: "effect-approval", answer: "allow" },
      await second.readClock(),
    );
    expect(outcome.authorized).toBe(true);
    await second.shutdown();
  });
});
