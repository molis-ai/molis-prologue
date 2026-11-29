import { describe, expect, it } from "vitest";
import { createRuntime, type PolicyRule, type PrologueError } from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const SUBJECT = { what: "path" as const, segments: ["src", "a.ts"] };

/**
 * **同一台 Host 重开一个 Runtime** 就是这一册要的「重启」。
 *
 * 等待账落在 Host 存储上，所以换一个 Runtime 实例、同一台 Host，
 * 打开中的等待必须还在——否则链上那一笔副作用会等一个永远不来的答案。
 */
async function boot(host: ReturnType<typeof createMemoryHost>, extraRules: readonly PolicyRule[] = []) {
  return createRuntime({
    app: APP,
    host,
    rules: [...extraRules, { source: "user", effect: "ask", match: { what: "path", under: ["src"] } }],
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

  it("默认不过期：钟走过 11 分钟再重启，那笔待批仍开着，人答了照样落地", async () => {
    const host = createMemoryHost();
    const first = await boot(host);
    const opened = await first.effects.prepare(propose("fp-1"), await first.readClock());
    const pendingRef = opened.pending!.ref;
    expect(opened.pending!.expiresAtMs).toBeUndefined();
    await first.shutdown();

    host.clock.advance(11 * 60 * 1000);

    const second = await boot(host);
    const back = await second.restorePendings();
    expect(back.map((one) => one.ref.id)).toContain(pendingRef.id);
    const outcome = await second.effects.pendings.answer(
      pendingRef,
      { kind: "effect-approval", answer: "allow" },
      await second.readClock(),
    );
    expect(outcome.authorized).toBe(true);
    expect(second.effects.get(opened.ref)?.state).toBe("authorized");
  });

  it("App 显式给的有限期限仍走 Host 时钟：读回来那一刻就按当前读数定死", async () => {
    const host = createMemoryHost();
    const first = await boot(host);
    const opened = await first.effects.prepare({ ...propose("fp-1"), approvalTtlMs: 60_000 }, await first.readClock());
    const pendingRef = opened.pending!.ref;
    const expiresAtMs = opened.pending!.expiresAtMs!;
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
    // 没给期限就一直不过期：挂起跨重启也不会被悄悄倒计时收走。
    expect(second.effects.get(opened.ref)?.pending?.expiresAtMs).toBeUndefined();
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

  it("已批未派的跨重启仍是已批：同一会话同一跑再准备接着用这份批准，只派一次；显式取消才收回", async () => {
    const host = createMemoryHost();
    const first = await boot(host);
    const now = await first.readClock();
    const mine = { session: "s1", run: "r1" };
    const opened = await first.effects.prepare({ ...propose("fp-approved"), origin: mine }, now);
    await first.effects.pendings.answer(opened.pending!.ref, { kind: "effect-approval", answer: "allow" }, now);
    const other = await first.effects.prepare({ ...propose("fp-to-cancel"), origin: mine }, now);
    await first.effects.pendings.answer(other.pending!.ref, { kind: "effect-approval", answer: "allow" }, now);
    await first.shutdown();

    const second = await boot(host);
    expect(second.effects.get(opened.ref)?.state).toBe("authorized");
    // 同一跑接着来：不重问，拿到的就是原来那一笔。
    const again = await second.effects.prepare({ ...propose("fp-approved"), origin: mine }, await second.readClock());
    expect(again.ref).toEqual(opened.ref);
    expect(again.state).toBe("authorized");
    let writes = 0;
    const receipt = await second.effects.dispatch(again.ref, { recheck: () => true, run: async () => void (writes += 1) });
    expect(receipt).toMatchObject({ state: "completed", dispatches: 1 });
    expect(writes).toBe(1);
    // 人显式取消：从此派不出去。
    expect((await second.effects.cancel(other.ref)).state).toBe("cancelled");
    await expect(second.effects.dispatch(other.ref, { recheck: () => true, run: async () => void (writes += 1) }))
      .rejects.toMatchObject({ code: "EFFECT_NOT_AUTHORIZED" });
    expect(writes).toBe(1);
  });

  it("别的会话、别的跑拿同一指纹来照常重新问，不借别人的批准", async () => {
    const host = createMemoryHost();
    const first = await boot(host);
    const now = await first.readClock();
    const opened = await first.effects.prepare({ ...propose("fp-shared"), origin: { session: "s1", run: "r1" } }, now);
    await first.effects.pendings.answer(opened.pending!.ref, { kind: "effect-approval", answer: "allow" }, now);
    await first.shutdown();

    const second = await boot(host);
    const elsewhere = await second.effects.prepare({ ...propose("fp-shared"), origin: { session: "s2", run: "r9" } }, await second.readClock());
    expect(elsewhere.ref).not.toEqual(opened.ref);
    expect(elsewhere.state).toBe("awaiting-approval");
    const otherRun = await second.effects.prepare({ ...propose("fp-shared"), origin: { session: "s1", run: "r2" } }, await second.readClock());
    expect(otherRun.state).toBe("awaiting-approval");
  });

  it("批过之后加了拒绝规则：同一跑再准备时拒绝赢，旧批准不再算数、零派出", async () => {
    const host = createMemoryHost();
    const first = await boot(host);
    const now = await first.readClock();
    const mine = { session: "s1", run: "r1" };
    const opened = await first.effects.prepare({ ...propose("fp-later-denied"), origin: mine }, now);
    await first.effects.pendings.answer(opened.pending!.ref, { kind: "effect-approval", answer: "allow" }, now);
    await first.shutdown();

    const second = await boot(host, [{ source: "user", effect: "deny", match: { what: "path", under: ["src"] } }]);
    const again = await second.effects.prepare({ ...propose("fp-later-denied"), origin: mine }, await second.readClock());
    expect(again.ref).toEqual(opened.ref);
    expect(again.state).toBe("denied");
    let writes = 0;
    await expect(second.effects.dispatch(again.ref, { recheck: () => true, run: async () => void (writes += 1) }))
      .rejects.toMatchObject({ code: "EFFECT_NOT_AUTHORIZED" });
    expect(writes).toBe(0);
  });

  it("`approvalTtlMs: Infinity` 就是没有期限：跨重启记录完好、仍可答，也关得掉", async () => {
    const host = createMemoryHost();
    const first = await boot(host);
    const now = await first.readClock();
    const opened = await first.effects.prepare({ ...propose("fp-infinite"), approvalTtlMs: Number.POSITIVE_INFINITY }, now);
    expect(opened.proposal.approvalTtlMs).toBeUndefined();
    expect(opened.pending?.expiresAtMs).toBeUndefined();
    await first.shutdown();

    const second = await boot(host);
    expect(second.effects.effectRecoveryIssue).toBeUndefined();
    const recovery = await second.effects.readRecovery();
    expect(recovery.unavailable).toEqual([]);
    expect(recovery.effects.map((one) => one.ref.id)).toContain(opened.ref.id);
    expect((await second.restorePendings()).map((one) => one.ref.id)).toContain(opened.pending!.ref.id);
    expect((await second.effects.cancel(opened.ref)).state).toBe("cancelled");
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

/**
 * **归属里引擎盖的几项（BL-162）也要活过重启。**
 *
 * `toolCall`、`modelCall`、`step` 是工具调用那一层在准备这一笔时盖的；等待账和副作用账落盘再读回来，
 * 一项都不能丢、不能变形。读的一侧是严格的：在、却读不成，整笔记录算损坏；不在，就是没有这条归属，不补不猜。
 * 收的一侧用同一个判据：读不回来的值进门就拒，SDK 不收一个重启后自己读不回来的归属。
 */
describe("等待跨重启：调用归属（BL-162）", () => {
  const STAMPED = {
    session: "session-a",
    run: "run-a",
    character: "writer@1",
    toolCall: "toolu_01abc",
    modelCall: "model-call-7",
    step: { board: "board-1", node: "n-2", generation: 3 },
  };
  /** 读不回来的几种形状。收的一侧（BL162-06）和读的一侧（BL162-03）拿同一张表核：一个判据两边用。 */
  const DAMAGED: readonly (readonly [string, Record<string, unknown>])[] = [
    ["session 不是字符串", { session: 7 }],
    ["toolCall 不是字符串", { toolCall: 7 }],
    ["toolCall 是空串", { toolCall: "" }],
    ["modelCall 不是字符串", { modelCall: ["model-call-7"] }],
    ["modelCall 是空串", { modelCall: "" }],
    ["step 不是对象", { step: "n-2" }],
    ["step 缺节点", { step: { board: "board-1", generation: 3 } }],
    ["step 的板是空串", { step: { board: "", node: "n-2", generation: 3 } }],
    ["step 的代次是零", { step: { board: "board-1", node: "n-2", generation: 0 } }],
    ["step 的代次是小数", { step: { board: "board-1", node: "n-2", generation: 1.5 } }],
    ["step 的代次是字符串", { step: { board: "board-1", node: "n-2", generation: "3" } }],
    // 编号有上限（`ORIGIN_STAMP_CHARS` = 256，K2）：多一个字符就是读不回来的值。正好 256 的见 BL162-07。
    ["toolCall 超长一个字符", { toolCall: "t".repeat(257) }],
    ["modelCall 超长一个字符", { modelCall: "m".repeat(257) }],
    ["step 的板超长一个字符", { step: { board: "b".repeat(257), node: "n-2", generation: 3 } }],
    ["step 的节点超长一个字符", { step: { board: "board-1", node: "n".repeat(257), generation: 3 } }],
  ];

  it("BL162-01 盖了三项的归属，等待和副作用都原样读回来", async () => {
    const host = createMemoryHost();
    const first = await boot(host);
    const opened = await first.effects.prepare({ ...propose("fp-stamped"), origin: STAMPED }, await first.readClock());
    expect(opened.pending?.origin).toEqual(STAMPED);
    expect(opened.proposal.origin).toEqual(STAMPED);
    const pendingRef = opened.pending!.ref;
    await first.shutdown();

    const second = await boot(host);
    const back = await second.restorePendings();
    expect(back.find((one) => one.ref.id === pendingRef.id)?.origin).toEqual(STAMPED);
    expect(second.effects.get(opened.ref)?.proposal.origin).toEqual(STAMPED);
    expect(second.effects.pendings.get(pendingRef)?.origin).toEqual(STAMPED);
    // 读回来的 `step` 和内存里的一样是冻住的：拿到它的人改不了账上的归属。
    expect(Object.isFrozen(second.effects.pendings.get(pendingRef)?.origin?.step)).toBe(true);
    await second.shutdown();
  });

  it("BL162-02 没盖那三项的归属照旧读回来，读出来的对象上也没有那三个键", async () => {
    const host = createMemoryHost();
    const first = await boot(host);
    const plain = { session: "session-a", run: "run-a" };
    const opened = await first.effects.prepare({ ...propose("fp-plain"), origin: plain }, await first.readClock());
    const pendingRef = opened.pending!.ref;
    await first.shutdown();

    const second = await boot(host);
    await second.restorePendings();
    const origin = second.effects.pendings.get(pendingRef)?.origin;
    expect(origin).toStrictEqual(plain);
    expect(second.effects.get(opened.ref)?.proposal.origin).toStrictEqual(plain);
    await second.shutdown();
  });

  it("BL162-03 在、却读不成的那几项，整笔等待算损坏，不悄悄丢掉那一栏", async () => {
    const host = createMemoryHost();
    const first = await boot(host);
    const opened = await first.effects.prepare({ ...propose("fp-damaged"), origin: STAMPED }, await first.readClock());
    const pendingRef = opened.pending!.ref;
    // 答掉它：已结束的等待不在内存里，`read` 要从 Host 存储上读（打开中的那几笔读的是内存里的）。
    await first.effects.pendings.answer(pendingRef, { kind: "effect-approval", answer: "allow" }, await first.readClock());
    await first.shutdown();

    const second = await boot(host);
    const actualRead = host.storage.readSecure.bind(host.storage);
    let tamper: Record<string, unknown> | undefined;
    host.storage.readSecure = async (input) => {
      const bytes = await actualRead(input);
      if (tamper === undefined) return bytes;
      const body = JSON.parse(new TextDecoder().decode(bytes)) as { origin?: Record<string, unknown> };
      return new TextEncoder().encode(JSON.stringify({ ...body, origin: { ...STAMPED, ...tamper } }));
    };
    try {
      for (const [label, change] of DAMAGED) {
        tamper = change;
        await expect(second.effects.pendings.read(pendingRef), label).rejects.toMatchObject({
          code: "STORAGE_RECONCILE_REQUIRED",
        });
      }
      // 没改坏的同一笔照样读得回来：上面的拒绝是因为那一栏，不是因为读法本身。
      tamper = {};
      expect((await second.effects.pendings.read(pendingRef))?.origin).toEqual(STAMPED);
    } finally {
      await second.shutdown();
    }
  });

  it("BL162-06 读不回来的归属进门就拒（`prepare` 和开等待都是）：零写入，重启后账上干净、别的等待照样报得出来", async () => {
    const host = createMemoryHost();
    const first = await boot(host);
    const now = await first.readClock();
    const stored = async () => {
      let records = 0;
      for (const kind of [`${APP.appId}~pendings`, `${APP.appId}~effects`]) {
        records += (await host.storage.list({ kind })).records.length;
      }
      return records;
    };
    for (const [index, [label, change]] of DAMAGED.entries()) {
      const origin = { ...STAMPED, ...change } as never;
      await expect(first.effects.prepare({ ...propose(`fp-bad-${String(index)}`), origin }, now), label).rejects.toMatchObject({
        code: "EFFECT_ORIGIN_INVALID",
      });
      await expect(first.effects.pendings.open({ kind: "text", why: "name it", ttlMs: 60_000, origin }, now), label).rejects.toMatchObject({
        code: "EFFECT_ORIGIN_INVALID",
      });
    }
    // 归属根本不是一个对象，也一样。
    await expect(first.effects.prepare({ ...propose("fp-bad-shape"), origin: "run-a" as never }, now)).rejects.toMatchObject({
      code: "EFFECT_ORIGIN_INVALID",
    });
    expect(await stored()).toBe(0);
    // 指纹已经有一笔时也先核归属：不能借一笔已有的效果把读不回来的归属带进门。
    const good = await first.effects.prepare({ ...propose("fp-good"), origin: STAMPED }, now);
    await expect(
      first.effects.prepare({ ...propose("fp-good"), origin: { ...STAMPED, toolCall: "" } as never }, now),
    ).rejects.toMatchObject({ code: "EFFECT_ORIGIN_INVALID" });
    await first.shutdown();

    const second = await boot(host);
    try {
      const back = await second.restorePendings();
      expect(back.map((one) => one.ref.id)).toEqual([good.pending!.ref.id]);
      expect(back[0]?.origin).toEqual(STAMPED);
      expect((await second.effects.readRecovery()).unavailable).toEqual([]);
      const work = await second.listOpenWork();
      expect(work.unavailable).toEqual([]);
      expect(work.items.map((one) => one.id)).toContain(good.pending!.ref.id);
    } finally {
      await second.shutdown();
    }
  });

  it("BL162-07 **编号有长度上限（K2）**：正好 256 个字符的 toolCall、modelCall、step.board、step.node 照收、重启后读得回来；多一个字符进门就拒，错误码稳定、不回显值、零写入", async () => {
    const host = createMemoryHost();
    const first = await boot(host);
    const now = await first.readClock();
    const stored = async () => {
      let records = 0;
      for (const kind of [`${APP.appId}~pendings`, `${APP.appId}~effects`]) {
        records += (await host.storage.list({ kind })).records.length;
      }
      return records;
    };
    const AT_LIMIT = {
      ...STAMPED,
      toolCall: "t".repeat(256),
      modelCall: "m".repeat(256),
      step: { board: "b".repeat(256), node: "n".repeat(256), generation: 1 },
    };
    // 等于上限：收，而且是原样的。
    const accepted = await first.effects.prepare({ ...propose("fp-at-limit"), origin: AT_LIMIT }, now);
    expect(accepted.pending?.origin).toEqual(AT_LIMIT);
    const pendingRef = accepted.pending!.ref;
    const before = await stored();
    expect(before).toBeGreaterThan(0);

    // 多一个字符：四栏各自拒，用同一个稳定的错误码；消息里只说哪一栏，不带那一长串。
    const over: readonly (readonly [string, Record<string, unknown>, string])[] = [
      ["toolCall", { toolCall: "t".repeat(257) }, "t".repeat(20)],
      ["modelCall", { modelCall: "m".repeat(257) }, "m".repeat(20)],
      ["step", { step: { board: "b".repeat(257), node: "n-2", generation: 1 } }, "b".repeat(20)],
      ["step", { step: { board: "board-1", node: "n".repeat(257), generation: 1 } }, "n".repeat(20)],
    ];
    for (const [index, [field, change, echo]] of over.entries()) {
      const origin = { ...STAMPED, ...change } as never;
      const refused = await first.effects.prepare({ ...propose(`fp-over-${String(index)}`), origin }, now).then(
        () => undefined,
        (error: unknown) => error as PrologueError,
      );
      expect(refused?.code, field).toBe("EFFECT_ORIGIN_INVALID");
      expect(refused?.safeMessage, field).toContain(field);
      expect(refused?.safeMessage, field).not.toContain(echo);
      await expect(first.effects.pendings.open({ kind: "text", why: "name it", ttlMs: 60_000, origin }, now), field).rejects.toMatchObject({
        code: "EFFECT_ORIGIN_INVALID",
      });
    }
    expect(await stored()).toBe(before);
    await first.shutdown();

    const second = await boot(host);
    try {
      const back = await second.restorePendings();
      expect(back.find((one) => one.ref.id === pendingRef.id)?.origin).toEqual(AT_LIMIT);
      expect((await second.effects.readRecovery()).unavailable).toEqual([]);
    } finally {
      await second.shutdown();
    }
  });
});
